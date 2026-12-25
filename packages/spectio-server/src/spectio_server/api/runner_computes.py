"""Central mode: the computes and profiles of the caller's own runner (api §5.13).

The server's own `computes.toml` and `execution-profiles.toml` are not the user's: each request
asks the caller's runner for its built-ins and files (`spectio.computes.runner_view`, over
`files.channel`), and only reads them. No runner is `409 no-runner-connected`, one that is not
connected `503 runner-offline`. The answer is the runner's, so it is validated as a file is.
"""

import json
from dataclasses import dataclass
from typing import Any, Literal

from fastapi import Request
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select

from spectio import envfile
from spectio.computes import (
    MAX_COMPUTES,
    MAX_PROFILES,
    Builtin,
    Compute,
    ExecutionProfile,
)
from spectio_server import authz
from spectio_server.api.problems import Problem
from spectio_server.files.channel import offline
from spectio_server.store.schema import runners

State = Literal["missing", "ok", "invalid", "refused", "unreachable"]


class _Builtin(BaseModel):
    compute: Compute
    profile: ExecutionProfile
    usable: bool
    unusable_reason: str | None = Field(max_length=500)


class _File(BaseModel):
    path: str = Field(max_length=4096)
    state: State
    detail: str | None = Field(max_length=500)
    default: str | None = Field(None, max_length=200)


class _Computes(_File):
    entries: list[Compute] = Field(max_length=MAX_COMPUTES)


class _Profiles(_File):
    entries: list[ExecutionProfile] = Field(max_length=MAX_PROFILES)


class _View(BaseModel):
    executor: Literal["local", "slurm"]
    builtins: list[_Builtin] = Field(max_length=2)
    computes: _Computes
    profiles: _Profiles
    withheld: list[str] = Field(max_length=MAX_COMPUTES)


@dataclass(frozen=True)
class RunnerFiles:
    executor: str
    builtins: list[Builtin]
    computes: envfile.File[Compute]
    profiles: envfile.File[ExecutionProfile]
    computes_path: str
    profiles_path: str
    withheld: frozenset[str]  # computes whose `env` the runner did not send


def online_runner(state: Any, owner_id: str | None) -> str | None:
    """The most recently seen online runner of `owner_id`, never another user's."""
    if owner_id is None:
        return None
    with state.writer.engine.connect() as conn:
        found = conn.execute(
            select(runners.c.id)
            .where(runners.c.owner_principal_id == owner_id, runners.c.status != "revoked")
            .order_by(runners.c.last_heartbeat_at.desc())
        ).scalars()
        for runner_id in list(found):
            if state.channel.online(runner_id):
                return str(runner_id)
    return None


def central(request: Request) -> bool:
    principal = getattr(request.state, "principal", None)
    single = principal is not None and principal.single
    return request.app.state.auth_mode != authz.SINGLE and not single


def _parse(payload: dict[str, Any]) -> RunnerFiles:
    try:  # JSON mode: the models are strict
        view = _View.model_validate_json(json.dumps(payload))

        def file(found: _Computes | _Profiles) -> envfile.File[Any]:
            return envfile.File(found.state, found.detail, found.default, tuple(found.entries))

        return RunnerFiles(
            executor=view.executor,
            builtins=[
                Builtin(b.compute, b.profile, b.usable, b.unusable_reason) for b in view.builtins
            ],
            computes=file(view.computes),
            profiles=file(view.profiles),
            computes_path=view.computes.path,
            profiles_path=view.profiles.path,
            withheld=frozenset(view.withheld),
        )
    except (ValidationError, ValueError, TypeError):
        raise Problem(
            502, "runner-error", "Runner error", "The runner's computes cannot be read."
        ) from None


def runner_files(request: Request) -> RunnerFiles | None:
    """None in single mode. In central mode the caller's runner answers, once per request; a
    restarted preparation puts the answer of its launch in `request.state.runner_payload`."""
    if not central(request):
        return None
    cached: RunnerFiles | None = getattr(request.state, "runner_files", None)
    if cached is not None:
        return cached
    payload: dict[str, Any] | None = getattr(request.state, "runner_payload", None)
    if payload is None:
        authz.check_runner(request)
        state = request.app.state
        runner_id = online_runner(state, request.state.principal.id)
        if runner_id is None:
            raise offline("Your runner is not connected.")
        answer = state.channel.call(runner_id, "", "computes", {})
        if not answer["ok"]:
            detail = "The runner could not read its computes: update it, then connect it again."
            raise Problem(502, "runner-error", "Runner error", detail)
        payload = dict(answer["result"] or {})
    found = _parse(payload)
    request.state.runner_payload = payload
    request.state.runner_files = found
    return found

"""The runner channel's routes (P4 plan §3; T5 Lot 3), central mode only.

`router` (`/runner/*`) is what a runner calls, outside the session middleware: every route but
`connect` takes the runner credential (`runner_identity`) and acts for that credential's owner
alone. A runner is never connected to: it long-polls `GET /runner/poll`, which returns the
commands of its owner's runs and the file requests queued for it, and answers with `POST
/runner/reply/<id>` and `POST /runner/events`. A command, launch or run of another owner is
refused with 403 and audited, whether it exists or not.

`api_router` is the signed-in user's side: mint a registration token, list and revoke one's
runners. `files_router` reads a run's files through the owner's runner (`files.channel`); the
run family's own check (`authz.check_run`) decides who may read the run, a share included, and
the read still goes to the owner's runner only. Path names are checked here (`safe_rel`) and
again by the runner, which walks them without following a link.
"""

import base64
import time
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from spectio.runner.wire import (
    batch_from_json,
    command_to_json,
    launch_to_json,
    report_from_json,
)
from spectio_server import authz
from spectio_server.api.problems import Invalid, Problem, not_found
from spectio_server.api.results import refuse_script
from spectio_server.api.runner_computes import online_runner
from spectio_server.auth.runner_credentials import RunnerIdentity
from spectio_server.files.channel import offline
from spectio_server.files.confine import MAX_READ, NotAllowed, safe_rel
from spectio_server.files.redact import redact_command_run, strip_escapes
from spectio_server.files.taskfiles import SPECTIO_SERVED
from spectio_server.sink import NotOwner
from spectio_server.store.schema import runners, runs

POLL_MAX_S = 30.0
READ_MAX = 8 * 1024 * 1024  # what one read returns, as the spike's runner (8 MiB)
LIST_MAX = 1000
WITHHELD = frozenset({".command.sh", ".command.env"})  # scripts and environment dumps

router = APIRouter(prefix="/runner", tags=["runner"])
api_router = APIRouter(tags=["runner"])
files_router = APIRouter(dependencies=[Depends(authz.check_run)], tags=["runner"])


def _ip(request: Request) -> str | None:
    return request.client.host if request.client else None


def runner_identity(request: Request) -> RunnerIdentity:
    """The credential's runner and owner, or 401: the one check of every `/runner` route but
    `connect`."""
    header = request.headers.get("authorization", "")
    scheme, _, credential = header.partition(" ")
    identity: RunnerIdentity | None = (
        request.app.state.runner_credentials.authenticate(credential.strip())
        if scheme.lower() == "bearer" and credential.strip()
        else None
    )
    if identity is None:
        raise Problem(
            401, "unauthenticated", "Runner credential required", "Connect the runner again."
        )
    request.app.state.channel.seen(identity.runner_id)
    return identity


Identity = Annotated[RunnerIdentity, Depends(runner_identity)]


def _refuse(request: Request, identity: RunnerIdentity, action: str) -> Problem:
    request.app.state.runner_credentials.refused(
        identity.owner_id, action, identity.runner_id, _ip(request)
    )
    return Problem(403, "forbidden", "Forbidden", "That is not this runner's owner's.")


class Connect(BaseModel):
    token: str = Field(max_length=200)
    version: str | None = Field(None, max_length=64)
    host: str | None = Field(None, max_length=255)
    unix_groups: list[Annotated[str, Field(max_length=64)]] = Field(
        default_factory=list, max_length=128
    )


@router.post("/connect")
def connect(request: Request, body: Connect) -> dict[str, str]:
    """Redeem a registration token: the runner's id and a credential, shown once."""
    found = request.app.state.runner_credentials.redeem(
        body.token, body.version, body.host, body.unix_groups, _ip(request)
    )
    if found is None:
        raise Problem(
            401,
            "invalid-registration",
            "Registration token refused",
            "The token is unknown, used, expired or revoked: mint another one.",
        )
    return {"runner_id": found[0], "credential": found[1]}


@router.get("/poll")
def poll(
    request: Request, identity: Identity, wait: Annotated[float, Query(ge=0, le=POLL_MAX_S)] = 0
) -> dict[str, Any]:
    """The commands of the owner's runs, leased to this runner, and the file requests queued for
    it; held up to `wait` seconds when there are none."""
    state = request.app.state
    ticket = state.channel.begin_poll(identity.runner_id) if wait else 0
    if ticket is None:
        raise Problem(
            429, "too-many-requests", "Too many requests", "Too many runners are polling."
        )
    deadline = time.monotonic() + wait
    try:
        while True:
            commands = state.runner_sink.lease_for(identity.runner_id, identity.owner_id)
            requests = state.channel.take(identity.runner_id)
            left = deadline - time.monotonic()
            if commands or requests or left <= 0:
                break
            state.channel.wait(min(1.0, left))
            if not state.channel.polling(identity.runner_id, ticket):  # a newer poll took over
                break
            state.channel.seen(identity.runner_id)
    finally:
        if ticket:
            state.channel.end_poll(identity.runner_id, ticket)
    return {
        "commands": [command_to_json(c) for c in commands],
        "requests": [
            {"id": r.id, "run_id": r.run_id, "op": r.op, "args": r.args} for r in requests
        ],
    }


class Reply(BaseModel):
    ok: bool
    detail: str | None = Field(None, max_length=2000)
    result: dict[str, Any] | None = None
    error: str | None = Field(None, max_length=64)


@router.post("/reply/{reply_id}", status_code=204)
def reply(request: Request, reply_id: str, body: Reply, identity: Identity) -> Response:
    """Answer a command (`cmd_…`) or a file request (`req_…`) of this runner; anything else, a
    command of another owner included, is refused."""
    state = request.app.state
    if reply_id.startswith("req_"):
        answer = {"ok": body.ok, "result": body.result, "error": body.error, "detail": body.detail}
        if not state.channel.answer(identity.runner_id, reply_id, answer):
            raise _refuse(request, identity, "runner.reply-refused")
    else:
        try:
            state.runner_sink.ack_for(identity.owner_id, identity.runner_id, reply_id, body.ok)
        except NotOwner:
            raise _refuse(request, identity, "runner.reply-refused") from None
    return Response(status_code=204)


class Events(BaseModel):
    launch_id: str = Field(max_length=64)
    events: list[dict[str, Any]] = Field(max_length=5000)
    cursor: dict[str, int]
    drops: dict[str, int] = Field(default_factory=dict)


@router.post("/events", status_code=204)
def events(request: Request, body: Events, identity: Identity) -> Response:
    """One read of a launch's spool, into the same projector as the local runner's."""
    try:
        batch = batch_from_json(body.model_dump())
    except ValueError as exc:
        raise Invalid("events", str(exc)) from None
    try:
        request.app.state.runner_sink.ingest_for(identity.owner_id, body.launch_id, batch)
    except NotOwner:
        raise _refuse(request, identity, "runner.events-refused") from None
    return Response(status_code=204)


@router.get("/launches")
def launches(request: Request, identity: Identity) -> dict[str, Any]:
    refs = request.app.state.runner_sink.launches_for(identity.owner_id)
    return {"launches": [launch_to_json(r) for r in refs]}


@router.get("/cursor/{launch_id}")
def cursor(request: Request, launch_id: str, identity: Identity) -> dict[str, Any]:
    try:
        found = request.app.state.runner_sink.cursor_for(identity.owner_id, launch_id)
    except NotOwner:
        raise _refuse(request, identity, "runner.cursor-refused") from None
    return {"cursor": found}


@router.post("/head/{launch_id}", status_code=204)
def head(request: Request, launch_id: str, body: dict[str, Any], identity: Identity) -> Response:
    try:
        report = report_from_json(body)
    except ValueError as exc:
        raise Invalid("body", str(exc)) from None
    try:
        request.app.state.runner_sink.head_report_for(identity.owner_id, launch_id, report)
    except NotOwner:
        raise _refuse(request, identity, "runner.head-refused") from None
    return Response(status_code=204)


# the signed-in user's side


class RegisterToken(BaseModel):
    runner_id: str | None = Field(None, max_length=64)  # reconnect one of the caller's runners


@api_router.post("/runners:register-token", status_code=201)
def register_token(request: Request, body: RegisterToken, response: Response) -> dict[str, Any]:
    """A one-time registration token for the caller's own runner, shown once."""
    principal: authz.Principal = request.state.principal
    found = request.app.state.runner_credentials.mint_registration(
        principal.id, body.runner_id, _ip(request)
    )
    if found is None:
        raise not_found("no such runner")
    token, runner_id, expires = found
    central = request.app.state.central
    server = central.public_url or f"{request.url.scheme}://{request.headers.get('host', '')}"
    response.headers["Cache-Control"] = "no-store"
    return {
        "token": token,
        "runner_id": runner_id,
        "expires_at": expires.isoformat(),
        "command": f"SPECTIO_RUNNER_TOKEN={token} spectio runner connect {server}",
    }


def _stamp(at: datetime | None) -> str | None:
    """A runner's last contact, written at most every minute (`runner_credentials`)."""
    return None if at is None else at.strftime("%Y-%m-%dT%H:%M:%SZ")


@api_router.get("/runners")
def list_runners(request: Request) -> dict[str, Any]:
    """The caller's own runners."""
    principal: authz.Principal = request.state.principal
    channel = request.app.state.channel
    with request.app.state.writer.engine.connect() as conn:
        rows = conn.execute(
            select(runners).where(runners.c.owner_principal_id == principal.id)
        ).all()
    return {
        "runners": [
            {
                "id": r.id,
                "host": r.host,
                "version": r.version,
                "status": r.status,
                "online": channel.online(r.id),
                "last_seen_at": _stamp(r.last_heartbeat_at),
            }
            for r in rows
        ]
    }


@api_router.post("/runners/{runner_id}:revoke", status_code=204)
def revoke_runner(request: Request, runner_id: str) -> Response:
    """Revoke a runner's credentials: its owner, or an instance admin."""
    principal: authz.Principal = request.state.principal
    if not request.app.state.runner_credentials.revoke(
        runner_id, principal.id, principal.role == "admin", _ip(request)
    ):
        raise not_found("no such runner")
    return Response(status_code=204)


@api_router.get("/admin/runners", dependencies=[Depends(authz.check_admin)])
def list_all_runners(request: Request) -> dict[str, Any]:
    """Every runner of the instance, each with its owner (P4 §4): an instance admin's view of
    the users' runners, central mode only, where a runner is one user's."""
    channel = request.app.state.channel
    with request.app.state.writer.engine.connect() as conn:
        rows = conn.execute(
            select(runners).order_by(runners.c.owner_principal_id, runners.c.id)
        ).all()
    return {
        "runners": [
            {
                "id": r.id,
                "host": r.host,
                "version": r.version,
                "status": r.status,
                "online": channel.online(r.id),
                "last_seen_at": _stamp(r.last_heartbeat_at),
                "owner_principal_id": r.owner_principal_id,
            }
            for r in rows
        ]
    }


# a run's files, through its owner's runner

Root = Annotated[str, Query(pattern="^(launch|work)$")]


def owner_runner(state: Any, run_id: str) -> str:
    """The most recent online runner of the run's owner: where its files are. Never another
    user's, whoever asks."""
    with state.writer.engine.connect() as conn:
        owner = conn.execute(select(runs.c.owner_principal_id).where(runs.c.id == run_id)).scalar()
    found = online_runner(state, owner)
    if found is None:
        raise offline()
    return found


def _rel(path: str) -> list[str]:
    try:
        return list(safe_rel(path).parts) if path else []
    except NotAllowed as exc:
        raise Problem(422, "file-not-allowed", "File not allowed", str(exc)) from None


def _ask(request: Request, run_id: str, op: str, args: dict[str, Any]) -> dict[str, Any]:
    runner_id = owner_runner(request.app.state, run_id)
    answer = request.app.state.channel.call(runner_id, run_id, op, args)
    if answer["ok"]:
        return dict(answer["result"] or {})
    code = answer.get("error")
    if code == "not-allowed":
        raise Problem(422, "file-not-allowed", "File not allowed", "not a name this runner serves")
    if code == "not-found":
        raise not_found("no such file")
    raise Problem(502, "runner-error", "Runner error", "The runner could not read that.")


def _withheld(parts: list[str]) -> bool:
    """A path whose content is never served, as the local file routes: a script or an
    environment dump, and everything of `.spectio/` but its served files."""
    names = [p.casefold() for p in parts]
    if names[-1] in WITHHELD:
        return True
    return names[0] == ".spectio" and not (len(parts) == 2 and parts[1] in SPECTIO_SERVED)


def _is_spectio_dir(parts: list[str], name: str) -> bool:
    return not parts and name.casefold() == ".spectio"  # listed, its content filtered


def _not_served() -> Problem:
    return Problem(422, "file-not-allowed", "File not allowed", "not a file this server serves")


def decoded(result: dict[str, Any]) -> tuple[bytes, int]:
    """The bytes and the file's size of a runner's `read` answer, or 502: the runner's word is
    not trusted."""
    try:
        data = base64.b64decode(str(result.get("data_b64", "")), validate=True)
        return data, int(result.get("size", len(data)))
    except (ValueError, TypeError):  # binascii.Error is a ValueError
        raise Problem(
            502, "runner-error", "Runner error", "The runner's answer is malformed."
        ) from None


@files_router.get("/runs/{run_id}/runner-files")
def list_files(
    request: Request, run_id: str, root: Root = "launch", path: str = ""
) -> dict[str, Any]:
    """A directory of the run, as its owner's runner lists it, withheld names left out."""
    parts = _rel(path)
    if len(parts) > 1 and _withheld(parts):
        raise _not_served()
    result = _ask(request, run_id, "list", {"root": root, "path": parts, "cap": LIST_MAX})
    result["entries"] = [
        e
        for e in result.get("entries", [])
        if isinstance(e, dict)
        and isinstance(e.get("name"), str)
        and (_is_spectio_dir(parts, e["name"]) or not _withheld([*parts, e["name"]]))
    ]
    return result


@files_router.get("/runs/{run_id}/runner-file")
def read_file(
    request: Request,
    run_id: str,
    path: str,
    root: Root = "launch",
    offset: Annotated[int, Query(ge=0)] = 0,
    length: Annotated[int, Query(ge=1, le=READ_MAX)] = 65536,
) -> Response:
    """Up to `length` bytes of a regular file of the run, as its owner's runner reads it.
    `.command.run` is read whole (`MAX_READ`), its assignment values hidden and escapes
    removed (`redact_command_run`, `strip_escapes`), and then cut."""
    refuse_script(request)
    parts = _rel(path)
    if not parts:
        raise Problem(422, "file-not-allowed", "File not allowed", "not a file")
    if _withheld(parts):
        raise _not_served()
    wrapper = parts[-1].casefold() == ".command.run"
    result = _ask(
        request,
        run_id,
        "read",
        {
            "root": root,
            "path": parts,
            "offset": 0 if wrapper else offset,
            "length": MAX_READ if wrapper else length,
        },
    )
    data, size = decoded(result)
    if wrapper:
        data = strip_escapes(redact_command_run(data.decode("utf-8", "replace"))).encode()
        size, data = len(data), data[offset : offset + length]
    return Response(
        data[:length],
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": "attachment",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
            "X-Spectio-Size": str(size),
        },
    )

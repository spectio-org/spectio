"""A central launch of a pipeline folder on the cluster (api §5.2): the server never opens the
path. The caller's own runner checks it against its `allowed_locations` and sends a copy of the
files a launch reads (`spectio.runner.pipeline`); the server's checks run on that copy, in a
directory of its own that lasts as long as the check. The runner's answer is not trusted: paths,
sizes and the commit are checked here again."""

import base64
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from pydantic import BaseModel, Field, ValidationError

from spectio import locations
from spectio.runner.pipeline import MAX_FILE, MAX_TOTAL
from spectio_server.api.problems import Invalid, Problem
from spectio_server.api.runner_computes import central, online_runner
from spectio_server.api.workflows import COMMIT, Resolved
from spectio_server.files.channel import offline

TIMEOUT_S = 60.0  # `git status` of a large checkout on a shared file system


class _Snapshot(BaseModel):
    commit: str | None = Field(None, pattern=COMMIT.pattern)
    files: dict[str, str] = Field(max_length=200)
    dirs: list[str] = Field(max_length=2)


WORDS = {
    "outside": "is outside your runner's allowed_locations ([runner] in spectio.toml)",
    "not-found": "is not a directory your runner can read",
    "unreadable": "is not a directory your runner can read",
    "too-large": "holds files too large for your runner to send",
}


def _ask(app: FastAPI, owner_id: str, args: dict[str, Any], field: str) -> dict[str, Any]:
    """The owner's runner's answer, never another user's: `503 runner-offline` without one."""
    runner_id = online_runner(app.state, owner_id)
    if runner_id is None:
        raise offline("Your runner is not connected.")
    answer = app.state.channel.call(runner_id, "", "pipeline", args, TIMEOUT_S)
    if not answer.get("ok"):
        words = WORDS.get(str(answer.get("error")))
        if words is None:  # a runner from before this request answers `not-allowed`
            detail = "Your runner could not read the folder: update it, then connect it again."
            raise Problem(502, "runner-error", "Runner error", detail)
        raise Invalid(field, f"{args['path']} {words}")
    return dict(answer.get("result") or {})


def refuse(request: Request, location: str, field: str) -> None:
    """Central mode, a path: a route that would read the server's own disk refuses it."""
    if central(request) and location.startswith("/"):
        raise Invalid(field, "not supported for a folder that your runner reads")


def check(app: FastAPI, owner_id: str, path: str) -> None:
    """The launch's synchronous check of a folder: nothing is read."""
    _ask(app, owner_id, {"path": path, "files": False}, "workflow.location")


def _unreadable() -> Problem:
    return Problem(502, "runner-error", "Runner error", "The runner's answer is not readable.")


def _write(target: Path, found: _Snapshot) -> None:
    total = 0
    try:
        for name in found.dirs:
            (target / locations.check_pipeline_path(name)).mkdir(parents=True, exist_ok=True)
        for rel, encoded in found.files.items():
            file = target / locations.check_pipeline_path(rel)
            data = base64.b64decode(encoded, validate=True)
            total += len(data)
            if len(data) > MAX_FILE + 1 or total > MAX_TOTAL:
                raise _unreadable()
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
    except (ValueError, OSError):
        raise _unreadable() from None


@contextmanager
def fetched(
    app: FastAPI,
    owner_id: str,
    path: str,
    wanted: dict[str, str | None],
    field: str = "workflow.location",
) -> Iterator[tuple[Resolved, str | None]]:
    """The folder `path` of the owner's runner as a `Resolved` whose `directory` is the server's
    copy, and its commit. `wanted`: the launch's `params_file`, `main_script`, `workdir` and
    `workflow_profile`."""
    args = {"path": path, **{k: v for k, v in wanted.items() if v is not None}}
    try:
        found = _Snapshot.model_validate(_ask(app, owner_id, args, field))
    except ValidationError:
        raise _unreadable() from None
    with tempfile.TemporaryDirectory(prefix="runner-", dir=app.state.settings.data_dir) as tmp:
        name = Path(path).name or "pipeline"
        target = Path(tmp) / "pipeline"
        target.mkdir()
        _write(target, found)
        yield Resolved(path, None, "local", target, name), found.commit

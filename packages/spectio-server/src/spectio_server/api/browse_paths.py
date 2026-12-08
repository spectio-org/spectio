"""`GET /paths?path=`: one folder of the machine that will run a launch, for the launch form's
Browse and for checking a pasted path (next-wave T4, 2026-12-07; board Proposal-LaunchInputs-J).

The listing is the runner's, under its account (`spectio.runner.browse`, where the rules live):
in local mode the server's own, in the file pool with its timeout; in central mode the caller's
own runner over the channel (op `browse`), never another user's. The answer is checked against
`PathListing` here: the server trusts no runner's text. Problems: `422 path-not-allowed` (not an
absolute path), `403 path-outside` (out of the runner's roots, links and `..` resolved first),
`403 path-unreadable`, `404 not-found`, `503 runner-offline`.
"""

from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import ValidationError
from sqlalchemy import select

from spectio.runner import browse
from spectio_server import authz
from spectio_server.api.models import PathListing
from spectio_server.api.problems import Problem, not_found
from spectio_server.files.channel import offline
from spectio_server.files.pool import READ_TIMEOUT_S, Stalled
from spectio_server.store.schema import runners

router = APIRouter(dependencies=[Depends(authz.check_runner)])

OUTSIDE = (
    "Outside the folders the runner lists: its home, the runs root, its allowed locations"
    " and /scratch/<user>."
)


def _refusal(code: str) -> Problem:
    if code == "outside":
        return Problem(403, "path-outside", "Path outside the roots", OUTSIDE)
    if code == "unreadable":
        return Problem(403, "path-unreadable", "Path not readable", "The runner cannot read it.")
    if code == "not-found":
        return not_found("no such file or folder")
    return Problem(422, "path-not-allowed", "Path not allowed", "An absolute path, like /home/me.")


def _own_runner(request: Request) -> str:
    """The caller's most recent online runner: the one its launches run on."""
    principal: authz.Principal = request.state.principal
    state = request.app.state
    with state.writer.engine.connect() as conn:
        found = conn.execute(
            select(runners.c.id)
            .where(runners.c.owner_principal_id == principal.id)
            .order_by(runners.c.last_heartbeat_at.desc())
        ).scalars()
        for runner_id in found:
            if state.channel.online(runner_id):
                return str(runner_id)
    raise offline("Your runner is not connected.")


def _local(request: Request, path: str) -> dict[str, Any]:
    settings = request.app.state.settings

    def job() -> dict[str, Any]:
        allowed = browse.roots(settings.runs_root, settings.runner.allowed_locations)
        given = path or (allowed[0] if allowed else "")  # none: home
        return {**browse.browse(given, allowed), "roots": allowed}

    try:
        return dict(request.app.state.files.run(job, READ_TIMEOUT_S))
    except browse.Refused as exc:
        raise _refusal(exc.code) from None
    except Stalled as exc:
        raise Problem(503, "runner-offline", "File system not answering", str(exc)) from None


def _central(request: Request, path: str) -> dict[str, Any]:
    runner_id = _own_runner(request)
    # a browse is not about a run: the channel's run id is empty, the runner ignores it
    answer = request.app.state.channel.call(runner_id, "", "browse", {"path": path})
    if not answer.get("ok"):
        code = str(answer.get("error"))
        if code in ("outside", "unreadable", "not-found", "not-allowed"):
            raise _refusal(code)
        raise Problem(502, "runner-error", "Runner error", "The runner could not list that.")
    return dict(answer.get("result") or {})


@router.get("/paths", response_model=PathListing)
def list_path(request: Request, path: str = "") -> Any:
    """`path` as the launch's runner sees it: a file's size, or a folder's entries."""
    central = getattr(request.app.state, "central", None) is not None
    found = _central(request, path) if central else _local(request, path)
    try:
        return PathListing.model_validate(found)
    except ValidationError:
        detail = "The runner's answer is not readable."
        raise Problem(502, "runner-error", "Runner error", detail) from None

"""`GET /paths?path=`: one folder of the machine that will run a launch, for the launch form's
Browse and for checking a pasted path (next-wave T4, 2026-12-07; board Proposal-LaunchInputs-J).

The listing is the runner's, under its account (`spectio.runner.browse`, where the rules live):
in local mode the server's own, in the file pool with its timeout; in central mode the caller's
own runner over the channel (op `browse`), never another user's. The answer is checked against
`PathListing` here: the server trusts no runner's text. Problems: `422 path-not-allowed` (not an
absolute path), `403 path-outside` (out of the runner's roots, links and `..` resolved first),
`403 path-unreadable`, `404 not-found`, `503 runner-offline`.

Inputs K (2026-12-08) adds two reads through the same runner, roots and checks: `GET /paths:tree`
(a folder two levels down, names, kinds and sizes, at most 5,000 entries: the picker's counts and
a folder input's preview) and `POST /paths:sheet` (one sheet file, `.csv .tsv .yaml .yml .json`
only, at most 256 KB, parsed as nf-schema does and checked against the sheet's schema; its path
cells checked for existence within the roots). Their own problems: `422 not-a-sheet`,
`413 sheet-too-large`.

The inputs follow-ups (2026-12-08) add `GET /paths:writable`: whether the runner can write an
output folder or create it, answered from the deepest folder that exists, with the same roots and
walk; nothing is created at check time.
"""

from collections.abc import Callable
from pathlib import PurePosixPath
from typing import Any

import yaml
from fastapi import APIRouter, Depends, Request
from pydantic import ValidationError
from sqlalchemy import select

from spectio import sheets
from spectio.runner import browse, sheetread
from spectio_server import authz
from spectio_server.api import sheetcheck
from spectio_server.api.models import (
    PathListing,
    PathTree,
    PathWritable,
    RecentFolders,
    SheetCheck,
    SheetIn,
)
from spectio_server.api.problems import Problem, not_found
from spectio_server.files.channel import offline
from spectio_server.files.pool import READ_TIMEOUT_S, Stalled
from spectio_server.store.schema import (
    run_inputs,
    runner_commands,
    runners,
    runs,
    workflow_versions,
    workflows,
)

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
    if code == "not-a-sheet":
        detail = "Only a sheet is read: a .csv, .tsv, .yaml, .yml or .json file in UTF-8."
        return Problem(422, "not-a-sheet", "Not a sheet", detail)
    if code == "too-large":
        detail = f"The sheet is over {sheetread.SHEET_MAX // 1024} KB: it is not read here."
        return Problem(413, "sheet-too-large", "Sheet too large", detail)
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


def _local(request: Request, job: Callable[[list[str]], dict[str, Any]]) -> dict[str, Any]:
    settings = request.app.state.settings

    def run() -> dict[str, Any]:
        return job(browse.roots(settings.runs_root, settings.runner.allowed_locations))

    try:
        return dict(request.app.state.files.run(run, READ_TIMEOUT_S))
    except browse.Refused as exc:
        raise _refusal(exc.code) from None
    except Stalled as exc:
        raise Problem(503, "runner-offline", "File system not answering", str(exc)) from None


CODES = ("outside", "unreadable", "not-found", "not-allowed", "not-a-sheet", "too-large")


def _central(request: Request, op: str, args: dict[str, Any]) -> dict[str, Any]:
    runner_id = _own_runner(request)
    # a browse is not about a run: the channel's run id is empty, the runner ignores it
    answer = request.app.state.channel.call(runner_id, "", op, args)
    if not answer.get("ok"):
        code = str(answer.get("error"))
        if code in CODES:
            raise _refusal(code)
        raise Problem(502, "runner-error", "Runner error", "The runner could not list that.")
    return dict(answer.get("result") or {})


def _ask(
    request: Request, op: str, args: dict[str, Any], job: Callable[[list[str]], dict[str, Any]]
) -> dict[str, Any]:
    """`job` on the server's own runner (local mode), or `op` on the caller's (central mode)."""
    if getattr(request.app.state, "central", None) is not None:
        return _central(request, op, args)
    return _local(request, job)


def _checked(model: Any, found: dict[str, Any]) -> Any:
    try:
        return model.model_validate(found)
    except ValidationError:
        detail = "The runner's answer is not readable."
        raise Problem(502, "runner-error", "Runner error", detail) from None


@router.get("/paths", response_model=PathListing)
def list_path(request: Request, path: str = "") -> Any:
    """`path` as the launch's runner sees it: a file's size, or a folder's entries."""

    def job(allowed: list[str]) -> dict[str, Any]:
        given = path or (allowed[0] if allowed else "")  # none: home
        return {**browse.browse(given, allowed), "roots": allowed}

    return _checked(PathListing, _ask(request, "browse", {"path": path}, job))


@router.get("/paths:tree", response_model=PathTree)
def tree_path(request: Request, path: str) -> Any:
    """The folder `path` two levels down: what the picker counts and a folder input previews."""
    found = _ask(request, "tree", {"path": path}, lambda allowed: browse.tree(path, allowed))
    return _checked(PathTree, found)


@router.get("/paths:writable", response_model=PathWritable)
def writable_path(request: Request, path: str) -> Any:
    """Whether the runner can write the folder `path`, or create it: the Output card's check.
    The runner answers from the deepest folder that exists; it creates nothing (2026-12-08)."""
    found = _ask(
        request, "writable", {"path": path}, lambda allowed: browse.writable(path, allowed)
    )
    return _checked(PathWritable, found)


def _read(request: Request, path: str, columns: list[str]) -> dict[str, Any]:
    found = _ask(
        request,
        "sheet",
        {"path": path, "columns": columns},
        lambda allowed: sheetread.read_sheet(path, allowed, columns),
    )
    text, files = found.get("text"), found.get("files")
    if not isinstance(text, str) or not isinstance(files, list):
        raise Problem(502, "runner-error", "Runner error", "The runner's answer is not readable.")
    if len(text.encode()) > sheetread.SHEET_MAX:  # the server trusts no runner's text
        raise _refusal("too-large")
    return found


def _pep_table(request: Request, path: str) -> str:
    """The `sample_table` of a PEP project file, as an absolute path beside it."""
    text = str(_read(request, path, [])["text"])
    try:
        project = yaml.safe_load(text)
    except (yaml.YAMLError, RecursionError, ValueError):
        project = None
    table = project.get("sample_table") if isinstance(project, dict) else None
    if not isinstance(table, str) or not table.strip():
        detail = "A PEP project file names its table with sample_table."
        raise Problem(422, "not-a-sheet", "Not a sheet", detail)
    return sheets.cell_path(table.strip(), str(PurePosixPath(path).parent))


@router.post("/paths:sheet", response_model=SheetCheck)
def check_sheet(body: SheetIn, request: Request) -> Any:
    """One sheet of the launch's runner, read and checked: its rows, the schema's errors and the
    path cells that are missing (api inputs K)."""
    path, table = body.path, None
    if body.kind == "pep":
        path = table = _pep_table(request, body.path)
    schema = sheetcheck.schema_of(body.sheet_schema)
    found = _read(request, path, sheetcheck.path_columns(schema))
    result = sheetcheck.check(str(found.get("path") or path), str(found["text"]), schema)
    result["files"] = sheetcheck.files(found["files"], schema)
    result["size"] = found.get("size") or 0
    result["table"] = table
    return _checked(SheetCheck, result)


RECENT_RUNS = 5


def _folder(value: str) -> str:
    """A path parameter's folder: the value itself, or its parent when it names a file."""
    path = PurePosixPath(value)
    return str(path.parent if path.suffix else path)


@router.get("/paths:recent", response_model=RecentFolders)
def recent_paths(request: Request) -> Any:
    """The folders of the absolute paths the caller's last 5 launches on this runner took, for the
    picker's Recent list (inputs K): newest first, each once, with the pipeline's name."""
    principal: authz.Principal = request.state.principal
    query = (
        select(runs.c.id, runs.c.created_at, workflows.c.name, workflows.c.location)
        .select_from(runs.join(workflow_versions).join(workflows))
        .order_by(runs.c.created_at.desc())
        .limit(RECENT_RUNS)
    )
    if not principal.single:
        try:
            runner_id = _own_runner(request)
        except Problem:
            return {"items": []}
        on_runner = select(runner_commands.c.run_id).where(
            runner_commands.c.runner_id == runner_id, runner_commands.c.kind == "launch"
        )
        query = query.where(runs.c.owner_principal_id == principal.id, runs.c.id.in_(on_runner))
    items: list[dict[str, Any]] = []
    with request.app.state.writer.engine.connect() as conn:
        for run in conn.execute(query).fetchall():
            params = conn.execute(
                select(run_inputs.c.content)
                .where(run_inputs.c.run_id == run.id, run_inputs.c.kind == "params")
                .order_by(run_inputs.c.version.desc())
                .limit(1)
            ).scalar()
            values = params.values() if isinstance(params, dict) else []
            for value in values:
                if not isinstance(value, str) or not value.startswith("/") or len(value) > 4096:
                    continue
                folder = _folder(value)
                if folder != "/" and folder not in {i["path"] for i in items}:
                    name = run.name or run.location
                    items.append({"path": folder, "pipeline": name, "at": run.created_at})
    return {"items": items[:20]}

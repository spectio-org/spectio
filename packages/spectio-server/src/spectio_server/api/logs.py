"""`GET /runs/{id}/logs?source=`: the last 64 KiB of a run log (P1 Tasks 18 and 28; api §5;
architecture §13.7).

Sources: `head-out` and `head-err` (`.spectio/head.out`, `.spectio/head.err`), and `engine`, the
engine's run log: for Nextflow, `.spectio/nextflow.log`, where the head script points
`NXF_LOG_FILE` (P1 Task 28), else `.nextflow.log` (a run launched before, or one from a terminal,
`cli-observed`, which keeps its own); for Snakemake, the newest `.snakemake/log/*.log` last
written between the run's creation and its head's exit (else the run's end; a terminal run with
neither has none: CR-P3T30-05), in the directory the engine ran in, below
the launch's `workdir` when it has one: a
Resume's lineage root's, which every run of the lineage shares (P1 Task 30, CR-P3T30-03). The
launch directory is derived from the runs root and the run ID, never read from a row (dev-env
§15.3 req. 10), and must be private. A run started from a terminal (`cli-observed`, P1 Task 25)
is the exception: its launch directory is its pointer's, checked again as the scan checks it
(absolute, normalised, outside the runs root) and not itself required to be private (a project
directory is often group-writable); a refused log there is "log not readable" (req. 12).
Below it, the read is the confined walk of `files.confine`
(checking-scenarios §11.1): no symlink is followed, only a regular file of the user is read,
and it runs in the file pool with a timeout (req. 13). Anything refused or missing is
`404 log-not-found`; a launch directory that is gone is `410 log-cleaned`, but only when the runs
root is there and is the one the run's row records (compared, never opened), else `409
run-dir-unreachable`, which names the directory tried (FU-P3-81); a file system that does not
answer is `503 runner-offline`. Escape
sequences are removed from the text.

In central mode the server mounts no cluster file system: the same files are read through the
run owner's runner (`runner_routes`, `files.channel`), from the launch directory under the
runner's runs root, with the same tail and escape removal. The path is one of the above, never
the browser's. No runner online is `503 runner-offline`. A launch directory the runner does not
find is `410 log-cleaned` (there is no `409`: the server does not know the runner's runs root).

`?follow=true` streams the same file: its last 64 KiB, then each line appended, read once per
`POLL_S` in the file pool, until the run has ended (api §5). At most `MAX_FOLLOWS` follow streams
are open at once (dev-env §15.3 req. 14: "a session holds at most 4 follow streams of files");
until sessions are built (P1 Tasks 12 to 16), the local API is one session (inbox #86 rule 1),
so the cap is the server's, and a fifth is `429 rate-limited`.
"""

import asyncio
import os
import threading
from collections.abc import AsyncIterator, Callable, Iterable, Iterator
from contextlib import contextmanager
from datetime import datetime
from functools import partial
from pathlib import Path, PurePosixPath
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request
from fastapi.responses import PlainTextResponse, Response, StreamingResponse
from sqlalchemy import Connection, select
from starlette.concurrency import run_in_threadpool

from spectio.runner.observed import check_observed_launch_dir
from spectio_server import authz
from spectio_server.api.problems import Problem, not_found
from spectio_server.api.runs_read import read, run_row
from spectio_server.api.taskfiles import HEADERS, in_pool
from spectio_server.failure import dir_run_id, run_workdir
from spectio_server.files.confine import (
    MAX_READ,
    TAIL,
    NotAllowed,
    NotFound,
    Root,
    list_confined,
    open_confined,
    read_at,
    safe_rel,
    size_of,
)
from spectio_server.files.confine import tail as tail_of
from spectio_server.files.redact import strip_escapes
from spectio_server.files.taskfiles import HEAD_FILES, Cleaned, recorded_root, run_root
from spectio_server.projector.runs import TERMINAL
from spectio_server.runner_routes import LIST_MAX, decoded, owner_runner
from spectio_server.store.schema import runs

router = APIRouter(dependencies=[Depends(authz.check_run)])  # P4 §4: one check for the family

SPECTIO_LOG = PurePosixPath(".spectio/nextflow.log")
NEXTFLOW_LOG = PurePosixPath(".nextflow.log")
SMK_LOGS = PurePosixPath(".snakemake/log")
MAX_SMK_LOGS = 1000  # entries of `.snakemake/log` looked at
MTIME_SLACK_S = 0.1  # a file's mtime comes from a coarser clock than `datetime.now`
MAX_FOLLOWS = 4  # follow streams open at once (req. 14)
POLL_S = 1.0  # a followed file is read again after this


class Follows:
    """The follow streams open: a slot is taken before the response and given back when it
    ends, so streams that open together cannot pass the cap."""

    def __init__(self, cap: int = MAX_FOLLOWS) -> None:
        self.cap, self.open = cap, 0
        self._lock = threading.Lock()

    def take(self) -> bool:
        with self._lock:
            if self.open >= self.cap:
                return False
            self.open += 1
            return True

    def give(self) -> None:
        with self._lock:
            self.open -= 1


def _newest(
    logs_dir: PurePosixPath,
    entries: Iterable[tuple[str, float | None]],
    since: datetime,
    until: datetime | None,
) -> PurePosixPath:
    """The run's own Snakemake log (CR-P3T30-03): of the regular files of `.snakemake/log`
    (name, mtime), the newest `*.log` last written between the run's creation and its head's
    exit; the runs of a lineage share the directory. NotFound when there is none."""
    low = since.timestamp() - MTIME_SLACK_S
    high = None if until is None else until.timestamp() + MTIME_SLACK_S
    logs = [
        (mtime, name)
        for name, mtime in entries
        if name.endswith(".log")
        and mtime is not None
        and mtime >= low
        and (high is None or mtime <= high)
    ]
    if not logs:
        raise NotFound("no Snakemake log of this run yet")
    return logs_dir / max(logs)[1]


def _smk_logs(conn: Connection, run_id: str) -> PurePosixPath:
    """Where the run's Snakemake writes its logs, in its launch directory: below its `workdir`,
    the level the engine runs in (`headscript._run_dir`)."""
    workdir = run_workdir(conn, run_id)
    return SMK_LOGS if workdir is None else workdir / SMK_LOGS


def _until(row: Any) -> datetime | None:
    """When the head exited, else when the run ended: the latest its Snakemake log was written."""
    until: datetime | None = row.exited_at or row.ended_at
    if until is None and row.state in TERMINAL:
        raise NotFound("the run ended, but not when: its own log is not known")
    return until


def _not_launched(row: Any, owner: str) -> bool:
    return row.state in ("preparing", "queued", "cancelling") and owner == row.id


def _candidates(row: Any, source: str) -> list[PurePosixPath] | None:
    """The files that may hold the log, in order; None for a Snakemake engine log, which is
    found by listing `.snakemake/log`."""
    if source in HEAD_FILES:
        return [PurePosixPath(".spectio", HEAD_FILES[source])]
    if row.engine != "nextflow":
        return None
    return [NEXTFLOW_LOG] if row.origin == "cli-observed" else [SPECTIO_LOG, NEXTFLOW_LOG]


@contextmanager
def _launch_root(runs_root: Path, row: Any, source: str) -> Iterator[Root]:
    """The directory that holds the log: the run's launch directory under the runs root, or a
    terminal run's own (its `.spectio/` holds no head log: Spectio did not start its head).
    A run not launched yet, queued or cancelled before the runner's next tick, has no launch
    directory of its own (the runner loop makes it): that is `404 log-not-found`, not
    `410 log-cleaned`. A directory it reads from its lineage (a Resume) can still be gone."""
    if row.origin != "cli-observed":
        recorded = recorded_root(row.launch_dir, row.origin)
        owner = _launch_of(row, source)
        try:
            with run_root(runs_root, owner, "launch", recorded) as launch:
                yield launch
        except Cleaned:
            if not _not_launched(row, owner):
                raise
            raise NotFound(f"the run has not launched yet: no {source} log") from None
        return
    try:
        if source in HEAD_FILES:
            raise ValueError("a run started from a terminal has no head log")
        path = check_observed_launch_dir(runs_root, row.launch_dir or "")
        fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
    except (OSError, ValueError) as exc:
        raise NotAllowed(f"log not readable: {exc}") from None
    try:
        yield Root(fd, PurePosixPath(path))
    except NotAllowed as exc:
        raise NotAllowed(f"log not readable: {exc}") from None
    finally:
        os.close(fd)


def _launch_of(row: Any, source: str) -> str:
    """The run whose launch directory holds the log: a Snakemake engine log is in the lineage
    root's (CR-P3T30-03)."""
    return dir_run_id(row) if source not in HEAD_FILES and row.engine != "nextflow" else row.id


def _read(
    runs_root: Path, row: Any, source: str, smk_logs: PurePosixPath
) -> tuple[str, PurePosixPath, int]:
    """The log's tail, its path in the launch directory and its size."""
    with _launch_root(runs_root, row, source) as launch:
        candidates = _candidates(row, source)
        if candidates is None:
            until = _until(row)
            found = list_confined(launch, smk_logs, MAX_SMK_LOGS)
            files = [(e.name, e.mtime) for e in found.entries if e.type == "file"]
            candidates = [_newest(smk_logs, files, row.created_at, until)]
        for i, rel in enumerate(candidates):
            try:
                with open_confined(launch, rel) as f:
                    text = strip_escapes(tail_of(f, TAIL).decode("utf-8", "replace"))
                    return text, rel, size_of(f)
            except NotFound:
                if i == len(candidates) - 1:
                    raise
    raise NotFound(source)  # not reached: there is always one candidate


def _read_from(
    runs_root: Path, row: Any, source: str, rel: PurePosixPath, at: int
) -> tuple[int, bytes]:
    """The bytes of the log from `at` (at most MAX_READ), and where they start: from 0 when the
    file is now shorter (replaced)."""
    with _launch_root(runs_root, row, source) as launch, open_confined(launch, rel) as f:
        start = at if size_of(f) >= at else 0
        return start, read_at(f, start, MAX_READ)


# through the owner's runner (central mode)


def _ask(request: Request, row: Any, source: str, op: str, args: dict[str, Any]) -> dict[str, Any]:
    """One request to the runner of the run's owner, about the launch directory that holds the
    log."""
    state = request.app.state
    answer = state.channel.call(
        owner_runner(state, row.id), _launch_of(row, source), op, {"root": "launch", **args}
    )
    if answer["ok"]:
        return dict(answer["result"] or {})
    if answer.get("error") == "not-found":
        raise NotFound(f"no {source} log")
    if answer.get("error") == "not-allowed":
        raise NotAllowed("log not readable")
    raise Problem(502, "runner-error", "Runner error", "The runner could not read that.")


def _bytes(
    request: Request, row: Any, source: str, rel: PurePosixPath, offset: int, length: int
) -> tuple[bytes, int]:
    args = {"path": list(rel.parts), "offset": offset, "length": length}
    data, size = decoded(_ask(request, row, source, "read", args))
    return data[:length], size


def _runner_newest(
    request: Request, row: Any, source: str, smk_logs: PurePosixPath
) -> PurePosixPath:
    until = _until(row)
    listing = _ask(request, row, source, "list", {"path": list(smk_logs.parts), "cap": LIST_MAX})
    files = []
    for e in listing.get("entries", []):
        try:
            name, mtime = e["name"], float(e["mtime"])
            if e["type"] != "file" or len(safe_rel(name).parts) != 1:
                continue
        except (KeyError, TypeError, ValueError, NotAllowed):
            continue
        files.append((name, mtime))
    return _newest(smk_logs, files, row.created_at, until)


def _runner_read(
    request: Request, row: Any, source: str, smk_logs: PurePosixPath
) -> tuple[str, PurePosixPath, int]:
    """`_read` through the runner: the tail, the file and where the tail ends in it."""
    try:
        candidates = _candidates(row, source) or [_runner_newest(request, row, source, smk_logs)]
        for i, rel in enumerate(candidates):
            try:
                start = 0
                data, size = _bytes(request, row, source, rel, start, TAIL)
                if size > TAIL:
                    start = size - TAIL
                    data, size = _bytes(request, row, source, rel, start, TAIL)
                return strip_escapes(data.decode("utf-8", "replace")), rel, start + len(data)
            except NotFound:
                if i == len(candidates) - 1:
                    raise
    except NotFound:
        try:  # the file, or the whole launch directory?
            _ask(request, row, source, "list", {"path": [], "cap": 1})
        except NotFound:
            if _not_launched(row, _launch_of(row, source)):
                raise NotFound(f"the run has not launched yet: no {source} log") from None
            raise Cleaned("the run's launch directory is gone from its runner") from None
        raise
    raise NotFound(source)  # not reached: there is always one candidate


def _runner_read_from(
    request: Request, row: Any, source: str, rel: PurePosixPath, at: int
) -> tuple[int, bytes]:
    data, size = _bytes(request, row, source, rel, at, MAX_READ)
    if size >= at:
        return at, data
    return 0, _bytes(request, row, source, rel, 0, MAX_READ)[0]


def _by_runner(job: Callable[[], Any]) -> Any:
    """`job()`, its refusals mapped to the problems `in_pool` gives them for a run log."""
    try:
        return job()
    except Cleaned as exc:
        raise Problem(410, "log-cleaned", "Cleaned", str(exc)) from None
    except (NotFound, NotAllowed) as exc:
        raise not_found(str(exc), "log-not-found") from None


def _central(request: Request, row: Any) -> bool:
    """Whether the run's files are on its owner's runner, not on this server. A run started
    from a terminal is not carried by the channel: it is one this server saw itself."""
    return request.app.state.central is not None and row.origin != "cli-observed"


def _ended(request: Request, run_id: str) -> bool:
    with read(request) as conn:
        state = conn.execute(select(runs.c.state).where(runs.c.id == run_id)).scalar()
    return state is None or state in TERMINAL


async def _follow(
    request: Request, row: Any, source: str, rel: PurePosixPath, at: int
) -> AsyncIterator[str]:
    """Each line appended after `at`, until the run has ended (then the rest, whole)."""
    runs_root = request.app.state.settings.runs_root
    pending = b""
    while True:
        ended = await run_in_threadpool(_ended, request, row.id)
        try:
            if _central(request, row):
                start, data = await run_in_threadpool(
                    _by_runner, partial(_runner_read_from, request, row, source, rel, at)
                )
            else:
                start, data = await run_in_threadpool(
                    in_pool, request, lambda at=at: _read_from(runs_root, row, source, rel, at)
                )
        except Problem:  # gone or not answering: the stream ends
            return
        pending, at = (b"" if start < at else pending) + data, start + len(data)
        cut = len(pending) if ended or len(pending) >= MAX_READ else pending.rfind(b"\n") + 1
        if cut:
            yield strip_escapes(pending[:cut].decode("utf-8", "replace"))
            pending = pending[cut:]
        if ended:
            return
        await asyncio.sleep(POLL_S)


class _Followed(StreamingResponse):
    """Gives its follow slot back when the response ends, even if its body never starts."""

    def __init__(self, follows: Follows, body: AsyncIterator[str]) -> None:
        super().__init__(body, media_type="text/plain; charset=utf-8", headers=HEADERS)
        self.follows = follows

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            self.follows.give()


@router.get("/runs/{run_id}/logs", response_class=PlainTextResponse)
def run_log(
    request: Request,
    run_id: str,
    source: Literal["head-out", "head-err", "engine"] = "engine",
    follow: bool = False,
) -> Response:
    with read(request) as conn:
        row = run_row(conn, run_id)
        smk_logs = _smk_logs(conn, run_id)
    runs_root = request.app.state.settings.runs_root
    follows: Follows = request.app.state.follows
    if follow and not follows.take():
        raise Problem(
            429, "rate-limited", "Too many streams", f"At most {MAX_FOLLOWS} logs follow at once."
        )
    try:
        if _central(request, row):
            text, rel, size = _by_runner(lambda: _runner_read(request, row, source, smk_logs))
        else:
            text, rel, size = in_pool(
                request, lambda: _read(runs_root, row, source, smk_logs), refused_missing=True
            )
    except BaseException:
        if follow:
            follows.give()
        raise
    if not follow:
        return PlainTextResponse(text, media_type="text/plain; charset=utf-8", headers=HEADERS)

    async def body() -> AsyncIterator[str]:
        yield text
        async for more in _follow(request, row, source, rel, size):
            yield more

    return _Followed(follows, body())

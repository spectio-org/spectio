"""`GET /admin/health` (admin-and-operations.md §3.5): what this server can say about itself from
what it already holds, for an instance admin. The probes of a platform are `health.py`.

Each check has a fixed ID and answers `ok`, `warning`, `error` or `unknown` (it could not be made,
never shown as `ok`), a sentence, when it was made, and what to do when it is not `ok`. Checks run
beside each other in threads, never on the event loop and never as writer jobs; each that reads the
database or a file system has its own small `FilePool`, so a hung one answers `unknown` after
`TIMEOUT_S` and holds back no other. No engine, scheduler or cluster command is run.

The answer names three directories of the server (the database's, the data directory, the runs
root), and only in the check that is about each: an admin needs to know where to free space. It
names no host, secret, connection string, variable or file content.
"""

import asyncio
import logging
import shutil
import time
from collections.abc import Callable
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from spectio_server import authz, health
from spectio_server.api import models
from spectio_server.files.pool import FilePool, Stalled
from spectio_server.store.schema import runners

router = APIRouter(dependencies=[Depends(authz.check_admin)])
log = logging.getLogger(__name__)

TIMEOUT_S = 2.0
GIB = 1024**3
DISK_WARN = 10 * GIB  # assumed: §3.5 gives no threshold
DISK_ERROR = GIB
RUNNER_GRACE_S = 90.0  # 3 heartbeats after a start (§3.2): a runner has not polled yet

Outcome = tuple[str, str, str | None]  # state, sentence, what to do
RESTART = "Restart spectio serve; its log says why."


def _size(n: int) -> str:
    return f"{n / (1024 * GIB):.1f} TiB" if n >= 1024 * GIB else f"{n / GIB:.1f} GiB"


def database(state: Any) -> Outcome:
    started = time.monotonic()
    reason = health.ready_reason(state.writer.engine)
    ms = (time.monotonic() - started) * 1000
    if reason == health.UNREACHABLE:
        return "error", "The database cannot be read.", "Check its disk and the server log."
    if reason is not None:
        return (
            "error",
            f"The {reason}.",
            "Run the release that migrated this database, or restore a backup.",
        )
    return "ok", f"Answered in {ms:.0f} ms; its schema is supported.", None


def background(state: Any) -> Outcome:
    """The writer, and the threads `spectio serve` starts (`serve.started`)."""
    threads = getattr(state, "threads", None)
    stopped = [t.name for t in threads or () if not t.is_alive()]
    if not state.writer.alive:
        stopped.insert(0, "spectio-writer")
    if stopped:
        return "error", f"Stopped: {', '.join(stopped)}.", RESTART
    if threads is None:
        return (
            "unknown",
            "The writer runs; this server started no other thread to check.",
            "Start the server with spectio serve.",
        )
    return "ok", f"The writer and {len(threads)} other threads are running.", None


def disk(path: Path) -> Outcome:
    """Free space on the file system of `path`; a quota is not read."""
    try:
        usage = shutil.disk_usage(path)
    except OSError:
        return "unknown", f"{path} cannot be read.", f"Check that {path} exists and is mounted."
    said = f"{_size(usage.free)} free of {_size(usage.total)}."
    if usage.free >= DISK_WARN:
        return "ok", said, None
    state = "error" if usage.free < DISK_ERROR else "warning"
    return state, said, f"Free space on the file system of {path}."


def runner_check(state: Any) -> Outcome:
    """The users' runners (central mode), revoked and never connected ones left out."""
    with state.writer.engine.connect() as conn:
        ids = (
            conn.execute(
                select(runners.c.id).where(runners.c.status.not_in(("revoked", "pending")))
            )
            .scalars()
            .all()
        )
    if not ids:
        return "ok", "No runner is connected to this instance.", None
    offline = sum(not state.channel.online(i) for i in ids)
    if not offline:
        return "ok", f"All {len(ids)} runners are online.", None
    if time.monotonic() - state.started < RUNNER_GRACE_S:
        return (
            "unknown",
            "The server has just started: runners have not all polled yet.",
            "Check again in a minute.",
        )
    return (
        "error" if offline == len(ids) else "warning",
        f"{offline} of {len(ids)} runners offline.",
        "Ask each owner to start their runner, or revoke it.",
    )


def accounting(state: Any) -> Outcome:
    """What the last `sacct` call of this process did; none is made here."""
    last = state.accounting.last_call
    if last is None:
        return (
            "unknown",
            "sacct has not been asked since the server started.",
            "It is asked when a SLURM run's tasks are read; check again after one.",
        )
    at, answered = last
    minutes = int((time.time() - at) // 60)
    if answered:
        return "ok", f"sacct answered {minutes} min ago.", None
    return (
        "warning",
        f"The last sacct call, {minutes} min ago, gave no answer.",
        "Check slurmdbd, and the server log.",
    )


def _checks(request: Request) -> list[tuple[str, str, Callable[[], Outcome], bool]]:
    """(ID, name, check, whether it may hang) of each check that applies here."""
    state = request.app.state
    settings = state.settings
    db_dir = Path(state.writer.engine.url.database).parent
    found: list[tuple[str, str, Callable[[], Outcome], bool]] = [
        ("database", "Database", partial(database, state), True),
        ("background-threads", "Background threads", partial(background, state), False),
        ("database-disk", "Database disk", partial(disk, db_dir), True),
        ("data-disk", "Data directory", partial(disk, settings.data_dir), True),
        ("runs-disk", "Runs directory", partial(disk, settings.runs_root), True),
    ]
    if state.central is not None:
        found.append(("runners", "Runners", partial(runner_check, state), True))
    if state.accounting.enabled:
        found.append(("accounting", "SLURM accounting", partial(accounting, state), False))
    return found


def _run(pool: FilePool | None, check: Callable[[], Outcome]) -> Outcome:
    try:
        return check() if pool is None else pool.run(check, TIMEOUT_S)
    except Stalled:
        return (
            "unknown",
            f"Not checked: no answer within {TIMEOUT_S:g} s.",
            "Check the server's file systems and database.",
        )
    except Exception:  # one broken check never takes the others with it
        log.exception("health check failed")
        return "unknown", "Not checked: the check failed.", "See the server log."


@router.get("/admin/health", response_model=models.AdminHealth)
async def admin_health(request: Request) -> dict[str, Any]:
    pools: dict[str, FilePool] = request.app.state.health_pools

    async def one(
        check_id: str, name: str, check: Callable[[], Outcome], may_hang: bool
    ) -> dict[str, Any]:
        pool = pools.setdefault(check_id, FilePool(1, 2)) if may_hang else None
        state, summary, action = await asyncio.to_thread(_run, pool, check)
        return {
            "id": check_id,
            "name": name,
            "state": state,
            "summary": summary,
            "action": action,
            "checked_at": datetime.now(UTC).isoformat(),
        }

    return {"checks": await asyncio.gather(*(one(*c) for c in _checks(request)))}

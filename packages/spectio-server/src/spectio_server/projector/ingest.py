"""Ingest a spool batch and a head report: api §8.1, §8.2 and §14.1 (P1 Task 4).

Both run on the writer thread, in its transaction (P1 Assumption 11): `ingest` appends the new
events to the log, projects them, and stores the cursor and the drop counts; the run's
`projected_seq` therefore always equals its `last_seq`. Event IDs make a replay a no-op.
"""

import logging
from collections import Counter
from typing import Any

from pydantic import ValidationError
from sqlalchemy import Connection, select, update
from sqlalchemy.exc import OperationalError

from spectio.runner.types import HeadReport, SpoolBatch
from spectio.text import hide_snakemake_commands, strip_escapes
from spectio_sdk.events import UnknownEventType, parse_data
from spectio_server.projector import nextflow, snakemake
from spectio_server.projector.runs import (
    ENGINE_ENDED,
    IN_CHUNK,
    MAX_FAILURE_MESSAGE,
    Projection,
    failure_json,
)
from spectio_server.stages.freeze import StageSources
from spectio_server.store.schema import events, launches, runs, spool_cursors, spool_drops

# Classes of a head that ended with no terminal engine event: its open attempts failed (§7.1).
HEAD_FAILURES = frozenset({"head_lost", "engine_fault"})

log = logging.getLogger(__name__)

# A head report's failure message, as stored: the runner's `_fail` cap, enforced here too, since
# the server trusts no runner's text (SEC-NFERR-03)


def load_cursor(conn: Connection, launch_id: str) -> dict[str, int]:
    """The launch's spool cursor, as `read_spool` takes it."""
    rows = conn.execute(
        select(spool_cursors.c.file, spool_cursors.c.offset).where(
            spool_cursors.c.launch_id == launch_id
        )
    ).all()
    return {file: offset for file, offset in rows}


def ingest(
    conn: Connection,
    launch_id: str,
    batch: SpoolBatch,
    sources: StageSources | None = None,
    queue_watched: bool = False,
) -> None:
    """Log and project the batch's new events, then store its cursor and drops.

    An event already in the log (same run, same event ID) is skipped. Its data is checked
    against the allow-list again before it is stored, so a forbidden field never reaches the
    log whoever built the batch (P1 Assumption 3); data that fails is dropped and counted
    `invalid`. Each event is logged and projected in its own savepoint: one whose projection
    raises is rolled back, dropped and counted `projection_error`, so it never holds back the
    cursor (dev-env §15.3 req. 6), and is logged with its traceback. A database
    `OperationalError` (disk full, I/O error) propagates, so the batch rolls back and the cursor
    stays. Raises ValueError, and writes nothing, when an event is of another run or launch.
    """
    p = Projection.load(conn, launch_id)
    p.sources = sources
    p.queue_watched = queue_watched
    if any(e.run != p.run_id or e.launch != p.launch_n for e in batch.events):
        raise ValueError(f"the batch holds an event of another run or launch than {launch_id}")
    seen = _logged(conn, p.run_id, [e.id for e in batch.events])
    drops = Counter(batch.drops)
    for event in batch.events:
        if event.id in seen:
            continue
        seen.add(event.id)
        try:
            data = parse_data(event)
        except (ValidationError, UnknownEventType):
            drops["invalid"] += 1
            continue
        kept = (p.last_seq, p.state, p.head_state, Counter(p.dropped))
        p.event_time = event.time
        savepoint = conn.begin_nested()
        try:
            p.log(
                f"spectio.engine.{event.type}",
                data.model_dump(mode="json", by_alias=True, exclude_unset=True),
                event_id=event.id,
                source=event.producer,
                source_seq=event.seq,
                engine_time=event.time,
            )
            if p.state != "awaiting_review":  # a late event never passes a gate (T12)
                p.move("running")  # the first engine event starts a queued run (api §7.1)
            engine, hook = event.type.split(".", 1)
            if engine == "nextflow":
                nextflow.project(p, hook, data)
            else:
                snakemake.project(p, data, hook)
        except OperationalError:
            raise  # a storage fault: the whole batch rolls back and the cursor stays
        except Exception:
            log.exception("event %s of %s not projected", event.id, p.run_id)
            savepoint.rollback()
            p.last_seq, p.state, p.head_state, p.dropped = kept
            drops["projection_error"] += 1
            continue
        savepoint.commit()
    drops.update(p.dropped)  # paths from events not kept (P1 Task 28, req. 13)
    _store_cursor(conn, launch_id, batch.cursor, drops)
    p.finish()


def apply_head_report(conn: Connection, launch_id: str, report: HeadReport) -> None:
    """Record what the runner saw of the head, and move the run (api §7.1, P1 Assumption 15).

    A running head starts a queued run. A failure fails a queued or running run: a launch that
    could not start, or a head that ended with no terminal engine event (`head_lost`,
    `engine_fault`), whose running attempts then fail with class `head_lost` and whose pending
    or submitted ones are aborted. A head that ends
    while the run is `cancelling` makes it `cancelled`. A Snakemake head's exit code ends its
    launch (P1 Assumption 16), even when the report also carries a `head_lost` or `engine_fault`
    failure: a Snakemake head never writes a terminal engine event (CR-P3T05-01). A Snakemake run
    started from a terminal has no exit code: its spool ends it (inbox #113). A terminal
    run does not move, and the engine's own end (`head_state` set by `onFlowComplete`) is kept.
    A report that carries the end of the head's output (`output_tail`) quotes it in the run's
    failure message when that is the engine fault with no message of its own (`NO_MESSAGE`).
    """
    p = Projection.load(conn, launch_id)
    values: dict[str, Any] = {}
    if p.head_state not in ENGINE_ENDED:
        values["head_state"] = report.state
    if report.native_id is not None:
        values["head_native_id"] = report.native_id
    if report.exit_code is not None:
        values["exit_code"] = report.exit_code
    p.set_launch(**values)
    if report.ended:  # the first end is kept (api §8.2)
        conn.execute(
            update(launches)
            .where(launches.c.id == launch_id, launches.c.exited_at.is_(None))
            .values(exited_at=p.now)
        )
    failure = report.failure
    if p.state == "cancelling" and report.ended:
        p.end_launch()
        p.move("cancelled")
    elif (
        report.ended
        and report.exit_code is not None
        and (failure is None or failure.class_ in HEAD_FAILURES)
        and snakemake.drives(p)
    ):  # a Snakemake head never writes a terminal event: its exit code wins (CR-P3T05-01)
        snakemake.head_exit(p, report.exit_code, _own_message(report))
    elif (
        report.ended
        and report.exit_code is None
        and (failure is None or failure.class_ in HEAD_FAILURES)
        and snakemake.drives(p)
        and snakemake.from_terminal(p)
    ):  # a terminal run has no exit code: its spool ends it (CR-P3T25-01, inbox #113)
        snakemake.spool_end(p)
    elif failure is not None and p.state in ("queued", "running"):
        if failure.class_ in HEAD_FAILURES:
            # a job only submitted never ran: the head's end aborts it, it did not fail
            # (minikube, 2026-12-07); one that ran was cut with the head
            p.end_launch("aborted", states=("pending", "submitted"))
            p.end_launch("failed", "head_lost")
        else:
            p.end_launch()
        message = strip_escapes(failure.message)[:MAX_FAILURE_MESSAGE]  # SEC-NFERR-03
        p.move("failed", failure_json(failure.class_, message, failure.task_id))
    elif report.state == "running" and not report.ended and p.state != "awaiting_review":
        p.move("running")
    if report.output_tail:  # the head's output, for a run the engine failed with no more (T1)
        _quote_head_output(p, report.output_tail)
    p.finish()


def _quote_head_output(p: Projection, tail: str) -> None:
    """The run's failure message, once the head report carries the end of the head's output: a
    failure that is exactly the projector's `NO_MESSAGE` — the engine ended with no culprit task
    and no message of its own — quotes it, as `ended_failure` does on the runner (T1, 2026-12-08).
    A run with a culprit task or a real engine message keeps it; the tail is stripped and capped
    again, as the server trusts no runner's text (SEC-NFERR-03)."""
    failure = p.conn.execute(select(runs.c.failure).where(runs.c.id == p.run_id)).scalar_one()
    if not isinstance(failure, dict) or failure.get("class") != "engine_fault":
        return
    if failure.get("message") != nextflow.NO_MESSAGE:
        return
    message = nextflow.NO_MESSAGE + " Its last lines:\n" + strip_escapes(tail)
    failure["message"] = message[:MAX_FAILURE_MESSAGE]
    p.conn.execute(update(runs).where(runs.c.id == p.run_id).values(failure=failure))


def _own_message(report: HeadReport) -> str | None:
    """The runner's own `engine_fault` message of a head report — for a Snakemake head, the end
    of the engine's output when no job failed (#352) — capped and stripped again: the server
    trusts no runner's text (SEC-NFERR-03). Its Snakemake commands are hidden here too, so a
    runner that forgets cannot leak them (SEC-SMKFAIL-03). None when the report carries none."""
    if report.failure is None or report.failure.class_ != "engine_fault":
        return None
    message = hide_snakemake_commands(strip_escapes(report.failure.message)[:MAX_FAILURE_MESSAGE])
    return message or None


def _logged(conn: Connection, run_id: str, event_ids: list[str]) -> set[str]:
    found: set[str] = set()
    for i in range(0, len(event_ids), IN_CHUNK):
        chunk = event_ids[i : i + IN_CHUNK]
        found.update(
            conn.execute(
                select(events.c.event_id).where(
                    events.c.run_id == run_id, events.c.event_id.in_(chunk)
                )
            ).scalars()
        )
    return found


def _store_cursor(
    conn: Connection, launch_id: str, cursor: dict[str, int], drops: Counter[str]
) -> None:
    """Upsert each cursor offset; add each drop count (they are per read)."""
    for file, offset in cursor.items():
        key = (spool_cursors.c.launch_id == launch_id) & (spool_cursors.c.file == file)
        if not conn.execute(update(spool_cursors).where(key).values(offset=offset)).rowcount:
            conn.execute(
                spool_cursors.insert().values(launch_id=launch_id, file=file, offset=offset)
            )
    for reason, n in drops.items():
        if n <= 0:
            continue
        key = (spool_drops.c.launch_id == launch_id) & (spool_drops.c.reason == reason)
        added = update(spool_drops).where(key).values(count=spool_drops.c.count + n)
        if not conn.execute(added).rowcount:
            conn.execute(spool_drops.insert().values(launch_id=launch_id, reason=reason, count=n))

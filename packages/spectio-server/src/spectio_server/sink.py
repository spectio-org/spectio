"""The server's side of the runner (P1 Task 11): `StoreSink` implements `RunnerSink` through the
one writer, so that the runner never imports the server (architecture §6).

Launch directories are derived from the runs root and the run ID, never read from a row
(dev-env §15.3 req. 10), except for a run started from a terminal (`cli-observed`, architecture
§13.8), whose launch directory is its pointer's: checked again lexically here and resolved by
the runner at every read (req. 12, SEC-P3T25-01). A
`runner_commands` row is leased for `LEASE` and delivered again once
the lease runs out; the runner loop makes a second delivery harmless (P1 Task 9).
"""

import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, TypeVar, cast, get_args

from sqlalchemy import Connection, Row, and_, or_, select, update

from spectio.runner.observed import ObservedRun, lexical_launch_dir, runs_roots
from spectio.runner.rundir import run_paths
from spectio.runner.types import (
    Command,
    Engine,
    HeadReport,
    LaunchRef,
    SpoolBatch,
    TerminalHead,
)
from spectio_server.files.pool import FilePool
from spectio_server.preparing import HEAD_STEPS
from spectio_server.projector.ingest import apply_head_report, ingest, load_cursor
from spectio_server.projector.runs import ENGINE_ENDED, TERMINAL
from spectio_server.stages.freeze import StageSources
from spectio_server.store.runs import EngineConflict, insert_observed_run
from spectio_server.store.schema import (
    launches,
    runner_commands,
    runs,
    workflow_versions,
    workflows,
)
from spectio_server.store.writer import Writer, note_change

log = logging.getLogger(__name__)

LEASE = timedelta(seconds=60)
ENGINES = get_args(Engine)

T = TypeVar("T")


class NotOwner(Exception):
    """A runner named a command, launch or run that is not its owner's (P4 §3 rule 4): refused,
    and nothing is written."""


class StoreSink:
    def __init__(
        self,
        writer: Writer,
        runs_root: Path,
        overlays: Path | None = None,
        data_dir: Path | None = None,
        files: FilePool | None = None,
        queue_watched: bool = False,
        central: bool = False,
    ) -> None:
        self.writer = writer
        # Central mode (P4 §3): the server's own runner leases and reads nothing; each user's
        # runner does, through the `*_for` methods, scoped to its owner.
        self.central = central
        self.queue_watched = queue_watched  # `squeue` is configured: the stall watch is on (#385)
        self.runs_root = runs_root
        self._roots = runs_roots(runs_root)  # once: `_ref` runs on the writer (SEC-P3T25-01)
        # stage sources (P1 Task 27), read in the file pool when there is one (SEC-P3T27-03)
        self.sources = StageSources(overlays, runs_root, data_dir, files, central)

    def _do(self, fn: Callable[[Connection], T]) -> T:
        return self.writer.submit(fn).result()

    def lease_commands(self) -> list[Command]:
        return [] if self.central else self._do(self._lease)

    def lease_for(self, runner_id: str, owner: str) -> list[Command]:
        """The due commands of `owner`'s runs, leased to `runner_id`: a runner's poll."""
        return self._do(lambda conn: self._lease(conn, owner, runner_id))

    def ack_for(self, owner: str, runner_id: str, command_id: str, ok: bool) -> None:
        """Answer a command this runner holds a lease on; `NotOwner` for any other."""

        def write(conn: Connection) -> None:
            row = conn.execute(
                select(
                    runner_commands.c.runner_id, runner_commands.c.state, runs.c.owner_principal_id
                )
                .join(runs, runs.c.id == runner_commands.c.run_id)
                .where(runner_commands.c.id == command_id)
            ).first()
            if (
                row is None
                or row.owner_principal_id != owner
                or row.runner_id != runner_id
                or row.state != "leased"
            ):
                raise NotOwner(command_id)
            _answer(conn, command_id, ok)

        self._do(write)

    def launches_for(self, owner: str) -> list[LaunchRef]:
        return self._do(lambda conn: self._active(conn, owner))

    def cursor_for(self, owner: str, launch_id: str) -> dict[str, int]:
        def read(conn: Connection) -> dict[str, int]:
            _own_launch(conn, owner, launch_id)
            return load_cursor(conn, launch_id)

        return self._do(read)

    def ingest_for(self, owner: str, launch_id: str, batch: SpoolBatch) -> None:
        """What a runner uploads for one launch of its owner. An event that names another run is
        refused whole: the batch is a single transaction, so nothing of it is written."""

        def write(conn: Connection) -> None:
            run_id = _own_launch(conn, owner, launch_id)
            if any(event.run != run_id for event in batch.events):
                raise NotOwner(launch_id)
            ingest(conn, launch_id, batch, self.sources, self.queue_watched)

        self._do(write)

    def head_report_for(self, owner: str, launch_id: str, report: HeadReport) -> None:
        def write(conn: Connection) -> None:
            self._apply_head(conn, _own_launch(conn, owner, launch_id), launch_id, report)

        self._do(write)

    def ack(self, command_id: str, ok: bool, detail: str | None) -> None:
        if detail:
            log.info("command %s: %s", command_id, detail)
        self._do(lambda conn: _answer(conn, command_id, ok))

    def active_launches(self) -> list[LaunchRef]:
        return [] if self.central else self._do(lambda conn: self._active(conn, None))

    def _active(self, conn: Connection, owner: str | None) -> list[LaunchRef]:
        """The launches of every run that has not ended, and of every head not yet reported
        ended: a run can end (its engine's own end, a cancel) before its head, which the runner
        keeps watching, or `forget` would drop a SIGKILL still due (CR-P3T09-R5-03)."""
        head_left = launches.c.head_native_id.is_not(None) & launches.c.exited_at.is_(None)
        # A run that went on past a gate has a later launch, which owns the head files now: the
        # earlier one, whose head ended, is not watched, or a restart would adopt it from them.
        later = launches.alias("later")
        superseded = (
            select(later.c.id)
            .where(later.c.run_id == launches.c.run_id, later.c.n > launches.c.n)
            .exists()
        )
        active = and_(runs.c.state.not_in(TERMINAL), ~superseded)
        query = _launch_query().where(or_(active, head_left))
        if owner is not None:
            query = query.where(runs.c.owner_principal_id == owner)
        return [ref for row in conn.execute(query) if (ref := self._ref(row)) is not None]

    def cursor(self, launch_id: str) -> dict[str, int]:
        return self._do(lambda conn: load_cursor(conn, launch_id))

    def ingest(self, launch_id: str, batch: SpoolBatch) -> None:
        self._do(lambda conn: ingest(conn, launch_id, batch, self.sources, self.queue_watched))

    def head_report(self, launch_id: str, report: HeadReport) -> None:
        def write(conn: Connection) -> None:
            query = select(launches.c.run_id).where(launches.c.id == launch_id)
            self._apply_head(conn, conn.execute(query).scalar_one(), launch_id, report)

        self._do(write)

    def _apply_head(
        self, conn: Connection, run_id: str, launch_id: str, report: HeadReport
    ) -> None:
        apply_head_report(conn, launch_id, report)
        step = HEAD_STEPS.get(report.step or "")
        if report.ended:
            self.writer.head_steps.pop(run_id, None)
        elif step is not None and self.writer.head_steps.get(run_id) != step:
            self.writer.head_steps[run_id] = step
            note_change(conn, run_id)

    def add_observed(self, run: ObservedRun) -> bool:
        return self._do(lambda conn: self._add_observed(conn, run))

    def _add_observed(self, conn: Connection, run: ObservedRun) -> bool:
        found = conn.execute(
            select(runs.c.origin, runs.c.state).where(runs.c.id == run.run_id)
        ).one_or_none()
        if found is None:
            try:
                insert_observed_run(conn, run, datetime.now(UTC))
            except EngineConflict as exc:
                log.warning("pointer %s skipped: %s", run.run_id, exc)
            return False
        if found.origin != "cli-observed":  # the index holds it as a driven run: it wins
            log.warning("pointer %s names a run Spectio launched: skipped", run.run_id)
            return False
        return found.state in TERMINAL

    def _lease(
        self, conn: Connection, owner: str | None = None, runner_id: str | None = None
    ) -> list[Command]:
        now = datetime.now(UTC)
        due = or_(
            runner_commands.c.state == "pending",
            and_(runner_commands.c.state == "leased", runner_commands.c.lease_until < now),
        )
        query = select(runner_commands).where(due)
        if owner is not None:  # a runner gets its owner's commands only (P4 §3 rule 4)
            query = query.join(runs, runs.c.id == runner_commands.c.run_id).where(
                runs.c.owner_principal_id == owner
            )
        found = conn.execute(query.order_by(runner_commands.c.created_at)).all()
        refs = {
            row.id: self._ref(row)
            for row in conn.execute(
                _launch_query().where(launches.c.id.in_({c.launch_id for c in found}))
            )
        }
        commands = []
        for row in found:
            ref = refs.get(row.launch_id)
            if ref is None:  # no launch, or one the runner cannot run: never delivered
                values: dict[str, Any] = {"state": "failed"}
                if (cleared := _cleared(row.payload)) is not None:
                    values["payload"] = cleared
            else:
                values = {"state": "leased", "lease_until": now + LEASE}
                if runner_id is not None:
                    values["runner_id"] = runner_id
                commands.append(Command(row.id, row.kind, ref, row.payload or {}))
            conn.execute(
                update(runner_commands)
                .where(runner_commands.c.id == row.id)
                .values(attempts=runner_commands.c.attempts + 1, **values)
            )
        return commands

    def _ref(self, row: Row[Any]) -> LaunchRef | None:
        if row.engine not in ENGINES:
            log.warning("launch %s: engine %r is not one the runner runs", row.id, row.engine)
            return None
        if row.origin == "cli-observed":
            return self._terminal_ref(row)
        return LaunchRef(
            launch_id=row.id,
            run_id=row.run_id,
            launch_n=row.n,
            engine=cast(Engine, row.engine),
            launch_dir=run_paths(self.runs_root, row.run_id).launch_dir,
            native_id=row.head_native_id,
            engine_ended=row.engine == "nextflow" and row.head_state in ENGINE_ENDED,
        )

    def _terminal_ref(self, row: Row[Any]) -> LaunchRef | None:
        """A run started from a terminal: its pointer's launch directory, refused if it no longer
        passes the scan's lexical check, and its head's PID fields; never a native ID. No file is
        touched here, on the writer: the runner checks the directory resolved (SEC-P3T25-01)."""
        try:
            launch_dir = lexical_launch_dir(self._roots, row.run_launch_dir or "")
        except ValueError as exc:
            log.warning("run %s from a terminal not read: %s", row.run_id, exc)
            return None
        if None in (row.head_host, row.pid, row.pid_start_time, row.host_boot_id):
            return None
        return LaunchRef(
            launch_id=row.id,
            run_id=row.run_id,
            launch_n=row.n,
            engine=cast(Engine, row.engine),
            launch_dir=launch_dir,
            terminal=TerminalHead(row.head_host, row.pid, row.pid_start_time, row.host_boot_id),
        )


def _launch_query() -> Any:
    return (
        select(
            launches.c.id,
            launches.c.run_id,
            launches.c.n,
            launches.c.head_native_id,
            launches.c.head_state,
            launches.c.pid,
            launches.c.pid_start_time,
            launches.c.host_boot_id,
            launches.c.head_host,
            runs.c.origin,
            runs.c.launch_dir.label("run_launch_dir"),
            workflows.c.engine,
        )
        .join(runs, runs.c.id == launches.c.run_id)
        .join(workflow_versions, workflow_versions.c.id == runs.c.workflow_version_id)
        .join(workflows, workflows.c.id == workflow_versions.c.workflow_id)
    )


def _own_launch(conn: Connection, owner: str, launch_id: str) -> str:
    """The run of this launch, when `owner` owns it; `NotOwner` otherwise (no such launch too)."""
    row = conn.execute(
        select(launches.c.run_id, runs.c.owner_principal_id)
        .join(runs, runs.c.id == launches.c.run_id)
        .where(launches.c.id == launch_id)
    ).first()
    if row is None or row.owner_principal_id != owner:
        raise NotOwner(launch_id)
    return str(row.run_id)


def _answer(conn: Connection, command_id: str, ok: bool) -> None:
    """The command `done` or `failed`, and in the same transaction the bytes of its extra
    config file set to null (api §5.7, SEC-P3FU110-SPEC-01): a lease that expires keeps them."""
    values: dict[str, Any] = {"state": "done" if ok else "failed", "lease_until": None}
    payload = conn.execute(
        select(runner_commands.c.payload).where(runner_commands.c.id == command_id)
    ).scalar()
    if (cleared := _cleared(payload)) is not None:
        values["payload"] = cleared
    conn.execute(update(runner_commands).where(runner_commands.c.id == command_id).values(**values))


def _cleared(payload: Any) -> dict[str, Any] | None:
    """The payload with the bytes of its extra config file set to null; None when it holds none.
    Every path that ends a command `done` or `failed` writes it (api §5.7, SEC-P3FU110-SPEC-01)."""
    kept = payload.get("config_file") if isinstance(payload, dict) else None
    if isinstance(kept, dict) and kept.get("text") is not None:
        return {**payload, "config_file": {**kept, "text": None}}
    return None

"""Run state, the event log and the run summary: api §7.1, §7.2 and §8.2 (P1 Task 4).

A `Projection` is one transaction's view of a run and the launch being projected. It allocates
`seq` (api §8.2), moves the run along the transitions 0.0.1 uses, never out of a terminal state,
and writes the summary when the transaction ends. A run's start and end times are the engine's
time of the event that moved it, and the ingest clock only when no engine event did (a head
report): a replay or a rebuild keeps the durations (inbox #79).

The run summary of P1 Task 4 maps to the columns of api §7 `runs`: its `counts` (state → n,
over the run's tasks) is `runs.task_counts`; `tasks_expected` is `runs.tasks_expected`, set by
an engine that reports a planned total (Snakemake, Task 5); `tasks_total` is not stored: it is
the sum of `task_counts`, and the computed `summary.tasks.total` of api §7 is `tasks_expected`
when set, else that sum.
"""

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import Connection, func, insert, select, update

from spectio.runner.rundir import RunPaths, run_paths
from spectio_server import metrics
from spectio_server.ids import new_id
from spectio_server.store.schema import attempts, events, launches, run_processes, runs, tasks
from spectio_server.store.writer import note_change

if TYPE_CHECKING:
    from spectio_server.stages.freeze import StageSources

TERMINAL = frozenset({"succeeded", "failed", "cancelled"})
OPEN_ATTEMPT_STATES = ("pending", "submitted", "running")
IN_CHUNK = 500  # IDs per `IN (…)`, well under SQLite's bound-parameter limit
# The engine's own end of a launch, kept in `launches.head_state` (api §8.2: the first wins).
ENGINE_ENDED = frozenset({"succeeded", "failed"})
# The transitions of api §7.1 that 0.0.1 uses. `preparing` (§5.16): the launch's checks and the
# pipeline's fetch pass (`queued`), a check fails (`failed`), or the user cancels (`cancelled`).
_NEXT = {
    "preparing": frozenset({"queued", "failed", "cancelled"}),
    "queued": frozenset({"running", "failed", "cancelling"}),
    # `cancelled` straight from a run whose head has ended at a gate: nothing to stop (T12)
    "running": frozenset({"succeeded", "failed", "cancelling", "awaiting_review", "cancelled"}),
    "awaiting_review": frozenset({"running", "succeeded", "cancelled"}),
    "cancelling": frozenset({"cancelled"}),
}
MAX_FAILURE_MESSAGE = 4096  # characters of a failure message kept (SEC-NFERR-03)
# What Nextflow's strict config parser says about an old-syntax nextflow.config (#368), and
# the way out, appended once to a run's failure message.
STRICT_PARSER_MARKERS = (
    "Variable declarations cannot be mixed with config statements",
    "Config parsing failed",
)
STRICT_PARSER_HINT = (
    ' The pipeline\'s config uses the old syntax: launch with workflow.nxf_syntax_parser = "v1",'
    ' or set [engines] nxf_syntax_parser = "v1" in spectio.toml'
    " (NXF_SYNTAX_PARSER, see https://docs.seqera.io/nextflow/strict-syntax)."
)


def failure_json(
    class_: str, message: str, task_id: str | None = None, attempt_n: int | None = None
) -> dict[str, Any]:
    """`runs.failure` (api §7). The Nextflow engine fault that names the strict config parser
    gets the way out added once, the message cut first so that both stay within
    MAX_FAILURE_MESSAGE."""
    if (
        class_ == "engine_fault"
        and any(m in message for m in STRICT_PARSER_MARKERS)
        and STRICT_PARSER_HINT not in message
    ):
        message = message[: MAX_FAILURE_MESSAGE - len(STRICT_PARSER_HINT)] + STRICT_PARSER_HINT
    return {"class": class_, "message": message, "task_id": task_id, "attempt_n": attempt_n}


@dataclass
class Projection:
    conn: Connection
    run_id: str
    launch_id: str
    launch_n: int
    state: str
    head_state: str | None
    last_seq: int
    now: datetime
    event_time: datetime | None = None  # the engine's time of the event being projected
    changed: set[str] = field(default_factory=set)  # tasks created or moved, for the stream
    sources: "StageSources | None" = None  # where stage sources are read (P1 Task 27)
    dropped: Counter[str] = field(default_factory=Counter)  # paths not kept (P1 Task 28)
    lineage_id: str | None = None  # a Resume's lineage root, whose directories it runs in
    until_stage: str | None = None  # the gated stage this launch stops after (T12)
    queue_watched: bool = False  # the stall watch reads squeue: a queued job can be told (#385)

    @property
    def dir_run_id(self) -> str:
        """The run whose launch and work directories the engine used (P1 Task 30)."""
        return self.lineage_id or self.run_id

    @property
    def runner_run_id(self) -> str | None:
        """Central mode: the run ID a runner's own paths are recognised by; None otherwise."""
        central = self.sources is not None and self.sources.central
        return self.dir_run_id if central else None

    def roots(self) -> RunPaths | None:
        """The directories the run's engine used, from the runs root and the run ID, its
        lineage root's for a Resume (req. 10), or None when the projection has no runs root:
        then no path from an event is kept."""
        if self.sources is None or self.sources.runs_root is None:
            return None
        return run_paths(self.sources.runs_root, self.dir_run_id)

    @classmethod
    def load(cls, conn: Connection, launch_id: str) -> "Projection":
        row = conn.execute(
            select(
                launches.c.run_id,
                launches.c.n,
                launches.c.head_state,
                launches.c.until_stage,
                runs.c.state,
                runs.c.last_seq,
                runs.c.lineage_id,
            )
            .join(runs, runs.c.id == launches.c.run_id)
            .where(launches.c.id == launch_id)
            .with_for_update(of=runs)  # the run row lock of api §8.2 (no-op on SQLite)
        ).one()
        now = datetime.now(UTC)
        return cls(
            conn,
            row.run_id,
            launch_id,
            row.n,
            row.state,
            row.head_state,
            row.last_seq,
            now,
            lineage_id=row.lineage_id,
            until_stage=row.until_stage,
        )

    def log(self, type_: str, payload: dict[str, Any], **columns: Any) -> None:
        """Append one event to the run's log with the next `seq`."""
        self.last_seq += 1
        self.conn.execute(
            insert(events).values(
                id=new_id("evt"),
                created_at=self.now,
                received_at=self.now,
                run_id=self.run_id,
                seq=self.last_seq,
                event_id=columns.pop("event_id", None) or new_id("evt"),
                type=type_,
                payload=payload,
                **columns,
            )
        )

    def move(self, to: str, failure: dict[str, Any] | None = None, **columns: Any) -> None:
        """Move the run to `to` if api §7.1 allows it from its state; log the change, with the
        event's `columns` (`source`, `actor_kind`, …; default source `projector`)."""
        if to not in _NEXT.get(self.state, ()):
            return
        values: dict[str, Any] = {"state": to, "state_changed_at": self.now}
        at = self.event_time or self.now
        if self.state == "queued" and to == "running":
            values["started_at"] = at
        if to in TERMINAL:
            values["ended_at"] = at
        if failure is not None:
            values["failure"] = failure
        self.conn.execute(update(runs).where(runs.c.id == self.run_id).values(**values))
        metrics.sync_run(self.conn, self.run_id)
        payload = {"from": self.state, "to": to}
        self.log("spectio.run.state_changed", payload, **{"source": "projector", **columns})
        self.state = to

    def set_started(self) -> None:
        """The engine says the workflow began (`onFlowBegin`, `workflow_started`): its time is
        the run's start, even when a head report started the run first. Only the first
        launch's: a later launch (Continue, resume) keeps it, as api §7 counts all launches."""
        if self.event_time is not None and self.launch_n == 1:
            self.conn.execute(
                update(runs).where(runs.c.id == self.run_id).values(started_at=self.event_time)
            )

    def pin_engine_version(self, version: str | None) -> None:
        """`runs.engine_version`, pinned at the first launch that reports it (api §7)."""
        if version:
            self.conn.execute(
                update(runs)
                .where(runs.c.id == self.run_id, runs.c.engine_version.is_(None))
                .values(engine_version=version)
            )

    def task_id(self, process: str, tag: str | None, name: str | None) -> str:
        """The task of this process + tag (+ name when untagged) in the run, created on first
        sight (synthesis §2ter)."""
        if tag is not None:
            match = tasks.c.tag == tag
        else:
            match = tasks.c.tag.is_(None) & (
                tasks.c.name.is_(None) if name is None else tasks.c.name == name
            )
        found = self.conn.execute(
            select(tasks.c.id).where(
                tasks.c.run_id == self.run_id, tasks.c.process_or_rule == process, match
            )
        ).scalar_one_or_none()
        if found is not None:
            return str(found)
        task_id = new_id("tsk")
        self.changed.add(task_id)
        self.conn.execute(
            insert(tasks).values(
                id=task_id,
                created_at=self.now,
                run_id=self.run_id,
                process_or_rule=process,
                tag=tag,
                name=name,
                state="not_scheduled",
                stage_id=self.process(process),
            )
        )
        return task_id

    def process(self, name: str) -> str | None:
        """The run's process or rule `name`, recorded on first sight in creation order; its
        stage, if the stages froze with it known (P1 Task 27)."""
        found = self.conn.execute(
            select(run_processes.c.stage_id).where(
                run_processes.c.run_id == self.run_id, run_processes.c.name == name
            )
        ).one_or_none()
        if found is not None:
            return found.stage_id  # type: ignore[no-any-return]
        position = self.conn.execute(
            select(func.count()).where(run_processes.c.run_id == self.run_id)
        ).scalar_one()
        self.conn.execute(
            insert(run_processes).values(
                id=new_id("prc"),
                created_at=self.now,
                run_id=self.run_id,
                name=name,
                position=position + 1,
            )
        )
        return None

    def end_launch(
        self,
        to: str = "aborted",
        failure_class: str | None = None,
        states: tuple[str, ...] = OPEN_ATTEMPT_STATES,
    ) -> None:
        """Close this launch's open attempts (those in `states`): `aborted` (api §7.2), or
        `failed` when the head is lost (api §7.1)."""
        run_tasks = select(tasks.c.id).where(tasks.c.run_id == self.run_id)
        closed = self.conn.execute(
            update(attempts)
            .where(
                attempts.c.task_id.in_(run_tasks.scalar_subquery()),
                attempts.c.launch_n == self.launch_n,
                attempts.c.state.in_(states),
            )
            .values(state=to, failure_class=failure_class)
            .returning(attempts.c.task_id)
        )
        if ids := set(closed.scalars()):
            self.sync_tasks(ids)

    def sync_tasks(self, task_ids: Iterable[str]) -> None:
        """A task's state is its last attempt's (api §7.2)."""
        last = (
            select(attempts.c.state)
            .where(attempts.c.task_id == tasks.c.id)
            .order_by(attempts.c.launch_n.desc(), attempts.c.n.desc())
            .limit(1)
            .scalar_subquery()
        )
        ids = list(task_ids)
        self.changed.update(ids)
        for i in range(0, len(ids), IN_CHUNK):
            chunk = tasks.c.id.in_(ids[i : i + IN_CHUNK])
            self.conn.execute(update(tasks).where(chunk, last.is_not(None)).values(state=last))
        metrics.record(self.conn, ids, self.event_time or self.now)

    def set_launch(self, **values: Any) -> None:
        if values:
            self.conn.execute(
                update(launches).where(launches.c.id == self.launch_id).values(**values)
            )
        self.head_state = values.get("head_state", self.head_state)

    def finish(self) -> None:
        """Write the summary; the projection is current with the log (P1 Assumption 11)."""
        from spectio_server.stages.freeze import refresh  # it imports this module

        refresh(self)
        counts = self.conn.execute(
            select(tasks.c.state, func.count())
            .where(tasks.c.run_id == self.run_id)
            .group_by(tasks.c.state)
        ).all()
        self.conn.execute(
            update(runs)
            .where(runs.c.id == self.run_id)
            .values(
                last_seq=self.last_seq,
                projected_seq=self.last_seq,
                task_counts={state: n for state, n in counts},
                updated_at=self.now,
            )
        )
        note_change(self.conn, self.run_id, self.changed)

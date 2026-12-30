"""The background task behind `attempt_metrics` (api §5.5): past runs, and what the run's files
add to an ended run (`sacct.json`, Snakemake's benchmark files). A run on SLURM that has just
ended also gets its one `sacct` sweep from here (schedulers §3.7), through the server's
`Accounting`, so that a run nobody opens has its accounting values too.

Run by run, newest first, in batches of BATCH attempts, one writer transaction each, so that the
events of live runs are written in between. `runs.metrics_filled` marks an ended run done, so a
restart goes on where the server stopped; every write is safe to make twice. A run whose files do
not answer is left for the next start.
"""

import logging
import threading
import time
from collections.abc import Callable
from functools import partial
from pathlib import Path
from typing import Any

from sqlalchemy import Connection, select, update

from spectio.config import Settings
from spectio.runner.rundir import run_paths
from spectio_server import metrics
from spectio_server.failure import (
    ENDED,
    GIVE_UP_S,
    MAX_RESOLVE,
    Accounting,
    benchmark,
    dir_run_id,
    in_workdir,
    on_slurm,
    read_cache,
    run_workdir,
)
from spectio_server.files.pool import READ_TIMEOUT_S, FilePool, Stalled
from spectio_server.projector.runs import TERMINAL
from spectio_server.store.schema import (
    attempt_metrics,
    attempts,
    runs,
    tasks,
    workflow_versions,
    workflows,
)
from spectio_server.store.writer import Writer

log = logging.getLogger(__name__)

BATCH = 500  # tasks, or benchmark files, per transaction or file-pool job
RUNS_PER_STEP = 20
IDLE_S = 30.0  # between two looks for runs that have ended since


class Filler:
    def __init__(
        self,
        writer: Writer,
        runs_root: Path,
        files: FilePool,
        accounting: Accounting | None = None,
        settings: Settings | None = None,
    ) -> None:
        self.accounting = accounting
        self.settings = settings
        self.writer = writer
        self.runs_root = runs_root
        self.files = files
        self._stuck: set[str] = set()  # runs whose files did not answer

    def run(self, stop: threading.Event) -> None:
        live = True
        while not stop.is_set():
            try:
                if live:  # once: the ended attempts of runs still going when the server started
                    self.fill_live(stop)
                    live = False
                if self.step(stop):
                    continue
            except Exception:  # never ends the thread
                log.exception("performance measures not filled")
            stop.wait(IDLE_S)

    def fill_live(self, stop: threading.Event) -> None:
        query = select(runs.c.id).where(runs.c.state.not_in(TERMINAL), runs.c.deleted_at.is_(None))
        with self.writer.engine.connect() as conn:
            found = conn.execute(query).scalars().all()
        for run_id in found:
            self._rows(run_id, stop)

    def step(self, stop: threading.Event | None = None) -> bool:
        """Fill the next ended runs that are not marked; False when there was none."""
        stop = stop or threading.Event()
        query = (
            select(
                runs.c.id,
                runs.c.lineage_id,
                workflows.c.engine,
                runs.c.environment,
                runs.c.origin,
                runs.c.created_at,
                runs.c.started_at,
                runs.c.ended_at,
            )
            .join(workflow_versions, workflow_versions.c.id == runs.c.workflow_version_id)
            .join(workflows, workflows.c.id == workflow_versions.c.workflow_id)
            .where(
                runs.c.metrics_filled.is_(False),
                runs.c.state.in_(TERMINAL),
                runs.c.deleted_at.is_(None),
                runs.c.id.not_in(self._stuck),
            )
            .order_by(runs.c.created_at.desc())
            .limit(RUNS_PER_STEP)
        )
        with self.writer.engine.connect() as conn:
            found = conn.execute(query).all()
        for run in found:
            if stop.is_set():
                return False
            try:
                self._fill(run, stop)
            except Stalled as exc:
                log.warning("files of %s not read, left for the next start: %s", run.id, exc)
                self._stuck.add(run.id)
            except Exception:  # one bad run never holds back the others
                log.exception("performance measures of %s not filled", run.id)
                self._stuck.add(run.id)
        return bool(found)

    def _rows(self, run_id: str, stop: threading.Event) -> None:
        """The rows the database alone gives."""
        with self.writer.engine.connect() as conn:
            ids = conn.execute(select(tasks.c.id).where(tasks.c.run_id == run_id)).scalars().all()
        for i in range(0, len(ids), BATCH):
            if stop.is_set():
                return
            self.writer.submit(partial(metrics.record, task_ids=ids[i : i + BATCH])).result()

    def _fill(self, run: Any, stop: threading.Event) -> None:
        self._rows(run.id, stop)
        cached = self.files.run(partial(read_cache, self.runs_root, run.id), READ_TIMEOUT_S)
        self._benchmarks(run.id, dir_run_id(run), stop)
        if stop.is_set():
            return

        def done(conn: Connection) -> None:
            metrics.apply_sacct(conn, run.id, cached)
            conn.execute(update(runs).where(runs.c.id == run.id).values(metrics_filled=True))

        self.writer.submit(done).result()
        self._sweep(run)

    def _sweep(self, run: Any) -> None:
        """The run's one `sacct` sweep at its end (schedulers §3.7). The limiter keeps its own
        pace and asks a job without an answer once more 10 min later; the answers reach the rows
        through `Accounting.on_rows`. Only a run that ended less than GIVE_UP_S ago is asked, so
        an upgraded server asks nothing of its history; a run from a terminal never is (no
        launch window)."""
        accounting, settings = self.accounting, self.settings
        if accounting is None or settings is None or not accounting.enabled:
            return
        if run.origin == "cli-observed" or not on_slurm(run.environment, settings):
            return
        ended = None if run.ended_at is None else run.ended_at.timestamp()
        if ended is None or time.time() - ended > GIVE_UP_S:
            return
        query = (
            select(attempts.c.native_id, attempts.c.work_dir)
            .join(tasks, tasks.c.id == attempts.c.task_id)
            .where(tasks.c.run_id == run.id, attempts.c.state.in_(ENDED))
        )
        with self.writer.engine.connect() as conn:
            found = conn.execute(query).all()
        # a Snakemake job is submitted from the launch directory, a Nextflow one from its own
        launch = str(run_paths(self.runs_root, dir_run_id(run)).launch_dir)
        jobs = [(r.native_id, launch if run.engine == "snakemake" else r.work_dir) for r in found]
        if not jobs:
            return
        self.files.run(partial(accounting.load, run.id), READ_TIMEOUT_S)
        since = min(t for t in (run.created_at, run.started_at) if t is not None).timestamp()

        def in_pool(job: Callable[[], None]) -> bool:
            try:
                self.files.run(job, READ_TIMEOUT_S)
            except Stalled:
                return False
            return True

        # each call resolves MAX_RESOLVE directories more and queues the jobs resolved so far
        for _ in range(0, len(jobs), MAX_RESOLVE):
            accounting.want(run.id, jobs, since, in_pool, ended=ended)

    def _benchmarks(self, run_id: str, dirs: str, stop: threading.Event) -> None:
        query = (
            select(attempts.c.id, attempts.c.resources)
            .join(attempt_metrics, attempt_metrics.c.attempt_id == attempts.c.id)
            .where(attempt_metrics.c.run_id == run_id, attempt_metrics.c.source.is_(None))
        )
        with self.writer.engine.connect() as conn:
            workdir = run_workdir(conn, run_id)
            found = [
                (r.id, in_workdir(workdir, path))
                for r in conn.execute(query)
                if isinstance(path := (r.resources or {}).get("benchmark"), str)
            ]
        for i in range(0, len(found), BATCH):
            if stop.is_set():
                return
            chunk = found[i : i + BATCH]

            def read(chunk: list[tuple[str, str]] = chunk) -> dict[str, dict[str, Any]]:
                got = {a: benchmark(self.runs_root, dirs, path) for a, path in chunk}
                return {a: values for a, values in got.items() if values is not None}

            values = self.files.run(read, READ_TIMEOUT_S)
            self.writer.submit(partial(metrics.apply_benchmarks, found=values)).result()

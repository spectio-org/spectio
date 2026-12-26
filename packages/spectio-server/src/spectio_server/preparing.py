"""The preparations of runs the launch answered `202` for (api §5.16, 2026-12-09).

`POST /runs` checks what needs no checkout and answers at once; one worker of this pool then
fetches and checks the pipeline, writes the workflow version, the launch command and the run's
`queued` state in one writer transaction (`api.runs_write`). At most one preparation per pipeline
revision runs at a time: the others wait for its checkout (`resolve` fetches once per revision, so
a second preparation of the same revision reads the same directory).

The step in progress, per run, is kept here in memory for the run body's `preparing_step`: it is
written to no column, and a step change is a change of the run for the stream, so the run page
reads it again. A server restart finds none of this memory: each `preparing` row is prepared
again from its run directory (`resume`).
"""

import logging
import threading
from collections.abc import Callable, Iterable
from concurrent.futures import Future, ThreadPoolExecutor

from spectio_server.store.writer import Writer, note_change

log = logging.getLogger(__name__)

WORKERS = 2  # preparations at once; others wait for a free worker, then for their revision's lock
PREPARING_STEPS = (
    "fetching the pipeline",
    "reading its config",
    "checking the parameters",
)
# The head's steps, by the code its script writes (`runner.headscript`); another code is ignored
HEAD_STEPS = {
    "config": "Reading the configuration",
    "images": "Listing images",
    "pull": "Pulling images",
    "rules": "Reading the workflow",
    "software": "Preparing the software",
    "nextflow": "Starting Nextflow",
    "snakemake": "Starting Snakemake",
}


class Preparing:
    """The pool, the per-revision locks and the steps. One per app (`create_app`)."""

    def __init__(self, writer: Writer, workers: int = WORKERS) -> None:
        self._writer = writer
        self._pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="spectio-prepare")
        self._guard = threading.Lock()
        # one lock per pipeline revision, kept for the server's life (one per revision prepared)
        self._locks: dict[tuple[str, str | None], threading.Lock] = {}
        self._steps: dict[str, str] = {}
        self._futures: set[Future[None]] = set()

    def submit(self, run_id: str, key: tuple[str, str | None], prepare: Callable[[], None]) -> None:
        """Run `prepare()` in the pool under the lock of `key` (the pipeline's canonical location
        and revision), then forget the run's step, whatever happened."""
        with self._guard:
            lock = self._locks.setdefault(key, threading.Lock())

        def job() -> None:
            try:
                with lock:
                    prepare()
            except Exception:  # the preparation reports its own failures; this is a bug
                log.exception("preparing run %s failed unexpectedly", run_id)
            finally:
                self.forget(run_id)

        future = self._pool.submit(job)
        with self._guard:
            self._futures.add(future)
        future.add_done_callback(lambda f: self._done(f))

    def _done(self, future: Future[None]) -> None:
        with self._guard:
            self._futures.discard(future)

    def step(self, run_id: str, step: str) -> None:
        """Record the step a run is preparing. A change is the run's change for the stream, so
        the run page reads `preparing_step` again (api §8.3); nothing is written to the store."""
        with self._guard:
            if self._steps.get(run_id) == step:
                return
            self._steps[run_id] = step
        try:
            self._writer.submit(lambda conn: note_change(conn, run_id)).result()
        except Exception:  # the step is a hint; a closed writer never fails a preparation
            log.exception("notifying the step of run %s failed", run_id)

    def steps(self, run_ids: Iterable[str]) -> dict[str, str]:
        """The step of each of `run_ids` that is preparing now; the others are absent."""
        with self._guard:
            return {run_id: self._steps[run_id] for run_id in run_ids if run_id in self._steps}

    def forget(self, run_id: str) -> None:
        with self._guard:
            self._steps.pop(run_id, None)

    def shutdown(self) -> None:
        """Let the preparations in flight finish (a test's app, or a stopped server)."""
        self._pool.shutdown(wait=True)

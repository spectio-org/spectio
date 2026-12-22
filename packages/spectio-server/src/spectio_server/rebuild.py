"""The index rebuilt from the run directories (P1 Task 11, Assumption 21; dev-env §15.3, Where
data lives and "Server restart").

Each boot adds the run directories missing from the index: all of them when the database is
new. A run is added in one transaction, with its launch, so a boot interrupted part way leaves
whole runs only, and the next boot adds the rest; no completion mark is needed. What the run
directory holds decides the row:

- `launch/.spectio/launch-failed.json`: the run failed with that class;
- no `head.pid` (no head ever ran): `cancelled` under a cancel marker, else failed `head_lost`;
- else the run is `queued` (`cancelling` under a cancel marker), and its launch carries the
  head's native ID: the runner loop adopts the head and replays the spool from offset 0, and
  event IDs make the replay idempotent (Assumption 11).

Every directory is walked under §15.3 req. 10 (`rundir.private_dir`): a symlink, another user's
directory, a loose one or a name that is not a run ID is skipped and counted. The manifest is
parsed strictly (`extra="forbid"`), its run ID must be the directory's name, and every path is
derived from the run ID. A Git location must meet the import rule of the launch endpoint
(`api.workflows.git_url`), or the run is skipped and counted. The rebuild writes no runner
command: only `POST /runs` launches. Per-boot caps bound the work; what is left waits for the
next boot.

Runs started from a terminal (P1 Task 25, architecture §13.8) are rebuilt from their pointers,
in `~/.spectio/observed/` and `observed/ended/` (which only a rebuild reads), under the scan's
checks of req. 12, so each keeps its run ID; the runner loop replays its spool.

A run with gates (T12) has its plan, launches and decisions in `gates.json` (`gatefile`). Its
spools are replayed here up to the launch the runner still has to watch, in the run's own
transaction. When that file cannot be read, the run is `failed` and cannot be resumed: it must
not pass a gate that nobody approved.

Known gap (CR-P3T31-04): the manifest records the parameters sent, not the pipeline schema's
default `outdir`, so a rebuilt Nextflow run that did not set `outdir` gets `results_dir` None
(its results answer 404); a rebuilt Resume child takes its parent's rebuilt row's.
"""

import json
import logging
import os
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from typing import Any

from sqlalchemy import Connection, select, update
from sqlalchemy.exc import IntegrityError

from spectio.runner.local import read_head_pid
from spectio.runner.loop import CANCEL, LAUNCH_CLASSES, LAUNCH_FAILED, OWNER
from spectio.runner.observed import scan_observed
from spectio.runner.rundir import (
    MAX_SMALL_FILE,
    RUN_ID,
    RunManifest,
    check_launch_dir,
    private_dir,
    read_run_manifest,
    read_small,
    run_paths,
)
from spectio.runner.spool import try_read_spool
from spectio.runner.types import SpoolBatch
from spectio_sdk.targets import REGISTRY_NAME, VERSION, from_registry
from spectio_server import gatefile
from spectio_server.api.problems import Invalid
from spectio_server.api.workflows import check_revision, git_url
from spectio_server.files.pool import READ_TIMEOUT_S, FilePool, Stalled
from spectio_server.gates import reopen_processes
from spectio_server.projector.ingest import ingest
from spectio_server.projector.runs import Projection, failure_json
from spectio_server.stages.freeze import StageSources
from spectio_server.store.runs import EngineConflict, insert_observed_run, insert_run
from spectio_server.store.schema import runs
from spectio_server.store.writer import Writer

log = logging.getLogger(__name__)

MAX_RUNS = 1000  # run directories added per boot
MAX_BYTES = 64 * 1048576  # manifest bytes read per boot


@dataclass(frozen=True)
class Rebuilt:
    added: int  # runs added to the index
    skipped: int  # entries refused: not a run ID, not private, or a bad manifest
    deferred: int  # runs left for the next boot by the caps


@dataclass(frozen=True)
class _Found:
    manifest: RunManifest
    size: int
    native_id: str | None
    cancelled: bool
    failed: dict[str, Any] | None
    owner: int = 1  # the launch whose head files these are
    gates: gatefile.Kept | None = None
    gates_error: str | None = None  # why `gates.json` cannot be read
    spools: dict[int, list[SpoolBatch]] = field(default_factory=dict)  # by launch, those over


def rebuild_index(
    writer: Writer,
    runs_root: Path,
    *,
    home: Path | None = None,
    max_runs: int = MAX_RUNS,
    max_bytes: int = MAX_BYTES,
    files: FilePool | None = None,
    sources: StageSources | None = None,
) -> Rebuilt:
    """Add the run directories under `runs_root` that the index lacks, oldest first, then the
    runs of the pointers under `home` (when given) that it lacks. The pointer pass runs in
    `files` when given, bounded by `READ_TIMEOUT_S`; a stuck one is skipped and counted, and the
    next boot or the runner's scan reads it (SEC-P3T25-01)."""
    known = writer.submit(lambda conn: set(conn.execute(select(runs.c.id)).scalars())).result()
    with private_dir(runs_root) as fd:
        names = sorted(os.listdir(fd))
    added = skipped = deferred = used = 0
    for name in names:
        if name in known:
            continue
        if not RUN_ID.fullmatch(name):
            skipped += 1
            continue
        if added >= max_runs or used >= max_bytes:
            deferred += 1
            continue
        try:
            found = _read(runs_root, name)
        except (OSError, ValueError) as exc:  # pydantic's ValidationError is a ValueError
            log.warning("run directory %s skipped: %r", name, exc)
            skipped += 1
            continue
        used += found.size
        try:
            writer.submit(partial(_add, runs_root=runs_root, found=found, sources=sources)).result()
        except (ValueError, IntegrityError) as exc:
            log.warning("run directory %s skipped: %s", name, exc)
            skipped += 1
            continue
        added += 1
    if home is not None:
        known |= set(names)
        for ended in (False, True):
            job = partial(
                scan_observed, home, runs_root, set(known), max(max_runs - added, 0), ended=ended
            )
            try:
                scan = job() if files is None else files.run(job, READ_TIMEOUT_S)
            except Stalled as exc:
                log.warning("pointers not read at boot: %s", exc)
                skipped += 1
                break
            skipped += scan.skipped.total()
            for run in scan.runs:
                try:
                    writer.submit(
                        partial(insert_observed_run, run=run, now=datetime.now(UTC))
                    ).result()
                except EngineConflict as exc:
                    log.warning("pointer %s skipped: %s", run.run_id, exc)
                    skipped += 1
                    continue
                known.add(run.run_id)
                added += 1
    if skipped or deferred:
        log.warning(
            "index rebuild: %d runs added, %d entries skipped, %d left for the next boot",
            added,
            skipped,
            deferred,
        )
    return Rebuilt(added, skipped, deferred)


def _read(runs_root: Path, run_id: str) -> _Found:
    paths = run_paths(runs_root, run_id)
    manifest = read_run_manifest(paths.run_dir)
    size = len(manifest.model_dump_json())
    try:
        check_launch_dir(runs_root, run_id, paths.launch_dir)
        with private_dir(runs_root, run_id, "launch", ".spectio") as fd:
            raw = read_small(fd, LAUNCH_FAILED, cap=MAX_SMALL_FILE)
            cancelled = _exists(fd, CANCEL)
            owner = int(read_small(fd, OWNER, cap=16) or 1)
    except FileNotFoundError:  # the launch directory was never made: no head ran
        return _with_gates(runs_root, _Found(manifest, size, None, False, None), paths.launch_dir)
    failed = None
    if raw is not None:
        failed = json.loads(raw)
        if not isinstance(failed, dict):
            raise ValueError(f"{LAUNCH_FAILED} is not a JSON object")
    head = read_head_pid(paths.launch_dir)
    native_id = None if head is None else f"{head.pid}.{head.start}"  # LocalLauncher's form
    return _with_gates(
        runs_root, _Found(manifest, size, native_id, cancelled, failed, owner), paths.launch_dir
    )


def _with_gates(runs_root: Path, found: _Found, launch_dir: Path) -> _Found:
    run_id = found.manifest.run_id
    try:
        kept = gatefile.read(runs_root, run_id)
    except (OSError, ValueError) as exc:
        log.warning("gates of %s not read back: %r", run_id, exc)
        return replace(found, gates_error=type(exc).__name__)
    if kept is None:
        return found
    spools: dict[int, list[SpoolBatch]] = {}
    for launch in kept.launches if kept.settled else kept.launches[:-1]:
        cursor: dict[str, int] = {}
        read = spools[launch.n] = []
        while True:
            batch = try_read_spool(launch_dir, run_id, launch.n, cursor)
            read.append(batch)
            if not batch.events and batch.cursor == cursor:
                break
            cursor = batch.cursor
    return replace(found, gates=kept, spools=spools)


def _exists(dir_fd: int, name: str) -> bool:
    try:
        os.stat(name, dir_fd=dir_fd, follow_symlinks=False)
    except FileNotFoundError:
        return False
    return True


def _state(found: _Found) -> tuple[str, dict[str, Any] | None]:
    if found.failed is not None:
        class_ = found.failed.get("class")
        return "failed", failure_json(
            class_ if class_ in LAUNCH_CLASSES else "launch_error",
            str(found.failed.get("message") or "The launch failed (index rebuilt).")[:4096],
        )
    if found.native_id is None:
        if found.cancelled:
            return "cancelled", None
        return "failed", failure_json("head_lost", "No head ran for this run (index rebuilt).")
    return ("cancelling" if found.cancelled else "queued"), None


def _add(
    conn: Connection, runs_root: Path, found: _Found, sources: StageSources | None = None
) -> None:
    m = found.manifest
    # local workflows are absolute paths (plan D2); a git one may have no revision
    source = "local" if m.workflow.location.startswith("/") else "git"
    t = m.target
    if from_registry(t, m.workflow.engine):  # the launch grammar of a registry module (§5.10)
        location, version = m.workflow.location, t.version or ""
        if not (REGISTRY_NAME.fullmatch(location) and t.name == location):
            raise ValueError("registry module location refused")
        if version == "latest" or not VERSION.fullmatch(version):
            raise ValueError("registry module version refused")
    elif source == "git":
        # the import rule of the launch endpoint (SEC-P3T11-01 (r3))
        try:
            git_url(m.workflow.location)
            if m.workflow.revision is not None:
                check_revision(m.workflow.revision)
        except Invalid as exc:
            raise ValueError(f"git location refused: {exc}") from None
    state, failure = _state(found)
    if found.gates_error is not None:
        state = "failed"
        failure = failure_json(
            "head_lost",
            "The index was rebuilt, and this run's gates could not be read back "
            f"({gatefile.GATES_FILE}: {found.gates_error}). Its files are untouched.",
        )
    elif found.gates is not None:  # it moves again as its launches are replayed
        state, failure = "queued", None
    launch_id = insert_run(
        conn,
        m,
        source=source,
        runs_root=runs_root,
        now=datetime.now(UTC),
        state=state,
        failure=failure,
        native_id=None if found.gates is not None else found.native_id,
    )
    if found.gates_error is not None:
        conn.execute(update(runs).where(runs.c.id == m.run_id).values(gate_plan=[]))
    elif found.gates is not None:
        _replay(conn, found, found.gates, launch_id, sources)


def _replay(
    conn: Connection,
    found: _Found,
    kept: gatefile.Kept,
    launch_id: str,
    sources: StageSources | None,
) -> None:
    """The run's gates, then its launches that are over, in order. The last one is settled too when
    the run waits or ended at its gate; else it is the runner's to adopt and to read."""
    run_id = found.manifest.run_id
    ids = gatefile.restore(conn, run_id, launch_id, kept)
    for launch in kept.launches:
        if launch.n > 1:
            reopen_processes(conn, run_id)
        if launch.n not in found.spools:
            break
        for batch in found.spools[launch.n]:
            ingest(conn, ids[launch.n], batch, sources)
        gatefile.ended(conn, ids[launch.n], launch)
    p = Projection.load(conn, ids[kept.last.n])
    if kept.last.n > 1 or kept.settled:
        p.move("running")
    if kept.settled:
        p.event_time = kept.ended_at
        if kept.state != p.state:
            p.move(kept.state)
    elif found.owner < kept.last.n:  # the head files are an earlier launch's
        message = f"Its launch {kept.last.n} never started (index rebuilt)."
        p.move("failed", failure_json("head_lost", message))
    else:
        p.set_launch(head_native_id=found.native_id)
        state, failure = _state(found)
        if state == "cancelled":
            p.move("cancelling")
        if state != "queued":
            p.move(state, failure)
    p.finish()

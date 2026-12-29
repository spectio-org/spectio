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

`.spectio/refs.json`, when there, holds the run's references to other tools (api §7), in place of
the manifest's.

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

Known gap (CR-P3T31-04): the manifest records the parameters sent, not the pipeline schema's
default `outdir`, so a rebuilt Nextflow run that did not set `outdir` gets `results_dir` None
(its results answer 404); a rebuilt Resume child takes its parent's rebuilt row's.
"""

import json
import logging
import os
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from typing import Any

from sqlalchemy import Connection, select

from spectio.runner.local import read_head_pid
from spectio.runner.loop import CANCEL, LAUNCH_CLASSES, LAUNCH_FAILED
from spectio.runner.observed import scan_observed
from spectio.runner.rundir import (
    MAX_SMALL_FILE,
    RUN_ID,
    RunManifest,
    check_launch_dir,
    private_dir,
    read_refs,
    read_run_manifest,
    read_small,
    run_paths,
)
from spectio_sdk.targets import REGISTRY_NAME, VERSION, from_registry
from spectio_server import resolved
from spectio_server.api.problems import Invalid
from spectio_server.api.workflows import COMMIT, check_revision, git_url
from spectio_server.files.pool import READ_TIMEOUT_S, FilePool, Stalled
from spectio_server.projector.runs import failure_json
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


def rebuild_index(
    writer: Writer,
    runs_root: Path,
    *,
    home: Path | None = None,
    max_runs: int = MAX_RUNS,
    max_bytes: int = MAX_BYTES,
    files: FilePool | None = None,
    data_dir: Path | None = None,
) -> Rebuilt:
    """Add the run directories under `runs_root` that the index lacks, oldest first, then the
    runs of the pointers under `home` (when given) that it lacks. The pointer pass runs in
    `files` when given, bounded by `READ_TIMEOUT_S`; a stuck one is skipped and counted, and the
    next boot or the runner's scan reads it (SEC-P3T25-01)."""
    sources = StageSources(None, runs_root, data_dir)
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
            writer.submit(partial(_add, runs_root=runs_root, found=found)).result()
        except ValueError as exc:
            log.warning("run directory %s skipped: %s", name, exc)
            skipped += 1
            continue
        added += 1
        if found.native_id is not None:  # a head ran: what its files say the run used
            content = resolved.from_files(sources, found.manifest)
            if content is not None:
                writer.submit(partial(resolved.record, run_id=name, content=content)).result()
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
    try:
        refs = read_refs(paths.run_dir)
    except (OSError, ValueError) as exc:  # the launch's own are still in the manifest
        log.warning("run directory %s: references added after the launch lost: %r", run_id, exc)
        refs = None
    if refs is not None:
        manifest = manifest.model_copy(update={"external_refs": refs})
    size = len(manifest.model_dump_json())
    try:
        check_launch_dir(runs_root, run_id, paths.launch_dir)
        with private_dir(runs_root, run_id, "launch", ".spectio") as fd:
            raw = read_small(fd, LAUNCH_FAILED, cap=MAX_SMALL_FILE)
            cancelled = _exists(fd, CANCEL)
    except FileNotFoundError:  # the launch directory was never made: no head ran
        return _Found(manifest, size, None, False, None)
    failed = None
    if raw is not None:
        failed = json.loads(raw)
        if not isinstance(failed, dict):
            raise ValueError(f"{LAUNCH_FAILED} is not a JSON object")
    head = read_head_pid(paths.launch_dir)
    native_id = None if head is None else f"{head.pid}.{head.start}"  # LocalLauncher's form
    return _Found(manifest, size, native_id, cancelled, failed)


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


def _add(conn: Connection, runs_root: Path, found: _Found) -> None:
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
    # api §5.17: the manifest's commit, only when it is a full hex object ID
    commit = m.commit if isinstance(m.commit, str) and COMMIT.fullmatch(m.commit) else None
    insert_run(
        conn,
        m,
        source=source,
        runs_root=runs_root,
        now=datetime.now(UTC),
        state=state,
        failure=failure,
        native_id=found.native_id,
        workflow_commit=commit,
    )

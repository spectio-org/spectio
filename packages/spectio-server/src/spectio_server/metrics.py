"""`attempt_metrics` (api §5.5; schedulers §3.7): one row per ended attempt, written from the
database. The row is written with the engine's measure when the attempt ends (`record`, from the
projector), then updated by a Snakemake benchmark file (`apply_benchmarks`) and by `sacct`
(`apply_sacct`), which wins (schedulers §3.6). The formulas are `efficiency`'s.

No file system, no scheduler and no engine call here; `metrics_fill` reads the files. It must not
import `failure`, which imports the projector, which imports this.
"""

import re
from collections.abc import Collection, Mapping, Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import ColumnElement, Connection, delete, insert, select, update

from spectio.environments import executor_of
from spectio.runner.sacct import SacctRow
from spectio_server import efficiency
from spectio_server.store.schema import (
    METRIC_INTEGERS,
    attempt_metrics,
    attempts,
    runs,
    tasks,
    workflow_versions,
    workflows,
)

ENDED = ("succeeded", "failed", "aborted")  # a cached or stored task has no row
CHUNK = 500  # IDs per `IN (…)`
# what an engine says when a job has a measure of its own
ENGINE_MEASURED = ("realtime_s", "cpu_percent", "peak_rss_bytes")
_PARTITION = re.compile(r"[A-Za-z0-9_.-]{1,64}")
MAX_RATIO = 1_000_000  # a ratio above is null (schedulers §3.7)
SKEW = timedelta(minutes=5)  # around the run's window, for the trace's submit and start


def newest_attempt(task_id: ColumnElement[str]) -> Any:
    """The ID of a task's last attempt, ended or not (api §7.2), as a subquery correlated with
    `task_id`'s table; one lookup in the unique key of `attempts`."""
    other = attempts.alias("newest")
    return (
        select(other.c.id)
        .where(other.c.task_id == task_id)
        .correlate(task_id.table)
        .order_by(other.c.launch_n.desc(), other.c.n.desc())
        .limit(1)
        .scalar_subquery()
    )


def _ratio(part: float | None, whole: float | None) -> float | None:
    found = efficiency.ratio(part, whole)
    return None if found is None or found > MAX_RATIO else found


def measures(source: str, values: dict[str, Any]) -> dict[str, Any]:
    """The measured columns from a job's `resources` as the Nextflow trace (`trace`) or a
    Snakemake benchmark (`benchmark`, over the request) gives them."""
    values = efficiency.sampled(values)
    found = efficiency.engine_measure(source, values)
    wall = values.get("realtime_s")
    percent = values.get("cpu_percent")
    if source == "benchmark":  # `cpu_time` / `s`, not the file's `mean_load` (schedulers §3.7)
        share = _ratio(values.get("cpu_time_s"), wall)
        percent = None if share is None else round(100 * share, 2)
    return {
        "source": source,
        "cpu_percent": percent,
        "cpu_eff": _bounded(found["cpu"]),
        "mem_eff": _bounded(found["mem"]),
        "peak_rss_bytes": found["peak_rss_bytes"],
        "realtime_s": wall,
        "time_eff": _ratio(wall, values.get("time_s")),
        **{k: values.get(k) for k in METRIC_INTEGERS if k != "peak_rss_bytes"},
    }


def _bounded(ratio: float | None) -> float | None:
    return None if ratio is None or ratio > MAX_RATIO else ratio


def _stamp(ms: Any, low: datetime, high: datetime) -> datetime | None:
    """A trace's epoch milliseconds, or None outside the run's window."""
    if not isinstance(ms, int) or not low.timestamp() <= ms / 1000 <= high.timestamp():
        return None
    return datetime.fromtimestamp(ms / 1000, UTC)


def _times(own: dict[str, Any], run: Any, ended: datetime) -> dict[str, Any]:
    launched = min(t for t in (run.run_created, run.run_started) if t is not None)
    low, high = launched - SKEW, (run.run_ended or datetime.now(UTC)) + SKEW
    submitted = _stamp(own.get("submit_ms"), low, high)
    started = _stamp(own.get("start_ms"), low, high)
    wait = None
    if submitted is not None and started is not None and started >= submitted:
        wait = (started - submitted).total_seconds()
    return {"submitted_at": submitted, "started_at": started, "wait_s": wait, "ended_at": ended}


def _past_end(row: Any, own: dict[str, Any]) -> Any:
    """The end of an attempt from before the table (the backfill), which kept no time: when
    Spectio first saw it plus its run time, no later than the run's end (assumed, api §5.5)."""
    found = row.seen
    if (wall := own.get("realtime_s")) is not None:
        found += timedelta(seconds=min(float(wall), 366 * 86400))
    return found if row.run_ended is None else max(row.seen, min(found, row.run_ended))


def _partition(row: Any) -> str | None:
    """Nextflow's `queue` of a run that is not local; Snakemake's comes from `sacct` only."""
    if row.engine != "nextflow" or executor_of(row.environment) == "local":
        return None
    found = ((row.slurm or {}).get("request") or {}).get("partition")
    return found if isinstance(found, str) and _PARTITION.fullmatch(found) else None


def record(conn: Connection, task_ids: Collection[str], ended_at: datetime | None = None) -> None:
    """A row for each ended attempt of the tasks that has none, of a run not deleted. `ended_at`:
    the time of the event that ended them; None for the backfill."""
    ids = list(task_ids)
    for i in range(0, len(ids), CHUNK):
        _record(conn, ids[i : i + CHUNK], ended_at)


def _record(conn: Connection, task_ids: list[str], ended_at: datetime | None) -> None:
    has_row = select(attempt_metrics.c.attempt_id).where(
        attempt_metrics.c.attempt_id == attempts.c.id
    )
    found = conn.execute(
        select(
            attempts.c.id.label("attempt_id"),
            attempts.c.n,
            attempts.c.state,
            attempts.c.resources,
            attempts.c.slurm,
            attempts.c.created_at.label("seen"),
            tasks.c.id.label("task_id"),
            tasks.c.tag,
            tasks.c.process_or_rule,
            runs.c.id.label("run_id"),
            runs.c.project_id,
            runs.c.owner_principal_id,
            runs.c.environment_id,
            runs.c.environment,
            runs.c.state.label("run_state"),
            runs.c.created_at.label("run_created"),
            runs.c.started_at.label("run_started"),
            runs.c.ended_at.label("run_ended"),
            workflows.c.name.label("pipeline"),
            workflows.c.engine,
            workflow_versions.c.version,
        )
        .join(tasks, tasks.c.id == attempts.c.task_id)
        .join(runs, runs.c.id == tasks.c.run_id)
        .join(workflow_versions, workflow_versions.c.id == runs.c.workflow_version_id)
        .join(workflows, workflows.c.id == workflow_versions.c.workflow_id)
        .where(
            attempts.c.task_id.in_(task_ids),
            attempts.c.state.in_(ENDED),
            runs.c.deleted_at.is_(None),
            ~has_row.exists(),
        )
    ).all()
    rows = []
    for r in found:
        own = r.resources or {}
        time_s = own.get("time_s")
        values: dict[str, Any] = dict.fromkeys(c.name for c in attempt_metrics.c)
        values.update(
            attempt_id=r.attempt_id,
            run_id=r.run_id,
            task_id=r.task_id,
            attempt=r.n,
            tag=r.tag,
            process_or_rule=r.process_or_rule,
            engine=r.engine,
            pipeline=r.pipeline,
            pipeline_version=r.version,
            environment_id=r.environment_id,
            project_id=r.project_id,
            owner_id=r.owner_principal_id,
            run_state=r.run_state,
            state=r.state,
            partition=_partition(r),
            cpus=own.get("cpus"),
            mem_bytes=own.get("memory_bytes"),
            time_limit_s=None if time_s is None else int(time_s),
        )
        if r.engine == "nextflow" and any(own.get(k) is not None for k in ENGINE_MEASURED):
            values.update(measures("trace", own))
        values.update(_times(own, r, ended_at or _past_end(r, own)))
        rows.append(values)
    if rows:
        conn.execute(insert(attempt_metrics), rows)


def apply_benchmarks(conn: Connection, found: Mapping[str, dict[str, Any]]) -> None:
    """The measures of Snakemake benchmark files, by attempt ID (`failure.benchmark`'s values),
    on the rows that have none yet."""
    query = select(attempts.c.id, attempts.c.resources).where(attempts.c.id.in_(list(found)))
    for r in conn.execute(query).all():
        conn.execute(
            update(attempt_metrics)
            .where(attempt_metrics.c.attempt_id == r.id, attempt_metrics.c.source.is_(None))
            .values(**measures("benchmark", {**(r.resources or {}), **found[r.id]}))
        )


def _from_sacct(row: SacctRow) -> dict[str, Any]:
    found = efficiency.sacct_measure(row)
    elapsed = found["elapsed_s"]
    share = _ratio(row.total_cpu_s, elapsed)
    values: dict[str, Any] = {
        "source": "sacct",
        "cpu_percent": None if share is None else round(100 * share, 2),
        "cpu_eff": _bounded(found["cpu"]),
        "mem_eff": _bounded(found["mem"]),
        "peak_rss_bytes": found["peak_rss_bytes"],
        "realtime_s": elapsed,
        "time_eff": _ratio(elapsed, row.time_limit_s),
    }
    if row.wait_s is not None:
        values["wait_s"] = row.wait_s
    if row.partition is not None and _PARTITION.fullmatch(row.partition):
        values["partition"] = row.partition
    return values


def apply_sacct(conn: Connection, run_id: str, found: Mapping[str, SacctRow | None]) -> None:
    """What `sacct` said of the run's jobs, by job ID. The request comes from it too where the
    engine gave none (Snakemake: always, schedulers §3.7)."""
    jobs = [job for job, row in found.items() if row is not None]
    for i in range(0, len(jobs), CHUNK):
        matched = conn.execute(
            select(
                attempts.c.id,
                attempts.c.native_id,
                attempt_metrics.c.engine,
                attempt_metrics.c.cpus,
                attempt_metrics.c.mem_bytes,
                attempt_metrics.c.time_limit_s,
            )
            .join(attempt_metrics, attempt_metrics.c.attempt_id == attempts.c.id)
            .where(
                attempt_metrics.c.run_id == run_id, attempts.c.native_id.in_(jobs[i : i + CHUNK])
            )
        ).all()
        for r in matched:
            row = found[r.native_id]
            assert row is not None  # noqa: S101 - `jobs` holds the answered ones
            values = _from_sacct(row)
            for column, theirs in (
                ("cpus", row.ncpus),
                ("mem_bytes", row.req_mem_bytes),
                ("time_limit_s", row.time_limit_s),
            ):
                own = getattr(r, column)
                if theirs is not None and (r.engine == "snakemake" or own is None):
                    values[column] = theirs
            conn.execute(
                update(attempt_metrics).where(attempt_metrics.c.attempt_id == r.id).values(**values)
            )


def sync_run(conn: Connection, run_id: str) -> None:
    """The run's columns a row copies and that may change: called on every state change, and by
    whatever moves a run between projects, in its transaction."""
    row = conn.execute(
        select(runs.c.project_id, runs.c.owner_principal_id, runs.c.state).where(
            runs.c.id == run_id
        )
    ).one()
    conn.execute(
        update(attempt_metrics)
        .where(attempt_metrics.c.run_id == run_id)
        .values(project_id=row.project_id, owner_id=row.owner_principal_id, run_state=row.state)
    )


def delete_runs(conn: Connection, run_ids: Sequence[str]) -> None:
    conn.execute(delete(attempt_metrics).where(attempt_metrics.c.run_id.in_(run_ids)))

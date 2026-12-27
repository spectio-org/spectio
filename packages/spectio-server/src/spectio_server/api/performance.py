"""`GET /runs/{id}/performance` (api §5.5): the measures of a run's ended attempts, per process or
rule, read from `attempt_metrics` alone: no file, no `sacct`, no engine. A sync route, so its
query runs off the event loop.
"""

import time
from collections import Counter
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import Connection, Row, func, select
from sqlalchemy.exc import OperationalError

from spectio_server import authz, efficiency
from spectio_server.api import models
from spectio_server.api.problems import Invalid, Problem
from spectio_server.api.runs_read import process_order, read, run_row
from spectio_server.failure import on_slurm
from spectio_server.metrics import newest_attempt
from spectio_server.projector.runs import TERMINAL
from spectio_server.store.schema import attempt_metrics as metrics
from spectio_server.store.schema import attempts, runs, tasks

router = APIRouter(dependencies=[Depends(authz.check_run)])  # P4 §4: one check for the family

# the wire names of `metrics=`, each to its column: nothing else reaches a query
METRICS = {
    name: metrics.c[name]
    for name in (
        "cpu_percent",
        "cpu_eff",
        "peak_rss_bytes",
        "peak_vmem_bytes",
        "mem_eff",
        "realtime_s",
        "time_eff",
        "wait_s",
        "rchar_bytes",
        "wchar_bytes",
        "read_bytes",
        "write_bytes",
    )
}
DEFAULT_METRICS = ("cpu_eff", "mem_eff")
MAX_METRICS = 4
MAX_FILTER, MAX_VALUE = 20, 256
MAX_PROCESSES = 200
MAX_POINTS_PROCESS, MAX_POINTS = 2000, 20000
MAX_ROWS = 1_000_000
BUDGET_S = 5.0


@router.get(
    "/runs/{run_id}/performance",
    response_model=models.RunPerformance,
    response_model_exclude_unset=True,
)
def run_performance(
    request: Request,
    run_id: str,
    process: Annotated[list[str] | None, Query()] = None,
    metrics_: Annotated[list[str] | None, Query(alias="metrics")] = None,
    points: bool = True,
    attempts_: Annotated[Literal["last", "all"], Query(alias="attempts")] = "last",
) -> dict[str, Any]:
    wanted = _wanted(metrics_)
    if process is not None and (
        len(process) > MAX_FILTER or any(len(p) > MAX_VALUE for p in process)
    ):
        raise Invalid(
            "process", f"at most {MAX_FILTER} values of at most {MAX_VALUE} characters each"
        )
    with read(request) as conn, _budget(conn):
        run = run_row(conn, run_id)
        return _performance(conn, request, run, wanted, process, points, attempts_ == "last")


def _wanted(given: list[str] | None) -> list[str]:
    """The metrics of `metrics=a,b` (or repeated), each once; a name not in METRICS is 422."""
    if given is None:
        return list(DEFAULT_METRICS)
    names = list(dict.fromkeys(name for value in given for name in value.split(",")))
    if len(names) > MAX_METRICS:
        raise Invalid("metrics", f"at most {MAX_METRICS} metrics")
    if any(name not in METRICS for name in names):
        raise Invalid("metrics", f"one of {', '.join(METRICS)}")
    return names


@contextmanager
def _budget(conn: Connection) -> Iterator[float]:
    """The connection's queries within BUDGET_S, else `422 range-too-wide` (SQLite). Yields the
    deadline (`time.monotonic`), for the work done in Python between the queries."""
    raw = conn.connection.driver_connection
    assert raw is not None  # noqa: S101 - a live pysqlite connection
    until = time.monotonic() + BUDGET_S
    raw.set_progress_handler(lambda: time.monotonic() > until, 10_000)
    try:
        yield until
    except OperationalError as exc:
        if "interrupted" not in str(exc.orig):
            raise
        raise _too_wide(f"the query took over {BUDGET_S:g} s") from None
    finally:
        raw.set_progress_handler(None, 0)


def _too_wide(detail: str) -> Problem:
    return Problem(422, "range-too-wide", "Range too wide", detail)


def _rows(
    conn: Connection, run_id: str, wanted: list[str], process: list[str] | None, last: bool
) -> list[Row[Any]]:
    """The attempts counted, in task order; `last`: each task's last attempt, when it has ended."""
    mine = [metrics.c.run_id == run_id]
    if process is not None:
        mine.append(metrics.c.process_or_rule.in_(process))
    count = conn.execute(select(func.count()).select_from(metrics).where(*mine)).scalar_one()
    if count > MAX_ROWS:
        raise _too_wide(f"{count} attempts, over {MAX_ROWS}: filter by process")
    columns = dict.fromkeys(
        (
            "process_or_rule",
            "task_id",
            "attempt",
            "tag",
            "partition",
            "source",
            "cpus",
            "mem_bytes",
            "time_limit_s",
            "cpu_percent",
            "cpu_eff",
            "mem_eff",
            "peak_rss_bytes",
            *wanted,
        )
    )
    query = (
        select(*(metrics.c[name] for name in columns), attempts.c.native_id)
        .join(attempts, attempts.c.id == metrics.c.attempt_id)
        .where(*mine)
        .order_by(metrics.c.task_id, attempts.c.launch_n, attempts.c.n)
    )
    if last:  # api §7.2: the last attempt, ended or not
        query = query.where(metrics.c.attempt_id == newest_attempt(metrics.c.task_id))
    return list(conn.execute(query))


def _performance(
    conn: Connection,
    request: Request,
    run: Row[Any],
    wanted: list[str],
    process: list[str] | None,
    points: bool,
    last: bool,
) -> dict[str, Any]:
    rows = _rows(conn, run.id, wanted, process, last)
    of_process: dict[str, list[Row[Any]]] = {}
    for row in rows:
        of_process.setdefault(row.process_or_rule, []).append(row)
    _, order, ranks, planned = process_order(conn, run)
    states = select(tasks.c.process_or_rule, tasks.c.state, func.count()).where(
        tasks.c.run_id == run.id
    )
    if process is not None:
        states = states.where(tasks.c.process_or_rule.in_(process))
    counts: dict[str, Counter[str]] = {}
    for name, state, n in conn.execute(states.group_by(tasks.c.process_or_rule, tasks.c.state)):
        counts.setdefault(name, Counter())[state] = n
    names = sorted(of_process, key=lambda name: ranks.get(name, len(ranks)))
    listed = names[:MAX_PROCESSES]
    items = []
    for name in listed:
        mine = of_process[name]
        tasks_ = counts.get(name, Counter())
        known = planned.get(name)
        items.append(
            {
                "process_or_rule": name,
                "stage_id": order.get(name),
                "pipeline_order": ranks.get(name, len(ranks)),
                "n": len(mine),
                "measured": sum(map(_measured, mine)),
                "jobs": {
                    "done": sum(tasks_[s] for s in efficiency.DONE),
                    "total": max(tasks_.total(), (known.jobs_planned if known else 0) or 0),
                },
                "sources": dict(Counter(r.source for r in mine if r.source is not None)),
                "requested": efficiency.requested([dict(r._mapping) for r in mine]),
                "stats": {metric: _stats(mine, metric) for metric in wanted},
                "waste": efficiency.waste([r.cpu_eff for r in mine], [r.mem_eff for r in mine]),
            }
        )
    answer: dict[str, Any] = {
        "run_id": run.id,
        "measured": sum(map(_measured, rows)),
        "total": len(rows),
        "cached": sum(c[s] for c in counts.values() for s in efficiency.REUSED),
        "pending_accounting": _pending(conn, request, run.id, rows),
        "processes_truncated": len(names) > MAX_PROCESSES,
        "processes": items,
    }
    if points:
        answer["points"] = _points([of_process[name] for name in listed], wanted)
    return answer


def _measured(row: Row[Any]) -> bool:
    """A CPU or memory value (schedulers §3.6)."""
    return any(
        v is not None for v in (row.cpu_percent, row.cpu_eff, row.peak_rss_bytes, row.mem_eff)
    )


def _quantile(ordered: list[float], q: float) -> float:
    """Linear interpolation between the closest ranks, as `numpy.percentile`'s default."""
    at = q * (len(ordered) - 1)
    low = int(at)
    high = min(low + 1, len(ordered) - 1)
    return ordered[low] + (ordered[high] - ordered[low]) * (at - low)


def _stats(rows: list[Row[Any]], metric: str) -> dict[str, Any] | None:
    found = sorted(
        ((value, r) for r in rows if (value := r._mapping[metric]) is not None),
        key=lambda pair: pair[0],
    )
    if not found:
        return None
    return {
        **_distribution([value for value, _ in found]),
        "min_task": {"task_id": found[0][1].task_id, "tag": found[0][1].tag},
        "max_task": {"task_id": found[-1][1].task_id, "tag": found[-1][1].tag},
    }


def _distribution(values: list[float]) -> dict[str, Any]:
    """The statistics of sorted, non-empty `values`."""
    return {
        "n": len(values),
        "min": values[0],
        "q1": round(_quantile(values, 0.25), 4),
        "median": round(_quantile(values, 0.5), 4),
        "q3": round(_quantile(values, 0.75), 4),
        "max": values[-1],
        "mean": round(sum(values) / len(values), 4),
    }


def _points(processes: list[list[Row[Any]]], wanted: list[str]) -> dict[str, Any]:
    """At most MAX_POINTS_PROCESS per process and MAX_POINTS in all: every `stride`-th attempt
    in task order, first per process, then over the whole answer."""
    kept: list[Row[Any]] = []
    stride = 1
    for rows in processes:
        step = -(-len(rows) // MAX_POINTS_PROCESS)
        stride = max(stride, step)
        kept += rows[::step]
    over = -(-len(kept) // MAX_POINTS)
    if over > 1:
        kept = kept[::over]
        stride *= over
    total = sum(map(len, processes))
    names = ("task_id", "attempt", "process_or_rule", "tag", "partition", "source", *wanted)
    return {
        "items": [{name: r._mapping[name] for name in names} for r in kept],
        "truncated": len(kept) < total,
        "stride": stride,
    }


def _pending(conn: Connection, request: Request, run_id: str, rows: list[Row[Any]]) -> int:
    """The counted attempts `sacct` may still answer: those of a SLURM run with accounting on,
    with a job ID and no `sacct` value yet, while the run is live, or once it has ended while
    the server's sweep has them queued."""
    ctx_accounting = request.app.state.accounting
    run = conn.execute(select(runs.c.state, runs.c.environment).where(runs.c.id == run_id)).one()
    if not ctx_accounting.enabled or not on_slurm(run.environment, request.app.state.settings):
        return 0
    waiting = [r.native_id for r in rows if r.native_id is not None and r.source != "sacct"]
    if run.state in TERMINAL:
        return sum(ctx_accounting.status(run_id, job) == "pending" for job in waiting)
    answered = ctx_accounting.rows(run_id)
    return sum(
        job not in answered and ctx_accounting.failed(run_id, job) is None for job in waiting
    )

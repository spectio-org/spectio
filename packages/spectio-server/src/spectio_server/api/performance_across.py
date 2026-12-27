"""`GET /performance:summary`, `/performance/attempts` and `/performance/facets` (api §5.5): the
measures across runs, read from `attempt_metrics` joined to `runs`.

Who may read what is decided in SQL, with the rule of the runs list (`authz.visible_runs`), in
`_where`, which every query of this module goes through: a run's visibility is finer than its
project (§6), so a project filter alone would not do. Statistics are computed in Python as the
rows stream (SQLite has neither quantiles nor time zones).
"""

import time
from collections import Counter
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from threading import Lock
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import Connection, String, case, func, select, type_coerce

from spectio_server import authz
from spectio_server.api import models, performance
from spectio_server.api.problems import Invalid, Problem
from spectio_server.api.runs_read import (
    Cursor,
    Limit,
    _cursor_of,
    measure_keys,
    process_order,
    read,
    run_row,
    sorted_page,
)
from spectio_server.metrics import newest_attempt
from spectio_server.store.schema import RUN_STATES, runs
from spectio_server.store.schema import attempt_metrics as metrics

router = APIRouter()

RANGES = {
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
    "30d": timedelta(days=30),
    "90d": timedelta(days=90),
}
MAX_RANGE = timedelta(days=366)
MAX_HOURLY = timedelta(hours=48)
MAX_GROUPS = 500
MAX_FACET_VALUES = 500
MAX_ORDER_RUNS = 20  # the runs read for `pipeline_order`, newest first
RETRY_AFTER_S = 5
ANOTHER = "another environment"
ENGINES = ("nextflow", "snakemake")
PERIODS = ("hour", "day", "week")
GROUPS = ("process", "partition", "pipeline", "run", *PERIODS)
FILTERS = ("pipeline", "pipeline_version", "process", "partition", "environment", "engine")
COMMON = (*FILTERS, "range", "since", "until", "state", "run_state", "user", "attempts")


class Slots:
    """At most one across-runs query per principal and TOTAL per server at a time."""

    TOTAL = 2

    def __init__(self) -> None:
        self._lock = Lock()
        self._busy: set[str] = set()

    @contextmanager
    def take(self, principal_id: str) -> Iterator[None]:
        with self._lock:
            if principal_id in self._busy or len(self._busy) >= self.TOTAL:
                raise Problem(
                    429,
                    "rate-limited",
                    "Too many performance queries",
                    "Another performance query is running.",
                    headers={"Retry-After": str(RETRY_AFTER_S)},
                )
            self._busy.add(principal_id)
        try:
            yield
        finally:
            with self._lock:
                self._busy.discard(principal_id)


@dataclass
class Filters:
    since: datetime
    until: datetime
    values: dict[str, set[str]]  # the repeatable filters given, by name (FILTERS)
    state: str
    run_state: str | None
    owner: str | None
    last: bool


def _known_params(request: Request, extra: tuple[str, ...]) -> None:
    """A parameter the route does not have is refused, never ignored: an ignored filter would
    answer more than was asked."""
    for name in request.query_params:
        if name not in COMMON and name not in extra:
            raise Invalid(name[:64], "not a parameter of this route")


def _instant(field: str, value: str) -> datetime:
    try:
        found = datetime.fromisoformat(value)
    except ValueError:
        found = None
    if found is None or found.utcoffset() is None or not 1970 <= found.year <= 9000:
        raise Invalid(field, "an ISO 8601 date-time with an offset")
    return found.astimezone(UTC)


def _filters(
    request: Request,
    range_: Annotated[Literal["24h", "7d", "30d", "90d"] | None, Query(alias="range")] = None,
    since: Annotated[str | None, Query(max_length=64)] = None,
    until: Annotated[str | None, Query(max_length=64)] = None,
    pipeline: Annotated[list[str] | None, Query()] = None,
    pipeline_version: Annotated[list[str] | None, Query()] = None,
    process: Annotated[list[str] | None, Query()] = None,
    partition: Annotated[list[str] | None, Query()] = None,
    environment: Annotated[list[str] | None, Query()] = None,
    engine: Annotated[list[str] | None, Query()] = None,
    state: Literal["succeeded", "failed", "all"] = "succeeded",
    run_state: Annotated[str | None, Query(max_length=32)] = None,
    user: Annotated[str | None, Query(max_length=64)] = None,
    attempts_: Annotated[Literal["last", "all"], Query(alias="attempts")] = "last",
) -> Filters:
    given = dict(
        zip(
            FILTERS,
            (pipeline, pipeline_version, process, partition, environment, engine),
            strict=True,
        )
    )
    for name, found in given.items():
        if found is not None and (
            len(found) > performance.MAX_FILTER
            or any(len(v) > performance.MAX_VALUE for v in found)
        ):
            raise Invalid(
                name,
                f"at most {performance.MAX_FILTER} values of at most "
                f"{performance.MAX_VALUE} characters each",
            )
    if engine is not None and any(e not in ENGINES for e in engine):
        raise Invalid("engine", f"one of {', '.join(ENGINES)}")
    if run_state is not None and run_state not in RUN_STATES:
        raise Invalid("run_state", f"one of {', '.join(RUN_STATES)}")

    if since is None and until is None:
        end = datetime.now(UTC)
        start = end - RANGES[range_ or "30d"]
    else:
        if range_ is not None:
            raise Invalid("range", "send range, or since and until, not both")
        end = datetime.now(UTC) if until is None else _instant("until", until)
        start = end - RANGES["30d"] if since is None else _instant("since", since)
        if start >= end:
            raise Invalid("since", "before until")
        if end - start > MAX_RANGE:
            raise Invalid("until", f"at most {MAX_RANGE.days} days after since")

    principal: authz.Principal = request.state.principal
    owner = None
    if principal.single:  # one user: no user filter
        if user not in (None, "me"):
            raise Invalid("user", "this server has one user")
    elif user is None or user == "me":
        owner = principal.id
    elif user.startswith("usr_"):
        owner = user
    else:
        raise Invalid("user", "me, or a user ID")
    return Filters(
        since=start,
        until=end,
        values={name: set(found) for name, found in given.items() if found is not None},
        state=state,
        run_state=run_state,
        owner=owner,
        last=attempts_ == "last",
    )


Wanted = Annotated[Filters, Depends(_filters)]


def _environment(principal: authz.Principal) -> Any:
    """The name of a run's environment (its compute) as the caller may read it: a compute is
    served to its owner only (plan §4), so another owner's is "another environment"."""
    name = runs.c.environment["name"].as_string()
    if principal.single:
        return name
    return case((runs.c.owner_principal_id == principal.id, name), (name.is_not(None), ANOTHER))


def _where(principal: authz.Principal, f: Filters, filtered: bool = True) -> list[Any]:
    """The conditions of every query here, over `attempt_metrics` joined to `runs`: first what
    the caller may read, as the runs list decides it, then the filters. `filtered=False` leaves
    out the repeatable filters (the facets apply each to the others)."""
    mine = [runs.c.deleted_at.is_(None)]
    projects = select(runs.c.project_id).where(runs.c.deleted_at.is_(None))
    if (visible := authz.visible_runs(principal)) is not None:
        mine.append(visible)
        projects = projects.where(visible)
    where = [
        *mine,
        # redundant with the run conditions: it lets the indexes on (project_id, …) work
        metrics.c.project_id.in_(projects.correlate(None)),
        metrics.c.ended_at >= f.since,
        metrics.c.ended_at < f.until,
    ]
    if f.state != "all":
        where.append(metrics.c.state == f.state)
    if f.run_state is not None:
        where.append(metrics.c.run_state == f.run_state)
    if f.owner is not None:
        where.append(metrics.c.owner_id == f.owner)
    if f.last:
        where.append(metrics.c.attempt_id == newest_attempt(metrics.c.task_id))
    if filtered:
        columns = {
            "pipeline": metrics.c.pipeline,
            "pipeline_version": metrics.c.pipeline_version,
            "process": metrics.c.process_or_rule,
            "partition": metrics.c.partition,
            "environment": _environment(principal),
            "engine": metrics.c.engine,
        }
        where += [columns[name].in_(sorted(values)) for name, values in f.values.items()]
    return where


def _scan(*columns: Any) -> Any:
    return select(*columns).select_from(metrics).join(runs, runs.c.id == metrics.c.run_id)


def _count(conn: Connection, principal: authz.Principal, f: Filters, filtered: bool = True) -> int:
    """The rows a route scans, checked first on every route: the caller's rows of the range and
    filters, superseded attempts included (telling them apart costs more than reading them)."""
    where = _where(principal, replace(f, last=False), filtered)
    found = int(conn.execute(_scan(func.count()).where(*where)).scalar_one())
    if found > performance.MAX_ROWS:
        raise performance._too_wide(
            f"{found} jobs, over {performance.MAX_ROWS}: narrow the dates or filter"
        )
    return found


def _check_time(until: float) -> None:
    if time.monotonic() > until:
        raise performance._too_wide(f"the query took over {performance.BUDGET_S:g} s")


@contextmanager
def _query(request: Request) -> Iterator[tuple[Connection, float]]:
    """One of the slots, and a connection whose queries keep to the time budget."""
    with request.app.state.perf_slots.take(request.state.principal.id):
        with read(request) as conn, performance._budget(conn) as until:
            yield conn, until


class _Group:
    def __init__(self, wanted: list[str]) -> None:
        self.n = 0
        self.runs: set[str] = set()
        self.sources: Counter[str] = Counter()
        self.values: list[list[float]] = [[] for _ in wanted]
        self.lowest: list[tuple[float, str, str | None, str] | None] = [None] * len(wanted)
        self.highest: list[tuple[float, str, str | None, str] | None] = [None] * len(wanted)
        self.newest: tuple[str, str] = ("", "")  # (ended_at, run_id): for `pipeline_order`


def _period(stamp: str, kind: str, zone: ZoneInfo) -> str:
    """The start, in `zone`, of the hour, day or week (Monday) of a stored UTC time."""
    local = datetime.fromisoformat(stamp).replace(tzinfo=UTC).astimezone(zone)
    start = local.replace(minute=0, second=0, microsecond=0)
    if kind != "hour":
        start = start.replace(hour=0, fold=0)
        if kind == "week":
            start -= timedelta(days=start.weekday())
    return start.isoformat()


def _group_by(given: list[str] | None, f: Filters) -> list[str]:
    names = ["process"] if given is None else [n for value in given for n in value.split(",")]
    if any(name not in GROUPS for name in names):
        raise Invalid("group_by", f"one of {', '.join(GROUPS)}")
    if len(names) > 2 or len(set(names)) != len(names):
        raise Invalid("group_by", "at most two different keys")
    periods = [n for n in names if n in PERIODS]
    if len(periods) > 1:
        raise Invalid("group_by", f"at most one of {', '.join(PERIODS)}")
    # a second over, so that `range=24h` or a 48 h window sent to the second both pass
    if periods == ["hour"] and f.until - f.since > MAX_HOURLY + timedelta(seconds=1):
        raise Invalid("group_by", "hour is for a range of at most 48 hours")
    return names


@router.get(
    "/performance:summary",
    response_model=models.PerfSummary,
    response_model_exclude_unset=True,
)
def summary(
    request: Request,
    f: Wanted,
    group_by: Annotated[list[str] | None, Query()] = None,
    tz: Annotated[str, Query(max_length=64)] = "UTC",
    metrics_: Annotated[list[str] | None, Query(alias="metrics")] = None,
) -> dict[str, Any]:
    _known_params(request, ("group_by", "tz", "metrics"))
    wanted = performance._wanted(metrics_)
    names = _group_by(group_by, f)
    try:
        zone = ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        raise Invalid("tz", "an IANA time zone, such as Europe/Berlin") from None
    where = _where(request.state.principal, f)
    with _query(request) as (conn, until):
        scanned = _count(conn, request.state.principal, f)
        groups, run_names, all_runs = _collect(conn, where, names, zone, wanted, until)
        jobs = sum(g.n for g in groups.values())
        found = sorted(
            groups.items(), key=lambda kv: (-kv[1].n, tuple((v is None, v or "") for v in kv[0]))
        )
        listed = found[:MAX_GROUPS]
        ranks = _ranks(conn, listed, names)
        items = []
        for key, group in listed:
            _check_time(until)
            items.append(_group_json(key, group, names, wanted, run_names, ranks))
    return {
        "totals": {"jobs": jobs, "runs": len(all_runs)},
        "groups": items,
        "truncated": len(found) > MAX_GROUPS,
        "scanned": scanned,
    }


def _collect(
    conn: Connection,
    where: list[Any],
    names: list[str],
    zone: ZoneInfo,
    wanted: list[str],
    until: float,
) -> tuple[dict[tuple[Any, ...], _Group], dict[str, str | None], set[str]]:
    """The rows of `where`, by group key, as they stream."""
    of_name = {
        "process": metrics.c.process_or_rule,
        "partition": metrics.c.partition,
        "pipeline": metrics.c.pipeline,
        "run": metrics.c.run_id,
    }
    keys = [of_name[n] for n in names if n in of_name]
    period = next((n for n in names if n in PERIODS), None)
    query = _scan(
        metrics.c.run_id,
        runs.c.name,
        metrics.c.task_id,
        metrics.c.tag,
        metrics.c.source,
        type_coerce(metrics.c.ended_at, String),  # as stored, UTC: no datetime per row
        *(metrics.c[name] for name in wanted),
        *(column.label(f"_key{i}") for i, column in enumerate(keys)),
    ).where(*where)
    groups: dict[tuple[Any, ...], _Group] = {}
    run_names: dict[str, str | None] = {}
    periods: dict[tuple[str, int], str] = {}  # by quarter hour: every zone's offset is a multiple
    first, last = 6, 6 + len(wanted)
    for chunk in conn.execute(query).partitions(5000):
        _check_time(until)
        for row in chunk:
            run_id, run_name, task_id, tag, source, ended = row[:first]
            key = tuple(row[last:])
            if period is not None:
                at = (ended[:13], int(ended[14:16]) // 15)
                if (start := periods.get(at)) is None:
                    start = periods[at] = _period(ended, period, zone)
                key = (*key, start)
            if (group := groups.get(key)) is None:
                group = groups[key] = _Group(wanted)
            group.n += 1
            group.runs.add(run_id)
            run_names[run_id] = run_name
            if source is not None:
                group.sources[source] += 1
            if (ended, run_id) > group.newest:
                group.newest = (ended, run_id)
            for i, value in enumerate(row[first:last]):
                if value is None:
                    continue
                group.values[i].append(value)
                low, high = group.lowest[i], group.highest[i]
                if low is None or value < low[0]:
                    group.lowest[i] = (value, task_id, tag, run_id)
                if high is None or value >= high[0]:
                    group.highest[i] = (value, task_id, tag, run_id)
    return groups, run_names, set(run_names)


def _ranks(
    conn: Connection, listed: list[tuple[tuple[Any, ...], _Group]], names: list[str]
) -> dict[str, dict[str, int]]:
    """The `pipeline_order` of each group's newest run (`process` in the key only), for at most
    MAX_ORDER_RUNS runs, the newest first; a group of an older run has none."""
    if "process" not in names:
        return {}
    newest = dict.fromkeys(run for _, run in sorted((g.newest for _, g in listed), reverse=True))
    return {
        run_id: process_order(conn, run_row(conn, run_id))[2]
        for run_id in list(newest)[:MAX_ORDER_RUNS]
    }


def _group_json(
    key: tuple[Any, ...],
    group: _Group,
    names: list[str],
    wanted: list[str],
    run_names: dict[str, str | None],
    ranks: dict[str, dict[str, int]],
) -> dict[str, Any]:
    wire = {"process": "process_or_rule", "partition": "partition", "pipeline": "pipeline"}
    plain = [n for n in names if n not in PERIODS]
    shown: dict[str, Any] = {}
    for name, value in zip(plain, key, strict=False):
        if name == "run":
            shown.update(run_id=value, run_name=run_names[value])
        else:
            shown[wire[name]] = value
    if len(plain) < len(names):
        shown["period_start"] = key[-1]
    stats: dict[str, Any] = {}
    for i, metric in enumerate(wanted):
        values = sorted(group.values[i])
        low, high = group.lowest[i], group.highest[i]
        stats[metric] = None
        if low is not None and high is not None:
            stats[metric] = {
                **performance._distribution(values),
                "min_task": {"task_id": low[1], "tag": low[2], "run_id": low[3]},
                "max_task": {"task_id": high[1], "tag": high[2], "run_id": high[3]},
            }
    process = shown.get("process_or_rule")
    order = ranks.get(group.newest[1], {}).get(process) if process is not None else None
    return {
        "key": shown,
        "runs": len(group.runs),
        "n": group.n,
        "pipeline_order": order,
        "sources": dict(group.sources),
        "stats": stats,
    }


AttemptSort = Literal[
    "-ended_at", "cpu_eff", "mem_eff", "-peak_rss_bytes", "-realtime_s", "-wait_s"
]


def _attempt_keys(sort: str) -> list[tuple[Any, bool, str]]:
    name, descending = sort.lstrip("-"), sort.startswith("-")
    if name == "ended_at":  # never null here: the range filters on it
        return [(metrics.c.ended_at, True, "time"), (metrics.c.attempt_id, False, "text")]
    column = {
        "cpu_eff": metrics.c.cpu_eff,
        "mem_eff": metrics.c.mem_eff,
        "peak_rss_bytes": metrics.c.peak_rss_bytes,
        "realtime_s": metrics.c.realtime_s,
        "wait_s": metrics.c.wait_s,
    }[name]
    return measure_keys(column, descending, metrics.c.attempt_id)


@router.get("/performance/attempts", response_model=models.PerfAttemptList)
def attempts(
    request: Request,
    f: Wanted,
    sort: AttemptSort = "-ended_at",
    limit: Limit = 50,
    cursor: Cursor = None,
) -> dict[str, Any]:
    _known_params(request, ("sort", "limit", "cursor"))
    principal = request.state.principal
    where = _where(principal, f)
    keys = _attempt_keys(sort)
    shown = [
        n
        for n in models.PerfAttempt.model_fields
        if n not in ("run_name", "environment") and n in metrics.c
    ]
    query = _scan(
        *(metrics.c[n] for n in shown),
        runs.c.name.label("run_name"),
        _environment(principal).label("environment"),
    ).where(*where)
    query = sorted_page(query, sort, keys, cursor, limit)
    with _query(request) as (conn, _):
        _count(conn, principal, f)
        rows = conn.execute(query).all()
    items = []
    for row in rows[:limit]:
        item = {n: row._mapping[n] for n in (*shown, "run_name", "environment")}
        for name in ("submitted_at", "started_at", "ended_at"):
            item[name] = None if item[name] is None else item[name].isoformat()
        items.append(item)
    next_ = f"{sort}:{_cursor_of(rows[limit - 1], keys)}" if len(rows) > limit else None
    return {"items": items, "next": next_}


@router.get("/performance/facets", response_model=models.PerfFacets)
def facets(request: Request, f: Wanted) -> dict[str, Any]:
    """One grouped scan of the combinations; each facet then counts those that pass every
    filter but its own."""
    _known_params(request, ())
    principal = request.state.principal
    where = _where(principal, f, filtered=False)
    dims = (
        metrics.c.pipeline,
        metrics.c.pipeline_version,
        metrics.c.process_or_rule,
        metrics.c.partition,
        _environment(principal),
        metrics.c.engine,
    )
    query = _scan(*dims, func.count()).where(*where).group_by(*dims)
    counts: list[Counter[str]] = [Counter() for _ in FILTERS]
    chosen = [f.values.get(name) for name in FILTERS]
    with _query(request) as (conn, until):
        _count(conn, principal, f, filtered=False)
        for chunk in conn.execute(query).partitions(5000):
            _check_time(until)
            for *values, n in chunk:
                missed = [
                    i
                    for i, wanted in enumerate(chosen)
                    if wanted is not None and values[i] not in wanted
                ]
                if len(missed) > 1:
                    continue
                for i, value in enumerate(values):
                    if value is not None and (not missed or missed[0] == i):
                        counts[i][value] += n
    answer: dict[str, Any] = {"truncated": any(len(c) > MAX_FACET_VALUES for c in counts)}
    for name, found in zip(FILTERS, counts, strict=True):
        wire = "process_or_rule" if name == "process" else name
        label = "name" if name == "environment" else "value"
        listed = sorted(found.items(), key=lambda kv: (-kv[1], kv[0]))[:MAX_FACET_VALUES]
        answer[wire] = [{label: value, "n": n} for value, n in listed]
    return answer

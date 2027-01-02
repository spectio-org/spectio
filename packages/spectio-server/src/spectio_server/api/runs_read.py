"""The 0.0.1 read API (P1 Task 18; api §5 note of 2026-10-28, §7).

`GET /runs` and `GET /runs/{id}` return the run with its computed fields of api §7, as far as
0.0.1 has them: `workflow`, `head` (the last launch's, `null` until its head started) and
`summary.tasks`, where `total` is `tasks_expected` when set, else the sum of `task_counts`
(no `tasks_total` column, inbox #78). Lists are `{items, next}` (api §4.1), `next` an opaque
cursor. Every read opens its own connection on the writer's engine: SQLite WAL readers never wait
for the writer. The run's `Location` of `POST /runs` is served here (inbox #86, rule 9).
"""

import base64
import binascii
import heapq
import json
import os
import pwd
import re
import socket
from datetime import UTC, datetime, timedelta, timezone
from importlib.metadata import version
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import AwareDatetime
from sqlalchemy import (
    ColumnElement,
    Connection,
    Float,
    Row,
    Select,
    and_,
    case,
    func,
    literal,
    or_,
    select,
)
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.sql.functions import FunctionElement

from spectio.config import Settings
from spectio.refs import FILTER, ExternalRef, Sources, kind_words, ref_url
from spectio.runner.local import checkable
from spectio.runner.rundir import RUN_ID
from spectio_server import authz, efficiency, gates, resolved
from spectio_server.api import models
from spectio_server.api.problems import Invalid, Problem, not_found
from spectio_server.api.runner_dirs import remote_dirs
from spectio_server.failure import Context, build_failures, dir_run_id, task_resources
from spectio_server.files.confine import NotAllowed, NotFound
from spectio_server.files.pool import READ_TIMEOUT_S, Stalled
from spectio_server.files.taskfiles import head_logs
from spectio_server.metrics import newest_attempt
from spectio_server.resume import command, resume_refusal, resumed_as
from spectio_server.stages.assign import ALL_STEPS
from spectio_server.stages.freeze import FROZEN as STAGES_FROZEN
from spectio_server.stages.state import RunFacts, checkpoint_open, process_status
from spectio_server.stall import run_stall
from spectio_server.store.runs import FLOOR_EVENT
from spectio_server.store.schema import (
    RUN_STATES,
    TASK_STATES,
    attempt_metrics,
    attempts,
    events,
    external_refs,
    launches,
    run_inputs,
    run_processes,
    run_stages,
    runner_commands,
    runs,
    tasks,
    workflow_versions,
    workflows,
)

router = APIRouter(dependencies=[Depends(authz.check_run)])  # P4 §4: one check for the family

Limit = Annotated[int, Query(ge=1, le=200)]
Cursor = Annotated[str | None, Query(max_length=512)]
DONE_STATES = ("succeeded", "cached", "stored")  # the ends of a task that ran or was reused
RULEGRAPH = "spectio.engine.snakemake.rulegraph"
RUN_INFO = "spectio.engine.snakemake.run_info"
DAG_UPDATED = "spectio.engine.snakemake.dag_updated"

_last_n = (
    select(launches.c.run_id, func.max(launches.c.n).label("n"))
    .group_by(launches.c.run_id)
    .subquery()
)
_RUN_COLUMNS = (
    runs.c.id,
    runs.c.name,
    runs.c.state,
    runs.c.origin,
    runs.c.owner_principal_id,  # the run's owner (P4 §1): the detail names who may share it
    runs.c.created_at,
    runs.c.started_at,
    runs.c.ended_at,
    runs.c.failure,
    runs.c.task_counts,
    runs.c.tasks_expected,
    runs.c.engine_version,
    runs.c.parent_run_id,
    runs.c.lineage_id,
    runs.c.launch_dir,
    runs.c.results_dir,
    runs.c.engine_settings,
    runs.c.environment,
    runs.c.target,
    runs.c.pinned,
    runs.c.default_resources,
    runs.c.config_file,
    runs.c.set_resources,
    runs.c.process_overrides,
    runs.c.main_script,
    workflows.c.engine,
    workflows.c.location,
    workflows.c.name.label("workflow_name"),
    workflow_versions.c.version.label("workflow_version"),
    workflow_versions.c.version_source.label("workflow_version_source"),
    workflow_versions.c.revision,
    workflow_versions.c.commit.label("workflow_commit"),
    launches.c.head_native_id,
    launches.c.head_host,
    launches.c.host_boot_id,
    launches.c.engine_session_id,
    launches.c.exited_at,
    launches.c.exit_code,
)


def _runs_query(*extra: Any) -> Select[Any]:
    """The runs not deleted (FU-P3-115a: `POST /runs:delete` soft deletes), with `extra`
    columns."""
    return (
        select(*_RUN_COLUMNS, *extra)
        .join(workflow_versions, workflow_versions.c.id == runs.c.workflow_version_id)
        .join(workflows, workflows.c.id == workflow_versions.c.workflow_id)
        .outerjoin(_last_n, _last_n.c.run_id == runs.c.id)
        .outerjoin(launches, and_(launches.c.run_id == runs.c.id, launches.c.n == _last_n.c.n))
        .where(runs.c.deleted_at.is_(None))
    )


def read(request: Request) -> Connection:
    return request.app.state.writer.engine.connect()  # type: ignore[no-any-return]


def _iso(value: datetime | None) -> str | None:
    return None if value is None else value.isoformat()


def _profiles(conn: Connection, run_ids: list[str]) -> dict[str, list[str]]:
    """The profiles of each run's `launch` command (the store keeps them nowhere else)."""
    rows = conn.execute(
        select(runner_commands.c.run_id, runner_commands.c.payload).where(
            runner_commands.c.kind == "launch", runner_commands.c.run_id.in_(run_ids)
        )
    )
    return {r.run_id: list((r.payload or {}).get("profiles", [])) for r in rows}


def _stage_modes(conn: Connection, run_ids: list[str]) -> dict[str, str]:
    """`summary.stage_mode` (api §7): `declared` or `detected` from the run's frozen stages,
    `quarters` when it has none (the progress bar's four quarters, ui-spec §5.1.1)."""
    rows = conn.execute(
        select(run_stages.c.run_id, run_stages.c.source)
        .where(run_stages.c.run_id.in_(run_ids))
        .distinct()
    )
    return {r.run_id: r.source for r in rows}  # one source per run: the freeze writes one


def _checkpoints(conn: Connection, rows: list[Row[Any]]) -> dict[str, tuple[list[str], int]]:
    """Per run, its open checkpoints (rules that may add jobs, P1 Task 34) and its count of
    `snakemake.dag_updated`."""
    ids = [r.id for r in rows]
    state = {r.id: r.state for r in rows}
    marked = conn.execute(
        select(run_processes.c.run_id, run_processes.c.name, run_processes.c.jobs_planned)
        .where(run_processes.c.run_id.in_(ids), run_processes.c.is_checkpoint)
        .order_by(run_processes.c.position)
    ).all()
    counts: dict[tuple[str, str], dict[str, int]] = {}
    if marked:
        for run_id, rule, task_state, n in conn.execute(
            select(tasks.c.run_id, tasks.c.process_or_rule, tasks.c.state, func.count())
            .where(
                tasks.c.run_id.in_(ids),
                tasks.c.process_or_rule.in_({m.name for m in marked}),
            )
            .group_by(tasks.c.run_id, tasks.c.process_or_rule, tasks.c.state)
        ):
            counts.setdefault((run_id, rule), {})[task_state] = n
    found: dict[str, tuple[list[str], int]] = {i: ([], 0) for i in ids}
    for m in marked:
        if checkpoint_open(counts.get((m.run_id, m.name), {}), m.jobs_planned, state[m.run_id]):
            found[m.run_id][0].append(m.name)
    for run_id, n in conn.execute(
        select(events.c.run_id, func.count())
        .where(events.c.run_id.in_(ids), events.c.type == DAG_UPDATED)
        .group_by(events.c.run_id)
    ):
        found[run_id] = (found[run_id][0], n)
    return found


def _step(request: Request, row: Row[Any], preparing: dict[str, str]) -> str | None:
    """The run's `preparing_step` (api §5.16): the server's preparation of a `preparing` run,
    then, until the first task, the step its head is on."""
    if row.state == "preparing":
        return preparing.get(row.id)
    if row.state in ("queued", "running") and not row.task_counts:
        return request.app.state.writer.head_steps.get(row.id)  # type: ignore[no-any-return]
    return None


def run_json(
    row: Row[Any],
    profiles: list[str],
    stage_mode: str | None = None,
    checkpoints: tuple[list[str], int] = ([], 0),
    preparing_step: str | None = None,
    links: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    counts: dict[str, int] = row.task_counts or {}
    total = row.tasks_expected if row.tasks_expected is not None else sum(counts.values())
    head = None
    if row.origin == "cli-observed" and row.head_host is not None:
        # its pointer's head (P1 Task 25): checked only on the server's host and boot (§13.8)
        head = {
            "session": None,
            "node": row.head_host,
            "alive": row.exited_at is None,
            "exit_code": row.exit_code,
            "checked": checkable(row.head_host, row.host_boot_id),
        }
    elif row.head_native_id is not None:  # the head started
        head = {
            "session": row.head_native_id,
            "node": socket.gethostname(),  # both launchers' heads run on the server's node
            "alive": row.exited_at is None,
            "exit_code": row.exit_code,
            "checked": True,
        }
    return {
        "id": row.id,
        "name": row.name,
        "state": row.state,
        # api §5.16: the step of the preparation, then of the head, before the first task
        "preparing_step": preparing_step,
        "origin": row.origin,
        "created_at": _iso(row.created_at),
        "started_at": _iso(row.started_at),
        "ended_at": _iso(row.ended_at),
        "workflow": {
            "engine": row.engine,
            "engine_version": row.engine_version,
            "location": row.location,
            "name": row.workflow_name,
            "version": row.workflow_version,
            "revision": row.revision,
            "commit": row.workflow_commit,
            "main_script": row.main_script,
        },
        "profiles": profiles,
        "environment": row.environment,  # null for a run started from a terminal (FU-P3-86a)
        "target": row.target,  # one module or one rule; null: the whole pipeline (api §5.10)
        "pinned": row.pinned,
        "links": links or [],  # records of other tools, counted (api §7)
        "failure": row.failure,
        "head": head,
        "task_counts": counts,
        "summary": {
            "tasks": {
                "done": sum(counts.get(s, 0) for s in DONE_STATES),
                "total": total,
                "failed": counts.get("failed", 0),
                "cached": counts.get("cached", 0),
                "lower_bound": bool(checkpoints[0]),
            },
            "last_failure": row.failure,
            "stage_mode": stage_mode or "quarters",
            "open_checkpoints": checkpoints[0],
            "dag_updates": checkpoints[1],
        },
    }


def run_row(conn: Connection, run_id: str) -> Row[Any]:
    """The run's row, or 404 `not-found`."""
    row = None
    if RUN_ID.fullmatch(run_id):
        row = conn.execute(_runs_query().where(runs.c.id == run_id)).one_or_none()
    if row is None:
        raise not_found(f"no run {run_id[:64]!r}")
    return row


def refs_of(conn: Connection, run_id: str) -> list[ExternalRef]:
    """The records of other tools linked to the run (api §7), by reference."""
    c = external_refs.c
    query = select(c.ref, c.role, c.name).where(c.object_type == "run", c.object_id == run_id)
    return [
        ExternalRef(ref=r.ref, role=r.role, name=r.name)
        for r in conn.execute(query.order_by(c.ref))
    ]


def refs_json(refs: list[ExternalRef], sources: Sources) -> list[dict[str, Any]]:
    return [{**r.model_dump(), "url": ref_url(sources, r.ref)} for r in refs]


def _links(
    conn: Connection, run_ids: list[str], sources: Sources
) -> dict[str, list[dict[str, Any]]]:
    """Per run, its references counted by source, type and role: one query for the page. A group
    of one says where it opens."""
    c = external_refs.c
    groups = (c.object_id, c.kind, c.role)
    query = (
        select(*groups, func.count().label("n"), func.min(c.ref).label("ref"))
        .where(c.object_type == "run", c.object_id.in_(run_ids))
        .group_by(*groups)
        .order_by(*groups)
    )
    found: dict[str, list[dict[str, Any]]] = {}
    for r in conn.execute(query):
        url = ref_url(sources, r.ref) if r.n == 1 else None
        found.setdefault(r.object_id, []).append(
            {**kind_words(sources, r.kind, r.n), "role": r.role, "count": r.n, "url": url}
        )
    return found


def context(request: Request) -> Context:
    """What a view reads files and accounting with (P1 Task 29)."""
    state = request.app.state
    return Context(
        state.settings.runs_root,
        state.files,
        state.accounting,
        READ_TIMEOUT_S,
        state.settings,
        state.measures,
        state.stall,
        state.depictio,
        None if state.central is None else lambda run_id, dirs: remote_dirs(request, run_id, dirs),
    )


def run_detail(
    conn: Connection, run_id: str, ctx: Context, preparing_step: str | None = None
) -> dict[str, Any]:
    """The run, with its failures (P1 Task 29): each job that failed on its last attempt; and
    its command, parent, children and whether it can be resumed (P1 Task 30). `preparing_step`
    is the run's step while it is `preparing` (api §5.16)."""
    row = run_row(conn, run_id)
    found = run_json(
        row,
        _profiles(conn, [run_id]).get(run_id, []),
        _stage_modes(conn, [run_id]).get(run_id),
        _checkpoints(conn, [row])[run_id],
        preparing_step,
        _links(conn, [run_id], ctx.settings.sources).get(run_id),
    )
    frozen = conn.execute(
        select(events.c.payload).where(events.c.run_id == run_id, events.c.type == STAGES_FROZEN)
    ).scalar()
    note = (frozen or {}).get("note")
    basis = (frozen or {}).get("basis")
    params = conn.execute(
        select(run_inputs.c.content)
        .where(run_inputs.c.run_id == run_id, run_inputs.c.kind == "params")
        .order_by(run_inputs.c.version.desc())
        .limit(1)
    ).scalar()
    failures, total = build_failures(conn, run_id, dir_run_id(row), row.engine, row.failure, ctx)
    reason = resume_refusal(conn, row, ctx)
    refs = refs_of(conn, run_id)
    sends = ctx.depictio if results_of(row) else None
    used = _resolved(conn, run_id, row)
    return {
        **found,
        "not_recorded": _not_recorded(conn, row, used["params_reason"]),
        "depictio": sends.state(run_id, row.state, refs) if sends else None,  # api §13.3
        "owner_principal_id": row.owner_principal_id,  # P4 §1: the one who may share the run
        "gate": gates.of_run(conn, run_id),  # T12
        "params": params or {},
        **used,
        "external_refs": refs_json(refs, ctx.settings.sources),
        "stages_note": note if isinstance(note, str) else None,
        "stages_basis": basis if isinstance(basis, list) else [],
        "stall": run_stall(conn, row, ctx),
        "failures": failures,
        "failures_total": total,
        "command": command(conn, row, ctx.settings),
        "parent_run_id": row.parent_run_id,
        "resumed_as": resumed_as(conn, run_id),
        "actions": {"resume": {"allowed": reason is None, "reason": reason}},
        "results_dir": results_of(row),
        "engine_settings": {
            # `notemp` is the command line's, which no event carries: null (P1 Task 34)
            "cleanup": (row.engine_settings or {}).get("cleanup"),
            "notemp": None,
        },
        "default_resources": row.default_resources,  # api §5.7 (FU-P3-110a)
        "config_file": row.config_file,
        "set_resources": row.set_resources,  # api §5.7: as sent, null when none
        "process_overrides": row.process_overrides,
        "resource_notes": _floor_notes(conn, run_id),
        "head_logs": _head_logs(row, ctx),
    }


def _resolved(conn: Connection, run_id: str, row: Any) -> dict[str, Any]:
    """`params_resolved`, the configuration the run used, or `params_reason`, why there is none
    to show (ui-spec §4.4)."""
    found = resolved.latest(conn, run_id)
    engine = "Nextflow" if row.engine == "nextflow" else "Snakemake"
    if found is not None and "omitted" not in found:
        shown = {k: found.get(k, {}) for k in ("values", "origins")}
        shown["values"] = resolved.masked(shown["values"])  # a second line after the writer's
        return {"params_resolved": {"source": found["source"], **shown}, "params_reason": None}
    if found is not None:
        why = (
            "The configuration is larger than 48 KiB, so it was not recorded."
            if found["omitted"] == "too_large"
            else f"{engine}'s configuration could not be read."
        )
    elif row.state in ("preparing", "queued"):
        why = f"They are recorded when {engine} starts the workflow."
    else:
        why = (
            f"Not recorded: the run ran before Spectio recorded them, or {engine} stopped before "
            "starting the workflow."
        )
    return {"params_resolved": None, "params_reason": why}


def _not_recorded(conn: Connection, row: Any, params_reason: str | None) -> list[dict[str, str]]:
    """What an ended run should show and does not, and why, for the run page's one line
    (ui-spec §4.4) and `coverage.py`."""
    if row.state not in ("succeeded", "failed", "cancelled"):
        return []
    found: list[tuple[str, str]] = []
    if row.workflow_commit is None:
        found.append(
            ("commit", "no clean Git checkout at launch, or launched before Spectio kept it")
        )
    if params_reason is not None:
        why = params_reason.removeprefix("Not recorded: ").rstrip(".")
        found.append(("parameters", why))
    if row.target is None:  # one module or one rule has no stages (api §5.10)
        stages = list(
            conn.execute(select(run_stages.c.name).where(run_stages.c.run_id == row.id)).scalars()
        )
        outside = conn.execute(
            select(func.count())
            .select_from(tasks)
            .where(tasks.c.run_id == row.id, tasks.c.stage_id.is_(None))
        ).scalar_one()
        if not stages:
            found.append(("stages", "no stage was recorded"))
        elif stages == [ALL_STEPS]:
            found.append(("stages", "nothing in the pipeline groups its steps"))
        elif outside:
            found.append(("stages", f"{outside} task(s) in no declared stage"))
    if not _has_graph(conn, row):
        found.append(("graph", "the engine sent none, or one too large to send"))
    if results_of(row) is None:
        found.append(("results", "no results folder is known"))
    return [{"item": item, "reason": reason} for item, reason in found]


def _has_graph(conn: Connection, row: Any) -> bool:
    """Whether the engine sent its DAG: a Snakemake rule graph, or `onFlowBegin`'s `dag`."""
    mine = events.c.run_id == row.id
    if row.engine == "snakemake":
        query = select(events.c.id).where(mine, events.c.type == RULEGRAPH)
    else:
        query = select(events.c.id).where(
            mine,
            events.c.type == "spectio.engine.nextflow.onFlowBegin",
            func.json_extract(events.c.payload, "$.dag.processes").is_not(None),
        )
    return conn.execute(query.limit(1)).first() is not None


def _floor_notes(conn: Connection, run_id: str) -> list[str]:
    """What the SLURM memory floor raised at the run's launch, in words (api §5.7): the notes of
    its `spectio.run.memory_floor` event; none when it raised nothing."""
    found = conn.execute(
        select(events.c.payload).where(events.c.run_id == run_id, events.c.type == FLOOR_EVENT)
    ).scalar()
    notes = (found or {}).get("notes")
    return [n for n in notes if isinstance(n, str)] if isinstance(notes, list) else []


def _head_logs(row: Row[Any], ctx: Context) -> list[str]:
    """The head logs there are (FU-P3-124), read in the file pool; none for a run from a
    terminal, or when its launch directory cannot be read in time."""
    if row.origin == "cli-observed":
        return []
    try:
        found: list[str] = ctx.files.run(lambda: head_logs(ctx.runs_root, row.id), ctx.timeout_s)
    except (Stalled, NotFound, NotAllowed, OSError):
        return []
    return found


def results_of(row: Row[Any]) -> str | None:
    """The run's results directory, or None: unknown, or a run started from a terminal, whose
    files Spectio does not serve in 0.0.1 (P1 Task 31)."""
    return None if row.origin == "cli-observed" else row.results_dir


# --- Cursors: base64url of the sort values of the page's last row, or of the ID alone when it
# is the sort key (tasks) -------------------------------------------------------------------


class _Seconds(FunctionElement[float]):
    """`end - start` in seconds, NULL when either is: SQLite has no interval type. Its
    `julianday` reads the stored `YYYY-MM-DD HH:MM:SS.SSSSSS` text, any count of fraction digits
    (https://www.sqlite.org/lang_datefunc.html, "Time Values")."""

    type = Float()
    inherit_cache = True


@compiles(_Seconds, "sqlite")
def _seconds_sqlite(element: _Seconds, compiler: Any, **kw: Any) -> str:
    start, end = (compiler.process(c, **kw) for c in element.clauses)
    return f"((julianday({end}) - julianday({start})) * 86400.0)"


@compiles(_Seconds, "postgresql")
def _seconds_postgresql(element: _Seconds, compiler: Any, **kw: Any) -> str:
    start, end = (compiler.process(c, **kw) for c in element.clauses)
    return f"EXTRACT(EPOCH FROM ({end} - {start}))"


RunSort = Literal[
    "-created_at",
    "-ended_at",
    "name",
    "-name",
    "state",
    "-state",
    "started_at",
    "-started_at",
    "duration",
    "-duration",
]
NO_END = 1e15  # seconds: a run with no duration sorts after every real one


def _run_keys(sort: str) -> list[tuple[Any, bool, str]]:
    """The keyset of `GET /runs?sort=` as (expression, descending, kind): pinned runs first but
    for `-ended_at` (Home's recently ended), then the key, then the ID in the key's direction
    (api §5 note of 2026-11-10). Every expression is NOT NULL, so a row compares."""
    descending, name = sort.startswith("-"), sort.lstrip("-")
    key: Any
    kind = "time"
    if name == "name":
        key, kind = func.coalesce(runs.c.name, ""), "text"
    elif name == "state":
        key, kind = runs.c.state, "text"
    elif name == "started_at":  # a run not started takes its creation
        key = func.coalesce(runs.c.started_at, runs.c.created_at)
    elif name == "duration":  # a run not ended comes last, in both directions
        seconds = _Seconds(runs.c.started_at, runs.c.ended_at)
        key, kind = func.coalesce(seconds, -1.0 if descending else NO_END), "number"
    else:  # created_at, ended_at (the route keeps ended runs only)
        key = runs.c[name]
    keys = [(key, descending, kind), (runs.c.id, descending, "text")]
    return keys if name == "ended_at" else [(runs.c.pinned, True, "bool"), *keys]


def _encode(value: Any) -> str:
    raw = json.dumps(value)
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def _value(raw: Any, kind: str) -> Any:
    if kind == "time":
        at = datetime.fromisoformat(raw)  # TypeError when not a string
        if at.utcoffset() is None:  # the store takes aware times only
            raise ValueError("naive")
        return at
    types = {"bool": (bool,), "text": (str,), "number": (int, float)}[kind]
    if not isinstance(raw, types) or (kind == "number" and isinstance(raw, bool)):
        raise ValueError(f"not a {kind}")
    return raw


def _decode(cursor: str, kinds: list[str]) -> list[Any]:
    try:
        found = json.loads(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)))
        if not isinstance(found, list) or len(found) != len(kinds):
            raise ValueError("not a list of the sort's values")
        return [_value(v, k) for v, k in zip(found, kinds, strict=True)]
    except (ValueError, TypeError, binascii.Error):
        raise Invalid("cursor", "not a cursor this server gave") from None


def _keyset(
    query: Select[Any], keys: list[tuple[Any, bool, str]], cursor: str | None, limit: int
) -> Select[Any]:
    """The rows after the cursor's in the order of `keys`, one more than `limit`."""
    if cursor is not None:
        values = _decode(cursor, [kind for _, _, kind in keys])
        bound = [literal(v, key.type) for (key, _, _), v in zip(keys, values, strict=True)]
        after = []
        for i, (key, descending, _) in enumerate(keys):
            same = [k == v for (k, _, _), v in zip(keys[:i], bound[:i], strict=True)]
            after.append(and_(*same, key < bound[i] if descending else key > bound[i]))
        query = query.where(or_(*after))
    order = [key.desc() if descending else key.asc() for key, descending, _ in keys]
    return query.order_by(*order).limit(limit + 1)


def _decode_id(cursor: str) -> str:
    try:
        found = json.loads(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)))
    except (ValueError, TypeError, binascii.Error):
        found = None
    if not isinstance(found, str):
        raise Invalid("cursor", "not a cursor this server gave")
    return found


def _cursor_of(row: Row[Any], keys: list[tuple[Any, bool, str]]) -> str:
    values = list(row[-len(keys) :])
    return _encode([v.isoformat() if isinstance(v, datetime) else v for v in values])


def _states(value: str | None, allowed: tuple[str, ...]) -> list[str] | None:
    if value is None:
        return None
    found = value.split(",")
    bad = [s for s in found if s not in allowed]
    if bad:
        raise Invalid("state", f"not a state: {', '.join(repr(b[:32]) for b in bad[:5])}")
    return found


# --- Routes ----------------------------------------------------------------------------------


# Where a run's pipeline comes from, as the Runs list filters it (`?source=`): the two community
# collections by their GitHub organisation, then the other kinds of `workflows.source`.
RunSource = Literal["nf-core", "snakemake-workflows", "module-registry", "git", "local"]
_COLLECTIONS = ("nf-core", "snakemake-workflows")
_location = func.lower(workflows.c.location)
_run_source = case(
    (workflows.c.source == "module-registry", "module-registry"),
    (workflows.c.source.in_(("local", "module-local")), "local"),
    *(
        (
            or_(
                _location.startswith(f"{name}/", autoescape=True),
                _location.contains(f"github.com/{name}/", autoescape=True),
            ),
            name,
        )
        for name in _COLLECTIONS
    ),
    else_="git",
)
_run_workflow = func.coalesce(workflows.c.name, workflows.c.location)
_failure_class = runs.c.failure["class"].as_string()


class RunFilters:
    """The filters `GET /runs` and `GET /runs:summary` share, but for `state` (api §5)."""

    def __init__(
        self,
        q: Annotated[str | None, Query(max_length=200)] = None,
        target: Literal["any", "none", "module", "rule"] | None = None,
        engine: Literal["nextflow", "snakemake"] | None = None,
        source: RunSource | None = None,
        workflow: Annotated[str | None, Query(max_length=500)] = None,
        failure: Annotated[str | None, Query(max_length=64)] = None,
        since: AwareDatetime | None = None,
        until: AwareDatetime | None = None,
    ) -> None:
        self.q, self.target, self.engine, self.source = q, target, engine, source
        self.workflow, self.failure, self.since, self.until = workflow, failure, since, until

    def where(self) -> list[ColumnElement[bool]]:
        found: list[ColumnElement[bool]] = []
        if self.q:  # anywhere in the run's or the pipeline's name, its `%` and `_` as text
            found.append(
                or_(
                    runs.c.name.icontains(self.q, autoescape=True),
                    _run_workflow.icontains(self.q, autoescape=True),
                )
            )
        if self.target == "none":  # SQL NULL; a JSON null is never stored (`insert_run`)
            found.append(runs.c.target.is_(None))
        elif self.target is not None:
            found.append(runs.c.target.is_not(None))
            if self.target != "any":
                found.append(runs.c.target["kind"].as_string() == self.target)
        if self.engine is not None:
            found.append(workflows.c.engine == self.engine)
        if self.source is not None:
            found.append(_run_source == self.source)
        if self.workflow is not None:
            found.append(_run_workflow == self.workflow)
        if self.failure is not None:
            found.append(and_(runs.c.state == "failed", _failure_class == self.failure))
        if self.since is not None:
            found.append(runs.c.created_at >= self.since)
        if self.until is not None:
            found.append(runs.c.created_at < self.until)
        return found


Filters = Annotated[RunFilters, Depends()]


@router.get("/runs", response_model=models.RunList)
def list_runs(
    request: Request,
    filters: Filters,
    state: Annotated[str | None, Query(max_length=200)] = None,
    sort: RunSort = "-created_at",
    external_ref: Annotated[str | None, Query(pattern=FILTER)] = None,
    limit: Limit = 50,
    cursor: Cursor = None,
    offset: Annotated[int | None, Query(ge=0, le=1_000_000)] = None,
) -> dict[str, Any]:
    """Newest first by `created_at`, or by the sort of `_run_keys`, pinned runs first;
    `sort=-ended_at`: ended runs only, by end time (FU-P3-115a). `target=any` lists runs of
    one module or one rule only, `none` whole-pipeline runs (§5.10); `external_ref=` the runs
    linked to that record (§7), or to any of that type (`labid:dataset`) or source (`labid`).
    `offset=` opens a page by its number, `cursor=` follows the last one; `total` counts every
    run the filters keep."""
    if cursor is not None and offset is not None:
        raise Invalid("offset", "give a cursor or an offset, not both")
    states = _states(state, RUN_STATES)
    keys = _run_keys(sort)
    query = _runs_query(*(key.label(f"_key{i}") for i, (key, _, _) in enumerate(keys)))
    query = query.where(*filters.where())
    if (visible := authz.visible_runs(request.state.principal)) is not None:
        query = query.where(visible)  # P4 §4: the caller's own and shared runs only
    if sort == "-ended_at":
        query = query.where(runs.c.ended_at.is_not(None))
    if states is not None:
        query = query.where(runs.c.state.in_(states))
    if external_ref is not None:
        ref = external_refs.c.ref
        if "/" in external_ref:
            same = ref == external_ref
        else:  # a prefix up to its separator, compared as text: no LIKE pattern
            start = external_ref + ("/" if ":" in external_ref else ":")
            same = func.substr(ref, 1, len(start)) == start
        linked = select(external_refs.c.object_id).where(external_refs.c.object_type == "run", same)
        query = query.where(runs.c.id.in_(linked))
    counted = query.with_only_columns(func.count(), maintain_column_froms=True).order_by(None)
    query = _keyset(query, keys, cursor, limit).offset(offset)
    with read(request) as conn:
        rows = conn.execute(query).all()
        total = conn.execute(counted).scalar_one()
        page = [r.id for r in rows[:limit]]
        profiles, modes = _profiles(conn, page), _stage_modes(conn, page)
        marked = _checkpoints(conn, list(rows[:limit]))
        links = _links(conn, page, request.app.state.settings.sources)
    steps = request.app.state.preparing.steps(page)
    items = [
        run_json(
            r,
            profiles.get(r.id, []),
            modes.get(r.id),
            marked[r.id],
            _step(request, r, steps),
            links.get(r.id),
        )
        for r in rows[:limit]
    ]
    next_ = _cursor_of(rows[limit - 1], keys) if len(rows) > limit else None
    return {"items": items, "next": next_, "total": total}


@router.get("/runs:summary", response_model=models.Summary)
def runs_summary(
    request: Request,
    filters: Filters,
    group_by: Literal["state", "engine", "source", "workflow", "target", "failure"] = "state",
    state: Annotated[str | None, Query(max_length=200)] = None,
) -> dict[str, Any]:
    """Counts over the runs the filters keep, by state or by one of the filters' own values
    (the choices of the Runs list). No filter: every run."""
    states = _states(state, RUN_STATES)
    key = {
        "state": runs.c.state,
        "engine": workflows.c.engine,
        "source": _run_source,
        "workflow": _run_workflow,
        "target": func.coalesce(runs.c.target["kind"].as_string(), "none"),
        "failure": _failure_class,
    }[group_by]
    query = (
        select(key.label("key"), func.count().label("n"))
        .select_from(runs)
        .join(workflow_versions, workflow_versions.c.id == runs.c.workflow_version_id)
        .join(workflows, workflows.c.id == workflow_versions.c.workflow_id)
        .where(runs.c.deleted_at.is_(None), key.is_not(None), *filters.where())
        .group_by(key)
        .order_by(key)
    )
    if group_by == "failure":
        query = query.where(runs.c.state == "failed")
    if states is not None:
        query = query.where(runs.c.state.in_(states))
    if (visible := authz.visible_runs(request.state.principal)) is not None:
        query = query.where(visible)  # P4 §4: the caller's own and shared runs only
    with read(request) as conn:
        return {"groups": [{"key": r.key, "count": r.n} for r in conn.execute(query)]}


@router.get("/runs:activity", response_model=models.RunsActivity)
def runs_activity(
    request: Request,
    since: AwareDatetime,
    utc_offset: Annotated[int, Query(ge=-14 * 60, le=14 * 60)] = 0,
) -> dict[str, Any]:
    """Home's Activity: every run created since `since`, by the day of its creation at
    `utc_offset` minutes from UTC, with the tasks done. At most 92 days back."""
    if since < datetime.now(UTC) - timedelta(days=92):
        raise Invalid("since", "at most 92 days ago")
    query = select(runs.c.created_at, runs.c.state, runs.c.task_counts).where(
        runs.c.deleted_at.is_(None), runs.c.created_at >= since
    )
    if (visible := authz.visible_runs(request.state.principal)) is not None:
        query = query.where(visible)  # P4 §4: the caller's own and shared runs only
    zone = timezone(timedelta(minutes=utc_offset))
    days: dict[str, dict[str, Any]] = {}
    with read(request) as conn:
        for created_at, state, counts in conn.execute(query):
            key = created_at.astimezone(zone).date().isoformat()
            day = days.setdefault(key, {"day": key})
            kind = state if state in ("succeeded", "failed", "cancelled") else "active"
            day[kind] = day.get(kind, 0) + 1
            done = sum((counts or {}).get(s, 0) for s in ("succeeded", "cached", "stored"))
            day["tasks_done"] = day.get("tasks_done", 0) + done
    return {"days": [days[key] for key in sorted(days)]}


@router.get("/version", response_model=models.ServerVersion)
def server_version(request: Request) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    try:
        account = pwd.getpwuid(os.getuid()).pw_name
    except KeyError:
        account = str(os.getuid())
    return {
        "version": version("spectio"),
        "node": socket.gethostname(),
        "runs_root": str(settings.runs_root),
        "account": account,
        "executor": settings.executor,
        "features": {"single_target": settings.features.single_target},  # api §5.10
    }


@router.get("/runs/{run_id}", response_model=models.RunDetail)
def get_run(request: Request, run_id: str) -> dict[str, Any]:
    with read(request) as conn:
        row = run_row(conn, run_id)
        steps = request.app.state.preparing.steps([run_id])
        detail = run_detail(conn, run_id, context(request), _step(request, row, steps))
    if request.app.state.central is not None and row.origin != "cli-observed":
        detail["head_logs"] = _runner_head_logs(request, run_id)
    return detail


def _runner_head_logs(request: Request, run_id: str) -> list[str]:
    """`_head_logs` in central mode: the files are on the owner's runner; none when it cannot
    tell."""
    runs_root = request.app.state.settings.runs_root
    try:
        return head_logs(runs_root, run_id, remote_dirs(request, run_id, run_id))
    except (Problem, NotFound, NotAllowed):
        return []


@router.get("/runs/{run_id}/processes", response_model=models.ProcessList)
def list_processes(request: Request, run_id: str) -> dict[str, Any]:
    """One item per process or rule in first-seen order (ui-spec §4.4): for Snakemake the rules
    by their first job, then those the freeze recorded in the rule files' order (FU-P3-107);
    for Nextflow those the projector recorded (`onProcessCreate`, a first task), in that order;
    then any known from tasks only (a database from before P1 Task 27), in their first task's
    order. Each keeps the stage it froze with.
    Each has its `status`, the `efficiency` of its jobs (P1 Task 34), and its `pipeline_order`
    (FU-P3-82)."""
    with read(request) as conn:
        run = run_row(conn, run_id)
        return {"items": process_items(conn, run, context(request))[0]}


def process_items(
    conn: Connection, run: Row[Any], ctx: Context
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    """The items of `GET /runs/{id}/processes` (the nodes of the run's graph, #160), and the
    jobs of `task_resources` they were computed from, by task ID."""
    run_id = run.id
    mine = tasks.c.run_id == run_id
    graphs, order, ranks, rows = process_order(conn, run)
    counts = conn.execute(
        select(tasks.c.process_or_rule, tasks.c.state, func.count())
        .where(mine)
        .group_by(tasks.c.process_or_rule, tasks.c.state)
    ).all()
    retries: dict[str, int] = dict(
        conn.execute(
            select(tasks.c.process_or_rule, func.count())
            .join(attempts, attempts.c.task_id == tasks.c.id)
            .where(mine, attempts.c.n > 1)
            .group_by(tasks.c.process_or_rule)
        ).all()
    )
    facts = _run_facts(conn, run, graphs[-1] if graphs else {})
    jobs = task_resources(conn, run.id, dir_run_id(run), run.engine, None, ctx)
    timing = _timing(conn, run_id, jobs)
    by_process: dict[str, dict[str, int]] = {}
    for process, state, n in counts:
        by_process.setdefault(process, {})[state] = n
    of_process: dict[str, list[dict[str, Any]]] = {}
    for job in jobs.values():
        of_process.setdefault(job["process"], []).append(job)
    items = []
    for process, stage_id in order.items():
        r = rows.get(process)
        planned = r.jobs_planned if r is not None else None
        mine_counts = by_process.get(process, {})
        status = process_status(
            process, mine_counts, bool(r is not None and r.ended), planned, facts
        )
        first, last = timing.get(process, (None, None))
        items.append(
            {
                "process": process,
                "stage_id": stage_id,
                "counts": mine_counts,
                "retries": retries.get(process, 0),
                "status": status,
                "is_checkpoint": bool(r is not None and r.is_checkpoint),
                "used": bool(mine_counts) or bool(planned),  # a task, or a planned job (#376)
                "lower_bound": facts.checkpoint_open,
                "efficiency": efficiency.aggregate(of_process.get(process, []), planned),
                "pipeline_order": ranks[process],
                "first_start": _iso(first),
                "last_end": _iso(last),
            }
        )
    return items, jobs


OPEN_TASKS = ("pending", "submitted", "running")


def _timing(conn: Connection, run_id: str, jobs: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Per process: its first attempt's record time, and its last end (the record time of each
    ended task's last attempt plus its measured elapsed time), None while a task is open or
    unmeasured. Record times are the server's, a few seconds after the engine's."""
    rows = conn.execute(
        select(tasks.c.id, tasks.c.process_or_rule, tasks.c.state, attempts.c.created_at)
        .join(attempts, attempts.c.task_id == tasks.c.id)
        .where(tasks.c.run_id == run_id)
    ).all()
    first: dict[str, datetime] = {}
    last: dict[str, datetime] = {}
    latest: dict[str, datetime] = {}  # task → its last attempt's record time
    for task_id, process, _, at in rows:
        first[process] = min(first.get(process, at), at)
        latest[task_id] = max(latest.get(task_id, at), at)
    open_: set[str] = set()
    for task_id, process, state, _ in rows:
        if state in OPEN_TASKS:
            open_.add(process)
            continue
        elapsed = ((jobs.get(task_id) or {}).get("efficiency") or {}).get("elapsed_s")
        if elapsed is None:
            continue
        end = latest[task_id] + timedelta(seconds=float(elapsed))
        last[process] = max(last.get(process, end), end)
    return {p: (first[p], None if p in open_ else last.get(p)) for p in first}


def process_order(
    conn: Connection, run: Row[Any]
) -> tuple[list[dict[str, Any]], dict[str, str | None], dict[str, int], dict[str, Any]]:
    """The run's rule graphs; its processes or rules in first-seen order, each with its stage;
    their `pipeline_order`; and the rows of `run_processes`, by name."""
    known = conn.execute(
        select(
            run_processes.c.name,
            run_processes.c.stage_id,
            run_processes.c.ended,
            run_processes.c.jobs_planned,
            run_processes.c.is_checkpoint,
        )
        .where(run_processes.c.run_id == run.id)
        .order_by(run_processes.c.position)
    ).all()
    from_tasks = conn.execute(
        select(tasks.c.process_or_rule, func.max(tasks.c.stage_id))
        .where(tasks.c.run_id == run.id)
        .group_by(tasks.c.process_or_rule)
        .order_by(func.min(tasks.c.id))
    ).all()
    graphs = _rulegraphs(conn, run)
    rows: dict[str, Any] = {r.name: r for r in known}
    task_stage: dict[str, str | None] = dict(from_tasks)  # in first task's order
    # Snakemake's rules recorded at the freeze are not seen yet: first-seen is the first job
    seen = list(task_stage) if run.engine == "snakemake" else []
    order: dict[str, str | None] = {}
    for name in [*seen, *rows, *task_stage]:
        order.setdefault(name, rows[name].stage_id if name in rows else task_stage[name])
    pipeline = _pipeline_order(list(order), graphs, set(seen))
    return graphs, order, {name: n for n, name in enumerate(pipeline)}, rows


def _pipeline_order(names: list[str], graphs: list[dict[str, Any]], seen: set[str]) -> list[str]:
    """`names` (in their recorded order) in topological order of the links of every rule graph
    of the run (`sourcerule` before `targetrule`; tests/fixtures/engine-events/
    snakemake-9.27.1_checkpoint_flaky_retry.spool.jsonl:4), ties broken by the recorded order.
    A rule in no graph's nodes (one that joined the DAG after a checkpoint, FU-P3-90) comes after
    every graph rule, in the recorded order; with no graph (Nextflow, an older plugin), all do;
    once `seen` (it has a job) it is a graph rule with no links, placed by its first job
    (FU-P3-107).
    A cycle, which a rule graph should not have, leaves its rules after the others of the graph
    in the recorded order."""
    in_graph = set(seen)
    links: list[Any] = []
    for graph in graphs:
        nodes, found = graph.get("nodes"), graph.get("links")
        for node in nodes if isinstance(nodes, list) else []:
            if isinstance(node, dict) and isinstance(node.get("rule"), str):
                in_graph.add(node["rule"])
        links += found if isinstance(found, list) else []
    members = [name for name in names if name in in_graph]
    rank = {name: n for n, name in enumerate(members)}
    after: dict[str, set[str]] = {name: set() for name in members}
    for link in links:
        if not isinstance(link, dict):
            continue
        source, target = link.get("sourcerule"), link.get("targetrule")
        if isinstance(source, str) and isinstance(target, str) and source != target:
            if source in rank and target in rank:
                after[source].add(target)
    waiting = {name: 0 for name in members}
    for targets in after.values():
        for target in targets:
            waiting[target] += 1
    ready = [rank[name] for name in members if waiting[name] == 0]
    heapq.heapify(ready)
    done: list[str] = []
    while ready:
        name = members[heapq.heappop(ready)]
        done.append(name)
        for target in after[name]:
            waiting[target] -= 1
            if waiting[target] == 0:
                heapq.heappush(ready, rank[target])
    placed = set(done)
    return (
        done
        + [name for name in members if name not in placed]
        + [name for name in names if name not in in_graph]
    )


def _rulegraphs(conn: Connection, run: Row[Any]) -> list[dict[str, Any]]:
    """Every rule graph the Snakemake logger plugin sent, oldest first (none for Nextflow).
    Snakemake 9.27.1 logs one per invocation, after the DAG is built and its checkpoint
    dependencies updated (snakemake/workflow.py:1274-1279, `log_rulegraph`); the plugin sends
    each one as is (engine-bridges/snakemake-logger-plugin-spectio/
    snakemake_logger_plugin_spectio/__init__.py:178-180)."""
    if run.engine != "snakemake":
        return []
    payloads = conn.execute(
        select(events.c.payload)
        .where(events.c.run_id == run.id, events.c.type == RULEGRAPH)
        .order_by(events.c.seq)
    ).scalars()
    graphs = [(payload or {}).get("rulegraph") for payload in payloads]
    return [graph for graph in graphs if isinstance(graph, dict)]


def _run_facts(conn: Connection, run: Row[Any], graph: dict[str, Any]) -> RunFacts:
    """What the process statuses read of the run (Snakemake: its `run_info`, rule `graph`, open
    checkpoints, and whether jobs are to come after a DAG update)."""
    if run.engine != "snakemake":
        return RunFacts(run.engine, run.state)
    mine = events.c.run_id == run.id
    planned = conn.execute(
        select(events.c.id).where(mine, events.c.type == RUN_INFO).limit(1)
    ).first()
    nodes = graph.get("nodes")
    rules = frozenset(
        n["rule"]
        for n in (nodes if isinstance(nodes, list) else [])
        if isinstance(n, dict) and isinstance(n.get("rule"), str)
    )
    open_, dag_updates = _checkpoints(conn, [run])[run.id]
    known = sum((run.task_counts or {}).values())
    return RunFacts(
        run.engine,
        run.state,
        planned is not None,
        rules,
        bool(open_),
        dag_updates > 0 and (run.tasks_expected or 0) > known,
    )


@router.get("/runs/{run_id}/stages", response_model=models.StageList)
def list_stages(request: Request, run_id: str) -> dict[str, Any]:
    with read(request) as conn:
        run_row(conn, run_id)
        rows = conn.execute(
            select(run_stages).where(run_stages.c.run_id == run_id).order_by(run_stages.c.position)
        ).all()
    return {
        "items": [
            {
                "id": r.stage_id,
                "position": r.position,
                "name": r.name,
                "source": r.source,
                "state": r.state,
                "task_counts": r.task_counts or {},
            }
            for r in rows
        ]
    }


_NEXT_WILDCARD = re.compile(r", (?=\w[\w.-]*=)")


def wildcards_of(engine: str | None, tag: str | None) -> dict[str, str] | None:
    """A Snakemake job's wildcards, read back from its tag (`k=v, k=v`, sorted; see
    projector/snakemake.py). The tag is cut at each `, name=`, so a value may hold other commas.
    A Nextflow tag is free text."""
    if engine != "snakemake" or not tag:
        return None
    pairs = [piece.partition("=") for piece in _NEXT_WILDCARD.split(tag)]
    return {k: v for k, sep, v in pairs if sep} or None


@router.get("/runs/{run_id}/tasks", response_model=models.TaskList)
def list_tasks(
    request: Request,
    run_id: str,
    state: Annotated[str | None, Query(max_length=200)] = None,
    process: Annotated[str | None, Query(max_length=1024)] = None,
    task: Annotated[str | None, Query(max_length=64)] = None,
    limit: Limit = 50,
    cursor: Cursor = None,
    sort: Literal["mem_eff", "cpu_eff"] | None = None,
) -> dict[str, Any]:
    """The run's tasks in first-seen order (by ID), or by the efficiency of each task's last
    attempt, lowest first, tasks with no measure last (`sort=`, api §5.5). `task`: that one task,
    whose SLURM panel is open, so its ended job is asked of `sacct` while the run is live
    (CON-SLURM-POLL-01)."""
    states = _states(state, TASK_STATES)
    query = select(tasks).where(tasks.c.run_id == run_id)
    if task is not None:
        query = query.where(tasks.c.id == task)
    if states is not None:
        query = query.where(tasks.c.state.in_(states))
    if process is not None:
        query = query.where(tasks.c.process_or_rule == process)
    if sort is not None:
        query, keys = _by_measure(query, sort, cursor, limit)
    else:
        if cursor is not None:  # the task's ID is its sort key: the cursor is that ID
            if ":" in cursor:  # a sorted page's
                raise Invalid("cursor", "not a cursor of this sort")
            query = query.where(tasks.c.id > _decode_id(cursor))
        query = query.order_by(tasks.c.id).limit(limit + 1)
    with read(request) as conn:
        run = run_row(conn, run_id)
        rows = conn.execute(query).all()
        page = [r.id for r in rows[:limit]]
        jobs = task_resources(
            conn, run_id, dir_run_id(run), run.engine, page, context(request), opened=task
        )
    items = [
        {
            "id": r.id,
            "process": r.process_or_rule,
            "tag": r.tag,
            "wildcards": wildcards_of(run.engine, r.tag),
            "name": r.name,
            "state": r.state,
            "stage_id": r.stage_id,
            "attempt_n": jobs[r.id]["attempt_n"],
            "resources": jobs[r.id]["resources"],
            "slurm": jobs[r.id]["slurm"],
            "efficiency": jobs[r.id]["efficiency"],
        }
        for r in rows[:limit]
    ]
    next_ = None
    if len(rows) > limit:
        last = rows[limit - 1]
        next_ = _encode(last.id) if sort is None else f"{sort}:{_cursor_of(last, keys)}"
    return {"items": items, "next": next_}


def measure_keys(column: Any, descending: bool, row_id: Any) -> list[tuple[Any, bool, str]]:
    """The keyset of a sort on a measure: the rows with none last, in either direction."""
    return [
        (case((column.is_(None), 1), else_=0), False, "number"),
        (func.coalesce(column, 0), descending, "number"),
        (row_id, False, "text"),
    ]


def sorted_page(
    query: Select[Any],
    sort: str,
    keys: list[tuple[Any, bool, str]],
    cursor: str | None,
    limit: int,
) -> Select[Any]:
    """`_keyset` with a cursor that names its sort (`<sort>:<values>`), and the keys selected
    as the row's last columns, as `_cursor_of` reads them."""
    if cursor is not None:
        made_for, _, cursor = cursor.partition(":")
        if made_for != sort:
            raise Invalid("cursor", "not a cursor of this sort")
    query = query.add_columns(*(key.label(f"_key{i}") for i, (key, _, _) in enumerate(keys)))
    return _keyset(query, keys, cursor, limit)


def _by_measure(
    query: Select[Any], sort: str, cursor: str | None, limit: int
) -> tuple[Select[Any], list[tuple[Any, bool, str]]]:
    """The tasks by `attempt_metrics`' value of their last attempt."""
    column = {"mem_eff": attempt_metrics.c.mem_eff, "cpu_eff": attempt_metrics.c.cpu_eff}[sort]
    keys = measure_keys(column, False, tasks.c.id)
    query = query.select_from(tasks).outerjoin(
        attempt_metrics, attempt_metrics.c.attempt_id == newest_attempt(tasks.c.id)
    )
    return sorted_page(query, sort, keys, cursor, limit), keys

"""The gates (T12, 2026-12-22; api §5 Gates, §7.1): the queue, one gate with its checks, and the
owner's decision.

Whoever reads the run reads its gates (`authz`); the run's owner alone decides. A decision needs the
gate's `ETag` in `If-Match`: `428` without, `412` once someone decided. `approve` starts the next
launch, or ends a run with no stage left; `stop` needs a reason. `apply` and `go_back` need change
sets, which this version has not: `422 not-in-this-version`.
"""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Row, case, func, select

from spectio.runner.resume import NotResumable
from spectio_server import authz, gates
from spectio_server.api import models
from spectio_server.api.environments import if_match
from spectio_server.api.problems import Invalid, Problem, not_found
from spectio_server.api.runs_read import read
from spectio_server.files.pool import Stalled
from spectio_server.store.schema import (
    check_results,
    decisions,
    principals,
    run_stages,
    runs,
    workflow_versions,
    workflows,
)
from spectio_server.store.schema import gates as table
from spectio_server.store.writer import Writer

router = APIRouter(dependencies=[Depends(authz.check_run)])  # P4 §4: one check for the family

LIMIT = 200
RESULTS = 1000  # the check results of one answer, the worst first
REASON = 2000

owner = principals.alias("owner")
decider = principals.alias("decider")


class DecisionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["approve", "apply", "go_back", "stop"]
    justification: Annotated[str, Field(max_length=REASON)] | None = None


def _rows(*where: Any) -> Any:
    return (
        select(
            table,
            runs.c.name.label("run_name"),
            runs.c.state.label("run_state"),
            runs.c.gate_plan,
            runs.c.owner_principal_id,
            owner.c.display_name.label("owner_name"),
            workflows.c.engine,
            workflows.c.name.label("workflow_name"),
            decisions.c.action,
            decisions.c.actor_kind,
            decisions.c.principal_id,
            decisions.c.justification,
            decisions.c.created_at.label("decided_at"),
            decider.c.display_name.label("decider_name"),
        )
        .join(runs, runs.c.id == table.c.run_id)
        .join(workflow_versions, workflow_versions.c.id == runs.c.workflow_version_id)
        .join(workflows, workflows.c.id == workflow_versions.c.workflow_id)
        .outerjoin(owner, owner.c.id == runs.c.owner_principal_id)
        .outerjoin(decisions, decisions.c.gate_id == table.c.id)
        .outerjoin(decider, decider.c.id == decisions.c.principal_id)
        .where(runs.c.deleted_at.is_(None), *where)
    )


def etag(gate: Row[Any]) -> str:
    """It changes when the gate does: its state is all that moves."""
    return f'"{gate.id}-{gate.state}"'


Counts = dict[str, dict[str, dict[str, Any]]]  # gate → check → its results in numbers


def _counts(conn: Connection, gate_ids: list[str]) -> Counts:
    c = check_results.c
    found: Counts = {}
    rows = conn.execute(
        select(
            c.gate_id,
            c.check_key,
            func.count(c.item_key).label("items"),
            func.sum(case((c.verdict == "pass", 1), else_=0)).label("passed"),
            func.sum(case((c.verdict == "fail", 1), else_=0)).label("failed"),
            func.sum(case((c.verdict.not_in(("pass", "fail")), 1), else_=0)).label("unread"),
            func.min(c.value).label("low"),
            func.max(c.value).label("high"),
            func.min(c.message).label("message"),
        )
        .where(c.gate_id.in_(gate_ids))
        .group_by(c.gate_id, c.check_key)
    )
    for row in rows:
        found.setdefault(row.gate_id, {})[row.check_key] = dict(row._mapping)
    return found


def _check(raw: dict[str, Any], n: dict[str, Any]) -> dict[str, Any]:
    low, high = raw.get("min"), raw.get("max")
    if n["passed"] and not n["failed"] and not n["unread"]:
        status = "pass"
    else:
        status = "warn" if raw["severity"] == "warn" else "fail"
    # the value nearest to failing: the highest under a maximum, else the lowest
    worst = n["high"] if low is None else n["low"]
    if low is not None and high is not None and n["high"] is not None and n["high"] > high:
        worst = n["high"]
    return {
        "id": raw["id"],
        "source": raw["from"],
        "min": low,
        "max": high,
        "severity": raw["severity"],
        "status": status,
        "items": n["items"],
        "passed": n["passed"],
        "failed": n["failed"],
        "unread": n["unread"],
        "worst": worst,
        "message": n["message"] if n["unread"] else None,
    }


NONE = {"items": 0, "passed": 0, "failed": 0, "unread": 0, "low": None, "high": None}


def _json(gate: Row[Any], counts: Counts, principal: authz.Principal) -> dict[str, Any]:
    mine = counts.get(gate.id, {})
    checks = [_check(raw, mine.get(raw["id"], {**NONE, "message": None})) for raw in gate.checks]
    here = gates.stop_at(gate.gate_plan, gate.stage_id)
    owns = principal.single or gate.owner_principal_id == principal.id
    resolution = None
    if gate.action is not None:
        resolution = {
            "action": gate.action,
            "verdict": gates.verdict(gate.action),
            "decided_at": gate.decided_at.isoformat(),
            "actor_kind": gate.actor_kind,
            "principal_id": gate.principal_id,
            "name": gate.decider_name,
            "justification": gate.justification,
        }
    return {
        "id": gate.id,
        "key": gate.gate_key,
        "title": gate.title,
        "state": gate.state,
        "opened_at": gate.opened_at.isoformat(),
        "run": {
            "id": gate.run_id,
            "name": gate.run_name,
            "state": gate.run_state,
            "engine": gate.engine,
            "workflow": gate.workflow_name,
        },
        "stage": {"id": gate.stage_id, "name": here["stage"] if here else gate.stage_id},
        "summary": {s: sum(c["status"] == s for c in checks) for s in ("pass", "warn", "fail")},
        "checks": checks,
        "notes": gate.notes,
        "decider": {"id": gate.owner_principal_id, "name": gate.owner_name},
        "can_decide": owns and gate.state == "open",
        "resolution": resolution,
    }


@router.get("/gates", response_model=models.GateList)
def list_gates(
    request: Request,
    state: Literal["open", "decided", "expired", "superseded"] | None = None,
    run: Annotated[str | None, Query(max_length=64)] = None,
    limit: Annotated[int, Query(ge=1, le=LIMIT)] = LIMIT,
) -> dict[str, Any]:
    """The gates of the runs the caller reads: the open ones first, the longest waiting first,
    then the latest. `total` counts them past `limit`."""
    principal = request.state.principal
    where = []
    if (visible := authz.visible_runs(principal)) is not None:
        where.append(visible)
    if state is not None:
        where.append(table.c.state == state)
    if run is not None:
        where.append(table.c.run_id == run)
    waiting = table.c.state == "open"
    query = _rows(*where)
    with read(request) as conn:
        total = conn.execute(select(func.count()).select_from(query.subquery())).scalar_one()
        rows = conn.execute(
            query.order_by(
                case((waiting, 0), else_=1),
                case((waiting, table.c.opened_at)),
                table.c.opened_at.desc(),
            ).limit(limit)
        ).all()
        counts = _counts(conn, [r.id for r in rows])
    return {"items": [_json(r, counts, principal) for r in rows], "total": total}


def _gate(conn: Connection, gate_id: str) -> Row[Any]:
    found = conn.execute(_rows(table.c.id == gate_id)).first()
    if found is None:
        raise not_found(f"no gate {gate_id[:64]!r}")
    return found


def _detail(conn: Connection, gate: Row[Any], principal: authz.Principal) -> dict[str, Any]:
    stages = conn.execute(
        select(run_stages.c.stage_id, run_stages.c.name)
        .where(run_stages.c.run_id == gate.run_id)
        .order_by(run_stages.c.position)
    ).all()
    ids = [s.stage_id for s in stages]
    at = ids.index(gate.stage_id) if gate.stage_id in ids else None
    return {
        **_json(gate, _counts(conn, [gate.id]), principal),
        "position": None if at is None else at + 1,
        "stages": len(stages),
        "next_stages": [] if at is None else [s.name or s.stage_id for s in stages[at + 1 :]],
        "etag": etag(gate),
    }


@router.get("/gates/{gate_id}", response_model=models.GateDetail)
def get_gate(request: Request, gate_id: str, response: Response) -> dict[str, Any]:
    with read(request) as conn:
        gate = _gate(conn, gate_id)
        response.headers["ETag"] = etag(gate)
        return _detail(conn, gate, request.state.principal)


@router.get("/gates/{gate_id}/checks", response_model=models.CheckResultList)
def gate_checks(
    request: Request,
    gate_id: str,
    check: Annotated[str | None, Query(max_length=64)] = None,
) -> dict[str, Any]:
    """The results item by item, at most 1000: what failed or was not read first."""
    c = check_results.c
    where = [c.gate_id == gate_id]
    if check is not None:
        where.append(c.check_key == check)
    order = case((c.verdict == "fail", 0), (c.verdict == "pass", 2), else_=1)
    with read(request) as conn:
        _gate(conn, gate_id)
        total = conn.execute(select(func.count()).where(*where)).scalar_one()
        rows = conn.execute(
            select(check_results).where(*where).order_by(order, c.id).limit(RESULTS)
        ).all()
    fields = ("check_key", "item_key", "value", "verdict", "severity", "file", "message")
    return {"items": [{f: getattr(r, f) for f in fields} for r in rows], "total": total}


@router.post("/gates/{gate_id}/decisions", status_code=201, response_model=models.GateDetail)
def decide(body: DecisionIn, request: Request, gate_id: str, response: Response) -> dict[str, Any]:
    if body.action not in ("approve", "stop"):
        detail = f"{body.action} needs change sets, which this version has not."
        raise Problem(422, "not-in-this-version", "Not in this version", detail)
    reason = (body.justification or "").strip() or None
    if body.action == "stop" and reason is None:
        raise Invalid("justification", "say why the run is stopped here")
    tags = if_match(request, "gate")
    state = request.app.state
    principal: authz.Principal = request.state.principal

    def current(conn: Connection) -> Row[Any]:
        gate = _gate(conn, gate_id)
        if etag(gate) not in tags or gate.state != "open":
            who = gate.decider_name or "someone"
            detail = "The gate changed since it was read."
            if gate.action is not None:
                detail = f"This gate was already {gates.verdict(gate.action)}, by {who}."
            raise Problem(412, "etag-mismatch", "ETag mismatch", detail)
        return gate

    following = None
    try:
        with read(request) as conn:
            gate = current(conn)
            if body.action == "approve":
                run = gates.run_of(conn, gate.run_id)
                following = gates.next_launch(conn, run, state.settings.runs_root, state.files)
    except NotResumable as exc:
        raise Problem(
            409, "run-state-conflict", "Run state conflict", str(exc), reason=exc.reason
        ) from None
    except Stalled as exc:
        raise Problem(503, "runner-offline", "File system not answering", str(exc)) from None

    writer: Writer = state.writer
    writer.submit(
        lambda conn: gates.decide(conn, current(conn), body.action, reason, principal.id, following)
    ).result()
    with read(request) as conn:
        gate = _gate(conn, gate_id)
        response.headers["ETag"] = etag(gate)
        return _detail(conn, gate, principal)

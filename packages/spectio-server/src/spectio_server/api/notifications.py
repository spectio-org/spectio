"""`GET /me/notifications` and `POST /me/notifications:mark-read` in 0.0.1 (FU-P3-113, api §5.9).

No notification table: an item is derived from a run the store has, one that succeeded, failed,
was cancelled or waits at a gate (`awaiting_review`). An ended run is at its `ended_at`, never
later than its `state_changed_at` (the server's clock), else its `state_changed_at` (an adopted
run's `state_changed_at` is when Spectio adopted it); a waiting run is at its
`state_changed_at` (amended 2026-11-11). Each item names the run's engine. Newest
first, at most 50. The caller principal's `notifications_read_at` is the mark: an item newer than
it is unread (P4 §4: in single mode the one implicit principal, so this behaves exactly as
before). Items come from the runs that concern the caller (`authz.concerned_runs`): an admin
reads every run, but the bell does not announce them all. Behind the session, as every
route; `mark-read` is a write (Origin and JSON body, dev-env §15.3 req. 7).
"""

from typing import Any

from fastapi import APIRouter, Request, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict
from sqlalchemy import Connection, case, func, select, type_coerce, update

from spectio_server import authz
from spectio_server.api import models
from spectio_server.api.runs_read import read
from spectio_server.store.schema import (
    UTCDateTime,
    principals,
    runs,
    workflow_versions,
    workflows,
)
from spectio_server.store.writer import Writer

router = APIRouter(tags=["me"])

LIMIT = 50
KINDS = {
    "succeeded": "run_succeeded",
    "failed": "run_failed",
    "cancelled": "run_cancelled",
    "awaiting_review": "gate_waiting",
}
# `ended_at` is the producer's clock (the engine event's `time`): bound it by the server's
# terminal transition, min(ended_at, state_changed_at), so a clock ahead cannot sort first or
# move the read mark past later items (SEC-P3UI05A-01, api §8 Clocks).
SERVER_BOUNDED_END = case(
    (runs.c.ended_at > runs.c.state_changed_at, runs.c.state_changed_at), else_=runs.c.ended_at
)
AT = type_coerce(
    case(
        (
            runs.c.state == "awaiting_review",
            func.coalesce(runs.c.state_changed_at, runs.c.ended_at, runs.c.created_at),
        ),
        else_=func.coalesce(SERVER_BOUNDED_END, runs.c.state_changed_at, runs.c.created_at),
    ),
    UTCDateTime(),
)
NOTIFYING = runs.c.state.in_(KINDS) & runs.c.deleted_at.is_(None)


class MarkReadIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    up_to: AwareDatetime


def _read_at(conn: Connection, who_id: str) -> Any:
    return conn.execute(
        select(principals.c.notifications_read_at).where(principals.c.id == who_id)
    ).scalar()


def _answer(conn: Connection, who_id: str, visible: Any, after: AwareDatetime | None = None) -> Any:
    mark = _read_at(conn, who_id)
    query = (
        select(runs.c.id, runs.c.name, runs.c.state, workflows.c.engine, AT.label("at"))
        .join(workflow_versions, workflow_versions.c.id == runs.c.workflow_version_id)
        .join(workflows, workflows.c.id == workflow_versions.c.workflow_id)
        .where(NOTIFYING, *() if visible is None else (visible,))
    )
    if after is not None:
        query = query.where(AT > after)
    rows = conn.execute(query.order_by(AT.desc(), runs.c.id.desc()).limit(LIMIT)).all()
    unread = (
        select(func.count())
        .select_from(runs)
        .where(NOTIFYING, *() if visible is None else (visible,))
    )
    if mark is not None:
        unread = unread.where(AT > mark)
    items = [
        {
            "id": f"{KINDS[row.state]}:{row.id}",
            "kind": KINDS[row.state],
            "run_id": row.id,
            "run_name": row.name,
            "engine": row.engine,
            "at": row.at.isoformat(),
            "read": mark is not None and row.at <= mark,
        }
        for row in rows
    ]
    return {
        "items": items,
        "unread": conn.execute(unread).scalar_one(),
        "read_up_to": None if mark is None else mark.isoformat(),
    }


def _me(request: Request) -> tuple[str, Any]:
    """The caller's principal and their runs' WHERE clause (P4 §4)."""
    principal = request.state.principal
    return principal.id, authz.concerned_runs(principal)


@router.get("/me/notifications", response_model=models.Notifications)
def notifications(
    request: Request, response: Response, after: AwareDatetime | None = None
) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    who, visible = _me(request)
    with read(request) as conn:
        answer: dict[str, Any] = _answer(conn, who, visible, after)
        return answer


def _mark(conn: Connection, up_to: AwareDatetime, who_id: str, visible: Any) -> dict[str, Any]:
    mark = _read_at(conn, who_id)
    if mark is None or up_to > mark:
        conn.execute(
            update(principals).where(principals.c.id == who_id).values(notifications_read_at=up_to)
        )
    answer: dict[str, Any] = _answer(conn, who_id, visible)
    return answer


@router.post("/me/notifications:mark-read", response_model=models.Notifications)
def mark_read(body: MarkReadIn, request: Request, response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    writer: Writer = request.app.state.writer
    who, visible = _me(request)
    return writer.submit(lambda conn: _mark(conn, body.up_to, who, visible)).result()

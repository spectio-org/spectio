"""The admin's audit log (P4 plan §1, §4; T5 Lot 5): every instance-level action — sign-in and
sign-out, the group and membership changes, run sharing, catalog publication — one append-only
row each (`audit.record`), newest first here. No route updates or deletes a row, and the table
is never pruned: this is the only reader, and it reads.

Filters: `actor` (a principal ID) and `action` (a name such as `group.created`), both exact;
`limit`/`cursor` page as the runs list does (the same keyset, over `(created_at, id)`).
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select

from spectio_server import authz
from spectio_server.api import models
from spectio_server.api.runs_read import Cursor, Limit, _cursor_of, _keyset
from spectio_server.store.schema import audit_log

router = APIRouter(dependencies=[Depends(authz.check_admin)])  # P4 §4: one check for the family

# Newest first, the row's `created_at` then its `id` as the tiebreak: the page cursor's keys.
KEYS = [(audit_log.c.created_at, True, "time"), (audit_log.c.id, True, "text")]


@router.get("/admin/audit", response_model=models.AuditList)
def list_audit(
    request: Request,
    actor: Annotated[str | None, Query(max_length=64)] = None,
    action: Annotated[str | None, Query(max_length=64)] = None,
    limit: Limit = 50,
    cursor: Cursor = None,
) -> dict[str, Any]:
    """The audit log, newest first, a page per `limit` rows: the instance's own history, an
    admin's alone (plan §4). `actor` and `action` narrow it to one principal's or one action's
    rows."""
    query = select(
        audit_log.c.principal_id,
        audit_log.c.action,
        audit_log.c.object_type,
        audit_log.c.object_id,
        audit_log.c.diff,
        audit_log.c.ip,
        audit_log.c.created_at,
        audit_log.c.id,  # the cursor keys are the row's last columns, as `_cursor_of` reads them
    )
    if actor is not None:
        query = query.where(audit_log.c.principal_id == actor)
    if action is not None:
        query = query.where(audit_log.c.action == action)
    query = _keyset(query, KEYS, cursor, limit)
    with request.app.state.writer.engine.connect() as conn:
        rows = conn.execute(query).all()
    items = [
        {
            "principal_id": r.principal_id,
            "action": r.action,
            "object_type": r.object_type,
            "object_id": r.object_id,
            "diff": r.diff,
            "ip": r.ip,
            "created_at": r.created_at.isoformat(),
            "id": r.id,
        }
        for r in rows[:limit]
    ]
    next_ = _cursor_of(rows[limit - 1], KEYS) if len(rows) > limit else None
    return {"items": items, "next": next_}

"""Run sharing (P4 plan §1, §4; T5 Lot 4): a run is private until its owner shares it with one
of their groups — the only groups, per the plan, a run may be shared with. The group's members
then read the run, never change it; the share list is any reader's, its changes the owner's
alone (`authz.check_run`: GET reads, the other methods write). In single mode the implicit user
owns everything, and these routes answer as the rest of the API.

`GET /runs/{id}/shares` lists the groups (with their names, for the web's "shared with" chip);
`PUT` and `DELETE` name one group by its ID, the owner's action, and are idempotent in the
PUT's case. Each change notes the run, so the live stream tells the pages to re-read it.
"""

import logging
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import Connection, Row, delete, insert, select

from spectio_server import audit, authz
from spectio_server.api import models
from spectio_server.api.problems import Problem, not_found
from spectio_server.api.runs_read import read, run_row
from spectio_server.store.schema import group_members, groups, run_shares
from spectio_server.store.writer import Writer, note_change

router = APIRouter(dependencies=[Depends(authz.check_run)])  # P4 §4: one check for the family
log = logging.getLogger(__name__)


def _group(conn: Connection, group_id: str) -> Row[Any]:
    """The group's row, or 404 `not-found`."""
    row = conn.execute(select(groups.c.id, groups.c.name).where(groups.c.id == group_id)).first()
    if row is None:
        raise not_found(f"no group {group_id[:64]!r}")
    return row


def _share(group: Row[Any], shared_by: str | None, created_at: datetime) -> dict[str, Any]:
    return {
        "group": {"id": group.id, "name": group.name},
        "shared_by": shared_by,
        "created_at": created_at.isoformat(),
    }


@router.get("/runs/{run_id}/shares", response_model=models.RunShareList)
def list_shares(request: Request, run_id: str) -> dict[str, Any]:
    with read(request) as conn:
        run_row(conn, run_id)  # the family's own 404 when unknown or deleted
        rows = conn.execute(
            select(
                run_shares.c.shared_by,
                run_shares.c.created_at,
                groups.c.id,
                groups.c.name,
            )
            .join(groups, groups.c.id == run_shares.c.group_id)
            .where(run_shares.c.run_id == run_id)
            .order_by(groups.c.name)
        ).fetchall()
    return {"items": [_share(r, r.shared_by, r.created_at) for r in rows]}


@router.put("/runs/{run_id}/shares/{group_id}", response_model=models.RunShare)
def add_share(request: Request, run_id: str, group_id: str) -> dict[str, Any]:
    """Share the run with the group, or answer the share that already exists (idempotent)."""
    principal = request.state.principal
    writer: Writer = request.app.state.writer

    def change(conn: Connection) -> dict[str, Any]:
        run_row(conn, run_id)  # the family's own 404 when unknown or deleted
        group = _group(conn, group_id)
        if (
            not principal.single
            and conn.execute(
                select(group_members.c.group_id).where(
                    group_members.c.group_id == group_id,
                    group_members.c.principal_id == principal.id,
                )
            ).first()
            is None
        ):
            raise Problem(
                403, "forbidden", "Forbidden", "A run is shared with a group its owner belongs to"
            )
        found = conn.execute(
            select(run_shares.c.shared_by, run_shares.c.created_at).where(
                run_shares.c.run_id == run_id, run_shares.c.group_id == group_id
            )
        ).first()
        if found is None:  # the one writer: no race between the check and the insert
            now = datetime.now(UTC)
            conn.execute(
                insert(run_shares).values(
                    run_id=run_id,
                    group_id=group_id,
                    shared_by=None if principal.single else principal.id,
                    created_at=now,
                )
            )
            # a share change is the one action in both logs (plan §1): an audit row and a run
            # event of source `api`, which the run's history answers
            audit.record(conn, principal.id, "run.shared", ("run", run_id), {"group": group_id})
            audit.run_event(conn, run_id, "spectio.run.shared", principal.id, {"group": group_id})
            note_change(conn, run_id)
            log.info("run %s shared with %s by %s", run_id, group_id, principal.id)
            return _share(group, None if principal.single else principal.id, now)
        return _share(group, found.shared_by, found.created_at)

    return writer.submit(change).result()


@router.delete("/runs/{run_id}/shares/{group_id}", status_code=204)
def remove_share(request: Request, run_id: str, group_id: str) -> Response:
    writer: Writer = request.app.state.writer

    def change(conn: Connection) -> None:
        run_row(conn, run_id)  # the family's own 404 when unknown or deleted
        gone = conn.execute(
            delete(run_shares).where(
                run_shares.c.run_id == run_id, run_shares.c.group_id == group_id
            )
        )
        if gone.rowcount == 0:
            raise not_found(f"no share of run {run_id[:64]!r} with group {group_id[:64]!r}")
        audit.record(
            conn, request.state.principal.id, "run.unshared", ("run", run_id), {"group": group_id}
        )
        audit.run_event(
            conn, run_id, "spectio.run.unshared", request.state.principal.id, {"group": group_id}
        )
        note_change(conn, run_id)
        log.info("run %s no longer shared with %s", run_id, group_id)

    writer.submit(change).result()
    return Response(status_code=204)

"""The per-run event history (P4 plan §1; T5 Lot 5): `GET /runs/{id}/history` answers the run's
`events` rows of source `api` — the user actions on it, each with its actor — in `seq` order.
Whoever can read the run reads its history (`authz.check_run`: the owner and the members of a
group it is shared with; anyone else hears the run family's own 404, as with every read).

The projector's own events (source `projector`) stay out: this is who did what to the run, not
what the engine reported of it.
"""

from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from spectio_server import authz
from spectio_server.api import models
from spectio_server.api.runs_read import read, run_row
from spectio_server.store.schema import events

router = APIRouter(dependencies=[Depends(authz.check_run)])  # P4 §4: one check for the family


@router.get("/runs/{run_id}/history", response_model=models.RunHistory)
def run_history(request: Request, run_id: str) -> dict[str, Any]:
    """The run's user actions with their actors, oldest first (plan §1): a share change, a
    cancel, any move the API wrote to the run's log."""
    with read(request) as conn:
        run_row(conn, run_id)  # the family's own 404 when unknown or deleted
        rows = conn.execute(
            select(
                events.c.seq,
                events.c.type,
                events.c.actor_principal_id,
                events.c.actor_kind,
                events.c.payload,
                events.c.created_at,
            )
            .where(events.c.run_id == run_id, events.c.source == "api")
            .order_by(events.c.seq)
        ).fetchall()
    return {
        "items": [
            {
                "seq": r.seq,
                "type": r.type,
                "actor_principal_id": r.actor_principal_id,
                "actor_kind": r.actor_kind,
                "payload": r.payload,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ]
    }

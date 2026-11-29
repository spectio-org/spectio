"""The audit log of instance-level actions (P4 plan §1; T5 Lot 5).

One `record()` writes every row: sign-in and sign-out (`auth.provision.audit` keeps its name
and delegates here), the admin changes to groups and memberships, run sharing, and catalog
publication. Append-only: no route updates or deletes a row, and nothing is pruned (the backup
of lot 6 carries the table whole). `detail` is the row's `diff`: names, IDs and counts, never
a secret — a token, a ticket or a credential string never reaches it.

A share change is also a run event (plan §1: "a share change goes to both"): `run_event()`
appends an `events` row of source `api` with its actor, at the next `seq` of the run's log.
The one writer thread serializes that with the projector's appends, which read `last_seq` per
transaction (`Projection.load`), so the two never share a `seq`.
"""

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import Connection, insert, select, update

from spectio_server.ids import new_id
from spectio_server.store.schema import audit_log, events, runs


def record(
    conn: Connection,
    actor: str | None,
    action: str,
    target: tuple[str, str] | None = None,
    detail: dict[str, Any] | None = None,
    *,
    ip: str | None = None,
) -> None:
    """One row of `audit_log` (plan §1): who (`actor`, a principal ID), did what (`action`), to
    which object (`target`, its `(object_type, object_id)`), with the redacted `detail` as the
    diff. Append-only; the caller runs inside the writer, so the row commits with its action."""
    object_type, object_id = target or (None, None)
    conn.execute(
        insert(audit_log).values(
            id=new_id("aud"),
            principal_id=actor,
            action=action,
            object_type=object_type,
            object_id=object_id,
            diff=detail,
            ip=ip,
            created_at=datetime.now(UTC),
        )
    )


def run_event(
    conn: Connection,
    run_id: str,
    type_: str,
    actor: str | None,
    payload: dict[str, Any] | None = None,
) -> None:
    """One `events` row of source `api` (plan §1), a user action that moves no run state, with
    its actor: the row `GET /runs/{id}/history` answers. It takes the next `seq` after the
    run's `last_seq`, which it then is: `projected_seq` follows, as the projector keeps it
    equal (`projector.ingest`)."""
    seq = (conn.execute(select(runs.c.last_seq).where(runs.c.id == run_id)).scalar() or 0) + 1
    now = datetime.now(UTC)
    conn.execute(
        insert(events).values(
            id=new_id("evt"),
            created_at=now,
            created_by=actor,
            received_at=now,
            run_id=run_id,
            seq=seq,
            event_id=new_id("evt"),
            type=type_,
            source="api",
            actor_principal_id=actor,
            actor_kind="person" if actor else None,
            payload=payload or {},
        )
    )
    conn.execute(update(runs).where(runs.c.id == run_id).values(last_seq=seq, projected_seq=seq))

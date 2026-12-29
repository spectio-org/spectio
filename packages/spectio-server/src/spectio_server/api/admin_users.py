"""The instance's users (P4 plan §2, §4): who may sign in. Spectio is invite-only, and an
invitation is what this family writes — a row of `users` with the invited email and no
identity yet, exactly what `auth.provision` matches at the person's first sign-in. Only an
instance admin invites (`authz.check_admin`); nobody signs up.

Disabling a user ends their access: the session middleware refuses a disabled user's next
request, and `provision` their next sign-in. Their runs stay, as everything they made.
Enabling the user again lets them sign in; what they held before does not come back. In
single mode the implicit user is the admin, as everywhere, and the routes answer on the same
tables.
"""

import logging
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Row, delete, func, insert, select, update

from spectio_server import audit, authz
from spectio_server.api import models
from spectio_server.api.problems import Problem, not_found
from spectio_server.ids import new_id
from spectio_server.store.schema import (
    personal_access_tokens,
    principals,
    runner_credentials,
    runners,
    sessions,
    users,
)
from spectio_server.store.writer import Writer

router = APIRouter(dependencies=[Depends(authz.check_admin)])  # P4 §4: one check for the family
log = logging.getLogger(__name__)


class Invite(BaseModel):
    """`POST /admin/users`: the email address to invite, nothing else."""

    model_config = ConfigDict(extra="forbid", strict=True)

    email: str = Field(min_length=3, max_length=320, pattern=r"^[^@\s]+@[^@\s]+$")


def _email(conn: Connection, principal_id: str) -> str | None:
    """The user's email — null for the bootstrap admin, who signs in first — or 404
    `not-found` when there is no such user."""
    row = conn.execute(select(users.c.email).where(users.c.principal_id == principal_id)).first()
    if row is None:
        raise not_found(f"no user {principal_id[:64]!r}")
    found: str | None = row.email
    return found


def _item(row: Row[Any]) -> dict[str, Any]:
    return {
        "principal_id": row.principal_id,
        "email": row.email,
        "instance_role": row.instance_role,
        "disabled_at": None if row.disabled_at is None else row.disabled_at.isoformat(),
        "created_at": row.created_at.isoformat(),
    }


@router.get("/admin/users", response_model=models.AdminUserList)
def list_users(request: Request) -> dict[str, Any]:
    with request.app.state.writer.engine.connect() as conn:
        rows = conn.execute(
            select(
                users.c.principal_id,
                users.c.email,
                users.c.instance_role,
                users.c.disabled_at,
                users.c.created_at,
            ).order_by(users.c.created_at, users.c.principal_id)
        ).fetchall()
        return {"items": [_item(row) for row in rows]}


@router.post("/admin/users", status_code=201, response_model=models.AdminUser)
def invite(body: Invite, request: Request) -> dict[str, Any]:
    """Pre-create the invited person (plan §2): a user row with their email, that their first
    sign-in — and only that — matches (`provision`). The email is kept lower-case, one address
    one user."""
    principal = request.state.principal
    writer: Writer = request.app.state.writer
    email = body.email.strip().lower()

    def change(conn: Connection) -> dict[str, Any]:
        if (
            conn.execute(
                select(users.c.principal_id).where(func.lower(users.c.email) == email)
            ).first()
            is not None
        ):
            raise Problem(409, "user-exists", "User exists", f"{email} is invited already.")
        now = datetime.now(UTC)
        pid = new_id("usr")
        conn.execute(
            insert(principals).values(
                id=pid,
                kind="user",
                display_name=email.split("@", 1)[0][:200],
                created_at=now,
                created_by=None if principal.single else principal.id,
            )
        )
        conn.execute(
            insert(users).values(
                principal_id=pid, email=email, instance_role="user", created_at=now
            )
        )
        audit.record(conn, principal.id, "user.invited", ("user", pid), {"email": email})
        log.info("user %s invited with email %s", pid, email)
        return {
            "principal_id": pid,
            "email": email,
            "instance_role": "user",
            "disabled_at": None,
            "created_at": now.isoformat(),
        }

    return writer.submit(change).result()


@router.post("/admin/users/{principal_id}:disable", status_code=204)
def disable(request: Request, principal_id: str) -> Response:
    """Disable the user: their next request and their next sign-in are refused (plan §2);
    a second disable changes nothing. Their runs stay."""
    principal = request.state.principal
    writer: Writer = request.app.state.writer

    def change(conn: Connection) -> None:
        email = _email(conn, principal_id)
        gone = conn.execute(
            update(users)
            .where(users.c.principal_id == principal_id, users.c.disabled_at.is_(None))
            .values(disabled_at=datetime.now(UTC))
        )
        if gone.rowcount:  # the transition alone is audited, never a repeat
            audit.record(
                conn,
                principal.id,
                "user.disabled",
                ("user", principal_id),
                {"email": email},
            )
            log.info("user %s disabled", principal_id)

    writer.submit(change).result()
    return Response(status_code=204)


@router.post("/admin/users/{principal_id}:enable", status_code=204)
def enable(request: Request, principal_id: str) -> Response:
    """Let a disabled user sign in again; enabling an active one changes nothing. Their sessions,
    access tokens and runner credentials are revoked: whatever was held when they were disabled
    stays refused (authentication spec §3)."""
    principal = request.state.principal
    writer: Writer = request.app.state.writer

    def change(conn: Connection) -> None:
        email = _email(conn, principal_id)
        back = conn.execute(
            update(users)
            .where(users.c.principal_id == principal_id, users.c.disabled_at.is_not(None))
            .values(disabled_at=None)
        )
        if not back.rowcount:
            return
        now = datetime.now(UTC)
        conn.execute(delete(sessions).where(sessions.c.principal_id == principal_id))
        conn.execute(
            update(personal_access_tokens)
            .where(
                personal_access_tokens.c.user_id == principal_id,
                personal_access_tokens.c.revoked_at.is_(None),
            )
            .values(revoked_at=now)
        )
        theirs = select(runners.c.id).where(runners.c.owner_principal_id == principal_id)
        conn.execute(
            update(runner_credentials)
            .where(
                runner_credentials.c.runner_id.in_(theirs),
                runner_credentials.c.revoked_at.is_(None),
            )
            .values(revoked_at=now)
        )
        conn.execute(
            update(runners)
            .where(runners.c.owner_principal_id == principal_id)
            .values(status="revoked")
        )
        audit.record(conn, principal.id, "user.enabled", ("user", principal_id), {"email": email})
        log.info("user %s enabled", principal_id)

    writer.submit(change).result()
    return Response(status_code=204)

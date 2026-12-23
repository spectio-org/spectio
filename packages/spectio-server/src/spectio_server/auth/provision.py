"""Who a verified OIDC login is (P4 plan §2, "Rules of the callback"; T5 Lot 2), and the audit
rows of sign-in.

Ported in intent from depictio's `sso_sync.provision_sso_login` (MIT licence, Copyright (c)
2023-2026 Thomas Weber; **[licence to be validated]**), minus its group sync (plan §1: EMBL's
OIDC exposes one group only) and minus its account creation: Spectio is invite-only.

The account is found by (`issuer`, `subject`). The first login of an identity matches a user an
admin created by email, and only with `email_verified` true: an unverified address could be
anyone's. An unknown email is refused (`registration_disabled`). A user who already has an
identity at this issuer is not matched again by email under another `sub`: the address is no
proof of being the person invited. `SPECTIO_ADMIN_EMAILS` names who is `admin` at first sign-in,
so the OIDC login of the person who set the instance up takes over the bootstrap admin row (the
admin with no email and no identity) or, that gone, gets a row of its own.

This runs inside the writer (`Writer.submit`), in one transaction with its audit row.
"""

from collections.abc import Collection
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import Connection, delete, func, insert, select, update

from spectio_server.audit import record
from spectio_server.avatars import safe_picture_url
from spectio_server.ids import new_id
from spectio_server.store.schema import avatars, identities, principals, users


class Rejected(Exception):
    """A verified login that Spectio refuses. `code` is what the browser is told."""

    def __init__(self, reason: str, code: str) -> None:
        super().__init__(reason)
        self.reason = reason
        self.code = code


def audit(
    conn: Connection,
    action: str,
    *,
    principal_id: str | None = None,
    object_id: str | None = None,
    diff: dict[str, Any] | None = None,
    ip: str | None = None,
) -> None:
    """One row of `audit_log` for the auth routes (plan §1): the one `record()` of T5 lot 5,
    with the user as both actor and (by default) target."""
    target: tuple[str, str] | None = None
    if object_id is not None:
        target = ("user", object_id)
    elif principal_id is not None:
        target = ("user", principal_id)
    record(conn, principal_id, action, target, diff, ip=ip)


def _display_name(claims: dict[str, Any], email: str) -> str:
    for key in ("name", "preferred_username"):
        value = claims.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()[:200]
    return email.split("@", 1)[0]


def _bind(conn: Connection, principal_id: str, issuer: str, subject: str) -> None:
    conn.execute(
        insert(identities).values(principal_id=principal_id, issuer=issuer, subject=subject)
    )


def _keep_picture(
    conn: Connection, principal_id: str, claims: dict[str, Any], hosts: Collection[str]
) -> None:
    """The provider's `picture` claim, when it is a plain https URL on one of the provider's
    `picture_hosts`, is what the server fetches for this person's picture; a new URL drops the copy
    it kept of the old one."""
    url = safe_picture_url(claims.get("picture"), hosts)
    old = conn.execute(
        select(users.c.picture_url).where(users.c.principal_id == principal_id)
    ).scalar()
    if url == old:
        return
    conn.execute(update(users).where(users.c.principal_id == principal_id).values(picture_url=url))
    conn.execute(
        delete(avatars).where(
            avatars.c.principal_id == principal_id, avatars.c.source == "provider"
        )
    )


def provision(
    conn: Connection,
    issuer: str,
    claims: dict[str, Any],
    admin_emails: Collection[str],
    picture_hosts: Collection[str] = (),
) -> str:
    """The principal ID of this verified login, or `Rejected`. `picture_hosts`: where the
    provider's picture may be fetched from (none: the claim is not kept)."""
    principal_id = _provision(conn, issuer, claims, admin_emails)
    _keep_picture(conn, principal_id, claims, picture_hosts)
    email = claims.get("email") if claims.get("email_verified") is True else None
    conn.execute(  # an address can pass to someone else: only the last sign-in's is this person's
        update(identities)
        .where(identities.c.issuer == issuer, identities.c.subject == str(claims["sub"]))
        .values(email=email.strip().lower() if isinstance(email, str) else None)
    )
    return principal_id


def _provision(
    conn: Connection, issuer: str, claims: dict[str, Any], admin_emails: Collection[str]
) -> str:
    subject = str(claims["sub"])
    bound = conn.execute(
        select(identities.c.principal_id).where(
            identities.c.issuer == issuer, identities.c.subject == subject
        )
    ).scalar()
    if bound is not None:  # a returning identity needs no email
        user = conn.execute(
            select(users.c.disabled_at).where(users.c.principal_id == bound)
        ).first()
        if user is None or user.disabled_at is not None:
            raise Rejected(f"user {bound} is disabled", "account_disabled")
        return str(bound)

    email = claims.get("email")
    if not isinstance(email, str) or "@" not in email:
        raise Rejected("the id_token carries no email", "email_unverified")
    email = email.strip().lower()
    if claims.get("email_verified") is not True:  # `"true"` and 1 are not `true`
        raise Rejected(f"email {email} is not verified by the provider", "email_unverified")

    row = conn.execute(
        select(users.c.principal_id, users.c.disabled_at).where(func.lower(users.c.email) == email)
    ).first()
    now = datetime.now(UTC)
    admin = email in {e.lower() for e in admin_emails}
    if row is None and admin:
        # the bootstrap admin: an admin row with no email that no identity has claimed
        taken = select(identities.c.principal_id)
        row = conn.execute(
            select(users.c.principal_id, users.c.disabled_at)
            .where(
                users.c.email.is_(None),
                users.c.instance_role == "admin",
                users.c.disabled_at.is_(None),
                users.c.principal_id.not_in(taken),
            )
            .order_by(users.c.created_at)
            .limit(1)
        ).first()
        if row is None:
            pid = new_id("usr")
            conn.execute(
                insert(principals).values(
                    id=pid,
                    kind="user",
                    display_name=_display_name(claims, email),
                    created_at=now,
                    created_by=pid,
                )
            )
            conn.execute(
                insert(users).values(
                    principal_id=pid, email=email, instance_role="admin", created_at=now
                )
            )
            _bind(conn, pid, issuer, subject)
            return pid
        conn.execute(
            update(users).where(users.c.principal_id == row.principal_id).values(email=email)
        )
    if row is None:
        raise Rejected(f"no user was invited with email {email}", "registration_disabled")
    if row.disabled_at is not None:
        raise Rejected(f"user {row.principal_id} is disabled", "account_disabled")
    if conn.execute(
        select(identities.c.subject).where(
            identities.c.principal_id == row.principal_id, identities.c.issuer == issuer
        )
    ).first():
        raise Rejected(
            f"user {row.principal_id} already signs in with another subject", "identity_mismatch"
        )
    if admin:
        conn.execute(
            update(users)
            .where(users.c.principal_id == row.principal_id)
            .values(instance_role="admin")
        )
    _bind(conn, row.principal_id, issuer, subject)
    return str(row.principal_id)

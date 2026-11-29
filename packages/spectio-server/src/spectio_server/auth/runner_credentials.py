"""A runner's registration token and credential (P4 plan §3; T5 Lot 3), kept as their SHA-256 in
`runner_credentials`, like a session's secret.

1. A signed-in user mints a **registration token** (`mint_registration`): one use, valid 15
   minutes, shown once. It creates the user's `runners` row, `pending`, or names one the user
   owns already, to reconnect it.
2. `spectio runner connect` redeems it (`redeem`): the token is burned in the same transaction
   that stores the runner's version, host and UNIX groups and issues a **runner credential**.
   Every credential the runner held is revoked then, so a credential lives until its next
   connect: it is rotated at each one. A burned, expired or revoked token gives nothing, and the
   reason is not told apart.
3. A request's `Authorization: Bearer` credential names the runner (`authenticate`) and, through
   it, one live user: it acts for that user alone. A credential of a disabled user, or of a
   revoked runner, is refused.

Every mint, connect, revocation and refusal is a row of `audit_log`.
"""

import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import Connection, insert, select, update

from spectio_server.ids import new_id
from spectio_server.store.schema import (
    audit_log,
    environments,
    runner_credentials,
    runners,
    users,
)
from spectio_server.store.writer import Writer

REGISTRATION_TTL = timedelta(minutes=15)
HEARTBEAT_EVERY = timedelta(
    seconds=30
)  # `last_used_at` and `last_heartbeat_at` are written at most so often
REGISTRATION_PREFIX = "spectio-reg_"
CREDENTIAL_PREFIX = "spectio-rnr_"


def _digest(secret: str) -> bytes:
    return hashlib.sha256(secret.encode()).digest()


def _now() -> datetime:
    return datetime.now(UTC)


@dataclass(frozen=True)
class RunnerIdentity:
    """Who a runner credential speaks for: the runner, its owner, and the credential."""

    runner_id: str
    owner_id: str
    credential_id: str


def audit(
    conn: Connection,
    action: str,
    *,
    principal_id: str | None,
    runner_id: str | None = None,
    diff: dict[str, Any] | None = None,
    ip: str | None = None,
) -> None:
    conn.execute(
        insert(audit_log).values(
            id=new_id("aud"),
            principal_id=principal_id,
            action=action,
            object_type="runner" if runner_id else None,
            object_id=runner_id,
            diff=diff,
            ip=ip,
            created_at=_now(),
        )
    )


class RunnerCredentials:
    def __init__(self, writer: Writer) -> None:
        self.writer = writer

    def mint_registration(
        self, owner_id: str, runner_id: str | None = None, ip: str | None = None
    ) -> tuple[str, str, datetime] | None:
        """`(token, runner_id, expires_at)` for `owner_id`'s runner: a new one, or `runner_id`
        when the user owns it (to reconnect it). None for a runner that is not the user's."""
        token = REGISTRATION_PREFIX + secrets.token_urlsafe(32)
        now = _now()
        expires = now + REGISTRATION_TTL

        def write(conn: Connection) -> str | None:
            rid = runner_id
            if rid is None:
                env = conn.execute(
                    select(environments.c.id).order_by(environments.c.created_at).limit(1)
                ).scalar()
                if env is None:
                    return None
                rid = new_id("rnr")
                conn.execute(
                    insert(runners).values(
                        id=rid,
                        environment_id=env,
                        principal_id=owner_id,
                        owner_principal_id=owner_id,
                        status="pending",
                        created_at=now,
                        created_by=owner_id,
                    )
                )
            elif (
                conn.execute(
                    select(runners.c.id).where(
                        runners.c.id == rid, runners.c.owner_principal_id == owner_id
                    )
                ).first()
                is None
            ):
                audit(conn, "runner.register-refused", principal_id=owner_id, ip=ip)
                return None
            conn.execute(
                insert(runner_credentials).values(
                    id=new_id("rcr"),
                    runner_id=rid,
                    digest=_digest(token),
                    kind="registration",
                    expires_at=expires,
                    created_at=now,
                )
            )
            audit(conn, "runner.register-token", principal_id=owner_id, runner_id=rid, ip=ip)
            return rid

        found = self.writer.submit(write).result()
        return None if found is None else (token, found, expires)

    def redeem(
        self,
        token: str,
        version: str | None,
        host: str | None,
        unix_groups: list[str] | None,
        ip: str | None = None,
    ) -> tuple[str, str] | None:
        """`(runner_id, credential)` for a registration token that is live; it is burned, and the
        runner's earlier credentials revoked. None for any token that is not (unknown, used,
        expired, revoked, or its user gone)."""
        credential = CREDENTIAL_PREFIX + secrets.token_urlsafe(32)
        now = _now()

        def write(conn: Connection) -> tuple[str, str] | None:
            row = conn.execute(
                select(
                    runner_credentials.c.id,
                    runner_credentials.c.runner_id,
                    runner_credentials.c.expires_at,
                    runners.c.owner_principal_id,
                )
                .join(runners, runners.c.id == runner_credentials.c.runner_id)
                .where(
                    runner_credentials.c.digest == _digest(token),
                    runner_credentials.c.kind == "registration",
                    runner_credentials.c.revoked_at.is_(None),
                )
            ).first()
            if row is None or row.expires_at is None or row.expires_at <= now:
                audit(conn, "runner.connect-refused", principal_id=None, ip=ip)
                return None
            if not _live_user(conn, row.owner_principal_id):
                audit(conn, "runner.connect-refused", principal_id=row.owner_principal_id, ip=ip)
                return None
            burned = conn.execute(  # once only, even for two requests in flight
                update(runner_credentials)
                .where(runner_credentials.c.id == row.id, runner_credentials.c.revoked_at.is_(None))
                .values(revoked_at=now)
            )
            if burned.rowcount != 1:
                return None
            conn.execute(
                update(runner_credentials)
                .where(
                    runner_credentials.c.runner_id == row.runner_id,
                    runner_credentials.c.kind == "runner",
                    runner_credentials.c.revoked_at.is_(None),
                )
                .values(revoked_at=now)
            )
            conn.execute(
                insert(runner_credentials).values(
                    id=new_id("rcr"),
                    runner_id=row.runner_id,
                    digest=_digest(credential),
                    kind="runner",
                    created_at=now,
                )
            )
            conn.execute(
                update(runners)
                .where(runners.c.id == row.runner_id)
                .values(
                    version=version,
                    host=host,
                    unix_groups=unix_groups,
                    status="connected",
                    last_heartbeat_at=now,
                )
            )
            audit(
                conn,
                "runner.connect",
                principal_id=row.owner_principal_id,
                runner_id=row.runner_id,
                diff={"host": host, "version": version},
                ip=ip,
            )
            return row.runner_id, credential

        return self.writer.submit(write).result()

    def authenticate(self, credential: str) -> RunnerIdentity | None:
        """The identity of a live runner credential, or None (unknown, a registration token,
        revoked, expired, or its owner disabled)."""
        digest = _digest(credential)
        with self.writer.engine.connect() as conn:
            row = conn.execute(
                select(
                    runner_credentials.c.id,
                    runner_credentials.c.digest,
                    runner_credentials.c.last_used_at,
                    runner_credentials.c.expires_at,
                    runners.c.id.label("runner_id"),
                    runners.c.owner_principal_id,
                )
                .join(runners, runners.c.id == runner_credentials.c.runner_id)
                .where(
                    runner_credentials.c.digest == digest,
                    runner_credentials.c.kind == "runner",
                    runner_credentials.c.revoked_at.is_(None),
                )
            ).first()
            if (
                row is None
                or not hmac.compare_digest(digest, row.digest)
                or row.owner_principal_id is None
                or (row.expires_at is not None and row.expires_at <= _now())
                or not _live_user(conn, row.owner_principal_id)
            ):
                return None
        now = _now()
        if row.last_used_at is None or now - row.last_used_at >= HEARTBEAT_EVERY:
            self._seen(row.id, row.runner_id, now)
        return RunnerIdentity(row.runner_id, row.owner_principal_id, row.id)

    def _seen(self, credential_id: str, runner_id: str, now: datetime) -> None:
        def write(conn: Connection) -> None:
            conn.execute(
                update(runner_credentials)
                .where(runner_credentials.c.id == credential_id)
                .values(last_used_at=now)
            )
            conn.execute(
                update(runners)
                .where(runners.c.id == runner_id)
                .values(last_heartbeat_at=now, status="connected")
            )

        self.writer.submit(write).result()

    def revoke(self, runner_id: str, by: str, admin: bool, ip: str | None = None) -> bool:
        """Revoke every credential of the runner, for its owner or an instance admin; False for
        another user's runner (or none), told apart from neither."""
        now = _now()

        def write(conn: Connection) -> bool:
            owner = conn.execute(
                select(runners.c.owner_principal_id).where(runners.c.id == runner_id)
            ).first()
            if owner is None or not (admin or owner.owner_principal_id == by):
                audit(conn, "runner.revoke-refused", principal_id=by, runner_id=runner_id, ip=ip)
                return False
            conn.execute(
                update(runner_credentials)
                .where(
                    runner_credentials.c.runner_id == runner_id,
                    runner_credentials.c.revoked_at.is_(None),
                )
                .values(revoked_at=now)
            )
            conn.execute(update(runners).where(runners.c.id == runner_id).values(status="revoked"))
            audit(conn, "runner.revoke", principal_id=by, runner_id=runner_id, ip=ip)
            return True

        return self.writer.submit(write).result()

    def refused(
        self, owner_id: str | None, action: str, runner_id: str | None, ip: str | None
    ) -> None:
        """An audit row for a request the runner routes refused."""
        self.writer.submit(
            lambda conn: audit(conn, action, principal_id=owner_id, runner_id=runner_id, ip=ip)
        ).result()


def _live_user(conn: Connection, principal_id: str) -> bool:
    row = conn.execute(
        select(users.c.disabled_at).where(users.c.principal_id == principal_id)
    ).first()
    return row is not None and row.disabled_at is None

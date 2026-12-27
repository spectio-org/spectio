"""Personal access tokens, the bearer half (auth spec §3.2): `spt_` plus a random 256-bit secret,
stored as its SHA-256 digest only, looked up on every request so a revocation is immediate.

`authenticate` answers the live token of a secret, or None (unknown, revoked or expired: the
caller answers 401). `needed` says which scope a request needs: `runs:read` for a read of the
runs API, `runs:launch` for `POST /runs`, and nothing for any other request, which no scope
grants. The owner's rights are not decided here: the middleware binds the owner's principal, so
`authz.can` and `check_run` apply to the token exactly as to the owner's session, and a run
outside the owner's reach answers 404.
"""

import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from typing import Any

from sqlalchemy import Connection, select, update

from spectio_server.store.schema import personal_access_tokens as pats

PREFIX = "spt_"
READ, LAUNCH = "runs:read", "runs:launch"
RUNS = "/api/v1/runs"
PERFORMANCE = ("/api/v1/performance:", "/api/v1/performance/")
LAST_USED_EVERY = timedelta(minutes=1)  # §3.2: at most one write a minute per token


@dataclass(frozen=True)
class Token:
    id: str
    user_id: str
    scopes: frozenset[str]


def new_secret() -> str:
    return PREFIX + secrets.token_urlsafe(32)


def digest(secret: str) -> bytes:
    return sha256(secret.encode()).digest()


def needed(method: str, path: str) -> str | None:
    """The scope a request needs, or None when no scope grants it (everything but the runs API
    and the across-runs performance reads, api §5.5, and any write but the launch)."""
    if method in ("GET", "HEAD") and (
        (path.startswith(RUNS) and path[len(RUNS) :][:1] in ("", "/", ":"))
        or path.startswith(PERFORMANCE)
    ):
        return READ
    if method == "POST" and path == RUNS:
        return LAUNCH
    return None


def authenticate(state: Any, secret: str, ip: str | None) -> Token | None:
    """The live token of `secret`; its `last_used_at` and `last_ip` are written when the last
    write is over a minute old (one indexed read per request otherwise)."""
    if not secret.startswith(PREFIX):
        return None
    now = datetime.now(UTC)
    with state.writer.engine.connect() as conn:
        row = conn.execute(select(pats).where(pats.c.sha256 == digest(secret))).first()
    if row is None or row.revoked_at is not None or row.expires_at <= now:
        return None
    if row.last_used_at is None or now - row.last_used_at >= LAST_USED_EVERY:

        def touch(conn: Connection) -> None:
            conn.execute(
                update(pats).where(pats.c.id == row.id).values(last_used_at=now, last_ip=ip)
            )

        state.writer.submit(touch).result()
    return Token(id=row.id, user_id=row.user_id, scopes=frozenset(row.scopes.split()))

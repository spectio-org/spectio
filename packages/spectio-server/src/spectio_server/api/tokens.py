"""Personal access tokens (auth spec §3.2): `POST /tokens` mints one for the signed-in user and
shows its `spt_` secret once; `GET /tokens` lists the user's own, metadata only; `DELETE
/tokens/{id}` revokes one (idempotent). All three need a browser session: a token never mints,
lists or revokes tokens (`auth.tokens.needed` grants it no such route).

Scopes are exactly `runs:read` and `runs:launch`; a token lasts 1 to 365 days, 90 by default; a
user holds at most 50 live ones (422 past it).
Another user's token answers 404, as an invisible run does.
"""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, func, insert, select, update

from spectio_server import audit
from spectio_server.api.problems import Invalid, not_found
from spectio_server.auth import tokens
from spectio_server.ids import new_id
from spectio_server.store.schema import PAT_SCOPES
from spectio_server.store.schema import personal_access_tokens as pats
from spectio_server.store.writer import Writer

router = APIRouter(tags=["tokens"])
DEFAULT_DAYS, MAX_DAYS = 90, 365
MAX_ACTIVE = 50  # live (unrevoked, unexpired) tokens per user


class NewToken(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=100)
    scopes: list[str] = Field(min_length=1)
    expires_in_days: int = Field(default=DEFAULT_DAYS, ge=1, le=MAX_DAYS)


class TokenItem(BaseModel):
    id: str
    name: str
    scopes: list[str]
    created_at: datetime
    expires_at: datetime
    revoked_at: datetime | None
    last_used_at: datetime | None
    last_ip: str | None


class TokenCreated(TokenItem):
    token: str  # the secret, shown once
    note: str = "shown once"


class TokenList(BaseModel):
    items: list[TokenItem]


def _item(row: Any) -> dict[str, Any]:
    return {
        "id": row.id,
        "name": row.name,
        "scopes": sorted(row.scopes.split()),
        "created_at": row.created_at,
        "expires_at": row.expires_at,
        "revoked_at": row.revoked_at,
        "last_used_at": row.last_used_at,
        "last_ip": row.last_ip,
    }


@router.post("/tokens", status_code=201, response_model=TokenCreated)
def create_token(request: Request, body: NewToken) -> JSONResponse:
    unknown = sorted(set(body.scopes) - set(PAT_SCOPES))
    if unknown:
        raise Invalid(
            "scopes", f"unknown scope {unknown[0]!r}; the scopes are {', '.join(PAT_SCOPES)}"
        )
    name = body.name.strip()
    if not name:
        raise Invalid("name", "a token needs a name")
    owner = request.state.principal.id
    secret = tokens.new_secret()
    now = datetime.now(UTC)
    values = {
        "id": new_id("tok"),
        "name": name,
        "user_id": owner,
        "sha256": tokens.digest(secret),
        "scopes": " ".join(sorted(set(body.scopes))),
        "created_at": now,
        "expires_at": now + timedelta(days=body.expires_in_days),
        "revoked_at": None,
        "last_used_at": None,
        "last_ip": None,
    }
    writer: Writer = request.app.state.writer

    def change(conn: Connection) -> None:
        live = conn.execute(
            select(func.count()).where(
                pats.c.user_id == owner, pats.c.revoked_at.is_(None), pats.c.expires_at > now
            )
        ).scalar_one()
        if live >= MAX_ACTIVE:
            raise Invalid("token", f"at most {MAX_ACTIVE} live tokens: revoke one first")
        conn.execute(insert(pats).values(**values))
        audit.record(
            conn,
            owner,
            "token.created",
            ("token", values["id"]),
            {"name": name, "scopes": values["scopes"]},
        )

    writer.submit(change).result()
    created = TokenCreated(**_item(SimpleNamespace(**values)), token=secret)
    return JSONResponse(
        created.model_dump(mode="json"), status_code=201, headers={"Cache-Control": "no-store"}
    )


@router.get("/tokens", response_model=TokenList)
def list_tokens(request: Request) -> dict[str, Any]:
    with request.app.state.writer.engine.connect() as conn:
        rows = conn.execute(
            select(pats)
            .where(pats.c.user_id == request.state.principal.id)
            .order_by(pats.c.created_at, pats.c.id)
        ).fetchall()
    return {"items": [_item(r) for r in rows]}


@router.delete("/tokens/{token_id}", status_code=204)
def revoke_token(request: Request, token_id: str) -> Response:
    owner = request.state.principal.id
    writer: Writer = request.app.state.writer

    def change(conn: Connection) -> None:
        found = conn.execute(
            select(pats.c.revoked_at).where(pats.c.id == token_id, pats.c.user_id == owner)
        ).first()
        if found is None:
            raise not_found(f"no token {token_id[:64]!r}")
        if found.revoked_at is None:  # revoking twice is a no-op
            conn.execute(
                update(pats).where(pats.c.id == token_id).values(revoked_at=datetime.now(UTC))
            )
            audit.record(conn, owner, "token.revoked", ("token", token_id))

    writer.submit(change).result()
    return Response(status_code=204)

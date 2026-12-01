"""A person's profile picture: `PUT` and `DELETE /me/avatar`, `GET /users/{id}/avatar`.

The picture shown is the one the person uploaded, else the sign-in provider's (`users.picture_url`,
stored at login by `auth.provision`), else none (the screens draw initials). The server fetches the
provider's picture itself, on the first read, and keeps it (`avatars`, source `provider`): the
browser asks only this origin, so the CSP stays `img-src 'self'` and the provider learns nothing
of who looks at whom.

An upload is the raw image as the body (`Content-Type` image/png, image/jpeg or image/webp, at most
1 MiB). `auth.writes` still needs the Origin and a Content-Length of it; the type and the bytes are
checked here (`avatars.sniff`): SVG and anything else is `415`, a body that is not what its type
says is `415` too. Everyone writes their own picture only: there is no route to write another's.
Reads are for any signed-in user and carry `nosniff`, a sandboxing CSP and `ETag` revalidation.
"""

import hashlib
import time
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import Connection, delete, select
from starlette.concurrency import run_in_threadpool

from spectio_server import avatars
from spectio_server.api import models
from spectio_server.api.problems import Problem, not_found
from spectio_server.store.schema import avatars as avatars_table
from spectio_server.store.schema import principals, users

router = APIRouter(tags=["me"])

FAILED_FOR_S = 3600.0  # a picture that could not be fetched is not asked for again for an hour
_failed: dict[tuple[str, str], float] = {}

SAFE_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cache-Control": "private, no-cache",
}


def _stamp(conn: Connection, principal_id: str) -> int:
    """The version a URL carries so that a changed picture is a new URL: the newest `updated_at`
    of the person's pictures, whole seconds, or 0."""
    rows = conn.execute(
        select(avatars_table.c.updated_at).where(avatars_table.c.principal_id == principal_id)
    ).fetchall()
    return max((int(r.updated_at.timestamp()) for r in rows), default=0)


def summary(conn: Connection, principal_id: str) -> dict[str, Any]:
    """What `GET /me` says of the picture: its URL, where it comes from, and whether the provider
    has one (so that the page can offer to go back to it)."""
    sources = {
        r.source
        for r in conn.execute(
            select(avatars_table.c.source).where(avatars_table.c.principal_id == principal_id)
        )
    }
    picture = conn.execute(
        select(users.c.picture_url).where(users.c.principal_id == principal_id)
    ).scalar()
    has_provider = picture is not None
    source = "upload" if "upload" in sources else "provider" if has_provider else None
    url = (
        None
        if source is None
        else f"/api/v1/users/{principal_id}/avatar?v={_stamp(conn, principal_id)}"
    )
    return {"avatar_url": url, "avatar_source": source, "avatar_has_provider": has_provider}


def _row(conn: Connection, principal_id: str, source: str) -> Any:
    return conn.execute(
        select(avatars_table.c.content_type, avatars_table.c.data).where(
            avatars_table.c.principal_id == principal_id, avatars_table.c.source == source
        )
    ).first()


def _store(principal_id: str, source: str, kind: str, data: bytes) -> Any:
    def write(conn: Connection) -> None:
        now = datetime.now(UTC)
        conn.execute(
            delete(avatars_table).where(
                avatars_table.c.principal_id == principal_id, avatars_table.c.source == source
            )
        )
        conn.execute(
            avatars_table.insert().values(
                principal_id=principal_id,
                source=source,
                content_type=kind,
                data=data,
                updated_at=now,
            )
        )

    return write


def _serve(request: Request, kind: str, data: bytes) -> Response:
    etag = f'"{hashlib.sha256(data).hexdigest()[:32]}"'
    headers = {**SAFE_HEADERS, "ETag": etag}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    return Response(data, media_type=kind, headers=headers)


def _provider_copy(request: Request, principal_id: str, url: str) -> tuple[str, bytes] | None:
    """The provider's picture of this person: the kept copy, else fetched now and kept."""
    state = request.app.state
    with state.writer.engine.connect() as conn:
        kept = _row(conn, principal_id, "provider")
    if kept is not None:
        return kept.content_type, bytes(kept.data)
    key = (principal_id, url)
    if time.monotonic() - _failed.get(key, -FAILED_FOR_S) < FAILED_FOR_S:
        return None
    found = avatars.fetch_picture(url)
    if found is None:
        _failed[key] = time.monotonic()
        return None
    kind, data = found
    state.writer.submit(_store(principal_id, "provider", kind, data)).result()
    return found


@router.get("/users/{principal_id}/avatar", response_class=Response)
def read_avatar(request: Request, principal_id: str) -> Response:
    state = request.app.state
    with state.writer.engine.connect() as conn:
        known = conn.execute(select(principals.c.id).where(principals.c.id == principal_id)).first()
        uploaded = _row(conn, principal_id, "upload")
        picture = conn.execute(
            select(users.c.picture_url).where(users.c.principal_id == principal_id)
        ).scalar()
    if known is None:
        raise not_found("no such user")
    if uploaded is not None:
        return _serve(request, uploaded.content_type, bytes(uploaded.data))
    found = None if picture is None else _provider_copy(request, principal_id, picture)
    if found is None:
        raise not_found("this user has no picture")
    return _serve(request, *found)


@router.put("/me/avatar", response_model=models.AvatarAnswer)
async def put_avatar(request: Request) -> dict[str, Any]:
    state = request.app.state
    declared = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if declared not in avatars.TYPES:
        raise Problem(
            415,
            "unsupported-media-type",
            "Unsupported media type",
            "Send image/png, image/jpeg or image/webp.",
        )
    data = await request.body()
    if not data:
        raise Problem(422, "validation-failed", "Validation failed", "The picture is empty.")
    if len(data) > avatars.MAX_BYTES:
        raise Problem(413, "request-too-large", "Request too large", "At most 1 MiB.")
    if avatars.sniff(data) != declared:
        raise Problem(
            415,
            "unsupported-media-type",
            "Unsupported media type",
            "The body is not a whole image of the type sent, at most 4096 px a side.",
        )
    principal_id: str = request.state.principal.id
    await run_in_threadpool(
        lambda: state.writer.submit(_store(principal_id, "upload", declared, data)).result()
    )
    with state.writer.engine.connect() as conn:
        return summary(conn, principal_id)


@router.delete("/me/avatar", status_code=204, response_class=Response)
def delete_avatar(request: Request) -> Response:
    """Removes the upload; the provider's picture, if there is one, shows again."""
    principal_id: str = request.state.principal.id

    def remove(conn: Connection) -> None:
        conn.execute(
            delete(avatars_table).where(
                avatars_table.c.principal_id == principal_id, avatars_table.c.source == "upload"
            )
        )

    request.app.state.writer.submit(remove).result()
    return Response(status_code=204)

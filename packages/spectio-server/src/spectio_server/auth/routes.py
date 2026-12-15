"""The token link (dev-env §15.3 "Access" and req. 2; auth §2.1; P1 Task 12).

- `GET /auth/link`, `GET /auth/link.js` and `GET /auth/link.css`: the bootstrap page, static,
  with no data. Its script reads the ticket from the fragment, drops it from the history and posts
  the exchange.
- `POST /api/v1/auth/magic-links:exchange` (`{"ticket"}`): burns the ticket and answers 204 with
  the session cookie (`HttpOnly`, `SameSite=Strict`, `Path=/`, `Max-Age` the absolute lifetime of
  a session, named after the `Host` port: req. 3); a used, expired or unknown ticket gets 401
  `/problems/link-expired`.
- `POST /api/v1/auth/links` (`Authorization: Bearer <server key>`): a new link, for
  `spectio login --print-link`. The key gives a link, never a session.

- `POST /api/v1/auth/session:sign-out`: revokes this session and clears its cookie (204); behind
  the session, with the Origin of every write (the Profile page, FU-P3-112).

Central mode (P4 §2) changes three things and single mode none: a ticket carries the principal it
opens a session for (`authz.ticket_principal`; an unbound one is refused); `auth/links` mints the
admin bootstrap ticket, for the first admin only and only while `SPECTIO_BOOTSTRAP_LINK` is on,
and answers the public URL; the session cookie is `Secure` behind a trusted `https` ingress. Its
sign-in and sign-out write `audit_log`.

All six answer `Cache-Control: no-store`, `Referrer-Policy: no-referrer` and a CSP of this
origin only. The session middleware lets the first five through (`middleware.EXEMPT`).
"""

import logging
from pathlib import Path

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from spectio_server import authz
from spectio_server.api.problems import problem
from spectio_server.auth import host
from spectio_server.auth.middleware import cookie_name
from spectio_server.auth.provision import audit
from spectio_server.store.schema import users

log = logging.getLogger(__name__)
STATIC = Path(__file__).parent / "static"
PAGE = (STATIC / "link.html").read_bytes()
SCRIPT = (STATIC / "link.js").read_bytes()
STYLE = (STATIC / "link.css").read_bytes()
HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'self'",
    "X-Content-Type-Options": "nosniff",
}
NO_PASTE = "Spectio never asks you to paste a link."  # dev-env §15.3 req. 14, the viewer
EXPIRED = (
    "This link was already used or has expired. Run `spectio login --print-link` on the "
    "cluster for a new one."
)


def link_url(port: int, ticket: str) -> str:
    return f"http://127.0.0.1:{port}/auth/link#{ticket}"


pages = APIRouter(include_in_schema=False)
router = APIRouter(tags=["auth"])


@pages.get("/auth/link")
def link_page() -> Response:
    return Response(PAGE, media_type="text/html; charset=utf-8", headers=HEADERS)


@pages.get("/auth/link.js")
def link_script() -> Response:
    return Response(SCRIPT, media_type="text/javascript; charset=utf-8", headers=HEADERS)


@pages.get("/auth/link.css")
def link_style() -> Response:
    return Response(STYLE, media_type="text/css; charset=utf-8", headers=HEADERS)


class Exchange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticket: str = Field(max_length=128)


class Link(BaseModel):
    url: str


def _refused(slug: str, title: str, detail: str) -> JSONResponse:
    answer = problem(401, slug, title, detail)
    answer.headers.update(HEADERS)
    return answer


@router.post(
    "/auth/magic-links:exchange",
    status_code=204,
    response_class=Response,
    responses={401: {"description": "The ticket was already used, has expired or is unknown"}},
)
def exchange(body: Exchange, request: Request) -> Response:
    state = request.app.state
    ticket = state.tickets.take(body.ticket)
    principal = None if ticket is None else authz.ticket_principal(state, ticket)
    if ticket is None or (principal is None and state.auth_mode != authz.SINGLE):
        return _refused("link-expired", "Link used or expired", EXPIRED)
    answer = Response(status_code=204, headers=HEADERS)
    name = cookie_name(request.headers.get("host"))  # no Domain: this host only (req. 3)
    answer.set_cookie(
        name,
        state.sessions.create(principal),  # P4 §2: whose session this is
        max_age=int(state.sessions.max_age.total_seconds()),  # the absolute lifetime (#375)
        httponly=True,
        samesite="strict",
        secure=host.scheme(request) == "https",  # behind a trusted https ingress only
        path="/",
    )
    if state.auth_mode != authz.SINGLE:
        state.writer.submit(
            lambda c: audit(
                c,
                "auth.sign_in",
                principal_id=principal,
                diff={"via": ticket.kind},
                ip=request.client.host if request.client else None,
            )
        ).result()
    if (previous := request.cookies.get(name)) is not None:
        # A new sign-in ends the session it replaces; the ticket is already burned, so a
        # failed revoke must not cost the user the new session (CR-SESS-07): it expires anyway.
        try:
            state.sessions.revoke(previous)
        except Exception:  # logged without the cookie's value
            log.warning("the replaced session could not be revoked; it expires on its own")
    return answer


@router.post(
    "/auth/links",
    response_model=Link,
    responses={401: {"description": "No server key, or another one"}},
)
def new_link(request: Request) -> Response:
    state = request.app.state
    scheme, _, key = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not state.server_key.matches(key):
        return _refused("unauthenticated", "Server key required", "Send the server key.")
    if state.auth_mode == authz.SINGLE:
        url = link_url(
            state.settings.port, state.tickets.mint(ttl_s=state.settings.server.link_ttl_s)
        )
        return JSONResponse({"url": url}, headers=HEADERS)
    return _bootstrap_link(request)


def _bootstrap_link(request: Request) -> Response:
    """Central mode (P4 §2): the ticket of the first admin, who is never the caller's choice,
    and only while the bootstrap link is on. `authz.ticket_principal` checks both again at the
    exchange."""
    state = request.app.state
    if not state.central.bootstrap_link:
        return problem(403, "bootstrap-off", "Bootstrap link off", "SPECTIO_BOOTSTRAP_LINK is off.")
    with state.writer.engine.connect() as conn:
        first = conn.execute(
            select(users.c.principal_id)
            .where(users.c.instance_role == "admin", users.c.disabled_at.is_(None))
            .order_by(users.c.created_at)
            .limit(1)
        ).scalar()
    if first is None:
        return problem(409, "no-admin", "No admin", "The instance has no enabled admin.")
    state.writer.submit(lambda c: audit(c, "auth.bootstrap_link", principal_id=first)).result()
    ticket = state.tickets.mint(first, "bootstrap")
    base = state.central.public_url or f"http://127.0.0.1:{state.settings.port}"
    return JSONResponse({"url": f"{base}/auth/link#{ticket}"}, headers=HEADERS)


@router.post("/auth/session:sign-out", status_code=204, response_class=Response)
def sign_out(request: Request) -> Response:
    name = cookie_name(request.headers.get("host"))
    state = request.app.state
    if state.auth_mode != authz.SINGLE:
        who = request.state.principal.id
        state.writer.submit(lambda c: audit(c, "auth.sign_out", principal_id=who)).result()
    state.sessions.revoke(request.cookies.get(name, ""))
    answer = Response(status_code=204, headers=HEADERS)
    answer.delete_cookie(
        name, httponly=True, samesite="strict", secure=host.scheme(request) == "https", path="/"
    )
    return answer

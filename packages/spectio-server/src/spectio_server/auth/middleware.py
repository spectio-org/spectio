"""A session on every request (dev-env §15.3 req. 2; P1 Task 12).

Every request needs the session cookie that the link exchange set, named after the `Host` port
(`cookie_name`, req. 3; P1 Task 13), or gets a 401 problem with
no data, whatever its path, before any route runs. Five routes are exempt (P1 Assumption 8):
the bootstrap page, its script and its stylesheet, which carry no data, the exchange, which
checks its ticket, and `auth/links`, which checks the server key. The health probes
(`health.PATHS`) are exempt too: a platform, not a browser, probes them, with no session
(admin §3.5). The Host
allow-list (`auth.host`, req. 4), then the cross-site check (`api.browser`), run before this
one; the write checks of req. 7 (`auth.writes`) run after it, on the exempt writes too.

The session's principal (P4 §4) is bound to `request.state.principal` here: the routes and
`authz` never look it up again. A session that names no principal, or a disabled user, is
refused in central mode; single mode answers the one implicit user, as before. Central mode
also lets through `GET /auth/config` and the login and callback of each OIDC provider, and
the runner routes (`/runner/*`), which check the runner credential instead (`runner_routes`).
"""

import re
from collections.abc import Awaitable, Callable
from urllib.parse import quote

from fastapi import FastAPI, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy import Connection
from starlette.concurrency import run_in_threadpool

from spectio_server import audit, authz, health
from spectio_server.api.problems import problem
from spectio_server.auth import host, tokens

COOKIE = "spectio_session"
EXEMPT = frozenset(
    {
        ("GET", "/auth/link"),
        ("GET", "/auth/link.js"),
        ("GET", "/auth/link.css"),
        ("POST", "/api/v1/auth/magic-links:exchange"),
        ("POST", "/api/v1/auth/links"),
    }
)


# Central mode only (P4 §2): the sign-in page's method list, and the two routes of an OIDC login.
# `EXEMPT` stays the five of single mode; these exist on no other app.
CENTRAL_EXEMPT = re.compile(r"/api/v1/auth/(config|oidc/[a-z0-9_-]+/(login|callback))")


def is_runner_path(request: Request) -> bool:
    """A `/runner/*` path of central mode (P4 §3): called by a runner, never a browser."""
    return (
        request.url.path.startswith("/runner/")
        and getattr(request.app.state, "central", None) is not None
    )


def exempt(request: Request) -> bool:
    path = request.url.path
    if path in health.PATHS or (request.method, path) in EXEMPT:
        return True
    if is_runner_path(request):  # the runner credential, checked by each route, replaces it
        return True
    return (
        request.method == "GET"
        and getattr(request.app.state, "central", None) is not None
        and CENTRAL_EXEMPT.fullmatch(path) is not None
    )


def cookie_name(host_header: str | None) -> str:
    """The session cookie of `Host`, named after its port as Jupyter's is (req. 3):
    `127.0.0.1:41234` → `spectio_session_41234`; a `Host` with no port → `spectio_session_80`.
    The port is the one the allow-list read (`host.parse`, SEC-P3T13-01); a `Host` it refuses
    never gets here, and gets `spectio_session_80` too."""
    parsed = host.parse(host_header)
    port = parsed[1] if parsed is not None and parsed[1] is not None else "80"
    return f"{COOKIE}_{port}"


def unauthenticated() -> Response:
    return problem(
        401,
        "unauthenticated",
        "Sign-in required",
        "Open the link that spectio serve printed, or run spectio login --print-link.",
    )


def refuse(request: Request) -> Response:
    """No session: in central mode a browser opening a page (not `/api`) is sent to the sign-in
    page with its path as `next` (link.js keeps it only when it is a path of this origin);
    everything else, and single mode, gets the 401 problem."""
    path = request.url.path
    if (
        request.method == "GET"
        and getattr(request.app.state, "central", None) is not None
        and not path.startswith("/api/")
        and "text/html" in request.headers.get("accept", "")
    ):
        target = path + (f"?{request.url.query}" if request.url.query else "")
        return RedirectResponse(f"/auth/link?next={quote(target, safe='')}", status_code=303)
    return unauthenticated()


def invalid_token() -> Response:
    reply = problem(
        401, "invalid-token", "Invalid token", "The token is unknown, revoked or expired."
    )
    reply.headers["WWW-Authenticate"] = 'Bearer error="invalid_token"'
    return reply


def insufficient(granted: frozenset[str], scope: str | None) -> Response:
    """403 for a valid token: `scope` is the missing one (RFC 6750 §3); None when no scope grants
    the request at all, since a personal access token reaches the runs API only."""
    if scope is None:
        return problem(
            403, "forbidden", "Forbidden", "A personal access token reaches the runs API only."
        )
    reply = problem(
        403,
        "insufficient-scope",
        "Insufficient scope",
        f"This request needs the scope {scope}.",
        granted=sorted(granted),
    )
    reply.headers["WWW-Authenticate"] = f'Bearer error="insufficient_scope", scope="{scope}"'
    return reply


async def bearer(
    request: Request, secret: str, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    """A personal access token (auth §3.2) in place of the cookie. It is the owner's principal
    narrowed to its scopes, so `authz` applies to it as to the owner. It sets `request.state.pat`:
    `auth.writes` asks no Origin of it (no browser holds it, and no CORS header is ever sent)."""
    ip = client_ip(request)
    token = await run_in_threadpool(tokens.authenticate, request.app.state, secret, ip)
    if token is None:
        return invalid_token()
    scope = tokens.needed(request.method, request.url.path)
    if scope is None or scope not in token.scopes:
        return insufficient(token.scopes, scope)
    principal = await run_in_threadpool(authz.principal_for, request.app.state, token.user_id)
    if principal is None:  # the owner is disabled: the token goes with them
        return invalid_token()
    request.state.principal = principal
    request.state.pat = token
    reply = await call_next(request)
    if request.method not in ("GET", "HEAD") and reply.status_code < 400:
        await run_in_threadpool(note_write, request, token, reply.status_code, ip)
    return reply


def client_ip(request: Request) -> str | None:
    """The caller's address: the peer, or, when the peer is a trusted proxy (`central`'s
    `trusted_proxies`), the nearest `X-Forwarded-For` address that is not itself a trusted proxy.
    The header is never read from any other peer, which could write whatever it likes in it."""
    peer = request.client.host if request.client else None
    central = getattr(request.app.state, "central", None)
    if central is None or not central.trusts(peer):
        return peer
    for hop in reversed(request.headers.get("x-forwarded-for", "").split(",")):
        hop = hop.strip()
        if hop and not central.trusts(hop):
            return hop
    return peer


def note_write(request: Request, token: tokens.Token, status: int, ip: str | None) -> None:
    """One audit row for a write a personal access token made, naming the token (its ID, never
    its secret) next to the owner, so a launch by token is told from one by browser session."""

    def change(conn: Connection) -> None:
        audit.record(
            conn,
            token.user_id,
            "token.write",
            ("token", token.id),
            {"method": request.method, "path": request.url.path, "status": status},
            ip=ip,
        )

    request.app.state.writer.submit(change).result()


def install(app: FastAPI) -> None:
    @app.middleware("http")
    async def session(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if exempt(request):
            return await call_next(request)
        scheme, _, credential = request.headers.get("authorization", "").partition(" ")
        if scheme.lower() == "bearer":  # a bearer replaces the cookie; it never falls back to it
            return await bearer(request, credential.strip(), call_next)
        secret = request.cookies.get(cookie_name(request.headers.get("host")))
        # off the event loop: the session and its principal are rows of the database (#375, P4 §4)
        if secret is None:
            return refuse(request)
        row = await run_in_threadpool(request.app.state.sessions.whois, secret)
        if row is None:
            return refuse(request)
        principal = await run_in_threadpool(
            authz.principal_for, request.app.state, row.principal_id
        )
        if principal is None:  # central mode: a session bound to no one, or to a disabled user
            return unauthenticated()
        request.state.principal = principal
        return await call_next(request)

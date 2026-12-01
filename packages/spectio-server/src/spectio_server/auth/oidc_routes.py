"""OpenID Connect sign-in routes, central mode only (P4 plan §2; T5 Lot 2).

Ported from depictio's `auth_endpoints/oidc_routes.py` (MIT licence, Copyright (c) 2023-2026
Thomas Weber; **[licence to be validated]**). The flow, for a provider `{id}` of
`SPECTIO_OIDC_PROVIDERS`:

1. `GET /auth/oidc/{id}/login?next=/path`: mint `state`, `nonce` and a PKCE verifier, store them
   server-side with the validated return path (`oidc_logins`), bind them to this browser with a
   short-lived cookie, and redirect to the provider.
2. The provider redirects to the configured callback `GET /auth/oidc/{id}/callback?code=&state=`.
   The state is read and deleted first, so a callback cannot be replayed, an error one included.
   The browser cookie must be the one that started the login. The code is redeemed with the
   verifier, the `id_token` verified, the user resolved by `auth.provision` (invite-only), and a
   ticket handed off **in the URL fragment** of `/auth/link`, which the existing exchange turns
   into the session cookie: the cookie code and its tests are shared with the token link.

Nothing of a failure reaches the browser but a coarse code, `/auth/link?error=<code>`; the reason
is logged, and a refusal after a verified login is written to `audit_log`. Both login and
callback are exempt from the session check (`auth.middleware`), and the callback from the
cross-site check (`api.browser`): the provider's redirect is cross-site by nature.
"""

import hashlib
import logging
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Query, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy import Connection, delete, insert, select

from spectio_server.auth import host
from spectio_server.auth.middleware import cookie_name
from spectio_server.auth.oidc import (
    OidcError,
    build_authorization_url,
    constant_time_equals,
    new_pkce_pair,
    safe_return_path,
)
from spectio_server.auth.provision import Rejected, audit, provision
from spectio_server.store.schema import oidc_logins

log = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])

LOGIN_TTL = timedelta(minutes=10)
TICKET_TTL_S = 120  # the browser redeems the hand-off on landing
NO_STORE = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def binding_cookie(request: Request) -> str:
    """The cookie that binds a callback to the browser that started the login: the session
    cookie's name with `oidc` for `session`, so it too is named after the `Host` port."""
    return cookie_name(request.headers.get("host")).replace("session", "oidc", 1)


def sweep(conn: Connection, now: datetime) -> None:
    """Delete the logins nobody came back for."""
    conn.execute(delete(oidc_logins).where(oidc_logins.c.created_at <= now - LOGIN_TTL))


def _failed(request: Request, code: str) -> Response:
    """Back to the sign-in page with a coarse code, and the binding cookie dropped."""
    answer = RedirectResponse(f"/auth/link?error={quote(code)}", status_code=303, headers=NO_STORE)
    answer.delete_cookie(binding_cookie(request), path="/api/v1/auth/oidc/")
    return answer


@router.get("/config")
def config(request: Request) -> JSONResponse:
    """Which sign-in methods exist, for the sign-in page (never a secret)."""
    central = request.app.state.central
    methods = (["oidc"] if central.providers else []) + (
        ["token_link"] if central.bootstrap_link else []
    )
    return JSONResponse(
        {
            "mode": request.app.state.auth_mode,
            "methods": methods,
            "providers": [
                {"id": p.id, "label": p.display_label} for p in central.providers.values()
            ],
        },
        headers=NO_STORE,
    )


@router.get("/oidc/{provider_id}/login")
def login(request: Request, provider_id: str, next: str | None = Query(default=None)) -> Response:
    """Start a login with `provider_id`: redirect the browser to the provider."""
    state = request.app.state
    provider = state.oidc.provider(provider_id)
    if provider is None:
        log.warning("OIDC login for unknown provider %r", provider_id[:64])
        return _failed(request, "sso_unavailable")
    try:
        metadata = state.oidc.metadata(provider)
    except OidcError as exc:
        log.error("OIDC provider %r discovery failed: %s", provider.id, exc.reason)
        return _failed(request, "sso_unavailable")
    verifier, challenge = new_pkce_pair()
    nonce, state_value, browser = (secrets.token_urlsafe(32) for _ in range(3))
    now = datetime.now(UTC)

    def store(conn: Connection) -> None:
        sweep(conn, now)
        conn.execute(
            insert(oidc_logins).values(
                id=_digest(state_value),
                provider=provider.id,
                nonce=nonce,
                code_verifier=verifier,
                return_to=safe_return_path(next),
                browser=_digest(browser),
                created_at=now,
            )
        )

    state.writer.submit(store).result()
    url = build_authorization_url(
        provider, metadata, state=state_value, nonce=nonce, code_challenge=challenge
    )
    answer = RedirectResponse(url, status_code=302, headers=NO_STORE)
    answer.set_cookie(
        binding_cookie(request),
        browser,
        max_age=int(LOGIN_TTL.total_seconds()),
        httponly=True,
        samesite="lax",  # sent on the provider's top-level redirect back, not on a subrequest
        secure=host.scheme(request) == "https",
        path="/api/v1/auth/oidc/",
    )
    log.info("OIDC login started with provider %r", provider.id)
    return answer


def _consume(conn: Connection, state_value: str) -> Any:
    """The login of this `state`, deleted as it is read; None when unknown, used or too old."""
    row = conn.execute(select(oidc_logins).where(oidc_logins.c.id == _digest(state_value))).first()
    if row is None:
        return None
    conn.execute(delete(oidc_logins).where(oidc_logins.c.id == row.id))
    return row if datetime.now(UTC) - row.created_at < LOGIN_TTL else None


@router.get("/oidc/{provider_id}/callback")
def callback(
    request: Request,
    provider_id: str,
    code: str | None = Query(default=None, max_length=2048),
    state: str | None = Query(default=None, max_length=256),
    error: str | None = Query(default=None, max_length=256),
) -> Response:
    """Finish a login: verify what the provider sent and hand off a session ticket."""
    app = request.app.state
    provider = app.oidc.provider(provider_id)
    if provider is None:
        return _failed(request, "sso_unavailable")
    # Read the state first, whatever else the request says, so no callback can be replayed.
    login_row = app.writer.submit(lambda c: _consume(c, state or "")).result() if state else None
    ip = request.client.host if request.client else None
    if login_row is None:
        return _failed(request, "sso_failed")
    if error:
        log.warning("OIDC provider %r returned error=%r", provider.id, error[:64])
        return _failed(request, "sso_cancelled" if error == "access_denied" else "sso_failed")
    browser = request.cookies.get(binding_cookie(request), "")
    if (
        not constant_time_equals(login_row.provider, provider.id)
        or not constant_time_equals(login_row.browser, _digest(browser))
        or not code
    ):
        log.warning("OIDC callback of provider %r: state not bound to this browser", provider.id)
        return _failed(request, "sso_failed")

    try:
        metadata = app.oidc.metadata(provider)
        tokens = app.oidc.exchange_code(
            provider, metadata, code=code, code_verifier=login_row.code_verifier
        )
        claims = app.oidc.verify_id_token(
            provider, metadata, tokens["id_token"], nonce=login_row.nonce
        )
        if provider.fetch_userinfo:
            info = app.oidc.fetch_userinfo(
                metadata, str(tokens.get("access_token") or ""), expected_sub=str(claims["sub"])
            )
            claims = {**info, **claims}  # the verified id_token wins on any claim both carry
        issuer = str(metadata["issuer"])

        def sign_in(conn: Connection) -> str:
            principal = provision(
                conn, issuer, claims, app.central.admin_emails, provider.allowed_picture_hosts
            )
            audit(
                conn,
                "auth.oidc_sign_in",
                principal_id=principal,
                diff={"provider": provider.id},
                ip=ip,
            )
            return principal

        principal_id = app.writer.submit(sign_in).result()
    except Rejected as exc:  # the transaction rolled back: the refusal is its own row
        log.warning("OIDC login with %r refused: %s", provider.id, exc.reason)
        _refusal(app, provider.id, exc.code, claims, ip)
        return _failed(request, exc.code)
    except OidcError as exc:
        log.warning("OIDC login with %r failed: %s", provider.id, exc.reason)
        _refusal(app, provider.id, exc.code, {}, ip)
        return _failed(request, exc.code)

    ticket = app.tickets.mint(principal_id, "oidc", ttl_s=TICKET_TTL_S)
    # The ticket rides in the URL fragment: browsers apply it on a Location header but never
    # send it to a server, a proxy or a log. `auth/link.js` takes it from there.
    answer = RedirectResponse(
        f"/auth/link#{ticket}&next={quote(safe_return_path(login_row.return_to), safe='')}",
        status_code=303,
        headers=NO_STORE,
    )
    answer.delete_cookie(binding_cookie(request), path="/api/v1/auth/oidc/")
    return answer


def _refusal(app: Any, provider: str, code: str, claims: dict[str, Any], ip: str | None) -> None:
    email = claims.get("email")
    diff = {
        "provider": provider,
        "code": code,
        "email": email[:254] if isinstance(email, str) else None,
    }
    app.writer.submit(lambda c: audit(c, "auth.oidc_refused", diff=diff, ip=ip)).result()

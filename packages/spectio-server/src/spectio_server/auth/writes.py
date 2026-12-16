"""Writes need Origin and JSON (dev-env §15.3 req. 7; P1 Task 16; inbox #37).

A method other than `GET` and `HEAD` needs an `Origin` (403; `api.browser` already refuses one that
is not `http://<Host>`, port included, on every method), and a body of type `application/json`
(415; `PUT /me/avatar` takes an image type instead), with a `Content-Length` (411) of at most
1 MiB (413; FU-P3-17); a request with no body, such as `:cancel`, needs only the Origin. The Host
allow-list (req. 4, `auth.host`), the cross-site check (`api.browser`) and the session check
(req. 2,
`auth.middleware`) run before this one, so a request with no session gets a 401 and learns
nothing of these rules. The two session-exempt writes, the exchange and `auth/links`, are
checked here all the same. No route sends a CORS header, so a cross-site preflight is never
granted. The health probes (`health.PATHS`) are GET-only and exempt here too: their 405, not
this check's 403, says a write is not allowed (admin §3.5).
"""

from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request, Response

from spectio_server import health
from spectio_server.api.problems import problem
from spectio_server.auth import middleware

MAX_BODY = 1048576
RUNNER_MAX_BODY = 16 * 1048576  # a runner's reply carries up to 8 MiB of a file, base64
CONNECT_MAX_BODY = 65536  # `/runner/connect` redeems a token before any credential: a small body


def avatar_upload(request: Request, media: str) -> bool:
    """`PUT /me/avatar` carries the image itself; the route checks its type and its bytes."""
    return (
        request.method == "PUT"
        and request.url.path == "/api/v1/me/avatar"
        and media in ("image/png", "image/jpeg", "image/webp")
    )


def refusal(request: Request) -> Response | None:
    if request.method in ("GET", "HEAD") or request.url.path in health.PATHS:
        return None
    # a runner (P4 §3) sends no Origin: no browser holds its bearer credential, so no site can
    # forge its writes; every other rule below still applies to it
    runner = middleware.is_runner_path(request)
    # nor does a personal access token (`middleware.bearer` sets `state.pat`), for the same reason
    token = getattr(request.state, "pat", None) is not None
    origin = request.headers.get("origin")
    if origin is None and not runner and not token:
        return problem(403, "cross-site", "Origin required", "A write needs an Origin header.")
    if "transfer-encoding" in request.headers:
        return problem(411, "length-required", "Length required", "Send a Content-Length.")
    length = request.headers.get("content-length")
    media = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if (
        length not in (None, "0")
        and media != "application/json"
        and not avatar_upload(request, media)
    ):
        return problem(
            415, "unsupported-media-type", "Unsupported media type", "Send application/json."
        )
    limit = RUNNER_MAX_BODY if runner else MAX_BODY
    if request.url.path == "/runner/connect":
        limit = CONNECT_MAX_BODY
    if length is not None and not (length.isascii() and length.isdigit() and int(length) <= limit):
        return problem(413, "request-too-large", "Request too large", f"At most {limit} bytes.")
    return None


def install(app: FastAPI) -> None:
    """Install first, so that it runs last (Starlette runs the last middleware outermost)."""

    @app.middleware("http")
    async def check(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        return refusal(request) or await call_next(request)

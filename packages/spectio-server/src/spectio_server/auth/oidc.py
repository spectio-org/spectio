"""OpenID Connect relying-party helpers: discovery, PKCE, code exchange, `id_token` (P4 plan §2;
T5 Lot 2).

Ported from depictio's `depictio/api/v1/endpoints/auth_endpoints/oidc.py` (MIT licence,
Copyright (c) 2023-2026 Thomas Weber; **[licence to be validated]** for the move into this
repository). Depictio's is async over httpx and Beanie; Spectio's writer is synchronous
SQLAlchemy, so this is a port, not an import: the routes are plain `def` (FastAPI runs them in
its thread pool) and the HTTP client is behind the small `Http` protocol, which the tests replace
with a fake provider (a local key set, no network).

- `Oidc.metadata` reads the provider's discovery document, checks its `issuer` against the
  configured one and caches it for an hour.
- `Oidc.keys` holds each provider's signing keys and fetches them again when a token names a key
  id it does not know (rotation), at most once every `JWKS_MIN_REFRESH_S` per key set.
- `Oidc.verify_id_token` checks the signature, `iss`, `aud` (and `azp` with several audiences),
  `exp`, `iat`, `sub` and `nonce`. Signature and claims are checked by `joserfc`.
- `Oidc.exchange_code` redeems the authorization code with the PKCE verifier.

Only asymmetric signatures are accepted: an `HS*` token would be checked against a secret that
the provider is not the only one to hold, and `alg: none` is never valid.
"""

import base64
import hashlib
import hmac
import json
import secrets
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any, Protocol
from urllib.parse import quote, urlencode, urlsplit

from joserfc import jwt
from joserfc.errors import JoseError
from joserfc.jwk import KeySet
from joserfc.jwt import JWTClaimsRegistry

#: Path of the callback under the API root, the default redirect URI of a provider.
CALLBACK_PATH = "/api/v1/auth/oidc/{provider}/callback"
DEFAULT_RETURN_PATH = "/"

#: Signature algorithms accepted on an `id_token`. Asymmetric only.
ALLOWED_ID_TOKEN_ALGS = (
    "RS256",
    "RS384",
    "RS512",
    "PS256",
    "PS384",
    "PS512",
    "ES256",
    "ES384",
    "ES512",
    "EdDSA",
)

CLOCK_SKEW_S = 60  # tolerated on `exp` and `iat`
METADATA_TTL_S = 3600
JWKS_TTL_S = 3600
#: Floor between two fetches of one key set, so a stream of tokens naming an unknown key id
#: cannot turn into a stream of requests to the provider.
JWKS_MIN_REFRESH_S = 30
HTTP_TIMEOUT_S = 10.0
MAX_BODY = 1 << 20
AUTH_METHODS = ("client_secret_basic", "client_secret_post", "none")
REQUIRED_METADATA = ("issuer", "authorization_endpoint", "token_endpoint", "jwks_uri")
LOOPBACK_NAMES = frozenset({"127.0.0.1", "localhost", "[::1]"})


class OidcError(Exception):
    """A login that must fail. `reason` is logged; the browser only sees `code`."""

    def __init__(self, reason: str, code: str = "sso_failed") -> None:
        super().__init__(reason)
        self.reason = reason
        self.code = code


@dataclass(frozen=True)
class Provider:
    """One identity provider, from `SPECTIO_OIDC_PROVIDERS` (`auth.central`). `redirect_uri` is
    configured and never read from a request. `client_secret` is None for a public client
    (`token_endpoint_auth_method = "none"`, PKCE its only proof)."""

    id: str
    issuer: str
    client_id: str
    redirect_uri: str
    label: str = ""
    client_secret: str | None = field(default=None, repr=False)
    scopes: tuple[str, ...] = ("openid", "email", "profile")
    discovery_url: str | None = None
    token_endpoint_auth_method: str = "client_secret_basic"  # noqa: S105 - a method, no secret
    fetch_userinfo: bool = False  # off by default: the id_token alone is a valid login
    # Hosts the server may fetch this provider's `picture` claim from (`avatars.host_allowed`
    # patterns); None: `*.googleusercontent.com` for Google, none (no fetch) for any other.
    picture_hosts: tuple[str, ...] | None = None

    @property
    def resolved_discovery_url(self) -> str:
        return self.discovery_url or f"{self.issuer.rstrip('/')}/.well-known/openid-configuration"

    @property
    def allowed_picture_hosts(self) -> tuple[str, ...]:
        if self.picture_hosts is not None:
            return self.picture_hosts
        google = (urlsplit(self.issuer).hostname or "").lower() == "accounts.google.com"
        return ("*.googleusercontent.com",) if google else ()

    @property
    def display_label(self) -> str:
        return self.label or self.id


class Http(Protocol):
    """The two requests a login makes. The tests give a fake provider this shape."""

    def get_json(self, url: str, headers: Mapping[str, str] | None = None) -> dict[str, Any]: ...

    def post_form(
        self, url: str, data: Mapping[str, str], basic: tuple[str, str] | None = None
    ) -> dict[str, Any]: ...


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None  # a provider that redirects is refused, not followed


def _checked_url(url: str) -> None:
    """https only, or http to a loopback name (a provider on the machine, in development): the
    URLs come from configuration and from the discovery document, never `file:` or the like."""
    parts = urlsplit(url)
    if parts.scheme == "https" and parts.hostname:
        return
    if parts.scheme == "http" and (parts.hostname or "").lower() in LOOPBACK_NAMES:
        return
    raise OidcError(f"{url!r} is not an https URL")


class UrllibHttp:
    """The real transport: `urllib`, TLS verified against the system store (or the file that
    `SSL_CERT_FILE` names: the minikube CA), no redirect, a bounded body."""

    def __init__(self, timeout: float = HTTP_TIMEOUT_S) -> None:
        self.timeout = timeout
        self._opener = urllib.request.build_opener(_NoRedirect)

    def _send(self, request: urllib.request.Request) -> dict[str, Any]:
        _checked_url(request.full_url)
        try:
            with self._opener.open(request, timeout=self.timeout) as answer:
                raw = answer.read(MAX_BODY + 1)
        except urllib.error.HTTPError as exc:
            # The body may echo the request; keep it out of anything user-facing.
            raise OidcError(f"{request.method} {request.full_url} answered {exc.code}") from exc
        except (urllib.error.URLError, OSError, ValueError) as exc:
            raise OidcError(f"{request.method} {request.full_url} failed: {exc}") from exc
        if len(raw) > MAX_BODY:
            raise OidcError(f"{request.full_url} answered more than {MAX_BODY} bytes")
        try:
            body = json.loads(raw)
        except ValueError as exc:
            raise OidcError(f"{request.full_url} did not return JSON") from exc
        if not isinstance(body, dict):
            raise OidcError(f"{request.full_url} did not return a JSON object")
        return body

    def get_json(self, url: str, headers: Mapping[str, str] | None = None) -> dict[str, Any]:
        request = urllib.request.Request(url, headers=dict(headers or {}), method="GET")  # noqa: S310
        return self._send(request)

    def post_form(
        self, url: str, data: Mapping[str, str], basic: tuple[str, str] | None = None
    ) -> dict[str, Any]:
        headers = {
            "Accept": "application/json",
            "Content-Type": "application/x-www-form-urlencoded",
        }
        if basic is not None:  # RFC 6749 §2.3.1: the id and secret are form-urlencoded first
            pair = f"{quote(basic[0], safe='')}:{quote(basic[1], safe='')}".encode()
            headers["Authorization"] = "Basic " + base64.b64encode(pair).decode("ascii")
        request = urllib.request.Request(  # noqa: S310
            url, data=urlencode(data).encode(), headers=headers, method="POST"
        )
        return self._send(request)


# ---------------------------------------------------------------------------
# Small pure helpers
# ---------------------------------------------------------------------------


def new_pkce_pair() -> tuple[str, str]:
    """`(code_verifier, code_challenge)` for PKCE `S256` (RFC 7636 §4.2)."""
    verifier = secrets.token_urlsafe(64)  # 86 characters, inside the 43..128 range
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return verifier, base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def safe_return_path(candidate: str | None) -> str:
    """Constrain a post-login destination to a same-origin path (no open redirect).

    Accepts `/path?query#fragment` only. Rejects anything a browser could read as another
    origin: `//host`, `/\\host` (browsers treat `\\` as `/`), a scheme, control characters or
    whitespace."""
    if not candidate or len(candidate) > 2048:
        return DEFAULT_RETURN_PATH
    if not candidate.startswith("/") or candidate.startswith("//"):
        return DEFAULT_RETURN_PATH
    if "\\" in candidate or any(ord(c) < 0x21 or ord(c) == 0x7F for c in candidate):
        return DEFAULT_RETURN_PATH
    parts = urlsplit(candidate)
    if parts.scheme or parts.netloc:
        return DEFAULT_RETURN_PATH
    return candidate


def constant_time_equals(a: object, b: object) -> bool:
    if not isinstance(a, str) or not isinstance(b, str):
        return False
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


def _unverified_header(token: str) -> dict[str, Any]:
    """The JOSE header of a compact JWS, decoded but not trusted."""
    try:
        segment = token.split(".", 1)[0]
        padded = segment + "=" * (-len(segment) % 4)
        header = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")))
    except Exception as exc:
        raise OidcError(f"id_token header is not decodable: {exc}") from exc
    if not isinstance(header, dict):
        raise OidcError("id_token header is not a JSON object")
    return header


def build_authorization_url(
    provider: Provider,
    metadata: Mapping[str, Any],
    *,
    state: str,
    nonce: str,
    code_challenge: str,
) -> str:
    """The URL the browser is sent to: authorization code flow with PKCE `S256`."""
    params = {
        "response_type": "code",
        "client_id": provider.client_id,
        "redirect_uri": provider.redirect_uri,
        "scope": " ".join(provider.scopes),
        "state": state,
        "nonce": nonce,
        "code_challenge": code_challenge,
        "code_challenge_method": "S256",
    }
    endpoint = str(metadata["authorization_endpoint"])
    separator = "&" if "?" in endpoint else "?"
    return f"{endpoint}{separator}{urlencode(params)}"


# ---------------------------------------------------------------------------
# The relying party
# ---------------------------------------------------------------------------


@dataclass
class _Cached:
    value: Any
    fetched_at: float
    kids: frozenset[str] = frozenset()


class Oidc:
    """The caches and the transport of every provider; one per app (`app.state.oidc`)."""

    def __init__(
        self,
        providers: Mapping[str, Provider],
        http: Http | None = None,
        *,
        clock: Callable[[], float] = time.time,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        self.providers = dict(providers)
        self.http: Http = http or UrllibHttp()
        self.clock = clock
        self.monotonic = monotonic
        self._metadata: dict[str, _Cached] = {}
        self._keys: dict[str, _Cached] = {}
        self._lock = threading.Lock()

    def provider(self, provider_id: str) -> Provider | None:
        return self.providers.get(provider_id)

    def clear(self) -> None:
        with self._lock:
            self._metadata.clear()
            self._keys.clear()

    def metadata(self, provider: Provider) -> dict[str, Any]:
        """The discovery document, cached for `METADATA_TTL_S`."""
        url = provider.resolved_discovery_url
        now = self.monotonic()
        with self._lock:
            cached = self._metadata.get(url)
            if cached is not None and now - cached.fetched_at < METADATA_TTL_S:
                return dict(cached.value)
        document = self.http.get_json(url)
        missing = [k for k in REQUIRED_METADATA if not document.get(k)]
        if missing:
            raise OidcError(f"discovery document {url} lacks {', '.join(missing)}")
        # OIDC Discovery 1.0 §4.3: the issuer of the document must be the one the configuration
        # was read for, or tokens could be accepted from another one.
        if str(document["issuer"]).rstrip("/") != provider.issuer.rstrip("/"):
            raise OidcError(
                f"discovery document issuer {document['issuer']!r} does not match the "
                f"configured issuer {provider.issuer!r}"
            )
        with self._lock:
            self._metadata[url] = _Cached(document, now)
        return dict(document)

    def _fetch_keys(self, jwks_uri: str) -> _Cached:
        body = self.http.get_json(jwks_uri)
        keys = body.get("keys")
        if not isinstance(keys, list):
            raise OidcError(f"JWKS at {jwks_uri} has no 'keys' list")
        # Only keys meant for signatures; encryption keys and unknown key types are dropped
        # rather than failing the whole set. No `oct` key: a symmetric key is never a provider's.
        usable = [
            k
            for k in keys
            if isinstance(k, dict)
            and k.get("use", "sig") == "sig"
            and k.get("kty") in ("RSA", "EC", "OKP")
        ]
        try:
            key_set = KeySet.import_key_set({"keys": usable})
        except (JoseError, ValueError, TypeError) as exc:
            raise OidcError(f"JWKS at {jwks_uri} could not be imported: {exc}") from exc
        kids = frozenset(k["kid"] for k in usable if isinstance(k.get("kid"), str))
        return _Cached(key_set, self.monotonic(), kids)

    def keys(self, jwks_uri: str, kid: str | None) -> KeySet:
        """Keys able to verify a token with `kid`, fetched again once if it is unknown."""
        with self._lock:  # one fetch at a time: a burst of tokens is one request
            now = self.monotonic()
            entry = self._keys.get(jwks_uri)
            fresh = entry is not None and now - entry.fetched_at < JWKS_TTL_S
            if entry is not None and fresh and (kid is None or kid in entry.kids):
                return entry.value  # type: ignore[no-any-return]
            # An unknown kid on a recent set: fetch again only past the floor, so a token
            # naming a bogus kid cannot hammer the provider.
            if entry is not None and fresh and now - entry.fetched_at < JWKS_MIN_REFRESH_S:
                raise OidcError(f"id_token key id {kid!r} is not in the provider's key set")
            entry = self._fetch_keys(jwks_uri)
            self._keys[jwks_uri] = entry
            if kid is not None and kid not in entry.kids:
                raise OidcError(f"id_token key id {kid!r} is not in the provider's key set")
            return entry.value  # type: ignore[no-any-return]

    def exchange_code(
        self, provider: Provider, metadata: Mapping[str, Any], *, code: str, code_verifier: str
    ) -> dict[str, Any]:
        """Redeem the authorization code; the token response, with an `id_token`."""
        data = {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": provider.redirect_uri,
            "code_verifier": code_verifier,
        }
        basic: tuple[str, str] | None = None
        method = provider.token_endpoint_auth_method
        if method == "client_secret_basic":
            basic = (provider.client_id, provider.client_secret or "")
        elif method == "client_secret_post":
            data["client_id"] = provider.client_id
            data["client_secret"] = provider.client_secret or ""
        else:  # "none": a public client, PKCE is its only proof
            data["client_id"] = provider.client_id
        body = self.http.post_form(str(metadata["token_endpoint"]), data, basic)
        if not isinstance(body.get("id_token"), str):
            raise OidcError("token response carries no id_token")
        return body

    def verify_id_token(
        self, provider: Provider, metadata: Mapping[str, Any], id_token: str, *, nonce: str
    ) -> dict[str, Any]:
        """Verify an `id_token` and return its claims.

        Checked: signature (the provider's key set, asymmetric algorithms only), `iss` equal to
        the discovery issuer, `aud` containing the client id (and `azp` equal to it with several
        audiences), `exp` in the future, `iat` present and not in the future, `sub` present,
        `nonce` equal to the one stored for this login; `CLOCK_SKEW_S` of leeway on the times."""
        header = _unverified_header(id_token)
        alg = header.get("alg")
        if alg not in ALLOWED_ID_TOKEN_ALGS:
            raise OidcError(f"id_token alg {alg!r} is not accepted")
        kid = header.get("kid")
        if kid is not None and not isinstance(kid, str):
            raise OidcError("id_token kid is not a string")
        key_set = self.keys(str(metadata["jwks_uri"]), kid)
        key: Any = key_set
        if kid is None:
            # A provider with a single signing key may omit `kid`; with several, the token must
            # say which one signed it.
            if len(key_set.keys) != 1:
                raise OidcError("id_token has no kid and the provider publishes several keys")
            key = key_set.keys[0]
        try:
            token = jwt.decode(id_token, key, algorithms=list(ALLOWED_ID_TOKEN_ALGS))
        except JoseError as exc:
            raise OidcError(f"id_token signature is not valid: {exc}") from exc
        except (ValueError, TypeError) as exc:
            raise OidcError(f"id_token is malformed: {exc}") from exc

        claims: dict[str, Any] = dict(token.claims)
        now = int(self.clock())
        registry = JWTClaimsRegistry(
            now=now,
            leeway=CLOCK_SKEW_S,
            iss={"essential": True, "values": [str(metadata["issuer"])]},
            aud={"essential": True, "value": provider.client_id},
            sub={"essential": True},
            exp={"essential": True},
            iat={"essential": True},
        )
        try:
            registry.validate(claims)
        except JoseError as exc:
            raise OidcError(f"id_token claims rejected: {exc}") from exc
        iat = claims.get("iat")  # belt and braces: an iat in the future
        if not isinstance(iat, (int, float)) or iat > now + CLOCK_SKEW_S:
            raise OidcError("id_token iat is in the future")
        aud = claims.get("aud")
        if isinstance(aud, list) and len(aud) > 1:
            # OIDC Core §3.1.3.7: with several audiences the token must say which one it was
            # issued to.
            if not constant_time_equals(claims.get("azp"), provider.client_id):
                raise OidcError("id_token has several audiences and azp is not this client")
        elif "azp" in claims and not constant_time_equals(claims.get("azp"), provider.client_id):
            raise OidcError("id_token azp is not this client")
        if not constant_time_equals(claims.get("nonce"), nonce):
            raise OidcError("id_token nonce does not match this login")
        return claims

    def fetch_userinfo(
        self, metadata: Mapping[str, Any], access_token: str, *, expected_sub: str
    ) -> dict[str, Any]:
        """Claims of the userinfo endpoint; `{}` when the provider has none. Used only when its
        `sub` is the `id_token`'s (OIDC Core §5.3.2), so a mixed-up response cannot attach
        another user's claims."""
        endpoint = metadata.get("userinfo_endpoint")
        if not endpoint or not access_token:
            return {}
        try:
            info = self.http.get_json(str(endpoint), {"Authorization": f"Bearer {access_token}"})
        except OidcError:  # userinfo only adds claims: the id_token alone is a valid login
            return {}
        return info if constant_time_equals(info.get("sub"), expected_sub) else {}

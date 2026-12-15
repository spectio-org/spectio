"""OIDC sign-in in central mode (P4 plan §2; T5 Lot 2), against a fake provider.

The provider is a local RSA key set and two dictionaries behind the `Http` protocol of
`auth.oidc`: no network. Each forged token below is made to be refused for exactly one reason,
and each refusal is checked to leave no ticket and no session behind. Who may sign in
(invite-only, a verified email), the replay of a `state`, the browser binding of the callback
and the open-redirect `next` are tested through the real routes; the bootstrap link and the
single-mode guard through the real exchange.
"""

import base64
import hashlib
import hmac
import json
import time
from collections.abc import Callable, Mapping
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from urllib.parse import parse_qs, quote, urlsplit

import pytest
from fastapi.testclient import TestClient
from joserfc import jwt
from joserfc.jwk import RSAKey
from sqlalchemy import insert, select, update

from spectio.config import Settings
from spectio_server import authz
from spectio_server.app import create_app
from spectio_server.auth import host
from spectio_server.auth.central import Central, CentralConfigError
from spectio_server.auth.oidc import (
    JWKS_MIN_REFRESH_S,
    Oidc,
    OidcError,
    Provider,
    safe_return_path,
)
from spectio_server.store.schema import (
    audit_log,
    identities,
    oidc_logins,
    principals,
    sessions,
    users,
)
from spectio_server.store.writer import Writer

from ..api.conftest import ENGINE_VERSIONS, QuietEngine

ISSUER = "https://dex.spectio.test"
CLIENT = "spectio"
HOST = "spectio.test"
BASE = f"http://{HOST}"
LOGIN = "/api/v1/auth/oidc/dex/login"
CALLBACK = "/api/v1/auth/oidc/dex/callback"
EXCHANGE = "/api/v1/auth/magic-links:exchange"
LINKS = "/api/v1/auth/links"
DISCOVERY = f"{ISSUER}/.well-known/openid-configuration"
JWKS = f"{ISSUER}/keys"
ALICE = "alice@spectio.test"


def b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


class FakeProvider:
    """A provider with one signing key: discovery, key set and token endpoint, all local."""

    def __init__(self, kid: str = "k1") -> None:
        self.key = RSAKey.generate_key(2048, parameters={"kid": kid, "use": "sig"})
        self.kid = kid
        self.issuer = ISSUER
        self.keys = [self.key]
        self.id_token = ""
        self.token_form: dict[str, str] = {}
        self.basic: tuple[str, str] | None = None
        self.gets: list[str] = []

    def get_json(self, url: str, headers: Mapping[str, str] | None = None) -> dict[str, Any]:
        self.gets.append(url)
        if url == DISCOVERY:
            return {
                "issuer": self.issuer,
                "authorization_endpoint": f"{ISSUER}/auth",
                "token_endpoint": f"{ISSUER}/token",
                "jwks_uri": JWKS,
            }
        if url == JWKS:
            return {"keys": [k.as_dict(private=False) for k in self.keys]}
        raise OidcError(f"unexpected GET {url}")

    def post_form(
        self, url: str, data: Mapping[str, str], basic: tuple[str, str] | None = None
    ) -> dict[str, Any]:
        assert url == f"{ISSUER}/token"
        self.token_form, self.basic = dict(data), basic
        return {"id_token": self.id_token, "access_token": "opaque", "token_type": "Bearer"}

    def claims(self, nonce: str, **over: Any) -> dict[str, Any]:
        now = int(time.time())
        found = {
            "iss": ISSUER,
            "sub": "sub-alice",
            "aud": CLIENT,
            "exp": now + 600,
            "iat": now,
            "nonce": nonce,
            "email": ALICE,
            "email_verified": True,
            "name": "Alice",
        }
        found.update(over)
        return {k: v for k, v in found.items() if v is not None}

    def sign(self, claims: dict[str, Any], *, key: RSAKey | None = None, **header: Any) -> str:
        head = {"alg": "RS256", "kid": self.kid, **header}
        return jwt.encode(head, claims, key or self.key)

    def forge(self, header: dict[str, Any], claims: dict[str, Any], mac_key: bytes = b"") -> str:
        """A token signed by hand: `alg: none` (no signature) or an HMAC with `mac_key`."""
        signing = f"{b64(json.dumps(header).encode())}.{b64(json.dumps(claims).encode())}"
        if header["alg"] == "none":
            return f"{signing}."
        sig = hmac.new(mac_key, signing.encode(), hashlib.sha256).digest()
        return f"{signing}.{b64(sig)}"


class Browser:
    """One browser: `start` follows the login redirect to the provider, `finish` is the provider
    sending it back, as a cross-site navigation."""

    def __init__(self, central: SimpleNamespace) -> None:
        self.central = central
        self.client = TestClient(central.app, base_url=BASE)
        self.params: dict[str, str] = {}

    def start(self, next: str | None = None) -> None:
        url = LOGIN if next is None else f"{LOGIN}?next={quote(next, safe='')}"
        answer = self.client.get(url, follow_redirects=False)
        assert answer.status_code == 302, answer.text
        target = urlsplit(answer.headers["location"])
        assert f"{target.scheme}://{target.netloc}{target.path}" == f"{ISSUER}/auth"
        self.params = {k: v[0] for k, v in parse_qs(target.query).items()}

    def finish(
        self, token: str | Callable[[str], str], *, state: str | None = None, **query: str
    ) -> Any:
        provider = self.central.provider
        provider.id_token = token(self.params["nonce"]) if callable(token) else token
        query = {"code": "code-1", "state": state or self.params["state"], **query}
        qs = "&".join(f"{k}={quote(v, safe='')}" for k, v in query.items())
        return self.client.get(
            f"{CALLBACK}?{qs}", headers={"Sec-Fetch-Site": "cross-site"}, follow_redirects=False
        )

    def signed_in(self, answer: Any) -> str:
        """The fragment ticket of an accepted callback, exchanged for the session cookie."""
        assert answer.status_code == 303, answer.text
        location = urlsplit(answer.headers["location"])
        assert location.path == "/auth/link" and not location.query, location
        ticket = location.fragment.split("&")[0]
        done = self.client.post(EXCHANGE, json={"ticket": ticket}, headers={"Origin": BASE})
        assert done.status_code == 204, done.text
        return str(location.fragment)


@pytest.fixture
def central(settings: Settings, writer: Writer, monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    """Central mode with one provider `dex`, the fake one; alice is invited, the bootstrap admin
    (no email) exists, Thomas's email is in `SPECTIO_ADMIN_EMAILS`."""
    providers = [{"id": "dex", "issuer": ISSUER, "client_id": CLIENT, "label": "Dex"}]
    for name, value in {
        "SPECTIO_AUTH_MODE": "central",
        "SPECTIO_ALLOWED_HOSTS": HOST,
        "SPECTIO_PUBLIC_URL": f"https://{HOST}",
        "SPECTIO_TRUSTED_PROXIES": "10.0.0.0/8",
        "SPECTIO_ADMIN_EMAILS": "thomas@spectio.test",
        "SPECTIO_OIDC_PROVIDERS": json.dumps(providers),
        "SPECTIO_OIDC_DEX_CLIENT_SECRET": "s3cret",
    }.items():
        monkeypatch.setenv(name, value)
    app = create_app(settings, writer, web_dir=Path("/nonexistent/web/dist"))
    app.state.engine_versions = lambda: dict(ENGINE_VERSIONS)
    app.state.target_engine = QuietEngine()
    provider = FakeProvider()
    app.state.oidc.http = provider
    ns = SimpleNamespace(app=app, writer=writer, provider=provider, ids={})
    invite(ns, "alice", ALICE)
    return ns


def good(central: SimpleNamespace, **over: Any) -> Callable[[str], str]:
    """A token that is right in every way, for the nonce it is asked for; `over` changes claims."""
    return lambda nonce: central.provider.sign(central.provider.claims(nonce, **over))


def invite(central: SimpleNamespace, name: str, email: str, role: str = "user") -> str:
    """What an admin does: a user row with an email, no identity yet."""
    pid = f"usr_{name}"
    now = datetime.now(UTC)

    def write(conn: Any) -> None:
        conn.execute(
            insert(principals).values(
                id=pid, kind="user", display_name=name, created_at=now, created_by=pid
            )
        )
        conn.execute(
            insert(users).values(principal_id=pid, email=email, instance_role=role, created_at=now)
        )

    central.writer.submit(write).result()
    central.ids[name] = pid
    return pid


def rows(central: SimpleNamespace, table: Any, *where: Any) -> list[Any]:
    with central.writer.engine.connect() as conn:
        return list(conn.execute(select(table).where(*where)))


def audited(central: SimpleNamespace, action: str) -> list[Any]:
    return rows(central, audit_log, audit_log.c.action == action)


def refused(answer: Any, code: str = "sso_failed") -> None:
    assert answer.status_code == 303, answer.text
    assert answer.headers["location"] == f"/auth/link?error={code}"


def no_session(browser: Browser) -> None:
    """A refused login leaves nothing: no ticket to exchange, and no cookie."""
    assert not browser.central.app.state.tickets._expiry
    assert browser.client.get("/api/v1/runs").status_code == 401


# --- the accepted login ---------------------------------------------------------------------


def test_an_invited_user_signs_in_through_the_fragment_ticket(central: SimpleNamespace) -> None:
    browser = Browser(central)
    browser.start(next="/runs/run_1?tab=log")
    assert browser.params["code_challenge_method"] == "S256"
    assert browser.params["client_id"] == CLIENT
    assert browser.params["redirect_uri"] == f"https://{HOST}{CALLBACK}"  # configured, not the Host
    assert central.app.state.oidc.provider("dex") is not None
    fragment = browser.signed_in(browser.finish(good(central)))
    assert fragment.endswith("&next=%2Fruns%2Frun_1%3Ftab%3Dlog")
    # the code was redeemed with the verifier whose S256 is the challenge, and the secret
    form = central.provider.token_form
    assert form["code"] == "code-1"
    digest = hashlib.sha256(form["code_verifier"].encode()).digest()
    assert b64(digest) == browser.params["code_challenge"]
    assert central.provider.basic == (CLIENT, "s3cret")
    # the session is alice's, bound by (issuer, subject) from now on
    assert browser.client.get("/api/v1/runs").status_code == 200
    bound = rows(central, identities)
    assert [(r.principal_id, r.issuer, r.subject) for r in bound] == [
        (central.ids["alice"], ISSUER, "sub-alice")
    ]
    assert len(audited(central, "auth.oidc_sign_in")) == 1
    assert len(audited(central, "auth.sign_in")) == 1


def test_a_returning_identity_needs_no_email_but_a_disabled_user_is_refused(
    central: SimpleNamespace,
) -> None:
    first = Browser(central)
    first.start()
    first.signed_in(first.finish(good(central)))
    again = Browser(central)  # the provider now sends no email at all: the identity is known
    again.start()
    token = good(central, email=None, email_verified=None)
    again.signed_in(again.finish(token))

    def disable(conn: Any) -> None:
        conn.execute(
            update(users)
            .where(users.c.principal_id == central.ids["alice"])
            .values(disabled_at=datetime.now(UTC))
        )

    central.writer.submit(disable).result()
    last = Browser(central)
    last.start()
    refused(last.finish(token), "account_disabled")
    no_session(last)


# --- who may sign in ------------------------------------------------------------------------


def test_an_uninvited_email_is_refused_and_creates_nothing(central: SimpleNamespace) -> None:
    browser = Browser(central)
    browser.start()
    answer = browser.finish(good(central, sub="sub-mallory", email="mallory@spectio.test"))
    refused(answer, "registration_disabled")
    no_session(browser)
    assert rows(central, identities) == []
    assert rows(central, users, users.c.email == "mallory@spectio.test") == []
    (row,) = audited(central, "auth.oidc_refused")
    assert row.diff["code"] == "registration_disabled" and row.principal_id is None


@pytest.mark.parametrize("verified", [False, "true", 1, None])
def test_an_unverified_email_is_not_matched(central: SimpleNamespace, verified: Any) -> None:
    """Only a boolean `true` counts: the address of an invited user is the whole proof, so a
    provider that does not vouch for it cannot be used to claim the row."""
    browser = Browser(central)
    browser.start()
    token = good(central, email_verified=verified)
    refused(browser.finish(token), "email_unverified")
    no_session(browser)
    assert rows(central, identities) == []


def test_an_invited_user_with_another_subject_is_not_matched_by_email(
    central: SimpleNamespace,
) -> None:
    first = Browser(central)
    first.start()
    first.signed_in(first.finish(good(central)))
    other = Browser(central)  # same email, another person at the provider
    other.start()
    token = good(central, sub="sub-evil")
    refused(other.finish(token), "identity_mismatch")
    no_session(other)


def test_the_admin_email_takes_over_the_bootstrap_admin(central: SimpleNamespace) -> None:
    (boot,) = rows(central, users, users.c.email.is_(None))
    assert boot.instance_role == "admin"
    thomas = Browser(central)
    thomas.start()
    claims = good(central, sub="sub-thomas", email="Thomas@Spectio.test", name="Thomas")
    thomas.signed_in(thomas.finish(claims))
    (taken,) = rows(central, users, users.c.principal_id == boot.principal_id)
    assert taken.email == "thomas@spectio.test" and taken.instance_role == "admin"
    assert [r.principal_id for r in rows(central, identities)] == [boot.principal_id]


# --- the id_token ---------------------------------------------------------------------------


def _wrong_nonce(p: FakeProvider) -> Callable[[str], str]:
    return lambda n: p.sign(p.claims("another-nonce"))


def _wrong_aud(p: FakeProvider) -> Callable[[str], str]:
    return lambda n: p.sign(p.claims(n, aud="another-client"))


def _aud_list_without_azp(p: FakeProvider) -> Callable[[str], str]:
    return lambda n: p.sign(p.claims(n, aud=[CLIENT, "another-client"]))


def _wrong_iss(p: FakeProvider) -> Callable[[str], str]:
    return lambda n: p.sign(p.claims(n, iss="https://evil.test"))


def _expired(p: FakeProvider) -> Callable[[str], str]:
    old = int(time.time()) - 3600
    return lambda n: p.sign(p.claims(n, exp=old + 60, iat=old))


def _future_iat(p: FakeProvider) -> Callable[[str], str]:
    return lambda n: p.sign(p.claims(n, iat=int(time.time()) + 3600))


def _alg_none(p: FakeProvider) -> Callable[[str], str]:
    return lambda n: p.forge({"alg": "none", "kid": p.kid}, p.claims(n))


def _alg_none_no_kid(p: FakeProvider) -> Callable[[str], str]:
    return lambda n: p.forge({"alg": "none"}, p.claims(n))


def _hs256_with_the_public_key(p: FakeProvider) -> Callable[[str], str]:
    """The classic confusion: an HMAC whose secret is the provider's published key."""
    public = p.key.as_pem(private=False)
    return lambda n: p.forge({"alg": "HS256", "kid": p.kid}, p.claims(n), public)


def _signed_by_another_key(p: FakeProvider) -> Callable[[str], str]:
    other = RSAKey.generate_key(2048, parameters={"kid": p.kid})
    return lambda n: p.sign(p.claims(n), key=other)


def _unknown_kid(p: FakeProvider) -> Callable[[str], str]:
    return lambda n: p.sign(p.claims(n), kid="unknown")


def _no_sub(p: FakeProvider) -> Callable[[str], str]:
    return lambda n: p.sign(p.claims(n, sub=None))


def _garbage(p: FakeProvider) -> Callable[[str], str]:
    return lambda n: "not.a.jwt"


FORGERIES = [
    _wrong_nonce,
    _wrong_aud,
    _aud_list_without_azp,
    _wrong_iss,
    _expired,
    _future_iat,
    _alg_none,
    _alg_none_no_kid,
    _hs256_with_the_public_key,
    _signed_by_another_key,
    _unknown_kid,
    _no_sub,
    _garbage,
]


@pytest.mark.parametrize("forge", FORGERIES, ids=lambda f: f.__name__.strip("_"))
def test_a_bad_id_token_signs_nobody_in(central: SimpleNamespace, forge: Any) -> None:
    browser = Browser(central)
    browser.start()
    refused(browser.finish(forge(central.provider)))
    no_session(browser)
    assert rows(central, identities) == []
    assert len(audited(central, "auth.oidc_refused")) == 1


def test_the_algorithm_list_has_no_symmetric_one_and_no_none() -> None:
    from spectio_server.auth.oidc import ALLOWED_ID_TOKEN_ALGS

    assert not [a for a in ALLOWED_ID_TOKEN_ALGS if a.startswith("HS") or a.lower() == "none"]


def test_discovery_must_name_the_configured_issuer(central: SimpleNamespace) -> None:
    central.provider.issuer = "https://evil.test"
    browser = Browser(central)
    answer = browser.client.get(LOGIN, follow_redirects=False)
    refused(answer, "sso_unavailable")


# --- state, browser binding, replay ---------------------------------------------------------


def test_a_replayed_state_is_refused(central: SimpleNamespace) -> None:
    browser = Browser(central)
    browser.start()
    token = good(central)
    browser.signed_in(browser.finish(token))
    assert rows(central, oidc_logins) == []  # deleted when read
    replay = Browser(central)  # the attacker has the URL (and even the cookie jar)
    replay.client.cookies.update(browser.client.cookies)
    replay.params = browser.params
    refused(replay.finish(token))


def test_an_error_callback_burns_the_state_too(central: SimpleNamespace) -> None:
    browser = Browser(central)
    browser.start()
    answer = browser.client.get(
        f"{CALLBACK}?error=access_denied&state={browser.params['state']}", follow_redirects=False
    )
    refused(answer, "sso_cancelled")
    refused(browser.finish(good(central)))
    no_session(browser)


def test_an_unknown_or_missing_state_is_refused(central: SimpleNamespace) -> None:
    browser = Browser(central)
    browser.start()
    token = good(central)
    refused(browser.finish(token, state="forged"))
    refused(browser.client.get(f"{CALLBACK}?code=c", follow_redirects=False))
    no_session(browser)


def test_a_callback_from_another_browser_is_refused(central: SimpleNamespace) -> None:
    """Login CSRF: the attacker starts a login, and gets a victim to open the callback URL. The
    victim's browser does not hold the cookie that the attacker's does."""
    attacker = Browser(central)
    attacker.start()
    victim = Browser(central)
    victim.params = attacker.params
    refused(victim.finish(good(central)))
    no_session(victim)


def test_a_login_older_than_ten_minutes_is_refused_and_swept(central: SimpleNamespace) -> None:
    browser = Browser(central)
    browser.start()
    old = datetime.now(UTC) - timedelta(minutes=11)
    central.writer.submit(lambda c: c.execute(update(oidc_logins).values(created_at=old))).result()
    refused(browser.finish(good(central)))
    central.writer.submit(
        lambda c: c.execute(
            insert(oidc_logins).values(
                id="stale",
                provider="dex",
                nonce="n",
                code_verifier="v",
                return_to="/",
                browser="b",
                created_at=old,
            )
        )
    ).result()
    Browser(central).start()  # a new login sweeps the old one
    assert [r.id for r in rows(central, oidc_logins)] != ["stale"]
    assert "stale" not in [r.id for r in rows(central, oidc_logins)]


def test_an_unknown_provider_is_unavailable(central: SimpleNamespace) -> None:
    client = TestClient(central.app, base_url=BASE)
    for path in ("/api/v1/auth/oidc/nope/login", "/api/v1/auth/oidc/nope/callback?state=x"):
        refused(client.get(path, follow_redirects=False), "sso_unavailable")


# --- the return path ------------------------------------------------------------------------


@pytest.mark.parametrize(
    "evil",
    [
        "//evil.test/x",
        "https://evil.test/x",
        "/\\evil.test",
        "/\\/evil.test",
        "javascript:alert(1)",
        "/ok\nhttps://evil.test",
        "/%0d%0aSet-Cookie:x=1",
        "http:evil.test",
        "",
        "/" + "a" * 3000,
    ],
)
def test_next_is_never_an_open_redirect(central: SimpleNamespace, evil: str) -> None:
    assert safe_return_path(evil) in ("/", "/%0d%0aSet-Cookie:x=1")  # the second is a plain path
    browser = Browser(central)
    browser.start(next=evil)
    fragment = browser.signed_in(browser.finish(good(central)))
    landing = fragment.split("&next=", 1)[1]
    assert landing in ("%2F", "%2F%250d%250aSet-Cookie%3Ax%3D1")
    assert "evil" not in landing


@pytest.mark.parametrize("good", ["/", "/runs/run_1?tab=log#top", "/a/b"])
def test_a_same_origin_path_is_kept(good: str) -> None:
    assert safe_return_path(good) == good


# --- the bootstrap link ---------------------------------------------------------------------


def key(central: SimpleNamespace) -> dict[str, str]:
    return {"Authorization": f"Bearer {central.app.state.server_key.value}", "Origin": BASE}


def test_the_bootstrap_link_signs_in_the_first_admin_only(central: SimpleNamespace) -> None:
    invite(central, "dave", "dave@spectio.test", role="admin")  # a second admin, created later
    client = TestClient(central.app, base_url=BASE)
    assert client.post(LINKS, headers={"Origin": BASE}).status_code == 401  # no server key
    answer = client.post(LINKS, headers=key(central))
    assert answer.status_code == 200, answer.text
    url = urlsplit(answer.json()["url"])
    assert (url.scheme, url.netloc, url.path) == ("https", HOST, "/auth/link")
    done = client.post(EXCHANGE, json={"ticket": url.fragment}, headers={"Origin": BASE})
    assert done.status_code == 204
    (boot,) = rows(central, users, users.c.email.is_(None))
    session = rows(central, sessions)
    assert [s.principal_id for s in session] == [boot.principal_id]  # not dave, whoever asked
    assert client.get("/api/v1/runs").status_code == 200
    assert (
        client.post(EXCHANGE, json={"ticket": url.fragment}, headers={"Origin": BASE}).status_code
        == 401
    )
    assert len(audited(central, "auth.bootstrap_link")) == 1


def test_a_bootstrap_ticket_is_refused_for_a_user_who_is_not_an_admin(
    central: SimpleNamespace,
) -> None:
    ticket = central.app.state.tickets.mint(central.ids["alice"], "bootstrap")
    client = TestClient(central.app, base_url=BASE)
    answer = client.post(EXCHANGE, json={"ticket": ticket}, headers={"Origin": BASE})
    assert answer.status_code == 401
    unbound = central.app.state.tickets.mint()  # a plain ticket binds no one: central refuses it
    assert (
        client.post(EXCHANGE, json={"ticket": unbound}, headers={"Origin": BASE}).status_code == 401
    )
    assert client.get("/api/v1/runs").status_code == 401


def test_the_bootstrap_link_is_switched_off_at_the_mint_and_at_the_exchange(
    central: SimpleNamespace,
) -> None:
    client = TestClient(central.app, base_url=BASE)
    (boot,) = rows(central, users, users.c.email.is_(None))
    minted = central.app.state.tickets.mint(boot.principal_id, "bootstrap")
    central.app.state.central = Central(
        allowed_hosts=central.app.state.central.allowed_hosts, bootstrap_link=False
    )
    assert client.post(LINKS, headers=key(central)).status_code == 403
    answer = client.post(EXCHANGE, json={"ticket": minted}, headers={"Origin": BASE})
    assert answer.status_code == 401  # a ticket minted before the switch is dead too


def test_the_sign_out_is_audited(central: SimpleNamespace) -> None:
    browser = Browser(central)
    browser.start()
    browser.signed_in(browser.finish(good(central)))
    out = browser.client.post("/api/v1/auth/session:sign-out", headers={"Origin": BASE})
    assert out.status_code == 204
    assert [r.principal_id for r in audited(central, "auth.sign_out")] == [central.ids["alice"]]
    assert browser.client.get("/api/v1/runs").status_code == 401


# --- central-mode hardening -----------------------------------------------------------------


def test_only_the_configured_hosts_are_answered(central: SimpleNamespace) -> None:
    bad = TestClient(central.app, base_url="http://evil.test")
    assert bad.get("/api/v1/auth/config").status_code == 400
    loopback = TestClient(central.app, base_url="http://127.0.0.1")  # replaced, not added to
    assert loopback.get("/api/v1/auth/config").status_code == 400
    good = TestClient(central.app, base_url=f"http://{HOST}:8443")  # any port
    assert good.get("/api/v1/auth/config").status_code == 200


def test_the_config_lists_the_methods_and_no_secret(central: SimpleNamespace) -> None:
    answer = TestClient(central.app, base_url=BASE).get("/api/v1/auth/config")
    assert answer.json() == {
        "mode": "central",
        "methods": ["oidc", "token_link"],
        "providers": [{"id": "dex", "label": "Dex"}],
    }
    assert "s3cret" not in answer.text and answer.headers["cache-control"] == "no-store"


def test_the_callback_is_the_only_route_that_may_arrive_cross_site(
    central: SimpleNamespace,
) -> None:
    client = TestClient(central.app, base_url=BASE)
    cross = {"Sec-Fetch-Site": "cross-site"}
    assert client.get("/api/v1/auth/config", headers=cross).status_code == 403
    assert client.get(LOGIN, headers=cross, follow_redirects=False).status_code == 403
    assert client.get(CALLBACK, headers=cross, follow_redirects=False).status_code == 303


def test_the_scheme_is_https_only_from_the_ingress(central: SimpleNamespace) -> None:
    app = central.app

    def request(peer: str | None, proto: str | None) -> Any:
        headers = {} if proto is None else {"x-forwarded-proto": proto}
        client = None if peer is None else SimpleNamespace(host=peer)
        return SimpleNamespace(app=SimpleNamespace(state=app.state), client=client, headers=headers)

    assert host.scheme(request("10.1.2.3", "https")) == "https"
    assert host.scheme(request("10.1.2.3", "https, http")) == "https"
    assert host.scheme(request("10.1.2.3", "http")) == "http"
    assert host.scheme(request("192.168.1.9", "https")) == "http"  # not the ingress: ignored
    assert host.scheme(request("testclient", "https")) == "http"
    assert host.scheme(request(None, "https")) == "http"
    assert host.scheme(request("10.1.2.3", None)) == "http"


def test_the_origin_and_the_cookie_follow_the_public_https_origin(
    central: SimpleNamespace,
) -> None:
    """Behind a trusted ingress the Origin is `https://<Host>`; the session cookie is `Secure`."""
    app = central.app
    app.state.central = Central(
        allowed_hosts=frozenset({HOST}), trusted_proxies=app.state.central.trusted_proxies
    )
    client = TestClient(app, base_url=BASE, client=("10.1.2.3", 5000))
    forwarded = {"X-Forwarded-Proto": "https"}
    ticket = app.state.tickets.mint(central.ids["alice"], "oidc")
    wrong = client.post(EXCHANGE, json={"ticket": ticket}, headers={"Origin": BASE, **forwarded})
    assert wrong.status_code == 403  # the browser's Origin is https here: http is another site
    answer = client.post(
        EXCHANGE, json={"ticket": ticket}, headers={"Origin": f"https://{HOST}", **forwarded}
    )
    assert answer.status_code == 204, answer.text
    assert "secure" in answer.headers["set-cookie"].lower()


def test_single_mode_has_none_of_it(settings: Settings, writer: Writer) -> None:
    app = create_app(settings, writer, web_dir=Path("/nonexistent/web/dist"))
    assert app.state.auth_mode == authz.SINGLE and app.state.central is None
    client = TestClient(
        app,
        base_url=f"http://127.0.0.1:{settings.port}",
        headers={"Origin": f"http://127.0.0.1:{settings.port}"},
    )
    for path in ("/api/v1/auth/config", LOGIN, CALLBACK):
        assert client.get(path, follow_redirects=False).status_code == 401  # session first
    # the token link is what it was: a ticket carries no principal and the implicit user is bound
    ticket = app.state.tickets.mint()
    assert client.post(EXCHANGE, json={"ticket": ticket}).status_code == 204
    assert client.get("/api/v1/runs").status_code == 200


# --- the settings ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "env",
    [
        {"SPECTIO_ALLOWED_HOSTS": "spectio.test:8443"},
        {"SPECTIO_PUBLIC_URL": "spectio.test"},
        {"SPECTIO_TRUSTED_PROXIES": "not-a-cidr"},
        {"SPECTIO_BOOTSTRAP_LINK": "maybe"},
        {"SPECTIO_OIDC_PROVIDERS": "{"},
        {"SPECTIO_OIDC_PROVIDERS": '[{"id": "dex", "issuer": "https://x", "client_id": "c"}]'},
        {
            "SPECTIO_OIDC_PROVIDERS": '[{"id": "dex", "issuer": "https://x", "client_id": "c",'
            ' "redirect_uri": "https://x/cb"}]'  # a secret is required unless the client is public
        },
    ],
)
def test_a_bad_central_setting_refuses_to_start(env: dict[str, str]) -> None:
    with pytest.raises(CentralConfigError):
        Central.from_env(env)


def test_the_defaults_are_loopback_only_and_a_public_client_needs_no_secret() -> None:
    empty = Central.from_env({})
    assert empty.allowed_hosts == host.LOOPBACK and empty.bootstrap_link and not empty.providers
    public = Central.from_env(
        {
            "SPECTIO_PUBLIC_URL": "https://spectio.test/",
            "SPECTIO_OIDC_PROVIDERS": '[{"id": "dex", "issuer": "https://x", "client_id": "c",'
            ' "token_endpoint_auth_method": "none"}]',
        }
    )
    provider = public.providers["dex"]
    assert provider.client_secret is None
    assert provider.redirect_uri == "https://spectio.test/api/v1/auth/oidc/dex/callback"
    assert "s3cret" not in repr(Provider("d", "i", "c", "r", client_secret="s3cret"))  # noqa: S106


# --- the key set ----------------------------------------------------------------------------


def test_the_key_set_is_fetched_again_on_an_unknown_kid_at_most_once_per_interval() -> None:
    provider = FakeProvider("k1")
    clock = [1000.0]
    oidc = Oidc({}, provider, monotonic=lambda: clock[0])
    assert oidc.keys(JWKS, "k1")
    assert oidc.keys(JWKS, "k1") and provider.gets.count(JWKS) == 1  # cached
    rotated = FakeProvider("k2")
    provider.keys = [rotated.key]
    with pytest.raises(OidcError):  # an unknown kid, too soon: no fetch at all
        oidc.keys(JWKS, "k2")
    assert provider.gets.count(JWKS) == 1
    clock[0] += JWKS_MIN_REFRESH_S + 1
    assert oidc.keys(JWKS, "k2")  # past the floor: one fetch, and it is there
    assert provider.gets.count(JWKS) == 2
    with pytest.raises(OidcError):
        oidc.keys(JWKS, "bogus")
    assert provider.gets.count(JWKS) == 2  # a bogus kid cannot hammer the provider

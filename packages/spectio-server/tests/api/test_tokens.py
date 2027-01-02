"""Personal access tokens (auth spec §3.2): `POST/GET/DELETE /api/v1/tokens` behind a session,
and the `spt_` bearer on the runs API, with scopes `runs:read` and `runs:launch`, never beyond
the owner's rights.

Single mode uses `authed_client`; the owner checks use the central personas of `conftest`.
A bearer client holds no cookie and sends no Origin, as `spectio` or a script does.
"""

from datetime import UTC, datetime, timedelta
from hashlib import sha256
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.routing import APIRoute, iter_route_contexts
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from spectio_server.api.tokens import MAX_ACTIVE
from spectio_server.auth import tokens
from spectio_server.auth.central import Central
from spectio_server.store.schema import audit_log
from spectio_server.store.schema import personal_access_tokens as pats

from .conftest import RUNS, SYNTHETIC, behind, launch

TOKENS = "/api/v1/tokens"
LAUNCH = {"workflow": {"location": str(SYNTHETIC / "nextflow"), "engine": "nextflow"}}


def mint(client: TestClient, *scopes: str, **extra: Any) -> dict[str, Any]:
    made = client.post(TOKENS, json={"name": "t", "scopes": list(scopes), **extra})
    assert made.status_code == 201, made.text
    return dict(made.json())


def bearer(app_client: TestClient, secret: str | None) -> TestClient:
    """The same app, no cookie, no Origin, and `secret` as the bearer."""
    headers = {} if secret is None else {"Authorization": f"Bearer {secret}"}
    return TestClient(app_client.app, base_url=str(app_client.base_url), headers=headers)


def rows(client: TestClient) -> list[Any]:
    with client.app.state.writer.engine.connect() as conn:  # type: ignore[attr-defined]
        return list(conn.execute(select(pats)).fetchall())


def test_a_token_is_shown_once_and_stored_as_a_digest(authed_client: TestClient) -> None:
    made = mint(authed_client, "runs:read", "runs:launch")
    secret = made["token"]
    assert secret.startswith("spt_") and len(secret) >= 40
    assert made["scopes"] == ["runs:launch", "runs:read"]
    (row,) = rows(authed_client)
    assert row.sha256 == sha256(secret.encode()).digest()
    assert secret.encode() not in bytes(row.sha256) and secret not in str(tuple(row))
    listed = authed_client.get(TOKENS)
    assert listed.status_code == 200
    (item,) = listed.json()["items"]
    assert item["id"] == made["id"] and item["scopes"] == ["runs:launch", "runs:read"]
    assert "token" not in item and secret not in listed.text
    assert item["last_used_at"] is None and item["revoked_at"] is None


def test_creation_is_checked(authed_client: TestClient) -> None:
    for body in (
        {"name": "t", "scopes": ["gates:decide"]},  # §3.2: exactly two scopes
        {"name": "t", "scopes": []},
        {"name": "", "scopes": ["runs:read"]},
        {"name": "t", "scopes": ["runs:read"], "expires_in_days": 366},  # at most 1 year
        {"name": "t", "scopes": ["runs:read"], "expires_in_days": 0},
    ):
        refused = authed_client.post(TOKENS, json=body)
        assert (refused.status_code, refused.json()["type"]) == (
            422,
            "/problems/validation-failed",
        ), body
    assert rows(authed_client) == []
    year = mint(authed_client, "runs:read", expires_in_days=365)
    assert datetime.fromisoformat(year["expires_at"]) <= datetime.now(UTC) + timedelta(days=365)


def test_a_read_token_reads_and_cannot_launch(authed_client: TestClient) -> None:
    run_id = launch(authed_client)
    reader = bearer(authed_client, mint(authed_client, "runs:read")["token"])
    assert reader.get(f"{RUNS}/{run_id}").status_code == 200
    assert reader.get(RUNS).status_code == 200
    refused = reader.post(RUNS, json=LAUNCH)
    assert refused.status_code == 403, refused.text
    assert refused.headers["www-authenticate"] == (
        'Bearer error="insufficient_scope", scope="runs:launch"'
    )
    assert refused.json()["granted"] == ["runs:read"]


def test_a_launch_token_launches_with_no_origin(authed_client: TestClient) -> None:
    launcher = bearer(authed_client, mint(authed_client, "runs:launch")["token"])
    started = launcher.post(RUNS, json=LAUNCH)
    assert started.status_code == 202, started.text
    run_id = started.json()["id"]
    denied = launcher.get(f"{RUNS}/{run_id}")  # launching is not reading
    assert denied.status_code == 403
    assert denied.headers["www-authenticate"].endswith('scope="runs:read"')


def test_a_token_reaches_the_runs_api_alone(authed_client: TestClient) -> None:
    both = bearer(authed_client, mint(authed_client, "runs:read", "runs:launch")["token"])
    assert both.get("/api/v1/me").status_code == 403  # no scope grants it
    assert both.get(TOKENS).status_code == 403  # a token never mints or lists tokens
    assert both.post(TOKENS, json={"name": "x", "scopes": ["runs:read"]}).status_code == 403
    run_id = launch(authed_client)
    assert both.post(f"{RUNS}/{run_id}:cancel").status_code == 403  # launch is the one write


@pytest.mark.parametrize("secret", [None, "spt_unknown", "not-a-token"])
def test_no_unknown_or_malformed_token_is_a_401(
    authed_client: TestClient, secret: str | None
) -> None:
    refused = bearer(authed_client, secret).get(RUNS)
    assert refused.status_code == 401
    if secret is not None:
        assert refused.headers["www-authenticate"] == 'Bearer error="invalid_token"'


def test_a_revoked_token_is_refused_at_once(authed_client: TestClient) -> None:
    made = mint(authed_client, "runs:read")
    client = bearer(authed_client, made["token"])
    assert client.get(RUNS).status_code == 200
    assert authed_client.delete(f"{TOKENS}/{made['id']}").status_code == 204
    refused = client.get(RUNS)
    assert refused.status_code == 401
    assert refused.headers["www-authenticate"] == 'Bearer error="invalid_token"'
    listed = authed_client.get(TOKENS).json()["items"]
    assert listed[0]["revoked_at"] is not None
    assert authed_client.delete(f"{TOKENS}/{made['id']}").status_code == 204  # idempotent
    assert authed_client.delete(f"{TOKENS}/tok_none").status_code == 404


def test_an_expired_token_is_refused(authed_client: TestClient) -> None:
    made = mint(authed_client, "runs:read")
    past = datetime.now(UTC) - timedelta(seconds=1)
    authed_client.app.state.writer.submit(  # type: ignore[attr-defined]
        lambda conn: conn.execute(update(pats).values(expires_at=past))
    ).result()
    assert bearer(authed_client, made["token"]).get(RUNS).status_code == 401


def test_last_used_is_written_at_most_once_a_minute(authed_client: TestClient) -> None:
    client = bearer(authed_client, mint(authed_client, "runs:read")["token"])
    assert rows(authed_client)[0].last_used_at is None
    assert client.get(RUNS).status_code == 200
    first = rows(authed_client)[0]
    assert first.last_used_at is not None and first.last_ip
    assert client.get(RUNS).status_code == 200
    assert rows(authed_client)[0].last_used_at == first.last_used_at  # inside the minute: no write
    old = datetime.now(UTC) - timedelta(minutes=2)
    authed_client.app.state.writer.submit(  # type: ignore[attr-defined]
        lambda conn: conn.execute(update(pats).values(last_used_at=old))
    ).result()
    assert client.get(RUNS).status_code == 200
    assert rows(authed_client)[0].last_used_at > old


# --- Never beyond the owner (central mode) --------------------------------------------------


def test_a_token_never_exceeds_its_owner(central: SimpleNamespace) -> None:
    c = central.clients
    run_id = launch(c["alice"])
    alice = bearer(c["alice"], mint(c["alice"], "runs:read", "runs:launch")["token"])
    bob = bearer(c["bob"], mint(c["bob"], "runs:read", "runs:launch")["token"])
    assert alice.get(f"{RUNS}/{run_id}").status_code == 200
    behind(bob.get(f"{RUNS}/{run_id}"), run_id)  # not bob's run: 404, not 403
    assert bob.get(RUNS).json()["items"] == []
    mine = bob.post(RUNS, json=LAUNCH)
    assert mine.status_code == 202  # launched as bob, so bob's run
    assert alice.get(f"{RUNS}/{mine.json()['id']}").status_code == 404
    # an admin's token gets no admin API: the scopes name runs only
    dave = bearer(c["dave"], mint(c["dave"], "runs:read")["token"])
    assert dave.get("/api/v1/admin/groups").status_code == 403


def test_tokens_are_their_owners_alone(central: SimpleNamespace) -> None:
    c = central.clients
    made = mint(c["alice"], "runs:read")
    assert c["bob"].get(TOKENS).json()["items"] == []
    assert c["bob"].delete(f"{TOKENS}/{made['id']}").status_code == 404
    assert bearer(c["bob"], made["token"]).get(RUNS).status_code == 200  # alice's, still live
    assert [t["id"] for t in c["alice"].get(TOKENS).json()["items"]] == [made["id"]]


def test_a_disabled_owner_loses_the_token(central: SimpleNamespace) -> None:
    from spectio_server.store.schema import users

    c = central.clients
    secret = mint(c["alice"], "runs:read")["token"]
    now = datetime.now(UTC)
    central.writer.submit(
        lambda conn: conn.execute(
            update(users)
            .where(users.c.principal_id == central.ids["alice"])
            .values(disabled_at=now)
        )
    ).result()
    assert bearer(c["alice"], secret).get(RUNS).status_code == 401


# What a `runs:read` token reaches: the GETs under `/api/v1/runs` and the across-runs performance
# reads (api §5.5). A new route there is readable
# by every read token at once (`auth.tokens.needed` is a prefix rule), so adding one must show up
# here, reviewed, not silently (G5 milestone review, finding 1).
READ_TOKEN_ROUTES = {
    ("GET", "/api/v1/performance:summary"),
    ("GET", "/api/v1/performance/attempts"),
    ("GET", "/api/v1/performance/facets"),
    ("GET", "/api/v1/runs"),
    ("GET", "/api/v1/runs:summary"),
    ("GET", "/api/v1/runs:activity"),
    ("GET", "/api/v1/runs/{run_id}:launch-template"),
    ("GET", "/api/v1/runs/{run_id}"),
    ("GET", "/api/v1/runs/{run_id}/config-file"),
    ("GET", "/api/v1/runs/{run_id}/graph"),
    ("GET", "/api/v1/runs/{run_id}/history"),
    ("GET", "/api/v1/runs/{run_id}/logs"),
    ("GET", "/api/v1/runs/{run_id}/performance"),
    ("GET", "/api/v1/runs/{run_id}/processes"),
    ("GET", "/api/v1/runs/{run_id}/processes/{name}/outputs"),
    ("GET", "/api/v1/runs/{run_id}/processes/{name}/outputs:head"),
    ("GET", "/api/v1/runs/{run_id}/provenance"),
    ("GET", "/api/v1/runs/{run_id}/results"),
    ("GET", "/api/v1/runs/{run_id}/results/raw/{path:path}"),
    ("GET", "/api/v1/runs/{run_id}/results/stat/{path:path}"),
    ("GET", "/api/v1/runs/{run_id}/results/text/{path:path}"),
    ("GET", "/api/v1/runs/{run_id}/ro-crate"),
    ("GET", "/api/v1/runs/{run_id}/shares"),
    ("GET", "/api/v1/runs/{run_id}/stages"),
    ("GET", "/api/v1/runs/{run_id}/tasks"),
}


def test_the_routes_a_read_token_reaches_are_pinned(authed_client: TestClient) -> None:
    """Every (method, path template) of the app that `runs:read` grants, against a reviewed list
    (`HEAD` is the same set as `GET`)."""
    reached = {
        (method, ctx.path)
        for ctx in iter_route_contexts(authed_client.app.routes)  # type: ignore[attr-defined]
        if isinstance(ctx.original_route, APIRoute) and ctx.path and ctx.methods
        for method in ctx.methods
        if tokens.needed(method, ctx.path) == tokens.READ and method != "HEAD"
    }
    assert reached == READ_TOKEN_ROUTES, (
        f"new: {sorted(reached - READ_TOKEN_ROUTES)}; gone: {sorted(READ_TOKEN_ROUTES - reached)}"
    )


def test_a_user_holds_at_most_fifty_live_tokens(authed_client: TestClient) -> None:
    for _ in range(MAX_ACTIVE):
        first = mint(authed_client, "runs:read")
    refused = authed_client.post(TOKENS, json={"name": "t", "scopes": ["runs:read"]})
    assert (refused.status_code, refused.json()["type"]) == (422, "/problems/validation-failed")
    assert len(rows(authed_client)) == MAX_ACTIVE
    authed_client.delete(f"{TOKENS}/{first['id']}")  # a revoked token frees its place
    mint(authed_client, "runs:read")
    with authed_client.app.state.writer.engine.begin() as conn:  # type: ignore[attr-defined]
        conn.execute(update(pats).values(expires_at=datetime.now(UTC) - timedelta(days=1)))
    mint(authed_client, "runs:read")  # so does an expired one


def audited(client: TestClient) -> list[Any]:
    with client.app.state.writer.engine.connect() as conn:  # type: ignore[attr-defined]
        return list(
            conn.execute(select(audit_log).where(audit_log.c.action == "token.write")).fetchall()
        )


def test_a_write_by_token_is_audited_with_the_token(authed_client: TestClient) -> None:
    made = mint(authed_client, "runs:read", "runs:launch")
    client = bearer(authed_client, made["token"])
    assert client.get(RUNS).status_code == 200
    assert audited(authed_client) == []  # a read is not audited
    assert client.post(RUNS, json=LAUNCH).status_code == 202
    (row,) = audited(authed_client)
    assert (row.object_type, row.object_id) == ("token", made["id"])
    assert row.diff == {"method": "POST", "path": RUNS, "status": 202}
    assert made["token"] not in str(tuple(row))


def test_last_ip_follows_the_forwarded_address_only_behind_a_trusted_proxy(
    authed_client: TestClient,
) -> None:
    """The peer of a TestClient is `testclient`; `last_ip` is the peer unless it is a trusted
    proxy, then the nearest forwarded address that is not one itself."""
    app = authed_client.app
    forwarded = {"X-Forwarded-For": "203.0.113.9, 10.0.0.7"}

    def last_ip(central: Any) -> str | None:
        app.state.central = central  # type: ignore[attr-defined]
        secret = mint(authed_client, "runs:read")["token"]
        assert bearer(authed_client, secret).get(RUNS, headers=forwarded).status_code == 200
        return max(rows(authed_client), key=lambda r: r.created_at).last_ip

    class Trusting(Central):
        def trusts(self, address: str | None) -> bool:
            return address in ("testclient", "10.0.0.7")

    class Alone(Central):
        def trusts(self, address: str | None) -> bool:
            return False

    assert last_ip(None) == "testclient"
    assert last_ip(Alone()) == "testclient"  # the header of an untrusted peer is ignored
    assert last_ip(Trusting()) == "203.0.113.9"

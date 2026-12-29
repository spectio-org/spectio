"""The instance's users (P4 plan §2, §4): the invite-only family of `api.admin_users`, and the
admin-wide runner list. Only an instance admin invites, disables and sees every user's runner;
the invite is the row `auth.provision` matches at the person's first sign-in, and a disabled
user's session and next sign-in are refused.

Single mode keeps the family on the same tables, its one implicit user the admin (`check_admin`).
"""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select

from spectio_server.auth.middleware import cookie_name
from spectio_server.auth.provision import Rejected, provision
from spectio_server.store.schema import (
    audit_log,
    environments,
    identities,
    personal_access_tokens,
    principals,
    runner_credentials,
    runners,
    users,
)

from .conftest import RUNS, behind, launch

USERS = "/api/v1/admin/users"
RUNNERS = "/api/v1/admin/runners"
ISSUER = "https://dex.spectio.test"
EMAIL = "erin@spectio.test"


def rows(central: SimpleNamespace, table: Any, *where: Any) -> list[Any]:
    with central.writer.engine.connect() as conn:
        return list(conn.execute(select(table).where(*where)))


def audited(central: SimpleNamespace, action: str) -> list[Any]:
    return rows(central, audit_log, audit_log.c.action == action)


def invited(central: SimpleNamespace, email: str = EMAIL) -> dict[str, Any]:
    """The admin's invite, as the Users page sends it."""
    made = central.clients["dave"].post(USERS, json={"email": email})
    assert made.status_code == 201, made.text
    return dict(made.json())


def test_only_an_admin_lists_invites_and_disables(central: SimpleNamespace) -> None:
    """`check_admin` for the family (plan §4): an instance admin alone reads the users, invites
    and disables; a user — the owner of runs included — is told 403, deny by default."""
    c = central.clients
    for name in ("alice", "bob", "carol"):
        assert c[name].get(USERS).status_code == 403, name
        assert c[name].post(USERS, json={"email": EMAIL}).status_code == 403, name
        assert c[name].post(f"{USERS}/usr_x:disable").status_code == 403, name
        assert c[name].post(f"{USERS}/usr_x:enable").status_code == 403, name
        assert c[name].get(RUNNERS).status_code == 403, name
    listed = c["dave"].get(USERS)
    assert listed.status_code == 200
    ids = [i["principal_id"] for i in listed.json()["items"]]
    assert set(ids) >= set(central.ids.values())  # the four personas, the implicit admin too
    person = invited(central)
    assert c["dave"].post(f"{USERS}/{person['principal_id']}:disable").status_code == 204
    again = c["dave"].get(USERS).json()["items"]
    found = next(i for i in again if i["principal_id"] == person["principal_id"])
    assert found["disabled_at"] is not None


def test_an_invitation_is_one_row_matched_at_first_sign_in(central: SimpleNamespace) -> None:
    """The invite pre-creates the user (plan §2): a principal and a user row with the invited
    email, lower-case, and no identity; `provision` binds the verified login to exactly that
    row. A second invite of the address is refused, and the write is audited."""
    c = central.clients
    person = invited(central, "Erin@Spectio.test")
    assert person["email"] == EMAIL  # one address, lower-case
    assert person["instance_role"] == "user" and person["disabled_at"] is None
    (row,) = rows(central, users, users.c.principal_id == person["principal_id"])
    assert row.email == EMAIL
    (who,) = rows(central, principals, principals.c.id == person["principal_id"])
    assert who.kind == "user"
    assert rows(central, identities) == []  # no identity yet: the sign-in makes one

    def sign_in(conn: Any) -> str:
        return provision(
            conn,
            ISSUER,
            {"sub": "sub-erin", "email": EMAIL, "email_verified": True, "name": "Erin"},
            admin_emails=(),
        )

    assert central.writer.submit(sign_in).result() == person["principal_id"]
    (bound,) = rows(central, identities)
    assert (bound.principal_id, bound.issuer, bound.subject) == (
        person["principal_id"],
        ISSUER,
        "sub-erin",
    )
    twice = c["dave"].post(USERS, json={"email": EMAIL})
    assert (twice.status_code, twice.json()["type"]) == (409, "/problems/user-exists")
    (entry,) = audited(central, "user.invited")
    assert entry.principal_id == central.ids["dave"] and entry.diff == {"email": EMAIL}


@pytest.mark.parametrize("email", ["not-an-email", "a@b@c", " x@y.test"])
def test_an_invite_needs_one_email_address(central: SimpleNamespace, email: str) -> None:
    """The address is all an invite is: anything the provider could not vouch for is refused
    before a row is written."""
    made = central.clients["dave"].post(USERS, json={"email": email})
    assert made.status_code == 422, made.text
    assert rows(central, users, users.c.email.is_not(None)) == []


def test_a_disabled_user_is_signed_out_and_cannot_sign_in(central: SimpleNamespace) -> None:
    """Disabling ends the person's access (plan §2): their session is refused at the next
    request, and `provision` their next sign-in — the address they were invited with no longer
    lets them in. Their runs stay."""
    c = central.clients
    person = invited(central)
    pid = person["principal_id"]

    def act_as(conn: Any) -> None:  # erin signs in once, then launches a run of her own
        provision(conn, ISSUER, {"sub": "sub-erin", "email": EMAIL, "email_verified": True}, ())

    central.writer.submit(act_as).result()
    origin = f"http://127.0.0.1:{central.settings.port}"
    erin = TestClient(central.app, base_url=origin, headers={"Origin": origin})
    cookie = cookie_name(f"127.0.0.1:{central.settings.port}")
    erin.cookies.set(cookie, central.app.state.sessions.create(pid))
    erin_run = launch(erin)
    assert erin.get(f"{RUNS}/{erin_run}").status_code == 200

    gone = c["dave"].post(f"{USERS}/{pid}:disable")
    assert gone.status_code == 204
    assert erin.get(RUNS).status_code == 401  # the session is refused: she is signed out
    assert c["dave"].get(f"{RUNS}/{erin_run}").status_code == 200  # her runs stay: an admin reads
    behind(c["carol"].get(f"{RUNS}/{erin_run}"), erin_run)  # and no other user does

    def again(conn: Any) -> Any:
        return provision(
            conn, ISSUER, {"sub": "sub-erin", "email": EMAIL, "email_verified": True}, ()
        )

    with pytest.raises(Rejected) as refused:
        central.writer.submit(again).result()
    assert refused.value.code == "account_disabled"
    (entry,) = audited(central, "user.disabled")
    assert entry.object_id == pid and entry.diff == {"email": EMAIL}

    twice = c["dave"].post(f"{USERS}/{pid}:disable")  # idempotent: nothing more to change
    assert twice.status_code == 204
    assert len(audited(central, "user.disabled")) == 1
    missing = c["dave"].post(f"{USERS}/usr_nobody:disable")
    assert missing.status_code == 404, missing.text

    assert c["dave"].post(f"{USERS}/{pid}:enable").status_code == 204
    assert erin.get(RUNS).status_code == 401  # the session from before does not come back
    assert central.writer.submit(again).result() == pid  # she can sign in again
    erin.cookies.set(cookie, central.app.state.sessions.create(pid))
    assert erin.get(f"{RUNS}/{erin_run}").status_code == 200
    assert c["dave"].post(f"{USERS}/{pid}:enable").status_code == 204  # already active
    assert erin.get(RUNS).status_code == 200  # so the new session is kept
    (entry,) = audited(central, "user.enabled")
    assert entry.object_id == pid and entry.diff == {"email": EMAIL}
    assert c["dave"].post(f"{USERS}/usr_nobody:enable").status_code == 404


def test_enabling_a_user_revokes_their_access_tokens_and_runner_credentials(
    central: SimpleNamespace,
) -> None:
    """What was held before the disable is not revived by the enable."""
    now = datetime.now(UTC)
    pid = central.ids["alice"]

    def give(conn: Any) -> None:
        env = conn.execute(select(environments.c.id).limit(1)).scalar()
        conn.execute(
            insert(runners).values(
                id="rnr_alice",
                environment_id=env,
                principal_id=pid,
                version="0.0.1",
                owner_principal_id=pid,
                created_at=now,
                created_by=pid,
            )
        )
        conn.execute(
            insert(runner_credentials).values(
                id="rcr_alice",
                runner_id="rnr_alice",
                digest=b"r" * 32,
                kind="runner",
                created_at=now,
            )
        )
        conn.execute(
            insert(personal_access_tokens).values(
                id="pat_alice",
                name="ci",
                user_id=pid,
                sha256=b"p" * 32,
                scopes="runs:read",
                created_at=now,
                expires_at=now + timedelta(days=1),
            )
        )

    central.writer.submit(give).result()
    dave = central.clients["dave"]
    assert dave.post(f"{USERS}/{pid}:disable").status_code == 204
    assert dave.post(f"{USERS}/{pid}:enable").status_code == 204
    assert rows(central, personal_access_tokens)[0].revoked_at is not None
    assert rows(central, runner_credentials)[0].revoked_at is not None
    assert rows(central, runners, runners.c.id == "rnr_alice")[0].status == "revoked"


def test_the_admin_sees_every_users_runner(central: SimpleNamespace) -> None:
    """`GET /admin/runners` (plan §4): every runner of the instance, each with its owner —
    an instance admin's view of what is one user's own in `GET /runners`."""
    now = datetime.now(UTC)

    def give(conn: Any) -> None:
        env = conn.execute(select(environments.c.id).limit(1)).scalar()
        conn.execute(
            insert(runners).values(
                id="rnr_alice",
                environment_id=env,
                principal_id=central.ids["alice"],
                version="0.0.1",
                owner_principal_id=central.ids["alice"],
                created_at=now,
                created_by=central.ids["alice"],
            )
        )

    central.writer.submit(give).result()
    listed = central.clients["dave"].get(RUNNERS)
    assert listed.status_code == 200, listed.text
    found = {r["id"]: r for r in listed.json()["runners"]}
    assert found["rnr_alice"]["owner_principal_id"] == central.ids["alice"]
    assert found["rnr_alice"]["host"] is None and found["rnr_alice"]["online"] is False
    assert central.ids["alice"] in {r["owner_principal_id"] for r in found.values()}
    mine = central.clients["alice"].get("/api/v1/runners").json()["runners"]
    assert [r["id"] for r in mine] == ["rnr_alice"]  # her own, as the Profile lists them
    davids = central.clients["dave"].get("/api/v1/runners").json()["runners"]
    assert "rnr_alice" not in [r["id"] for r in davids]  # not his own: the admin list is the one

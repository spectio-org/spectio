"""`GET /api/v1/me` and `POST /api/v1/auth/session:sign-out`: the Profile page of 0.0.1
(ui-spec §4.10.1, api §5.8; FU-P3-112).

`/me` answers who the server runs as, this session and the config paths, behind the session:
paths only, never a secret, a token or a file's contents.
"""

import os
import pwd
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import update

from spectio.config import Settings, config_path
from spectio_server import authz
from spectio_server.auth.middleware import cookie_name
from spectio_server.auth.secrets import SessionStore
from spectio_server.store.schema import group_members, users
from spectio_server.store.writer import Writer

from .conftest import client_for

ME = "/api/v1/me"
SIGN_OUT = "/api/v1/auth/session:sign-out"


def _cookie(client: TestClient, settings: Settings) -> str:
    value = client.cookies.get(cookie_name(f"127.0.0.1:{settings.port}"))
    assert value is not None
    return value


def test_me_names_the_principal_the_session_and_the_paths(
    authed_client: TestClient, settings: Settings
) -> None:
    answer = authed_client.get(ME)
    assert answer.status_code == 200
    body = answer.json()
    assert body["principal"]["user"] == pwd.getpwuid(os.getuid()).pw_name
    assert body["principal"]["uid"] == os.getuid()
    # P4 §4: in single mode the implicit user, an admin of no group
    engine = authed_client.app.state.writer.engine  # type: ignore[attr-defined]
    assert body["principal"]["id"] == authz.implicit_user(engine)
    assert body["principal"]["role"] == "admin"
    assert body["principal"]["groups"] == []
    started = datetime.fromisoformat(body["session"]["started_at"])
    assert timedelta(0) <= datetime.now(UTC) - started < timedelta(minutes=1)
    expires = datetime.fromisoformat(body["session"]["expires_at"])
    assert expires - started == timedelta(days=7)  # the idle time (#375)
    assert body["paths"] == {
        "config_file": str(config_path()),
        "data_dir": str(settings.data_dir),
        "db_dir": str(settings.db_dir),
        "observed_dir": str(Path.home() / ".spectio" / "observed"),
    }
    assert answer.headers["cache-control"] == "no-store"


def test_me_names_the_caller_in_central_mode(central: SimpleNamespace) -> None:
    """P4 §4: in central mode `principal` also names who the caller is — id, email, display
    name, instance role and the groups the caller belongs to — what the multi-user screens
    read (`web/src/access.ts`)."""

    def email_of(conn: Any) -> None:
        conn.execute(
            update(users)
            .where(users.c.principal_id == central.ids["alice"])
            .values(email="alice@spectio.test")
        )

    central.writer.submit(email_of).result()
    made = central.clients["dave"].post(
        "/api/v1/admin/groups", json={"name": "alices-team", "members": [central.ids["alice"]]}
    )
    assert made.status_code == 201, made.text
    mine = central.clients["alice"].get(ME).json()["principal"]
    assert mine["id"] == central.ids["alice"]
    assert mine["email"] == "alice@spectio.test"
    assert mine["display_name"] == "alice"
    assert mine["role"] == "user"
    assert mine["groups"] == [{"id": made.json()["id"], "name": "alices-team", "role": "member"}]
    dave = central.clients["dave"].get(ME).json()["principal"]
    assert dave["id"] == central.ids["dave"] and dave["role"] == "admin"


def test_me_keeps_the_server_folders_with_several_users(central: SimpleNamespace) -> None:
    """ui-spec §4.10: the folders are the server's, not the caller's; an admin (dave) gets none."""
    for name in ("alice", "dave"):
        answer = central.clients[name].get(ME)
        assert answer.json()["paths"] is None
        assert str(central.settings.data_dir) not in answer.text


def test_me_reports_the_group_role(central: SimpleNamespace) -> None:
    """`principal.groups[].role` is the caller's role in each group: the smoke's role-tutor step
    keys on it (decision 2026-12-09, `tutor` is a group role)."""
    made = central.clients["dave"].post(
        "/api/v1/admin/groups", json={"name": "lab", "members": [central.ids["alice"]]}
    )
    assert made.status_code == 201, made.text
    gid = made.json()["id"]
    central.writer.submit(
        lambda conn: conn.execute(
            update(group_members).where(group_members.c.group_id == gid).values(role="tutor")
        )
    ).result()
    groups_ = central.clients["alice"].get(ME).json()["principal"]["groups"]
    assert groups_ == [{"id": gid, "name": "lab", "role": "tutor"}]


def test_me_holds_no_secret_and_no_file_contents(
    authed_client: TestClient, settings: Settings
) -> None:
    text = authed_client.get(ME).text
    state = authed_client.app.state  # type: ignore[attr-defined]
    assert _cookie(authed_client, settings) not in text
    assert state.server_key.value not in text
    assert config_path().read_text().strip().splitlines()[0] not in text  # a path, not the file


def test_me_needs_the_session(settings: Settings, writer: Writer) -> None:
    anon = client_for(settings, writer, signed_in=False)
    answer = anon.get(ME)
    assert answer.status_code == 401
    assert "paths" not in answer.text and str(settings.db_dir) not in answer.text


def test_sign_out_ends_this_session_only(authed_client: TestClient, settings: Settings) -> None:
    state = authed_client.app.state  # type: ignore[attr-defined]
    other = state.sessions.create()
    answer = authed_client.post(SIGN_OUT)
    assert answer.status_code == 204
    name = cookie_name(f"127.0.0.1:{settings.port}")
    assert (
        f"{name}=" in answer.headers["set-cookie"] and "Max-Age=0" in answer.headers["set-cookie"]
    )
    assert authed_client.get(ME).status_code == 401
    assert state.sessions.valid(other)


def test_sign_out_needs_an_origin(authed_client: TestClient) -> None:
    assert authed_client.post(SIGN_OUT, headers={"Origin": ""}).status_code == 403


def test_session_store_keeps_the_start_and_revokes(writer: Writer) -> None:
    store = SessionStore(writer, timedelta(days=7), timedelta(days=30))
    before = datetime.now(UTC)
    secret = store.create()
    span = store.lifespan(secret)
    assert span is not None and before <= span[0] <= datetime.now(UTC)
    assert store.lifespan("unknown") is None
    store.revoke(secret)
    assert not store.valid(secret) and store.lifespan(secret) is None
    store.revoke(secret)  # twice: nothing to do

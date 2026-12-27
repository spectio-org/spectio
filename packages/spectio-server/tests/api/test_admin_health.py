"""`GET /admin/health` (admin-and-operations.md §3.5): each check's answers, a hang, who may ask."""

import shutil
import threading
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert

from spectio_server import health
from spectio_server.api import admin_health
from spectio_server.store.schema import environments, runners

from .test_tokens import bearer, mint

URL = "/api/v1/admin/health"
DISKS = ("database-disk", "data-disk", "runs-disk")


def ask(client: TestClient) -> dict[str, dict[str, Any]]:
    answer = client.get(URL)
    assert answer.status_code == 200, answer.text
    return {c["id"]: c for c in answer.json()["checks"]}


def usage(free: int) -> Any:
    return lambda _path: SimpleNamespace(total=1000 * admin_health.GIB, used=0, free=free)


def alive(is_alive: bool, name: str = "spectio-runner") -> Any:
    return SimpleNamespace(name=name, is_alive=lambda: is_alive)


def test_single_mode_answers_what_it_can(
    authed_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The implicit user is the admin. No runner check, and no thread `serve` did not start is
    called running: that one is `unknown`."""
    monkeypatch.setattr(shutil, "disk_usage", usage(500 * admin_health.GIB))
    found = ask(authed_client)
    assert set(found) - {"accounting"} == {"database", "background-threads", *DISKS}
    assert found["database"]["state"] == "ok" and found["database"]["action"] is None
    assert found["data-disk"]["state"] == "ok"
    assert found["data-disk"]["summary"] == "500.0 GiB free of 1000.0 GiB."
    assert found["background-threads"]["state"] == "unknown"
    assert all(c["checked_at"] for c in found.values())


@pytest.mark.parametrize(
    ("free", "state"), [(9 * admin_health.GIB, "warning"), (admin_health.GIB - 1, "error")]
)
def test_a_full_disk(
    authed_client: TestClient, monkeypatch: pytest.MonkeyPatch, free: int, state: str
) -> None:
    monkeypatch.setattr(shutil, "disk_usage", usage(free))
    found = ask(authed_client)
    for name in DISKS:
        assert found[name]["state"] == state
        assert found[name]["action"].startswith("Free space on the file system of /")


def test_a_disk_that_cannot_be_read_is_unknown(
    authed_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def gone(_path: object) -> None:
        raise FileNotFoundError

    monkeypatch.setattr(shutil, "disk_usage", gone)
    assert ask(authed_client)["runs-disk"]["state"] == "unknown"


def test_a_hung_file_system_is_unknown_and_holds_back_nothing(
    authed_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    release = threading.Event()
    hung = authed_client.app.state.settings.runs_root  # type: ignore[attr-defined]

    def stat(path: object) -> Any:
        if path == hung:
            release.wait(30)
        return usage(500 * admin_health.GIB)(path)

    monkeypatch.setattr(shutil, "disk_usage", stat)
    monkeypatch.setattr(admin_health, "TIMEOUT_S", 0.2)
    try:
        for _ in range(5):  # past the pool's room: refused at once, never queued for ever
            found = ask(authed_client)
            assert found["runs-disk"]["state"] == "unknown"
            assert found["data-disk"]["state"] == "ok" and found["database"]["state"] == "ok"
    finally:
        release.set()


def test_an_unsupported_schema_is_an_error(
    authed_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(health, "head_revision", lambda: "9999")
    assert ask(authed_client)["database"]["state"] == "error"
    monkeypatch.setattr(health, "ready_reason", lambda _engine: health.UNREACHABLE)
    assert ask(authed_client)["database"]["summary"] == "The database cannot be read."


def test_background_threads(authed_client: TestClient) -> None:
    state = authed_client.app.state  # type: ignore[attr-defined]
    state.threads = [alive(True), alive(True, "spectio-gates")]
    assert ask(authed_client)["background-threads"]["state"] == "ok"
    state.threads = [alive(True), alive(False, "spectio-gates")]
    found = ask(authed_client)["background-threads"]
    assert found["state"] == "error" and "spectio-gates" in found["summary"]


@pytest.mark.parametrize(("last", "state"), [(None, "unknown"), (True, "ok"), (False, "warning")])
def test_accounting_says_what_the_last_call_did(
    authed_client: TestClient, last: bool | None, state: str
) -> None:
    accounting = authed_client.app.state.accounting  # type: ignore[attr-defined]
    accounting.enabled = False
    assert "accounting" not in ask(authed_client)  # off: left out, never shown as ok
    accounting.enabled = True
    accounting.last_call = None if last is None else (datetime.now(UTC).timestamp(), last)
    assert ask(authed_client)["accounting"]["state"] == state


def add_runner(central: SimpleNamespace, runner_id: str, status: str = "connected") -> None:
    now = datetime.now(UTC)

    def write(conn: Any) -> None:
        conn.execute(
            insert(environments).values(
                id=f"env_{runner_id}", name=runner_id, kind="local", created_at=now
            )
        )
        conn.execute(
            insert(runners).values(
                id=runner_id,
                environment_id=f"env_{runner_id}",
                owner_principal_id=central.ids["alice"],
                status=status,
                created_at=now,
            )
        )

    central.writer.submit(write).result()


def test_runners(central: SimpleNamespace) -> None:
    dave = central.clients["dave"]
    assert ask(dave)["runners"]["state"] == "ok"  # none registered
    add_runner(central, "rnr_a")
    add_runner(central, "rnr_b")
    add_runner(central, "rnr_old", "revoked")
    assert ask(dave)["runners"]["state"] == "unknown"  # just started
    central.app.state.started -= admin_health.RUNNER_GRACE_S
    assert ask(dave)["runners"]["state"] == "error"
    central.app.state.channel.seen("rnr_a")
    found = ask(dave)["runners"]
    assert (found["state"], found["summary"]) == ("warning", "1 of 2 runners offline.")
    central.app.state.channel.seen("rnr_b")
    assert ask(dave)["runners"]["state"] == "ok"


def test_only_an_admin_session_may_ask(central: SimpleNamespace) -> None:
    for name in ("alice", "bob", "carol"):
        assert central.clients[name].get(URL).status_code == 403, name
    token = mint(central.clients["dave"], "runs:read")["token"]
    assert bearer(central.clients["dave"], token).get(URL).status_code == 403


def test_no_session_is_401(authed_client: TestClient) -> None:
    authed_client.cookies.clear()
    assert authed_client.get(URL).status_code == 401

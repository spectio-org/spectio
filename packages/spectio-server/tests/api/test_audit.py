"""The audit log of T5 Lot 5 (P4 plan §1): every instance-level action — a group or membership
change, a share change, a catalog publication, a sign-in — writes exactly one `audit_log` row
through the one `record()`; the log is insert-only, an admin's alone to read, and holds no
secret. The per-run history answers the `events` of source `api` with their actors, to whoever
can read the run (`check_run`), and to nobody else — the same 404 as every run family.
"""

import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

import spectio_server
from spectio_server.auth.middleware import cookie_name
from spectio_server.store.schema import audit_log

from .conftest import RUNS, behind, launch, not_behind

AUDIT = "/api/v1/admin/audit"


def rows(central: SimpleNamespace, action: str | None = None) -> list[Any]:
    """The audit rows of one action, oldest first, straight from the table."""
    query = select(audit_log)
    if action is not None:
        query = query.where(audit_log.c.action == action)
    with central.writer.engine.connect() as conn:
        return list(conn.execute(query.order_by(audit_log.c.created_at, audit_log.c.id)))


def a_group(central: SimpleNamespace, name: str, members: tuple[str, ...]) -> str:
    """Dave, the admin, creates a group with these personas: the audited `group.created`."""
    made = central.clients["dave"].post(
        "/api/v1/admin/groups",
        json={"name": name, "members": [central.ids[m] for m in members]},
    )
    assert made.status_code == 201, made.text
    return str(made.json()["id"])


@pytest.fixture
def alice_run(central: SimpleNamespace) -> str:
    return launch(central.clients["alice"])


def test_every_audited_action_writes_exactly_one_row(
    central: SimpleNamespace, alice_run: str
) -> None:
    """Each action of plan §1 is one row with its actor and target — and no action writes a
    second one, an idempotent share included."""
    c = central.clients
    ids = central.ids
    group = a_group(central, "team", ("alice", "bob"))
    assert c["dave"].put(f"/api/v1/admin/groups/{group}/members/{ids['carol']}").status_code == 200
    assert (
        c["dave"].delete(f"/api/v1/admin/groups/{group}/members/{ids['carol']}").status_code == 204
    )
    assert c["alice"].put(f"{RUNS}/{alice_run}/shares/{group}").status_code == 200
    assert c["alice"].put(f"{RUNS}/{alice_run}/shares/{group}").status_code == 200  # idempotent
    assert c["alice"].delete(f"{RUNS}/{alice_run}/shares/{group}").status_code == 204
    entry = {"name": "hello", "engine": "nextflow", "location": "/pipelines/hello"}
    assert c["dave"].post("/api/v1/catalog", json=entry).status_code == 201
    assert c["dave"].post("/api/v1/catalog/hello:publish").status_code == 201
    assert c["dave"].delete(f"/api/v1/admin/groups/{group}").status_code == 204

    expected = {
        "group.created": (ids["dave"], "group", group),
        "group.member_added": (ids["dave"], "group", group),
        "group.member_removed": (ids["dave"], "group", group),
        "run.shared": (ids["alice"], "run", alice_run),
        "run.unshared": (ids["alice"], "run", alice_run),
        "catalog.published": (ids["dave"], "catalog_entry", None),
        "group.deleted": (ids["dave"], "group", group),
    }
    found = {row.action for row in rows(central)}
    assert found == set(expected), found  # nothing else wrote a row
    for action, (actor, object_type, object_id) in expected.items():
        written = rows(central, action)
        assert len(written) == 1, (action, written)  # exactly one row per action
        row = written[0]
        assert (row.principal_id, row.object_type) == (actor, object_type), action
        if object_id is not None:
            assert row.object_id == object_id, action
        assert row.created_at is not None


def test_the_admin_audit_route_filters_and_pages(central: SimpleNamespace) -> None:
    """The log is an instance admin's alone (plan §4): anyone else is refused with 403. The
    route filters by actor and action, and pages with the cursor it answers."""
    c = central.clients
    ids = central.ids
    refused = c["alice"].get(AUDIT)
    assert (refused.status_code, refused.json()["type"]) == (403, "/problems/forbidden")
    a_group(central, "one", ("alice",))
    a_group(central, "two", ("bob",))
    a_group(central, "three", ("carol",))

    by_action = c["dave"].get(AUDIT, params={"action": "group.created"})
    assert [r["action"] for r in by_action.json()["items"]] == ["group.created"] * 3
    by_actor = c["dave"].get(AUDIT, params={"actor": ids["dave"], "action": "group.created"})
    assert [r["principal_id"] for r in by_actor.json()["items"]] == [ids["dave"]] * 3
    nobody = c["dave"].get(AUDIT, params={"actor": ids["alice"], "action": "group.deleted"})
    assert nobody.json()["items"] == []

    collected: list[str] = []
    cursor: str | None = None
    while True:  # the pages the cursor chains, two rows at a time
        params = {"limit": 2} if cursor is None else {"limit": 2, "cursor": cursor}
        page = c["dave"].get(AUDIT, params=params).json()
        collected += [f"{r['id']}:{r['action']}" for r in page["items"]]
        if page["next"] is None:
            break
        cursor = page["next"]
    assert len(collected) == 3 and len(set(collected)) == 3, collected  # every row, none twice


def test_the_history_follows_the_runs_visibility(central: SimpleNamespace, alice_run: str) -> None:
    """`GET /runs/{id}/history` is a run read like any other (plan §4): the owner's, a shared
    group member's once shared, an instance admin's, and nobody else's — the family's own
    404. The events it answers are the run's user actions with their actors, a share change
    and a cancel among them (plan §1: a share change is a run event too)."""
    c = central.clients
    ids = central.ids
    path = f"{RUNS}/{alice_run}/history"
    assert c["alice"].get(path).status_code == 200
    behind(c["carol"].get(path), alice_run)  # another user: nothing of it
    not_behind(c["dave"].get(path), alice_run)  # an admin reads every run
    behind(c["bob"].get(path), alice_run)  # not yet shared

    group = a_group(central, "bobs", ("alice", "bob"))
    assert c["alice"].put(f"{RUNS}/{alice_run}/shares/{group}").status_code == 200
    assert c["alice"].post(f"{RUNS}/{alice_run}:cancel").status_code == 202
    not_behind(c["bob"].get(path), alice_run)  # the share let the group member in
    behind(c["carol"].get(path), alice_run)
    history = c["alice"].get(path).json()["items"]
    # the first is the preparation's `preparing` to `queued` (api §5.16): the server's, no actor
    assert [e["type"] for e in history] == [
        "spectio.run.state_changed",
        "spectio.run.shared",
        "spectio.run.state_changed",
    ]
    assert [e["actor_principal_id"] for e in history][1:] == [ids["alice"], ids["alice"]]
    assert [e["seq"] for e in history] == sorted(e["seq"] for e in history)

    assert c["alice"].delete(f"{RUNS}/{alice_run}/shares/{group}").status_code == 204
    behind(c["bob"].get(path), alice_run)  # unshared: the run is private again
    types = [e["type"] for e in c["alice"].get(path).json()["items"]]
    assert types == [
        "spectio.run.state_changed",
        "spectio.run.shared",
        "spectio.run.state_changed",
        "spectio.run.unshared",
    ]


def test_no_secret_reaches_the_audit_log(central: SimpleNamespace) -> None:
    """The token strings of a sign-in — the link ticket, the session cookie it answers — never
    appear in any audit row (plan §1: the diff is redacted as for secrets), while the sign-in
    and the sign-out themselves are the rows the plan asks for."""
    settings = central.settings
    origin = f"http://127.0.0.1:{settings.port}"
    ticket = central.app.state.tickets.mint(central.ids["dave"], "oidc")
    client = TestClient(central.app, base_url=origin, headers={"Origin": origin})
    exchanged = client.post("/api/v1/auth/magic-links:exchange", json={"ticket": ticket})
    assert exchanged.status_code == 204, exchanged.text
    name = cookie_name(f"127.0.0.1:{settings.port}")
    cookie = exchanged.headers["set-cookie"].split(f"{name}=", 1)[1].split(";", 1)[0]
    assert client.post("/api/v1/auth/session:sign-out").status_code == 204

    assert len(rows(central, "auth.sign_in")) == 1  # §2: every sign-in and sign-out audited
    assert len(rows(central, "auth.sign_out")) == 1
    for row in rows(central):  # the canaries, in every column of every row
        blob = json.dumps(dict(row._mapping), default=str)
        assert ticket not in blob, row.action
        assert cookie not in blob, row.action


def test_the_log_is_insert_only() -> None:
    """No code path updates or deletes an audit row (plan §1): the only SQL the table's name
    appears in, outside its schema and migration, is an insert."""
    src = Path(spectio_server.__file__).resolve().parent
    written = [
        path
        for path in src.rglob("*.py")
        if "audit_log" in path.read_text() and "store" not in path.relative_to(src).parts[:1]
    ]
    assert written, "the grep found nothing: it is broken"
    for path in written:
        text = path.read_text()
        assert "update(audit_log)" not in text, path
        assert "delete(audit_log)" not in text, path

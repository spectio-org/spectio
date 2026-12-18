"""Admin group member roles (P4 §4; decision 2026-12-09): the instance admin sets a member's
role through the admin groups routes — a body role that differs updates it and is audited, a
repeat writes nothing, and no body at all behaves as today."""

from types import SimpleNamespace
from typing import Any

from sqlalchemy import Row, select

from spectio_server.store.schema import audit_log

ADMIN = "/api/v1/admin/groups"


def team_for(central: SimpleNamespace, name: str) -> str:
    """A group the admin created, empty; the group's ID."""
    made = central.clients["dave"].post(ADMIN, json={"name": name})
    assert made.status_code == 201, made.text
    return str(made.json()["id"])


def rows(central: SimpleNamespace, action: str) -> list[Row[Any]]:
    """The audit rows of one action, straight from the table."""
    with central.writer.engine.connect() as conn:
        return list(conn.execute(select(audit_log).where(audit_log.c.action == action)))


def test_an_admin_sets_a_members_role(central: SimpleNamespace) -> None:
    """`PUT` members takes an optional `role` body: a new member joins with it, a differing
    role of an existing one is changed and audited once, a repeat writes nothing, and only an
    admin with a role that exists can do it."""
    c = central.clients
    ids = central.ids
    group = team_for(central, "team")
    alice = f"{ADMIN}/{group}/members/{ids['alice']}"
    # a new member, with a role
    tutor = c["dave"].put(alice, json={"role": "tutor"})
    assert tutor.status_code == 200, tutor.text
    assert tutor.json() == {"principal_id": ids["alice"], "role": "tutor"}
    got = c["dave"].get(f"{ADMIN}/{group}").json()
    assert got["members"] == [{"principal_id": ids["alice"], "role": "tutor"}]
    # no body at all still adds as a member
    bob = f"{ADMIN}/{group}/members/{ids['bob']}"
    plain = c["dave"].put(bob)
    assert (plain.status_code, plain.json()) == (
        200,
        {"principal_id": ids["bob"], "role": "member"},
    )
    # a role that differs is changed; a repeat (with or without a body) writes nothing
    changed = c["dave"].put(bob, json={"role": "tutor"})
    assert changed.json() == {"principal_id": ids["bob"], "role": "tutor"}
    assert c["dave"].put(bob, json={"role": "tutor"}).json()["role"] == "tutor"
    assert c["dave"].put(bob).json()["role"] == "tutor"
    # only an admin, and only a role that exists
    assert c["alice"].put(alice, json={"role": "admin"}).status_code == 403
    bad = c["dave"].put(alice, json={"role": "boss"})
    assert (bad.status_code, bad.json()["type"]) == (422, "/problems/validation-failed")
    # one `group.member_role_changed` row with its from and to, whatever was repeated
    written = rows(central, "group.member_role_changed")
    assert len(written) == 1, written
    assert written[0].diff == {"member": ids["bob"], "from": "member", "to": "tutor"}
    assert [r.diff.get("role") for r in rows(central, "group.member_added")] == ["tutor", "member"]

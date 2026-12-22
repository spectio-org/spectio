"""Run sharing and admin-managed groups (P4 plan §1, §4; T5 Lot 4): only an instance admin
creates the groups and sets their memberships; the owner of a run shares it with one of their
groups, the members read it and no one else does, and only the owner changes the shares.

The central-mode app and its personas come from `conftest` (P4 plan §4): alice owns the run,
bob a group member, carol another user, dave the instance admin. `grp_none` names no group, and
an invisible run answers the run family's own 404 (`behind`), so nothing leaks.
"""

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from .conftest import RUNS, behind, launch, not_behind

ADMIN = "/api/v1/admin/groups"


def team_for(central: SimpleNamespace, name: str, members: list[str] | None = None) -> str:
    """A group the admin created, with its members; the group's ID."""
    made = central.clients["dave"].post(ADMIN, json={"name": name, "members": members or []})
    assert made.status_code == 201, made.text
    return str(made.json()["id"])


@pytest.fixture
def team(central: SimpleNamespace) -> str:
    """A group alice and bob belong to, made through the admin API (P4 §1: only an admin does)."""
    return team_for(central, "team", [central.ids["alice"], central.ids["bob"]])


@pytest.fixture
def alice_run(central: SimpleNamespace) -> str:
    """A run alice launched, so one she owns (P4 §1: a run belongs to whoever launched it)."""
    return launch(central.clients["alice"])


# --- Admin-managed groups --------------------------------------------------------------------


def test_groups_are_an_admins_alone(central: SimpleNamespace) -> None:
    """`authz.check_admin`: a user gets 403 everywhere on `/admin/groups`; the admin creates a
    group, lists it, adds and removes a member."""
    c = central.clients
    for name in ("alice", "bob", "carol"):
        refused = c[name].post(ADMIN, json={"name": f"{name}s"})
        assert (refused.status_code, refused.json()["type"]) == (403, "/problems/forbidden"), name
        assert c[name].get(ADMIN).status_code == 403, name
        assert c[name].get(f"{ADMIN}/grp_none").status_code == 403, name
    made = c["dave"].post(ADMIN, json={"name": "team", "members": [central.ids["alice"]]})
    assert made.status_code == 201, made.text
    group = made.json()
    assert group["name"] == "team" and group["source"] == "admin"
    assert group["members"] == [{"principal_id": central.ids["alice"], "role": "member"}]
    assert [g["name"] for g in c["dave"].get(ADMIN).json()["items"]] == ["team"]
    assert c["dave"].get(f"{ADMIN}/{group['id']}").json()["members"] == group["members"]
    # one member at a time, too
    member = f"{ADMIN}/{group['id']}/members/{central.ids['bob']}"
    added = c["dave"].put(member)
    assert added.status_code == 200, added.text
    assert added.json()["principal_id"] == central.ids["bob"]
    assert c["dave"].delete(member).status_code == 204
    assert c["dave"].delete(member).status_code == 404


def test_group_creations_and_memberships_are_checked(central: SimpleNamespace) -> None:
    """A group's name is taken (409), its members must be users (422 on a field), an unknown
    group or user in a path answers 404."""
    c = central.clients
    team_for(central, "team")
    again = c["dave"].post(ADMIN, json={"name": "team"})
    assert (again.status_code, again.json()["type"]) == (409, "/problems/group-exists")
    runner = c["dave"].post(ADMIN, json={"name": "runners", "members": ["rnr_none"]})
    assert (runner.status_code, runner.json()["type"]) == (422, "/problems/validation-failed")
    assert runner.json()["errors"] == [
        {"field": "members.0", "message": "there is no user 'rnr_none'"}
    ]
    assert c["dave"].get(f"{ADMIN}/grp_none").status_code == 404
    assert c["dave"].put(f"{ADMIN}/grp_none/members/{central.ids['alice']}").status_code == 404
    others = team_for(central, "other")
    assert c["dave"].put(f"{ADMIN}/{others}/members/rnr_none").status_code == 404


def test_a_deleted_group_takes_its_shares(
    central: SimpleNamespace, alice_run: str, team: str
) -> None:
    """A share grants nothing without its group: deleting it (admin-only) unshares the runs."""
    c = central.clients
    assert c["alice"].put(f"{RUNS}/{alice_run}/shares/{team}").status_code == 200
    assert c["bob"].get(f"{RUNS}/{alice_run}").status_code == 200
    assert c["dave"].delete(f"{ADMIN}/{team}").status_code == 204
    behind(c["bob"].get(f"{RUNS}/{alice_run}"), alice_run)  # private again
    assert c["alice"].get(f"{RUNS}/{alice_run}/shares").json()["items"] == []
    assert c["dave"].delete(f"{ADMIN}/{team}").status_code == 404


# --- Sharing ---------------------------------------------------------------------------------


def test_the_owner_shares_and_unshares(central: SimpleNamespace, alice_run: str, team: str) -> None:
    """The owner shares the run with a group of hers; the members then read it, the others see
    neither the run nor its shares (404, nothing leaked), and unsharing makes it private."""
    c = central.clients
    shares = f"{RUNS}/{alice_run}/shares"
    assert c["alice"].get(shares).json()["items"] == []
    added = c["alice"].put(f"{shares}/{team}")
    assert added.status_code == 200, added.text
    assert added.json()["group"]["name"] == "team"
    assert [i["group"]["id"] for i in c["alice"].get(shares).json()["items"]] == [team]
    assert c["alice"].put(f"{shares}/{team}").status_code == 200  # idempotent
    not_behind(c["bob"].get(f"{RUNS}/{alice_run}"), alice_run)  # the member reads
    assert c["bob"].get(shares).status_code == 200  # a reader may list the shares
    behind(c["carol"].get(shares), alice_run)  # another user: nothing of it
    assert c["dave"].get(shares).status_code == 200  # an admin reads every run
    assert c["alice"].delete(f"{shares}/{team}").status_code == 204
    behind(c["bob"].get(f"{RUNS}/{alice_run}"), alice_run)  # private again
    assert c["alice"].delete(f"{shares}/{team}").status_code == 404  # already gone


def test_sharing_is_the_owners_alone(central: SimpleNamespace, alice_run: str, team: str) -> None:
    """`authz.check_run`: a member who reads the run may not change its shares (403); a caller
    who cannot see it hears the 404, as if the run did not exist."""
    c = central.clients
    shares = f"{RUNS}/{alice_run}/shares"
    assert c["alice"].put(f"{shares}/{team}").status_code == 200
    others = team_for(central, "carols", [central.ids["carol"]])
    for name in ("bob", "dave"):  # an admin reads the run, and shares only their own
        refused = c[name].put(f"{shares}/{others}")
        assert (refused.status_code, refused.json()["type"]) == (403, "/problems/forbidden"), name
    behind(c["carol"].put(f"{shares}/{others}"), alice_run)


def test_only_a_group_the_owner_belongs_to(central: SimpleNamespace, alice_run: str) -> None:
    """Plan §4: the owner shares with one of their groups only; a group they are no member of
    is 403, an unknown one 404."""
    c = central.clients
    theirs = team_for(central, "bobs", [central.ids["bob"]])
    refused = c["alice"].put(f"{RUNS}/{alice_run}/shares/{theirs}")
    assert (refused.status_code, refused.json()["type"]) == (403, "/problems/forbidden")
    assert c["alice"].get(f"{RUNS}/{alice_run}/shares").json()["items"] == []
    assert c["alice"].put(f"{RUNS}/{alice_run}/shares/grp_none").status_code == 404


def test_single_mode_groups_and_shares(authed_client: TestClient) -> None:
    """Single mode (P4 §0): the implicit user is the admin and owns everything, so the groups
    and shares work on the same tables and nothing else changes."""
    made = authed_client.post(ADMIN, json={"name": "team"})
    assert made.status_code == 201, made.text
    group_id = str(made.json()["id"])
    run_id = launch(authed_client)
    added = authed_client.put(f"{RUNS}/{run_id}/shares/{group_id}")
    assert added.status_code == 200, added.text
    listed = authed_client.get(f"{RUNS}/{run_id}/shares").json()["items"]
    assert [i["group"]["id"] for i in listed] == [group_id]
    assert authed_client.delete(f"{RUNS}/{run_id}/shares/{group_id}").status_code == 204
    assert authed_client.get(f"{RUNS}/{run_id}/shares").json()["items"] == []

"""The catalog's scopes (P4 plan §1, §4; T5 Lot 4): every user adds personal entries, visible
to them alone — an instance admin's list shows none — and admins publish an entry to the shared
catalog, where every user reads it and only the admin writes. The routes of single mode are
untouched (`test_catalog.py`); here only the publish route answers there, on the same file.
"""

from types import SimpleNamespace

from fastapi.testclient import TestClient

from .test_execution_profiles import problem

CAT = "/api/v1/catalog"
ENTRY = {"name": "hello", "engine": "nextflow", "location": "/pipelines/hello"}


def test_personal_entries_are_the_owners_alone(central: SimpleNamespace) -> None:
    """A personal entry is the owner's alone, an admin's list included; `?scope=` answers one
    of the scopes; a same-named personal entry of another user is their own."""
    c = central.clients
    made = c["alice"].post(CAT, json=ENTRY)
    assert made.status_code == 201, made.text
    assert made.json()["label"] is None
    for name in ("bob", "carol", "dave"):
        body = c[name].get(CAT).json()
        assert body["items"] == [] and body["file"] is None, name
        assert c[name].get(f"{CAT}/hello").status_code == 404, name  # not even a trace
        assert [i["name"] for i in c[name].get(f"{CAT}?scope=shared").json()["items"]] == [], name
    assert [i["name"] for i in c["alice"].get(f"{CAT}?scope=personal").json()["items"]] == ["hello"]
    assert c["alice"].get(f"{CAT}/hello").headers["etag"] == made.headers["etag"]
    mine = c["bob"].post(CAT, json={**ENTRY, "label": "Bob's"})
    assert mine.status_code == 201, mine.text  # the name is his too: personal rows, one per owner
    assert c["bob"].get(f"{CAT}/hello").json()["label"] == "Bob's"
    assert c["alice"].get(f"{CAT}/hello").json()["label"] is None
    changed = c["bob"].put(f"{CAT}/hello", json=ENTRY, headers={"If-Match": mine.headers["etag"]})
    assert changed.status_code == 200, changed.text
    assert c["bob"].get(f"{CAT}/hello").json()["label"] is None
    profiled = c["alice"].post(CAT, json={**ENTRY, "name": "bad", "profiles": ["nope"]})
    assert profiled.status_code == 201, profiled.text  # profile names are each runner's (§5.13)


def test_publishing_is_an_admins_alone(central: SimpleNamespace) -> None:
    """Publishing copies one of the admin's personal entries into the shared catalog (owner
    null); a user is 403, an entry that is not the admin's 404, a second publish 409."""
    c = central.clients
    assert c["dave"].post(CAT, json=ENTRY).status_code == 201
    problem(c["alice"].post(f"{CAT}/hello:publish"), 403, "forbidden")
    problem(c["bob"].post(f"{CAT}/none:publish"), 403, "forbidden")
    published = c["dave"].post(f"{CAT}/hello:publish")
    assert published.status_code == 201, published.text
    for name in ("alice", "bob", "carol", "dave"):  # every user reads the shared catalog
        shared = c[name].get(f"{CAT}?scope=shared").json()["items"]
        assert [i["name"] for i in shared] == ["hello"], name
        assert c[name].get(f"{CAT}/hello").status_code == 200, name
    again = c["dave"].post(f"{CAT}/hello:publish")
    assert (again.status_code, again.json()["type"]) == (409, "/problems/catalog-entry-exists")
    nothing = c["dave"].post(f"{CAT}/none:publish")  # a personal entry the admin has none of
    problem(nothing, 404, "not-found")
    assert "personal" in nothing.json()["detail"]


def test_shared_entries_are_written_by_the_admin_alone(central: SimpleNamespace) -> None:
    """A shared entry is readable by all and writable by the admin alone; its ETag moves with
    its writes, `If-Match` guards them as in single mode."""
    c = central.clients
    c["dave"].post(CAT, json=ENTRY)
    published = c["dave"].post(f"{CAT}/hello:publish")
    assert published.status_code == 201, published.text
    changed = {**ENTRY, "label": "Hello"}
    tag = {"If-Match": published.headers["etag"]}
    for name in ("alice", "bob", "carol"):
        response = c[name].put(f"{CAT}/hello", json=changed, headers=tag)
        assert (response.status_code, response.json()["type"]) == (403, "/problems/forbidden"), name
        assert c[name].delete(f"{CAT}/hello", headers=tag).status_code == 403, name
    problem(
        c["dave"].put(f"{CAT}/hello", json=changed, headers={"If-Match": '"0000"'}),
        412,
        "etag-mismatch",
    )
    put = c["dave"].put(f"{CAT}/hello", json=changed, headers=tag)
    assert put.status_code == 200 and put.json()["label"] == "Hello", put.text
    problem(c["dave"].delete(f"{CAT}/hello"), 428, "if-match-required")
    gone = c["dave"].delete(f"{CAT}/hello", headers={"If-Match": put.headers["etag"]})
    assert gone.status_code == 204, gone.text
    problem(c["carol"].get(f"{CAT}/hello"), 404, "not-found")  # unpublished


def test_a_personal_entry_shadows_the_shared_one(central: SimpleNamespace) -> None:
    """`GET /catalog/{name}` and the writes prefer the caller's own entry; with theirs gone the
    shared one answers again."""
    c = central.clients
    assert c["dave"].post(CAT, json=ENTRY).status_code == 201
    assert c["dave"].post(f"{CAT}/hello:publish").status_code == 201
    mine = c["alice"].post(CAT, json={**ENTRY, "label": "Mine"})
    assert mine.status_code == 201, mine.text
    assert c["alice"].get(f"{CAT}/hello").json()["label"] == "Mine"  # hers first
    assert c["bob"].get(f"{CAT}/hello").json()["label"] is None  # the shared one
    assert [i["label"] for i in c["alice"].get(f"{CAT}?scope=personal").json()["items"]] == ["Mine"]
    assert [i["label"] for i in c["alice"].get(f"{CAT}?scope=shared").json()["items"]] == [None]
    assert [i["name"] for i in c["alice"].get(CAT).json()["items"]] == ["hello", "hello"]
    assert (
        c["alice"].delete(f"{CAT}/hello", headers={"If-Match": mine.headers["etag"]}).status_code
        == 204
    )  # her own, the shared one untouched
    assert c["alice"].get(f"{CAT}/hello").json()["label"] is None


def test_single_mode_publishes_on_the_file(authed_client: TestClient) -> None:
    """Single mode (P4 §0): the catalog is the shared `catalog.toml`, so publish answers the
    entry itself — the one status the route declares, nothing created — and nothing else about
    the routes moves (`test_catalog.py` holds the rest)."""
    made = authed_client.post(CAT, json=ENTRY)
    assert made.status_code == 201, made.text
    published = authed_client.post(f"{CAT}/hello:publish")
    assert published.status_code == 201, published.text
    assert published.json()["name"] == "hello"
    assert published.headers["etag"] == made.headers["etag"]
    problem(authed_client.post(f"{CAT}/none:publish"), 404, "not-found")


def test_the_list_says_whose_each_entry_is(central: SimpleNamespace) -> None:
    """Central mode's list tags each item `scope`: `mine` for the caller's own entry, `shared` for
    one an admin published (the picker's badge); single mode's items carry none."""
    c = central.clients
    assert c["dave"].post(CAT, json={**ENTRY, "name": "pub"}).status_code == 201
    assert c["dave"].post(f"{CAT}/pub:publish").status_code == 201
    assert c["alice"].post(CAT, json=ENTRY).status_code == 201
    scopes = {i["name"]: i["scope"] for i in c["alice"].get(CAT).json()["items"]}
    assert scopes == {"hello": "mine", "pub": "shared"}
    assert [i["scope"] for i in c["bob"].get(CAT).json()["items"]] == ["shared"]


def test_single_mode_items_have_no_scope(authed_client: TestClient) -> None:
    assert authed_client.post(CAT, json=ENTRY).status_code == 201
    assert "scope" not in authed_client.get(CAT).json()["items"][0]

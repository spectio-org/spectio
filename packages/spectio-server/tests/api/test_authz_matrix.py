"""The authorization matrix of P4 plan §4 (T5 Lot 1): per route family, what the owner of a
run, a member of a group it is shared with, another user and an instance admin may do — and
that single mode, where one implicit user owns everything, is unchanged.

Central mode is the app built with `SPECTIO_AUTH_MODE=central`; its sessions are bound to a
principal, so this file builds its own clients (`client_for` signs in the implicit user).
Alice owns the run; bob is in the group it is shared with; carol is another user; dave is an
instance admin, who reads every run and changes none but their own (decision 2026-12-22). An
invisible run answers the run family's own 404 (`no run <id>`), so a caller
learns nothing of its existence; a run the caller can see but not change answers 403.
"""

import asyncio
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.routing import APIRoute, iter_route_contexts
from fastapi.testclient import TestClient
from sqlalchemy import insert, select, update

from spectio_server import authz
from spectio_server.auth.middleware import cookie_name
from spectio_server.store.schema import (
    environments,
    group_members,
    groups,
    run_shares,
    runners,
    runs,
    tasks,
    users,
)
from spectio_server.store.writer import Writer

from .conftest import RUNS, behind, launch, not_behind


def end(writer: Writer, run_id: str, state: str = "failed") -> None:
    """The run ended: a state the delete and notification routes take seriously."""
    now = datetime.now(UTC)
    writer.submit(
        lambda conn: conn.execute(
            update(runs)
            .where(runs.c.id == run_id)
            .values(state=state, state_changed_at=now, ended_at=now)
        )
    ).result()


def share(central: SimpleNamespace, run_id: str, member: str = "bob") -> str:
    """Share the run with a group `member` is in; the group's ID, as `can` needs it."""
    now = datetime.now(UTC)
    grp = f"grp_{member}s_team"

    def write(conn: Any) -> None:
        conn.execute(
            insert(groups).values(
                id=grp,
                name=f"{member}s-team",
                source="admin",
                created_at=now,
                created_by=central.ids["dave"],
            )
        )
        conn.execute(
            insert(group_members).values(
                group_id=grp, principal_id=central.ids[member], role="member"
            )
        )
        conn.execute(
            insert(run_shares).values(
                run_id=run_id, group_id=grp, shared_by=central.ids["alice"], created_at=now
            )
        )

    central.writer.submit(write).result()
    return grp


@pytest.fixture
def alice_run(central: SimpleNamespace) -> str:
    """A run alice launched, so one she owns (P4 §1: a run belongs to whoever launched it)."""
    return launch(central.clients["alice"])


def test_single_mode_is_one_user_who_owns_everything() -> None:
    """`can` short-circuits in single mode: the implicit user reads and writes everything,
    exactly as before multi-user; list queries filter nothing."""
    one = authz.Principal(id="usr_implicit", single=True)
    run = authz.Run(id="run_x", owner="someone_else", shared=frozenset())
    assert authz.can(one, "read", run)
    assert authz.can(one, "write", run)
    assert authz.visible_runs(one) is None
    other = authz.Principal(id="usr_other")  # deny by default, no role exception
    assert not authz.can(other, "read", run)
    assert not authz.can(other, "write", run)
    assert not authz.can(other, "launch", run)  # an unknown action is denied
    admin = authz.Principal(id="usr_admin", role="admin")
    assert authz.can(admin, "read", run)  # an admin reads every run
    assert not authz.can(admin, "write", run)  # and changes none but their own


def test_the_read_matrix(central: SimpleNamespace, alice_run: str) -> None:
    """The read families of plan §4: the owner and an instance admin read; another user reads
    nothing of a private run (404, the family's own text); a share lets the group member in."""
    c = central.clients
    read_paths = [
        f"{RUNS}/{alice_run}",
        f"{RUNS}/{alice_run}/logs",
        f"{RUNS}/{alice_run}/graph",
        f"{RUNS}/{alice_run}/provenance",
        f"{RUNS}/{alice_run}/results",
        f"{RUNS}/{alice_run}/ro-crate",
        f"{RUNS}/{alice_run}/processes",
        f"{RUNS}/{alice_run}/stages",
        f"{RUNS}/{alice_run}/tasks",
        f"{RUNS}/{alice_run}:launch-template",
    ]
    for path in read_paths:
        not_behind(c["alice"].get(path), alice_run)  # the owner: the route answers her
        behind(c["carol"].get(path), alice_run)  # another user: nothing of it
        not_behind(c["dave"].get(path), alice_run)  # an admin reads every run
        behind(c["bob"].get(path), alice_run)  # not yet shared: the same nothing
    share(central, alice_run)
    for path in read_paths:
        not_behind(c["bob"].get(path), alice_run)  # the share let the group member in


def test_the_lists_show_only_what_one_may_read(central: SimpleNamespace, alice_run: str) -> None:
    """`GET /runs` and `GET /runs:summary` answer the runs of the caller alone (P4 §4), and
    every run to an instance admin."""
    mine = central.clients["carol"].get(RUNS).json()["items"]
    assert [r["id"] for r in mine if r["id"] == alice_run] == []
    hers = central.clients["alice"].get(RUNS).json()["items"]
    assert [r["id"] for r in hers if r["id"] == alice_run] == [alice_run]
    carol_run = launch(central.clients["carol"])  # her own run is in her lists, not alice's
    assert [
        r["id"]
        for r in central.clients["carol"].get(RUNS).json()["items"]
        if r["id"] in (alice_run, carol_run)
    ] == [carol_run]
    assert [
        r["id"]
        for r in central.clients["alice"].get(RUNS).json()["items"]
        if r["id"] in (alice_run, carol_run)
    ] == [alice_run]
    everyone = {r["id"] for r in central.clients["dave"].get(RUNS).json()["items"]}
    assert {alice_run, carol_run} <= everyone

    def counted(name: str) -> int:
        groups = central.clients[name].get(f"{RUNS}:summary").json()["groups"]
        return sum(g["count"] for g in groups)

    assert counted("carol") == 1
    assert counted("dave") == len(everyone)


def test_task_scoped_routes_check_the_tasks_run(central: SimpleNamespace, alice_run: str) -> None:
    """The task-scoped families (taskfiles, workdir) resolve the task's run and check it: the
    same 404 for a run the caller cannot see, the route's own answer once they can."""
    now = datetime.now(UTC)

    def write(conn: Any) -> None:
        conn.execute(
            insert(tasks).values(
                id="tsk_matrix",
                created_at=now,
                run_id=alice_run,
                process_or_rule="MATRIX",
                tag="S1",
                state="running",
            )
        )

    central.writer.submit(write).result()
    task_paths = [
        "/api/v1/tasks/tsk_matrix/attempts/1/files",
        "/api/v1/tasks/tsk_matrix/attempts/1/workdir",
    ]
    for path in task_paths:
        behind(central.clients["carol"].get(path), alice_run)
        not_behind(central.clients["alice"].get(path), alice_run)
        not_behind(central.clients["dave"].get(path), alice_run)
    share(central, alice_run)
    for path in task_paths:
        not_behind(central.clients["bob"].get(path), alice_run)


def test_the_write_matrix(central: SimpleNamespace, alice_run: str) -> None:
    """The write families of plan §4: only the owner changes a run. A group member who can
    read it, and an admin, are told 403; another user hears the 404, as if it did not exist."""
    c = central.clients
    share(central, alice_run)  # bob reads, but a share grants no write (plan §1)
    assert c["alice"].patch(f"{RUNS}/{alice_run}", json={"pinned": True}).status_code == 200
    for method, path, kwargs in (
        ("patch", f"{RUNS}/{alice_run}", {"json": {"pinned": True}}),
        ("post", f"{RUNS}/{alice_run}:cancel", {}),
        ("post", f"{RUNS}/{alice_run}/external-refs", {"json": {"external_refs": ["a:b/1"]}}),
        ("post", f"{RUNS}/{alice_run}:depictio", {}),
        ("post", f"{RUNS}/{alice_run}:relaunch", {"json": {"mode": "resume"}}),
    ):
        for name in ("bob", "dave"):  # they read it, and change nothing
            refused = c[name].request(method, path, **kwargs)
            said = (refused.status_code, refused.json()["type"])
            assert said == (403, "/problems/forbidden"), (name, path)
        behind(c["carol"].request(method, path, **kwargs), alice_run)


def test_delete_of_a_run_one_cannot_even_see(central: SimpleNamespace, alice_run: str) -> None:
    """`POST /runs:delete` names only the caller's own runs: another user's ID is a missing
    one, the same 404, and the run survives; the owner's delete works as in single mode."""
    end(central.writer, alice_run)  # only an ended run may be deleted
    for name in ("carol", "dave"):  # an admin reads the run, and still deletes only their own
        deleted = central.clients[name].post(f"{RUNS}:delete", json={"ids": [alice_run]})
        behind(deleted, alice_run)
    assert central.clients["alice"].get(f"{RUNS}/{alice_run}").status_code == 200
    gone = central.clients["alice"].post(f"{RUNS}:delete", json={"ids": [alice_run]})
    assert gone.status_code == 200 and gone.json()["deleted"] == [alice_run], gone.text
    behind(central.clients["alice"].get(f"{RUNS}/{alice_run}"), alice_run)  # deleted: same 404


def test_a_launch_belongs_to_whoever_launched_it(central: SimpleNamespace) -> None:
    """`POST /runs` is every signed-in user's: the run it creates is the caller's alone (P4 §1),
    invisible to the other users as any run of hers is."""
    carol_run = launch(central.clients["carol"])
    assert central.clients["carol"].get(f"{RUNS}/{carol_run}").status_code == 200
    behind(central.clients["alice"].get(f"{RUNS}/{carol_run}"), carol_run)


def test_computes_and_cluster_serve_the_callers_own_runner(
    central: SimpleNamespace, alice_run: str
) -> None:
    """The computes and cluster families serve a user's own runner (plan §4): without one the
    answer is 409, an admin's role is no exception, and the owner's client is served."""
    c = central.clients
    for name in ("alice", "bob", "carol", "dave"):
        response = c[name].get("/api/v1/computes")
        assert (response.status_code, response.json()["type"]) == (
            409,
            "/problems/no-runner-connected",
        ), name
        assert c[name].get("/api/v1/cluster/facts").status_code == 409, name

    def give(conn: Any) -> None:
        env = conn.execute(select(environments.c.id).limit(1)).scalar()
        conn.execute(
            insert(runners).values(
                id="rnr_alice",
                environment_id=env,
                principal_id=central.ids["alice"],
                version="0.0.1",
                owner_principal_id=central.ids["alice"],
                created_at=datetime.now(UTC),
                created_by=central.ids["alice"],
            )
        )

    central.writer.submit(give).result()
    assert c["alice"].get("/api/v1/computes").status_code == 200
    # her runner answers for its cluster, and this one never polled: offline
    assert c["alice"].get("/api/v1/cluster/facts").status_code == 503
    assert c["bob"].get("/api/v1/computes").status_code == 409


def test_the_catalog_is_personal_and_shared(central: SimpleNamespace) -> None:
    """The catalog family (plan §4): every user adds personal entries, theirs alone — an
    admin's list shows none; publishing an entry to the shared catalog is an instance admin's,
    and so are its writes. A user's PUT names their own entry first; a shared entry they can
    read but not change answers 403, as a run does."""
    c = central.clients
    entry = {"name": "hello", "engine": "nextflow", "location": "/pipelines/hello"}
    for name in ("alice", "bob", "carol", "dave"):
        assert c[name].get("/api/v1/catalog").json()["items"] == [], name
        assert c[name].get("/api/v1/catalog").json()["file"] is None, name
    made = c["alice"].post("/api/v1/catalog", json=entry)
    assert made.status_code == 201, made.text  # a personal entry, every user's
    for name in ("bob", "carol", "dave"):  # theirs alone, an admin's list included
        assert [i["name"] for i in c[name].get("/api/v1/catalog").json()["items"]] == [], name
    assert [i["name"] for i in c["alice"].get("/api/v1/catalog").json()["items"]] == ["hello"]
    refused = c["alice"].post("/api/v1/catalog/hello:publish")
    assert (refused.status_code, refused.json()["type"]) == (403, "/problems/forbidden")
    own = c["dave"].post("/api/v1/catalog", json=entry)
    assert own.status_code == 201, own.text
    published = c["dave"].post("/api/v1/catalog/hello:publish")
    assert published.status_code == 201, published.text
    for name in ("bob", "carol"):  # every user reads the shared one
        assert [i["name"] for i in c[name].get("/api/v1/catalog").json()["items"]] == ["hello"], (
            name
        )
    # alice's own hello and the shared one: the same name, two rows
    assert [i["name"] for i in c["alice"].get("/api/v1/catalog").json()["items"]] == [
        "hello",
        "hello",
    ]
    assert [i["name"] for i in c["dave"].get("/api/v1/catalog").json()["items"]] == [
        "hello",
        "hello",  # his personal copy and the shared one, the same name, two rows
    ]
    tag = {"If-Match": published.headers["etag"]}
    for name in ("bob", "carol"):  # readable, not writable; alice's own is hers
        response = c[name].put("/api/v1/catalog/hello", json=entry, headers=tag)
        assert (response.status_code, response.json()["type"]) == (403, "/problems/forbidden"), name
        assert c[name].delete("/api/v1/catalog/hello", headers=tag).status_code == 403, name
    changed = c["alice"].put(
        "/api/v1/catalog/hello", json=entry, headers={"If-Match": made.headers["etag"]}
    )
    assert changed.status_code == 200, changed.text  # her own entry
    assert (
        c["alice"]
        .delete("/api/v1/catalog/hello", headers={"If-Match": changed.headers["etag"]})
        .status_code
        == 204
    )
    assert c["bob"].get("/api/v1/catalog/hello").json()["name"] == "hello"  # the shared one back


def test_the_stream_publishes_only_what_one_may_read(
    central: SimpleNamespace, alice_run: str
) -> None:
    """The stream's fan-out filters with `can` (P4 §4): the owner's and the shared group
    member's subscribers get the run's frame, another user's gets silence; a subscriber of
    single mode, as every one of 0.0.1's, gets everything."""
    grp = share(central, alice_run)
    ids = central.ids
    personas = {
        "alice": authz.Principal(id=ids["alice"]),
        "bob": authz.Principal(id=ids["bob"], groups=frozenset({grp})),
        "carol": authz.Principal(id=ids["carol"]),
        "dave": authz.Principal(id=ids["dave"], role="admin"),
        "implicit": authz.Principal(id="usr_implicit", single=True),
    }
    stream = central.app.state.stream

    async def scenario() -> dict[str, list[str]]:
        subs = {name: stream.subscribe(p) for name, p in personas.items()}
        stream.notify({alice_run: {"tsk_matrix"}})
        await stream.flush()
        found = {}
        for name, sub in subs.items():
            frames = []
            while not sub.queue.empty():
                frames.append(sub.queue.get_nowait())
            stream.close(sub)
            found[name] = frames
        return found

    frames = asyncio.run(scenario())
    assert frames["alice"] and alice_run in frames["alice"][0]
    assert frames["bob"] and alice_run in frames["bob"][0]  # the share grants the stream too
    assert frames["dave"] and alice_run in frames["dave"][0]  # an admin reads every run
    assert frames["carol"] == []  # silence: no error, nothing leaked
    assert frames["implicit"] and alice_run in frames["implicit"][0]


@pytest.mark.parametrize("central_stream", [True, False])
def test_a_subscriber_joining_mid_flush_sees_no_run_it_may_not_read(
    central: SimpleNamespace, alice_run: str, central_stream: bool
) -> None:
    """`flush` decides whether to build the runs' owners and shares before it reads them in a
    thread; a central-mode subscriber who joins after that gets no frame of a run it cannot
    read: not with the central flag (the resource is always built), and not without it (a
    frame with no resource goes to single-mode subscribers alone)."""
    stream = central.app.state.stream
    assert stream.central  # the app in central mode builds its stream so
    stream.central = central_stream
    carol = authz.Principal(id=central.ids["carol"])
    joined: list[Any] = []
    publish = stream._publish

    def late(resource: Any, frame: str) -> None:
        if not joined:  # the join happens after the frames are built, before the first publish
            joined.append(stream.subscribe(carol))
        publish(resource, frame)

    stream._publish = late

    async def scenario() -> tuple[list[str], list[str]]:
        implicit = stream.subscribe(authz.Principal(id="usr_implicit", single=True))
        stream.notify({alice_run: {"tsk_matrix"}})
        await stream.flush()
        found = []
        for sub in (implicit, joined[0]):
            found.append([sub.queue.get_nowait() for _ in range(sub.queue.qsize())])
            stream.close(sub)
        return found[0], found[1]

    implicit_frames, carol_frames = asyncio.run(scenario())
    assert implicit_frames and alice_run in implicit_frames[0]
    assert carol_frames == []


def test_notifications_of_only_what_one_may_read(central: SimpleNamespace, alice_run: str) -> None:
    """`/me/notifications` answers the caller's runs alone, and `mark-read` moves the caller's
    own mark, no one else's (P4 §4). An admin's bell keeps to the runs that concern them."""
    end(central.writer, alice_run)  # a failed run is an item
    c = central.clients
    assert [i["run_id"] for i in c["alice"].get("/api/v1/me/notifications").json()["items"]] == [
        alice_run
    ]
    for name in ("carol", "dave"):
        assert c[name].get("/api/v1/me/notifications").json()["items"] == [], name
    up_to = datetime.now(UTC).isoformat()
    marked = c["carol"].post("/api/v1/me/notifications:mark-read", json={"up_to": up_to})
    assert marked.status_code == 200, marked.text
    assert c["carol"].get("/api/v1/me/notifications").json()["unread"] == 0  # her own mark
    assert c["alice"].get("/api/v1/me/notifications").json()["unread"] == 1  # not alice's
    share(central, alice_run)
    assert alice_run in [
        i["run_id"] for i in c["bob"].get("/api/v1/me/notifications").json()["items"]
    ]


def test_a_session_bound_to_no_one_is_refused(central: SimpleNamespace) -> None:
    """Central mode refuses a session that names no principal, or a disabled user (P4 §2):
    the request is unauthenticated, exactly as with no session cookie at all."""
    settings = central.settings
    origin = f"http://127.0.0.1:{settings.port}"
    cookie = cookie_name(f"127.0.0.1:{settings.port}")

    def signed(secret: str) -> TestClient:
        client = TestClient(central.app, base_url=origin, headers={"Origin": origin})
        client.cookies.set(cookie, secret)
        return client

    nobody = signed(central.app.state.sessions.create())  # a session that names no one
    assert nobody.get(RUNS).status_code == 401
    alice = signed(central.app.state.sessions.create(central.ids["alice"]))
    assert alice.get(RUNS).status_code == 200

    def disable(conn: Any) -> None:
        conn.execute(
            update(users)
            .where(users.c.principal_id == central.ids["alice"])
            .values(disabled_at=datetime.now(UTC))
        )

    central.writer.submit(disable).result()
    again = signed(central.app.state.sessions.create(central.ids["alice"]))
    assert again.get(RUNS).status_code == 401


LOT2 = "path and URL confinement to the caller's runner comes in P4 lot 2/3"
SESSION = "session bootstrap: the session middleware exempts it, there is no principal yet"
PUBLIC_AUTH = "public sign-in route: no session yet and no run; the state and nonce guard it"
ALLOWLIST = {  # {path: reason}: the /api routes with no effective `check_*` dependency
    "/api/v1/auth/magic-links:exchange": SESSION,
    "/api/v1/auth/links": SESSION,
    "/api/v1/auth/session:sign-out": SESSION,
    "/api/v1/auth/config": "public: which sign-in methods exist, never a secret or a user",
    "/api/v1/auth/oidc/{provider_id}/login": PUBLIC_AUTH,
    "/api/v1/auth/oidc/{provider_id}/callback": PUBLIC_AUTH,
    "/api/v1/runs": "GET lists `visible_runs`, POST makes the caller the owner: the principal",
    "/api/v1/gates": "lists the gates of `visible_runs` of the principal",
    "/api/v1/runs:activity": "counts `visible_runs` of the principal",
    "/api/v1/runs:summary": "counts `visible_runs` of the principal",
    "/api/v1/performance:summary": "reads the rows of `visible_runs` of the principal",
    "/api/v1/performance/attempts": "reads the rows of `visible_runs` of the principal",
    "/api/v1/performance/facets": "reads the rows of `visible_runs` of the principal",
    "/api/v1/runs:delete": "deletes only runs the principal owns (`owner_principal_id`)",
    "/api/v1/version": "the server's version: no run, no user data",
    "/api/v1/me": "uses the principal directly: it answers the caller's own identity",
    "/api/v1/me/notifications": "uses the principal directly: it lists the caller's runs only",
    "/api/v1/me/notifications:mark-read": "uses the principal directly: the caller's own mark",
    "/api/v1/runners:register-token": "mints a token for the principal's own runner only",
    "/api/v1/runners": "lists the principal's own runners",
    "/api/v1/runners/{runner_id}:revoke": "owner or instance admin: checked in `revoke`",
    "/api/v1/events/stream": "the stream filters each frame with `can` per subscriber",
    "/api/v1/workflows:inspect": LOT2,
    "/api/v1/workflows:graph": LOT2,
    "/api/v1/workflows:source": LOT2,
    "/api/v1/targets:inspect": LOT2,
    "/api/v1/features": LOT2,
    "/api/v1/workflows:revisions": LOT2,
    "/api/v1/me/avatar": "uses the principal directly: the caller's own picture",
    "/api/v1/tokens": "the principal's own tokens only: a session, never a token (auth §3.2)",
    "/api/v1/tokens/{token_id}": "the principal's own token only: another user's answers 404",
    "/api/v1/users/{principal_id}/avatar": "any signed-in user may see it (log 2026-12-01)",
    "/api/v1/registries/{source}": "public catalog lists, the same for every signed-in user",
}


def test_every_api_route_has_a_check_or_an_allowlisted_reason(central: SimpleNamespace) -> None:
    """Deny by default is opt-in per router, so a new router forgets it silently: every
    `/api` route carries a `check_*` dependency (`authz`) or is named in ALLOWLIST with why.
    `check_run` counts only on a path that names a run, a task or a gate: a no-op on others."""
    bare = {}
    for ctx in iter_route_contexts(central.app.routes):
        if (
            not isinstance(ctx.original_route, APIRoute)
            or ctx.path is None
            or ctx.methods is None
            or not ctx.path.startswith("/api/")
        ):
            continue
        run_scoped = any(name in ctx.path for name in ("{run_id}", "{task_id}", "{gate_id}"))
        checked = any(
            (name := getattr(dep.call, "__name__", "")).startswith("check_")
            and (run_scoped or name != "check_run")
            for dep in ctx.dependant.dependencies
        )
        if not checked:
            bare[ctx.path] = sorted(ctx.methods)
    assert bare.keys() == ALLOWLIST.keys(), bare  # an entry no route needs any more is stale


def test_a_browser_without_a_session_is_sent_to_sign_in_in_central_mode(
    central: SimpleNamespace,
) -> None:
    """Central mode: a page opened with no session redirects to the sign-in page, with its path
    as `next`; the API keeps answering the 401 problem."""
    from fastapi.testclient import TestClient

    anon = TestClient(central.app, base_url=str(central.clients["alice"].base_url))
    page = anon.get("/runs/x?tab=results", headers={"Accept": "text/html"}, follow_redirects=False)
    assert page.status_code == 303
    assert page.headers["location"] == "/auth/link?next=%2Fruns%2Fx%3Ftab%3Dresults"
    api = anon.get("/api/v1/runs", headers={"Accept": "text/html"}, follow_redirects=False)
    assert api.status_code == 401


def test_the_sign_in_page_opens_after_the_providers_redirects(central: SimpleNamespace) -> None:
    """Central mode: the callback's redirect to /auth/link arrives cross-site (the navigation went
    through the provider); the static page opens, and other pages stay refused."""
    from fastapi.testclient import TestClient

    anon = TestClient(central.app, base_url=str(central.clients["alice"].base_url))
    cross = {"Sec-Fetch-Site": "cross-site", "Referer": "https://dex.example/"}
    assert anon.get("/auth/link", headers=cross).status_code == 200
    assert anon.get("/api/v1/runs", headers=cross).status_code == 403


def _group_with(central: SimpleNamespace, roles: dict[str, str], gid: str = "grp_lab") -> str:
    """A group holding the named personas with the given roles (`member`, `tutor`)."""
    now = datetime.now(UTC)

    def write(conn: Any) -> None:
        conn.execute(
            insert(groups).values(
                id=gid, name=gid, source="admin", created_at=now, created_by=central.ids["dave"]
            )
        )
        for name, role in roles.items():
            conn.execute(
                insert(group_members).values(
                    group_id=gid, principal_id=central.ids[name], role=role
                )
            )

    central.writer.submit(write).result()
    return gid


def test_a_tutor_reads_the_runs_of_the_groups_members_and_cancels_nothing(
    central: SimpleNamespace, alice_run: str
) -> None:
    """Decision 2026-12-09: `tutor` is a group role that reads every run of the group's members
    (200), writes none (403: visible, not theirs), and reads nothing outside the group (404)."""
    c = central.clients
    # alice is a member of the lab, bob its tutor, carol outside it
    _group_with(central, {"alice": "member", "bob": "tutor"})
    for path in (f"{RUNS}/{alice_run}", f"{RUNS}/{alice_run}/logs", f"{RUNS}/{alice_run}/tasks"):
        not_behind(c["bob"].get(path), alice_run)
        behind(c["carol"].get(path), alice_run)
    for method, path, kwargs in (
        ("post", f"{RUNS}/{alice_run}:cancel", {}),
        ("patch", f"{RUNS}/{alice_run}", {"json": {"pinned": True}}),
        ("post", f"{RUNS}/{alice_run}:relaunch", {"json": {"mode": "resume"}}),
    ):
        refused = c["bob"].request(method, path, **kwargs)
        assert (refused.status_code, refused.json()["type"]) == (403, "/problems/forbidden"), path
    assert alice_run in [r["id"] for r in c["bob"].get(RUNS).json()["items"]]
    assert alice_run not in [r["id"] for r in c["carol"].get(RUNS).json()["items"]]


def test_a_tutor_of_one_group_reads_nothing_of_another(
    central: SimpleNamespace, alice_run: str
) -> None:
    """The tutor of G is not the tutor of H: alice sits in H only, so bob reads nothing of hers;
    and a plain member of her group reads nothing either."""
    c = central.clients
    _group_with(central, {"bob": "tutor"}, gid="grp_g")
    _group_with(central, {"alice": "member", "carol": "member"}, gid="grp_h")
    behind(c["bob"].get(f"{RUNS}/{alice_run}"), alice_run)
    behind(c["carol"].get(f"{RUNS}/{alice_run}"), alice_run)  # a member is no tutor
    assert alice_run not in [r["id"] for r in c["bob"].get(RUNS).json()["items"]]


def test_removing_the_tutor_row_ends_the_reach(central: SimpleNamespace, alice_run: str) -> None:
    """The principal is rebuilt per request: a demoted tutor learns nothing of the run (404)."""
    c = central.clients
    gid = _group_with(central, {"alice": "member", "bob": "tutor"})
    not_behind(c["bob"].get(f"{RUNS}/{alice_run}"), alice_run)
    central.writer.submit(
        lambda conn: conn.execute(
            update(group_members)
            .where(
                group_members.c.group_id == gid, group_members.c.principal_id == central.ids["bob"]
            )
            .values(role="member")
        )
    ).result()
    behind(c["bob"].get(f"{RUNS}/{alice_run}"), alice_run)


def test_can_and_visible_runs_know_the_tutor() -> None:
    run = authz.Run(
        id="run_x", owner="usr_a", shared=frozenset(), owner_groups=frozenset({"grp_g"})
    )
    tutor = authz.Principal(id="usr_t", groups=frozenset({"grp_g"}), tutor_of=frozenset({"grp_g"}))
    assert authz.can(tutor, "read", run)
    assert not authz.can(tutor, "write", run)
    elsewhere = authz.Principal(id="usr_t", tutor_of=frozenset({"grp_h"}))
    assert not authz.can(elsewhere, "read", run)

"""Runner binding and the outgoing channel (P4 plan §3; T5 Lot 3).

Alice and bob each own a run and one runner on a login node; the runner is the HTTP client below,
with only its credential: no session, no Origin. What is tested is that a credential acts for its
own user alone (polls, replies, events, cursors, file reads), that a registration token is used
once and revoked with its runner, that the runner confines what it reads (`..` and symlinks
refused, by the server's check and again by the runner), and that an offline runner is `503
runner-offline`, never a hang.
"""

import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select, update

from spectio.computes import runner_view
from spectio.config import Settings
from spectio.runner import channel
from spectio_server.app import create_app
from spectio_server.auth.middleware import cookie_name
from spectio_server.store.schema import (
    audit_log,
    principals,
    runner_commands,
    runner_credentials,
    runners,
    users,
)
from spectio_server.store.writer import Writer

from ..api.conftest import ENGINE_VERSIONS, SYNTHETIC, QuietEngine, settled

RUNS = "/api/v1/runs"
REGISTER = "/api/v1/runners:register-token"


class Person:
    """A signed-in user (the browser) and their runner (a client that holds a credential)."""

    def __init__(self, central: SimpleNamespace, name: str) -> None:
        self.name = name
        self.id = f"usr_{name}"
        origin = central.origin
        self.browser = TestClient(central.app, base_url=origin, headers={"Origin": origin})
        self.browser.cookies.set(central.cookie, central.app.state.sessions.create(self.id))
        self.runner = TestClient(central.app, base_url=origin)  # no cookie, no Origin
        self.credential = ""
        self.runner_id = ""
        self.run_id = ""
        self.central = central
        self.view: dict[str, Any] | None = None  # what this runner says of its computes
        self.cluster: dict[str, Any] | None = None  # and of its cluster; None: an old runner

    @contextmanager
    def answering(self) -> Iterator[None]:
        """The runner polling while the block runs: it answers for its computes."""
        channel_ = self.central.app.state.channel
        stop = threading.Event()

        def serve() -> None:
            while not stop.is_set():
                channel_.seen(self.runner_id)
                for request in channel_.take(self.runner_id):
                    answer: dict[str, Any] = {"ok": False, "error": "not-allowed"}
                    if request.op == "computes":
                        view = self.view or runner_view(self.central.settings)
                        answer = {"ok": True, "result": view}
                    elif request.op == "cluster" and self.cluster is not None:
                        answer = {"ok": True, "result": self.cluster}
                    elif request.op in ("pipeline", "prove"):  # the runner's own answer
                        body = {"op": request.op, "run_id": request.run_id, "args": request.args}
                        runs_root = self.central.settings.runs_root
                        answer = channel.answer_request(runs_root, body)
                    channel_.answer(self.runner_id, request.id, answer)
                stop.wait(0.01)

        channel_.seen(self.runner_id)
        thread = threading.Thread(target=serve, daemon=True)
        thread.start()
        try:
            yield
        finally:
            stop.set()
            thread.join(5)

    def connect(self, runner_id: str | None = None) -> dict[str, Any]:
        """The Profile button, then `spectio runner connect`."""
        minted = self.browser.post(REGISTER, json={"runner_id": runner_id})
        assert minted.status_code == 201, minted.text
        token = minted.json()["token"]
        answer = self.runner.post(
            "/runner/connect",
            json={"token": token, "version": "0.0.1", "host": "login1", "unix_groups": ["lab"]},
        )
        assert answer.status_code == 200, answer.text
        self.credential = answer.json()["credential"]
        self.runner_id = answer.json()["runner_id"]
        return dict(answer.json())

    def auth(self, credential: str | None = None) -> dict[str, str]:
        return {"Authorization": f"Bearer {credential or self.credential}"}

    def poll(self, wait: float = 0) -> dict[str, Any]:
        response = self.runner.get(f"/runner/poll?wait={wait}", headers=self.auth())
        assert response.status_code == 200, response.text
        return dict(response.json())

    def launch(self) -> str:
        body = {"workflow": {"location": str(SYNTHETIC / "nextflow"), "engine": "nextflow"}}
        with self.answering():
            response = settled(self.browser, self.browser.post(RUNS, json=body))
        assert response.status_code == 201, response.text
        self.run_id = str(response.json()["id"])
        return self.run_id


@pytest.fixture
def central(settings: Settings, writer: Writer, monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    monkeypatch.setenv("SPECTIO_AUTH_MODE", "central")
    app = create_app(settings, writer, web_dir=Path("/nonexistent/web/dist"))
    app.state.engine_versions = lambda: dict(ENGINE_VERSIONS)
    app.state.target_engine = QuietEngine()
    ns = SimpleNamespace(
        app=app,
        writer=writer,
        settings=settings,
        origin=f"http://127.0.0.1:{settings.port}",
        cookie=cookie_name(f"127.0.0.1:{settings.port}"),
    )
    now = datetime.now(UTC)
    for name in ("alice", "bob", "carol"):
        pid = f"usr_{name}"

        def write(conn: Any, pid: str = pid, name: str = name) -> None:
            conn.execute(
                insert(principals).values(
                    id=pid, kind="user", display_name=name, created_at=now, created_by=pid
                )
            )
            conn.execute(
                insert(users).values(principal_id=pid, instance_role="user", created_at=now)
            )

        writer.submit(write).result()
    ns.alice, ns.bob, ns.carol = (Person(ns, n) for n in ("alice", "bob", "carol"))
    return ns


@pytest.fixture
def bound(central: SimpleNamespace) -> SimpleNamespace:
    """Alice and bob: each with a connected runner and a launched run."""
    for person in (central.alice, central.bob):
        person.connect()
        person.launch()
    return central


def rows(central: SimpleNamespace, query: Any) -> list[Any]:
    with central.writer.engine.connect() as conn:
        return list(conn.execute(query))


def audited(central: SimpleNamespace, action: str) -> int:
    return len(rows(central, select(audit_log).where(audit_log.c.action == action)))


def command_of(central: SimpleNamespace, run_id: str) -> Any:
    found = rows(central, select(runner_commands).where(runner_commands.c.run_id == run_id))
    assert len(found) == 1
    return found[0]


# registration


def test_a_registration_token_binds_a_runner_to_its_user(central: SimpleNamespace) -> None:
    alice = central.alice
    answer = alice.connect()
    assert answer["credential"].startswith("spectio-rnr_")
    row = rows(central, select(runners).where(runners.c.id == answer["runner_id"]))[0]
    assert row.owner_principal_id == alice.id
    assert (row.host, row.version, row.unix_groups, row.status) == (
        "login1",
        "0.0.1",
        ["lab"],
        "connected",
    )
    stored = rows(central, select(runner_credentials.c.digest, runner_credentials.c.kind))
    assert all(len(r.digest) == 32 for r in stored)  # a SHA-256, never the secret
    assert all(answer["credential"].encode() not in bytes(r.digest) for r in stored)
    assert audited(central, "runner.register-token") == 1
    assert audited(central, "runner.connect") == 1


def test_a_registration_token_is_used_once(central: SimpleNamespace) -> None:
    token = central.alice.browser.post(REGISTER, json={}).json()["token"]
    body = {"token": token, "version": "0.0.1", "host": "h", "unix_groups": []}
    assert central.alice.runner.post("/runner/connect", json=body).status_code == 200
    again = central.bob.runner.post("/runner/connect", json=body)  # whoever replays it
    assert again.status_code == 401
    assert again.json()["type"] == "/problems/invalid-registration"
    assert audited(central, "runner.connect-refused") == 1


def test_an_expired_or_unknown_token_fails(central: SimpleNamespace) -> None:
    token = central.alice.browser.post(REGISTER, json={}).json()["token"]

    def expire(conn: Any) -> None:
        conn.execute(update(runner_credentials).values(expires_at=datetime(2020, 1, 1, tzinfo=UTC)))

    central.writer.submit(expire).result()
    for candidate in (token, "spectio-reg_nothing", ""):
        body: dict[str, Any] = {"token": candidate, "unix_groups": []}
        assert central.alice.runner.post("/runner/connect", json=body).status_code == 401


def test_a_revoked_registration_token_fails(central: SimpleNamespace) -> None:
    alice = central.alice
    minted = alice.browser.post(REGISTER, json={}).json()
    revoked = alice.browser.post(f"/api/v1/runners/{minted['runner_id']}:revoke")
    assert revoked.status_code == 204
    body = {"token": minted["token"], "unix_groups": []}
    assert alice.runner.post("/runner/connect", json=body).status_code == 401


def test_a_registration_token_is_not_a_runner_credential(central: SimpleNamespace) -> None:
    token = central.alice.browser.post(REGISTER, json={}).json()["token"]
    poll = central.alice.runner.get("/runner/poll", headers=central.alice.auth(token))
    assert poll.status_code == 401


def test_a_user_cannot_mint_a_token_for_another_users_runner(bound: SimpleNamespace) -> None:
    stolen = bound.carol.browser.post(REGISTER, json={"runner_id": bound.alice.runner_id})
    assert stolen.status_code == 404
    assert audited(bound, "runner.register-refused") == 1


def test_a_reconnect_rotates_the_credential(bound: SimpleNamespace) -> None:
    alice = bound.alice
    old = alice.credential
    alice.connect(runner_id=alice.runner_id)
    assert alice.credential != old
    assert alice.runner.get("/runner/poll", headers=alice.auth(old)).status_code == 401
    assert alice.poll() is not None


def test_only_the_owner_or_an_admin_revokes_a_runner(bound: SimpleNamespace) -> None:
    alice, bob = bound.alice, bound.bob
    assert bob.browser.post(f"/api/v1/runners/{alice.runner_id}:revoke").status_code == 404
    assert alice.runner.get("/runner/poll", headers=alice.auth()).status_code == 200
    assert alice.browser.post(f"/api/v1/runners/{alice.runner_id}:revoke").status_code == 204
    assert alice.runner.get("/runner/poll", headers=alice.auth()).status_code == 401
    assert bob.runner.get("/runner/poll", headers=bob.auth()).status_code == 200


def test_a_disabled_user_s_credential_stops(bound: SimpleNamespace) -> None:
    bound.writer.submit(
        lambda conn: conn.execute(
            update(users)
            .where(users.c.principal_id == bound.alice.id)
            .values(disabled_at=datetime.now(UTC))
        )
    ).result()
    assert bound.alice.runner.get("/runner/poll", headers=bound.alice.auth()).status_code == 401


# deny by default


def test_every_runner_route_but_connect_wants_the_credential(bound: SimpleNamespace) -> None:
    from fastapi.routing import APIRoute, iter_route_contexts

    seen: list[tuple[str, set[str]]] = []
    for ctx in iter_route_contexts(bound.app.routes):
        if (
            not isinstance(ctx.original_route, APIRoute)
            or ctx.path is None
            or ctx.methods is None
            or not ctx.path.startswith("/runner/")
        ):
            continue
        names = {getattr(d.call, "__name__", "") for d in ctx.dependant.dependencies}
        if ctx.path == "/runner/connect":
            continue
        assert "runner_identity" in names, ctx.path
        seen.append((ctx.path, ctx.methods))
    assert len(seen) >= 6
    client = bound.alice.runner
    for path, methods in seen:
        concrete = path.replace("{reply_id}", "x").replace("{launch_id}", "x")
        for method in methods:
            for headers in ({}, {"Authorization": "Bearer nope"}, {"Authorization": "Basic x"}):
                response = client.request(method, concrete, headers=headers, json={})
                assert response.status_code == 401, (method, path, response.text)


def test_the_session_cookie_is_not_a_runner_credential(bound: SimpleNamespace) -> None:
    assert bound.alice.browser.get("/runner/poll").status_code == 401


def test_runner_routes_do_not_exist_in_single_mode(
    settings: Settings, writer: Writer, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("SPECTIO_AUTH_MODE", raising=False)
    app = create_app(settings, writer, web_dir=Path("/nonexistent/web/dist"))
    origin = f"http://127.0.0.1:{settings.port}"
    client = TestClient(app, base_url=origin, headers={"Origin": origin})
    client.cookies.set(cookie_name(f"127.0.0.1:{settings.port}"), app.state.sessions.create())
    assert client.get("/runner/poll").status_code == 404
    assert client.post("/runner/connect", json={"token": "x"}).status_code == 404
    assert client.post(REGISTER, json={}).status_code == 404
    assert not hasattr(app.state, "runner_credentials")


# commands, replies, events


def test_a_credential_polls_only_its_users_commands(bound: SimpleNamespace) -> None:
    alice, bob = bound.alice, bound.bob
    got = alice.poll()
    assert [c["launch"]["run_id"] for c in got["commands"]] == [alice.run_id]
    assert command_of(bound, bob.run_id).state == "pending"  # bob's was not touched
    assert command_of(bound, alice.run_id).runner_id == alice.runner_id
    assert [c["launch"]["run_id"] for c in bob.poll()["commands"]] == [bob.run_id]
    assert alice.poll()["commands"] == []  # leased: not delivered twice


def test_a_poll_of_a_user_with_no_runs_gets_nothing(bound: SimpleNamespace) -> None:
    carol = bound.carol
    carol.connect()
    assert carol.poll() == {"commands": [], "requests": []}


def test_a_reply_to_another_users_command_is_refused(bound: SimpleNamespace) -> None:
    alice, bob = bound.alice, bound.bob
    bob.poll()
    bobs = command_of(bound, bob.run_id)
    alice.poll()
    refused = alice.runner.post(f"/runner/reply/{bobs.id}", json={"ok": True}, headers=alice.auth())
    assert refused.status_code == 403
    assert command_of(bound, bob.run_id).state == "leased"  # not answered
    assert audited(bound, "runner.reply-refused") == 1
    mine = command_of(bound, alice.run_id)
    ok = alice.runner.post(f"/runner/reply/{mine.id}", json={"ok": True}, headers=alice.auth())
    assert ok.status_code == 204
    assert command_of(bound, alice.run_id).state == "done"


def test_a_reply_needs_the_lease_of_this_runner(bound: SimpleNamespace) -> None:
    alice = bound.alice
    pending = command_of(bound, alice.run_id)  # never polled: nobody holds it
    refused = alice.runner.post(
        f"/runner/reply/{pending.id}", json={"ok": True}, headers=alice.auth()
    )
    assert refused.status_code == 403
    assert command_of(bound, alice.run_id).state == "pending"


def launch_of(central: SimpleNamespace, run_id: str) -> str:
    from spectio_server.store.schema import launches

    return str(rows(central, select(launches.c.id).where(launches.c.run_id == run_id))[0].id)


def event_for(run_id: str) -> dict[str, Any]:
    return {
        "v": 1,
        "id": "evt-1",
        "run": run_id,
        "launch": 1,
        "producer": "nf-spectio/1.0.0",
        "seq": 1,
        "time": "2026-11-29T10:00:00Z",
        "type": "nextflow.workflow_started",
        "data": {},
    }


def test_events_for_another_users_run_are_refused(bound: SimpleNamespace) -> None:
    alice, bob = bound.alice, bound.bob
    bobs_launch, alices_launch = launch_of(bound, bob.run_id), launch_of(bound, alice.run_id)

    def send(launch_id: str, events: list[dict[str, Any]]) -> Any:
        return alice.runner.post(
            "/runner/events",
            json={"launch_id": launch_id, "events": events, "cursor": {"a.jsonl": 10}},
            headers=alice.auth(),
        )

    assert send(bobs_launch, []).status_code == 403  # bob's launch
    assert send(bobs_launch, [event_for(bob.run_id)]).status_code == 403
    assert send(alices_launch, [event_for(bob.run_id)]).status_code == 403  # bob's run
    assert audited(bound, "runner.events-refused") == 3
    assert send(alices_launch, []).status_code == 204  # her own
    cursor = alice.runner.get(f"/runner/cursor/{bobs_launch}", headers=alice.auth())
    assert cursor.status_code == 403
    mine = alice.runner.get(f"/runner/cursor/{alices_launch}", headers=alice.auth())
    assert mine.json() == {"cursor": {"a.jsonl": 10}}
    head = {"state": "running", "native_id": "1", "node": None, "exit_code": None, "ended": False}
    assert (
        alice.runner.post(
            f"/runner/head/{bobs_launch}", json=head, headers=alice.auth()
        ).status_code
        == 403
    )
    assert (
        alice.runner.post(
            f"/runner/head/{alices_launch}", json=head, headers=alice.auth()
        ).status_code
        == 204
    )


def test_a_runner_lists_its_users_launches_only(bound: SimpleNamespace) -> None:
    found = bound.alice.runner.get("/runner/launches", headers=bound.alice.auth()).json()
    assert [x["run_id"] for x in found["launches"]] == [bound.alice.run_id]


def test_the_local_runner_of_a_central_server_leases_nothing(bound: SimpleNamespace) -> None:
    from spectio_server.sink import StoreSink

    local = StoreSink(bound.writer, bound.settings.runs_root, central=True)
    assert local.lease_commands() == []
    assert local.active_launches() == []
    assert command_of(bound, bound.alice.run_id).state == "pending"


# file reads


def ask(
    client: TestClient,
    run_id: str,
    path: str,
    headers: dict[str, str] | None = None,
    **params: Any,
) -> Any:
    return client.get(
        f"{RUNS}/{run_id}/runner-file", params={"path": path, **params}, headers=headers
    )


def serving(
    person: Person,
    central: SimpleNamespace,
    call: Callable[[], Any],
    forged: dict[str, Any] | None = None,
) -> tuple[Any, dict[str, Any]]:
    """`call()` in a thread, while this person's runner polls and answers like the real one."""
    box: dict[str, Any] = {}
    thread = threading.Thread(target=lambda: box.update(response=call()))
    # The server marks a runner online on its first poll: `call` must not come before it.
    assert person.poll()["requests"] == []
    thread.start()
    request: dict[str, Any] = {}
    for _ in range(100):
        got = person.poll(wait=0.2)["requests"]
        if got:
            request = got[0]
            break
    reply = channel.answer_request(central.settings.runs_root, request) if request else {}
    reply = forged or reply
    if request:
        posted = person.runner.post(
            f"/runner/reply/{request['id']}", json=reply, headers=person.auth()
        )
        assert posted.status_code == 204, posted.text
    thread.join(10)
    return box["response"], request


def make_files(central: SimpleNamespace, run_id: str) -> None:
    launch = central.settings.runs_root / run_id / "launch"
    (launch / "sub").mkdir(parents=True, exist_ok=True)
    (launch / "out.txt").write_text("hello channel")
    (launch / "sub" / "deep.txt").write_text("deep")
    (launch / "link").symlink_to("/etc/passwd")
    (launch / "dirlink").symlink_to(launch / "sub")


def test_a_file_is_read_through_the_owners_runner(bound: SimpleNamespace) -> None:
    alice = bound.alice
    make_files(bound, alice.run_id)
    response, request = serving(alice, bound, lambda: ask(alice.browser, alice.run_id, "out.txt"))
    assert response.status_code == 200, response.text
    assert response.content == b"hello channel"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert request["op"] == "read"
    deep, _ = serving(alice, bound, lambda: ask(alice.browser, alice.run_id, "sub/deep.txt"))
    assert deep.content == b"deep"
    listing, _ = serving(
        alice,
        bound,
        lambda: alice.browser.get(f"{RUNS}/{alice.run_id}/runner-files"),
    )
    found = {e["name"]: e["type"] for e in listing.json()["entries"]}
    assert (found["out.txt"], found["sub"], found["link"]) == ("file", "dir", "link")


def test_a_file_of_another_users_run_is_not_served(bound: SimpleNamespace) -> None:
    alice, bob = bound.alice, bound.bob
    make_files(bound, bob.run_id)
    # alice asks for bob's run: the run family's own 404, and nothing is queued for any runner
    seen = ask(alice.browser, bob.run_id, "out.txt")
    assert seen.status_code == 404
    assert bound.app.state.channel.take(bob.runner_id) == []
    assert bound.app.state.channel.take(alice.runner_id) == []


def test_a_request_queued_for_bob_is_not_taken_nor_answered_by_alice(
    bound: SimpleNamespace,
) -> None:
    alice, bob = bound.alice, bound.bob
    make_files(bound, bob.run_id)
    bob.poll()  # bob's runner is online
    box: dict[str, Any] = {}
    thread = threading.Thread(
        target=lambda: box.update(response=ask(bob.browser, bob.run_id, "out.txt"))
    )
    thread.start()
    queue = None
    for _ in range(200):  # alice polls too: she gets none of it
        assert alice.poll()["requests"] == []
        queue = bound.app.state.channel._queue.get(bob.runner_id)
        if queue:
            break
        time.sleep(0.01)
    assert queue
    request_id = queue[0].id
    forged = alice.runner.post(
        f"/runner/reply/{request_id}",
        json={"ok": True, "result": {"data_b64": "Zm9yZ2Vk", "size": 6}},
        headers=alice.auth(),
    )
    assert forged.status_code == 403
    assert audited(bound, "runner.reply-refused") == 1
    got = bob.poll(wait=2)["requests"]
    assert [r["id"] for r in got] == [request_id]
    reply = channel.answer_request(bound.settings.runs_root, got[0])
    assert (
        bob.runner.post(f"/runner/reply/{request_id}", json=reply, headers=bob.auth()).status_code
        == 204
    )
    thread.join(10)
    assert box["response"].content == b"hello channel"  # bob's runner's bytes, not alice's


def test_dot_dot_is_refused_by_the_server_and_by_the_runner(bound: SimpleNamespace) -> None:
    alice = bound.alice
    make_files(bound, alice.run_id)
    for path in ("../out.txt", "sub/../out.txt", "/etc/passwd", "a//b", "./out.txt", "x\x00y"):
        refused = ask(alice.browser, alice.run_id, path)
        assert refused.status_code == 422, (path, refused.text)
        assert refused.json()["type"] == "/problems/file-not-allowed"
    assert bound.app.state.channel.take(alice.runner_id) == []  # never asked of the runner
    # a runner behind a server that let it through still refuses
    root = bound.settings.runs_root
    for parts in (["..", "out.txt"], ["sub", "..", "out.txt"], ["/etc/passwd"], [""], "out.txt"):
        for root_name in ("launch", "work", "../launch"):
            reply = channel.answer_request(
                root,
                {
                    "id": "req_x",
                    "run_id": alice.run_id,
                    "op": "read",
                    "args": {"root": root_name, "path": parts, "offset": 0, "length": 10},
                },
            )
            assert reply == {"ok": False, "error": "not-allowed"} or reply["error"] == "not-found"
            assert reply["ok"] is False
    escape = channel.answer_request(
        root,
        {
            "id": "req_x",
            "run_id": "../x",
            "op": "read",
            "args": {"root": "launch", "path": ["out.txt"], "offset": 0, "length": 1},
        },
    )
    assert escape == {"ok": False, "error": "not-allowed"}


def test_a_symlink_is_refused_whatever_it_points_at(bound: SimpleNamespace) -> None:
    alice = bound.alice
    make_files(bound, alice.run_id)
    for path in ("link", "dirlink/deep.txt"):
        response, request = serving(alice, bound, partial(ask, alice.browser, alice.run_id, path))
        assert request  # the server passed it on: the runner is what refuses
        assert response.status_code == 422, response.text
        assert response.json()["type"] == "/problems/file-not-allowed"
    missing, _ = serving(alice, bound, lambda: ask(alice.browser, alice.run_id, "nope.txt"))
    assert missing.status_code == 404


def test_a_fifo_and_a_directory_are_not_files(bound: SimpleNamespace) -> None:
    import os

    alice = bound.alice
    make_files(bound, alice.run_id)
    os.mkfifo(bound.settings.runs_root / alice.run_id / "launch" / "pipe")
    for path in ("pipe", "sub"):
        response, _ = serving(alice, bound, partial(ask, alice.browser, alice.run_id, path))
        assert response.status_code == 422


def test_an_offline_runner_is_503_runner_offline(central: SimpleNamespace) -> None:
    alice = central.alice
    alice.connect()
    alice.launch()
    central.app.state.channel._seen.clear()  # the runner stopped polling
    gone = ask(alice.browser, alice.run_id, "out.txt")
    assert gone.status_code == 503
    assert gone.json()["type"] == "/problems/runner-offline"
    alice.connect()  # connected again, but not polling: the server has not seen it
    central.app.state.channel._seen.clear()
    assert ask(alice.browser, alice.run_id, "out.txt").status_code == 503
    assert alice.browser.get(f"{RUNS}/{alice.run_id}/runner-files").status_code == 503


def test_a_runner_that_stops_answering_is_503_not_a_hang(
    bound: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    import spectio_server.files.channel as files_channel

    monkeypatch.setattr(files_channel, "TIMEOUT_S", 0.3)
    monkeypatch.setattr(
        files_channel.ChannelFiles.call, "__defaults__", (0.3,)
    )  # the default timeout is bound at definition
    bound.alice.poll()  # seen, then silent
    started = datetime.now(UTC)
    slow = ask(bound.alice.browser, bound.alice.run_id, "out.txt")
    assert slow.status_code == 503
    assert (datetime.now(UTC) - started).total_seconds() < 5


def test_a_run_shared_with_a_group_is_read_through_the_owners_runner(
    bound: SimpleNamespace,
) -> None:
    """A share grants the read of the run, still served by alice's runner and no other."""
    from spectio_server.store.schema import group_members, groups, run_shares

    now = datetime.now(UTC)

    def write(conn: Any) -> None:
        conn.execute(
            insert(groups).values(
                id="grp_t", name="t", source="admin", created_at=now, created_by=bound.alice.id
            )
        )
        conn.execute(
            insert(group_members).values(
                group_id="grp_t", principal_id=bound.carol.id, role="member"
            )
        )
        conn.execute(
            insert(run_shares).values(run_id=bound.alice.run_id, group_id="grp_t", created_at=now)
        )

    bound.writer.submit(write).result()
    bound.carol.connect()  # carol's own runner is online, and must stay out of it
    make_files(bound, bound.alice.run_id)
    carol_runner_asked = bound.app.state.channel
    response, request = serving(
        bound.alice, bound, lambda: ask(bound.carol.browser, bound.alice.run_id, "out.txt")
    )
    assert response.status_code == 200 and response.content == b"hello channel"
    assert carol_runner_asked.take(bound.carol.runner_id) == []
    assert request["run_id"] == bound.alice.run_id


def test_scripts_and_env_dumps_are_withheld_and_the_wrapper_is_redacted(
    bound: SimpleNamespace,
) -> None:
    alice = bound.alice
    make_files(bound, alice.run_id)
    launch = bound.settings.runs_root / alice.run_id / "launch"
    (launch / ".command.sh").write_text("echo hi\n")
    (launch / ".command.env").write_text("SECRET=1\n")
    (launch / "sub" / ".COMMAND.SH").write_text("echo hi\n")
    (launch / ".command.run").write_text(
        "#!/bin/bash\nexport API_KEY=hunter2\necho done\n\x1b]0;x\x07"
    )
    (launch / ".spectio").mkdir()
    (launch / ".spectio" / "extra.config").write_text("secret = 1\n")
    (launch / ".spectio" / "head.out").write_text("head\n")
    for path in (".command.sh", ".command.env", "sub/.COMMAND.SH", ".spectio/extra.config"):
        refused = ask(alice.browser, alice.run_id, path)  # never asked of the runner
        assert refused.status_code == 422, path
        assert refused.json()["type"] == "/problems/file-not-allowed"
    assert bound.app.state.channel.take(alice.runner_id) == []
    script = ask(alice.browser, alice.run_id, ".command.run", headers={"Sec-Fetch-Dest": "script"})
    assert script.status_code == 422
    wrapper, request = serving(
        alice, bound, lambda: ask(alice.browser, alice.run_id, ".command.run")
    )
    assert wrapper.status_code == 200, wrapper.text
    assert b"hunter2" not in wrapper.content and b"\x1b" not in wrapper.content
    assert b"API_KEY=" in wrapper.content and b"echo done" in wrapper.content
    assert request["args"]["offset"] == 0
    cut, _ = serving(
        alice, bound, lambda: ask(alice.browser, alice.run_id, ".command.run", offset=3, length=4)
    )
    assert cut.content == wrapper.content[3:7]
    assert int(cut.headers["x-spectio-size"]) == len(wrapper.content)
    served, _ = serving(alice, bound, lambda: ask(alice.browser, alice.run_id, ".spectio/head.out"))
    assert served.content == b"head\n"

    def entries(path: str) -> set[str]:
        listed, _ = serving(
            alice,
            bound,
            lambda: alice.browser.get(f"{RUNS}/{alice.run_id}/runner-files", params={"path": path}),
        )
        return {e["name"] for e in listed.json()["entries"]}

    top = entries("")
    assert {".command.run", ".spectio", "out.txt"} <= top
    assert not top & {".command.sh", ".command.env"}
    assert entries(".spectio") == {"head.out"}
    assert entries("sub") == {"deep.txt"}
    deep = alice.browser.get(f"{RUNS}/{alice.run_id}/runner-files", params={"path": ".spectio/x"})
    assert deep.status_code == 422


def test_a_malformed_runner_answer_is_a_502(bound: SimpleNamespace) -> None:
    alice = bound.alice
    make_files(bound, alice.run_id)
    for result in (
        {"data_b64": "!!not base64!!", "size": 3},
        {"data_b64": "aGk=", "size": "many"},
        {"data_b64": "aGk=", "size": [1]},
    ):
        response, _ = serving(
            alice,
            bound,
            lambda: ask(alice.browser, alice.run_id, "out.txt"),
            forged={"ok": True, "result": result},
        )
        assert response.status_code == 502, result


def test_connect_takes_a_small_body(central: SimpleNamespace) -> None:
    big = central.alice.runner.post("/runner/connect", json={"token": "x", "pad": "a" * 70000})
    assert big.status_code == 413
    assert central.alice.runner.post("/runner/connect", json={"token": "x"}).status_code == 401


def test_the_pasted_command_keeps_the_token_out_of_argv(central: SimpleNamespace) -> None:
    minted = central.alice.browser.post(REGISTER, json={}).json()
    assert "--token" not in minted["command"]
    assert minted["command"].startswith(f"SPECTIO_RUNNER_TOKEN={minted['token']} spectio runner")


def test_a_runner_holds_one_poll_and_the_server_a_few(
    bound: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    alice, bob = bound.alice, bound.bob
    channel_state = bound.app.state.channel
    done: dict[str, float] = {}

    def long_poll(name: str, person: Person) -> threading.Thread:
        def run() -> None:
            start = time.monotonic()
            got = person.poll(wait=3)
            done[name] = time.monotonic() - start
            assert got["requests"] == []

        thread = threading.Thread(target=run)
        thread.start()
        return thread

    def live(count: int) -> None:
        for _ in range(200):
            if len(channel_state._polls) == count:
                return
            time.sleep(0.01)
        raise AssertionError("poll not registered")

    alice.poll()  # drain her launch command
    first = long_poll("first", alice)
    live(1)
    second = long_poll("second", alice)  # supersedes: the first returns empty at once
    first.join(2)
    assert not first.is_alive() and done["first"] < 2.5
    assert len(channel_state._polls) == 1
    monkeypatch.setattr("spectio_server.files.channel.POLLS", 1)
    refused = bob.runner.get("/runner/poll?wait=3", headers=bob.auth())
    assert refused.status_code == 429
    second.join(5)
    assert channel_state._polls == {}
    assert bob.poll(wait=0)["commands"]  # a poll with no wait is never refused


def test_pending_file_reads_of_a_runner_are_capped(
    bound: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    alice = bound.alice
    make_files(bound, alice.run_id)
    alice.poll()
    monkeypatch.setattr("spectio_server.files.channel.BACKLOG", 1)
    box: dict[str, Any] = {}
    thread = threading.Thread(
        target=lambda: box.update(response=ask(alice.browser, alice.run_id, "out.txt"))
    )
    thread.start()
    for _ in range(200):
        if bound.app.state.channel._queue.get(alice.runner_id):
            break
        time.sleep(0.01)
    assert ask(alice.browser, alice.run_id, "out.txt").status_code == 429
    got = alice.poll(wait=2)["requests"]
    reply = channel.answer_request(bound.settings.runs_root, got[0])
    alice.runner.post(f"/runner/reply/{got[0]['id']}", json=reply, headers=alice.auth())
    thread.join(10)
    assert box["response"].status_code == 200


def test_browse_lists_through_the_callers_own_runner(bound: SimpleNamespace) -> None:
    """next-wave T4: `GET /paths` in central mode is a `browse` request for the caller's runner,
    never another user's; a path outside that runner's roots is a 403."""
    alice, bob = bound.alice, bound.bob
    response, request = serving(alice, bound, lambda: alice.browser.get("/api/v1/paths"))
    assert response.status_code == 200, response.text
    assert request["op"] == "browse" and response.json()["type"] == "dir"
    assert bound.app.state.channel.take(bob.runner_id) == []
    outside, _ = serving(
        alice, bound, lambda: alice.browser.get("/api/v1/paths", params={"path": "/etc"})
    )
    assert outside.status_code == 403 and outside.json()["type"] == "/problems/path-outside"

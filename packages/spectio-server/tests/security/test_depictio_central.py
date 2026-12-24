"""Sending a run to depictio in central mode (api §13.3, "Whose account"): the real runner client
(`ChannelSink`) over the test app, a stand-in depictio on loopback and a stand-in `depictio-cli`.

What is tested: the project is made in the account of the run's owner, by the email the identity
provider verified; the provisioning key leaves the server for depictio only; the owner's token is
in no database file and no log, and with the storage key only in the runner's private file, gone
after the send; another person's run cannot be sent; and each failure says why.
"""

import json
import logging
import sys
import threading
import time
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import insert, select, update

from spectio.config import DepictioOpts, Settings
from spectio.runner import channel
from spectio.runner.depictio import Failed, Sends, ingest
from spectio.runner.rundir import read_refs, run_paths
from spectio_server import depictio
from spectio_server.auth.provision import provision
from spectio_server.store.schema import identities, users
from spectio_server.store.writer import Writer

from ..api.test_relaunch import end
from .test_runner_binding import RUNS, Person, bound, central

__all__ = ["bound", "central"]  # fixtures

KEY = "the-provisioning-key"
TOKEN = "alices-own-token"  # noqa: S105 - made up
STORAGE = "the-storage-key"
CLI = """\
import json, os, pathlib, stat, sys
here = pathlib.Path(__file__).parent
config = pathlib.Path(os.environ["DEPICTIO_CLI_CONFIG_PATH"])
seen = {
    "argv": sys.argv[1:],
    "config": json.loads(config.read_text()),
    "path": str(config),
    "mode": stat.S_IMODE(config.stat().st_mode),
    "env": sorted(k for k in os.environ if k.startswith(("SPECTIO_", "DEPICTIO_"))),
}
(here / "seen.json").write_text(json.dumps(seen))
kept = pathlib.Path(sys.argv[sys.argv.index("--result-json") + 1])
kept.write_text(json.dumps({
    "project": {"name": "n", "id": "p1"}, "dashboards": [{"title": "QC", "id": "d1"}]
}))
"""


@pytest.fixture
def tool() -> Iterator[SimpleNamespace]:
    """depictio: what it was asked, and `status` to refuse accounts."""
    ns = SimpleNamespace(asked=[], status=200)

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            ns.asked.append((self.path.rsplit("/", 1)[-1], dict(self.headers), body))
            made = {"user_id": "u1", "email": body.get("email"), "token": {"access_token": TOKEN}}
            config = {"api_base_url": "http://elsewhere", "s3_storage": {"root_password": STORAGE}}
            found = made if self.path.endswith("provision_user") else config
            raw = json.dumps(found if ns.status == 200 else {"detail": "no"}).encode()
            self.send_response(ns.status)
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, *args: Any) -> None:
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    ns.url = f"http://127.0.0.1:{server.server_port}"
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield ns
    server.shutdown()
    server.server_close()


@pytest.fixture(autouse=True)
def configured(settings: Settings, tool: SimpleNamespace, monkeypatch: pytest.MonkeyPatch) -> None:
    """Before `central` makes the app."""
    settings.depictio = DepictioOpts(url=tool.url)
    monkeypatch.setenv("SPECTIO_DEPICTIO_PROVISIONING_KEY", KEY)
    monkeypatch.setenv("DEPICTIO_CLI_TOKEN", "someone-elses")
    monkeypatch.setattr(depictio, "STATUS_S", 0.02)


class Wire:
    """`channel.Http` over the test client, which keeps all the server ever said to the runner."""

    def __init__(self, person: Person) -> None:
        self.person, self.said = person, ""

    def call(self, method: str, path: str, body: Any = None, timeout: float = 0) -> Any:
        found = self.person.runner.request(method, path, json=body, headers=self.person.auth())
        self.said += found.text
        if found.status_code >= 400:
            raise channel.ChannelError(found.text, found.status_code)
        return found.json() if found.content else None


class Runner:
    """`spectio runner connect`, polling in a thread until `stop`."""

    def __init__(self, person: Person, runs_root: Path, opts: DepictioOpts) -> None:
        self.wire = Wire(person)
        self.sink = channel.ChannelSink(self.wire, runs_root, [], Sends(opts, runs_root))  # type: ignore[arg-type]
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def _run(self) -> None:
        while not self.stop.is_set():
            self.sink.poll_once(0)
            time.sleep(0.01)


@pytest.fixture
def alice(
    bound: SimpleNamespace,
    writer: Writer,
    settings: Settings,
    tool: SimpleNamespace,
    tmp_path: Path,
) -> Iterator[Any]:
    """Alice signed in with a verified email, her run succeeded, her runner is connected."""
    person = bound.alice
    results = tmp_path / "runner" / "results"
    results.mkdir(parents=True)
    end(writer, settings, person.run_id, "succeeded", results_dir=str(results))

    def signed_in(conn: Any) -> None:
        mine = users.c.principal_id == person.id
        conn.execute(update(users).where(mine).values(email="invited@lab.example"))
        conn.execute(
            insert(identities).values(
                principal_id=person.id, issuer="https://idp", subject="a", email="alice@lab.example"
            )
        )

    writer.submit(signed_in).result()
    (tmp_path / "cli.py").write_text(CLI)
    command = [sys.executable, str(tmp_path / "cli.py")]
    opts = DepictioOpts(command=command, url=tool.url)
    person.connected = Runner(person, tmp_path / "runner", opts)
    until = time.monotonic() + 20
    while not bound.app.state.channel.online(person.runner_id) and time.monotonic() < until:
        time.sleep(0.01)
    yield person
    person.connected.stop.set()
    person.connected.thread.join(10)


def sent(person: Person) -> dict[str, Any]:
    first = person.browser.post(f"{RUNS}/{person.run_id}:depictio")
    assert first.status_code == 202, first.text
    until = time.monotonic() + 20
    while time.monotonic() < until:
        run: dict[str, Any] = person.browser.get(f"{RUNS}/{person.run_id}").json()
        if run["depictio"]["state"] != "sending":
            return run
        time.sleep(0.02)
    raise AssertionError("still sending")


def test_the_owners_runner_sends_in_the_owners_account(
    alice: Any,
    bound: SimpleNamespace,
    tool: SimpleNamespace,
    settings: Settings,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    run = sent(alice)
    assert run["depictio"] == {"state": "sent", "detail": None}
    assert {(r["ref"], r["name"]) for r in run["external_refs"]} == {
        ("depictio:dashboard/d1", "QC"),
        ("depictio:project/p1", "n"),
    }
    assert read_refs(run_paths(settings.runs_root, alice.run_id).run_dir)  # a rebuild keeps them
    (what, headers, body), (then, by, token) = tool.asked
    assert (what, headers["api-key"], body) == (
        "provision_user",
        KEY,
        {"email": "alice@lab.example"},
    )
    assert (then, by["Authorization"]) == ("generate_agent_config", f"Bearer {TOKEN}")
    assert "api-key" not in by and token["user_id"] == "u1"

    seen = json.loads((tmp_path / "cli.py").with_name("seen.json").read_text())
    assert seen["argv"][:2] == ["ingest", str(tmp_path / "runner" / "results")]
    assert seen["config"] == {"api_base_url": tool.url, "s3_storage": {"root_password": STORAGE}}
    assert seen["mode"] == 0o600 and not Path(seen["path"]).exists()
    assert seen["env"] == ["DEPICTIO_CLI_CONFIG_PATH"]  # not the runner's own depictio account

    said = alice.connected.wire.said
    assert TOKEN in said and KEY not in said  # the runner gets the token, never the key
    assert STORAGE not in alice.browser.get(f"{RUNS}/{alice.run_id}").text
    kept = b"".join(p.read_bytes() for p in Path(settings.db_dir or "").rglob("*") if p.is_file())
    assert kept and TOKEN.encode() not in kept and KEY.encode() not in kept
    assert TOKEN not in caplog.text and KEY not in caplog.text


def test_only_the_owner_sends(alice: Any, bound: SimpleNamespace, tool: SimpleNamespace) -> None:
    refused = bound.bob.browser.post(f"{RUNS}/{alice.run_id}:depictio")
    assert refused.status_code in (403, 404)
    assert tool.asked == [] and bound.bob.poll()["requests"] == []


def test_an_email_nobody_verified_opens_no_account(
    alice: Any, writer: Writer, tool: SimpleNamespace
) -> None:
    writer.submit(lambda conn: conn.execute(update(identities).values(email=None))).result()
    found = sent(alice)["depictio"]
    assert found["state"] == "failed" and "no verified email" in found["detail"]
    assert tool.asked == []


def test_a_runner_that_is_not_connected(
    alice: Any, bound: SimpleNamespace, tool: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(bound.app.state.channel, "online", lambda runner_id: False)
    found = sent(alice)["depictio"]
    assert found["state"] == "failed" and "not connected" in found["detail"]
    assert tool.asked == []


@pytest.mark.parametrize(("status", "why"), [(503, "ask its administrator"), (500, "try again")])
def test_depictio_that_opens_no_account(
    alice: Any, tool: SimpleNamespace, status: int, why: str
) -> None:
    tool.status = status
    found = sent(alice)["depictio"]
    assert found["state"] == "failed" and why in found["detail"]


def test_what_the_runner_refuses(
    alice: Any, writer: Writer, settings: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def fails(why: str) -> None:
        found = sent(alice)["depictio"]
        assert found["state"] == "failed" and why in found["detail"], found

    sends = alice.connected.sink.sends
    monkeypatch.setattr(sends, "status", lambda run_id: {"state": "unknown"})
    fails("restarted")
    lie = {"state": "sent", "refs": [{"ref": "labid:dataset/1"}, {"ref": "depictio:project/1"}]}
    monkeypatch.setattr(sends, "status", lambda run_id: lie)
    fails("not one Spectio reads")
    sends.opts.command = []
    fails("[depictio] command")


@pytest.mark.parametrize(
    ("change", "error"),
    [
        ({"results": "/etc"}, "outside"),
        ({"results": ""}, "outside"),  # a root itself, such as the home directory
        ({"url": "https://attacker.example"}, "other-url"),
        ({"results": "link"}, "outside"),
        ({"results": "missing"}, "not-found"),
        ({"url": "http://depictio.example"}, "not-allowed"),  # a token goes over https
        ({"account": None}, "not-allowed"),
    ],
)
def test_the_runner_checks_what_the_server_asks(
    tmp_path: Path, change: dict[str, Any], error: str
) -> None:
    root = Path(tmp_path).resolve()
    (root / "link").symlink_to("/etc")
    (root / "out").mkdir()
    if change.get("results") in ("link", "missing", ""):
        change = {"results": str(root / change["results"])}
    args = {"results": str(root / "out"), "project": "p", "url": "https://d.example", "account": {}}
    sends = Sends(DepictioOpts(command=["/no/such/cli"], url="https://d.example"))
    request = {"run_id": "run_1", "args": {**args, **change}}
    assert channel.start_depictio(sends, request, [str(root)]) == {"ok": False, "error": error}
    assert sends.status("run_1") == {"state": "unknown"}


def test_a_failure_shows_no_secret(tmp_path: Path) -> None:
    (tmp_path / "cli.py").write_text("import sys; print(f'✗ bad key {sys.argv[-1]}'); sys.exit(1)")
    cli = [sys.executable, str(tmp_path / "cli.py")]
    account = {"user": {"token": {"access_token": TOKEN}}, "s3_storage": {"root_password": STORAGE}}
    with pytest.raises(Failed) as failed:
        ingest(DepictioOpts(command=cli), "/r", "p", f"{TOKEN} {STORAGE}", account)
    assert str(failed.value) == "bad key --template=[hidden] [hidden]"


def test_a_runner_that_ends_leaves_nothing(tmp_path: Path) -> None:
    left = tmp_path / "depictio-send-killed"
    left.mkdir()
    (left / "account.yaml").write_text(TOKEN)
    cli = [sys.executable, "-c", "import time; time.sleep(60)"]
    sends = Sends(DepictioOpts(command=cli), tmp_path)
    assert not left.exists()  # of a runner that was killed
    sends.start("run_1", "/r", "p", None, dict)
    until = time.monotonic() + 10
    while not list(tmp_path.glob("depictio-send-*/account.yaml")) and time.monotonic() < until:
        time.sleep(0.02)
    assert list(tmp_path.glob("depictio-send-*"))
    time.sleep(0.3)
    sends.close()
    assert not list(tmp_path.glob("depictio-send-*"))
    assert sends.status("run_1")["state"] == "failed"


def test_a_revoked_runner_is_asked_nothing(alice: Any, tool: SimpleNamespace) -> None:
    revoke = f"/api/v1/runners/{alice.runner_id}:revoke"
    alice.connected.stop.set()
    alice.connected.thread.join(10)
    assert alice.browser.post(revoke).status_code == 204
    found = sent(alice)["depictio"]
    assert found["state"] == "failed" and tool.asked == []


def test_the_email_is_the_last_sign_ins(writer: Writer, central: SimpleNamespace) -> None:
    def email_after(**claims: Any) -> str | None:
        def sign_in(conn: Any) -> Any:
            provision(conn, "https://idp", {"sub": "a", **claims}, ["ann@lab.example"])
            return conn.execute(select(identities.c.email)).scalar()

        return writer.submit(sign_in).result()  # type: ignore[no-any-return]

    assert email_after(email="Ann@lab.example", email_verified=True) == "ann@lab.example"
    assert email_after(email="new@lab.example", email_verified=True) == "new@lab.example"
    assert email_after(email="boss@lab.example", email_verified=False) is None


def test_no_key_no_send(
    settings: Settings, writer: Writer, monkeypatch: pytest.MonkeyPatch
) -> None:
    from spectio_server.app import create_app

    monkeypatch.setenv("SPECTIO_AUTH_MODE", "central")
    monkeypatch.delenv("SPECTIO_DEPICTIO_PROVISIONING_KEY")
    assert create_app(settings, writer).state.depictio is None

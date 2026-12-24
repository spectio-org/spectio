"""`POST /runs/{id}:depictio` (api §13.3), with a stand-in for `depictio-cli` that keeps what it was
called with and answers as the test says."""

import json
import sys
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from spectio.config import DepictioOpts, Settings, write_config
from spectio.refs import ExternalRef
from spectio.runner.rundir import read_refs, run_paths
from spectio_server.depictio import Depictio, _project
from spectio_server.store.writer import Writer

from .conftest import RUNS, client_for, launch
from .test_relaunch import end

CLI = """\
import json, os, pathlib, sys, time
here = pathlib.Path(__file__).parent
with open(here / "calls", "a") as f:
    secrets = sorted(k for k in os.environ if k.startswith("SPECTIO_"))
    f.write(json.dumps([sys.argv[1:], secrets]) + "\\n")
while (here / "hold").exists():
    time.sleep(0.02)
said = json.loads((here / "answer.json").read_text())
print(said["output"])
if said["result"] is not None:
    kept = pathlib.Path(sys.argv[sys.argv.index("--result-json") + 1])
    kept.write_text(json.dumps(said["result"]))
sys.exit(said["code"])
"""
MADE = {
    "status": "success",
    "project": {"name": "n", "id": "6b2b73083332bac028507d10", "url": None},
    "dashboards": [{"title": "QC", "id": "6b2b73083332bac028507d11", "url": None}],
}
BOARD = "depictio:dashboard/6b2b73083332bac028507d11"
PROJECT = "depictio:project/6b2b73083332bac028507d10"


class Cli:
    def __init__(self, at: Path) -> None:
        self.at = at
        (at / "cli.py").write_text(CLI)
        self.command = [sys.executable, str(at / "cli.py")]
        self.answers()

    def answers(self, result: Any = MADE, code: int = 0, output: str = "") -> None:
        said = {"result": result, "code": code, "output": output}
        (self.at / "answer.json").write_text(json.dumps(said))

    def calls(self) -> list[Any]:
        kept = self.at / "calls"
        return [json.loads(x) for x in kept.read_text().splitlines()] if kept.exists() else []


@pytest.fixture
def cli(tmp_path: Path) -> Cli:
    at = tmp_path / "cli"
    at.mkdir()
    return Cli(at)


@pytest.fixture
def on(settings: Settings, writer: Writer, cli: Cli) -> TestClient:
    settings.depictio = DepictioOpts(command=cli.command, timeout_s=20)
    return client_for(settings, writer)


def ended(client: TestClient, writer: Writer, settings: Settings, state: str = "succeeded") -> str:
    run_id = launch(client)
    end(writer, settings, run_id, state, results_dir="/g/out")
    return run_id


def send(client: TestClient, run_id: str) -> Any:
    return client.post(f"{RUNS}/{run_id}:depictio")


def settled(client: TestClient, run_id: str) -> dict[str, Any]:
    until = time.monotonic() + 20
    while time.monotonic() < until:
        run: dict[str, Any] = client.get(f"{RUNS}/{run_id}").json()
        if run["depictio"]["state"] != "sending":
            return run
        time.sleep(0.02)
    raise AssertionError("still sending")


def test_a_succeeded_run_is_sent_and_linked(
    on: TestClient, writer: Writer, settings: Settings, cli: Cli, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SPECTIO_SECRET", "x")
    run_id = ended(on, writer, settings)
    assert on.get(f"{RUNS}/{run_id}").json()["depictio"] == {"state": "ready", "detail": None}
    (cli.at / "hold").touch()
    first = send(on, run_id)
    assert (first.status_code, first.json()["depictio"]["state"]) == (202, "sending")
    assert send(on, run_id).status_code == 200  # a second click starts nothing
    (cli.at / "hold").unlink()
    run = settled(on, run_id)
    assert run["depictio"] == {"state": "sent", "detail": None}
    assert [(r["ref"], r["role"], r["name"]) for r in run["external_refs"]] == [
        (BOARD, "result", "QC"),
        (PROJECT, "result", "n"),
    ]
    assert read_refs(run_paths(settings.runs_root, run_id).run_dir)  # an index rebuild keeps them
    assert send(on, run_id).status_code == 200
    [[argv, secrets]] = cli.calls()
    assert argv[:2] == ["ingest", "/g/out"] and "--update-config" in argv
    assert argv[2] == f"--project={run['name'].replace('/', '-')}"  # it ends with the short ID
    assert not any(a.startswith("--template") for a in argv) and secrets == []


def test_a_page_read_as_the_send_ends_asks_again() -> None:
    """It is never told `sent` without the dashboard's link: it would stop asking (2026-12-24)."""
    refs = [ExternalRef(ref=BOARD, role="result")]
    kept: list[str] = []
    sends = Depictio(DepictioOpts(), lambda *args: (refs, None), lambda *args: None, kept.append)
    sends.start("run_1", "me", "/r", "n", None)
    until = time.monotonic() + 10
    while not kept and time.monotonic() < until:
        time.sleep(0.01)
    assert sends.state("run_1", "succeeded", [])["state"] == "sending"
    assert sends.state("run_1", "succeeded", refs)["state"] == "sent"


def test_a_projects_name_is_one_depictio_finds_again() -> None:
    assert _project("liver", "run_01ABCDEF") == "liver (ABCDEF)"
    assert _project("nf-core/rnaseq-ABCDEF", "run_01ABCDEF") == "nf-core-rnaseq-ABCDEF"
    assert _project("x" * 200, "run_01ABCDEF") == "x" * 150 + " (ABCDEF)"


def test_the_workflows_template_is_named(settings: Settings, writer: Writer, cli: Cli) -> None:
    client = client_for(settings, writer)
    run_id = ended(client, writer, settings)
    name = client.get(f"{RUNS}/{run_id}").json()["workflow"]["name"]
    settings.depictio = DepictioOpts(command=cli.command, templates={name: "spectio/synth/1.0.0"})
    client = client_for(settings, writer)
    assert send(client, run_id).status_code == 202
    settled(client, run_id)
    argv = cli.calls()[0][0]
    assert "--template=spectio/synth/1.0.0" in argv


@pytest.mark.parametrize(
    ("result", "code", "output", "detail"),
    [
        (None, 1, "\x1b[31mNo bundled template matches\x1b[0m", "No bundled template matches"),
        (None, 1, "│ Step 2/8 │\n✗ S3 check failed: no bucket\n╰──╯", "S3 check failed: no bucket"),
        (
            None,
            1,
            "✗ No template. Available: " + "a/b, " * 900,
            ("No template. Available: " + "a/b, " * 900)[:600],
        ),
        (None, 3, "", "depictio-cli ended with code 3 and no output."),
        ({**MADE, "project": {"id": None}}, 1, "sync failed", "sync failed"),
        ({**MADE, "dashboards": []}, 1, "no dashboard", "no dashboard"),
    ],
)
def test_a_failure_says_why_and_can_be_sent_again(
    on: TestClient, writer: Writer, settings: Settings, cli: Cli, result: Any, code: int,
    output: str, detail: str,
) -> None:  # fmt: skip
    cli.answers(result, code, output)
    run_id = ended(on, writer, settings)
    send(on, run_id)
    run = settled(on, run_id)
    assert (run["depictio"], run["external_refs"]) == ({"state": "failed", "detail": detail}, [])
    cli.answers()
    assert send(on, run_id).status_code == 202
    assert settled(on, run_id)["depictio"]["state"] == "sent"


def test_a_dashboard_with_failed_steps_is_linked_and_says_so(
    on: TestClient, writer: Writer, settings: Settings, cli: Cli
) -> None:
    cli.answers({**MADE, "status": "partial"}, 1)
    run_id = ended(on, writer, settings)
    send(on, run_id)
    found = settled(on, run_id)["depictio"]
    assert found["state"] == "sent" and "may be empty" in found["detail"]


def test_a_command_that_hangs_or_is_missing(settings: Settings, writer: Writer, cli: Cli) -> None:
    (cli.at / "hold").touch()
    for command, said in ((cli.command, "did not finish"), (["/no/such/cli"], "cannot be started")):
        settings.depictio = DepictioOpts(command=command, timeout_s=10)
        settings.depictio.timeout_s = 1
        client = client_for(settings, writer)
        run_id = ended(client, writer, settings)
        send(client, run_id)
        found = settled(client, run_id)["depictio"]
        assert found["state"] == "failed" and said in found["detail"]


def test_only_a_run_that_succeeded(on: TestClient, writer: Writer, settings: Settings) -> None:
    run_id = ended(on, writer, settings, "failed")
    assert on.get(f"{RUNS}/{run_id}").json()["depictio"]["state"] == "not-ready"
    refused = send(on, run_id)
    assert (refused.status_code, refused.json()["type"]) == (409, "/problems/run-not-succeeded")


def test_off_unless_a_command_is_set(
    authed_client: TestClient, writer: Writer, settings: Settings
) -> None:
    run_id = ended(authed_client, writer, settings)
    assert authed_client.get(f"{RUNS}/{run_id}").json()["depictio"] is None
    refused = send(authed_client, run_id)
    assert (refused.status_code, refused.json()["type"]) == (409, "/problems/depictio-off")


def test_the_setting_is_kept_in_spectio_toml(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "spectio.toml"
    monkeypatch.setenv("SPECTIO_CONFIG", str(path))
    write_config(Settings(), path)
    assert "depictio" not in path.read_text()
    opts = DepictioOpts(command=["depictio-cli"], templates={"nf-core/rnaseq": "a/b/latest"})
    write_config(Settings(depictio=opts), path)
    assert Settings().depictio == opts

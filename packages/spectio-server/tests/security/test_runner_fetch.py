"""A central launch on a runner that shares no file system with the server (G6, pilot blocker 1):
the command carries the Git URL and the commit the server resolved, the runner checks
`allowed_locations` on the URL, fetches that commit into a folder of its own, and launches it.

The runner here has its own home, data and runs directories, and talks to the server only
through the channel's routes."""

import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import select

from spectio import locations
from spectio.config import Settings
from spectio.runner import channel, loop
from spectio.runner.engines import EngineInfo
from spectio_server.api import git_guard
from spectio_server.api import workflows as wf
from spectio_server.store.schema import runner_commands, runs

from ..api.conftest import SYNTHETIC, settled
from ..api.test_launch import RecordingLauncher
from .test_runner_binding import RUNS, central, rows  # noqa: F401 - `central` is a fixture


def git(*args: str, cwd: Path) -> str:
    argv = ["git", "-c", "user.name=t", "-c", "user.email=t@example.org", "-C", str(cwd), *args]
    return subprocess.run(argv, check=True, capture_output=True, text=True).stdout.strip()


class Http:
    """`channel.Http.call` over the runner's test client."""

    def __init__(self, person: Any) -> None:
        self.person = person

    def call(self, method: str, path: str, body: Any = None, timeout: float = 0, **_: Any) -> Any:
        answer = self.person.runner.request(method, path, json=body, headers=self.person.auth())
        assert answer.status_code < 400, answer.text
        return answer.json() if answer.content else None


@pytest.fixture
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    # file:// stands for the Git host: both sides read the same rules
    monkeypatch.setattr(wf, "GIT_SCHEMES", ("https", "ssh", "file"))
    monkeypatch.setattr(locations, "GIT_SCHEMES", ("https", "ssh", "file"))
    where = tmp_path / "upstream" / "pipeline"
    shutil.copytree(SYNTHETIC / "nextflow", where)
    git("init", "-q", "-b", "main", cwd=where)
    git("add", ".", cwd=where)
    git("commit", "-q", "-m", "first", cwd=where)
    return where


def runner_of(tmp_path: Path, allowed: list[str]) -> Settings:
    base = tmp_path / "login-node"
    for name in ("", "data", "runs"):
        (base / name).mkdir(mode=0o700, exist_ok=True)
    settings = Settings(data_dir=base / "data", runs_root=base / "runs")
    settings.runner.allowed_locations = allowed
    return settings


def launch(server: SimpleNamespace, url: str, monkeypatch: pytest.MonkeyPatch) -> str:
    monkeypatch.setattr(git_guard, "GUARD", None)  # file:// has no host to check
    alice = server.alice
    alice.connect()
    body = {"workflow": {"location": url, "revision": "main", "engine": "nextflow"}}
    with alice.answering():
        response = settled(alice.browser, alice.browser.post(RUNS, json=body))
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def tick(server: SimpleNamespace, settings: Settings, monkeypatch: pytest.MonkeyPatch) -> Any:
    monkeypatch.setattr(loop, "check_engine", lambda e, c: EngineInfo("nextflow", "26.10.4"))
    sink = channel.ChannelSink(Http(server.alice), settings.runs_root)
    sink.poll_once(0)
    launcher = RecordingLauncher()
    loop.RunnerLoop(sink, launcher, settings).tick()
    return launcher


def test_the_runner_fetches_the_commit_the_server_resolved(
    central: SimpleNamespace,  # noqa: F811
    repo: Path,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    url, commit = repo.as_uri(), git("rev-parse", "HEAD", cwd=repo)
    launch(central, url, monkeypatch)
    (command,) = rows(central, select(runner_commands))
    assert (command.payload["location"], command.payload["commit"]) == (url, commit)
    (repo / "later.txt").write_text("after the launch\n")  # the branch moves on
    git("add", ".", cwd=repo)
    git("commit", "-q", "-m", "later", cwd=repo)

    settings = runner_of(tmp_path, [repo.parent.as_uri() + "/"])
    (spec,) = tick(central, settings, monkeypatch).specs

    assert spec.location.is_relative_to(settings.runs_root / ".checkouts")
    assert (spec.location / "main.nf").is_file()
    assert git("rev-parse", "HEAD", cwd=spec.location) == commit
    assert not (spec.location / "later.txt").exists()

    # the next launch of the same URL and commit reuses the folder: nothing is fetched
    shutil.rmtree(repo)
    assert loop.checkout(settings.runs_root, url, commit) == spec.location


@pytest.mark.parametrize(
    "allowed", [["https://github.com/"], ["/"]], ids=["another-host", "a-path-is-no-url"]
)
def test_a_url_outside_allowed_locations_is_not_fetched(
    central: SimpleNamespace,  # noqa: F811
    repo: Path,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    allowed: list[str],
) -> None:
    run_id = launch(central, repo.as_uri(), monkeypatch)
    settings = runner_of(tmp_path, allowed)
    assert tick(central, settings, monkeypatch).specs == []
    assert not (settings.runs_root / ".checkouts").exists()
    (row,) = rows(central, select(runs).where(runs.c.id == run_id))
    assert row.state == "failed" and "allowed_locations" in row.failure["message"]


def test_a_failed_fetch_ends_the_run(
    central: SimpleNamespace,  # noqa: F811
    repo: Path,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    url = repo.as_uri()
    run_id = launch(central, url, monkeypatch)
    shutil.rmtree(repo)  # the runner cannot reach it
    settings = runner_of(tmp_path, [url])
    assert tick(central, settings, monkeypatch).specs == []
    (row,) = rows(central, select(runs).where(runs.c.id == run_id))
    assert row.state == "failed" and "could not fetch" in row.failure["message"]
    assert [p.name for p in (settings.runs_root / ".checkouts").rglob(".*")] == []

"""`spectio runner connect` on a fresh account, up to the first launch: the runs root is made, or
refused, before the one-time token is redeemed, and a runner that cannot launch says so."""

import os
import signal
import stat
from pathlib import Path
from typing import Any

import pytest

from spectio import loginshell
from spectio.cli import runner
from spectio.config import Settings
from spectio.runner import channel
from spectio.runner.engines import NF_SPECTIO_DIR
from spectio.runner.rundir import make_run_dirs


@pytest.fixture
def calls(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """A fresh home, a fake server (the paths the runner calls) and a loop that returns at once."""
    seen: list[str] = []

    def call(self: channel.Http, method: str, path: str, *args: Any, **kwargs: Any) -> Any:
        seen.append(path)
        return {"runner_id": "r1", "credential": "secret"}

    class Loop:
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            pass

        def run(self, stop: Any) -> None:
            stop.set()

    for name in [n for n in os.environ if n.startswith("SPECTIO_")]:
        monkeypatch.delenv(name)
    monkeypatch.setenv("SPECTIO_LOGIN_SHELL_TIMEOUT", "")  # so that pytest restores it
    monkeypatch.delenv("SPECTIO_LOGIN_SHELL_TIMEOUT")
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("SPECTIO_RUNNER_TOKEN", "token")
    monkeypatch.setattr(channel.Http, "call", call)
    monkeypatch.setattr(channel.ChannelSink, "poll_loop", lambda self, stop: None)
    monkeypatch.setattr(runner, "RunnerLoop", Loop)
    monkeypatch.setattr(signal, "signal", lambda *args: None)
    return seen


def connect(settings: Settings) -> int:
    return runner.run_connect("https://spectio.example", settings)


def test_a_fresh_home_gets_a_private_runs_root_that_takes_a_run(calls: list[str]) -> None:
    settings = Settings()
    assert not settings.runs_root.exists()
    assert connect(settings) == 0
    assert calls == ["/runner/connect"]
    assert stat.S_IMODE(settings.runs_root.stat().st_mode) == 0o700
    assert make_run_dirs(settings.runs_root, "run_" + "0" * 26).launch_dir.is_dir()


@pytest.mark.parametrize("given", [None, "45"])
def test_the_engine_checks_get_longer_on_a_runner_unless_the_user_says(
    calls: list[str], monkeypatch: pytest.MonkeyPatch, given: str | None
) -> None:
    if given:
        monkeypatch.setenv("SPECTIO_LOGIN_SHELL_TIMEOUT", given)
    assert connect(Settings()) == 0
    assert loginshell.timeout_s() == float(given or 180)


@pytest.mark.parametrize("fault", ["a-file", "no-parent"])
def test_a_runs_root_that_cannot_be_made_never_reaches_the_server(
    tmp_path: Path, calls: list[str], capsys: pytest.CaptureFixture[str], fault: str
) -> None:
    runs_root = tmp_path / ("runs" if fault == "a-file" else "missing/runs")
    if fault == "a-file":
        runs_root.write_text("")
    assert connect(Settings(runs_root=runs_root)) == 2
    assert calls == []
    assert "the runs root" in capsys.readouterr().out


@pytest.mark.parametrize("able", [False, True])
def test_a_runner_that_cannot_launch_is_warned(
    tmp_path: Path,
    calls: list[str],
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    able: bool,
) -> None:
    bridges = tmp_path / "bridges"
    if able:
        (bridges / NF_SPECTIO_DIR).mkdir(parents=True)
    monkeypatch.setenv("SPECTIO_BRIDGES_DIR", str(bridges))
    monkeypatch.setattr("sys.platform", "linux" if able else "darwin")
    assert connect(Settings()) == 0
    out = capsys.readouterr().out
    assert ("needs Linux" in out) is not able
    assert ("no engine plugins" in out) is not able

"""`spectio --version` (P1 Task 21: tests/packaging/test_wheel.sh checks it on the wheel)."""

from importlib.metadata import version
from pathlib import Path

import pytest
from typer.testing import CliRunner

from spectio.cli.main import app


def test_version() -> None:
    result = CliRunner().invoke(app, ["--version"])
    assert result.exit_code == 0
    assert result.output == f"spectio {version('spectio')}\n"


def test_the_registration_token_is_never_an_argument(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """P4 §3: `runner connect` takes the token from SPECTIO_RUNNER_TOKEN or a hidden prompt."""
    from spectio.cli import runner as cli_runner
    from spectio.config import Settings
    from spectio.runner import channel

    seen: list[str] = []

    def connect(server: str, token: str, *args: object) -> dict[str, str]:
        seen.append(token)
        raise channel.ChannelError("stop")

    monkeypatch.setattr(channel, "connect", connect)
    monkeypatch.setattr(channel, "load", lambda data_dir: None)
    prompts: list[str] = []

    def getpass_stub(prompt: str) -> str:
        prompts.append(prompt)
        return " from-prompt "

    monkeypatch.setattr("spectio.cli.runner.getpass.getpass", getpass_stub)
    settings = Settings(data_dir=tmp_path, runs_root=tmp_path / "runs", executor="local")
    monkeypatch.setenv("SPECTIO_RUNNER_TOKEN", "from-env")
    assert cli_runner.run_connect("https://s.example", settings) == 2
    monkeypatch.delenv("SPECTIO_RUNNER_TOKEN")
    assert cli_runner.run_connect("https://s.example", settings) == 2
    assert (seen, len(prompts)) == (["from-env", "from-prompt"], 1)
    refused = CliRunner().invoke(app, ["runner", "connect", "https://s.example", "--token", "x"])
    assert refused.exit_code == 2

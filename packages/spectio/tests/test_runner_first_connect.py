"""`spectio runner connect` on an account that never ran Spectio: the data directory is made, or
refused, before the one-time token is redeemed."""

import stat
from pathlib import Path
from typing import Any

import pytest

from spectio.runner import channel


@pytest.fixture
def calls(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """A fake server: the paths the runner calls."""
    seen: list[str] = []

    def call(self: channel.Http, method: str, path: str, *args: Any, **kwargs: Any) -> Any:
        seen.append(path)
        return {"runner_id": "r1", "credential": "secret"}

    monkeypatch.setattr(channel.Http, "call", call)
    return seen


def connect(data_dir: Path) -> dict[str, str]:
    return channel.connect("https://spectio.example", "token", data_dir, "0")


def test_no_data_directory_is_made_and_keeps_the_credential(
    tmp_path: Path, calls: list[str]
) -> None:
    data_dir = tmp_path / ".spectio"
    assert channel.load(tmp_path / ".other") is None  # asked before the token prompt
    record = connect(data_dir)
    assert calls == ["/runner/connect"]
    assert stat.S_IMODE(data_dir.stat().st_mode) == 0o700
    assert channel.load(data_dir) == record


@pytest.mark.parametrize("fault", ["others-write", "read-only", "a-file", "no-parent"])
def test_an_unusable_directory_never_reaches_the_server(
    tmp_path: Path, calls: list[str], fault: str
) -> None:
    data_dir = tmp_path / ".spectio"
    if fault == "a-file":
        data_dir.write_text("")
    elif fault == "no-parent":
        data_dir = tmp_path / "missing" / ".spectio"
    else:
        data_dir.mkdir()
        data_dir.chmod(0o777 if fault == "others-write" else 0o500)
    with pytest.raises(channel.ChannelError, match="data directory"):
        connect(data_dir)
    assert calls == []


def test_another_users_directory_never_reaches_the_server(
    tmp_path: Path, calls: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    data_dir = tmp_path / ".spectio"
    data_dir.mkdir(mode=0o700)
    uid = data_dir.stat().st_uid
    monkeypatch.setattr("os.geteuid", lambda: uid + 1)
    with pytest.raises(channel.ChannelError, match="data directory"):
        connect(data_dir)
    assert calls == []

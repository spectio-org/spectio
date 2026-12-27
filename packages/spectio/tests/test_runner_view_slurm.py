"""The runner view's built-in `slurm` compute (api §5.13): a machine without SLURM has no
`sbatch` in its login shell, so the built-in is not offered as usable."""

import subprocess
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from spectio import computes
from spectio.config import Settings, SlurmOpts

NOT_FOUND = "SLURM's `sbatch` was not found on the runner's machine"


@pytest.fixture(autouse=True)
def private_config(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """The computes and profiles files next to a `spectio.toml` under `tmp_path`, and the
    `sbatch` lookup cache empty before and after every test."""
    monkeypatch.setenv("SPECTIO_CONFIG", str(tmp_path / "spectio.toml"))
    computes._sbatch_found.cache_clear()
    yield
    computes._sbatch_found.cache_clear()


def slurm_view(code: int, monkeypatch: pytest.MonkeyPatch) -> tuple[dict, list]:
    """A runner on SLURM whose login-shell lookup of `sbatch` returns `code`; the list
    counts the lookups it made."""
    calls: list = []

    def fake_run(script: str, *args: str, **kw: Any) -> subprocess.CompletedProcess[str]:
        calls.append(script)
        return subprocess.CompletedProcess(("bash", script), code)

    monkeypatch.setattr(computes, "run_login", fake_run)
    settings = Settings(executor="slurm", slurm=SlurmOpts(partition="htc"))
    return computes.runner_view(settings), calls


def test_slurm_builtin_usable_when_sbatch_found(monkeypatch: pytest.MonkeyPatch) -> None:
    """A login shell that finds `sbatch` keeps the built-in usable, and looks once only."""
    view, calls = slurm_view(0, monkeypatch)
    assert view["builtins"][0]["usable"] is True
    assert view["builtins"][0]["unusable_reason"] is None
    assert view["builtins"][1]["usable"] is True  # local is never in question
    computes.runner_view(Settings(executor="slurm"))
    assert calls == ["type -P sbatch"]


def test_slurm_builtin_unusable_when_sbatch_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    """Return code 1, `type -P` found nothing: the built-in slurm goes out unusable."""
    view, _ = slurm_view(1, monkeypatch)
    assert view["builtins"][0]["usable"] is False
    assert view["builtins"][0]["unusable_reason"] == NOT_FOUND
    assert view["builtins"][1]["usable"] is True


def test_slurm_builtin_usable_when_lookup_times_out(monkeypatch: pytest.MonkeyPatch) -> None:
    """Return code 124, `run_login`'s timeout: any code but 1 keeps the built-in usable."""
    view, _ = slurm_view(124, monkeypatch)
    assert view["builtins"][0]["usable"] is True
    assert view["builtins"][0]["unusable_reason"] is None


def test_local_executor_never_looks_up_sbatch(monkeypatch: pytest.MonkeyPatch) -> None:
    """A local runner has no slurm built-in to check, so `run_login` is never called."""

    def refuse(*args: Any, **kw: Any) -> None:
        raise AssertionError("a local executor must not look up sbatch")

    monkeypatch.setattr(computes, "run_login", refuse)
    view = computes.runner_view(Settings(executor="local"))
    assert [b["compute"]["name"] for b in view["builtins"]] == ["local"]
    assert view["builtins"][0]["usable"] is True

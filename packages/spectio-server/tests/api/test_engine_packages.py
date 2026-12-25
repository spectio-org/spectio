# ruff: noqa: F811
"""A launch's `engine_packages` (api §5.7, inbox #265): pinned names only, Snakemake only, sent to
the runner and kept by Resume."""

from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from spectio.config import Settings
from spectio.runner.loop import LaunchPayload
from spectio_server.store.schema import runner_commands
from spectio_server.store.writer import Writer

from .test_config_file import message, nf, pipe, smk  # noqa: F401
from .test_launch import fields, table
from .test_relaunch import end, resume

PACKAGES = ["xdg==6.0.0", "natsort==8.4.0"]
SENT = ["natsort==8.4.0", "xdg==6.0.0"]


def test_engine_packages_sent_and_kept_by_resume(
    authed_client: TestClient,
    pipe: Callable[[str], Path],
    writer: Writer,
    settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # the directory proof reads /proc (Linux); it is `test_relaunch`'s subject, not this one's
    monkeypatch.setattr("spectio_server.api.relaunch.check_dirs", lambda *a: (1, 2))
    found = smk(authed_client, pipe, engine_packages=PACKAGES)
    assert found.status_code == 201, found.text
    (command,) = table(writer, runner_commands)
    assert LaunchPayload.model_validate(command.payload).engine_packages == SENT
    end(writer, settings, found.json()["id"])
    child = resume(authed_client, found.json()["id"])
    assert child.status_code == 201, child.text
    (again,) = [c for c in table(writer, runner_commands) if c.id != command.id]
    assert again.payload["engine_packages"] == SENT


@pytest.mark.parametrize("body", [None, []])
def test_engine_packages_absent_or_empty_sends_nothing(
    authed_client: TestClient,
    pipe: Callable[[str], Path],
    writer: Writer,
    body: Any,
) -> None:
    extra = {} if body is None else {"engine_packages": body}
    assert smk(authed_client, pipe, **extra).status_code == 201
    (command,) = table(writer, runner_commands)
    assert "engine_packages" not in command.payload


@pytest.mark.parametrize(
    "bad",
    [
        "natsort",
        "-r requirements.txt",
        "--index-url=https://example.org",
        "git+https://example.org/x.git",
        "https://example.org/x-1.0.tar.gz",
        "/abs/path==1.0",
        "x @ https://example.org/x.whl",
    ],
)
def test_engine_packages_refused(
    authed_client: TestClient,
    pipe: Callable[[str], Path],
    writer: Writer,
    bad: str,
) -> None:
    found = smk(authed_client, pipe, engine_packages=[bad])
    assert found.status_code == 422, found.text
    assert fields(found) == ["engine_packages"]
    assert "is not name==version" in message(found)
    assert not table(writer, runner_commands)


def test_engine_packages_refused_on_nextflow(
    authed_client: TestClient,
    pipe: Callable[[str], Path],
) -> None:
    found = nf(authed_client, pipe, engine_packages=PACKAGES)
    assert fields(found) == ["engine_packages"]
    assert message(found) == "Only a Snakemake launch takes engine packages"

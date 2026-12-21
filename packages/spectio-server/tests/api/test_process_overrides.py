# ruff: noqa: F811
"""A launch's `process_overrides` (api §5.7, 2026-12-20): a Nextflow process's own values, `422`
on Snakemake, strict selectors, types and bounds, and what the runner is sent."""

from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from spectio.runner.loop import LaunchPayload
from spectio_server.store.schema import runner_commands
from spectio_server.store.writer import Writer

from .test_config_file import message, nf, pipe, smk  # noqa: F401
from .test_launch import fields, table

GOOD = {"NFCORE_SAREK:.*:BWAMEM": {"mem_mib": 8192, "cpus": 4, "time_min": 60}, "FASTQC": {}}


def test_process_overrides_accepted_and_sent(
    authed_client: TestClient, pipe: Callable[[str], Path], writer: Writer
) -> None:
    found = nf(authed_client, pipe, process_overrides=GOOD)
    assert found.status_code == 201, found.text
    (command,) = table(writer, runner_commands)
    assert command.payload["process_overrides"] == GOOD
    sent = LaunchPayload.model_validate(command.payload)
    assert sent.process_overrides is not None
    assert sent.process_overrides["NFCORE_SAREK:.*:BWAMEM"].mem_mib == 8192


def test_process_overrides_empty_sends_nothing(
    authed_client: TestClient, pipe: Callable[[str], Path], writer: Writer
) -> None:
    assert nf(authed_client, pipe, process_overrides={}).status_code == 201
    (command,) = table(writer, runner_commands)
    assert "process_overrides" not in command.payload


@pytest.mark.parametrize(
    ("values", "field"),
    [
        ({"X": {"mem_mib": 0}}, "process_overrides.X.mem_mib"),
        ({"X": {"cpus": 257}}, "process_overrides.X.cpus"),
        ({"X": {"time_min": True}}, "process_overrides.X.time_min"),
        ({"X": {"mem_mib": "60"}}, "process_overrides.X.mem_mib"),
        ({"X": {"mem": 60}}, "process_overrides.X.mem"),
        ({"a'b": {"cpus": 2}}, "process_overrides.a'b.[key]"),
        ({"a b": {"cpus": 2}}, "process_overrides.a b.[key]"),
    ],
)
def test_process_overrides_strict(
    authed_client: TestClient, pipe: Callable[[str], Path], values: Any, field: str
) -> None:
    found = nf(authed_client, pipe, process_overrides=values)
    assert found.status_code == 422, found.text
    assert fields(found) == [field]


def test_process_overrides_refused_on_snakemake(
    authed_client: TestClient, pipe: Callable[[str], Path]
) -> None:
    found = smk(authed_client, pipe, process_overrides=GOOD)
    assert fields(found) == ["process_overrides"]
    assert message(found) == "Only a Nextflow launch overrides a process"

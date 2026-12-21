# ruff: noqa: F811
"""A launch's `set_resources` (api §5.7, 2026-12-20): a Snakemake rule's own values, `422` on
Nextflow and with a workflow profile, strict types and bounds as `default_resources`, and what
the runner is sent."""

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

GOOD = {"gen_index": {"mem_mib": 61_440, "time_min": 30}, "align": {"time_min": 5}}


def test_set_resources_accepted_and_sent(
    authed_client: TestClient,
    pipe: Callable[[str], Path],
    writer: Writer,
) -> None:
    found = smk(authed_client, pipe, set_resources=GOOD)
    assert found.status_code == 201, found.text
    (command,) = table(writer, runner_commands)
    assert command.payload["set_resources"] == GOOD
    sent = LaunchPayload.model_validate(command.payload)
    assert sent.set_resources is not None
    assert sent.set_resources["gen_index"].mem_mib == 61_440


@pytest.mark.parametrize("body", [None, {}])
def test_set_resources_absent_or_empty_sends_nothing(
    authed_client: TestClient,
    pipe: Callable[[str], Path],
    writer: Writer,
    body: Any,
) -> None:
    extra = {} if body is None else {"set_resources": body}
    assert smk(authed_client, pipe, **extra).status_code == 201
    (command,) = table(writer, runner_commands)
    assert "set_resources" not in command.payload


@pytest.mark.parametrize(
    ("values", "field"),
    [
        ({"gen": {"mem_mib": 0}}, "set_resources.gen.mem_mib"),
        ({"gen": {"mem_mib": 4_194_305}}, "set_resources.gen.mem_mib"),
        ({"gen": {"time_min": 43_201}}, "set_resources.gen.time_min"),
        ({"gen": {"time_min": True}}, "set_resources.gen.time_min"),
        ({"gen": {"mem_mib": "60"}}, "set_resources.gen.mem_mib"),
        ({"gen": {"mem_mib": 4.0}}, "set_resources.gen.mem_mib"),
        ({"gen": {"cpus": 2}}, "set_resources.gen.cpus"),
        ({"gen": {"mem": 60}}, "set_resources.gen.mem"),
        ({"bad name": {"time_min": 5}}, "set_resources.bad name.[key]"),
        ({"gen:x": {"time_min": 5}}, "set_resources.gen:x.[key]"),
        ({"gen": 5}, "set_resources.gen"),
    ],
)
def test_set_resources_strict(
    authed_client: TestClient,
    pipe: Callable[[str], Path],
    values: Any,
    field: str,
) -> None:
    found = smk(authed_client, pipe, set_resources=values)
    assert found.status_code == 422, found.text
    assert fields(found) == [field]


def test_set_resources_refused_on_nextflow(
    authed_client: TestClient,
    pipe: Callable[[str], Path],
) -> None:
    found = nf(authed_client, pipe, set_resources=GOOD)
    assert fields(found) == ["set_resources"]
    assert message(found) == "Only a Snakemake launch sets a rule's resources"


def test_set_resources_refused_with_a_workflow_profile(
    authed_client: TestClient,
    pipe: Callable[[str], Path],
) -> None:
    found = smk(authed_client, pipe, profiles=["slurm"], set_resources=GOOD)
    assert fields(found) == ["set_resources"]
    assert message(found) == "The profile slurm sets the resources"

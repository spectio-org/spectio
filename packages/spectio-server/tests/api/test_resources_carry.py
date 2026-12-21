"""A launch's `set_resources` and `process_overrides` after the launch (api §5.7, 2026-12-21):
kept on the run, sent again by a Resume, shown by `GET /runs/{id}` and the launch template, and
the run event of the SLURM memory floor."""

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from spectio.config import Settings
from spectio.runner.loop import LaunchPayload
from spectio_server.api.extras import floor_of
from spectio_server.store.schema import events, runner_commands, runs
from spectio_server.store.writer import Writer

from .test_relaunch import children, end, launch, resume, rows

SET = {"gen_index": {"mem_mib": 61_440, "time_min": 30}, "align": {"time_min": 5}}
OVERRIDES = {"NFCORE_SAREK:.*:BWAMEM": {"mem_mib": 8192, "cpus": 4, "time_min": 60}, "FASTQC": {}}


@pytest.fixture(autouse=True)
def no_process_in_the_run(monkeypatch: pytest.MonkeyPatch) -> None:
    """A Resume looks for processes in /proc, which macOS has not: none runs here."""
    monkeypatch.setattr("spectio.runner.resume.processes_in", lambda path: [])


def child_payload(writer: Writer, child_id: str) -> LaunchPayload:
    (command,) = (c for c in rows(writer, runner_commands) if c.run_id == child_id)
    return LaunchPayload.model_validate(command.payload)


@pytest.mark.parametrize(
    ("engine", "field", "sent", "kept"),
    [
        ("snakemake", "set_resources", SET, SET),
        ("nextflow", "process_overrides", OVERRIDES, {**OVERRIDES, "FASTQC": {}}),
    ],
)
def test_resume_sends_the_values_again(
    authed_client: TestClient,
    writer: Writer,
    settings: Settings,
    synthetic: Path,
    engine: str,
    field: str,
    sent: dict[str, Any],
    kept: dict[str, Any],
) -> None:
    run_id = launch(authed_client, synthetic / engine, engine, profiles=[], **{field: sent})
    end(writer, settings, run_id)

    parent = authed_client.get(f"/api/v1/runs/{run_id}").json()
    assert parent[field] == kept  # GET /runs/{id}
    other = "process_overrides" if field == "set_resources" else "set_resources"
    assert parent[other] is None
    assert parent["resource_notes"] == []

    response = resume(authed_client, run_id)
    assert response.status_code == 201, response.text
    (child,) = children(writer, run_id)
    assert getattr(child_payload(writer, child.id), field) is not None
    assert response.json()[field] == kept
    assert getattr(child, field) == kept


def test_run_without_them_shows_none(
    authed_client: TestClient, synthetic: Path, writer: Writer, settings: Settings
) -> None:
    run_id = launch(authed_client, synthetic / "nextflow", profiles=["local"], process_overrides={})
    found = authed_client.get(f"/api/v1/runs/{run_id}").json()
    assert found["process_overrides"] is None and found["set_resources"] is None
    end(writer, settings, run_id)
    resume(authed_client, run_id)
    (child,) = children(writer, run_id)
    assert "process_overrides" not in child_payload(writer, child.id).model_fields_set


def test_template_carries_them(
    authed_client: TestClient, synthetic: Path, writer: Writer, settings: Settings
) -> None:
    run_id = launch(authed_client, synthetic / "snakemake", "snakemake", set_resources=SET)
    found = authed_client.get(f"/api/v1/runs/{run_id}:launch-template")
    assert found.status_code == 200, found.text
    assert found.json()["set_resources"] == SET


SLURM = {
    "name": "cluster",
    "executor": "slurm",
    "slurm": {"mem_mib": 512},
    "state": "recorded",
}


def test_floor_of_names_what_it_raised() -> None:
    notes = floor_of("snakemake", SLURM, None, {"gen": {"mem_mib": 100}}, None)
    assert notes == [
        "memory raised from 512 to 1024 MiB",
        "rule gen memory raised from 100 to 1024 MiB",
    ]
    assert floor_of("nextflow", SLURM, {"mem_mib": 4096}, None, {"A": {"mem_mib": 0 + 1}}) == [
        "process A memory raised from 1 to 1024 MiB"
    ]
    assert (
        floor_of("nextflow", {**SLURM, "executor": "local", "slurm": None}, None, None, None) == []
    )
    assert floor_of("nextflow", None, None, None, None) == []  # no readable snapshot


def test_floor_event_is_a_note_on_the_run(
    authed_client: TestClient,
    synthetic: Path,
    writer: Writer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        "spectio_server.store.runs.floor_of", lambda *a: ["memory raised from 512 to 1024 MiB"]
    )
    run_id = launch(authed_client, synthetic / "nextflow", profiles=["local"])
    found = authed_client.get(f"/api/v1/runs/{run_id}").json()
    assert found["resource_notes"] == ["memory raised from 512 to 1024 MiB"]
    (event,) = [
        e
        for e in writer.submit(lambda c: c.execute(select(events)).all()).result()
        if e.type == "spectio.run.memory_floor"
    ]
    assert event.run_id == run_id and event.payload == {"notes": found["resource_notes"]}
    (row,) = [r for r in rows(writer, runs) if r.id == run_id]
    assert row.last_seq >= event.seq  # the log's next events follow it

"""`GET /runs/{run_id}/ro-crate`: the run as a Workflow Run RO-Crate (WRROC 0.5 process
profile), JSON-LD, read only."""

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from spectio.config import Settings
from spectio.runner.rundir import make_run_dirs
from spectio_server.store.writer import Writer

from .conftest import add_run
from .test_tokens import bearer, mint

API = "/api/v1"
RUN = "run_01K8T2F1XTVRES0000000000Q1"
FAILED = "run_01K8T2F1XTVRES0000000000Q2"
PROFILE = "https://w3id.org/ro/wfrun/process/0.5"


@pytest.fixture
def results(settings: Settings, writer: Writer) -> Path:
    """A succeeded run with a results directory, and a failed one without."""
    root = make_run_dirs(settings.runs_root, RUN).launch_dir / "results"
    add_run(
        writer,
        settings,
        RUN,
        "my run",
        "succeeded",
        started_at=datetime(2026, 12, 1, 9, 0, tzinfo=UTC),
        ended_at=datetime(2026, 12, 1, 9, 4, tzinfo=UTC),
        results_dir=str(root),
    )
    add_run(
        writer,
        settings,
        FAILED,
        "nope",
        "failed",
        started_at=datetime(2026, 12, 1, 10, 0, tzinfo=UTC),
    )
    root.mkdir()
    return root


def graph(client: TestClient, run_id: str) -> list[dict[str, Any]]:
    """The crate's graph of a 200 answer, with its context and media type checked."""
    found = client.get(f"{API}/runs/{run_id}/ro-crate")
    assert found.status_code == 200, found.text
    assert found.headers["content-type"].startswith("application/ld+json")
    body = found.json()
    assert body["@context"] == "https://w3id.org/ro/crate/1.1/context"
    return body["@graph"]


def by_id(nodes: list[dict[str, Any]], key: str) -> dict[str, Any]:
    return next(node for node in nodes if node["@id"] == key)


def test_a_succeeded_run(authed_client: TestClient, results: Path) -> None:
    """The root dataset conforms to the process profile and mentions the one CreateAction,
    with its status, times, instrument and result."""
    nodes = graph(authed_client, RUN)
    root = by_id(nodes, "./")
    assert root["@type"] == "Dataset"
    assert root["name"] == f"Spectio run {RUN}"
    assert root["conformsTo"] == [{"@id": PROFILE}]
    assert root["mentions"] == {"@id": f"#run-{RUN}"}
    action = by_id(nodes, f"#run-{RUN}")
    assert action["@type"] == "CreateAction"
    assert action["name"] == "my run"
    assert action["actionStatus"] == "CompletedActionStatus"
    assert action["startTime"] == "2026-12-01T09:00:00+00:00"
    assert action["endTime"] == "2026-12-01T09:04:00+00:00"
    instrument = by_id(nodes, action["instrument"]["@id"])
    assert (instrument["@type"], instrument["name"], instrument["version"]) == (
        "SoftwareApplication",
        "lab/nextflow",
        "1.2.0",
    )
    assert action["result"] == [{"@id": "launch/results/"}]  # relative: no server path leaks


def test_a_failed_run(authed_client: TestClient, results: Path) -> None:
    """A failed run answers FailedActionStatus, with no endTime it never set and no result
    when it has no results directory."""
    action = by_id(graph(authed_client, FAILED), f"#run-{FAILED}")
    assert action["actionStatus"] == "FailedActionStatus"
    assert "endTime" not in action and "result" not in action


def test_an_unknown_run(authed_client: TestClient) -> None:
    """An unknown run id answers 404."""
    found = authed_client.get(f"{API}/runs/run_01K8T2F1XTVRES0000000000Q9/ro-crate")
    assert found.status_code == 404


def test_a_read_token_reads(authed_client: TestClient, results: Path) -> None:
    """A bearer with the `runs:read` scope reads the crate, as the runs routes it may."""
    reader = bearer(authed_client, mint(authed_client, "runs:read")["token"])
    assert by_id(graph(reader, RUN), "./")["@type"] == "Dataset"


def test_no_credential_nor_server_path_leaves_in_the_crate(
    authed_client: TestClient, writer: Writer, settings: Settings
) -> None:
    """URL userinfo of the workflow location is dropped, and a results directory outside the
    run's own directory is named by its last component only."""
    run = "run_01K8T2F1XTVRES0000000000Q3"
    add_run(
        writer,
        settings,
        run,
        "git run",
        "succeeded",
        location="https://bot:s3cret-token@git.example.org/lab/pipe.git",
        results_dir="/srv/elsewhere/out",
    )
    found = authed_client.get(f"{API}/runs/{run}/ro-crate")
    assert found.status_code == 200
    assert "s3cret-token" not in found.text and "bot:" not in found.text
    assert "/srv/elsewhere" not in found.text
    nodes = found.json()["@graph"]
    action = by_id(nodes, f"#run-{run}")
    assert action["instrument"] == {"@id": "https://git.example.org/lab/pipe.git"}
    assert by_id(nodes, "https://git.example.org/lab/pipe.git")["@type"] == "SoftwareApplication"
    assert action["result"] == [{"@id": "out/"}]

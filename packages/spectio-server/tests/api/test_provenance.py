"""`GET /runs/{run_id}/provenance` (T2a): the pipeline provenance a run's results record, one
entry per sample folder, read only.

The provenance is written by hand as MosaiCatcher's pipeline would (`<sample>/config/provenance/`
with `invocations.jsonl` and `manifest.json`): two samples, a malformed line, and a folder that
is a link out of the results root, which the confinement never follows.
"""

import json
import os
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from spectio.config import Settings
from spectio.runner.rundir import make_run_dirs
from spectio_server.store.writer import Writer

from .conftest import add_run

RUN = "run_01K8T2F1XTVRES0000000000P1"
NO_RESULTS = "run_01K8T2F1XTVRES0000000000P2"
API = "/api/v1"
UUID = "6f1a3c33-3ed6-4c74-a6ad-be1ea46db33f"


def invocation(
    invocation_id: str,
    status: str,
    start: str,
    end: str | None,
    *,
    container: dict[str, Any] | None = None,
) -> str:
    """One line of `invocations.jsonl`, as the pipeline's provenance writes it."""
    record: dict[str, Any] = {
        "schema_version": "0.1.0",
        "run_id": UUID,
        "invocation_id": invocation_id,
        "status": status,
        "start": start,
        "end": end,
        "pipeline": {"version": "0.5.0", "commit": "18e4c1b"},
        "samples": [],
    }
    if container is not None:
        record["container"] = container
    return json.dumps(record)


def manifest(outputs: list[dict[str, Any]]) -> str:
    """A `manifest.json` with the `outputs` the route answers."""
    return json.dumps({"schema_version": "0.1.0", "run_id": UUID, "outputs": outputs})


def write_sample(root: Path, sample: str, invocations: str, outputs: str) -> None:
    """One sample folder's provenance, as the pipeline writes it."""
    folder = root / sample / "config" / "provenance"
    folder.mkdir(parents=True)
    (folder / "invocations.jsonl").write_text(invocations)
    (folder / "manifest.json").write_text(outputs)


@pytest.fixture
def results(settings: Settings, writer: Writer) -> Path:
    """A run whose results directory exists and is empty, and one without a results directory."""
    paths = make_run_dirs(settings.runs_root, RUN)
    root = paths.launch_dir / "results"
    add_run(writer, settings, RUN, "mosaicatcher", "running", results_dir=str(root))
    add_run(writer, settings, NO_RESULTS, "plain", "running")
    root.mkdir()
    return root


def provenance(client: TestClient, run_id: str = RUN) -> Any:
    return client.get(f"{API}/runs/{run_id}/provenance")


CONTAINER = {"uri": "ghcr.io/mosaicatcher/mosaicatcher:v0.5.0", "digest": "sha256:c0ffee"}


def test_two_samples(authed_client: TestClient, results: Path) -> None:
    """Two samples, one a level below the other, each with its last invocation and outputs."""
    write_sample(
        results,
        "S1",
        (
            invocation("inv-1", "success", "2026-11-28T09:00:00Z", "2026-11-28T09:04:00Z")
            + "\n"
            + invocation(
                "inv-2",
                "success",
                "2026-11-29T08:00:00Z",
                "2026-11-29T08:03:00Z",
                container=CONTAINER,
            )
            + "\n"
        ),
        manifest(
            [
                {"role": "sv-calls", "path": "vcf/S1.vcf.gz", "size": 4096},
                {"role": "stats", "path": "stats/S1.json", "size": 121},
            ]
        ),
    )
    write_sample(
        results,
        "cohort/S2",
        invocation("inv-2", "error", "2026-11-29T08:00:00Z", None) + "\n",
        manifest([{"role": "sv-calls", "path": "vcf/S2.vcf.gz", "size": 4098}]),
    )
    found = provenance(authed_client)
    assert found.status_code == 200, found.text
    assert found.json() == {
        "samples": [
            {
                "sample": "S1",
                "last_invocation": {
                    "run_id": UUID,
                    "invocation_id": "inv-2",
                    "status": "success",
                    "started": "2026-11-29T08:00:00Z",
                    "ended": "2026-11-29T08:03:00Z",
                    "pipeline": {"version": "0.5.0", "commit": "18e4c1b"},
                    "container": {
                        "image": "ghcr.io/mosaicatcher/mosaicatcher:v0.5.0",
                        "digest": "sha256:c0ffee",
                    },
                },
                "invocations": 2,
                "outputs": [
                    {"path": "vcf/S1.vcf.gz", "role": "sv-calls", "size": 4096},
                    {"path": "stats/S1.json", "role": "stats", "size": 121},
                ],
            },
            {
                "sample": "cohort/S2",
                "last_invocation": {
                    "run_id": UUID,
                    "invocation_id": "inv-2",
                    "status": "error",
                    "started": "2026-11-29T08:00:00Z",
                    "ended": None,
                    "pipeline": {"version": "0.5.0", "commit": "18e4c1b"},
                    "container": {"image": None, "digest": None},
                },
                "invocations": 1,
                "outputs": [{"path": "vcf/S2.vcf.gz", "role": "sv-calls", "size": 4098}],
            },
        ]
    }


def test_without_provenance(authed_client: TestClient, results: Path) -> None:
    """A results directory without any provenance answers `{"samples": []}`, never an error."""
    found = provenance(authed_client)
    assert found.status_code == 200, found.text
    assert found.json() == {"samples": []}


def test_no_results_directory_is_404(authed_client: TestClient, results: Path) -> None:
    """A run whose results directory Spectio does not serve, and an unknown run, are 404."""
    response = provenance(authed_client, NO_RESULTS)
    assert response.status_code == 404, response.text
    assert response.json()["type"] == "/problems/not-found"
    assert provenance(authed_client, "run_01K8T2F1XTVRES000000ZZZZZZ").status_code == 404


def test_malformed_lines_and_manifest(authed_client: TestClient, results: Path) -> None:
    """A line that is not JSON, one that is not an object, and a manifest that is not JSON:
    each is skipped with a warning, the answer is still 200."""
    write_sample(
        results,
        "S1",
        (
            invocation("inv-1", "success", "2026-11-28T09:00:00Z", "2026-11-28T09:04:00Z")
            + "\nnot an invocation\n[1, 2]\n"
        ),
        "manifest.json is not this",
    )
    found = provenance(authed_client)
    assert found.status_code == 200, found.text
    body = found.json()
    assert body["samples"] == [
        {
            "sample": "S1",
            "last_invocation": {
                "run_id": UUID,
                "invocation_id": "inv-1",
                "status": "success",
                "started": "2026-11-28T09:00:00Z",
                "ended": "2026-11-28T09:04:00Z",
                "pipeline": {"version": "0.5.0", "commit": "18e4c1b"},
                "container": {"image": None, "digest": None},
            },
            "invocations": 1,
            "outputs": [],
        }
    ]
    assert body["warnings"] == [
        "S1/config/provenance/invocations.jsonl: line 2 is not JSON",
        "S1/config/provenance/invocations.jsonl: line 3 is not an object",
        "S1/config/provenance/manifest.json is not JSON",
    ]


def test_links_out_of_the_results_root_are_ignored(
    authed_client: TestClient, results: Path, tmp_path: Path
) -> None:
    """A sample folder that is a link out of the results root, and a `provenance` that is one,
    are ignored: only the real sample is answered."""
    outside = tmp_path / "elsewhere"  # a `config/provenance` folder of its own
    outside.mkdir()
    (outside / "invocations.jsonl").write_text(
        invocation("inv-1", "success", "2026-11-28T09:00:00Z", None) + "\n"
    )
    (outside / "manifest.json").write_text(manifest([]))
    os.symlink(outside, results / "S2")  # a sample folder that is a link out of the root
    inside = results / "S3" / "config"
    inside.mkdir(parents=True)
    os.symlink(outside, inside / "provenance")  # the same, one level deeper
    write_sample(
        results,
        "S1",
        invocation("inv-1", "success", "2026-11-28T09:00:00Z", None) + "\n",
        manifest([]),
    )
    found = provenance(authed_client)
    assert found.status_code == 200, found.text
    assert [s["sample"] for s in found.json()["samples"]] == ["S1"]

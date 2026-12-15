"""`GET /workflows:inspect`'s `samplesheets` and `readme` (api §5, 2026-12-07): the pipeline
page's Inputs tab and README."""

import os
import shutil
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from spectio_server.api import workflows as wf

DATA = Path(__file__).resolve().parents[1] / "data"
INSPECT = "/api/v1/workflows:inspect"


def inspected(client: TestClient, location: Path) -> dict[str, Any]:
    response = client.get(INSPECT, params={"location": str(location)})
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


def test_nfcore_like_samplesheet_and_readme(authed_client: TestClient) -> None:
    body = inspected(authed_client, DATA / "nfcore_like")
    # `input` names its schema; `evil`'s `../outside.json` is not a plain relative path
    assert set(body["samplesheets"]) == {"input"}
    items = body["samplesheets"]["input"]["items"]
    assert list(items["properties"]) == ["sample", "fastq_1", "fastq_2", "strandedness"]
    assert items["required"] == ["sample", "fastq_1", "strandedness"]
    assert body["readme"].startswith("# nf-core/rnaseq-like\n")


def test_synthetic_samplesheets(authed_client: TestClient, synthetic: Path) -> None:
    nf = inspected(authed_client, synthetic / "nextflow")
    assert list(nf["samplesheets"]["input"]["items"]["properties"]) == [
        "sample",
        "group",
        "replicate",
        "n_reads",
    ]
    assert nf["readme"] is None
    smk = inspected(authed_client, synthetic / "snakemake")
    assert smk["samplesheets"]["samples"]["required"] == ["sample", "group", "replicate", "n_reads"]


def test_unreadable_sheets_are_left_out(authed_client: TestClient, tmp_path: Path) -> None:
    root = tmp_path / "p"
    shutil.copytree(DATA / "nfcore_like", root)
    (root / "assets" / "schema_input.json").write_text("{not json")
    assert inspected(authed_client, root)["samplesheets"] == {"input": None}
    # a symlinked sheet or README is not read (the `_open` walk)
    (root / "assets" / "schema_input.json").unlink()
    os.symlink(
        DATA / "nfcore_like" / "assets" / "schema_input.json", root / "assets" / "schema_input.json"
    )
    (root / "README.md").unlink()
    os.symlink(DATA / "nfcore_like" / "README.md", root / "README.md")
    body = inspected(authed_client, root)
    assert (body["samplesheets"], body["readme"]) == ({"input": None}, None)


def test_large_readme_is_left_out(authed_client: TestClient, tmp_path: Path) -> None:
    root = tmp_path / "p"
    shutil.copytree(DATA / "nfcore_like", root)
    (root / "README.md").write_text("x" * (wf.MAX_README + 1))
    assert inspected(authed_client, root)["readme"] is None

"""Config format and lint (api §5.14; the contract's "Format and lint"): the two routes answer
a Snakemake profile's diagnostics (200), refuse a text over 64 KiB (413) and answer 503
`nextflow-missing` on a machine without nextflow. The Nextflow checks themselves are the
`spectio` package's (`test_configlint.py` there), with the runner injected."""

import pytest
from fastapi.testclient import TestClient

from spectio import configlint

from .test_execution_profiles import problem

API = "/api/v1"
LINT = f"{API}/config:lint"
FORMAT = f"{API}/config:format"
PROFILE = "# the star_align profile\nexecutor: slurm\nset-resources:\n    a:\n        mem_mb: 100\n"


def test_lint_answers_the_diagnostics(authed_client: TestClient) -> None:
    found = authed_client.post(
        LINT, json={"engine": "snakemake", "text": "executor: slurm\nnot-a-real-key: 5\n"}
    )
    assert found.status_code == 200, found.text
    assert found.json()["diagnostics"] == [
        {
            "line": 2,
            "col": 1,
            "end_col": 15,
            "severity": "error",
            "message": "unrecognized profile key 'not-a-real-key' (snakemake exits 2 on it)",
        }
    ]


def test_format_answers_the_yaml(authed_client: TestClient) -> None:
    made = authed_client.post(FORMAT, json={"engine": "snakemake", "text": PROFILE})
    assert made.status_code == 200, made.text
    assert "  a:\n    mem_mb: 100\n" in made.json()["text"]
    assert made.json()["text"].startswith("#")  # the comment is kept
    assert made.json()["diagnostics"] == []


def test_a_text_over_64_kib_is_413(authed_client: TestClient) -> None:
    big = "a = 1\n" * (11 * 1024)  # 66 KiB, under the 1 MiB body cap
    assert len(big.encode()) > 64 * 1024
    body = {"engine": "snakemake", "text": big}
    for route in (LINT, FORMAT):
        problem(authed_client.post(route, json=body), 413, "request-too-large")


def test_no_nextflow_is_503(authed_client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("SPECTIO_NEXTFLOW", raising=False)
    monkeypatch.setattr(configlint.shutil, "which", lambda _: None)
    body = {"engine": "nextflow", "text": "process {\n  queue = 'htc'\n}\n"}
    for route in (LINT, FORMAT):
        problem(authed_client.post(route, json=body), 503, "nextflow-missing")

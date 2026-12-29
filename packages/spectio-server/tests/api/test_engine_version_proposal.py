"""Inspect's `engine_proposal` and the `422` of a Snakemake version a compute cannot run
(api §5.14)."""

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from .test_catalog_t4 import settled
from .test_execution_profiles import API, COMPUTES, problem

VERSIONS = {"snakemake": ["9.16.1", "9.17.0"], "snakemake_cmds": {"9.16.1": "/v/bin/snakemake"}}
OWN_RESOURCES = "from scripts.resources import Resources\n"


def compute(client: TestClient, name: str, versions: dict[str, Any] | None) -> None:
    body = {"name": name, "executor": "local", "engine_versions": versions}
    created = client.post(COMPUTES, json=body)
    assert created.status_code == 201, created.text


def pipeline(tmp_path: Path, rules: str) -> str:
    root = tmp_path / "smk"
    root.mkdir()
    (root / "Snakefile").write_text(rules + "rule all:\n    input: []\n")
    return str(root)


def proposal(client: TestClient, location: str) -> Any:
    got = client.get(f"{API}/workflows:inspect", params={"location": location})
    assert got.status_code == 200, got.text
    return got.json()["engine_proposal"]


def test_engine_version_proposal_per_compute(authed_client: TestClient, tmp_path: Path) -> None:
    compute(authed_client, "pinned", VERSIONS)
    compute(authed_client, "bare", None)
    listed = authed_client.get(COMPUTES).json()["items"]
    assert next(c for c in listed if c["name"] == "pinned")["engine_versions"]["snakemake_cmds"]
    found = proposal(authed_client, pipeline(tmp_path, OWN_RESOURCES))
    assert found["needs"] == "9.16.1 or older"
    assert found["computes"] == {"local": None, "pinned": "9.16.1", "bare": None}


@pytest.mark.parametrize("rules", ["", 'min_version("9.0")\n'])
def test_engine_version_proposal_none_when_installed_parses(
    authed_client: TestClient, tmp_path: Path, rules: str
) -> None:
    assert proposal(authed_client, pipeline(tmp_path, rules)) is None


@pytest.mark.parametrize("version, status", [("9.17.0", 422), ("9.16.1", 201)])
def test_engine_version_proposal_launch_refuses_a_version_with_no_command(
    authed_client: TestClient, tmp_path: Path, version: str, status: int
) -> None:
    compute(authed_client, "pinned", VERSIONS)
    profile = {"name": "pinned", "compute": "pinned"}
    assert authed_client.post(f"{API}/execution-profiles", json=profile).status_code == 201
    body = {
        "workflow": {"location": pipeline(tmp_path, ""), "engine": "snakemake"},
        "execution_profile": "pinned",
        "engine_version": version,
    }
    got = settled(authed_client, authed_client.post(f"{API}/runs", json=body))
    if status == 422:
        problem(got, 422, "validation-failed", "engine_version")
    else:
        assert got.status_code == 201, got.text

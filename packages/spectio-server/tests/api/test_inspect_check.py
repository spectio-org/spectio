"""`GET /workflows:inspect`'s `check` (cli §7.5): the report of `spectio check` on the checkout,
as advice. No network."""

import shutil
from pathlib import Path

from fastapi.testclient import TestClient

FIXTURES = Path(__file__).resolve().parents[3] / "spectio/tests/test_check_fixtures"
INSPECT = "/api/v1/workflows:inspect"


def test_inspect_carries_the_check_report(authed_client: TestClient, tmp_path: Path) -> None:
    pipeline = tmp_path / "nf_old"
    shutil.copytree(FIXTURES / "nf_old", pipeline)
    with (pipeline / "nextflow.config").open("a") as config:
        config.write("docker.enabled = true\n")  # so that it still needs an overlay
    response = authed_client.get(INSPECT, params={"location": str(pipeline)})
    assert response.status_code == 200, response.text
    report = response.json()["check"]
    assert report["verdict"] == "overlay" and report["engine"] == "nextflow"
    assert report["schema"] == 1
    assert report["overlay"] and "path" not in report
    assert "location" not in report and "rev" not in report


def test_a_directory_with_no_pipeline_is_advice_not_a_refusal(
    authed_client: TestClient, tmp_path: Path
) -> None:
    response = authed_client.get(INSPECT, params={"location": str(tmp_path)})
    assert response.status_code == 200, response.text
    assert response.json()["check"]["verdict"] == "unsupported"

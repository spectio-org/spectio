"""The guard of what a green run shows (ui-spec §4.4): one small pipeline per shape in
`tests/pipelines/synthetic/quality/`, launched through the API from a clean Git checkout, its
recorded Snakemake 9.27.1 spool replayed (`record.py` there), then asked what `coverage.py` asks
of a green: every item of `SHOWN`, so a gap cannot come back unseen."""

import shutil
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from spectio.config import Settings
from spectio.runner.rundir import make_run_dirs
from spectio.runner.types import HeadReport, SpoolBatch
from spectio_sdk.events import SpoolEvent
from spectio_server.projector.ingest import apply_head_report, ingest
from spectio_server.stages.freeze import StageSources
from spectio_server.store.schema import launches
from spectio_server.store.writer import Writer

from .conftest import FIXTURES, FLAKY_RUN, RUNS, client_for, git, wait_prepared

PIPELINES = Path(__file__).resolve().parents[4] / "tests" / "pipelines"
SHAPES = PIPELINES / "synthetic" / "quality"
sys.path.insert(0, str(PIPELINES / "real"))
from coverage import SHOWN, coverage  # type: ignore[import-not-found]  # noqa: E402

API = "/api/v1"
# shape -> its stages, the parameter given at launch
EXPECTED: dict[str, tuple[list[str], dict[str, Any]]] = {
    "single_file": (["Reads", "Analysis", "Final targets"], {}),
    "rule_files": (["Reads", "Calls", "Final targets"], {}),
    "imported_module": (["Stats", "Final targets", "Other steps"], {}),
    "prefixes": (["Qc", "Map", "Final targets"], {}),
    "config_only": (["Reads", "Counts", "Final targets"], {}),
    "launch_params": (["Reads", "Calls", "Final targets"], {"samples": "other.tsv"}),
}


def _launch(client: TestClient, repo: Path, engine: str, params: dict[str, Any]) -> str:
    """A run of the pipeline, committed in its own repository, as the launch form starts it."""
    git("init", "-q", "-b", "main", cwd=repo)
    git("add", ".", cwd=repo)
    git("commit", "-q", "-m", "first", cwd=repo)
    body = {"workflow": {"location": str(repo), "engine": engine}, "params": params}
    launched = client.post(RUNS, json=body)
    assert launched.status_code == 202, launched.text
    run_id = str(launched.json()["id"])
    assert wait_prepared(client, run_id)["state"] == "queued"
    return run_id


def _replay(
    settings: Settings, writer: Writer, run_id: str, fixture: str, repo: Path, tmp_path: Path
) -> None:
    """The engine's recorded events, then the end of its head with exit code 0."""
    text = (FIXTURES / fixture).read_text()
    for old, new in ((FLAKY_RUN, run_id), ("<repo>", str(repo)), ("<tmp>", str(tmp_path))):
        text = text.replace(old, new)
    text = text.replace("<launch>", str(settings.runs_root / run_id / "launch"))
    events = [SpoolEvent.model_validate_json(line) for line in text.splitlines()]
    with writer.engine.connect() as conn:
        launch_id = conn.execute(select(launches.c.id)).scalar_one()
    batch = SpoolBatch(events, {}, Counter())
    sources = StageSources(None, settings.runs_root)
    writer.submit(lambda c: ingest(c, launch_id, batch, sources)).result()
    ended = HeadReport("exited", None, None, 0, True, None)
    writer.submit(lambda c: apply_head_report(c, launch_id, ended)).result()


@pytest.mark.parametrize("shape", EXPECTED)
def test_a_green_of_each_shape_shows_everything(
    settings: Settings, writer: Writer, tmp_path: Path, shape: str
) -> None:
    repo = tmp_path / "repos" / "quality" / shape
    shutil.copytree(SHAPES / shape, repo)
    client = client_for(settings, writer)
    stages, params = EXPECTED[shape]
    run_id = _launch(client, repo, "snakemake", params)
    head = make_run_dirs(settings.runs_root, run_id).launch_dir / ".spectio"
    head.mkdir(mode=0o700, exist_ok=True)
    shutil.copy(FIXTURES / "quality" / f"{shape}.rules.txt", head / "rules.txt")
    _replay(settings, writer, run_id, f"quality/{shape}.spool.jsonl", repo, tmp_path)

    run = client.get(f"{RUNS}/{run_id}").json()
    assert run["state"] == "succeeded", run["failures"]
    assert run["not_recorded"] == []
    assert len(run["workflow"]["commit"]) == 40
    tasks = client.get(f"{RUNS}/{run_id}/tasks").json()["items"]
    assert len(tasks) == 5 and all(t["state"] == "succeeded" for t in tasks)
    found = client.get(f"{RUNS}/{run_id}/stages").json()["items"]
    assert [s["name"] for s in found] == stages
    used = run["params_resolved"]["values"]
    assert used == {"samples": "samples.tsv", "min_quality": 20} | params
    assert len(client.get(f"{RUNS}/{run_id}/graph").json()["edges"]) >= 3
    crate = {n["@id"]: n for n in client.get(f"{RUNS}/{run_id}/ro-crate").json()["@graph"]}
    assert crate["#param-samples"]["value"] == used["samples"]
    assert crate["#commit"]["value"] == run["workflow"]["commit"]

    assert settings.db_dir is not None
    database = settings.db_dir / "spectio.db"
    one = coverage(database, {"snakemake": [f"quality/{shape}"]}, api=True)["snakemake"]
    assert one["complete"] == [f"quality/{shape}"], one["holes"]
    assert all(one["items"][i]["have"] == 1 for i in SHOWN if i in one["items"])


def test_a_nextflow_green_says_what_it_lacks(
    settings: Settings, writer: Writer, tmp_path: Path
) -> None:
    """A subworkflow pipeline, its `nf-spectio` spool replayed: the parameters are there; three
    processes make no stages, which is missing, and said."""
    repo = tmp_path / "repos" / "quality" / "subworkflow"
    repo.mkdir(parents=True)
    shutil.copy(FIXTURES / "nf-spectio" / "subworkflow.nf", repo / "main.nf")
    client = client_for(settings, writer)
    run_id = _launch(client, repo, "nextflow", {"input": "samples.csv", "outdir": "results"})
    fixture = "nf-spectio/nextflow-26.10.5_plugin_params_subworkflow.spool.jsonl"
    _replay(settings, writer, run_id, fixture, repo, tmp_path)

    run = client.get(f"{RUNS}/{run_id}").json()
    assert run["state"] == "succeeded", run["failures"]
    assert [g["item"] for g in run["not_recorded"]] == ["stages"]
    assert run["params_resolved"]["values"] == {"input": "samples.csv", "outdir": "results"}
    assert len(run["workflow"]["commit"]) == 40
    assert len(client.get(f"{RUNS}/{run_id}/graph").json()["edges"]) == 3
    assert settings.db_dir is not None
    names = {"nextflow": ["quality/subworkflow"]}
    one = coverage(settings.db_dir / "spectio.db", names, api=True)
    holes = one["nextflow"]["holes"]["quality/subworkflow"]
    assert list(holes) == ["meaningful grouping"]

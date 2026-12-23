"""What a run is linked to: the commit its Git checkout was at, and the records of other tools
(`external_refs`, api §7), kept by the row, a Resume and the index rebuild."""

import subprocess
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from spectio.config import Settings
from spectio.runner.rundir import read_run_manifest, run_paths
from spectio_server.api import workflows as wf
from spectio_server.bootstrap import ensure_tenancy
from spectio_server.rebuild import rebuild_index
from spectio_server.store.db import open_db
from spectio_server.store.schema import external_refs, workflow_versions
from spectio_server.store.writer import Writer

from .conftest import RUNS, SYNTHETIC, git, wait_prepared
from .test_launch import fields
from .test_relaunch import end, resume, rows

REFS = ["labid:dataset/456", "labid:project/77"]


def start(client: TestClient, location: str, revision: str | None = None, **body: Any) -> Any:
    workflow = {"location": location, "engine": "nextflow", "revision": revision}
    return client.post(RUNS, json={"workflow": workflow, **body})


def head(repo: Path) -> str:
    argv = ["git", "rev-parse", "HEAD"]
    return subprocess.run(argv, cwd=repo, check=True, capture_output=True, text=True).stdout.strip()


def test_commit_is_the_checkouts(
    authed_client: TestClient, git_repo: Path, settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(wf, "GIT_SCHEMES", ("https", "ssh", "file"))
    ran = head(git_repo)
    for _ in range(2):  # the second run uses the kept checkout, though the tag has moved
        found = start(authed_client, git_repo.as_uri(), "v1.0")
        assert found.status_code == 202, found.text
        run = wait_prepared(authed_client, found.json()["id"])
        assert (run["state"], run["workflow"]["commit"]) == ("queued", ran)
        manifest = read_run_manifest(run_paths(settings.runs_root, run["id"]).run_dir)
        assert manifest.workflow.commit == ran
        git("commit", "-q", "--allow-empty", "-m", "next", cwd=git_repo)
        git("tag", "-f", "v1.0", cwd=git_repo)
    assert head(git_repo) != ran


def test_local_pipeline_has_no_commit(authed_client: TestClient) -> None:
    # SYNTHETIC is inside Spectio's own repository: its commit is not the pipeline's
    found = start(authed_client, str(SYNTHETIC / "nextflow"))
    run = wait_prepared(authed_client, found.json()["id"])
    assert (run["workflow"]["commit"], run["external_refs"]) == (None, [])


def test_head_commit_never_reads_a_repository_above(git_repo: Path) -> None:
    inside = git_repo / "sub"
    inside.mkdir()
    at = wf.Resolved("file:///x", "v1.0", "git", git_repo, "x")
    assert wf.head_commit(at) == head(git_repo)
    assert wf.head_commit(replace(at, directory=inside)) is None


def test_refs_kept_and_filtered(authed_client: TestClient) -> None:
    location = str(SYNTHETIC / "nextflow")
    linked = start(authed_client, location, external_refs=[REFS[1], *REFS]).json()["id"]
    other = start(authed_client, location).json()["id"]
    assert wait_prepared(authed_client, linked)["external_refs"] == REFS  # each once
    wait_prepared(authed_client, other)

    def listed(ref: str) -> list[str]:
        page = authed_client.get(RUNS, params={"external_ref": ref})
        assert page.status_code == 200, page.text
        return [r["id"] for r in page.json()["items"]]

    assert listed(REFS[0]) == [linked]
    assert listed("labid:dataset/4") == []  # the whole reference, not a prefix


@pytest.mark.parametrize(
    "ref",
    ["labid", "labid:dataset", "https://labid.example/1", "labid:dataset/../1", "LabID:dataset/1"],
)
def test_bad_ref_refused(authed_client: TestClient, ref: str) -> None:
    found = start(authed_client, str(SYNTHETIC / "nextflow"), external_refs=[ref])
    assert (found.status_code, fields(found)) == (422, ["external_refs.0"])
    assert authed_client.get(RUNS, params={"external_ref": ref}).status_code == 422


def test_too_many_refs_refused(authed_client: TestClient) -> None:
    refs = [f"labid:dataset/{n}" for n in range(1001)]
    found = start(authed_client, str(SYNTHETIC / "nextflow"), external_refs=refs)
    assert (found.status_code, fields(found)) == (422, ["external_refs"])


def test_resume_and_rebuild_keep_the_links(
    authed_client: TestClient,
    git_repo: Path,
    writer: Writer,
    settings: Settings,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(wf, "GIT_SCHEMES", ("https", "ssh", "file"))
    found = start(authed_client, git_repo.as_uri(), "v1.0", external_refs=REFS)
    parent = wait_prepared(authed_client, found.json()["id"])["id"]
    end(writer, settings, parent)
    response = resume(authed_client, parent)
    assert response.status_code == 201, response.text
    child = response.json()
    assert (child["workflow"]["commit"], child["external_refs"]) == (head(git_repo), REFS)

    db_dir = tmp_path / "db2"
    db_dir.mkdir(mode=0o700)
    engine, _ = open_db(db_dir)
    fresh = Writer(engine)
    try:
        config = {"runs_root": str(settings.runs_root)}
        fresh.submit(lambda c: ensure_tenancy(c, "me", "local", config, "0.0.1")).result()
        assert rebuild_index(fresh, settings.runs_root).added == 2
        assert {r.commit for r in rows(fresh, workflow_versions)} == {head(git_repo)}
        kept = sorted((r.object_id, r.ref) for r in rows(fresh, external_refs))
    finally:
        fresh.close()
        engine.dispose()
    assert kept == sorted((run, ref) for run in (parent, child["id"]) for ref in REFS)

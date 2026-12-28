"""The commit a run executed (G5-RUN-COMMIT): stored at launch, in the run detail and the
RO-Crate; None whenever it cannot be vouched for, and never a reason to fail a launch."""

import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from spectio import gitfetch
from spectio.config import Settings
from spectio.runner.rundir import read_run_manifest, run_paths
from spectio_server.api import workflows as wf
from spectio_server.bootstrap import ensure_tenancy
from spectio_server.rebuild import rebuild_index
from spectio_server.store.db import open_db
from spectio_server.store.schema import runs, workflow_versions
from spectio_server.store.writer import Writer

from ..test_serve import make_run, run_id
from .conftest import git
from .test_launch import launch, launch_settled, prepared
from .test_relaunch import end, resume

API = "/api/v1"


@pytest.fixture(autouse=True)
def file_urls(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(wf, "GIT_SCHEMES", ("https", "ssh", "file"))  # a local repository


def head(repo: Path) -> str:
    found = subprocess.run(
        ["git", "-C", str(repo), "rev-parse", "HEAD"],  # noqa: S607
        check=True,
        capture_output=True,
        text=True,
    )
    return found.stdout.strip()


def new_commit(repo: Path) -> None:
    (repo / "README.md").write_text("more\n")
    git("add", ".", cwd=repo)
    git("commit", "-q", "-m", "more", cwd=repo)


def run_of(client: TestClient, location: str, **body: Any) -> dict[str, Any]:
    response = launch(client, location, "nextflow", **body)
    assert response.status_code == 202, response.text
    run = prepared(client, response)
    assert run["state"] == "queued", run["failure"]
    return run


def commit_of(client: TestClient, run_id: str) -> str | None:
    found: str | None = client.get(f"{API}/runs/{run_id}").json()["workflow"]["commit"]
    return found


def crate(client: TestClient, run_id: str) -> dict[str, dict[str, Any]]:
    graph = client.get(f"{API}/runs/{run_id}/ro-crate").json()["@graph"]
    return {node["@id"]: node for node in graph}


def test_tag(authed_client: TestClient, git_repo: Path) -> None:
    tagged = head(git_repo)
    new_commit(git_repo)
    run = run_of(authed_client, git_repo.as_uri(), revision="v1.0")
    assert run["workflow"]["commit"] == tagged
    nodes = crate(authed_client, run["id"])
    assert nodes[git_repo.as_uri()]["identifier"] == {"@id": "#commit"}
    assert nodes["#commit"]["value"] == tagged


def test_branch_that_moves(authed_client: TestClient, git_repo: Path, settings: Settings) -> None:
    first = head(git_repo)
    one = run_of(authed_client, git_repo.as_uri(), revision="main")
    new_commit(git_repo)
    second = head(git_repo)
    # fetched once per revision (api §5): the second run executes the same checkout, and says so
    two = run_of(authed_client, git_repo.as_uri(), revision="main")
    assert commit_of(authed_client, two["id"]) == first
    shutil.rmtree(settings.data_dir / "pipelines")  # fetched again: the branch has moved
    three = run_of(authed_client, git_repo.as_uri(), revision="main")
    assert commit_of(authed_client, three["id"]) == second
    assert commit_of(authed_client, one["id"]) == first  # a past run never changes


def test_local_clean(authed_client: TestClient, git_repo: Path) -> None:
    assert run_of(authed_client, str(git_repo))["workflow"]["commit"] == head(git_repo)


def modified(repo: Path) -> Path:
    (repo / "main.nf").write_text("workflow { println 'changed' }\n")
    return repo


def untracked(repo: Path) -> Path:
    (repo / "extra.nf").write_text("\n")
    return repo


def hidden_change(repo: Path) -> Path:
    git("update-index", "--assume-unchanged", "main.nf", cwd=repo)
    return modified(repo)


def inside_a_work_tree(repo: Path) -> Path:
    (repo / "sub").mkdir()
    (repo / "sub" / "main.nf").write_text("\n")
    git("add", ".", cwd=repo)
    git("commit", "-q", "-m", "sub", cwd=repo)
    return repo / "sub"


def not_git(repo: Path) -> Path:
    shutil.rmtree(repo / ".git")
    return repo


@pytest.mark.parametrize(
    "change", [modified, untracked, hidden_change, inside_a_work_tree, not_git]
)
def test_local_without_commit(authed_client: TestClient, git_repo: Path, change: Any) -> None:
    run = run_of(authed_client, str(change(git_repo)))
    assert run["workflow"]["commit"] is None
    nodes = crate(authed_client, run["id"])
    assert "#commit" not in nodes and "identifier" not in nodes[run["workflow"]["location"]]


@pytest.mark.parametrize("key", ["core.fsmonitor", "filter.x.clean"])
def test_local_config_runs_nothing(git_repo: Path, tmp_path: Path, key: str) -> None:
    marker = tmp_path / "ran"
    git("config", key, f"touch {marker}; cat", cwd=git_repo)
    (git_repo / ".git" / "info" / "attributes").write_text("* filter=x\n")
    (git_repo / "main.nf").touch()  # stale stat: status would re-read it through the filter
    found = wf.head_commit(git_repo, clean=True)
    assert not marker.exists()
    assert found == (None if key.startswith("filter") else head(git_repo))


@pytest.mark.parametrize("error", [OSError("no git"), wf.OutputTooLarge()])
def test_unreadable_commit(
    authed_client: TestClient, git_repo: Path, monkeypatch: pytest.MonkeyPatch, error: Exception
) -> None:
    real = gitfetch.run_capped

    def broken(argv: list[str], *args: Any) -> Any:
        if "rev-parse" in argv:
            raise error
        return real(argv, *args)

    monkeypatch.setattr(gitfetch, "run_capped", broken)
    response = launch_settled(authed_client, str(git_repo), "nextflow")
    assert response.status_code == 201, response.text
    assert response.json()["workflow"]["commit"] is None


def commit_in(writer: Writer, rid: str) -> str | None:
    query = (
        select(workflow_versions.c.commit)
        .join_from(runs, workflow_versions, runs.c.workflow_version_id == workflow_versions.c.id)
        .where(runs.c.id == rid)
    )
    return writer.submit(lambda c: c.execute(query).scalar_one()).result()


def rebuilt_commits(settings: Settings, db_dir: Path, *ids: str) -> list[str | None]:
    """The commits of `ids` in a fresh database rebuilt from the run directories."""
    db_dir.mkdir(mode=0o700)
    engine, _ = open_db(db_dir)  # a fresh database, as after a lost one
    fresh = Writer(engine)
    try:
        config = {"runs_root": str(settings.runs_root)}
        fresh.submit(lambda c: ensure_tenancy(c, "me", "local", config, "0.0.1")).result()
        assert rebuild_index(fresh, settings.runs_root).added == len(ids)
        return [commit_in(fresh, rid) for rid in ids]
    finally:
        fresh.close()
        engine.dispose()


def test_rebuild_keeps_commit(
    authed_client: TestClient, git_repo: Path, settings: Settings, tmp_path: Path
) -> None:
    """api §5.17: the manifest keeps the commit, so a rebuilt index restores it."""
    tagged = head(git_repo)
    run = run_of(authed_client, git_repo.as_uri(), revision="v1.0")
    assert rebuilt_commits(settings, tmp_path / "db2", run["id"]) == [tagged]


@pytest.mark.skipif(not Path("/proc").is_dir(), reason="Resume reads /proc")
def test_resume_manifest_has_the_commit(
    authed_client: TestClient, git_repo: Path, settings: Settings, writer: Writer
) -> None:
    parent = run_of(authed_client, git_repo.as_uri(), revision="v1.0")
    end(writer, settings, parent["id"])
    child = resume(authed_client, parent["id"]).json()
    manifest = read_run_manifest(run_paths(settings.runs_root, child["id"]).run_dir)
    assert manifest.commit == head(git_repo)


def test_rebuild_without_a_commit(settings: Settings, writer: Writer) -> None:
    """api §5.17: a manifest with no commit, or a value that is not a full object ID, rebuilds
    with none, and the run is still added."""
    make_run(settings.runs_root, run_id(1))
    make_run(settings.runs_root, run_id(2), commit="main")
    make_run(settings.runs_root, run_id(3), commit=42)
    assert rebuild_index(writer, settings.runs_root).added == 3
    for rid in (run_id(1), run_id(2), run_id(3)):
        assert commit_in(writer, rid) is None

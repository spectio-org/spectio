"""What a run is linked to: the commit its Git checkout was at, and the records of other tools
(`external_refs`, api §7), kept by the row, a Resume and the index rebuild."""

import subprocess
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import create_engine, event, select, text

from spectio.config import Settings, write_config
from spectio.refs import Sources, SourceType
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


def shown(refs: list[str]) -> list[dict[str, Any]]:
    """Plain references as a run body gives them, with no source configured."""
    return [{"ref": ref, "role": None, "name": None, "url": None} for ref in refs]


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
    assert wf.head_commit(git_repo, clean=False) == head(git_repo)
    assert wf.head_commit(inside, clean=False) is None


def test_refs_kept_and_filtered(authed_client: TestClient) -> None:
    location = str(SYNTHETIC / "nextflow")
    linked = start(authed_client, location, external_refs=[REFS[1], *REFS]).json()["id"]
    other = start(authed_client, location).json()["id"]
    assert wait_prepared(authed_client, linked)["external_refs"] == shown(REFS)  # each once
    wait_prepared(authed_client, other)

    def listed(ref: str) -> list[str]:
        page = authed_client.get(RUNS, params={"external_ref": ref})
        assert page.status_code == 200, page.text
        return [r["id"] for r in page.json()["items"]]

    assert listed(REFS[0]) == [linked]
    assert listed("labid:dataset/4") == []  # the whole reference, not a prefix
    assert listed("labid") == listed("labid:dataset") == [linked]
    assert listed("labid:data") == listed("lab") == []


@pytest.mark.parametrize(
    "ref",
    ["labid", "labid:dataset", "https://labid.example/1", "labid:dataset/../1", "LabID:dataset/1"],
)
def test_bad_ref_refused(authed_client: TestClient, ref: str) -> None:
    found = start(authed_client, str(SYNTHETIC / "nextflow"), external_refs=[ref])
    assert (found.status_code, fields(found)) == (422, ["external_refs.0.ref"])
    if ref not in ("labid", "labid:dataset"):  # a filter may name a source or a type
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
    assert (child["workflow"]["commit"], child["external_refs"]) == (head(git_repo), shown(REFS))

    late = {"ref": "labid:run/9", "role": "record", "name": "Run 9"}
    for _ in range(2):  # the second changes nothing
        added = authed_client.post(f"{RUNS}/{parent}/external-refs", json={"external_refs": [late]})
        assert added.status_code == 200, added.text
        assert added.json()["items"] == [*shown(REFS), {**late, "url": None}]
    again = resume_refs(authed_client, writer, settings, child["id"], late)
    assert again == shown(REFS)  # not its parent's record

    db_dir = tmp_path / "db2"
    db_dir.mkdir(mode=0o700)
    engine, _ = open_db(db_dir)
    fresh = Writer(engine)
    try:
        config = {"runs_root": str(settings.runs_root)}
        fresh.submit(lambda c: ensure_tenancy(c, "me", "local", config, "0.0.1")).result()
        assert rebuild_index(fresh, settings.runs_root).added == 3
        assert {r.commit for r in rows(fresh, workflow_versions)} == {head(git_repo)}
        kept = sorted(
            (r.object_id, r.ref, r.role or "", r.name) for r in rows(fresh, external_refs)
        )
    finally:
        fresh.close()
        engine.dispose()
    with writer.engine.connect() as conn:
        want = sorted(
            (r.object_id, r.ref, r.role or "", r.name) for r in conn.execute(select(external_refs))
        )
    assert kept == want and len(want) == 8


def resume_refs(
    client: TestClient, writer: Writer, settings: Settings, run_id: str, own: dict[str, Any]
) -> Any:
    """What a Resume of the run is linked to, once the run has a record of its own."""
    client.post(f"{RUNS}/{run_id}/external-refs", json={"external_refs": [own]})
    end(writer, settings, run_id)
    return resume(client, run_id).json()["external_refs"]


SOURCES = {
    "labid": {
        "name": "LabID",
        "types": {
            "dataset": {"one": "dataset", "many": "datasets", "url": "https://labid.example/d/{id}"}
        },
    }
}


def test_links_are_counted_and_named(authed_client: TestClient, settings: Settings) -> None:
    settings.sources = TypeAdapter(Sources).validate_python(SOURCES)
    location = str(SYNTHETIC / "nextflow")
    inputs = [{"ref": f"labid:dataset/{n}", "role": "input", "name": f"S{n}"} for n in (1, 2)]
    run_id = start(authed_client, location, external_refs=[*inputs, "scenes:scene/7"]).json()["id"]
    wait_prepared(authed_client, run_id)
    path = f"{RUNS}/{run_id}/external-refs"
    board = {"ref": "labid:dataset/3", "role": "result"}
    items = authed_client.post(path, json={"external_refs": [board]}).json()["items"]
    assert items[0] == {**inputs[0], "url": "https://labid.example/d/1"}
    assert items[3] == {"ref": "scenes:scene/7", "role": None, "name": None, "url": None}
    named = authed_client.post(path, json={"external_refs": [{**board, "name": "Out"}]})
    assert named.json()["items"][2]["name"] == "Out"
    kept = authed_client.post(path, json={"external_refs": ["labid:dataset/3"]}).json()["items"][2]
    assert (kept["role"], kept["name"]) == ("result", "Out")  # a bare one takes nothing away

    def group(source: str, name: str, type_: str, word: str, role: Any, n: int, url: Any) -> Any:
        keys = ("source", "source_name", "type", "type_name", "role", "count", "url")
        return dict(zip(keys, (source, name, type_, word, role, n, url), strict=True))

    want = [
        group("labid", "LabID", "dataset", "datasets", "input", 2, None),
        group("labid", "LabID", "dataset", "dataset", "result", 1, "https://labid.example/d/3"),
        group("scenes", "scenes", "scene", "scene", None, 1, None),
    ]
    assert authed_client.get(f"{RUNS}/{run_id}").json()["links"] == want
    assert authed_client.get(RUNS).json()["items"][0]["links"] == want


def test_the_list_reads_links_in_one_query(authed_client: TestClient, writer: Writer) -> None:
    location, seen = str(SYNTHETIC / "nextflow"), []

    @event.listens_for(writer.engine, "before_cursor_execute")
    def note(_c: Any, _cur: Any, sql: str, *_: Any) -> None:
        if "count(*)" in sql and "external_refs" in sql:
            seen.append(sql)

    counts = []
    for _ in range(3):
        run_id = start(authed_client, location, external_refs=REFS).json()["id"]
        wait_prepared(authed_client, run_id)
        seen.clear()
        authed_client.get(RUNS)
        counts.append(len(seen))
    assert counts == [1, 1, 1]


def test_refs_added_are_capped_and_checked(authed_client: TestClient) -> None:
    refs = [f"labid:dataset/{n}" for n in range(1000)]
    location = str(SYNTHETIC / "nextflow")
    run_id = start(authed_client, location, external_refs=refs).json()["id"]
    wait_prepared(authed_client, run_id)
    path = f"{RUNS}/{run_id}/external-refs"
    full = authed_client.post(path, json={"external_refs": ["labid:run/1"]})
    assert (full.status_code, full.json()["type"]) == (409, "/problems/too-many-refs")
    assert authed_client.post(path, json={"external_refs": refs[:2]}).status_code == 200
    for bad in ([], [{"ref": refs[0], "role": "owner"}], [{"ref": refs[0], "name": "a\nb"}]):
        assert authed_client.post(path, json={"external_refs": bad}).status_code == 422
    unknown = f"{RUNS}/run_{'0' * 26}/external-refs"
    assert authed_client.post(unknown, json={"external_refs": refs[:1]}).status_code == 404


@pytest.mark.parametrize(
    "url",
    [
        "javascript:alert({id})",
        "https://{id}.example/",
        "https://labid.example/",
        "https://me:secret@labid.example/{id}",
        "/d/{id}",
        "https://labid.example/a b/{id}",
    ],
)
def test_bad_source_address_refused(url: str) -> None:
    with pytest.raises(ValidationError):
        SourceType(url=url)


def test_sources_come_from_spectio_toml(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path = tmp_path / "spectio.toml"
    monkeypatch.setenv("SPECTIO_CONFIG", str(path))
    known = TypeAdapter(Sources).validate_python(SOURCES)
    write_config(Settings(), path)
    assert "sources" not in path.read_text()
    write_config(Settings(sources=known), path)
    assert Settings().sources == known


def test_the_migration_fills_the_kind(tmp_path: Path) -> None:
    db = f"sqlite:///{tmp_path / 'old.sqlite'}"
    engine = create_engine(db)
    with engine.begin() as conn:
        config = Config()
        config.set_main_option("script_location", "spectio_server:migrations")
        config.attributes["connection"] = conn
        command.upgrade(config, "0027")
        conn.execute(
            text(
                "INSERT INTO external_refs"
                " (id, created_at, project_id, object_type, object_id, ref)"
                " VALUES ('ref_1', '2026-12-23', 'p', 'run', 'r', 'labid:dataset/456')"
            )
        )
        command.upgrade(config, "0028")
        row = conn.execute(select(external_refs)).one()
        assert (row.kind, row.role, row.name) == ("labid:dataset", None, None)
        command.downgrade(config, "0027")
    engine.dispose()

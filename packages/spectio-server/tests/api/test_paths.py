"""`GET /paths` (next-wave T4, 2026-12-07): Browse for a path parameter in local mode, through the
server's own runner, within its roots; the rules themselves are tested in
`packages/spectio/tests/test_browse.py`."""

import os
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from spectio.config import Settings

from .conftest import settled

API = "/api/v1/paths"


def test_no_path_lists_home_with_the_roots(authed_client: TestClient, settings: Settings) -> None:
    home = Path(os.environ["HOME"])
    (home / "reads").mkdir()
    (home / "sheet.csv").write_text("sample\n")
    found = authed_client.get(API)
    assert found.status_code == 200, found.text
    body = found.json()
    assert body["path"] == os.path.realpath(home) and body["type"] == "dir"
    assert body["roots"][:2] == [os.path.realpath(home), os.path.realpath(settings.runs_root)]
    names = [(e["name"], e["type"]) for e in body["entries"]]
    assert (
        names[:2] == [("reads", "dir"), ("spectio-runs", "dir")] and ("sheet.csv", "file") in names
    )
    assert all(not n.startswith(".") for n, _ in names)  # .spectio, the data dir, is hidden


def test_a_pasted_file_is_checked_by_the_same_route(authed_client: TestClient) -> None:
    home = Path(os.environ["HOME"])
    (home / "sheet.csv").write_text("sample\n")
    body = authed_client.get(API, params={"path": f"{home}/./sheet.csv"}).json()
    assert (body["type"], body["size"], body["entries"]) == ("file", 7, [])
    assert body["path"] == os.path.realpath(home / "sheet.csv")
    missing = authed_client.get(API, params={"path": f"{home}/nope.csv"})
    assert missing.status_code == 404


def test_outside_the_roots_is_refused_after_links_and_dotdot(
    authed_client: TestClient, tmp_path: Path
) -> None:
    home = Path(os.environ["HOME"])
    (tmp_path / "other").mkdir()
    (home / "escape").symlink_to(tmp_path / "other")
    for path in (f"{home}/../other", f"{home}/escape", "/etc"):
        found = authed_client.get(API, params={"path": path})
        assert found.status_code == 403, path
        assert found.json()["type"] == "/problems/path-outside"
    relative = authed_client.get(API, params={"path": "home/me"})
    assert relative.status_code == 422 and relative.json()["type"] == "/problems/path-not-allowed"


def test_an_unreadable_folder_is_a_403(authed_client: TestClient) -> None:
    if os.geteuid() == 0:
        return  # root reads everything
    locked = Path(os.environ["HOME"]) / "locked"
    locked.mkdir()
    os.chmod(locked, 0)
    try:
        found = authed_client.get(API, params={"path": str(locked)})
        assert found.status_code == 403 and found.json()["type"] == "/problems/path-unreadable"
    finally:
        os.chmod(locked, 0o700)


# --- inputs K (2026-12-08): `GET /paths:tree` and `POST /paths:sheet`, same runner and roots

SHEET_SCHEMA = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "sample": {"type": "string", "pattern": "^\\S+$"},
            "fastq_1": {"type": "string", "format": "file-path", "exists": True},
            "fastq_2": {"type": "string", "format": "file-path"},
            "n": {"type": "integer"},
        },
        "required": ["sample", "fastq_1"],
    },
}


def test_a_tree_lists_two_levels_down(authed_client: TestClient) -> None:
    home = Path(os.environ["HOME"])
    (home / "plate" / "S1" / "bam").mkdir(parents=True)
    (home / "plate" / "S1" / "bam" / "c1.bam").write_text("b")
    body = authed_client.get(f"{API}:tree", params={"path": str(home / "plate")}).json()
    assert [(e["path"], e["type"]) for e in body["entries"]] == [
        ("S1", "dir"),
        ("S1/bam", "dir"),
        ("S1/bam/c1.bam", "file"),
    ]
    assert body["truncated"] is False


def test_a_tree_refuses_traversal_and_a_link_out(authed_client: TestClient, tmp_path: Path) -> None:
    home = Path(os.environ["HOME"])
    (tmp_path / "other").mkdir()
    (home / "escape").symlink_to(tmp_path / "other")
    for path in (f"{home}/../other", f"{home}/escape", "/etc"):
        found = authed_client.get(f"{API}:tree", params={"path": path})
        assert found.status_code == 403 and found.json()["type"] == "/problems/path-outside"


def test_a_tree_stops_at_5000(authed_client: TestClient) -> None:
    many = Path(os.environ["HOME"]) / "many"
    many.mkdir()
    for i in range(5003):
        (many / f"f{i:05}").touch()
    body = authed_client.get(f"{API}:tree", params={"path": str(many)}).json()
    assert len(body["entries"]) == 5000 and body["truncated"] is True


def _sheet(
    client: TestClient,
    path: Path | str,
    schema: dict[str, Any] | None = SHEET_SCHEMA,
    **more: Any,
) -> Any:
    return client.post(f"{API}:sheet", json={"path": str(path), "schema": schema, **more})


def test_a_sheet_is_checked_against_its_schema(authed_client: TestClient) -> None:
    home = Path(os.environ["HOME"])
    (home / "b" / "reads").mkdir(parents=True)
    (home / "b" / "reads" / "S1_1.fq.gz").write_text("r")
    (home / "b" / "s.csv").write_text(
        "sample,fastq_1,fastq_2,n\n"
        "S1,reads/S1_1.fq.gz,reads/S1_2.fq.gz,3\n"
        "S 2,reads/S2_1.fq.gz,,x\n"
    )
    found = _sheet(authed_client, home / "b" / "s.csv")
    assert found.status_code == 200, found.text
    body = found.json()
    assert (body["format"], body["row_count"]) == ("csv", 2)
    assert body["columns"] == ["sample", "fastq_1", "fastq_2", "n"]
    # a required column's error blocks Launch, another column's only warns (2026-12-08)
    assert {(e["row"], e["column"], e["blocking"]) for e in body["errors"]} == {
        (2, "sample", True),
        (2, "n", False),
    }
    assert body["files"] == [
        {
            "row": 1,
            "column": "fastq_2",
            "value": "reads/S1_2.fq.gz",
            "state": "missing",
            "blocking": False,
        },
        {
            "row": 2,
            "column": "fastq_1",
            "value": "reads/S2_1.fq.gz",
            "state": "missing",
            "blocking": True,
        },
    ]


def test_a_sheet_route_refuses_what_is_not_a_readable_sheet(
    authed_client: TestClient, tmp_path: Path
) -> None:
    home = Path(os.environ["HOME"])
    (tmp_path / "secret.csv").write_text("a\n1\n")
    (home / "link.csv").symlink_to(tmp_path / "secret.csv")
    (home / "notes.txt").write_text("a\n")
    (home / "big.csv").write_text("a\n" + "1\n" * 140_000)
    cases: list[tuple[Path | str, int, str]] = [
        (f"{home}/../{tmp_path.name}/secret.csv", 403, "path-outside"),
        (home / "link.csv", 403, "path-outside"),
        (home / "notes.txt", 422, "not-a-sheet"),
        (home / "big.csv", 413, "sheet-too-large"),
        (home / "nope.csv", 404, "not-found"),
    ]
    for path, status, slug in cases:
        found = _sheet(authed_client, path)
        assert (found.status_code, found.json()["type"]) == (status, f"/problems/{slug}"), path


def test_an_unreadable_sheet_is_a_403(authed_client: TestClient) -> None:
    if os.geteuid() == 0:
        return
    locked = Path(os.environ["HOME"]) / "locked.csv"
    locked.write_text("sample\n")
    os.chmod(locked, 0)
    try:
        found = _sheet(authed_client, locked)
        assert found.status_code == 403 and found.json()["type"] == "/problems/path-unreadable"
    finally:
        os.chmod(locked, 0o600)


def test_a_pep_project_reads_its_sample_table(authed_client: TestClient) -> None:
    home = Path(os.environ["HOME"])
    (home / "pep").mkdir()
    (home / "pep" / "project.yaml").write_text("pep_version: 2.1.0\nsample_table: samples.csv\n")
    (home / "pep" / "samples.csv").write_text("sample_name,protocol\nA,RNA\n")
    body = _sheet(authed_client, home / "pep" / "project.yaml", None, kind="pep").json()
    assert body["rows"] == [{"sample_name": "A", "protocol": "RNA"}]
    assert body["table"] == str(home / "pep" / "samples.csv") and body["errors"] == []


def test_a_snakemake_row_schema_and_a_broken_schema(authed_client: TestClient) -> None:
    home = Path(os.environ["HOME"])
    (home / "samples.tsv").write_text("sample_name\tcondition\nA\ttreated\n\tcontrol\n")
    row = {
        "type": "object",
        "properties": {"sample_name": {"type": "string"}},
        "required": ["sample_name"],
    }
    body = _sheet(authed_client, home / "samples.tsv", row).json()
    assert body["errors"] == [
        {
            "row": 2,
            "column": "sample_name",
            "message": "'sample_name' is a required property",
            "blocking": True,
        }
    ]
    enum = {"type": "object", "properties": {"condition": {"enum": ["treated"]}}}
    errors = _sheet(authed_client, home / "samples.tsv", enum).json()["errors"]
    assert [(e["row"], e["column"], e["blocking"]) for e in errors] == [(2, "condition", True)]
    broken = _sheet(authed_client, home / "samples.tsv", {"type": 12}).json()
    assert broken["errors"][0]["row"] is None and "cannot be used" in broken["errors"][0]["message"]
    assert broken["errors"][0]["blocking"] is False


def test_recent_folders_come_from_the_last_launches(authed_client: TestClient) -> None:
    from .conftest import SYNTHETIC

    home = Path(os.environ["HOME"])
    params = {"samplesheet": f"{home}/batch7/sheet.csv", "outdir": f"{home}/results", "n": "x"}
    body = {"workflow": {"location": str(SYNTHETIC / "nextflow"), "engine": "nextflow"}}
    made = authed_client.post("/api/v1/runs", json={**body, "params": params})
    made = settled(authed_client, made)
    assert made.status_code == 201, made.text
    items = authed_client.get(f"{API}:recent").json()["items"]
    assert [i["path"] for i in items] == [f"{home}/batch7", f"{home}/results"]
    assert items[0]["pipeline"]


def test_writable_answers_for_the_output_folder_and_creates_nothing(
    authed_client: TestClient,
) -> None:
    home = Path(os.environ["HOME"])
    found = authed_client.get(f"{API}:writable", params={"path": f"{home}/results/run1"})
    assert found.status_code == 200, found.text
    body = found.json()
    assert body["state"] == "creatable" and body["at"] == os.path.realpath(home)
    assert not (home / "results").exists()
    outside = authed_client.get(f"{API}:writable", params={"path": "/etc/out"})
    assert outside.status_code == 403

"""Read one samplesheet for the launch form's check (inputs K, 2026-12-08): sheets only, within the
roots, at most 256 KB, its path cells checked for existence within the roots
(`spectio.runner.sheetread`, `spectio.sheets`)."""

import os
from pathlib import Path
from typing import Any

import pytest

from spectio import sheets
from spectio.runner import browse, sheetread
from spectio.runner.channel import answer_request

SHEET = "sample,fastq_1,fastq_2\nS1,reads/S1_R1.fq.gz,reads/S1_R2.fq.gz\nS2,reads/S2_R1.fq.gz,\n"


@pytest.fixture
def home(tmp_path: Path) -> tuple[Path, list[str]]:
    home = tmp_path / "home"
    (home / "batch" / "reads").mkdir(parents=True)
    (home / "batch" / "reads" / "S1_R1.fq.gz").write_text("r")
    (home / "batch" / "reads" / "S1_R2.fq.gz").write_text("r")
    (home / "batch" / "sheet.csv").write_text(SHEET)
    (tmp_path / "secret").mkdir()
    (tmp_path / "secret" / "key.csv").write_text("secret,1\n")
    runs = tmp_path / "runs"
    runs.mkdir()
    return home, browse.roots(runs, None, home=home)


def test_a_sheet_is_read_with_its_missing_files(home: tuple[Path, list[str]]) -> None:
    root, allowed = home
    found = sheetread.read_sheet(str(root / "batch" / "sheet.csv"), allowed, ["fastq_1", "fastq_2"])
    assert found["text"] == SHEET and found["size"] == len(SHEET)
    assert found["files"] == [
        {"row": 2, "column": "fastq_1", "value": "reads/S2_R1.fq.gz", "state": "missing"}
    ]


def test_a_cell_outside_the_roots_is_not_stated(home: tuple[Path, list[str]]) -> None:
    root, allowed = home
    secret = root.parent / "secret" / "key.csv"
    (root / "batch" / "out.csv").write_text(f"sample,fastq_1\nS1,{secret}\nS2,../../secret/no\n")
    found = sheetread.read_sheet(str(root / "batch" / "out.csv"), allowed, ["fastq_1"])
    assert [f["state"] for f in found["files"]] == ["outside", "outside"]


@pytest.mark.parametrize("rel", ["../secret/key.csv", "batch/../../secret/key.csv"])
def test_traversal_out_of_the_roots_is_refused(home: tuple[Path, list[str]], rel: str) -> None:
    root, allowed = home
    with pytest.raises(browse.Refused) as exc:
        sheetread.read_sheet(f"{root}/{rel}", allowed)
    assert exc.value.code == "outside"


def test_a_symlink_out_of_the_roots_is_refused(home: tuple[Path, list[str]]) -> None:
    root, allowed = home
    (root / "batch" / "link.csv").symlink_to(root.parent / "secret" / "key.csv")
    with pytest.raises(browse.Refused) as exc:
        sheetread.read_sheet(str(root / "batch" / "link.csv"), allowed)
    assert exc.value.code == "outside"
    # a link named .csv inside the roots to a file that is not a sheet
    (root / "notes.txt").write_text("x")
    (root / "batch" / "disguised.csv").symlink_to(root / "notes.txt")
    with pytest.raises(browse.Refused) as exc:
        sheetread.read_sheet(str(root / "batch" / "disguised.csv"), allowed)
    assert exc.value.code == "not-a-sheet"


def test_a_file_swapped_for_a_link_is_not_followed(home: tuple[Path, list[str]]) -> None:
    root, _ = home
    (root / "batch" / "swapped.csv").symlink_to(root.parent / "secret" / "key.csv")
    with pytest.raises(browse.Refused) as exc:  # the open itself is O_NOFOLLOW
        sheetread._read(os.path.realpath(root), ["batch", "swapped.csv"])
    assert exc.value.code == "outside"


def test_a_too_large_file_is_refused(home: tuple[Path, list[str]]) -> None:
    root, allowed = home
    (root / "big.csv").write_text("a\n" + "x" * sheetread.SHEET_MAX)
    with pytest.raises(browse.Refused) as exc:
        sheetread.read_sheet(str(root / "big.csv"), allowed)
    assert exc.value.code == "too-large"


@pytest.mark.parametrize("name", ["notes.txt", "run.sh", "sheet.csv.gz", "noext"])
def test_a_non_sheet_extension_is_refused_before_any_open(
    home: tuple[Path, list[str]], name: str
) -> None:
    root, allowed = home
    (root / name).write_text("sample\n")
    with pytest.raises(browse.Refused) as exc:
        sheetread.read_sheet(str(root / name), allowed)
    assert exc.value.code == "not-a-sheet"


@pytest.mark.skipif(os.geteuid() == 0, reason="root reads everything")
def test_an_unreadable_file_is_refused(home: tuple[Path, list[str]]) -> None:
    root, allowed = home
    locked = root / "batch" / "locked.csv"
    locked.write_text(SHEET)
    os.chmod(locked, 0)
    try:
        with pytest.raises(browse.Refused) as exc:
            sheetread.read_sheet(str(locked), allowed)
        assert exc.value.code == "unreadable"
    finally:
        os.chmod(locked, 0o600)


def test_a_fifo_is_not_read(home: tuple[Path, list[str]]) -> None:
    root, allowed = home
    os.mkfifo(root / "pipe.csv")
    with pytest.raises(browse.Refused) as exc:
        sheetread.read_sheet(str(root / "pipe.csv"), allowed)
    assert exc.value.code == "not-allowed"


def test_the_channel_answers_a_sheet(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    home = tmp_path / "home"
    home.mkdir()
    (home / "s.tsv").write_text("sample\tgroup\nA\tg\n")
    monkeypatch.setenv("HOME", str(home))
    runs = tmp_path / "runs"
    runs.mkdir()
    args = {"path": str(home / "s.tsv"), "columns": []}
    ok = answer_request(runs, {"run_id": "", "op": "sheet", "args": args})
    assert ok["ok"] and ok["result"]["text"].startswith("sample\tgroup")
    bad = {"run_id": "", "op": "sheet", "args": {"path": str(home / "s.txt")}}
    assert answer_request(runs, bad) == {"ok": False, "error": "not-a-sheet"}


@pytest.mark.parametrize(
    ("name", "text", "rows"),
    [
        ("a.csv", "s,n\nA,1\n\nB,\n", [{"s": "A", "n": "1"}, {"s": "B"}]),
        ("a.tsv", "s\tn\nA\t1\n", [{"s": "A", "n": "1"}]),
        ("a.yml", "- s: A\n  n: 1\n", [{"s": "A", "n": 1}]),
        ("a.json", '[{"s": "A"}]', [{"s": "A"}]),
        ("ids.yaml", "- SRR1\n- SRR2\n", ["SRR1", "SRR2"]),
        ("sheet", "s\tn\nA\t1\n", [{"s": "A", "n": "1"}]),  # no extension: tabs win
    ],
)
def test_sheets_parse_like_nf_schema(name: str, text: str, rows: list[Any]) -> None:
    assert sheets.parse(name, text) == rows


def test_a_mapping_is_not_a_sheet() -> None:
    with pytest.raises(sheets.NotASheet):
        sheets.parse("a.yaml", "pep_version: 2.1.0\n")

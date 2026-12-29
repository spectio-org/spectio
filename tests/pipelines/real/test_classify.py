"""classify.py: failure classes, signatures, dedup, history and the regression detector.

The failure strings are those of rounds 5 to 7 (docs/progress/T1-corpus.md).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import classify as c  # noqa: E402
import greens  # noqa: E402


def row(failure: str | None, result: str = "failed", pipeline: str = "p", **kw) -> dict:
    return {"engine": "nextflow", "pipeline": pipeline, "result": result, "failure": failure, **kw}


def jline(n: int, state: str, *, kind: str = "pipeline", location: str = "p",
          module: str | None = None, engine: str = "nextflow", try_: int = 1, failure: str | None = None) -> str:
    """One results.jsonl line as the round driver writes it."""
    return json.dumps({"wave": 21, "try": try_, "n": n, "kind": kind, "engine": engine,
                       "location": location, "run_id": f"r{n}.{try_}", "state": state,
                       "failure": failure, **({"module": module} if module else {})})


@pytest.mark.parametrize(
    ("failure", "expected"),
    [
        ("mksquashfs: Failed to create thread pulling images", "container"),
        ("Failed to start Kaleido subprocess", "container"),
        ("CondaHTTPError: HTTP 000 CONNECTION FAILED for url <https://repo.anaconda.com/>", "env"),
        ("kraken2-build: rsync_from_ncbi.pl: unexpected response", "env"),
        ("fastp_pe: Killed (out of memory), 1000 MB", "env"),
        ("ModuleNotFoundError: No module named 'gffutils'", "env"),
        ("MissingInputException in rule all: Missing input files for rule", "data"),
        ("samplesheet.csv: no such file or directory", "data"),
        ("engine_fault: the run ended with an error, see .spectio/", "spectio"),
        ("nextflow.config:303 Unexpected input: '('", "pipeline"),
        ("main.nf Script compilation failed", "pipeline"),
        ("PROKKA exit 2", "pipeline"),
        ("something nobody has seen", "unclassified"),
        (None, "unclassified"),
    ],
)
def test_rules(failure: str | None, expected: str) -> None:
    assert c.classify(row(failure)) == expected


def test_success_has_no_class_and_a_hand_class_wins() -> None:
    assert c.classify(row(None, result="succeeded")) == ""
    assert c.classify(row("PROKKA exit 2", **{"class": "site"})) == "env"
    assert c.classify(row("PROKKA exit 2", **{"class": "spectio"})) == "spectio"
    assert c.classify(row("PROKKA exit 2", **{"class": "not isolated"})) == "pipeline"


def test_signature_ignores_ids_paths_and_numbers() -> None:
    a = "Error in /scratch/tweber/runs/run_01M9AM4ZA99D7SKFEC66A47ZB9/work/ab/cd1234: exit 2 after 129 s"
    b = "Error in /scratch/other/runs/run_01M9FMXHHYR7AMSVM50C1FJ6NC/work/ef/99aabb: exit 137 after 71 s"
    assert c.signature(a) == c.signature(b) != ""
    assert c.signature(a) != c.signature("Script compilation failed")
    assert c.signature(None) == ""


def test_signature_uses_the_last_lines_only() -> None:
    assert c.signature("noise 1\nnoise 2\nboom\nboom\nboom") == c.signature("other\nboom\nboom\nboom")


def test_dedupe_groups_failures_by_signature() -> None:
    rows = [
        row("mksquashfs: Failed to create thread", pipeline="a"),
        row("mksquashfs: Failed to create thread", pipeline="b"),
        row("PROKKA exit 2", pipeline="c"),
        row(None, result="succeeded", pipeline="d"),
    ]
    sizes = sorted(len(g) for g in c.dedupe(rows).values())
    assert sizes == [1, 2]


def test_green_rate() -> None:
    assert c.green_rate([]) == 0.0
    assert c.green_rate([row(None, "succeeded"), row("x")]) == 0.5


def test_regression_is_green_to_red_per_pipeline() -> None:
    green = c.entry_of([row(None, "succeeded", pipeline="smrnaseq"), row("x", pipeline="bacass")], "t1")
    red = c.entry_of([row("boom", pipeline="smrnaseq"), row("x", pipeline="bacass")], "t2")
    assert c.regressions([green], red) == ["nextflow/smrnaseq"]
    assert c.regressions([], red) == []  # first collection: nothing to compare with
    assert c.regressions([red], green) == []  # red to green is no regression


def test_regression_compares_with_the_last_collection_holding_the_pipeline() -> None:
    one = c.entry_of([row(None, "succeeded", pipeline="a")], "t1")
    other = c.entry_of([row("x", pipeline="b")], "t2")
    now = c.entry_of([row("boom", pipeline="a")], "t3")
    assert c.regressions([one, other], now) == ["nextflow/a"]


def test_cli_appends_history_and_prints_regression(tmp_path: Path, capsys: pytest.CaptureFixture) -> None:
    hist = tmp_path / "history.jsonl"
    rows = tmp_path / "rows.json"
    rows.write_text(json.dumps([row(None, "succeeded", pipeline="smrnaseq", run_id="r1")]))
    assert c.main([str(rows), "--history", str(hist), "--append"]) == 0
    assert "REGRESSION" not in capsys.readouterr().out
    rows.write_text(json.dumps([row("main.nf Script compilation failed", pipeline="smrnaseq", run_id="r2")]))
    assert c.main([str(rows), "--history", str(hist), "--append"]) == 0
    out = capsys.readouterr().out
    assert "REGRESSION nextflow/smrnaseq" in out
    lines = hist.read_text().splitlines()
    assert len(lines) == 2
    assert json.loads(lines[1])["rows"][0]["class"] == "pipeline"


def test_table_counts_green_pipelines_and_failed_runs_by_class(tmp_path: Path, capsys: pytest.CaptureFixture) -> None:
    hist = tmp_path / "history.jsonl"
    rows = tmp_path / "rows.json"
    rows.write_text(
        json.dumps(
            [
                row(None, "succeeded", pipeline="a"),
                row("PROKKA exit 2", pipeline="a"),  # a is green: one run succeeded
                row("PROKKA exit 2", pipeline="b"),
                row("boom", pipeline="c", **{"class": "site"}),
                row(None, "cancelled", pipeline="d"),  # not a failure
                {"engine": "snakemake", "pipeline": "s", "result": "succeeded"},
            ]
        )
    )
    assert c.main([str(rows), "--history", str(hist), "--append", "--at", "2026-12-15T08:01:00+01:00"]) == 0
    capsys.readouterr()
    assert c.main(["--history", str(hist), "--table"]) == 0
    out = capsys.readouterr().out.splitlines()
    assert out[-1] == "| 2026-12-15 | 1/4 | 1/1 | env 1, pipeline 2 |"


def test_a_module_row_keeps_its_kind(tmp_path: Path) -> None:
    hist = tmp_path / "history.jsonl"
    results = tmp_path / "results.jsonl"
    results.write_text("\n".join([
        jline(27, "succeeded", location="sanger-tol/insdcdownload"),
        jline(28, "succeeded", kind="module", location="nf-core/modules", module="nf-core/multiqc"),
        jline(29, "succeeded", kind="module", engine="snakemake",
              location="snakemake/snakemake-wrappers", module="bio/clustalo"),
    ]) + "\n")
    assert c.main([str(results), "--history", str(hist), "--append"]) == 0
    rows = json.loads(hist.read_text())["rows"]
    assert rows[0] == {"key": "nextflow/sanger-tol/insdcdownload", "result": "succeeded",
                       "class": "", "signature": "", "run_id": "r27.1"}
    assert rows[1]["key"] == "nextflow/nf-core/multiqc"  # named by the module
    assert rows[1]["kind"] == "module" and "kind" not in rows[0]
    assert greens.greens(hist)["nextflow"] == ["sanger-tol/insdcdownload"]
    assert greens.modules(hist)["nextflow"] == ["nf-core/multiqc"]
    assert greens.modules(hist)["snakemake"] == ["snakemake/snakemake-wrappers/bio/clustalo"]
    assert greens.greens(hist)["snakemake"] == []


def test_jsonl_input_takes_the_last_try_of_a_row(tmp_path: Path) -> None:
    hist = tmp_path / "history.jsonl"
    results = tmp_path / "results.jsonl"
    results.write_text("\n".join([
        jline(27, "failed", location="sanger-tol/insdcdownload", failure="main.nf Script compilation failed"),
        jline(27, "succeeded", location="sanger-tol/insdcdownload", try_=2),
    ]) + "\n")
    assert c.main([str(results), "--history", str(hist), "--append"]) == 0
    rows = json.loads(hist.read_text())["rows"]
    assert rows == [{"key": "nextflow/sanger-tol/insdcdownload", "result": "succeeded",
                     "class": "", "signature": "", "run_id": "r27.2"}]


def test_table_ignores_module_rows(tmp_path: Path, capsys: pytest.CaptureFixture) -> None:
    hist = tmp_path / "history.jsonl"
    rows = tmp_path / "rows.json"
    rows.write_text(json.dumps([
        row(None, "succeeded", pipeline="a"),
        row("PROKKA exit 2", pipeline="b"),
        row("boom", pipeline="nf-core/multiqc", kind="module"),  # class env, but not a pipeline
    ]))
    assert c.main([str(rows), "--history", str(hist), "--append", "--at", "2026-12-15T08:01:00+01:00"]) == 0
    capsys.readouterr()
    assert c.main(["--history", str(hist), "--table"]) == 0
    assert capsys.readouterr().out.splitlines()[-1] == "| 2026-12-15 | 1/2 | 0/0 | pipeline 1 |"

"""agreement.py: one test per rule, on inline fixtures (no network)."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import agreement  # noqa: E402

REPORT = """# Check report

## Per pipeline

| Pipeline | Rev | Source | Engine | Verdict |
|---|---|---|---|---|
| nf-core/a | 1 | corpus | nextflow | ready |
| org/b | 1 | corpus | snakemake | overlay |
| nf-core/c | 1 | corpus | nextflow | unsupported |
| org/d | 1 | catalog | snakemake | ready |
| other/d | 1 | corpus | snakemake | ready |

## Next section

| x | 1 | corpus | nextflow | ready |
"""


def row(pipeline, result, cls=None, engine="nextflow", failure=None):
    r = {"engine": engine, "pipeline": pipeline, "result": result}
    if cls:
        r["class"] = cls
    if failure:
        r["failure"] = failure
    return r


def outcome(rows, name):
    items = agreement.evaluate(REPORT, rows)
    return next(i for i in items if i["pipeline"] == name)


def test_ready_and_overlay_succeeded_agree():
    assert outcome([row("nf-core/a", "succeeded")], "nf-core/a")["outcome"] == "agree"
    assert outcome([row("org/b", "succeeded", engine="snakemake")], "org/b")["outcome"] == "agree"


def test_unsupported_failed_agrees():
    assert outcome([row("nf-core/c", "failed", "pipeline")], "nf-core/c")["outcome"] == "agree"


def test_ready_failed_pipeline_or_spectio_disagrees():
    assert outcome([row("nf-core/a", "failed", "pipeline")], "nf-core/a")["outcome"] == "disagree"
    assert outcome([row("nf-core/a", "failed", "spectio")], "nf-core/a")["outcome"] == "disagree"
    assert outcome([row("org/b", "failed", "pipeline", engine="snakemake")], "org/b")["outcome"] == "disagree"


def test_unsupported_succeeded_disagrees():
    assert outcome([row("nf-core/c", "succeeded")], "nf-core/c")["outcome"] == "disagree"


def test_cancelled_and_env_container_data_failures_are_excluded():
    for result, cls in (("cancelled", None), ("failed", "env"), ("failed", "site"),
                        ("failed", "container"), ("failed", "data")):
        got = outcome([row("nf-core/a", result, cls)], "nf-core/a")
        assert got["outcome"] == "excluded", (result, cls)
        assert got["reason"]


def test_unclassified_failure_is_excluded():
    assert outcome([row("nf-core/a", "failed")], "nf-core/a")["outcome"] == "excluded"


def test_failure_text_classifies_a_row_without_class():
    got = outcome([row("nf-core/a", "failed", failure="Error executing process, exit 1")], "nf-core/a")
    assert got["outcome"] == "disagree"


def test_pipeline_missing_from_the_report_is_excluded():
    got = agreement.evaluate(REPORT, [row("nf-core/zzz", "succeeded")])[0]
    assert (got["outcome"], got["reason"]) == ("excluded", "not in the check report")


def test_last_result_wins_in_round_order():
    rows = [row("nf-core/a", "failed", "pipeline"), row("nf-core/a", "succeeded")]
    assert outcome(rows, "nf-core/a")["outcome"] == "agree"
    assert outcome(rows[::-1], "nf-core/a")["outcome"] == "disagree"


def test_short_name_matches_and_prefers_the_corpus_source():
    got = agreement.evaluate(REPORT, [row("d", "succeeded", engine="snakemake")])[0]
    assert got["pipeline"] == "other/d" and got["outcome"] == "agree"


def test_short_name_needs_the_same_engine():
    got = agreement.evaluate(REPORT, [row("a", "succeeded", engine="snakemake")])[0]
    assert got["outcome"] == "excluded"


def test_rows_below_the_table_are_not_read():
    assert ("nextflow", "x") not in agreement.read_verdicts(REPORT)


def test_summary_counts_and_cli(tmp_path, capsys):
    report = tmp_path / "check-report.md"
    report.write_text(REPORT)
    rnd = tmp_path / "r1.json"
    rnd.write_text(json.dumps([row("nf-core/a", "succeeded"), row("org/b", "failed", "pipeline", "snakemake"),
                               row("nf-core/c", "cancelled")]))
    assert agreement.main(["--report", str(report), "--rounds", str(rnd)]) == 0
    assert "Check agreement: 1/2 (50.0 %)" in capsys.readouterr().out
    agreement.main(["--report", str(report), "--rounds", str(rnd), "--json"])
    assert json.loads(capsys.readouterr().out) == {"agree": 1, "counted": 2, "excluded": 1, "percent": 50.0}

"""agreement.py: one test per rule, on inline fixtures (no network)."""

import json
import sys
from pathlib import Path

import yaml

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
    out = capsys.readouterr().out
    assert "Check agreement: 1/2 (50.0 %)" in out
    assert "Check agreement without run-only failures: 1/2 (50.0 %)" in out
    agreement.main(["--report", str(report), "--rounds", str(rnd), "--json"])
    assert json.loads(capsys.readouterr().out) == {"agree": 1, "counted": 2, "excluded": 1, "no_class": 0,
                                                   "percent": 50.0,
                                                   "static_agree": 1, "static_counted": 2,
                                                   "static_other_engine": 0,
                                                   "static_percent": 50.0,
                                                   "named_agree": 1, "named_counted": 2,
                                                   "named_percent": 50.0}


def test_listed_disagreement_leaves_the_second_figure_only():
    items = agreement.evaluate(REPORT, [row("nf-core/a", "succeeded"), row("nf-core/c", "succeeded")])
    s = agreement.summary(items, {("nextflow", "nf-core/c")})
    assert (s["agree"], s["counted"], s["percent"]) == (1, 2, 50.0)
    assert (s["static_agree"], s["static_counted"], s["static_percent"]) == (1, 1, 100.0)


def test_unlisted_disagreement_stays_in_both_figures():
    items = agreement.evaluate(REPORT, [row("nf-core/a", "failed", "pipeline")])
    s = agreement.summary(items, {("nextflow", "org/other")})
    assert (s["static_agree"], s["static_counted"]) == (s["agree"], s["counted"]) == (0, 1)


def test_listed_pipeline_that_agrees_stays_in_both_figures():
    items = agreement.evaluate(REPORT, [row("nf-core/a", "succeeded")])
    s = agreement.summary(items, {("nextflow", "nf-core/a")})
    assert (s["static_agree"], s["static_counted"]) == (s["agree"], s["counted"]) == (1, 1)


def test_static_percent_is_none_when_nothing_is_left():
    items = agreement.evaluate(REPORT, [row("nf-core/c", "succeeded")])
    assert agreement.summary(items, {("nextflow", "nf-core/c")})["static_percent"] is None


def test_other_engine_version(tmp_path):
    """A listed run leaves the second figure, agreeing or not; the raw figure keeps it."""
    p = tmp_path / "history.jsonl"
    p.write_text(json.dumps({"at": "t1", "rows": [hrow("nextflow/nf-core/a", "succeeded"),
                                                  hrow("nextflow/nf-core/c", "succeeded"),
                                                  hrow("snakemake/org/b", "succeeded")]}) + "\n")
    items = agreement.evaluate(REPORT, agreement.history_rows(p), history=True)
    listed = {("nextflow", "nf-core/a", "t1"), ("nextflow", "nf-core/c", "t1")}
    s = agreement.summary(items, {("nextflow", "nf-core/c")}, listed)
    assert (s["agree"], s["counted"]) == (2, 3)
    assert (s["static_agree"], s["static_counted"], s["static_other_engine"]) == (1, 1, 2)


def test_other_engine_version_entry_does_not_cover_a_later_run(tmp_path):
    p = tmp_path / "history.jsonl"
    rows = [hrow("nextflow/nf-core/a", "succeeded")]
    p.write_text("".join(json.dumps({"at": at, "rows": rows}) + "\n" for at in ("t1", "t2")))
    items = agreement.evaluate(REPORT, agreement.history_rows(p), history=True)
    s = agreement.summary(items, other_engine={("nextflow", "nf-core/a", "t1")})
    assert (s["static_counted"], s["static_other_engine"]) == (1, 0)


def test_other_engine_version_yaml_entries_name_a_history_row():
    """Every entry has a version and a source, and names a row of history.jsonl."""
    entries = yaml.safe_load((agreement.HERE / "agreement-other-engine.yaml").read_text())
    rows = agreement.history_rows(agreement.HERE / "history.jsonl")
    seen = {(r["engine"], r["pipeline"], r["at"]) for r in rows}
    assert entries
    for e in entries:
        assert e["version"] and e["source"]
        assert (e["engine"], e["pipeline"], e["at"]) in seen, e


def test_run_only_yaml_entries_have_engine_pipeline_and_reason():
    entries = yaml.safe_load((agreement.HERE / "agreement-run-only.yaml").read_text())
    assert entries
    for e in entries:
        assert e["engine"] and e["pipeline"] and e["reason"]


def hrow(key, result, cls=""):
    return {"key": key, "result": result, "class": cls}


def evaluate_history(rounds, tmp_path):
    p = tmp_path / "history.jsonl"
    p.write_text("".join(json.dumps({"rows": r}) + "\n" for r in rounds))
    return agreement.evaluate(REPORT, agreement.history_rows(p), history=True)


def test_history_rows_are_read_and_last_result_wins_across_names(tmp_path):
    short, full = hrow("snakemake/b", "failed", "pipeline"), hrow("snakemake/org/b", "succeeded")
    items = evaluate_history([[short], [full]], tmp_path)
    assert len(items) == 1 and items[0]["pipeline"] == "org/b"
    assert items[0]["outcome"] == "agree"
    items = evaluate_history([[full], [short]], tmp_path)
    assert len(items) == 1 and items[0]["outcome"] == "disagree"


def test_history_row_class_is_kept(tmp_path):
    got = evaluate_history([[hrow("nextflow/nf-core/a", "failed", "spectio")]], tmp_path)[0]
    assert (got["class"], got["outcome"]) == ("spectio", "disagree")


def test_history_running_is_excluded(tmp_path):
    got = evaluate_history([[hrow("nextflow/nf-core/a", "running")]], tmp_path)[0]
    assert got["outcome"] == "excluded" and got["reason"]


def test_unclassified_history_rows_are_counted_apart(tmp_path):
    items = evaluate_history([[hrow("nextflow/nf-core/a", "failed", ""),
                               hrow("nextflow/nf-core/c", "failed", "unclassified")]], tmp_path)
    no = next(i for i in items if i["pipeline"] == "nf-core/a")
    assert (no["outcome"], no["reason"]) == ("excluded", "no failure class")
    unc = next(i for i in items if i["pipeline"] == "nf-core/c")
    assert (unc["outcome"], unc["reason"]) == ("excluded", "failure class unclassified")
    s = agreement.summary(items)
    assert s["no_class"] == 1 and s["excluded"] == 2


def test_second_report(tmp_path, capsys):
    """--history also reads the second page; the first page wins for a pipeline in both."""
    second = """## Per pipeline

| Pipeline | Rev | Source | Engine | Verdict |
|---|---|---|---|---|
| nf-core/a | 1 | catalog | nextflow | unsupported |
| org/new | 1 | catalog | snakemake | ready |
"""
    (tmp_path / "first.md").write_text(REPORT)
    (tmp_path / "second.md").write_text(second)
    history = tmp_path / "history.jsonl"
    history.write_text(json.dumps({"rows": [hrow("nextflow/nf-core/a", "succeeded"),
                                            hrow("snakemake/org/new", "succeeded")]}) + "\n")
    assert agreement.main(["--report", str(tmp_path / "first.md"), "--second-report",
                           str(tmp_path / "second.md"), "--history", str(history), "--json"]) == 0
    got = json.loads(capsys.readouterr().out)
    assert (got["agree"], got["counted"], got["excluded"]) == (2, 2, 0)


def test_named_overlay_is_a_third_figure(tmp_path):
    """A listed `overlay` disagreement counts as right in the third figure only."""
    p = tmp_path / "history.jsonl"
    p.write_text(json.dumps({"at": "t1", "rows": [
        hrow("snakemake/org/b", "failed", "pipeline"),     # overlay, named
        hrow("nextflow/nf-core/a", "failed", "pipeline"),  # ready: a listing changes nothing
        hrow("nextflow/nf-core/c", "failed", "pipeline")]}) + "\n")
    items = agreement.evaluate(REPORT, agreement.history_rows(p), history=True)
    listed = {("snakemake", "org/b", "t1"), ("nextflow", "nf-core/a", "t1")}
    before, s = agreement.summary(items), agreement.summary(items, named=listed)
    assert (s["named_agree"], s["named_counted"], s["named_percent"]) == (2, 3, 66.7)
    assert {k: v for k, v in s.items() if not k.startswith("named_")} == {
        k: v for k, v in before.items() if not k.startswith("named_")}
    assert (s["agree"], s["static_agree"]) == (1, 1)
    later = agreement.summary(items, named={("snakemake", "org/b", "t0")})
    assert later["named_agree"] == later["agree"]


def test_named_overlay_yaml_entries_name_a_history_row():
    here = Path(agreement.__file__).parent
    rows = {(r["engine"], r["pipeline"], r["at"]) for r in agreement.history_rows(here / "history.jsonl")}
    assert agreement.named_overlay_keys() and agreement.named_overlay_keys() <= rows

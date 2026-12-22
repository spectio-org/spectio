"""The rules a Snakemake launch stops at, and what its dry runs say is left (T12)."""

import json
from pathlib import Path

import pytest

from spectio.runner.smkgate import CannotStop, left, main, read_graph, targets

# the synthetic pipeline's graph, as `--rulegraph` prints it
EDGES = {
    ("make_reads", "qc_stats"),
    ("qc_stats", "qc_report"),
    ("make_reads", "split"),
    ("split", "align"),
    ("align", "align_done"),
    ("align_done", "merge"),
    ("merge", "all"),
    ("qc_report", "all"),
}
RULES = {r for edge in EDGES for r in edge}


def test_the_graph_is_read_from_dot() -> None:
    dot = (
        "Building DAG\ndigraph snakemake_dag {\n"
        '\t0[label = "all", color = "0.1 0.6 0.85", style="rounded"];\n'
        '\t1[label = "qc", color = "0.2 0.6 0.85", style="rounded,dashed"];\n'
        "\t1 -> 0\n\t1 -> 1\n}"
    )
    assert read_graph(dot) == ({"all", "qc"}, {("qc", "all")})


def test_targets_come_from_every_stage_up_to_the_gate() -> None:
    assert targets(RULES, EDGES, ["qc_*"], ["split", "align*", "merge"]) == ["qc_report"]
    found = targets(RULES, EDGES, ["qc_*", "split", "align*"], ["merge"])
    assert found == ["align_done", "qc_report"]


def test_a_target_never_feeds_another() -> None:
    """Even through a rule of no stage: `--until a b` would stop at `a`, and never reach `b`."""
    assert targets({"a", "x", "b"}, {("a", "x"), ("x", "b")}, ["a", "b"], ["z"]) == ["b"]


def test_rules_that_need_each_other_are_all_targets() -> None:
    assert targets({"a", "b"}, {("a", "b"), ("b", "a")}, ["a", "b"], ["z"]) == ["a", "b"]


def test_a_stage_that_needs_a_later_one_is_refused() -> None:
    with pytest.raises(CannotStop, match="later stage: make_reads, qc_stats"):
        targets(RULES, EDGES, ["qc_report"], ["make_reads", "qc_stats"])
    with pytest.raises(CannotStop, match="no rule"):
        targets(RULES, EDGES, ["nope"], ["merge"])


def test_what_is_left_of_the_stages() -> None:
    head = "Job stats:\njob        count\n-------  -------\n"
    table = head + "hidden         3\nlate           1\ntotal          4\n"
    assert left(table, ["fan", "hidden"]) == {"hidden": 3}
    assert left(table, ["fan"]) == {}
    assert left("Nothing to be done (all requested files are present).", ["fan"]) == {}
    assert left("something else", ["fan"]) is None


def test_a_command_that_failed_is_said_as_unknown(tmp_path: Path) -> None:
    (tmp_path / "gate.json").write_text(json.dumps({"until": ["a"], "skip": ["b"]}))
    assert main(["", "left", str(tmp_path), "2", "-"]) == 0
    assert json.loads((tmp_path / "gate-left.json").read_text()) == {"launch": 2, "left": None}
    assert main(["", "temp", str(tmp_path), "-", "0"]) == 0
    assert json.loads((tmp_path / "temp.json").read_text()) == {"left": None, "deleted": 0}

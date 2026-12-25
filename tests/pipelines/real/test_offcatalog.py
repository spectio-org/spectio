"""offcatalog.py: off-catalog pipelines that ever ran green, from the plans and history.jsonl."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
import offcatalog as oc  # noqa: E402

P1 = {"kind": "pipeline", "engine": "snakemake", "location": "a/p1", "off_catalog": True}
P2 = {"kind": "rule", "engine": "snakemake", "location": "a/p2", "off_catalog": True}  # single rule: never counts
P3 = {"kind": "pipeline", "engine": "nextflow", "location": "b/p3", "off_catalog": True}
P4 = {"kind": "pipeline", "engine": "snakemake", "location": "c/p4", "off_catalog": True}
P5 = {"kind": "pipeline", "engine": "nextflow", "location": "nf-core/fastqc", "off_catalog": True}  # greens.PARTIAL
U1 = {"kind": "pipeline", "engine": "snakemake", "location": "d/u1"}  # r15, never flagged: unknown
U2 = {"kind": "pipeline", "engine": "snakemake", "location": "d/u2", "off_catalog": False}  # valued: not unknown
HIST = [
    {"rows": [{"key": "snakemake/a/p1", "result": "failed", "class": "pipeline"}]},
    {"rows": [{"key": "snakemake/a/p1", "result": "failed", "class": "env"},
              {"key": "snakemake/a/p2", "result": "succeeded", "class": ""},
              {"key": "nextflow/b/p3", "result": "succeeded", "class": ""},
              {"key": "nextflow/nf-core/fastqc", "result": "succeeded", "class": ""}]},
]


def fixture(tmp_path: Path) -> Path:
    plans = {"r9": [P1, P2, P3, P4, P5], "r15": [U1, U2]}
    for rnd, rows in plans.items():
        (tmp_path / rnd).mkdir()
        (tmp_path / rnd / "plan.yaml").write_text(yaml.safe_dump({"plan": rows}))
    (tmp_path / "history.jsonl").write_text("".join(json.dumps(h) + "\n" for h in HIST))
    return tmp_path


def test_single_rule_row_never_counts_and_partial_is_not_green(tmp_path: Path) -> None:
    data = oc.collect(fixture(tmp_path))
    assert data["snakemake"] == [0, 2] and data["nextflow"] == [1, 2]  # p2 (rule) and u2 (false) are out
    assert [k for k, _ in data["not_green"]] == ["nextflow/nf-core/fastqc", "snakemake/a/p1", "snakemake/c/p4"]


def test_last_failed_class_or_none(tmp_path: Path) -> None:
    data = oc.collect(fixture(tmp_path))
    classes = {k: c for k, c in data["not_green"]}
    assert classes["snakemake/a/p1"] == "env"  # the last failed row, not the first
    assert classes["snakemake/c/p4"] == "none"  # never failed
    assert classes["nextflow/nf-core/fastqc"] == "none"  # PARTIAL: green dropped, never failed


def test_unflagged_r15_pipeline_is_counted_unknown(tmp_path: Path) -> None:
    data = oc.collect(fixture(tmp_path))
    assert data["unknown"] == 1  # d/u1 only: d/u2 has an off_catalog value


def test_red_plan_is_not_a_round(tmp_path: Path) -> None:
    directory = fixture(tmp_path)
    figures = oc.collect(directory)
    (tmp_path / "red").mkdir()
    (tmp_path / "red" / "plan.yaml").write_text(yaml.safe_dump({"pipelines": ["x"]}))
    assert oc.collect(directory) == figures  # red/ is not a round: never read


def test_first_line_format(tmp_path: Path) -> None:
    lines = oc.report(oc.collect(fixture(tmp_path))).splitlines()
    assert lines[0] == "Off-catalog: NF 1/2, SMK 0/2"
    assert lines[1] == "Rounds 15-17 without the flag: 1 pipelines"
    assert lines[2] == "nextflow/nf-core/fastqc\tnone"

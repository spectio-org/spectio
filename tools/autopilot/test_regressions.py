"""Tests for regressions.py. Run: pytest tools/autopilot/test_regressions.py"""
import subprocess
import sys
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).parent))
import regressions

OUT = "nextflow/nf-core/hic\tfailed\tspectio\tabc\ngreen rate 50% (1/2)\nREGRESSION nextflow/nf-core/hic\nREGRESSION snakemake/rna-seq\nREGRESSION nextflow/nf-core/hic\n"


def sandbox(tmp_path, monkeypatch):
    sent = []
    monkeypatch.setattr(regressions, "notify", sent.append)
    return tmp_path / "repo", tmp_path / "briefs", sent


def test_parse_dedupes_and_ignores_other_lines():
    assert regressions.parse(OUT) == ["nextflow/nf-core/hic", "snakemake/rna-seq"]
    assert regressions.parse("green rate 100%\n") == []


def test_writes_lot_brief_and_one_notification(tmp_path, monkeypatch):
    root, briefs, sent = sandbox(tmp_path, monkeypatch)
    queued = regressions.run(OUT, root, briefs, False, "2026-12-19")
    assert queued == ["nextflow/nf-core/hic", "snakemake/rna-seq"]
    lot = yaml.safe_load((root / ".autopilot/queue.d/REGRESS-nextflow-nf-core-hic.yaml").read_text())["lots"][0]
    assert lot["status"] == "proposed" and lot["proposed_by"] == "regression"
    assert lot["priority"] == "high" and lot["goal"] == "G3" and lot["track"] == "T11"
    assert lot["needs"] == ["cluster"] and lot["route"] == "sonnet"
    assert lot["max_usd"] == 3 and lot["max_turns"] == 40
    assert lot["brief"] == "lots/regress-nextflow-nf-core-hic.md"
    assert "nextflow/nf-core/hic" in (briefs / lot["brief"]).read_text()
    assert len(sent) == 1 and "nf-core/hic" in sent[0] and "snakemake/rna-seq" in sent[0]


def test_exit_check_needs_a_fresh_verdict(tmp_path, monkeypatch):
    root, briefs, _ = sandbox(tmp_path, monkeypatch)
    regressions.run("REGRESSION nextflow/nf-core/hic\n", root, briefs, False, "2026-12-19")
    check = yaml.safe_load((root / ".autopilot/queue.d/REGRESS-nextflow-nf-core-hic.yaml").read_text())["lots"][0]["exit_check"]
    page = root / "docs/progress/T1-corpus.md"
    page.parent.mkdir(parents=True)

    def passes():
        return subprocess.run(["sh", "-c", check], cwd=root, capture_output=True).returncode == 0

    page.write_text("Regression verdict nextflow/nf-core/hic: failed env on 2026-12-18\n")
    assert not passes()  # stale
    page.write_text("Regression verdict snakemake/rna-seq: succeeded on 2026-12-20\n")
    assert not passes()  # other pipeline
    page.write_text("Regression verdict nextflow/nf-core/hic: succeeded on 2026-12-20\n")
    assert passes()


def test_existing_lot_is_left_alone_and_not_notified(tmp_path, monkeypatch):
    root, briefs, sent = sandbox(tmp_path, monkeypatch)
    existing = root / ".autopilot/queue.d/REGRESS-snakemake-rna-seq.yaml"
    existing.parent.mkdir(parents=True)
    existing.write_text("lots: []\n")
    queued = regressions.run(OUT, root, briefs, False, "2026-12-19")
    assert queued == ["nextflow/nf-core/hic"]
    assert existing.read_text() == "lots: []\n"
    assert not (briefs / "lots/regress-snakemake-rna-seq.md").exists()
    assert len(sent) == 1 and "rna-seq" not in sent[0]
    sent.clear()
    assert regressions.run(OUT, root, briefs, False, "2026-12-19") == []
    assert sent == []


def test_dry_run_writes_and_sends_nothing(tmp_path, monkeypatch, capsys):
    root, briefs, sent = sandbox(tmp_path, monkeypatch)
    regressions.run(OUT, root, briefs, True, "2026-12-19")
    assert "would write" in capsys.readouterr().out
    assert not root.exists() and not briefs.exists() and sent == []

"""Tests for greens.py: modules are counted apart from whole pipelines.

  uv run -q --locked pytest -q tests/pipelines/real/test_greens.py
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import greens as g  # noqa: E402


def history(tmp_path, *rows) -> Path:
    path = tmp_path / "history.jsonl"
    path.write_text(json.dumps({"rows": [
        {"key": key, "result": result, **({"kind": "module"} if module else {})}
        for key, result, module in rows
    ]}) + "\n")
    return path


def test_module_rows_are_counted_apart(tmp_path):
    path = history(
        tmp_path,
        ("nextflow/nf-core/rnaseq", "succeeded", False),
        ("nextflow/nf-core/samtools/sort", "succeeded", True),
        ("nextflow/nf-core/bwa/mem", "failed", True),
        ("nextflow/nf-core/fastqc", "succeeded", False),  # an old module row, named in MODULES
        ("snakemake/snakemake/snakemake-wrappers/bio/fastqc", "succeeded", True),
        ("snakemake/snakemake/snakemake-wrappers/bio/bwa/mem", "succeeded", True),
        ("snakemake/owner/repo", "succeeded", False),
    )
    assert g.greens(path) == {"nextflow": ["nf-core/rnaseq"], "snakemake": ["owner/repo"]}
    assert g.modules(path) == {
        "nextflow": ["nf-core/fastqc", "nf-core/samtools/sort"],
        "snakemake": ["snakemake/snakemake-wrappers/bio/bwa/mem", "snakemake/snakemake-wrappers/bio/fastqc"],
    }


def test_cli_prints_modules_only_when_asked():
    script = str(Path(g.__file__))
    run = lambda *args: subprocess.check_output([sys.executable, script, *args], text=True).strip()  # noqa: E731
    assert run("--modules") == f"NF {len(g.modules()['nextflow'])}, SMK {len(g.modules()['snakemake'])}"
    assert run() == f"NF {len(g.greens()['nextflow'])}, SMK {len(g.greens()['snakemake'])}"

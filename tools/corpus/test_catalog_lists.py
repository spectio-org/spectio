"""Tests for catalog_lists.py on saved fixtures, no network. Run: pytest -q tools/corpus/test_catalog_lists.py"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import catalog_lists as cl  # noqa: E402
import check_report as cr  # noqa: E402

FIX = Path(__file__).parent / "fixtures"


def test_nfcore_newest_non_dev_release_and_skips_archived():
    data = json.loads((FIX / "nfcore_pipelines.json").read_text())
    # `crisprvar` is archived, `alleleexpression` has only `dev`
    assert cl.nfcore_lines(data) == ["nf-core/abotyper@1.0.0", "nf-core/rnaseq@3.28.0"]


def test_snakemake_standardized_released_by_stars():
    data = json.loads((FIX / "snakemake_catalog.json").read_text())
    assert cl.snakemake_lines(data) == ["a/popular@v2.0", "b/less@v1.0"]
    assert cl.snakemake_lines(data, top=1) == ["a/popular@v2.0"]
    assert cl.snakemake_lines(data, top=0) == ["a/popular@v2.0", "b/less@v1.0"]


def test_output_is_read_by_check_report(tmp_path, monkeypatch):
    data = json.loads((FIX / "nfcore_pipelines.json").read_text())
    monkeypatch.setattr(cl, "_get", lambda url: json.dumps(data).encode())
    out = tmp_path / "nf.txt"
    assert cl.main(["nfcore", "--out", str(out)]) == 0
    assert [e["location"] for e in cr.catalog_entries(out)] == ["nf-core/abotyper", "nf-core/rnaseq"]

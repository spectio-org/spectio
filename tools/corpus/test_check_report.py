"""Tests for check_report.py: fixtures only, no network. Run: pytest -q tools/corpus/test_check_report.py"""

import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import check_report as cr

FIXTURES = Path(__file__).resolve().parents[2] / "packages/spectio/tests/test_check_fixtures"


def test_corpus_entries_reads_both_lists(tmp_path):
    f = tmp_path / "corpus.yaml"
    f.write_text(
        "nfcore:\n  - {name: demo, version: 1.2.0}\nsnakemake_catalog:\n  - {repo: o/r, tag: v1}\n"
    )
    assert cr.corpus_entries(f) == [
        {"location": "nf-core/demo", "rev": "1.2.0", "source": "corpus"},
        {"location": "o/r", "rev": "v1", "source": "corpus"},
    ]


def test_real_corpus_parses():
    assert len(cr.corpus_entries()) >= 20


def test_catalog_and_merge(tmp_path):
    f = tmp_path / "cat.txt"
    f.write_text("# nf-core\nnf-core/demo@1.2.0  # dup of the corpus\nnf-core/rnaseq\n\n")
    cat = cr.catalog_entries(f)
    assert cat == [
        {"location": "nf-core/demo", "rev": "1.2.0", "source": "catalog"},
        {"location": "nf-core/rnaseq", "rev": None, "source": "catalog"},
    ]
    corpus = [{"location": "nf-core/demo", "rev": "1.2.0", "source": "corpus"}]
    merged = cr.merge(corpus, cat)
    assert [e["source"] for e in merged] == ["corpus", "catalog"]


def fake(verdicts):
    def checker(entry, cache):
        return verdicts[entry["location"]]

    return checker


def test_render_counts_reasons_and_share():
    entries = [{"location": n, "rev": "1", "source": "corpus"} for n in "abcde"]
    reports = {
        "a": {"verdict": "ready", "engine": "nextflow", "overlay": [], "unsupported": []},
        "b": {"verdict": "ready", "engine": "snakemake", "overlay": [], "unsupported": []},
        "c": {
            "verdict": "overlay",
            "engine": "nextflow",
            "overlay": [{"what": "apptainer.enabled = true", "why": "no apptainer profile"}],
            "unsupported": [],
        },
        "d": {
            "verdict": "unsupported",
            "engine": None,
            "overlay": [],
            "unsupported": ["neither a Nextflow nor a Snakemake pipeline"],
        },
        "e": {"verdict": "error", "error": "not found | gone"},
    }
    md = cr.render(cr.run(entries, Path("."), fake(reports)), "2026-12-15")
    assert "**Ready with no overlay: 50 % (2 of 4).**" in md
    assert "| ready | 2 |" in md and "| overlay | 1 |" in md and "| unsupported | 1 |" in md
    assert "| not fetched | 1 |" in md
    assert "| apptainer.enabled = true (no apptainer profile) | 1 | c |" in md
    assert "| neither a Nextflow nor a Snakemake pipeline | 1 | d |" in md
    assert "not fetched: not found \\| gone" in md
    assert "Most common: apptainer.enabled = true (no apptainer profile), 1 of 5 pipelines." in md


def test_render_with_nothing_checked():
    md = cr.render([], "2026-12-15")
    assert "Ready with no overlay: n/a" in md


def test_check_entry_reads_a_cached_clone_and_reports_a_failed_fetch(tmp_path):
    # a cache hit: <cache>/<slug>/pipeline is read in place, nothing is fetched
    slug = "nf-core__demo@1.2.0"
    (tmp_path / slug).mkdir()
    (tmp_path / slug / "pipeline").symlink_to(FIXTURES / "nf_ready")
    entry = {"location": "nf-core/demo", "rev": "1.2.0", "source": "corpus"}
    report = cr.check_entry(entry, tmp_path)
    assert report["engine"] == "nextflow" and report["verdict"] in cr.VERDICTS

    # a miss with an unreachable location: one entry in error, no exception
    bad = {"location": str(tmp_path / "missing-dir"), "rev": None, "source": "catalog"}
    assert cr.check_entry(bad, tmp_path / "cache2")["verdict"] == "error"


def test_main_limit_writes_the_report(tmp_path):
    corpus = tmp_path / "corpus.yaml"
    corpus.write_text("nfcore:\n  - {name: a, version: 1}\n  - {name: b, version: 2}\n")
    cache = tmp_path / "cache"
    for slug in ("nf-core__a@1", "nf-core__b@2"):
        (cache / slug).mkdir(parents=True)
        (cache / slug / "pipeline").symlink_to(FIXTURES / "nf_ready")
    out = tmp_path / "report.md"
    rc = cr.main(
        ["--corpus", str(corpus), "--cache", str(cache), "--limit", "1", "--out", str(out)]
    )
    md = out.read_text()
    assert rc == 0 and "| nf-core/a |" in md and "nf-core/b" not in md


def test_a_catalog_entry_names_its_entry_script(tmp_path, monkeypatch):
    f = tmp_path / "cat.txt"
    f.write_text("o/r@v1 sub/Snakefile\nnf-core/rnaseq\n")
    cat = cr.catalog_entries(f)
    assert cat == [
        {"location": "o/r", "rev": "v1", "source": "catalog", "main_script": "sub/Snakefile"},
        {"location": "nf-core/rnaseq", "rev": None, "source": "catalog"},
    ]
    merged = cr.merge([{"location": "o/r", "rev": "v1", "source": "corpus"}], cat[:1])
    assert [e["source"] for e in merged] == ["corpus"]  # the first entry stays
    assert merged[0]["main_script"] == "sub/Snakefile"  # taken from the later duplicate

    import spectio.check

    seen = {}
    monkeypatch.setattr(spectio.check, "check", lambda root, **kw: seen.update(kw) or {})
    (tmp_path / "o__r@v1" / "pipeline").mkdir(parents=True)  # a cache hit, nothing fetched
    cr.check_entry(cat[0], tmp_path)
    assert seen == {"main_script": "sub/Snakefile"}


def test_cli_runs():
    proc = subprocess.run(
        [sys.executable, str(Path(cr.__file__)), "--help"], capture_output=True, text=True
    )
    assert proc.returncode == 0 and "--limit" in proc.stdout

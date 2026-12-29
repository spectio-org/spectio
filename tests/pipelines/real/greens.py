#!/usr/bin/env python3
"""Count the whole pipelines that have ended green at least once, per engine, from history.jsonl.

  python3 tests/pipelines/real/greens.py [--json | --names | --modules]
  uv run -q --locked python tests/pipelines/real/greens.py --complete <db> [--since before.json]

--complete reads a copy of the server's database (`coverage.py --api`): the greens, those that show
everything on their run page, and each hole with its cause. A round reports both figures; `--since`
(the `--names` of before the round) lists only the new greens' holes.

The target counts whole pipelines only (Thomas, 2026-12-20). history.jsonl does not say whether a row was a
whole pipeline, so the partial ones are named here. When one of them ends green as a whole, delete its line.
A later round that runs a module or a single rule adds it here.

A history row of a module carries `"kind": "module"`: it never counts as a pipeline, and --modules counts
it, with the older modules named below. Its key names the module: `nextflow/nf-core/<name>`, or for a
Snakemake wrapper `snakemake/snakemake/snakemake-wrappers/<path>` (one key per wrapper, not per repository).
"""
import json
import sys
from pathlib import Path

MODULES = """anarcii chopper comet cramino cutadapt doubletdetection fastqc genrich megahit mlst mosdepth nanoplot
optitype pdb2pqr phantompeakqualtools seq2hla stardist thermorawfileparser tmalign trimgalore untar vcftools
viralconsensus""".split()
ONE_RULE = {
    "snakemake/snakemake-workflows/dna-seq-short-read-circle-map",
    "snakemake/niekwit/smallRNA-seq",
    "snakemake/IKIM-Essen/RiboSnake",
    "snakemake/zavolanlab/mirflowz",
}
# Ended "succeeded" without doing the pipeline's work: no job at all, or only the final MultiQC report.
NO_JOB = {"snakemake/WEHISCORE/CELSeq-pipeline", "nextflow/nf-core/readsimulator"}
SAME = {"snakemake/star-arriba-fusion-calling": "snakemake/snakemake-workflows/star-arriba-fusion-calling"}
PARTIAL = {f"nextflow/nf-core/{m}" for m in MODULES} | ONE_RULE | NO_JOB
HISTORY = Path(__file__).with_name("history.jsonl")


def _succeeded(path: Path) -> list[dict]:
    return [r for line in path.read_text().splitlines()
            for r in json.loads(line).get("rows", []) if r.get("result") == "succeeded"]


def _by_engine(keys: set[str]) -> dict[str, list[str]]:
    return {e: sorted(k.partition("/")[2] for k in keys if k.startswith(e + "/")) for e in ("nextflow", "snakemake")}


def greens(path: Path = HISTORY) -> dict[str, list[str]]:
    """The whole pipelines that have ended green."""
    keys = {SAME.get(r["key"], r["key"]) for r in _succeeded(path) if r.get("kind") != "module"}
    return _by_engine(keys - PARTIAL)


def modules(path: Path = HISTORY) -> dict[str, list[str]]:
    """The single modules that have ended green."""
    old = {f"nextflow/nf-core/{m}" for m in MODULES}
    return _by_engine({r["key"] for r in _succeeded(path) if r.get("kind") == "module" or r["key"] in old})


def complete(db: Path, since: Path | None = None) -> None:
    from coverage import coverage, report

    g = greens()
    found = coverage(db, g, api=True)
    print(f"NF {len(g['nextflow'])}, SMK {len(g['snakemake'])}; complete "
          f"NF {len(found['nextflow']['complete'])}, SMK {len(found['snakemake']['complete'])}")
    report(found, json.loads(since.read_text()) if since else None)


if __name__ == "__main__":
    if "--complete" in sys.argv:
        after = lambda flag: Path(sys.argv[sys.argv.index(flag) + 1])  # noqa: E731
        complete(after("--complete"), after("--since") if "--since" in sys.argv else None)
        sys.exit()
    g = modules() if "--modules" in sys.argv else greens()
    if "--json" in sys.argv:
        print(json.dumps({e: len(v) for e, v in g.items()}))
    elif "--names" in sys.argv:
        print(json.dumps(g, indent=1))
    else:
        print(f"NF {len(g['nextflow'])}, SMK {len(g['snakemake'])}")

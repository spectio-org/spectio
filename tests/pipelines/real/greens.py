#!/usr/bin/env python3
"""Count the whole pipelines that have ended green at least once, per engine, from history.jsonl.

  python3 tests/pipelines/real/greens.py [--json | --names]

The target counts whole pipelines only (Thomas, 2026-12-20). history.jsonl does not say whether a row was a
whole pipeline, so the partial ones are named here. When one of them ends green as a whole, delete its line.
A later round that runs a module or a single rule adds it here.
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


def greens(path: Path = Path(__file__).with_name("history.jsonl")) -> dict[str, list[str]]:
    keys = {SAME.get(r["key"], r["key"]) for line in path.read_text().splitlines()
            for r in json.loads(line).get("rows", []) if r.get("result") == "succeeded"} - PARTIAL
    return {e: sorted(k.partition("/")[2] for k in keys if k.startswith(e + "/")) for e in ("nextflow", "snakemake")}


if __name__ == "__main__":
    g = greens()
    if "--json" in sys.argv:
        print(json.dumps({e: len(v) for e, v in g.items()}))
    elif "--names" in sys.argv:
        print(json.dumps(g, indent=1))
    else:
        print(f"NF {len(g['nextflow'])}, SMK {len(g['snakemake'])}")

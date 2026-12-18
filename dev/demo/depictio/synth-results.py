#!/usr/bin/env python3
"""Write the published outputs of the synthetic pipeline (tests/pipelines/synthetic) without an engine.

    python3 dev/demo/depictio/synth-results.py OUTDIR

OUTDIR gets the layout `main.nf` publishes (qc/per_sample, multiqc, quant, quant/comparisons, final_report.html) and
`input/samplesheet.csv`. The task bodies are the pipeline's own `bin/synth.py` functions, so the files equal what
Nextflow or Snakemake write for the same samplesheet. This is the stand-in for the outdir of the mock run: the mock
Spectio of stubs.py does not run an engine.
"""
import csv
import os
import shutil
import sys
import tempfile

here = os.path.dirname(os.path.abspath(__file__))
synthetic = os.path.join(here, "..", "..", "..", "tests", "pipelines", "synthetic")
sys.path.insert(0, os.path.join(synthetic, "bin"))
import synth  # noqa: E402  (the pipeline's task bodies)


def main(out):
    rows = list(csv.DictReader(open(os.path.join(synthetic, "data", "samplesheet.csv"))))
    for sub in ("qc/per_sample", "multiqc", "quant/comparisons", "input"):
        os.makedirs(os.path.join(out, sub), exist_ok=True)
    shutil.copy(os.path.join(synthetic, "data", "samplesheet.csv"), os.path.join(out, "input", "samplesheet.csv"))
    with tempfile.TemporaryDirectory() as tmp:
        jsons, counts = [], []
        for r in rows:  # MAKE_READS, QC_STATS
            reads = os.path.join(tmp, f"{r['sample']}.reads.txt")
            synth.reads(r["sample"], r["n_reads"], 42, reads)
            qc = os.path.join(out, "qc", "per_sample", f"{r['sample']}.qc.json")
            synth.stats(reads, qc)
            jsons.append(qc)
            chunks = os.path.join(tmp, "chunks", r["sample"])  # SPLIT (one chunk per 100 reads), ALIGN
            synth.split(reads, (int(r["n_reads"]) + 99) // 100, chunks)
            for c in sorted(os.listdir(chunks)):
                counts.append(os.path.join(tmp, c + ".counts.tsv"))
                synth.align(os.path.join(chunks, c), counts[-1])
        mq = os.path.join(out, "multiqc")  # QC_REPORT
        synth.report(os.path.join(mq, "general_stats.tsv"), os.path.join(mq, "multiqc_data.json"),
                     os.path.join(mq, "multiqc_report.html"), *jsons)
        matrix = os.path.join(out, "quant", "counts_matrix.tsv")  # MERGE
        synth.merge(matrix, *counts)
        groups = {}
        for r in rows:
            groups.setdefault(r["group"], []).append(r["sample"])
        tables = []
        for g in sorted(groups):  # COMPARE, every group against ctrl
            if g != "ctrl":
                dest = os.path.join(out, "quant", "comparisons", f"{g}_vs_ctrl.tsv")
                synth.compare(matrix, ",".join(groups[g]), ",".join(groups["ctrl"]), dest)
                tables.append(dest)
        with open(os.path.join(out, "final_report.html"), "w") as fh:  # FINAL_REPORT
            fh.write("<!doctype html><title>Final report</title><h1>Comparisons</h1><pre>\n")
            fh.writelines(open(t).read() for t in tables)
            fh.write("</pre>\n")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: synth-results.py OUTDIR")
    main(sys.argv[1])

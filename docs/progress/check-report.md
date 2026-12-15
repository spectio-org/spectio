# `spectio check` over the corpus and the catalogs

Generated 2026-12-15 by `tools/corpus/check_report.py` ([cli §7](../specs/cli-and-shared-libraries.md#7-spectio-check-a-static-capability-report-t11-2026-12-15)). Text patterns, not an engine parse: a `ready` verdict is a static reading, not a run.

**Ready with no overlay: 78 % (18 of 23).**

| Verdict | Pipelines |
|---|---|
| ready | 18 |
| overlay | 5 |
| unsupported | 0 |

## Overlay needed, by reason

| Reason | Count | Pipelines |
|---|---|---|
| a container image (no rule and no top-level `container:` names an image) | 5 | MPUSP/snakemake-ms-proteomics, MathiasEskildsen/ONT-AmpSeq, snakemake-workflows/cyrcular-calling, snakemake-workflows/dna-seq-gatk-variant-calling, snakemake-workflows/single-cell-rna-seq |

## Per pipeline

| Pipeline | Rev | Source | Engine | Verdict |
|---|---|---|---|---|
| nf-core/demo | 1.2.0 | corpus | nextflow | ready |
| nf-core/rnaseq | 3.27.0 | corpus | nextflow | ready |
| nf-core/viralrecon | 3.0.0 | corpus | nextflow | ready |
| nf-core/methylseq | 4.2.0 | corpus | nextflow | ready |
| nf-core/molkart | 1.2.0 | corpus | nextflow | ready |
| nf-core/fetchngs | 1.13.0 | corpus | nextflow | ready |
| nf-core/sarek | 3.10.0 | corpus | nextflow | ready |
| nf-core/scrnaseq | 4.2.0 | corpus | nextflow | ready |
| nf-core/mhcquant | 3.3.0 | corpus | nextflow | ready |
| nf-core/differentialabundance | 2.0.0 | corpus | nextflow | ready |
| nf-core/mag | 5.5.0 | corpus | nextflow | ready |
| nf-core/ampliseq | 3.0.0 | corpus | nextflow | ready |
| nf-core/taxprofiler | 2.0.1 | corpus | nextflow | ready |
| nf-core/mcmicro | 2.0.0 | corpus | nextflow | ready |
| snakemake-workflows/rna-seq-star-deseq2 | v3.1.2 | corpus | snakemake | ready |
| snakemake-workflows/dna-seq-gatk-variant-calling | v2.1.1 | corpus | snakemake | overlay |
| snakemake-workflows/rna-seq-kallisto-sleuth | v4.1.1 | corpus | snakemake | ready |
| snakemake-workflows/dna-seq-varlociraptor | v6.11.3 | corpus | snakemake | ready |
| snakemake-workflows/single-cell-rna-seq | v1.1.0 | corpus | snakemake | overlay |
| snakemake-workflows/chipseq | 1345df8a53e59772486dcd9a6dde4437a97ae6ed | corpus | snakemake | ready |
| snakemake-workflows/cyrcular-calling | v2.1.1 | corpus | snakemake | overlay |
| MathiasEskildsen/ONT-AmpSeq | v1.1.2 | corpus | snakemake | overlay |
| MPUSP/snakemake-ms-proteomics | v1.1.1 | corpus | snakemake | overlay |

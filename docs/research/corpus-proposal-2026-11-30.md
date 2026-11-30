# T1 corpus proposal (2026-11-30)

Proposed public pipelines and single modules for the [next wave T1](../playbooks/next-wave.md#t1-corpus-proof-tested-by-agents) proof-testing, beside the existing `tests/pipelines/real/corpus.yaml`. The machine-readable list, with pinned versions and the source URL of each fact, is `tests/pipelines/real/corpus-proposal-2026-11-30.yaml`. Gathered by a research worker from the nf-core and GitHub APIs; nothing has run yet.

## Notes

All facts come from the URLs in proposal.yaml (nf-co.re/pipelines.json, api.github.com, github.com file pages); nothing is from memory. current-corpus.yaml entries ALL stay — no pick repeats one. Per its own notes, five of them are currently broken (chipseq conda-solve, kallisto-sleuth timeouts, cyrcular 404, ONT-AmpSeq pandas, ms-proteomics dry-run); T1 picks below can cover those classes while they are being fixed.

## Nextflow (nf-core) — why each
- bacass: fresh tag (2026-11), bacterial assembly on small test data; covers conda+apptainer (both profiles verified), 28 profiles, and fail/resume (docs/usage.md documents -resume).
- smrnaseq: fresh tag, small-RNA bulk class; README confirms -profile test,docker and protocol profiles (illumina/nexttflex/qiaseq/cats) beyond engine profiles.
- chipseq: parameter-schema slot (nextflow_schema.json seen in root listing) + a small-test bulk-samples pipeline; last release 2024-10 — [to be validated] still maintained.
- epitopeprediction: tiny peptide/protein test data, 27 profiles incl. conda/apptainer; adds a non-NGS class.
- funcscan: AMR/ARG class new to the corpus; 28 profiles verified; [to be validated] test-run duration (databases may dominate).
- rnafusion: fusion-calling class, tiny synthetic test data, 17 profiles verified; root listing confirms main.nf + nextflow_schema.json.
- pairgenomealign: pairwise genome alignment, new class; ships test, test_reads, test_small, test_full profiles (small-run knob).
- hic: 3C/Hi-C class, brand-new 3.0.0; root also has environment.yml (conda-friendly).

## Snakemake (snakemake-workflows org) — why each
- species-quantification: kraken2+bracken taxa class; .test ships config+data+resources (no network needed).
- rna-seq-xengsort: alignment/xenograft class; .test data shipped in-repo (ngs-test-data dir), fresh tag.
- rna-longseq-de-isoform: long-read DE class; test data via submodule (submodules: true, like corpus); ships a .test/profile (Snakemake profile).
- star-arriba-fusion-calling: fusion class mirroring rnafusion across engines; .test has its own Snakefile + resources.
- dna-seq-short-read-circle-map: ecDNA class; .test Snakefile + config verified; [to be validated] where input reads come from (not visible in .test).
- accel-amplicon-trimming: smallest .test of all (primers are 12/11 B) and non-default entry scripts (Snakefile_1/Snakefile_2); pinned to commit — repo has no tags and its head is from 2018 [to be validated: conda solve and exact invocation].

## Modules
- nf-core/modules pinned to commit 6ea5fbf (no tags/releases exist); fastqc, multiqc, samtools/index each ship main.nf + environment.yml (conda) + nf-test tests. [to be validated] exact nf-test command and where test data lives (module tests dirs hold only main.nf.test + snapshot).
- snakemake-wrappers v9.20.0; bio/fastqc (test/Snakefile + tiny reads verified), bio/cutadapt/se, bio/multiqc each ship environment.yaml + pinned conda env + test dir. [to be validated] exact local invocation (upstream runs them via pytest).

## Matrix gaps
- Entry script other than main.nf: every nf-core root checked (chipseq, rnafusion, hic, quantms) has main.nf — it is template-enforced. Covered on the Snakemake side (.test/Snakefile_1, .test/Snakefile); a Nextflow pick with a non-main.nf entry needs a source outside the listed ones [to be validated].
- Apptainer for chipseq/smrnaseq: unverified (READMEs predate apptainer wording) [to be validated].
- No fetched page stated expected run size/duration; only data-file sizes from listings are quoted.

# `spectio check` over the pipelines the rounds ran

Generated 2026-12-23 by `tools/corpus/check_report.py` ([cli §7](../specs/cli-and-shared-libraries.md#7-spectio-check-a-static-capability-report-t11-2026-12-15)). Text patterns, not an engine parse: a `ready` verdict is a static reading, not a run.

**Where the list comes from.** These are the whole pipelines (`kind: pipeline` in the round plans, `tests/pipelines/real/r*/`) that have a result in `history.jsonl` and are not in [the check report](check-report.md), each at the version of its last round plan row, read on 2026-12-23. Modules are left out: `check` does not judge them. The Source column `catalog` only means "from this list". The share below covers this list alone and does not change the share of [the check report](check-report.md). `agreement.py --history` reads both pages ([note §8](../research/check-agreement-2026-12-21.md)).

**Entry script elsewhere (2026-12-24).** Seven Snakemake pipelines of this list keep their Snakefile outside `workflow/Snakefile` and `Snakefile`. Their rows were judged again with `spectio check --main-script` ([cli §7.1](../specs/cli-and-shared-libraries.md#71-the-command)) and the `--snakefile` path of `tests/pipelines/real/r10/plan.yaml`: loco-pipe, hybracter, hecatomb, MeSS, Acanthophis, variantfoldrna and seq2science. All seven are `overlay`. The other 65 verdicts are as read on 2026-12-23.

**Two rows judged again (2026-12-25).** `check` gained two `unsupported` rules (symlinked Snakefile, `workflow.config_args`): ParaChrSNP and hhsuite_workflow go from `ready` to `unsupported`; fair_star_mapping and nallo were judged again and keep their verdicts ([note §10](../research/check-agreement-2026-12-21.md)). The other rows were not judged again.

**Ready with no overlay: 57 % (41 of 72).**

| Verdict | Pipelines |
|---|---|
| ready | 41 |
| overlay | 29 |
| unsupported | 2 |

## Overlay needed, by reason

| Reason | Count | Pipelines |
|---|---|---|
| a container image (no rule and no top-level `container:` names an image, and conda does not cover it: a rule that runs without `conda:` or `wrapper:`) | 23 | ImagoXV/NanoASV, Javannio/aedes-variant-calling, The-Bevilacqua-Lab/variantfoldrna, TurakhiaLab/ROADIES, WEHISCORE/CELSeq-pipeline, aehrc/isling, altintasali/GTFforge, altintasali/TEchimera-pipe, b-brankovics/bwa-gatk-fasttree-smkwf, benson1231/snakemake-rnaseq, cmc-aau/snakemake_project_template, gbouras13/hybracter, genomika-lt/qualigo, kdm9/Acanthophis, logsdon-lab/Snakemake-CutNRun, logsdon-lab/Snakemake-srf, matsengrp/mat-pcp, mbilal-OU/PathogenPhyloFlow, milesroberts-123/snake-mk, mywanuo/snakemake-qiaseq-mirna, sudmantlab/loco-pipe, tbooth/pod5_by_pore, vollgerlab/StainedGlass |
| a Python module for the engine (a rule file imports it at the top level, and neither `conda:` nor an image supplies the engine's own Python) | 5 | gbouras13/hybracter, kdm9/Acanthophis, metagenlab/MeSS, shandley/hecatomb, vanheeringen-lab/seq2science |
| a container image (no rule and no top-level `container:` names an image, and conda does not cover it: a `module`) | 2 | logsdon-lab/Snakemake-NucFlag, tdayris/fair_star_mapping |
| a container image (no rule and no top-level `container:` names an image, and conda does not cover it: a computed include) | 1 | vanheeringen-lab/seq2science |
| a rule with `threads: 0` (rule fastp_pipe declares threads: 0; Spectio sets it to 1 on SLURM) | 1 | snakemake-workflows/read-alignment-pangenome |

Most common: a container image (no rule and no top-level `container:` names an image, and conda does not cover it: a rule that runs without `conda:` or `wrapper:`), 23 of 72 pipelines.

## Per pipeline

| Pipeline | Rev | Source | Engine | Verdict |
|---|---|---|---|---|
| sanger-tol/insdcdownload | 3.0.0 | catalog | nextflow | ready |
| Ebi-Metagenomics/miassembler | v3.2.1 | catalog | nextflow | ready |
| genomic-medicine-sweden/tomte | 4.2.0 | catalog | nextflow | ready |
| sanger-tol/variantcalling | 2.1.1 | catalog | nextflow | ready |
| phac-nml/gasclustering | 0.8.3 | catalog | nextflow | ready |
| sudmantlab/loco-pipe | v0.1.0 | catalog | snakemake | overlay |
| PGScatalog/pgsc_calc | v2.3.0 | catalog | nextflow | ready |
| TurakhiaLab/ROADIES | v0.2.0 | catalog | snakemake | overlay |
| genomic-medicine-sweden/nallo | 0.13.0 | catalog | nextflow | ready |
| majssssa/ParaChrSNP | v0.2.0 | catalog | snakemake | unsupported |
| sanger-tol/readmapping | 2.1.3 | catalog | nextflow | ready |
| ImagoXV/NanoASV | v2.0.0 | catalog | snakemake | overlay |
| sanger-tol/treeval | 1.5.2 | catalog | nextflow | ready |
| gbouras13/hybracter | v0.14.1 | catalog | snakemake | overlay |
| Plant-Food-Research-Open/assemblyqc | 3.2.0 | catalog | nextflow | ready |
| shandley/hecatomb | v.1.3.4 | catalog | snakemake | overlay |
| phac-nml/mikrokondo | 0.10.5 | catalog | nextflow | ready |
| metagenlab/MeSS | v0.12.0 | catalog | snakemake | overlay |
| genepi/nf-gwas | v1.0.11 | catalog | nextflow | ready |
| kdm9/Acanthophis | 1.1.0 | catalog | snakemake | overlay |
| CDCgov/Mira-nf | v2.3.2 | catalog | nextflow | ready |
| The-Bevilacqua-Lab/variantfoldrna | v1.2.3 | catalog | snakemake | overlay |
| ebi-pf-team/interproscan6 | 6.0.3.0 | catalog | nextflow | ready |
| vanheeringen-lab/seq2science | v1.2.6 | catalog | snakemake | overlay |
| nextflow-io/rnaseq-nf | v2.4 | catalog | nextflow | ready |
| sanjaynagi/rna-seq-pop | v2.4.0 | catalog | snakemake | ready |
| MPUSP/snakemake-bacterial-rnaseq-deseq | v2.2.3 | catalog | snakemake | ready |
| simonlabcode/bam2bakR | v3.0.3 | catalog | snakemake | ready |
| vollgerlab/StainedGlass | v0.6 | catalog | snakemake | overlay |
| snakemake-workflows/read-alignment-pangenome | 2993d0676c0dfa0ec61d64ba850f7144daa5f529 | catalog | snakemake | overlay |
| aehrc/isling | f3f7dafe3e09484502278e930965ff3bc8145784 | catalog | snakemake | overlay |
| tdayris/fair_star_mapping | 1.3.3 | catalog | snakemake | overlay |
| arog-bioinfo/MeeW-Preprocessing | 7fc1c0385b41a61bedd570624e1da6338fda6a22 | catalog | snakemake | ready |
| arog-bioinfo/MeeW-Assembly | bc541feb974edd1d9b85967a114e50e71fe59811 | catalog | snakemake | ready |
| cmc-aau/snakemake_project_template | d3cc59620cdcc231833c82d78d5f5dd8420eb0fb | catalog | snakemake | overlay |
| MarieRiisgaard/snakemake_usearch_primertrim_and_subset | v1.2.0 | catalog | snakemake | ready |
| katarinagresova/wf-riboseq-align | e2f9f68a320e09ca9dad70a458dcf2f19830e86b | catalog | snakemake | ready |
| katarinagresova/wf-miRNA-EV | v0.1.0 | catalog | snakemake | ready |
| Daneshpajouh/callbench | v1.0.2 | catalog | snakemake | ready |
| genomika-lt/qualigo | 9137971679358eadbd37add01d35fa2d3c78216c | catalog | snakemake | overlay |
| Phlya/tagmap | bf1522ddd75e1fa23cdc14deccb1010ef91770e6 | catalog | snakemake | ready |
| logsdon-lab/Snakemake-CutNRun | v0.0.1 | catalog | snakemake | overlay |
| isaacvock/fastq2EZbakR | v1.1.1 | catalog | snakemake | ready |
| benson1231/snakemake-rnaseq | v1.4.0 | catalog | snakemake | overlay |
| fsu-schubert-battery/snakemake-ecell-workflow | v0.1.0 | catalog | snakemake | ready |
| EichlerLab/CDR-Finder | v1.0.5 | catalog | snakemake | ready |
| aryazand/genome_browser_workflow | ee4a7ee504efc8f7d6598d3490b07f7e425695ef | catalog | snakemake | ready |
| b-brankovics/smkwf-oligo-screening | fe41f149e8199b491ff5656709ef363626cf058f | catalog | snakemake | ready |
| csoneson/ARMOR | v1.5.12 | catalog | snakemake | ready |
| khushalsingh999267/clinvar-snakemake-pipeline | ab9bad6a526c212cc05f24b34dd827bced997c14 | catalog | snakemake | ready |
| jbloomlab/nextstrain-prot-titers-tree | 1.9.0 | catalog | snakemake | ready |
| tpinotti/ybyra | v0.7.0 | catalog | snakemake | ready |
| b-brankovics/bwa-gatk-fasttree-smkwf | bcb839f16b81c5b9334878bfa2b83b8e6bb06d45 | catalog | snakemake | overlay |
| altintasali/GTFforge | v0.1.0 | catalog | snakemake | overlay |
| altintasali/TEchimera-pipe | v0.1.0 | catalog | snakemake | overlay |
| Javannio/aedes-variant-calling | v0.1.3 | catalog | snakemake | overlay |
| logsdon-lab/Snakemake-HumAS-HMMER | cdb127736ec24516920eecef2b640d5b45eca71d | catalog | snakemake | ready |
| tbooth/pod5_by_pore | 1c5f7ef9fa96637e20083686c5624e9164c4c7f4 | catalog | snakemake | overlay |
| rdenise/hhsuite_workflow | 0.1.6 | catalog | snakemake | unsupported |
| isaacvock/THE_Aligner | v1.0.0 | catalog | snakemake | ready |
| isaacvock/NRsim | c0e454c6a899485fa89eea9a20d29b253eca78f5 | catalog | snakemake | ready |
| bethanyyk/DENV_simulations | ad21c9d4d68199b37579c41caf56f8c41a5f0f37 | catalog | snakemake | ready |
| milesroberts-123/snake-mk | e332aec5d83dff9d2a5f8f49c2a06ce9d8d62300 | catalog | snakemake | overlay |
| logsdon-lab/Snakemake-srf | 718567d15c2716dd35e81f87bc7a15f41dcb5692 | catalog | snakemake | overlay |
| logsdon-lab/Snakemake-NucFlag | v0.2.3.1 | catalog | snakemake | overlay |
| artblakey19/BulkRNAseq-Analyzer | 8b4dc3717d07b58242d0cfed6d1ba666d4904bb3 | catalog | snakemake | ready |
| mbilal-OU/PathogenPhyloFlow | v0.1.0 | catalog | snakemake | overlay |
| matsengrp/mat-pcp | 882d24458bd33771336bf18455fba4b87f7d0ecb | catalog | snakemake | overlay |
| ToLeWeiss/RNA-Seq-analysis | 6fc1346d873ab4e04743e9b0c41c273e0fd177c0 | catalog | snakemake | ready |
| WEHISCORE/CELSeq-pipeline | v0.2.2 | catalog | snakemake | overlay |
| mywanuo/snakemake-qiaseq-mirna | fa6eb2b80443d79fd8f50c25446f35aea6956e24 | catalog | snakemake | overlay |
| IKIM-Essen/ERMA | v1.0.0 | catalog | snakemake | ready |

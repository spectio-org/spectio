# Why `check` said ready and the run failed (2026-12-21)

Lot G3-AGREEMENT-CAUSES. Read only: no code, no run, no clone, no cluster. It sorts the disagreements between `spectio check` and the corpus runs, for G3 and [inbox #244](../reviews/inbox.md).

## 1. The figure

Printed by `python3 tests/pipelines/real/agreement.py --history` on 2026-12-21:

Check agreement: 35/62 (56.5 %)

Per engine (the script's `summary()` applied to each engine's rows):

- Nextflow. Check agreement: 27/31 (87.1 %)
- Snakemake. Check agreement: 8/31 (25.8 %)

The last round read is the history record of 2026-12-21T15:20+01:00 (round 14). Verdicts come from [the check report](../progress/check-report.md) generated on 2026-12-19. 79 history rows are excluded (not in the report, or env, data, container, cancelled or running).

## 2. The 27 disagreements

Sources are rows of the round tables of [T1](../progress/T1-corpus.md): "R9 row 44" is round 9, row 44; a line number is given where the round has no row. SMK is `snakemake-workflows/`, NF is `nf-core/`. All failed runs.

Groups: **see** = `check could see it` (readable in the repository without running), **Spectio** = `Spectio cause`, **run** = `only a run shows it`.

| Pipeline | Verdict | Run result | Cause (source) | Group |
|---|---|---|---|---|
| niekwit/methyl-seq | ready | failed, pipeline | its rule file imports a `Resources` class that replaces the engine's (R8 row 11; engine upgrade section, "What was wrong with the plan") | see |
| niekwit/rna-seq-salmon-deseq2 | overlay | failed, pipeline | same `Resources` clash (R9 row 7; same section) | see |
| niekwit/rna-seq-star-tetranscripts | overlay | failed, pipeline | same `Resources` clash (R9 row 19; same section) | see |
| NF sarek | ready | failed, pipeline | `memory { 7.B * fasta.size() }` gives `--mem 0M` (R7 rows 95, 98); `check` already writes it as a note | see |
| SMK rna-seq-xengsort | ready | failed, pipeline | `xengsort_index` asks memory from its input size, too little for the test data (R8 row 5; the failing log is empty, so the link to the formula is **[to be validated]**) | see |
| epigen/scrnaseq_processing_seurat | overlay | failed, pipeline | a rule's `mem_mb` is the string `'32000'` (R8 row 65) | see |
| tucca-cellag/tucca-rna-seq | ready | failed, pipeline | the test config lacks keys that the config schema requires (R8 row 50) | see |
| PathoGenOmics-Lab/VIPERA | ready | failed, pipeline | `KeyError: 'OUTPUT_NAME'`: a config key the test config lacks (R8 row 55) | see |
| SMK effect-size-estimation | ready | failed, pipeline | config key `color_scheme` missing from the test config (R9 row 44) | see |
| MPUSP/snakemake-bacterial-rnaseq-processing | ready | failed, pipeline | the sample sheet the config names does not exist at the tag (R8 row 42) | see |
| bheimbu/annoSnake | overlay | failed, pipeline | an environment file pins `defaults`-only builds that conda-forge lacks (R13 row 43) | see |
| NF airrflow | ready | failed, Spectio | `nextflow inspect` output did not parse, pre-pull skipped (R13 row 122). **Fixed** by G3-NF-PULL-ROBUST, **not run again**; the config parse error may be a second cause **[to be validated]** | Spectio |
| NF lsmquant | ready | failed, Spectio | pull job OOM-killed (R13 row 126). **Fixed** (retry with more memory) by G3-NF-PULL-ROBUST, **not run again**; why 8 G is too small is **[to be validated]** | Spectio |
| SMK dna-seq-varlociraptor | overlay | failed, Spectio | a pipe group needs 10 cores, the head runs `--cores 8` (R12 row 113). **Open**: `SLURM_CORES = 8` in `runner/headscript.py` | Spectio |
| NF molkart | ready | failed, pipeline | a model URL answers `301` (R7 row 94) | run |
| MathiasEskildsen/ONT-AmpSeq | overlay | failed, pipeline | `numpy` import error in an unpinned environment (R13 row 114) | run |
| SMK rna-seq-kallisto-sleuth | ready | failed, pipeline | `statsmodels` import error in an unpinned environment (R12 row 108) | run |
| epigen/unsupervised_analysis | ready | failed, pipeline | `TypeError` in a rule's script, Python older than 3.10 in its environment (R8 row 17) | run |
| SchlossLab/mikropml-snakemake-workflow | ready | failed, pipeline | `dplyr` join error from unpinned R packages (R11 row 104) | run |
| SMK chipseq | ready | failed, pipeline | `cutadapt_se`: `TypeError` on `NoneType \| type` (R13 row 132); origin **[to be validated]** | run |
| SMK dna-seq-gatk-variant-calling | ready | failed, pipeline | `get_vep_cache`: the same `TypeError` text (R13 row 109); origin **[to be validated]** | run |
| SMK dna-seq-mtb | overlay | failed, pipeline | `fastqc` and `process_revel_scores` fail, not isolated (R9 row 5) | run |
| MPUSP/snakemake-ont-bacterial-variants | overlay | failed, pipeline | `multiqc` fails, not isolated (R8 row 56) | run |
| niekwit/smallRNA-seq | overlay | failed, pipeline | rule `te_small` fails, not isolated (R9 row 29) | run |
| magwenelab/WeavePop | overlay | failed, pipeline | `zip()` error in the pipeline's code, and a missing test file for one rule target (R13 rows 41, 35) | run |
| dbespiatykh/TBvar | ready | failed, pipeline | `KeyError: 'L1.srt'`, likely a missing `wildcard_constraints` (R12 row 103; a reading of the tree **[to be validated]**) | run |
| zavolanlab/mirflowz | ready | failed, pipeline | `merge_tables.R` rejects an option (R14 row 13) | run |

Count: **see 11, Spectio 3, run 13.**

Two rows of the `run` group (SMK chipseq, gatk) show the same error text. It may be one cause in the engine or in Spectio's environment, not two pipeline bugs **[to be validated]**.

## 3. What the rate could be (estimates)

A row moves to agreement in two ways only: the verdict becomes `unsupported` and the run still fails, or the run succeeds. A new note or `overlay` item changes nothing, because `overlay` + failed still disagrees.

| Case (**estimate**) | All | Nextflow | Snakemake |
|---|---|---|---|
| Today (measured) | 35/62, 56.5 % | 27/31 | 8/31 |
| Every `see` row judged `unsupported`, no new false alarm | 46/62, 74.2 % | 28/31 | 18/31 |
| The two fixed Spectio causes run green | 37/62, 59.7 % | 29/31 | 8/31 |
| Both | 48/62, 77.4 % | 30/31 | 18/31 |
| The one rule of §4 | 38/62, 61.3 % | 27/31 | 11/31 |

90 % needs 56 of 62. With the current rule it is out of reach by `check` and Spectio fixes: the `run` rows alone hold the rate at 79 %. For option (b) of #244, the figure without the `run` rows is 35/49, 71.4 %, today.

## Recommendation

**Add one `check` rule.** The brief allows three; only one catches 3 rows without a false alarm.

### 4.1 Rule: a rule file replaces Snakemake's `Resources`

- **Pattern.** In the `Snakefile` or a `*.smk` file, an unindented `from <module> import … Resources` (without `as <other name>`), or `class Resources`. A rule file importing from `snakemake` itself is not a hit.
- **Verdict.** `unsupported` when the judged Snakemake is 9.16.3 or later. Measured with `snakemake --list-rules` on rna-seq-salmon-deseq2: parses up to 9.16.1, fails on 9.16.3 (T1, engine upgrade section). 9.16.2 is not measured. Without `--engine-version`, judge against the engine Spectio ships (assumed, [inbox #245](../reviews/inbox.md)). With an older version, a note only.
- **Rows caught (3).** niekwit methyl-seq, rna-seq-salmon-deseq2, rna-seq-star-tetranscripts.
- **False alarms: none found.** The `Snakefile` and `*.smk` files of the 8 Snakemake pipelines that agree as green were read at the report's revisions (`gh api repos/<p>/tarball/<rev>`, in memory): no hit. Nextflow has no such namespace.
- **Limit.** `tools/corpus/check_report.py` passes no engine version, and the agreement script reads its report. The rate moves once the report is generated again.

### 4.2 Rules looked at and not proposed

The scan was a rough text search of the same archives, plus 27 green Nextflow pipelines for the memory rule.

| Rule | Would catch | Why not |
|---|---|---|
| Test config lacks a key the pipeline reads or its schema requires | tucca, VIPERA, effect-size (3) | false alarms on green pipelines (crispr-guides, circle-map), and the text search found only tucca of the three |
| Memory computed from an input's size | sarek, xengsort (2) | false alarms: NF hic and methylseq, SMK circle-map ran green with such formulas |
| `mem_mb` given as a string | scrnaseq_processing_seurat (1) | one row |
| `defaults`-only build pins in an environment file | annoSnake (1) | one row |
| Config names a file that is not in the tree | bacterial-rnaseq-processing (1) | one row |

## 5. After round 15 and the `Resources` rule (2026-12-22)

2026-12-22, `agreement.py --history` on the regenerated report: Check agreement: 46/64 (71.9 %). The rise from 35/62 comes from round 15, not from the rule: the three `niekwit` rows it catches (methyl-seq, rna-seq-salmon-deseq2, rna-seq-star-tetranscripts) now read `unsupported`, but their last runs, on 9.16.1, failed for environment causes ([round 15 results](../progress/T1-corpus.md): rows 11, 21, 42), so they are not counted, before or after. None of the three ran green on 9.16.1.

**The printed figure is too high (counted by hand).** The round 15 record in `history.jsonl` has no failure class on any of its 11 failed rows, so the script drops all of them. By the classes in the round 15 table, rows 205 (univec-removal, `pipeline`) and 212 (PROseq_etal, `pipeline`, **[to be validated]**) are disagreements: Check agreement: 46/66 (69.7 %); Snakemake 19/37, Nextflow 27/29. The other nine are environment or engine causes, or a run cut at the time limit, and stay out.

**Rows run on 9.16.1, apart** ([inbox #245](../reviews/inbox.md): `check` judges the shipped Snakemake). Of the 66, six ran on 9.16.1: rows 17, 208, 211 and 213 ran green and agree; rows 205 and 212 failed. Without them: 42/60 (70.0 %). Row 118 (StainedGlass, green) is not in the check report.

**Classes filled in (2026-12-23).** The 11 failed rows of the round 15 record now carry the class of their last launch in the round 15 table (row 29, cut at the time limit: `unclassified`), and `agreement.py --history` counts a failed row without a class apart. It prints, with round 16 included:

```
Check agreement: 50/76 (65.8 %)
Check agreement without run-only failures: 50/71 (70.4 %)
Failed rows without a failure class (not counted): 0
```

Nextflow 27/29, Snakemake 23/47. The hand counts above and in §6 are from before round 16. Rows 205 and 212 (**[to be validated]**) now count as disagreements.

## 6. Two figures (2026-12-22, [inbox #244](../reviews/inbox.md))

`agreement.py` now prints a second figure. It leaves out the disagreements listed in `tests/pipelines/real/agreement-run-only.yaml`: failures that only a run can show. The 90 % goal applies to this second figure (Thomas, 2026-12-22).

`agreement.py --history` on 2026-12-22:

| Figure | All | Nextflow | Snakemake |
|---|---|---|---|
| Raw | 46/64, 71.9 % | 27/29, 93.1 % | 19/35, 54.3 % |
| Without run-only failures | 46/59, 78.0 % | 27/28, 96.4 % | 19/31, 61.3 % |

- **Listed (5):** molkart, ONT-AmpSeq, rna-seq-kallisto-sleuth, mikropml, mirflowz.
- **Left counted, because §2 is unsure or a file read might catch it:**
    - SMK dna-seq-mtb and ont-bacterial-variants: the failing rules are not isolated.
    - SMK dna-seq-gatk-variant-calling: origin open in §2; since attributed to the engine version ([inbox #246](../reviews/inbox.md)), which a rule might judge.
    - magwenelab/WeavePop: a test file is missing from the tree.
    - dbespiatykh/TBvar: the cause is a reading of the tree **[to be validated]**.
- **Both printed figures are too high**, for the reason given in §5 (round 15 rows without a failure class). Counted by hand, with rows 205 and 212 as disagreements: raw 46/66 (69.7 %), without run-only failures 46/61 (75.4 %).

## 7. After round 16: like with like (2026-12-23)

Lot G3-AGREEMENT-CAUSES-2. No `check` rule and no verdict changed. No run, no clone, no cluster.

The second figure now also leaves out every row whose counted run used another Snakemake version than the one `check` judged, whether it agrees or not. `check` is given no version, so it judges the engine Spectio ships (9.27.x, [inbox #245](../reviews/inbox.md)). 9.27.1 and 9.27.2 count as that version: no version limit of a `check` rule falls between them (`check.py`). The rows are listed in `tests/pipelines/real/agreement-other-engine.yaml`, with the round table row as source.

`agreement.py --history` on 2026-12-23:

| Figure | All, before | All, after | Nextflow, after | Snakemake, after |
|---|---|---|---|---|
| Raw | 50/76, 65.8 % | 50/76, 65.8 % | 27/29, 93.1 % | 23/47, 48.9 % |
| Second figure | 50/71, 70.4 % | 45/58, 77.6 % | 27/28, 96.4 % | 18/30, 60.0 % |

**13 counted rows are left out**, all run on 9.16.1: 5 that agree (unsupervised_analysis, rna-seq-star-tetranscripts, fair_genome_indexer, conservative-fold-change, create-ecdna) and 8 that disagree (methyl-seq, rna-seq-salmon-deseq2, smallRNA-seq, univec-removal, PROseq_etal, fair_rnaseq_salmon_quant, fair_gatk_mutect2, plycrsk/rna-seq-star-deseq2). The file lists 18 rows; the other 5 are not counted anyway (failure class or not in the report).

### 7.1 The seven disagreements not in §2

All seven ran on 9.16.1, so none counts in the second figure. All seven stay in the raw figure. Sources are the round tables of [T1](../progress/T1-corpus.md); code was read at the tag of the check report with `gh api`, in memory.

| Pipeline | Verdict | Run result | Cause | Group |
|---|---|---|---|---|
| niekwit/methyl-seq | unsupported | succeeded (R16 row 11) | the verdict is for 9.27, where the run fails (§4.1) | not a miss: other version |
| niekwit/rna-seq-salmon-deseq2 | unsupported | succeeded (R16 row 21) | the same | not a miss: other version |
| plycrsk/rna-seq-star-deseq2 | overlay | failed, pipeline (R16 row 231) | `workflow/rules/common.smk` calls `FTP.RemoteProvider()` at parse time | a file read could catch it |
| hzi-bifo/snakemake-workflow-univec-removal | ready | failed, pipeline (R15 row 205) | `MissingInputException` in `bwa_mem`: no rule makes `results/trimmed/…`; the files are under `.test/`, and the launch directory of the run was not read **[to be validated]** | unsure |
| isaacvock/PROseq_etal | ready | failed, pipeline (R15 row 212) | `TypeError … not Namedlist` in `align.smk`, not traced to a line **[to be validated]** | unsure |
| tdayris/fair_rnaseq_salmon_quant | overlay | failed, pipeline (R16 row 215) | `SyntaxError` in the included `fair_genome_indexer` 3.9.2 rules, not isolated **[to be validated]** | unsure |
| tdayris/fair_gatk_mutect2 | overlay | failed, pipeline (R16 row 218) | the same with 3.8.1 **[to be validated]** | unsure |

None is in the "only a run shows it" group, so `agreement-run-only.yaml` does not change.

### 7.2 The rule a file read could use

**Rule.** A rule file that calls `<provider>.RemoteProvider()` outside any function, in a file that is always included, is `unsupported` on Snakemake 8 or later. In 9.27.2 the constructor raises `NotImplementedError` ([`remote/__init__.py`](https://github.com/snakemake/snakemake/blob/v9.27.2/src/snakemake/remote/__init__.py), [migration guide](https://github.com/snakemake/snakemake/blob/v9.27.2/docs/getting_started/migration.rst)). The import alone does not fail.

**Pipelines it would touch.** 194 of the 196 Snakemake pipelines of the report were read (the two `SiYangming` archives failed to download). 7 import `snakemake.remote`:

| Case | Pipelines |
|---|---|
| Constructed on an always-included path (the rule applies) | 1: plycrsk/rna-seq-star-deseq2 |
| Constructed in a file included only if the config says so | 2: merfre/MMCAW, friendsofstrandseq/ashleys-qc-pipeline |
| Constructed in a file whose include is commented out | 1: merfre/Adaptive_Sequencing_Analysis_Workflow |
| Imported, not constructed at parse time | 3: ScanNeo2, rna-longseq-de-isoform, fair-crcc-get-data |

It fixes one disagreement, and only in the raw figure. No successor lot.

### 7.3 Seen on the way

The `Wildcards` failures of rows 215, 216, 218 and 219 on 9.27.2 have class `engine`, so they are not counted. No file of `fair_rnaseq_salmon_quant`, `fair_bowtie2_mapping`, `fair_gatk_mutect2` or `fair_macs2_calling` matched `from snakemake.io import … Wildcards` in the scan, so a read of the repository alone would not have seen them. Where the import comes from was not traced **[to be validated]**.

## 8. The pipelines `check` had never judged (2026-12-23)

Lot G3-AGREEMENT-UNJUDGED. No `check` rule and no verdict changed. No run and no cluster; shallow clones, deleted once read.

Before this lot, 99 of the 203 names of `agreement.py --history` were left out as "not in the check report". 72 of them are whole pipelines (`kind: pipeline` in the round plans) and 27 are single nf-core modules. All 72 had a version and were fetched. Their verdicts are in [the second report page](../progress/check-report-rounds.md): 43 ready, 22 overlay, 7 unsupported. `agreement.py --history` now reads both pages.

| Figure | All, before | All, after | Nextflow, before → after | Snakemake, before → after |
|---|---|---|---|---|
| Raw | 49/76, 64.5 % | 82/124, 66.1 % | 27/29, 93.1 % → 34/38, 89.5 % | 22/47, 46.8 % → 48/86, 55.8 % |
| Second figure | 44/58, 75.9 % | 72/101, 71.3 % | 27/28, 96.4 % → 34/37, 91.9 % | 17/30, 56.7 % → 38/64, 59.4 % |

- **The "before" figures differ from §7** (50/76 and 45/58) by one row: round 17 ran `snakemake-workflows/dna-seq-short-read-circle-map` again and it failed with class `pipeline` (`overlay`, so a disagreement).
- **Other engine.** Five of the new counted rows ran on 9.16.1. `StainedGlass` and `fastq2EZbakR` were listed already; `THE_Aligner`, `NRsim` and `CELSeq-pipeline` (round 17 rows 251, 252 and 261) are added to `agreement-other-engine.yaml`. `CELSeq-pipeline` counts as succeeded in the raw figure although its run had no job (round 17 table).
- **Still left out as not in the report (34).** The 27 modules, and 7 pipelines for which `check` names no engine, so they cannot be matched to a run: loco-pipe, hybracter, hecatomb, MeSS, Acanthophis, variantfoldrna and seq2science. The page lists them as `unsupported` ("neither a Nextflow nor a Snakemake pipeline"): `check` reads the repository root, and these runs started from an entry point elsewhere **[to be validated]**. Their runs failed with class `pipeline`. They are not counted as agreements.

New disagreements (15), not sorted. All failed with class `pipeline`:

| Pipeline | Engine | Verdict |
|---|---|---|
| PGScatalog/pgsc_calc | Nextflow | ready |
| genomic-medicine-sweden/nallo | Nextflow | ready |
| TurakhiaLab/ROADIES | Snakemake | overlay |
| majssssa/ParaChrSNP | Snakemake | ready |
| ImagoXV/NanoASV | Snakemake | overlay |
| sanjaynagi/rna-seq-pop | Snakemake | ready |
| MPUSP/snakemake-bacterial-rnaseq-deseq | Snakemake | ready |
| tdayris/fair_star_mapping | Snakemake | overlay |
| cmc-aau/snakemake_project_template | Snakemake | overlay |
| MarieRiisgaard/snakemake_usearch_primertrim_and_subset | Snakemake | ready |
| benson1231/snakemake-rnaseq | Snakemake | overlay |
| altintasali/GTFforge | Snakemake | overlay |
| Javannio/aedes-variant-calling | Snakemake | overlay |
| rdenise/hhsuite_workflow | Snakemake | ready |
| milesroberts-123/snake-mk | Snakemake | overlay |

## 9. The unjudged pipelines' disagreements, sorted (2026-12-24)

Lot G3-AGREEMENT-UNJUDGED-SORT. It sorts 14 rows of the §8 table and the 7 entry-script pipelines of §8 that `check` judges since G4-CHECK-ENTRY. No `check` rule and no verdict changed. No run, no clone, no cluster; files were read at the revision of [the second report page](../progress/check-report-rounds.md) with `gh api`, in memory. Causes come from the round tables of [T1](../progress/T1-corpus.md). That a file shows a cause does not mean a rule would find it without false alarms (§4.2).

Groups: **see** = a file read could catch it, **run** = only a run shows it, **unsure** = not traced, so counted.

| Pipeline | Cause (run, then file) | Group |
|---|---|---|
| sudmantlab/loco-pipe | `config.yaml` holds `/path/to/loco-pipe/…` placeholders | see |
| gbouras13/hybracter | `ModuleNotFoundError` for its own package, imported by a rule file | see |
| shandley/hecatomb | the same (`metasnek`, `attrmap`) | see |
| metagenlab/MeSS | the same (`mess`) | see |
| kdm9/Acanthophis | `ModuleNotFoundError` (`natsort`), imported by the Snakefile | see |
| vanheeringen-lab/seq2science | `ModuleNotFoundError` (`xdg`), imported by the Snakefile | see |
| The-Bevilacqua-Lab/variantfoldrna | `KeyError` `out_dir`; the Snakefile reads it with no default | see |
| ImagoXV/NanoASV | `KeyError` `QUAL`; `workflow/snakefile` line 4 reads it, upstream CI passes it with `--config` | see |
| cmc-aau/snakemake_project_template | `.test/config/config.yaml` has no `db_path`, which `map2db.smk` reads | see |
| TurakhiaLab/ROADIES | `IndexError` at line 14: `GENOMES` names `test/test_data`, which is not in the tree | see |
| Javannio/aedes-variant-calling | `MissingInputException`: the BWA index of `test/ref/tiny.fa` is not in the tree | see |
| benson1231/snakemake-rnaseq | `MissingInputException` in `run_kallisto`: the index rule is in `rules/ref.smk`, which the Snakefile does not include | see |
| genomic-medicine-sweden/nallo | `String too long 79185 > 65535` at compile; `workflows/nallo.nf` has 90278 characters (that it is this file is **[to be validated]**) | see |
| majssssa/ParaChrSNP | the root `Snakefile` is a symlink, which Spectio refuses by contract | see |
| tdayris/fair_star_mapping | `ruleorder` names a rule that does not exist (`workflow/Snakefile` line 28) | see |
| rdenise/hhsuite_workflow | `Workflow` has no `config_args`, which `rules/common.smk` line 86 reads | see |
| PGScatalog/pgsc_calc | `MATCH_VARIANTS` exits 1, not isolated **[to be validated]** | unsure |
| sanjaynagi/rna-seq-pop | a job failed; the rule of the counted run was not read **[to be validated]** | unsure |
| MPUSP/snakemake-bacterial-rnaseq-deseq | `NotImplementedError` in `process_merge_counts`; no file at v2.2.3 names it **[to be validated]** | unsure |
| MarieRiisgaard/snakemake_usearch_primertrim_and_subset | `subsample_reads` used no CPU for 2 h, cancelled **[to be validated]** | unsure |
| milesroberts-123/snake-mk | `degenotate`: no CDS exon in the test annotation; the `.test` GFF3 files hold `CDS` lines only, and what the tool needs was not read **[to be validated]** | unsure |

Count: **see 16, run 0, unsure 5.**

**altintasali/GTFforge (row 245), apart.** Its first launch was refused by Spectio (`params.versions is required`); G4-CONFIGFILE-MERGE has since fixed that cause, so it is neither run-only nor a `check` gap. The counted row is the second launch, with `versions` passed by hand: a `TypeError` in `samples.smk`, **[to be validated]**. It stays counted until the pipeline is run again.

**Newer disagreements, not sorted:** snakemake-workflows/dna-seq-short-read-circle-map (round 17), nf-core/bamtofastq and nf-core/demultiplex.

### 9.1 The figure

No row is run-only, so `agreement-run-only.yaml` does not change. `agreement.py --history` on 2026-12-24, before and after this lot:

```
Check agreement: 90/141 (63.8 %)
Check agreement without run-only failures: 80/118 (67.8 %)
```

### 9.2 The next `check` rules, largest group first

| Cause a file read could catch | Rows |
|---|---|
| A Python module the engine needs and nothing supplies. `check` already lists it as an `overlay` item; the rule is `unsupported` when the overlay cannot supply it | 5: hybracter, hecatomb, MeSS, Acanthophis, seq2science |
| A path or input that the tree does not provide and no included rule makes | 4: loco-pipe, ROADIES, aedes-variant-calling, snakemake-rnaseq |
| A config key read with no default and absent from the launch's config | 3: variantfoldrna, NanoASV, snakemake_project_template |
| One row each | nallo (string over 65535), ParaChrSNP (symlinked Snakefile), fair_star_mapping (`ruleorder`), hhsuite_workflow (removed engine API) |

**Estimate:** all 16 judged `unsupported` with no new false alarm would give 96/118 (81.4 %) on the second figure. The module group needs care: `hybracter` and `hecatomb` are on PyPI (round 13 plan), so an overlay could supply them. The config-key rule already raised false alarms in §4.2.

## 10. Certain failures: two rules kept, two dropped (2026-12-25)

Lot G3-CHECK-CERTAIN-FAILURES, on the last row of §9.2. No run, no clone, no cluster.

| Rule | Result |
|---|---|
| The entry Snakefile is a symbolic link | **kept** (ParaChrSNP) |
| A Snakefile or rule file reads `workflow.config_args` | **kept** (hhsuite_workflow). `snakemake/workflow.py` names it at [v7.32.4](https://github.com/snakemake/snakemake/blob/v7.32.4/snakemake/workflow.py) and not at [v8.0.0](https://github.com/snakemake/snakemake/blob/v8.0.0/snakemake/workflow.py) |
| `ruleorder` names a rule that no read file defines | **not written**. The rule must say nothing when a module is imported, and fair_star_mapping 1.3.3 imports modules (`workflow/rules/fair_*.smk`, two with `use rule *`), so it would be silent on its only case |
| A Nextflow `workflow` block over 65535 bytes | **dropped** after one false alarm |

**nallo's cause.** The `workflow NALLO` block of `workflows/nallo.nf` at 0.13.0 is 79205 bytes; the run reported 79185. Nextflow keeps a block's source text as a string constant ([`getSourceText`, v25.10.0](https://github.com/nextflow-io/nextflow/blob/v25.10.0/modules/nf-lang/src/main/java/nextflow/script/control/ScriptToGroovyVisitor.java)). That the 20-byte difference is how the text is cut is **[to be validated]**. But `workflows/ampliseq.nf` of nf-core/ampliseq 3.0.0, which ran green on Nextflow 26.04.0 ([T1](../progress/T1-corpus.md)), has a block of 69471 bytes by the same measure. So length alone does not prove a failure; why the two differ is **[to be validated]**.

**False alarms.** The pipelines of `greens.py --names` were fetched as tarballs into a temporary folder, at the revision of the two report pages where they list the name, else at the default branch, then deleted. `check` ran on each with the three written rules. Nextflow: 52 read, one hit (ampliseq, the dropped rule). Snakemake: 48 of 50 read, no hit; `mosaicatcher-pipeline` and `rna-seq-star-deseq2` are listed without an owner and were not fetched.

**Verdicts.** ParaChrSNP and hhsuite_workflow: `ready` → `unsupported`. fair_star_mapping stays `overlay`, nallo stays `ready`.

`agreement.py --history`, static figure (without run-only failures): before 91/131 (69.5 %), after 93/131 (71.0 %).


## 11. `overlay` rows that failed on what `check` named (2026-12-25)

Lot G3-AGREEMENT-OVERLAY-NAMED. No `check` rule and no verdict changed. No run and no cluster. `overlay` + failed still disagrees in the first two figures; this lot asks how many of those runs failed on the very thing the overlay item names, when the launch did not supply it.

**Method.** The 26 `overlay` rows that disagree in `agreement.py --history`. Items come from the two report pages. The module names behind "a Python module for the engine" are not on the pages: `check` was run on shallow clones at the report's revision, with the round 10 `--main-script` (hybracter, hecatomb, MeSS, Acanthophis, seq2science; clones deleted afterwards). Causes come from the round tables of [T1](../progress/T1-corpus.md) and, for the module rows, from the run messages in `tests/pipelines/real/r10/results/results.jsonl`. **named** = the cause is a named item; **other** = another cause; **unsure** = not isolated. A module row is named only if the missing module is one `check` listed. An image item never explains a config or path error.

| Pipeline | Item(s) `check` named | Cause of the counted run | Judgement |
|---|---|---|---|
| shandley/hecatomb | module: `metasnek` | `ModuleNotFoundError: metasnek` (r10 n 22) | **named** |
| metagenlab/MeSS | module: `Bio`, `attrmap` | `ModuleNotFoundError: attrmap` (r10 n 26) | **named** |
| kdm9/Acanthophis | module: `natsort`; image | `ModuleNotFoundError: natsort` (r10 n 30) | **named** |
| vanheeringen-lab/seq2science | module: `filelock`, `pandas_schema`, `xdg`; image | `ModuleNotFoundError: xdg` (r10 n 38) | **named** |
| gbouras13/hybracter | module: `Bio`; image | `ModuleNotFoundError: hybracter`, its own package, which `check` does not list (r10 n 18) | other |
| niekwit/smallRNA-seq | module | `te_small` cannot open a BAM file (R16 row 29) **[to be validated]** | other |
| plycrsk/rna-seq-star-deseq2 | `threads: 0` | `FTP.RemoteProvider()` at parse time (§7.1) | other |
| sudmantlab/loco-pipe | image | placeholder paths in the config | other |
| TurakhiaLab/ROADIES | image | `IndexError`: test data not in the tree | other |
| ImagoXV/NanoASV | image | `KeyError: 'QUAL'` | other |
| The-Bevilacqua-Lab/variantfoldrna | image | `KeyError: 'out_dir'` | other |
| cmc-aau/snakemake_project_template | image | no `db_path` in the test config | other |
| benson1231/snakemake-rnaseq | image | `MissingInputException` in `run_kallisto` | other |
| Javannio/aedes-variant-calling | image | `MissingInputException`: BWA index not in the tree | other |
| altintasali/GTFforge | image | `TypeError` in `samples.smk` **[to be validated]** | other |
| milesroberts-123/snake-mk | image | no CDS exon in the test annotation | other |
| epigen/scrnaseq_processing_seurat | image | `mem_mb` is a string | other |
| MathiasEskildsen/ONT-AmpSeq | image | a conda environment lacks `pandas`, numpy fails to import | other |
| magwenelab/WeavePop | image | `zip()` error in the pipeline's code (R13 row 41) | other |
| bheimbu/annoSnake | image | an environment pins `defaults`-only builds | other |
| snakemake-workflows/dna-seq-short-read-circle-map | image | cut at the 3 h limit (R17 row 266) **[to be validated]** | other |
| tdayris/fair_star_mapping | image (`module`) | `ruleorder` names a missing rule | other |
| tdayris/fair_rnaseq_salmon_quant | image (`module`) | `SyntaxError` in included rules (R16 row 215) **[to be validated]** | other |
| tdayris/fair_gatk_mutect2 | image (`module`) | the same (R16 row 218) **[to be validated]** | other |
| MPUSP/snakemake-ont-bacterial-variants | image | `multiqc` fails, not isolated (R8 row 56) | unsure |
| snakemake-workflows/dna-seq-mtb | image (`module`) | `fastqc`, `process_revel_scores` fail, not isolated (R9 row 5) | unsure |

Count: **named 4, other 20, unsure 2.** No image item explains a failure. All four named rows are Python modules, from round 10, launched with `--sdm conda` only; later rounds installed the module, and their results are not in the history record that `agreement.py` reads ([T11](../progress/T11-any-pipeline.md)). §9 and T1 row 634 give `mess` as MeSS's missing module; the run message says `attrmap`.

### 11.1 The three figures

`agreement.py --history` on 2026-12-25:

```
Check agreement: 103/154 (66.9 %)
Check agreement without run-only failures: 93/131 (71.0 %)
Check agreement, named overlay not supplied counted as right: 107/154 (69.5 %)
```

The third figure builds on the first. None of the four rows is run-only or from another engine, so applying them to the second figure as well would give 97/131 (74.0 %), counted by hand. The rows are listed in `tests/pipelines/real/agreement-overlay-named.yaml`, tied to their history record. The 90 % goal still applies to the second figure ([inbox #262](../reviews/inbox.md) asks whether to change that).

### 11.2 What stays wrong

- 22 `overlay` rows still disagree for another or an untraced cause. Most are path, config or code errors that the overlay item does not name (§9.2).
- hybracter and MeSS also need their own package in the engine environment. `check` leaves a pipeline's own folders out of the module list, so it does not name it.
- The third figure does not say that the run would have succeeded with the item supplied. It only says the first failure was the named one.

## 12. Disagreements after round 22 (2026-12-28)

Lot G3-AGREEMENT-R22. No `check` rule and no verdict changed. No run, no clone, no cluster; files were read at the pipeline's tag with `gh api`. It covers the history of this branch, up to the record of 2026-12-28T06:58.

Before this lot the second figure was 130/168 (77.4 %), with 38 rows that disagree: 1 Nextflow, 37 Snakemake. Causes come from the round tables of [T1](../progress/T1-corpus.md) and from `tests/pipelines/real/red/plan.yaml`. "R22 row 45" is round 22, row 45.

| Group | Rows |
|---|---|
| 1. Only a run shows it (listed now) | 4 |
| 2. A file shows it | 12 |
| 3. Our side: settings, time limit, engine environment or site | 13 |
| Not traced, or unsure: counted | 9 |

### 12.1 Only a run shows it

Added to `agreement-run-only.yaml`.

| Pipeline | Round, row | Evidence |
|---|---|---|
| DavideBrex/SpikeFlow | R22 45 | `workflow/envs/qc.yaml` pins no version; fastqc 0.13.0 rejects `-o` |
| PathoGenOmics-Lab/VIPERA | R22 55 | `freyja==2.0.1` and `pangolin==4.3.1` are pinned; their dependencies clarabel and gofasta are not, and reject an option |
| sanjaynagi/rna-seq-pop | R13 111 | `GenomeInfoDb` does not load; no environment file pins it. Which rule's environment is **[to be validated]** |
| mywanuo/snakemake-qiaseq-mirna | R22 262 | the URLs of `config.yaml` lines 15 to 17 give nothing from a compute node, and timed out from a laptop on 2026-12-28 |

### 12.2 A file shows it

"Rows" counts rows of this group that the rule would turn into agreements. It is read from the causes; no rule was run.

| Pipeline | File and line | Rule | Rows |
|---|---|---|---|
| TurakhiaLab/ROADIES | `workflow/Snakefile` 13: `glob_wildcards(config["GENOMES"] …)`, a folder not in the tree | an input the tree does not have | 3, with the next two |
| Javannio/aedes-variant-calling | `workflow/Snakefile` 30: BWA index files not in the tree | the same | |
| benson1231/snakemake-rnaseq | `workflow/rules/quantification.smk` 5 asks for the index of `rules/ref.smk`, which `workflow/Snakefile` 32 to 34 do not include | the same | |
| tdayris/fair_bowtie2_mapping | `workflow/rules/common.smk` 168: `snakemake.io.Wildcards` | that name on 9.27 | 2, but see below |
| tdayris/fair_macs2_calling | `workflow/rules/common.smk` 171: the same | the same | |
| snakemake-workflows/dna-seq-gatk-variant-calling | `workflow/rules/common.smk` 44: `pd.read_table(…, squeeze=True)` | `squeeze=` in a rule file | 1 |
| tdayris/fair_star_mapping | `workflow/Snakefile` 28: `ruleorder` names a missing rule | §10, not written | 1 |
| genomic-medicine-sweden/nallo | `workflows/nallo.nf`: a `workflow` block over 65535 bytes | §10, dropped on a false alarm | 1 |
| kdm9/Acanthophis | `base.rules` 227: `int()` on a resource | `int(resources.…)` on Snakemake 9 | 1 |
| bheimbu/annoSnake | `workflow/rules/envs/environment.yaml` 540: a `defaults` build, `xz=5.2.10=h5eee18b_1` | a build pin conda-forge lacks | 1 |
| altintasali/GTFforge | `samples.smk` 110: an empty cell of the sample sheet read as a number | none | 0 |
| shandley/hecatomb | `Hecatomb.smk` 30: `config['args']['host']` is None | a config key with no value (§4.2, false alarms) | 1 |

No rule qualifies for a successor lot (three rows or more, no green pipeline flagged):

- **Input not in the tree (3 rows).** They are three mechanisms: a folder named by the config, an index list in the Snakefile, and a rule file that is not included. Finding all three means resolving the rule graph, which a text rule does not do.
- **`snakemake.io.Wildcards` (2 rows).** `tdayris/fair_fastqc_multiqc` 2.5.1 has the same expression (`common.smk` 171 and 190) and ran green on 9.27.2 (R16 row 214). A rule on the name would flag it. Why it runs and the other two fail is **[to be validated]**. §7.3 found no `from snakemake.io import` because the files use the full name.

### 12.3 Our side

| Pipeline | What is wrong | Retried by |
|---|---|---|
| snakemake-workflows/dna-seq-varlociraptor | a pipe group asks for 10 cores, the run gives 8 | no lot queued |
| snakemake-workflows/dna-seq-mtb | 2 h SLURM limit, twice | no lot queued |
| snakemake-workflows/dna-seq-short-read-circle-map | cut at the 3 h limit | no lot queued |
| EichlerLab/CDR-Finder | SLURM time limit in two rules | no lot queued |
| mbilal-OU/PathogenPhyloFlow | SLURM time limit in `prokka_sample` | no lot queued |
| MPUSP/snakemake-ms-proteomics | `fragpipe_setup` fails, not read; `wget` added since | no lot queued |
| niekwit/cut_and_run | a conda environment does not build; the shared package cache was damaged **[to be validated]** | no lot queued (G4-CONDA-PKGS-JOBS changed the cache) |
| deleopemipo001-yachty/snakemake-rnaseq-de | the same | no lot queued |
| snakemake-workflows/chipseq | a job's Python cannot import `__future__`, not read | no lot queued |
| snakemake-workflows/rna-longseq-de-isoform | `.test/ngs-test-data` is a git submodule, absent from the checkout | no lot queued |
| fsu-schubert-battery/snakemake-ecell-workflow | a relative `pip` path breaks with the shared conda prefix | no lot queued |
| metagenlab/MeSS | its own package is not installed (`preflight/config.smk` 2) | no lot queued |
| vanheeringen-lab/seq2science | `xdg` is not installed, and its package is not on PyPI | no lot queued |

"No lot queued" means none was found in the queue or the briefs for this row.

### 12.4 Not traced, or unsure

| Pipeline | Why it stays counted |
|---|---|
| MPUSP/snakemake-bacterial-rnaseq-processing | `merge_counts` raises `NotImplementedError`. `red/plan.yaml` says the pandas is unpinned, but `workflow/envs/quantify_biotypes.yml` pins `pandas=2.3.2`; the script was not traced **[to be validated]** |
| MPUSP/snakemake-bacterial-rnaseq-deseq | `NotImplementedError` in `process_merge_counts`; no rule file read has that name (§9) |
| snakemake-workflows/rna-seq-xengsort | the pinned xengsort 2.2.2 writes no `-sites` output; whether a file could show it is unsure |
| snakemake-workflows/effect-size-estimation | script and a package disagree; which package is **[to be validated]** |
| MPUSP/snakemake-ont-bacterial-variants | `multiqc` report missing, cause not isolated |
| magwenelab/WeavePop | `zip()` error in the pipeline's code |
| dbespiatykh/TBvar | `KeyError: 'L1.srt'`, a reading of the tree (§2) |
| MarieRiisgaard/snakemake_usearch_primertrim_and_subset | a shell pipe hangs |
| milesroberts-123/snake-mk | what `degenotate` needs from the test annotation was not read |

### 12.5 `unsupported` rows that succeeded

`niekwit/methyl-seq` (R16 row 11) and `niekwit/rna-seq-salmon-deseq2` (R16 row 21) ran green on **Snakemake 9.16.1**. `check` was given no version, so it judged 9.27, where their own `Resources` class fails. The verdict already names the version: its reason says the engine runs such a file only up to 9.16.1, and with an engine of 9.16.1 or older named, it is a note and not `unsupported` (`check.py`, `own_resources`). No change is needed. Both rows stay out of the second figure as runs of another version.

### 12.6 The figure

`agreement.py --history` on this branch, after the four additions:

Check agreement without run-only failures: 130/164 (79.3 %)

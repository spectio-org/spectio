# Corpus failure patterns (2026-12-18)

Why real Nextflow and Snakemake runs fail in Spectio, which causes repeat, and which fixes would unblock more than one pipeline. **Status: analysis, nothing built.** Read only: no run, no cluster, no code change.

**Sources.** `T1-corpus.md` is the copy on branch `docs/corpus-r7` (`git show origin/docs/corpus-r7:docs/progress/T1-corpus.md`, rounds 1 to 7; rows 65 to 98 are the night of 2026-12-14). `T1 issues` is `docs/reviews/t1-issues-2026-12-08.md` on the same branch. `T11` is `docs/progress/T11-any-pipeline.md` and `check-report.md`. Round 8 (70 entries, `tests/pipelines/real/r8/plan.yaml`) has a plan and **no results in any source I could read**; every figure below stops at round 7.

## Summary

- Of 39 corpus pipelines, 20 have a green run (17 Nextflow, 3 Snakemake); 19 do not: 6 Nextflow, 13 Snakemake. 5 of the 19 were never run (nanoseq, rnafusion, mcmicro, single-cell-rna-seq, cyrcular-calling).
- Rank 1, **choose the Nextflow syntax parser by trying it**: 7 of the 17 green Nextflow pipelines depend on a hand-kept site list today; about 30 of the 79 never-run nf-core catalog pipelines are likely to hit it **[to be validated]**.
- Rank 2, **per-process resource overrides and floors**: 4 corpus pipelines blocked by a resource value (sarek, varlociraptor, xengsort, circle-map); catalog count not measured.
- Rank 3, **pre-pull on a compute node, with progress**: 1 corpus pipeline (mag) and about 40 catalog pipelines with 37 or more images, where the wait is hours; it turns time into green, not a failure into one.
- Not Spectio's, about 8 of the 19: pipeline rot (stale URLs, unpinned environments, a 2018 Snakefile). No Spectio fix generalises; a "tested here" badge only warns.

## Failing pipelines, latest run

Latest row per pipeline across rounds 1 to 7. Line numbers are `T1-corpus.md` unless said. "Not run" pipelines come from `corpus.yaml`.

| Pipeline | Engine | Round (row) | Class | Cause in one line | Source |
|---|---|---|---|---|---|
| nf-core/sarek 3.10.0 | Nextflow | 7 (98) | pipeline and engine | `BWAMEM1_INDEX` asks `7.B * fasta.size()`, the test fasta is tiny, Nextflow writes `--mem 0M`, SLURM reads 0 as the whole node, only power-saved big nodes fit, `NODE_FAIL` | :342, :339; issues:222 |
| nf-core/molkart 1.2.0 | Nextflow | 7 (94) | pipeline | `DEEPCELL_MESMER` downloads a model from a URL that answers `301` | :338 |
| nf-core/mag 5.5.0 | Nextflow | 7 (97) | cancelled by us | 0 of 60 images pulled after 3 h 40 min | :341 |
| nf-core/nanoseq 3.1.0 | Nextflow | not run | (predicted) | no `apptainer` profile, `max_*` params; the launch value of §7.6 item 12 is built, untried | :378; cli §7.6:290 |
| nf-core/rnafusion 4.2.0 | Nextflow | not run | none | "not tried" for the image-pull cost in rounds 2 and 5, absent from the rounds 6 and 7 plans | :132, :350 |
| nf-core/mcmicro 2.0.0 | Nextflow | not run | none | tier `manual`; no row in any round | `corpus.yaml:39` |
| species-quantification v1.0.0 | Snakemake | 2 (18) | site | `kraken2-build --download-taxonomy` uses rsync to NCBI, refused from the nodes | :115 |
| accel-amplicon-trimming `babe6dd` | Snakemake | 2 (19) | pipeline | 2018 rules use `storage`, a keyword since Snakemake 8 | :116 |
| rna-longseq-de-isoform v2.6.0 | Snakemake | 4 (34) | pipeline, and Spectio (issue 8) | `raw/` is empty because the mirror skips symbolic links; past that, `salmon --ont` fails on an unpinned salmon 2.x (row 25) | :182, :122; issues:61 |
| rna-seq-xengsort v1.2.0 | Snakemake | 2 (26) | pipeline | `xengsort_index` asks 743 MiB by `input.size_mb * 15`, OOM-killed | :123 |
| dna-seq-short-read-circle-map v1.3.0 | Snakemake | 2 (29) | pipeline | `bwa_index` hard-codes 369 GB, pending 45 min, cancelled | :126 |
| dna-seq-gatk-variant-calling v2.1.1 | Snakemake | 5 (48) | site | `repo.anaconda.com` (the `defaults` channel of a wrapper environment) is unreachable from nodes; also an old samtools pin conda cannot solve | :214; `corpus.yaml:44` |
| rna-seq-kallisto-sleuth v4.1.1 | Snakemake | 6 (64) | pipeline, not isolated | 52 of 53 jobs ran; `goatools_go_enrichment` exits 1 with one study gene | :265 |
| ONT-AmpSeq v1.1.2 | Snakemake | 7 (68) | pipeline | `fix_tax_blast` has no `pandas` in its environment, imports a foreign one, numpy C-extension `ImportError` | :312 |
| dna-seq-varlociraptor v6.11.3 | Snakemake | 7 (92) | pipeline, and the executor plugin | `threads: 0` in `trimming.smk:73` became `sbatch --cpus-per-task 0`; earlier attempts: container lacks `curl` (70), `libcrypt.so.1` missing on el10 nodes (83), OpenBLAS flake (91) | :336, :314, :327, :335 |
| MPUSP/snakemake-ms-proteomics v1.1.1 | Snakemake | 7 (71) | Spectio (fixed in code, not re-run) | no `--cores` on SLURM, so `workflow.cores` is empty; built since (§7.6 item 7) | :315; cli §7.6:285 |
| snakemake-workflows/chipseq `1345df8a` | Snakemake | 7 (81) | Spectio (fixed, not on the server) | submodule `nf-core/test-datasets` cloned whole, 300 s timeout; its cutadapt wrapper then pins an unsolvable cutadapt 2.10 | :325; `corpus.yaml:49` |
| single-cell-rna-seq v1.1.0 | Snakemake | not run | none | 2019 pipeline (tensorflow 1.10 pins) | `corpus.yaml:47`; :350 |
| cyrcular-calling v2.1.1 | Snakemake | not run | none | the RepeatMasker download its `.test` config names answers 404 | `corpus.yaml:50`; :350 |

Green at the latest run: Nextflow demo, fetchngs, pairgenomealign, epitopeprediction, smrnaseq, hic, funcscan, chipseq, bacass, ampliseq, rnaseq, methylseq, differentialabundance, taxprofiler, viralrecon, scrnaseq, mhcquant (:344); Snakemake rna-seq-star-deseq2 (row 69), star-arriba-fusion-calling (row 28), MosaiCatcher (round 4) (:344, :125, :169).

**Trend of the Spectio class.** Round 1: 1 of 7 failed Snakemake runs was Spectio's (row 15). Round 7: 3 of 14 failures (rows 67, 71, 81), all fixed or built. The remaining failures are mostly outside Spectio's launch.

## Root-cause families

"Pipelines hit" counts distinct pipelines across all rounds, not only the latest row. "Corpus unblocks" is a pipeline that would plausibly reach green with the fix and nothing else; a pipeline with a second blocker is not counted. Catalog counts are inferred from T11 and marked.

| # | Family | Pipelines hit | Evidence | Generalisable fix | Owner | Effort | Unblocks in corpus | Unblocks in catalogs |
|---|---|---|---|---|---|---|---|---|
| A | Resource value out of range: a directive that is 0, too small for the test data, or larger than any node | 6: sarek, varlociraptor, xengsort, circle-map, star-deseq2 (OOM at 1000 MB, round 1), ms-proteomics (threads from `workflow.cores`) | :339, :336, :123, :126, :33, :315; issues:222 | Per-process or per-rule resource overrides as a launch value (Snakemake `--set-resources`, `--set-threads`; Nextflow `withName` in Spectio's own `spectio.config`), plus a pre-submit floor and ceiling check that names the process and the value | Spectio code (launch value and head script); `check` already notes the sized-memory rule (cli §7.6:289) | M | 4: sarek, varlociraptor, xengsort, circle-map | not measured; run `check` over the 311 and count the memory and thread notes (first step 1) **[to be validated]** |
| B | Nextflow syntax parser: strict (default since 26.04) rejects older nf-core templates, v1 rejects newer ones | 9: chipseq, smrnaseq, hic, funcscan, viralrecon, methylseq, bacass need v1; ampliseq, sarek need v2 | :29, :30, :255, :284; issues:158 | Try the strict parser in the pre-pull's `nextflow inspect`, on a compile error rerun it with v1, record the choice per run and per catalog entry; the wrapper's list goes | Spectio code (head script); the launch value exists (`runner/headscript.py:641-646`, cli §7.6:282) | M | 0 now (the site list covers all 9); removes the list's upkeep | about 30 of the 79 never-run nf-core catalog pipelines: 7 of 17 green corpus pipelines needed v1, 41 % of 73 rounds to 30 **[to be validated, the corpus is biased to new releases]** |
| C | Image pre-pull is the wall time: many images, one slot pair, on a loaded login node | 8 image-heavy: mag (cancelled), viralrecon 7 h+, scrnaseq 7 h, mhcquant 5 h 25, taxprofiler 4 h, methylseq 3 h 30, ampliseq 1 h 30, sarek 54 images; earlier `mksquashfs` failures in 9 rows (fixed by serial pulls) | :331-:334, :337, :341, :428; issues:175 | Pull through a SLURM job on a compute node, show "n of m images" in the run, pull only the images the chosen profile uses (already the case), and a shared read-only image library per site | Spectio code (head script, run page); site for the shared library | L | 1: mag (conf. medium; it still needs 60 images) | about 40 nf-core catalog pipelines have 37 or more images: 7 of the 15 pipelines of the spec sheet do (:393-:407), 47 % of 90 **[to be validated against `nextflow inspect`]**; the gain is time, not a state change |
| D | Job environment leaks the engine's: engine `bin` first on `PATH`, engine Python or modules visible to `script:` rules, OpenBLAS thread limits on a loaded login node | 6: rna-seq-star-deseq2 (rows 14, 20, 59), rna-longseq (24), fetchngs conda (84), varlociraptor (91), kallisto-sleuth (63), ONT-AmpSeq (68, not isolated) | :34, :117, :121, :260, :328, :335, :264, :312; issues:82, 165 | The head script puts the engine's `bin` last, unsets `PYTHONPATH` and `PYTHONHOME` for jobs, sets `OPENBLAS_NUM_THREADS=1`, and `spectio doctor` runs `python` after an `activate` on a node and checks the engine version call | Spectio code (head script, `doctor`); today a site wrapper (cli §7.6:283) | S | 1 at most: ONT-AmpSeq **[to be validated: row 68 may be the pipeline's own missing `pandas`]** | every conda pipeline with `script:` rules or Python tools on a new site: not counted statically **[to be validated]** |
| E | Run-time network: a host or channel the nodes cannot reach, or a stale URL | 4: species-quantification (rsync), gatk (`defaults` channel), molkart (301), cyrcular (404, never run) | :115, :214, :338, :350; issues:136 | `spectio doctor` probes the hosts a pipeline names (`corpus.yaml` already has a `network:` key) from a compute node, and an environment value for conda channels (`CONDARC`, `CONDA_CHANNELS`) beside the `APPTAINERENV_*` mapping of §7.6 item 6 | Spectio code for the probe and the value; site for the allow-list; upstream for stale URLs (molkart, cyrcular) | S to M | 0 sure: gatk also has an unsolvable samtools pin (`corpus.yaml:44`); species-quantification needs `--use-ftp` in the rule (issues:82) | Snakemake pipelines with a wrapper environment naming `defaults`: not counted **[to be validated by a static grep of `envs/*.yaml`]** |
| F | Upstream rot or unpinned environments | 8: accel, species-quantification, single-cell-rna-seq, cyrcular, rna-longseq (salmon 2.x), ONT-AmpSeq, varlociraptor (`curl`, `threads: 0`), kallisto-sleuth, molkart | :116, :122, :312, :314, :336, :338; `corpus.yaml:47-52` | None in Spectio that changes a pipeline. Mitigate: report upstream, offer a newer tag, show "tested here on <date> with this profile" on the catalog entry (:439) | upstream; Spectio code for the badge | S | 0 | 0 |
| G | Spectio launch layout for `.test` pipelines: submodules, symbolic links, `resources/`, config location | 7: rna-longseq (rows 15, 22, 23, 34), chipseq-smk (81), star-arriba (27), species-quantification and accel (11, 12: the `.test` launch), ms-proteomics (71); all fixed except the symbolic-link mirror (issue 8) | :31, :32, :35, :119, :120, :124, :182, :315, :325; issues:53, 61 | Open: mirror directories as real directories of links (issue 8); deploy the built fixes (submodule shallow fetch, `--cores`) and rerun | Spectio code | S | 1: ms-proteomics (conf. medium); chipseq-smk and rna-longseq stay blocked by F | `snakemake-workflows` pipelines tested from `.test/`: 14 catalog rows and 8 corpus rows (check-report) |
| H | SLURM node failure read as a pipeline failure | 3 runs: taxprofiler (85, Resume green in 168 s), sarek (95, 98) | :329, :340, :342, :348, :436 | Classify `NODE_FAIL` from `sacct` in the failure summary, name the task and job, offer Resume (round 7 lesson 3) | Spectio code | S | 0 new greens (taxprofiler is green; sarek needs A) | any long run on a site with power-saved nodes |
| I | Cost, not failure: conda environments built per run by the head | demo conda (1182 s for 8 tasks), fetchngs conda, MosaiCatcher 35 min | :317, :330, :170; issues:222 | Set Nextflow's `conda.cacheDir` per user, as for images | Spectio code (generated config) **[to be validated against the config reference]** | S | 0 | all Nextflow pipelines run with `--software conda` |

Two consistency notes. T11's overlay reasons add to 84 (56 + 18 + 8 + 2, `T11-any-pipeline.md:35-39`) for 78 overlay pipelines (`T11-any-pipeline.md:26-28`); the per-reason lists overlap or the two lists come from different runs of the report, so do not add them. And `check-report.md` verdicts are static readings: no `ready` verdict has been run except the 17 Nextflow pipelines of the prototype check (`T11-any-pipeline.md:44`).

### What the static catalog verdicts add

`spectio check` predicts one more family that no run has hit, because no run was made: **Snakemake pipelines that need something the engine does not carry** (`T11-any-pipeline.md:32-39`). Of 311, 78 read `overlay`: 56 for a rule with no `conda:` or `wrapper:` (only 6 would be ready if `run:` and simple `shell:` rules were exempt, `g4-smk-condaless-rules-2026-12-17.md:35-36`), 18 import a Python module the engine lacks (the same family as D, seen from the Snakefile), 8 use a `module`, 2 a computed include. The 10 DSL1 pipelines (`T11-any-pipeline.md:41`) are unsupported by Nextflow itself and no Spectio fix unblocks them. Corpus runs fit this reading: varlociraptor's `curl` and ONT-AmpSeq's `pandas` are D and F, not a new family.

## Ranked fixes

Score = (corpus unblocked + 0.25 × catalog inferred) × confidence / effort, with effort S = 1, M = 2, L = 4. The catalog term is inferred and weighted low. With the catalog term at zero, fix 2 is first.

| Rank | Fix | Corpus | Catalog (inferred) | Confidence | Effort | Score |
|---|---|---|---|---|---|---|
| 1 | Parser by trying it (B) | 0 (7 depend on the list) | about 30 | 0.4 | M | 1.5 |
| 2 | Resource overrides and floors (A) | 4 | not measured | 0.6 | M | 1.2 |
| 3 | Pre-pull on a compute node, with progress (C) | 1 (mag) | about 40, time only | 0.3 | L | 0.8 |
| 4 | Deploy the built fixes and rerun (G) | 1 (ms-proteomics) | small | 0.5 | S | 0.5 |
| 5 | Job environment hygiene and `doctor` checks (D) | 0 to 1 | not measured | 0.3 | S | 0.3 |
| 6 | Egress probe and conda channel value (E) | 0 | not measured | 0.1 | S to M | 0.1 |
| 7 | `NODE_FAIL` summary and Resume offer (H) | 0 | long runs | 0.8 | S | 0 (a saving of manual steps) |

1. **Parser by trying it.** Gain: nf-core pipelines launch with no site list; the 7 green pipelines that need v1 (chipseq, smrnaseq, hic, funcscan, viralrecon, methylseq, bacass) and the 2 that need v2 (ampliseq, sarek) go through one rule. First step: in the pre-pull, run `nextflow inspect` strict, and on "Script compilation" / "Unexpected input" rerun with `NXF_SYNTAX_PARSER=v1`, then compare with the wrapper's list on the 17 green pipelines. Manifest heuristic and `nextflow lint` cannot do this (cli §7.6:282).
2. **Resource overrides and floors.** Gain: the four pipelines whose latest failure is a number. First step: a `resource_overrides` launch field next to `default_resources` (api §5.7), and a head-script check "cpus at least 1, memory at least 1 GB, none above the largest node" that names the rule. Policy question first: §7.6 item 11 calls the sarek overlay "the first place where Spectio changes a pipeline's resources" (:372), so Thomas must accept a launch-time override as zero-intrusion.
3. **Pre-pull on a compute node.** Gain: mag, and hours off every large nf-core run (rows 87, 88, 90, 93: 3 to 7 h of 14 min runs, :331-:337). First step: show "n of m images" from `head.out` (round 7 lesson 1, :434); the SLURM pull job comes second.
4. **Deploy and rerun.** Gain: confirms ms-proteomics with the `--cores` fix and the unrun fixes (issues 29, 30) at a cost of two runs.
5. **Job environment hygiene.** First step: move the site wrapper's `bin`-last and `APPTAINERENV_*` settings into the head script and `doctor` (the second is done, cli §7.6:284).
6. **Egress probe.** First step: a static scan of `envs/*.yaml` for `defaults`, to size the family before building.
7. **`NODE_FAIL`.** First step: read the state from `sacct` in the failure summary (issues:222, last item).

## Open questions

- **Round 8.** 70 entries were planned from 2026-12-15 (`r8/plan.yaml`); their results would confirm or break A, B and C. They are not in my sources.
- **Is a launch-time resource override zero-intrusion?** Only Thomas can say (cli §7.6, items 10 and 11 point both ways).
- **Does a generic memory floor exist for Nextflow?** A `withName` closure cannot read the pipeline's own value, so a floor may need a per-pipeline entry or the nf-spectio bridge **[to be validated]**.
- **`--set-threads` on `threads: 0`.** Whether Snakemake accepts the override for varlociraptor's rule, and `--set-resources` for circle-map's 369 GB, needs one dry run each **[to be validated]**.
- **Row 68's `pandas`.** Is the foreign module the engine's, leaked through the job environment (family D), or another? Only a run with `python -c "import pandas; print(pandas.__file__)"` in the rule settles it.
- **How many catalog pipelines need v1?** Only runs or a compile test on 79 never-run pipelines settle B's catalog count; the 30 is a rate carried from the corpus.
- **Catalog image counts.** The 40 comes from the 15-row spec sheet; a `nextflow inspect` over the catalog would give the real number.

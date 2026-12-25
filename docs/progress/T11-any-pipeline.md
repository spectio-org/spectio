# T11 · Any pipeline: spectio check over the corpus and the catalogs

!!! info "2026-12-17 · `lot/T11-PROGRESS-G4` · check over the corpus and both catalogs done; off-catalog pipelines counted on 2026-12-23"

This is [next-wave T11](../playbooks/next-wave.md): any Snakemake or Nextflow pipeline usable with no change to its repository. The check follows the [cli §7 contract](../specs/cli-and-shared-libraries.md#7-spectio-check-a-static-capability-report-t11-2026-12-15); the generated [check report](check-report.md) runs it over the corpus and both catalogs, [Bring your pipeline](../usage/bring-your-pipeline.md) tells a user what to do with the report, and §7.6's zero-intrusion audit lists every place Spectio sets something around a pipeline.

## What changed

- **A static check, built.** `spectio check <repo|path> [--rev …] [--software …] [--profile …] [--engine-version …] [--json]` reads files only: it launches no engine, container or scheduler, and its one network access is the shallow `git clone` of a repository. `nextflow.config` or `main.nf` makes a pipeline Nextflow, `workflow/Snakefile` or `Snakefile` Snakemake, anything else `unsupported`.
- **Capabilities, then three lists.** One capability list per engine (parameter schema, profiles, configfile, containers and conda, modules, entry scripts, checkpoints, minimum engine version, syntax), then launch values, overlay items and unsupported reasons, each `{what, why}`, plus notes for what the check cannot decide.
- **The verdict is advice.** `ready` exits 0, `overlay` 20, `unsupported` 21; 20 and 21 sit outside the codes of §2, so a script tells a verdict from a failure. The verdict never refuses a launch; the overlay — a config file or a profile the pipeline does not have, sitting beside it, the repository never changed — is never applied silently.
- **Overlay reasons as classes.** An overlay item names its first cause as its class — a rule that runs without `conda:` or `wrapper:`, a `module`, a computed include, an include that cannot be read, no rule declaring `conda:` — so the report groups by class.
- **Library and server.** `spectio.check.check(root, …)` is the one reader; the server calls it in `GET /workflows:inspect` and keeps the report with a catalog entry, so the catalog shows the verdict before a run (§7.5).
- **Every exit code tested (2026-12-17).** Lot `G4-CHECK-EXIT-TESTS` added 3 tests in `packages/spectio/tests/test_check.py`, so all five exit codes 0, 1, 2, 20, 21 are tested: exit 2 (unknown option, missing location, invalid `--software` choice), exit 1 (a path that is neither a directory nor owner/repo), exit 21 (a directory with no engine files, verdict `unsupported`); 0 and 20 were already tested. Fix: `check.main()` let argparse raise `SystemExit(2)` instead of returning 2; it now catches it and returns the code (the process exit code was already 2).
- **Conda-less rule audit (2026-12-17).** Of the 56 Snakemake pipelines that read `overlay` for rules without `conda:` or `wrapper:`, [the note](../research/g4-smk-condaless-rules-2026-12-17.md) counts `Would be ready if R and L rules need no image: 6 of 56` and `Would be ready if only R rules need no image: 3 of 56`; with no third-party import in any rule file the count is 2 of 56 (SarahSaadain/Single_Copy_Gene_Selector, ausswal/PromEvo). The audit recommends no exemption of `run:` or `shell` rules in `_conda_gap` on their own, and writes no inbox entry (threshold of 10 not reached). Nothing changed in code or spec.
- **Top-level import audit (2026-12-17).** [The note](../research/g4-smk-toplevel-imports-2026-12-17.md) counts, in its own words, `Ready Snakemake pipelines that import a third-party module with no image: 47 of 130`. If those read `overlay`, G4 falls from 75.2 % to 60.1 %; if all 88 that import one do, to 46.9 %; if the engine environment carries `pandas` and `numpy`, only 4 pipelines need an overlay and G4 is 74.0 % (230 of 311). The audit led to the import test of lot G4-SMK-IMPORT-TEST (commit a6c82a91), which gives 74.0 % (230 of 311) ready with no overlay; the choice is [inbox #210](../reviews/inbox.md#210-spectio-check-does-not-read-the-imports-of-a-snakefile-88-of-130-ready-snakemake-pipelines-import-a-third-party-module-lot-g4-smk-toplevel-imports-2026-12-17).
- **Imports in `run:` blocks and handlers (2026-12-17).** `spectio check` now also reads indented imports in `run:` bodies and `onstart:` / `onsuccess:` / `onerror:` handlers; [the note](../research/g4-smk-run-imports-2026-12-17.md) counts `run: blocks that import a third-party module outside the engine environment: 11 of 77`. The [check report](check-report.md) now reads `Ready with no overlay: 71 % (222 of 311)`, against 230 of 311 (74.0 %) before, so 8 pipelines flip to `overlay`.
- **Apptainer environment values (2026-12-17).** [cli §7.6 row 6](../specs/cli-and-shared-libraries.md) is done: an environment or a compute may carry an `env` mapping of `APPTAINERENV_*` values, the head script exports them shell-quoted, and `spectio doctor` warns (`apptainer_env`) when conda in Apptainer has no `APPTAINERENV_XDG_CACHE_HOME` (T1 issue 23). Sources: [cli §7.6 row 6](../specs/cli-and-shared-libraries.md) and [api-and-data-model §5.4](../specs/api-and-data-model.md).

## Evidence

Covered: the corpus, the 110 released, not archived nf-core pipelines and all 193 standardized, released Snakemake catalog workflows (`catalog_lists.py snakemake --top 0`, was the 60 most starred); 311 distinct after merging, every clone succeeded, none left unchecked.

| Verdict | Pipelines |
|---|---|
| ready | 222 |
| overlay | 78 |
| unsupported | 11 |

**71 % (222 of 311) are `ready` with no overlay.** Text patterns, not an engine parse: a `ready` verdict is a static reading, not a run; the counts come from the check, not from runs.

Overlay needed, by reason:

| Reason | Count |
|---|---|
| a rule that runs without `conda:` or `wrapper:` | 56 |
| a Python module for the engine | 18 |
| a `module` | 8 |
| a computed include | 2 |

Unsupported: 10 pipelines written in DSL1, which Nextflow 22.12 and later cannot run, and 1 that is neither a Nextflow nor a Snakemake pipeline.

- **User side.** A user reads the last line first (the verdict), then the `overlay`, `unsupported` and `launch value` lines; a `note` is something to know that the check cannot decide. The report is generated by `tools/corpus/check_report.py` (2026-12-17).
- **Prototype check (2026-12-15).** On the 17 Nextflow pipelines green in round 7, at their pinned tags, `check --software apptainer --engine-version 26.10.4` answers `ready` for all 17.
- **Exit-code tests (2026-12-17).** `pytest -q packages/spectio/tests/test_check.py` gives 33 passed.
- **Conda-less rule audit (2026-12-17).** Landed in commit 05b63c98; `grep 'Would be ready if R and L rules need no image: 6 of 56' docs/research/g4-smk-condaless-rules-2026-12-17.md` gives 1 match.
- **Top-level import audit (2026-12-17).** Landed in commit 848111a5; `grep 'with no image: 47 of 130' docs/research/g4-smk-toplevel-imports-2026-12-17.md` gives 1 match.
- **Imports in `run:` blocks (2026-12-17).** Landed in commit d5c67ae4; `grep 'outside the engine environment: 11 of 77' docs/research/g4-smk-run-imports-2026-12-17.md` gives 1 match.
- **Zero-intrusion row 4 probe (2026-12-17).** `nextflow lint` 25.10.4 flags 0 of 3 v1-only pipelines (bacass, funcscan, hic) and flags the chipseq control (79 errors), the same with `NXF_SYNTAX_PARSER=v1`; lint cannot set the parser value, so row 4 stays open. See [the probe note](../research/g4-nf-lint-2026-12-17.md).

## Off-catalog pipelines

Counted on 2026-12-24 by `python3 tests/pipelines/real/offcatalog.py` (needs `pyyaml`), from the plan rows flagged `off_catalog: true` of rounds 9 to 17 and `history.jsonl`. Only whole pipelines count.

Off-catalog: NF 5/10, SMK 9/30

G4 asks for 100 % with no change to the repository, so 26 are left. Their last failure is `pipeline` for 15, `data` for 4, `env` for 6, `spectio` for none; one (`CELSeq-pipeline`) has no failed run but ran no job, so it does not count as green.

The sample grew by 8 Snakemake pipelines, from 32 to 40, when rounds 15 to 17 were flagged: the figure was NF 5/10, SMK 5/22 before. 4 of the 8 ended green. The catalog is `data.json` of `snakemake/snakemake-workflow-catalog` at commit `534ef89bf6` ([inbox #227](../reviews/inbox.md)); Nextflow pipelines are off-catalog when outside the nf-core organisation.

"Cause" and "Repository change needed" come from the logs of each row's last failed run (for `CELSeq-pipeline`, its last run), read on login1. "Last class" is the classifier's, not the cause. Each cause starts with its kind: our plan (a missing or wrong value), Spectio, engine environment (a Python package in the engine), pipeline (its own files), data, or not known.

Causes read from the run logs on 2026-12-24: our plan 6, Spectio 3, engine environment 6, pipeline 3, data 5, not known 3 (26 rows).

| Engine | Pipeline | Last class | Cause | Repository change needed |
|---|---|---|---|---|
| NF | PGScatalog/pgsc_calc | pipeline | not known: `MATCH_VARIANTS`, `OSError: [Errno 16] Device or resource busy` on a rename in its temporary folder; tool or shared filesystem is not shown | not known |
| NF | ebi-pf-team/interproscan6 | data | our plan: no `--datadir` | no |
| NF | genomic-medicine-sweden/nallo | pipeline | pipeline: compile error `String too long` (79185 characters, limit 65535) in its own code | not known |
| NF | sanger-tol/readmapping | env | not known: earlier tasks exit 137; the last job (`SAMTOOLS_SPLITHEADER`, 50M requested) ended `NODE_FAIL` | not known |
| NF | sanger-tol/treeval | data | our plan: the input YAML gives `busco/subset/` as a relative path and the BUSCO set was not downloaded | no |
| SMK | ImagoXV/NanoASV | pipeline | our plan: the config keys its wrapper `bin/nanoasv` writes were not passed (`KeyError: QUAL`); no rule declares an environment | not known |
| SMK | MPUSP/snakemake-assembly-postprocessing | env | our plan (to be validated): run on EL10, where `paftools_vcf` finds no `libnsl.so.1` | no |
| SMK | MPUSP/snakemake-bacterial-rnaseq-deseq | pipeline | engine environment (to be validated): the rule's pandas cannot unpickle the `snakemake` object made with the engine's (`NotImplementedError`) | no |
| SMK | MathiasEskildsen/ONT-AmpSeq | pipeline | pipeline: the env of `fix_tax_blast` has no pandas; the job takes the engine's and fails on numpy | not known |
| SMK | The-Bevilacqua-Lab/variantfoldrna | pipeline | our plan: the config keys its CLI writes from `snk.yaml` were not passed (`KeyError: out_dir`) | no |
| SMK | TurakhiaLab/ROADIES | pipeline | data: the genomes of `GENOMES: test/test_data` are not in the repository, only links to them (`IndexError`) | not known |
| SMK | WEHISCORE/CELSeq-pipeline | none | data: `.test/download_test_data.sh` was not run, so no job ran | no |
| SMK | akcorut/kGWASflow | data | data: its configs name a `test/` directory that no tag has | yes (for its own test) |
| SMK | baerlachlan/smk-rnaseq-counts | data | data: its own test GTF and FASTA disagree (`subsequence cannot be larger than 540`) | yes (for its own test) |
| SMK | dbespiatykh/TBvar | pipeline | pipeline: `KeyError: 'L1.srt'` in its `get_fastq`; wildcard ambiguity (to be validated) | not known |
| SMK | fsu-schubert-battery/snakemake-ecell-workflow | env | Spectio (to be validated): its relative `pip` path resolves under the shared `--conda-prefix` Spectio sets; the archive is in the repository | no |
| SMK | gbouras13/hybracter | pipeline | engine environment: its own package was not installed (installed since) | no (import); rest not known |
| SMK | genomika-lt/qualigo | env | not known: `multiqc` plot export starts a browser (kaleido) that closes at once | not known |
| SMK | kdm9/Acanthophis | pipeline | engine environment: `natsort` was not installed (installed since) | no |
| SMK | majssssa/ParaChrSNP | pipeline | Spectio: the root `Snakefile` is a symlink, refused by its contract (not a log: the launch is refused) | yes (under today's contract) |
| SMK | metagenlab/MeSS | pipeline | engine environment: `attrmap` was not installed (installed since) | no (import); rest not known |
| SMK | mywanuo/snakemake-qiaseq-mirna | env | data: the piRNA download returned a truncated file; the miRNA rule's log is empty | not known |
| SMK | niekwit/eCLIP | env | Spectio (fixed 2026-12-25, not rerun): jobs on one node shared the per-launch package cache; the pre-build had hit its 1 h cap | no |
| SMK | shandley/hecatomb | pipeline | engine environment: `metasnek` was not installed (installed since) | no (import); rest not known |
| SMK | sudmantlab/loco-pipe | pipeline | our plan: the config and `sample_table.tsv` hold a placeholder path | no |
| SMK | vanheeringen-lab/seq2science | pipeline | engine environment: `xdg` was not installed (installed since); line 25 also imports `seq2science` itself, installable only with conda | not known |

eCLIP cause: fixed. Round 13's run `run_01MAB74GYSJ8DJK61Q4GJ8YA12` (logs read 2026-12-25): four jobs on node `smeb07-3` started together with one `/tmp/spectio-conda.*` cache and failed renaming its `.partial` files; each SLURM job now gets its own ([api §the head script](../specs/api-and-data-model.md)). The pre-build, which should have spared the jobs, ran into its 1 h cap while installing `mapping.yaml` (inferred from the file times; the log did not say, and now does). A rerun has to confirm: jobs building the same environment prefix at once are not ruled out.

### Round 20 plan

`tests/pipelines/real/r20/plan.yaml` holds 7 rows that can run again with no repository change: loco-pipe, treeval, interproscan6, assembly-postprocessing, CELSeq-pipeline, variantfoldrna and Acanthophis. Nothing ran. The `prepare`, `config`, `params` and `environment` keys are instructions for the run lot, which applies them.

Left out:

- hecatomb: its databases are 55.4 GB (70 files listed in `dbFiles.yaml`, sizes from the S3 mirror on 2026-12-24).
- hybracter and MeSS: each needs a config block that only its CLI writes, and hybracter a database install; not prepared.
- ecell, ParaChrSNP: a Spectio cause, unchanged; eCLIP: fixed after this plan.
- deseq, ONT-AmpSeq, seq2science: the engine environment or the rule's environment has not changed.
- NanoASV, ROADIES: no rule-level environment (NanoASV) or a genome download and an upstream wrapper (ROADIES, to be validated); not prepared.
- pgsc_calc, nallo, readmapping, TBvar, qualigo, qiaseq: nothing has changed since the last run.
- kGWASflow, smk-rnaseq-counts: their own test files block them.

## Next

- [Off-catalog pipelines](#off-catalog-pipelines): 26 are not green; 7 are planned in round 20, 2 have a Spectio cause (ecell, ParaChrSNP) and eCLIP's is fixed, not rerun.
- The UI capability list, one row per engine in the catalog's Launch form, waits on a board.
- The image-less Snakemake overlay rule (a pipeline whose every running rule declares `conda:` or `wrapper:` is `ready` with a note) is assumed, pending Thomas (inbox #197).
- Zero-intrusion item 4 (`NXF_SYNTAX_PARSER`) is `done` since 2026-12-24 ([cli §7.6](../specs/cli-and-shared-libraries.md#76-the-zero-intrusion-audit)): the value is set per launch (`workflow.nxf_syntax_parser`), and the corpus driver sends it for the rows whose `env` sets it. No source sets it automatically.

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

The causes come from the latest round table of [T1](T1-corpus.md) that lists the pipeline. "Repository change needed" is a reading of that cause: `no` when it lies in the plan's values, `yes` when the repository's own files block the run.

| Engine | Pipeline | Last class | Cause | Repository change needed |
|---|---|---|---|---|
| NF | PGScatalog/pgsc_calc | pipeline | `MATCH_VARIANTS` exits 1 on the test data (not isolated) | not known |
| NF | ebi-pf-team/interproscan6 | data | the plan gave no `--datadir` | no |
| NF | genomic-medicine-sweden/nallo | pipeline | Nextflow compile error `String too long` in the pipeline's own module | not known |
| NF | sanger-tol/readmapping | env | memory kills, then `SAMTOOLS_FAIDX` failed (not isolated) | not known |
| NF | sanger-tol/treeval | data | the plan's input YAML names files that are not in the repository | no |
| SMK | ImagoXV/NanoASV | pipeline | `KeyError`: the config lacks a key (`QUAL`) | not known |
| SMK | MPUSP/snakemake-assembly-postprocessing | env | `paftools_vcf` failed (`libnsl.so.1` in round 11, not re-read) | not known |
| SMK | MPUSP/snakemake-bacterial-rnaseq-deseq | pipeline | `NotImplementedError` in its own script | not known |
| SMK | MathiasEskildsen/ONT-AmpSeq | pipeline | numpy import error in an unpinned environment | not known |
| SMK | The-Bevilacqua-Lab/variantfoldrna | pipeline | `KeyError`: the config lacks a key (`out_dir`) | not known |
| SMK | TurakhiaLab/ROADIES | pipeline | `IndexError`: upstream wraps the Snakefile in `run_roadies.py` (to be validated) | not known |
| SMK | WEHISCORE/CELSeq-pipeline | none | the run ended `succeeded` but no job ran (`Neither barcode file or sample sheet was found!`) | not known |
| SMK | akcorut/kGWASflow | data | its configs name a `test/` directory that no tag has | yes (for its own test) |
| SMK | baerlachlan/smk-rnaseq-counts | data | its own test GTF and FASTA disagree | yes (for its own test) |
| SMK | dbespiatykh/TBvar | pipeline | `KeyError: 'L1.srt'`, wildcard ambiguity (to be validated) | not known |
| SMK | fsu-schubert-battery/snakemake-ecell-workflow | env | a `pip` line names a path relative to the conda prefix, which is shared (to be validated) | not known |
| SMK | gbouras13/hybracter | pipeline | the Snakefile imports the pipeline's own package, not installed | not known |
| SMK | genomika-lt/qualigo | env | `multiqc` plot export needs a Chrome browser | not known |
| SMK | kdm9/Acanthophis | pipeline | the Snakefile imports `natsort`, not installed | not known |
| SMK | majssssa/ParaChrSNP | pipeline | the root `Snakefile` is a symlink, refused by Spectio's contract | yes (under today's contract) |
| SMK | metagenlab/MeSS | pipeline | the Snakefile imports the pipeline's own package, not installed | not known |
| SMK | mywanuo/snakemake-qiaseq-mirna | env | the miRNA and piRNA download rules failed (to be validated) | not known |
| SMK | niekwit/eCLIP | env | an environment failed in the pre-build (`mapping.yaml`, cause not read) | not known |
| SMK | shandley/hecatomb | pipeline | its helper packages are not installed | not known |
| SMK | sudmantlab/loco-pipe | pipeline | the plan's config holds a placeholder path | no |
| SMK | vanheeringen-lab/seq2science | pipeline | the Snakefile imports `xdg`, not installed | not known |

## Next

- [Off-catalog pipelines](#off-catalog-pipelines): 26 are not green; the causes marked `not known` need the run logs.
- The UI capability list, one row per engine in the catalog's Launch form, waits on a board.
- The image-less Snakemake overlay rule (a pipeline whose every running rule declares `conda:` or `wrapper:` is `ready` with a note) is assumed, pending Thomas (inbox #197).
- Zero-intrusion item 4 (`NXF_SYNTAX_PARSER`) stays open, justified in [cli §7.6](../specs/cli-and-shared-libraries.md#76-the-zero-intrusion-audit): neither the manifest heuristic nor `nextflow lint` finds the v1-only pipelines, so the value is set per catalog entry or per launch.

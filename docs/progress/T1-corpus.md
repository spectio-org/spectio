# T1 · The corpus, run through Spectio on the login node

!!! info "Run 2026-12-08 on `login1.cluster.embl.de` · Spectio from `feat/corpus-j` (`autopilot/integration` at `876d3af5`) · SLURM executor, Apptainer and conda · 10 Nextflow runs of 7 nf-core pipelines (5 succeeded, on 4 pipelines), 7 Snakemake runs of 5 pipelines (none succeeded) · one Spectio bug fixed, six issue drafts · round 2 below"

This is the release-criterion-1 check of [next-wave T1](../playbooks/next-wave.md): real pipelines, launched and followed through Spectio's own HTTP API, not by calling the engines. It is a Progress page outside the pipeline (no wave), so the front-matter check of `tools/docs/check.py` does not apply to it.

## What changed

- **A server on the login node.** Spectio from this branch, in a venv under `/scratch/tweber/spectio-t1`, single user, SLURM executor (`htc-el8`), Unix socket `/tmp/spectio-25221/spectio.sock`, the Apptainer images and conda environments under `/scratch/tweber/spectio-t1`. Two environments (execution profiles): `slurm-apptainer` and `slurm-conda`, each with a 2 h limit.
- **The driver** `tests/pipelines/real/via_spectio.py` learned what the login node needed: `--execution-profile 'slurm-{software}'`, `--software`, `--default-mem-mib`, a Snakemake launch that sends no software profile (a profile named `conda` is read as the pipeline's own `profiles/conda`), `outdir` for Nextflow, a 10-minute timeout for the first launch of a pipeline (it clones and reads the config: 50 s seen), polling again when the server drops a connection, and a `.test/` params file read from GitHub when the server's path rule refuses it. 9 new unit tests in `test_via_spectio.py` (47 pass).
- **`tests/pipelines/real/collect_runs.py`** (new): the matrix rows of runs the server already holds, read from `GET /runs/{id}`. The table below was made with it.
- **One Spectio fix** (`projector/nextflow.py`, one test added and one changed): a Nextflow end with an error, no message and no failed task (an image pull that failed in the head) was `engine_fault` with an empty message. It now says where the output is. See [issue 3](../reviews/t1-issues-2026-12-08.md).
- **Six issue drafts** in [`docs/reviews/t1-issues-2026-12-08.md`](../reviews/t1-issues-2026-12-08.md). No GitHub issue was opened.

## The matrix

Every source is a Git location on GitHub at a pinned tag or commit: the Path and WorkflowHub sources were not tried. The executor is always SLURM. Duration is the server's `started_at` to `ended_at`, so queueing is not in it. Tasks are the run's `summary.tasks.total`. A failure class says whose fault it is: **Spectio**, **pipeline**, **site** or **engine**; "not isolated" means the cause was not run to the ground.

| # | Engine | Pipeline (pin) | Software | Result | Duration | Tasks | Failure class and cause | Run |
|---|---|---|---|---|---|---|---|---|
| 1 | Nextflow | nf-core/demo 1.2.0, `test` | Apptainer | succeeded | 135 s | 8 | | `run_01M9AKWA68Q4FN293G40GMAKXF` |
| 2 | Nextflow | nf-core/demo 1.2.0, `test` | conda | succeeded | 1605 s | 8 | (conda environments built by the head on a loaded login node) | `run_01M9ANQRHYW14RKFQ9AC9JPX7K` |
| 3 | Nextflow | nf-core/fetchngs 1.13.0, `test` | Apptainer | succeeded | 256 s | 39 | (one task retried) | `run_01M9AM4Z59Z6QQ0G8SXFCRNAXH` |
| 4 | Nextflow | nf-core/pairgenomealign 3.0.5, `test` | Apptainer | succeeded | 275 s | 20 | | `run_01M9ANB8FD9MEKC66A38TJZ562` |
| 5 | Nextflow | nf-core/epitopeprediction 3.2.0, `test` | Apptainer | succeeded | 1716 s | 17 | | `run_01M9APNS136E0M14FB9HSGMC64` |
| 6 | Nextflow | nf-core/bacass 2.7.0, `test` | Apptainer | failed | 129 s | 1 | **site**: `mksquashfs: Failed to create thread` pulling images, two runs at once ([issue 5](../reviews/t1-issues-2026-12-08.md)) | `run_01M9AM4ZA99D7SKFEC66A47ZB9` |
| 7 | Nextflow | nf-core/bacass 2.7.0, Resume of 6 | Apptainer | failed | 1336 s | 11 | **pipeline**: PROKKA exit 2 (`parallel` and `blastp` in its container); not isolated | `run_01M9AMV48VN752HHT94GT513PC` |
| 8 | Nextflow | nf-core/bacass 2.7.0, Resume of 7 | Apptainer | failed | 71 s | 14 | the same PROKKA task, so not a flake | `run_01M9APB56GK4GTPDS4H4GRTS0G` |
| 9 | Nextflow | nf-core/chipseq 2.1.0, `test` | Apptainer | failed | 73 s | 0 | **pipeline**: `nextflow.config:303 Unexpected input: '('` under Nextflow 26.10.4's strict parser; `engines.nxf_syntax_parser = "v1"` exists for this and was not tried | `run_01M9ARE8866ACGBXNCA26KB3ST` |
| 10 | Nextflow | nf-core/smrnaseq 2.4.1, `test` | Apptainer | failed | 23 s | 0 | **pipeline**: `main.nf` "Script compilation failed", the same family as 9 | `run_01M9ARKDC0Y4D7WCQJTVA8ERYM` |
| 11 | Snakemake | species-quantification v1.0.0, `.test` | conda | failed | 402 s | 1 | **pipeline**: `kraken2-build` (NCBI taxonomy and library download) fails in 22 s on the node, empty log; not isolated. Before the `.test` workaround: `MissingInputException` ([issue 1](../reviews/t1-issues-2026-12-08.md)) | `run_01M9AMG8V1P3ZVZTK64TQZGQPQ` |
| 12 | Snakemake | accel-amplicon-trimming `babe6dd`, `.test` | conda | failed | 18 s | 0 | **pipeline**: its 2018 rules use a variable called `storage`, a keyword since Snakemake 8. It also needs `--snakefile .test/Snakefile_1` ([issue 2](../reviews/t1-issues-2026-12-08.md)) | `run_01M9AMX18ZKADX3JDGKKA9Y8KT` |
| 13 | Snakemake | rna-seq-star-deseq2 v3.1.2, `.test` | conda | failed | 3656 s | 53 | **pipeline**: `fastp_pe` OOM-killed at Snakemake's default 1000 MB (4 jobs) | `run_01M9AN2GN5MF14XA2RQ7B02KAF` |
| 14 | Snakemake | rna-seq-star-deseq2 v3.1.2, `.test`, 8 GB per job | conda | failed | 147 s | 51 | **engine**: `rseqc_gtf2bed` (a `script:` rule): `ModuleNotFoundError: No module named 'gffutils'` inside the job, though the environment has it | `run_01M9ARPS2PDP9KW09GCAZTBGQA` |
| 15 | Snakemake | rna-longseq-de-isoform v2.6.0, `.test` | conda | failed | 16 s | 0 | **Spectio**: the pipeline reads `samples.csv` next to the config file, and Spectio's config file is `.spectio/params.json` ([issue 1](../reviews/t1-issues-2026-12-08.md)) | `run_01M9AQB9FJB536XXTWQ51W63R2` |
| 16 | Snakemake | rna-seq-xengsort v1.2.0, `.test` | conda | failed | 1208 s | 19 | `xengsort_index` fails in 25 s, empty log; not isolated (the job asked 743 MB) | `run_01M9AQDTAV52B4894MYZNTYH3X` |
| 17 | Snakemake | rna-seq-xengsort v1.2.0, `.test`, 16 GB per job | conda | failed | 140 s | 15 | the same `xengsort_index` job, with the memory given | `run_01M9ARPS3QMTJKX99NKK3BCW1G` |

**Summary.** Nextflow: 5 of 10 runs succeeded, on 4 pipelines (the others: bacass in three runs, and two older pipelines against the strict config parser). Snakemake: 0 of 7 runs. Each pipeline got a definite result. Every Snakemake pipeline of this list is a `snakemake-workflows` repository that its authors test from `.test/`, and Spectio 0.0.1 cannot run those as they do ([issue 1](../reviews/t1-issues-2026-12-08.md)); the workaround of this run (below) got the jobs to SLURM, and the failures after that are the pipelines' or the engine's.

Not reached: the rest of both lists (rnaseq, sarek, funcscan, hic, rnafusion for Nextflow; dna-seq-varlociraptor, star-arriba-fusion-calling, dna-seq-short-read-circle-map and the other `.test` pipelines for Snakemake), Apptainer on Snakemake, WorkflowHub and path sources, and the Strand-seq and nf-core fork demonstrators.

### Features

| Feature | What was seen |
|---|---|
| Parameter schema | `POST /runs` validated against the schema: `outdir` is required and no nf-core `test` profile sets it (`422 params.outdir`), while `input` came from the `test` profile (api §5.12). |
| Profiles | `test` with `apptainer` or `conda` on Nextflow; the environment (`slurm-apptainer`, `slurm-conda`) carries the executor, the partition and the software for Snakemake. |
| Config file | A `.test` config is refused by the catalog and by inspect (a part starting with `.`): read from the Git host by the driver and sent as `params`. |
| Resources | Snakemake's default 1000 MB per job killed `fastp_pe`; `default_resources.mem_mib` in the launch fixed that one. |
| Failure and resume | bacass: a failure in the head (image pull), Resume (the 6, 7, 8 chain) went on to the next failure. Both parent and children are in the UI. |

## Workarounds and how this was set up

On the Mac, with the repository at this branch:

```console
$ npm --prefix web ci && npm --prefix web run build      # the screens, needed by the wheel
$ for p in spectio-sdk spectio spectio-server; do uv build --wheel --out-dir whl packages/$p; done
$ scp whl/*.whl login1.cluster.embl.de:/scratch/tweber/spectio-t1/whl/
```

The `spectio` wheel carries no bridges when it is built without Java and Nextflow. On login1 they were built next to the install: `engine-bridges/nf-spectio/build.sh` with `NEXTFLOW` set to a Nextflow dist file, copied with the Snakemake logger module into `site-packages/spectio/_bridges/`. Then `spectio init --data-dir … --runs-root … --port 8091 --partition htc-el8 --nextflow nextflow.sh --snakemake snakemake.sh` with `SPECTIO_CONFIG` in the data directory (the directory and every parent must be `0700`), an `environments.toml`, and `spectio serve --pane` in a tmux session `spectio-t1` with `NXF_HOME`, `APPTAINER_CACHEDIR` and `SPECTIO_SOFTWARE_CACHE` under `/scratch/tweber/spectio-t1`. The engine wrappers set `XDG_CACHE_HOME` there too, since Snakemake's wrapper cache otherwise goes to `~/.cache`. For Snakemake, `extra_args = {snakemake = ["--directory", ".test"]}` in `spectio.toml`.

Then, from the Mac, a tunnel and the driver:

```console
$ ssh -N -L 127.0.0.1:8091:/tmp/spectio-25221/spectio.sock login1.cluster.embl.de
$ cd tests/pipelines/real
$ uv run python via_spectio.py --server http://127.0.0.1:8091 --server-key "$KEY" \
    --execution-profile 'slurm-{software}' --engine nextflow --name demo --software apptainer
$ uv run python via_spectio.py … --engine snakemake --name rna-seq-star-deseq2 --software conda --default-mem-mib 8192
$ uv run python collect_runs.py --server http://127.0.0.1:8091 --server-key "$KEY" run_01…=pipeline run_01…
```

`$KEY` is `/tmp/spectio-25221/server.key` on login1: the driver uses it to mint a sign-in link, and it is never printed. The port of the tunnel must be the `port` of `spectio.toml` (8091), since the Host header is checked.

## Examples for the UI review

Real runs, on the server above:

- **fetchngs** `run_01M9AM4Z59Z6QQ0G8SXFCRNAXH`: 39 tasks of 7 processes, 1, 2 and 4 CPUs, **one retried task** (attempt 2).
- **pairgenomealign** `run_01M9ANB8FD9MEKC66A38TJZ562`: 20 tasks of 12 processes, 1, 2 and 4 CPUs, peak memory up to 373 MB, a **MultiQC report** (`multiqc/multiqc_report.html`) and FastQC-style reports.
- **epitopeprediction** `run_01M9APNS136E0M14FB9HSGMC64`: 17 processes, a 28-minute run, peak memory 858 MB, a **MultiQC report**.

Also useful: **demo** `run_01M9AKWA68Q4FN293G40GMAKXF` (8 tasks, MultiQC and FastQC reports, 2 minutes), and the **bacass chain** (6, 7, 8 above) for a failed run with two Resume children, the largest task using 2.7 GB. None of the runs combines a MultiQC report with a retry.

## Evidence

- `uv run python -m unittest test_via_spectio` in `tests/pipelines/real`: 47 tests, OK.
- `uv run pytest tests/test_projector_nextflow.py` in `packages/spectio-server`: 50 passed. The wider selection (`-k "fail or engine or projector or ingest"`) has 7 failures, all `FileNotFoundError` or sandbox failures that were there before this change (`tests/api/test_failure.py` fails the same on the stashed tree).
- The matrix above: `collect_runs.py` against the server, 2026-12-08 between 11:41 and 14:00 (CET). The causes in the last column were read from `head.out`, the SLURM job logs and `sacct`; "not isolated" marks the ones that were not.
- **Not checked:** the UI itself was not opened; the Snakemake runs under the `.test` workaround carry no SLURM accounting in Spectio (the server drops `sacct` lines whose `WorkDir` is outside the launch directory: "4 lines … dropped for their WorkDir" in the server log), so their resource columns are empty.
- Site facts seen: login1 has 128 CPUs, load average above 45 during the runs; conda environments are built by the head, which was slow here: nf-core/demo with conda took 28 minutes for 8 tasks, and most of the hour of the first rna-seq-star-deseq2 run went to building environments.

## Round 2: the Snakemake corpus with the pipeline's own test launch

!!! info "Run 2026-12-08, evening, same server on `login1` · Spectio from `feat/corpus-r2` (`autopilot/integration` with PR #483, plus three small fixes) · 15 Snakemake runs of 7 pipelines (2 pipelines succeeded) · 3 Nextflow runs of 2 pipelines (none succeeded) · `extra_args` removed from `spectio.toml`"

PR #483 added `workflow.workdir`, `workflow.params_file` and `workflow.main_script` for Snakemake ([api §5.6](../specs/api-and-data-model.md)). The server of round 1 was updated to this branch (wheels built on the Mac, installed into the same venv, bridges kept) and `extra_args = {snakemake = ["--directory", ".test"]}` was removed. `via_spectio.py` sends the three fields from the corpus entries (`workdir` and `main_script` are new keys of `corpus-proposal-2026-11-30.yaml`; `corpus.yaml`'s `directory` is the workdir), reads no `.test` config itself any more, and has 6 new tests (50 pass).

### What worked, what was fixed

- **The launch works as the authors test.** The launch directory mirrors `.test/`, `--configfile .test/config.yaml` and `--snakefile .test/Snakefile_1` are passed, and the outputs, `.snakemake/` and the SLURM jobs' `WorkDir` stay in the launch directory.
- **SLURM accounting fills in and Results shows the outputs.** Every submitted job of every run has its `sacct` line (peak memory, elapsed time), within a few minutes of the first read; only local rules have none (`no_job_id`). The Results tab of the rna-seq-star-deseq2 run lists `results/qc/multiqc_report.html` and four fastp reports. Round 1's "4 lines dropped for their WorkDir" is gone.
- **Three small Spectio fixes**, each with a test: a workdir's `resources/` files are linked into a real `resources/` (star-arriba's input lives there); a schema `"default": null` is no default (nf-core/hic was refused `422`); and `via_spectio` as above. Issue drafts 7 to 11 are in [`docs/reviews/t1-issues-2026-12-08.md`](../reviews/t1-issues-2026-12-08.md).
- **Round 1's Snakemake "engine" failure was the site setup.** The engine wrapper put its own Python first on `PATH`, so a conda `script:` rule ran the wrong Python (issue 11). Fixed in the wrapper; two pipelines then ran past it.

### The matrix (round 2)

Software is conda on `slurm-conda` for all Snakemake runs, 8 GB default memory per job unless noted. Duration is `started_at` to `ended_at`. **SLURM accounting** is the share of tasks that have their `sacct` line, with the largest peak memory; the others are local rules.

| # | Pipeline (pin) | Result | Duration | Tasks | SLURM accounting | Failure class and cause | Run |
|---|---|---|---|---|---|---|---|
| 18 | species-quantification v1.0.0 | failed | 729 s | 1 | 1 of 1, peak 202 MB | **site**: `kraken2-build --download-taxonomy` uses rsync to NCBI, refused from the nodes (issue 11) | `run_01M9B5A5AZ41DMMJZM2YHTT3T5` |
| 19 | accel-amplicon-trimming `babe6dd`, `.test/Snakefile_1` | failed | 20 s | 0 | none (no job) | **pipeline**: its 2018 rules use `storage`, a keyword since Snakemake 8; the Snakefile and the config were found (the launch is right) | `run_01M9B5A5AWPG52BM999P9ZW4QT` |
| 20 | rna-seq-star-deseq2 v3.1.2 | failed | 743 s | 53 | 8 of 8, peak 1.8 GB | **setup**: `rseqc_gtf2bed` ran the engine's Python (issue 11), fixed after this run | `run_01M9B5A5CWAGNPMJPDE3ETB11K` |
| 21 | rna-seq-star-deseq2 v3.1.2 | **succeeded** | 1077 s | 53 (20 rules) | 50 of 50, peak 4.3 GB | MultiQC report and fastp reports in Results | `run_01M9B6B8AQ0N4J6SPFMRJDSDMC` |
| 22 | rna-longseq-de-isoform v2.6.0 | failed | 19 s | 0 | none | **Spectio**: the test data is a submodule that a Git location does not fetch (issue 7) | `run_01M9B5D3S47P0FK0D6PS15BNVR` |
| 23 | rna-longseq-de-isoform v2.6.0, data copied by hand | failed | 18 s | 0 | none | **Spectio and pipeline**: the pipeline walks its working directory, `os.walk` does not enter a linked directory (issue 8) | `run_01M9B5GHQ41XKZ1AQKCT40GSDQ` |
| 24 | rna-longseq-de-isoform v2.6.0, plus a `raw/` directory | failed | 2348 s | 52 | 9 of 13, peak 627 MB | **setup**: `filter_reads` ran the engine's Python (`No module named 'Bio'`) | `run_01M9B5P41453HR4G9QF31G0J9T` |
| 25 | rna-longseq-de-isoform v2.6.0 | failed | 543 s | 52 (30 run) | 24 of 24 jobs, peak 607 MB | **pipeline**: `count_reads` calls `salmon quant --ont`, which salmon 2.x refuses (the environment is unpinned) | `run_01M9B80RNKZT0GADTD5RWYJY7C` |
| 26 | rna-seq-xengsort v1.2.0, 16 GB default | failed | 251 s | 15 (6 run) | 6 of 6, peak 1.4 GB | **pipeline**: `xengsort_index` asks 743 MiB by its own formula (`input.size_mb * 15`), a default cannot raise it; killed by the OOM killer (issue 9) | `run_01M9B7DDXWB827YQVG8SEX7TQV` |
| 27 | star-arriba-fusion-calling v1.0.2, `.test/Snakefile` | failed | 0 s | 0 | none | **Spectio**: `.test/resources/` (an input) was not linked, fixed here (issue 11) | `run_01M9B65EQ45V3NK24E7GNV43GE` |
| 28 | star-arriba-fusion-calling v1.0.2, `.test/Snakefile` | **succeeded** | 1533 s | 10 | 9 of 9 jobs, peak 5.7 GB | the largest memory of the round | `run_01M9B7DCWHXWV678WMATWJHCDR` |
| 29 | dna-seq-short-read-circle-map v1.3.0, `.test/Snakefile` | cancelled | 3496 s | 22 (8 done) | 9 of 9 jobs | **pipeline**: `bwa_index` asks 369 GB (hard-coded), the largest node has 386 GB and was busy: pending for 45 minutes with an estimate 11 days out (issue 10); cancelled by us | `run_01M9B6CQX8X7EE6RG1S8FYG2BG` |
| 30 | nf-core/hic 3.0.0, `test` | failed | 230 s | 5 | 5 of 5, peak 438 MB | **site**: `mksquashfs: Failed to create thread` pulling images, with one run alone (issue 5). An earlier launch was refused `422` (null schema default), fixed here | `run_01M9B96PS30CHH3DW5BC12V1RH` |
| 31 | nf-core/funcscan 4.0.0, `test` | failed | 94 s | 4 | 4 of 4, peak 98 MB | **site**: the same `mksquashfs` failure | `run_01M9B907545B57HHNPT624VKS1` |

Run 20 and 24 were launched before the wrapper fix, run 22 and 23 before the data was in place (the matrix keeps them: they are what the launch did). Run 27 was launched before the `resources/` fix. The two runs of xengsort and of rna-seq-star-deseq2 of round 1 (13, 14, 16, 17) are superseded by 21 and 26.

**Summary.** Snakemake: every entry now has a definite result. **2 succeeded** (rna-seq-star-deseq2, star-arriba-fusion-calling), **5 failed for a cause that is not Spectio's launch**: kraken2's rsync (site), `storage` as a variable (accel), `salmon --ont` (rna-longseq), the xengsort memory formula (rna-seq-xengsort), and 369 GB hard-coded in circle-map (cancelled). Spectio's own gaps found on the way: submodules (7), linked directories (8), `resources/` (fixed). Nextflow: hic and funcscan, the two unrun entries that were tried, failed on the site's image pulls; rnafusion was not tried for the same reason. The Nextflow total of both rounds is 5 of 13 runs succeeded.

Not reached: the corpus' other Snakemake workflows (dna-seq-gatk-variant-calling, kallisto-sleuth, varlociraptor, single-cell-rna-seq, chipseq, cyrcular-calling, ONT-AmpSeq, ms-proteomics), nf-core rnafusion, rnaseq and sarek, and pre-pulled images for hic and funcscan.

### Examples for the UI review (round 2)

- **Snakemake, MultiQC and varied resources:** `run_01M9B6B8AQ0N4J6SPFMRJDSDMC` (rna-seq-star-deseq2): 53 tasks of 20 rules, `results/qc/multiqc_report.html` and fastp reports, 1, 4, 8 and 24 CPUs at 8 GB requested, peaks up to 4.3 GB, all with SLURM accounting.
- **Snakemake, largest memory:** `run_01M9B7DCWHXWV678WMATWJHCDR` (star-arriba-fusion-calling): 10 tasks, peak 5.7 GB.
- **A failed Snakemake run with accounting and an OOM:** `run_01M9B7DDXWB827YQVG8SEX7TQV` (xengsort, 674 MB of 743 MB requested).
- **A run that waits for resources and is cancelled:** `run_01M9B6CQX8X7EE6RG1S8FYG2BG` (circle-map, one task asking 369 GB).
- **Retries and MultiQC (Nextflow):** still round 1's fetchngs `run_01M9AM4Z59Z6QQ0G8SXFCRNAXH` (a retried task) and pairgenomealign `run_01M9ANB8FD9MEKC66A38TJZ562` (MultiQC); no run has both.

### Evidence (round 2)

- `uv run --no-project --with pyyaml --with pytest python -m pytest test_via_spectio.py` in `tests/pipelines/real`: 50 passed (`test_run_corpus.py` has the 2 failures of round 1, the sandbox's `TMPDIR` link).
- `packages/spectio/tests/test_headscript.py`: 161 passed, 4 failed (`test_cancel_during_the_listing`, `test_resume_head_script_*`), the same 4 on the tree without the change. `packages/spectio-server/tests/api/test_defaults.py`: 33 passed.
- The rows above come from `GET /runs/{id}` and `GET /runs/{id}/tasks` of the server, read 2026-12-08 between 17:00 and 19:30 (CET); the causes from `head.out`, the SLURM job logs and `sacct`. The manual steps are in issues 7, 8 and 11 (the submodule and a `raw/` directory in the cached checkout, the engine wrapper).
- **Not checked:** the UI itself was not opened; no Snakemake run was resumed.

## MosaiCatcher on login1 (round 3, partial)

!!! info "2026-12-08, evening · Spectio from `feat/mosaic-login1` (`autopilot/integration` at `885eab45`) on `login1` · **stopped at Thomas's request before the run could finish**: no result"

The check of release criterion 3: MosaiCatcher v2.5.6 (`friendsofstrandseq/mosaicatcher-pipeline`, Snakemake, conda) launched through the API as the Launch screens would.

- **Server updated** to this branch (wheels built on the Mac, reinstalled in the venv, bridges kept, `spectio serve` restarted with no run active). The catalog entry `mosaicatcher` (v2.5.6) carries the seed descriptor of the Inputs step.
- **Test data** under `/scratch/tweber/mosaic-t1` (about 0.5 GB): `mosaicatcher-testdata` (the pipeline's `.tests` submodule): `data/RPE-BM510/bam` (18 cells, chr17), `ref/chr17.fa`; `mosaicatcher-referencedata` copied into `workflow/data` of the cached checkout, by hand (issue 7). The container image (4.2 GB compressed) was not used: the pipeline supports conda only.
- **Launch body** (`POST /runs`): `workflow` v2.5.6 Snakemake, `execution_profile: slurm-conda`, `default_resources.mem_mib: 4096`, `params`: `data_location`, `ashleys_pipeline: false`, `reference: hg38`, `samples_to_process: ["RPE-BM510"]`, `chromosomes: ["chr17"]`, `window: 200000`, `use_light_data: true`, `references_data.hg38.reference_fasta` pointing at `chr17.fa` (what the pipeline's own CI config does).
- **Inputs step checked in the UI** over the tunnel (headless Playwright): descriptor source shown, BAM/FASTQ switch, preview "RPE-BM510, 18 items", reference choices (7 names from `references_data`), output note "Results go into the data folder". Screenshots in the scratchpad `mosaic/shots/`.
- **Run `run_01M9BSZDH1KFGM1CJNEAES7TB4`**: started 22:49, spent its time building the `rtools` conda environment in the head (preflight estimate: about 72 min of environment and BSgenome downloads, no SLURM job yet), then **cancelled by us** at 22:56 when the cluster was needed; no SLURM job had been submitted. Two earlier launches failed on the login-shell timeout (issue 12).
- **To do:** run it to the end (the conda environments are partly built in `software-cache/conda`), then check the run page, Results and Tasks resources in the UI. Drafts in [issues 12](../reviews/t1-issues-2026-12-08.md).
- **Reproduce:** register the entry with the seed (`packages/spectio-server/tests/data/catalog/mosaicatcher.inputs.yaml`), fill `workflow/data` of the cached checkout from `mosaicatcher-referencedata`, then send the body above.

## MosaiCatcher run to the end, and the corpus again (round 4, 2026-12-09)

!!! info "2026-12-09 · Spectio from `feat/mosaic-login1` (`autopilot/integration` at `f1405af1`, lot A part 1) on `login1`, `SPECTIO_LOGIN_SHELL_TIMEOUT=90` · MosaiCatcher v2.5.6 **succeeded**: 227 of 227 jobs in 1 h 58 min · 3 corpus reruns, none green · no Spectio code change"

- **MosaiCatcher `run_01M9E8BVXSD096ZT9304VPT6SS`: succeeded, 1 h 58 min (20:37 to 22:35 UTC), 227 of 227 jobs** (47 at the first DAG, 227 after the checkpoints; 3 DAG updates), no failure, no retry. Same launch body as round 3 (above), conda, `slurm-conda`, 4 GB default per job. The submodules (`workflow/data`, `.tests`) were fetched by the launch itself (lot A): no hand copy. Peak memory 1.8 GB, mean CPU use 48 % over 49 measured jobs. Outputs (`counts`, `ploidy`, `sv_calls`, `final_results`, `plots`) are in `/scratch/tweber/mosaic-t1/data/RPE-BM510/`.
- **Where the time went:** about 35 minutes of conda environments built by the head (`mc_bioinfo_tools`, `rtools`: the "pre-built" `rtools` directory had no `.env_setup_done` and was rebuilt), then queueing. `htc-el8` had 280 jobs pending: 7 of this run's jobs waited with an estimate of 9 hours (`Reason=Priority`); they were moved to `htc-el10` by hand (`scontrol update JobId=… Partition=htc-el10`, only jobs whose `WorkDir` is this run's launch directory) and ran at once. Issue 10 (no queue hint) applies.
- **UI over the tunnel (headless Playwright):** Inputs step (descriptor, preview "RPE-BM510, 18 items"), run page (8 of 8 stages, 227 succeeded, peak memory, CPU and memory use), Jobs tab, Results tab. **One gap:** Results shows the launch directory ("3 files, no HTML report"), while MosaiCatcher writes into `data_location` (the descriptor says `output: data_folder`): [issue 13](../reviews/t1-issues-2026-12-08.md). Screenshots: `mosaic/shots/` of the session scratchpad (`3-inputs-preview.png`, `4-run.png`, `5-jobs.png`, `5-results.png`).
- **Reproduce:** the body of round 3 to `POST /runs`; the launch is synchronous on this server (202 `preparing` is lot A part 2, merged as #495 and not yet installed here).

### Corpus reruns (the entries that were not green)

`nextflow.sh` on login1 now exports `NXF_SYNTAX_PARSER=v1` (site setting, for nf-core pipelines older than Nextflow 26's strict parser) and `APPTAINER_MKSQUASHFS_PROCS=1`. Two runs at a time at most, MosaiCatcher included.

| # | Pipeline | Result | Duration | Tasks | Class and cause | Run |
|---|---|---|---|---|---|---|
| 32 | nf-core/chipseq 2.1.0, `test`, Apptainer | failed | 122 s | 0 | **site**: the strict-parser error of run 9 is gone with `NXF_SYNTAX_PARSER=v1`; the head then fails pulling an image (`mksquashfs … Failed to create thread`, issue 5; the `PROCS=1` variable has no effect) | `run_01M9E8E8XAAY8ZM6R5AHVFNAVD` |
| 33 | nf-core/smrnaseq 2.4.1, `test`, Apptainer | failed | 189 s | 10 (aborted) | **site**: the same, after the parser passed | `run_01M9E8HZZQ1H7X9JR8NNB6DJNG` |
| 34 | rna-longseq-de-isoform v2.6.0, conda | failed | 32 s | 0 | **pipeline**: the submodule is now fetched by the launch (issue 7 closed), but the pipeline wants `raw/` with reads that its CI links by hand; the mirror skips symbolic links by design, so `raw/` is empty (issue 8) | `run_01M9E8RSBMCT5QSDFXWKS4MDQJ` |

Not rerun, because the cause is unchanged and not Spectio's: bacass (PROKKA container), accel-amplicon-trimming (`storage` keyword), rna-seq-xengsort (memory formula), circle-map (369 GB), species-quantification (rsync to NCBI), rna-longseq-de-isoform past `raw/` (`salmon --ont`); hic and funcscan fail on the same image-pull limit as 32 and 33. **Totals:** Nextflow 5 of 15 runs green, Snakemake 2 pipelines of 7 green, plus MosaiCatcher (Snakemake, conda) green.

## Round 5: the Nextflow corpus with the pre-pull (2026-12-10)

!!! info "2026-12-10 · Spectio from `autopilot/integration` at `133086bc` (PR #497) plus the fixes of PR #498 on `login1`, server restarted six times with `SPECTIO_LOGIN_SHELL_TIMEOUT=90`, no run active at each update · 2 Nextflow pipelines newly green or green again (smrnaseq, fetchngs), chipseq at 214 of 215 tasks · 6 runs of the final attempt, 49 rows in all · the pre-pull works: 170 images, 62 GB, in `/scratch/tweber/.spectio/images` (mode 0700), reused from run to run"

Goal: rerun the nf-core pipelines that the `mksquashfs` failure blocked, now that the head pre-pulls their images one at a time into `/scratch/tweber/.spectio/images` ([api §5.4](../specs/api-and-data-model.md#54-environments-001)).

### What the first runs showed

PR #497's pre-pull did not work as built on a real login node. Five defects, all Spectio's, each fixed with a test ([T1 issue 16](../reviews/t1-issues-2026-12-08.md)):

| # | Run (attempt) | What was seen | Fix |
|---|---|---|---|
| 35 to 37 | `run_01M9FMXHHYR7AMSVM50C1FJ6NC`, `…HHX7SEKKESM13EENBF7`, `…HHW6MSA3P12QP6B0T9X` (bacass, chipseq, smrnaseq) | **Spectio**: `succeeded` after 2 seconds with 0 tasks while the head was still pulling: `nextflow inspect` loaded `nf-spectio`, whose `onFlowComplete` went into the run's events. The head then failed on `biocontainers/deeptools:3.5.5` from Docker Hub (no registry in front) and exited 1. | inspection events to `.spectio/inspect-events`; registry from `nextflow config -flat` |
| 38 to 40 | `run_01M9FNQT3Y5BGT2FD6VTB34FDQ`, `…3XYPF6092DSTH6E64Y`, `…3ZRTRKB6G1SM0G1466` | the registry was right (`quay.io/biocontainers/…`), 25 images pulled for bacass, then **`write … disk quota exceeded`** in `~/.apptainer/cache` (the head has no wrapper to set `APPTAINER_CACHEDIR`); chipseq and smrnaseq had pulled depot URLs that the apptainer engine never asks for (a first, wrong attempt to make `inspect` name them) | blob cache `<image cache>/.blobs`; the inspect left as the engine runs |
| 41 to 43 | `run_01M9FPFFA…` | **site**: `mksquashfs: Failed to create thread` on the first image of 2 of 3 runs (default of 128 threads) | `APPTAINER_MKSQUASHFS_PROCS=8`, three tries per image |

The driver also read `202 preparing` as a refused launch (`test_a_202_launch_is_followed_while_the_run_is_preparing`).

### Round 5 proper

Attempt 4 (bacass `run_01M9FR4MBB3023T57650QDXH86`, chipseq `…ADVGB9VE7EDRXK92J`, smrnaseq `…90W6G9TMM6MY3BY0W`) pre-pulled for 1 h 20 min (34, 36 and 24 images; a `community.wave.seqera.io` image takes 5 to 20 minutes under a load of 30 to 60, [issue 17](../reviews/t1-issues-2026-12-08.md)), then ran into two setup problems that were not Spectio's code: the engine wrapper `nextflow.sh` of this server forced `NXF_SINGULARITY_CACHEDIR` to its own directory, so the engine ignored the per-user cache and pulled in parallel again (`mksquashfs: Failed to create thread`, chipseq and smrnaseq failed); and `htc-el8` had 339 jobs pending with starts 9 hours out while `htc-el10` was idle (issue 14). The wrapper now keeps a value that is already set, and a second execution profile `slurm-apptainer-el10` (partition `htc-el10`) was added instead of moving jobs by hand. Attempt 5 reused the cache: the head printed `image cached` for every image (36, 24 and 34 lines), pulled nothing, and the engine started within a minute.

| # | Engine | Pipeline (pin) | Software | Result | Duration | Tasks | Class and cause | Run |
|---|---|---|---|---|---|---|---|---|
| 44 | Nextflow | nf-core/smrnaseq 2.4.1, `test` | Apptainer | **succeeded** | 919 s | 244 | first green; the strict-parser failure of run 10 is gone with `NXF_SYNTAX_PARSER=v1`, the image pulls with the pre-pull | `run_01M9G2DM9ZZB5Y4SXJBZDSM4RS` |
| 45 | Nextflow | nf-core/chipseq 2.1.0, `test` | Apptainer | failed | 1174 s | 215 | **pipeline**: 214 tasks ran; `MULTIQC` exit 1, `kaleido` cannot start its Chromium inside the container (`Failed to start Kaleido subprocess`) | `run_01M9G2DMA1M5C6A00ZT3DGGT4T` |
| 46 | Nextflow | nf-core/bacass 2.7.0, `test` | Apptainer | failed | 1185 s | 12 | **pipeline**: `PROKKA` exit 2, the failure of runs 7 and 8; the images were no longer the problem | `run_01M9G2DM9XJP1X4RBVPC4A0AHM` |
| 47 | Nextflow | nf-core/fetchngs 1.13.0, `test` | Apptainer | **succeeded** | 576 s | 39 | 6 images pulled by the head (the others were in the cache of an earlier run), one at a time | `run_01M9G3XCR5DK3YZYZDG6684H82` |
| 48 | Snakemake | dna-seq-gatk-variant-calling v2.1.1, `.test` | conda | failed | 95 s | 0 | **site**: `repo.anaconda.com` (the `defaults` channel of a snakemake-wrapper environment) is not reachable from the node: `CondaHTTPError … CONNECTION FAILED`; `curl` from login1 answers nothing either | `run_01M9G3XCR3Z2F18K567S58QXMQ` |
| 49 | Snakemake | rna-seq-kallisto-sleuth v4.1.1 | conda | refused at launch | 11 s | 0 | **pipeline**: its `config.schema.yaml` has `required:` under `properties:` (an indentation slip), so the schema is not valid JSON Schema and Spectio says "the pipeline's schema cannot be used" ([issue 18](../reviews/t1-issues-2026-12-08.md)) | `run_01M9G3XCREJ8E1XR1QB4W0HNBW` |

Not run: nf-core hic and funcscan (not tried, the same images route as the three), ampliseq and sarek (hours of pre-pull each, and the weekly budget was past its target), the second Snakemake workflow with Apptainer (a conda-only corpus entry has no `container:` to deploy), a second round of rows 35 to 43 (superseded by 44 to 46).

**Greens.** Nextflow: **5 pipelines** now have a green run (demo, fetchngs, pairgenomealign, epitopeprediction, **smrnaseq**), against 4 before; chipseq has 214 of 215 tasks green, bacass fails in a task as before. 7 of 28 Nextflow runs of the five rounds are green (round 5 itself: 2 of 4 runs that reached the engine; the 9 attempts of rows 35 to 43 stopped in the head). Snakemake: **3 pipelines** green (rna-seq-star-deseq2, star-arriba-fusion-calling, MosaiCatcher), unchanged: the two new entries failed on the site and on a pipeline schema.

### Evidence (round 5)

- `packages/spectio/tests/test_prepull.py`: 9 passed (4 new: registry, blob cache and threads, retry, qualified names). `test_headscript.py`: the 4 failures of the baseline (`test_cancel_during_the_listing`, `test_resume_head_script_*`) and nothing else; 1 new test.
- `uv run --with pytest python -m pytest test_via_spectio.py` in `tests/pipelines/real`: 51 passed.
- The pre-pull itself, seen in `head.out` of the runs: `spectio: image pulled: quay.io/biocontainers/…` lines, one image at a time, files in `/scratch/tweber/.spectio/images` (mode 0700, reused from one run to the next: `image cached` for the second run's shared images).
- Rows 44 to 49 are `collect_runs.py` output of 2026-12-10, 14:50 to 15:10 (CET); causes from `head.out`, the SLURM logs and the pipelines' schema. No run is left running; the server is the one that was running at the start, with `execution-profiles.toml` extended by `slurm-apptainer-el10` and `slurm-conda-el10` (partition `htc-el10`) and `nextflow.sh` keeping a preset image-cache directory.
- **Not checked:** the UI; whether `kaleido` fails on any apptainer site or only here (`-B /scratch`, no `--writable-tmpfs`).

## Round 6: hic and funcscan green, Snakemake in Apptainer (2026-12-10, evening)

!!! info "2026-12-10 · Spectio from `autopilot/integration` at `b959ea8e` (PR #498, #499) plus three small fixes of this branch, applied to the running server as single files (the web screens were not rebuilt) · `login1`, htc-el10 · 8 Nextflow runs of 4 pipelines (hic and funcscan **green**), 7 Snakemake runs of 2 pipelines (rna-seq-star-deseq2 **green in Apptainer**) · greens per pipeline: Nextflow 5 to 7, Snakemake 3 to 3 · the window was at 94 % at the end: sarek and ampliseq were launched and stopped in their pre-pull"

Same setup as rounds 4 and 5. Two more execution profiles were added to the server (the files are re-read, no restart): the compute `slurm-conda-apptainer` (software `conda` then `apptainer`, `-B /scratch`) and the profile `slurm-conda-apptainer-el10` on `htc-el10`, for Snakemake with its conda environments built inside the pipeline's container (`--software-deployment-method conda apptainer`). Nextflow runs used `slurm-apptainer-el10`.

### Fixes of this round

Each is small, has its test, and is applied to the server at the time of the run that needed it.

| Fix | Cause | Test |
|---|---|---|
| The environment's `apptainer_args` reach Nextflow as `apptainer.runOptions` ([issue 20](../reviews/t1-issues-2026-12-08.md)) | nf-core/hic: `hicPlotDistVsCounts` died `cannot create a temporary file … /scratch/jobs/<id>`: Nextflow passed SLURM's `TMPDIR` into the container, which had no `-B /scratch` (only Snakemake used `apptainer_args`) | `test_nextflow_config_carries_the_environments_apptainer_args` |
| A schema that is not valid JSON Schema is not checked, not refused ([issue 18](../reviews/t1-issues-2026-12-08.md)) | rna-seq-kallisto-sleuth was refused `422` at launch | `test_a_schema_that_is_not_json_schema_is_not_checked` |
| An error on a value that only the pipeline's own defaults supply is a warning ([issue 21](../reviews/t1-issues-2026-12-08.md)) | nf-core/sarek 3.10.0: `freebayes_filter = 30` in its config, typed `string` in its schema: the launch failed in `preparing` | `test_a_default_that_the_pipelines_own_schema_rejects_is_a_warning` |

### The matrix (round 6)

Duration is `started_at` to `ended_at` of the last attempt; for a Nextflow run it includes the pre-pull. Tasks are the run's final count.

| # | Engine | Pipeline (pin), software | Result | Duration | Tasks | Class and cause | Run |
|---|---|---|---|---|---|---|---|
| 50 | Nextflow | nf-core/hic 3.0.0, `test`, Apptainer | failed | 1382 s | 22 | **Spectio** (fixed): `HIC_PLOT_DIST_VS_COUNTS` and the job's `TMPDIR`, as above; the 21 other tasks passed | `run_01M9G6FTKWZANF52HS4HAB02PY` |
| 51 | Nextflow | nf-core/funcscan 4.0.0, `test`, Apptainer | cancelled by us | 7183 s | 0 | still pre-pulling after 2 h (31 images, a load of 120); cancelled to update the server, the pulled images stayed in the cache | `run_01M9G6FTR37PAGPA7W8Y9EQV2Q` |
| 52 | Nextflow | nf-core/hic 3.0.0, `test`, Apptainer | **succeeded** | 1316 s | 24 | with the fix; images from the cache | `run_01M9GDVWYKAHKW7FB0GCHG9VFJ` |
| 53 | Nextflow | nf-core/funcscan 4.0.0, `test`, Apptainer | **succeeded** | 2904 s | 66 | the `RUNDBCAN_DATABASE` task took about 30 minutes (a download) | `run_01M9GDVWYHEQFJHCC4QCS0AR9G` |
| 54 | Nextflow | nf-core/ampliseq 3.0.0, `test`, Apptainer | failed | 64 s | 0 | **site**: `main.nf` uses a `params { }` block (Nextflow 26 syntax) and the wrapper forced `NXF_SYNTAX_PARSER=v1` ([issue 22](../reviews/t1-issues-2026-12-08.md)) | `run_01M9GFAJ3RBKSP9RA8FHM7NKHV` |
| 55 | Nextflow | nf-core/ampliseq 3.0.0, `test`, Apptainer | cancelled by us | 5974 s | 0 | the wrapper now picks `v2` for ampliseq and sarek; 42 images, 3 pulled in 1 h 40 min, one of them `qiime2` (40 min and still pulling) ([issue 24](../reviews/t1-issues-2026-12-08.md)) | `run_01M9GFMN5J945T3H6QNWHDYQ99` |
| 56 | Nextflow | nf-core/sarek 3.10.0, `test`, Apptainer | failed in `preparing` | | 0 | **Spectio** (fixed): `params.freebayes_filter: 30 is not of type 'string'` (issue 21) | `run_01M9GHQCZQEMJ93MDKYMHGSB0V` |
| 57 | Nextflow | nf-core/sarek 3.10.0, `test`, Apptainer | cancelled by us | 125 s | 0 | the fix works (the run reached the pre-pull); 54 images, so not waited for | `run_01M9GNHG4RRH873YSSJWACH4YE` |
| 58 | Snakemake | rna-seq-star-deseq2 v3.1.2, conda inside Apptainer | failed | 430 s | 0 | **site**: Snakemake's `conda info` in the container got the wrapper's `XDG_CACHE_HOME`, read-only there ([issue 23](../reviews/t1-issues-2026-12-08.md)) | `run_01M9G6WQ3SDHQWV3286C4KX3VN` |
| 59 | Snakemake | the same | failed | 61 s | 0 | **site**: `snakemake.sh --version` died `OpenBLAS … pthread_create failed` on a loaded login node; relaunched | `run_01M9G7NVHRHGM1VP9T9BF3WTH6` |
| 60 | Snakemake | the same | failed | 259 s | 0 | **site**: the image's own `.condarc` lists `defaults`, `repo.anaconda.com` is not reachable (issue 19); `rseqc.yaml` | `run_01M9G8GVY5DETT3C4JM91V4J4C` |
| 61 | Snakemake | the same | failed | 188 s | 0 | **site**: the same with `CONDA_CHANNELS` set, which only adds channels; `biomart.yaml` | `run_01M9G8VP18F1DEBBGFVAX2THXF` |
| 62 | Snakemake | the same, `CONDA_DEFAULT_CHANNELS=conda-forge` | **succeeded** | 2352 s | 51 | the environments were built inside `continuumio/miniconda3` (one image, 306 MB) | `run_01M9G98G8G52K1T1Z85M48SH7N` |
| 63 | Snakemake | rna-seq-kallisto-sleuth v4.1.1, conda inside Apptainer | failed | 3101 s | 61 | **pipeline or engine, not isolated**: `compose_sample_sheet`, a Python `script:` in a grouped job, ran the container's Python 3.14 with the engine's numpy bound in (`libcblas.so.3` not found) | `run_01M9GDVWYGXKYVJ0JSKJZBEQ53` |
| 64 | Snakemake | rna-seq-kallisto-sleuth v4.1.1, conda | failed | 4457 s | 61 | **pipeline**: 52 of 53 jobs ran; `goatools_go_enrichment` exits 1 after "1 of 1 study items" (the test data has one study gene), no traceback in the log; not isolated | `run_01M9GH0JPYGFNH418Q3GRHM97S` |

**Greens.** Nextflow: **7 pipelines** have a green run (demo, fetchngs, pairgenomealign, epitopeprediction, smrnaseq, **hic**, **funcscan**), against 5 before; 9 of 36 Nextflow runs of six rounds are green. Snakemake: **3 pipelines** (rna-seq-star-deseq2, star-arriba-fusion-calling, MosaiCatcher), unchanged; rna-seq-star-deseq2 is now green with both conda and conda-in-Apptainer, and rna-seq-kallisto-sleuth went from refused at launch to 52 of 53 jobs green.

Not reached: ampliseq and sarek (the pre-pull of 42 and 54 images, hours at the load of this site; see [issue 24](../reviews/t1-issues-2026-12-08.md)); a second Snakemake workflow green; chipseq's `MULTIQC` (kaleido), bacass's `PROKKA`, rnafusion, rnaseq.

### Evidence (round 6)

- `packages/spectio-server/tests/api/test_defaults.py`: 35 passed (2 new). The whole `tests/api` has 34 failures, the same 34 on a pristine `b959ea8e` tree (sandbox: `test_relaunch`, `test_targets`, `test_results`, `test_config_file`, `test_execution_profiles`, `test_read`, `test_failure`, `test_authz_matrix`).
- `packages/spectio/tests/test_headscript.py`: 181 passed, the 4 failures of the baseline (`test_cancel_during_the_listing`, `test_resume_head_script_*`), 1 new test.
- The matrix: `collect_runs.py` against the server on 2026-12-10, 15:50 to 21:10 (CET); causes from `head.out`, the SLURM logs, `sacct` and the pipelines' sources. No run is left running, the tunnel and the monitors are stopped.
- **Not checked:** the UI; the server was updated by copying two changed files into the venv (`runner/headscript.py`, `api/runs_write.py`) because a wheel needs the web build; the setup of Snakemake in Apptainer (wrapper variables `APPTAINERENV_XDG_CACHE_HOME=/tmp` and `APPTAINERENV_CONDA_DEFAULT_CHANNELS=https://conda.anaconda.org/conda-forge`, and the parser choice of `nextflow.sh`) is a site setting of this server, in `snakemake.sh` and `nextflow.sh`.

## Round 7: catalog and compatibility, many runs at once (2026-12-14 to 15)

!!! info "2026-12-14, 21:51 to 2026-12-15, 08:01 (CET) · server from `autopilot/integration` at `2557d788` (rebuilt at 21:40) plus the fixes of branch `docs/corpus-r7` · `login1`, partition `htc-el10`, up to 6 runs at once on two SLURM accounts (`korbel`, `datasci`) · 34 runs: 19 succeeded, 14 failed, 1 cancelled (mag, by us) · five Spectio fixes (issues 25, 27, 28, 29, 30) and one draft (26) · greens per pipeline: Nextflow 7 to **17**, Snakemake 3 to 3 · new green Nextflow pipelines: chipseq, bacass, ampliseq, rnaseq, methylseq, differentialabundance, taxprofiler, viralrecon, scrnaseq, mhcquant · rna-seq-star-deseq2 is green again"

Round 7 asked two questions. Which of the catalog's pipelines run, with no change to the pipeline? And does the server hold when several runs start at once? The runs were launched through the HTTP API with `via_spectio.py`, one background process per run, the first six together at 21:51 (the first attempt at 21:50 used the 34-character profile names that [issue 25](../reviews/t1-issues-2026-12-08.md) describes and was refused). At most 6 runs were alive at once (computed from the runs' creation and end times in the server's database). The runs belong to two SLURM accounts: three execution profiles named `ds-*-el10` carry `[computes.X.slurm] account = "datasci"`, Spectio's own field, with no overlay; the other profiles use `korbel`.

Engines and executor: Nextflow 26.10.4 (shown by the UI on each run), Snakemake 9.27.1 and SLURM executor plugin 2.8.0 (from the notes of the night, [issue 26](../reviews/t1-issues-2026-12-08.md) and the failure of row 92). Site settings of the night: `nextflow.sh` sets the v1 syntax parser for chipseq, smrnaseq, hic, funcscan, viralrecon, methylseq and bacass only ([issue 22](../reviews/t1-issues-2026-12-08.md)); it keeps the engine's own `bin` last on `PATH` since 23:47 (row 84).

### Fixes of this round

The first six are Spectio fixes found by the runs or their tests. Each has its test. The last two lines are not Spectio code changes.

| Fix | Cause (the run that showed it) | Test | On the server |
|---|---|---|---|
| An invalid entry name in the profiles file states the whole rule: a letter first, then a-z, 0-9 and `-`, at most 32 characters (`416401ee`, [issue 25](../reviews/t1-issues-2026-12-08.md)) | a 34-character profile name made every launch `422`, with a message that hid the length rule | `test_req18_file_invalid_name_states_the_whole_rule` | not recorded; the profiles were renamed `ds-*` instead |
| The user's runs share two pull slots of the image cache (`8785f75c`, [issue 27](../reviews/t1-issues-2026-12-08.md)) | row 76: three runs pre-pulling at once, `mksquashfs: Failed to create thread` on 3 tries | `test_runs_that_prepull_at_once_share_two_pull_slots` | yes, 23:00, a single file (`runner/prepull.py`) |
| An image that cannot be pulled is left to the engine, the run goes on (`3fcc3e15`, [issue 28](../reviews/t1-issues-2026-12-08.md); [api §5.4](../specs/api-and-data-model.md) updated) | row 67: the GPU image of rnaseq, which `test` never runs, failed the run after 70 min | `test_prepull_leaves_a_failed_image_to_the_engine_and_goes_on` | yes, the same file |
| Two runs that want one image pull it once, also from two slots: a lock per image (`cf89fa93`, [issue 27](../reviews/t1-issues-2026-12-08.md)) | the slots test, run 8 times by the doc pass, pulled `tool0` twice in 5 | `test_runs_that_prepull_at_once_share_two_pull_slots` (8 of 8 after the fix) | no: installed with the restart |
| A submodule is fetched shallow first, whole if the host refuses (`e7d0922f`, [issue 29](../reviews/t1-issues-2026-12-08.md)) | row 81: `nf-core/test-datasets` as a submodule, 300 s timeout | `test_git_submodule_refused_shallow_is_fetched_whole` (and the argv of `test_git_clone_argv`, `test_git_commit_is_fetched`, `test_git_location_fetched_once`) | no: needs a restart with no run active |
| The pre-pull's `nextflow inspect` writes no report, timeline, trace or DAG into the results (`d1aef7ec`, [issue 30](../reviews/t1-issues-2026-12-08.md)) | row 65: two report sets in `results/pipeline_info/`, the first empty | `test_the_inspect_writes_no_report_into_the_results` | no: needs a restart |
| Not built: `--cores` beside `--jobs` on a SLURM launch ([issue 26](../reviews/t1-issues-2026-12-08.md), a draft, inbox #165) | row 71 | | |
| Site fix, not Spectio: `nextflow.sh` keeps the engine's `bin` last on `PATH` | row 84 | | yes, 23:47 |

Tools of the round: `tests/pipelines/real/queue_report.py` (queue waits and the timeline, from `sacct` and the queue samples: `261a7189`, `f04c3fd7`, 6 tests) and the pipelines' spec sheet `tests/pipelines/real/r7/specs.yaml` (`bdc66f45`).

### The matrix (round 7)

Same columns as round 6, plus the SLURM account. Rows are in the order the server created the runs. Duration is `started_at` to `ended_at` of the last attempt and, in this round, starts when the engine starts: the pre-pull is not in it (ampliseq: 3220 s, while the run lived from 21:51 to 00:14). A run that failed in its head has the head's duration. Tasks are the run's `summary`; for Snakemake "13 of 767" means 13 jobs ran of 767 planned. Causes are from `head.out`, the SLURM logs, `sacct` and the pipelines' sources.

| # | Engine | Pipeline (pin), profile, software | Account | Result | Duration | Tasks | Class and cause | Run |
|---|---|---|---|---|---|---|---|---|
| 65 | Nextflow | nf-core/fetchngs 1.13.0, `test`, Apptainer | korbel | succeeded | 454 s | 39 | images in the cache; the UI says "3 of 4 stages done" (the Aspera stage has no task under `test`) and lists two report sets, [issue 30](../reviews/t1-issues-2026-12-08.md) | `run_01M9V561WV2RXVKGQVAS9P8FFK` |
| 66 | Nextflow | nf-core/ampliseq 3.0.0, `test`, Apptainer | datasci | **succeeded** | 3220 s | 130 | first green; the run lived 2 h 23 min, the first job was submitted after about 90 min of pre-pull (`qiime2` alone took over an hour), then 130 tasks in 53 min | `run_01M9V561WZ01A2NE1V5H503ZH4` |
| 67 | Nextflow | nf-core/rnaseq 3.27.0, `test`, Apptainer | korbel | failed | 4001 s | 0 | **Spectio** (fixed): in the pre-pull `nvcr.io/nvidia/clara/clara-parabricks` (the GPU aligner's image, which `test` does not run) failed three times, and a failed pull failed the run ([issue 28](../reviews/t1-issues-2026-12-08.md)); the duration is the head's, there was no engine start | `run_01M9V561YK5SHX467537BH46XT` |
| 68 | Snakemake | MathiasEskildsen/ONT-AmpSeq v1.1.2, `.test`, conda | korbel | failed | 2167 s | 47 of 54 | **pipeline**: `fix_tax_blast` has no `pandas` in its conda environment (reported upstream as MathiasEskildsen/ONT-AmpSeq#20, **[to be validated]**), so it imports a foreign `pandas` and fails on a numpy C-extension `ImportError` | `run_01M9V561ZXQJJHX4DCFAPBHTTH` |
| 69 | Snakemake | snakemake-workflows/rna-seq-star-deseq2 v3.1.2, `.test`, conda | datasci | **succeeded** | 624 s | 51 | environments from the cache of earlier rounds; green again | `run_01M9V56235SZJ2ANKQE7TQBD9K` |
| 70 | Snakemake | snakemake-workflows/dna-seq-varlociraptor v6.11.3, `.test`, conda in Apptainer | datasci | failed | 4783 s | 13 of 767 | **pipeline** (its container): `get_vep_cache` died with `curl: command not found` inside the pipeline's own `container: miniconda3`; the rule's wrapper environment relies on the host's `curl` | `run_01M9V56237GACVDMJ1JJQ6F945` |
| 71 | Snakemake | MPUSP/snakemake-ms-proteomics v1.1.1, `.test`, conda | korbel | failed | 27 s | 0 | **Spectio** (draft, not built): no `--cores` on SLURM, so `workflow.cores` is empty and `protein_search.smk:35` cannot compute its threads ([issue 26](../reviews/t1-issues-2026-12-08.md), inbox #165) | `run_01M9V60XWBZWB5AZZD39PH0HGC` |
| 72 | Nextflow | nf-core/pairgenomealign 3.0.5, `test`, Apptainer | datasci | succeeded | 144 s | 20 |  | `run_01M9V60XY6D8K3G67ST486ENZR` |
| 73 | Nextflow | nf-core/demo 1.2.0, `test`, conda | korbel | succeeded | 1182 s | 8 | the environments are built per run under `work/conda` (no shared cache, [issue 31](../reviews/t1-issues-2026-12-08.md)); the median queue wait of this run, 132 s, is the largest of the night | `run_01M9V69G04BCBPCFKNNCMFKMXM` |
| 74 | Nextflow | nf-core/smrnaseq 2.4.1, `test`, Apptainer | datasci | succeeded | 407 s | 244 |  | `run_01M9V6WHPWEC2ZHBSQNS2GNX4B` |
| 75 | Nextflow | nf-core/hic 3.0.0, `test`, Apptainer | korbel | succeeded | 305 s | 24 |  | `run_01M9V7GYBZ0ZYRT5WVZMS0N54N` |
| 76 | Nextflow | nf-core/taxprofiler 2.0.1, `test`, Apptainer | datasci | failed | 685 s | 0 | **site**, made worse by our launch: a third run started its pre-pull beside two others; its first new image, `motus:3.1.0`, failed three times with `mksquashfs: Failed to create thread` ([issue 27](../reviews/t1-issues-2026-12-08.md)) | `run_01M9V86E0B3CY02D7WXP29A2X9` |
| 77 | Nextflow | nf-core/funcscan 4.0.0, `test`, Apptainer | korbel | succeeded | 810 s | 66 |  | `run_01M9V86E0CQ34N9B03GMG0N84C` |
| 78 | Nextflow | nf-core/epitopeprediction 3.2.0, `test`, Apptainer | datasci | succeeded | 570 s | 17 | the run lived 72 min, 9.5 of them in the engine | `run_01M9V86E0D2H0BYHYQG40BB2EC` |
| 79 | Nextflow | nf-core/chipseq 2.1.0, `test`, Apptainer | korbel | **succeeded** | 664 s | 215 | first green: the `MULTIQC` / `kaleido` failure of round 5 did not appear; likely the `-B /scratch` of [issue 20](../reviews/t1-issues-2026-12-08.md) (not tried alone, **[to be validated]**) | `run_01M9V8ZMQ3X6MNZ55NJ93G4808` |
| 80 | Nextflow | nf-core/bacass 2.7.0, `test`, Apptainer | korbel | **succeeded** | 1282 s | 17 | first green: the `PROKKA` exit 2 of rounds 1 and 5 did not appear; likely the same fix (**[to be validated]**) | `run_01M9V9VWNMQ85MGP749Z5A62YG` |
| 81 | Snakemake | snakemake-workflows/chipseq `1345df8a`, `.test`, conda | datasci | failed at launch |  | 0 | **Spectio** (fixed, not yet on the server): the submodule `nf-core/test-datasets` was cloned whole and timed out at 300 s: `location: not fetched` ([issue 29](../reviews/t1-issues-2026-12-08.md)) | `run_01M9V9WBSCF66CAK5KJ20DT3RT` |
| 82 | Nextflow | nf-core/rnaseq 3.27.0, `test`, Apptainer | korbel | **succeeded** | 699 s | 234 | first green; 21 images pulled, 29 taken from the cache | `run_01M9VAG77HM19XVTYFT6NBYMAK` |
| 83 | Snakemake | snakemake-workflows/dna-seq-varlociraptor v6.11.3, `.test`, conda | datasci | failed | 4625 s | 13 of 767 | **site**: `fastqc` exit 127, the conda `perl` needs `libcrypt.so.1`, which the htc-el10 nodes lack (login1 has it); relaunched on htc-el8 ([issue 31](../reviews/t1-issues-2026-12-08.md)) | `run_01M9VAG77K5DN8F9M0MN1XM6A2` |
| 84 | Nextflow | nf-core/fetchngs 1.13.0, `test`, conda | korbel | failed | 277 s | 10 | **site** (fixed): `nextflow.sh` put the engine's `bin` (Python 3.14) first on `PATH`; `sra_ids_to_runinfo.py` does `import cgi`, removed from Python 3.13 ([PEP 594](https://peps.python.org/pep-0594/)), while the module's environment pins Python 3.9.5 | `run_01M9VBBT7A5KCVCX668VPKXH4Z` |
| 85 | Nextflow | nf-core/taxprofiler 2.0.1, `test`, Apptainer | korbel | failed | 1283 s | 156 | **site**: after about 4 h of pre-pull and 154 tasks, the `NONPAREIL` job 16924 ended `NODE_FAIL` on `smeb10-3`, a power-saved node that did not resume ([issue 31](../reviews/t1-issues-2026-12-08.md)). **Spectio** too: its failure summary misreads the node failure (see "Failure summary of row 85" below) | `run_01M9VBBT8W6RBEY8TJECPRAKDT` |
| 86 | Nextflow | nf-core/fetchngs 1.13.0, `test`, conda | korbel | succeeded | 636 s | 39 | after the wrapper fix of row 84 | `run_01M9VBWW5SAHBHW7BNAFM6ZNMA` |
| 87 | Nextflow | nf-core/viralrecon 3.0.0, `test`, Apptainer | korbel | **succeeded** | 886 s | 200 | first green; the pre-pull of the images took more than 7 hours with the two pull slots (the run lived from 23:53 to 07:52), then 200 tasks in 14 min | `run_01M9VC4RS4C2JAQZZN59XFKTCA` |
| 88 | Nextflow | nf-core/methylseq 4.2.0, `test`, Apptainer | datasci | **succeeded** | 135 s | 36 | first green; the run lived 3 h 35 min, about 3 h 30 min of it in the head (pre-pull) | `run_01M9VCBAC3HM65M7H7G3KDBMQB` |
| 89 | Nextflow | nf-core/differentialabundance 2.0.0, `test`, Apptainer | korbel | **succeeded** | 354 s | 25 | first green; the run lived 2 h 11 min, 6 min in the engine | `run_01M9VCJQNP03AB80QRWRCRFG1Y` |
| 90 | Nextflow | nf-core/scrnaseq 4.2.0, `test`, Apptainer | datasci | **succeeded** | 400 s | 13 | first green; the run lived 7 h 19 min (from 00:16 to 07:35), about 7 h of it in the pre-pull | `run_01M9VDGB2YCC0NX9CBVE50EPP1` |
| 91 | Snakemake | snakemake-workflows/dna-seq-varlociraptor v6.11.3, `.test`, conda, htc-el8 | korbel | failed |  | 0 | **site** (flake): `snakemake.sh --version` died `OpenBLAS blas_thread_init: pthread_create failed` on a loaded login1, as in round 6 row 59; relaunched | `run_01M9VF3167A0Y0XHZWNK07GFVV` |
| 92 | Snakemake | snakemake-workflows/dna-seq-varlociraptor v6.11.3, `.test`, conda, htc-el8 | korbel | failed | 160 s | 21 of 767 | **pipeline**, and the executor plugin: `merge_trimmed_fastqs` has `threads: 0` (`trimming.smk:73`), so the plugin (2.8.0) sent `sbatch --cpus-per-task 0` and SLURM refused it; 21 jobs ran before | `run_01M9VM7WF2SAFWCEB7SVYR00W3` |
| 93 | Nextflow | nf-core/mhcquant 3.3.0, `test`, Apptainer | korbel | **succeeded** | 644 s | 21 | first green; it waited for a pull slot, and lived 5 h 25 min (from 02:14 to 07:39) | `run_01M9VM7WF3RC9AFP0ZGJ4G64P9` |
| 94 | Nextflow | nf-core/molkart 1.2.0, `test`, Apptainer | datasci | failed | 172 s | 7 | **pipeline**: `DEEPCELL_MESMER` downloads its model from `deepcell-data.s3-us-west-1.amazonaws.com/saved-models/MultiplexSegmentation-9.tar.gz`, which answers `301 Moved Permanently` | `run_01M9VMH1W10Q9XV0SF8AJJXWW5` |
| 95 | Nextflow | nf-core/sarek 3.10.0, `test`, Apptainer | datasci | failed | 1334 s | 7 | **pipeline and engine**: `BWAMEM1_INDEX` asks `memory { 7.B * fasta.size() }`, the test fasta is tiny, Nextflow writes `--mem 0M`, SLURM reads 0 as the whole node (ReqMem 369693M), so only big power-saved nodes fit: job 18492 `NODE_FAIL` on `smeb14-3` ([issue 31](../reviews/t1-issues-2026-12-08.md)) | `run_01M9VRS8S4B0SET6XVABDSQE7T` |
| 96 | Nextflow | nf-core/taxprofiler 2.0.1, `test`, Apptainer, Resume of 85 | korbel | **succeeded** | 168 s | 157 | first green; Spectio's Resume after the node failure: 154 of 157 tasks from the cache, 3 run | `run_01M9VTESCCGG9W1X30C0VFQ2N4` |
| 97 | Nextflow | nf-core/mag 5.5.0, `test`, Apptainer | korbel | **cancelled by us** | | 0 | 0 of 60 images pulled after 3 h 40 min; cancelled at 07:50 so that the server could be restarted (the server records the end at 07:56); moves to a later wave | `run_01M9VTVMMDZ6FSWY7VYX897CGM` |
| 98 | Nextflow | nf-core/sarek 3.10.0, `test`, Apptainer, Resume of 95 | datasci | failed | 1338 s | 7 | the same job again: 18864 `NODE_FAIL` on `smem03-3`. An overlay `withName: BWAMEM1_INDEX { memory = 1.GB }` is expected to pass; not built (zero-intrusion list below) | `run_01M9VZ6XXDV79MTM3BXV7HF4CB` |

**Greens.** Nextflow: **17 pipelines** have a green run, against 7 before: demo, fetchngs, pairgenomealign, epitopeprediction, smrnaseq, hic and funcscan as before, and **chipseq, bacass, ampliseq, rnaseq, methylseq, differentialabundance, taxprofiler, viralrecon, scrnaseq, mhcquant** new. The 7 are the count of round 6 above; viralrecon, scrnaseq and mhcquant appear in no earlier round of this page, so all three are new, and pipelines are counted, not runs (rnaseq and taxprofiler count once). Of the 26 Nextflow runs of the round, 18 succeeded, 7 failed and 1 was cancelled by us (mag). Snakemake: **3 pipelines** green, unchanged (rna-seq-star-deseq2, star-arriba-fusion-calling, MosaiCatcher); rna-seq-star-deseq2 is green again (row 69). Of the 8 Snakemake runs, 1 succeeded.

Classes of the 14 failed runs: **Spectio** 3 (rows 67 and 81 fixed, row 71 a draft); **site** 5 (rows 76, 83, 84, 85, 91); **pipeline** 4 (rows 68, 70, 92, 94); **pipeline and engine** 2 (rows 95 and 98, the same cause).

**Failure summary of row 85 (a Spectio item, [issue 31](../reviews/t1-issues-2026-12-08.md)).** For the run `run_01M9VBBT8W6RBEY8TJECPRAKDT` (taxprofiler, second run) Spectio's failure summary reads "Nextflow stopped with an error that names no task, for example an image that could not be pulled before a task started" (the `failure` column of `collect.md`). That is wrong here: the head's output (`head.out`) names the task, `NONPAREIL_NONPAREIL (2612)`, and `sacct` gives its SLURM job 16924 the state `NODE_FAIL`. The summary does not say that the node failed, so the user is told a pull problem for what is a node problem. The sarek runs of rows 95 and 98 show a failure card with `NODE_FAIL` and the SLURM job: the same information is missing in this one.

Not run: **nf-core/mag 5.5.0** (cancelled in its pre-pull, 0 of 60 images; it moves to a later wave), **nf-core/nanoseq 3.1.0** (it has no `apptainer` profile, its test sets `max_*` params, and it would need an overlay; not built, so not tried), rnafusion, rna-seq-kallisto-sleuth (no Spectio fix since round 6), and the other Snakemake corpus entries with a known blocker that is not Spectio's (gatk-variant-calling: the `defaults` channel; single-cell-rna-seq: a 2019 pipeline; cyrcular-calling: a 404).

### Compatibility, per pipeline

One row per pipeline, whatever the number of runs. "Zero-intrusion" lists every place where Spectio asked, or would ask, the pipeline to change: a patched file, an overlay config, a changed parameter that is not a launch value. Spectio's own generated `spectio.config` (executor, Apptainer run options) and its bridge are loaded beside the pipeline's as in every round and are not counted. For every Nextflow row the profiles are `test` plus the software profile (`apptainer` or `conda`), the same as in earlier rounds.

| Pipeline (pin) | Engine | Software | Overlay or params file | Result and class | Zero-intrusion list |
|---|---|---|---|---|---|
| nf-core/demo 1.2.0 | Nextflow 26.10.4 | conda | none | **green** (row 73) | none |
| nf-core/fetchngs 1.13.0 | Nextflow | Apptainer, conda | none | **green** with both (rows 65, 86); conda failed once on a site `PATH` fault (row 84) | none |
| nf-core/pairgenomealign 3.0.5 | Nextflow | Apptainer | none | **green** (row 72) | none |
| nf-core/epitopeprediction 3.2.0 | Nextflow | Apptainer | none | **green** (row 78) | none |
| nf-core/smrnaseq 2.4.1 | Nextflow | Apptainer | none | **green** (row 74) | none in the pipeline; the site wrapper sets `NXF_SYNTAX_PARSER=v1` (an engine variable) |
| nf-core/hic 3.0.0 | Nextflow | Apptainer | none | **green** (row 75) | none in the pipeline; parser v1 by the wrapper |
| nf-core/funcscan 4.0.0 | Nextflow | Apptainer | none | **green** (row 77) | none in the pipeline; parser v1 by the wrapper |
| nf-core/chipseq 2.1.0 | Nextflow | Apptainer | none | **green**, new (row 79) | none in the pipeline; parser v1 by the wrapper |
| nf-core/bacass 2.7.0 | Nextflow | Apptainer | none | **green**, new (row 80) | none in the pipeline; parser v1 by the wrapper |
| nf-core/ampliseq 3.0.0 | Nextflow | Apptainer | none | **green**, new (row 66) | none; the strict parser is the default here, the pipeline needs Nextflow 26.04 or later |
| nf-core/rnaseq 3.27.0 | Nextflow | Apptainer | none | **green**, new, at the second try (rows 67, 82); the first failure was Spectio's (fixed) | none |
| nf-core/methylseq 4.2.0 | Nextflow | Apptainer | none | **green**, new (row 88) | none in the pipeline; parser v1 by the wrapper |
| nf-core/differentialabundance 2.0.0 | Nextflow | Apptainer | none | **green**, new (row 89) | none |
| nf-core/taxprofiler 2.0.1 | Nextflow | Apptainer | none | **green**, new, by a Resume after a node failure (rows 76, 85, 96) | none |
| nf-core/sarek 3.10.0 | Nextflow | Apptainer | **would need** `withName: BWAMEM1_INDEX { memory = 1.GB }`; not built | failed, pipeline and engine: `--mem 0M` (rows 95, 98) | **one**: the overlay above, if built (it changes a process's memory directive). Today: none |
| nf-core/molkart 1.2.0 | Nextflow | Apptainer | none | failed, **pipeline**: a model URL answers `301` (row 94) | none asked; the pipeline's own URL would have to change |
| nf-core/viralrecon 3.0.0 | Nextflow | Apptainer | none | **green**, new (row 87) | none in the pipeline; parser v1 by the wrapper |
| nf-core/scrnaseq 4.2.0 | Nextflow | Apptainer | none | **green**, new (row 90) | none |
| nf-core/mhcquant 3.3.0 | Nextflow | Apptainer | none | **green**, new (row 93) | none |
| nf-core/mag 5.5.0 | Nextflow | Apptainer | none | **not finished**: cancelled by us in the pre-pull, 0 of 60 images (row 97); a later wave | none so far |
| nf-core/nanoseq 3.1.0 | Nextflow | not run | would need an overlay (no `apptainer` profile, `max_*` params; `specs.yaml`); not built | **not run**: the template is old and the strict parser likely rejects it (read from the sources, not tried) | the overlay, if built |
| snakemake-workflows/rna-seq-star-deseq2 v3.1.2 | Snakemake 9.27.1 | conda | none: the pipeline's own `.test/` and its `config_basic` | **green** (row 69) | none |
| snakemake-workflows/dna-seq-varlociraptor v6.11.3 | Snakemake | conda, conda in Apptainer | none: its own `.test/config-simple` | failed in four attempts: row 70 pipeline (container lacks `curl`), 83 site (`libcrypt.so.1`), 91 site (flake), 92 pipeline (`threads: 0`) | none asked; the `curl` and `threads: 0` faults are the pipeline's |
| MathiasEskildsen/ONT-AmpSeq v1.1.2 | Snakemake | conda | none: its own `.test/` | failed, **pipeline**: a missing `pandas` in an environment (row 68) | none asked |
| MPUSP/snakemake-ms-proteomics v1.1.1 | Snakemake | conda | none | failed, **Spectio** (draft): no `--cores` (row 71) | none: the fix would be a Spectio launch value, `--cores`, not a pipeline change |
| snakemake-workflows/chipseq `1345df8a` | Snakemake | conda | none | failed at launch, **Spectio** (fixed in code, not on the server) (row 81) | none |

For the Snakemake rows the driver also sends `default_resources.mem_mib = 8192` (its default; a launch field, not a pipeline change) and, for conda in Apptainer, the site wrapper's variables of [issue 23](../reviews/t1-issues-2026-12-08.md).

### Pipeline specs, and what the runs measured

The first columns are from `tests/pipelines/real/r7/specs.yaml`, read on 2026-12-14 from each pipeline's sources at the pinned tag (its header gives the counting method: processes or rules by name in `modules/`, `subworkflows/` or the Snakefile; images are a regex count, "~" means it may be off by a few). The last three columns are measured: tasks of the run in the matrix, the largest `MaxRSS` of any job of the run in `sacct` (MiB), and allocated CPU-hours (`ReqCPUS` times elapsed, all attempts of a run and its Resumes together, from `per_run.csv`). The pipelines that the specs sheet does not cover (chipseq, bacass, smrnaseq, hic, funcscan, epitopeprediction, Snakemake chipseq) have no row. Every test input size is "unknown" in the sheet: no pipeline states it.

| Pipeline (pin) | Data class | Min engine | Images or envs | Processes or rules | Tasks run | Peak memory | CPU-h |
|---|---|---|---|---|---|---|---|
| nf-core/fetchngs 1.13.0 | public-data download | 25.10.4 | ~6 | 9 | 39 | 329 | 0.44 |
| nf-core/ampliseq 3.0.0 | amplicon 16S/ITS/18S | 26.04.0 | ~41 | 127 | 130 | 5341 | 4.51 |
| nf-core/rnaseq 3.27.0 | bulk RNA-seq | 25.10.4 | ~51 | 78 | 234 | 4556 | 0.76 |
| nf-core/taxprofiler 2.0.1 | metagenomic profiling | 25.10.4 | ~37 | 61 | 157 (154 from the cache on the Resume) | 2841 | 0.82 |
| nf-core/methylseq 4.2.0 | bisulfite methylation | 25.04.0 | ~16 | 39 | 36 | 808 | 0.15 |
| nf-core/differentialabundance 2.0.0 | differential abundance | 25.10.4 | ~20 | 26 | 25 | 1392 | 0.10 |
| nf-core/sarek 3.10.0 | germline and somatic variants | 25.10.4 | ~54 | 124 | 7 (failed) | 917 | 23.08 (the failed jobs' allocation, **[to be validated]**) |
| nf-core/demo 1.2.0 | FASTQ QC and trimming | 25.10.4 | ~4 | 4 | 8 | 358 | 0.05 |
| nf-core/pairgenomealign 3.0.5 | pairwise genome alignment | 26.04.0 | ~6 | 15 | 20 | 777 | 0.04 |
| nf-core/molkart 1.2.0 | spatial transcriptomics imaging | 25.04.0 | ~7 | 18 | 7 (failed) | | |
| nf-core/viralrecon 3.0.0 | viral consensus and variants | 25.04.0 | ~39 | 70 | 200 | 8933 | 1.44 |
| nf-core/scrnaseq 4.2.0 | single-cell RNA-seq | 25.10.4 | ~20 | 30 | 13 | 2931 | 0.62 |
| nf-core/mhcquant 3.3.0 | immunopeptidomics | 25.10.4 | ~16 | 36 | 21 | 2461 | 0.30 |
| nf-core/mag 5.5.0 | metagenome assembly and binning | 26.04.0 | ~60 | 94 | 0 (cancelled in the pre-pull) | | |
| nf-core/nanoseq 3.1.0 | Nanopore DNA and RNA | 22.10.1 | ~39 | 51 | not run | | |
| snakemake-workflows/rna-seq-star-deseq2 v3.1.2 | bulk RNA-seq | Snakemake 8.8.0 | 5 conda envs, one container | 25 rules | 51 | 4287 | 2.43 |
| snakemake-workflows/dna-seq-varlociraptor v6.11.3 | DNA-seq variant calling | Snakemake 9.25.2 | 27 conda envs, one container | 119 rules | 21 of 767 (best attempt) | 1316 | 0.16 |
| MathiasEskildsen/ONT-AmpSeq v1.1.2 | ONT amplicon, OTU clustering | Snakemake 7.18.2 | 9 conda envs | 27 rules | 47 of 54 (failed) | 1234 | 3.31 |
| MPUSP/snakemake-ms-proteomics v1.1.1 | mass-spectrometry proteomics | none declared (`pixi.toml`: 9.25.1 or later, below 10) | 7 conda envs | 13 rules | 0 | | |

Read from the sheet and worth knowing before the next round: ampliseq, mag and pairgenomealign need Nextflow 26.04 or later; ampliseq reads its reference databases from five hosts at run time; differentialabundance reads its test GTF over FTP from `ftp.ensembl.org`; ms-proteomics downloads FragPipe from GitHub releases at run time; viralrecon's default `kraken2_db` is an `s3://` URL that the test overrides.

### Queue and co-occurrence

![Timeline of the 34 runs of round 7: lanes, jobs pending and running, the load of login1](../assets/t1-r7/timeline.png)

*One lane per run, in launch order, from 2026-12-14 21:49 to 2026-12-15 08:01 (CET). Grey line: the run's life, from its creation to its end, which is the head and the image pre-pull before the first job. Light blue bars: jobs pending in SLURM; dark blue: jobs running; red: jobs that failed (the node failures of taxprofiler and sarek are the long red bars). No run is alive at the right edge: mag's grey line ends where we cancelled it. Bottom: my pending jobs (orange) and the one-minute load of `login1` (grey), both sampled every 2 minutes (308 samples, the last at 08:04). Source: `sacct` for the jobs, the sampler's `queue.log`, the server's database for the lives; drawn by `queue_report.py`. The SVG is `docs/assets/t1-r7/timeline.svg`.*

Queue waits, from `sacct` (Submit to Start; a Resume's jobs count under its parent run). 26 of the 34 runs had jobs under their launch directory; the other 8 failed in their head (rnaseq 1, taxprofiler 1, the first dna-seq-varlociraptor on htc-el8, ms-proteomics, Snakemake chipseq), were cancelled in it (mag) or are Resumes (taxprofiler, sarek: their jobs are under the parent). From `qr/per_run.csv` and `qr/per_account.csv`, read at 08:05.

| Account | Runs | Jobs | Wait median | Wait p90 | Wait max | CPU-h |
|---|---|---|---|---|---|---|
| `datasci` | 11 | 559 | 16 s | 30 s | 57 s | 33.14 |
| `korbel` | 15 | 1076 | 23 s | 44 s | 222 s | 13.72 |

**The finding.** SLURM was not the bottleneck: the median wait of a run was 1 to 35 s for 25 of the 26 runs with jobs (demo with conda: 132 s), the longest single wait 222 s (ONT-AmpSeq), and my pending jobs never passed 33 in one sample while `login1` ran at a one-minute load of 17 to 123 (median 34, 308 samples). The first version of this page said 123 pending jobs: that was the maximum load, not the queue. The wall time went to the head: the pre-pull of the images on the login node took about 90 min for ampliseq, 3 h 30 for methylseq and about 4 h for taxprofiler's second run; viralrecon took more than 7 hours and scrnaseq about 7 with the two shared slots, and mag, cancelled by us, had pulled 0 of its 60 images after 3 h 40 min. Three pre-pulls at once broke `mksquashfs` (row 76, [issue 27](../reviews/t1-issues-2026-12-08.md)); no `mksquashfs` failure is recorded after the two shared slots were installed at 23:00. Two jobs ended `NODE_FAIL` on power-saved nodes that did not resume (rows 85, 95, 98: [issue 31](../reviews/t1-issues-2026-12-08.md)); one of them, sarek's, was a `--mem 0M` that only the big nodes fit. A Resume brought taxprofiler to green in 168 s with 154 tasks from the cache.

### What round 7 teaches: simpler for the user

Each item is a **proposal, not a decision**. The evidence is a row of the matrix above or an item of [issue 31](../reviews/t1-issues-2026-12-08.md) and its neighbours. Nothing here is built.

1. **Show the image pre-pull, and do it on a compute node.** The pre-pull is the bottleneck and it is invisible: the run says "queued" for hours, while SLURM waits were seconds (see "The finding" above; rows 66, 85, 87, 88, 90, 97; [issue 24](../reviews/t1-issues-2026-12-08.md)). Proposal: show a preparation step with "n of m images", and pull through a SLURM job on a compute node rather than in the head on the login node, where the pulls compete with the load of `login1` and the two shared slots ([issue 27](../reviews/t1-issues-2026-12-08.md)).
2. **Download everything once per user.** The images are pulled once and shared. The Nextflow conda environments are not: they are rebuilt per run under `work/conda` (rows 73 and 86: 1182 s for 8 tasks and 636 s for 39; [issue 31](../reviews/t1-issues-2026-12-08.md), last item). Proposal: one cache for environments, as for images.
3. **A node failure is not a pipeline failure.** Classify it from `sacct` (`NODE_FAIL`) and offer Resume. Resume made taxprofiler green in 168 s with 154 of 157 tasks from the cache (rows 85 and 96). The summary of row 85 reads it as a pull problem (see "Failure summary of row 85").
4. **Check before submitting, with floors.** A job should ask for at least 1 CPU and 1 GB. Sarek's `--mem 0M` made SLURM give a job the whole node (rows 95, 98), and varlociraptor's `threads: 0` became `--cpus-per-task 0`, refused by SLURM (row 92). Proposal: a pre-submit check with these floors, and the change shown to the user. The missing `--cores` on Snakemake (row 71, [issue 26](../reviews/t1-issues-2026-12-08.md)) is the same family: a value the engine needs and the launch does not carry.
5. **Site settings must not reach the user.** Three cases: the list of pipelines that need the v1 parser lives in `nextflow.sh` ([issue 22](../reviews/t1-issues-2026-12-08.md); "Engines and executor" above), and Spectio could try the strict parser in `inspect` and fall back to v1 on a syntax error; one execution profile per SLURM account (the `ds-*` profiles; the "Account" column), where an account menu at launch would do; and the 32-character name rule that refused the first launches ([issue 25](../reviews/t1-issues-2026-12-08.md)).
6. **The corpus becomes the catalog.** The compatibility table above says, per pipeline, what ran, with which profile, on which date. Proposal: show "tested here, with this profile, on this date" on each catalog entry, and prefill the launch form from the run that passed.
7. **A server restart must not wait for a run.** The server could not be updated while a run was active: mag, in its pre-pull, held the restart for hours, and three fixes of this round wait for it (the "On the server" column: issues 29 and 30, row 97). The design says local heads outlive the server and are re-adopted at the next start ([architecture §7.1](../specs/architecture-plugins-and-packaging.md), [schedulers-and-monitoring §3.1.1](../specs/schedulers-and-monitoring.md)); whether that holds for a head still in its pre-pull is **[to be checked against the design]**.

### Next: round 8

Round 8's plan is `tests/pipelines/real/r8/plan.yaml`: 70 entries, alternating whole pipelines and single-target runs, launched from 08:09 on 2026-12-15. For it the module-name grammar was widened for names with a sub-path such as `nf-core/samtools/sort` (commit `b9cb42b2`, test `test_registry_names_with_a_sub_path_are_valid` in `packages/spectio-sdk/tests/test_targets.py`).

### Round 8 results

!!! info "2026-12-19 · Spectio from `autopilot/integration` (the round 7 fixes and the tuned SLURM pull job), built into the server of 09:52 · `login1`, partition `htc-el10`, account `datasci` · at most 5 runs at a time"
    70 entries of `tests/pipelines/real/r8/plan.yaml`: 35 whole pipelines and 35 single targets (27 Nextflow modules, 8 Snakemake rule targets). They were run in two passes through the HTTP API with `tests/pipelines/real/r8/drive_plan.py` (one worker thread per live run, pulls through the pull job): the first pass at 09:10 to 15:02 covered 63 rows, this lot ran the rows left over and the ones refused or wrongly set, and re-ran three Snakemake rows with a larger default memory. The raw result lines are in `tests/pipelines/real/r8/results/*.jsonl` (the last line for a row wins; `results_table.py` merges them).

| n | engine | kind | pipeline or target | result | min | class | cause |
|---|---|---|---|---|---|---|---|
| 1 | nextflow | pipeline | nf-core/fetchngs | **succeeded** | 19 |  |  |
| 2 | nextflow | module | nf-core/fastqc | **succeeded** | 5 |  |  |
| 3 | nextflow | pipeline | nf-core/hlatyping | **succeeded** | 18 |  |  |
| 4 | snakemake | rule | snakemake-workflows/rna-seq-star-deseq2 (star_index) | failed | 128 | env | `star_index` hit the 120-minute SLURM limit of the environment |
| 5 | snakemake | pipeline | snakemake-workflows/rna-seq-xengsort | failed | 3 | pipeline | first try: `fastp` killed at the 1 GB default (harness gave no memory); with 8 GB `fastp` passes, then `xengsort_index` fails (empty log, not isolated) |
| 6 | nextflow | module | nf-core/trimgalore | **succeeded** | 5 |  |  |
| 7 | nextflow | pipeline | nf-core/pairgenomealign | **succeeded** | 15 |  |  |
| 8 | nextflow | module | nf-core/cutadapt | **succeeded** | 5 |  |  |
| 9 | nextflow | pipeline | nf-core/sopa | **succeeded** | 28 |  |  |
| 10 | snakemake | rule | snakemake-workflows/dna-seq-short-read-circle-map (bwa_index) | **succeeded** | 5 |  |  |
| 11 | snakemake | pipeline | niekwit/methyl-seq | failed | 1 | pipeline | `Resources.from_mapping` missing: the workflow needs a newer Snakemake API than the engine |
| 12 | nextflow | module | nf-core/untar | **succeeded** | 1 |  |  |
| 13 | nextflow | pipeline | nf-core/hic | **succeeded** | 25 |  |  |
| 14 | nextflow | module | nf-core/nanoplot | **succeeded** | 4 |  |  |
| 15 | nextflow | pipeline | nf-core/metaboigniter | **succeeded** | 19 |  |  |
| 16 | snakemake | rule | snakemake-workflows/calculate-codon-usage (concatenate_ribosomal_gene_tables) | **succeeded** | 1 |  |  |
| 17 | snakemake | pipeline | epigen/unsupervised_analysis | failed | 47 | pipeline | `TypeError: unsupported operand type(s) for /` in the rule's script (Python older than 3.10 in its conda env) |
| 18 | nextflow | module | nf-core/mosdepth | failed | 3 | Spectio | `quantize_labels` and `fasta` given `[]`: `MOSDEPTH` segfaults (exit 139) on the empty optional inputs; same class as rows 38 and 48, not isolated |
| 19 | nextflow | pipeline | nf-core/epitopeprediction | **succeeded** | 14 |  |  |
| 20 | nextflow | module | nf-core/vcftools | **succeeded** | 2 |  |  |
| 21 | nextflow | pipeline | nf-core/pixelator | failed | 18 | Spectio | pull job OOM-killed at `--mem=4G` (`MaxRSS` 4.38 GB), run failed with it |
| 22 | nextflow | module | nf-core/dupradar | failed | 2 | data | `dupRadar` finds no features in the test GTF |
| 23 | snakemake | pipeline | snakemake-workflows/microsatellite-instability-detection-with-msisensor-pro | failed | 5 | env | `wget: command not found` in the rule's job |
| 24 | nextflow | module | nf-core/phantompeakqualtools | **succeeded** | 2 |  |  |
| 25 | nextflow | pipeline | nf-core/differentialabundance | **succeeded** | 22 |  |  |
| 26 | nextflow | module | nf-core/megahit | **succeeded** | 1 |  |  |
| 27 | nextflow | pipeline | sanger-tol/insdcdownload | failed | 6 | env | `NCBI_DOWNLOAD` exits 4: NCBI not reachable from the node |
| 28 | nextflow | module | nf-core/flye | failed | 2 | container | image file in the shared cache could not be opened (`could not open image`), not isolated |
| 29 | nextflow | pipeline | nf-core/ribomsqc | **succeeded** | 17 |  |  |
| 30 | nextflow | module | nf-core/pdb2pqr | **succeeded** | 2 |  |  |
| 31 | nextflow | pipeline | nf-core/atacseq | **succeeded** | 38 |  |  |
| 32 | nextflow | module | nf-core/chopper | **succeeded** | 2 |  |  |
| 33 | snakemake | pipeline | zjnolen/PopGLen | failed | 3 | env | first try `fastp` killed at 1 GB; with 8 GB the conda env of `bam_clipoverlap` lacks `bam` (`command not found`) |
| 34 | snakemake | rule | boulardlab/3t-seq (star_genome_preparation) | failed | 0 | data | the pinned tag cannot be checked out (`Clone succeeded, but checkout failed`) |
| 35 | nextflow | pipeline | Ebi-Metagenomics/miassembler | failed | 21 | data | the test profile gives no input: `--samplesheet` or the accession pair is required; the plan gave none |
| 36 | nextflow | module | nf-core/cramino | **succeeded** | 5 |  |  |
| 37 | nextflow | pipeline | nf-core/airrflow | failed | 29 | Spectio | pull job OOM-killed at `--mem=4G`, run failed with it |
| 38 | nextflow | module | nf-core/genrich | failed | 1 | Spectio | optional `control_bam` and `blacklist_bed` given `[]` arrive as the string `[]`: `Genrich -c [] -E []` |
| 39 | snakemake | pipeline | niekwit/cut_and_run | failed | 2 | env | `conda env create` could not fetch repodata (connection broken from the node) |
| 40 | nextflow | module | nf-core/comet | **succeeded** | 2 |  |  |
| 41 | nextflow | pipeline | genomic-medicine-sweden/tomte | failed | 37 | Spectio | pull job OOM-killed at `--mem=4G`, run failed with it |
| 42 | snakemake | rule | MPUSP/snakemake-bacterial-rnaseq-processing (star_index) | failed | 1 | pipeline | `config/samplesheet/samples_neb_umi.tsv` does not exist at the pinned tag |
| 43 | nextflow | pipeline | nf-core/scnanoseq | **succeeded** | 54 |  |  |
| 44 | nextflow | module | nf-core/thermorawfileparser | **succeeded** | 3 |  |  |
| 45 | snakemake | pipeline | DavideBrex/SpikeFlow | failed | 3 | env | `conda env create` failed for `qc.yaml` (not isolated) |
| 46 | nextflow | module | nf-core/spotiflow | failed | 3 | container | the pretrained model needs a writable home inside the image; the run's home is read-only |
| 47 | nextflow | pipeline | nf-core/multiplesequencealign | failed | 56 | Spectio | pull job OOM-killed at `--mem=4G`, run failed with it |
| 48 | nextflow | module | nf-core/stardist | failed | 3 | Spectio | optional `model_path` given `[]` arrives as the string `[]`: `Could not find model with name or alias '[]'` |
| 49 | nextflow | pipeline | nf-core/methylong | failed | 42 | Spectio | pull job OOM-killed at `--mem=4G`, run failed with it |
| 50 | snakemake | rule | tucca-cellag/tucca-rna-seq (salmon_index) | failed | 0 | pipeline | config schema: required keys missing from the test config (`wald`, `harmonizome`, ...) |
| 51 | snakemake | pipeline | snakemake-workflows/rna-longseq-de-isoform | failed | 1 | data | `no valid samples found` in the run directory: the test data path is not found |
| 52 | nextflow | module | nf-core/scdblfinder | failed | 122 | env | `SCDBLFINDER` ended with exit 140 (SLURM time limit) |
| 53 | nextflow | pipeline | nf-core/isoseq | **succeeded** | 15 |  |  |
| 54 | nextflow | module | nf-core/doubletdetection | **succeeded** | 5 |  |  |
| 55 | snakemake | pipeline | PathoGenOmics-Lab/VIPERA | failed | 1 | pipeline | `KeyError: 'OUTPUT_NAME'` in `core.smk`: a config key the test config lacks |
| 56 | snakemake | rule | MPUSP/snakemake-ont-bacterial-variants (multiqc) | failed | 3 | pipeline | `multiqc` fails in `quality_control.smk` (not isolated) |
| 57 | nextflow | pipeline | sanger-tol/variantcalling | **succeeded** | 12 |  |  |
| 58 | nextflow | module | nf-core/mlst | **succeeded** | 2 |  |  |
| 59 | nextflow | pipeline | nf-core/detaxizer | **succeeded** | 17 |  |  |
| 60 | nextflow | module | nf-core/viralconsensus | **succeeded** | 2 |  |  |
| 61 | snakemake | pipeline | niekwit/atac-seq | failed | 10 | env | `conda env create` failed for `r.yaml` (not isolated) |
| 62 | nextflow | module | nf-core/optitype | **succeeded** | 2 |  |  |
| 63 | nextflow | pipeline | nf-core/lsmquant | failed | 58 | Spectio | pull job OOM-killed at `--mem=4G`, run failed with it |
| 64 | snakemake | rule | MPUSP/snakemake-bacterial-riboseq (create_star_index) | **succeeded** | 8 |  |  |
| 65 | snakemake | pipeline | epigen/scrnaseq_processing_seurat | failed | 1 | pipeline | `mem_mb` of a rule is the string `'32000'`: Snakemake wants an int |
| 66 | nextflow | module | nf-core/seq2hla | failed | 1 | Spectio | a list of files for a module (`reads`) reaches Nextflow as the string `[https://...`: `Illegal character in scheme name` |
| 67 | nextflow | pipeline | phac-nml/gasclustering | **succeeded** | 13 |  |  |
| 68 | nextflow | module | nf-core/anarcii | **succeeded** | 4 |  |  |
| 69 | snakemake | pipeline | snakemake-workflows/dna-seq-benchmark | running at the end of the lot |  |  | still in the queue; see below |
| 70 | nextflow | module | nf-core/tmalign | **succeeded** | 1 |  |  |

**Result.** 37 of 69 finished rows succeeded (row 69 was still running when the lot stopped, see below). The 32 failures by class: **Spectio** 10, **env** 8, **pipeline** 8, **data** 4, **container** 2. "env" is the site or the compute node (a missing tool, a time limit, no route to a server); "pipeline" is the workflow or its test config at the pinned tag; "data" is a wrong pin or missing input in the plan; "container" is an image or its home directory. Classes were read from `head.out`, the SLURM job logs and `sacct`; "not isolated" marks the ones whose first cause was not found.

Round 8 greens: NF 46, SMK 6

How this is counted: distinct pipelines and modules (a Snakemake rule target counts once for its workflow) that have a green run in round 7 or round 8. Nextflow: the 17 pipelines of round 7, plus 29 new ones in round 8 (34 green Nextflow rows, 5 of them reruns of round 7 pipelines: fetchngs, pairgenomealign, hic, epitopeprediction, differentialabundance). Snakemake: the 3 of round 7 (rna-seq-star-deseq2, star-arriba-fusion-calling, MosaiCatcher) plus 3 new: dna-seq-short-read-circle-map, calculate-codon-usage and snakemake-bacterial-riboseq (rule targets). rna-seq-star-deseq2 `star_index` failed in round 8 (the 120-minute limit) and does not change the count.

**What the round shows.**

1. **The pull job is OOM-killed at `--mem=4G` on image-heavy pipelines (Spectio, 6 rows: 21, 37, 41, 47, 49, 63).** Its `MaxRSS` reached 4.38 GB for pixelator, and the run failed with the job ([inbox #166](../reviews/inbox.md): a job that exits non-zero fails the run). The pull-job measures ([pull job note](../research/pull-job-2026-12-18.md)) showed a `MaxRSS` of 4.2 to 4.3 GB under the same limit without a kill on mag, so there is no margin. This is the largest single class of the round.
2. **Empty and list module inputs are marshalled as strings (Spectio, 4 rows: 18, 38, 48, 66).** An optional `path` input given `[]` (the way the API asks for an empty one) reaches the script as the string `[]`: `Genrich -c [] -E []` (row 38), `stardist-predict2d` "Could not find model with name or alias '[]'" (row 48), a segfault in `MOSDEPTH` (row 18). A list of files (`reads` for `seq2hla`, row 66) arrives as `[https://...` and the URL is refused. Megahit, viralconsensus and vcftools passed with `[]`; whether their scripts ignore it or it is passed correctly was not checked.
3. **Optional module inputs must be given.** Finding 3 of the plan ("how `module run` treats an unset optional input is to be validated") is now answered: the launch is refused with HTTP 422 `the module needs input X; give [] to leave an optional one empty` (rows 18, 20, 26, 38, 48, 60 at the first try); the plan now gives `[]`, and a tuple's `meta` must be a map, not `[]` (mosdepth's `meta2`).
4. **Snakemake's default of 1 GB a job kills `fastp`** when a rule declares no memory (rows 5 and 33 at the first try). The launch API takes `default_resources.mem_mib`; `drive_plan.py` now has `--default-mem-mib`. With 8192 MiB `fastp` passes in both rows and the runs go on to fail elsewhere, so no Spectio change is proposed.
5. **Site limits.** Four rows were stopped by the node: no route to NCBI (row 27), no route to a conda channel (row 39), a 120-minute limit (rows 4 and 52).

**Row 69 (dna-seq-benchmark)** was still running when the lot stopped: its jobs were in the SLURM queue (it downloads GIAB truth sets). It is not counted as green: on 2026-12-19, 20:30, its head process was still alive on login1 with its SLURM jobs pending, and no result file holds it. Round 8 is the second line of `tests/pipelines/real/history.jsonl` (green rate 0.529 = 37 of 70, row 69 counted as not green); `classify.py` finds no green-to-red regression against the earlier line. A run that is still going finishes on its own; its state can be read with `collect_runs.py` (run `run_01MA7SCJAWM5DG0J17XRBK69FA`).

**Not checked:** the UI (no screenshot was taken or reviewed), the cause of rows 5, 18, 28, 33 (after memory), 45, 56 and 61 beyond the first error line, and whether the 4-GB pull job would pass with 6 GB (no run was made; no runner code was changed in this lot). The Nextflow rows used the Spectio server's installed wheel of 09:52, not a fresh build.

### Round 9 results

!!! info "2026-12-19 · Spectio as installed in the server of round 8 (09:52) · `login1`, partition `htc-el10`, account `datasci` · at most 5 runs at a time"
    44 entries of `tests/pipelines/real/r9/plan.yaml`: 34 Snakemake (24 whole workflows, 10 rule targets) and 10 Nextflow pipelines; 20 of them are off-catalog (10 per engine, [inbox #227](../reviews/inbox.md), run as planned, assumed (a)). One pass through the HTTP API with `tests/pipelines/real/r9/drive_plan.py` (5 workers, `--default-mem-mib 8192`), from 19:41 to 23:28 UTC, no row left running. Raw result lines: `tests/pipelines/real/r9/results/results.jsonl`.

| n | engine | kind | pipeline or target | off-catalog | result | min | class | cause |
|---|---|---|---|---|---|---|---|---|
| 1 | snakemake | pipeline | snakemake-workflows/species-quantification | no | failed | 3 | env | `kraken2_build` job FAILED, reason unknown (database build, not isolated) |
| 2 | snakemake | pipeline | sudmantlab/loco-pipe | yes | failed | 0 | Spectio | launch refused: `no Snakefile or workflow/Snakefile in this pipeline`, although the body names `main_script` |
| 3 | snakemake | rule | MPUSP/snakemake-crispr-guides (bowtie_index) | no | **succeeded** | 5 |  |  |
| 4 | nextflow | pipeline | PGScatalog/pgsc_calc | yes | failed | 6 | pipeline | `MATCH_VARIANTS` exits 1 on the test data (not isolated) |
| 5 | snakemake | pipeline | snakemake-workflows/dna-seq-mtb | no | failed | 40 | pipeline | rules `fastqc` and `process_revel_scores` fail (not isolated) |
| 6 | snakemake | pipeline | TurakhiaLab/ROADIES | yes | failed | 1 | pipeline | `IndexError` in `workflow/Snakefile` line 14: the plan calls the Snakefile directly, upstream wraps it in `run_roadies.py` (to be validated row by row) |
| 7 | snakemake | rule | niekwit/rna-seq-salmon-deseq2 (salmon_decoy) | no | failed | 1 | pipeline | workflow needs a newer Snakemake API than the engine: `Resources.from_mapping` missing (same as round 8 row 11) |
| 8 | nextflow | pipeline | genomic-medicine-sweden/nallo | yes | failed | 35 | Spectio | image pull job OOM-killed (`oom_kill`), the run fails with it (same as round 8 finding 1) |
| 9 | snakemake | pipeline | zavolanlab/zarp | no | failed | 0 | Spectio | launch refused: `main_script` may not leave the workdir (`../workflow/Snakefile`) |
| 10 | snakemake | pipeline | majssssa/ParaChrSNP | yes | failed | 0 | Spectio | launch refused: `no Snakefile or workflow/Snakefile in this pipeline`, although the body names `main_script` |
| 11 | snakemake | rule | dbespiatykh/RDscan (samtools_genome_index) | no | failed | 126 | env | `download_genome` hit the 120-minute SLURM limit (TIMEOUT) |
| 12 | nextflow | pipeline | sanger-tol/readmapping | yes | failed | 79 | env | tasks exit 137 (memory), retried, then `GAWK_MODIFY_YAML_BARCODE` failed (not isolated) |
| 13 | snakemake | pipeline | zavolanlab/mirflowz | no | failed | 0 | Spectio | launch refused: `main_script` may not leave the workdir (`../workflow/Snakefile`) |
| 14 | snakemake | pipeline | ImagoXV/NanoASV | yes | failed | 0 | Spectio | launch refused: `no Snakefile or workflow/Snakefile in this pipeline`, although the body names `main_script` |
| 15 | snakemake | rule | zavolanlab/mirflowz (generate_segemehl_index_genome) | no | failed | 0 | Spectio | launch refused: `main_script` may not leave the workdir (`../workflow/Snakefile`) |
| 16 | nextflow | pipeline | sanger-tol/treeval | yes | failed | 20 | data | `No such file or directory: busco/subset`: the input YAML of the plan points to files that are not in the repository |
| 17 | snakemake | pipeline | MPUSP/snakemake-crispr-guides | no | **succeeded** | 43 |  |  |
| 18 | snakemake | pipeline | gbouras13/hybracter | yes | failed | 0 | Spectio | launch refused: `no Snakefile or workflow/Snakefile in this pipeline`, although the body names `main_script` |
| 19 | snakemake | rule | niekwit/rna-seq-star-tetranscripts (star_index) | no | failed | 1 | pipeline | workflow needs a newer Snakemake API than the engine: `Resources.from_mapping` missing (same as round 8 row 11) |
| 20 | nextflow | pipeline | Plant-Food-Research-Open/assemblyqc | yes | failed | 55 | Spectio | image pull job OOM-killed (`oom_kill`), the run fails with it (same as round 8 finding 1) |
| 21 | snakemake | pipeline | niekwit/rna-seq-salmon-deseq2 | no | failed | 1 | pipeline | workflow needs a newer Snakemake API than the engine: `Resources.from_mapping` missing (same as round 8 row 11) |
| 22 | snakemake | pipeline | shandley/hecatomb | yes | failed | 4 | Spectio | launch refused: `no Snakefile or workflow/Snakefile in this pipeline`, although the body names `main_script` |
| 23 | snakemake | rule | niekwit/smallRNA-seq (download_mirna_fasta) | no | **succeeded** | 7 |  |  |
| 24 | nextflow | pipeline | phac-nml/mikrokondo | yes | failed | 4 | env | Nextflow 26.10 strict parser refuses the pipeline's `nextflow.config` (`def check_max`); needs `nxf_syntax_parser = "v1"` in spectio.toml, which the run's own message names |
| 25 | snakemake | pipeline | dbespiatykh/RDscan | no | failed | 2 | env | no route to the conda channel from the compute node (`Network is unreachable`) |
| 26 | snakemake | pipeline | metagenlab/MeSS | yes | failed | 0 | Spectio | launch refused: `no Snakefile or workflow/Snakefile in this pipeline`, although the body names `main_script` |
| 27 | snakemake | rule | IKIM-Essen/RiboSnake (import_ref_genome) | no | **succeeded** | 66 |  |  |
| 28 | nextflow | pipeline | genepi/nf-gwas | yes | failed | 4 | env | Nextflow 26.10 strict parser refuses the pipeline's `nextflow.config` (`def check_max`); needs `nxf_syntax_parser = "v1"` in spectio.toml, which the run's own message names |
| 29 | snakemake | pipeline | niekwit/smallRNA-seq | no | failed | 30 | pipeline | rule `te_small` job FAILED (not isolated) |
| 30 | snakemake | pipeline | kdm9/Acanthophis | yes | failed | 0 | Spectio | launch refused: `no Snakefile or workflow/Snakefile in this pipeline`, although the body names `main_script` |
| 31 | snakemake | rule | zavolanlab/zarp (prepare_multiqc_config) | no | failed | 0 | Spectio | launch refused: `main_script` may not leave the workdir (`../workflow/Snakefile`) |
| 32 | nextflow | pipeline | CDCgov/Mira-nf | yes | **succeeded** | 10 |  |  |
| 33 | snakemake | pipeline | IKIM-Essen/RiboSnake | no | failed | 1 | data | `MissingInputException`: the test data `data/2022-03-17/*.fastq.gz` is not in the repository at the tag |
| 34 | snakemake | pipeline | The-Bevilacqua-Lab/variantfoldrna | yes | failed | 0 | Spectio | launch refused: `no Snakefile or workflow/Snakefile in this pipeline`, although the body names `main_script` |
| 35 | snakemake | rule | magwenelab/WeavePop (agat_config) | no | failed | 1 | Spectio | `snakemake --list-rules failed` before any job started (cause not isolated) |
| 36 | nextflow | pipeline | ebi-pf-team/interproscan6 | yes | failed | 123 | data | `--datadir` is required by the selected applications; the plan gave none (the `interpro/interpro-n:1.0` image was also refused by Docker Hub) |
| 37 | snakemake | pipeline | friendsofstrandseq/mosaicatcher-pipeline | no | failed | 0 | Spectio | launch refused: `params_file` `.tests/config/simple_config.yaml` (a dot directory) is not accepted |
| 38 | snakemake | pipeline | vanheeringen-lab/seq2science | yes | failed | 0 | Spectio | launch refused: `no Snakefile or workflow/Snakefile in this pipeline`, although the body names `main_script` |
| 39 | snakemake | rule | friendsofstrandseq/mosaicatcher-pipeline (dl_example_data) | no | failed | 0 | Spectio | launch refused: `params_file` `.tests/config/simple_config.yaml` (a dot directory) is not accepted |
| 40 | nextflow | pipeline | nextflow-io/rnaseq-nf | yes | **succeeded** | 7 |  |  |
| 41 | snakemake | pipeline | magwenelab/WeavePop | no | failed | 1 | Spectio | `snakemake --list-rules failed` before any job started (cause not isolated) |
| 42 | snakemake | pipeline | niekwit/rna-seq-star-tetranscripts | no | failed | 1 | pipeline | workflow needs a newer Snakemake API than the engine: `Resources.from_mapping` missing (same as round 8 row 11) |
| 43 | snakemake | pipeline | bheimbu/annoSnake | no | failed | 2 | env | no route to the conda channel from the compute node (`Network is unreachable`) |
| 44 | snakemake | pipeline | snakemake-workflows/effect-size-estimation | no | failed | 1 | pipeline | `LookupError` in `plotting.smk`: config key `color_scheme` missing from the test config |

**Result.** 6 of 44 rows succeeded (2 Nextflow pipelines, 4 Snakemake rows); 38 failed. By class: **Spectio** 19, **pipeline** 9, **env** 7, **data** 3, **container** 0. Of the 20 off-catalog rows, 2 are green (Mira-nf and rnaseq-nf, both Nextflow); no off-catalog Snakemake row succeeded.

Round 9 greens: NF 48, SMK 9

How this is counted (as for round 8): distinct pipelines and modules green in round 7, 8 or 9, a Snakemake rule target counting once for its workflow. New in round 9: Nextflow CDCgov/Mira-nf and nextflow-io/rnaseq-nf (both off-catalog); Snakemake MPUSP/snakemake-crispr-guides (rows 3 and 17, counted once), niekwit/smallRNA-seq and IKIM-Essen/RiboSnake (rule targets). None of the five was in an earlier round.

**What the round shows.**

1. **15 of 34 Snakemake rows never started (Spectio, rows 2, 9, 10, 13, 14, 15, 18, 22, 26, 30, 31, 34, 37, 38, 39).** The launch refuses the entry points and configs that upstream CI uses: no `Snakefile` or `workflow/Snakefile` although `main_script` is given (9 rows), `main_script` with `..` relative to the workdir (4), a `params_file` in `.tests/` (2). This is the largest class and the reason the off-catalog Snakemake count did not move; lot `G3-SMK-LAUNCH` is queued.
2. **A failing `snakemake --list-rules` stops the run (Spectio, rows 35 and 41, the same pin twice).** The cause of the listing failure was not isolated; the run shows no Snakemake error line. Lot `G3-SMK-LISTRULES`.
3. **The pull job is still OOM-killed (Spectio, rows 8 nallo and 20 assemblyqc: 3 `oom_kill` events each).** It is round 8's finding 1; the fix is the queued `G3-PULLJOB-MEM` and was not in the installed wheel. No new lot.
4. **Nextflow strict syntax (env, rows 24 mikrokondo and 28 nf-gwas).** `nextflow.config` with `def check_max(...)` is refused by the 26.10 parser; the run message names the setting `[engines] nxf_syntax_parser = "v1"`, which is not set on this server; [inbox #228](../reviews/inbox.md).
5. **Snakemake API (pipeline, rows 7, 19, 21, 42):** `Resources.from_mapping` is missing in the engine's Snakemake, as in round 8 row 11: three niekwit workflows need a newer Snakemake than the server's.
6. **Test data and plan (data, rows 16, 33, 36).** treeval needs input files that the repository does not hold at the tag, RiboSnake's `data/2022-03-17/*.fastq.gz` are absent, interproscan6 needs `--datadir`. The plan's invocation for the off-catalog rows was [to be validated] row by row, as its header said; these three need a hand-written input.
7. **Site (env, rows 1, 11, 12, 25, 43).** No route to the conda channels from the compute node (25, 43), the 120-minute limit on a genome download (11), memory kills at exit 137 (12) and an unexplained `kraken2_build` failure (1).

**Not checked:** the UI (nothing opened); the causes of rows 1, 4, 5, 12, 29, 35 and 41 beyond the first error line ("not isolated"); whether the launch-contract fix suffices for the 15 rows (they stopped at the launch, so what comes after is unknown). Round 9 is the third line of `tests/pipelines/real/history.jsonl` (green rate 0.136 = 6 of 44). Nothing was pulled or run on the Mac.

### Round 10 results

!!! info "2026-12-20 · tip of the integration branch (G3-SMK-LAUNCH, G3-SMK-LISTRULES) installed in the corpus server · `login1`, partition `htc-el10`, account `datasci` · at most 5 runs at a time"
    26 entries of `tests/pipelines/real/r10/plan.yaml`: the round 9 rows that failed with class Spectio or env, plus rows 24 and 28; 20 Snakemake and 6 Nextflow, 17 of them off-catalog. `[engines] nxf_syntax_parser = "v1"` was set on this server only ([inbox #228](../reviews/inbox.md), assumed). One pass through the HTTP API with `tests/pipelines/real/r10/drive_plan.py` (5 workers), no row left running. Raw result lines: `tests/pipelines/real/r10/results/results.jsonl`.

| n | engine | kind | pipeline or target | off-catalog | result | min | round 9 → round 10 | cause |
|---|---|---|---|---|---|---|---|---|
| 1 | snakemake | pipeline | snakemake-workflows/species-quantification | no | failed | 4 | failed → env | `kraken2_build` job failed (database build; same as round 9) |
| 2 | snakemake | pipeline | sudmantlab/loco-pipe | yes | failed | 1 | failed → pipeline | `FileNotFoundError`: the config in the plan is a placeholder path (`/path/to/loco-pipe/...`) |
| 8 | nextflow | pipeline | genomic-medicine-sweden/nallo | yes | failed | 8 | failed → pipeline | Nextflow compile error `String too long 79185 > 65535` in the pipeline's own module |
| 9 | snakemake | pipeline | zavolanlab/zarp | no | failed | 1 | failed → Spectio | `FileNotFoundError`: the launch directory mirrors only the `workdir`, so `../` paths of the pipeline config are lost |
| 10 | snakemake | pipeline | majssssa/ParaChrSNP | yes | failed | 0 | failed → pipeline | launch refused: the repo's root `Snakefile` is a symlink (to `Snakefile_1`); refusing links is the contract |
| 11 | snakemake | rule | dbespiatykh/RDscan (samtools_genome_index) | no | failed | 125 | failed → env | `download_genome` again at the 120-minute limit |
| 12 | nextflow | pipeline | sanger-tol/readmapping | yes | failed | 124 | failed → env | memory kills at exit 137, retried, `SAMTOOLS_FAIDX` failed (not isolated; same as round 9) |
| 13 | snakemake | pipeline | zavolanlab/mirflowz | no | failed | 1 | failed → Spectio | `MissingInputException` in `trim_genome_seq_ids`: same `..` path lost through the workdir mirror |
| 14 | snakemake | pipeline | ImagoXV/NanoASV | yes | failed | 1 | failed → pipeline | `KeyError` in the Snakefile: the config lacks a key (`QUAL`) |
| 15 | snakemake | rule | zavolanlab/mirflowz (generate_segemehl_index_genome) | no | failed | 1 | failed → Spectio | `MissingInputException`: same `..` path lost through the workdir mirror |
| 18 | snakemake | pipeline | gbouras13/hybracter | yes | failed | 1 | failed → pipeline | `ModuleNotFoundError` for the pipeline's own package (`hybracter`) |
| 20 | nextflow | pipeline | Plant-Food-Research-Open/assemblyqc | yes | **succeeded** | 18 | failed → green |  |
| 22 | snakemake | pipeline | shandley/hecatomb | yes | failed | 1 | failed → pipeline | `ModuleNotFoundError` for the pipeline's own package (`hecatomb` helpers: `metasnek`, `attrmap`) |
| 24 | nextflow | pipeline | phac-nml/mikrokondo | yes | **succeeded** | 19 | failed → green |  |
| 25 | snakemake | pipeline | dbespiatykh/RDscan | no | failed | 3 | failed → env | `CreateCondaEnvironmentException`: no route to the conda channel |
| 26 | snakemake | pipeline | metagenlab/MeSS | yes | failed | 1 | failed → pipeline | `ModuleNotFoundError` for the pipeline's own package (`mess`) |
| 28 | nextflow | pipeline | genepi/nf-gwas | yes | failed | 40 | failed → Spectio | passes the strict parser now; the pre-pull is skipped because `nextflow inspect` output ends with `Pipeline completed at ...` lines and `json.loads` fails on them; the run then stops at a task image pull |
| 30 | snakemake | pipeline | kdm9/Acanthophis | yes | failed | 1 | failed → pipeline | `ModuleNotFoundError` for a package the Snakefile imports (`natsort`) |
| 31 | snakemake | rule | zavolanlab/zarp (prepare_multiqc_config) | no | failed | 1 | failed → Spectio | `FileNotFoundError`: same `..` path lost through the workdir mirror |
| 34 | snakemake | pipeline | The-Bevilacqua-Lab/variantfoldrna | yes | failed | 1 | failed → pipeline | `KeyError` in `workflow/snakefile`: the config lacks a key (`out_dir`) |
| 35 | snakemake | rule | magwenelab/WeavePop (agat_config) | no | failed | 1 | failed → pipeline | `snakemake --list-rules` exits 1 with no output: the Snakefile calls `exit(1)` without the config; Spectio now names this (G3-SMK-LISTRULES) |
| 37 | snakemake | pipeline | friendsofstrandseq/mosaicatcher-pipeline | no | failed | 0 | failed → data | `params_file` is not a map: the mock config blob of the tag is empty |
| 38 | snakemake | pipeline | vanheeringen-lab/seq2science | yes | failed | 1 | failed → pipeline | `ModuleNotFoundError` for a package the Snakefile imports (`xdg`) |
| 39 | snakemake | rule | friendsofstrandseq/mosaicatcher-pipeline (dl_example_data) | no | failed | 0 | failed → data | `params_file` is not a map: the mock config blob of the tag is empty |
| 41 | snakemake | pipeline | magwenelab/WeavePop | no | failed | 1 | failed → pipeline | same as row 35 (same pin) |
| 43 | snakemake | pipeline | bheimbu/annoSnake | no | failed | 3 | failed → env | `CreateCondaEnvironmentException`: no route to the conda channel |

**Result.** 2 of 26 rows succeeded (row 20 assemblyqc, row 24 mikrokondo, both off-catalog Nextflow); 24 failed: pipeline 12, Spectio 5, env 5, data 2. No row that was green before turned red.

Round 10 greens: NF 50, SMK 9

How this is counted (as for round 9): distinct pipelines and modules green in round 7, 8, 9 or 10. New in round 10: Nextflow Plant-Food-Research-Open/assemblyqc and phac-nml/mikrokondo (both off-catalog). Snakemake is unchanged: no Snakemake row of this round went green.

**What the round shows.**

1. **The launch fixes work: 12 of the 15 Snakemake rows that never started in round 9 now start.** No row stops at the launch for `main_script`, `params_file` or `--list-rules` reasons any more, except the two cases that are right (row 10, a symlinked `Snakefile`; rows 37 and 39, an empty config).
2. **Four rows still fail in Spectio, all the same way (rows 9, 13, 15, 31).** The paths of the plan are now correct against the pipeline root, but the config refers to `..` paths and the launch directory mirrors only the `workdir`. Successor lot `G3-SMK-WORKDIR-PARENT`.
3. **Row 28 nf-gwas passes the strict parser, then the pre-pull is skipped** because `nextflow inspect` ends with `Pipeline completed at ...` text that `json.loads` rejects. Successor lot `G3-INSPECT-TRAILING`.
4. **Pipelines that cannot run from their own repository (pipeline, 12 rows):** missing packages the Snakefile imports (rows 18, 22, 26, 30, 38), configs with a missing key or a placeholder path (rows 2, 14, 34), a `Snakefile` that exits 1 without its config (rows 35, 41), a symlinked root `Snakefile` (row 10), and a Nextflow compile limit (`String too long 79185 > 65535`, row 8). The plan needs per-row fixes: successor lot `G3-R10-FIXPLAN`.
5. **The pull job no longer fails assemblyqc (row 20):** it succeeded, where round 9 lost it to `oom_kill` events. Nallo (row 8) fails earlier, at its own compile error.
6. **Site (env, rows 1, 11, 12, 25, 43)** unchanged from round 9: conda channels unreachable from compute nodes, the 120-minute limit, memory kills.

**Not checked:** the UI (nothing opened); the causes of rows 1 and 12 beyond the first error line; rows 18, 22, 26, 30 and 38 were not tried with the missing package added.

### Round 11 results

!!! info "2026-12-20 · tip of the integration branch (G3-INSPECT-TRAILING, G3-SMK-WORKDIR-PARENT) installed in the corpus server · `login1`, partition `htc-el10`, account `datasci` · at most 5 runs at a time"
    18 entries of `tests/pipelines/real/r11/plan.yaml`: the Snakemake rows of round 10 that failed, corrected from the pinned trees, plus 7 new rows (101 to 107, all but one off-catalog). One pass through the HTTP API with `tests/pipelines/real/r11/drive_plan.py` (5 workers, 8 GiB default job memory), no row left running. Raw result lines: `tests/pipelines/real/r11/results/results.jsonl`.

| n | kind | pipeline or target | off-catalog | result | min | round 10 → round 11 | cause |
|---|---|---|---|---|---|---|---|
| 1 | pipeline | snakemake-workflows/species-quantification | no | failed | 3 | env → env | `kraken2_build` job failed (database build; same as rounds 9 and 10) |
| 9 | pipeline | zavolanlab/zarp | no | failed | 39 | Spectio → env | the `..` path is found now; `conda env create` for `r-merge-kallisto` fails with `LinkError`: post-link script of `bioconductor-genomeinfodbdata` failed (`SafetyError` on the shared package cache) |
| 11 | rule | dbespiatykh/RDscan (samtools_genome_index) | no | failed | 127 | env → env | `download_genome` hit the 120-minute limit (`TIMEOUT`), third round in a row |
| 13 | pipeline | zavolanlab/mirflowz | no | failed | 42 | Spectio → pipeline | `generate_segemehl_index_genome` is killed `OUT_OF_MEMORY`: the rule declares `mem=60`, sent as 60 MiB (60 MB in the executor's unit); the Snakefile's `onerror` then dies on an undefined `LOG_DIR` |
| 15 | rule | zavolanlab/mirflowz (generate_segemehl_index_genome) | no | failed | 12 | Spectio → pipeline | same `mem=60` out-of-memory kill and `LOG_DIR` error |
| 31 | rule | zavolanlab/zarp (prepare_multiqc_config) | no | **succeeded** | 7 | Spectio → green | |
| 35 | rule | magwenelab/WeavePop (agat_config) | no | failed | 2 | pipeline → env | `CreateCondaEnvironmentException`: no route to the conda channel |
| 37 | pipeline | friendsofstrandseq/mosaicatcher-pipeline | no | failed | 6 | data → data | see the note on the `.tests` submodule below; after it: `MissingInputException` in `merge_blacklist_bins_for_norm`, the test data `.tests/data_CHR17/RPE...` is missing |
| 39 | rule | friendsofstrandseq/mosaicatcher-pipeline (dl_example_data) | no | failed | 1 | data → env | `wget` of `sandbox.zenodo.org/record/1074721/files/TEST_EXAMPLE_DATA.zip` exits 8 |
| 41 | pipeline | magwenelab/WeavePop | no | failed | 3 | pipeline → env | `CreateCondaEnvironmentException`: no route to the conda channel |
| 43 | pipeline | bheimbu/annoSnake | no | failed | 2 | env → env | `CreateCondaEnvironmentException`: no route to the conda channel |
| 101 | pipeline | MPUSP/snakemake-simple-mapping | yes | **succeeded** | 77 | new → green | |
| 102 | pipeline | MPUSP/snakemake-assembly-postprocessing | yes | failed | 49 | new → env | `paftools_vcf`: `perl: error while loading shared libraries: libnsl.so.1` on the compute node (EL10) |
| 103 | pipeline | dbespiatykh/TBvar | yes | failed | 0 | new → pipeline | config validation: `params.files`, `NCBI`, `BWA`, `SAMBAMBA`, `GATK` are required; the plan's arguments are inferred and give no config |
| 104 | rule | SchlossLab/mikropml-snakemake-workflow (archive) | yes | failed | 16 | new → pipeline | `run_ml` stops in R: a `dplyr` join of incompatible column types |
| 105 | pipeline | niekwit/eCLIP | yes | failed | 2 | new → env | `CreateCondaEnvironmentException`: no route to the conda channel |
| 106 | pipeline | baerlachlan/smk-rnaseq-counts | no | failed | 27 | new → data | `transcriptome_fasta`: `gffread` reports `subsequence cannot be larger than 540` on the pipeline's own test FASTA and GTF; `workflow_profile` was accepted in the launch body |
| 107 | pipeline | akcorut/kGWASflow | yes | failed | 0 | new → pipeline | launch refused: `workflow/schemas/config.schema.yaml` holds only the comment `## TODO Update config.schema.yaml`, which Spectio reads as "not a mapping" |

**Result.** 2 of 18 rows succeeded (row 31 zarp rule `prepare_multiqc_config`, row 101 snakemake-simple-mapping); 16 failed: env 9, pipeline 5, data 2, **Spectio 0**. No row that was green before turned red.

Round 11 greens: NF 50, SMK 11

How this is counted (as for round 10): distinct pipelines and modules green in round 7, 8, 9, 10 or 11, a Snakemake rule target counting once for its workflow. New in round 11: Snakemake zavolanlab/zarp (rule target `prepare_multiqc_config`) and MPUSP/snakemake-simple-mapping (off-catalog). Nextflow is unchanged: the round had no Nextflow row.

**How the rows that needed the new code went.** Rows 9, 13, 15 and 31 (the `..` paths, `G3-SMK-WORKDIR-PARENT`) all pass the launch: none stops on a lost path any more, and row 31 is green. Rows 9, 13 and 15 then fail on their own content (a conda build, a memory request), which is the next layer. No Nextflow row ran, so the `nextflow inspect` fix (`G3-INSPECT-TRAILING`, row 28 of round 10) is not measured here.

**The `.tests` submodule (rows 37, 39).** The cached checkout of mosaicatcher-pipeline v2.5.6 on the server was made on 2026-12-08 and held an empty `.tests` directory, so the launch refused the `params_file`. I moved that checkout aside (`v2.5.6.stale`) and launched rows 37 and 39 again: the server fetched the submodule this time (`.tests` holds the test data). The plan's config name was wrong too: the submodule has `simple_config_mosaicatcher.yaml`, not `simple_config.yaml` (the pipeline's own CI uses the first). The third launch, with that name, started: row 37 ran 45 tasks to success before the missing test data stopped it. The table shows this last attempt; the earlier ones are in `r11/results/results-retry*.jsonl`, and the corrected arguments in `r11/results/plan-retry.json`. `r11/plan.yaml` still holds the wrong name, for round 12.

**What the round shows.**

1. **No failure is a Spectio fault this round.** The launch paths of rounds 9 and 10 work for 17 of the 18 rows; row 107 is refused for a placeholder schema file (the pipeline's file is empty, the refusal is Spectio's: reading an empty schema as "no schema" would let it start, a small contract choice for the owner of `api-and-data-model.md` §5.6).
2. **The site decides most of the failures (env, 9 rows).** Conda channels are not reachable from compute nodes (rows 35, 41, 43, 105), one shared conda package cache fails its post-link script (row 9), a library is missing on the EL10 node (row 102), and two jobs hit the time limit or a dead download (rows 11, 39).
3. **Pipelines written for another executor profile.** Rows 13 and 15 declare `mem=60`, meant in GB by their own cluster profile and read in MB here; the plan's `--no-hooks` is not passed by the launch (the drive script has no field for it), so the broken `onerror` hides the first error line.
4. **Plan work for round 12:** the mosaicatcher config name (row 37), a real config for TBvar (row 103), a `default_resources` mem override for mirflowz (rows 13, 15), a conda mirror or a pre-built env for the env rows.

**Not checked:** the UI (nothing opened); the zarp conda cache failure (row 9) was not retried; the TBvar, mikropml and smk-rnaseq-counts causes are the first error lines of their logs, not traced further.

### Round 12 plan

!!! info "2026-12-20 · lot G3-R11-FIXPLAN · plan only: every fix was read from the pinned trees with `gh api`; nothing was run, pulled or cloned"
    `tests/pipelines/real/r12/plan.yaml` holds 21 rows: 13 rows of round 11 that failed, Nextflow row 28 of round 10, and 6 new Snakemake rows (108 to 113). Rows 31 and 101 (green in round 11) are not carried. Two rows are dropped (104, 106). Same schema as `r11/plan.yaml`; the driver is `r11/drive_plan.py`.

| n | row | what the trees show | mark in the plan |
|---|---|---|---|
| 37 | mosaicatcher-pipeline v2.5.6, whole | the CI config is `.tests/config/simple_config_mosaicatcher.yaml` (the plan said `simple_config.yaml`, which does not exist). The test data are in the `.tests` submodule (`data_CHR17/RPE-BM510/{bam,fastq}`). The `MissingInputException` of round 11 names an *output* path under `.tests/data_CHR17`: its inputs are `workflow/data/normalization/...`, which belong to the **second** submodule `workflow/data` (mosaicatcher-referencedata, both files present in its tree). So the thing to check is that the server's checkout holds `workflow/data/normalization/` | args fixed, check named |
| 39 | mosaicatcher-pipeline, `dl_example_data` | same wrong config name; the `wget` from `sandbox.zenodo.org` exited 8 | name fixed, `retry: env` |
| 103 | TBvar v1.1.5 | Spectio validates `params` against `workflow/schemas/config.schema.yaml` (it requires `files`, `NCBI`, `BWA`, `SAMBAMBA`, `GATK`) and the plan sent none. The tree ships the config: `.test/config/config.yml` | `--configfile .test/config/config.yml` |
| 13, 15 | mirflowz v0.10.0 | the rule declares `mem=60` (`prepare.smk` lines 172 to 175); the pipeline's own `test/cluster.json` reads it as `{resources.mem}G`. A launch cannot raise it: `default_resources` is a default that the rule's own value beats (api §5.7), and per-rule `--set-resources` is 0.0.2. No profile in the tree helps | `blocked: resource override`, [inbox #231](../reviews/inbox.md#231-can-a-launch-override-a-snakemake-rules-own-resources-lot-g3-r11-fixplan-2026-12-20) |
| 104 | mikropml v1.3.0 | the `dplyr` join error comes from R packages: `workflow/envs/mikropml.yml` pins only `r-base=4`, `r-mikropml>=1.5.0` and an unpinned `r-tidyverse`. The tree gives no pin to fix it with | dropped |
| 106 | smk-rnaseq-counts v1.3.9 | the pipeline's own test files disagree: `ercc.gtf` has an exon `ERCC-00002 1 1045`, `ercc.fa` holds 540 bases | dropped |
| 107 | kGWASflow v1.3.0 | `needs: G3-SMK-EMPTY-SCHEMA`. A second blocker: the tree has no `test/` directory, but the configs name `test/config_ecoli/...` and `test/data/...`; the ecoli samples are SRA accessions with empty `fq1` and `fq2` | `needs`; measures the schema fix only, not counted as an expected green |
| 1, 9, 11, 35, 39, 41, 43, 102, 105 | site failures of round 11 | not edited. Rows 9, 35, 41, 43 and 105 get `needs: G3-SMK-CONDA-PREBUILD` (the conda environment cannot be built on the compute node; [inbox #230](../reviews/inbox.md#230-snakemake-conda-environments-cannot-be-built-on-login1s-compute-nodes-pre-build-them-on-the-login-node-lot-g3-r11-run-2026-12-20)); row 102 needs `libnsl.so.1` on the EL10 nodes | `retry: env` |
| 28 | nf-gwas v1.0.11 (Nextflow) | carried unchanged from round 10: it measures `G3-INSPECT-TRAILING` | `retry: fix` |
| 108 to 113 | kallisto-sleuth v4.1.1, gatk-variant-calling v2.1.1, cyrcular-calling v2.1.1, rna-seq-pop v2.3.0, star-arriba-fusion-calling v1.0.2, dna-seq-varlociraptor v6.13.1 | new; each with the arguments of its upstream CI (read from `.github/workflows`), test data in the tree or in a submodule. Several download a genome at run time, as rows 11 and 103 do | new |

**Ceiling.** Distinct Snakemake greens are 11 today. If every row that can run passes, round 12 adds the 8 pipelines of rows 1, 11, 35 and 41, 37 and 39, 43, 102, 103 and 105, plus the 6 new rows: 25. Rows 13 and 15 (mirflowz) would make 26 once a launch can override a rule's resources; row 107 would make 27. **This plan cannot reach 30 greens in one round**: it needs at least 3 more rows, or a second round. A lot to find them is queued (`G3-R12-ROWS-MORE`).

**For the run (`G3-R12-RUN`).** Skip rows 13 and 15 (`--skip 13,15`) until the resource contract exists. Rows with `needs:` start only when that lot is merged and installed in the corpus server. The four first-error readings above (rows 37, 103, 104, 106) come from the trees, not from logs; the cut error text of row 37 is the one diagnosis to confirm first.

**Not verified.** Nothing ran. The new rows' arguments are those of upstream CI, read from the workflows; whether each passes the launch (for example the symbolic links under `.test/resources/scenarios` of cyrcular-calling) is for round 12 to show. Download steps (Ensembl, NCBI, Zenodo) from the compute nodes are unchecked **[to be validated]**.

### Examples for the UI review

Real runs on the server. The screenshots are in `docs/assets/t1-r7/`:

- ![fetchngs](../assets/t1-r7/run-fetchngs.png) `run-fetchngs.png`, **fetchngs** `run_01M9V561WV2RXVKGQVAS9P8FFK`: a succeeded run that says "3 of 4 stages done", and two report sets in the Results tab ([issue 30](../reviews/t1-issues-2026-12-08.md)).
- ![ampliseq](../assets/t1-r7/run-ampliseq.png) `run-ampliseq.png`, **ampliseq** `run_01M9V561WZ01A2NE1V5H503ZH4`: 130 tasks; the highest CPU time of the green runs (4.5 CPU-hours; peak memory 5341 MiB).
- ![chipseq](../assets/t1-r7/run-chipseq.png) `run-chipseq.png`, **chipseq** `run_01M9V8ZMQ3X6MNZ55NJ93G4808`: 215 tasks, green for the first time.
- ![taxprofiler Resume](../assets/t1-r7/run-taxprofiler-resume-of-2.png) `run-taxprofiler-resume-of-2.png`, **taxprofiler, Resume of row 85** `run_01M9VTESCCGG9W1X30C0VFQ2N4`: 157 of 157 tasks, 154 of them "cached", 2 min; the Results tab shows 731 files, 552.6 MiB, 33 reports and a MultiQC report.
- ![sarek](../assets/t1-r7/run-sarek.png) `run-sarek.png`, **sarek** `run_01M9VRS8S4B0SET6XVABDSQE7T`: a failure card for `BWAMEM1_INDEX`, `NODE_FAIL`, memory asked 361.0 GB, SLURM job 18492; "1 of 8 stages done".
- ![viralrecon](../assets/t1-r7/run-viralrecon.png) `run-viralrecon.png`, **viralrecon** `run_01M9VC4RS4C2JAQZZN59XFKTCA`: "Succeeded", 200 of 200 tasks in 14 min and "8 of 8 stages done"; the highest peak memory of the green runs (8.7 GB, 8933 MiB in `sacct`); the Results tab shows 695 files, 182.1 MiB and 30 reports, and a MultiQC report. The 14 minutes are the engine's: the run lived about 8 hours, most of it in the pre-pull, and the screen does not show that.
- ![snakemake-ms-proteomics](../assets/t1-r7/run-snakemake-ms-proteomics.png) `run-snakemake-ms-proteomics.png`, **snakemake-ms-proteomics** `run_01M9V60XWBZWB5AZZD39PH0HGC`: a Snakemake run that failed in 27 s with a `WorkflowError`, before any job ([issue 26](../reviews/t1-issues-2026-12-08.md)).

To open any run later, use the setup of this page's "Workarounds and how this was set up" section: the tunnel to the server's socket (the data directory of the rebuilt server is the same, `/tmp/spectio-25221/`), then sign in with the link the driver mints from the server key (`/tmp/spectio-25221/server.key` on login1, never printed), and open the run from Runs by its ID in the matrix above.

```console
$ ssh -N -L 127.0.0.1:8091:/tmp/spectio-25221/spectio.sock login1.cluster.embl.de
$ cd tests/pipelines/real
$ uv run python collect_runs.py --server http://127.0.0.1:8091 --server-key "$KEY" run_01M9V561WV2RXVKGQVAS9P8FFK=fetchngs
```

### Evidence (round 7)

- `packages/spectio/tests/test_envfile.py`: 54 passed (`test_req18_file_invalid_name_states_the_whole_rule` among them). `test_prepull.py`: 10 tests; 9 passed and `test_runs_that_prepull_at_once_share_two_pull_slots` failed in 5 of 8 runs on this Mac (see "Not checked"). `test_headscript.py`: 182 passed, 1 skipped, and the 4 failures of the baseline (`test_cancel_during_the_listing`, `test_resume_head_script_nf`, `test_resume_head_script_smk[False]`, `test_resume_head_script_smk[True]`); the new test passes.
- `packages/spectio-server`, `uv run pytest tests/api/test_launch.py tests/security/test_git_guard.py`: **129 passed** (with Python 3.13.14: the 3.13.5 of the first `.venv` has SQLite 3.49.1, below the 3.51.3 that the store requires, and every server test errored on `UnsafeDatabase`).
- `tests/pipelines/real`, `python -m pytest test_queue_report.py`: **6 passed**.
- The matrix: `collect_runs.py` against the server at about 06:20 on 2026-12-15, refreshed at 08:05 (`collect.md`, `collect.json`, `states.txt`: the four runs of the first pass that were still in their pre-pull have ended: viralrecon, scrnaseq and mhcquant succeeded, mag was cancelled by us at 07:50); causes from `head.out`, the SLURM logs, `sacct` and the pipelines' sources, kept in the notes of the night. The queue figures: `sacct -u $USER -S 2026-12-14T21:00 -P …` read again at 08:05 and `queue_report.py` (`per_run.csv`, `per_account.csv`, `timeline.svg`); the lives come from the server's SQLite database, read-only. The data files stay in the scratchpad of the session, not in the repository.
- **Not checked:** the UI against the canon (seven screenshots were taken; the viralrecon one was looked at once, none was reviewed against the canon); that the fixes of issues 29 and 30 work on the server (they are unit-tested only, and not installed); that the fix of issue 25 reached the server; mag, which has no result (cancelled in its pre-pull); whether `-B /scratch` is what turned chipseq and bacass green (it is the likely cause, nothing else changed in the pipelines' runs); the `libcrypt.so.1` cause of row 83 and the `--mem 0M` mechanism of rows 95 and 98 (the upstream side is **[to be validated]**, [issue 31](../reviews/t1-issues-2026-12-08.md)); the CPU-hours of the sarek run (23.08) are an allocation of the failed jobs and were not split by job.
- **Double pull, fixed:** `test_runs_that_prepull_at_once_share_two_pull_slots` failed in 5 of 8 runs at first: two runs that each held one of the two slots pulled the same image `tool0`. Each image now has its own lock, held from the check that its file is missing to the move of the pulled file (`image_lock` in `runner/prepull.py`). After the fix the test passed in 8 runs of 8.

*Merged into `autopilot/integration` 2026-12-19 (G3-R7-LAND): the round-7 fixes now stand beside the pull job below. Where the two overlap, an image that cannot be pulled is left to the engine in both paths (inbox #166); a pull job that exits non-zero still fails the run.*

## Image pull as a SLURM job (2026-12-18)

On a SLURM environment the image pre-pull now runs as one job on a compute node (api §5.4, *Built 2026-12-18, pull job*). It was measured on login1 with the inputs of round 7 and an empty image cache. Details are in [the pull job note](../research/pull-job-2026-12-18.md).

| Pipeline | Images | Pull job | Head on login1 (round 7) |
|---|---|---|---|
| scrnaseq | 16 | 16/16 in 70 min | ~7 h 10 min (11 pulled) |
| viralrecon | 39 | 32/39 in 4 h, then the 4-h cap | ~7 h 40 min (31 pulled) |
| mag | 60 | 11/60 in 2 h 06 min, then out of memory (fixed) | cancelled after 5 |

The pull is faster per image on a compute node, but image-heavy pipelines still need more than 4 h, so the cap and what a timed-out job does are open ([inbox #214](../reviews/inbox.md)).

### Green rate over time

How the corpus moves from round to round, from `tests/pipelines/real/history.jsonl` (rows of the round 5, 6 and 7 matrices above, in `tests/pipelines/real/rounds/`). Each line counts the pipelines **run in that round**, not the cumulative greens of the sections above (round 7 says 17 Nextflow pipelines have ever been green; the line below counts the 20 it ran). A pipeline is green when one of its runs succeeded. The last column counts failed runs, not pipelines, by the class the table gave (`site` is `env`; a run with no class in the table is `unclassified`). Cancelled runs are in no column of failures. The round 5 date is the day of its runs ([to be validated]: the table gives none).

| Date | Nextflow green | Snakemake green | Failed runs by class |
|---|---|---|---|
| 2026-12-10 (round 5) | 1/3 | 3/4 | env 1, pipeline 2 |
| 2026-12-10 (round 6) | 2/4 | 1/2 | env 5, spectio 2, pipeline 1, unclassified 1 |
| 2026-12-15 (round 7) | 17/20 | 1/5 | env 5, spectio 3, pipeline 6 |

**Round 7, failures grouped by error signature** (`classify.py` hashes the last three error lines with ids, paths and numbers removed). 14 failed runs make 13 groups; only one holds more than one run, because the signature is computed here on the one-line cause that the matrix gives, not on the log.

| Signature | Pipelines | Class |
|---|---|---|
| `4e594398187f` | nf-core/sarek (rows 95 and 98: `--mem 0M`, `NODE_FAIL`) | pipeline |
| twelve groups of one run | rnaseq (spectio), ONT-AmpSeq, dna-seq-varlociraptor (four runs, four causes), snakemake-ms-proteomics (spectio), taxprofiler (two, env), snakemake chipseq (spectio), fetchngs (env), molkart (pipeline) | |

To refresh: collect the new round with `collect_runs.py --json` (add `RUN_ID=class` for a hand class), then `python3 tests/pipelines/real/classify.py rows.json --append --at <end of the round>` and paste the output of `python3 tests/pipelines/real/classify.py --table` here. `--append` prints `REGRESSION <pipeline>` for a pipeline that was green in the last round that held it.

### Check verdict vs run

Does `spectio check` agree with what the runs did? A `ready` or `overlay` pipeline that succeeded, or an `unsupported` one that failed, agrees; `ready` or `overlay` with a failure of class `pipeline` or `spectio`, or `unsupported` that succeeded, disagrees. Cancelled runs, failures of class `env`, `container` or `data`, and pipelines the report does not list are left out. The last result per pipeline counts, rounds 6 and 7 of `tests/pipelines/real/rounds/` against the "Per pipeline" table of [the check report](check-report.md); no pipeline is `unsupported` in that report, so that rule is only tested on fixtures.

| Pipeline | Verdict | Result | Class | Outcome |
|---|---|---|---|---|
| nf-core/ampliseq | ready | succeeded | - | agree |
| nf-core/bacass | ready | succeeded | - | agree |
| nf-core/chipseq | ready | succeeded | - | agree |
| nf-core/demo | ready | succeeded | - | agree |
| nf-core/differentialabundance | ready | succeeded | - | agree |
| nf-core/epitopeprediction | ready | succeeded | - | agree |
| nf-core/fetchngs | ready | succeeded | - | agree |
| nf-core/funcscan | ready | succeeded | - | agree |
| nf-core/hic | ready | succeeded | - | agree |
| nf-core/methylseq | ready | succeeded | - | agree |
| nf-core/mhcquant | ready | succeeded | - | agree |
| nf-core/pairgenomealign | ready | succeeded | - | agree |
| nf-core/rnaseq | ready | succeeded | - | agree |
| nf-core/scrnaseq | ready | succeeded | - | agree |
| nf-core/smrnaseq | ready | succeeded | - | agree |
| nf-core/taxprofiler | ready | succeeded | - | agree |
| nf-core/viralrecon | ready | succeeded | - | agree |
| snakemake-workflows/rna-seq-star-deseq2 | ready | succeeded | - | agree |
| nf-core/molkart | ready | failed | pipeline | disagree |
| nf-core/sarek | ready | failed | pipeline | disagree |
| MPUSP/snakemake-ms-proteomics | ready | failed | spectio | disagree |
| MathiasEskildsen/ONT-AmpSeq | overlay | failed | pipeline | disagree |
| snakemake-workflows/chipseq | ready | failed | spectio | disagree |
| snakemake-workflows/dna-seq-varlociraptor | ready | failed | pipeline | disagree |
| snakemake-workflows/rna-seq-kallisto-sleuth | ready | failed | pipeline | disagree |
| nf-core/mag | ready | cancelled | - | excluded (cancelled) |

Check agreement: 18/25 (72.0 %)

The rate is below 90 %. The seven disagreements, in plain words (`check` is not changed):

- **nf-core/molkart**: a model download answers `301 Moved Permanently` (the URL moved upstream).
- **nf-core/sarek**: a process asks memory as `7.B * fasta.size()`, Nextflow writes `--mem 0M`, SLURM reads 0 as the whole node and the job ends `NODE_FAIL`.
- **snakemake-workflows/dna-seq-varlociraptor**: a rule has `threads: 0`, so `sbatch --cpus-per-task 0` is refused (earlier runs failed on the site, which does not count).
- **snakemake-workflows/rna-seq-kallisto-sleuth**: `goatools_go_enrichment` exits 1 on test data with a single study gene.
- **MathiasEskildsen/ONT-AmpSeq**: one rule's conda environment has no `pandas`, so it imports a foreign one and fails.
- **MPUSP/snakemake-ms-proteomics** (Spectio, draft not built): no `--cores` on SLURM, so a rule cannot compute its threads ([inbox #165](../reviews/inbox.md)).
- **snakemake-workflows/chipseq** (Spectio, fixed, not yet on the server): a submodule was cloned whole and timed out; it has not been run again.

Two of the seven are Spectio launch faults already fixed or drafted, so a new round should lift the rate. The others are faults in the pipeline that a launch-time check cannot see; two of them (`--mem 0M`, `threads: 0`) are a value a check could in principle read, which is a candidate for a later lot, not done here.

To refresh: add the new round file to `rounds/`, then `python3 tests/pipelines/real/agreement.py` and paste its output here (`--json` for the numbers only).

### Round 12 results

!!! info "2026-12-20 · tip of the integration branch (G3-SMK-CONDA-PREBUILD, G3-SMK-EMPTY-SCHEMA, G3-INSPECT-TRAILING) installed in the corpus server · `login1`, partition `htc-el10`, account `datasci` · at most 5 runs at a time"
    19 entries of `tests/pipelines/real/r12/plan.yaml` (rows 13 and 15 skipped: they wait for the resource contract, inbox #231). One pass through the HTTP API with `tests/pipelines/real/r12/drive_plan.py` (5 workers, 8 GiB default job memory), no row left running. Raw result lines: `tests/pipelines/real/r12/results/results.jsonl`. Before the run: `headscript.py` and `workflows.py` were copied into the server's venv (the only two files that differed from the tip; backups in `/scratch/tweber/spectio-t1/r12bak/`) and the server was restarted; login1 load was 31 on 128 cores and none of our runs was active.

| n | kind | pipeline or target | result | min | round 11 → round 12 | class | first error line, and the conda pre-build |
|---|---|---|---|---|---|---|---|
| 1 | pipeline | snakemake-workflows/species-quantification | failed | 4 | env → env | env | `kraken2_build`: `perl: error while loading shared libraries: libcrypt.so.1` on the compute node. Pre-build ran in the head on login1 and succeeded |
| 9 | pipeline | zavolanlab/zarp | **succeeded** | 37 | env → green | | pre-build created 3 environments in the head on login1 |
| 11 | rule | dbespiatykh/RDscan | failed | 128 | env → env | env | `CreateCondaEnvironmentException`: `repo.anaconda.com` unreachable (see below). Pre-build failed on it |
| 28 | pipeline | genepi/nf-gwas (Nextflow) | **succeeded** | 14 | Spectio → green | | the pre-pull reads the `nextflow inspect` output now |
| 35 | rule | magwenelab/WeavePop (agat_config) | failed | 4 | env → env | env | `CondaHTTPError` on `repo.anaconda.com/pkgs/main`; pre-build ran on login1 and failed there |
| 37 | pipeline | friendsofstrandseq/mosaicatcher-pipeline | failed | 1 | data → data | data | `MissingInputException` in `merge_blacklist_bins_for_norm`: `.tests/data_CHR17/...` not in the tree |
| 39 | rule | mosaicatcher-pipeline (dl_example_data) | failed | 2 | env → data | data | `wget` of `sandbox.zenodo.org/record/1074721/...` exits 8 |
| 41 | pipeline | magwenelab/WeavePop | failed | 4 | env → env | env | `repo.anaconda.com` unreachable; pre-build failed on it |
| 43 | pipeline | bheimbu/annoSnake | failed | 17 | env → env | env | same; the error is in `prokka.yaml` |
| 102 | pipeline | MPUSP/snakemake-assembly-postprocessing | failed | 9 | env → env | env | `paftools_vcf` job failed (round 11: `libnsl.so.1`; not re-read). **Pre-build: `Workflow requires a total number of cores to be defined`** |
| 103 | pipeline | dbespiatykh/TBvar | failed | 8 | pipeline → pipeline | pipeline | `InputFunctionException ... KeyError: 'L1.srt'` in `bwa_mem_mapping` (sample names of the plan's config) |
| 105 | pipeline | niekwit/eCLIP | failed | 4 | env → env | env | `repo.anaconda.com` unreachable; pre-build failed on it |
| 107 | pipeline | akcorut/kGWASflow | failed | 1 | pipeline → data | data | launch passes the empty schema now; `FileNotFoundError: test/config_ecoli/samples.tsv` (the tag has no `test/` directory, as the plan noted) |
| 108 | pipeline | snakemake-workflows/rna-seq-kallisto-sleuth | failed | 19 | new → pipeline | pipeline | `goatools_go_enrichment`: `ImportError: cannot import name 'multipletests' from 'statsmodels.sandbox.stats.multicomp'` (unpinned conda environment) |
| 109 | pipeline | snakemake-workflows/dna-seq-gatk-variant-calling | failed | 4 | new → env | env | `repo.anaconda.com` unreachable; pre-build failed on it |
| 110 | pipeline | snakemake-workflows/cyrcular-calling | failed | 30 | new → env | env | `download_repeatmasker_annotation` job failed (cause not read further). **Pre-build: same `--cores` error as row 102** |
| 111 | pipeline | sanjaynagi/rna-seq-pop | failed | 81 | new → pipeline | pipeline | 24 of 36 tasks succeeded; `DifferentialGeneExpression` (CalledProcessError, its own script) failed |
| 112 | pipeline | snakemake-workflows/star-arriba-fusion-calling | **succeeded** | 20 | new → green | | no conda environment to build |
| 113 | pipeline | snakemake-workflows/dna-seq-varlociraptor | failed | 24 | new → Spectio | spectio | `Error grouping resources in group ...: Not enough resources ... _cores: 10/8` (a pipe group needs 10 cores, the head runs with `--cores 8`) [cause to be validated] |

**Result.** 3 of 19 rows succeeded (9 zarp, 28 nf-gwas, 112 star-arriba-fusion-calling); 16 failed: env 9, pipeline 3, data 3, Spectio 1. No row that was green before turned red.

Round 12 greens: NF 51, SMK 11

How this is counted (as for round 11): distinct pipelines and modules green in rounds 7 to 12, a Snakemake rule target counting once for its workflow. New in round 12: Nextflow genepi/nf-gwas. Zarp (rule target green in round 11) and star-arriba-fusion-calling (green in an earlier round) were counted already, so Snakemake stays at 11 although two of the three Snakemake greens are in the whole-pipeline form.

**The pre-build (`G3-SMK-CONDA-PREBUILD`).** It ran in the head, on login1, for every conda row (`--conda-create-envs-only` is in each `head.sh`). It built the 3 environments of zarp (row 9, green) and ended without error for species-quantification (row 1), rna-seq-kallisto-sleuth (108) and dna-seq-varlociraptor (113). It failed for two reasons that are not about the environments themselves:
1. **Site: login1 cannot reach `repo.anaconda.com`.** `curl` to it returns no connection (`Network is unreachable`), while `conda.anaconda.org/conda-forge` and `/bioconda` answer 200. Every environment file that lists the `defaults` channel (WeavePop's `agat.yaml` and `samtools.yaml`, eCLIP's `peaks.yaml`, annoSnake, TBvar, RDscan, gatk-variant-calling) makes conda ask `repo.anaconda.com`, so rows 11, 35, 41, 43, 105, 109 fail at the pre-build and again, with the same error, when the jobs build them. The earlier note "conda channels are not reachable from compute nodes" (round 11, inbox #230) was only half right: the head on login1 is blocked too, for this one host.
2. **Spectio: the pre-build passes no `--cores`.** Rows 102 and 110 stop with `Workflow requires a total number of cores to be defined`, because their rules use fractions of the cores. The launch command has `--cores 8`; the pre-build command has none. This is a one-flag fix in `headscript.py` and the first Spectio finding of the round besides row 113.

**Rows that needed the new code.** Row 107: the empty schema no longer refuses the launch (round 11: refused); it fails on test data the tag does not hold. Row 28: the `nextflow inspect` fix works, nf-gwas is green on Apptainer. Rows 9, 35, 41, 43, 105: see above.

**What the round shows.**
1. **One site setting decides six rows.** Reaching `repo.anaconda.com` (or dropping `defaults` through a `.condarc` with `override_channels`) is a site or configuration question for Thomas; a Spectio-side switch that passes `--conda-frontend` or a channel override is the alternative. It is not decided here.
2. **Two Spectio fixes are small:** `--cores` in the pre-build (rows 102, 110, 113 may share the cause for the cores error, not verified) and the head's `--cores` against a pipe group that needs 10 (row 113).
3. **Pipelines.** TBvar (103) and rna-seq-pop (111) fail on their own configuration and scripts; kallisto-sleuth (108) on an unpinned conda environment.
4. **Compute-node libraries (EL10):** `libcrypt.so.1` (row 1) joins `libnsl.so.1` (round 11, row 102) as missing shared libraries on the compute nodes: env class.

**Not checked:** the UI (nothing opened); the cause of the `download_repeatmasker_annotation` and `paftools_vcf` job failures (first error lines of the head log only); rows 13 and 15 (skipped, need the resource contract).

### Round 13 plan

!!! info "2026-12-20 · lot G3-R12-FIXPLAN · plan only: every pin and CI argument was read with `gh api`; nothing was run, pulled or cloned"
    `tests/pipelines/real/r13/plan.yaml` holds 21 rows: 14 rows of round 12 that were not green (each with its round 12 class and the lot it waits for) and 7 new Snakemake rows (114 to 120). Rows 9, 28 and 112 (green in round 12) are not carried. Four rows are dropped (39, 103, 107, 108). Same schema as `r12/plan.yaml`, plus `r12_class` and `r12_note`; the driver is `r13/drive_plan.py` (`r12/drive_plan.py` with the round name changed).

| n | row | what the trees and the round 12 results show | mark in the plan |
|---|---|---|---|
| 11, 35, 41, 43, 105, 109 | RDscan, WeavePop (two rows), annoSnake, eCLIP, gatk-variant-calling | all six fail on `repo.anaconda.com` (the `defaults` channel) | `needs: G3-CONDA-DEFAULTS-CHANNEL` |
| 102, 110 | assembly-postprocessing, cyrcular-calling | the pre-build passes no `--cores` | `needs: G3-SMK-PREBUILD-CORES` |
| 113 | dna-seq-varlociraptor v6.13.1 | its pre-build **ended without error**, so the missing `--cores` of the pre-build is not its cause. The head ran `--cores 8` (`SLURM_CORES` in `headscript.py`), a pipe group needs 10, and the driver passes no `--cores` (the plan's value is information only; `[engines] extra_args` is server-wide) | `blocked: head cores below the pipe group`; no lot is queued |
| 13, 15 | mirflowz v0.10.0 | not run in round 12 | `needs: G3-SMK-SET-RESOURCES`, `blocked: resource override` |
| 1 | species-quantification v1.0.0 | `kraken2_build`: `libcrypt.so.1` missing on the EL10 compute node (as `libnsl.so.1` in round 11); no lot | `retry: env` |
| 111 | rna-seq-pop | round 12 stopped in `DifferentialGeneExpression` (v2.3.0). **v2.4.0 was published today**; the row moves to it, `.test` is the same layout (110 files, 26 MB) | `retry: fix` [to be validated] |
| 37 | mosaicatcher-pipeline v2.5.6 | already counted green (round 7), so the row adds no distinct green. Kept to find why the CI config still stops on a missing input although the launch fetches submodules (both public https URLs); the `.tests-mock` tree holds 69 files of size 0, not data | `retry: data` |
| 39 | mosaicatcher `dl_example_data` | `wget` from `sandbox.zenodo.org` exits 8 twice; the pipeline is counted already | dropped |
| 103 | TBvar v1.1.5 | `KeyError: 'L1.srt'`: the sample sheet is right; the tree has `results/BAM/{sample}.srt.bam` and no `wildcard_constraints`, so `{sample}` can match `L1.srt`; v1.1.5 is the latest release | dropped [reading of the tree, to be validated] |
| 107 | kGWASflow v1.3.0 | the answer to "test data at another tag?": the data are at `.test/` (211 files, 18 MB) but configs and sample sheets name `test/...`; no tag (v1.3.0, v1.2.4, v1.0.0) and not the default branch has a `test/` directory; the older tags hold no data | dropped |
| 108 | rna-seq-kallisto-sleuth v4.1.1 | `statsmodels` import error from an unpinned conda environment; latest release | dropped |
| 114 | MathiasEskildsen/ONT-AmpSeq v1.1.2 | `.test`: 3 FASTQ files and a small BLAST database, 9 MB; CI `--use-conda --cores 3 --all-temp`; 9 environment files, none with `defaults` | new |
| 115 | MPUSP/snakemake-bacterial-rnaseq-deseq v2.2.3 | `.test`: 8 simulated FASTQ files, 56 MB; shared MPUSP CI `--sdm conda --cores 2`; the genome comes from NCBI at run time | new |
| 116 | SarahSaadain/pastForward v2.3.0 | synthetic `.test`, 3 MB; needs Snakemake >= 9.26.1; three environments list `defaults` | new, `needs: G3-CONDA-DEFAULTS-CHANNEL` |
| 117 | simonlabcode/bam2bakR v3.0.3 | CI step `bam2bakR.yaml`: starts from 3 BAM files; `.test` 59 MB (a 47 MB genome); environments use `nodefaults` | new |
| 118 | vollgerlab/StainedGlass v0.6 | the tag's own `config/config.yaml` points at `.test/small.fasta` (147 KB); both environments list `defaults` and pin `numpy<1.20` | new, `needs: G3-CONDA-DEFAULTS-CHANNEL` |
| 119 | snakemake-workflows/read-alignment-pangenome, commit `2993d067` | no release: pinned to a commit (precedent: row 81); CI case `simple` with yeast reads (2 pairs, 2.2 MB each) and an Ensembl download of the yeast genome | new |
| 120 | aehrc/isling, commit `f3f7dafe` | no release: pinned to a commit; `test/` 557 KB; most environments list `defaults` with old pins; one submodule of unknown size | new, `needs: G3-CONDA-DEFAULTS-CHANNEL` |

**New rows, how they were found.** `gh search repos --topic snakemake-workflow`, the repositories that carry `.snakemake-workflow-catalog.yml` (`gh search code --filename`), the `snakemake-workflows` and `MPUSP` organisations, and the repositories that use `snakemake-github-action`. Each was kept only if the tag or commit has test data in the tree, a CI line with the arguments, and no download of more than a genome. Read and not kept: MPUSP/snakemake-ms-proteomics (the raw files are not in the tree), MPUSP/snakemake-ont-basecalling (basecalling), grenepipe (data fetched by a script), kircherlab/MPRAsnakeflow (its `Testing` job is commented out), nikostr/dna-seq-deepvariant-glnexus (242 MB), LiaOb21/colora (490 MB), NanoRNAMod (74 MB, conda and Apptainer), bgcflow (CI is a dry run), the `tdayris/fair_*` workflows (`.test` holds 5 files, the data are downloaded), single-cell-counts-preprocessing (a test Snakefile that wraps the workflow).

**Ceiling.** Distinct Snakemake greens are **11 today**, counted from `history.jsonl` (12 keys with a green run, two of them the same workflow, star-arriba-fusion-calling). The round 12 plan paragraph counted two pipelines that were already green (mosaicatcher, rows 37 and 39; star-arriba-fusion-calling, row 112), so its ceiling of 25 was 2 too high: it was 23. For round 13, if every row passes: the 10 pipelines of the carried rows (species-quantification, RDscan, WeavePop, annoSnake, assembly-postprocessing, eCLIP, gatk-variant-calling, cyrcular-calling, rna-seq-pop, dna-seq-varlociraptor), mirflowz, and the 7 new rows give 11 + 10 + 1 + 7 = **29**. Without the rows that wait for a lot that is not queued or not merged (mirflowz and varlociraptor) it is 27. **29 is one short of the goal of 30**: the plan needs one more row, or a round 14. Row 37 adds none. A passing run of every new row is not expected: rows 116, 118 and 120 carry old conda pins or wait for the `defaults` fix.

**For the run (`G3-R13-RUN`).** `--skip 13,15,113` until their lots or choices exist; rows with `needs:` start only when that lot is merged and installed in the corpus server (check the installed Snakemake: row 116 needs 9.26.1 or newer). The server's `nxf_syntax_parser` and conda settings are as in round 12.

**Not verified.** Nothing ran. The new rows' arguments are those of upstream CI, read from the workflows. Not read: the CI file name of rna-seq-pop v2.4.0, the size of the isling submodule, whether the genome downloads (Ensembl for 119, NCBI for 115) work from the compute nodes, and whether the old conda pins of rows 118 and 120 still solve **[to be validated]**.

### Round 13 results

!!! info "2026-12-21 · integration tip with the pre-build `--cores`, the `defaults` → conda-forge mapping, `set_resources`, the 1 GiB floor and the new Snakemake engine installed in the corpus server · `login1`, partition `htc-el10`, account `datasci` · at most 5 runs at a time"
    32 rows: the 21 of `tests/pipelines/real/r13/plan.yaml` (row 113 skipped on purpose: `blocked: head cores below the pipe group`, no lot queued) plus the 12 rows of `plan_batch0.yaml` (inbox #234: failed on Spectio causes since fixed, never re-run), 31 run. One pass through the HTTP API with `tests/pipelines/real/r13/drive_plan.py` (3 Snakemake and 2 Nextflow workers, 8 GiB default job memory, `--stop-after-h 4`; rows 13 and 15 carry `set_resources`). Five Snakemake rows (118, 119, 120, 131, 132) did not start inside the 4 hours, so a **second pass** ran them with 3 workers and `--stop-after-h 1.5` (a small deviation from the brief; the login node load was 22 to 27). Raw result lines: `tests/pipelines/real/r13/results/results.jsonl`. Nothing was pulled or run on the Mac.

| n | kind | pipeline or target | result | min | before → round 13 | class | first error line, and the conda pre-build |
|---|---|---|---|---|---|---|---|
| 1 | pipeline | snakemake-workflows/species-quantification | failed | 3 | env → env | env | `kraken2_build`: `perl: error while loading shared libraries: libcrypt.so.1` on the compute node. Pre-build ran, created 0 |
| 11 | rule | dbespiatykh/RDscan (download_genome) | failed | 144 | env → env | env | `download_genome` cancelled at the 120-minute job time limit (4th round in a row). **Pre-build created 5 environments, no error: the mapping solved `defaults`** |
| 13 | pipeline | zavolanlab/mirflowz | failed | 173 | new → env | env | `map_genome_segemehl` and `map_genome_oligomap`: SLURM `OUT_OF_MEMORY` (`set_resources` covered only `generate_segemehl_index_genome`). The `onerror` hook then died on `LOG_DIR` (round 11 symptom, `--no-hooks` was in the args). The run was reported failed while two jobs were still running |
| 15 | rule | zavolanlab/mirflowz (generate_segemehl_index_genome) | **succeeded** | 8 | new → green | | `set_resources` `{mem_mib: 65536, time_min: 360}` works. A rule target: not counted |
| 35 | rule | magwenelab/WeavePop (agat_config) | failed | 10 | env → pipeline | pipeline | `FileNotFoundError: test/results/02.Dataset/metadata.csv`. `repo.anaconda.com` is no longer asked; the pre-build still reports failed (cause not read) |
| 37 | pipeline | friendsofstrandseq/mosaicatcher-pipeline | failed | 1 | data → data | data | `MissingInputException` in `merge_blacklist_bins_for_norm`: `.tests/data_CHR17/...` not in the tree |
| 41 | pipeline | magwenelab/WeavePop | failed | 1 | env → pipeline | pipeline | `InputFunctionException` in `mapping_and_variants`: `ValueError: zip() argument 2 is longer than argument 1` (the pipeline's pandas code). Pre-build reports failed (cause not read) |
| 43 | pipeline | bheimbu/annoSnake | failed | 19 | env → pipeline | pipeline | `LibMambaUnsatisfiableError`: the environment pins `defaults`-only builds (`xz ==5.2.10 h5eee18b_1`) that conda-forge does not have. Pre-build created 4, then failed |
| 102 | pipeline | MPUSP/snakemake-assembly-postprocessing | failed | 8 | env → env | env | `paftools_vcf` job failed (round 11: `libnsl.so.1`; not re-read). **Pre-build no longer reports the `--cores` error** (created 0) |
| 105 | pipeline | niekwit/eCLIP | failed | 65 | env → env | env | pre-build created 7 environments including `peaks.yaml` (the `defaults` one), then failed on `mapping.yaml` (cause not read); `get_repeatmasker_loci` and `get_yeolab_script` failed on the same environment |
| 109 | pipeline | snakemake-workflows/dna-seq-gatk-variant-calling | failed | 63 | env → pipeline | pipeline | pre-build created 16, then failed on the `gatk/variantfiltration` wrapper environment; `get_vep_cache`: `TypeError: unsupported operand type(s) for \|: 'NoneType' and 'type'` |
| 110 | pipeline | snakemake-workflows/cyrcular-calling | failed | 5 | env → env | env | `download_repeatmasker_annotation` job failed (cause not read). **No pre-build `--cores` error** |
| 111 | pipeline | sanjaynagi/rna-seq-pop | failed | 45 | pipeline → pipeline | pipeline | `WorkflowError: At least one job did not complete` (round 12: `DifferentialGeneExpression`; rule not re-read). Pre-build created 3 |
| 114 | pipeline | MathiasEskildsen/ONT-AmpSeq | failed | 20 | new → pipeline | pipeline | `fix_tax_blast`: `ModuleNotFoundError: No module named 'numpy._core._multiarray_umath'` (unpinned environment) |
| 115 | pipeline | MPUSP/snakemake-bacterial-rnaseq-deseq | failed | 59 | new → pipeline | pipeline | `process_merge_counts`: `NotImplementedError: (str, array([...` (its own script). Pre-build created 9 |
| 116 | pipeline | SarahSaadain/pastForward | **succeeded** | 119 | new → green | | 208 tasks; three environments list `defaults`: the mapping solved them |
| 117 | pipeline | simonlabcode/bam2bakR | failed | 141 | new → env | env | `maketdf` `oom_kill`, another `maketdf` job cancelled at the time limit. Pre-build created 3 |
| 118 | pipeline | vollgerlab/StainedGlass | failed | 25 | new → env | env | `make_windows` "Killed" (OOM). Pre-build created 1. The run was reported failed while job 411409 still ran |
| 119 | pipeline | snakemake-workflows/read-alignment-pangenome | failed | 138 | new → env | env | `recalibrate_base_qualities` (2 jobs) SLURM `TIMEOUT` at 120 minutes; 19 tasks succeeded |
| 120 | pipeline | aehrc/isling | failed | 22 | new → env | env | `dedupe` `oom_kill`. Pre-build created 6 |
| 121 | pipeline | nf-core/pixelator | **succeeded** | 16 | Spectio → green | | pull job OOM fix works |
| 122 | pipeline | nf-core/airrflow | failed | 5 | Spectio → Spectio | spectio | `Unable to parse config file: .../airrflow/5.1.2/nextflow.config`; `spectio: pre-pull skipped: Expecting value: line 1 column 1 (char 0)` [cause to be validated] |
| 123 | pipeline | genomic-medicine-sweden/tomte | failed | 39 | Spectio → container | container | `Failed to pull singularity image` in `DROP_SAMPLE_ANNOT`, `java.io.IOException: Stream closed` |
| 124 | pipeline | nf-core/multiplesequencealign | failed | 302 | Spectio → container | container | `Failed to pull singularity image` (`felbecker/learnmsa:2.0.9`); Nextflow ended with "Pipeline completed with errors" but the head did not exit, the driver stopped it at 5 hours |
| 125 | pipeline | nf-core/methylong | **succeeded** | 136 | Spectio → green | | pull job OOM fix works |
| 126 | pipeline | nf-core/lsmquant | failed | 38 | Spectio → Spectio | spectio | `mksquashfs` exit status 137 pulling `quay.io/nf-core/numorph_analyze:1.0.0`; 3 `oom_kill` events in the pull job: the pull-job memory is still too small for this image |
| 127 | module | nf-core/mosdepth | **succeeded** | 2 | Spectio → green | | empty list inputs reach the module as lists |
| 128 | module | nf-core/genrich | **succeeded** | 2 | Spectio → green | | same |
| 129 | module | nf-core/stardist | **succeeded** | 1 | Spectio → green | | same |
| 130 | module | nf-core/seq2hla | **succeeded** | 3 | Spectio → green | | same |
| 131 | pipeline | MPUSP/snakemake-ms-proteomics | failed | 34 | Spectio → env | env | `fragpipe_setup`: `wget: command not found` on the compute node (the rule downloads FragPipe from github.com). Pre-build created 5. The old `--cores` failure is gone |
| 132 | pipeline | snakemake-workflows/chipseq | failed | 72 | Spectio → pipeline | pipeline | `cutadapt_se`: `TypeError: unsupported operand type(s) for \|: 'NoneType' and 'type'` (same text as row 109); 11 tasks succeeded, 6 failed |

**Result.** 8 of 32 rows succeeded: 6 Nextflow (pixelator 121, methylong 125, modules mosdepth 127, genrich 128, stardist 129, seq2hla 130), 2 Snakemake (pastForward 116 whole pipeline, mirflowz rule 15). 24 failed: env 11, pipeline 8, container 2, Spectio 2, data 1. No row that was green before turned red.

Round 13 greens: NF 57, SMK 12

How this is counted (as for round 12, whole pipelines and modules only): distinct pipelines and modules green in rounds 7 to 13. New in round 13: the six Nextflow rows above (none was green before; `history.jsonl` and the round 8 table hold them as failed) and Snakemake pastForward. Row 15 (a rule target of mirflowz) is not counted, and mirflowz was never green as a whole. NF 51 + 6 = 57, SMK 11 + 1 = 12.

**The batch 0 rows (inbox #234).** Of the 12 rows that failed on Spectio causes since fixed: **6 are green** (pixelator, methylong, the 4 modules); ms-proteomics got past its Spectio failure and fails on `wget`, **2 are still Spectio** (airrflow, lsmquant), 2 became container pulls (tomte, multiplesequencealign), and chipseq-smk now fails in the pipeline's own wrapper. The pull-job and empty-input fixes are confirmed.

**The conda pre-build and the `defaults` mapping.** `repo.anaconda.com` is no longer in the errors. The mapping solved the `defaults` environments of RDscan (11), eCLIP's `peaks.yaml` (105) and pastForward (116, green). Where it fails the cause is the environment: annoSnake (43) pins `defaults`-only builds, gatk-variant-calling (109) fails on a wrapper environment, eCLIP (105) on `mapping.yaml`; WeavePop (35, 41) still reports a failed pre-build whose cause was not read. The `--cores` error of the pre-build is gone (rows 102, 110, 131 do not show it).

**What the round shows.**
1. **Runs are reported failed while their SLURM jobs still run (Spectio, rows 13, 118).** Jobs 406839, 406846 and 411409 kept running after the run had ended `failed`; I cancelled them by hand. The head should end or cancel its jobs before the run closes.
2. **Per-job resources decide six rows.** Out of memory in mirflowz `map_genome_*` (13), `maketdf` (117), `make_windows` (118), `dedupe` (120), and the 120-minute job limit in RDscan `download_genome` (11) and `recalibrate_base_qualities` (119). `set_resources` works (row 15, green) but the plan only gave it for one rule; a round 14 plan can name each rule.
3. **Two Spectio findings in Nextflow.** airrflow: `nextflow inspect` output is not JSON, the pre-pull is skipped and the config parse fails. lsmquant: the pull job is still OOM-killed (`mksquashfs`).
4. **Pipelines.** WeavePop (35, 41), ONT-AmpSeq (114), bacterial-rnaseq-deseq (115), rna-seq-pop (111) fail on their own scripts or unpinned environments; the `NoneType | type` TypeError seen in rows 109 and 132 comes from an old Python inside a wrapper environment (not diagnosed).

**Fixes of the two Spectio findings (2026-12-21, G3-NF-PULL-ROBUST; not yet run on the cluster, rows 122 and 126 re-run in the next round).**
- airrflow (122): reproduced locally with Nextflow 26.10.4, `nextflow inspect nf-core/airrflow -r 5.1.2 -format json`: the pipeline prints `[PIPELINE] …` and `[WORKDIR] …` on stdout before the JSON document, so the whole file did not parse. `prepull.inspect_document` now takes the first JSON document that starts a line. The `Unable to parse config file` line of the run is the engine's own error and is **[to be validated]**: it may be a separate cause (it did not come from `inspect` locally).
- lsmquant (126): `MaxRSS` of the job was not available offline (cause of the OOM **[to be validated]**: node `/tmp` counted in the job's memory, or the unpacking of a large image). `prepull.pull_job` now submits the job again with double `--mem` (8G, 16G, 32G at most) when its output shows `oom_kill`, mksquashfs's exit status 137 or the state is `OUT_OF_MEMORY`; images already in the cache are skipped, so the second job pulls only the rest.
5. **Compute nodes (EL10).** `libcrypt.so.1` (row 1) and `wget` (row 131) are missing there: env class.

**Not checked:** the UI; the causes of the `paftools_vcf`, `download_repeatmasker_annotation`, WeavePop pre-build and eCLIP `mapping.yaml` failures; row 113 (skipped); the multiplesequencealign hang after "completed with errors" (the learnmsa pull failed first).

### Round 14 plan

!!! info "2026-12-21 · lot G3-R14-RESOURCE-PLAN · plan only: `sacct` on login1 read job records, no run, no pull, no job submitted"
    `tests/pipelines/real/r14/plan.yaml` holds the six rows of round 13 that failed on job memory or the 120-minute limit (11, 13, 117, 118, 119, 120), each with a `set_resources` entry (api §5.7) per rule. The driver is `r14/drive_plan.py` (`r13/drive_plan.py` with the round name changed). The six pipelines are the next whole greens if the numbers hold: SMK 12 → up to 17 (row 11 is a rule target, so five pipelines count).

**What `sacct` shows** (login1, job ids from the `slurm_logs` of the round 13 runs):

| n | rule | job ids | state, elapsed, limit | MaxRSS (step 0, or batch where no step) | `set_resources` in the plan |
|---|---|---|---|---|---|
| 11 | `download_genome` | 405217 | `TIMEOUT` 02:00:00 of 02:00:00, ReqMem 8G | 211,324K (batch) | `time_min: 240` (2 × 120) |
| 13 | `map_genome_segemehl`, `map_genome_oligomap` | 406838, 406845 | `OUT_OF_MEMORY` after 33 and 32 min, ReqMem **50M** | 34,232K and 34,256K (batch; below the 50M limit because the kill came between samples) | 64512 MiB; `time_min` 720 and 360 |
| 117 | `maketdf` | 409279, 409280, 409281 | `TIMEOUT` 02:00:22 (twice), `FAILED` after 6 min; step 0 `OUT_OF_MEMORY` in all three, ReqMem 8G | 8,657,900K; 8,658,296K; 8,668,816K | `mem_mib: 17408` (2 × 8.67 GB), `time_min: 250` |
| 118 | `make_windows` | 411409 | `CANCELLED` by the driver after 24 min, ReqMem **1M** | none | 2048 MiB (see below) |
| 119 | `recalibrate_base_qualities` | 411584, 411585 | `TIMEOUT` 02:00:06, ReqMem 1G (the rule's own `mem_mb=1024`) | 931,620K; 919,104K (step 0 `FAILED` / `OUT_OF_MEMORY`) | `mem_mib: 2048` (2 × 0.93 GB), `time_min: 240` |
| 120 | `dedupe` | 411559, 411560 | `OUT_OF_MEMORY` after 7 and 1 min, ReqMem **100M** (the rule's own `mem_mb=100`) | 88,008K; 88,028K (batch) | 2048 MiB |

**The rule used.** Memory killed by the limit is a lower bound, so the plan doubles it: `mem_mib` = 2 × MaxRSS for 117 and 119, rounded up to the next GiB (the brief's 1.5 × would give 12.4 GiB and 1.3 GiB, both under what the job was already using when it was killed). `time_min` = 2 × Elapsed for the jobs that hit the limit (240 for 11 and 119; 250 for 117), capped at 720. These two use only the job record.

**Three rows where the job record alone would give a useless number.** MaxRSS was taken below the kill point and the limit was tiny, so 1.5 × or 2 × MaxRSS would be 51 to 176 MB:
- **Rows 13 and 118: the pipeline's `mem` is in GB, the SLURM plugin reads MB.** mirflowz declares `mem=50`, `mem=10`, `mem=15`, `mem=16`, `mem=60` in its rules (`workflow/rules/map.smk`, `prepare.smk`, `pileup.smk`) and StainedGlass `mem=1` to `mem=64` in `workflow/Snakefile`. The jobs ran with ReqMem 50M, 10M and 1M (sacct above, and the `error: Detected 1 oom_kill event` line of job 406838), so every such rule will fail the same way once the one in front of it passes. The plan gives **every rule that declares `mem`**: the declared GB × 1.25 rounded up to a GiB for mirflowz (50 GB → 64512 MiB, 10 → 13312, 15 → 19456, 16 → 20480; `generate_segemehl_index_genome` stays at 65536 as in row 15, green), the declared GB × 1024, with a floor of 2048 MiB, for StainedGlass (19 rules). `time_min` for mirflowz is the declared `time` in hours (12 h capped at 720; 6 h → 360). Jobs 406839, 406846 and 411409 were cancelled by hand, so they have no MaxRSS.
- **Row 120: floor of 2048 MiB (my choice, not from a figure).** The rule declares `mem_mb=100`; the job reached 88 MB at the kill. 2 × 88 MB is 176 MB, which would very likely fail again at the same step. `index` (declared 2000) and the other isling rules were not read for this plan.

**Not verified [to be validated].**
1. **RDscan `download_genome` (row 11) is probably not a time problem.** It runs `esearch | efetch` against NCBI for one accession, with 211 MB resident after 2 hours: it has hung for 4 rounds in a row (rounds 10 to 13). Doubling the time costs a 4-hour slot and may only time out again; the row is in the plan because the brief asks for it, a better check is a one-line `curl` or `esearch` from a compute node first.
2. The mirflowz 64512 MiB are for the declared GB; the test data are small, so the real use is likely far lower. If the cluster's partition limit is lower than 63 GiB per job the run is refused at submit (row 15 ran with 64 GiB on `htc-el10`).
3. `recalibrate_base_qualities` hung to the time limit at 0.93 GB of 1 GB: the cause may be memory pressure (GC thrashing), in which case 2 GiB cures both numbers, or a real 2-hour GATK run, in which case 240 minutes is the safety net.
4. Rules of StainedGlass, isling, bam2bakR and the read-alignment pipeline that were not reached in round 13 may carry limits not seen yet; the round 14 results will show them. No job was submitted.

**For the run (`G3-R14-RUN`).** Rows with `set_resources` start only on the integration tip that has `set_resources` installed in the corpus server (it did in round 13, row 15). Workers as in round 13: 3 Snakemake, 2 Nextflow at most; the plan has no Nextflow row. The login node load was 27.8 at the time of reading (read-only `sacct`).

### Round 14 results

!!! info "2026-12-21 · `login1`, partition `htc-el10`, account `datasci` · Snakemake 9.27.2, executor plugin SLURM 2.8.0 · 3 workers, 11:14 to 15:21"
    The six rows of `tests/pipelines/real/r14/plan.yaml`, through the HTTP API with `r14/drive_plan.py` (8 GiB default job memory, `--stop-after-h 4`). All six were started. A first session of the lot ran them and ended before writing them up; this record was written from the run directories, `sacct` and `r14/results/results.jsonl`, without running any row again.

| n | pipeline or target | result | min | class | first error line | `set_resources` in `sacct` (ReqMem, limit, MaxRSS) |
|---|---|---|---|---|---|---|
| 11 | dbespiatykh/RDscan (rule) | failed | 245 | env | `download_genome`: `CANCELLED ... DUE TO TIME LIMIT` (job 417159) | took effect: limit 04:00:00 (`time_min: 240`); ReqMem 8G, MaxRSS 166 MB |
| 13 | zavolanlab/mirflowz | failed | 54 | pipeline | `merge_tables` (2 jobs): `merge_tables.R: error: "pri-mir_counts_" is not a valid option`. The run's message is the `onerror` hook's `NameError: LOG_DIR`, which hides it | took effect: `map_genome_segemehl` 63G, limit 12 h, MaxRSS 218 MB (was OOM at 50M); 57 tasks succeeded |
| 117 | simonlabcode/bam2bakR | **succeeded** | 12 | | 23 tasks | took effect: `maketdf` 17G, limit 04:10:00, MaxRSS 11.96 GB (more than the 8 GiB it had) |
| 118 | vollgerlab/StainedGlass | failed | 9 | env | `aln` (4 jobs): `Please check your -m parameter`: the shell ran `samtools sort -m 4.1 GBG` | took effect: `make_windows` 2G succeeded (was 1M); `aln` 4G. **The command broke with the override** (below) |
| 119 | snakemake-workflows/read-alignment-pangenome | **succeeded** | 18 | | 24 tasks | took effect: `recalibrate_base_qualities` 2G, limit 4 h, MaxRSS 1.41 GB, 70 s (it hung 2 h at 1G) |
| 120 | aehrc/isling | failed | 17 | env | `merge_virus_sams` (jobs 420630, 420631): `Detected 1 oom_kill event` | took effect: `dedupe` 2G succeeded. `merge_virus_sams` was not in the plan: ReqMem 100M, MaxRSS 88 MB. 72 tasks succeeded |

**Result.** 2 of 6 rows succeeded, both whole Snakemake pipelines. None of the five whole pipelines was green before.

Round 14 greens: NF 57, SMK 14

Counted as for round 13 (distinct whole pipelines and modules green in rounds 7 to 14): SMK 12 + bam2bakR + read-alignment-pangenome = 14. The plan's "up to 17" was not reached. `classify.py` prints `REGRESSION snakemake/zavolanlab/mirflowz`: the earlier green under that key is the rule target of row 15, not the pipeline.

**What the round shows.**

- **`set_resources` reaches SLURM** on all six rows. The job-memory and time-limit failures of round 13 did not return for any rule that the plan named.
- **A memory override can change the command.** The `aln` rule declares `mem=4` and its shell reads `samtools sort -m {resources.mem}G`. With `set_resources {aln: {mem_mib: 4096}}` the shell received `4.1 GB`, not `4`. Spectio sends `mem_mib` as `mem_mb`, and Snakemake 9.27.2 rebuilds `mem` from it with a unit; without the override the shell would get `4 MBG`, so the override did not cause this failure on its own ([note](../research/snakemake-mem-string-2026-12-21.md), 2026-12-22).
- **RDscan is not a time or memory problem.** A `esearch | efetch` of the same accession from a compute node (one `srun`, 2026-12-21 evening) returned the sequence in under 40 s, after NCBI answered `502` to the first tries. The rule hung 4 h. Why is **[to be validated]**; the check used another of the cached conda environments than the job did.

**orphan-check.** First Snakemake row to end `failed`: row 118. Within a minute, `squeue -u $USER -o '%i %Z'` showed no job under its engine directory (also none for rows 13 and 120). Job working directories seen: `launch` (118, 120), `launch/test` (13), `launch/.test` (11), relative to the run: each is the engine directory. Every failed job had already ended on its own, so no `scancel` of a live job was observed.

## Snakemake engine upgrade (2026-12-21, G3-SMK-ENGINE-UPGRADE)

**Result in one line.** The corpus server now runs Snakemake 9.27.2 and five Snakemake pipelines are green on it; the three family-L pipelines were not an engine-age problem and still fail, for a pipeline-name clash that no 9.x after 9.16.1 avoids.

**Versions** (login1, `/scratch/tweber/spectio-checks`; no run of Thomas's was touched, one SLURM job of his ran throughout):

| | before | after |
|---|---|---|
| default engine (`snakemake.sh` of the corpus server) | Snakemake 9.27.1 in the conda environment `engines` (Python 3.14) | **9.27.2** in a new venv `smk-new` (Python 3.14, the same interpreter); the old wrapper is kept as `snakemake.sh.engine-9.27.1` for rollback |
| `snakemake-executor-plugin-slurm` | 2.8.0 | 2.8.0 (`-jobstep` 0.6.1 → 0.6.2) |
| `snakemake-interface-logger-plugins` | 2.1.0 | 2.1.0 (the Spectio logger comes in through `PYTHONPATH`, as before) |
| second engine, for family L | none | `smk-9.16.1` (9.16.1 plus the same SLURM plugin); not the default |

9.27.2 is the newest 9.x on PyPI today. **Family M packages**: installed in `smk-new` (and `smk-9.16.1`), import-checked: `natsort`, `pyxdg` (`xdg`), `metasnek`, `attrmap`, and, without their dependencies, `hybracter` 0.14.1, `hecatomb` 1.3.4, `acanthophis` 1.1.0. **Not installable from PyPI**: `seq2science` and `MeSS` (conda-only); those two rows stay open. The five M pipelines were not run: each also needs its own config and test data.

**What was wrong with the plan of the lot.** `Resources.from_mapping` exists in 9.27.1 and in 9.27.2 (`snakemake/resources.py:1099`). The failure is in the pipelines: `workflow/scripts/general_functions.smk` runs `from scripts.resources import Resources`, and Snakemake executes rule files in its own `workflow` module namespace, so the pipeline's class replaces the engine's, and the next `rule` call fails with `type object 'Resources' has no attribute 'from_mapping'`. Measured with `snakemake --list-rules` on rna-seq-salmon-deseq2: parses on 9.0.1, 9.8.0, 9.14.0, 9.16.0, 9.16.1; fails on 9.16.3, 9.17.0, 9.19.0, 9.20.0, 9.27.2 (9.16.2 not tried). So the engine needed is *older*, not newer. Newer is needed elsewhere (pastForward, row 116: Snakemake >= 9.26.1). Proposed, not built: several installed versions per compute ([inbox #236](../reviews/inbox.md), lot G3-SMK-ENGINE-VERSIONS).

**Reruns** (19 runs in five waves, never more than 5 at once; no image pulls; conda environments were reused from the cache):

| pipeline | engine | result | run |
|---|---|---|---|
| star-arriba-fusion-calling v1.0.2 | 9.27.2 | **succeeded**, 1303 s, 10 tasks | `run_01MAAV2GSH14JY5KDZYFEJ529Q` |
| rna-seq-star-deseq2 v3.1.2 | 9.27.2 | **succeeded**, 923 s (first launch red: my plan row had no `--configfile`) | `run_01MAAWTW2BBD1CF5Q1898TW9B9` |
| zarp v1.0.0 | 9.27.2 | **succeeded**, 1107 s (first launch refused: a plan row of mine passed `../../workflow/Snakefile`) | `run_01MAAWQ6W6EKSSH5MWB44AMWTD` |
| snakemake-simple-mapping v1.8.3 | 9.27.2 | **succeeded**, 1286 s | `run_01MAAWS1FEJCXP0EK76FF4B5ZC` |
| snakemake-crispr-guides v1.7.2 | 9.27.2 | **succeeded**, 1345 s on the third launch | `run_01MAAYEV76JN3ZN9CQZFGKEHD9` |
| methyl-seq v0.6.0 | 9.27.2 | failed in 61 s, `Resources` clash | `run_01MAAYE7P938VK9QJQGB5V76P3` |
| rna-seq-salmon-deseq2 v0.9.0 | 9.27.2 | failed in 61 s, `Resources` clash | `run_01MAAYG29BJXWEED5C3PFZABYA` |
| rna-seq-star-tetranscripts v0.9.0 | 9.27.2 | failed in 61 s, `Resources` clash | `run_01MAAYH59KNXSWSJYVPADRBZZV` |
| methyl-seq | 9.16.1 | past the clash; failed after 4303 s on the `defaults` conda channel (`repo.anaconda.com` unreachable) | `run_01MAB0VSJZJ42D1E68WP0WRTPW` |
| rna-seq-salmon-deseq2 | 9.16.1 | past the clash; failed on `defaults` after 1064 s | `run_01MAB0WD3ZW64A5536TT07ZKTC` |
| rna-seq-star-tetranscripts | 9.16.1 | past the clash; failed on `defaults` after 221 s | `run_01MAB0XM633583XQWVG3CEY57Z` |

Only five greens were rerun, not six: the history names five whole-pipeline Snakemake greens (star-arriba, star-deseq2, zarp, simple-mapping, crispr-guides); a sixth was not identifiable from `history.jsonl` and the page **[to be validated]**.

**Regressions.** Two reds on 9.27.2 were caused by the lot, not by Snakemake: (1) my first wrapper put the venv's `bin` before the conda environment's, so `python` in a rule's `script:` or wrapper resolved to the venv (`No module named 'BCBio'`, crispr-guides and simple-mapping); same class as issue 11. The `bin` directory now goes last, as the old wrapper had it. (2) crispr-guides failed once with `ProtectedOutputException` in a jobstep and went green on the next launch without a change; I could not tell whether 9.27.2 or chance caused it **[to be validated]**. No green turned red because of the engine, so no rollback; the 9.27.1 wrapper remains.

**What now blocks family L**: the `defaults` conda channel (`G3-CONDA-DEFAULTS-CHANNEL`). With it, the three need the 9.16.x engine until the clash is solved per launch.

**Not checked.** The 9.16.1 engine was never used for a green run; its SLURM plugin and logger plugin were only seen up to the environment build. Disk: nothing on the Mac; on login1 the two venvs are 321 MB and 26 MB, the probe venvs were deleted.

### Round 15 results

!!! info "2026-12-22 · `login1`, partition `htc-el10`, account `datasci` · server at commit `7b9f9c80` · Snakemake 9.27.2, and 9.16.1 on Python 3.13 where the row says so · rows from `r15/plan.yaml`, driver `r15/drive_plan.py`"
    Updated as rows ended. The Python of `smk-9.16.1` was 3.14, so a second venv on 3.13 was built beside the first one and registered as `engine_versions.snakemake_cmds` of the datasci conda compute.

**Spectio regression found in the first hour.** On Snakemake 9.16.1 the retry expression that Spectio writes into `--set-resources` is not evaluated. `runtime` stops the head with `Cannot parse runtime value into minutes … __import__('spectio_retry').runtime(…)` (rows 11, 17, 29, 42, 118, 132, 211, 212, 213), and in row 21 the text reaches `sbatch` (`syntax error near unexpected token '('`). The 9.16.1 rows were launched again with retry off (`[engines] extra_args` `--retries 0`); the rows below show both launches.

| n | pipeline | engine | result | min | run | note |
|---|---|---|---|---|---|---|
| 132 | chipseq 1345df8a | 9.16.1 | failed | 1 | `run_01MAENHNCWXNMNPS2WWCTVV6P5` | `spectio`: retry expression not evaluated |
| 17 | unsupervised_analysis v4.0.1 | 9.16.1 | failed | 1 | `run_01MAENKFZST31HF9J2HB974SZ7` | `spectio`: retry expression not evaluated |
| 29 | smallRNA-seq v0.7.0 | 9.16.1 | failed | 3 | `run_01MAENKMW4YP8E3S5ZKJCV2QPP` | `spectio`: retry expression not evaluated |
| 118 | StainedGlass v0.6 | 9.16.1 | failed | 1 | `run_01MAENTPFM9VDCPS615T61W6WC` | `spectio`: retry expression not evaluated |
| 11 | methyl-seq v0.6.0 | 9.16.1 | failed | 5 | `run_01MAENMK1YPNT2S8P2S2JGAGJ6` | `spectio`: retry expression not evaluated |
| 21 | rna-seq-salmon-deseq2 v0.9.0 | 9.16.1 | failed | 10 | `run_01MAENPDJ9YY3SKNQ0BT20V6KG` | `spectio`: the expression reaches `sbatch` (syntax error) |
| 201 | snakemake-workflow-template v1.3.0 | 9.27.2 | **succeeded** | 18 | `run_01MAENYW688CBHR3E9625D1KFX` | new green |
| 42 | rna-seq-star-tetranscripts v0.9.0 | 9.16.1 | failed | 26 | `run_01MAENSM8VPV2F7KXQ0CZ7R261` | `spectio`: retry expression not evaluated |
| 202 | snakemake_savont v2.1.1 | 9.27.2 | **succeeded** | 35 | `run_01MAEP8MYR0JT5KG6MKTR8RF3Z` | new green; eight jobs retried (below) |
| 205 | snakemake-workflow-univec-removal v1.0.0 | 9.16.1 | failed | 1 | `run_01MAER8S9FKS35RMQWK73744W0` | `pipeline`: `MissingInputException` in rule `bwa_mem` |
| 120 | isling f3f7dafe | 9.27.2 | **succeeded** | 49 | `run_01MAENXKZQ87QF3ZMM57X8S3ZC` | new green; `set_resources` under 2048 MiB |
| 203 | snakemake_usearch v1.2.1 | 9.27.2 | **succeeded** | 31 | `run_01MAEQ0BYH3NXM1NMN6N3RVAZJ` | new green |
| 208 | fair_genome_indexer 3.10.0 | 9.27.2 | failed | 1 | `run_01MAERSV3B434WBBGY0ZW6HGR4` | `engine`: `snakemake.io` has no `Wildcards` on 9.27.2 |
| 204 | nanopore_16Samp v2.0.7 | 9.27.2 | **succeeded** | 28 | `run_01MAEQ98MERK3VA8XG4W2H5XGF` | new green |
| 209 | module_geo_boundaries v1.0.2 | 9.27.2 | **succeeded** | 11 | `run_01MAERW5K3B44DC4WD5QX5XK30` | new green |
| 207 | amplicon_sequencing_simulator v1.1.0 | 9.27.2 | **succeeded** | 21 | `run_01MAERQZND1K1S7DNNH7HVBVXJ` | new green |
| 211 | rna-seq-conservative-fold-change-without-replicates v1.5.1 | 9.16.1 | failed | 11 | `run_01MAESG7WQC7HFE4WTJE8P0G6Q` | `spectio`: retry expression not evaluated |
| 206 | snakemake-rnaseq-de v1.0.0 | 9.27.2 | failed | 32 | `run_01MAERAFJJG80122GHXSYCAWGQ` | `env`: `SafetyError` and post-link error in the shared conda package cache |
| 213 | create-ecdna-testing-data v1.0.0 | 9.16.1 | failed | 10 | `run_01MAET4A5GPMDER0RMYCC389HE` | `spectio`: retry expression not evaluated |
| 210 | pooledpremiumpcrpipeline2 v4.0.2 | 9.27.2 | **succeeded** | 36 | `run_01MAERXS0NSJWZ4R2HEH2YS3WM` | new green; one job retried (below) |
| 212 | PROseq_etal v1.0.0 | 9.16.1 | failed | 18 | `run_01MAESZ0BW0H40NG5P5E4YV799` | `spectio`: retry expression not evaluated |
| 11 | methyl-seq v0.6.0 | 9.16.1 | failed | 5 | `run_01MAEXDNY3QG35DPV68YCKWCXJ` | `env`: `wget: command not found` in the download rules |
| 21 | rna-seq-salmon-deseq2 v0.9.0 | 9.16.1 | failed | 6 | `run_01MAEXDTTBPEZET4D34ANSK448` | `env`: fastqc's `perl` does not find `libcrypt.so.1` on the EL10 node |
| 42 | rna-seq-star-tetranscripts v0.9.0 | 9.16.1 | failed | 6 | `run_01MAEXQB7NASHSS0PWZXF6EK19` | `env`: the same `libcrypt.so.1` failure as row 21 |
| 205 | snakemake-workflow-univec-removal v1.0.0 | 9.16.1 | failed | 1 | `run_01MAEY27B8YHCW29YVY27R5W8K` | `pipeline`: the same on 9.16.1 |
| 17 | unsupervised_analysis v4.0.1 | 9.16.1 | **succeeded** | 14 | `run_01MAEXAM9095AC18AMYTS24JJE` | new green |
| 118 | StainedGlass v0.6 | 9.16.1 | **succeeded** | 5 | `run_01MAEXSY60SZHSMEEKEH6SNS95` | new green; round 14's `set_resources` |
| 212 | PROseq_etal v1.0.0 | 9.16.1 | failed | 11 | `run_01MAEY461ZEWKWB5CNC4RRWD4R` | `pipeline` [to be validated]: `TypeError … not Namedlist` in `align.smk` |
| 211 | rna-seq-conservative-fold-change-without-replicates v1.5.1 | 9.16.1 | **succeeded** | 17 | `run_01MAEY45YSNMXPJ4TJZYBQS33M` | new green |
| 132 | chipseq 1345df8a | 9.16.1 | failed | 32 | `run_01MAEXA0SCZD2DTWVV12VCCMKW` | `env` [to be validated]: `No module named __future__` in the `bwa_mem` wrapper |
| 213 | create-ecdna-testing-data v1.0.0 | 9.16.1 | **succeeded** | 25 | `run_01MAEYRVWDNSZB4JFZCX0WP0NY` | new green |
| 208 | fair_genome_indexer 3.10.0 | 9.16.1 | **succeeded** | 42 | `run_01MAEY3XJFZ9Z9T9ACCCVNV82V` | new green, on 9.16.1 |
| 29 | smallRNA-seq v0.7.0 | 9.16.1 | cut at 2 h | 122 | `run_01MAEXBVB7EHRPSF2JWX0EXVQX` | `te_small` still running at the driver's 2 h limit; cause not known [to be validated] |
| 113 | dna-seq-varlociraptor v6.13.1 | 9.27.2 | failed | 1 | `run_01MAF4NEQT14Z6QQJAJVFSJJEF` | `spectio`: `--cores` in `extra_args` drops `--jobs`, Snakemake refuses to start |
| 113 | dna-seq-varlociraptor v6.13.1 | 9.27.2 | failed | 48 | `run_01MAF4TGYNEK8EWBM6BY5WBKJS` | `env`: fastqc, the same `libcrypt.so.1` failure as row 21; `ganon` databases built |
| 122 | airrflow 5.1.2 | Nextflow 26.10.4 | failed | 6 | `run_01MAENFTVPQ905SBK5VFSPQ99T` | `engine` [to be validated]: Nextflow 26.10.4 cannot parse the pipeline's `nextflow.config` (`Cannot compare groovy.util.ConfigObject … and java.lang.Integer`) |
| 126 | lsmquant 1.0.3 | Nextflow 26.10.4 | failed | 132 | `run_01MAENGEAQQYXC3TPRM7DGXKRF` | `env`: `NUMORPH_3DUNET` calls `nvidia-smi`, the node has no GPU |

Row 113 ran with `[engines] extra_args` `--cores 16` (first launch) and `--jobs 20 --cores 16` (second). Row 208's second launch added `engine_version: 9.16.1`. The settings were removed from the server after the round.

**Retry check** (jobs that were retried; first and second request from `sacct`):

| row | rule, jobs | first | second | outcome |
|---|---|---|---|---|
| 202 | `trim`, 3 | 192 MB, 30 min, out of memory | 384 MB, 1 h | completed |
| 202 | `read_counts`, 1 | 150 MB, 10 min, out of memory | 300 MB, 20 min | completed |
| 202 | `savont_export`, 1 | 180 MB, 30 min, out of memory | 360 MB, 1 h | completed |
| 202 | `usearch_abund`, 3 | 257 MB, 30 min, failed | 515 MB, 1 h | completed |
| 210 | `medaka_consensus_from_subreads`, 1 | 8 GB, out of memory at 8.3 GB | 17 GB | completed |
| 113 | `fastqc`, 4 | 1 GB, 2 h, failed | 1 GB, 2 h | failed again (`libcrypt.so.1`) |
| 21 (first launch) | 4 jobs | expression reached `sbatch` | not accepted either | failed |

Row 202 went green because of the retry: eight of its jobs failed the first time. Its `head.out` holds no `spectio: … retried with` line, unlike row 210's.

**What the round shows.** Thirteen whole Snakemake pipelines went green that had not been before; no Nextflow one (rows 122, 126). Retry with more works on 9.27.2 and breaks every launch on 9.16.1 (inbox #249). One environment cause, fastqc's `perl` without `libcrypt.so.1` on the EL10 nodes, holds back rows 21, 42 and 113.

Round 15 greens: NF 57, SMK 27

### Round 16 results

!!! info "2026-12-22 and 2026-12-23 · `login1`, partition `htc-el10`, account `datasci` · server at commit `bcb615a8`, so the retry fix of #249 and #250 is live · Snakemake 9.27.2, and 9.16.1 on Python 3.13 where the row says so · rows from `r16/plan.yaml`, driver `r16/drive_plan.py`"
    Only Snakemake pipelines that were not green yet. The first pass ran with Snakemake's default of 1 GB per job; the second and third passes used `default_mem_mib` 8192, as earlier rounds did. A row with two lines was launched twice.

**Two fixes on the server side, not in the repository.** The EL10 nodes have no `libcrypt.so.1`, which the `perl` of `fastqc` needs, and no `wget`. A copy of the login node's library and a `wget` from conda-forge are now put on `LD_LIBRARY_PATH` and `PATH` by both Snakemake wrappers of the corpus server. Row 214 (`fastqc`) and row 21 then got past the failure of round 15.

| n | pipeline | engine | result | min | run | note |
|---|---|---|---|---|---|---|
| 21 | rna-seq-salmon-deseq2 v0.9.0 | 9.16.1 | failed | 129 | `run_01MAFBHRH99A673E0MCRJRWE7R` | `pipeline`: `salmon_index` out of memory at its own `mem_mb=2048` |
| 21 | rna-seq-salmon-deseq2 v0.9.0 | 9.16.1 | **succeeded** | 18 | `run_01MAFS1X1X74S7069H6DQHF9YW` | new green; `set_resources` `salmon_index` 32000 MiB |
| 214 | fair_fastqc_multiqc 2.5.1 | 9.27.2 | **succeeded** | 36 | `run_01MAFBJBZMTP0KC7CS7GTEARMQ` | new green |
| 215 | fair_rnaseq_salmon_quant 1.3.1 | 9.27.2 | failed | 1 | `run_01MAFJY3KFFVF99TV957376PFW` | `engine`: `snakemake.io` has no `Wildcards` on 9.27.2 |
| 215 | fair_rnaseq_salmon_quant 1.3.1 | 9.16.1 | failed | 1 | `run_01MAFRYGJ9VQJB91R54EJWBVM1` | `pipeline` [to be validated]: `SyntaxError` in the included `fair_genome_indexer` 3.9.2 rules |
| 216 | fair_bowtie2_mapping 4.4.1 | 9.27.2 | failed | 1 | `run_01MAFK0DEWYR9R3KY40B2Q6AKT` | `engine`: `snakemake.io` has no `Wildcards` on 9.27.2 |
| 216 | fair_bowtie2_mapping 4.4.1 | 9.16.1 | failed | 45 | `run_01MAFRZ43BJ76JGV21BJER6JFY` | `env` [to be validated]: `sambamba sort` floating point exception on the node |
| 217 | fair_star_mapping 1.3.3 | 9.27.2 | failed | 2 | `run_01MAFK2QA58BE9HVPW5H9M54PT` | `pipeline`: `ruleorder` names a rule that does not exist |
| 218 | fair_gatk_mutect2 1.5.4 | 9.27.2 | failed | 1 | `run_01MAFK6WA14CB0QMX3XGZ0DN82` | `engine`: `snakemake.io` has no `Wildcards` on 9.27.2 |
| 218 | fair_gatk_mutect2 1.5.4 | 9.16.1 | failed | 1 | `run_01MAFS06TKB24BATNGFS7FS4CE` | `pipeline` [to be validated]: `SyntaxError` in the included `fair_genome_indexer` 3.8.1 rules |
| 219 | fair_macs2_calling 3.2.2 | 9.27.2 | failed | 1 | `run_01MAFK8MCYJ3FVQCCYBD219C0T` | `engine`: `snakemake.io` has no `Wildcards` on 9.27.2 |
| 219 | fair_macs2_calling 3.2.2 | 9.16.1 | failed | 51 | `run_01MAFS0B5ENG806N6GWMK38F27` | `env` [to be validated]: `sambamba sort` floating point exception on the node |
| 220 | MeeW-Preprocessing 7fc1c038 | 9.27.2 | failed | 10 | `run_01MAFBKK1TNK7MNPWG8A4DTCSG` | `env`: `fastp` out of memory at the 1 GB default |
| 220 | MeeW-Preprocessing 7fc1c038 | 9.27.2 | **succeeded** | 6 | `run_01MAFT40E496QP4DCTH49KRNX7` | new green at 8192 MiB default |
| 221 | MeeW-Assembly bc541feb | 9.27.2 | **succeeded** | 13 | `run_01MAFBNDMQ5FGNZE6Q4EGMPTQT` | new green |
| 222 | snakemake_project_template d3cc5962 | 9.27.2 | failed | 1 | `run_01MAFBNJH0XP5YBP4CMVY080Z5` | `pipeline`: the test config has no `db_path` |
| 223 | snakemake_usearch_primertrim_and_subset v1.2.0 | 9.27.2 | cancelled | 212 | `run_01MAFBQWBK45JPPHK263NSXZ72` | `pipeline` [to be validated]: `subsample_reads` used no CPU for 2 h, again and again; cancelled |
| 224 | smkwf-STRAf-typing v1.0.0 | 9.27.2 | **succeeded** | 27 | `run_01MAFC71KX5PH7QE5HB0JQBB29` | new green |
| 225 | wf-riboseq-align e2f9f68a | 9.27.2 | **succeeded** | 30 | `run_01MAFCDR6VQ8RHTWYDEPBYRCMG` | new green |
| 226 | wf-miRNA-EV v0.1.0 | 9.27.2 | **succeeded** | 50 | `run_01MAFDNM3QMV8X6ZET1ZS64SXQ` | new green |
| 227 | callbench v1.0.2 | 9.27.2 | **succeeded** | 31 | `run_01MAFDSN77K3BSZKDSE1PQ1GH9` | new green |
| 228 | qualigo 91379716 | 9.27.2 | failed | 25 | `run_01MAFE5X3VFA8QGK04440ADM8Q` | `env`: `multiqc` plot export needs a Chrome browser |
| 229 | tagmap bf1522dd | 9.27.2 | failed | 28 | `run_01MAFFJDJRBC4YAB9KKQAC55RV` | `env`: out of memory in `bwamap` / `sanger_map` at the 1 GB default |
| 229 | tagmap bf1522dd | 9.27.2 | **succeeded** | 15 | `run_01MAFTG331FDDCKPQNTP9ZG3MN` | new green at 8192 MiB default |
| 230 | Snakemake-CutNRun v0.0.1 | 9.27.2 | **succeeded** | 21 | `run_01MAFFKP5131CWH26WJW5V5X9C` | new green |
| 231 | rna-seq-star-deseq2 v1.2.1 | 9.16.1 | failed | 1 | `run_01MAFGGQCXT3RQGW127094K036` | `pipeline`: uses the remote providers that Snakemake 8 removed |
| 232 | rna-seq-std v2.0.1 | 9.27.2 | failed | 14 | `run_01MAFGK18WZSFKKKC1NE65JCSE` | `env`: `fastp_pe` out of memory at the 1 GB default |
| 232 | rna-seq-std v2.0.1 | 9.27.2 | **succeeded** | 8 | `run_01MAFVBG60CV4G80DEWR7XQ78K` | succeeded, **not counted**: the CI target `upstream` is only part of the pipeline |
| 233 | fastq2EZbakR v1.1.1 | 9.16.1 | failed | 154 | `run_01MAFGTNN2P7H69TA49QNDTJWF` | `env`: `STAR` index and `fastp` killed (137) at the 1 GB default |
| 233 | fastq2EZbakR v1.1.1 | 9.16.1 | **succeeded** | 15 | `run_01MAFTPDP1KFTWEF0B9STXATA4` | new green; 8192 MiB default, `set_resources` `index` 48000 MiB |
| 234 | crispr-screens v1.4.0 | 9.27.2 | failed | 135 | `run_01MAFH5Q9H6V3FA71BBA7THSNR` | `env`: `crisprcleanr` out of memory, then time limit, after retry |
| 234 | crispr-screens v1.4.0 | 9.27.2 | **succeeded** | 16 | `run_01MAFTQ178XT2RHAJGNDAVS1T1` | new green; `set_resources` `crisprcleanr` 8192 MiB, 180 min |
| 235 | snakemake-rnaseq v1.4.0 | 9.27.2 | failed | 1 | `run_01MAFHDTGMNBSFBPWPFV4SXBS1` | `pipeline`: `MissingInputException` in `run_kallisto` |
| 236 | snakemake-ecell-workflow v0.1.0 | 9.27.2 | failed | 18 | `run_01MAFHFGZ56HZRTA5MFQ1TMX7F` | `env` [to be validated]: a `pip` line names a path relative to the conda prefix, which is shared here |
| 237 | CDR-Finder v1.0.5 | 9.27.2 | failed | 1 | `run_01MAFJGEFBVEEWN3HZ51JH9RR8` | `env`: the clone needs `git-lfs`, which the server host does not have |
| 238 | genome_browser_workflow ee4a7ee5 | 9.27.2 | failed | 12 | `run_01MAFJHGYJ11HF8R8WP0Z8BXZF` | `env`: `gff3ToGenePred` not found; the rule names only a container |
| 238 | genome_browser_workflow ee4a7ee5 | 9.27.2 | failed | 20 | `run_01MAFVJBCD0PSVQ1V292Q5M274` | `engine` [to be validated]: in the container a script cannot import `snakemake` from `snakemake.script`; apptainer profile |
| 42 | rna-seq-star-tetranscripts v0.9.0 | 9.16.1 | failed | 11 | `run_01MAFK96VZRJ9GQV3YZ1792T6W` | `env`: `STAR` index killed at the 1 GB default |
| 42 | rna-seq-star-tetranscripts v0.9.0 | 9.16.1 | failed | 13 | `run_01MAFVYT0JXEGKXENBRXZC3D79` | `pipeline` [to be validated]: `star_index` declares a `Log.out` that `STAR` does not write there |
| 11 | methyl-seq v0.6.0 | 9.16.1 | failed | 7 | `run_01MAFKAYAJMKYNPHY95BW8CFE8` | `env`: the added `wget` could not read the CA certificates (fixed in its wrapper afterwards) |
| 11 | methyl-seq v0.6.0 | 9.16.1 | **succeeded** | 33 | `run_01MAFVV8Y72KGTYA4TAV20ZPZK` | new green, with the added `wget` |
| 29 | smallRNA-seq v0.7.0 | 9.16.1 | failed | 103 | `run_01MAFKQN9PJH7DYXZZ8FTYXGAM` | `pipeline` [to be validated]: `te_small` cannot open `KO_1.genome.bam` |
| 113 | dna-seq-varlociraptor v6.13.1 | 9.27.2 | timeout | 122 | `run_01MAFZFZJE55KVDMEXJ0BZ770V` | `env` [to be validated]: cut at 2 h in `recalibrate_base_qualities` and cancelled; past `fastqc` now; `--cores 16`, `--jobs` kept |

**Retry check.** The retry with more now starts on 9.16.1 too (no parse error in any 9.16.1 row). Row 220's `fastp` went from 1 GB to 2 GB and still failed; row 234's `crisprcleanr` went from 1 GB and 30 min to 2 GB and 60 min, then hit the time limit. Row 223's stuck job was not given more time.

**What the round shows.** Most first-pass failures of pipelines that ask for no memory are the 1 GB default. Causes that remain: the `Wildcards` import on 9.27.2 (rows 215, 216, 218, 219), `sambamba` crashing on the nodes (216, 219), and tools that the host does not have (`git-lfs` in row 237, Chrome in row 228).

Thirteen whole pipelines went green that had not been before (rows 11, 21, 214, 220, 221, 224 to 227, 229, 230, 233, 234), so Snakemake goes from 27 to 40 of the 50 aimed at. No Nextflow row was run.

Round 16 greens: NF 57, SMK 40

!!! warning "Correction, 2026-12-23: whole pipelines are NF 34, SMK 35"
    The cumulative lines of rounds 8 to 16 mix in partial runs. The target counts whole pipelines only (Thomas, 2026-12-20, inbox #234).

    - **Nextflow 57** holds 23 single modules (anarcii, chopper, comet, cramino, cutadapt, doubletdetection, fastqc, genrich, megahit, mlst, mosdepth, nanoplot, optitype, pdb2pqr, phantompeakqualtools, seq2hla, stardist, thermorawfileparser, tmalign, trimgalore, untar, vcftools, viralconsensus): **34 whole pipelines**.
    - **Snakemake 40** holds 5 workflows green on one rule only (calculate-codon-usage, dna-seq-short-read-circle-map, snakemake-bacterial-riboseq, smallRNA-seq, RiboSnake): **35 whole pipelines**.
    - To the target of 50 each: 16 Nextflow and 15 Snakemake are missing. From round 17 on, the `greens` line counts whole pipelines only, starting from these figures.

### Round 17 results

!!! info "2026-12-23 · `login1`, partition `htc-el10`, account `datasci` · server at commit `bcb615a8` · Snakemake 9.27.2, and 9.16.1 where the row says so · rows from `r17/plan.yaml`, driver `r17/drive_plan.py`"
    Snakemake pipelines only, 28 new rows: the 25 of `r17/candidates.yaml`, and three workflows that were green on one rule only. `default_mem_mib` was 8192 from the first pass. A pipeline with two lines was launched twice. No package and no configuration of the server changed.

| n | pipeline | engine | result | min | run | note |
|---|---|---|---|---|---|---|
| 239 | smkwf-oligo-screening fe41f149 | 9.27.2 | **succeeded** | 16 | `run_01MAH5YEYSSW4AM6MDJSZW7SXG` | new green |
| 240 | ARMOR v1.5.12 | 9.27.2 | **succeeded** | 164 | `run_01MAH5Z2DMYZB6GYB706ZQ0WS2` | new green |
| 241 | clinvar-snakemake-pipeline ab9bad6a | 9.27.2 | **succeeded** | 38 | `run_01MAH609FRRSD7H76GESWG0FN0` | new green |
| 242 | nextstrain-prot-titers-tree 1.9.0 | 9.27.2 | **succeeded** | 15 | `run_01MAH6242PK9VA27GSRJ555ZNS` | new green |
| 243 | ybyra v0.7.0 | 9.27.2 | **succeeded** | 20 | `run_01MAH628YXBAY8AK6PSMTBP2AV` | new green |
| 244 | bwa-gatk-fasttree-smkwf bcb839f1 | 9.27.2 | failed | 52 | `run_01MAH6VNC9PB2VBH3C1SSR0M2K` | `env`: `genomicsdbimport` out of memory at its own `mem_mb=200` |
| 244 | bwa-gatk-fasttree-smkwf bcb839f1 | 9.27.2 | failed | 111 | `run_01MAHP2AZNF6X9WA4ECYF06CZE` | `env`: failed again: my override named the rule `genomicsdbimport`, it is `genomics_db_import` |
| 244 | bwa-gatk-fasttree-smkwf bcb839f1 | 9.27.2 | cut at 3 h | 182 | `run_01MAHWF33F1DNNPTH2YEGMG6W0` | `env`: [to be validated] cut at the driver's 3 h limit, 36 of 50 steps done; a `genotype_gvcfs` job hit its 2 h SLURM limit |
| 245 | GTFforge v0.1.0 | 9.27.2 | failed | 0 | `run_01MAH6Y3MGD5QGXQ2XK9XYZBKA` | `spectio`: launch refused: `params.versions` is required. The workflow gets it from a `configfile:` of its Snakefile, which the check does not read |
| 245 | GTFforge v0.1.0 | 9.27.2 | failed | 6 | `run_01MAHP2YGCAKPJQ6Y40ZCHRJS7` | `pipeline`: [to be validated] with `versions` passed as `params`: `TypeError` in `samples.smk` (an empty cell of the sample sheet read as a number) |
| 246 | TEchimera-pipe v0.1.0 | 9.27.2 | **succeeded** | 47 | `run_01MAH6Z606C8F9BQECSJ9W8KCH` | new green |
| 247 | aedes-variant-calling v0.1.3 | 9.27.2 | failed | 1 | `run_01MAH76TJRF4XPCXQ3QNAP8XTG` | `pipeline`: `MissingInputException`: the BWA index of the test reference is not in the repository |
| 248 | Snakemake-HumAS-HMMER cdb12773 | 9.27.2 | failed | 84 | `run_01MAH794C71N3ATH5NF8D8MAHJ` | `env`: the rules ask `mem_mb=4`; the group job was killed |
| 248 | Snakemake-HumAS-HMMER cdb12773 | 9.27.2 | **succeeded** | 18 | `run_01MAHPS7V5HZ8ANGZQ6R8CVVFP` | new green; `set_resources` 8192 MiB on the two rules; the second launch had 4 steps left to run |
| 249 | pod5_by_pore 1c5f7ef9 | 9.27.2 | failed | 4 | `run_01MAH86K2MEGZZDR7910E1R805` | `env`: a `pip` dependency conflict in `envs/pod5.yaml` |
| 250 | hhsuite_workflow 0.1.6 | 9.16.1 | failed | 1 | `run_01MAH8F0Q2HA1TEMGF5Z3QTFQY` | `pipeline`: `Workflow` has no `config_args` on 9.16.1 |
| 250 | hhsuite_workflow 0.1.6 | 9.27.2 | failed | 5 | `run_01MAHPEWH4E5PGC4HEMV13JZ7E` | `pipeline`: the same on 9.27.2 |
| 251 | THE_Aligner v1.0.0 | 9.16.1 | **succeeded** | 21 | `run_01MAH8GPY2QM4AEXSC1XK6KN7A` | new green |
| 252 | NRsim c0e454c6 | 9.16.1 | **succeeded** | 34 | `run_01MAH9PJPQ9MEEVD9515ZV95NX` | new green |
| 253 | DENV_simulations ad21c9d4 | 9.27.2 | **succeeded** | 7 | `run_01MAH9Q4J4E4Q9VNGERWGH70GH` | new green |
| 254 | snake-mk e332aec5 | 9.27.2 | failed | 16 | `run_01MAH9W5RAAYQ9EKRWM7Y7BK42` | `pipeline`: `degenotate`: no CDS exon in the test annotation |
| 255 | Snakemake-srf 718567d1 | 9.27.2 | failed | 5 | `run_01MAHA3TQTDX61V33B79VSK4N4` | `env`: `compile_srf`: `zlib.h` not found by the node's compiler |
| 256 | Snakemake-NucFlag v0.2.3.1 | 9.27.2 | failed | 161 | `run_01MAHAE2XZG00KBZ77TJE4NFEJ` | `env`: [to be validated] `merge_asm_files` hit the 120 min job limit |
| 257 | BulkRNAseq-Analyzer 8b4dc371 | 9.27.2 | **succeeded** | 28 | `run_01MAHAT06G718HKJ6ZR302W7NF` | new green |
| 258 | PathogenPhyloFlow v0.1.0 | 9.27.2 | cut at 3 h | 181 | `run_01MAHBP2H3J4R32NM0ZJ4KHHW6` | `env`: [to be validated] cut at the driver's 3 h limit, 22 of 26 steps done |
| 259 | mat-pcp 882d2445 | 9.27.2 | **succeeded** | 69 | `run_01MAHC4A6N8Z5QS11W83WAE9Z7` | new green |
| 260 | RNA-Seq-analysis 6fc1346d | 9.27.2 | **succeeded** | 43 | `run_01MAHCD8JYSNTTH6MD6F1NCPS2` | new green |
| 261 | CELSeq-pipeline v0.2.2 | 9.16.1 | **succeeded** | 1 | `run_01MAHEWKVTV3AQ3E179MRA8ZR5` | **not counted**: no job ran (`Neither barcode file or sample sheet was found!`) |
| 262 | snakemake-qiaseq-mirna fa6eb2b8 | 9.16.1 | failed | 13 | `run_01MAHEY9RDC5WHTFGQRPE36J1A` | `env`: [to be validated] the miRNA and piRNA download rules failed |
| 263 | ERMA v1.0.0 | 9.16.1 | cut at 3 h | 182 | `run_01MAHFB7Y3FVRSHHXZ9RGGJ3Q6` | `env`: [to be validated] cut at the driver's 3 h limit, 35 of 37 steps done |
| 264 | calculate-codon-usage v1.0.0 | 9.27.2 | **succeeded** | 58 | `run_01MAHFQ8E56266JTB7CHSJCKT1` | new green |
| 265 | snakemake-bacterial-riboseq v1.6.0 | 9.27.2 | failed | 150 | `run_01MAHG2Z9WHN5PYCZDHJYC2V96` | `env`: a conda package failed to install inside the jobs (`FileNotFoundError`) |
| 265 | snakemake-bacterial-riboseq v1.6.0 | 9.27.2 | **succeeded** | 132 | `run_01MAHSKGSPBCH15QRBPX9M8JKA` | new green on the second launch, unchanged |
| 266 | dna-seq-short-read-circle-map v1.3.0 | 9.27.2 | cut at 3 h | 182 | `run_01MAHK1NW78971ZPK2C4HFB9DG` | `pipeline`: [to be validated] `circle_map_realign` still running at the 3 h limit, 17 of 22 steps done |

**What the round shows.**

- 16 of the 28 pipelines ended `succeeded`. 15 of them count: `CELSeq-pipeline` ran no job, so `greens.py` now leaves it out (`NO_JOB`).
- `calculate-codon-usage` and `snakemake-bacterial-riboseq` are now green as whole workflows, so their lines left `ONE_RULE`. `dna-seq-short-read-circle-map` stays in it: `classify.py` reports it as a regression, because the earlier success ran one rule and this run was the whole workflow.
- Of the 12 others, the last launch ended with class `env` for 7 and `pipeline` for 5. Five were stopped by a time limit (a job's or the driver's), two of them with only 2 and 4 steps left.
- One finding about Spectio (`GTFforge`): the launch check asks for a parameter that the workflow gets from a `configfile:` line of its Snakefile.
- A run that ran no job at all still ends `succeeded`.

Round 17 greens: NF 34, SMK 50

### Round 18 results

!!! info "2026-12-23 to 24 · `login1`, partition `htc-el10`, account `datasci` · server at commit `bcb615a8` · Nextflow 26.10.4, `nxf_syntax_parser = v1` for the server, v2 for eight rows · rows from `r18/candidates.yaml`, driver `r18/drive_plan.py`"
    Nextflow pipelines only. 11 of the 29 rows ran (267 to 277); rows 278 to 295 were not started. Three runs of ours at a time, five with the two of another server.

| n | pipeline | result | min | run | note |
|---|---|---|---|---|---|
| 267 | bamtofastq 2.2.1 | failed | 84 | `run_01MAJQ6XR0SAYGC71KH7NR62Z2` | `pipeline`: [to be validated] `SAMTOOLS_FAIDX` started with an empty input, 6 tasks succeeded |
| 268 | phyloplace 2.5.0 | **succeeded** | 147 | `run_01MAJQ7H9H1K2ME8KWYFT2N77D` | new green; parser v2 |
| 269 | fastqrepair 1.1.1 | **succeeded** | 128 | `run_01MAJQ8RCBM6M2S7478BQ45KWH` | new green |
| 270 | taxmarker 1.1.0 | **succeeded** | 126 | `run_01MAJW1G1ZWDMYNAWG1ZYXX082` | new green; parser v2 |
| 271 | nanostring 2.1.0 | failed | 103 | `run_01MAJYMEFYP0H36MYRZW2D42CH` | `container`: `apptainer pull` of a `complexheatmap` image ended at Nextflow's 20 min `pullTimeout`; parser v2 |
| 272 | abotyper 1.0.0 | **succeeded** | 87 | `run_01MAJZNKE8Q8TEGMAETYVN5M96` | new green |
| 273 | provenancereport 1.0.1 | **succeeded** | 84 | `run_01MAK39A1ZWJD6C4YVNDPX1HYP` | new green |
| 274 | demultiplex 1.8.0 | failed | 27 | `run_01MAK4NGXT0XQAW5ENN7TZE90T` | `spectio`: [to be validated] launch check: the parameters are `not valid under any of the given schemas` |
| 275 | createpanelrefs 1.1.0 | **succeeded** | 94 | `run_01MAK4NS3Q8JBD6FQ1QGY1YFWG` | new green |
| 276 | pacvar 1.2.0 | **succeeded** | 92 | `run_01MAK67KKZX3515MH4G7AMFD80` | new green |
| 277 | deepmutscan 1.0.0 | **succeeded** | 80 | `run_01MAK838GRKJ28FQK3EFPVG69W` | new green |

**What the round shows.**

- 8 of the 11 rows ended `succeeded`, all new whole pipelines. The target of 50 is not reached: 8 short.
- **`/scratch` was very slow that night** (files of the JVM read at about 1 to 5 MB/s). A run took 80 to 150 min, much of it before the first task. The cause on the storage side is **[to be validated]**.
- Earlier attempts failed before any task and are not in the table or in `history.jsonl`: `nextflow -version` passed the server's 90 s limit; then the head's download of the nf-core institutional config failed in the TLS handshake, while `curl` from the same node succeeded. That the slow class loading of the JVM causes this is **[to be validated]**.
- **Server settings changed for the round** (originals in `spectio-t1/r18bak/`): `SPECTIO_LOGIN_SHELL_TIMEOUT` 90 → 900 in `run-server.sh`; a `NXF_SYNTAX_PARSER=v2` case in `nextflow.sh` for phyloplace, taxmarker, nanostring, rnasplice, metatdenovo, proteinfamilies, magmap and drugresponseeval (typed `params { }` block).
- **Launch difference.** Every row got `custom_config_base` set to a local folder of empty files, so no institutional config was fetched.
- Whether the images went through the pre-pull job was not checked for this round.

Round 18 greens: NF 42, SMK 50

### Round 19 results

!!! info "2026-12-24 · `login1`, partition `htc-el10`, account `datasci` · server at commit `bcb615a8`, settings of round 18 kept (900 s shell limit, the same parser cases) · Nextflow 26.10.4 · rows 278 to 295 of `r18/candidates.yaml` and a rerun of row 271, driver `r19/drive_plan.py`"
    Nextflow pipelines only. All 19 launches ran. At most 5 runs on `login1`, counting the other server's: the driver counted its run heads before each launch.

| n | pipeline | result | min | run | note |
|---|---|---|---|---|---|
| 271 | nanostring 2.1.0 | **succeeded** | 69 | `run_01MAM657VQXFPJ0TWX5QPX3YJH` | new green; rerun with `apptainer.pullTimeout = "60m"` |
| 278 | nascent 2.3.0 | failed | 112 | `run_01MAKG17G1YPBTY54WWV9RSW76` | `container`: an image pull passed the 20 min `pullTimeout` |
| 279 | rnasplice 2.1.0 | **succeeded** | 104 | `run_01MAKG1V2JP1EDXC6X953V0CX1` | new green; parser v2 |
| 280 | riboseq 2.0.0 | **succeeded** | 147 | `run_01MAKG3249A831DX1AW83FKCKX` | new green |
| 281 | fastquorum 2.0.0 | **succeeded** | 95 | `run_01MAKH6YWJJK50A7G4NFFD10RW` | new green |
| 282 | seqinspector 1.1.2 | failed | 98 | `run_01MAKP1DP1P29HWS4YKGKHCVKD` | `container`: the same 20 min limit |
| 283 | denovotranscript 1.2.1 | failed | 97 | `run_01MAKPEA7JGWG89YMGZJ13SF20` | `container`: the same 20 min limit |
| 284 | phaseimpute 1.1.0 | failed | 88 | `run_01MAKPPP3FAETTES97ZWSZR2YV` | `pipeline`: [to be validated] `Cannot invoke method toList() on null object`, after parser recognition errors |
| 285 | metatdenovo 2.1.0 | **succeeded** | 127 | `run_01MAKRHGJ5S5JXZ2KRAS30J0CW` | new green; parser v2 |
| 286 | proteinfamilies 3.0.1 | failed | 75 | `run_01MAKVNRZRFNAA30TDAJDCZJXD` | `container`: `docker.io/nf-core/ubuntu:20.04`: access denied |
| 287 | bacmodel 1.0.1 | failed | 101 | `run_01MAKVS720DNQSHJA8D3VCXZGA` | `container`: a `docker.io` pull failed, then a task hit the 20 min limit |
| 288 | coproid 2.0.1 | failed | 124 | `run_01MAKVZG0PSKXMTWKN20Q12BA1` | `container`: the same 20 min limit |
| 289 | pangenome 1.1.3 | **succeeded** | 149 | `run_01MAKZ46559HPDRTA4FH92M9TW` | new green |
| 290 | rnavar 1.3.0 | **succeeded** | 122 | `run_01MAKZW0A4FRGA90Y2MVJ58FAD` | new green |
| 291 | magmap 1.4.0 | **succeeded** | 91 | `run_01MAM0040J0DFD7XZZFGP30BK2` | new green; parser v2 |
| 292 | drugresponseeval 1.4.0 | **succeeded** | 80 | `run_01MAM1J9RPR5DHWW53K31DHSS8` | new green; parser v2 |
| 293 | cutandrun 3.2.2 | failed | 47 | `run_01MAM3386XTEHS3Q9H2QKPF76B` | `pipeline`: [to be validated] `Cannot invoke method optional() on null object`; parser v1 |
| 294 | readsimulator 1.0.1 | **succeeded** | 47 | `run_01MAM57FE09ZGJKC4ZHWDMCJ0W` | **not counted**: only `MULTIQC` ran, no read was simulated; parser v1 |
| 295 | mag 5.5.0 | **succeeded** | 146 | `run_01MAM5XAMKFMN8HE9RAXAW94FA` | new green |

**What the round shows.**

- 11 of the 19 launches ended `succeeded`; 10 count, all new whole pipelines (`readsimulator` ran only `MULTIQC`, so `greens.py` leaves it out). **The target of 50 Nextflow greens is reached (52)**, and with it 100 of 100 over both engines.
- **`/scratch` was still slow:** one 23 MB jar of `nxf/plugins` read in 4.1 s (about 6 MB/s) before the round.
- **Pre-pull.** The round submitted no pull job of its own, but the server's heads did: corrected on 2026-12-26, rows 278 and 288 have a `pull.out.jobid` (found by lot G3-PREPULL-INSPECT). 9 of the 19 heads logged `pre-pull skipped: no JSON document in the inspection`, among them rows 278, 282, 283 and 288, whose images the engine then pulled under its 20 min limit. What the pre-pull did in the other heads is [to be validated] (row 286 shows it retrying a pull).
- **Changed during the round.** At 14:03, after three rows had ended on the 20 min limit, `apptainer.pullTimeout = "60m"` was added to the round's local `r19/nfconfig` for the rows not yet launched (293 to 295). The server's settings did not change.
- bamtofastq (row 267) was not rerun: its empty input is not explained.

Round 19 greens: NF 52, SMK 50

### Round 21 results

!!! info "2026-12-27 · `login1`, partition `htc-el10`, account `datasci` · server at commit `2b38ff0a` (the round 20 server, restarted that night), settings of rounds 18 and 19 kept (900 s shell limit, the same parser cases, local `custom_config_base`, `apptainer.pullTimeout`) · Nextflow 26.10.4 unless a row says otherwise · the 19 rows of `r21/plan.yaml`, driver `rounds/drive_plan.py`"
    Red Nextflow pipelines only. 19 rows: 17 launched at the first try, 2 were refused at launch and launched on the second. At most 5 runs on `login1`. File count before the round: 7,392,860 entries under `/scratch/tweber`.

| n | pipeline | result | min | last run | setting of the last run; note |
|---|---|---|---|---|---|
| 4 | pgsc_calc v2.3.0 | failed | 26 | `run_01MATWM7W3WAJTESF0QSBB1WG9` | `scratch = true` on `MATCH_VARIANTS`; same `OSError [Errno 16]` on node-local disk: stopped |
| 12 | sanger-tol/readmapping 2.1.3 | **succeeded** | 40 | `run_01MAV81KPE8JBW1TQ1KW8EJX0K` | rerun: memory 4 GB and time 2 h on all processes (tasks at 50 MB ran to the 1 h limit) |
| 27 | insdcdownload 3.0.0 | not read | | `run_01MAV7ZSEM4KMW8CFKX2A3YNYM` | rerun: `NCBI_DOWNLOAD` on the local executor; the download passed, the end was not read (`login1` became unreachable) |
| 35 | miassembler v3.2.1 | **succeeded** | 25 | `run_01MAV3CBYH04KH57E4KWPEJ1RC` | rerun: their test samplesheet, `assembler=spades`, no `custom_config_base` (their schema refuses it) |
| 122 | airrflow 5.1.2 | failed | 20 | `run_01MAV31C23T68RXQBTQZAMTQWX` | Nextflow 26.04.9; `Cannot compare ConfigObject with 0` as with 26.10.4: stopped |
| 123 | tomte 4.2.0 | failed | 207 | `run_01MATSTWJSXV7C8Z5VMYD91CC5` | parser `v1`, pull limit 2 h, drop image pre-pulled; DROP's QC rule: `counts matrix should be numeric` |
| 124 | multiplesequencealign 1.1.1 | failed | 23 | `run_01MAV81RNEZKSR1C1XTGJ4MD5G` | parser `v1`, `LEARNMSA_ALIGN` on biocontainers 2.0.10 (tag 2.0.9 is gone); 2.0.10 refuses `--sequence_weights` |
| 126 | lsmquant | **succeeded** | 43 | `run_01MATTZDM8DAQDXZ9GXTEJ6ZVM` | GPU overlay |
| 267 | bamtofastq | **succeeded** | 24 | `run_01MATXF9N3118BVHYE775BK3ZR` | `fasta` and `fai` parameters |
| 274 | demultiplex | **succeeded** | 31 | `run_01MATTTHRB9SCBJGWA10X5V4PN` | plan values |
| 278 | nascent 2.3.0 | **succeeded** | 47 | `run_01MATR3B8NFN6FD2DBS6HCWW6G` | pull limit 2 h |
| 282 | seqinspector 1.1.2 | **succeeded** | 44 | `run_01MATRE4ANSW983BHJMWTDK14F` | pull limit 2 h |
| 283 | denovotranscript 1.2.1 | failed | 57 | `run_01MAV02N59J7X8PNP5S8PSNM8N` | pull limit 2 h; BUSCO cannot download: `busco-data.ezlab.org` times out from `login1` and a compute node |
| 284 | phaseimpute 1.1.0 | **succeeded** | 45 | `run_01MATWJZXT4S0FQ55WZXG3S3RQ` | Nextflow 25.10.4 |
| 286 | proteinfamilies 3.0.1 | **succeeded** | 25 | `run_01MAV7XYHAVMMHGH5G353DS1K0` | rerun: memory 8 GB and time 2 h on all processes (`SEQFU_STATS_BEFORE` timed out at 20 MB); no registry setting |
| 287 | bacmodel 1.0.1 | **succeeded** | 18 | `run_01MAV7YJ2FDZ1R2D4YRD8F5S6J` | rerun: `containerOptions = '--home $PWD'`; no registry setting. 2 tasks (`PROKKA`, summary): the test profile skips the other tools |
| 288 | coproid 2.0.1 | **succeeded** | 39 | `run_01MAV06ATXPJWKKY7P7VZ570XZ` | pull limit 2 h |
| 293 | cutandrun 3.2.2 | failed | 19 | `run_01MAV352S5EG860E2BTJPM7NNM` | parser `v1`, Nextflow 25.10.4; same `optional() on null object`: stopped |
| 294 | sarek 3.10.0 | **succeeded** | 57 | `run_01MATSC4MQPPW9WYQB1N175BF7` | `mem_mib` 4096 on `BWAMEM1_INDEX` |

**What the round shows.**

- 12 of the 19 rows ended `succeeded`, 6 failed, and the end of one was not read. None of the 12 ran only `MultiQC`. Nextflow whole-pipeline greens go from 56 to 66.
- **Images from `docker.io` (G3-CONFIG-FLAT-REGISTRY).** Neither `proteinfamilies` nor `bacmodel` asked `docker.io` for an image, with no registry setting: no mention of it in `head.out`, `nextflow.log` or `pull.out` of the green runs. The second try with a registry setting was not needed.
- **Faults of the round's own setup**, each rerun once: config files writable by group (`umask 002`), missing per-pipeline files under `custom_config_base`, two engine versions the compute did not offer, and `custom_config_base` refused by `miassembler`.
- **Engine versions.** Nextflow 25.10.4 and 26.04.9 were added on the server's side (`engine_versions` of the compute, the engine wrapper selects by `NXF_VER`).
- **A missing image tag keeps a run waiting.** With `learnmsa:2.0.9` gone, the pre-pull gave up and the engine's own pull was still pending after three hours; the run was cancelled.
- `results.jsonl` of this round is transcribed from the run logs and the driver's output, not the driver's own file: `login1` was unreachable when the files were to be copied.

Round 21 greens: NF 66, SMK 52

### Round 21 follow-up

Read on 2026-12-27 by lot `G3-RED-SMK`. `run_01MAV7ZSEM4KMW8CFKX2A3YNYM` (insdcdownload 3.0.0, row 27) ended `succeeded` after 244 min. It did its work: 13 processes, from `NCBI_DOWNLOAD` to the masked and unmasked FASTA indexes. The setting is `NCBI_DOWNLOAD` on the local executor, so it downloads from the login node. `r21/results.jsonl` is now the driver's own files (31 entries, `try` added). The `multiplesequencealign` item of that follow-up was left out.

Round 21 follow-up greens: NF 67, SMK 52

### Round 22 results

!!! info "2026-12-27 · `login1`, partition `htc-el10`, account `datasci` · server updated from `2b38ff0a` to `7bb8ca6b` (it has `G4-ENV-PREFIX-JOBS`) · Snakemake 9.27 · rows from `r22/plan.yaml` · read while the round was still running"
    Snakemake pipelines only. `mem 8192` is `default_mem_mib`. `git-lfs`, `libz` with its headers, `wget` and `libcrypt.so.1` were added on the engine's side. Every try is in `tests/pipelines/real/r22/results.jsonl`, built from the driver's files and the server's API. Jobs ok counts the jobs that succeeded in the last run.

| n | pipeline | settings (last try) | tries | result | min | jobs ok | last run |
|---|---|---|---|---|---|---|---|
| 1 | species-quantification  | 9.27; mem 8192 | 1 | failed | 17 | 0 | `run_01MAVVHNGF30NSQ4MPR05PQE37` |
| 4 | rna-seq-star-deseq2 v3.1.2 | 9.27; mem 8192; resources: star_index | 2 | **succeeded** | 24 | 51 | `run_01MAVW7DZPJKWD7H20EJQQBT3J` |
| 5 | rna-seq-xengsort v1.2.0 | 9.27; mem 8192; resources: xengsort_index, xengsort_classify_paired, xengsort_classify_single | 3 | failed | 13 | 6 | `run_01MAVXNDJMGX5WZ70V0WGM069R` |
| 5 | dna-seq-mtb v1.15.0 | 9.27; mem 8192 | 1 | failed | 239 | 31 | `run_01MAVYTHPK3G62AWHY87SYMAFP` |
| 14 | NanoASV  | 9.27; mem 8192; launch config: QUAL, MINL, MAXL, ID | 1 | failed | 8 | 2 | `run_01MAVVQA572JNCVEH27JZZ7JM8` |
| 18 | hybracter v0.14.1 | 9.27; mem 8192; `hybracter==0.14.1`; launch config: args | 2 | **succeeded** | 154 | 87 | `run_01MAVX316MZA8N7VCQ1F60F4BZ` |
| 22 | hecatomb v.1.3.4 | 9.27; mem 8192; `hecatomb==1.3.4`; launch config: hecatomb | 1 | failed | 3 | 0 | `run_01MAVSJ15NYW8CDBWX5C1DF3KT` |
| 23 | microsatellite-instability-detection-with-msisensor-pro v1.1.3 | 9.27 | 1 | **succeeded** | 22 | 9 | `run_01MAVSR2NWABYKR9NE9Y70X0ZP` |
| 42 | snakemake-bacterial-rnaseq-processing  | 9.27 | 1 | failed | 129 | 57 | `run_01MAVVVFQEH4VTKQE7Z39PSPCS` |
| 44 | effect-size-estimation v1.2.1 | 9.27; mem 8192; launch config: color_scheme, min_fold_change | 3 | failed | 71 | 500 | `run_01MAW3984Y6MY3G4W7JYV5EYXP` |
| 45 | SpikeFlow v1.3.2 | 9.27; mem 8192 | 1 | failed | 162 | 19 | `run_01MAW4EXRSBW7DJWDZ52VVVYKX` |
| 50 | tucca-rna-seq v1.0.1 | 9.27; mem 8192; launch config: ref_assembly, api_keys, params, diffexp | 2 | failed | 2 | 0 | `run_01MAVYP7XYWEFYTXTEZEXKR6EC` |
| 55 | VIPERA v1.3.1 | 9.27; mem 8192; launch config: ALIGNMENT_REFERENCE, PROBLEMATIC_VCF, GENETIC_CODE_JSON, TREE_MODEL | 2 | failed | 282 | 13 | `run_01MAVYGPAT3J39FCDNPWK0YB4S` |
| 65 | scrnaseq_processing_seurat v3.0.9 | 9.27; mem 8192; launch config: mem | 1 | failed | 2 | 0 | `run_01MAVXMGYBYYQQGTVK74MRCF3Q` |
| 69 | dna-seq-benchmark  | 9.27; resources: mosdepth | 1 | failed | 188 | 135 | `run_01MAVSN801X87TE1PSYSY287R0` |
| 238 | genome_browser_workflow ee4a7ee504efc8f7d6598d3490b07f7e425695ef | 9.27.2; mem 8192 | 1 | failed | 6 | 1 | `run_01MAWEPDKP46VBRRPM8Q8FEJ3W` |
| 244 | bwa-gatk-fasttree-smkwf bcb839f16b81c5b9334878bfa2b83b8e6bb06d45 | 9.27.2; mem 8192; resources: genotype_gvcfs | 2 | failed | 162 | 35 | `run_01MAW5X0DYNX9BTD1R24Z6GAMX` |
| 256 | Snakemake-NucFlag v0.2.3.1 | 9.27.2; resources: merge_asm_files | 1 | failed | 38 | 0 | `run_01MAVSN34GT3F3E39RCE0SK4SJ` |

**Greens.** Three new: `rna-seq-star-deseq2` (51 jobs), `hybracter` (87 jobs) and `msisensor-pro` (9 jobs). Off-catalog: from NF 8/10, SMK 11/30 to NF 8/10, SMK 12/30 (`offcatalog.py`). `agreement.py --history`, second figure (without run-only failures): from 110/141 (78.0 %) to 113/141 (80.1 %).

**Engine packages.** `hybracter==0.14.1` and `hecatomb==1.3.4` installed; `natsort==8.4.0` (Acanthophis) was not launched.

**Why the others failed.**

- **Needs a change upstream** (not counted): `Snakemake-NucFlag`, commit the test FASTA files (0 bytes today). `rna-seq-xengsort`, pin a xengsort that writes the `-sites` outputs (which version does is [to be validated]) or drop them. `effect-size-estimation`, pin the plotting package to one whose API the script uses. `tucca-rna-seq`, ship the `.md5` files or make them optional. `VIPERA`, pin the `freyja`/`clarabel` and `pangolin`/`gofasta` environments. `scrnaseq_processing_seurat`, commit `test/data/gene_lists/`. `SpikeFlow`, pin `fastqc` below 0.13. `snakemake-bacterial-rnaseq-processing`, pin `pandas`.
- **Settings or the engine's side, next try:** `genome_browser_workflow`, `faSize` is not found; `bwa-gatk-fasttree`, `genomics_db_import` passed its time limit (give it `runtime` 240); `dna-seq-mtb`, turn REVEL off (test genome is not GRCh37 or GRCh38). `NanoASV`, its `environment.yml` on the engine's side. `hecatomb`, the values its launcher fills, which need its databases.
- **Site:** `species-quantification`, NCBI rsync does not work from the compute nodes.
- **My own config mistakes**, each fixed in a later try: `tucca-rna-seq`, `VIPERA` and `effect-size-estimation` got a partial or templated config the first time.

**Not read.**

- Still running at 20:35: `CDR-Finder` (237), `ERMA` (263), `snakemake-ms-proteomics` (295), `snakemake-rnaseq-de` (206), `PathogenPhyloFlow` (258).
- Queued in the drivers (`r22/results-5.jsonl` and `results-7.jsonl` on the cluster): 61, 39, 105, 113, 216, 219, 222, 109, 34, 255, 262, 42 (`rna-seq-star-tetranscripts`), 132, 51, 33, and the rerun of 69.
- Not launched: `Acanthophis` (30, its checkout is prepared), `snakemake-ecell-workflow` (236, needs a server restart with no run active), `ROADIES` (6), `ONT-AmpSeq` (114), `fair_gatk_mutect2` (218), `fair_rnaseq_salmon_quant` (215), `qualigo` (228), and `seq2science` (its own package is not on PyPI).
- `loco-pipe`: `pcangsd_lcpipe` was built; `lostruct_lcpipe` was not, because conda downloads came back empty four times (`ChecksumMismatchError`).

**Limits.** For about ten minutes the server had 8 runs, above the limit of 5: two drivers counted only heads, and a run that prepares its environments has none. The three newest were cancelled and relaunched, and the driver now counts active runs from the API. Files on `/scratch`: 7,429,121 before the first launch and 7,921,692 halfway, both under 10 million.

Round 22 greens: NF 67, SMK 55

### Round 22 results, second reading

!!! info "2026-12-28 · `login1`, partition `htc-el10` · Snakemake 9.27.2 · the rows the drivers ran after the first reading"
    Read from the drivers' `results-*.jsonl`, the server's API and each run's engine log. Every try is in `tests/pipelines/real/r22/results.jsonl`; the cause of each red is in `tests/pipelines/real/red/plan.yaml`.

| n | pipeline | try | result | min | jobs ok | last run |
|---|---|---|---|---|---|---|
| 34 | 3t-seq | 1 | failed | 1 | 0 | `run_01MAWMWTPZ0AA835JDPP6078XX` |
| 34 | 3t-seq | 2 | failed | 0 | 0 | `run_01MAWR7HWZZ7PFPGM8AZA8C0PC` |
| 34 | 3t-seq | 3 | failed | 0 | 0 | `run_01MAWRT904ZP96XDVKDJ9GG2BN` |
| 39 | cut_and_run | 1 | failed | 114 | 0 | `run_01MAWKV2JA0T85G6TPJCF97B8C` |
| 42 | rna-seq-star-tetranscripts | 1 | failed | 147 | 18 | `run_01MAWNFKN31C4N1RR96QZHDC2K` |
| 51 | rna-longseq-de-isoform | 1 | failed | 3 | 0 | `run_01MAWRT9E2SM8YBZ01FGEMZMX3` |
| 61 | atac-seq | 1 | **succeeded** | 266 | 335 | `run_01MAWKTH6ASDTC165H5YHKY0X2` |
| 69 | dna-seq-benchmark | 2 | **succeeded** | 79 | 333 | `run_01MAWVDKK062RNB4MP8N6HZ69Z` |
| 105 | eCLIP | 1 | **succeeded** | 57 | 130 | `run_01MAWKYPPYPGFX5FEG6X1JCBQ0` |
| 109 | dna-seq-gatk-variant-calling | 1 | failed | 147 | 8 | `run_01MAWM9KE37NRE27P7JA8TA4WG` |
| 113 | dna-seq-varlociraptor | 1 | failed | 100 | 0 | `run_01MAWM04KZR2ZYYVYQSWZXYQA3` |
| 132 | chipseq | 1 | failed | 175 | 23 | `run_01MAWR7RTRXDWVMRE7RE65MBSG` |
| 206 | snakemake-rnaseq-de | 1 | failed | 84 | 0 | `run_01MAWF2D9RWEB407EPAXNV8HGG` |
| 216 | fair_bowtie2_mapping | 1 | failed | 3 | 0 | `run_01MAWM41G4S3Q01AD2ETKTAKJ1` |
| 219 | fair_macs2_calling | 1 | failed | 2 | 0 | `run_01MAWM60NEM56QR0YENTHVQX2E` |
| 222 | snakemake_project_template | 1 | **succeeded** | 9 | 7 | `run_01MAWHMYS7H6VJP56V4Q7Y5B94` |
| 237 | CDR-Finder | 2 | failed | 281 | 0 | `run_01MAW7D59D96H89NTC9DE59DZ4` |
| 255 | Snakemake-srf | 1 | **succeeded** | 11 | 8 | `run_01MAWHNJ6YY9K3XBT3DK0F9257` |
| 262 | snakemake-qiaseq-mirna | 1 | failed | 18 | 9 | `run_01MAWHPSRJMJXME0TE1PTHV711` |
| 263 | ERMA | 1 | **succeeded** | 100 | 35 | `run_01MAWCHZQMA9GTEW3GXDR1HNQM` |
| 295 | snakemake-ms-proteomics | 1 | failed | 88 | 4 | `run_01MAWDSAEH4WF601KN3T4VC41Q` |

**Greens.** `ERMA` (35 steps), `snakemake_project_template` (7), `Snakemake-srf` (8), `atac-seq` (335), `eCLIP` (130) and `dna-seq-benchmark` (333). In each, the engine log shows every step done and real analysis rules, not a report alone.

**Why the others failed.**

- **Needs a change upstream** (not counted): `dna-seq-gatk-variant-calling`, pin `pandas` below 2. `fair_bowtie2_mapping` and `fair_macs2_calling`, they use `snakemake.io.Wildcards`, absent from 9.27, and the compute refuses 9.16.1.
- **Settings, next try:** `dna-seq-varlociraptor`, more than 8 cores for its pipe group. `CDR-Finder`, a longer runtime for two rules. `3t-seq`, our launch values (two reruns used, stopped).
- **Software or data:** `cut_and_run`, `snakemake-rnaseq-de` and `rna-seq-star-tetranscripts`, a conda environment does not build. The shared package cache on the cluster holds a corrupted `r-bh` (a header of size 0); whether this is the cause is [to be validated]. `chipseq`, a job's Python cannot import `__future__`. `rna-longseq-de-isoform`, no test reads in the checkout. `ms-proteomics`, the FragPipe setup step fails. `qiaseq-mirna`, its download URLs give nothing from a compute node. `rna-seq-star-tetranscripts` also misses a declared `Log.out` of STAR.

Launched or ended later the same night: `PathogenPhyloFlow` failed (`prokka_sample` passed its time limit). `Acanthophis`, run from its checkout with `natsort`, failed before any job: `base.rules` calls `int()` on a Snakemake 9 resource (needs a change upstream). `loco-pipe` was not launched: its `lostruct_lcpipe` environment failed twice on empty conda downloads.

`dna-seq-mtb`, third and last try with REVEL off, got past the REVEL step and failed: `recalibrate_base_qualities` (tumour and normal) hit its 2 h SLURM limit twice, after 30 of 1944 steps. The logs stopped growing long before the limit, so a longer one may not help [to be validated].

Not read: `PopGLen` was still running, with its `repeatmodeler` job (7 days asked) pending behind a maintenance reservation; the driver cancels it after 12 hours and writes its row to `r22/results-9.jsonl`. `snakemake-ecell-workflow` was not launched: it needs a server restart, which a running run forbids.

Round 22 final greens: NF 90, SMK 60

### Round 23 results

!!! info "2026-12-27 to 2026-12-28 · `login1`, partition `htc-el10`, account `datasci` · server at commit `7bb8ca6b` · Nextflow 26.10.4 · the 30 rows of `r23/plan.yaml`, driver `rounds/drive_plan.py`, at most 10 runs at once"
    New whole Nextflow pipelines. 21:06 to 03:19 CET (6 h 13 min), reruns included. Entries under `/scratch/tweber`: 9,628,569 before, 10,623,972 halfway, 11,379,209 after (limit 13 million). Every try is in `tests/pipelines/real/r23/results.jsonl`: the driver's lines, plus one line built from the server's API for each of the rows 301, 302, 303, 305 and 306, whose successful run has no driver line. Jobs counts the tasks submitted by the last run.

| n | pipeline | tries | result | min | jobs | last run | note |
|---|---|---|---|---|---|---|---|
| 301 | phac-nml/typingQC 1.0.3 | 2 | **succeeded** | 1 | 10 | `run_01MAWJ66BZPYG5DSWSSZHYSV5E` |  |
| 302 | phac-nml/arboratornf 0.9.2 | 2 | **succeeded** | 1 | 9 | `run_01MAWJ8V1DWT0ZZZK2BME04T02` |  |
| 303 | phac-nml/gasnomenclature 0.9.2 | 2 | **succeeded** | 2 | 10 | `run_01MAWJ8XZE52PM134PX9209607` |  |
| 304 | phac-nml/fastmatchirida 0.6.0 | 1 | **succeeded** | 11 | 9 | `run_01MAWJKY49AQZS0CWW3GEP44FY` |  |
| 305 | phac-nml/metadatatransformation 1.4.2 | 1 | **succeeded** | 0 | 2 | `run_01MAWJ11V7PJ1JK6RJ7FHT5FF2` |  |
| 306 | phac-nml/speciesabundance 2.3.0 | 1 | **succeeded** | 2 | 24 | `run_01MAWJ14QEZ6BXRBAQN0PE3ASG` |  |
| 307 | phac-nml/staramrnf 0.4.1 | 1 | **succeeded** | 13 | 11 | `run_01MAWJMKBFSGM1W8NM5EFX0HZZ` |  |
| 308 | qbic-pipelines/vcftocounts 2.1.0 | 1 | **succeeded** | 15 | 6 | `run_01MAWJQMZTQGNTE9R350CJB3G8` |  |
| 309 | qbic-pipelines/variantconsensus 1.0.0 | 1 | **succeeded** | 14 | 9 | `run_01MAWJSNJ1T9FG5YF73GSMGMHR` |  |
| 310 | qbic-pipelines/vcftomaf 1.2.1 | 1 | **succeeded** | 18 | 8 | `run_01MAWJSQH8KXB5TKC2C6EJJFHX` |  |
| 311 | phac-nml/cditoxins v0.1.0 | 3 | failed | 3 | 0 | `run_01MAX32NYASGHQ0SM2CBDWSREM` | test profile and samplesheet |
| 312 | sanger-tol/nfmicrofinder 1.0.1 | 1 | **succeeded** | 17 | 4 | `run_01MAWJZZQNZJ52CTZH3M56868Q` |  |
| 313 | sanger-tol/variantcomposition 1.0.1 | 1 | **succeeded** | 17 | 74 | `run_01MAWK7PJ64X9NDDTFV6QS97DS` |  |
| 314 | nf-core/funcprofiler 1.0.0 | 2 | **succeeded** | 15 | 13 | `run_01MAWQZ2MSNAJDNRDK2Z96ZF36` | config stub added |
| 315 | nf-core/rnastructurome 1.1.0 | 1 | **succeeded** | 24 | 52 | `run_01MAWKGR7NHHHXZ37CE4H0WR9B` |  |
| 316 | nf-core/proteinannotator 1.2.0 | 2 | **succeeded** | 12 | 47 | `run_01MAWR8YYW4RAMQM1K2BQ800NT` | config stub added |
| 317 | nf-core/variantbenchmarking 1.6.1 | 1 | failed | 7 | 0 | `run_01MAWKKEVKEZ2N48Z11QQY48Q3` | plan values |
| 318 | nf-core/diseasemodulediscovery 1.0.0 | 3 | failed | 10 | 16 | `run_01MAWTQSWC6JTV3AQ571Y2F08M` | `NXF_SYNTAX_PARSER: v2` |
| 319 | nf-core/createtaxdb 3.2.0 | 2 | **succeeded** | 18 | 32 | `run_01MAWRZ92ZTAWDGMK1XD8P83TJ` | config stub added |
| 320 | nf-core/viralmetagenome 1.2.0 | 3 | **succeeded** | 18 | 288 | `run_01MAX60Q5JY99NXH63C98MDDTF` | rerun alone after the head hung on the thread limit |
| 321 | nf-core/longraredisease 1.0.0 | 2 | **succeeded** | 45 | 46 | `run_01MAWSPFGF5JK6SBHBC77C8MHW` | config stub added |
| 322 | nf-core/genomeassembler 2.0.1 | 3 | failed | 6 | 22 | `run_01MAX3KCKMWHV6XM0DX8E4N1WH` | config stub added, then a plain rerun |
| 323 | nf-core/variantprioritization 1.0.0 | 1 | **succeeded** | 43 | 19 | `run_01MAWNT0GK2NC9JDSNBQ0X2AS4` |  |
| 324 | nf-core/tumourevo 1.0.0 | 1 | failed | 42 | 66 | `run_01MAWNTAVHPTD6RH6GXP2XK7XQ` |  |
| 325 | nf-core/hadge 1.0.0 | 1 | **succeeded** | 21 | 103 | `run_01MAWQ6C7H7EG4RB72JC1ZCJHB` |  |
| 326 | nf-core/references 0.1 | 2 | failed | 7 | 0 | `run_01MAWWQ3D5WF07TJ1GPC5A2K7K` | `NXF_SYNTAX_PARSER: v2` |
| 327 | nf-core/rnadnavar 1.0.0 | 2 | **succeeded** | 30 | 120 | `run_01MAWX4GAFKFFTGVMN76WBTT0T` | config stub added |
| 328 | nf-core/drop 1.0.0 | 2 | **succeeded** | 32 | 134 | `run_01MAX0DGQPAYKVHQYPPX0G720C` | plain rerun |
| 329 | nf-core/rangeland 1.0.0 | 1 | failed | 13 | 5 | `run_01MAWT09FWJ1D5Z2M42NGQNBCS` |  |
| 330 | nf-core/raredisease 4.0.0 | 1 | **succeeded** | 121 | 719 | `run_01MAWW94XXPY8V54RYN67KZGB1` |  |

**What the round shows.**

- 23 of 30 rows ended `succeeded`. In each, the engine's log shows submitted tasks, more than `MultiQC`, and no ignored error. Nextflow whole-pipeline greens go from 67 to 90.
- **`login1` caps the threads of one user** (`pids.max` read as 1,000 during the round). With 10 Nextflow heads alive, JVMs failed with `pthread_create failed (EAGAIN)`: `drop` (green on a rerun), `diseasemodulediscovery`, and `viralmetagenome`, whose head then hung without exiting (cancelled, green on a rerun). Run fewer than 10 heads at once, or watch the thread count.
- **A 0-byte image in the cache is reused.** See `genomeassembler` below and the inbox.
- **Faults of the round's own setup**, each rerun: a config folder writable by group, missing per-pipeline files under `custom_config_base`.

**Why the others failed.**

- **Needs a change upstream:** `cditoxins`, the test profile and its samplesheet use paths relative to the launch folder.
- **Site or Spectio:** `genomeassembler`, `FLYE_HIFI` exit 255, `could not open image`: the cached SIF of its container is 0 bytes (dated 2026-12-10). `diseasemodulediscovery`, last try stopped by the thread limit after a missing config stub and a parser error; three tries used.
- **Settings, next try:** `variantbenchmarking`, `params.fasta` and `params.fai` are required; its test names a genome (GRCh37) and the two were not filled.
- **Cause in the pipeline's or a tool's code, not fixed here:** `tumourevo`, `SPARSE_SIGNATURES` stops in R (`if (K < 2)`: missing value). `references`, `Invalid workflow publish statement` with the default parser, then `nextflow config -flat` fails with parser `v2`.
- **Cause not found:** `rangeland`, `UNTAR_DEM` exits 126 with `.command.run: Permission denied`.

Round 23 greens: NF 90, SMK 55

### Round 25 results

!!! info "2026-12-28 · `login1`, partition `htc-el10`, account `datasci` · rows of `r25/plan.yaml`: 92 nf-core modules on Nextflow and 92 snakemake-wrappers (v9.20.1), driver `rounds/drive_plan.py`, the Snakemake half on its own Spectio server"
    Single modules, not whole pipelines. Every recorded try is in `tests/pipelines/real/r25/results.jsonl`. A green module ran at least one task with success (driver logs; row 120 from its Snakemake log). The connection from the Mac to the cluster was lost at about 13:30 CET: the rows marked below as not read were still running or just rerun. Entries under `/scratch/tweber`: 11,402,285 before, 12,450,453 during the Snakemake half (limit 13 million). **Nothing was cleaned**, and no count was taken after.

**Greens.** Nextflow 90 of 92, Snakemake 85 of 92.

| n | module | result | cause |
|---|---|---|---|
| 3 | nf-core/goleft/indexsplit | failed | module code: `--split` is a Boolean parameter and receives `10`; not rerun |
| 177 | nf-core/mcroni | failed | stopped with an error that names no task; head output not read [to be validated] |
| 8 | bio/paladin/prepare | cancelled by us | its test downloads the whole Swiss-Prot and was still running after 25 minutes |
| 32 | bio/sambamba/sort | failed | the tool: `sambamba sort` ends with a floating point exception (8 threads) |
| 96 | bio/mageckflute/fluterra | failed | network: the ExperimentHub download stops before its end |
| 102 | bio/galah | failed | out of memory, also on the rerun with 16,000 MiB |
| 148 | bio/benchmark/chm-eval | failed | our setup: the sparse copy of the wrappers lacked `chm-eval-kit`; added, then rerun. The rerun was stopped by the driver's time limit after 1 h (read 2026-12-29) |
| 152 | bio/last/lastdb | failed | stopped by the driver's time limit after 1 h 32 min, its two SLURM jobs not finished (read 2026-12-29) |
| 182 | bio/taxonkit | failed | stopped by the driver's time limit after 1 h 30 min, at 8 of 10 steps (read 2026-12-29) |

**Fixed by our launch values, green on the second try.** Row 68 (a target that no rule makes was asked for), 163 (`genome_size` was empty), 67 and 101 (image pull timed out; the image was downloaded beforehand), 2 and 4 (the wrappers repository was not fetched in 300 s; the cache was filled beforehand).

**Failures we caused.** Two drivers ran side by side for a while, so some rows ran twice; the second copy of rows 6, 10 and 102 met `prefix already exists` or a missing output. Rows 6 and 10 count their first, green run.

Round 25 modules: NF 113, SMK 85

Round 25 greens: NF 90, SMK 60

### Round 26 results

!!! info "2026-12-28 · `login1`, partition `htc-el10`, account `datasci` · server unchanged since round 23 (commit `7bb8ca6b`) · Nextflow 26.10.4 · rows of `r26/plan.yaml`, driver `rounds/drive_plan.py`, at most 7 runs, round 22's `PopGLen` among them"
    New whole Nextflow pipelines, 08:10 to about 08:50 CET. The round was ended early at 08:20 (Thomas: Snakemake and the modules first): 9 of the 31 rows were launched, none was rerun, 22 were not launched. Every try is in `tests/pipelines/real/r26/results.jsonl`. Rows were launched in an order of expected success, not in plan order. Entries under `/scratch/tweber`: 11,383,659 before, 11,402,285 after (limit 13 million). Nothing deleted.

| n | pipeline | tries | result | min | last run |
|---|---|---|---|---|---|
| 345 | phac-nml/legiovue 0.4.2 | 1 | failed | 5 | `run_01MAXQS03Z7TVD8HYRQRKDKH8Q` |
| 346 | phac-nml/vira 2.0.0 | 1 | failed | 5 | `run_01MAXQSKHR6PMVJCPEARXR7JSF` |
| 347 | sanger-tol/busco 0.3.5 | 1 | failed | 35 | `run_01MAXQTTQPNKT4KF6J1RZ5YYNC` |
| 348 | sanger-tol/sequencecomposition 1.3.0 | 1 | failed | 25 | `run_01MAXQWNET5GGVD813SNRZ8SBB` |
| 349 | sanger-tol/ensembldownload 3.0.0 | 1 | failed | 26 | `run_01MAXQWT2F9MS3TDC0W5MPSFQZ` |
| 350 | genomic-medicine-sweden/nallorefs 0.5.1 | 1 | failed | 9 | `run_01MAXQWYVSQ4GH4PTBBNVYXVRY` |
| 351 | genomic-medicine-sweden/metaval 1.0.0 | 1 | failed | 35 | `run_01MAXR2P7NJD5DPCY5YHK0TB29` |
| 352 | rki-mf1/omnifluss v0.4.1 | 1 | failed | 3 | `run_01MAXR2SHDB1QWNYK3GHJ8N5P5` |
| 354 | CDCgov/mva v2.5.0 | 1 | failed | 14 | `run_01MAXR86KFY91EH7KXM0WY7SJ9` |

**Greens.** None.

**Why they failed, and the next try.**

- **Spectio's fetch limit:** `legiovue` and `vira`, `location: not fetched: timed out after 300 s`. A second try, or a longer fetch limit; which of the two is enough is [to be validated].
- **Cluster:** `sequencecomposition` and `ensembldownload`, a SLURM job ended `NODE_FAIL`. A plain second try.
- **Site:** `busco`, `Cannot reach https://busco-data2.ezlab.org` from a compute node. Give BUSCO a lineage folder downloaded beforehand [to be validated].
- **Our launch values:** `omnifluss`, `input` is required and its `test` profile sets none: give the input of the pipeline's own test data [to be validated]. `mva`, `--platform` is required and its `test` profile does not set it: add the parameter.
- **Too large for a test:** `nallorefs` downloads human reference files (gnomAD and others); one download also stopped with `.command.run: Permission denied`, cause [to be validated].
- **Pipeline code or its data:** `metaval`, `EOFException` when `countFastq` reads a read file at `workflows/metaval.nf` line 298 (an empty or cut gzip file [to be validated]).

**Not launched.** 341 viralintegration, 342 circdna, 343 hgtseq, 344 hicar, 353 omnifluss_downstream, 355 mycosnp-nf, 356 tick_surveillance, 357 walkercreek, 358 createpanelofnormals, 359 rnadeseq, 360 ear, 361 curationpretext, 362 genomenote, 363 blobtoolkit, 364 genomeassembly, 365 metagenomeassembly, 366 raw-reads-analysis-pipeline, 367 mgnifams, 368 CHAMPAGNE, 369 genepal, 370 fetchdatairidanext, 371 ngsqi-spores. Their values in `r26/plan.yaml` stand.

Round 26 greens: NF 90, SMK 60

### Round 24 results

!!! info "2026-12-29 · `login1`, partition `htc-el10`, account `datasci` · Snakemake 9.27.2 and 9.16.1 · rows of `r24/plan.yaml`, driver `rounds/drive_plan.py`, 10 workers, 12 h per row"
    New whole Snakemake pipelines, from about 09:00 CET. Every try is in `tests/pipelines/real/r24/results.jsonl`. Server settings changed before the round: `--cores 16` added to the Snakemake arguments, and `git-lfs`, `bamutil`, UCSC tools and `nanoasv` put on the server's `PATH`. Entries under `/scratch/tweber`: 13,344,131 at the count, 13,451,935 after cleaning (20 work folders, 15 environments, with `scratch_clean.py`), 13,860,069 before 401 was launched (limit 14 million). Package lists are pinned per row in `engine_packages` where the unpinned ones had no wheel for Python 3.14.


Each green was checked in its run's `.spectio/head.out` (all steps done). Causes of the reds:

- **Tool crash on the node:** 385, `bcftools isec` segmentation fault (`compare_to_ctrl`); 397, `sambamba markdup` floating point exception (as row 32 of round 25); 399, `sambamba index`, the same exception, 66 of 141 steps (first try: `peppy` missing).
- **Libraries newer than the pipeline expects:** 388, notebooks fail with `AttributeError` (`starmap`, `_resolve_method_with_cache`); 400, `AttributeError` inside `jsonschema` when the config is validated, twice (the pin in `engine_packages` did not reach the engine's own `jsonschema`); 403, `snakemake.utils.validate` raises "Update not allowed with duplicate indexes" (the pipeline pins `pandas` 1.3.3).
- **What the run folder does not get (Spectio):** 384, the config is validated without the defaults that `common.smk` loads, and with them given as parameters the files prepared in the checkout's `resources/` are not in the run folder; 387, the parameters file, `.test/workflow` and the other symlinks are not carried over, then `MissingInputException`; 394, `PYTHONPATH=src` set by the Snakefile does not reach the job (`No module named 'agentic_clinical'`).
- **Stale test configuration:** 393, `KeyError 'genome'`.
- **Output written beside the code:** 396, the script writes under its own folder in the checkout, not in the working directory.
- **Memory, then a hang:** 389, `genomics_db_import` out of memory at 200 MB; with 8000 MiB, `GenotypeGVCFs` made no progress for about 40 minutes and the run was cancelled.
- **No classified result:** 386, RepeatModeler found 59 families but wrote no `consensi.fa.classified`, which the rule requires.

**Not ended.** 402 was at 36 of 49 steps, building the `pangolin` environment, at about 14:45 CET, when `login1` could no longer be reached from the driver's machine. It is not counted.

**Not launched.** None: all 23 rows were started. A count before 402 and a second cleaning (7 work folders, 11 environments, none failed) kept the files under the limit.

**Worth a second try:** 384 and 387 (once the run folder gets the prepared and linked files), 394 (the job needs `PYTHONPATH`), 400 and 403 (an engine environment with the `jsonschema` and `pandas` of their time).

Round 24 greens: NF 90, SMK 69

### Round 28 results

!!! info "2026-12-29 · `login1`, partition `htc-el10`, account `datasci` · Snakemake 9.27.2 and 9.16.1 · rows of `r28/plan.yaml`, driver `rounds/drive_plan.py`, 10 workers"
    Second tries of red Snakemake pipelines with a known fix. 19 of 22 rows were started; every ended try (20) is in `tests/pipelines/real/r28/results.jsonl`. No pipeline code was changed. Server settings changed for the round: a new engine environment with Snakemake 9.16.1 on Python 3.11, and `OPENBLAS_NUM_THREADS=1` for the engine. Files under `/scratch/tweber` at the start: 6,245,262 (limit 14 million).

**Green (2):** 14 `ImagoXV/NanoASV` (22 of 22 steps) and 26 `metagenlab/MeSS` (23 of 23 steps). Both were checked in the run's output.

Causes of the reds:

- **Tool not there:** 33, rules that have a container only (`genmap`, RepeatModeler, `bam clipoverlap`); 34, the VEP environment lacks `List::MoreUtils`; 238, `cannot import name 'snakemake'` from `snakemake.script`; 6, `No module named 'snakemake'` in `--list-rules` (not investigated).
- **Environment:** 206, `deseq2.yaml` does not build from the shared package cache, twice; 132, `__future__` cannot be imported by `bwa_mem`, again with a fresh environment; 215, `salmon` is newer than the command (`--libType`).
- **Tool crash on the node:** 216 and 219, `sambamba sort` floating point exception.
- **Cluster or outside service:** 237, `sbatch: Unable to open file assigned`, then two `NODE_FAIL` jobs; 218, the snpEff database download fails.
- **Resources:** 113, out of memory in `ganon_build_groups`, then failing piped group jobs; 266, a time limit and an out of memory; 39, a time limit and a failed index build at 1000 MB.
- **Refused launch (Spectio):** 2, a parameters file inside the pipeline.

**Not ended when the round was closed (about 22:15 CET).** 39 (second try, 68 of 76 steps), 244 (36 of 50) and 258 (18 of 26). Their drivers write to `r28/` on the cluster; round 27 records them. They are not counted.

**Not launched.** 114 (needs `numpy<2`, which the SLURM executor plugin excludes), 228 (needs Chromium), 236 (needs a separate server restart).

Round 28 greens: NF 90, SMK 71

### Round 27 results

!!! info "2026-12-29 · `login1`, partition `htc-el10`, account `datasci` · Snakemake 9.27.2 and 9.16.1 · rows 421 to 437 of `r27/plan.yaml`, driver `rounds/drive_plan.py`, 10 workers"
    First tries of the Snakemake candidates that round 24 left. 16 of 17 rows were started and all 16 ended; every try (19) is in `tests/pipelines/real/r27/results.jsonl`. No pipeline code was changed. The first eight rows failed at start-up; after that, a second try or a new launch was made only after `snakemake -n` passed in a SLURM job. Data steps documented by the pipelines were done in the server's cache (`gzip` of the test data for 422, the reference for 429). Files under `/scratch/tweber`: 6,245,262 before, 9,002,153 near the end (limit 14 million). About one hour.

**Green (4):** 422 `biodiversitydata-se/amplicon-multi-cutadapt` (second try, 36 of 36 steps), 423 `metagenome-atlas/metagenome_instrain` (10 of 10), 434 `mtinti/myBarcode-Seq` (13 of 13) and 437 `suvrathaprasad/dN-dS-Snakemake-pipeline` (106 of 106). Each was checked in the run's output.

**What the greens show** (server database, read-only). All 4 record the exact commit. None shows its tasks in a stage (0 of 13, 10, 36 and 106 tasks). The recorded parameters are empty (`{}`) for all 4.

Causes of the reds:

- **Environment (the versions solved today no longer work):** 425, no `pkg_resources` for `multiqc`; 426, `numpy.typing` has no `NDArray`; 428, `tensorflow-estimator` 1.13 is not in the channels; 429, pandas refuses `squeeze` (with an older pandas, the workflow asks for a BAM file that no rule makes); 431, `setuptools==52.0.0` is not in the channels; 432, `peppy` is missing, then `KeyError: 'seqkit_rmdup'` in the test configuration; 436, `multi_qc` raises a `TypeError` on `None | type` (76 of 78 steps).
- **Engine version:** 427, `Resources` has no `from_mapping` on 9.27.2. On 9.16.1 the dry run needs 18 cores for a piped group.
- **Tool crash on the node:** 424, Mantid stops with `free(): invalid pointer`.
- **Pipeline:** 421, `KeyError: 'structure'` in a module taken from another repository's `main`; 435, `ChildIOException` in the `format_starsolo` job (not investigated).
- **Data:** 430, the Snakefile reads example data that is not shipped.

**Spectio gaps seen.** A launch cannot pass `--set-threads` (427). A `resources/` folder at the root of the pipeline is not in the run folder when no working directory is set (first try of 431). A parameters file behind a link is refused (first try of 428). Python packages added for the engine are also seen by the Python of the rule environments (433).

**Not launched.** 433 `cuspuk/workflow_cgMLST_outbreaks`: it needs `peppy`, then an older pandas, and that engine package breaks the server's conda.

**Left running from round 28.** 39, 244 and 258 had not ended. Round 29 records them. They are not counted.

Round 27 greens: NF 90, SMK 75

### Round 29 results

!!! info "2026-12-29 → 30 · `login1`, partition `htc-el10`, account `datasci` · Nextflow 26.04.9 and 25.10.4 · rows of `r29/plan.yaml`, driver `rounds/drive_plan.py`, at most 7 runs counting round 28's"
    The Nextflow rows round 26 left. It stopped launching once Nextflow reached 100 (`STOP` file). Every try (22) is in `tests/pipelines/real/r29/results.jsonl`. No pipeline code was changed. Files under `/scratch/tweber`: 9,002,153 before, 9,044,349 near the end (limit 14 million). About three and a quarter hours.

**Green (13):** `nf-core/hgtseq` (second try), `nf-core/circdna` (second try), `EBI-Metagenomics/raw-reads-analysis-pipeline` (second try), `phac-nml/fetchdatairidanext`, `qbic-pipelines/rnadeseq` (one task, the DESeq2 report), `qbic-pipelines/createpanelofnormals`, `nf-core/viralintegration`, `sanger-tol/curationpretext`, `nf-core/hicar` (the pipeline ignored one failed step, `CIRCOS_PREPARE`, and says it completed with errors), `sanger-tol/blobtoolkit`, `sanger-tol/sequencecomposition`, `sanger-tol/metagenomeassembly` and `rki-mf1/omnifluss`. Each was checked in the run's own log.

**Fixes of the second tries** (launch values only): 343, our own samplesheet with the columns `input1`, `input2` (the upstream test sheet now has other columns); 366, the required `samplesheet` parameter with the repository's test reads; 342, a 4 h limit per job. Rows 342 and 356 asked for 3 or 4 days per job, so SLURM never started them before the maintenance of 1 January; both runs were cancelled and relaunched. After the first launches, the driver's `nfcore_custom.config` also capped jobs at 12 h.

**What the greens show** (server database, read-only). All 13 record the exact commit. 11 show every task in a stage (not `fetchdatairidanext`, not `rnadeseq`). None records the parameters used: the server was not updated (see below).

Causes of the reds:

- **Cluster:** 349 `ensembldownload`, the genome download job ended in `NODE_FAIL`, as on the first try.
- **Network:** 347 `busco`, `busco-data.ezlab.org` did not answer, from `login1` or from the Mac, so the lineage could not be fetched beforehand.
- **Pipeline, needs a change upstream:** 356 `tick_surveillance`, `bin/install_R_packages.R` is not executable in the repository (exit 126).
- **Our launch values:** 354 `mva`, `--organism` is also required. 364 `genomeassembly`, a job asked for more memory than a node has.

**Spectio gaps seen.** Cancelling a run left 19 pending SLURM jobs after its head had ended (356). A run whose jobs cannot start before a reservation waits with no warning. The image pre-pull asked `docker.io` for images of a row that set `apptainer.registry = 'quay.io'` (343) [to be validated].

**Server not updated.** The update to #556 needs a moment with no active run, and there was none. It is still to do.

**Left running.** 367 `EBI-Metagenomics/mgnifams` (`run_01MB25GKG8S2XC79XFMGVPT05Z`) and, from round 28, 258 `PathogenPhyloFlow` (`run_01MB1D8GPK4HZT9NSSRFVSKEFN`). Neither is counted. From round 28, 39 `cut_and_run` failed and 244 `bwa-gatk-fasttree-smkwf` reached the driver's time limit.

**Not launched.** 345, 346, 353, 355, 357, 360, 362, 368 and 369.

Round 29 greens: NF 103, SMK 75

### Round 30 results

!!! info "2026-12-30 · `login1`, partition `htc-el10`, account `datasci` · Snakemake 9.27.2 · rows 441 to 463 of `r30/plan.yaml`, driver `rounds/drive_plan.py`, 10 workers"
    First tries of 23 Snakemake pipelines never run here. 22 were launched. Every try is in `tests/pipelines/real/r30/results.jsonl`. No pipeline code was changed. All 22 passed `snakemake -n` in a SLURM job before the launch. Files under `/scratch/tweber`: 9,044,349 before, 10,366,456 near the end (limit 14 million). About two and a half hours.

**Green (14):** `MasterChief1O7/snakemake_pro-cap_pipeline`, `die-lab/SmithHunter2`, `AnandPadmarajan/Faba-Bean-RNAseq-Snakemake`, `NIBIL401/ngs-variant-calling-pipeline`, `dlagunasantof/nanopore-rnaseq-snakemake`, `ajjackson/tosca_slice_workflow`, `challagandla/oracle-scrna-seq`, `genellejenkins1/genomics-ngs-pipeline`, `adamfreedman/GradientForestMultiSpecies` (second try), `hasibulhossainsau-netizen/Let_it_flow`, `ljudevitluka/ReCuBD`, `julianzaugg/korv-subtyping-pipeline`, `jma1991/arrays` and `GoekeLab/bioinformatics-workflows`. Each ends with every step done in Snakemake's own log.

**Fixes made before or between tries** (launch values and test data only):

- Engine packages: `namedtuple_table` (447), `snakemake-storage-plugin-cached-http` (455), `pandas`, `matplotlib`, `tabulate` (457).
- Absolute paths to the reference files in the server's cache (460): a `resources/` folder at the root of the pipeline is not in the run folder.
- Test data made or downloaded in the server's cache, as each pipeline documents (443, 444, 449, 450, 452, 453, 454, 456). For 454, the paths in the generated sample sheet were made relative.
- A shorter time limit for the long jobs of 451: two days per job could not start before the maintenance of 1 January.

**What the greens show** (server database, a copy). All 14 record the exact commit. 5 show every task in a stage: pro-cap, `SmithHunter2`, `oracle-scrna-seq`, `GradientForestMultiSpecies` and `arrays`. The other 9 do not: no stage for `Faba-Bean-RNAseq-Snakemake`, `bioinformatics-workflows`, `ngs-variant-calling-pipeline`, `tosca_slice_workflow`, `genomics-ngs-pipeline` and `Let_it_flow`; some tasks outside any stage for `nanopore-rnaseq-snakemake` (12), `korv-subtyping-pipeline` (5) and `ReCuBD` (3). None records the parameters used: the server was not updated.

Causes of the reds:

- **Environment:** 448 `spectrseqtools-evaluation`, after two tries stopped by a missing configuration key, its conda environment could not be created; 458 `rnaseq.analysis`, the `deseq2` environment could not be created.
- **Data:** 453 `ProstaGene`, one rule needs GEO files to download by hand. The pipeline's CI runs only some targets, so nothing partial was run.
- **Pipeline:** 455 `GeneticRiskAndTADs`, a `papermill` notebook ends in `SyntaxError` (4 tasks succeeded).

**Spectio gaps seen.** A launch does not read the `configfile` list of a repository's `profiles/default` (448; that our `--configfile` overrides it is inferred). A root `resources/` folder is not mirrored when no working directory is set (460). 462 `TBGenoPipe` was refused at launch: "the pipeline's files cannot be read: not JSON or YAML this server reads". 454 `bdb-rnaseq` refuses a path outside its project root, and the launch configuration is written in the run folder [to be validated as the cause].

**Server not updated.** Runs were still active. It is still to do, before 31 December 12:00.

**Left running.** 446 `snakemake-reference-genomes` (`run_01MB2CSF6A3CZTJ0M7CXDZAG7P`, an NCBI download hit its 2 h limit and was retried), 452 `R-ODAF` (`run_01MB2D5WYFZPXS69Y8JJB4EPWR`, quantification) and, from round 28, 258 `PathogenPhyloFlow`. None is counted. From round 29, 367 `mgnifams` ended: it failed on the missing `--hhdb_path` (our launch values).

**Not launched.** 459 `BDB-Genomics/bdb-atacseq` asks for a license key from its author. It was not worked around.

Round 30 greens: NF 103, SMK 89

### Round 32 results

!!! info "2026-12-30 · `login1`, partition `htc-el10`, account `datasci` · Snakemake 9.27.2 and 9.16.1 · rows of `r32/plan.yaml` and `r35/plan.yaml`, driver `rounds/drive_plan.py`, at most 10 live runs · server at #556"
    The launches of rounds 32 and 35, allowed by Thomas on 2026-12-30 (inbox #292). All have ended. Every try is in `r32/results.jsonl` and `r35/results.jsonl`. No pipeline code was changed.

**Green (13), every step done in Snakemake's log:** `Javannio/aedes-variant-calling`, `altintasali/GTFforge`, `MPUSP/snakemake-bacterial-rnaseq-processing`, `niekwit/smallRNA-seq` (84 steps; before, one rule only), `snakemake-workflows/cyrcular-calling`, `isaacvock/PROseq_etal`, `logsdon-lab/Snakemake-NucFlag`, `milesroberts-123/snake-mk`, `leightonpayne/mmseqs-cluster`, `tbooth/pod5_by_pore`, `snakemake-workflows/rna-seq-xengsort`, `sanjaynagi/rna-seq-pop`, `DavideBrex/SpikeFlow`.

**What the greens show.** These are the first greens on the updated server. The first 12 record the parameters used, the exact commit and the graph. 8 record everything. The other 4 (`aedes-variant-calling`, `NucFlag`, `snake-mk`, `pod5_by_pore`) have only "All steps": nothing in the pipeline groups its rules.

**Nextflow control.** `phac-nml/gasnomenclature` succeeded first without its parameters: the server still used the copy of `nf-spectio` unpacked on 8 December, because the plugin's version had not changed. With that copy set aside, a second run records them. Fixed in #557.

**Fixes between tries** (launch values, engine and compute settings only):

- The first launches used an older version of the plan, and 7 rows failed at start-up. The plan is corrected here.
- Configurations prepared outside the pipeline were sent as launch values: Spectio refuses a config file outside the pipeline.
- Memory: `PROseq_etal` and `aedes-variant-calling` (`fastp`), `xengsort` (its own rules asked for 493 MB).
- Conda versions set by compute profile, each with its own environment folder: `xengsort` 2.2.0, Python 3.12 for `pod5_by_pore`.
- `SpikeFlow`: 32 GB by default, then `deeptools` below 4, whose version 4 refuses the pipeline's BED file.
- `rna-seq-pop`: its landing page copied into `.test`, as the pipeline's own CI does.

Causes of the reds:

- **Environment:** `GAVISUNK`, `AmpSeeker` and `NodeRAD`, the version that would fix them conflicts with the environment file; `rnaseq.analysis`, a post-link script fails.
- **Pipeline or tool version:** `dna-seq-mtb` (`varlociraptor` refuses the formula), `tucca-rna-seq` (design formula), `WeavePop` (`repeat_modeler`), `RDscan` (a wrapper's `TypeError`).
- **Pipeline script:** `mirflowz`, 57 of 60 steps: `merge_tables.R` refuses its own options, as in round 14.
- **Memory:** `mikropml`, `find_feature_importance` was killed. The try with 40 GB failed too; the cause was not traced further.
- **Late tries:** `rna-seq-kallisto-sleuth`, `goatools_go_enrichment` and `diffexp_datavzrd` failed again with an older `pandas`; `3t-seq`, first stopped by the missing Python package `rich`, then, with it, by `trimmomatic: command not found` in its jobs and sample sheet errors (`Missing 'filename'`); not traced further.
- **Cause not found:** `species-quantification` (`kraken2_build`, empty log), `RiboSnake` (a sample sheet missing in the jobs).

**Spectio gaps seen.** A partial configuration was refused although Snakemake completes it (fixed in #557). A dry run outside Spectio does not check Spectio's own launch rules: 5 rows passed it and were then refused.

**Files under `/scratch/tweber`:** 14,388,666 at about 11:45, above the limit of 14 million. After the approved clean-up at 15:03 (121 work folders of recorded runs, 504 conda environments, their package lists saved): 5,387,994.

Round 32 greens: NF 103, SMK 102

### Run pages read in a browser

!!! info "2026-12-30, 21:30 · the corpus server on `login1`, updated to #560 · ten green runs per engine, every tab, headless browser"
    All 998 runs are in the list. The 20 pages open, on every tab, without an error message.

**Found:** on 7 of the 10 Snakemake pages the engine's log answered `404`. These runs have a `workdir` (`.test` for example): Snakemake runs there and writes its logs there, and Spectio looked only at the top of the launch directory. The logs of single jobs were shown as absent for the same reason, and a failed job had no log lines to show.

**Fixed when the page is read**, so older runs gain it without a new launch: the engine's log, the jobs' logs, the log lines of a failed job, a job's output files and its benchmark file.

**Controls on the updated server:** `phac-nml/gasnomenclature` (10 of 10 tasks) and `milesroberts-123/snake-mk` both succeeded.

### Round 35 results

!!! info "2026-12-30 · `login1`, partition `htc-el10`, account `datasci` · lot G3-R31-SMK · `r35/plan.yaml` · nothing was launched"
    Older runs recorded, the second tries planned and dry-run, and the cluster server updated. Starting a launch driver waits for the answer to inbox #292, so no round 35 row was run and no green was gained. No pipeline code was changed.

**Older runs.** 446 `snakemake-reference-genomes` failed, 258 `PathogenPhyloFlow` reached its time limit and 452 `R-ODAF` failed. All three are in `history.jsonl` and `r35/older-runs.jsonl`.

**Plan** (`r35/plan.yaml`, 16 rows). Five second tries (rows 425, 426, 432, 436 and 458, one named fix each) and the 11 rows of round 32 that need a server change. The rows left out are named in the file, with the reason.

**Dry run only** (`snakemake -n` in SLURM jobs):

- 13 rows pass with the plan's values.
- 609 `dna-seq-gatk-variant-calling` passed only with pandas 2.3.3, which does not fix its cause. The planned pandas 1.5.3 needs an older engine Python and was not tried.
- 608 `VIPERA` fails on a missing key `PATHOGEN`; 615 `benson1231/snakemake-rnaseq` fails because its index is not made.
- A dry run builds no environment. The conda pins and the separate package cache are not checked, and their compute profiles were not created.

**Server updated** with no live run: the three wheels built from this branch (it has #556), and `nf-spectio` rebuilt on `login1` against Nextflow 26.10.4. The Snakemake logger module comes with the `spectio` wheel. A database snapshot (`db-snapshots/spectio-20261230-preupdate.db`, mode 600) and the former environment (`r35/venv-before`) are kept for a rollback. The server answers, and a past run's record now carries `params` and `not_recorded`. **Not checked:** no run was started on the new version, so neither engine bridge is verified and the two small greens per engine were not relaunched.

**Completeness.** Round 35 has no new green, so `greens.py --complete` has nothing to report.

Round 35 greens: NF 103, SMK 89

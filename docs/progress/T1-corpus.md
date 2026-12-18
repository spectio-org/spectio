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


## Image pull as a SLURM job (2026-12-18)

On a SLURM environment the image pre-pull now runs as one job on a compute node (api §5.4, *Built 2026-12-18, pull job*). It was measured on login1 with the inputs of round 7 and an empty image cache. Details are in [the pull job note](../research/pull-job-2026-12-18.md).

| Pipeline | Images | Pull job | Head on login1 (round 7) |
|---|---|---|---|
| scrnaseq | 16 | 16/16 in 70 min | ~7 h 10 min (11 pulled) |
| viralrecon | 39 | 32/39 in 4 h, then the 4-h cap | ~7 h 40 min (31 pulled) |
| mag | 60 | 11/60 in 2 h 06 min, then out of memory (fixed) | cancelled after 5 |

The pull is faster per image on a compute node, but image-heavy pipelines still need more than 4 h, so the cap and what a timed-out job does are open ([inbox #214](../reviews/inbox.md)).

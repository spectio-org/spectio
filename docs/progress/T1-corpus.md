# T1 · The corpus, run through Spectio on the login node

!!! info "Run 2026-12-08 on `login1.cluster.embl.de` · Spectio from `feat/corpus-j` (`autopilot/integration` at `876d3af5`) · SLURM executor, Apptainer and conda · 10 Nextflow runs of 7 nf-core pipelines (5 succeeded, on 4 pipelines), 7 Snakemake runs of 5 pipelines (none succeeded) · one Spectio bug fixed, six issue drafts"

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

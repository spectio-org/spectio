# Images and environments: pull off the login node, keep the disk clean (2026-12-18)

Question (Thomas, 2026-12-18): can the image pre-pull run on a compute node, pull images as they are needed, and clean up after itself, with the container and conda caches on temporary storage? **Status: research, nothing built.** It follows rank 3 of [corpus failure patterns](corpus-failure-patterns-2026-12-18.md) and item 1 of "What round 7 teaches" on the [T1 corpus page](../progress/T1-corpus.md).

## Summary

- **Recommended:** a **pull job** on a compute node pulls the run's images one at a time into the per-user image cache, reports "n of m images", and only then starts the engine. Apptainer's layers and build files go to the job's node-local temporary directory and disappear with the job; only the final SIF images stay, in the cache, for the next runs.
- **Not recommended as the default:** `apptainer.ociAutoPull`. It moves pulls to compute nodes for free, but every task then converts its image itself, and Apptainer warns against parallel conversions in one cache unless the file system has atomic rename.
- **Clean as we go:** layers on node-local temporary storage (gone at job end), conda package tarballs likewise, SIF images and conda environments kept in per-user caches with an age-and-size cleanup, and the run's work directory deleted on success only when the user asks (it removes Resume).

## What the engines do today (sources)

| Fact | Source |
|---|---|
| Nextflow resolves a task's image **per task**, when the task's container is resolved, not for all images at start; for Apptainer it computes the cache path with `ApptainerCache.getCachePathFor` | [TaskRun.groovy](https://raw.githubusercontent.com/nextflow-io/nextflow/master/modules/nextflow/src/main/groovy/nextflow/processor/TaskRun.groovy) `getContainer` → `containerInfo` → `resolveImage`; [ContainerHandler.groovy](https://raw.githubusercontent.com/nextflow-io/nextflow/master/modules/nextflow/src/main/groovy/nextflow/container/ContainerHandler.groovy) `createApptainerCache` |
| With `apptainer.ociAutoPull`, OCI images "are pulled and converted to the SIF format by the Apptainer run command, instead of Nextflow" (Nextflow 24.04+); `ContainerHandler` then returns the `docker://` name as is, so Nextflow's `cacheDir` is not used | [apptainer scope](https://docs.seqera.io/nextflow/reference/config/apptainer); ContainerHandler.groovy (`startsWith('docker://') && config.canRunOciImage()`) |
| Apptainer caches "SIF container images generated from remote sources, and any OCI/docker layers used to create them", in `$HOME/.apptainer/cache` unless `APPTAINER_CACHEDIR` is set | [Apptainer build environment](https://apptainer.org/docs/user/latest/build_env.html) |
| "If you are not certain that your `$HOME` or `APPTAINER_CACHEDIR` filesystems support atomic rename, do not run Apptainer in parallel using remote container URLs. Instead, use `apptainer pull` to create a local SIF image." Cache directories "cannot be shared across users" | same page |
| `apptainer cache clean` cleans the whole cache by default; `--days` removes entries older than N days, `--type` picks `library, oci, shub, blob, net, oras` | [cache clean](https://apptainer.org/docs/user/latest/cli/apptainer_cache_clean.html) |
| Nextflow `cleanup = true` deletes "all files associated with a run in the work directory when the run completes successfully", and "will prevent the use of the resume feature" | [unscoped options](https://docs.seqera.io/nextflow/reference/config/unscoped) |
| Snakemake: `--apptainer-prefix` (where images go), `--conda-prefix`, `--conda-cleanup-envs`, `--conda-cleanup-pkgs {tarballs,cache}`, `--container-cleanup-images` ("Remove unused containers") | [Snakemake CLI](https://snakemake.readthedocs.io/en/stable/executing/cli.html) (read through a summary past the page's first half **[to be validated]** verbatim) |
| Snakemake 9.27.2 pulls its images one after the other in its main process, before scheduling | [api §5.4](../specs/api-and-data-model.md#54-environments-001), `DAG.pull_container_imgs` |
| Spectio today: per-user image cache, sequential pre-pull by the head on the login node, blob cache `<image cache>/.blobs` | [api §5.4](../specs/api-and-data-model.md#54-environments-001), built 2026-12-10 |

## Options

| Option | Off the login node | As needed | Disk left behind | Risk |
|---|---|---|---|---|
| Today: head pre-pulls, sequential | no | no, all first | SIFs + blob cache in the image cache | hours on a loaded login node, invisible ("queued") |
| `ociAutoPull` | yes, each task | yes | SIFs and layers in `APPTAINER_CACHEDIR` | parallel conversions of one image by many tasks; safe only with atomic rename **[to be validated per site]**; no "n of m" |
| **Pull job** (recommended) | yes, one job | per run, in pipeline order | SIFs only; layers in node-local tmp, gone with the job | one more SLURM job to wait for; its queue time adds to the run |
| Pull job + start early | yes | yes: the engine starts once the first stage's images are in | as above | the head may pull a missing image itself, the old login-node path; needs a wait or a lock **[to be designed]** |
| Shared read-only library (admin) | n/a | n/a | one copy per site | needs a service account and storage from IT (api §5.4 "Later") |

## Recommended design (proposal)

1. **Pull job.** For a Nextflow launch with Apptainer (not `module run`, not Resume), the head runs `nextflow inspect` as today, then submits one SLURM job that pulls the missing images with `apptainer pull`, one at a time, in pipeline order, into the per-user image cache under the names Nextflow looks for. The head waits for it, then starts the engine, which finds every image and pulls none.
2. **Temporary storage.** Inside the pull job: `APPTAINER_CACHEDIR` and `APPTAINER_TMPDIR` point to the job's node-local temporary directory (the SLURM job's `TMPDIR`), so layers and build files vanish with the job; only the SIF is moved (renamed from a temporary name, as today) into the image cache. `APPTAINER_TMPDIR` is Apptainer's build temporary directory **[to be validated on the build environment page]**.
3. **Progress.** The pull job writes one event per image; the run shows a "Preparing: n of m images" step instead of "queued".
4. **Conda, the same way.** One per-user environment cache (Nextflow `conda.cacheDir`, Snakemake `--conda-prefix`, already the software cache for Snakemake), package tarballs in the job's temporary directory (`CONDA_PKGS_DIRS`) **[to be validated]**, and Snakemake's `--conda-cleanup-pkgs tarballs`.
5. **Cleaning the caches.** A cache entry not used for N days is removed, and the cache has a size cap: `spectio doctor` shows both sizes, and a cleanup command removes old entries (for the blob cache, `apptainer cache clean --days N`). File access times may be off on cluster file systems, so Spectio records last use itself **[to be validated]**.
6. **Work directory.** A launch option "Delete intermediate files when the run succeeds" sets Nextflow `cleanup = true`. It is off by default, because it removes Resume.

## Open questions

- The site's scratch purge policy and whether the image cache should live there (a purge removes images, which are then pulled again: safe, only slower). Site facts stay outside this repository.
- Whether the pull job's queue wait is shorter than a login-node pull on a typical day; one timed run settles it.
- Whether the shared file system supports atomic rename, which decides if `ociAutoPull` could ever be a safe option for some sites.

## Evaluation (to discuss, nothing decided)

Thomas, 2026-12-18: « à discuter et évaluer ». Scores 1 (poor) to 3 (good). Evidence: rows 66, 85, 87, 88, 90, 93, 97 of the [T1 corpus page](../progress/T1-corpus.md) (pre-pulls of 3 to 7 h; mag cancelled after 3 h 40 with 0 of 60 images) and the sources above.

| Criterion | A. Today (head pre-pull) | B. `ociAutoPull` | C. Pull job | D. Pull job + early start | E. Admin library |
|---|---|---|---|---|---|
| Login node unloaded | 1 | 3 | 3 | 2 (missing image falls back to the head) | 3 |
| Time to green, image-heavy run | 1 (hours) | 2 (parallel, but each task converts) | 2 (sequential, on a free node) | 3 | 3 |
| Visible progress ("n of m") | 1 (none today) | 1 | 3 | 3 | n/a |
| Local disk left behind | 2 (SIF + blobs) | 1 (layers per task in the cache) | 3 (SIF only) | 3 | 3 |
| Correctness risk | 3 (built, tested) | 1 (parallel conversions; atomic rename unknown) | 3 | 2 (needs a wait or lock) | 3 |
| Works the same for Snakemake | 2 (it pulls in its main process) | 1 (Nextflow only) | 3 (same job, `--apptainer-prefix`) | 2 | 3 |
| Build cost | 0 | S (one config line) | M | L | outside Spectio (IT) |
| Depends on others | no | no | no | no | IT: service account, storage, `mksquashfs procs` |

**Reading.**
- **C is the best ratio.** It fixes the invisible wait and the login-node load, leaves only SIF images on disk, and covers both engines. Its one cost is the queue wait of one extra SLURM job, which round 7 measured in seconds for ordinary jobs (`T1 corpus`, "The finding").
- **D is C plus speed**, at the cost of the head pulling an image itself when the job is late, which reopens the login-node path. Worth it only if C's sequential pull stays the longest phase of a run. Measure C first.
- **B is cheap but blind.** One config line, no progress, and a correctness risk that depends on the site's file system. Keep it as an option a site may set in its compute settings, not a default.
- **E is the long-term answer** for a shared cluster (one copy per site), but it needs IT. It does not compete with C: the per-user cache still holds what the library lacks.
- **Disk hygiene is independent** of the choice: layers on the job's `$TMPDIR`, age-and-size cleanup of the caches, opt-in `cleanup = true`. It fits A today with no new job.

**Proposed order, if Thomas agrees:** (1) disk hygiene on today's pre-pull and the "n of m" progress (small, no new job); (2) C, measured on 3 image-heavy pipelines (mag, viralrecon, scrnaseq) against today's times; (3) decide D from that measure; (4) E when IT answers.

**Measured 2026-12-18** ([pull job note](pull-job-2026-12-18.md)): (1) and (2) are built. With C, scrnaseq pulled its 16 images in 70 min (about 7 h on login1 in round 7); viralrecon pulled 32 of 39 in 4 h and hit the cap; mag 11 of 60 in 2 h before `mksquashfs` ran out of memory (fixed). So (3): D is worth a lot of its own, after the cap and timeout handling of [inbox #217](../reviews/inbox.md).

**Questions for Thomas.**
1. Is one extra SLURM job per run acceptable (it shows in `squeue` under the user's name and account)?
2. Should the image cache stay on `/scratch` despite a purge (images re-pulled after a purge), or go to a group or project storage?
3. A cache size cap per user: which order of size (for example 50 GB, 200 GB)?

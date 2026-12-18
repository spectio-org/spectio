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

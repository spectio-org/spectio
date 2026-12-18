# Starting the engine while the pull job runs: design (2026-12-19)

Question (lot T1-START-EARLY, [inbox #217](../reviews/inbox.md) option D): can the Nextflow engine start once the first processes' images are in the cache while the pull job goes on, without the engine and the job pulling one image twice into the same cache? **Status: design note, nothing built, no cluster used.** It follows [image cache strategy](image-cache-strategy-2026-12-18.md) (option D) and [pull job](pull-job-2026-12-18.md) ("Is option D worth it?").

## Summary

- **The engine does not wait on a marker it does not know.** For an image missing from its cache, a Nextflow task pulls the image itself, under an advisory lock on `.<image>.lock` taken by the JVM. A pull job that only writes the final file, or only a marker file, does not stop that pull.
- **Pulling twice is not harmless, it can fail a task.** If the job lands the file while the engine is still pulling, the engine's `Files.move` onto an existing target throws and the task's image resolution fails (sources below).
- **Option (a) as worded in the brief** (the job holds the lock, the engine waits on it) **works only where advisory locks are shared between nodes.** The BeeGFS client's default is node-local locks.
- **Recommended design, (a′): the lock is taken on the head, not in the job.** The job pulls into a staging directory; a small *lander* in the head process (same node as the engine, so the same lock domain) moves each finished file into the cache while holding Nextflow's own lock file. Early start is then always correct: an image that is not landed yet is pulled by the engine, as today. Nextflow only; Snakemake pulls everything before scheduling and keeps option C.
- **Recommendation: do not build it now.** The pull job already brought the cold-cache wait to 35 min (viralrecon, 39 images). Option D would cut it to a few minutes, once, per cold cache. Keep (a′) as the design for when a pipeline of 60 images or more makes the wait the longest phase of real runs. Inbox #219.

## How a Nextflow task waits on its image (sources)

Read at nextflow-io/nextflow `master`, commit `7c8c68c2` (2026-12-19) **[line numbers drift with releases; the facts are what to re-check]**. Paths under `modules/nextflow/src/main/groovy/nextflow/` unless stated.

| Fact | Source |
|---|---|
| A task resolves its image when its container is first asked for (`getContainer`, also reached from `isContainerEnabled` and when the task bean is built), once per task (`cache0.computeIfAbsent`), through `containerResolver().resolveImage` | `processor/TaskRun.groovy:742-780`, `:845-846`; `processor/TaskBean.groovy:156` |
| For Apptainer with no `ociAutoPull`, that ends in `new ApptainerCache(config).getCachePathFor(image)`, which **blocks until the file is in the cache or the pull failed** | `container/ContainerHandler.groovy:79-84, 109-110`; `container/SingularityCache.groovy:334-340` |
| Inside one JVM a `LazyValue` per image makes one thread pull and the others wait: the engine never pulls one image twice by itself | `container/SingularityCache.groovy:321-323` |
| Order of checks in `downloadContainerImage`: the library dir, then **the cache file: if it exists, return it with no lock**, then take the lock and pull | `SingularityCache.groovy:221, 229, 234-243` |
| The lock is `new File("<cache>/.<name>.lock")`, a `FileMutex` with `timeout: pullTimeout`, message "Another Nextflow instance is pulling the … image … -- please wait the download completes", deleted in a `finally` | `SingularityCache.groovy:234-243` |
| `FileMutex` opens the lock file `rw` and loops on `FileChannel.tryLock()` every 100 ms until `timeout`, then throws; "it should NOT be used to synchronise … threads in the same JVM" | `modules/nf-commons/src/main/nextflow/file/FileMutex.groovy:36-100` |
| After getting the lock it **re-checks the target**: "an additional process that has waited for the pulling" returns the file without pulling | `SingularityCache.groovy:253-257` |
| The pull is `<binary> pull --name <name>.pulling.<millis> <url>` in the cache directory (a sibling of the target), then `Files.move(tmpFile, targetPath)`; on any exception the temporary file is deleted and the exception **rethrown** | `SingularityCache.groovy:205-207, 267-281` |
| The default `apptainer.pullTimeout` is 20 min: it limits the pull process and the wait for the lock | [apptainer scope](https://docs.seqera.io/nextflow/reference/config/apptainer) (read 2026-12-19); `SingularityCache.groovy:238, 291` |
| `Files.move` with no `REPLACE_EXISTING` throws `FileAlreadyExistsException` when the target exists | [`Files.move`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/nio/file/Files.html#move(java.nio.file.Path,java.nio.file.Path,java.nio.file.CopyOption...)) **[to be validated that it applies: `StandardCopyOption` is not passed at `:273`]** |

What follows from them:

1. **A job that finishes an image first makes a late engine pull fail.** The engine saw the target absent at `:229`, took the lock, pulled for minutes; the job's `os.replace` lands the target meanwhile; the engine's move at `:273` then throws and the task's image resolution fails. Whether that aborts the run or is retried by `errorStrategy` **[to be validated: the exception is not a task exit status]**. A rerun with Resume finds the image and goes on.
2. **The job landing second is harmless**: its `os.replace` (`prepull.py:169`) replaces a file the engine just moved; running tasks keep the old inode open (POSIX rename) and both files are the same image.
3. **The only wait Nextflow honours is the `tryLock` on `.<name>.lock`.** A lock file that merely exists, or a temporary `*.pulling.*` file, is not looked at: `RandomAccessFile(target, "rw")` opens an existing file, and `tryLock` succeeds when nobody holds the lock.
4. **Cross-node visibility of that lock is a file-system property.** Java's `tryLock` is an advisory file lock **[to be validated: on Linux a POSIX `fcntl` lock, the kind Python's `fcntl.lockf` takes]**. The BeeGFS client's default is `tuneUseGlobalFileLocks = false`: "application advisory file locks via flock() and fcntl() should be checked for conflicts on the local machine only" ([beegfs-client.conf](https://raw.githubusercontent.com/ThinkParQ/beegfs/master/client_module/build/dist/etc/beegfs-client.conf), lines 70 and 713-715, read 2026-12-19). Whether the site's mount sets it **[to be validated by the two-node test below]**; the note on the pull job names the shared `/scratch` as BeeGFS, and a lock taken by a job on one node is then invisible to the engine on the login node.

The pull job today: `prepull.pull` writes `.{name}.{pid}.tmp` and `os.replace`s it to the target (`runner/prepull.py:143-169`) and takes no lock; it skips an image whose file exists (`:139-142`). It is correct only because the engine starts after it.

## The three options

All three keep the head's own `nextflow inspect` list (`runner/headscript.py:694-800`) and pull in its order. That order is the order the processes are listed **[to be validated: it is not the execution order]**.

### (a) The job holds a lock file, the engine waits on it

The job takes `.<name>.lock` with `fcntl.lockf` for each image, pulls, lands, releases; the engine, asking for an image not yet there, blocks in `FileMutex` ("Another Nextflow instance is pulling…") and finds the file (`:253`).
- **Works only** where the cache's file system shares advisory locks between the compute node and the login node (point 4). Where it does not, the engine's `tryLock` succeeds at once and both pull: point 1.
- Where it does work it is the least code: the job side is `lockf` around `pull` (about 15 lines), the engine side is Nextflow's own wait.
- **Costs when it works.** The wait is bounded by `apptainer.pullTimeout` (20 min); one image of 22 min on a slow file system (pull job note, variant A) would time the engine out, so the launch must raise `apptainer.pullTimeout`. An image the job has not reached is pulled by the engine on the head, the login-node path to avoid; the engine does not wait for it, it takes the lock first and the job then skips it.
- **A killed job** releases its locks with its process, but leaves `.lock` files, which Nextflow ignores (it locks them again).

### (a′) The lock is taken on the head, by a lander (recommended design)

The head process and the engine run on the same node, so the lock domain is shared whatever the shared file system does.
1. The job pulls each image into `<cache>/.staging/<name>` (inside the cache directory, so the final move is a rename on one file system), writing a "n of m" event per image, as today.
2. In the head's relay loop (it already reads the job's output every 2 s, `prepull.RELAY_S`), the **lander** takes each finished staged file: `lockf` (non-blocking) on `<cache>/.<name>.lock`, the file Nextflow uses; if it cannot get it the engine is pulling that image, so it tries again on the next tick; with the lock, if `<cache>/<name>` exists it deletes the staged file, else `os.replace(staged, target)`; it touches the "used" mark and releases.
3. The engine sees the image absent (pulls it itself, as today) or present (uses it), or blocks for the milliseconds of the lander's move and then finds it (`:253`). **No path ends in a failed move**: the lander never writes the target while the engine holds the lock, and the engine never holds the lock while the target exists unless it pulled it.
4. **Start gate.** The head starts the engine when the first K images are landed or the job has run T minutes, whichever is first (proposal: K = 3 or the whole list if shorter, T = 5 min). The gate affects speed only, never correctness: an image the engine reaches before the lander is pulled by the engine.
5. **Less duplicate work.** The lander writes the names the engine is pulling (an existing `.<name>.lock` younger than `pullTimeout`) to `<cache>/.staging/.engine`; the job reads it before each image and skips those. Optional, a pure optimisation.
6. **A failed, timed-out or cancelled job no longer fails a running engine**: it says "ran out of time at n of m" and the engine pulls the rest (already built for the case before the engine starts, `prepull._job_state`).
- Cost: the lander (about 60 lines) and its tests, the start gate, one new event. It is **Nextflow only**: Snakemake 9.27.2 pulls every image in its main process before it schedules ([api §5.4](../specs/api-and-data-model.md#54-environments-001), `DAG.pull_container_imgs`), so a Snakemake run cannot start early and keeps option C.
- Risks: Python's `lockf` and Java's `tryLock` must conflict (point 4: **[to be validated]**, a 20-line test); the engine and the head must share a node, true for the tmux head, false for a head that submits the engine to SLURM (a later mode, not built).

### (b) Nextflow's own pull, the job only warms the cache

The engine starts at once; the job pulls in order straight into the target, as today. The engine pulls what it needs first; the job skips what exists.
- **Point 1 applies with no mitigation.** The job landing an image the engine is pulling makes the engine's `Files.move` throw. The probability is the overlap of the two pulls, which is highest for the images the engine needs first and the job also reaches early.
- The cheapest to build (drop the wait) and the one to avoid.

### (c) One pull job per stage

A stage is the group of images for the processes that run one after another; the engine starts after the first job, later jobs go on.
- **A stage is not known.** `nextflow inspect` lists processes, not a schedule **[to be validated]**; stages would be a guess or a depth from the workflow graph.
- It has the same overlap as (b) at each stage boundary, plus a SLURM queue wait for every job, and one more line in the user's `squeue` per stage (inbox #213 question 1).
- It does not fix point 1. Combined with (a′) it only adds queue waits.

## Comparison

| | (a) job lock | **(a′) lander on the head** | (b) warm only | (c) job per stage |
|---|---|---|---|---|
| Image pulled twice into one cache | no, where locks are shared across nodes; yes on a node-local-lock file system | no pull is lost; at worst the image is pulled twice and one copy dropped | yes, and the engine's move can fail | yes, as (b) |
| Needs shared locks between nodes | **yes** | no (head and engine on one node) | n/a | n/a |
| Login node loaded by an image the job is late for | yes | yes (the old path, only for an image the engine needs before the lander has it) | yes | yes |
| Works for Snakemake | no | no | no | no |
| Build cost | S + a file-system probe | M | S | L |
| Fails a run | when the lock is not shared | no | possibly (point 1) | possibly |

## Savings, to size the choice

From the tuned job (pull job note, variant D: 54 s per image on average, 39 images in 35 min). The first three images take about 3 min; the engine could start then.

| Pipeline | Images | Wait before the engine today | With early start |
|---|---|---|---|
| viralrecon | 39 | 35 min (measured) | about 3 min |
| scrnaseq | 16 | about 15 min (the 54 s rate × 16; **not measured** after the tuning) | about 3 min |
| mag | 60 | about 1 h (**not rerun**) | about 3 min |

Saved once per cold cache; a warm cache pulls nothing. The gain counts only when the first processes are quick to start and the pipeline runs for much longer than the pull.

## Checks to run before a build (no cluster for the first)

1. **Lock compatibility**, on any Linux with a JDK: Python takes `fcntl.lockf(fd, LOCK_EX | LOCK_NB)` on a file; a JVM `new RandomAccessFile(f, "rw").getChannel().tryLock()` on the same file returns `null`. And the reverse.
2. **Cross-node locks** on the site's cache file system, only with a `cluster_ok` span: the same test with the holder in a compute-node job and the prober on the login node. This decides whether (a) is open at all.
3. **The failure mode of point 1**, on a small cache: an engine pull and a landing race on one image; read what Nextflow reports and whether the run goes on.

## What I did not verify

- Execution order versus the order of `inspect.json`; the line numbers on a released Nextflow (read on `master`); how an exception from the image pull ends a run; the `Files.move` semantics at `:273` on the cluster's Java.
- Whether the site's BeeGFS mount shares advisory locks.

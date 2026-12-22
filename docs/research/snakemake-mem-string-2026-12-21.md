# A memory override and the command a rule runs (2026-12-21)

Lot `G3-SMK-MEM-STRING`, after row 118 of [round 14](../progress/T1-corpus.md): `aln` declares `mem=4`, its shell reads `samtools sort -m {resources.mem}G`, and with a memory override the shell got `4.1 GBG`. The unit question (is a bare `mem` MB or GB?) is in [the unit evaluation](snakemake-mem-units-2026-12-21.md) and is not repeated here. Dry runs and source reading were done on 2026-12-22; no job was submitted.

## Short answer

| Snakemake | Is there a launch override that gives the job the memory and leaves `{resources.mem}` as declared? |
|---|---|
| 9.16.1 (also 9.16.0) | **Yes: `mem_mb`**, the key Spectio already writes for `mem_mib` |
| 9.27.2 | **No** form changes the request and keeps a bare `4`: the rule's own `mem=4` already reads `4 MB`. `mem_mb_per_cpu` changes the request without changing the string |

The override did not cause row 118's failure on its own. On 9.27.2, the same rule with **no** override gives `samtools sort -m 4 MBG`.

## 1. Dry runs

A stub rule with `resources: mem=4` and the shell `echo sort -m {resources.mem}G`, run with `snakemake -n -p -c1 --default-resources mem_mb=8192 --set-resources a:<form>`, Python 3.12.

| `--set-resources` | 9.16.1: `-m …` | 9.16.1: `mem_mb` | 9.27.2: `-m …` | 9.27.2: `mem_mb` |
|---|---|---|---|---|
| none | `4G` | 8192 | `4 MBG` | 4 |
| `mem=4096` | `4096G` | 8192 | `4.1 GBG` | 4096 |
| `mem=4GB` | `<TBD>G` | 8192 | `4 GBG` | 4000 |
| **`mem_mb=4096`** | **`4G`** | **4096** | `4.1 GBG` | 4096 |
| `mem_mib=4096` | `4G` | **8192** | `4.29 GBG` | 4294 |
| `mem=4` and `mem_mib=4096` | `4G` | **8192** | error: equivalent resources | |
| `mem=4` and `mem_mb=4096` | `4G` | 4096 | error: equivalent resources | |
| `mem_mb=4096` and `mem_mib=4096` | `4G` | 4096 | error: equivalent resources | |
| `mem_mb_per_cpu=4096` | `4G` | 8192 (not sent, §2) | `4 MBG` | 4 (not sent) |

9.16.0 gave the same rows as 9.16.1.

Two more stub rules on 9.27.2, one with `mem_mb=4000` and one with `mem="4GB"`, gave `4 GBG` with no override, and their `{resources.mem}` also followed every `mem`, `mem_mb` and `mem_mib` override.

**Why.**

- **9.27.2.** `mem`, `mem_mb` and `mem_mib` are one stored value, `mem_mb` ([`_normalize_sizes`](https://github.com/snakemake/snakemake/blob/v9.27.2/src/snakemake/resources.py#L934)). The override replaces the rule's ([`workflow.py`](https://github.com/snakemake/snakemake/blob/v9.27.2/src/snakemake/workflow.py#L2002)). `mem` is then rebuilt from `mem_mb` as a string with its unit ([`expand_items`](https://github.com/snakemake/snakemake/blob/v9.27.2/src/snakemake/resources.py#L1199)).
- **9.16.1.** An integer `mem` is a resource of its own: only a string sets `mem_mb` from it ([`infer_resources`](https://github.com/snakemake/snakemake/blob/v9.16.1/src/snakemake/resources.py#L640)). The override updates only the keys it names ([`workflow.py`](https://github.com/snakemake/snakemake/blob/v9.16.1/src/snakemake/workflow.py#L1976)). So `mem_mib` does not set `mem_mb`, and the default stays.

Line numbers were read in the installed 9.16.1 and 9.27.2 packages.

## 2. What the SLURM plugin 2.8.0 submits

[`submit_string.py`](https://github.com/snakemake/snakemake-executor-plugin-slurm/blob/v2.8.0/snakemake_executor_plugin_slurm/submit_string.py#L130), lines 130 to 133: `--mem-per-cpu <mem_mb_per_cpu>` when that resource is set, else `--mem <mem_mb>`. It reads neither `mem` nor `mem_mib`. The strings below come from calling `get_submit_command` with stub jobs of 4 threads:

| Job resources | `sbatch` part |
|---|---|
| `mem_mb=4` (9.27.2, rule's own `mem=4`) | `--mem 4 --ntasks=1 --cpus-per-task=4` |
| `mem_mb=4096` | `--mem 4096 --ntasks=1 --cpus-per-task=4` |
| `mem_mb=4294` (9.27.2, `mem_mib=4096`) | `--mem 4294 --ntasks=1 --cpus-per-task=4` |
| `mem_mb=4`, `mem_mb_per_cpu=1024` | `--mem-per-cpu 1024 --ntasks=1 --cpus-per-task=4` |

`mem_mb_per_cpu` is memory per CPU, so a job's total is that number times its CPUs. How `srun` inside the job takes it, and what SLURM does with it on a given site, is **[to be validated]**.

## 3. What Spectio sends today

- A launch's `set_resources` `mem_mib` is written as `rule:mem_mb=<n>` (`_set_resources`, `packages/spectio/src/spectio/runner/headscript.py:527-553`). On 9.16.x that is the form that works. Row 118's `4.1 GBG` matches `mem_mb=4096`.
- The retry with more memory adds no override to a rule that declares `mem`: `literal_resources` marks its memory as the rule's own (`packages/spectio/src/spectio/check.py:435-444`). A rule that the launch's `set_resources` names is retried with a larger `mem_mb` (`headscript.py:547-551`), which changes its command on 9.27.2 but not on 9.16.x.

## 4. StainedGlass v0.6

`aln` and `sort_aln` read `samtools sort -m {resources.mem}G` ([`Snakefile`](https://github.com/vollgerlab/StainedGlass/blob/v0.6/workflow/Snakefile#L286), lines 286 and 350). The file asks for `min_version("8.0")`.

The form for round 15: **`engine_version: "9.16.1"` with the `set_resources` of the round 14 plan, unchanged**. The shell then gets `-m 4G` and `-m 1G`, and SLURM gets the override.

- `-m` is [per sorting thread](http://www.htslib.org/doc/samtools-sort.html), and `sort_aln` runs `-@ 8` with `-m 1G` in a 2048 MiB job. If it is killed for memory, give it 10240 MiB. The test input is small, so whether it matters is **[to be validated]**.
- On 9.16.x a rule with no override gets the default memory, not its declared `mem`.
- Not run: the whole pipeline on 9.16.1, and plugin 2.8.0 with 9.16.1 beyond installing together **[to be validated]** (round 15 uses that pair on the cluster).

## Recommendation

For api §5.7:

1. **Keep writing `mem_mb`.** Never send `mem`: it changes the command and, on 9.16.x, does not reach SLURM. Never send `mem_mib` either: on 9.16.x it does not reach SLURM when a default `mem_mb` exists.
2. **Add one sentence:** "A rule's memory override also changes `{resources.mem_mb}` and `{resources.mem_mib}` in its command; from Snakemake 9.17.0 it changes `{resources.mem}` too, which then carries a unit."
3. **Warn, with the warning of the unit evaluation** (lot `G3-SMK-MEM-WARN`): a shell command that appends a unit to `{resources.mem}` breaks on 9.17.0 and later, with or without an override. Name 9.16.1 as the engine to pick. This also covers rules that declare `mem="4GB"` or `mem_mb`.
4. **Do not switch to `mem_mb_per_cpu`.** It needs each rule's CPU count at launch, has not been run on a cluster, and does not repair `{resources.mem}G` on 9.27.2.

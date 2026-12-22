# How a rule's `mem` is read, and what Spectio can do about it (2026-12-21)

Lot `G3-MEM-UNIT-EVAL`, [inbox #238](../reviews/inbox.md): evaluation only, nothing built. Sources were read and dry runs done on 2026-12-22.

## Short answer

The meaning of a bare `mem=50` depends on the **Snakemake version**, not on the SLURM executor plugin.

| Engine | `mem=50`, no `mem_mb` | `{resources.mem}G` in a shell command |
|---|---|---|
| Snakemake ≤ 9.16.0 | a custom resource that the SLURM plugin does not read; the default `mem_mb` applies | `50G`, as the author meant |
| Snakemake ≥ 9.17.0 | 50 **MB** (`mem_mb=50`) | `50 MBG` |

So the 1M to 100M requests of round 13 (`mem=1`, `mem=10`, `mem=50`) come from running older pipelines on 9.27.1, the corpus server's engine ([T1 corpus](../progress/T1-corpus.md)). isling is a different case: it declares `mem_mb=100` itself, so its unit is not in doubt.

## 1. What Snakemake and the plugin read

### Snakemake

| Version | `mem=<int>` | `mem="50G"` | `mem` and `mem_mb` on one rule | Code |
|---|---|---|---|---|
| 7.32.4 | custom, left as is | also sets `mem_mb=50000` | accepted | [`infer_resources`](https://github.com/snakemake/snakemake/blob/v7.32.4/snakemake/resources.py#L577) |
| 8.30.0 | custom, left as is | also sets `mem_mb=50000` | accepted | [`infer_resources`](https://github.com/snakemake/snakemake/blob/v8.30.0/snakemake/resources.py#L626) |
| 9.16.0 | custom, left as is | also sets `mem_mb=50000` | accepted | [`infer_resources`](https://github.com/snakemake/snakemake/blob/v9.16.0/src/snakemake/resources.py#L640) |
| 9.17.0, 9.27.1 | same resource as `mem_mb`, in MB | `mem_mb=50000` | **error** | [`parse_human_friendly`](https://github.com/snakemake/snakemake/blob/v9.27.1/src/snakemake/resources.py#L856), [`_normalize_sizes`](https://github.com/snakemake/snakemake/blob/v9.27.1/src/snakemake/resources.py#L934) |

- Strings are read with `humanfriendly.parse_size` and divided by 10^6, so `50G` is 50 000 MB.
- From 9.17.0 the value a rule reads back as `resources.mem` is a formatted string with its unit, such as `50 MB` or `68.72 GB` ([`format_human_friendly`](https://github.com/snakemake/snakemake/blob/v9.27.1/src/snakemake/resources.py#L630), [`expand_items`](https://github.com/snakemake/snakemake/blob/v9.27.1/src/snakemake/resources.py#L1160)).
- `mem_mib` is converted to MB. `mem_gb` is nobody's resource: it appears in neither Snakemake nor the plugin, and the default `mem_mb` applies.

Dry runs (`snakemake -n -p`, local, `--default-resources mem_mb=8192` unless said):

| Rule declares, or launch sets | 7.32.4, 8.30.0, 9.16.0 | 9.17.0, 9.27.1 |
|---|---|---|
| `mem=50` | `mem_mb=8192`, `mem=50` | `mem_mb=50` |
| `mem="50G"` | `mem_mb=50000` | `mem_mb=50000` |
| `mem_gb=50` | `mem_mb=8192` | `mem_mb=8192` |
| `mem=50, mem_mb=200` (9.16.0 and 9.27.1 only) | accepted | "equivalent and cannot be simultaneously provided" |
| `echo -m {resources.mem}G` with `mem=50` (9.16.0 and later only) | `-m 50G` | `-m 50 MBG` |
| the same with `--set-resources a:mem_mib=65536` (9.17.0 and later only) | not run | `-m 68.72 GBG`, `mem_mb=68719` |
| the same with `--set-resources a:mem=50000` (9.17.0 and later only) | not run | `-m 50 GBG`, `mem_mb=50000` |

The last three rows matter: on 9.17.0 and later, `set_resources` fixes the SLURM request but **not** a shell command that appends its own unit.

### SLURM executor plugin

The plugin reads `mem_mb_per_cpu`, else `mem_mb`, and passes the number to `sbatch --mem` or `--mem-per-cpu`. It does not read `mem`. Same logic in [1.0.0](https://github.com/snakemake/snakemake-executor-plugin-slurm/blob/v1.0.0/snakemake_executor_plugin_slurm/__init__.py#L239), [1.9.2](https://github.com/snakemake/snakemake-executor-plugin-slurm/blob/v1.9.2/snakemake_executor_plugin_slurm/submit_string.py#L63), [2.0.0](https://github.com/snakemake/snakemake-executor-plugin-slurm/blob/v2.0.0/snakemake_executor_plugin_slurm/submit_string.py#L63) and [2.8.0](https://github.com/snakemake/snakemake-executor-plugin-slurm/blob/v2.8.0/snakemake_executor_plugin_slurm/submit_string.py#L130). No unit suffix is added, so SLURM's default unit applies, which is **mebibytes** ([sbatch `--mem`](https://slurm.schedmd.com/sbatch.html#OPT_mem), read 2026-12-22). Snakemake's `mem_mb` is therefore requested as MiB, about 5 % more than the MB it names.

### The legacy `--cluster` + `cluster.json` pattern

In Snakemake 7, `--cluster` takes a submit command template and `--cluster-config` a file of per-rule values for it. The latter is [deprecated in favour of profiles](https://snakemake.readthedocs.io/en/v7.19.1/snakefiles/configuration.html#cluster-configuration-deprecated) ([7.32.4 help text](https://github.com/snakemake/snakemake/blob/v7.32.4/snakemake/__init__.py#L2345)). mirflowz is an example:

- [`test/cluster.json`](https://github.com/zavolanlab/mirflowz/blob/v0.10.0/test/cluster.json): `"__default__": {"mem": "4G"}`, and per rule `"mem": "{resources.mem}G"`.
- [`test/test_workflow_slurm_with_conda.sh`](https://github.com/zavolanlab/mirflowz/blob/v0.10.0/test/test_workflow_slurm_with_conda.sh#L29) passes `--cluster-config="cluster.json"` and `--cluster "sbatch --mem={cluster.mem} …"`.

The unit was therefore in the submit layer: the rule said `50`, the file added `G`. An executor plugin does not read that file.

## 2. The corpus

67 Snakemake pipeline revisions named in the plans of rounds 7 to 14. Their rule files and cluster or profile files were searched for a literal `mem=`, `mem_gb=`, `memory=` or `ram=`.

**Limits of the search:** files over 200 kB, resources built from dictionaries or helper functions without such a literal, and files with other extensions were not read. Shell commands were checked for `{resources.mem}` only in StainedGlass.

| Pipeline | What it declares | Unit, and the evidence | On 9.17.0 and later |
|---|---|---|---|
| [mirflowz v0.10.0](https://github.com/zavolanlab/mirflowz/blob/v0.10.0/workflow/rules/map.smk#L254) | `mem=50` (and 10, 15, 16, 60), no `mem_mb` | GB, from its `test/cluster.json` | requests 50 MB: out of memory (round 13) |
| [StainedGlass v0.6](https://github.com/vollgerlab/StainedGlass/blob/v0.6/workflow/Snakefile#L286) | `mem=1` to `mem=64`, no `mem_mb` | GB, from its own shell `samtools sort -m {resources.mem}G` (lines 286, 350). No cluster file; its profile sets only `default-resources: mem_mb=16096` | requests 1 MB (round 13), and the shell would get `1 MBG` |
| [dna-seq-varlociraptor v6.13.1](https://github.com/snakemake-workflows/dna-seq-varlociraptor/blob/v6.13.1/workflow/rules/mapping.smk#L167) | `mem=64000` | MB by magnitude; no statement found | 64 000 MB, as meant |
| [read-alignment-pangenome](https://github.com/snakemake-workflows/read-alignment-pangenome/blob/2993d0676c0dfa0ec61d64ba850f7144daa5f529/workflow/rules/mapping.smk#L23) | `mem="64GB"`, read back with `resources.mem[:-2]` | in the string | 64 GB |
| [MeSS v0.12.0](https://github.com/metagenlab/MeSS/blob/v0.12.0/mess/workflow/rules/preflight/setup.smk#L18), [hecatomb v.1.3.4](https://github.com/shandley/hecatomb/blob/v.1.3.4/hecatomb/snakemake/workflow/AddHost.smk#L56) | `mem="…MB"` next to `mem_mb` | in the string | by the dry run above, parsing should fail on the duplicate **[to be validated]** on the pipelines themselves (round 9 stopped them earlier, on a missing module) |
| seq2science, Acanthophis, chipseq | `mem_gb` | GB in the name; Acanthophis [renames it to `mem_mb`](https://github.com/kdm9/Acanthophis/blob/1.1.0/acanthophis/template/workflow/rules/base.rules#L157) | nothing changes with the version |

Only **mirflowz and StainedGlass** declare a unitless `mem` that is not in MB. Both say GB in their own files.

The round 14 plan gives `set_resources` for both. For StainedGlass on 9.27.1 this raises the SLURM request but, by the dry run above, leaves `-m … GBG` in the two `samtools sort` commands, which samtools would likely refuse **[to be validated]**.

## 3. Options

| Option | Example | Fixes the request | Fixes `{resources.mem}G` | Cost | Risk |
|---|---|---|---|---|---|
| **A. Propose an engine ≤ 9.16** when a rule has a bare integer `mem` and no `mem_mb` | StainedGlass: Launch preselects 9.16.x; rules get the default memory, the shell gets `1G` | No under-request, but the declared 64 GB is not requested: the default applies | Yes | Small, on top of engine versions ([inbox #236](../reviews/inbox.md), [#240](../reviews/inbox.md): not merged yet) | A rule that needs more than the default still fails. A pipeline that also needs ≥ 9.26 cannot use it |
| B. Read the unit from the pipeline (`cluster.json`, profile, `{resources.mem}G`) and fill `set_resources` | mirflowz: `map_genome_segemehl` → `mem_mib: 47684` (50 GB) | Yes | No, on ≥ 9.17 | Medium: parsers for two or three patterns, per-rule values in the form | A test `cluster.json` may not describe real data. StainedGlass has no cluster file |
| C. Magnitude rule: `mem` under 1024 and no `mem_mb` means GB | `mem=50` → 50 GB | Yes | No, on ≥ 9.17 | Small | A real `mem=500` in MB becomes 500 GB. Spectio changes a request without proof |
| D. Launch warning only | "`map_genome_segemehl` asks for 50 MB (`mem=50`). This pipeline's `cluster.json` reads it as GB." | No, the user acts | No | Small | Warnings get ignored |
| E. Unit set once per pipeline in the catalog | mirflowz entry: `mem_unit: GB` | Yes | No, on ≥ 9.17 | Medium: catalog field, API, UI, then per-rule `set_resources` | Manual, once per pipeline |

## Recommendation

**D with the evidence shown, then A.** Never convert a unit silently.

1. **Check.** When a rule declares a bare integer `mem` below 1024 with no `mem_mb`, `spectio check` and Launch warn, name the rules and quote the unit evidence if there is any (a `{resources.mem}G` in a shell command or a cluster file). The warning only applies to engines ≥ 9.17.0. The 1024 threshold only limits who is warned; it converts nothing.
2. **Engine.** With several versions installed (#236), propose one ≤ 9.16 for such a pipeline and say why. The user can override, and can still add `set_resources` (`mem_mib`) for the large rules: on ≤ 9.16 it does not change `resources.mem`.
3. **Later, only if more pipelines show up:** option B as a prefill that the user confirms. Two pipelines in 67 do not justify parsers or a catalog field (E) now.

Not covered: no SLURM job ran, and whether 9.16 completes mirflowz or StainedGlass with the default memory is **[to be validated]**.

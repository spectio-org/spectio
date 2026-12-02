# Compute, engine and run settings: a three-layer model (2026-12-02)

Design proposal, no product code, no spec edited. Thomas finds today's compute and profile model unclear ("très important") and chose three layers. This note works the model out so that the spec lot (`/apply-findings`) and the build can start from it. Board: [`Proposal-Profiles.dc.html`](../../design/ui-canvas/Proposal-Profiles.dc.html). Today's model: [api §5.13](../specs/api-and-data-model.md#513-computes-and-execution-profiles-408-2026-11-26) (computes, execution profiles, catalog `profiles` and `default_profile`); screens `web/src/compute/ComputeDetail.tsx`, `web/src/launch/ProfileRow.tsx`, `web/src/catalog/PipelinePage.tsx`.

## 1. What is unclear today

- One word, "profile", names four things: an execution profile (Spectio), a Nextflow `-profile`, a Snakemake `--workflow-profile`, and the catalog's `profiles` list. Launch shows a compute and a "profile", then the Parameters step shows another "Profile".
- An execution profile is engine-neutral (`partition`, `cpus`, `mem_mib`, `time_min`) although Nextflow and Snakemake consume these differently (api §5.13, last bullet of "Launch": CPUs are a Nextflow default but not applied to Snakemake).
- Nothing says where a value comes from: the compute, the profile, the catalog entry, the form, or the pipeline's own config.
- A pipeline's needs (STAR wants 60 GB) have no home: they are encoded as another execution profile (`bigmem`) that every pipeline can pick.

## 2. The model

```
Layer 1  Compute            where        embl-slurm   executor, account, caps, software methods
 ├─ Layer 2  Engine settings   per engine  Nextflow on embl-slurm     config file, queue, defaults
 │    └─ Layer 3  Run settings   per pipeline  nf-core/rnaseq on embl-slurm   process overrides
 └─ Layer 2  Engine settings              Snakemake on embl-slurm   profile keys, default-resources
      └─ Layer 3  Run settings              mosaicatcher on embl-slurm  set-resources, set-threads
Layer 4  This run           the Launch form, one run only (exists today: `default_resources`, `config_file`, parameters)
```

**Names.** Proposed vocabulary: **Compute**, **Engine settings** (layer 2), **Run settings** (layer 3). "Profile" is kept only for the engine's own `-profile` and `--workflow-profile`, called **Pipeline profile** on screens. "Execution profile" disappears from the UI.

### 2.1 Entities and who owns what

| Layer | Entity, file | Owns | Never owns |
|---|---|---|---|
| 1 | **Compute**, `computes.toml` `[computes.<name>]` (unchanged from §5.13) | `executor`, `slurm.account`, `local` caps, `software` methods available, `apptainer_args` | any per-run value |
| 2 | **Engine settings**, `[computes.<name>.engines.nextflow]` and `.snakemake`, in `computes.toml`; at most one per engine and compute; absent = the engine's defaults | `resources` (`partition`, `constraint`, `gres`, `time_min`, `mem_mib`, `cpus`), `max_parallel`, `software` (subset of the compute's), `pipeline_profiles` (Nextflow `-profile` names, Snakemake `--workflow-profile` name), `config_file` (Nextflow only in 0.0.x: the global `nextflow.config`) | the executor, the account, caps (layer 1 guards them) |
| 3 | **Run settings**, on a catalog entry: `[pipelines.<entry>.run_settings.<compute>.<variant>]` in `catalog.toml`; the entry gains `default_compute` and, per compute, `default_variant`. Usually one variant, named `default` | the engine-settings keys again (as overrides), plus `process` (Nextflow selectors) or `rules` (Snakemake), `params_file` (as today), `config_file` (engine rules of §5.7) | the executor, the account, caps |
| 4 | **This run**, the `POST /runs` body | `default_resources`, `config_file`, `params`, any key of layers 2 and 3 for this run | nothing is kept outside the run's snapshot |

Layer 3 holds, besides the scalars of layer 2:
- Nextflow `process`: a list of `{selector: {name|label}, cpus?, memory?, time?, queue?, ext?}`, rendered as `withName` and `withLabel` blocks.
- Snakemake `rules`: a map `{<rule>: {threads?, mem_mib?, time_min?, partition?, gres?}}`, rendered as `--set-threads` and `--set-resources`.
- Selectors and rule names go through an allow-list (`[A-Za-z0-9_:.*|-]`, at most 128 characters) before they reach a generated config, never as free text (as §5.4 does for SLURM names).

### 2.2 Merge order and precedence

Later layer wins, per key:

```
engine defaults  <  1 compute (limits and executor)  <  2 engine settings  <  3 run settings  <  4 this run
```

1. **Scalars** (`partition`, `mem_mib`, `time_min`, `cpus`, `max_parallel`, `gres`, `constraint`): the last layer that sets the key wins. An absent key inherits. To go back to the engine's default below a layer that sets it, a layer lists the key in `unset: [...]`; TOML has no null, so absence cannot mean it.
2. **Maps** (`process` selectors, `rules`): merged by selector or rule name, then by field. A selector set at layer 3 and again at layer 4 takes layer 4's fields and keeps layer 3's other fields.
3. **Lists** (`software`, `pipeline_profiles`): the last layer that sets the list replaces it whole; appending would make it impossible to remove an item. `software` stays a subset of the compute's.
4. **Layer 1 is a guard, not a default.** Executor, account and caps cannot be set below it; after the merge the result is checked against the compute's caps and `software` (`422` on the key, as today). So no lower layer can lift a login-node cap.
5. **Selectors beat generic values inside the engine.** Spectio's `withName` and per-rule values stay selectors, which the engine ranks above generic `process` values and the pipeline's own directives (Nextflow: "Process configuration settings (without a selector)" are lowest, `withName` is above `withLabel` and process directives, [Nextflow configuration](https://docs.seqera.io/nextflow/config), read 2026-12-02). So layer 2's generic `memory` never beats a process that declares its own memory; layer 3's `withName` does. This is the behaviour §5.7 already tells the user.
6. **Config files are not parsed.** A layer's `config_file` is Groovy (Nextflow) or YAML/JSON (Snakemake) that Spectio does not evaluate. Structured fields beat any config file in the run (one generated file, last of the `-c` list, §3), and the form says so; keys that only a file sets show as source "Config file, not read".

### 2.3 At launch

1. Launch picks the **compute** (default: the entry's `default_compute`, else the server's default compute).
2. The engine comes from the pipeline; its **engine settings** on that compute apply.
3. If the entry has run settings on that compute, its `default_variant` is **preselected**; a variant switch (rare) shows only when there are two or more. A launch from a typed path (no entry) has layers 1, 2 and 4.
4. Launch calls `POST /runs:resolve` (new, §4) with the choices, shows the merged result and, per value, a **provenance chip**: `Compute`, `Nextflow global` or `Snakemake global`, `Pipeline`, `This run`, `Engine default`, `Config file`. A value edited on screen becomes layer 4 and its chip turns to `This run`; "Reset" removes it.
5. `POST /runs` runs the same resolution server-side; the screen's preview is advice, the server's result is the run.

### 2.4 The run snapshot

The snapshot of §5.4 keeps its shape (the head script and every reader of `runs.environment` do not change) and gains:
- `layers`: `{compute: {name, values}, engine: {name, compute, values}, run_settings: {entry, compute, variant, values} | null, run: {values}}`, a **copy of the values**, never references, so a later edit of a layer changes no run (as for `config_file` in §5.7);
- `effective`: `{<key>: {value, layer}}`, what the screens render as chips on Run detail and what Copy to a new launch compares;
- `files`: `[{layer, kept_as, sha256, size, includes}]`, the config files kept in `.spectio/` by the §5.7 rules (0600, hash checked, bytes cleared from the command row once answered);
- `compute` stays; `execution_profile` is null for a run launched with layers. A run recorded before reads as `layers: null`.

## 3. How the engines consume it

All of it reaches the engine through the head script, as today (`headscript.py`); Spectio never calls `sbatch` itself.

| Effective key | Nextflow | Snakemake |
|---|---|---|
| executor, account (1) | `process.executor = 'slurm'`, `process.clusterOptions = '--account=…'` (today, §5.4) | `--executor slurm`, `slurm_account=` in `--default-resources` |
| `partition` | `process.queue` ([SLURM executor](https://docs.seqera.io/nextflow/reference/executor/slurm): `queue` is supported) | `slurm_partition=` in `--default-resources` |
| `time_min`, `mem_mib` | `process.time`, `process.memory` | `runtime=`, `mem_mb=` in `--default-resources` |
| `cpus` | `process.cpus` (a default, §5.13) | not applicable as a default; per rule through `rules.<r>.threads` |
| `max_parallel` | `executor.queueSize` **[to be validated]** (executor scope, [reference](https://docs.seqera.io/nextflow/reference/config)) | `--jobs` (§5.4 `SLURM_JOBS`) |
| layer 3 `process` / `rules` | `process { withName: '<sel>' { memory = … } }` in the generated file | `--set-resources <rule>:mem_mb=…`, `--set-threads <rule>=n` ([CLI](https://snakemake.readthedocs.io/en/stable/executing/cli.html): "Overwrite resource usage of rules", "Overwrite thread usage of rules") |
| `pipeline_profiles`, `software` | `-profile a,b`, applied "in the order you specify them" under the strict parser, else in config order ([config](https://docs.seqera.io/nextflow/config)) | `--workflow-profile <pipeline>/profiles/<name>`, `--software-deployment-method` |
| `config_file` | the `-c` list | Nextflow n/a; Snakemake: `--configfile` (§5.7) |

**Nextflow.** One generated `.spectio/spectio.config` holds the merged structured values of layers 1 to 4. The `-c` list is: layer 2's file, layer 3's file, then the generated file, so `-c .spectio/l2.config,.spectio/l3.config,.spectio/spectio.config`. Nextflow's documentation lists `-c` files as the highest of its sources (`$NXF_HOME/config`, project `nextflow.config`, launch-directory `nextflow.config`, then `-c`, [config](https://docs.seqera.io/nextflow/config), "from lowest to highest priority") and takes a comma-separated list ([CLI](https://docs.seqera.io/nextflow/reference/cli)). That the later file of the list wins, and that `-c` values beat a `-profile`'s generic settings, are **[to be validated]** (already open in §5.7, test of FU-P3-110b). Never `-C`: it would drop the pipeline's own `nextflow.config`, which nf-core needs.

**Snakemake.** Spectio writes a generated **global profile** `.spectio/profile/config.yaml` from layers 2 to 4 (`default-resources`, `set-resources`, `set-threads`, `jobs`, `executor`) and passes `--profile .spectio/profile`. A profile folder holds `profile.yaml` or `config.yaml`; a profile may hold `default-resources`, `set-threads`, `set-resources` ([profiles](https://snakemake.readthedocs.io/en/stable/executing/cli.html#profiles)). The pipeline's own profile, when the user picks one, stays `--workflow-profile`; Snakemake documents that "Settings made in the workflow profile will override settings made in the general profile", and that command-line arguments beat both ([CLI](https://snakemake.readthedocs.io/en/stable/executing/cli.html)). Two consequences, both already in §5.7 and kept:
- a pipeline profile that sets `default-resources` or `set-resources` beats layers 2 and 3 for that key; Launch says "Pipeline profile X sets the resources" and refuses layer-4 `default_resources` with `422`, as today;
- whether the merge between the two profiles is per top-level key or deeper is **[to be validated]** (the CLI page says "on a per-key basis"; §5.7 cites `cli.py:462-493` for a whole top-level key being replaced).
Spectio's `--cores` and `--local-cores` stay last, as §5.4 requires.

## 4. API sketch

All routes under `/api/v1`, with the checks and `If-Match` of §5.4 and §5.13.

| Route | Answer |
|---|---|
| `GET /computes`, `GET /computes/{name}` | as today, plus `engines: {nextflow, snakemake}` (each the layer-2 object or `null`) and `run_settings_count` per engine |
| `PUT /computes/{name}` | accepts `engines` too (same file, same ETag) |
| `PUT /computes/{name}/engines/{engine}`, `DELETE …` | one layer-2 object; `409 compute-file-changed` as today |
| `GET /catalog/{name}` | the entry gains `default_compute` and `run_settings: {<compute>: {default_variant, variants: {<name>: {…}}}}` |
| `PUT /catalog/{name}/run-settings/{compute}/{variant}`, `DELETE …` | one variant; `422` on a key the compute cannot take (a SLURM key on a local compute), a selector outside the allow-list, a `software` outside the compute's; at most 5 variants per entry and compute, 20 `process` or `rules` items per variant |
| `POST /runs:resolve` | pure, writes nothing: `{engine, compute, catalog_entry?, variant?, run: {…}}` gives `{effective: {key: {value, layer, name}}, files, problems: [{key, message}]}`; the screen's chips and the CLI's `--explain` |
| `POST /runs` | takes `compute`, optional `catalog_entry`, `variant`; `execution_profile` stays one release (§6) |

- **`POST /runs` now names the entry.** §5.6 says "an entry is a launch shortcut, not a launch value" and never reaches `POST /runs`. Layer 3 needs the server to read the override, so the body carries `catalog_entry` (a name), the server reads the entry, snapshots its values, and the run records the entry's name (§5.6 "Later: the entry's name on the run"). Without it, the client would send layer 3 as layer 4 and the provenance would be lost. This is the one rule of §5.6 that changes.
- **Files.** Layers 1 and 2 stay in `computes.toml` (cap 32 computes, 4 KiB per engine object); layer 3 stays in `catalog.toml` (cap 100 entries, 64 KiB, as today). No new file, no new lock: both already share `spectio.envfile`, states and writes.
- **Config files** at layers 2 and 3 follow §5.7 exactly: absolute path in the home or the pipeline directory, owner and mode checks, snapshot per run, never executed by Spectio. A Nextflow global config is code that runs as the user, so it is flagged `code_loading` on the launch template, as `config_file` is.

## 5. CLI equivalent

Today the `spectio` command has `serve`, `init`, `login`, `doctor`, `open`, `runner` and `admin`; none of `compute`, `catalog` or `launch` exists (`packages/spectio/src/spectio/cli/`; api §5.6 lists `spectio catalog list` as later). So the CLI below is a sketch for the headless-API milestone, mapped one to one on the routes above.

```
spectio compute list | show embl-slurm | add | edit | rm
spectio compute engine embl-slurm nextflow  --set partition=htc-el8 --set max_parallel=200 --config-file ~/nf/embl.config
spectio compute engine embl-slurm snakemake --set mem_mib=8192 --set max_parallel=100
spectio catalog settings rnaseq --compute embl-slurm [--variant bigmem] --set process:STAR_ALIGN.memory=60GB --default
spectio launch rnaseq --compute embl-slurm [--settings bigmem] [--set mem_mib=…] [--explain] [--dry-run]
```

- `--explain` prints the table of `POST /runs:resolve` (key, value, layer) and launches nothing; with it, `launch` is the only place a terminal user can see provenance.
- `--profile` on `spectio launch` is kept for one release as an alias: a legacy profile name resolves through the migration map of §6 to `--compute C [--settings P]`, with a deprecation line. It is never passed to Nextflow's `-profile`; that is `--pipeline-profile` (repeatable).
- Exit codes follow §4.1: `409` problems 5, `422` 2 (as the CLI of §5.6 states for catalog problems).

## 6. Migration of today's execution profiles and catalog `profiles`

**Decision.** Today's execution profiles split in two: **one base profile per compute becomes layer 2; every other profile becomes a layer-3 variant of the pipelines that used or offered it**. Justification: a profile mixes "how this cluster is usually driven" (a property of the compute and engine) with "what this pipeline needs" (a property of the pipeline). `small`, `standard`, `bigmem` and `gpu-a100` in the Compute-B board are exactly this: `standard` is the cluster default, the others are per-pipeline needs. Making every profile a layer-2 variant would keep the confusion (several "global" things per compute); making every profile a layer-3 override would duplicate the cluster's defaults into every entry.

Steps, deterministic and idempotent, run once on the first read, like §5.13's migration; no file is deleted or rewritten:
1. **Computes**: untouched, including the built-ins `local` and `slurm`.
2. **Base profile B(C) of compute C**: the server's `default` profile if it is on C, else the profile named C (the built-ins), else the profile on C that most entries offer (ties: name order); none: layer 2 stays empty. B(C) is copied into **both** engine layers of C: `resources` mapped per engine as §3 says, `software` as is, `engine_profiles.<engine>` into that engine's `pipeline_profiles`.
3. **Every other profile P on C** becomes the variant `P` of compute C on each catalog entry `E` that lists P in `profiles` or has run with P (the run's `compute` and `execution_profile` names, kept in the snapshot since #408), holding only the keys that **differ** from B(C). An entry with `profiles: null` gets the variants its runs used, not all of them: copying all would write up to 100 entries times 64 profiles. A key equal to the base is not copied, so nothing is stored twice.
4. **`default_profile`** of E, naming P on compute C: `default_compute = C`, `default_variant = P` (or none when P is B(C)). An entry without one takes the server's default profile's compute.
5. **The old files stay**: `execution-profiles.toml` and the entries' `profiles` and `default_profile` are read for one release and then ignored, so a downgrade loses nothing. The Compute page's Run settings tab offers "Import from a legacy profile" for any profile that was not attached, so a variant a pipeline did not use is one click away. That is why nothing is lost.
6. **API compatibility, one release**: `POST /runs` with `execution_profile: P` keeps resolving through the legacy profile (`layers: null` in the snapshot, as before), so no client breaks; the web Launch uses the new body.

What a user sees after migration: on `embl-slurm`, Nextflow global and Snakemake global hold what `standard` held; rnaseq, which used `bigmem`, has a run-settings variant `bigmem` with `partition = bigmem`, `mem_mib = 262144`, `time_min = 2880` and nothing else.

## 7. Consequences

- **Fewer choices at Launch**: compute, then (rarely) a variant; the profile cards of `ProfileRow.tsx` become one compute row plus a read-only merged table with chips (board, screen c).
- **The Compute page** (`ComputeDetail.tsx`) shows layers instead of profile cards: per engine its global settings and, below, the pipelines that override it (board, screen a). The Profiles tab and `/profiles` redirect go away after the migration release.
- **The pipeline page** gains a Run settings tab (board, screen b), after Parameters in `PipelineTab`.
- **Run detail** shows the effective table with chips from `effective`.
- **Cost**: a new resolver (one pure function, shared by `POST /runs:resolve`, `POST /runs` and the CLI's `--explain`), a generated Snakemake profile directory, per-layer config snapshots, and a migration test over the three cases (default, non-default used, `profiles: null`).

## 8. Open questions for Thomas

1. **Several run-settings variants per pipeline and compute, or exactly one?** One matches your sketch; two are needed when the same pipeline runs both on CPU and on GPU, or small and large references (what `bigmem` and `gpu-a100` do today). Recommendation: allow up to 5, show the variant switch only when there are two or more, so the common case stays "one override, preselected".
2. **Vocabulary**: Compute, **Engine settings**, **Run settings**, and "Pipeline profile" for the engine's own `-profile`? You wrote "profile" for layers 2 and 3. Recommendation: drop "profile" for Spectio's layers: it is the word that made the model unclear, and it collides with Nextflow's `-profile` and Snakemake's `--profile`.
3. **Structured fields beat config files** (§2.2, rule 6): a layer's own fields win over any config file of any layer, because Spectio cannot read Groovy. The cost is that a layer-3 file cannot lower a layer-2 structured value. Recommendation: accept it and show the warning chip "Config file, not read"; the alternative is one generated file per layer (five files in `-c`), which keeps the order exact but is harder to explain and test.
4. **The entry reaches `POST /runs`** (§4), breaking §5.6's "launch shortcut, not a launch value". Recommendation: yes, with the entry's name recorded on the run; it is the only way for the server to know which layer 3 applied.
5. **Migration of unused profiles**: attach to a pipeline only the variants it listed or used, and offer "Import from a legacy profile" for the rest, rather than copying every profile into every entry. Recommendation: yes, as §6 says; the alternative is a shared library of variants, a fourth entity.

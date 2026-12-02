# How platforms and users layer Nextflow and Snakemake config (2026-12-02)

Question (Thomas): is it normal for Spectio to generate hybrid config files (structured fields merged with the user's own
config)? Method: official docs and GitHub source fetched 2026-12-02; every claim has a URL; unconfirmed items are marked
**[to be validated]**. Pages were read through a summarising tool, so re-check wording before quoting in a spec.

## 1. Seqera Platform (Tower)

### 1.1 Layers and where each lives

| Layer | What it is | Source |
|---|---|---|
| Compute environment (CE), "Global Nextflow config" | Free text, Nextflow syntax. Applies to all runs on that CE and is pre-filled into the launch form field. | [HPC CE](https://docs.seqera.io/platform-enterprise/compute-envs/hpc) |
| CE pre-run / post-run script, environment variables | Bash text; env vars target head job, compute jobs or both; not editable after creation. | [HPC CE](https://docs.seqera.io/platform-enterprise/compute-envs/hpc) |
| CE Head queue, Compute queue, head job submit options | Structured fields. Submit options "can't be overridden at pipeline launch time". The page does not say whether pipeline config overrides the queue fields. | [HPC CE](https://docs.seqera.io/platform-enterprise/compute-envs/hpc), [HPC create](https://docs.seqera.io/platform-cloud/docs/compute-envs/hpc-create.md) |
| Platform-managed compute settings | A config file Platform generates from the CE definition. Not user-editable text. | [Advanced options](https://docs.seqera.io/platform-enterprise/launch/advanced) |
| Launchpad / launch form "Nextflow config file" | Free text, "same syntax as the Nextflow configuration file". Described as "Additional Nextflow configuration settings". | [Advanced options (cloud)](https://docs.seqera.io/platform-cloud/launch/advanced), [Launchpad](https://docs.seqera.io/platform-cloud/launch/launchpad) |
| Config profiles | Names chosen from the repo's own `nextflow.config`: "must be defined in the `nextflow.config` file in the pipeline repository". Picking a profile reloads params and a profile-defined param replaces what the user typed. | [Launchpad](https://docs.seqera.io/platform-cloud/launch/launchpad) |
| Parameters | Input form, params file view, or JSON/YAML upload. | [Launchpad](https://docs.seqera.io/platform-cloud/launch/launchpad) |
| Work directory, pre-run script | Plain fields; pre-run runs "in the nf-launch script prior to invoking Nextflow processes". | [Launchpad](https://docs.seqera.io/platform-cloud/launch/launchpad), [Advanced options](https://docs.seqera.io/platform-enterprise/launch/advanced) |
| Head job CPUs and memory | Structured fields, shown only for AWS Batch and Azure Batch CEs. Not for HPC. | [Advanced options](https://docs.seqera.io/platform-enterprise/launch/advanced) |
| Organisation / workspace-level config | Does not exist as a layer. Open feature request ("evaluating"): config is tied to one CE; users ask for an org-level config applied to every run from UI, CLI and API. | [Seqera feedback](https://feedback.seqera.io/feature-requests/p/platform-needs-the-ability-to-apply-configs-globally-to-all-pipelines) |

Task resources (cpus, memory, time, queue per process) are NOT Platform fields. They come from the pipeline's own
`nextflow.config` or from the free-text config fields. The only structured resource fields are head job CPU/memory
(cloud batch only) and scheduler submit options for the head job. (Inference from the field lists above; no Seqera
page states this as a rule: **[to be validated]**.)

### 1.2 Merge order (official, explicit)

[Advanced options (enterprise)](https://docs.seqera.io/platform-enterprise/launch/advanced) and
[(cloud)](https://docs.seqera.io/platform-cloud/launch/advanced) give one table, highest to lowest priority:

1. launch form "Nextflow config file" field (user-defined at launch);
2. Platform-managed compute settings (derived from the CE definition);
3. CE "Global Nextflow config" field;
4. the pipeline repository's `nextflow.config`.

Quoted rules: "If the same parameter is defined in more than one source, the highest-priority source is used";
Platform-generated values win over the repo's `nextflow.config` and "There is no warning repository config values are
replaced"; Global config values are pre-filled in the launch field and "Clearing the launch form field does not remove
the Global Nextflow config values". Advice: use the launch field "for settings that must take precedence over everything else".

Granularity: the docs say "parameter" or "property", so per setting, not per scope. How Nextflow merges scopes across files is not
stated on the page fetched ([config](https://docs.seqera.io/nextflow/config) gives only file order); deep merge: **[to be validated]**.

Surprise already documented by Seqera users: Platform defaults can override repo values; the fix is to repeat the
setting in the launch field ([troubleshooting](https://docs.seqera.io/platform-enterprise/troubleshooting_and_faqs/nextflow), seen in search result only: **[to be validated]**).

Tension: `tw pipelines add --config` is documented as "Nextflow configuration as text (overrides config files)" and
"values in Platform or compute environment Nextflow config fields are ignored" ([tw pipelines](https://docs.seqera.io/platform-cli/reference/pipelines)),
while the UI page says clearing the field does not remove Global values. Whether CLI and UI differ: **[to be validated]**.

### 1.3 What the user sees, and rerun by hand

- Before launch: the form previews only the launch field plus the CE Global config. Platform-managed settings and the repo
  config "are not visible in the preview" ([Advanced options](https://docs.seqera.io/platform-enterprise/launch/advanced)).
  This is the documented weak point: the preview is not the final config.
- After launch: run details "Configuration" tab lists the Nextflow config files and shows the resolved configuration;
  a Command window shows the Nextflow command ([Run details](https://docs.seqera.io/platform-cloud/monitoring/run-details)).
- Relaunch, resume, save-as-pipeline are in the run's options menu (same page). The docs fetched do not explain relaunch semantics
  (same config snapshot or re-resolved): **[to be validated]**.
- By hand: `nextflow config` "prints the project's resolved configuration" with `-profile` ([nextflow config](https://docs.seqera.io/nextflow/reference/cli/config.md)),
  so a user can reproduce the engine-side resolution of files, but Platform-generated config is not obviously reproducible offline **[to be validated]**.

### 1.4 CLI parity (`tw launch`)

[tw launch reference](https://docs.seqera.io/platform-cli/reference/launch): `--config` ("Nextflow configuration as text (overrides config files)",
path or `-` for stdin), `-p/--profile` (array of profile names), `--params-file` (JSON/YAML), `--pre-run`, `--post-run`, `--work-dir`,
`-r/--revision`, `-c/--compute-env`, `--head-job-cpus`, `--head-job-memory` (MB), `--labels`, `--launch-container`, `--main-script`,
`--entry-name`, `--wait`. No `--dry-run` listed. Same field set as the UI: free-text config, profile names, params file, scripts.
There is no structured per-process resource flag.

### 1.5 Snakemake in Seqera Platform

No support found. The Platform docs describe Nextflow only (run-details: "Monitoring a Nextflow pipeline executed through Seqera Platform",
[docs index](https://docs.seqera.io/llms.txt), 230 KB, zero occurrences of "snakemake" when grepped on 2026-12-02). Absence in an index is
evidence, not proof: **[to be validated]** with Seqera.

## 2. nf-tower (the old open-source Tower)

- Repo `seqeralabs/nf-tower`, MPL-2.0, archived 2025-01-30, "not maintained anymore", points to cloud.seqera.io
  ([repo](https://github.com/seqeralabs/nf-tower)).
- Monitoring only. The launch blog says Tower "allows users to track the execution of any Nextflow workflow", enabled by `-with-tower`;
  it describes no launching ([Introducing Nextflow Tower](https://seqera.io/blog/introducing-nextflow-tower/)).
- Source check (GitHub API, controllers in `tower-backend/src/main/groovy/io/seqera/tower/controller`): `TraceController`
  (`/alive`, `/workflow`, `/task`, `/init`, `/create`, `PUT /{id}/begin|complete|progress|heartbeat`), `WorkflowController`
  (GET list, progress, tasks, metrics, comments; DELETE). No launch endpoint, no compute environments
  ([trace](https://github.com/seqeralabs/nf-tower/blob/master/tower-backend/src/main/groovy/io/seqera/tower/controller/TraceController.groovy),
  [workflow](https://github.com/seqeralabs/nf-tower/blob/master/tower-backend/src/main/groovy/io/seqera/tower/controller/WorkflowController.groovy)).
- The `nf-tower` plugin today is the client side that reports to Seqera Platform (`tower { enabled, accessToken, endpoint }`)
  ([registry](https://registry.nextflow.io/plugins/nf-tower)).

## 3. nf-shard

- Community open-source UI "for monitoring Nextflow runs, searching historical runs and analysing metrics"; MIT; a stand-in for the community
  nf-tower ([AugustDev/nf-shard](https://github.com/AugustDev/nf-shard), fork [GallVp/nf-shard](https://github.com/GallVp/nf-shard)).
- Config touch: only the user adds a `tower` block (`enabled`, `accessToken`, `endpoint=http://localhost:3000/api`) to their own
  `nextflow.config`. nf-shard does not generate or merge config.
- Launch: "job submission" is a beta feature needing a separate `shard-worker`
  ([shard-worker](https://github.com/AugustDev/shard-worker): "executed Nextflow and Float executor workflows from nf-shard"; its README
  says nothing on config, profiles or params: **[to be validated]** from source). Maintenance status not shown: **[to be validated]**.

## 4. How people work without a platform

### 4.1 Nextflow

- Files layered by Nextflow itself: `$NXF_HOME/config` (default `~/.nextflow/config`) < `nextflow.config` in project dir < launch dir < `-c` files;
  `-C` replaces all of them ([config](https://docs.seqera.io/nextflow/config)).
- Params precedence, lowest to highest: script defaults, config `params`, `-params-file`, `--foo` on the command line;
  "`-c` adds your configuration on top of the defaults and merges them together" ([CLI](https://docs.seqera.io/nextflow/cli)).
- Profiles: `-profile a,b`, applied in config-definition order (command-line order with the strict parser) ([config](https://docs.seqera.io/nextflow/config)).
- nf-core institutional profiles: the pipeline's own `nextflow.config` loads `nfcore_custom.config`, which loads the institution's file for the
  `-profile` name; `-c` is the recommended way to test a config before submitting it ([nf-core/configs README](https://github.com/nf-core/configs)).
  An EMBL one exists: `EMBL_HD` (Slurm, Apptainer/Singularity, queues `htc-el10` / `bigmem-el10`, per-label `gpu`, `bigmem`, `low_qos`)
  ([embl_hd.config](https://github.com/nf-core/configs/blob/master/conf/embl_hd.config)). Cluster policy lives in config text.
- Resources: nf-core pipelines set defaults per process label; users override with `withLabel` / `withName` in a custom file passed with `-c`
  ("Copy only the labels you want to change"); `resourceLimits` is a cap, not an allocation
  ([nf-core](https://nf-co.re/docs/running/configuration/nextflow-for-your-system)).
- Search-result-only: `-c` files are for process resources, not `params`; `withName` beats `withLabel`: **[to be validated]**.

### 4.2 Snakemake

- Profile = YAML whose keys are CLI flags ("Every key in this YAML file gets parsed into the respective command line argument";
  `executor: slurm`, `jobs: 110`, `default-resources: mem_mb: 1024`). Sources: `--profile` / `$SNAKEMAKE_PROFILE`, searched in cwd,
  `/etc/xdg/snakemake`, `$HOME/.config/snakemake`. Workflow profile: `--workflow-profile`, else automatically `profiles/default/`
  (also `workflow/profiles/<name>/`); `--workflow-profile none` disables it
  ([CLI, profiles](https://snakemake.readthedocs.io/en/stable/executing/cli.html#profiles)).
- Precedence: several `--profile` merged, later wins; workflow profile parsed after global profiles and overrides them; command line beats every
  profile. Merge is top-level only: "this overwriting of entries happens at the top level of YAML entries", so a later `default-resources`
  discards the earlier one entirely (same page).
- SLURM executor: resources set in rules (`threads:`, `resources:`), in profiles (`default-resources`, `set-resources`, `set-threads`) or by CLI flags;
  keep `mem_mb` and `mem_mb_per_cpu` apart (SLURM `--mem` and `--mem-per-cpu` are mutually exclusive); the docs recommend cluster-specific resources in
  profiles or on the command line, not in rules, for portability
  ([slurm plugin](https://snakemake.github.io/snakemake-plugin-catalog/plugins/executor/slurm.html)).
- Workflow config (not profile): `config/config.yaml` loaded by `configfile:`; `--configfile` and `--config` are merged into one dict, command line
  overwrites the `configfile:` statement; deep vs shallow merge not stated ([configuration](https://snakemake.readthedocs.io/en/stable/snakefiles/configuration.html)).
  "Cluster configuration" was replaced by profiles (same page).
- Layout convention: `workflow/` (code, optionally `profiles/default/profile.yaml`) and `config/` ([deployment](https://snakemake.readthedocs.io/en/stable/snakefiles/deployment.html)).
  Catalog "standardized usage" requires `workflow/Snakefile`, `config/README.md`, `.snakemake-workflow-catalog.yml`
  ([adding workflows](https://snakemake.github.io/snakemake-workflow-catalog/docs/about/adding_workflows), search result: **[to be validated]**).
- `snakemake-profiles` org: community cluster profiles (Slurm, LSF, SGE, PBS, HTCondor) ([org](https://github.com/Snakemake-Profiles/doc));
  README looks old, maintenance **[to be validated]**.
- UI platforms for Snakemake:
  - Latch: developer declares exposed parameters in `latch_metadata` (`SnakemakeV2Metadata`), compute spec and container per rule; user values are
    marshalled to JSON and handed to the workflow as an external config file ([metadata](https://wiki.latch.bio/workflows/sdk/snakemake-v2/metadata),
    [overview](https://wiki.latch.bio/workflows/sdk/snakemake-v2/overview.md)). So: a typed form feeding the workflow config dict, resources stay in rules.
  - Snakeface (open-source web app): server setting `PROFILE` sets a default profile; the page says nothing on per-run config
    ([settings](https://snakeface.readthedocs.io/en/latest/getting_started/settings.html)).
  - Monitoring: legacy `--wms-monitor` / panoptes; current Snakemake docs point to logger plugins
    ([monitoring](https://snakemake.readthedocs.io/en/stable/executing/monitoring.html)). Monitoring only.
  - FlowDeploy, Tibanna, Galaxy, Arvados: not researched; no source: **[to be validated]**.

## 5. Synthesis

1. Dominant pattern. Config is text in the engine's own language, layered as files or text blobs with a fixed precedence, and the engine does the
   merge. Seqera exposes 4 text/derived layers and one rule ("highest priority wins per setting"). Users do the same by hand (`-c`, `-profile`,
   `--profile`, `--workflow-profile`). Resources (per-process cpus, memory, queue, partition) are set in that text (`withLabel`, `default-resources`),
   never in a product form. Structured fields exist only for what the platform itself owns: work dir, revision, params, profile names, head job
   size, scheduler submit options for the head job.
2. Where Seqera is itself surprising (do not copy): a hidden platform-generated layer that beats the repo config silently; a preview that omits
   two of four layers; CE-bound config with no org level; CLI `--config` vs UI semantics unclear.
3. Latch is the only Snakemake UI found: a typed form for the workflow `config` dict, resources left to the workflow. No platform found
   generating a Snakemake profile from form fields. No source shows a tool merging structured fields INTO the user's own config text:
   the common shape is "named, whole artifacts stacked in a visible order". Thomas's unease matches practice.
5. Least-surprise model for Spectio (proposal, not sourced):
   - Spectio never edits or rewrites a user's file. It stores named config layers as opaque text (Nextflow `.config`, Snakemake `profile.yaml`),
     scoped: instance/cluster, then profile (compute), then pipeline, then run. Each layer is stored verbatim.
   - Nextflow: pass layers as `-c` files in order (later wins, engine merges), `-profile` names from the repo, `-params-file` for params.
     Resolution is left to Nextflow; show `nextflow config -profile ...` output as the "resolved" view.
   - Snakemake: pass layers as repeated `--profile` or `--workflow-profile` plus `--configfile` for workflow config. Warn in the UI when two layers
     define the same top-level key (`default-resources`, `set-resources`, `set-threads`, `executor`), because the later one replaces the earlier
     whole. Offer "copy the earlier block into this layer" instead of silently merging.
   - Structured Spectio fields only for what Spectio owns: engine, revision, work/results dir, params, profile names, head/launcher job size and
     scheduler options, labels. Per-process resources stay in config text, with a text editor and engine-aware examples (`withLabel` / `set-resources`).
   - Always show the exact command line and the ordered list of files used for a run (Seqera's Configuration + Command windows), stored as a
     snapshot, so a user can rerun by hand. Show the final preview from the engine, not from Spectio's own merge.
   - Any Spectio-generated file (for example a SLURM executor snippet from the compute profile) is a separate, visible, named layer placed first
     (lowest priority) so users and pipeline config can override it. Seqera does the opposite (platform value wins silently), which is its
     documented surprise.

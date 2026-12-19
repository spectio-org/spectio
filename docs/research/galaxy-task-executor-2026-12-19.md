# Galaxy as a per-task executor for Nextflow and Snakemake (2026-12-19)

- **Question (Thomas).** Can each task of a run be a Galaxy job, so Galaxy schedules, routes (TPV, Pulsar), meters and records every step, while Spectio keeps gates, resume and the catalog?
- **Scope.** Research only. Nothing was run; no Galaxy instance was called. Follows [galaxy-scenarios](galaxy-scenarios-2026-12-18.md) §9. It does not reopen I3 of [interop](interop-2026-12-15.md) (a *whole* pipeline sent to Galaxy).
- **Sources read.** Shallow clones or raw files at these commits:
    - `G` [galaxyproject/galaxy](https://github.com/galaxyproject/galaxy/tree/0ef487ad97c7) `dev` `0ef487ad97c7` (the lab Galaxy's version may differ **[to be validated]**);
    - `N` [nextflow-io/nextflow](https://github.com/nextflow-io/nextflow/tree/8deadc9b4d27) `8deadc9b4d27`;
    - `S` [snakemake-interface-executor-plugins](https://github.com/snakemake/snakemake-interface-executor-plugins/tree/05712ed6f193) `05712ed6f193`, path `snakemake_interface_executor_plugins/`;
    - `E` [ncbi/egapx](https://github.com/ncbi/egapx/tree/e69b397f1487) `e69b397f1487` (v1.1.0);
    - `T` [richard-burhans/galaxytools](https://github.com/richard-burhans/galaxytools/tree/7dbc7f085db2/tools/ncbi_egapx) `7dbc7f085db2`, path `tools/ncbi_egapx/`.

## 1. Verdict: no-go for now

**Do not build a Galaxy executor.** It is technically possible on the same cluster, but the cheap form gives almost none of what Galaxy is wanted for, and the form that would give it costs as much as a new cloud executor.

- With a **shared work directory** (cheap), Galaxy only forwards a shell command to the scheduler. It records no input or output data, and it cannot send the task to a machine that lacks that directory.
- With **datasets per task** (Galaxy's real features), Spectio or the plugin must copy every file in and out and rebuild staging and resume around it.
- It reuses **none of the community's tools or workflows**: every task would be one generic "run this script" tool.

**Reopen if** one of these happens: a real user need that only Galaxy meets (question 1); or Galaxy serves a GA4GH TES API, since Nextflow ([nf-ga4gh](https://github.com/nextflow-io/nf-ga4gh/blob/141bfd6558ed/README.md)) and Snakemake ([plugin](https://github.com/snakemake/snakemake-executor-plugin-tes/tree/869002b1f207)) already have TES executors. In `G:lib/galaxy/webapps/galaxy/api/` I found a WES module and no TES module. TES itself still needs a shared work directory or object storage for Nextflow (same README).

## 2. Prior art

- **EGAPx `--executor galaxy` is not a Galaxy executor.** `--executor` only picks a Nextflow config file named `<value>.config` (`E:ui/egapx.py:145, 1660-1689`; same lines of logic at [v1.0.1](https://github.com/ncbi/egapx/blob/v1.0.1/ui/egapx.py), which the tool uses). The Galaxy image writes a `galaxy.config` that sets `docker.enabled = false` and `PATH` (`T:docker/assets/bootstrap.bash:146-154`), and caps Nextflow's **local** executor to the job's slots and memory (`T:docker/assets/galaxy-resource-config.py:148-155`). The tool's help says the whole pipeline runs "inside a single Galaxy job" (`T:macros.xml:354`). Nothing calls the Galaxy API. This answers the open item in galaxy-scenarios §8.
- **No existing plugin found**: web and GitHub searches, and 404 for `nf-galaxy` (Nextflow registry, PyPI) and `snakemake-executor-plugin-galaxy` (PyPI). A search cannot prove absence.

## 3. What each engine asks of an executor

**Nextflow.** A plugin extends `Executor` and provides a task monitor and a task handler (`N:docs/plugins/developing-plugins.mdx:263-290`; `N:modules/nextflow/src/main/groovy/nextflow/executor/Executor.groovy:167-185`). Grid executors expect a work directory that all compute nodes see (`N:docs/executor.mdx:42`), and inputs are staged as **symlinks with absolute paths** by default (`N:docs/reference/process/directives/stage-in-mode.mdx`). Feasible: a container-native executor, like the Kubernetes one (`N:plugins/nf-k8s/.../K8sExecutor.groovy:87`).

**Snakemake.** A remote job is not the rule's shell command: it is `python -m snakemake ... --mode remote` (`S:executors/real.py:144-180`, `remote.py:120-129`). So the Galaxy job needs Snakemake, its plugins **and** the rule's software. Under a tool that must run in one container, this means a per-rule image with Snakemake in it, or nested containers. **Much harder than Nextflow.**

## 4. The three obstacles

### 4.1 Arbitrary commands (security)

Galaxy does have a supported way: **user-defined tools** (beta, since 25.0), YAML tools a user creates by API (`G:doc/source/admin/user_defined_tools.md:3`; `POST /api/unprivileged_tools`, `G:lib/galaxy/webapps/galaxy/api/dynamic_tools.py:130-151`), run with `POST /api/tools` and `tool_uuid`. The admin must:

- set `enable_beta_tool_formats` and give users a `Custom Tool Execution` role (lines 33-36);
- widen the image allow-list: the default is `quay.io/biocontainers/*` only (lines 136-143), while nf-core modules now name `community.wave.seqera.io` images (e.g. [fastqc](https://github.com/nf-core/modules/blob/9d07c408cb1e/modules/nf-core/fastqc/main.nf));
- mount the work root **and every input location** (symlink targets) into the containers. Default volumes are Galaxy's own directories (`G:lib/galaxy/config/sample/job_conf.sample.yml:484-508`).

The catch: such a tool "can read everything in the volumes mounted into its container" (line 212). Galaxy advises an isolated destination, trusted users only, and its example disables network and isolates mounts with Pulsar (lines 57-85). That is the opposite of mounting the lab's data. By default jobs run as one Galaxy system user; running as the real user needs sudo scripts and site setup (`G:doc/source/admin/cluster.md:563-590`). With one shared account, any role holder could read other users' runs.

The other route, an admin-installed "run this script" tool without a container, is a remote shell (reasoned). The Tool Factory, which runs user scripts, carried "Please NEVER on a public or production instance" ([README, now deprecated](https://github.com/galaxyproject/tools-iuc/blob/367675912476/deprecated/tools/tool_factory_2/README.md)).

### 4.2 Staging per task against a shared work directory

- Galaxy (except Pulsar) assumes a filesystem shared between server and nodes, with identical paths (`G:doc/source/admin/cluster.md:36`). Pulsar runs without one (lines 23, 423) by staging Galaxy's **datasets and job files**; it knows nothing of a Nextflow work directory passed as a text parameter (reasoned; path mappings could rewrite known roots **[to be validated]**).
- Passing paths therefore means: no dataset lineage, no rerun that makes sense, no Galaxy disk quota on the data, no Pulsar, routing limited to the cluster Spectio could submit to directly.
- Passing datasets means: upload inputs and download outputs for every task. Registering a server path without a copy is an admin feature (`allow_path_paste`, `G:doc/source/admin/galaxy_options.rst:3796-3807`); a user-level route was not established **[to be validated]**.

### 4.3 Thousands of tasks

- One Galaxy job per task, in one history, plus a log dataset each if the tool needs an output. History behaviour at 10,000 items: **[to be validated]**.
- Status can be polled in one call per history (`GET /api/jobs?history_id=`, `G:.../api/jobs.py:286-306`); cancel is `DELETE /api/jobs/{id}` (line 657).
- Sites can cap concurrent jobs per user or destination (`G:doc/source/admin/jobs.md:599-618`). Handler and runner loops sleep 1 s by default (`galaxy_options.rst:5288-5318`). Real per-task overhead (API, queueing, metadata step) is **unmeasured**.
- Nextflow can throttle with `queueSize` and `submitRateLimit` (`N:docs/reference/config/executor.mdx:116-130`).

## 5. What routing, metering and records would really give

| Wanted | With shared paths | Note |
|---|---|---|
| Schedule and route | Same cluster only | TPV understands user-defined tools: a destination must accept `tool_type_user_defined`, and resources are fixed numbers in the tool definition (`user_defined_tools.md:91-95, 128, 223`). One tool per (image, cpu, memory, time) |
| Meter | Per-task Galaxy job metrics | Nextflow and Snakemake already report per task; users see Galaxy's only if the admin exposes them (galaxy-scenarios §9.1) |
| Record | Job, command, stdout | No inputs or outputs as datasets, so no provenance graph and nothing useful in a RO-Crate export |
| Pulsar | No | §4.2 |

## 6. Design, if it is ever built

Only for Nextflow, only on a shared filesystem.

1. Plugin `nf-galaxy`: `executor = 'galaxy'`, container-native.
2. For each distinct (image, resources), create a user-defined tool; command `cd '<workdir>' && bash .command.run`, one text input (not shell-quoted by Galaxy, the plugin must quote).
3. Submit with `POST /api/tools`; detect the end from `.exitcode` as grid executors do, plus one batched job-state poll; cancel with `DELETE`.
4. The user's Galaxy API key is a secret of the head job. It acts as the whole account as far as read (no scopes found **[to be validated]**).

**Spectio would still own everything it owns today:** launch, gates and QC, resume (the engine's cache), per-step monitoring, diagnosis, catalog, secrets. Galaxy adds a queue in front of the queue.

## 7. Cost: build and maintain

| | Galaxy executor | Galaxy-free path |
|---|---|---|
| Nextflow | New plugin, about 1,000-2,000 lines **[estimate]** (scale: the whole `nf-k8s` plugin is about 4,500 lines of Groovy) | `executor = 'slurm'` or Kubernetes: 0 lines of ours |
| Snakemake | New plugin, about 300-800 lines **[estimate]** (TES plugin about 350, SLURM plugin about 4,000) plus images with Snakemake | Upstream SLURM and Kubernetes plugins: 0 lines |
| Spectio | Galaxy connection, key storage, tool creation and cleanup, tests against a live Galaxy | None extra |
| Admin | Beta feature, role, allow-list, mounts, destination, TPV rule | None extra |
| Upkeep | Three moving contracts: user-defined tools (beta; the schema can get stricter, `user_defined_tools.md:48-53`), Nextflow executor classes (stability promise **[to be validated]**), Snakemake interface (majors 1 to 9 between 2023-08 and 2024-03, still 9.x, [PyPI](https://pypi.org/project/snakemake-interface-executor-plugins/#history)) | Engine upgrades only |

Size: **L**, and it stays L in upkeep. To use Galaxy's community, the cheaper route remains scenario A of galaxy-scenarios (a Galaxy tool launches a Spectio run).

## 8. One throwaway spike (only if question 4 says yes)

No plugin. Run a small Nextflow pipeline once, then replay its `.command.run` directories as jobs of a hand-written user-defined tool, on the lab Galaxy with its admin's agreement (a local Galaxy cannot give real queue numbers).

**Done when** a dated note shows:

1. submit-to-start and end-to-visible overhead (median and p95) for 200 jobs, 50 at a time, against the same scripts sent with `sbatch`;
2. a job in a `community.wave.seqera.io` image reads symlinked inputs and writes the work directory, and which account owns the files;
3. a second user's tool tries to read the first user's work directory: refused, or not;
4. the history page and one job page with 200 jobs;
5. the exact list of admin settings changed.

**Proposed bar to reopen:** (3) refused, and median overhead under 10 s.

## 9. Still unverified

- Lab Galaxy: version, whether user-defined tools can be enabled, destinations, real user or service account, mounts.
- Per-task API and queue overhead; histories with thousands of jobs.
- Whether a user-defined tool with no output is accepted.
- Network access from the head job's node to the Galaxy API.
- API key scopes; non-admin registration of server files without a copy.

## 10. Questions for Thomas

1. **What need would the executor meet?** Example A: "a postdoc has a Galaxy account but no SLURM account and wants to run nf-core". Example B: "the facility wants all compute counted in Galaxy". A: our design does not serve it either, since the head job and work directory stay on the cluster. B: SLURM accounting, where enabled, already records these jobs. Do you have another case?
2. **Would you ask the lab Galaxy admin** for user-defined tools with the lab's data mounted? Example: with one job account, a colleague with the role writes a two-line tool that lists and reads your run directory. (Same underlying question as galaxy-scenarios question 7.)
3. **Accept the no-go and keep "Galaxy launches Spectio" (scenario A) as the only compute link?** Example: a Galaxy user clicks "Run in Spectio", sees one job with a link; the per-step view stays in Spectio.
4. **Spike anyway, or drop?** Example: 200 short FastQC tasks through the lab Galaxy, to learn whether the overhead is 3 s or 60 s per task.

## 11. Open for discussion (Thomas, 2026-12-19: "à discuter"; nothing is started)

| Option | What it means | Cost | For | Against |
|---|---|---|---|---|
| **a. No-go, plus scenario A** | Galaxy starts a Spectio run; steps stay in Spectio. Scenario A is **not built** (spikes only, [scope audit](scope-audit-2026-12-19.md) row 45) | M *est.* | the cheap way to reach Galaxy users | Galaxy sees one job, not the steps |
| **b. Spike first** (§8) | measure overhead and isolation on the lab Galaxy | small for us; needs the admin to enable a beta feature | replaces two unknowns by numbers | no decision depends on it until there is a need (question 1) |
| **c. Wait** | nothing now; reopen on a real need or a Galaxy TES API | none | no upkeep | no Galaxy link at all |

Recommendation: **c** until someone names the need of question 1, then **a**.

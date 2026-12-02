# Spike: introspecting the Snakemake and Nextflow stacks (2026-12-02)

Issue #457 (engine stack). Branch `spike/engine-stack`, files in `spikes/engine-stack/`. Throwaway code; the facts are the product. Every fact below is a command and its output, a `file:line` in an installed package, or a URL. **[to be validated]** marks what no source settled. No cluster, no container engine and no network service was used (a fake `docker` and fake SLURM commands that only log their argv; see 1.6 and 2.4). Context: `software-deps-2026-12-02.md` and `config-files-evaluation-2026-12-02.md`, both in `docs/research/` on branch `feat/profiles-layers`.

Environment: `uv run --no-project --with snakemake --with snakemake-executor-plugin-slurm --with snakemake-storage-plugin-{s3,http,zenodo,fs}` (wrapper `spikes/engine-stack/smk.sh`) gave snakemake 9.27.2, executor-plugin-slurm 2.8.0, interface-executor-plugins 9.4.0, interface-storage-plugins 4.4.1, interface-common 1.23.0, storage s3 0.3.6, http 0.3.1, zenodo 0.1.5, fs 1.1.3. Nextflow 26.04.6 (`~/.pixi/bin/nextflow`); the pixi env also holds a 26.10.5 jar.

## 1. Snakemake

### 1.1 CLI flags and profile keys (answer 1a)

`python spikes/engine-stack/introspect_smk.py` builds `snakemake.cli.get_argument_parser()` (cli.py:402; it ends with `ExecutorPluginRegistry().register_cli_args(parser)` and the storage, report, logger and scheduler registries, cli.py:1881-1885) and walks `parser._actions`. Output: `wrote spikes/engine-stack/smk-stack.json: 196 cli options, 39 plugin settings, 22 slurm resource names`. The sheet has, per option: flags, `profile_key`, dest, argparse group, action, nargs, type, default, choices, env var, help. 151 options are Snakemake's own, 45 come from plugins (executor, storage, report, logger, scheduler).

- A profile key is the long option without `--` (profiles.py `ProfileConfigFileParser`, a configargparse YAML parser). Dict values are rewritten to `k=v` lists for ten keys (`set-threads`, `resources`, `set-scatter`, `batch`, `set-resource-scopes`, `default-resources`, `config`, `groups`, `group-components`, `consider-ancient`) and `a:k=v` for `set-resources` (profiles.py, `format_one_level_dict`, `format_two_level_dict`). A relative value that exists inside the profile directory becomes an absolute path (profiles.py, `(profile_dir / value).exists()`).
- Plugin options are real parser options, so they are valid profile keys: `storage_probe.py` with `storage-s3-endpoint-url: http://minio:9000`, `storage-s3-retries: 9` and `storage-zenodo-sandbox: true` printed `endpoint_url ['http://minio:9000'] | retries ['9'] | zenodo sandbox True`. Values come back as lists because plugins that `support_tagged_values` use `nargs="+"` (`TAG::value`, snakemake_interface_common/plugin_registry/plugin.py:179-193). Plugin option defaults in the parser are `dataclasses.MISSING`; the real defaults live in 1.2.
- Choices worth keeping: `--executor` in `[slurm, slurm-jobstep, local, dryrun, touch]`; `--software-deployment-method/--sdm` in `[apptainer, conda, env-modules]` (this settles the spelling flagged in software-deps §1); `--use-apptainer`, `--apptainer-prefix`, `--apptainer-args`, `--conda-prefix`, `--use-envmodules`, `--container-image` (default `snakemake/snakemake:v9.27.2`), `--shared-fs-usage`, `--default-storage-provider`, `--default-storage-prefix`, `--local-storage-prefix` all exist in 9.27.2.

### 1.2 Plugin settings (answer 1b)

`PluginBase.get_settings_info()` (plugin.py:103-132) gives name, cliarg, help, required, default, type, choices, nargs, env_var; the script adds the dataclass field type. Env vars exist only for fields declared with `env_var`; the name is `SNAKEMAKE_<PREFIX>_<FIELD>` (plugin.py:325-327). Executor slurm has 21 settings, none required, no env var: `--slurm-array-jobs`, `-array-limit` (1000), `-disable-memory-fudge`, `-logdir`, `-keep-successful-logs`, `-delete-logfiles-older-than` (10), `-init-seconds-before-status-checks` (40), `-requeue`, `-no-requeue`, `-exclude-failed-nodes`, `-no-account`, `-partition-config`, `-efficiency-report`, `-efficiency-report-path`, `-efficiency-threshold` (0.8), `-jobname-prefix`, `-status-command`, `-status-attempts` (5), `-qos`, `-reservation`, `-pass-command-as-script`. Storage:

| plugin | field (flag `--storage-<p>-<field>`) | default | required | env var |
|---|---|---|---|---|
| s3 | `endpoint_url`, `region` (`us-east-1`), `access_key`, `secret_key`, `token`, `signature_version`, `retries` (5), `max_requests_per_second` | None | no | `SNAKEMAKE_STORAGE_S3_{ENDPOINT_URL,REGION,ACCESS_KEY,SECRET_KEY,TOKEN}` |
| zenodo | `access_token`, `restricted_access_token`, `sandbox` (false), `max_requests_per_second` | None | `access_token` (when the plugin is used; a workflow without zenodo files ran fine) | `SNAKEMAKE_STORAGE_ZENODO_{ACCESS_TOKEN,RESTRICTED_ACCESS_TOKEN}` |
| http | `auth`, `allow_redirects` (true), `supports_head` (true), `max_requests_per_second` | None | no | `SNAKEMAKE_STORAGE_HTTP_AUTH` |
| fs | none | | | |

### 1.3 Resource names read by the SLURM plugin (answer 1c)

They are job resources, not flags. `slurm_resources()` in the script parses the plugin source with `ast` (`<x>.resources.get("n")`, `<x>.resources.n`, `getattr(<x>.resources, "n")`, in `snakemake_executor_plugin_slurm` and `-slurm_jobstep`). 22 names, first hit each (all hits are in `smk-stack.json`):

| resource | effect | source |
|---|---|---|
| `slurm_partition` | `-p`; else auto-selection from `--slurm-partition-config`, else default partition | `__init__.py:1684-1729` |
| `slurm_account` | `-A`, validated with `sacctmgr`; split on `,` and spaces, one submission per account | `__init__.py:1632-1655` |
| `runtime` | `-t` (warning when absent) | `submit_string.py:115`, `__init__.py:867` |
| `mem_mb`, `mem_mb_per_cpu` | `--mem` / `--mem-per-cpu` (per-cpu wins) | `submit_string.py:130-133` |
| `cpus_per_task`, `cpus_per_gpu`, `threads` | `--cpus-per-task` (else threads) | `partitions.py:366`, `slurm_jobstep/__init__.py:283-295` |
| `constraint`, `qos` | `-C`, `--qos` (empty string is passed through) | `submit_string.py:122-128` |
| `nodes`, `tasks`, `tasks_per_node`, `mpi` | `--nodes`, `--ntasks`, `--ntasks-per-node`; MPI rules raise `WorkflowError` | `submit_string.py:135-198` |
| `gpu`, `gpu_model`, `gres`, `tasks_per_gpu` | `--gpus=model:n`, `--gres` (regex-checked) | `utils.py:362-401`, `submit_string.py:159-168` |
| `cluster`, `clusters`, `slurm_cluster` | `--clusters` | `submit_string.py:107-113` |
| `slurm_extra` | appended verbatim; options the plugin owns are rejected | `submit_string.py:206`, `validation.py:119` |

Sbatch also gets `--export=ALL` (`submit_string.py:90`). So there is no `slurm_mem` or `slurm_time`; the names are `mem_mb` and `runtime`.

### 1.4 Version constraints (answer 1d)

From `importlib.metadata` (`requires` in the sheet): snakemake 9.27.2 requires `snakemake-interface-common<2.0,>=1.20.1`, `-executor-plugins<10.0,>=9.3.2`, `-logger-plugins<3.0.0,>=1.1.0`, `-report-plugins<2.0.0,>=1.2.0`, `-scheduler-plugins<3.0.0,>=2.0.0`, `-storage-plugins<5.0,>=4.4.1`; Python `>=3.11`. executor-plugin-slurm 2.8.0 requires `-executor-plugins<10,>=9.4.0`, `-common<2,>=1.23.0`, `-slurm-jobstep<1,>=0.6.0`. Storage plugins: s3 `storage-plugins>=4.2.3,<5`, others `>=4.1.0,<5`, all `common<2`. The family is bounded by interface majors, not by the snakemake version, so one pin set (snakemake + slurm plugin + storage plugins) installs consistently; a plugin newer than the interface it needs (slurm 2.8.0 wants executor-plugins 9.4.0) forces the interface up. The existing floor (job_info events need slurm plugin >= 2.8.0) matches the installed version.

### 1.5 Misspelt resource and unknown keys (answers the dry-run question)

`spikes/engine-stack/profile_checks.sh` (output in `profile-checks.out`), rule `a` has `slurm_partion="oops"`:

- `snakemake -n --jobs 1 --executor slurm` works without SLURM (exit 0, plan printed) and says nothing about `slurm_partion`; the dry run never reaches the plugin's submit code. The resource shows as `resources: ... slurm_partion=oops ...` in the job summary: any name is a valid resource.
- Real submission path with stubs (1.6): the `sbatch` line has `-A acc1 -t 5 --mem 100 --ntasks=1 --cpus-per-task=1` and no `-p`. Misspelt resource: silently ignored, no warning.
- Unknown profile key (`not-a-real-key: 5`): error, exit 2, `snakemake: error: unrecognized arguments: --not-a-real-key=5`. The parser is built without `ignore_unknown_config_file_keys` (configargparse.py:1298-1299 default False), so the key is replayed as an argument and rejected.
- `set-resources` for a rule that does not exist (`nosuchrule`): accepted silently, exit 0. A resource misspelt in a profile is as silent as one in the rule.

So Spectio must check resource names itself (1.3 list plus the pipeline's own); Snakemake validates profile keys but not resource names.

### 1.6 Fake SLURM

`spikes/engine-stack/fakeslurm/` holds stubs for `sbatch sacct squeue scontrol sinfo sacctmgr sshare scancel` that append argv to `$FAKESLURM_LOG`. The plugin calls, in order: `scontrol show config`, `sacctmgr -n -s list user <user> format=account%256`, `sinfo -o %P`, `sbatch ...`, then `sacct -X --parsable2 --clusters all --noheader --format=JobIdRaw,State ...` (also `sshare` when no account is given). Record: `results/fake-sbatch-misspelt-resource.txt`. This tests argument building only.

### 1.7 `--workflow-profile none` (coordinator's check)

Workflow `spikes/engine-stack/wfp`: `profiles/default/config.yaml` sets `set-resources: {a: {mem_mb: 1000}}` and `configfile: extra.yaml` (`from_default: 7`); user profile `userprof` sets `a: mem_mb: 2000`. Output of `profile_checks.sh` (`snakemake -n --cores 1 ...`, last line of each case is the resolved `mem_mb`):

| case | "Using profile" line | config | mem_mb |
|---|---|---|---|
| (0) no profile | `workflow specific profile profiles/default` | `{'from_default': 7}` | 1000 |
| (i) `--profile P` | `profiles ../userprof and workflow specific profile profiles/default` | `{'from_default': 7}` | 1000 (default wins, as in S10) |
| (ii) `--workflow-profile none --profile P` | `profile ../userprof` | `{}` | 2000 |
| (iii) `--workflow-profile none --profile <abs>/profiles/default --profile P` | both, default first | `{'from_default': 7}` | 2000 (later `--profile` wins) |
| (iii-b) same, default last | | `{'from_default': 7}` | 1000 |
| (iii-c) as (iii) from another cwd (`--directory wfp`) | | `{'from_default': 7}` | 2000 |
| (iv) `--workflow-profile nonexistent --profile P` | `profile ../userprof` | `{}` | 2000 |

- `none` is accepted and stops the implicit `profiles/default`. Source: cli.py:1907 `if args.workflow_profile != "none":` guards the whole workflow-profile lookup; a missing name falls through with no workflow profile (case iv), silently. `--profile none` is a separate, older switch (cli.py:1934-1936) and cannot be mixed with other profiles.
- Re-injecting the pipeline default as an explicit first `--profile` keeps its values and lets the user profile override per top-level key (the CLI text says later `--profile`s override top-level entries, cli.py:483-488). Relative paths inside the re-injected profile still resolve: `configfile: extra.yaml` was found while cwd had no such file (case iii-c), because the parser rewrites existing relative values to `<profile_dir>/<value>` (profiles.py).
- Override is per top-level key: a `set-resources` in the user profile replaces the whole `set-resources` of the default profile, it does not merge rule by rule **[to be validated]** with two rules (only rule `a` was tested).

## 2. Nextflow 26.04.6

### 2.1 Lint and the strict parser (answer 2a)

`nextflow lint` exists (`nextflow help lint`: `-o full|extended|concise|json|markdown`). On `nxf/bad.config` (`process.memroy`, `executor.queueSzie`, `proces.cpus`, `apptainer.autoMount`, `def x = 1`):

- `nextflow lint -o json bad.config` reports 1 error only: line 8, `Variable declarations cannot be mixed with config statements` (`def`). Without the `def` line, and on a file with `process { memroy = ...}`, `foo.bar = 1`, `executor { queueSzie = 5 }`, lint prints `1 file had no errors`. Lint does not validate option names.
- `nextflow -C bad.config config` (same `def`) fails: `Error bad.config:8:1: Variable declarations cannot be mixed with config statements` then `ERROR ~ Config parsing failed`. With `NXF_SYNTAX_PARSER=v1` the same file parses (the strict parser is the default in 26.04).

### 2.2 `nextflow config` and unknown options (answer 2b)

`nextflow -C bad2.config config -o json` (use `-C`, otherwise `~/.nextflow/config` is merged in) prints `WARN: Unrecognized config option 'process.memroy'`, `'executor.queueSzie'`, `'proces.cpus'`, `'apptainer.autoMount'` and still prints the config, exit 0. Valid `executor.queueSize` is not flagged. Selectors are checked too (`process.withName:FOO.memroy` and `withLabel ... cpuz` warn as `process.memroy`, `process.cpuz`), as is an unknown scope (`foo.bar`). The warnings go to stdout, before the JSON; `-q` removes them, so a machine check must run without `-q` and parse `^WARN: Unrecognized config option '(.+)'$`. `nextflow run` prints the same warnings and runs on (`nxf/bad5.config` with `hello.nf`: both warnings, `[SUCCESS] completed=1`). Plugin scopes: `aws.regoin = "x"` is not flagged when nf-amazon is not loaded (`ConfigValidator` has `isMissingCorePluginScope` and `CORE_PLUGIN_SCOPES`, `javap -p nextflow.config.ConfigValidator`).

### 2.3 Machine-readable option list (answer 2c)

Yes, from the jar, not from a CLI. There is no schema file or `nextflow config` mode for it. The spec is `nextflow.config.spec.SpecNode.ROOT` (core scopes `nextflow`, `process`, `env`, `params`, `profiles`, `plugins`) plus every class in `META-INF/extensions.idx` that implements `ConfigScope` and carries `@ScopeName` (`ConfigValidator.loadPluginScopes` calls `Plugins.getExtensions(ConfigScope)`, `javap -c`). `nxf/DumpSpec.java` does the same: `java -cp nextflow-26.04.6-one.jar DumpSpec.java > nf-config-spec.jsonl`:

- core 26.04.6: 266 nodes (scopes incl. `executor`, `docker`, `apptainer`, `conda`, `trace`, `workflow`; options with Java types and descriptions): `nf-config-spec.jsonl`.
- nf-amazon 3.9.2 (the default for 26.04.6, `META-INF/plugins-info.txt` in the jar; installed with `NXF_PLUGINS_DIR=<dir> nextflow plugin install nf-amazon@3.9.2`) adds 50 nodes (`aws.accessKey`, `aws.batch.*`, ...): `nf-config-spec-plugin-nf-amazon-3.9.2.jsonl`. The locally cached nf-amazon 2.15.0 declares no ConfigScope (extensions.idx lists executors and file system classes only).
- 26.10.5 jar: 340 nodes, 74 added and 0 removed against 26.04.6 (new `agent` scope among them). The spec is per version.
- Caveats: `SpecNode` is internal API, not a contract; running it needs a JVM and the version's jar; the types are Java types, not a JSON schema; plugin scopes need the plugin jars of the same run. Upstream docs (https://docs.seqera.io/nextflow/reference/config) are the human form. Whether Seqera plans to publish this spec as a file: **[to be validated]**.

### 2.4 Container plus conda (answer 2d)

Source at tag v26.04.6 (`modules/nextflow/src/main/...` unless noted):

- `processor/TaskRun.groovy:666-671`: `getCondaEnv0()` returns an env when `config.conda` is set and `getCondaConfig().isEnabled()`; it never looks at the container.
- `processor/TaskRun.groovy:798-800`: `isContainerEnabled()` is `getContainerConfig().isEnabled() && getContainer()!=null`; it never looks at conda.
- `executor/BashWrapperBuilder.groovy:299` `runWithContainer = containerEnabled && !containerNative`; `:356` `binding.conda_activate = getCondaActivateSnippet()` is set whatever `runWithContainer` is (`:556-566`).
- `resources/nextflow/executor/command-run.txt:168` puts `{{conda_activate}}` in `nxf_main`, on the host, before `:178` runs `nxf_launch`, whose body (`:127`) is the container command.

So neither wins: both are applied, and conda is activated on the host while the task script runs inside the container. Run (fake `docker` on PATH, no daemon; `nxf/both.nf`, `both.config` with `docker.enabled=true`, `conda.enabled=true`, `conda` set to a directory) and the generated `.command.run` (`nxf/both-command-run-excerpt.txt`) has `nxf_launch() { docker run -i --cpu-shares 1024 -e "NXF_TASK_WORKDIR" -v ... }` and, in `nxf_main`, `source $(conda info --json | awk ...)/bin/activate <env dir>` before it. Consequences: with Docker the container does not inherit the host env (only `-e NXF_TASK_WORKDIR` and mounts), so the conda env is created and activated for nothing; with Apptainer the host env passes through by default, so the host conda `PATH` may leak into the container **[to be validated]** (apptainer is not installed here). Conda also needs to exist and be creatable on the node even when the container does the work. Hence software-deps, decision item 1 ("One method or a set"): model the choice as one of container, conda, modules, none, and set the other switches off, as nf-core profiles do.

## 3. Storage

- Snakemake s3: settings reach the plugin as CLI flags, profile keys (`storage-s3-*`, 1.1) or the env vars of 1.2. With `access_key` unset the plugin passes `None` to `boto3.resource(...)` (`snakemake_storage_plugin_s3/__init__.py:139-146`), so boto3's default credential chain applies (`AWS_ACCESS_KEY_ID`, `~/.aws`; https://boto3.amazonaws.com/v1/documentation/api/latest/guide/credentials.html). The plugin also sets `AWS_REQUEST_CHECKSUM_CALCULATION` and `AWS_RESPONSE_CHECKSUM_VALIDATION` to `when_required` in `os.environ` (`__init__.py:38-39`). Use: `--default-storage-provider s3 --default-storage-prefix s3://bucket`, or a `storage:` directive. Env vars are passed to SLURM jobs by `--export=ALL` (1.3), so a secret in the submit environment reaches the jobs.
- Snakemake zenodo: `--storage-zenodo-access-token` or `SNAKEMAKE_STORAGE_ZENODO_ACCESS_TOKEN` (required when the plugin is used, `zenodo/__init__.py:41-49`); `--storage-zenodo-sandbox` for sandbox.zenodo.org; queries are `zenodo://record/<id>/<path>` or `zenodo://deposition/<id>/<path>` (`:92-102`). Tokens given as flags show in `ps` and in the logged command; prefer env vars (Spectio: never put them in a profile file).
- Nextflow auto-load: yes, two ways. (1) `PLUGINS_MAP = [s3:'nf-amazon', gs:'nf-google', az:'nf-azure', seqera:'nf-tower']` in `nf-commons/src/main/nextflow/file/FileHelper.groovy:365`, used at `:377` (`Plugins.startIfMissing`) when a path with that scheme is opened. (2) `PluginsFacade.defaultPluginsConf` adds nf-amazon when `process.executor == 'awsbatch'` or `workDir`/`bucketDir` starts with `s3://` (`nf-commons/.../plugin/PluginsFacade.groovy`, `defaultPluginsConf`, `:491`). `NXF_PLUGINS_DEFAULT=false` disables both (`PluginsFacade.groovy:220-222`, `startIfMissing`).
- Offline: `NXF_PLUGINS_DIR` sets the plugin root (`PluginsFacade.groovy:98-101`; else `$NXF_HOME/plugins`), `NXF_OFFLINE=true` removes the remote registry (`:66`, `:254`, `:414-416`), `NXF_PLUGINS_REGISTRY_URL` points at a mirror (`:130`), `NXF_PLUGINS_ALLOWED` restricts ids (`:572`). Run with `plugins { id "nf-amazon@3.9.2" }` and `NXF_OFFLINE=true`: empty `NXF_PLUGINS_DIR` gives `ERROR ~ Plugin with id nf-amazon not found in any repository`; a dir holding `nf-amazon-3.9.2/` runs (`[SUCCESS] completed=1`). Pin with `plugins { id 'nf-amazon@3.9.2' }` (`PluginRef.parse`, `PluginRef.groovy:47-48`: `id@version`); unpinned plugins use the version baked in the jar (`nf-amazon@3.9.2` for 26.04.6). Pre-seed the dir with `nextflow plugin install <id>@<version>`.

## 4. EESSI (docs only)

Init, from https://www.eessi.io/docs/using_eessi/setting_up_environment/: `source /cvmfs/software.eessi.io/versions/2023.06/init/bash` (any supported version in the same path), or the Lmod-only form `source /cvmfs/software.eessi.io/versions/2023.06/init/lmod/bash`; with an existing Lmod >= 8.6: `module unuse $MODULEPATH; module use /cvmfs/software.eessi.io/init/modules; module load EESSI/2023.06`. The page says EESSI is "not designed to mix modules coming from EESSI and from your system" and that older Lmod needs `unset MODULEPATH` first; it says nothing on batch or non-interactive shells.

- Snakemake: rule `envmodules: "GCC/12.3.0"` plus `--use-envmodules` or `--sdm env-modules` (choice confirmed in 1.1; https://snakemake.readthedocs.io/en/stable/snakefiles/deployment.html). The job command becomes `module purge && MODULES_VERBOSITY=concise module load <names>; <cmd>` (`snakemake/deployment/env_modules.py:16`). The shell must already define `module`, and `module purge` may unload `EESSI/<v>` itself and its MODULEPATH, so the init has to be repeated or re-loaded **[to be validated]**.
- Nextflow: `process.module = 'GCC/12.3.0:OpenMPI/4.1.5'` (`:` separates, https://docs.seqera.io/nextflow/reference/process/directives/module); the wrapper defines `nxf_module_load` (`executor/modules-env.txt:16-29`) and calls it in `.command.run` (`BashWrapperBuilder.groovy:535`, `:547-552`) using the shell's `module` function. Put the EESSI init before it with `process.beforeScript = 'source /cvmfs/software.eessi.io/versions/2023.06/init/bash'` (`BashWrapperBuilder.groovy:355`, `:542-543`); in `command-run.txt` `{{before_script}}` (`:166`) comes before `{{module_load}}` (`:167`), and both run on the host before `{{conda_activate}}` and before the container launch, so modules do not enter a container either.
- Both: CVMFS must be mounted on the compute nodes, and `module` must exist in a non-interactive `bash` there. EMBL's `EMBL_HD` profile already points Apptainer at `/cvmfs/singularity.galaxyproject.org` (software-deps §1), so some CVMFS exists; `software.eessi.io` is **[to be validated]**.

## 5. What Spectio can build from this

1. **Fact sheet generation**: `introspect_smk.py` becomes a per-version job (pin set in, JSON out) giving flags, profile keys, plugin settings with env vars, and the SLURM resource names with `file:line`; `DumpSpec.java` does the Nextflow side per engine version and per plugin set. The UI lists valid keys and resource names from these sheets, keyed by engine and plugin versions, and the sheet is committed or built into the runner image.
2. **Checks at launch**: (a) Snakemake profile keys are validated by the engine (exit 2) but Spectio can pre-check them against the sheet to give a message earlier; (b) resource names (`slurm_partion`) and `set-resources` rule names are never validated by Snakemake: check them against the sheet and the pipeline's rules, warn on unknown; (c) Nextflow: run `nextflow -C <layers> config` without `-q` and fail or warn on `Unrecognized config option`, and `nextflow lint` for syntax and `def`; (d) one software method per run (2.4); (e) required plugin settings (`zenodo access_token`) and env var presence without logging values; (f) offline runs: `NXF_OFFLINE` with the pinned plugin present in `NXF_PLUGINS_DIR`; (g) profile composition: the default layer is `--workflow-profile none --profile <pipeline default> --profile <user>` (1.7).
3. **Canary**: a tiny dry run per compute at registration or before a run, `snakemake -n --executor slurm` (no SLURM needed for the plan) and `nextflow config` plus `nextflow run` of a one-process pipeline, to catch missing plugins, bad keys and version drift; plus a one-job submit that prints `module list`, the container engine version and the effective resources.

## 6. SLURM checks still to run (sind or login1)

1. Real `sbatch` with `slurm_partition` set: honoured; behaviour for a nonexistent partition and for `--slurm-partition-config` auto-selection (format and the `-p` chosen).
2. `slurm_account` validation against real `sacctmgr`: error text for a wrong account; `--slurm-no-account`.
3. `runtime` forms (`5`, `"1h"`) and `-t`; `mem_mb` versus `mem_mb_per_cpu`; `qos`, `constraint`, `gres`, `gpu` on a site that has them; `slurm_extra` forbidden options.
4. A misspelt resource under real SLURM still ignored (here only seen with stubs).
5. `--export=ALL` carries `SNAKEMAKE_STORAGE_*` and AWS variables to the job; s3 and zenodo reachable from compute nodes.
6. Job status polling with real `sacct` (`--slurm-status-command`, `--slurm-init-seconds-before-status-checks`) and cancellation.
7. EESSI or Lmod: `module` defined in the job's shell, `module purge` against `EESSI/<v>`, `beforeScript` order in Nextflow, `software.eessi.io` mounted on nodes.
8. Container plus conda in Nextflow with Apptainer (host env leak) and in Snakemake `--sdm conda apptainer`; Apptainer inside sind's worker image.
9. Nextflow on SLURM with `process.executor='slurm'`, `clusterOptions`, `queueSize`; `NXF_OFFLINE` and a shared `NXF_PLUGINS_DIR` on compute nodes; warnings for plugin scopes with nf-amazon loaded.
10. Two-rule `set-resources` override across profile layers (1.7, last bullet).

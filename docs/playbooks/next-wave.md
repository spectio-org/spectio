# Next wave: proof-testing, MosaiCatcher, UI redesign, multi-user (from 2026-11-30)

Decided with Thomas on 2026-11-26. It runs in dev mode ([autopilot §15](autopilot.md#15-dev-mode-features-first-gates-at-the-milestone-thomas-2026-11-26)), until the budget is exhausted, with 3 or 4 tracks in parallel and one dedicated agent per track.

## 1. Release criteria

0.0.1-rc1 is **postponed**. Spectio goes to its first users only when all four of these hold:

1. **Corpus green.** 5 to 10 pipelines per engine (Nextflow, Snakemake), plus single modules, pass end to end on the login node.
2. **Central UI live.** The multi-user UI runs on Kubernetes with EMBL OIDC.
3. **MosaiCatcher validated.** A real mosaicatcher run is followed in Spectio and its results open there.
4. **UI redesign done.**

## 2. Tracks

### T1. Corpus, proof-tested by agents

- **Public sources.** nf-core pipelines with their `test` profile; snakemake-workflows repositories with a `.test` directory; nf-core/modules and snakemake-wrappers for single modules **[to be validated: which ones ship small test data]**. The #354 demonstrators are part of the corpus too: Strand-seq with the watcher, and an nf-core fork.
- **Custom pipelines.** Thomas gives a list. Claude searches WorkflowHub, public git.embl.de and EMBL GitHub organisations, and proposes more. Thomas validates before anything runs.
- **Runs.** One agent per pipeline launches it through the CLI and the API, on minikube first, then on the login node. Small SLURM runs on `/scratch` are allowed for the whole wave without asking.
- **Matrix.** Engine × source (Git, path, WorkflowHub) × software (conda, Apptainer, none) × executor (local, SLURM) × feature (parameter schema, configfile, profiles, entry scripts, failure and resume).
- **Results.** A matrix page in the docs and an artifact dashboard. Each failure becomes an issue. Conformity (#369) is shown to users as a list of capabilities, with no global tier.

### T2. MosaiCatcher as the reference case

- **Base view.** The table and the graph are as simple as possible. Rules a run never uses are hidden, behind an expandable "N unused rules" counter.
- **End of a run:**
  - the Results tab comes first;
  - the declared outputs (targets, publishDir) are listed;
  - the results folder path can be copied;
  - a "send to depictio" button (#361).
- **Data.** First the repository's test data, then a real Strand-seq sample taken from a past run (read only).
- **QC gates.** An inventory of what exists (spec, code, UI) and a proposal. Nothing is built in this wave.

### T3. UI redesign (every page)

- **References.**
  - Seqera Platform: from its public docs, and from a free account Thomas signs in to in Chrome; Claude drives the signed-in tab and never handles credentials.
  - Galaxy, the Snakemake monitors (panoptes, WMS), Flyte, Prefect and Dagster.
- **Direction.**
  - Close to depictio, with three directions on boards for Thomas to choose; the sidebar stays.
  - The logo wordmark: three proposals, aligned with depictio.
- **Known problems.**
  - Huge tables: add display modes, and hide columns that are all zeros.
  - Wasted space, and too few light icons.
  - The run status should be clearer.
  - Logs are isolated: move them to a live, collapsible bottom panel, with per-task logs opened from the task's row.
  - Results should be one click away at the end of a run.
- **A running run shows:**
  - the SLURM queue (pending reason, start estimate);
  - progress with an ETA;
  - live CPU and memory;
  - the end of the log.
- **About.** The Spectio version, commit and build date; the engine and plugin versions; the runner and server versions, with a warning when they differ; links and licences.
- **Phone.** Everything should work there, but at the lowest priority, with lightweight checks.
- **Planned now, built later.** LabID inputs and outputs, pushing outputs to depictio, and an identity shared with both.
- **Thomas's review rounds of 2026-12-01 and 2026-12-02.**
  - **Done** (merged in #458):
    - Run C, Pipeline C and Compute B;
    - section colours for buttons;
    - the stepper connectors;
    - the Origin column and the column picker on Runs;
    - per-column filters;
    - progress bars of equal size;
    - tighter processes with a cleaner state icon;
    - tasks by tag or wildcards, without repeating the process name;
    - a process-level master-detail instead of the job drawer;
    - depictio-style run tabs;
    - a failed run in the same layout as a running one;
    - the Git revision picker (`GET /api/v1/workflows:revisions`, security-reviewed);
    - the avatar centred in the sidebar (Thomas to confirm).
  - **Still open:**
    - the column picker on every table;
    - per-column search and filters in the large Launch browse modal;
    - server-side filters on Runs once runs are many;
    - column reordering from the keyboard in the display menu;
    - the top bar carries the page's compact head when scrolled;
    - the Home landing;
    - "catalog" vs "Launchpad" wording (Thomas: "très important");
    - Snakemake wildcards from a structured source instead of parsing the tag.
  - **Kept for later (Thomas, 2026-12-02, "gros improvements", to pick up next):**
    - **Run page, tabs.**
      - The 5 tabs (Summary, Jobs, Parameters…) sit in their own container, separate from the bar.
      - They stay on screen when scrolling; the UX needs rethinking.
      - Clicking a task jumps back to the Summary tab, which is not good.
    - **Run page, breadcrumb.** In the Summary › Task › FASTQC › Task trail, the chevron is misplaced.
    - **Process-level summary.** Tasks done, cached and failed, and the shortest, median and longest durations, shown in a more graphic, condensed and visual way.
    - **Parameters panel:** much better structured and cleaner.
    - **Facts:** optimise the layout.
    - **Graph:** rework the UI of the settings and controls, optimised as the rest was.
    - **Everywhere:** optimise space further, use more light icons, better visuals.
    - **Account.**
      - Sign out goes on the Profile page.
      - Clicking Account opens Profile directly, with no intermediate menu.
      - Many settings can move to Account.
      - "About Spectio" in Account is useless.
    - **About:** show the commit.
    - **Look at Open OnDemand** (Thomas, 2026-12-02): how its HPC portal presents jobs, files and interactive apps. Use it as a reference next to Seqera Platform.

### T4. Catalog and Launch

- **Adding a pipeline or a module** (a major point) offers three paths, and the mandatory metadata stays minimal:
  1. paste a URL, and Spectio infers and pre-fills the rest;
  2. a step-by-step wizard;
  3. a registry search (nf-core, the Snakemake catalog, WorkflowHub) with a one-click Add.
- **Checks on adding:** static inspection; a short test run, which earns a "tested" badge; the capability list.
- **Metadata fetched when available:** licence and citation, repository health, software and containers, inputs and outputs.
- **An entry's page:** its identity, how to launch it, its history (recent runs, success rate) and its structure.
- **Single modules:**
  - as their own catalog entries, which Spectio wraps in a mini-workflow;
  - as a single target of an existing pipeline.
- **Launch inputs:**
  - a file browser through the runner;
  - an editable sample sheet, from a folder or a CSV;
  - a pasted path, which is checked;
  - LabID samples (designed now, built later).
- **Parameters:** required ones first, the rest in folded groups, plus named presets.
- **Engine versions:**
  - chosen at three levels: a default in the execution profile, an override at Launch, or fixed per pipeline;
  - the compute lists the versions available;
  - each version comes from site modules or EESSI when present, otherwise from a download into a cache.
- **Updates and resume:**
  - a new pipeline version is flagged only;
  - after a failure, two actions: resume as is, or resume with changed parameters and resources.

### T5. Multi-user on Kubernetes (#355)

1. **Locally, on minikube.**
   - Accounts and sessions, with each runner bound to its user.
   - OIDC sign-in reused from depictio's code, tested against a local provider (Dex or Keycloak).
   - An admin audit log, and a history of events on each run.
2. **Deployment** to the namespace `datasci-spectio-dev-internal`.
   - It runs with OIDC not yet connected; Thomas signs in with a link only he can use.
   - The database is backed up daily from the first deployment, and a restore is tested.
3. **Ask IT** for a dedicated OIDC client, a DNS name and a certificate. They need the active deployment's URL. Then switch to EMBL OIDC.
- **Users.** Thomas first, then 2 or 3 pilot colleagues.
- **Network.** The login node reaches the internal ingress over outgoing HTTPS (`docs/research/runner-channel-spike-2026-11-25.md`); its certificate is self-signed for now.
- **Decided (Thomas, 2026-11-29, [decision log](../decisions/log.md)):**
  - catalog: every user adds personal entries; admins publish to the shared catalog;
  - runs: private by default, visible to the user's groups once shared;
  - groups: assigned by an admin, seeded from cluster UNIX groups (EMBL OIDC exposes one group only).
- **Open for Thomas:** in central mode, should fetching Git revisions (and inspect) use a host allow-list, or at least block private IPs? See the security review of the revisions endpoint, 2026-12-01.

### T6. CLI and plugins

- **CLI-launched runs.** Check that nf-spectio and the Snakemake plugin work end to end. A run launched from the CLI is tracked like any other, marked "launched from CLI", and can be relaunched from the UI.
- **Plugins on by default** in a new execution profile:
  - RO-Crate and provenance;
  - the efficiency report;
  - `snakemake --report`;
  - the Nextflow report, timeline and trace.

  A profile can turn them off, and the site (#398) can impose them.
- **AI agents (#356)** can read and launch or relaunch, with a token limited to one user.
- **Pilot docs:**
  - a first run in 5 minutes;
  - adding your own pipeline;
  - profiles and the cluster;
  - the CLI and plugins.

### T7. Config layers and admin rules (Thomas, 2026-12-02)

Research and boards are on branch `feat/profiles-layers`:
- the notes `docs/research/profiles-layers-`, `config-files-evaluation-` and `config-practice-2026-12-02.md`;
- the board `design/ui-canvas/Proposal-ConfigSimple.dc.html`.

Thomas: "bcp bcp mieux, on part là-dessus", provided it is graphically consistent.

- **Three levels:** Compute → Engine settings (per compute and engine) → Run settings (per pipeline and compute, up to 5 variants) → the launch form. "Pipeline profile" means the engine's own `-profile` / `--profile`.
- **Config is text in the engine's language**, stacked as whole files, and the engine merges them, as in Seqera Platform. Spectio never merges form fields into a user's file, and **never edits a file it does not own**: the pipeline's, the user's home config, or a lab file on the cluster. It adds its own layers on top.
  - Snakemake: Spectio passes `--workflow-profile none` and re-injects the pipeline's `profiles/default` as the first `--profile` (verified in the engine-stack spike).
- **UI, result first.** At Launch, one card "What the engine will use", with 4 or 5 key lines and a Cluster / Pipeline / This run chip on each.
  - The detail is on demand.
  - A **Result | Files** toggle, remembered per user: the files in priority order, Editable or Read-only, an editor for Spectio's own layers, and the effective config (`nextflow config`, or the merged profile).
- **Resource helpers** write engine-specific lines into the text (`withName`/`withLabel`; `set-resources`, `set-threads`, `slurm_partition`). They are also offered after an out-of-memory failure.
- **Lab config file:** pasted, or a path on the cluster with a snapshot at each launch and a warning when it changed.
- **Admin rules** per compute and engine, each setting Free, Bounded or Locked: parallel jobs, submit rate, partitions, memory and time caps, sbatch flags, account.
  - They are enforced by an admin layer passed last, and by a check of the engine-resolved config before launch, relaunch and resume.
  - A violation **blocks the launch** with a clear message; nothing is fixed silently.
  - SLURM QOS remains the hard limit.
- **Tests:**
  - helpers checked against golden files, for both engines;
  - the precedence matrix (N1–N13, S1–S12) automated across Nextflow 25.10, 26.04 and 26.10, and Snakemake 9.x with the SLURM plugin ≥ 2.8;
  - the same on sind, then on login1 at quiet hours, checking `sacct`;
  - an end-to-end check that the UI summary matches the engine's resolved config.
- **Build order:**
  1. UI slice 1, the Launch screens (branch `feat/config-layers-ui`);
  2. the server: preview with the effective config, Engine settings, Run settings, rules, and the launch passing the layers in order. The spec goes to `api-and-data-model.md` §5.14;
  3. UI slice 2: Compute › Engine settings, Run settings variants, Admin › Rules.

### T8. Engine stack and software dependencies (#457)

Spike: `docs/research/spike-engine-stack-2026-12-02.md` on branch `spike/engine-stack`.

- **The unit is the installed stack,** not the engine alone: Snakemake, its executor and storage plugins and the interface packages; Nextflow and its plugins. It is pinned per compute.
- **A fact sheet per version,** generated by introspection:
  - for Snakemake: its argument parser with the plugin registries loaded, the plugin settings, the resource names from the plugin source, and the package constraints;
  - for Nextflow: its config spec.

  Each release is diffed against the previous one. A canary CI matrix runs on every new version. An admin "Engine versions" screen shows the impact report, and the engine version is pinned per run.
- **Launch checks.** These catch what the engines accept in silence:
  - for Snakemake, a misspelt resource (`slurm_partion`), an unknown rule in `set-resources`, or a missing workflow profile;
  - for Nextflow, `WARN: Unrecognized config option` and `nextflow lint`.
- **Software dependencies.** A default mode (containers, conda, cluster modules, nothing) plus exceptions per process or rule.
  - Nextflow: exceptions through the Run settings text; the activation is a visible generated layer. When a process has both a container and conda and both are on, both apply (spike).
  - Snakemake: a list of active `--sdm` methods; rules keep what their code declares.
- **"Prepare software"** step on login1, after the doctor.
- **Modules** detected by the doctor. **EESSI is coming soon at EMBL:** detect `/cvmfs/software.eessi.io`.
- **Storage plugins** (S3, HTTP, GCS, Zenodo):
  - an admin allow-list;
  - credentials as "connections" (secrets) injected as env vars into the head job only;
  - the need detected and checked before launch;
  - Nextflow plugins pinned and served offline (`NXF_PLUGINS_DIR`, `NXF_OFFLINE`).
- **Still to check on SLURM:** the ten checks listed in the spike note, on sind, then on login1.

### T9. Access levels: tutor, support, IT (Thomas, "très très important")

- A tutor, support person or IT admin can watch and help debug someone else's run, from the UI and from the CLI or files (MCP later).
- Base: 3 levels (end user, bioinformatics/support, IT/sysadmin) plus projects as in depictio. The detail is "à définir en fonction de la complexité". Design it in this wave, after T5's groups; build it after.

### T10. Run report by email and other channels (#459)

- An email when a run ends, fails or waits at a gate: a short report and direct links to the run page, its outputs and its failure.
- The same report builder feeds Slack, Mattermost, Teams, ntfy, webhooks, `GET /runs/<id>/report` and `spectio report`.
- In this wave: dig into it and design it ("à creuser et étendre"). Build after.

### T11. Interoperability: Galaxy as a backend, Fractal tasks, provenance exchange (Thomas, 2026-12-07, #464)

**Ideas only, to validate later.** Nothing is built or researched in this wave. The reason: more and more work goes into running Nextflow pipelines on Galaxy.

- **Galaxy as a backend.**
  - A "Galaxy" compute kind next to SLURM: Spectio submits a run to a Galaxy server and follows the invocation.
  - Transport: Galaxy's WES routes (it declares 1.0.0 and uses `x-api-key`, [synthesis §3](../specs/synthesis.md)) or the Galaxy API **[to be validated]**.
  - Nextflow pipelines reach Galaxy through the Galaxy foundry's draft conversion (a pipeline → gxformat2, an nf-core module → a tool wrapper), listed on the [foundry dashboard](https://galaxyproject.github.io/foundry/dashboard/) **[to be validated: maturity and fidelity]**.
  - Identity: a per-user Galaxy API key, stored as a connection secret (T8).
  - This reopens the Galaxy item of [inbox #17](../reviews/inbox.md).
- **Fractal tasks** as modules, with #319: the Launch form comes from `args_schema_*`, resources from `meta_*`, and the reserved keys stay hidden. Driving a fractal-server is optional. Touch points and open questions: [Fractal evaluation §5](../research/fractal-evaluation-2026-11-23.md#5-touch-points-with-spectio), #318.
- **Provenance exchange:** Workflow Run RO-Crate import and export with Galaxy and Fractal, through the run-directory readers shared with depictio ([reuse](../specs/depictio-ecosystem-reuse.md)); LabID and WorkflowHub as consumers.
- **Open OnDemand:** a UX reference only (T3), plus an optional link or Passenger app ([schedulers §6](../specs/schedulers-and-monitoring.md)).
- **Sources:** #162 (Galaxy as Spectio's UI, kept open), #318, #319.
- **When validated:**
  1. one fact-checked research note per tool;
  2. a compatibility matrix;
  3. at most 2 spikes: the Fractal schemas rendered in Launch, and a WES submission to a test Galaxy.

## 3. Not in this wave

- Sending emails: the bell only for now. T10 designs the run report.
- Suggestions from the efficiency report.
- Work-directory cleanup, which will later be proposed after a successful run and never automatic.
- Jobs on Kubernetes: Kubernetes hosts the UI only.
- Output viewers beyond the current ones, OME-NGFF, MetroFlow, and the #318 and #319 evaluations.

## 4. How the wave runs

- **Dev mode** ([autopilot §15](autopilot.md#15-dev-mode-features-first-gates-at-the-milestone-thomas-2026-11-26)): features first, quick local checks, and end-to-end runs with real pipelines at the end of a feature.
- **Design decisions.** Claude takes them, records them in the [decision log](../decisions/log.md), and Thomas reviews them in the evening.
- **Each evening,** a short report with screenshots or a video of what works on minikube or the login node.

# Project: open source equivalent of Nextflow Tower / Seqera Platform

Session notes (Thomas). Last updated: 23/10/2026.

## Goal
Rewrite/redevelop the equivalent of NF Tower (now Seqera Platform), compatible with **Nextflow and Snakemake** initially; CWL, WDL and others afterwards.

## Desired features
- Run monitoring: state, number of succeeded/failed jobs, etc.
- Modify parameters, relaunch, produce a summary.
- Properties depending on use cases, notably **workflows interrupted midway** (image analysis, etc.) for **quality control**, followed by a choice of:
  - change the parameters and relaunch everything;
  - continue to the end and produce a summary;
  - **iterative execution in parts** (1, 2, 3, 4).
- Results visualisation: PDF, HTML, images (PNG, JPEG) via standard viewers, and advanced viewers for imaging (Vizarr / Viv / OME-Zarr style).

## Special scenarios to cover (added 23/10, 09:29)
Everything must be traced, including:
- conditional execution and dynamic DAG: **Snakemake checkpoints**, Nextflow `when:` and branches;
- **temporary files** (Snakemake `temp()`, cleanup of the Nextflow `work` directory);
- **SLURM job arrays**;
- the various **compute / backends / executors** and **storage** used;
- **Snakemake wrappers** and **Nextflow modules** (name, version, source);
- (message cut off after "Nextflow modules": remainder to be completed).

## Human / AI / external interventions (added 23/10, 09:42)
- **AI-compatible** system: a human and an AI agent must be able to approve or intervene in the same way.
- Interventions external to the pipeline possible, **manual or robotic**.
- Proposal: `Intervention` concept, one API, three facades (web UI, MCP server, webhooks/SiLA 2). Details: section 5bis of the synthesis.

## Deployment and integrations (added 23/10, 22:05)
- Server **installable with pure pip** (`pip install` / `uv tool install`, then a `serve` command). The React build is embedded in the wheel; Node only in CI.
- SQLite: the uv-managed Python embeds SQLite 3.53.1 (OK, ≥ 3.51.3); the system Python tested here has 3.45.1 (affected by the WAL-reset bug). Fallback: `apsw` wheel (SQLite 3.54.1 embedded). Version check at startup.
- Engine plugins **outside the server package**: Snakemake plugin = separate pip package in the Snakemake env; Nextflow companion plugin = Nextflow plugin registry.
- **No mandatory PR** on the Snakemake or Nextflow side. Upstream PRs useful but optional (Snakemake: `external_jobid` and `attempt` in events, typed events for temp and checkpoints, end-of-workflow event, executor name).
- **Third-party integration very important** (trigger and track via our API): versioned native API + OpenAPI + generated SDKs, **GA4GH WES 1.1** facade, outgoing webhooks, SSE, scoped tokens, idempotency keys. Partial compatibility with the Seqera API (for `tw`, seqerakit): later, after a legal check.

## Name and branding (ideas from 23/10, 22:07)
- depictio style noted from its repository: Latin name ending in *-io*, logotype in thick rounded capitals, headings in Outfit, body text in Inter, rosette emblem of 8 coloured sectors, palette `#9966CC #7A5DC7 #6495ED #45B8AC #8BC34A #F9CB40 #F68B33 #E6779F`, UI in **Mantine 7**.
- Names free on PyPI and npm on 23/10 (GitHub, domains and trademarks not checked): **Ductio** (to lead, to steer; favourite), **Monitio** (warning, root of "monitor"), **Moderatio** (regulation, control), **Ordinatio** (ordering/scheduling), **Conductio**, **Rectio**.
- To avoid: Iteratio and Fluxio (taken on npm), Operatio (taken on PyPI).
- Emblem: reuse the rosette and the palette, but in motion (spiralling sectors or a progress ring).
- Stack consequence: **Mantine rather than shadcn/ui**, to reuse `depictio-react-core` and keep the same look.

## Pause, check, resume (23/10, 22:09)
- No freezing of the engine: pause = clean stop at a stage boundary; resume = relaunch with cache, a new `Run` within the same `Lineage`.
- Stages declared in a `ductio.yml` manifest (Snakemake `until` target, Nextflow `stage` parameter, intervention type, evidence, parameter schema, policy).
- Nextflow: the pipeline must cooperate (`stage` parameter). Details: section 5ter of the synthesis.

## Register / launch without a terminal (24/10, 22:07)
- Aim: minimise terminal use for the end user. Register a workflow (local or remote), launch it, track it, debug it, relaunch it from the UI.
- Proposal: catalogue (nf-core / Snakemake schemas → forms), outgoing agent on the login node (like Seqera's Tower Agent), launch from the UI; "observed" mode (CLI + plugin) retained. Details: section 7quater of the synthesis.

## Chosen name (25/10, 08:50): **Spectio**
- Latin of the augurs: *spectio* = observation of the auspices (the right to observe a sector of the sky above the horizon). Short (7 letters), same family as depictio (-ctio). Free on PyPI, taken on npm (plan for `@spectio/…` or `spectio-ui`).
- Palette: **Dawn (light)** (#5A4FCF #8B5CF6 #EC5F87 #F9A947), emblem = half-disc in 4 equal sectors. Tokens: `spectio-tokens.css`.
- Typography: Outfit (headings), Inter (UI), JetBrains Mono (logs). UI accent violet 600 #7750D4. Green/red reserved for states.
- Logotype: depictio lettering, **rounded S + open P** (like depictio's open D). Cut S tested (C0 to C3) then dropped on 25/10: the S is no longer recognisable.

## Former name (24/10, 21:44): Perspectio
- 24/10, 22:10: Thomas likes something between panoramas 1 and 3 (3 too busy, hard to read from a distance). Three intermediate versions added: 4, 5 and 6 sectors.
- 24/10, 22:19: six sectors judged too thin, no increasing sizes. New variants with five (A: large violet on the left; B: orange apex in the centre) and four wide sectors, alternating sizes, enlarged emblem (about 1.7 times the letter height).
- 24/10, 22:42: **equal sectors** direction (half-disc in 4 identical sectors, crisp silhouette from a distance) + new palettes: Aube (#3D348B #7B4FBF #E2557A #F7A23B), Lagune (#1B3A6B #2563A8 #2E9CC0 #57CFC1), Spectre (#4361EE #7B2CBF #F72585 #FF9F1C), and the depictio palette for comparison.
- Name analysis: no negative meaning found in FR/EN/DE/ES/IT/PT/NL; risks = autocorrection to "perspective", search engines, hesitant pronunciation (-tio), neighbours Perspective (FINOS, dataviz), Perspectium, Perspecta, Perspio. Trademarks not checked (EUIPO/USPTO/INPI to be done).
- 24/10, 22:05: variant **C** chosen for the P. Emblem redone with depictio's exact geometry (8 sectors on 45° axes, separation bands of constant width, 3 sizes 0.44 / 0.72 / 1, colours from the logo file: #DD6E94 #BD63E1 #7E5FED #627AF1 #EF9745 #F2C547 #A2D54E #59B4CB). Three panoramas: top half, flipped bottom half, 8 sectors over 180°.
- Logo: same lettering and same layout as depictio (emblem on the left, name on the right), emblem separated from the letters. Letters P, E, C, T, I, O taken from depictio's outlines; R and S drawn in the same style (S to be refined).
- 24/10, 22:03: **panorama chosen**. First P "open" like depictio's D, three variants: C (bowl open on the left over a short stem, favourite), A (bowl detached at the bottom), B (stencil).
- Emblems under test: **180° panorama** (half-rosette sitting on the horizon, aligned with the text baseline) and **triangle eye** (two half-rosettes in an almond shape around a pupil). Previous directions not retained by Thomas.
- Colours: no greens (Nextflow/Snakemake, and green = success in the UI). depictio palette for the emblem, neutral UI + violet accent, colours reserved for states.

## Name: feedback from 24/10
- Thomas is not convinced by "Ductio": *duct* = a single channel, whereas the goal is the **multichannel view** (overview, monitoring, triggering, checkpoints).
- Names free on PyPI and npm on 24/10: **Perspectio** (to see through, examine thoroughly; perspective), **Prospectio** (overview, foresight), **Circumspectio** (looking all around before acting), **Gubernatio** (to govern, to hold the helm), **Moderatio** (to regulate), **Mutatio** (Roman relay station where horses were changed, and change).
- Taken: statio, mansio, inspectio, castellum, specula, custodia, vigilia, transitio.
- Multichannel logo image: the *castellum divisorium* (Roman water tower that splits an aqueduct into several channels, each with its own sluice gate).

## Technical constraints
- **Engine-transparent** integration: native APIs or mechanisms, **no** ad hoc log parsing or Python `subprocess` that would degrade the UX.
- Account for **GA4GH** standards: WES, TES (and probably TRS, DRS).
- Projects to study: Arvados (CWL), Sapporo (agnostic), and other existing ones.

## Stack and UX
- **Python** backend, **React + Tailwind** frontend (or equivalent).
- Very modern and attractive UI, in the spirit of depictio; **mobile and tablet** compatible.
- Lightweight at startup, **high performance**, no slow system.

## Phasing
1. **Lightweight MVP**, deployable by any user on a cluster. Start as simply as possible.
2. More complete version: user management, **CLI tokens generated via the web UI**, spaces restricted by user / group / project.

## Open questions
(to be completed with Thomas's answers)

## Decisions and revisions
- 23/10, after reading the nf-tower and nf-shard code: **implement the 5 Tower protocol routes on the server side** (`/trace/create`, `/begin`, `/progress`, `/heartbeat`, `/complete`) to track Nextflow without installing anything (`tower.endpoint`). Steering stays in our launcher.
- Snakemake: in-house logger plugin (batches, heartbeat, local buffer, `has_filter = True`), which sends to our native API.
- Only the engine's main process talks to the server, not the compute nodes.
- 23/10, after analysing the advanced scenarios: Nextflow as a **hybrid** (Tower protocol + companion plugin for modules, published files, environments, `when:`). Snakemake with **three sources** (logger plugin, typed text messages, `.snakemake` + `sacct` collector). n:m model between attempts and scheduler jobs (arrays, groups). Details: section 2ter of the synthesis.

## 2026-10-25 — UI review round 2
- **Words**: the Spectio process on a compute environment is a **runner**; **agent** means AI agent only.
- **Shell**: sidebar copied from depictio (logo on top, 56 px items, coloured 25 px icons, footer with theme, runners, server, profile), fixed and full height; top bar without logo.
- **Engine marks**: official files from depictio `public/logos/workflows/` (Nextflow, nf-core, Snakemake), shown small on white, never recoloured.
- **Runs**: Table (run name + ID first) or Rows ("paper" full-width rows). Card grid dropped.
- **Relaunch**: 3 choices (Resume/Continue, Rerun from a stage via a clickable stage strip, Start fresh) instead of 5; Duplicate becomes "Copy to a new launch". Stages reused from cache use animated hatching.
- **Launch**: one collapsible section per schema group with a light icon from `fa_icon`; file checks show when they ran and have a Recheck button.
- **Review**: gate checks (per workflow, from `spectio.yml`) shown separately from run health (built in, same for all workflows); decision as 4 graphic paths with a flow bar; history collapsed.
- **Stages**: rnaseq stages in the mockups come from a lab overlay `spectio.yml`; without it, stages are detected from subworkflow names (display only) or the gauge shows task quarters. Gates stop Nextflow via a generated `ext.when = false` config, Snakemake via `--until`.
- **Runner offline**: runs keep computing and reporting (engines send events straight to the server); launches, controls and file access wait; decisions are recorded and applied on reconnect.
- **AI**: no built-in model required. Own agents via MCP/REST (their compute), optional built-in assistant through a model endpoint (hosted API or a model served as a GPU job by the runner, `spectio ai serve`), models inside workflows run as normal tasks.

## 2026-10-25 — Headless use, plugins, LabID, RO-Crate
- Spectio must also run **headless**: an engine-agnostic launch-and-monitor layer for other systems (LIMS/ELN such as EMBL's LabID, portals, CI, agents). The UI is one client of the public API.
- Other interfaces integrate through: REST + SDKs, GA4GH WES facade, webhooks/SSE, MCP, and **embeddable elements** (run card, launch form, review panel) plus thin host-side plugins.
- `external_refs` on runs and samplesheet rows carry the caller's IDs for round trips.
- **RO-Crate**: import workflows from Workflow RO-Crates (nf-core, WorkflowHub); export each run as a Workflow Run / Provenance Run Crate including gates and decisions; Nextflow via `nf-prov` (WRROC), Snakemake built from Spectio's events.
- LabID: two-way integration proposed (launch from LabID, results and provenance back as a run crate); its API to be confirmed with the MODIS team.
- **Single-user first, multi-user ready**: one schema and one API; single-user = one user, one group, one project created at first start, local requests mapped to that user. Every tenant row has `project_id` and `created_by`; principals cover users, service accounts, AI agents, runners and the system. Authentication (OIDC: EMBL SSO, LS Login) comes later without schema migration. Details in [`api-and-data-model.md`](../specs/api-and-data-model.md).

## 2026-10-25 — Plugin architecture and packaging

- Everything that varies between sites is a plugin, built-ins included (Nextflow, Snakemake, single-user auth, email, local file store). Kinds: engine, launcher, resolver, sink, check, viewer, notifier, auth, AI provider, secrets, blobstore, broker, API extension, CLI extension.
- Snakemake model kept (typed interfaces, settings → CLI flags / env vars, tagged instances, conformance suites, scaffold, catalogue), two changes: standard entry points instead of a `pkgutil` module-prefix scan (which misses editable installs), and several kinds per package (`spectio-plugin-<name>`) because a connection such as LabID is resolver + sink + inbound API.
- One `spectio-sdk` with a version per kind instead of one interface package per type; can be split later.
- The relational database is **not** a plugin (SQLite / Postgres via `DATABASE_URL`); file store, broker and secrets are. Plugins get a context with a scoped API client and never a DB session, so tenancy stays enforced.
- Plugin instances (Snakemake's tags) are stored in `plugin_instances` with scope instance / group / project, or declared read-only in config (GitOps).
- One wheel → Python bundle (`uv tool install spectio`, single process, SQLite), Docker image built from that wheel (Compose profiles minimal / team / proxy / s3 / runner), Helm chart (api, worker, migrate Job, runner sub-chart). No Redis required; Postgres SKIP LOCKED + LISTEN/NOTIFY.
- MinIO CE stopped publishing images (Oct 2025) and is archived: S3 profile uses SeaweedFS, Garage as alternative; to agree with depictio.
- Details: [`architecture-plugins-and-packaging.md`](../specs/architecture-plugins-and-packaging.md).

## 2026-10-25 — Administration, operations, CLI, depictio ecosystem

- depictio moved from MinIO to SeaweedFS (`weed mini`, image `chrislusf/seaweedfs:4.46`, service `s3` with a `minio` alias, `DEPICTIO_S3_*`, migration script). Spectio uses the same image and version; one shared instance with separate buckets when co-hosted.
- "Settings" becomes **Administration** with depictio's groups People / Content / Activity / Instance and a 208 px section nav; personal tokens move to Profile. Every admin page has a CLI equivalent.
- Users, groups (P.I., pending P.I., SSO-managed, protected `admin` / `users`), project sharing (Owner / Editor / Viewer, launcher and reviewer as an advanced row) and branding (`BrandTheme`, three layers, presets, Import / Export, logo rules) mirror depictio field for field.
- Tasks: `tasks` table is the source of truth (depictio's Job / TaskEvent split), backends in-process / SQL / Celery plugin; schedules by atomic DB claim (no beat). Commands to runners are pulled over HTTPS, not brokered. Events go out through the outbox to webhooks and to MQTT / AMQP / Kafka / NATS bridges (CloudEvents bindings).
- Logs: ring-buffer table with runner, engine and plugin sources; capture floor persisted (depictio's is lost on restart). Health covers every component (depictio checks only Celery).
- Backups: one `tar.zst` archive (manifest with schema revision and checksums, portable JSON Lines DB export, file store, keys, optional encrypted secrets); restore in maintenance mode, forward migration, file restore, orphan cleanup paused. Instance migrations: bundle → Compose (`local export`), SQLite → Postgres, local files → S3, project between instances.
- CLI: one `spectio` command tree (depictio help panels), LabID-style multi-server config, `--json` everywhere, exit codes; base install = CLI + client + runner (< 80 MB, CI-checked; depictio's base is ~0.9 GB). Generated Python and TypeScript clients.
- Shared with depictio and LabID (working names): `bioplatform-client`, `bioplatform-models` (incl. `BrandTheme`), `bioplatform-runinfo` (depictio's `RunInfoReader` + LabID's sniffers).
- First joint use case: run depictio's nf-core validation campaign (`scripts/nfcore_validation_hpc.py`) through Spectio, ending with the depictio hand-off.
- Details: [`admin-and-operations.md`](../specs/admin-and-operations.md), [`cli-and-shared-libraries.md`](../specs/cli-and-shared-libraries.md), [`depictio-ecosystem-reuse.md`](../specs/depictio-ecosystem-reuse.md).

## 2026-10-25 — Schedulers, Kubernetes and monitoring

- Spectio does not re-poll task states: engines already do (Nextflow `squeue … -u $USER` every `queueStatInterval` = 1 min, `--only-job-state` option; Snakemake SLURM plugin sacct/squeue from 40 s backing off to 180 s, job name = run UUID, comment = rule + wildcards). Spectio asks the scheduler only for what engines lack: pending reason + estimated start, accounting and failure class, capacity, reachability.
- One batched query per runner for all jobs of its user (`squeue --me --json` 60 s, `sacct --json` for finished jobs, `sinfo` 5 min, reservations 15 min, `sshare` / `sacctmgr` 30 min, quotas 15 min), back-off, per-site budgets.
- Transports: CLI with `--json` (default), slurmrestd (data_parser v0.0.42–0.0.45 on 26.05, negotiated from `/openapi/v3`), push via `jobcomp/kafka` (completion, start since 25.05) through the Kafka bridge; HTCondor / Flux event logs; Kubernetes watch API + Kueue visibility API (`positionInLocalQueue`).
- Join keys: Nextflow `nativeId`; Snakemake run UUID with `--slurm-jobname-prefix spectio-<run>`; Nextflow pod labels `nextflow.io/runName|taskName|processName|sessionId` + `spectio.io/run-id`.
- Outputs: plain-language pending reasons, failure classes (OOM, timeout, preempted, node failure, image pull…), relaunch suggestions from max RSS and attempts, efficiency and waste, pre-flight checks (walltime vs partition, reservations, quotas, scratch purge).
- Head process as a small long SLURM head job; runner on login node (systemd --user + linger, or cron watchdog), service node with SSH / slurmrestd, or Kubernetes.
- Details: [`schedulers-and-monitoring.md`](../specs/schedulers-and-monitoring.md); boards RunScheduler and EnvCapacity.

## 2026-10-25 — Repository, Claude Code setup and pre-implementation playbook

- Documentation moved into `weber8thomas/spectio`. Layout: `docs/specs`, `docs/decisions`, `docs/research`, `docs/reviews`, `docs/playbooks`, `design/`, `tools/canvas`. MkDocs Material site with a strict CI build (broken links fail) and a Mermaid check.
- Before any product code: review rounds R1–R10 (consistency, facts, journeys, constraints, security, API contract vs UI, UI, depictio and LabID drift, landscape, go/no-go), then the development layer (D1–D5), test infrastructure (T1–T6) and planning (P1–P3). Prompts are in `docs/playbooks/next-phase.md`.
- Claude Code setup in the repository:
  - `CLAUDE.md`;
  - eight agents (spec-reviewer, fact-checker, constraints-hunter, security-reviewer, ux-reviewer, depictio-liaison, test-architect, infra-engineer);
  - workflow skills (`review-round`, `apply-findings`, `verify-claims`, `render-board`, `spike`);
  - vendored superpowers skills and Karpathy guidelines (MIT), because cloud sessions do not load plugins.
- Testing against real tools: sind for SLURM (25.11 / 26.05, slurmdbd, slurmrestd, failure simulation), kind with Kueue, fixture workflows with failure injection, golden fixtures named by tool version, one isolated environment per scenario, Playwright e2e and a side-by-side visual report against the canvas boards.
- Staging "fake public instance" on Thomas's VM, behind Tailscale Funnel (ports 443/8443/10000), deployed by CI over the tailnet with an ephemeral tag; cloud sessions never hold tailnet keys.
- Details: `dev-environment-and-testing.md`.

## 2026-10-26 — Autopilot instead of step-by-step prompts

- The playbook steps become nodes of `docs/playbooks/pipeline.yaml` (31 steps, 5 waves). The `/autopilot` skill runs one tick:
  - it picks ready steps, up to 6 in parallel; writers are serialised and builds run in worktrees;
  - it verifies exit checks and triages findings by `triage-policy.md`;
  - it commits to `autopilot/integration` and updates `.autopilot/state.json` and `journal.md`.
- **Driving it:** `/goal` keeps ticking until nothing is ready, with a separate evaluator model; auto mode removes per-tool prompts.
- **Where it runs:** interactively, in a cloud session, headless (`tools/autopilot/run.sh`, with stream-json and `--max-budget-usd`), or as a nightly routine.
- **Large rounds** use dynamic workflows, so the fan-out and cross-checks stay out of the orchestrator's context.
- **Human touchpoints:** the inbox, which is asynchronous (reversible doc-level questions proceed on the recommended option, marked `assumed — pending Thomas`), and the `GO` gate before product code. The autopilot never merges to `main`.
- **Permissions:** the permission rules the autopilot needs are documented for Thomas to add (`autopilot.md` §4). Agents do not modify their own permissions.

## 2026-10-26 — Real pipelines, versioning, staging access and auth parity

- **Synthetic scenarios.** Twin Nextflow and Snakemake pipelines with injected failures run 11 PR scenarios on Nextflow 26.10.3 and 25.10.9 and on Snakemake 9.27.1. All pass.
  - Known engine faults are listed with their log signature. A matching failure is repeated once and reported as `PASS*`.
  - Timeouts are classified from the trace and error text, not the exit code alone.
  - Details: `dev-environment-and-testing.md` §10.1, `schedulers-and-monitoring.md` §3.5, `research/spike-synthetic-pipelines-2026-10-26.md`.
- **Real corpus.**
  - 14 nf-core pipelines and 9 Snakemake Workflow Catalog workflows, run on their own test data in tiers.
  - Pipelines are cloned with git at the pinned tag, not pulled through Nextflow, and resource limits are sized to the runner.
  - nf-core/demo 1.2.0 passes in a cloud session.
  - Details: `dev-environment-and-testing.md` §10.2.
- **Versioning.**
  - Conventional Commit PR titles; release-please with one version train for the core.
  - Image tags `X.Y.Z`, `X.Y`, `sha-<7>`, `edge`, `pr-<n>`.
  - `/api/v1/version` returns `git_sha`, also shown in the UI footer.
  - Details: `dev-environment-and-testing.md` §12.
- **Staging access.**
  - Staging is reached through its Funnel URL, and is verified through that URL after every deploy.
  - Reviewers get scoped share links (magic links bound to one project, role and expiry) instead of shared passwords.
  - Staging runs in `demo` mode and is reset nightly from a backup.
  - Details: `dev-environment-and-testing.md` §13.
- **Authentication.**
  - depictio's modes and methods are kept (single, local, public, demo, magic links, provisioning, OIDC, SAML, depictio trust), and its weak points are fixed: hashed tickets, atomic burn, refresh rotation with reuse detection, a scoped provisioning service account, HttpOnly cookies.
  - Every method is tested in CI with Keycloak and Mailpit.
  - Details: `authentication-and-access.md`.

## 2026-10-26 — Documentation as part of done, telemetry, budget governor

- **Docs are part of the definition of done.**
  - Every step and PR leaves its pages: the Progress page, the owning spec, figures and media.
  - It passes the docs gate (`tools/docs/check.py`: strict build, Mermaid, diagram freshness, media manifest, Progress front matter, PR-body lint).
  - It passes an independent `doc-reviewer` verdict.
  - Writers (`doc-writer`, `diagram-artist`, `media-capture`) and the reviewer are separate agents.
  - Details: `documentation-system.md`.
- **depictio's docs format, without its weak points.**
  - Kept: the landing page structure, the curated per-version changelog, mike versions, sketch figures as light/dark PNG pairs, asciinema casts and screenshot pairs.
  - Changed:
    - no inline CSS on the landing page;
    - casts generated from scripts;
    - combined terminal and browser captures;
    - a strict build on every PR.
- **PR bodies carry the docs.**
  - A PR body contains the docs links, at least one sketch figure for mechanism changes, the media and the evidence.
  - PRs auto-merge into `autopilot/integration` once the required checks and the doc review pass.
  - Auto-merge into `main` is off until Thomas sets `AUTOMERGE_MAIN=true`. Release PRs, workflow, auth and settings changes are never auto-merged.
- **Telemetry.** There are three systems with separate names: install telemetry, local activity analytics, and external web analytics.
  - Install telemetry stays off by default, with an opt-in prompt at `spectio init` and at the first admin sign-in; whether to switch is in the inbox.
  - Web analytics are a `spectio.analytics` plugin kind (GA4, Umami, Plausible, Matomo, PostHog). They are configured at runtime, the server manages the CSP, and paths are sent as templates.
  - Details: `telemetry-and-analytics.md`.
- **Budget governor.**
  - The autopilot runs on a budget set at launch: a number of points of the weekly or 5-hour window, or until the window is used up (stopping at its reset or at a deadline).
  - Readings come from the status line. Between readings, usage is estimated from calibrated cost.
  - The shell loop enforces it before every tick and waits for 5-hour resets.
  - Details: `autopilot.md` §6.
- **The pipeline gained steps:** a W0 wave records the foundations; R11 is the docs review, D6 the docs pipeline in CI, T7 the real corpus green in CI.

## 2026-10-26 — First independent docs review (W0 pages and landing page)

- **Verdicts.** `doc-reviewer` gave `changes` on 6 units and `block` on 2. Both blocks had one cause: the owner's name, initials, home path and cluster name, taken from the design boards, appeared in the screenshots and the video.
- **Fixes:**
  - **Media.**
    - Shots and captures now render a copy of each board with fixture names (`tools/media/fixtures.yaml`) and fail if a forbidden term is visible.
    - The combined video is at most 30 s, and its captions match what is on screen.
    - GIF previews are generated outside `docs/assets/`.
  - **New checks in the docs gate:** video length, no committed GIF, and at most 5 MB of new media per PR.
  - **Lists.** A hook (`hooks/lists.py`) nests lists written with 2-space indentation and adds the blank line before a list. Across the site, nested lists went from 16 to 298, with no code block, admonition or table changed.
  - **Navigation.** Step pages appear in the navigation automatically (`hooks/progress.py`), and specs link back to their step page.
  - **Accuracy.** Swapped Nextflow columns were corrected in the synthetic-pipelines note. The Snakemake fault rate is now the observed 4 of 18 executions. The gate figure says what is measured and what is planned.
- **Spec changes** (`documentation-system.md`):
  - a `foundation` step kind for W0 (§3.1);
  - landing-page key ideas are statements that are measured or marked as planned (§2);
  - design-phase screenshots are light only (§5.1);
  - the per-PR media budget is checked against the base branch (§3.3).
- **Figures not made yet** are tracked in the prompts of the steps that will make them: the staging figure in D5; the share-link and telemetry figures in D6.

## 2026-10-26 — Versioning by importance, the 1.0 gate, adoption

- **Automatic versions by the weight of the change.**
  - While below 1.0: `fix` and `perf` bump the patch, `feat` bumps the minor; a breaking change also bumps the minor (`bump-minor-pre-major`). `docs`, `test`, `ci` and `chore` do not cut a release.
  - During the design phase, `feat` and `fix` are kept for product code, so the first release is the walking skeleton, `0.1.0`.
  - 0.x release PRs merge like other PRs once `AUTOMERGE_MAIN` is on, one per milestone or per wave that changed the product.
  - Details: `dev-environment-and-testing.md` §12.
- **1.0.0 is a human decision.** It requires the 1.0 gate (`dev-environment-and-testing.md` §14):
  - use cases from every scenario class;
  - 3 groups and 10 or more users over 8 weeks;
  - both engines on SLURM and Kubernetes;
  - 4 weeks of green nightly runs;
  - upgrades tested across 3 minors;
  - frozen contracts;
  - complete docs.

  release-please never reaches 1.0.0 on its own, and `release-guard.yml` fails any release PR at 1.0.0 or above unless `ALLOW_V1=true`.
- **Release stages:** walking skeleton (0.1), private alpha with EMBL design partners (0.2–0.4), public beta with a demo instance (0.5–0.9), then 1.0.
- **Adoption and positioning** (`docs/research/adoption-and-positioning-2026-10-26.md`):
  - Spectio is not presented as an open-source Seqera Platform. It is the gate-and-steer layer for self-hosted HPC, Snakemake first, part of the depictio and LabID platform. *Revised 2026-10-29: a project of its own, connected to depictio later ([entry](#2026-10-29-spectio-is-a-project-of-its-own-connected-to-depictio-later)).*
  - The plan does not count on nf-core endorsement; nf-core pipelines are used unmodified as test cases.
  - Order of outreach: design partners first, then neighbouring institutes, then the public beta (Snakemake community, BioHackathon Europe, BOSC, registries, JOSS later).
- **Virgil** is set aside for now (inbox #1).
- **Git history.** A clean single-commit `main` was pushed; the old branch is kept until Thomas switches the default and deletes it (inbox #5).

## 2026-10-26 — Dev previews without a server

- **Context.** Thomas has no staging VM, and the institute is behind a VPN that GitHub cannot reach. Dev hosting must cost close to nothing. The public instance for users comes later, on EMBL's Kubernetes, as for depictio.
- **Decision.** The tailnet VM behind Tailscale Funnel is dropped, and `staging.yml` is replaced by `previews.yml` (`dev-environment-and-testing.md` §7, §13):
  - **Static previews on Cloudflare Pages.** The built site is uploaded directly, which works for a private repository. Each PR, validated wave and release gets its own alias; every deployment stays reachable at its own URL; a `/versions` page lists them all. The build SHA is shown in the footer and checked after each deploy.
  - **The full stack on demand in GitHub Codespaces** (`.devcontainer/`), opened from a link on each PR. The free quota is about 60 h a month of a 2-core machine.
  - **The UI in mock mode,** a static build with a fake API, published per version once the UI exists, to compare front-end iterations side by side.
  - **The public instance** at the beta, on EMBL Kubernetes, without depictio's `--insecure-skip-tls-verify`.
- **Rejected, and why:**
  - Hugging Face Spaces: Docker Spaces are no longer free for new accounts (July 2026).
  - Oracle Always Free: halved in June 2026, and account approval is uncertain.
  - A paid VPS: not needed for one developer.
  - Cloud Run: only useful for a public demo, which will be on EMBL instead.
- **Not tested here.** Running the dev container setup in this session was refused (it downloads and runs install scripts). Step D5 checks it in a real codespace.

## 2026-10-26 — Live checks, important stages, one QC for Spectio and depictio

- **Context.** Thomas asked how I/O works and how a lab marks the stages that matter and the files to check while a workflow runs; and how Spectio's QC screens and depictio's dashboards can render the same results in one consistent way.
- **Decision: live checks** ([`checking-scenarios.md`](../specs/checking-scenarios.md) §11):
  - stages get two optional keys, `important` (attention and notifications only) and `watch` (file globs, when to read them, checks, `on_fail`);
  - engines report which file was written (Nextflow `onFilePublish` / `onTaskComplete` in `nf-spectio`, Snakemake `JOB_INFO` + `JOB_FINISHED`); only the runner reads files, and only values travel;
  - `on_fail` is `notify`, `flag`, `open_gate` or `pause_after_stage`; the last two need a conditional stage boundary (an `ext.when` closure on a stop file for Nextflow, **[to be validated]**);
  - results go to `check_results` (now per run, `gate_id` nullable) and the gate reuses them when the file hash is unchanged ([`api-and-data-model.md`](../specs/api-and-data-model.md) §7–8).
- **Decision: one catalogue, two renderers** ([`api-and-data-model.md`](../specs/api-and-data-model.md) §13.6): gate checks bind to depictio catalogue outputs where they exist; the runner computes the same tables at gate time; Spectio writes `spectio_checks` and `spectio_decisions`, joined on the item key in depictio; review views reuse depictio's renderers with a decision layer on top. Five requests added to [`depictio-ecosystem-reuse.md`](../specs/depictio-ecosystem-reuse.md) §3 (items 7–11).
- **Boards.** RunLiveChecks, WorkflowWatches, ReviewDashboard, DepictioDecisions, on nf-core/rnaseq megatest data (canvas v52).

## 2026-10-26 — Inbox answers: telemetry, merges into main, organisation

- **Install telemetry is opt-out**, like depictio (inbox #2): on by default, with a one-time notice and the payload shown at `spectio init` and the first admin sign-in; nothing is sent before the notice. Applied in [`telemetry-and-analytics.md`](../specs/telemetry-and-analytics.md) §0.4 and §2.3, and in the two specs that said "off by default".
- **Claude may merge into `main` for now** (inbox #3): the autopilot merges the promotion PR with a merge commit once every check passed and doc-reviewer approved. Force-push, branch deletion and edits to `pipeline.yaml` statuses stay forbidden.
- **Packages stay under `weber8thomas`** until Thomas moves them (inbox #9).
- **Nextflow ingestion** (inbox #6) stays open for discussion.

## 2026-10-26 — MVP scope, Nextflow through nf-spectio, licence

- **Nextflow ingestion** (inbox #6, closed): Nextflow reports to Spectio only through the `nf-spectio` plugin, from the MVP on. The Tower protocol routes are not implemented. The goal is to sit next to Seqera Platform, not to replace it: a run can report to both at once (**[to be validated]** in spike T2). Record: [0001](0001-nextflow-through-nf-spectio.md).
- **MVP scope** (Thomas):
  - Snakemake and Nextflow from the start;
  - the focus is on checks and quality control: the checks of a stage, their evidence, and the gate;
  - automatic hand-off to depictio comes later, not in 0.1.

  Applied in [`dev-environment-and-testing.md`](../specs/dev-environment-and-testing.md) §14 (0.1 entry condition), [`synthesis.md`](../specs/synthesis.md) §9, the roadmap page and the P1 prompt in [`next-phase.md`](../playbooks/next-phase.md).
- **GA4GH: no change.** The core keeps its own model (events, stages, gates). GA4GH stays at the edges, as already specified ([`api-and-data-model.md`](../specs/api-and-data-model.md) §10, [`synthesis.md`](../specs/synthesis.md) §3):
  - WES 1.1 as a facade;
  - TES as a possible later execution target;
  - TRS and DRS later.

  When the WES facade ships is inconsistent across docs (synthesis §7quinquies and §9, the roadmap page). That is left to review R1.
- **Licence: MIT.** The date the repository goes public is not set (inbox #7).
- **Cloudflare secrets set** (inbox #10).
- **Autopilot permissions** (inbox #4): `tools/autopilot/claude-settings.json` was copied to `.claude/settings.json` on `main` at Thomas's request. The permissions are to be discussed again.
- **Postponed:** the GitHub organisation (#9, unchanged) and the questions for EMBL IT.

## 2026-10-27 — First version is 0.0.1: a basic local MVP

- **Context.** The review rounds proposed a 0.1 cut with SLURM, a remote runner and many security prerequisites (inbox #11–#16). Thomas found it far too heavy for a first version.
- **Decision (Thomas, by voice).** The first version is **0.0.1**, and it is basic:
  - one user, no authentication, no roles;
  - the engines run on the same machine as Spectio, with their local executor. Spectio manages no SLURM or Kubernetes, and there is no remote runner.
- **In 0.0.1:**
  - launch a run from the UI;
  - monitor it: run state, number of jobs / tasks, stages;
  - relaunch it, including with changed parameters;
  - track parameters across runs: which parameters each run used, and what changed;
  - a simple QC check and gate on one stage, then resume or relaunch, in its simplest form. Thomas said "maybe"; it stays in because the 2026-10-26 decision keeps checks and gates in focus;
  - both engines: Snakemake through the logger plugin, Nextflow through `nf-spectio` ([0001](0001-nextflow-through-nf-spectio.md)).
- **Not in 0.0.1:**
  - multi-user, authentication, roles, OIDC / SAML, share links;
  - SLURM and Kubernetes launchers, scheduler monitoring;
  - Postgres, Docker Compose, Helm;
  - the depictio hand-off;
  - WES, MCP, embedded elements;
  - LabID.
- **Stays open.** What comes after 0.0.x, and in which order, is not decided and nothing is assumed (inbox #16, *partly handled*). Inbox #11, #12, #14 and #15 are not needed for 0.0.1 and stay open for later versions. The private alpha, public beta and 1.0 stages keep their entry conditions; the stage between 0.0.x and the private alpha is not defined yet.
- **First tag.** The first release commit carries `Release-As: 0.0.1`. Without it, release-please would propose 1.0.0 from the `0.0.0` manifest, which the release guard blocks ([`dev-environment-and-testing.md`](../specs/dev-environment-and-testing.md) §15.2, sourced from release-please's code).
- **Autopilot budget** (inbox #31): Thomas read 57 % on 2026-10-27, so 7 of the 15 points are spent; APPLY1 continues with an 8-point budget.
- **Specs and pages changed:**
  - [`dev-environment-and-testing.md`](../specs/dev-environment-and-testing.md): new §15 (single owner of version contents, and how the first tag is made); §14 first row is now "0.0.x · Local MVP"; §12 no longer plans the first release as 0.1.0;
  - new page [`mvp-0.0.1.md`](../specs/mvp-0.0.1.md): each 0.0.1 feature with its owning spec sections and UI boards; added to the nav and to the documentation map;
  - [`synthesis.md`](../specs/synthesis.md) §9 (dated revision note), [`documentation-system.md`](../specs/documentation-system.md) §1 (Installation and Changelog rows);
  - the landing page, the roadmap, the installation, changelog, API and feature pages;
  - the P1 and R10 prompts in [`next-phase.md`](../playbooks/next-phase.md);
  - inbox #11, #12, #14, #15, #16 and #31.

## 2026-10-27 — APPLY1: review findings applied (R1 R2 R4 R5 R7 R8 R8b R9 R11)

Step page: [APPLY1](../progress/W2/APPLY1.md).

- **Context.** APPLY1 applies the findings that TRIAGE1 accepted or assumed, in the nine rounds listed. It changes the owning specs only, and adds no version claims outside [`dev-environment-and-testing.md`](../specs/dev-environment-and-testing.md) §15. Each finding's **Status** line in its review file says what was applied and what is pending. Overlapping findings were applied once, in the wording of the most recent round (for example CH-001 over SR-017, FC-007 over SR-037, FC-040 over CH-009, DEP-T-018 over FC-013). Total: 60 applied, 148 partly applied, 24 not applied. "Partly" mostly means that the doc edits are done and a board, tool, CI or blocked part remains.
- **Per round** (applied / partly / not applied):
  - **R1** ([R1-consistency](../reviews/R1-consistency.md)), 11 / 26 / 1. Applied: SR-008, SR-011, SR-026, SR-032, SR-042, SR-045, SR-046, SR-049, SR-051, SR-052, SR-053. Partly: SR-003, SR-004, SR-005, SR-006, SR-009, SR-012, SR-013, SR-015, SR-016, SR-017, SR-019, SR-022, SR-027, SR-028, SR-034, SR-036, SR-037, SR-038, SR-039, SR-040, SR-041, SR-043, SR-044, SR-047, SR-048, SR-050. Not applied: SR-035 (blocked, inbox #25).
  - **R2** ([R2-open-validations](../reviews/R2-open-validations.md)), 25 / 8 / 2. Applied: FC-004–FC-007, FC-009–FC-012, FC-014, FC-015, FC-017–FC-020, FC-022–FC-027, FC-031–FC-035. Partly: FC-001, FC-008, FC-013, FC-016, FC-029, FC-030, FC-036, FC-037. Not applied: FC-002 (blocked, inbox #19), FC-021 (already fixed by CH-001 and CH-006).
  - **R4** ([R4-constraints](../reviews/R4-constraints.md)), 8 / 28 / 1. Applied: CH-014, CH-018, CH-019, CH-024, CH-029, CH-033, CH-035, CH-039. Partly: CH-001, CH-002, CH-003, CH-005–CH-013, CH-015–CH-017, CH-020–CH-023, CH-025–CH-027, CH-031, CH-032, CH-036–CH-038, CH-040. Not applied: CH-028 (blocked, inbox #14, #25).
  - **R5** ([R5-security](../reviews/R5-security.md)), 2 / 7 / 1. Applied: SEC-125, SEC-130. Partly: SEC-103, SEC-105, SEC-107, SEC-110, SEC-112, SEC-123, SEC-126. Not applied: SEC-129 (blocked, inbox #15, #20, #21).
  - **R7** ([R7-ui](../reviews/R7-ui.md)), 0 / 27 / 6. Partly (spec text done, boards pending): UX-203, UX-205, UX-207–UX-210, UX-212–UX-216, UX-218–UX-221, UX-223–UX-226, UX-228–UX-235. Not applied (board-only fixes, no spec edit needed): UX-211, UX-222, UX-236–UX-239.
  - **R8** ([R8-depictio](../reviews/R8-depictio.md)), 1 / 8 / 2. Applied: DL-114. Partly: DL-103, DL-105–DL-108, DL-110, DL-111, DL-113. Not applied: DL-109 (blocked, inbox #21, #26), DL-115 (blocked, inbox #26).
  - **R8b** ([R8b-depictio-tooling](../reviews/R8b-depictio-tooling.md)), 1 / 22 / 3. Applied: DEP-T-012. Partly: DEP-T-001, DEP-T-002, DEP-T-004–DEP-T-006, DEP-T-009–DEP-T-011, DEP-T-014, DEP-T-016–DEP-T-024, DEP-T-027, DEP-T-029–DEP-T-031. Not applied: DEP-T-003 (blocked, inbox #26), DEP-T-013 (blocked, inbox #23), DEP-T-025 (blocked, inbox #17).
  - **R9** ([R9-landscape](../reviews/R9-landscape.md)), 5 / 9 / 1. Applied: FC-043, FC-049, FC-052, FC-053, FC-054. Partly: FC-038–FC-042, FC-044–FC-047. Not applied: FC-050 (blocked, inbox #17, #26).
  - **R11** ([R11-docs](../reviews/R11-docs.md)), 7 / 13 / 7. Applied: DOC-004, DOC-006, DOC-007, DOC-014, DOC-015, DOC-016, DOC-027. Partly: DOC-001, DOC-002, DOC-003, DOC-005, DOC-008–DOC-013, DOC-019, DOC-020, DOC-022. Not applied: DOC-017, DOC-021, DOC-023–DOC-026 (tool or stylesheet fixes only), DOC-018 (its shots do not exist yet).
- **Specs changed** (new sections keep the existing numbers; nothing was renumbered):
  - [`admin-and-operations.md`](../specs/admin-and-operations.md): header, §0, §1, §2.1, §3.1 (background tasks: ledger renamed `background_tasks`), §3.2, §3.4, §3.5, §4.1–§4.5, §5, §6;
  - [`api-and-data-model.md`](../specs/api-and-data-model.md): §2, §3 (kinds table removed, owned by architecture §2), §4, §5, §7, new §7.1 (run and gate state machines), §8, new §8.1–§8.4 (event pipeline, ordering, live streams, retention), §10, §11, §12, §13.3, §13.5, §13.6;
  - [`architecture-plugins-and-packaging.md`](../specs/architecture-plugins-and-packaging.md): §0, §1, §2, new §2.1 (secrets on runners), §3.1, §3.5, §4, §5, §6 (diagram and dependency rules), §7.2–§7.6, §8–§11, new §12 (compatibility between components), new §13 (engine bridges, §13.1–§13.6);
  - [`authentication-and-access.md`](../specs/authentication-and-access.md): new §3.1 (browser hardening), §4, §5;
  - [`checking-scenarios.md`](../specs/checking-scenarios.md): §0, new §4.1 (keys of each check kind), §9, §11.1–§11.5, new §12 (`spectio.yml` reference, §12.1–§12.7);
  - [`cli-and-shared-libraries.md`](../specs/cli-and-shared-libraries.md): §0–§6;
  - [`depictio-ecosystem-reuse.md`](../specs/depictio-ecosystem-reuse.md): §2, §3 (requests turned into a dated status table);
  - [`dev-environment-and-testing.md`](../specs/dev-environment-and-testing.md): §0, §1, §3 (now a pointer to §10.1), §4.1, §4.2, §5, §6, §7.1, §8, §9, §11, §12, §14;
  - [`documentation-system.md`](../specs/documentation-system.md): §0, §1, §2, §3.2, §3.3, §5.1, §5.2, §6, §8, §9, §10;
  - [`schedulers-and-monitoring.md`](../specs/schedulers-and-monitoring.md): §0–§4, §7, §8, §10, §11, §12;
  - [`synthesis.md`](../specs/synthesis.md): §1–§5ter, §7–§10 (dated "superseded" notes where a newer spec owns the topic);
  - [`telemetry-and-analytics.md`](../specs/telemetry-and-analytics.md): §0, §2.3, §2.4, §4.2, §5;
  - [`ui-spec.md`](../specs/ui-spec.md): §1, §2, §3.1, new §3.3 (system states), new §3.4 (colour use and contrast), §4.1, §4.3–§4.11, §5, §5.1, §6, §7, §9, §10.1, §10.2, new §11 (component states);
  - pages: [`map.md`](../map.md), [`api/index.md`](../api/index.md), [`features/index.md`](../features/index.md), new [`features/other-tools.md`](../features/other-tools.md), [`index.md`](../index.md), [`installation/index.md`](../installation/index.md), [`usage/index.md`](../usage/index.md), [`next-phase.md`](../playbooks/next-phase.md) (T1–T4, P1, D6), [`autopilot.md`](../playbooks/autopilot.md) §7, new research note [`depictio-audit-2026-10-26.md`](../research/depictio-audit-2026-10-26.md), [`depictio-harmonization.md`](../research/depictio-harmonization.md) §1.3, [`depictio-qc-integration-2026-10-26.md`](../research/depictio-qc-integration-2026-10-26.md) §1.2, §1.4, §2, §3, and the Progress pages W0 F1–F7, the nine W1 pages and W2 TRIAGE1 (front matter `review_score`, pre-squash notes, superseded notes).
- **Revisions of earlier decisions** (recorded here, as the findings asked):
  - **Snakemake steering** (SR-008, with CH-009): Snakemake runs as a CLI head job (`--until`, `--forcerun`, `--configfile`), not through the API. The 2026-10-25 constraint is restated as "no parsing of process output for tracking" (synthesis §2, §5ter) *(assumed — pending Thomas, inbox #28)*.
  - **"Broker" wording** (SR-049): the 2026-10-25 entries that say "broker" mean the three extension points "task backend, pub/sub, event bridge" (architecture §2). api §3 no longer keeps its own kinds table.
  - **Shell** (SR-053): the top bar spans the full width, with the logo and the colour mode, and the sidebar sits below it (ui-spec §2). This revises the 2026-10-25 "UI review round 2" shell. List views use a "table / rows" toggle, since the card grid was dropped *(assumed — pending Thomas, inbox #29)*.
  - **Raw engine payloads** (CH-011): kept while the run is active, then archived (api §8.4). This revises "keep the raw JSON" in synthesis §2ter *(assumed — pending Thomas, inbox #28)*.
  - **Projections** (CH-012): one projector builds the read models after the ingest ack, not in the same transaction (api §8.1). This revises synthesis §4 *(assumed — pending Thomas, inbox #28)*.
  - **Backups** (CH-022): native same-engine backups by default, JSON Lines only for migration and export (admin §4.3). This departs from the 2026-10-25 JSON-backup decision *(assumed — pending Thomas, inbox #24)*.
  - **SLURM poll** (CH-027): the routine poll is plain-text `squeue --me` with a fixed format (job name last), and `--json` is kept for details (schedulers §3.2–§3.3). This revises the 2026-10-25 "JSON CLI" choice *(assumed — pending Thomas, inbox #28)*.
- **Assumed decisions.** Each is marked in the text "*(assumed — pending Thomas, inbox #n)*" and can be reverted by removing what that marker covers:
  - #12 (runner transport): CH-007 (`runner_commands`), CH-032 (proxy and CA bundle);
  - #13 (embeds and streams): SEC-112;
  - #14 (secrets on runners): SEC-103;
  - #17 (roadmap, WES): UX-210, FC-044, FC-046;
  - #18 (share links): SR-019;
  - #22 (depictio hand-off): DL-105, DEP-T-014, DEP-T-017 (DL-115 assumed but blocked);
  - #23 (co-hosting): SEC-126, DL-103;
  - #24 (backups and restore): SR-050, CH-021, CH-022;
  - #25 (runner confinement, imports): SEC-105, SEC-110;
  - #26 (CI and release rules): UX-219, DEP-T-001, DEP-T-002, DEP-T-005, DEP-T-018, DEP-T-029;
  - #27 (outreach): SR-036, SEC-107, DL-113, FC-042;
  - #28 (engine bridges and runner): SR-003, SR-006, SR-008, SR-017, SR-022, SR-047, SR-048, FC-001, CH-001, CH-002, CH-003, CH-005, CH-006, CH-008, CH-009, CH-011, CH-012, CH-016, CH-025, CH-027, FC-038, FC-040, FC-052 (SR-035 assumed but blocked);
  - #29 (names and model): SR-004, SR-005, SR-012, SR-013, SR-015, SR-016, SR-026, SR-032, SR-034, SR-041, SR-042, SR-046, SR-052, SR-053, FC-025;
  - #30 (UI and docs process): UX-207, UX-209, UX-216, UX-226, UX-234, DOC-001, DOC-003, DOC-004, DOC-005, DOC-007.
- **Stale references fixed in this step:** ui-spec §2, the Review row read "Interventions waiting for a decision" (it now says "Gates", SR-012); admin §6, the board list now names the "Background tasks" screen, and notes that board `AdminTasks` is still labelled Tasks (SR-005). Stale names left in place because their sections are blocked: depictio-ecosystem-reuse §1.1 (`tasks` table, "Settings → Version check", inbox #26), api §13.1 (`~/.spectio/config.yaml`, inbox #21), api §6 ("Flat in v1", inbox #13–#15), checking §11.3 (`nf-toy`, inbox #19), auth §2 (plugin `auth-oidc` / `auth-saml`, inbox #20, #21), schedulers §5 (inbox #26).
- **Deferred: UI boards** (by board):
  - Legend: SR-016, UX-205, UX-212;
  - RunsTable and the run lists: SR-016, UX-207, UX-236;
  - RunDetail: SR-040, SR-041, CH-006, UX-207, UX-216, UX-223, UX-236;
  - RunDetailDegraded: UX-205;
  - Main: SR-040;
  - RunScheduler: CH-027, UX-205, UX-212, UX-222, UX-223, UX-237;
  - RunObserved and Profile: UX-222;
  - Overview: UX-205, UX-207, UX-213;
  - OverviewFirstRun, RunsEmpty, ReviewQueueEmpty and MEmpty: UX-211;
  - Review, with the 11 Review* boards: CH-010, UX-238;
  - ReviewReport and ReviewDashboard: SR-041, DL-103;
  - ReviewQueue: UX-207, UX-213, UX-218, UX-236;
  - RelaunchDialog: CH-010;
  - Launch: CH-016, SEC-110, UX-216, UX-235, UX-236;
  - LaunchChain: UX-235;
  - Workflow boards: UX-221 (WorkflowVersions, Workflows, WorkflowSnakemake, WorkflowImport, WorkflowOverlay, WorkflowWatches), UX-222 (WorkflowsCatalog, WorkflowDiscovered), CH-016 (WorkflowOverlay), SEC-110 (WorkflowImport), UX-237 (WorkflowSnakemake);
  - Environments, EnvKubernetes and EnvStorage: UX-205, UX-209, UX-212, UX-223, UX-228, UX-237;
  - EnvCapacity: CH-026, UX-205, UX-235;
  - RunnerOffline: CH-001;
  - SignIn, MagicLinkSent, MagicLinkConfirm, MustChangePassword, the reset landing and the SSO callback error: UX-203;
  - AppTopbar: SR-039;
  - AdminNav and AdminTasks: SR-005, UX-208, UX-215, UX-228;
  - AdminHealth: CH-002, CH-013, UX-239;
  - AdminLogs: CH-038;
  - AdminRestore: CH-021, UX-237;
  - AdminBackups: CH-022;
  - AdminMaintenance: UX-229, UX-235;
  - AdminBranding: UX-212, UX-226;
  - AIAgents: UX-212;
  - AdminEvents, AdminAudit, AdminNotifications and AdminSettings: UX-208;
  - AdminSingleUser: UX-215;
  - SettingsServiceAccounts: UX-228;
  - admin boards titled "Settings": SR-039;
  - DepictioDecisions: DL-108;
  - Landing: DOC-001, FC-044 (WES item, inbox #17);
  - phone boards:
    - MobileTopbar: UX-205, UX-210, UX-214, UX-220, UX-230, UX-233;
    - MobileTabbar: UX-235;
    - MRunnerOffline: CH-001, UX-213;
    - MReview, MReviewCells and MReviewQueue: UX-213, UX-218, UX-233, UX-234, UX-235;
    - MRuns and MRunDetail: UX-232, UX-233, UX-234;
    - MLaunch: UX-234;
    - MWorkflows: UX-213, UX-235;
    - MAdmin: UX-214, UX-215, UX-235;
    - MMore: SR-039, UX-230;
    - MOverview: UX-230;
    - MNotifications and the desktop bell: UX-210;
    - MProfile, MSearch, MWorkflowDetail, MEnvironmentDetail and MAdminSection: UX-231;
    - MProjectSwitcher: UX-224;
  - keyboard and labels on 21 boards: UX-219;
  - 44 px hit areas on the phone boards: UX-220;
  - board data and the shared fixture: UX-225;
  - tokens (`design/tokens/spectio-tokens.css`): UX-212.
- **Deferred: tools and CI:**
  - workflows:
    - `ci.yml` with `ci-ok`, and the pipeline workflows as `workflow_call`: DEP-T-001;
    - GitHub App token in `release-please.yml`: DEP-T-002;
    - `quick-start.yml` and multi-arch builds: DEP-T-004, DEP-T-021;
    - `security.yml`, attestations and signing: DEP-T-005;
    - the publishing workflow: DEP-T-006;
    - `renovate.json` and actions pinned by SHA: DEP-T-009;
    - `chart.yml`, with the first-install case: DEP-T-010, FC-008;
    - `upgrade.yml`: DEP-T-011;
    - `base-install.yml` and the import-linter allow-list: DEP-T-018, SR-027;
    - the workflow conventions applied to the existing workflows: DEP-T-019;
    - `deploy-audit.yml`: DEP-T-020;
    - the release-notes check: DEP-T-021;
    - `nextflow-edge.yml`, plus 25.04.x in the Nextflow matrix of dev-env §5 and §11: CH-006;
    - the runtime axis in `pipelines-slurm.yml`: CH-025;
    - the minimum Snakemake version: FC-040;
    - nf-prov pins: FC-045;
    - the rocrate-validator step: FC-041;
    - the migration-time budget: CH-023;
    - `docs.yml` on Node 24: FC-013;
    - the admin-operation → CLI-command test: SR-006;
  - tools:
    - the `spectio.yml` JSON Schema and `spectio workflow validate`: SR-004;
    - `dev/doctor.sh`: SR-047;
    - `DEPICTIO_VERSION` in `dev/versions.env`: DEP-T-017;
    - `.pre-commit-config.yaml`: DEP-T-022;
    - the collection guard and diff coverage: DEP-T-023;
    - the telemetry field-docs generator and the traffic snapshot: DEP-T-024;
    - `include-component-in-tag`: DEP-T-027;
    - `tools/docs/check.py`: DOC-002, DOC-003, DOC-012;
    - `tools/docs/render_landing.js`: DOC-011;
    - media (synthetic-gate cast and combo, cloud-env replay, `sketch.py` font check, the three diagram scripts, the `run-failed`, `run-outputs` and `*_crop` shots): DOC-008, DOC-009, DOC-010, DOC-017, DOC-018, DOC-019;
    - `hooks/progress.py` and `public_title` in `pipeline.yaml` (titles only, no status edits): DOC-021, DOC-022;
    - board lint with a contrast check (spike S-R7-1): UX-219, UX-235;
    - the shared board fixture (spike S-R7-2): UX-225;
    - tests: a squid proxy (CH-032) and a slow-FUSE `stat` (CH-037);
  - site:
    - `docs/stylesheets/extra.css`: DOC-005, DOC-012, DOC-019, DOC-020, DOC-021, DOC-022, DOC-023–DOC-026;
    - `overrides/main.html`: DOC-013, DOC-020;
    - `mkdocs.yml`: `repo_url` (DOC-013), and nav entries for `features/other-tools.md` (FC-047) and `research/depictio-audit-2026-10-26.md` (DL-111);
  - skills: `autopilot` and `write-docs` record the doc-reviewer verdict: DOC-003.
- **Deferred: CLAUDE.md and agents:** the External facts rule cites the tag, the SHA and the `git archive` sha256 (DEP-T-031); keyboard rules in the board conventions (UX-219, inbox #26). Both wait for Thomas.
- **Deferred: for Thomas** (outside the repository): create the GitHub App (inbox #8, DEP-T-002); trusted publishers (DEP-T-006); the Renovate app (DEP-T-009); the EMBL egress probe (CH-001); requests and reports to depictio (SR-036, DL-113, DEP-T-014, inbox #27); `spk_` secret-scanning registration (SEC-107); FlowO and Snakemake docs outreach (FC-042).
- **Deferred: blocked by inbox** (sections not edited):
  - #11, api §14 (ingest contract): SR-006, SR-017, SR-022, SR-038, SR-048, CH-001, CH-002, CH-005, CH-011;
  - #12, architecture §7.7 (runner transport): SR-027, CH-002, CH-007, CH-021, CH-032;
  - #13–#15, api §6: SR-004, SR-006, SR-019, SR-043;
  - #13, api §4 limits and api §9: FC-036, CH-008, SEC-112;
  - #14, runners schema, gate assignment and schedulers §6: SR-012, UX-207, CH-026, CH-028, CH-031, SEC-103, SEC-105;
  - #15, auth §1, auth §6 and api §1: SR-013, CH-015, SEC-123, SEC-126, SEC-129;
  - #16, run verbs and states, stage tags and dev-env §15: SR-004, SR-016, SR-036, SR-043, CH-003, DL-105, FC-039;
  - #17, roadmap ideas, the landing page's WES item, LaunchReview and dev-env §14: UX-216, DEP-T-025, FC-044, FC-046, FC-050;
  - #18, share links and the guest kind: SR-006, SR-019, UX-203, UX-224, DL-108;
  - #19, checking §5, §7 and §11.3, and the MCP catalogue: SR-004, SR-012, SR-036, SR-047, FC-001, FC-002, CH-010, SEC-110;
  - #20, users and groups, sessions, environments API and auth §2: SR-013, SR-034, SR-044, SEC-123, SEC-129, UX-203, UX-208, UX-209, UX-215, UX-228, UX-231, DL-110;
  - #21, api §13.1–§13.2, auth §2 and the depictio chart: SR-009, SR-013, SR-019, SR-044, DL-108, DL-109, DL-110, DL-113, DEP-T-010, DEP-T-030;
  - #22, api §13.3 step 1 and `doctor`: DL-105, DL-106, DL-107, DEP-T-016;
  - #23, co-hosting and api §13.4: DL-108, DEP-T-013, SEC-126;
  - #24, admin §4.3 restore wizard and encryption: SR-038, SR-050, CH-021;
  - #25, architecture §3 and §7.6, schedulers §0, §3.3 and §6: SR-003, SR-009, SR-015, SR-022, SR-035, CH-009, CH-012, CH-020, CH-028, CH-036, SEC-103, SEC-105, FC-045, UX-221;
  - #26, depictio-ecosystem-reuse §1, architecture §7.4, schedulers §5 and autopilot.md §8: SR-005, SR-028, SR-036, SR-039, FC-001, FC-016, FC-037, CH-008, DL-103, DL-109, DL-111, DL-115, DEP-T-001–DEP-T-005, DEP-T-014, DEP-T-018, DEP-T-020, DEP-T-029, FC-038, FC-050.
- **Gate.** `mkdocs build --strict` passes; `python3 tools/docs/check.py` reports 0 failures; the four Mermaid blocks in the changed files render with mermaid-cli 11.

## 2026-10-27 — Context compaction thresholds per agent

- **Decision (Thomas):** the session-wide auto-compact window is 400k tokens (`autoCompactWindow` in `.claude/settings.json` and in `tools/autopilot/claude-settings.json`).
- **Per agent** (frontmatter `autoCompactWindow`):
  - 600k for the reviewers that read whole specs or many sources;
  - 200k for `doc-reviewer`, and for the code agents once they are merged.
- Why the values and the remaining checks: [`autopilot.md`](../playbooks/autopilot.md) §4. Sources: [model config](https://code.claude.com/docs/en/model-config), [subagents](https://code.claude.com/docs/en/sub-agents).

## 2026-10-27 — Code review and simplification after every build step

- **Gap found:** the `build` steps of W3 had no code review. Only P3 asked for one, through subagent-driven-development. The Karpathy guidelines were a rule in `CLAUDE.md`, not a check.
- **Decision (Thomas):** add two agents and one skill.
  - `code-reviewer`: read-only, fresh context; returns approve / changes / block.
  - `code-simplifier`: behaviour-preserving, on the step's own diff only.
  - `review-code`: chains them, with at most two fix rounds by the worker and the tests re-run after each change.
- **Where it runs:** step 3 of the autopilot verification, before the docs ([`autopilot.md`](../playbooks/autopilot.md) §9). In P3, the task reviewer of subagent-driven-development gets Karpathy §2–3 as global constraints, and `review-code` runs once on the whole branch. The vendored superpowers skills stay unchanged (`.claude/skills/THIRD_PARTY.md`).
- **Docs:** a `build` Progress page carries the `CODE` line and links `docs/reviews/code/<step>.md` ([`documentation-system.md`](../specs/documentation-system.md) §3.1).

## 2026-10-27 — A sketch for every step

- **Decision (Thomas):** every pipeline step gets more Excalidraw-style visuals, to make reviewing clearer and simpler.
- **Rule:** every step leaves at least one sketch pair, placed first on its Progress page. This includes review, triage and apply steps, which needed none before. A review round also puts its map at the top of the review file ([`documentation-system.md`](../specs/documentation-system.md) §3.4; minimum per step kind in §3.1).
- **Checked:** `check_progress` in `tools/docs/check.py` fails a `done` Progress page that has no light/dark pair. The 13 pages finished before the rule are listed in `FIGURE_EXEMPT` until they get their figure.
- **Who:** `diagram-artist` draws the figures. `write-docs`, `review-round`, `doc-writer` and `doc-reviewer` were updated to match.

## 2026-10-27 — APPLY2: review findings applied (R3 R6)

Step page: [APPLY2](../progress/W2/APPLY2.md).

- **Context.** APPLY2 applies the findings that TRIAGE2 accepted or assumed in rounds R3 and R6. It changes the owning specs only, adds no 0.0.1 feature and no version claims outside [`dev-environment-and-testing.md`](../specs/dev-environment-and-testing.md) §15. Each finding's **Status** line in its review file says what was applied and what is pending. Findings that wait for Thomas (SR-054, SR-056, SR-057, SR-058, SR-067, SR-080, SR-091) were not touched. Overlapping findings were applied once: UX-291 over UX-250 (CPU-hours copy), CH-042 over CH-050 (the run lattice applies per run, inbox #32), SR-081 with SR-063 (cli `relaunch`), SR-066 inside the SR-082 paragraph (checking §12.3), UX-272 through SR-088, UX-284 through SR-085, and CH-043 with UX-288. Total: 7 applied, 47 partly applied, 0 not applied. "Partly" means that the doc edits are done and a board, spike, tool or blocked part remains.
- **Per round** (applied / partly / not applied):
  - **R3** ([R3-journeys](../reviews/R3-journeys.md)), 7 / 15 / 0. Applied: CH-043, SR-064, CH-046, SR-059, SR-065, CH-045, SR-066. Partly: SR-062, SR-055, CH-041, CH-042, SR-061, CH-047, SR-063, CH-044, CH-048, CH-049, CH-050, UX-243, UX-250, CH-051, UX-249.
  - **R6** ([R6-contract](../reviews/R6-contract.md)), 0 / 32 / 0. Partly: SR-081–SR-090, UX-270–UX-291.
- **Specs changed** (new sections take new numbers; nothing was renumbered):
  - [`admin-and-operations.md`](../specs/admin-and-operations.md): §3.1;
  - [`api-and-data-model.md`](../specs/api-and-data-model.md): §4, new §4.1 (wire conventions), §5 (Public, Workflows, Runs, Tasks & logs, Gates, Artefacts, Events rows), new §5.1 (run actions), new §5.2 (launch body), §7 (tables, new `run_stages` with `stage_id` replacing `stage_index`, erDiagram, computed run fields), §7.1, new §7.2 (task and attempt states), §8 (envelope and catalogue), §8.1, §8.2, new §8.5 (stream frames);
  - [`architecture-plugins-and-packaging.md`](../specs/architecture-plugins-and-packaging.md): §7.1, §7.2, §13.1, new §13.7 (log sources per engine);
  - [`checking-scenarios.md`](../specs/checking-scenarios.md): §4, §12.3, §12.4;
  - [`cli-and-shared-libraries.md`](../specs/cli-and-shared-libraries.md): §2;
  - [`dev-environment-and-testing.md`](../specs/dev-environment-and-testing.md): §15.1;
  - [`mvp-0.0.1.md`](../specs/mvp-0.0.1.md): §1, §2;
  - [`schedulers-and-monitoring.md`](../specs/schedulers-and-monitoring.md): new §3.1.1 (local launcher: detach, adopt, exit), §3.5;
  - [`synthesis.md`](../specs/synthesis.md): §2ter, §5ter intro, §5ter.2, §5ter.4, §5ter.5, §5ter.6 (dated "superseded" notes where a newer spec owns the topic);
  - [`ui-spec.md`](../specs/ui-spec.md): §2, §3.1, §3.2, §4.3, §4.4, §4.5, §4.6, §8, §11.
- **Revisions of earlier decisions:**
  - **Relaunch model** (SR-081, CH-042, inbox #32, path B): every relaunch, including Resume after a failure, is a new child run, and the parent stays terminal. `:resume` applies only to a paused run (synthesis §5ter, api §5.1) *(assumed — pending Thomas, inbox #32)*.
  - **0.0.1 gate verbs** (SR-062, SR-085): `approve` and `stop`; `apply` and `go_back` return 422 not-in-this-version (api §5, synthesis §5ter.2) *(assumed — pending Thomas, inbox #32)*.
  - **Idempotency replay** (SR-090): a reused Idempotency-Key with a different body returns 409 `idempotency-key-reused`, not 422 (api §4.1).
  - **Snakemake config** (SR-065): the run config goes through `--configfile`, never `--config` (synthesis §5ter.5, api §5) *(assumed — pending Thomas, inbox #40)*.
  - **Task states** (SR-083): api §7.2 owns the task and attempt state enums, in lower case; the upper-case list in synthesis §2ter is superseded.
  - **dev-env §15.1** (SR-062): the 0.0.1 gate row names the gate verbs `approve` and `stop`, a parameter change at a gate is Relaunch… (a child run), and `apply` and `go_back` move to the later column. This is a change of wording inside §15, not a new feature *(assumed — pending Thomas, inbox #32)*.
- **Assumed decisions.** Each is marked in the text "*(assumed — pending Thomas, inbox #n)*" and can be reverted by removing what that marker covers. 33 findings in all:
  - #32 (relaunch at a gate, resume, 0.0.1 gate verbs): SR-062, CH-042, SR-063, UX-243, SR-081, SR-085, UX-280, UX-281, UX-282, UX-284;
  - #33 (default when every check passes): SR-059;
  - #35 (engines and the in-process runner): SR-055, CH-041;
  - #38 (engine events and the progress denominator): SR-084, SR-088, UX-272;
  - #39 (the reads that 0.0.1 boards need): UX-274, UX-275, UX-278, UX-279, UX-285, UX-286, UX-291;
  - #40 (fixes that are right but not local): SR-061, CH-047, CH-043, CH-046, CH-048, CH-050, SR-065, UX-250, CH-051, SR-082.
- **Stale references fixed in this step:** synthesis §2ter, the upper-case "Normalised statuses" list now carries a dated superseded note that points to api §7.2 (SR-083). Left in place: `stage_index` and `expected_tasks` survive only as quotes in the review files; ui-spec §4.11 (phone Run detail) still names "Pause after stage", outside UX-289's scope since phones are not in 0.0.1.
- **Deferred: UI boards** (by board):
  - ReviewReport: SR-062 (GateSimple variant), SR-085, UX-283, UX-284, UX-285;
  - RunDetail: SR-062 (awaiting-review and after-decision frames), SR-061 ("Starting" and "Engine did not start" frames), UX-249 (aside), UX-250 (Lineage aside), SR-081 (Resume label), SR-082, UX-270, UX-271, UX-272, UX-273, UX-279, UX-282 (Lineage tab), UX-283, UX-286, UX-287 (processes table), UX-288, UX-289;
  - RunDetailReconnect: CH-041, CH-051;
  - RunFailed (local variant): CH-047;
  - RunTasks and RunLogs (to be drawn): CH-048;
  - RelaunchDialog: UX-243, SR-081, UX-280, UX-281;
  - Launch: SR-061 (button states), SR-087, UX-276, UX-277, UX-279;
  - LaunchSnakemake: SR-087, UX-276, UX-277;
  - RunsTable: UX-250 (selection), SR-088, UX-270, UX-274;
  - RunsRows: SR-082, SR-088, UX-271, UX-272, UX-274;
  - RunsCompare: UX-250 (0.0.1 variant), UX-291;
  - Legend: SR-082, UX-290;
  - Manifest: UX-278;
  - EnvLocal (0.0.1 variant) and the first-run Overview link (UX-211): SR-055;
  - shared components AppSidebar (footer live state: CH-041) and AppTopbar: UX-275.
- **Deferred: tools and spikes:**
  - spike openapi draft: SR-081, SR-082, SR-083, SR-084, SR-085, SR-086, SR-089, SR-090;
  - engine mapping checked in spike T2: SR-083;
  - `spectio-sdk` JSON Schemas: SR-084;
  - later api compare endpoints: UX-291.
- **Deferred: blocked by inbox** (sections not edited):
  - #34, inline `gates` value, cli `--gates FILE`, `POST /workflows` import body and checking §12.7 overlays: SR-063, SR-086 (with SR-056), SR-087, UX-278;
  - #35: no blocked doc part; architecture §7.3 "0.0.1 prerequisites" (SR-067) was left for Thomas;
  - #36, api §14 and architecture §13.2 (ingest numbers and wording, workdir in the first task delta, nf-spectio aggregated cached events, planned count): CH-044, CH-048, CH-050, SR-084, UX-272;
  - #37 (with #13–#15), api §6 built-in local environment: SR-055;
  - #13, api §4 limits: SR-090;
  - #16, pause and stop transitions, `:pause` verb, `CONTINUE_REQUESTED` lock wait: CH-042, SR-063, SR-081, UX-289;
  - #19, checking §5 gate verbs: SR-085;
  - #20, `GET /environments/{id}/files`: UX-276;
  - #25, architecture §7.6 claiming and lease renewal: CH-049.
- **Gate.** `mkdocs build --strict` passes; `python3 tools/docs/check.py` reports 0 failures.

## 2026-10-27 — 0.0.1 revised: on the cluster, no gates, a token link

- **Context.** Later the same day, Thomas revised the cut of [2026-10-27 — First version is 0.0.1](#2026-10-27-first-version-is-001-a-basic-local-mvp): 0.0.1 must be "the simplest possible to start, easily shareable with users to test, without the complexity of the full product". This entry replaces that cut where they differ; the rest of it (one user, the first tag with `Release-As: 0.0.1`, what stays open after 0.0.x) stands.
- **In 0.0.1:**
  - launch a Nextflow or Snakemake workflow from the Spectio UI, monitor it from the UI, relaunch it from the UI with changed parameters, and keep the parameter history across runs;
  - both engines, each run always launched with the Spectio plugin of its engine: Snakemake through the logger plugin, Nextflow through `nf-spectio` ([0001](0001-nextflow-through-nf-spectio.md)).
- **Changed from the earlier cut:**
  - **runs go to SLURM, not to the local executor.** The engine head is submitted with `sbatch`, and its tasks go to SLURM through the engine's own SLURM executor. The SLURM launcher is in 0.0.1 (built in, CLI transport); scheduler monitoring is limited to what the engines report plus the head job's state;
  - **no QC checks and no gates in 0.0.1.** This reverses the "QC check and gate on one stage" row; checks and gates move to "later (open)". The 2026-10-26 decision "checks and QC first" stays the product direction, but not for 0.0.1.
- **Unchanged:** no authentication, no accounts, no roles.
- **Architecture (Thomas chose "everything on the cluster"):**
  - each user runs `spectio serve` under their own Unix account on the cluster login node: one process with UI + API, the built-in runner and SQLite;
  - the user opens it through an SSH tunnel with a token link, like Jupyter ([Jupyter Server security](https://jupyter-server.readthedocs.io/en/latest/operators/security.html)). No accounts, but every request needs a secret: the link's single-use ticket is exchanged for a session secret in a cookie (definition: [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts)); the server binds to 127.0.0.1 only. This answers the 0.0.1 part of inbox #15 (SEC-102): the login node's loopback is shared by all its users, so tokenless loopback is not acceptable;
  - the built-in runner submits the heads with `sbatch`;
  - the plugins write their events to the existing spool in the launch directory ([`architecture-plugins-and-packaging.md`](../specs/architecture-plugins-and-packaging.md) §13.1), on the shared file system, and the built-in runner reads it. No network from compute nodes to the server;
  - SQLite stays on node-local disk of the login node, because the server refuses a database on a network file system (architecture §7.2). Whether login nodes have persistent node-local disk, and whether sites allow a long-running user process there, is **[to be validated per site]**;
  - Kubernetes: nothing in 0.0.1. A shared server (on Kubernetes or a service node) with remote runners needs runner credentials and user identity (inbox #12–#14) and stays later (open).
- **Security requirements that make "no auth" safe:** a token of at least 256 bits from a CSPRNG, compared in constant time, on every HTTP request including SSE; an `HttpOnly`, `SameSite=Strict` cookie; a `Host` allow-list of loopback names against DNS rebinding; data directory 0700, server key and database files 0600, run directories 0700; spool events treated as untrusted input (schema-validated, size-capped, never executed).
- **Security in code review (Thomas: "il faut être béton"):**
  - every build step's code review now runs `security-reviewer` on the diff, not only for auth, tokens, runners or plugins; a step is done only when `code-reviewer` and `security-reviewer` both approve, and security blockers and majors must be fixed;
  - CI gains security checks on every PR: secret scanning, a dependency vulnerability audit for Python and JavaScript, static analysis (SAST) and a GitHub Actions workflow linter. Step D4 builds them.
- **Specs and pages changed:**
  - [`dev-environment-and-testing.md`](../specs/dev-environment-and-testing.md): §15.1 (intro and rows), new §15.3 (architecture and security requirements on a cluster), §11 (security checks on every PR), §8 (Claude PR review row), §14 (first stage row and note);
  - [`mvp-0.0.1.md`](../specs/mvp-0.0.1.md) rewritten to match;
  - the docs site: the landing page `docs/index.md` (hero, status pill, Works-with icons), `docs/stylesheets/extra.css` (header and tabs on the page surface, emblem motion after depictio's logo) and `overrides/partials/logo.html` (inline header mark); the §15.3 sketch `tools/diagrams/mvp001_cluster.py`, registered in `docs/assets/media.yaml`;
  - [`authentication-and-access.md`](../specs/authentication-and-access.md) §1 and [`api-and-data-model.md`](../specs/api-and-data-model.md) §6 (single-user mode): dated notes that link to dev-env §15.3;
  - [`synthesis.md`](../specs/synthesis.md) §9, the roadmap, the installation, changelog and glossary pages, and the runners and gates feature pages: they now link to §15 instead of restating the old cut;
  - the P1 prompt and its heading, and the D4, P3 and T3 prompts in [`next-phase.md`](../playbooks/next-phase.md), and [`autopilot.md`](../playbooks/autopilot.md) §9;
  - [`architecture-plugins-and-packaging.md`](../specs/architecture-plugins-and-packaging.md) §7.2 (runs root on the shared file system) and §13.1 (the server process reads the spool in 0.0.1): dated notes;
  - [`documentation-system.md`](../specs/documentation-system.md) §1 (Theme) and §2 (landing page), to match the new landing page;
  - the §15.3 sketch, `docs/assets/diagrams/mvp001_cluster_*`;
  - `.claude/skills/review-code/SKILL.md`, `.claude/skills/autopilot/SKILL.md`, `.claude/agents/code-reviewer.md` and `.claude/agents/security-reviewer.md`;
  - inbox #11, #12, #14, #15, #16, #32, #33, #34, #35, #36, #37 and #39 (dated notes).
- **Open points** (written as **[to be validated]** in §15.3): site prerequisites for a long-running process and node-local disk on login nodes; whether a Snakemake head may run inside a SLURM job, which the Snakemake SLURM executor plugin advises against ([`schedulers-and-monitoring.md`](../specs/schedulers-and-monitoring.md) §3.1, spike T3; fallback: the head on the login node, tasks still through the SLURM executor); browser behaviour of `SameSite=Strict` cookies and SSE.

## 2026-10-27 — Inbox answers #5 to #37 (dashboard)

- **Context.** Thomas answered 24 inbox entries from the progress dashboard (14:03–14:20 UTC). Each answer is recorded on its entry in [`inbox.md`](../reviews/inbox.md). Where an answer confirms an assumed option, the specs' markers now read *decided — Thomas, 2026-10-27*.
- **Decided, as recommended:** #11 (a), #19 (a), #20 (b), #21 (a), #22 (a), #23 (c), #24 (a), #25 (a), #26 (a), #27 (a), #33 (c), #35 (a), #36 (a), #37 (a).
- **Decided, with a change:**
  - #13: (a), but kept lightweight. 0.0.1 and single mode have only the token link; the token registry and the authorisation matrix start with the first multi-user version.
  - #34: no gates in 0.0.1, as in the cut above; SR-056 (workflow registration) stays open for 0.0.1.
- **Leaning, not decided:**
  - #32: "B, but to be discussed". Thomas is not sure the engines themselves create a new run on resume; spike T1 checks it (its prompt now asks for it), and the B text stays *assumed*.
  - #14: "skip k8s for now; focus on local and SLURM launch". The autopilot reads it as (a) restricted to local and SLURM, with the Kubernetes identity model deferred; Thomas confirms or corrects this reading, and the SEC-103 text stays *assumed*.
- **Deferred:** #17 (rediscuss separately), #18 (too complex for the MVP).
- **Still open:** #5 (deleting the old branch needs Thomas's go), #8 (waiting for the GitHub App), #12 (pros and cons now in the entry) and #15 (re-explained in the entry and the session).
- **Applied now:**
  - [`architecture-plugins-and-packaging.md`](../specs/architecture-plugins-and-packaging.md) §7.3, "0.0.1 prerequisites" (#35, SR-067);
  - [`dev-environment-and-testing.md`](../specs/dev-environment-and-testing.md) §15.3, security requirement 7, "Writes" (#37), and requirement 6 pointing to #36;
  - `CLAUDE.md` board conventions: the UX-219 keyboard rule (#26);
  - [`next-phase.md`](../playbooks/next-phase.md) T1 prompt (#32);
  - *assumed* → *decided* markers for #13, #22–#27, #33 and #35 in the specs, features and installation pages; dated research notes keep their markers.
- **Applied later:** the spec text of the later-version decisions (#11, #13, #19–#27, #33, and #36 for api §14) goes into one apply pass of the inbox answers after W3, as Thomas chose in the session on 2026-10-27, so the W3 budget goes to the build steps. The autopilot proposes its slot when W3 ends. Review files keep their statuses until that pass.

## 2026-10-27 — D3: pinned toolchain, bootstrap and doctor

- **Context.** Step D3 wrote `dev/versions.env`, `dev/bootstrap.sh` and `dev/doctor.sh` from the [D2 spike](../research/spike-cloud-env-2026-10-26.md) and ran them in a cloud session and in `dev-env.yml`. These are the choices the step made; Thomas reviews them in the step's PR.
- **Pins follow the cloud image where a re-download would cost or be blocked:** uv 0.11.32 and Playwright 1.63.0 are the pre-installed versions, so the cloud setup reuses them and no browser is fetched from a host off the allowlist. Node is the exception: §1 asks for 24 LTS and the image ships 22, so bootstrap installs 24.
- **Downloads are checked:** each binary and tarball has its sha256 in `versions.env`, from the project's published checksum where one exists (Nextflow publishes none, so its sha256 is the one computed at download). Snakemake's and Playwright's dependency trees are hash-locked (`dev/snakemake.lock.txt`, `dev/npm/package-lock.json`), after the security review found them unlocked (SEC-D3-01). The uv-managed CPython and Playwright's Chromium are the two downloads not hashed by us. Every image the doctor runs is pinned by digest, and Docker Hub images are pulled from `mirror.gcr.io` first.
- **Linux x86_64 only** for now: the checksums are for linux/amd64.
- **The doctor never goes green by skipping in CI:** sind and kind are skipped, with the reason, only where Docker runs on cgroup v1 (cloud sessions); `dev-env.yml` sets `SPECTIO_DOCTOR_STRICT=1`, so a skip fails there.
- **No SessionStart hook:** bootstrap `--ci` and the doctor start `dockerd` when it is missing, which covers the daemon that the environment cache does not keep.
- **Specs changed:** [`dev-environment-and-testing.md`](../specs/dev-environment-and-testing.md) §1 (table, new "Bootstrap" paragraph, "Checks"), §2 (cloud sessions row and the cloud environment settings: network list with `nodejs.org` and `get.helm.sh` added to D2's, environment variables, setup script), §4.2 (answered: kind and sind do not run in cloud sessions), §11 (`dev-env.yml` row). Progress page: [D3](../progress/W3/D3.md).

## 2026-10-27 — A light PR tier for the real-pipeline corpus (inbox #45)

- **Decision (Thomas, session, 2026-10-27).** The PR tier of `tests/pipelines/real/corpus.yaml` keeps only nf-core/demo and the ms-proteomics dry run, about 5 min. rnaseq, viralrecon, methylseq, molkart and rna-seq-star-deseq2 move to `nightly`. `pipelines-real` stays in `ci-ok`'s `needs`, as decided in T7.
- **Why.** The private runners are small (2 CPU, 7.75 GB). The 7-entry tier took about 40 min, and its heavy entries failed for reasons outside the PR: an Ensembl timeout, a conda-forge 502, and a Docker registry reset on rnaseq (run 40578574693).
- **Specs changed:** [`dev-environment-and-testing.md`](../specs/dev-environment-and-testing.md) §10.2 (table, re-run rule) and §11 (`ci.yml` row). Evidence: [corpus-ci-2026-10-27](../research/corpus-ci-2026-10-27.md) §2–§3. Progress page: [T7](../progress/W3/T7.md).

## 2026-10-28 — APPLY3: spikes round findings applied

Step page: [APPLY3](../progress/W3/APPLY3.md). Triage: [TRIAGE3](../progress/W3/TRIAGE3.md), round file [spikes](../reviews/spikes.md).

- **Context.** APPLY3 applies the findings that TRIAGE3 accepted or assumed in round "spikes": what the spikes and builds T2 (engine events), T3 (sind SLURM), T4 (kind and Kueue) and T7 (real-pipeline corpus) measured against the specs. It changes the owning specs only. Each finding's **Status** line in [spikes.md](../reviews/spikes.md) says what was applied and where. Findings that wait for Thomas were not touched: #53 (Kubernetes Roles), #54 (work namespace and tokens), #55 (what event payloads may carry), #59 (slurmrestd token) and #46 (corpus pinning).
- **Engine events (T2):**
  - **Nextflow bridge (SPK-T2-05, SPK-T2-25).** [`architecture-plugins-and-packaging.md`](../specs/architecture-plugins-and-packaging.md) §13.3: the `nf-spectio` sender flushes and stops at observer shutdown, not at `onFlowComplete`, because `onFlowError` and a second `onFlowComplete` can follow it; [`synthesis.md`](../specs/synthesis.md) §2 links to it. §7.3: the runner unpacks the `nf-spectio` jar from the wheel into `$NXF_HOME/plugins/nf-spectio-<ver>/` and passes `-plugins nf-spectio@<ver>`; this refines inbox #35 and does not reverse it. Whether `NXF_PLUGINS_DIR` can point to a read-only copy is still to be validated. Evidence: [T2 note](../research/spike-engine-events-2026-10-28.md).
  - **Coexistence with `nf-tower` verified (SPK-T2-14).** `nf-spectio` and `nf-tower` ran together in 6 of 6 runs on Nextflow 26.10.4 and 25.10.9, with the same run name, session ID and task IDs. [Decision 0001](0001-nextflow-through-nf-spectio.md) gets a dated "Update 2026-10-28" line and stays as decided. The marks in synthesis §1, api §10 and decision 0001 become links to the T2 note.
  - **Nextflow facts corrected (SPK-T2-10, SPK-T2-12).** synthesis §1 and §2: `nf-tower` is a core plugin downloaded from the plugin registry on first use, not shipped with Nextflow. §2bis: Tower `begin` carries `dag` on 26.10 only.
  - **Snakemake logger facts (SPK-T2-15, SPK-T2-21, SPK-T2-22, SPK-T2-24, SPK-T2-26).** synthesis §2 lists the 14 `LogEvent` members (interface 2.1.0) and keeps untyped records as text. §2bis adds two plugin pitfalls: `baseFilename` with `writes_to_file = True` and the `LogHandlerSettings` class name; and defensive serialisation of `Namedlist` and `UUID`. Architecture §13.4 and §7.3: logger plugin discovery on `PYTHONPATH` by module prefix is verified (Snakemake 9.27.1).
  - **Snakemake rules in the synthesis §2ter matrix (SPK-T2-16, SPK-T2-18, SPK-T2-19).** Attempt n = 1 + the number of `JOB_ERROR` already seen for that `jobid`, with no text parsing. The checkpoint message "DAG of jobs will be updated after completion." sets "DAG may change" until the next `PROGRESS`. `temp_removed` is deduplicated by (run, path), since each deletion is logged twice. All cited at Snakemake v9.27.1.
  - **checking-scenarios §11.1** (SPK-T2-03, SPK-T2-04): Nextflow task outputs are matched by output index and a glob on the file name, never by output name (path outputs have no name; `onTaskCached` carries the same outputs); the `JOB_INFO` citation moves to snakemake v9.27.1, `jobs.py:1060-1101`, with its extra fields. Evidence: [T2 note](../research/spike-engine-events-2026-10-28.md#differences-with-the-specs), rows 3 and 4.
  - **checking-scenarios §11.4** (SPK-T2-08): live checks reuse a stored result when the target path and hash match, in the same run or in the parent run of a resume, since a Nextflow resume republishes every cached file *(assumed — pending Thomas, inbox #32)*.
  - **checking-scenarios §11.5** (SPK-T2-01, SPK-T2-02): end of stage on Nextflow = every matching process terminated **and** every seen task of those processes completed or cached (no timed drain; answers T2's open question); when the run reaches a terminal state, unended stages close as `failed` or `skipped` and their `stage_done` watches do not fire.
  - **api-and-data-model §7** (SPK-T2-17, SPK-T2-27): `attempts.exit` is nullable (Snakemake `JOB_ERROR` has no exit code); on Nextflow `runs.failure.message` comes from `onFlowComplete`'s `errorMessage` and `task_id` / `attempt_n` from the `TERMINATE` attempt, not from `onFlowError`; the mark goes for Nextflow and stays for Snakemake.
  - **api-and-data-model §7.2** (SPK-T2-07): the Nextflow engine mapping reads hooks and `trace.status`, never `handler.status` (`COMPLETED` on a failed attempt); the mark goes for Nextflow and stays for Snakemake.
  - **api-and-data-model §7.2, ui-spec §3.1** (SPK-T2-09): new terminal attempt state `aborted` for attempts still open when a launch ends (Nextflow `ABORTED` included); not a failure; a task with no attempt stays `not_scheduled`; ui-spec §3.1 lists the label *(assumed — pending Thomas, inbox #56)*.
  - **api-and-data-model §8.2** (SPK-T2-06): a repeated engine flow completion for the same launch (Nextflow 25.10.9 sent two) is logged and changes nothing.
- **Schedulers (T3, T4):**
  - **schedulers-and-monitoring §3.1, §3.2** (SPK-T3-19, SPK-T3-04): a Snakemake head submitted with `sbatch` works on `slurm-site` for the synthetic `happy` scenario (head `COMPLETED 0:0`, run 40680736055); failure scenarios, a cancelled head and long runs stay to be validated. dev-env §15.1 and §15.3 now say the same and link to §3.1. §3.2 adds Snakemake's own status clock (plugin 2.8.0 waits 40 s, up to 180 s); the run lattice of api §8.2 makes the order harmless.
  - **schedulers-and-monitoring §3.5, failure classes** (SPK-T3-01, SPK-T3-03, SPK-T3-05, SPK-T3-09, SPK-T3-16): a Nextflow task over its time limit ends `FAILED 140` (`--signal B:USR2@30`), never `TIMEOUT`, and is classed `timeout`; a Snakemake task job ends `FAILED 1:0`, so `attempts.exit` stays null unless the task log is read; `OUT_OF_MEMORY` is verified as `return_code` unset with signal 125 (the mark goes); `cancelled_external` compares `kill_request_user` with the run's user, and the engine's own cleanup is not an external cancel ("cancelled by the engine", no class). Evidence: [T3 note](../research/spike-t3-ci-2026-10-28.md).
  - **schedulers-and-monitoring §3.5, pending reasons** (SPK-T3-06, SPK-T4-11): with `--json`, match `state_reason` (`ReqNodeNotAvail` needs `state_description`); a `sacct` reason on a terminal job is history; new rows for Kubernetes `FailedScheduling … Insufficient cpu/memory` and Kueue `WaitingForQuota`, neither a failure.
  - **schedulers-and-monitoring §4** (SPK-T4-02 fact part, SPK-T4-05, SPK-T4-06, SPK-T4-07, SPK-T4-17): `pods: create` verified on `k8s-mini` (the Role lists wait for inbox #53); Nextflow 25.10 needs the `nf-k8s` plugin, 26.10 does not; a task is "queued" when the Kueue visibility API lists its Workload, with `QuotaReserved=False` as the fallback; an OOM kill shows only in `state.terminated` and a Job deadline deletes the pod, so the runner keeps terminal pod and Job states; the Kueue pod integration is in the default configuration (v0.20.3), not opt-in. Evidence: [T4 note](../research/spike-t4-ci-2026-10-28.md).
- **Development environment (T3, T4, T7):**
  - **dev-environment-and-testing §1** (SPK-T4-15 / SEC-T4-05, SPK-T4-16): "Checked downloads" also covers images named inside a pinned manifest (rewritten to a digest before `kubectl apply`), Nextflow plugins needed at run time (`nf-k8s` fetched by bootstrap with a sha256 in `versions.env`) and `bootstrap.sh --only <tools>` in CI jobs; none is built yet, the code is a follow-up with inbox #46. The Kueue row says the older version is pinned, not run.
  - **dev-environment-and-testing §3** (SPK-T3-02, SPK-T3-17): only a real over-limit allocation (`oom_real`) gives SLURM `OUT_OF_MEMORY` or Kubernetes `OOMKilled`; `oom` and `oom_once` give `FAILED 137:0` (Nextflow) or `FAILED 1:0` (Snakemake). Node failure is described as run in T3 (`sind power cut`, `NODE_FAIL`); preemption is planned, not built.
  - **dev-environment-and-testing §4 and §4.2** (SPK-T3-20 / SEC-T3-01, SPK-T4-16): new rule "Node tools are read-only for jobs" (a read-only `extraMounts` entry on kind; on sind a read-only mount or a root-owned tree), not built yet. The `k8s-kueue` row: queue positions and admission built in T4, preemption and the older Kueue version planned.
  - **dev-environment-and-testing §4.1** (SPK-T3-18): the `slurm-versions` row is "Planned, not built yet" *(assumed — pending Thomas, inbox #60)*.
  - **dev-environment-and-testing §10.1** (SPK-T3-10): the `oom_fatal` and `timeout_fatal` codes are labelled as the local executor's; on SLURM 26.05.5, Nextflow gives `FAILED 137:0` and `FAILED 140:0`, Snakemake `FAILED 1:0` for both.
  - **dev-environment-and-testing §11** (SPK-T7-03, SPK-T4-09, SPK-T3-13, SPK-T7-01): `pipelines-real.yml` uses the `versions.env` Nextflow pin (the workflow reads `NEXTFLOW_VERSION` from `dev/versions.env` since PR #38); `pipelines-slurm.yml` and `pipelines-k8s.yml` are standalone until `ci.yml` calls them, as the #26 rule says *(assumed — pending Thomas, inbox #57)*; new "Nightly runs" paragraph: the autopilot reads the last scheduled run of each pipeline workflow at each tick *(assumed — pending Thomas, inbox #58)*.
  - **dev-environment-and-testing §10.2** (SPK-T7-02, SPK-T7-05): applied by PR #36 (corpus retry), before APPLY3.
  - **dev-environment-and-testing §15.1 and §15.3** (SPK-T3-19): the Snakemake head job, as in schedulers §3.1.
- **Assumed decisions.** Each is marked in the text "*(assumed — pending Thomas, inbox #n)*" and can be reverted by removing what that marker covers: #56 (attempt state `aborted`, api §7.2 and ui-spec §3.1), #57 (`pipelines-slurm.yml` and `pipelines-k8s.yml` join `ci.yml`, dev-env §11), #58 (the autopilot reads the nightlies, dev-env §11), #60 (deferred SLURM coverage is planned, dev-env §4.1); #32 is reused in checking §11.4.
- **Marks removed:** the schedulers §3.5 `OUT_OF_MEMORY` 0:125 mark, the schedulers §3.1 and dev-env §15.1/§15.3 Snakemake-head marks, the schedulers §4 `pods: create` mark, and the `nf-tower` coexistence marks in synthesis §1, api §10 and decision 0001.
- **Marks added:** Nextflow 140 on limits well above a minute; the Snakemake status interval on real sites; where Nextflow 26.10 bundles the k8s executor; a 25.10 Pod admitted by Kueue with only the label; Snakemake head-job failures and long runs; whether the Nextflow plugin registry publishes a checksum; sind storage options for a read-only tools mount; whether `NXF_PLUGINS_DIR` can point to a read-only copy.
- **Not applied (reserved):** SPK-T3-15 (#59); SPK-T4-01, SPK-T4-03, SPK-T4-04 and the Role lists of SPK-T4-02 (#53); SPK-T4-12 and SPK-T4-14 (#54); SPK-T2-11 and SPK-T2-23, what engine events may carry (#55); SPK-T7-04 (#46).
- **Follow-ups in code** (no spec change needed): digest-pinning of images named inside manifests and the `nf-k8s` checksum (SPK-T4-15, with #46); read-only node tools on kind and sind (SPK-T3-20). The code part of SPK-T7-03 (`pipelines-real.yml` and `corpus.yaml` read the Nextflow pin from `versions.env`) is done by PR #38.

## 2026-10-28 — 0.0.1 narrowed: launch and monitor, an ultra-simple UI

- **Context.** Thomas, 2026-10-28, while the autopilot moved to T6, R10 and P1: "N'oublie pas que le MVP ne doit pas gérer kubernetes, complexité etc ; je veux une UI ultra simple ; launch & monitoring de wf ; pas de gating ; pas de visu" (the MVP must not handle Kubernetes or complexity; an ultra-simple UI; launching and monitoring workflows; no gating; no visualisation).
- **Decided (Thomas):** no Kubernetes and no gates in 0.0.1 (already so since [2026-10-27](#2026-10-27-001-revised-on-the-cluster-no-gates-a-token-link)); no visualisation: no DAG, timelines, charts, resource plots or run comparison; the UI launches and monitors workflows and does nothing else.
- **Assumed** *(pending Thomas, inbox #61)*: relaunch with changed parameters and the parameter history across runs leave 0.0.1 for "later (open)", since Thomas listed launch and monitoring only. The run detail still shows the parameters of its own run.
- **Unchanged:** one user on the SLURM login node, `spectio serve`, SSH tunnel and token link, SQLite, both engines through their plugins, the §15.3 security requirements.
- **Changed:** [dev-env §15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) (intro, Monitoring, Relaunch and Parameter history rows, a new Visualisation row); [`mvp-0.0.1.md`](../specs/mvp-0.0.1.md) §1–§3; the P1 prompt in [`next-phase.md`](../playbooks/next-phase.md); inbox #61; a dated note on inbox #52. The T6 build was narrowed to a minimal Playwright skeleton (no side-by-side report against the boards).

## 2026-10-28 — 0.0.1: head in tmux on the login node; SSH config and `spectio open`

*Note, same day (doc review of PR #47): the laptop tool's command is `spectio-open`, the console script of the package `spectio-open`; the heading keeps its first wording so that links to it stay valid.*

*Revised 2026-10-29: the laptop command is `spectio open` again, now a command of the `spectio` package ([log](#2026-10-29-the-laptop-command-becomes-spectio-open-in-the-spectio-package)).*

- **Context.** Thomas, 2026-10-28, after reading how 0.0.1 launches a run and how a user reaches the server. On the head: "the good practice, as I understand it, is to launch the Snakemake or Nextflow master process in a tmux screen or an equivalent, which then hands the jobs to SLURM … I find it a bit odd to launch that master process on one of the HPC nodes … it should not be launched in an sbatch; if possible, in a tmux that can be recovered later and controlled by hand by a human if needed." On access: "I would rather have both in parallel: the SSH config for people who want to try without installing tools, and the small tool, ready and lightweight to install on the laptop, to start a Spectio remotely in one's session on the login node, with a way to give the login node's number." (Translated from French.)
- **Decided (Thomas):**
  - **The engine head runs on the login node, one detached tmux session per run, never in `sbatch`.** A person can attach to it, watch the engine's own output and stop it by hand; the tasks still go to SLURM through the engine's own SLURM executor; Spectio watches the head through its PID and exit files and reads its events from the spool, as before. Why: it matches how users run Nextflow and Snakemake by hand, and the Snakemake SLURM executor plugin warns against running Snakemake inside a SLURM job ([`schedulers-and-monitoring.md`](../specs/schedulers-and-monitoring.md) §3.1 quotes it). It also removes the open T3 question on Snakemake head jobs and the offline-head pre-steps from 0.0.1.
  - **Two ways to open the server, side by side:** an SSH config entry with `LocalForward`, with nothing to install; and `spectio-open <host> [--node <login node>]`, a small laptop tool with no dependency beyond the Python standard library that calls the system `ssh`, starts `spectio serve` if needed, opens the tunnel, gets a fresh one-time link and opens the browser. `--node` pins the login node, because the server, its database and the heads live on one node.
- **Also decided (Thomas, same day): the target is the EMBL cluster only**, with no genericity across sites for now. EMBL facts (Thomas): user processes on login nodes have no time limit; tmux is installed by default; there are four to five login nodes, and all software and storage are shared between them (the same home, the same binaries). Consequences: one install of `spectio` in the user's shared environment serves every login node; the server still pins one login node, since its process and tmux sessions live there, so it writes a state file in the shared home (login node, port, PID) that `spectio-open` reads (`--node` stays for a first start or an override), and that `spectio login --print-link` reads to name the server's node when it is run on another one; the server itself runs in a tmux session, `spectio-server`, so a person can attach to it too. `spectio-open` runs the remote `spectio` through a login shell (so `PATH`, modules and the shell rc files apply), with a per-cluster setting on the laptop for an explicit remote command; if the command is missing it prints how to install it once rather than installing silently; if no server runs, it runs `spectio init` with defaults when needed and starts the server in its tmux session. Engines are found the same way and recorded at `spectio init`.
- **Unchanged:** one user per server, the server bound to 127.0.0.1, the one-time token link and the seven §15.3 security requirements, events through the spool.
- **To be validated:** where SQLite goes on the EMBL login nodes (inbox #64; answered by the next entry, assumed); the per-user memory limits on a login node against the heads (a Nextflow head is a JVM); whether a logout cleanup kills a user's processes there; whether Nextflow's abort on Ctrl-C cancels the SLURM jobs it submitted. For other sites, later: tmux, long-running processes and memory limits on login nodes.
- **Later (open):** the head as an `sbatch` head job, for sites that forbid long-running processes on login nodes ([`schedulers-and-monitoring.md`](../specs/schedulers-and-monitoring.md) §3.1).
- **Changed:** [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (Launch, a person can take the head over, Events, Site prerequisites, Server restart, Access, the diagram and the figure), the §15.1 intro and the Snakemake, Nextflow, Access, SLURM launcher and Scheduler monitoring rows, a dated note in §4.1; [`schedulers-and-monitoring.md`](../specs/schedulers-and-monitoring.md) §3.1 (dated note) and §3.1.1 (tmux launcher); [`mvp-0.0.1.md`](../specs/mvp-0.0.1.md) §1–§2; [P1](../plans/P1-walking-skeleton.md) Assumptions 4, 9, 10, 13, 14, 15 and 20, Tasks 8, 10, 11, 22 and 23, and a new Task 24; inbox #15, #28 and #35, and a new #64. Then, after the doc review of PR #47 (same day): P1 Tasks 2, 9, 12, 18 and 20 and Assumptions 7, 9, 13 and 21; [architecture §6](../specs/architecture-plugins-and-packaging.md#6-code-layout) (the `spectio-open` package); schedulers §3.1.1 (only the tmux server is detached); dev-env §4.1 note; both figures ([Progress · APPLY4](../progress/W4/APPLY4.md)).

## 2026-10-28 — 0.0.1: live refresh over SSE; SQLite as a rebuildable index

- **Context.** Thomas, 2026-10-28, answering two questions about 0.0.1 on the EMBL cluster. On the screens: "we can keep Server-Sent Events, I think it is OK." On storage: "everything is absolutely shared, except maybe some temporary directories, on the login nodes." (Translated from French.)
- **Decided (Thomas): live refresh over SSE.** The runs list and the run detail update over one Server-Sent Events stream per browser, behind the session cookie, rather than by polling ([`api-and-data-model.md`](../specs/api-and-data-model.md) §8.3, dated note; [`ui-spec.md`](../specs/ui-spec.md) §7). P1 Assumption 7, which assumed polling every 5 s, is reversed. The `EventSource` cookie behaviour of [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 3 is back in scope; the P1 Playwright smoke checks it.
- **Assumed, pending Thomas (inbox #64): SQLite as a rebuildable index in a node-local temporary directory.** The data directory (configuration, state file; no secret) stays in the shared home; the SQLite database, `serve.lock` and the server key go in a node-local temporary directory of the server's login node, since the server refuses a database on a network file system. The database is an index, not the source of truth: each run directory on the shared file system holds a manifest (`.spectio/run.json`), the event spool, the head's PID and exit files, a cancel marker and a launch-failure record, and the server rebuilds the database from them at boot when it is missing (the directory was purged, or the server moved to another login node). Why: it needs no persistent local disk, which the EMBL login nodes may not have, and no SQLite file on a network file system. **To be validated:** which temporary directory is node-local on the EMBL login nodes, and how often it is purged.
- **Changed:** [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (Where data lives, Prerequisites at EMBL, Server restart, req. 3 and 5, the diagram), the §15.1 Monitoring and Database rows; [architecture §7.2](../specs/architecture-plugins-and-packaging.md) (dated note) and §7.3; [api §8.3](../specs/api-and-data-model.md) (dated note); [ui-spec §7](../specs/ui-spec.md); [`mvp-0.0.1.md`](../specs/mvp-0.0.1.md) §1; [P1](../plans/P1-walking-skeleton.md) Assumptions 7 and 21, Tasks 2, 8, 9, 11, 18 and 20; inbox #64.
- **Security review of the change (same day):** 0 blockers, 5 majors, 5 minors (SEC-131 to SEC-140, [record](../reviews/code/APPLY4.md)), all applied as [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) trust boundaries, req. 5 and the new requirements 8–11, with their tests named in P1. The server key moved from the shared home to the node-local directory; the port is fixed and fails closed; run directories are untrusted input at rebuild.

## 2026-10-28 — 0.0.1 also monitors runs started from a terminal; bridges published in the engines' catalogues

- **Context.** Thomas, 2026-10-28: "In the 0.0.1 MVP we should already have the modules, so that people can launch workflows from the terminal and not only from the UI. Otherwise few people will use it and it has no point. So we need a plugin in the style of the Nextflow plugin catalogue, and a plugin for, sorry, for the Snakemake workflow catalogue, and a Nextflow plugin as well, to be able to push to Spectio." (Translated from French; for Snakemake, the catalogue of logger plugins is the [Snakemake plugin catalogue](https://snakemake.github.io/snakemake-plugin-catalog/).)
- **Decided (Thomas):** 0.0.1 also monitors runs that users start by hand. The engine bridges are published in the engines' own catalogues: `nf-spectio` in the Nextflow plugin registry, and `snakemake-logger-plugin-spectio` on PyPI, which feeds the Snakemake plugin catalogue.
- **Assumed, pending Thomas:**
  - the bridge writes the spool in the launch directory as today, and drops a pointer file in `~/.spectio/observed/`; the server scans that folder and shows the run as origin `cli-observed`; pointers and launch directories are untrusted input under the new [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 12;
  - monitor only: no Cancel for these runs in 0.0.1 (inbox #65);
  - the engine setup is documented, not automated, in 0.0.1 (inbox #67).
- **Not assumed:** claiming the four names (`nf-spectio` in the registry; `snakemake-logger-plugin-spectio`, `spectio`, `spectio-open` on PyPI), which only Thomas can do (inbox #66). The release path is the existing default of [dev-env §12](../specs/dev-environment-and-testing.md#12-versioning-and-releases) (CI jobs under `weber8thomas`, inbox #9 (c)). Claude never publishes.
- **Later (open):** a `spectio run -- <engine command>` wrapper; Adopted runs and their actions.
- **To be validated:** whether the EMBL login nodes reach `registry.nextflow.io` and PyPI; whether Nextflow 25.04 finds a plugin published only to the registry.
- **Changed:** [dev-env §15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) (intro and the terminal row) and [§15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (a person can take the head over; Where data lives; Runs started from a terminal; trust boundary (iv); a new req. 12) and §12 (Publishing: the registry release steps); [architecture §2 and a new §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal); [ui-spec §6](../specs/ui-spec.md) and [api §5.1](../specs/api-and-data-model.md) (dated notes: no Cancel on these runs); [`mvp-0.0.1.md`](../specs/mvp-0.0.1.md) §2 and §3; [P1](../plans/P1-walking-skeleton.md) Goal, Milestones, Assumption 22, new Tasks 25 and 26, Out of scope, Done when; inbox #11 (note) and new #65–#67 ([Progress · APPLY5](../progress/W4/APPLY5.md)).
- **Security review (same day):** 1 blocker, 4 majors, 4 minors (SEC-141 to SEC-149, [record](../reviews/code/APPLY5.md)), all applied as dev-env §15.3 req. 12, with their tests named in P1 Tasks 25 and 26.

## 2026-10-28 — 0.0.1 has four screens; Home kept

- **Context.** The ux-reviewer pass on the 0.0.1 lite boards (UX-298, [record](../reviews/code/UI-LITE.md)) found a fourth screen, Home, while the specs said three. Thomas, 2026-10-28, had asked for a home / overview screen and for a run detail "with all its steps and their status".
- **Decided (Thomas):** 0.0.1 has four screens: home, the launch form, the runs list and the run detail. Home shows the count cards by state, the active runs, the runs that ended recently and the pipeline directories of the recent runs.
- **Follows from it:** home reads `GET /runs:summary?group_by=state`, with no time window; the runs list filters with `state=` and `q=`; the run carries `origin`, `engine_version` and the pipeline's declared version; the shell reads a minimal `GET /version` ([P1](../plans/P1-walking-skeleton.md) Task 18; [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), note 2026-10-28). The routes are `/`, `/runs`, `/launch` and `/runs/:id` (Tasks 19 and 20). Stages, same day (Thomas: "les 2 dans 0.0.1", both in 0.0.1): the run detail shows the stages, each opening to its processes or rules, or the flat list when there is none, as the [ui-spec §4.4 note](../specs/ui-spec.md#44-run-detail) says; how stages are found is in the [next entry](#2026-10-28-001-shows-stages-declared-or-detected-and-the-processes-or-rules-list) ([ui-spec §5.1.1](../specs/ui-spec.md#511-detected-stages)).
- **Design (Thomas, same day):** "pour le design ; n'oublie pas les logos snakemake/nextflow/nf-core. Light icons par partie (stages, processes ...) et chaique partie collapsible ; pareil dans launch. Spectio logo uniquement en favico dans la barre ; pas le logo lui mm" (the Snakemake, Nextflow and nf-core logos; a light icon per section, each section collapsible, in the run detail and in launch; the last sentence was misread as "the Spectio logo as the favicon only, nothing in the bar"). Thomas's correction, same day: "Non je veux le logo mais pas juste le favico en mode mobile mais le logo complet" (no: I want the logo, not just the favicon as in the phone view, but the complete logo). So the app bar shows the complete logo, emblem and wordmark, on desktop and on the phone, and the emblem alone stays the favicon in the browser tab: [ui-spec §2 note](../specs/ui-spec.md#2-main-navigation).
- **Changed:** [mvp-0.0.1 §1, §2](../specs/mvp-0.0.1.md); [dev-env §15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) (intro; the Stages row links the §4.4 note); [P1](../plans/P1-walking-skeleton.md) Assumption 6, M4, Tasks 18 to 20; the 0.0.1 lite boards and their table in [`design/README.md`](https://github.com/weber8thomas/spectio/blob/main/design/README.md#001-lite-boards); the [api §5 note](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) (the `/stages` subset, `sort=-ended_at`); the [ui-spec §4.4 note](../specs/ui-spec.md#44-run-detail) (stages, state words, process names) and the [§2 note](../specs/ui-spec.md#2-main-navigation) (the complete logo in the app bar; emblem as favicon); the [review record](../reviews/code/UI-LITE.md) ([Progress · UILITE](../progress/W4/UILITE.md)).

## 2026-10-28 — 0.0.1 shows stages, declared or detected, and the processes or rules list

- **Context.** Thomas, 2026-10-28, on how 0.0.1 shows a run's progress: "les 2 dans 0.0.1 ; certains pipelines exemples pour montrer comment ça fonctionne pour 2/3 nf core et https://github.com/friendsofstrandseq/mosaicatcher-pipeline ; travaille pour nf core sur un systeme automatisée qui détecte les différents grand stages ; il doit y avoir un moyen via subworkflows etc" (both in 0.0.1; some example pipelines to show how it works, for two or three nf-core pipelines and mosaicatcher-pipeline; work, for nf-core, on an automated system that detects the big stages; there must be a way through subworkflows, etc.).
- **Decided (Thomas):** 0.0.1 shows both the named stages and the list of processes (Nextflow) or rules (Snakemake); stages are found automatically for nf-core pipelines, from their subworkflows; the behaviour is shown on example pipelines, two or three nf-core ones and mosaicatcher-pipeline.
- **Evidence:** the [stage-detection spike](../research/spike-stage-detection-2026-10-28.md) (branch `spike/stage-detection`). Every Nextflow process name carries its subworkflow scopes and reaches `nf-spectio` before the first task; a small detector gives 4 to 8 stages on nf-core/rnaseq 3.27.0, sarek 3.11.0 and methylseq 4.2.0. The Snakemake logger sees rule names only, so stages come from the rule files that mosaicatcher-pipeline v2.5.1 includes. Four example lab overlays give better names and match every process or rule, with no overlap.
- **Assumed, pending Thomas:**
  - the precedence declared, then detected, then none, per run; processes or rules in no stage form an unassigned group; detected stages display only, frozen at the first `onFlowBegin` or `workflow_started`, at most 8;
  - the example pipelines are those four, at those versions; detected stages keep the subworkflow or file names, humanised; good names come from lab overlays, shipped as files, with no editor (inbox #68).
- **Side finding, not decided:** `-plugins nf-spectio@<ver>`, as the specs launch it, replaces the pipeline's pinned plugins, so nf-core runs fail on Nextflow 26.10.4 and drift silently from the pin on 25.10.9, and a `plugins` block in `~/.nextflow/config` drops the bridge with no warning; `NXF_PLUGINS_DEFAULT` works, through an undocumented list form (inbox #69). The mechanism is not changed by this entry.
- **Changed:** [ui-spec §5.1](../specs/ui-spec.md) (sources, a dated note) and a new §5.1.1 (detection rules), §3.2 (gauge sectors); [checking-scenarios §12.1](../specs/checking-scenarios.md) (what `match` sees); [api §7](../specs/api-and-data-model.md) (`run_stages`: when detected stages freeze); [dev-env §15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) (a Stages row); [`mvp-0.0.1.md`](../specs/mvp-0.0.1.md) §2 (a row); [P1](../plans/P1-walking-skeleton.md) Goal, Assumption 6, Milestones, a new Task 27, Done when; fixtures in `tests/pipelines/real/stages/`; inbox #68 and #69 ([Progress · APPLY6](../progress/W4/APPLY6.md)).

## 2026-10-28 — 0.0.1 shows each job's files, and gains resume, failure summary, results, copy and resources

- **Context.** Thomas, 2026-10-28: "Je veux également que ça soit possible de voir les logs globaux et les lots et stout err log sh et autres de chaque job si possible via workdir. Autres features basic mais utile en MVP ?" (I also want to see the global logs and the stdout, err, log, sh and other files of each job, through the work directory if possible; other basic but useful features for the MVP?). Claude proposed five: resume a failed run, a failure summary, open MultiQC and the results, copy the command and parameters, and resources per job. Thomas: "les 5 dans 0.0.1" (all five in 0.0.1).
- **Decided (Thomas):** 0.0.1 shows the run logs and each job's own files, with its work directory; and it has Resume of a failed or cancelled run, a failure summary, read-only results and reports, the copy actions (command, parameters, Copy to a new launch) and resources per job, as numbers.
- **Evidence:** the files, failure messages and resource fields of each engine were read in the sources on 2026-10-28 (Nextflow `v26.10.4` and `v25.10.9`, Snakemake `v9.27.1`, `snakemake-executor-plugin-slurm` `v2.8.0`) and are cited in [architecture §13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine). Two findings shape the design: Nextflow rolls `.nextflow.log` at each start, so a resumed run would move its parent's log, and each run now gets its own engine log file; the Snakemake SLURM plugin deletes the log of every successful job by default, so Spectio's runs keep them.
- **Assumed, pending Thomas** (inbox #70): `.command.run` shown with its exported values hidden; Snakemake's job command not stored (P1 Assumption 3 unchanged); every SLURM job log kept; `sacct` once per failed Nextflow attempt and in batches for Snakemake resources, to be checked with the EMBL admins; HTML reports in a sandbox with no access to the API; Resume only for runs Spectio launched.
- **Reverses:** P1 Assumption 20 in part ("per-task logs come later") and Assumption 1 in part (Resume and Copy to a new launch); inbox #61 keeps (a) for the rest.
- **Changed:** [architecture §13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine) (revised: files, run logs, failure reason, resources); [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) (job files and results endpoints, a 0.0.1 note) and §5.1 (Resume note); [dev-env §15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) (the Relaunch row, five new rows, the scheduler monitoring row) and [§15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (requirements 13 to 16); [ui-spec §4.4](../specs/ui-spec.md#44-run-detail) (note, run tools); [`mvp-0.0.1.md`](../specs/mvp-0.0.1.md) §2, §3; [P1](../plans/P1-walking-skeleton.md) Assumptions 1, 3 and 20 (notes), M8 and Tasks 28 to 32, Out of scope, Done when; the lite boards LiteRunDetail, MLiteRunDetail, LiteRunTasks, MLiteRunTasks, LiteRunLogs, MLiteRunLogs, LiteRunFailed and LiteLaunch, and the new boards LiteTaskFiles, MLiteTaskFilesSheet, LiteTaskFilesStates, MLiteRunFailed, LiteRunActions, MLiteResumeSheet, LiteResults and LiteReportViewer; after the review of 2026-10-28 ([APPLY7 review](../reviews/code/APPLY7.md)), [checking-scenarios §11.1](../specs/checking-scenarios.md#111-how-files-reach-a-check) (the confinement walk); inbox #61 (note) and #70 ([Progress · APPLY7](../progress/W4/APPLY7.md)).

## 2026-10-29 — `nf-spectio` is enabled with `NXF_PLUGINS_DEFAULT`, set per run

- **Context.** Inbox #69: `-plugins nf-spectio@<ver>` replaces an nf-core pipeline's pinned plugins (the run fails on Nextflow 26.10.4 and drifts on 25.10.9), and a `plugins` block in `~/.nextflow/config` is dropped with no warning. Thomas, 2026-10-29, asked for "la solution la plus simple pour la communauté Nextflow de manière générale, sans que cela affecte leur système, si possible, et sans que cela les empêche d'utiliser Seqera Platform" (the simplest solution for the Nextflow community in general, without affecting their setup if possible, and without stopping them from using Seqera Platform).
- **Evidence:** the [attach verification](../reviews/verification-2026-10-29-nextflow-attach.md) (FC-318 to FC-321; Nextflow `v26.10.4` and `v25.10.9` read and run on 2026-10-29). `NXF_PLUGINS_DEFAULT=nf-spectio@<ver>` is merged with the pipeline's declared plugins; `nf-tower`, `nf-wave` and `nf-cloudcache` are added after that merge, so `-with-tower` and Seqera Platform keep working; only executor-inferred plugins are lost (`nf-k8s` on 25.10.x, SES mail), and object-store work directories start their plugin lazily. No config route merges: `-plugins`, `-c`, `$NXF_HOME/config` and profiles replace, are replaced, or are rejected or ignored. Weblog was removed from core in 26.10 and lacks the events Spectio needs. A pinned plugin already in `$NXF_PLUGINS_DIR` starts with no registry contact.
- **Decided (Thomas, 2026-10-29):** "Ok pour ta recommandation pour la question 2". `nf-spectio` is enabled only by `NXF_PLUGINS_DEFAULT=nf-spectio@<ver>` set per run in the environment, never through `-plugins`, a config file or a profile. Launched runs: the head script exports it (plus `nf-k8s` on 25.10.x with `k8s`). Terminal runs: the one-shot prefix is the documented form, a shell-profile `export` is opt-in, `spectio doctor` checks it. Seqera Platform: a Head job variable or a pre-run `export`. Weblog is not used. 0.0.1 needs no registry release.
- **Risk accepted:** the merge is code behaviour that the Nextflow docs contradict (FC-319). `nextflow-edge.yml` checks it weekly, and an upstream issue is drafted in the verification, not filed.
- **Assumed from the decision, pending Thomas** (inbox #69): the profile export is opt-in (`spectio login` offers it, default no; one marked block in `~/.bashrc` or `~/.zshrc`); `spectio init` unpacks the wheel's jar into `$NXF_PLUGINS_DIR/nf-spectio-<ver>/`; `spectio doctor` fails when that directory is missing.
- **Reverses:** the `-plugins nf-spectio@<ver>` part of [inbox #35](../reviews/inbox.md) (2026-10-27, architecture §7.3, 0.0.1 prerequisites), and the Enabling-it mechanism for Nextflow in the [2026-10-28 terminal-runs entry](#2026-10-28-001-also-monitors-runs-started-from-a-terminal-bridges-published-in-the-engines-catalogues) (`-plugins` or `~/.nextflow/config`). The rest of both stands: the jar bundled in the wheel and unpacked into the plugins directory, the pointer file, monitor only.
- **Changed:** [architecture §7.3](../specs/architecture-plugins-and-packaging.md) (0.0.1 prerequisites; Operator commands: `spectio doctor` checks `NXF_PLUGINS_DEFAULT`) and [§13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal) (Enabling it, The plugin copy, the `spectio doctor` check, a Risk item, Published: no registry needed for 0.0.1); [ui-spec §6](../specs/ui-spec.md) (no config profile); [cli §2](../specs/cli-and-shared-libraries.md) (`engine nextflow env`, replacing `engine nextflow config`); [synthesis §2, §10](../specs/synthesis.md) (weblog dates); [schedulers §3.1 and §4](../specs/schedulers-and-monitoring.md) (offline head; `nf-k8s` added to `NXF_PLUGINS_DEFAULT` on 25.10); [dev-env §11](../specs/dev-environment-and-testing.md) (`nextflow-edge.yml` assertion) and [§15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) (terminal row) and [§15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (Runs started from a terminal note; the guide's bundled copies); [`mvp-0.0.1.md`](../specs/mvp-0.0.1.md) §2; [P1](../plans/P1-walking-skeleton.md) Assumption 17, Tasks 8, 9 and 25; the figure `mvp001_cluster` (the tmux pane); inbox #69 (*Decided*).

Step page: [APPLY8](../progress/W4/APPLY8.md).

## 2026-10-29 — How the four package names are held

- **Context.** Thomas, 2026-10-29, on inbox #66: "Comment faire pour réserver ces 4 noms de paquets? … Pour PyPI, prépare-moi déjà ce qu'il faudrait faire dans un fichier ou sur le CI. Puis je préparerai ceci moi-même sur le site." (How do I reserve these four package names? For PyPI, prepare what is needed in a file or in CI; I will do the site part myself.)
- **Evidence:** the [name-claim verification](../reviews/verification-2026-10-29-names.md) (FC-314 to FC-317, sources read 2026-10-29). On the Nextflow registry, an admin-approved claim should hold the ID with no release: an inference from "ownership of a plugin is required to publish" (`plugin-registry.mdx:16`) and "you can claim a plugin even if it doesn't exist in the registry yet" (`gradle-plugin.mdx:109-111`); refusal of a second claimant is not stated. On PyPI, a pending trusted publisher holds nothing; only a project that exists does, and at most 3 publishers can be pending at once.
- **Applied (fact corrections):** dev-env §12 Publishing states what holds each name, the 3-pending limit, the registry claim review and provider rule, the README rule, `NPR_API_KEY`, and the Snakemake catalogue's exact-name rule and where it reads the plugin's page.
- **Prepared, not run:** `.github/workflows/pypi-publish.yml` (manual, one project per run, trusted publishing in environment `pypi-<project>`) and three working `0.0.0` packages in `tools/release/pypi-placeholders/`; the steps for Thomas are in [Claim the package names](../developer/claim-package-names.md). Claude never publishes.
- **Assumed, pending Thomas:** the placeholder version `0.0.0` (a PyPI file name can never be reused, so `0.0.1` stays free) and the environments' protection (`main` only). The registry provider string is Thomas's choice at the claim.
- **Decided (Thomas, 2026-10-29):** no required reviewer on the `pypi-*` environments: "pas grave si on publie, on fera des patchs" (no harm if something gets published, we will release patches). `main`'s protection is the guard: a pull request and green CI checks, no required approval, no force-push or deletion (set by Thomas the same day; approvals are left out because the agents' PRs carry his account). Inbox #71 decides whether agent sessions may start the workflow.
- **Changed:** [dev-env §12](../specs/dev-environment-and-testing.md#12-versioning-and-releases); inbox #66 (status note); the new guide and figure `name-claim`.

## 2026-10-29 — The repository moves to the `spectio-org` organization

- **Context.** Inbox #9 (DEP-T-026) kept packages and images under `weber8thomas` until a move. Trusted publishers and the metadata of a PyPI release are bound to the owner, and a released file can never be uploaded again, so the move had to come before the first `0.0.0` upload.
- **Decided (Thomas, 2026-10-29):** a dedicated organization, not depictio's: "mais du coup spectio devient un sous ensemble de depictio alors que cela ne fais pas la mm chose" (Spectio would become a subset of depictio although it does something different). The name `spectio` was taken; Thomas transferred the repository to `spectio-org` and added the three PyPI pending publishers with that owner.
- **Changed:** the `Repository` URL and the notice of the three `0.0.0` packages in `tools/release/pypi-placeholders/` now point to `github.com/spectio-org/spectio`; their `Documentation` URL is removed, because GitHub Pages was never deployed (`weber8thomas.github.io/spectio/` answers 404, checked 2026-10-29) and a released file cannot be changed. The owner in [Claim the package names](../developer/claim-package-names.md) §2.3, [dev-env §12](../specs/dev-environment-and-testing.md#12-versioning-and-releases) and figure `name-claim`. Inbox #9 is updated.
- **Not changed yet:** other links to `github.com/weber8thomas/spectio` in the site and records; GitHub redirects them while no new repository takes that name.

## 2026-10-29 — Agent sessions may start workflows, including a PyPI publish, for now

- **Context.** Inbox #71 (SEC-1 of the name-claim review). With no required reviewer on the `pypi-*` environments, starting `pypi-publish.yml` on `main` is enough to publish, and agent sessions act with Thomas's account.
- **First answer (Thomas, 2026-10-29):** "accept recommendation ; deny", then "non recommendation était a": option (a), deny rules for `gh workflow run`, `gh api …pending_deployments…`, `gh api …dispatches…`, `gh run rerun` and the GitHub MCP tool `mcp__github__actions_run_trigger`. Permission rules cannot filter an MCP tool by its arguments, so that tool would have been denied whole, re-runs of CI included.
- **Decided (Thomas, the same day, on reading that cost):** no rule today. "je veux rester en mode autopilot et autonomie max", then, between a hook that blocks only `pypi-publish.yml` and nothing: "part la dessus ; pas besoin de blocage auj" (go with that, no block needed today).
- **Why it holds now:** the PyPI projects hold only `0.0.0` placeholders; a stray publish costs a version number, not users ("pas grave si on publie, on fera des patchs").
- **Still in force:** Claude never starts the publish workflow on its own (CLAUDE.md, the autopilot's standing rules); that is now a rule of conduct, not a technical block.
- **Revisit:** before the first release with real code, when a stray publish would reach users. The narrower option is ready: a PreToolUse hook that refuses only a dispatch of `pypi-publish.yml`.
- **Changed:** inbox #71. No settings file changes.

## 2026-10-29 — Spectio is a project of its own, connected to depictio later

- **Context.** The README and the site's home page said "part of the depictio platform", following the 2026-10-26 positioning ("part of the depictio and LabID platform").
- **Decided (Thomas, 2026-10-29):** "non c'est un projet en tant que tel ; juste on le connectera plus tard" (no, it is a project in its own right; we will just connect it later). This is the same line as the move to its own `spectio-org` organization.
- **Changed:** the README tagline and the home page's subtitle. The depictio integration itself ([depictio ecosystem reuse](../specs/depictio-ecosystem-reuse.md)) is unchanged.

## 2026-10-29 — The hand-drawn figures switch from Virgil to Excalifont

- **Context.** Thomas, 2026-10-29: "font utilisé pour diagram n'est pas bonne ; prends en une autre" (the diagram font is not right; pick another). Six candidates were rendered on the same figure (Excalifont, Kalam, Patrick Hand, Architects Daughter, Inter, Virgil).
- **Decided (Thomas, 2026-10-29):** Excalifont, Excalidraw's own successor to Virgil.
- **Changed:** `tools/diagrams/sketch.py` reads `SPECTIO_SKETCH_TTF` (default `docs/fonts/Excalifont.ttf`) in place of `SPECTIO_VIRGIL_TTF`, falls back to a plain sans instead of a novelty face, and stops before writing a PNG when the font file is missing. All 32 figures are re-rendered. `tools/diagrams/FONT-LICENSE.md` gives the source, its sha256 and the licence statements; [documentation-system §1 and §3](../specs/documentation-system.md) follow.
- **Not changed:** the font stays uncommitted, as inbox #1 decided for Virgil. Excalidraw states OFL-1.1 for Excalifont, but the file carries no licence record **[to be validated]**; committing it stays Thomas's call.

Step page: [FONT1](../progress/W4/FONT1.md).

## 2026-10-29 — The laptop command becomes `spectio open`, in the `spectio` package

- **Context.** The laptop tool that opens the SSH tunnel was a separate package, `spectio-open`, with no dependency beyond the Python standard library ([2026-10-28](#2026-10-28-001-head-in-tmux-on-the-login-node-ssh-config-and-spectio-open)). Its PyPI name was being claimed with the others (inbox #66), and its first upload had failed (`invalid-publisher`). Thomas, 2026-10-29: "pourquoi ne pas garder un seul package avec conditionnel spectio et spectio[runner] ou spectio[full] plutot que spectio et spectio-open ?" (why not keep a single package, with extras, rather than `spectio` and `spectio-open`?)
- **Decided (Thomas, 2026-10-29):** "oui go pour ceci". The command is `spectio open <host> [--node <login node>]`, part of the base `spectio` package; the user installs `spectio` on the laptop, without extras, with `uv tool install spectio` or `pipx`.
- **Cost:** the laptop installs the base package's environment (under 80 MB, [architecture §6](../specs/architecture-plugins-and-packaging.md#6-code-layout)) instead of a standard-library-only tool of a few kilobytes. In exchange: one name, one package, one install guide. The base package already has no server dependency (`spectio[server]` adds it), so no extra is needed for the laptop.
- **Unchanged:** what the command does and every security requirement on it ([dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), req. 8, SEC-131, SEC-132, SEC-139). The SSH config entry, with nothing to install, stays side by side.
- **The PyPI name `spectio-open`** is no longer claimed: nothing was published under it. Thomas deletes its pending publisher on pypi.org and the GitHub environment `pypi-spectio-open` ([Claim the package names](../developer/claim-package-names.md) §2). Inbox #66 now covers three names.
- **Changed:** [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (Access, the state file, trust boundaries, req. 8, Names and pins) and its table row; [architecture §6](../specs/architecture-plugins-and-packaging.md#6-code-layout) (the `spectio-open/` row removed, `spectio open` under `spectio/`); [MVP 0.0.1](../specs/mvp-0.0.1.md) §1; [P1](../plans/P1-walking-skeleton.md) Goal, Global Constraints, M5, Task 24 and Done when; board `LiteStates`; figures `mvp001_cluster`, `p1_skeleton` and `name-claim`; the claim guide; `.github/workflows/pypi-publish.yml` (two projects); `tools/release/pypi-placeholders/spectio-open/` removed; inbox #15 and #66.

Step page: [OPEN1](../progress/W4/OPEN1.md).

## 2026-10-29 — The Snakemake catalogue reads `docs/intro.md` from this repository

- **Context.** Thomas, 2026-10-29: the logger "il faut qu'il puisse etre référencé sur snakemake plugin catalog" (must be listed in the Snakemake plugin catalogue). The catalogue (snakemake-plugin-catalog at `d2c11a2`, `source/collect_plugins.py`):
  - lists every PyPI project named `snakemake-<type>-plugin-*` (`:188-189`) and rebuilds daily (`.github/workflows/deploy.yml`, `cron: "50 4 * * *"`); no registration is needed;
  - shows the PyPI description without its first two lines (`:205`);
  - installs the package and loads it through the logger registry (`:95-141`); a failure shows as an error on the page;
  - reads `docs/intro.md` and `docs/further.md` at the root of the `Repository` URL's `main` or `master` branch (`:636-665`), and warns when neither exists (`:279-286`).
- **Options:** (a) a root `docs/intro.md` in this repository, kept out of the MkDocs site; (b) a separate repository for the bridge, as most loggers have (snkmt, panoptes, prometheus, rich), which splits the bridge from the monorepo layout of [architecture §6](../specs/architecture-plugins-and-packaging.md) and changes the `Repository` URL only with a new release.
- **Decided (Claude, 2026-10-29, reversible):** (a). One file, no new repository; (b) stays open if the bridge ever moves out.
- **Changed:** `docs/intro.md`, `exclude_docs` in `mkdocs.yml`, [Claim the package names](../developer/claim-package-names.md) §3 and §4.
- **Published:** Thomas ran the publish workflow on 2026-10-29 (run 40902016093). `snakemake-logger-plugin-spectio` `0.0.0` is on PyPI with `Repository: https://github.com/spectio-org/spectio` (JSON API, checked 2026-10-29). The catalogue lists it at its next daily rebuild; its page carries this text once `docs/intro.md` reaches `main`.

## 2026-10-29 — CI runs on pushes to `main` only

- **Context.** `ci.yml` and `claude-config.yml` ran on every PR and on pushes to `main` and `autopilot/integration`. The promotion PR from `autopilot/integration` to `main` stays open, so each merge into integration ran both workflows twice on the same commit: once for the push, once for the PR update.
- **Decided (Thomas, 2026-10-29):** "oui ok" to Claude's recommendation: drop `autopilot/integration` from the `push` triggers of both workflows.
- **Changed:** both workflows, and the workflow table of [dev-env §11](../specs/dev-environment-and-testing.md#11-ci-workflows).
- **Cost:** a push used to run the synthetic scenarios whatever changed; a PR runs them only when their paths changed. Integration no longer gets that full run before `main`: it comes on the push to `main`, and nightly. Every PR into integration, and the promotion PR, still run all of `ci.yml` and `claude-config.yml`.

## 2026-10-29 — GO for the whole P1 plan, with five changes

- **Context.** The GO gate after P1 ([R10 §5](../reviews/R10-synthesis.md#5-go-no-go), [P1](../plans/P1-walking-skeleton.md)). Claude proposed starting with M1 to M5 only.
- **Decided (Thomas, 2026-10-29):** GO for the whole plan, M1 to M8 ("Non tout jusqu'à m8"), and:
  1. **The EMBL login nodes** forbid neither long-running processes nor SSH tunnels ("Pas d'interdiction processus long et tunnel ssh, on démarre simple et basic"), so R10's no-go trigger (its §4 Q1 and Q3) does not apply. [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), Prerequisites at EMBL.
  2. **Process: inbox #52, option (b)** ("52 option b, ne sur complique pas"): `review-code` for product code and security boundaries; tests and one review for tooling and test-only changes. `CLAUDE.md` (Coding behaviour) still asks `review-code` for every code change and is left for Thomas to edit; the stricter rule applies until he does. [autopilot §9](../playbooks/autopilot.md#9-code-review-in-the-loop) carries a dated note.
  3. **The launch form** asks for the engine with two buttons, pre-selected from the pipeline's files, and the user corrects a wrong guess ("tu peux guess quand même et le user corrige si nécessaire"); the pipeline is a path or a Git repository and revision *(assumed — pending Thomas: he did not name the Git source)*, with Git URLs over `https` or `ssh` only, as for imports ([api §5](../specs/api-and-data-model.md#imports-are-untrusted-input)). [P1](../plans/P1-walking-skeleton.md) Assumption 2, [ui-spec §4.6](../specs/ui-spec.md).
  4. **Local mode, Linux first** ("je veux également avoir le mode sans cluster avec spectio et les runs en local sur la même machine sans scheduler"; "Démarre avec linux"): `spectio init --local` becomes a user-facing mode, with no scheduler and no SSH tunnel. [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (Local mode), §15.1, [MVP 0.0.1](../specs/mvp-0.0.1.md) §1, P1 Assumption 23.
  5. **The UI look is depictio's Paper chrome**, not Classic ("je veux celle en mode paper pas en mode classic"), on Mantine 7, rewritten in Spectio for now ("pour l'instant réécris puis on travaillera peut être plus tard a bibliothèque partagée"). Paper (id `glass`) is depictio's default chrome at depictio `b49af8b` (2026-10-28): `depictio/viewer/src/chrome/variants/glass/glass.ts:11-22` and `depictio/viewer/src/chrome/variants/index.ts:32` (`DEFAULT_CHROME = glass`); that folder holds about 9,700 lines of CSS and TSX. [ui-spec §7](../specs/ui-spec.md), [architecture §6](../specs/architecture-plugins-and-packaging.md#6-code-layout), P1 Assumption 24. The 0.0.1 lite boards predate Paper and are restyled before the UI tasks.
- **Inbox #64** stays assumed with option (d): Thomas does not know which directory is node-local on the EMBL login nodes, so an agent checks it later on a real login node, together with whether BeeGFS locks are safe for SQLite **[to be validated]**.
- **Next.** P2, then P3: the execution of P1 with `subagent-driven-development`.

## 2026-10-29 — P2 is a short execution guide over P1, not new milestone plans

- **Context.** The P2 prompt in [`next-phase.md`](../playbooks/next-phase.md#p2-milestone-plans) asks for one plan file per milestone. [P1](../plans/P1-walking-skeleton.md) already plans M1 to M8 task by task.
- **Decided (Thomas, 2026-10-29, in the session that recorded the [GO](#2026-10-29-go-for-the-whole-p1-plan-with-five-changes); carried into the autopilot run's goal):** P2 must not rewrite P1. It stays short, references P1's tasks per milestone and adds only what is missing. Hence one file, [P2 · Execution guide](../plans/P2-execution.md). The prompt in `next-phase.md` is left as it is (a playbook edit for the next apply pass).

## 2026-10-29 — api §14 driven-run part written (inbox #36 a)

- **Context.** Inbox #36 was answered (a) on 2026-10-27: api §14 owns the ingest contract, and its driven-run part, the spool event format and its caps that dev-env §15.3 req. 6 links to, was to be written in a later pass. P1 Task 1 writes it, as the spec of the first product code.
- **Written:** [api §14](../specs/api-and-data-model.md#14-ingest-contract) and §14.1: the spool file naming, the three caps of P1 Assumption 12 *(assumed — pending Thomas, inbox #28)*, the envelope (`v`, `id`, `run`, `launch`, `producer`, `seq`, `time`, `type`, `data`, no other key), one allow-list per Nextflow hook and Snakemake event, taken from the spike T2 captures, and "dropped and counted, never executed". `script`, `env`, `homeDir`, `commandLine`, `configText`, `cmd` and `shellcmd` are never stored (P1 Assumption 3, *(assumed — pending Thomas, inbox #55)*: his 2026-10-29 dashboard answer questions it but is not confirmed).
- **Code:** `packages/spectio-sdk/src/spectio_sdk/events.py` (the uv workspace starts with it), and the converted fixtures `tests/fixtures/engine-events/*.spool.jsonl`, one per bridge capture of spike T2; the six Tower-protocol captures are not spool events and are not converted.
- **CI:** a `product` job in `ci.yml` (uv sync, ruff, mypy, import-linter, pytest), in `ci-ok`'s `needs`; [dev-env §11](../specs/dev-environment-and-testing.md#11-ci-workflows), `ci.yml` row.
- **Not written:** the network part of §14 (batch post, acknowledgement, version header, heartbeat, credential), which waits for inbox #11.
- **After review round 1 (same day):** `source_seq` is monotonic per (run, launch, producer), in api §8.2 and architecture §13.1 too; `snakemake.error` keeps its text with the quoted command hidden; envelope and data values are strict (64-bit integers, RFC 3339 time strings, no NaN, no NUL); `rule_msg` named among the fields never stored.

## 2026-10-30 — Paper shell placeholders, and review rounds past two for security (inbox #72, #73, #75)

- **Context.** Thomas answered inbox #72, #73 and #75 in the session on 2026-10-30.
- **Decided (Thomas, 2026-10-30):**
  - #72 (b): the 0.0.1 Paper shell shows search, notifications and the avatar as disabled placeholders. This reverses the assumed (a) that P2 shipped; follow-up FU-P3-02 adds them.
  - #73 (a) confirmed: `spectio init --local` refuses to run off Linux in 0.0.1.
  - #75 (a): `review-code` allows fix rounds past two while a security blocker or major is open. Applied in the `review-code` and `autopilot` skills and [autopilot §5](../playbooks/autopilot.md). The spec changes listed in #75 stay owed to the next `/apply-findings`.

## 2026-10-30 — Unattended mode: standing rule, quiet session, one workflow per P3 task

- **Context.** Thomas, in the session: he wants to depend only on Claude's recommendations, not to be asked during a night run, a quieter session with specs, docs and figures still written, one workflow per task, and the run kept going by Claude.
- **Decided (Thomas, 2026-10-30):** [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30). The recommendation of every inbox question is applied at once, except the reserved items of the triage policy (human gates, irreversible actions, money, legal effect, commitments of others). Each P3 task runs as the saved workflow `.claude/workflows/p3-task.js`. The session stays quiet. Self check-ins keep the run going.
- **Applied under it:** inbox #76 (a), and its process point: after approval, defects among the minors are fixed and re-reviewed once (`review-code` step 4).

## 2026-10-30 — Projector rules written into api §7, §7.2, §14.1 and synthesis §2ter (inbox #77, #78)

- **Context.** P3 Task 4 built the projector ([P1 Task 4](../plans/P1-walking-skeleton.md#task-4-projector-run-state-and-nextflow-mapping)). Its code decides points that the specs left open or named otherwise, and P1's Process says the owning spec changes in the same PR.
- **Applied (standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30); still assumed, pending Thomas):**
  - [inbox #77](../reviews/inbox.md#77-assumed-an-untagged-nextflow-task-is-keyed-by-its-task-name) (a): an untagged Nextflow task is keyed by process + task `name`; [synthesis §2ter](../specs/synthesis.md#2ter-advanced-scenarios-what-each-engine-exposes-code-read-on-23102026) and api §7 `tasks.name`.
  - [inbox #78](../reviews/inbox.md#78-assumed-the-projectors-rules-and-a-fifth-review-round) (a): the culprit of `runs.failure` is the launch's first `TERMINATE` failure in `seq` order, kept in `launches.culprit_attempt_id`; the `launches.head_state` values; `summary.tasks.total` falls back to the sum of `task_counts`; `RETRY` and `IGNORE` failures get no class until schedulers §3.5 is built; the drop reasons `spool_refused` and `projection_error` in [api §14.1](../specs/api-and-data-model.md#141-driven-runs-001).
- **Evidence added to api §7.2:** the 25.10.9 toolerr capture of spike T2's plugin carries `trace.status` `ABORTED` once (CR-P3T04-07 (r1)); whether `nf-spectio` sends it stays **[to be validated]**.
- **Owed to the next `/apply-findings`:** P1 Task 4's Interfaces line (`tasks_total`, `counts`), and the wording of `review-code` step 4 for a regression after approval.

## 2026-10-30 — Snakemake mapping written into api §7, §7.1, §7.2 and §14.1 (inbox #79, #81)

- **Context.** P3 Task 5 built the Snakemake mapping of the projector ([P1 Task 5](../plans/P1-walking-skeleton.md#task-5-snakemake-mapping)). api §7.2 had marked it **[to be validated]**, P1 Assumption 16 stated it differently, and P1's Process says the owning spec changes in the same PR.
- **Applied (standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30); still assumed, pending Thomas):**
  - [inbox #81](../reviews/inbox.md#81-assumed-the-snakemake-mapping-and-four-review-rounds) (a): [api §7.2](../specs/api-and-data-model.md#72-task-and-attempt-states) gets the Snakemake mapping (`job_info` opens a `running` attempt, `job_started` is logged only), with Snakemake 9.27.1 and snakemake-interface-executor-plugins 9.4.0 cited; [§7.1](../specs/api-and-data-model.md#71-run-and-gate-state-machines) the end of a Snakemake launch on its head's exit code, which wins over `head_lost` or `engine_fault`; [api §7](../specs/api-and-data-model.md#7-database-schema) the Snakemake `runs.failure` and culprit, and the `snakemake_jobs` table; [§14.1](../specs/api-and-data-model.md#141-driven-runs-001) the `job_info.reason` cut and `slurm_extra`, never stored, cited at snakemake-executor-plugin-slurm `v2.8.0`. P1 Assumptions 15 and 16 get dated notes that point there.
  - [inbox #79](../reviews/inbox.md#79-assumed-run-start-and-end-times-come-from-the-engine-not-from-the-ingest-clock) (a), applied in code: `runs.started_at` and `ended_at` take the producer's time, launch 1's start only; api §7 says so, with its limits.
- **Open:** the rest of SEC-P3T1-08 (error texts other than `Command '…'`), follow-up FU-P3-05; see [P3-M1](../progress/W5/P3-M1.md#findings-and-open-questions).

## 2026-10-30 — nf-spectio's writer and failure rules written into api §7, §14.1 and architecture §13.3, §13.4 (inbox #82)

- **Context.** P3 Task 6 built `nf-spectio`, the Nextflow bridge that writes the spool ([P1 Task 6](../plans/P1-walking-skeleton.md#task-6-nf-spectio-writes-the-spool)). Its code decides how the writer fails and what `onFlowComplete` sends, which no spec fixed, and its version range departs from architecture §13.4. P1's Process says the owning spec changes in the same PR.
- **Applied (standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30); still assumed, pending Thomas):**
  - [inbox #82](../reviews/inbox.md#82-assumed-what-nf-spectio-sends-how-it-fails-and-its-nextflow-range) (a) rule 1: `onFlowComplete.errorMessage` is sent null when a task failed, since Nextflow then fills it with that task's stderr; Nextflow's own error text is kept, cut at 4096 characters. In [api §14.1](../specs/api-and-data-model.md#141-driven-runs-001), cited at Nextflow `v26.10.4`, and in [api §7](../specs/api-and-data-model.md#7-database-schema) `runs.failure` (a `tool_error` has an empty `message`). This closes SEC-P3T1-09 and FU-P3-08 for task output.
  - Rule 2: a failed write is truncated and does not rotate; the writer's file rules in a new "The Nextflow writer" paragraph of api §14.1.
  - Rule 3: the bounded queue, `bridge.err`, and a shutdown hook that always lets the head exit, in a dated note of [architecture §13.3](../specs/architecture-plugins-and-packaging.md#133-failure-semantics-and-heartbeat).
  - Rule 4: `Plugin-Requires: >=25.04.0` with no upper bound, in a dated note of [architecture §13.4](../specs/architecture-plugins-and-packaging.md#134-supported-engine-versions); the 25.04.8 CI leg is follow-up FU-P3-11.
- **Also:** `exitStatus` and `trace.exit` of 2147483647 ("no exit status yet") are never sent (FU-P3-07, api §14.1); [dev-env §11](../specs/dev-environment-and-testing.md#11-ci-workflows) says `pipelines-synthetic.yml` runs the bridge's engine tests.
- **Open:** see [P3-M1](../progress/W5/P3-M1.md#findings-and-open-questions): FU-P3-09 to FU-P3-11, and the writer's confinement for P1 Task 25.

## 2026-10-30 — spectio init and doctor written into architecture §7.3 and dev-env §15.3 (inbox #83)

- **Context.** P3 Task 8 built `spectio init` and `spectio doctor` ([P1 Task 8](../plans/P1-walking-skeleton.md#task-8-spectio-init-and-spectio-doctor)). Its code decides where `spectio.toml` lives, which architecture §7.3 states otherwise, and how `init` treats the data directory and the default database directory, which no spec fixed. P1's Process says the owning spec changes in the same PR.
- **Applied (standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30); still assumed, pending Thomas):**
  - [inbox #83](../reviews/inbox.md#83-assumed-where-spectiotoml-lives-the-first-principal-and-the-0700-rule-of-spectio-init) (a) rule 1: `spectio.toml` is `$SPECTIO_CONFIG`, else `~/.spectio/spectio.toml`, in a dated note of [architecture §7.3](../specs/architecture-plugins-and-packaging.md#73-python-bundle), with the 0.0.1 settings and `extra_args` per engine; a second note there lists what the 0.0.1 `spectio doctor` checks.
  - Rule 2: the first principal is the Unix user, its own creator, until follow-up FU-P3-03 adds the `system` principal.
  - Rules 3 and 4: the default database directory is never recorded, and the data directory (and a separate config directory) must be a real 0700 directory of the user, in two dated notes of [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), Where data lives.
- **Open:** see [P3-M2](../progress/W5/P3-M2.md#findings-and-open-questions): FU-P3-12 and FU-P3-13, the config file's owner and mode for P1 Task 15, and the state file for P1 Task 11.

## 2026-10-30 — The nf-spectio copy must be private, written into architecture §13.8 (P3 Task 9, inbox #84)

- **Context.** P3 Task 9 built the head script, the local launcher and the runner loop ([P1 Task 9](../plans/P1-walking-skeleton.md#task-9-head-script-local-launcher-and-the-runner-loop)). Architecture §13.8 says an existing nf-spectio directory of the same version "is kept". Every Nextflow head loads that copy, so its review refused a copy that someone else can write (SEC-P3T09-06 (r4), CR-P3T09-R5-01), and pointed the engine at the copy the runner unpacked (SEC-P3T09-03 (r3)). P1's Process says the owning spec changes in the same PR.
- **Applied (assumed — standing rule, [inbox #84](../reviews/inbox.md#84-assumed-the-private-nf-spectio-copy-and-the-snakemake-concurrency-of-p3-task-9) rule 1; [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** a dated note under The plugin copy in [architecture §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal). An existing copy is kept only when it is a real directory of the user that group and others cannot write; otherwise `spectio init` warns, the launch fails with `launch_error`, and `spectio doctor` fails. A new copy is made private and renamed into place, in a plugins directory created 0700 when new. A relative plugins directory is refused. The head exports `NXF_PLUGINS_DIR` after the login profile. No section number changed.
- **Not written into a spec:** the local native ID `<pid>.<start>`, the `PYTHONPATH` order, and Snakemake's `--default-resources` and concurrency arguments. No spec states otherwise; they are inbox #84 rules 2 to 5, listed for the next `/apply-findings` pass in [P3-M2](../progress/W5/P3-M2.md#findings-and-open-questions), Task 9's open point 3.
- **Open:** see [P3-M2](../progress/W5/P3-M2.md#findings-and-open-questions): the digest check of the copy for P1 Task 21 (SEC-P3T09-R5-02), and the three places of Task 9's open point 4 where a spec says what the code does not do.

## 2026-10-30 — spectio serve in the local-only order, written into dev-env §15.3 and schedulers §3.1.1 (P3 Task 11, inbox #85)

- **Context.** P3 Task 11 built `spectio serve`, its start and the index rebuild ([P1 Task 11](../plans/P1-walking-skeleton.md#task-11-spectio-serve-bind-153-req-1-and-boot)). It came before Tasks 10 (tmux) and 12 (token link), in the order of inbox #80 (a). Its code decides the state file's replacement rule, the rebuild without a completion mark, what the start text and the app show before Task 12, and leaves `systemd-run` out. Dev-env §15.3 and schedulers §3.1.1 state some of this otherwise. P1's Process says the owning spec changes in the same PR.
- **Applied (assumed — standing rule, [inbox #85](../reviews/inbox.md#85-assumed-spectio-serve-in-the-local-only-order-and-what-p3-task-11-leaves-to-tasks-10-and-12) (a); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** four dated notes. No section number changed.
  - [Dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), One login node per server (rule 8): the state file's fields, its replacement on the same node, and its removal at a clean stop.
  - Dev-env §15.3, Where data lives (rules 5 and 6): no completion mark, the per-boot caps, the rebuilt states.
  - Dev-env §15.3, req. 1 (rule 3): no `--host`, `[server] host` only to be refused, and the placeholder app until Task 12.
  - [Schedulers §3.1.1](../specs/schedulers-and-monitoring.md#311-local-launcher-detach-adopt-exit), Detach (rule 7): no `systemd-run --user --scope` in 0.0.1.
- **Not written into a spec:** rules 1 and 2 (no runner loop on a SLURM environment, no `--detach`) are build order, closed by P1 Task 10. P1 Task 11's interface changes are listed for the next `/apply-findings` pass on [P3-M3](../progress/W5/P3-M3.md#differences-from-the-plans-interface-task-11).
- **Open:** see [P3-M3](../progress/W5/P3-M3.md#findings-and-open-questions). The spec's `launch_error` for a run that never had a head is kept; the code follows at follow-up FU-P3-15. The state-file limits go to P1 Task 15, and the session and Host checks to Tasks 12 and 14.

## 2026-10-30 — The 0.0.1 launch API, written into api §5 and dev-env §15.3 (P3 Task 17, inbox #86)

- **Context.** P3 Task 17 built `GET /workflows:inspect` and `POST /runs` ([P1 Task 17](../plans/P1-walking-skeleton.md#task-17-launch-api)) before sign-in (Tasks 12 to 16), in the order of inbox #80 (a). Its review found that the first data routes cannot wait for Tasks 14 and 16: with no Host allow-list and no Origin check, any web page could launch a pipeline through DNS rebinding (CR-P3T17-01, SEC-P3T17-01). P1's Process says the owning spec changes in the same PR.
- **Applied (assumed — standing rule, [inbox #86](../reviews/inbox.md#86-assumed-the-001-launch-api-served-in-local-mode-only-before-sign-in) (a) for rules 2 to 10; [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** three dated notes. No section number changed.
  - [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), note 2026-10-30: the two endpoints, their 0.0.1 shapes and errors, that a symlinked pipeline file counts as absent, and where the API is not served.
  - [Dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 4: enforced from Task 17, `400`.
  - Dev-env §15.3 req. 7: enforced from Task 17, `403` and `415`, with a cross-site stand-in for the session cookie that fails open for a `GET`.
- **Reserved, not assumed:** whether a local-mode API with no session may be served at all before Tasks 12 to 16 (inbox #86, security posture). Rule 1 stays as built until Thomas decides.
- **Open:** see [P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions): follow-ups FU-P3-17 (API input hardening), FU-P3-18 (Git fetch hardening) and FU-P3-19 (API test hygiene). P1 Task 17's interface changes are listed for the next `/apply-findings` pass.

## 2026-10-30 — The 0.0.1 read API, logs, cancel and stream, written into api §4.1, §5 and §8.3 (P3 Task 18, inbox #87)

- **Context.** P3 Task 18 built the read routes, the log tail, `:cancel` and `GET /events/stream` ([P1 Task 18](../plans/P1-walking-skeleton.md#task-18-read-api-logs-and-cancel)) before sign-in, in the order of inbox #80 (a), behind the gate of #86. Its review fixed a stream cap that concurrent opens could pass, a Cancel logged with no actor, and refusals that were not problem documents (CR-P3T18-02, SEC-P3T18-01, SEC-P3T18-04, round 1). P1's Process says the owning spec changes in the same PR.
- **Applied (assumed — standing rule, [inbox #87](../reviews/inbox.md#87-assumed-the-001-read-api-logs-cancel-and-stream-in-the-local-only-order) (a); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** three dated notes. No section number changed.
  - [api §4.1](../specs/api-and-data-model.md#41-wire-conventions): the slugs `length-required` (411) and `request-too-large` (413), and the framework's refusals: `422` on `body`, `404 not-found`, `about:blank` for a status with no slug (#87 rules 10 and 12).
  - [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), note of Task 18: the run's 0.0.1 shape, lists and cursors, `/version`, the log tail and its confinement, `:cancel` and its actor (#87 rules 3, 4, 6, 8, 9, 11, 13).
  - [api §8.3](../specs/api-and-data-model.md#83-live-streams-sse): the in-process stream, its frames, slow clients and the cap of 32 open connections (#87 rule 7).
- **Not yet applied:** api §7 (`workflow_versions.version`, `run_stages` without `gate_id`, `tasks.stage_id`) and P1 Task 18's interface, at the next `/apply-findings`.
- **Open:** see [P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions): follow-ups FU-P3-19 (the flaky-test question), FU-P3-20 (stream and refusal hardening) and FU-P3-21 (a typed OpenAPI document and the task cursor, before Task 19).

## 2026-10-30 — The 0.0.1 screens and launch form, written into dev-env §15.3 and ui-spec §4.6 (P3 Task 19, inbox #88)

- **Context.** P3 Task 19 built the screens under `web/` and the launch form ([P1 Task 19](../plans/P1-walking-skeleton.md#task-19-ui-shell-and-launch-form)) before sign-in, in the order of inbox #80 (a). The plan serves `web/dist` "behind the session", which does not exist yet. P1's Process says the owning spec changes in the same PR.
- **Applied (assumed — standing rule, [inbox #88](../reviews/inbox.md#88-assumed-the-001-screens-and-launch-form-in-the-local-only-order) (a); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** one new requirement and one dated note. No section number changed.
  - [Dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 17 (new): the screens are served only where the API is mounted, four routes and `/assets/<name>` only, with a CSP and `nosniff` (#88 rules 1 to 3).
  - [ui-spec §4.6](../specs/ui-spec.md#46-launch-and-relaunch), note 2026-10-30: the 0.0.1 form as built: one Launch button that stays focusable with its reason, Revision only for a repository, an edit forgets the loaded pipeline and the engine (#88 rule 6).
- **Reserved, not assumed:** whether a session-less API, and now the screens, may be served at all before Tasks 12 to 16 (inbox #86).
- **Not yet applied:** P1 Task 19's interface (the stack versions, the extra files, the UI tests), at the next `/apply-findings`.
- **Open:** see [P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions): follow-up FU-P3-22 (screen-serving hardening); FU-P3-21 moves to P1 Task 20 (#88 rule 4).

## 2026-10-30 — The 0.0.1 Paper shell, written into ui-spec §7; screen headers into dev-env §15.3 (P3 G4, inbox #89)

- **Context.** P3 G4 ([P2 §10.5](../plans/P2-execution.md#105-g4-the-paper-shell-in-web)) replaced Task 19's thin shell with the Paper shell in `web/src/shell/`, after the G1 boards. It also fixed SEC-P3T19-03, which follow-up FU-P3-22 had due before P1 Task 20.
- **Applied (assumed — standing rule, [inbox #89](../reviews/inbox.md#89-assumed-the-paper-shell-in-web-g4) (a); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** one dated note and one requirement extended. No section number changed.
    - [ui-spec §7](../specs/ui-spec.md#7-consistency-with-depictio-reuse-plan), note 2026-10-30: the 0.0.1 shell as built: tokens, scheme, layout by breakpoint, breadcrumbs from the path, where the server status shows, fonts not shipped (#89 rules 1 to 5 and 7).
    - [Dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 17: every screen answer also carries `Referrer-Policy: no-referrer` and `Cross-Origin-Opener-Policy: same-origin` (SEC-P3T19-03); the item leaves the req. 17 "Open" line.
- **Not yet applied:** UX-G1-09 (ui-spec §2 and §4.11 still put the phone colour mode in More), at the next `/apply-findings`.
- **Open:** see [P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions).

## 2026-10-31 — The 0.0.1 runs screens, written into ui-spec §4.2 to §4.4, api §5 and dev-env §6.1, §11 and §15.3 (P3 Task 20, inbox #90)

- **Context.** P3 Task 20 built Home, the runs list, the run detail with Cancel, and the Playwright smoke ([P1 Task 20](../plans/P1-walking-skeleton.md#task-20-runs-list-run-detail-cancel-and-the-playwright-smoke)) before sign-in and before the Snakemake logger plugin, in the order of inbox #80 (a). Its smoke names a token link, a session cookie and a Snakemake cancel, none of which exist yet. P1's Process says the owning spec changes in the same PR.
- **Applied (assumed — standing rule, [inbox #90](../reviews/inbox.md#90-assumed-the-001-runs-screens-cancel-and-the-playwright-smoke-in-the-local-only-order) (a); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** three dated notes, one dated bullet, and three dev-env sections extended. No section number changed.
    - [ui-spec §4.2](../specs/ui-spec.md#42-overview), [§4.3](../specs/ui-spec.md#43-runs-table-and-rows) and [§4.4](../specs/ui-spec.md#44-run-detail), notes 2026-10-31: Home, the list and the run detail as built; one stream per tab; the live status in each page's subtitle; the crumb from the API; not-found in the shell (#90 rules 5 to 7).
    - [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), the note of Task 18: typed responses, `info.version` `0.0.1`, the one-ID task cursor (#90 rule 8).
    - [Dev-env §6.1](../specs/dev-environment-and-testing.md#61-end-to-end-tests-testse2e): the 0.0.1 smoke and `serve-local.sh`; [§11](../specs/dev-environment-and-testing.md#11-ci-workflows): the `web` job of Task 19 and the `e2e-local` job, outside `ci-ok`; the unchecked Nextflow download under "Not pinned" (#90 rules 1 to 4).
    - [Dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 17: the screens answer `HEAD`; the "not built" text says `--ignore-scripts`; the "Open" line keeps SEC-P3T19-01 only (#90 rule 9).
- **Reserved, not assumed:** whether a session-less API and screens may be served at all before Tasks 12 to 16 (inbox #86).
- **Not yet applied:** P1 Task 20's interface and P1 Assumption 7 (one stream per browser; the code opens one per tab), at the next `/apply-findings`.
- **Open:** see [P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions): follow-up FU-P3-24 (runs screens and `serve-local.sh`), SEC-P3T20-02 (r1) added to FU-P3-20.

## 2026-10-31 — UI parity A: the shell, Home, the runs list and the run detail, written into ui-spec §4.2 to §4.4 and §7 (P3 parity A, inbox #91)

- **Context.** Thomas looked at the screenshots of the 0.0.1 screens and said that many defined things were missing, such as collapsible sections with light icons and the engine logos (2026-10-31, `.autopilot/journal.md`). The `ux-reviewer` audit [`ui-parity-0.0.1.md`](../reviews/ui-parity-0.0.1.md) found 34 gaps. Step P3-parA fixed UX-PAR-01 to 07, 11 to 27 and 29 within what the 0.0.1 API serves. The audit left the phone and Launch findings (UX-PAR-08 to 10, 30 to 34) to step B, and UX-PAR-28 to P1 Tasks 30 and 32.
- **Applied (assumed — standing rule, [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30); the marks: [inbox #91](../reviews/inbox.md#91-assumed-which-mark-a-pipeline-shows-no-nf-core-mark-yet-and-where-the-logos-come-from) (a)):** four dated notes. No section number changed.
    - [ui-spec §7](../specs/ui-spec.md#7-consistency-with-depictio-reuse-plan), note 2026-10-31: run-state tokens and tones, the active item on child pages, the active-run badge, the page-head tile and `FoldSection`.
    - [ui-spec §4.2](../specs/ui-spec.md#42-overview), note 2026-10-31: Home's subtitle, linked count cards, rows with a mark and a context that is never blank, and "Where your runs go".
    - [ui-spec §4.3](../specs/ui-spec.md#43-runs-table-and-rows), note 2026-10-31: the engine's mark only, with no nf-core mark until the server sets a pipeline's origin (#91 rule 1); the `state` and `q` filters in the URL; the head, toolbar, footer and Tasks cell.
    - [ui-spec §4.4](../specs/ui-spec.md#44-run-detail), note 2026-10-31: the engine's words, one header with facts and task chips on every tab, Why it failed, stages with bars, the Summary aside, the Tasks and Logs tabs, and the executor's own Cancel sentence. The "toggled sections" leave the Task 20 note's "Not built" line.
- **Not decided here:** the nf-core mark and the logos' upstream source and terms (inbox #91, question for Thomas; the provenance is **[to be validated]**).
- **Not yet applied:** the audit's board updates (LiteCancelDialog's confirm label, the LiteLaunch note), at the next `/apply-findings`.
- **Open:** see [P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions), follow-up FU-P3-25.

## 2026-10-31 — UI parity B: the phone, the Launch form and the Head word, written into ui-spec §4.3, §4.4, §4.6 and §4.11 (P3 parity B)

- **Context.** Step B of the parity work Thomas asked for on 2026-10-31 (see the UI parity A entry above). It takes the phone and Launch findings of the [audit](../reviews/ui-parity-0.0.1.md), UX-PAR-08 to 10 and 30 to 34, and the UI items of follow-up FU-P3-25. The UI parity A retake had also shown "Head: Alive" on runs that had ended: the runner reports a head's end only after its 60 s end grace, while the spool may still hold events. A runner change that reported it at once (`2f6809b5`) made the server stop reading an ended run's spool inside the grace, and was reverted (`7993752a`, CR-P3PARB-01 r3).
- **Applied (assumed — standing rule, [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** four dated notes. No section number changed.
    - [ui-spec §4.11](../specs/ui-spec.md#411-phone-and-tablet): the phone's title row with the `h1` and Back to Runs, 44 px targets, cards instead of tables, and the pinned Launch bar's summary or reason.
    - [ui-spec §4.6](../specs/ui-spec.md#46-launch-and-relaunch): schema groups that fold with an icon and a status, Snakemake maps as dotted sections (Snakemake only; a map with one value set is sent whole), schema keys treated as data, the params preview built by the request's own function, the Loaded card and "Where it runs", one executor label.
    - [ui-spec §4.4](../specs/ui-spec.md#44-run-detail): Head **Ending** for a terminal run whose head's end is not reported yet; the runner's end grace stays whole. The phone's run header.
    - [ui-spec §4.3](../specs/ui-spec.md#43-runs-table-and-rows): one card per run on the phone.
- **Not decided here:** whether Snakemake merges a `--configfile` map key by key, and whether Nextflow's `-params-file` merges a partial map (**[to be validated]**; the form relies on neither). Where Launch sits: the 2026-10-30 note keeps it at the foot of the aside, LiteLaunch puts it in the page head; reconciled at the next `/apply-findings`.
- **Open:** see [P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions), follow-up FU-P3-26 and what is left of FU-P3-25.

## 2026-10-31 — UI parity C: parameters one per line, the logos, the run's Copy menu and logs, written into ui-spec §4.3, §4.4 and §4.6 (P3 parity C, inbox #91)

- **Context.** After UI parity B, Thomas asked for fixes before the next step (2026-10-31): "disposition des params (pk une grille au lieu de 1 par ligne ?) ; pas de light icons pour les sections dans launch ; run detail UI? je veux les logos, important ; ouverture et consultation des logs ?". "je veux les logos, important" answers [inbox #91](../reviews/inbox.md#91-assumed-which-mark-a-pipeline-shows-no-nf-core-mark-yet-and-where-the-logos-come-from) with (b).
- **Decided (Thomas, #91 (b)):** a pipeline whose served name starts with `nf-core/` shows the nf-core mark, any other its engine's; the engine's own places keep the engine's mark. Written into the [ui-spec §4.3 note "UI parity C"](../specs/ui-spec.md#43-runs-table-and-rows), which says the name is a claim and the mark gates no permission (SEC-P3PARC-02).
- **Applied (assumed — standing rule, [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** two more dated notes. No section number changed.
    - [ui-spec §4.6](../specs/ui-spec.md#46-launch-and-relaunch): one parameter per full-width row (name and meta, input, help), booleans included; an icon tile on every Launch section; the preview on the dark card; Launch in the page head and under the aside on a desktop, which replaces the one-button rule of the 2026-10-30 note (UX-227).
    - [ui-spec §4.4](../specs/ui-spec.md#44-run-detail): the Copy menu (Config, Run directory, Run ID; "Config" where LiteRunActions says "Parameters", CR-P3PARC-03 r2); the tab and log source in the URL; the Logs tab's File row, a viewer that does not wrap and opens at its end, two more tints, Open raw, and the link to Tasks.
- **Not decided here:** the upstream source and terms of the three logos (**[to be validated]**, #91, before a release ships them). The headers of the raw log page (SEC-P3PARC-01), due before the screens are served beyond local mode.
- **Open:** see [P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions), follow-up FU-P3-27.

## 2026-10-31 — UI parity D: run detail sheets, searchable logs, test pipelines in Launch, written into ui-spec §4.4 and §4.6 and dev-env §10.1 (P3 parity D)

- **Context.** After clicking through the public demo preview of PR #111, Thomas wrote (2026-10-31): "plein de probl, steps & stages pas clickable, pas de détails ; plein de parties et d'éléments pas encore clickable ; params quasi vides pour les wf ; pas de wf par défaut de test dans launch pour tester ; logs pas searchable ; pas de logs et info/outputs/err/out par process et task". The triage split it: what the 0.0.1 API already serves goes to a UI step, P3-parD; each task's files, exit code and resources need the API and go to P1 Tasks 27, 28, 29 and 32 (`.autopilot/journal.md`, "Thomas's demo feedback, order set").
- **Decided (Thomas, "go", 2026-10-31):** the order P3-parD first, UI only with no API change, then P1 Tasks 27 → 28 → 29 → 32, then Task 7.
- **Applied (assumed — standing rule, [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** four dated notes. No section number changed.
    - [ui-spec §4.2](../specs/ui-spec.md#42-overview): Home's "Your pipelines" rows link to `/launch?location=`; this replaces the UI parity A bullet that kept them as text (added after doc review).
    - [ui-spec §4.4](../specs/ui-spec.md#44-run-detail): stage, process and task details in one modal side sheet, with Open in Tasks and `?tab=tasks&process=`; a task detail that says what 0.0.1 does not serve yet; the task chips as Tasks filters; "First to fail"; Copy on the pipeline directory; search and a level filter in the Logs tab's viewer, not in the Summary's tails (CR-P3PARD-03).
    - [ui-spec §4.6](../specs/ui-spec.md#46-launch-and-relaunch): "Try a test pipeline" from the server's recent runs, nothing invented; `/launch?location=` and Home's links to it.
    - [dev-env §10.1](../specs/dev-environment-and-testing.md#101-synthetic-scenario-pipelines-testspipelinessynthetic): the synthetic twins ship parameter schemas with four groups.
- **Not decided here:** a server-side list of example pipelines (an API change). Whether a link may load a pipeline at once (SEC-P3PARD-01): the recommendation, fill only and load at once only a location of the user's recent runs, is follow-up FU-P3-28.
- **Open:** see [P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions), follow-up FU-P3-28.

## 2026-10-31 — The 0.0.1 stages as built, written into checking-scenarios §12.7, ui-spec §5.1.1 and api §5 and §7 (P3 Task 27, inbox #93)

- **Context.** P3 Task 27 built stages, declared or detected, above the processes or rules list ([P1 Task 27](../plans/P1-walking-skeleton.md#task-27-stages-declared-or-detected-above-the-processes-or-rules-list)), the first task of Thomas's order after his demo feedback (entry "UI parity D" above). The code had to choose what the specs leave open: the overlay key on Nextflow without a manifest from `nf-spectio`, the directory a Git run is read from, the Snakemake order, two API fields and a table, and the case of two matching overlays. P1's Process says the owning spec changes in the same PR.
- **Applied (assumed — standing rule, [inbox #93](../reviews/inbox.md#93-assumed-the-001-stages-as-built-p3-task-27); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** three dated notes, one dated bullet and one new table row. No section number changed.
    - [Checking-scenarios §12.7](../specs/checking-scenarios.md#127-overlays), note 2026-10-31: the overlay key on both engines, the pipeline directory read at the freeze, what is read and refused, two matching overlays, overlap, and "a source that fails gives no stages, never a failed ingest" (#93 rules 1 to 3 and 7).
    - [Ui-spec §5.1.1](../specs/ui-spec.md#511-detected-stages), note 2026-10-31: include order for Snakemake, the head's listing, what the server reads, the order of the processes or rules list, stage state details, and the golden change (#93 rules 4 and 5).
    - [Api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), the note of Task 18: `summary.stage_mode`, `stages_note`, `/stages` and `/processes` as built; [§7](../specs/api-and-data-model.md#7-database-schema): the `run_stages` row gains the 0.0.1 freeze and its event, and a `run_processes` row is added (#93 rule 6).
- **Recommended, not applied:** when two overlays match, apply the workflow's own `spectio.yml` (#93 option (b)), at the next change of `stages/freeze.py`, follow-up FU-P3-30.
- **Not yet applied:** P1 Task 27's interface (the test file's path, `detect_snakemake`'s `defined` type, `StageSources`), at the next `/apply-findings`.
- **Open:** see [P3-M7](../progress/W5/P3-M7.md#findings-and-open-questions): follow-up FU-P3-30, and the writer-thread isolation for P1 Task 28.

## 2026-10-31 — Each job's files as built, written into architecture §13.7, api §5, §7 and §14.1 and dev-env §15.3 req. 13 (P3 Task 28, inbox #94)

- **Context.** P3 Task 28 built each job's files and the work directory ([P1 Task 28](../plans/P1-walking-skeleton.md#task-28-each-jobs-files-and-the-work-directory)), the first task of milestone M8 and a security boundary (req. 13). Its brief also took SEC-P3T27-03: the stage freeze read its sources on the writer thread. The code had to choose what the specs leave open: which attempt `n` names, how a `Range` counts hidden text, the file pools and their timeouts, how paths from events are checked, a spool type for Snakemake's SLURM job, and that a job file is never read through a link. P1's Process says the owning spec changes in the same PR.
- **Applied (assumed — standing rule, [inbox #94](../reviews/inbox.md#94-assumed-each-jobs-files-as-built-p3-task-28); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** dated notes and table rows; no section number changed.
    - [Architecture §13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine), note 2026-10-31: `NXF_LOG_FILE` under `.spectio/`, `unset NXF_DEBUG`, `--slurm-keep-successful-logs` on SLURM, `workdir` and `native_id` on every task event, `enableMetrics()` true.
    - [Api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), note 2026-10-31: the listing's extra fields, attempt `n`, `Range`, the problems; [§7](../specs/api-and-data-model.md#7-database-schema), note 2026-10-31: `attempts.work_dir`, `native_id` and `logs`; [§14.1](../specs/api-and-data-model.md#141-driven-runs-001): `job_error.aux.external_jobid`, `snakemake.slurm_submitted`, the drop counters `path_outside_run` and `bad_native_id` (#94 rules 1, 2, 4 to 6).
    - [Dev-env §15.3 req. 13](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), note 2026-10-31: the two file pools and their timeouts, the 10 s writer bound, the file system error mapping, the name limits, the nesting limit, the owner check on every folder, no link for a job file, the path checks (#94 rules 3, 4 and 7).
- **Recommended, not applied:** hide the values of `NAME=value` items in scheduler directive lines of `.command.run` (#94 rule 8, option (b)), with the other redaction gaps of follow-up FU-P3-31.
- **Not yet applied:** P1 Task 28's interface (`Root` in place of descriptors, the extra functions, `AttemptFiles`, the file pool), at the next `/apply-findings`.
- **Open:** see [P3-M8](../progress/W5/P3-M8.md#findings-and-open-questions): follow-up FU-P3-31, the logger plugin's side (P1 Task 7) and the check on `slurm-mini` (P1 Task 22).

## 2026-11-01 — The failure summary and resources as built, written into architecture §13.7, api §5, §7 and §14.1 and dev-env §15.3 req. 15 (P3 Task 29, inbox #95)

- **Context.** P3 Task 29 built the failure summary and the resources per job ([P1 Task 29](../plans/P1-walking-skeleton.md#task-29-failure-summary-and-resources-per-job)), the second task of milestone M8. It calls `sacct`, which loads a database other users share (req. 15). The code had to choose what the specs leave open: where the Snakemake message and the `sacct` answers are kept, when a benchmark file is read, two new fields, the order of failures, units, and, after review, which `sacct` rows belong to the run's own job.
- **Applied (assumed — standing rule, [inbox #95](../reviews/inbox.md#95-assumed-the-failure-summary-and-resources-as-built-p3-task-29); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** dated notes and table rows; no section number changed.
    - [Architecture §13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine), note 2026-11-01: the Snakemake state and reason from `job_error`'s `msg`, requested values from `job_info`, benchmark files read at view time (#95 rules 1, 2, 6).
    - [Api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), note 2026-11-01: `failures`, `scheduler.accounting`, `log_tail`, `attempt_n`, `resources.source` (#95 rules 4, 5, 7); [§7](../specs/api-and-data-model.md#7-database-schema): `attempts.scheduler`, migration `0007`, the cache outside the database; [§14.1](../specs/api-and-data-model.md#141-driven-runs-001): `job_error.msg`, never stored.
    - [Dev-env §15.3 req. 15](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), two notes of 2026-11-01: the safe call, the thread, the cache file, only ended rows kept and 3 calls at most (#95 rule 3); the job's own row, `--user` and the `WorkDir` match (#95 rule 8).
- **Recommended, not applied:** for #95 rule 8, also accept the expected directory's `realpath` (option (b)) if `slurm-mini` shows a symlinked runs root never matches.
- **Not yet applied:** P1 Task 29's interface and its 8-field `sacct` format, at the next `/apply-findings` ([P3-M8](../progress/W5/P3-M8.md#differences-from-the-plans-interface-task-29)).
- **Open:** see [P3-M8](../progress/W5/P3-M8.md#findings-and-open-questions): follow-up FU-P3-32, the logger plugin's side (P1 Task 7) and the check on `slurm-mini` (P1 Task 22).

## 2026-11-01 — The run tools screens as built, part one, written into ui-spec §4.4 and §4.6 and api §5 (P3 Task 32, inbox #96)

- **Context.** P3 Task 32 built the screens of milestone M8 whose API exists ([P1 Task 32](../plans/P1-walking-skeleton.md#task-32-the-screens-job-files-failure-summary-results-resume-copy-and-resources), on the routes of P1 Tasks 28 and 29): each job's files in the task sheet, one failure card per failed job, and the resources per job. It also built Thomas's two Launch items of `todo.md` (2026-10-31, "avec 32"): each value checked against its schema before Launch, and "required" or "optional" on each row. The code had to choose where the drawer lives, two labels, number inputs, and one new API field.
- **Applied (assumed — standing rule, [inbox #96](../reviews/inbox.md#96-assumed-the-run-tools-screens-as-built-and-what-waits-for-tasks-30-and-31-p3-task-32); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** dated notes; no section number changed.
    - [Ui-spec §4.4](../specs/ui-spec.md#44-run-detail), note 2026-11-01: the drawer is the task sheet, the Attempt select, the state words, the array task and Download labels, the refusals, the failure cards, the resources columns (#96 rules 1 to 4).
    - [Ui-spec §4.6](../specs/ui-spec.md#46-launch-and-relaunch), note 2026-11-01: what Launch checks, where the error shows, checked text inputs for numbers, "(required)" or "(optional)" in the label (#96 rule 5).
    - [Api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), note 2026-11-01: `failures[].work_dir` (#96 rule 6).
- **Recommended, not applied:** restore the task sheet's Name fact (#96 rule 4 (b)); run a schema `pattern` in a Web Worker with a time bound (#96 rule 5 (c)). Both in follow-up FU-P3-33.
- **Not yet applied:** P1 Task 32's interface (`TaskFilesDrawer.tsx` and the other planned files), at the next `/apply-findings` ([P3-M8](../progress/W5/P3-M8.md#differences-from-the-plans-interface-task-32)).
- **Open:** Resume, Copy to a new launch, and results and reports wait for P1 Tasks 30 and 31. The rest is listed on [P3-M8](../progress/W5/P3-M8.md#findings-and-open-questions): FU-P3-33.

## 2026-11-01 — The Snakemake logger plugin's writer, failure rules and interface range written into api §14.1, architecture §4 and §13.3 and dev-env §1 and §11 (P3 Task 7, inbox #97)

- **Context.** P3 Task 7 built `snakemake-logger-plugin-spectio`, the Snakemake bridge that writes the spool ([P1 Task 7](../plans/P1-walking-skeleton.md#task-7-snakemake-logger-plugin-writes-the-spool)), the last task of milestone M1. Its code decides how the writer fails and what it removes before writing, which no spec fixed. Its interface range differs from architecture §4. P1's Process says the owning spec changes in the same PR.
- **Applied (assumed — standing rule, [inbox #97](../reviews/inbox.md#97-assumed-what-the-snakemake-logger-plugin-sends-how-it-fails-and-its-interface-range-p3-task-7); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** dated notes, one new paragraph and table rows; no section number changed.
    - [Api §14.1](../specs/api-and-data-model.md#141-driven-runs-001): a new paragraph, "The Snakemake writer" (#97 rules 2 and 3). The `job_info` row: `reason` is cut at the source too. The `slurm_submitted` row is cited at the executor plugin's tag `v2.8.0`, so its **[to be validated]** is gone; it is sent since Task 7 and can be forged (#97 rule 4). The `workflow_started` row gains `snakefile_main`, which P1 Task 27 added to the model.
    - [Architecture §4](../specs/architecture-plugins-and-packaging.md#4-versioning-tests-scaffold-catalogue), note 2026-11-01: `>=1.1.0,<3`, tested on 2.1.0 and 1.1.0 (#97 rule 1). [§13.3](../specs/architecture-plugins-and-packaging.md#133-failure-semantics-and-heartbeat), note 2026-11-01: added, never replacing; nothing raises; writes on Snakemake's `QueueListener` thread hold its exit on a stalled file system (#97 rules 3 and 5). [§13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine): the notes of 2026-10-31 and 2026-11-01 now say the plugin sends the SLURM fields and the requested values.
    - [Dev-env §1](../specs/dev-environment-and-testing.md#1-toolchain-pinned-in-devversionsenv) points to the declared range. [§11](../specs/dev-environment-and-testing.md#11-ci-workflows): the plugin's suite on the Snakemake leg, the unhashed 1.1.0 environment, and the wider PR filter.
- **Recommended, not applied:** check `bridge.err`'s owner and mode (#97 rule 3 (b)); a bounded queue and a close-time bound in the plugin (#97 rule 5 (b)). Both are in follow-up FU-P3-34.
- **Not yet applied:** P1 Task 7's interface (the extra tests, the recorded fixture, the 1.1.0 floor), at the next `/apply-findings` ([P3-M1](../progress/W5/P3-M1.md#differences-from-the-plans-interface-task-7)).
- **Open:** see [P3-M1](../progress/W5/P3-M1.md#findings-and-open-questions): FU-P3-34, and the live SLURM check on `slurm-mini` (P1 Task 22).

## 2026-11-04 — Resume and Copy to a new launch as built, written into api §5, §5.1 and §7, architecture §13.7 and dev-env §15.3 req. 16 (P3 Task 30, inbox #99)

- **Context.** P3 Task 30 built Resume and Copy to a new launch ([P1 Task 30](../plans/P1-walking-skeleton.md#task-30-resume-copy-to-a-new-launch-and-the-copy-actions)): `POST /runs/{id}:relaunch` with `{mode: "resume"}`, `GET /runs/{id}:launch-template`, and the run detail's `command`, `parent_run_id`, `resumed_as` and `actions.resume`. It also closed CR-P3T09-11 with the `.spectio/launch` owner file. Four review rounds found that a child must read the lineage root's directories (CR-P3T30-01, blocker), that a login umask of 002 refused every Nextflow Resume (CR-P3T30-02), and that each Snakemake run of a lineage must read its own engine log (CR-P3T30-03).
- **Applied (assumed — standing rule, [inbox #99](../reviews/inbox.md#99-assumed-resume-and-copy-to-a-new-launch-as-built-p3-task-30); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** dated notes; no section number changed.
    - [Api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), note 2026-11-04: `command`, the two new `actions.resume` reasons, `resumed_as`, `:launch-template` as built (#99 rules 7, 8 and 11).
    - [Api §5.1](../specs/api-and-data-model.md#51-run-actions), note 2026-11-04: the body, the `reason` member of the `409`, the child run, the engine arguments (#99 rules 2 and 9).
    - [Api §7](../specs/api-and-data-model.md#7-database-schema), note 2026-11-04: migration `0008`, `lineage_id`, the manifest's `parent_run_id` (#99 rules 2 and 3).
    - [Architecture §13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine), note 2026-11-04: a lineage's files and each Snakemake run's own engine log (#99 rules 2 and 5).
    - [Dev-env §15.3 req. 16](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), note 2026-11-04: where the checks run, the head proven gone, the lock, `.nextflow/` 0700, `writable_by_others` (#99 rules 1, 4 and 6).
- **Recommended, not applied:** `--unlock` only with a host and lock-age check before any shared deployment (#99 rule 6 (c)); the engines' own option forms, a bounded walk of a local location, `command.cwd` and hidden secrets (#99 rules 7 and 8 (b)); resume the parent's recorded commit (#99 rule 9 (b)). All in follow-up FU-P3-35.
- **Not yet applied:** P1 Task 30's interface, at the next `/apply-findings` ([P3-M8](../progress/W5/P3-M8.md#differences-from-the-plans-interface-task-30)).
- **Open:** Step 4 on `slurm-mini` (P1 Task 22), the CSRF token (P1 Task 16), the screens (P1 Task 32 part two). The rest is listed on [P3-M8](../progress/W5/P3-M8.md#findings-and-open-questions): FU-P3-35.

## 2026-11-04 — Results and reports as built, written into api §5, dev-env §15.3 req. 13 and 14 and ui-spec §4.4 (P3 Task 31, inbox #100)

- **Context.** P3 Task 31 built a run's results and reports, read only ([P1 Task 31](../plans/P1-walking-skeleton.md#task-31-results-and-reports)): `GET /runs/{id}/results`, `GET /runs/{id}/results/raw/{path}`, `results_dir` on the run, `GET /runs/{id}/logs?follow=true` and the report viewer `/runs/{id}/report`. It closed SEC-P3T28-05 and FU-P3-31, and hid scheduler directive values in `.command.run` (inbox #94 rule 8, option b). Seven review rounds found that text checks on `outdir` could be bypassed by aliases (SEC-P3T31-01 r1), that `~/.nextflow` and `~/.ssh` could be served (SEC-P3T31-03 r2), and that the directive hiding first failed open, then became quadratic (SEC-P3T31-09 r5, SEC-P3T31-11 r6, blocker).
- **Applied (assumed — standing rule, [inbox #100](../reviews/inbox.md#100-assumed-results-and-reports-as-built-p3-task-31); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** dated notes; no section number changed.
    - [Api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), note 2026-11-04: `results_dir`, the listing, the raw file, the problems, `?follow=true` (#100 rules 1, 2, 7, 8 and 11).
    - [Dev-env §15.3 req. 13](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), note 2026-11-04: the checks at launch and when served, published links, names, whole files, `.command.run` (#100 rules 1 to 6, 12 and 13).
    - Req. 14, note 2026-11-04: headers, the viewer, search and streams, MultiQC under the sandbox (#100 rules 8 to 11 and 14).
    - [Ui-spec §4.4](../specs/ui-spec.md#44-run-detail), note 2026-11-04: the report viewer's page (#100 rule 10).
- **Recommended, not applied:** a download cap and pool of their own (#100 rule 2 (c)); hiding whole directive lines and failing closed after a here-document in `$(…)` (#100 rules 12 and 13 (b)). Both in follow-up FU-P3-36.
- **Not yet applied:** P1 Task 31's interface, at the next `/apply-findings` ([P3-M8](../progress/W5/P3-M8.md#differences-from-the-plans-interface-task-31)).
- **Open:** the megatest MultiQC check (P1 Task 22); the Results section on screen (P1 Task 32 part two). The rest is listed on [P3-M8](../progress/W5/P3-M8.md#findings-and-open-questions): FU-P3-36.

## 2026-11-04 — The run tools screens as built, part two, written into ui-spec §4.4 and dev-env §15.3 req. 14, 16 and 17 (P3 Task 32 part two, inbox #104)

- **Context.** P3 Task 32 part two built the screens on the API of P1 Tasks 30 and 31 ([P1 Task 32](../plans/P1-walking-skeleton.md#task-32-the-screens-job-files-failure-summary-results-resume-copy-and-resources)): Resume and its dialog, Copy to a new launch, Copy's Command item, the lineage facts, the Summary's Results and reports, the results browser `/runs/{id}/results`, and a client check of result paths. Five review rounds found that the first report viewer shots showed a stand-in table (CR-P3T32B-01 r1), that MultiQC's scripts stop in the sandbox while the UI said they run (CR-P3T32B-02 r2, [inbox #102](../reviews/inbox.md#102-assumed-the-report-viewer-stops-multiqcs-scripts-and-the-ui-and-the-shots-say-so)), and that the client let through format characters the server refuses (SEC-P3T32B-05 r4).
- **Applied (assumed — standing rule, [inbox #104](../reviews/inbox.md#104-assumed-the-run-tools-screens-as-built-part-two-p3-task-32-part-two); [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** dated notes; no section number changed.
    - [Ui-spec §4.4](../specs/ui-spec.md#44-run-detail), note 2026-11-04, part two: header actions, Resume and its words, lineage facts, Results and reports, the results browser, which `path` is asked for, Copy to a new launch (#104 rules 1 to 4, 7 and 9).
    - [Dev-env §15.3 req. 14](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), note 2026-11-04, part two: the viewer and the browser check `path` against the server's `FORMAT_CHARS` (#104 rule 9).
    - Req. 16, note 2026-11-04, part two: what Copy to a new launch shows, and what it does not yet warn (#104 rules 5 and 6).
    - Req. 17 "What" and "Tests": six screen routes answer `index.html`, the report viewer and the results browser included (SEC-P3T32B-03 r1).
- **Recommended, not applied:** clear the Copy banner when another pipeline loads (#104 rule 5 (b)); a real warning for "writable by others" (rule 6 (b)); the boards' wording (rule 8 (b)); the shots' text check in frames (rule 10 (b)). All in follow-up FU-P3-37.
- **Not yet applied:** P1 Task 32's interface, at the next `/apply-findings` ([P3-M8](../progress/W5/P3-M8.md#differences-from-the-plans-interface-task-32-part-two)).
- **Open:** the rest of FU-P3-37, listed on [P3-M8](../progress/W5/P3-M8.md#findings-and-open-questions).

## 2026-11-04 — P3 tasks run in batches: docs, figure, doc review, simplify and promotion once per batch

- **Context.** Thomas asked how to stop spending tokens on docs and reviews at every small step, and agreed to the proposal in the session of 2026-11-04. P3 tasks cost 40 to 70 USD each (`.autopilot/costs.jsonl`). The split between build, review and docs was not recorded **[to be validated]**.
- **Decided (Thomas, 2026-11-04):**
    - Docs are written in two passes. Each task leaves its review record, a short Progress section, the owning spec and a PR body without figure. The full Progress page, media, the figure and `doc-reviewer` run once per batch of 3 to 5 tasks ([documentation-system §3.5](../specs/documentation-system.md#35-docs-per-batch-of-p3-tasks-thomas-2026-11-04)).
    - `code-reviewer` still runs on every task. `security-reviewer` runs only when the diff touches a sensitive path, or on a security task. This replaces "every step, whatever it touches" (2026-10-27).
    - The fix loop has one round instead of two; security blockers and majors keep their extra rounds (inbox #75).
    - `code-simplifier` runs once per batch, and the promotion to `main` happens once per batch.
    - `doc-writer`, `doc-reviewer` and `code-simplifier` move to sonnet.
    - Cost is recorded by kind: `build-task` per task, `docs` per batch.
    - Only P3 tasks change; other step kinds keep the full flow.
    - Where: [autopilot §11](../playbooks/autopilot.md#11-batches-of-p3-tasks-thomas-2026-11-04), `.claude/workflows/p3-task.js` (it owns the sensitive-path list), the new `.claude/workflows/p3-batch.js`, and the `autopilot`, `review-code` and `write-docs` skills. Also `CLAUDE.md`, which Thomas asked to change in the same session ("Modifie accordingly", after the proposal named its two rules), and a note in dev-env §11.
- **Reviewed.** One `code-reviewer` pass on the change. It returned changes: 6 majors and 6 minors, all fixed in the same PR. These were the orchestrator skill, the P3-only scope, an independent path list, more sensitive paths, the pr-body check command, simplifier failure handling, the web gate, cost kinds and the Progress status.
- **Why the code review stays per task.** On a larger diff, review is less precise and fixes cost more.


## 2026-11-07 — Checkpoints, conditional and skipped jobs, temp outputs, and SLURM efficiency per job and per rule (Thomas)

- **Context.** Thomas asked, 2026-11-07: "prends en considération checkpoints rule & execution conditionnelle dans snake & nf ; temp files également (statement dans smk par exemple) ; je veux voir efficiency + params slurm par job et par rule". The specs had one line each for checkpoints and temporary files (ui-spec §5), wrongly said that Nextflow tasks filtered by `when:` show as "not scheduled", and had the efficiency formulas (schedulers §3.5) without sources, timing or a per-rule view.
- **Decided (Thomas, 2026-11-07), in 0.0.1:**
    - Each process or rule has a status distinct from Pending: Waiting for a checkpoint, Not needed, Up to date (Snakemake), No task (Nextflow); a Nextflow process behind an `if` is not listed. While a checkpoint is open the job count reads "at least n" ([ui-spec §5.2](../specs/ui-spec.md#52-checkpoints-conditional-execution-and-temporary-outputs)).
    - The job files drawer gains an Outputs list with "deleted by Snakemake (temporary)" and "write-protected", and the Nextflow `cleanup = true` line (same section).
    - Per job: the SLURM request, what SLURM allocated when it differs, CPU and memory efficiency with their source and state; per process or rule: count, measured count, mean and max of each efficiency, requested and used ([ui-spec §4.4](../specs/ui-spec.md#44-run-detail) note 2026-11-07; formulas and timing: [schedulers §3.6](../specs/schedulers-and-monitoring.md#36-efficiency-per-job-and-per-process-or-rule)).
    - Before `sacct` answers, the engine's own measure is shown (Nextflow trace, Snakemake benchmark), marked "Waiting for SLURM accounting (sacct)".
- **Evidence.** [Research note](../research/dag-temp-slurm-efficiency-2026-11-07.md), from Snakemake 9.27.1, the SLURM executor plugin 2.8.0, Nextflow 26.10.4, `sacct(1)` and `seff`. Key facts: Snakemake sends `is_checkpoint` and `resources` in `job_info` but no temp, protected or DAG-update event, only info texts; Nextflow notifies no observer for a task filtered by `when:`, and has no per-output temporary marker; SLURM efficiency exists only after the job ends.
- **Changed.** [ui-spec](../specs/ui-spec.md) §4.4 (note), §5 (note), new §5.2; [schedulers](../specs/schedulers-and-monitoring.md) new §3.6; [api](../specs/api-and-data-model.md) §5, §7 and §14.1 (notes: new fields, migration `0009`, the events `snakemake.temp_removed`, `snakemake.protected`, `snakemake.dag_updated`, and the request keys of the Nextflow trace at submission); [architecture §13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine) (note, a table of sources); [dev-env](../specs/dev-environment-and-testing.md) §15.1 (one row) and §15.3 req. 15 (note: the `sacct` fields and who is queued); [P1](../plans/P1-walking-skeleton.md#m9-dag-temp-outputs-and-efficiency) new M9 with Tasks 33 to 35, notes on Tasks 27, 28, 29 and 32, Out of scope and Done when.
- **Boards to update** (not edited in this change; to be done before Task 35):
    - LiteRunTasks, MLiteRunTasks: CPU eff. and Mem eff. columns, the "low" badge, the By process (By rule) tab.
    - LiteRunDetail, LiteRunDetailSnakemake, MLiteRunDetail: process and rule states (Waiting for checkpoint, Not needed, Up to date, No task), the Checkpoint chip, "at least n jobs" and the hatched part of the progress bar, the "DAG updated" event line.
    - LiteTaskFiles, MLiteTaskFilesSheet, LiteTaskFilesStates: the Outputs tab with its states, the SLURM facts block (request, allocated, "Custom sbatch options set") and Efficiency, the `cleanup = true` line.
    - New LiteRunEfficiency and MLiteRunEfficiency: the By process table and phone cards, with the waste line.
- **Later or [to be validated].** Beyond 0.0.1: `sstat` live values, `squeue` effective partition for pending task jobs, efficiency plots, the temporary flag before deletion, a count of when-filtered Nextflow tasks (not possible from events), processes behind a Groovy `if`. **[to be validated]** on `slurm-mini`: whether step rows match the batch step for Nextflow and Snakemake jobs, and whether step rows carry a WorkDir; the `sacct` load of queuing every ended job at EMBL (inbox #70).


## 2026-11-07 — Known vulnerabilities on the nf-spectio build classpath are accepted, with an expiry (Thomas)

- **Context.** P1 Task 26 (PR #148) adds `engine-bridges/nf-spectio/gradle/verification-metadata.xml`. `osv-scanner` reads it as a lockfile and found 31 known vulnerabilities (15 high) in 8 Maven packages: jackson-core and jackson-databind 2.18.2, pf4j 3.4.1 and 3.12.0, guava 33.0.0-jre, jsoup 1.15.4, jgit 7.1.0, logback-core 1.5.16 and commons-lang 2.6. They come from the compile classpath of `nextflow-25.04.0`, the floor of [architecture §13.4](../specs/architecture-plugins-and-packaging.md), and from the `io.nextflow.nextflow-plugin`.
- **Decided (Thomas, 2026-11-07).** They are accepted in `engine-bridges/nf-spectio/gradle/osv-scanner.toml`, with one `IgnoredVulns` entry per vulnerability id, a reason and `ignoreUntil = 2027-05-07`. A new vulnerability still fails the audit, and the file applies only to the lockfile in its directory.
- **Why.** None of these libraries ships: `tests/packaging/test_bridges_release.sh` fails if the plugin zip contains any `lib/` entry, and at run time the plugin uses the jars of the user's own Nextflow. They run only on the build machine, on our own sources. pf4j 3.4.1 and commons-lang 2.6 have no fixed version; only a higher Nextflow floor would remove them.
- **Review.** When the entries expire, and whenever `nextflowVersion` or the Gradle plugin changes. Remove an entry if its library starts to ship.


## 2026-11-08 — `sacct` rows bound to the run's WorkDir (inbox #116 rule 10 (b), Thomas)

- **Context.** P3 Task 34 parsed `sacct` so that two job lines for one ID gave no row ([inbox #116](../reviews/inbox.md#116-assumed-process-states-outputs-slurm-request-and-efficiency-as-built-p3-task-34) rule 10, option (a)). `sacct` also prints the RESIZING records of a resized job by default ([`sacct(1)`, `-D, --duplicates`](https://slurm.schedmd.com/sacct.html)), so a resized job lost its row and read `not_found`, and a forged line with any WorkDir removed a job's real row (SEC-P3T34-04, SEC-P3T34-06).
- **Decided (Thomas, 2026-11-08):** option (b), "Go, with a pre-review to be sure of what you do". `parse_sacct` takes the directories each job may have been launched from and keeps only the lines that match.
- **Pre-review.** `security-reviewer` and `constraints-hunter` reviewed the design before any code (no blocker; one major for this part, CON-PRE-14, symlinked paths). Their findings, and what was applied, are in the [review record](../reviews/code/P3-fu53.md#pre-review).
- **Built (FU-P3-53, [Progress](../progress/W5/P3-M9.md#fu-p3-53-rule-10-b)):** a random 16-character delimiter per call and `TZ=UTC`; a job line counts only when its normalised WorkDir is the job's path or its `realpath` (computed in the file pool, never from `sacct`'s text) and its `Submit` is not before the run's launch less 300 s; steps join the job line just before them; RESIZING records are left out and a resized job's CPU and memory efficiency are null; two final lines give no row; a job with no directory is never asked; `--duplicates` is never passed. Choices left open: [inbox #119](../reviews/inbox.md#119-assumed-sacct-rows-bound-to-the-runs-workdir-as-built-fu-p3-53).
- **Changed.** [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 15 (note 2026-11-08); [schedulers §3.6](../specs/schedulers-and-monitoring.md#36-efficiency-per-job-and-per-process-or-rule) (note 2026-11-08, the weaker Snakemake binding).
- **[to be validated]** on `slurm-mini` (FU-P3-60): a multi-character `--delimiter`, `TZ` honoured for `Submit`, a resized job, a requeued job, a runs root behind a symlink, a newline in a WorkDir.

## 2026-11-08 — On SLURM and shared hosts the API is served only on a Unix socket (inbox #109 rule 5, Thomas)

- **Context.** Rule 5 (a) of [inbox #109](../reviews/inbox.md#109-assumed-writes-need-origin-and-json-as-built-p3-task-16) (2026-11-07) left the API and the screens unmounted on SLURM and shared hosts, so a signed-in cluster user got a short text and no screens. The [audit of an EMBL login node](../research/2026-11-08-embl-login-node-audit.md) found one network namespace for every user, so `127.0.0.1` is not a per-user boundary there (§2, §3), and an SSH tunnel to a Unix socket in a `0700` directory worked (§10).
- **Decided (Thomas, 2026-11-08, in the session):** on SLURM and shared hosts, the API and the screens are served **only behind a Unix socket in a `0700` directory, never on a TCP port**; the session stays as a second barrier. Local mode on a machine only the user uses keeps TCP. The socket lives in the database directory (default `/tmp/spectio-<uid>`, node-local), not in `/run/user/<uid>`, which probably goes away with the user's last session ([audit §10](../research/2026-11-08-embl-login-node-audit.md#10-follow-up-tests-same-day), **[to be validated]**).
- **Built (FU-P3-72, step P3-fu72, [Progress](../progress/W5/P3-M5.md#fu-p3-72-spectio-serve-on-a-unix-socket)):** `spectio.sock` in the checked database directory; refusals for a directory that is not `0700` and the user's, a path over the 107 bytes of Linux's `sun_path` ([`unix(7)`](https://man7.org/linux/man-pages/man7/unix.7.html)), a live socket and a non-socket; a stale socket replaced; `socket` in `server.json`; the tunnel `ssh -N -L 127.0.0.1:<port>:<socket> <user>@<node>` (`-L [bind_address:]port:remote_socket`, [`ssh(1)`](https://man.openbsd.org/ssh#L)); `spectio login`, `serve --detach` and `spectio open` over the socket.
- **Changed.** [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 1 (note 2026-11-08), and its "Where data lives" rule: behind the socket a squatted default `/tmp/spectio-<uid>` is refused (exit 2, the owner's uid named, `--db-dir` suggested) instead of replaced by a `mkdtemp` directory, because the tunnel names the default path and a silent move would leave it on a socket the squatter can listen on (SEC-P3FU72-01; assumed, no safe alternative); the guide [Opening from your laptop](../usage/open-from-your-laptop.md).
- **[to be validated]** on login1, in Thomas's local session: a second account refused at `connect`; `spectio serve` itself on a socket there; the server answering after a full logout.

## 2026-11-08 — Native Slurm in cloud sessions, Task 22 in CI, demo refresh (inbox #120 to #122, Thomas)

- **Context.** Cloud sessions run on cgroup v1, so sind and `slurm-mini` do not start there; a native Slurm 23.11 with slurmdbd, installed from the Ubuntu packages, ran in the session and checked FU-P3-53 by hand ([inbox #120](../reviews/inbox.md#120-question-devslurmnativesh-native-slurm-in-cloud-sessions-fu-p3-66)).
- **Decided (Thomas, 2026-11-08, in the session's question dialog):** build `dev/slurm/native.sh` (FU-P3-66, step P3-fu66) with a security review; then P1 Task 22 in CI, whose PR Thomas merges ([#121](../reviews/inbox.md#121-question-p1-task-22-slurm-mini-end-to-end-in-ci)); refresh PR #111 and leave its merge to Thomas ([#122](../reviews/inbox.md#122-decided-refresh-the-public-demo-pr-111-then-thomas-merges-it)).

## 2026-11-08 — The API stays unmounted on SLURM; Task 22 waits (inbox #123, Thomas)

- **Context.** P1 Task 22's `e2e` job launches through `POST /api/v1/runs`, which answers `404` on SLURM and shared hosts by [#109](../reviews/inbox.md#109-assumed-writes-need-origin-and-json-as-built-p3-task-16) rule 5 (a); on the CI run of PR #164 both engines printed `RESULT e2e-launch-<engine> fail` for that reason only ([inbox #123](../reviews/inbox.md#123-question-p1-task-22-needs-the-api-on-slurm-which-109-rule-5-a-keeps-unmounted)).
- **Decided (Thomas, 2026-11-08, in the session's question dialog): (b), keep it unmounted** until the by-hand check on a real login node (W6). No product change. PR #164 waits for Thomas (keep open, or merge with the `e2e` entry off, his call); step P3-t22 stays `waiting_human` and M5 stays open.
- **Note 2026-11-18.** Overtaken by the [socket decision](#2026-11-08-on-slurm-and-shared-hosts-the-api-is-served-only-on-a-unix-socket-inbox-109-rule-5-thomas) once FU-P3-72 was built: the API is mounted on SLURM behind the socket only, and Task 22's client now uses that socket ([#123](../reviews/inbox.md#123-question-p1-task-22-needs-the-api-on-slurm-which-109-rule-5-a-keeps-unmounted)). Thomas still merges PR #164.

## 2026-11-08 — Screenshots of each round for Thomas (inbox #124, Thomas)

- **Decided (Thomas, 2026-11-08, in the session):** after each P3 task or batch, the orchestrator sends Thomas screenshots of the improvements: the real UI for screen changes, a terminal capture for CLI, test and CI changes ([autopilot §12](../playbooks/autopilot.md#12-screenshots-of-each-round-for-thomas-thomas-2026-11-08), [inbox #124](../reviews/inbox.md#124-decided-screenshots-of-each-rounds-improvements)).

## 2026-11-08 — Thomas's login1 feedback: five features join 0.0.1, engine polling unchanged (Thomas)

- **Context.** After testing the UI on login1, Thomas listed fixes (FU-P3-79 to 83, built the same day) and five larger items that the orchestrator had proposed to leave out of 0.0.1, in this order: (1) a file preview and a better file explorer, (2) environments (local, SLURM, define a new one), (3) a minimal pipeline catalog (add pipelines to Launch), (4) a UI and UX pass in the spirit of depictio, with `ux-reviewer` and `depictio-liaison`, (5) search. He also asked how long a job state change takes to reach the screen: about 3 to 4 s inside Spectio (spool read every 2 s, stream flush every 1 s, screen refetch at most every 1 s), plus the engine's own polling of the scheduler, up to 1 min for Nextflow's `queueStatInterval` default **[to be validated]**.
- **Decided (Thomas, 2026-11-08, in the session):** the five items are **in 0.0.1**, in the order above. Each one starts with a spec note in its owning spec and its own entry here before code. Spectio **does not lower** the engines' scheduler polling (Nextflow `queueStatInterval`, the Snakemake SLURM plugin's status checks): a shorter interval adds `squeue` and `sacct` load on a shared controller, which site admins watch.
- **Follow-ups.** FU-P3-85 file preview and explorer; FU-P3-86 environments; FU-P3-87 pipeline catalog; FU-P3-88 UI and UX pass; FU-P3-89 search. The UI could show the engine's polling interval next to a job's state, so a delay reads as expected (proposed, not decided).

## 2026-11-08 — File explorer and preview in 0.0.1 (FU-P3-85, assumed)

- **Context.** First of the five login1 items that join 0.0.1 (entry above): "a file preview and a better file explorer". Today the results browser lists one folder and only downloads a file that is not an HTML report, and a job's files are a fixed list of the engine's own files, read as text.
- **Decided (assumed — pending Thomas, [inbox #127](../reviews/inbox.md#127-assumed-file-explorer-and-preview-fu-p3-85); standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):**
    - The explorer stays one folder at a time under the path bar, in a card like RunOutputs' "Published files", with kind badges, sort, a filter, a Download per file and phone rows, the view kept in the URL; its roots are the results directory and, new, a Nextflow attempt's work directory with every dot name hidden ([ui-spec §4.4.1](../specs/ui-spec.md#441-file-explorer-and-preview)).
    - A file opens in a preview page that reads its facts from a `stat` route first: text (whole up to 64 KiB, else Start / End and Load more to 1 MiB, at most 20,000 lines) in the log viewer with new props, CSV and TSV as a table of at most 500 rows and 50 columns, JSON pretty up to 1 MiB and depth 64, images through `<img>` only (an SVG never inline), HTML in the report viewer as today, PDF and binary files as facts and Download.
    - Server: `stat` and capped text routes for results and work-directory files with the Job files read contract and whole UTF-8 sequences, an image mode of the raw route gated on `Sec-Fetch-Dest: image` with a signature and 50-megapixel check and caps of 20 MiB (SVG 5 MiB), four work-directory routes; same confinement, no new problem slug, no new listener ([api §5.3](../specs/api-and-data-model.md#53-run-files-explorer-and-preview)). Shared hardening: `Cross-Origin-Resource-Policy` on every file route, an inode check on every raw chunk, and `strip_escapes` no longer dropping the text after an unterminated OSC. Headers: [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 14, note 2026-11-08; staged inputs under a work directory: req. 13, note 2026-11-08.
- **Why.** The smallest change that answers the request on the routes and confined walk already reviewed: one folder per request keeps the caps, the page form works the same on the phone, and every type with a script risk (HTML, SVG, PDF) stays sandboxed, image-only or download-only.
- **Pre-review.** A first pass by the design worker on the `security-reviewer` and `ux-reviewer` checklists was not independent. The independent round R1 then ran both agents: `security-reviewer` changes (0 blockers, 2 majors, 9 minors), `ux-reviewer` changes (0, 5, 15). Every major and minor was applied, with a few extras moved to Later; [review record](../reviews/code/P3-fu85-spec.md#round-r1-independent).
- **Changed.** [ui-spec](../specs/ui-spec.md) new §4.4.1; [api](../specs/api-and-data-model.md) new §5.3; [dev-env](../specs/dev-environment-and-testing.md) §15.1 (the Results row) and §15.3 req. 13 and 14 (notes); [MVP 0.0.1](../specs/mvp-0.0.1.md) (one row).
- **Build.** FU-P3-85a to -85e, one P3 batch, server first ([inbox #127](../reviews/inbox.md#127-assumed-file-explorer-and-preview-fu-p3-85)).
- **[to be validated].** `Sec-Fetch-Dest` in Safari 16.4 and later (a browser without it gets Download); that an SVG in `<img>` runs no script and fetches nothing, by a Playwright test on three engines in FU-P3-85c; browser decode limits beyond 50 megapixels.

## 2026-11-09 — Environments in 0.0.1 (FU-P3-86, assumed)

- **Context.** Second of the five login1 items that join 0.0.1 ([entry of 2026-11-08](#2026-11-08-thomass-login1-feedback-five-features-join-001-engine-polling-unchanged-thomas)): "environments (local, SLURM, define a new one)". Today the executor is one value per server, set by `spectio init`, with one `[slurm]` partition and account; the Launch form has nothing to choose, and a run's facts show the server's executor.
- **Decided (assumed — pending Thomas, [inbox #133](../reviews/inbox.md#133-assumed-environments-local-slurm-define-a-new-one-fu-p3-86); standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):**
    - An environment is a named set of typed launch defaults for one executor, `local` or `slurm`: SLURM partition, account, time and memory per job, or local CPU and memory caps, and one default profile per engine. Every value is a name of a closed character set or an integer; no free `clusterOptions`, shell text, variable, module or configuration path ([api §5.4](../specs/api-and-data-model.md#54-environments-001)).
    - `local` and `slurm` are built in and read only (from `spectio.toml`); `local` on a SLURM server runs on the login node and is capped at 2 CPUs and 8 GiB by default, with Snakemake's `--cores` passed last so nothing lifts it, and every SLURM launch gets `--local-cores 2`. The user defines more in `~/.spectio/environments.toml`, per user, in the shared home, because the database is a rebuildable index.
    - Launch chooses one in "Where it runs" (radios, or a select over six), with New environment… in a dialog; an Environments page lists, edits, duplicates, deletes and sets the default ([ui-spec §4.8.1](../specs/ui-spec.md#481-environments-in-001)). The launch body takes `environment` by name; the run's manifest and its own row (`runs.environment`) keep a snapshot, which every per-run decision reads (the runner, the failure summary, the copied command, Resume), never the server's kind.
    - The listener does not change: on SLURM and shared hosts the API stays on the Unix socket only, never a TCP port; a `slurm` environment exists only on a server set up with SLURM ([dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 18).
- **Why.** The smallest change that answers the request: it keeps the head, the runs root, the listener and the account as they are and only changes what the engine is told about its tasks, through the two places that already build it (`spectio.config` and the Snakemake arguments).
- **Pre-review.** R0 by the design worker on the `security-reviewer` and `ux-reviewer` checklists, not independent. The independent round R1 then ran both agents: `security-reviewer` changes (0 blockers, 2 majors, 10 minors), `ux-reviewer` changes (0, 7, 16). Every major and minor was applied, two UX extras moved to Later, and the build plan gained a task; [review record](../reviews/code/P3-fu86-spec.md#round-r1-independent).
- **Changed.** [api](../specs/api-and-data-model.md) new §5.4, §4.1 (four problem slugs), §7 (`runs.environment`), pointers in §5 and §5.2; [ui-spec](../specs/ui-spec.md) new §4.8.1, a pointer in §4.6; [dev-env](../specs/dev-environment-and-testing.md) §15.1 (one row), §15.3 req. 18 and the data-directory line; [MVP 0.0.1](../specs/mvp-0.0.1.md) (one row).
- **Build.** FU-P3-86a to -86g, one P3 batch, server first ([inbox #133](../reviews/inbox.md#133-assumed-environments-local-slurm-define-a-new-one-fu-p3-86)).
- **[to be validated].** That a pipeline's `clusterOptions` in a selector replaces the environment's account (nf-core/rnaseq); the Snakemake SLURM plugin's reading of quoted `slurm_partition` and `slurm_account` values, by a `slurm-mini` run; the EMBL administrators' view of small local runs on a login node; `executor.$local` on Nextflow 25.x; that a later `--cores` wins over an earlier `--jobs` or a profile's; an nf-core `process_high` task under a 2-CPU cap (nf-core/rnaseq).

## 2026-11-09 — Tables in AG Grid, imaging viewers, and a shorter build cycle (Thomas)

- **Decided (Thomas):** tables are displayed with AG Grid (FU-P3-101, 0.0.1, with FU-P3-88); TIFF, OME-TIFF and OME-Zarr join the list of viewers (FU-P3-102, assumed after 0.0.1). [Inbox #134](../reviews/inbox.md#134-decided-and-assumed-tables-in-ag-grid-tiff-ome-tiff-and-ome-zarr-viewers-fu-p3-101-fu-p3-102).
- **Decided (Thomas):** a shorter build cycle: tests by scope, coupled tasks built together, re-review only what was raised, per-task docs without an agent; a CI path filter waits for Thomas as a workflow change. [Autopilot §13](../playbooks/autopilot.md#13-a-shorter-build-cycle-thomas-2026-11-09).

## 2026-11-09 — Imaging viewers now, and a 15-minute task cycle (Thomas)

- **Decided (Thomas):** "Mets les viewer mtn": TIFF, OME-TIFF and OME-Zarr viewers (FU-P3-102) are in 0.0.1 and start now. [Inbox #134](../reviews/inbox.md#134-decided-and-assumed-tables-in-ag-grid-tiff-ome-tiff-and-ome-zarr-viewers-fu-p3-101-fu-p3-102).
- **Decided (Thomas):** a task takes 10 to 15 minutes from start to merge, 30 at most; tasks are sized and reviewed to fit. [Autopilot §13](../playbooks/autopilot.md#13-a-shorter-build-cycle-thomas-2026-11-09) item 5.

## 2026-11-09 — TIFF, OME-TIFF and OME-Zarr viewers in 0.0.1 (FU-P3-102, assumed)

- **Decided (Thomas, 2026-11-09):** FU-P3-102 is in 0.0.1 and starts now (entry above) ([inbox #134](../reviews/inbox.md#134-decided-and-assumed-tables-in-ag-grid-tiff-ome-tiff-and-ome-zarr-viewers-fu-p3-101-fu-p3-102)).
- **Assumed (unattended mode, [inbox #135](../reviews/inbox.md#135-assumed-tiff-ome-tiff-and-ome-zarr-viewers-in-001-fu-p3-102)):** Viv 0.23.0 as a library in the page for OME-TIFF and OME-Zarr, not Vizarr in a frame; a plain TIFF in a flat 2D view through geotiff.js; the data read through the existing raw routes with `as=tiff` and `as=zarr` and one closed `Range` (no new route, no listener, no remote URL), through the page's own geotiff client and Zarr store, OME-Zarr key by key; 3 imaging read slots per server; Zarr v2 not read from a work directory (the dot rule kept) and middle-part links not followed; the CSP gains `'wasm-unsafe-eval'` (an accepted risk, for every screen) and `worker-src 'self'`, and no `blob:`; LZW through geotiff's JavaScript decoder; minimal channel controls; the first plane on the phone; decode caps and exact pins as req. 19.
- **Changed.** [api](../specs/api-and-data-model.md) new §5.3.1; [ui-spec](../specs/ui-spec.md) §4.4.1, a note of 2026-11-09 and the Later list; [dev-env](../specs/dev-environment-and-testing.md) §15.3 req. 19; [MVP 0.0.1](../specs/mvp-0.0.1.md) (one row).
- **Build.** FU-P3-102a to -102g, one P3 batch, server first ([inbox #135](../reviews/inbox.md#135-assumed-tiff-ome-tiff-and-ome-zarr-viewers-in-001-fu-p3-102)); revised after the independent pre-review R1 ([record](../reviews/code/P3-fu102-spec.md#round-r1-independent)).
- **[to be validated].** Browser support of `'wasm-unsafe-eval'`; that deck.gl 9.4 and luma.gl 9.4 run under the new CSP with no `'unsafe-eval'` or `blob:` worker; that luma.gl 9.4 needs WebGL 2; that the WebAssembly modules are inlined (no `.wasm` asset); deck.gl's tile cache bound; how Viv parses OME-XML; PackBits and JPEG output bounds in geotiff.js; which Viv entry point takes an opened GeoTIFF; whether Viv follows an OME-XML `TiffData` `FileName`; that `DOMParser` loads no external entity; whether the bundler drops `lzw-tiff-decoder`; whether 2,000 reads suffice on an mcmicro-size image; Nextflow's default `publishDir` mode; Vizarr's licence; the lazy chunk's size.

## 2026-11-09 — Performance, per run and across runs (FU-P3-105)

- **Asked (Thomas, 2026-11-09):** a part like Nextflow's performance reports, with plotly graphs across the jobs of one step to see efficiency, from Nextflow's stats, and SLURM job efficiency for Snakemake through the SLURM plugin's options; stats for one run and across runs, filtered on time, date and partition.
- **Decided (Thomas, 2026-11-09):** FU-P3-105 is in 0.0.2, not 0.0.1 ([inbox #139](../reviews/inbox.md#139-assumed-performance-per-run-and-across-runs-fu-p3-105)).
- **Decided (Thomas, 2026-11-09):** no new load on SLURM, revised the same day after the SLURM polling audit (do not overload SLURM, no extra polling): SLURM values come from one `sacct` sweep per run at its end through the existing `SacctLimiter` (job IDs, `--user`, a bounded `-S`/`-E` window); the Snakemake SLURM plugin's `--slurm-efficiency-report` is not used and is refused in `extra_args`; with `[slurm] accounting = false` the SLURM values are absent; the across-runs page reads Spectio's database only ([schedulers §3.7](../specs/schedulers-and-monitoring.md#37-performance-measures-per-attempt)).
- **Assumed (unattended mode, [inbox #139](../reviews/inbox.md#139-assumed-performance-per-run-and-across-runs-fu-p3-105)):** plotly.js `plotly.js-cartesian-dist-min` 4.1.2 in a lazy desktop chunk under the unchanged CSP (stop rule: any change to a CSP directive is Thomas's); a table `attempt_metrics` with `project_id`; rows kept with their run; caps on points, range, scanned rows and query time; last attempts by default; no plotly on the phone; a top-level Performance page and a Run detail tab that replaces Tasks › By process.
- **Changed.** [schedulers](../specs/schedulers-and-monitoring.md) new §3.7 and one line in §3.6 (the CPU waste line); [api](../specs/api-and-data-model.md) new §5.5, `range-too-wide` in §4.1, notes of 2026-11-09 in §5.4 and §7; [ui-spec](../specs/ui-spec.md) new §4.12 and a pointer in §4.4; [dev-env](../specs/dev-environment-and-testing.md) §15.1 (resource plots in 0.0.2).
- **Build.** FU-P3-105a to -105i, one P3 batch in 0.0.2, server first ([inbox #139](../reviews/inbox.md#139-assumed-performance-per-run-and-across-runs-fu-p3-105)); revised after the independent pre-review R1 ([record](../reviews/code/P3-fu105-spec.md#r1-independent)).
- **[to be validated].** The items listed in inbox #139.

## 2026-11-09 — The SLURM query budget, sacct part built (FU-P3-106a, Thomas and assumed)

- **Decided (Thomas, 2026-11-09):** do not saturate or over-poll SLURM; the engines already poll often.
- **Assumed (unattended mode, [inbox #144](../reviews/inbox.md#144-assumed-the-slurm-query-budget-fu-p3-106a)):** on a live run, `sacct` only for a failure when opened and a job whose SLURM facts are opened; an end-of-run sweep on the first view after the run ended, plus one follow-up 10 min later; a failed call requeued with a back-off of 60 s doubled up to 600 s; give up 24 h after the job ended; `null` only when slurmdbd answered without the job; timeout 30 s; a call over 5 s is back-pressure; `-S <earliest launch − 300 s> -E now` on every call.
- **Changed.** [schedulers](../specs/schedulers-and-monitoring.md) new §3.8 (owner of every SLURM call), §1, §2, §3.2 and §3.6 point to it; [dev-env](../specs/dev-environment-and-testing.md) §15.3 req. 15 links to it; `GET /runs/{id}/tasks?task=` (the task sheet's SLURM facts).
- **[to be validated].** EMBL's `rl_*`, `MinJobAge`, `MaxQueryTimeRange` and acceptable calls per user (inbox #144); `-S` in UTC under `TZ=UTC`; the Slurm source lines on `squeue -j` and `--only-job-state` as read by the audit.

## 2026-11-10 — Minimal pipeline catalog in 0.0.1 (FU-P3-87, assumed)

- **Context.** Third of the five login1 items that join 0.0.1 ([entry of 2026-11-08](#2026-11-08-thomass-login1-feedback-five-features-join-001-engine-polling-unchanged-thomas)): "a minimal pipeline catalog (add pipelines to Launch)". Today Launch takes a typed path or a Git repository and revision, which the server fetches once per revision, and offers the pipelines this server has run; the user can save none.
- **Decided (assumed — pending Thomas, [inbox #147](../reviews/inbox.md#147-assumed-minimal-pipeline-catalog-in-001-fu-p3-87); standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):**
    - A catalog entry is a name, an optional label, an engine, a location (an absolute path or a Git location as Launch reads it) with its revision for Git, and an optional default profile and params file inside the pipeline ([api §5.6](../specs/api-and-data-model.md#56-pipeline-catalog-001)).
    - Entries live in `catalog.toml` next to `environments.toml`, read and written by the same code with the same states and checks; routes `/api/v1/catalog`, by name, with `If-Match`. Saving makes no network call; Launch's inspect fetches a repository as today.
    - Launch offers a "From your catalog" `<select>` above the free Pipeline field, which stays (choosing fills the form, Load inspects), Save to catalog once a pipeline has loaded, and Manage catalog in a dialog; a `/catalog` page, linked from Home, shows the same list ([ui-spec §4.7.1](../specs/ui-spec.md#471-pipeline-catalog-in-001)). An entry only fills the form: `POST /runs` is unchanged.
    - Out of 0.0.1: browsing and importing the nf-core and Snakemake catalogues, versions, README, Discovered workflows, the rest of [ui-spec §4.7](../specs/ui-spec.md#47-workflows-catalog-and-workflow-detail).
- **Why.** The smallest change that answers the request: one more user file on a reviewed pattern, no database table, no new fetch, and no change to what a launch sends.
- **Pre-review.** The independent round R1 ran `security-reviewer` (changes, 0 blockers, 2 majors, 5 minors) and `ux-reviewer` (changes, 0, 4, 8); every finding was applied: the params file is treated as an import, the checks move into the core package, choosing an entry only fills the form, and the catalog is managed in a dialog on Launch ([review record](../reviews/code/P3-fu87-spec.md#round-r1-independent)).
- **Changed.** [api](../specs/api-and-data-model.md) new §5.6, §4.1 (three problem slugs), a pointer in §5; [ui-spec](../specs/ui-spec.md) new §4.7.1, a pointer in §4.6; [MVP 0.0.1](../specs/mvp-0.0.1.md) (one row); [review record](../reviews/code/P3-fu87-spec.md).
- **Build.** FU-P3-87a to -87e, one P3 batch, server first ([inbox #147](../reviews/inbox.md#147-assumed-minimal-pipeline-catalog-in-001-fu-p3-87)).
- **[to be validated].** Whether the EMBL login nodes reach GitHub for a catalog entry's repository (site-dependent, as ui-spec §4.7 says); nothing else in this design rests on an external tool's behaviour.

## 2026-11-10 — Run resources and an extra config file (FU-P3-110, assumed)

- **Context.** Thomas's UI feedback of 2026-11-09 ([inbox #146](../reviews/inbox.md#146-assumed-thomass-ui-feedback-of-2026-11-09-fu-p3-109-to-fu-p3-113) item 5): "Resources, spec first. 0.0.1 adds, beside the time limit, default resources (CPUs, memory, time) and one extra config file per run ..., shown in the summary and kept with the run; per-process or per-rule editing in the form is 0.0.2. Security review on the file path." Today resources come only from the pipeline and the environment ([api §5.4](../specs/api-and-data-model.md#54-environments-001)).
- **Decided (assumed — pending Thomas, [inbox #151](../reviews/inbox.md#151-assumed-run-resources-and-an-extra-config-file-fu-p3-110); standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):**
    - `POST /runs` takes `default_resources: {cpus, mem_mib, time_min}` (the units and bounds of environments), replacing the environment's value per key for the run: Nextflow generic `process` settings in `.spectio/spectio.config`, Snakemake `--default-resources` (no CPUs on Snakemake, which takes them from threads; refused with a Snakemake profile; within a `local` environment's caps). A process or rule that sets its own keeps it ([api §5.7](../specs/api-and-data-model.md#57-run-resources-and-an-extra-config-file-001)).
    - `POST /runs` takes `config_file`, an absolute path under the user's home or the pipeline's directory, walked with `O_NOFOLLOW`, the file owned by the user, the root and the directories after it by the user or root, none writable by group or others, at most 256 KiB, read once at launch and kept with its SHA-256 in the run's `.spectio/` (the command row drops the bytes once answered: the file may hold credentials); the engine gets only the copy (Nextflow `-c <copy>,spectio.config`; Snakemake `--configfile <copy> params.json`, YTE refused). Spectio never runs it; a Nextflow config runs as the user inside the engine, as the pipeline's own config does ([dev-env §15.3 req. 20](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts)).
    - Launch shows two rows in "Where it runs", two summary lines, and Run detail two facts with a view of the kept file ([ui-spec §4.6](../specs/ui-spec.md#46-launch-and-relaunch), note of 2026-11-10).
    - Not in 0.0.1: per-process or per-rule values (0.0.2), a Snakemake profile file, group-shared roots.
- **Why.** The smallest change that answers the request on the reviewed patterns of environments and the catalog: typed values through the head script's existing generators, and one file read with the walk the server already uses, kept so the run can be reproduced.
- **Changed.** [api](../specs/api-and-data-model.md) new §5.7, a pointer in §5.2; [ui-spec](../specs/ui-spec.md) a note in §4.6; [dev-env](../specs/dev-environment-and-testing.md) §15.3 req. 20; [MVP 0.0.1](../specs/mvp-0.0.1.md) (one row); [inbox #151](../reviews/inbox.md#151-assumed-run-resources-and-an-extra-config-file-fu-p3-110).
- **Build.** FU-P3-110a to -110d, one P3 batch after FU-P3-87, server first, security review on a and b.
- **[to be validated].** That the later file of Nextflow's `-c` list wins; the `sbatch` options Nextflow writes for `cpus`, `memory` and `time`; that Nextflow's local executor and Snakemake refuse a task above the caps; that Snakemake's local execution does not enforce `runtime`; that a `-c` `process.*` replaces nf-core's `base.config` defaults but not its labels (nf-core/rnaseq).

## 2026-11-10 — Feature-sized tasks and fewer gates per credit (Thomas)

- **Context.** Thomas: the autopilot ships too few features for the credits spent. An outside audit (journal, `costs.jsonl`, git history from 10-29 to 11-10) measured 155 PRs for 82 code PRs, 41 promotions, 237 of 450 commits for journal, cost and state, features split into 6 to 12 PRs each (FU-P3-86, -102), and a median cost of $18 per lean task with a fixed loop of review, docs and bookkeeping. CI (about 5 minutes) was not the bottleneck. Thomas's answers, 2026-11-10: more features per session and per week; runs follow his credits, not around the clock; gates are Claude's call by good sense; cut test, CI and docs time; no pause between waves.
- **Decided (Thomas, gates chosen by Claude on his delegation):** [autopilot §14](../playbooks/autopilot.md#14-feature-sized-tasks-fewer-gates-per-credit-thomas-2026-11-10): a task is a feature slice of up to about 800 lines; up to 4 tasks in flight; a fix round only for blockers and majors, a verify check after a blocker or any security finding; per task only the review record and PR body; Progress sections per batch; figure and `doc-reviewer` per milestone; promotion once per run or at a milestone end; bookkeeping once per batch; inbox only for real questions; minors folded into the next task on the same module; waves chain; `ci.yml` skips the code jobs on docs-only PRs.
- **Kept:** `code-reviewer` on every task; `security-reviewer` on sensitive paths; test-first builds; the full CI on code PRs and on `main`; the human gates of `pipeline.yaml`.
- **Changed.** [autopilot.md](../playbooks/autopilot.md) new §14 and notes in §11 and §13; [documentation-system §3.5](../specs/documentation-system.md#35-docs-per-batch-of-p3-tasks-thomas-2026-11-04); `.claude/skills/autopilot/SKILL.md` §4b; `tools/autopilot/lean/p3-lean.js`, `p3-batch.js` and README; `.github/workflows/ci.yml`; `CLAUDE.md`.
- **To check after two runs.** Features merged per run and cost per feature (`costs.jsonl`, by kind), against the 11-10 run.

## 2026-11-11 — 0.0.2 work on its own branch, and pipeline version detection (assumed)

- **Context.** Thomas, 2026-11-11, asked how pipeline and module versions are handled and updated, and for a long plan of steps; 0.0.1 is not released, FU-P3-105 is 0.0.2. A Git revision is fetched once and never again (`api/workflows.py:177-194`); nothing detects a newer version.
- **Decided (assumed — pending Thomas, [inbox #152](../reviews/inbox.md#152-assumed-002-work-on-its-own-branch-and-pipeline-version-detection-2026-11-11)):** 0.0.2 is built on `autopilot/next-0.0.2`, merged into integration after the 0.0.1 release; 0.0.2 records the resolved commit of every Git revision and checks for a newer tag or a moved branch on Load with one `git ls-remote`; the module session (#161) is told the same.
- **Why.** Keeps 0.0.1's promotion clean; makes a run's pipeline version reproducible and an update visible at the point of launch, with one bounded call.
- **Changed.** [inbox #152](../reviews/inbox.md#152-assumed-002-work-on-its-own-branch-and-pipeline-version-detection-2026-11-11). Specs change at the build (api §5.3, ui-spec §4.6).
- **[to be validated].** `git ls-remote` through the sites' proxies.

## 2026-11-11 — UI design system and the notifications panel (assumed)

- **Context.** Thomas, 2026-11-11: "There is real UI work to redo. Many inconsistencies, bad placements of icons, buttons, etc. For example the notification bar/column is not modern at all. […] I really want everything coherent and consistent." An audit of the built app ([review record](../reviews/ui-audit-2026-11-11.md), 44 findings, 20 major) traced most of it to tokens that cover colour only, with no spacing, radius, type or icon scale and no Mantine `components` defaults.
- **Decided (assumed — pending Thomas, [inbox #153](../reviews/inbox.md#153-assumed-ui-design-system-and-the-notifications-panel-2026-11-11); standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):**
    - Mantine 7 is kept and themed: a 4 px spacing scale, radii 4 / 8 / 12 / full, type xs 12 to xl 20 with h1 28 / h2 20 / h3 16, weights 400 / 500 / 600, and `failed` and `review` colours from the state tokens in place of Mantine's `red` ([ui-spec §12](../specs/ui-spec.md#12-design-system-2026-11-11)).
    - The own icon set stays, at one stroke (1.75) and one size per context, every path in `web/src/icons.tsx`.
    - One rule each for buttons (one filled primary per view at the right of the page head, overflow in `…`, destructive last), the page head, toolbar, card, tables and dates (relative within 7 days, then ISO), links, the focus ring and the shared states; where the audit disagreed with §2, §3.4, §4.4, §4.11 or §7, the existing spec wins (ui-spec §12.14).
    - The notifications panel becomes a Popover under the bell on desktop and a bottom Drawer on the phone, with All / Unread, day groups and state-tiled rows; All / Unread and grouping are client-side, per-item read is Later, items gain `engine` and an adopted run's `at` is its end time ([api §5.9](../specs/api-and-data-model.md#59-notifications-001), amendment of 2026-11-11).
    - Built in 0.0.1, on `autopilot/integration`, as six P3 batches of the audit's 20 tasks; Catalog joins the sidebar.
- **Why.** The inconsistencies come from missing shared values, not from the library; one themed set fixes them at the source and is cheaper than a change of library or icon package.
- **Changed.** [ui-spec](../specs/ui-spec.md) new §12; [api](../specs/api-and-data-model.md) §5.9 (one dated line); [UI audit record](../reviews/ui-audit-2026-11-11.md); [inbox #153](../reviews/inbox.md#153-assumed-ui-design-system-and-the-notifications-panel-2026-11-11).
- **[to be validated].** Nothing rests on another tool's behaviour beyond Mantine 7.17.8's default sizes, read in its `styles.css` (2026-11-11).

## 2026-11-11 — Public docs site: product pages only (Thomas)

- **Context.** Thomas, 2026-11-11: "The docs look completely outdated — why? Review the roadmap. 'What ships in the first version', 'Developer' etc. are far too complex: keep them hidden or on a separate branch, not in the build. Review the whole doc. How far are we from 0.0.1?" The public pages were written in the design phase and not updated once code was built: they said "in design", described gates, Kubernetes and a depictio hand-off as the product, listed CLI commands that do not exist (`spectio run launch`, `gate decide`), named a `spectio[server]` extra that the packages do not define, and 167 links pointed into the specs, the progress pages, the reviews and the research notes. The usage pages opened with "built on the integration branch" banners full of step and batch IDs.
- **Decided (Thomas).**
    - The public site is the product pages only: Home, Installation, Usage, Features, API, Roadmap, Changelog. The developer material (`docs/developer/`, `map.md`, `glossary.md`, `progress/`, `specs/`, `playbooks/`, `plans/`, `reviews/`, `decisions/`, `research/`) stays in the repository and leaves the public build through `exclude_docs` in `mkdocs.yml`.
    - `mkdocs.dev.yml` inherits `mkdocs.yml`, keeps only the original exclusions and carries the Developer navigation, so `mkdocs build --strict -f mkdocs.dev.yml` builds the full site locally.
    - No public page links into a developer page, in Markdown or HTML, including the footer. The progress strip leaves the home page and the roadmap. The usage pages say what a feature does, not how it was built.
    - The pages say what is true today: 0.0.1 is built on the integration branch and not released; SLURM (through a login node, on a Unix socket on shared hosts) and one machine; Nextflow and Snakemake; five CLI commands; a REST API under `/api/v1` with SSE. Gates, Kubernetes, the depictio hand-off, administration, webhooks and robot tokens are labelled "later". The roadmap is one short page without wave jargon.
- **Why.** A visitor came to the site for the product and met the build process; a user page that cites inbox numbers and FU-P3 IDs, or promises a CLI that does not exist, costs trust. Keeping the developer pages out of the public build, not out of the repository, keeps the specs, the progress pages and their reviews as they are.
- **Changed.** [documentation system §1 and §2](../specs/documentation-system.md#1-site-structure) (two builds, the landing page, the check); `mkdocs.yml`, new `mkdocs.dev.yml`; `overrides/main.html` (licence text, no map link); `hooks/progress.py` (a comment: no Progress section, no change); `tools/docs/check.py` and its tests (it builds both configurations and skips pages that `exclude_docs` leaves out); the public pages `docs/index.md`, `installation`, `usage`, `features`, `api`, `roadmap`, `changelog`.
- **CI.** `tools/docs/check.py`, which the docs gate runs, now builds the public and the developer configuration, each with `--strict`. The plain `mkdocs build --strict` steps of `.github/workflows/docs.yml` and `previews.yml` build the public site only, so the previews show only the product pages. Building or deploying the developer site in CI needs a `.github/workflows` change, which waits for Thomas.
- **[to be validated].** That a checkout (`uv sync`, the built screens, `spectio init`, `spectio serve`) is an install route for people who are not developers: the installation page gives the steps and says so. Screenshots that still show the older UI are retaken in a separate step.

## 2026-11-11 — Workflow graph: exploded jobs, fold, marks, links and code (#160, Thomas)

Thomas asked for parity with MetroFlow's viewer (2026-11-11). Decided: the Jobs level is one node per job, named by its key (Nextflow tag or Snakemake wildcards); double-click folds and unfolds a subworkflow or stage; nodes carry checkpoint, temp, condition, retried and cached marks; edges open a sheet that says what they carry (files for Snakemake, channels for Nextflow); a code card reads a process or rule definition through a new confined route, `GET /workflows:source`, which takes a name, never a path; the graph exports to standalone HTML. Spectio's renderer stays its own (React Flow + dagre); MetroFlow and BioFlow-Insight are MIT but none of their code is copied into the product. Owners: [ui-spec §4.14](../specs/ui-spec.md#414-workflow-graph-002-flag-graph_view), [api §5.11](../specs/api-and-data-model.md#511-workflow-graph-002-flag-graph_view). What remains to choose: [gap analysis](../research/metroflow-gap-2026-11-11.md).

Same day, after Thomas tried it: a step's or link's details are docked beside the map instead of a drawer over it; fold is a visible button on each node; kinds, marks and actions get line icons; a step's links read as "files from X" or "channel to Y"; folding no longer scrolls the page to the top.

## 2026-11-11 — Workflow graph: second redesign, channel files and first lines (#160, Thomas)

- **Context.** Thomas, 2026-11-11, after trying the graph: light icons in the panel; a better fold control; nicer badges; Metro unclear and Compact not compact enough; compact Fold / Before / After; a stronger highlight of what is open; visual inputs and outputs instead of words; previews that work (but none for BAM or large binaries); a collapsible legend; CPU and memory as efficiency ratios; the channel panel "à revoir"; then "why are files not listed when I click a channel?" and "test Snakemake too".
- **Decided (Claude, on Thomas's request; ui-spec [§4.14](../specs/ui-spec.md#414-workflow-graph-002-flag-graph_view)):** round −/+ fold button; round mark badges; a spotlight of the open step or link and its neighbours with arrows, `if` links dashed; Metro as dagre group areas; Compact as packed shelves; Auto-fold and Fold all; Focus (`?focus=`) and Hide (`?hide=`); full screen and Copy PNG; a collapsible legend; the panel with a header tile, a hero row, a segmented action bar, a links diagram, efficiency gauges and file cards with first lines.
- **Decided (server; api [§5.11](../specs/api-and-data-model.md#511-workflow-graph-002-flag-graph_view)):** outputs carry `size` and `work_path`; Nextflow outputs also list the unpublished files at the top of each task's work directory (`root: work`), since a channel's content is mostly never published; a new `outputs:head` route returns the first lines (gzip inflated, capped), read only through the Results and workdir routes' trees (`Where`, `TaskDir`), so dev-env §15.3 req. 13 and 14 apply (SEC-160-04 to -06, -09, -10).
- **Then (Thomas, 2026-11-11, third pass):** folding one group keeps the zoom and the group's place; in Metro the fold button is on the group's area, not on each step; badges explain themselves on hover and in words on focus; a link shows the channel type or files each side's code declares; a step listed in a group's panel opens in place; jobs keep their step's checkpoint, temp and `if` marks; "retried" is explained, and a step's retried jobs are listed under Executions, each opening its attempts.
- **Then (Thomas, fourth pass):** Escape and a click on the empty map reset to the plain map; Layered top-down and left-right draw subworkflows and stages as foldable areas too; a link's declared channel types are a small aligned table (name, kind, value).
- **Then (Thomas, fifth pass):** tooltips on steps, links and group names (also on keyboard focus for steps); parameters as an aligned table with their kind; the colour modes per job at the Jobs level, scaled within each step, with jobs at least 2× off their step's median outlined.
- **Then (Thomas, sixth pass):** step, group and link cards drawn over the whole map (no step covers them), lighter and coloured; a compact toolbar (inline labels, an Export menu), the legend and notes over the map, the map filling the window; a fit button that reads as live and fits at once; a resizable details panel with separators, the code once and open, light icon buttons to a step's jobs and Tasks; a more visual job panel (key chips, gauges, a bar per job of its step with the median and outliers); a group's name opens its details; parameters one per row, the name on its own line.
- **Not done yet:** a subworkflow card (R5), grouping by condition (R10), stable positions while live (I1), the Launch map from the last run (I3), evaluating conditions (I4), a static estimate for runs (I5), channel names (I7).

## 2026-11-10 — Workflow graph in 0.0.2 behind a flag (#160, Thomas)

- **Context.** Issue [#160](https://github.com/spectio-org/spectio/issues/160) asks for a MetroFlow-style explorable workflow map. Thomas, 2026-11-10, asked for: an interactive graph; views by subworkflow or Spectio stage, by process, and split into all jobs; dynamic layouts; search; parameters and outputs viewed live. His extras were the critical path and heatmap, a diff of runs on the graph, file lineage, and replay with a minimap. Also from him: fork MetroFlow first, then analyse, then implement; pick the renderer after the spike; build in 0.0.2 behind a flag.
- **Spike** ([note](../research/spike-metroflow-2026-11-10.md)):
  - BioFlow-Insight is MIT and has been vendored to `spikes/metroflow/upstream/`.
  - The MetroFlow renderer is in a private repository.
  - BioFlow-Insight reads Nextflow only. Its static edges can contain cycles (nf-core/fetchngs).
- **Decided:**
  - Spectio's own engine-neutral graph document ([api §5.11](../specs/api-and-data-model.md#511-workflow-graph-002-flag-graph_view)) and its own renderer, React Flow + dagre (both MIT) ([ui-spec §4.14](../specs/ui-spec.md#414-workflow-graph-002-flag-graph_view)).
  - Producers, from most to least trusted: the Nextflow runtime DAG from `nf-spectio` `onFlowBegin`, the Snakemake rule graph, BioFlow-Insight as an optional extra, and stages only.
  - The flag is `graph_view` and is off by default.
  - Code is never sent to the hosted BioFlow-Insight.
- **Changed.** [api §5.11](../specs/api-and-data-model.md#511-workflow-graph-002-flag-graph_view), [ui-spec §4.14](../specs/ui-spec.md#414-workflow-graph-002-flag-graph_view), [dev environment §15.1](../specs/dev-environment-and-testing.md) (Visualisation row).
- **Open.** Ask the MetroFlow authors about the renderer's licence. Measure BioFlow-Insight at nf-core scale (rnaseq). OME-NGFF badges on imaging nodes ([#246](https://github.com/spectio-org/spectio/issues/246)).


## 2026-11-11 — A shorter Developer menu and Progress page (Thomas)

- **Context:** Thomas found Developer > Progress still too long and too technical, with too much information, and asked to remove the inbox and similar pages from it.
- **Decision:** the Developer menu has four entries: an overview, Progress, Specifications (the [documentation map](../map.md)) and the decision log. Every spec, the glossary, playbooks, reviews (with the inbox) and research notes stay published and are reached from the documentation map and the pages that cite them. The Progress index shows one folded line per wave (short title and steps done, then its pages, with no step ids or names; the landing strip uses the same short titles), in place of the table of every step and the list of steps outside the pipeline ([documentation system §1, §3.2](../specs/documentation-system.md#1-site-structure)).
- **Consequence:** `hooks/progress.py` renders the new sections from the same data; `tools/docs/check.py` looks for their marker.

## 2026-11-11 — Design records leave the docs site; Depictio, LabID and AI agents pages

- **Context:** the Developer section was still far too long: not everything belongs in the published docs. Depictio should be written with its capital and shown with its logo; LabID and AI agents had no page.
- **Decision:** the site publishes the user pages, Progress (one page with the wave strip) and a short Developer overview. Specifications, the decision log, reviews with the inbox, research, playbooks, plans, the Progress step pages and the documentation map stay in the repository, out of the build; links to them from published pages go to GitHub (`hooks/internal.py`, [documentation system §1](../specs/documentation-system.md#1-site-structure)). Published pages write "Depictio"; the Depictio page shows its wordmark, taken from the Depictio repository (MIT, `depictio/api/static_assets/images/logos/logo.png` at `ad38945`), with a white-text copy for the dark scheme. New Features pages: LabID and AI agents, written from the owning specs.
- **Consequence:** the footer links the roadmap instead of the documentation map, and the repository link points to `spectio-org/spectio`.
## 2026-11-10 — Runs that target one module or one rule (0.0.2, behind a flag, #161)

- **Context.** Issue [#161](https://github.com/spectio-org/spectio/issues/161): Nextflow 26.04 added `nextflow module run`, which runs one module with no wrapper pipeline, and Snakemake can run one rule target. Spectio assumed a run is a whole pipeline (identity, Summary, Launch). Decisions of Thomas, 2026-11-08 (in the issue): Snakemake "single module" is a rule target, not the `module:` directive; not in 0.0.1; launching from the UI is in scope. Thomas, 2026-11-10: in the 0.0.2 plan behind a feature flag, capture and launch both, built to code with tests.
- **Spike.** [spike module-run](../research/spike-module-run-2026-11-10.md): `module run` loads nf-spectio from `NXF_PLUGINS_DEFAULT` and `-plugins`, fires the usual events, writes the trace, has a run name and session, and has no manifest or commit; a registry module installs into `./modules/` with a checksum in `.module-info`; `-params-file` carries the inputs. On Snakemake 9.27.1 a rule target and `--until` plan the same jobs, and `--allowed-rules` does not prune a DAG with a checkpoint.
- **Decided (Thomas for scope; the design assumed — standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):**
    - An optional run `target` (`kind` module, rule or file; `name`; `version`; `hash`; `source`; `path`; `flag`; `more`) on the run and in the API ([api §5.10](../specs/api-and-data-model.md#510-run-target-one-module-or-one-rule-002)); `null` is the whole pipeline.
    - `[features] single_target` (default off) gates the launch side; targets the bridges report are always stored and shown.
    - Registry modules: namespace allow-list `[features] module_namespaces` (default `nf-core`), version always given and never `latest`, the checksum captured after install, shown, and compared with earlier runs of the same version.
    - Launch: `nextflow module run <name> -version <v>` (or an absolute local path) with the head's usual `-params-file`, `-c`, `-work-dir`, `-profile`; Snakemake, the rule as a positional target. A target run has no stages and no gates, and the head refuses stop flags in `extra_args` beside a target, so it never meets the gates' `--until`.
    - Capture: `onFlowCreate.target` from nf-spectio, `workflow_started.target` from the Snakemake logger ([architecture §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal), note 2026-11-10). A terminal module run is keyed by the module, the 0.0.2 form of Discovered workflows.
    - Screens: the header line, a runs-list filter, the single-process Summary, the "Outside the target (n rules)" group and the Launch mode with `nextflow module view` inputs and the `--list-rules` and dry-run preview ([ui-spec §4.15](../specs/ui-spec.md#415-runs-that-target-one-module-or-one-rule-002)).
    - Compatible with #160: one node for a module run, the target's sub-graph for a Snakemake target run.
- **Why.** The smallest change that keeps today's runs unchanged: one nullable column, one optional body field, one inspect route, and the head script's existing generators.
- **Changed.** [api](../specs/api-and-data-model.md) new §5.10, a `runs.target` row in §7, a slug in §4.1, a note in §14.1; [ui-spec](../specs/ui-spec.md) new §4.15, a note in §6; [architecture §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal); [dev-env §15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) (one row); [research note](../research/spike-module-run-2026-11-10.md).
- **[to be validated].** `module run` on Nextflow 25.x (expected absent); a workflow-kind module; what `module run` with no version downloads; whether the registry serves a checksum before install; registry reachability from HPC nodes; the engine log of a terminal module run (`.module.log`).

## 2026-11-11 — Single-target runs: clearer screens (Thomas, #161)

- **Context.** Thomas found the first screens of single-target runs ([2026-11-10](#2026-11-10-runs-that-target-one-module-or-one-rule-002-behind-a-flag-161)) "pas assez intuitif et joli", and asked for distinctions in the runs list. Mockups were shown in this session and approved on 2026-11-11 ("Me parait bon, continue").
- **Decided (Thomas; details assumed under the standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):**
    - One scope colour code: grey pipeline, accent module, sky rule or file, always with the word.
    - Runs list: a Scope column and Scope segmented buttons replace the target line and the `<select>`; a "checksum changed" chip.
    - Run header: the target as one badge; a changed checksum is a titled warning.
    - Rule run: the steps to the target and the rules not needed replace the "Outside the target" fold. Module run: the processes table stays, with no ring.
    - Launch: the same page, with "What to run" cards, a kind choice, a rule grid and a "What will run" strip.
    - A module run takes no extra config file.
    - A newer registry version is shown later, not in 0.0.2.
- **Changed.** [ui-spec §4.15](../specs/ui-spec.md#415-runs-that-target-one-module-or-one-rule-002); [api §5.10](../specs/api-and-data-model.md#510-run-target-one-module-or-one-rule-002) (no `config_file` for a module, the template's fields, newer version later).

## 2026-11-17 — picomatch advisory accepted for the web dev tooling

- **Context.** On 2026-11-17 osv-scanner started reporting GHSA-fc5q-39xc-vjpf (CVSS 8.7) against `picomatch` 4.0.7 in `web/package-lock.json`, and no fixed version exists yet. The security audit is a dependency of `ci-ok`, so every PR was red.
- **Decided (Thomas, 2026-11-17: "oui 1").** The advisory is ignored in a new `web/osv-scanner.toml`, with one entry that expires on 2027-02-17. It follows the pattern of `engine-bridges/nf-spectio/gradle/osv-scanner.toml`.
- **Why.** `picomatch` is dev-only (`"dev": true` in the lockfile). Vite and Vitest use it to match globs from our own config, on the build machine and in CI, and it is not in the shipped web bundle.
- **Revisit.** Remove the entry and update the lockfile as soon as a fixed `picomatch` is released, or earlier if it stops being dev-only.
- **[to be validated].** The nature of the advisory was not read.

## 2026-11-23 — 0.0.1-rc1: scope, campaign and pre-release (Thomas)

- **Decided (Thomas, 2026-11-23):**
    - A full test campaign, then `0.0.1-rc1` as a GitHub pre-release and on PyPI as `0.0.1rc1`. No tag while a cell of `docs/reviews/RC1-acceptance.md` is FAIL.
    - #156 enters the RC: accounting detection for the Snakemake status command (FU-P3-106b) and the stall check for jobs gone from `squeue` and `sacct` (FU-P3-126).
    - The `DRAWINGS` allowlist of `web/src/icons.test.tsx` (#303) is accepted.
    - Old PRs: #1 closed (already covered by `docs.yml` with full history), #187 redone as #314 on the current integration branch (a workflow change, so it waits for Thomas), #111 deferred until after the RC, #162 left to Thomas.
    - The session may merge #164 and #313 (workflow changes) once green.
    - Next to the RC, three evaluations become issues after a fact-check: Bilayers and Fractal, custom tools as modules, and the metro-map graph view.
- **Out of scope for the RC:** `next-0.0.2`, #251 and #255 behind their flags, the #111 demo.
- **Changed.** [inbox #121, #122, #157](../reviews/inbox.md); [roadmap](../roadmap/index.md) at the release step.


## 2026-11-23 — Snakemake's SLURM status command from the site's accounting, in 0.0.1-rc1 (Thomas, #156)

- **Context.** On a SLURM site without `slurmdbd`, the Snakemake SLURM plugin 2.8.0 still queries `sacct`, which fails, and the run hangs ([inbox #156](../reviews/inbox.md#156-assumed-a-slurm-site-without-accounting-and-a-run-whose-jobs-left-the-queue-task-22-2026-11-18)). Choice (1a) had been assumed for after 0.0.1.
- **Decided (Thomas, 2026-11-23).** (1a) is in 0.0.1-rc1: the server reads `AccountingStorageType` from `scontrol show config` once per process and passes `--slurm-status-command squeue` (off) or `sacct` (on) to Snakemake SLURM launches; the user's own flag wins; unknown keeps the plugin's default. `spectio doctor` shows the result.
- **Changed.** [schedulers-and-monitoring §3.8](../specs/schedulers-and-monitoring.md#38-slurm-query-budget); the `slurm-mini` e2e harness no longer passes `--slurm-status-command squeue` itself.

## 2026-11-23 — Stall check for SLURM jobs gone from the queue, in 0.0.1-rc1 (FU-P3-126, inbox #156, Thomas)

- **Decision.** Inbox #156 item 2 (a) moves from after 0.0.1 into 0.0.1-rc1 (Thomas, 2026-11-23). A task Spectio holds as `submitted` or `running` whose SLURM job has been in neither `squeue` nor `sacct` for 15 min (`GRACE_S`) gets a warning on its run, and `spectio doctor` reports such runs ([schedulers §3.9](../specs/schedulers-and-monitoring.md#39-jobs-gone-from-the-queue-the-stall-check)).
- **Why.** On `slurm-mini` a Snakemake run showed 12 tasks `running` for 967 s with `squeue` empty, and Spectio said nothing (PR #164).
- **Budget.** It fits §3.8: one `squeue --me --states=all` per poll cycle at most, never `-j` with a list, on a second `SacctLimiter` (for `slurmctld`) run by the accounting thread, with `sacct`'s timeout, output cap, absolute path and back-off; `sacct` asked once per job gone from `squeue`. It is the one periodic call, and it runs only while a live SLURM run was read in the last hour.
- **Order of the tools.** `squeue` first, then `sacct` only for the jobs `squeue` no longer lists: one `squeue --me` covers every job of the user, where `sacct -j` takes 100 IDs per call, and on a site without accounting only `squeue` answers.
- **[to be validated].** `MinJobAge` at EMBL (7200 s as given) and its default; `squeue --me` on EMBL's Slurm; pending array ranges.

## 2026-11-24 — Launch validates the effective parameters, not the form alone (Thomas, inbox #161)

- **Decision.** `POST /runs` validates the pipeline's parameters merged from every source (schema defaults, the pipeline's config or chosen profiles, the extra config file, the params file, the form), and the Launch form shows those values with their source. A `required` value that no source gives is refused only when every source could be read; otherwise the run starts with a warning. A module run must name each of its inputs. Owner: [api §5.12](../specs/api-and-data-model.md#512-effective-parameters-sources-prefill-and-validation-001).
- **Why.** On the EMBL login node, `nf-core/demo` with its `test` profile and the Snakemake Workflow Catalog's template were refused for values that the profile and the pipeline's `config/config.yaml` set (Thomas, 2026-11-24: "c'est très important comme problème, il faut régler ceci, à la fois pour smk & nf et pour les modules").

## 2026-11-24 — Snakemake deploys its software through conda and Apptainer, and runs with the pipeline's config (Thomas, inbox #161)

- **Decision.** Before 0.0.1 is shared, a Snakemake run launched by Spectio can use conda and Apptainer (`--software-deployment-method`, set per environment, with caches shared by every run), and finds the pipeline's own `config/` from its launch directory. Thomas: software deployment is "impératif".
- **Why.** On the EMBL login node, the Snakemake Workflow Catalog's template failed on a tool its `conda:` directive provides, and on a config key of its `config/config.yaml`, which was looked up in the launch directory.

## 2026-11-24 — A central UI for every user, one runner per user on the login node (Thomas, inbox #162)

- **Decision.** The next deployment after 0.0.1 is one central UI for all users, with sign-in through OIDC later (reusing depictio's code). Each user keeps a runner of their own on the login node. Jobs are not launched on Kubernetes for now. Both deployments must work: the server each user runs on the login node (0.0.1) stays.
- **Why.** Users should not have to deploy the server themselves, while their jobs keep running under their own account on the cluster.

## 2026-11-26 — Dev mode: features first, gates at the milestone (Thomas)

- **Decision.** Until Thomas ends it, [autopilot §15](../playbooks/autopilot.md#15-dev-mode-features-first-gates-at-the-milestone-thomas-2026-11-26) applies:
  - no code review per PR, only a security pass on sensitive paths;
  - review, simplify, full test suites and doc review once per milestone;
  - bigger lots, built by agents dedicated to their area;
  - integration PRs never wait for CI;
  - a feature is done when it works in the deployed app.
- **Why.** On 2026-11-26 a small error-message fix took four security rounds and a row-height change three review passes. Review and fix loops cost more than the code, and features moved too slowly.

## 2026-11-29 — Next wave kickoff: T2, T3 and T5 first; multi-user rules (Thomas)

- **Decision.**
  - The wave starts with T2 (MosaiCatcher), T3 (UI redesign) and T5 (multi-user). T1, T4 and T6 follow.
  - No Spectio SLURM jobs on login1 on 2026-11-30 and 2026-12-01, 9:00–18:00: MosaiCatcher measures run durations there. Minikube or local only; login1 at night or from 2026-12-02.
  - Catalog: every user adds personal entries; admins publish entries to the shared catalog.
  - Runs: private by default, visible to the user's groups once shared.
  - Groups: assigned by an admin, seeded from the cluster's UNIX groups.
- **Why.** The answers to the three open questions of [next-wave T5](../playbooks/next-wave.md#t5-multi-user-on-kubernetes-355) let the track run unattended. Group membership cannot come from EMBL OIDC, which exposes one group only.

## 2026-11-29 — Multi-user defaults taken overnight (Claude, for Thomas's review)

- **Decision.** Defaults applied while building P4 lots 1 to 5 ([plan](../plans/P4-multi-user.md)); each can be reversed:
  - an admin does not read private runs;
  - pilot users are invited: an admin creates the user by email before the first OIDC sign-in;
  - members of a shared run read it; they cannot relaunch a copy;
  - a runner's registration token comes from `SPECTIO_RUNNER_TOKEN` or a hidden prompt, never from argv;
  - a runner launches only pipelines under its `[runner] allowed_locations` (default: the user's home, `https://github.com/`, `https://git.embl.de/`);
  - the central server runs one replica on SQLite until Postgres is wired.
- **Why.** The security passes of lots 1 to 3 asked for them (route walk, token in `ps`, a compromised server launching code as the user), and the rest are the plan's defaults.

## 2026-12-01 — Profile pictures: proxied provider picture, uploads, visible to signed-in users (Claude, from Thomas's request)

- **Decision.**
  - A person's picture is an upload (PNG, JPEG or WebP, at most 1 MiB, never SVG) or the sign-in provider's `picture`, in that order; initials otherwise.
  - The server fetches the provider's picture and serves it from its own origin, so the CSP is unchanged. It fetches only from the provider's `picture_hosts` (default `*.googleusercontent.com` for Google, none for other providers), with no proxy, no redirect, a deadline, at most four fetches at once and a pinned public address.
  - Every signed-in user can read any picture; only the owner writes theirs.
- **Why.** Thomas asked for both sources. The security review (SEC-AV-01 to 06) bounded the fetch (SSRF, slow bodies, repeated fetches) and the metadata a picture can carry. Spec: [authentication-and-access.md](../specs/authentication-and-access.md) §3.1.

## 2026-12-01 — A pipeline's revision is chosen from the repository's real tags and branches (Claude, from Thomas's request)

- **Decision.** `GET /workflows:revisions?location=` lists a Git repository's tags and branches, so the Launch wizard, the Launchpad form and the pipeline's Versions tab offer them in a dropdown. The server runs one `git ls-remote` under the same hardened Git environment as a fetch, keeps the answer for five minutes per URL, and refuses a local path. A commit SHA can still be typed.
- **Why.** Typing a tag from memory is error-prone, and a branch that is fetched once and never updated (api §5) should be visible as such. Spec: [api-and-data-model.md](../specs/api-and-data-model.md), `GET /workflows:revisions`.

## 2026-12-02 — Config is text in layers; Spectio never edits a file it does not own (Thomas)

- **Decision.**
  - A run's engine configuration is a stack of whole text files in the engine's language, and the engine merges them.
  - There are three levels for users: Cluster (Engine settings), Pipeline (Run settings, up to 5 variants) and This run.
  - Spectio never edits the pipeline's files, the user's home config or a lab file. It adds its own layers on top.
    - For Snakemake, this means `--workflow-profile none`, with the pipeline's `profiles/default` re-injected first.
  - The UI shows the result first ("What the engine will use"), and a Files view with the effective config.
  - Admin rules (Free, Bounded, Locked) are checked against the engine-resolved config. A violation blocks the launch, and nothing is fixed silently.
- **Why.**
  - It is how people and Seqera Platform work. Thomas found a hybrid of form fields and files "bizarre".
  - A by-hand rerun gives the same result.
  - Every line can be traced to a file.
- **Spec:** [api-and-data-model.md §5.14](../specs/api-and-data-model.md#514-config-layers-and-admin-rules-2026-12-02).

## 2026-12-07 — Interoperability with Galaxy, Fractal and provenance exchange opened as ideas (Thomas)

- **Decision.**
  - Track T11 of the [next wave](../playbooks/next-wave.md#t11-interoperability-galaxy-as-a-backend-fractal-tasks-provenance-exchange-thomas-2026-12-07-464) and issue #464 record three directions as ideas:
    - Galaxy as a backend (Spectio submits to and follows a Galaxy server);
    - Fractal tasks run as modules;
    - Workflow Run RO-Crate exchange.
  - Nothing is researched or built until Thomas validates them.
  - Open OnDemand stays a UX reference only.
  - The Galaxy item of [inbox #17](../reviews/inbox.md) (a Galaxy adapter, answered "to rediscuss later" on 2026-10-27) is reopened for that validation.
- **Why.** More and more work goes into running Nextflow pipelines on Galaxy (the Galaxy foundry lists draft Nextflow-to-Galaxy conversions **[to be validated]**). Spectio should know how it fits next to Galaxy and Fractal before its data model sets.

## 2026-12-07 — The workflow graph is on by default (Thomas)

Thomas, reviewing the run page on minikube: the graph "doit être enabled par défaut". `server.features` now defaults to `["graph_view"]`. An empty list turns the graph off (`SPECTIO_SERVER_FEATURES=""`). This ends the "behind a flag" rule of [2026-11-10](#2026-11-10-workflow-graph-in-002-behind-a-flag-160-thomas) for the graph; the flag stays as a way to turn it off. Spec: [api §5.11](../specs/api-and-data-model.md#511-workflow-graph-002-flag-graph_view).

## 2026-12-09 — Reviews at milestones only; a UI canon and a ui-designer agent (Thomas)

- **Decided.**
  - **Reviews.** Reviewers and simplifiers run at milestones only. The lean scripts (`tools/autopilot/lean/p3-lean.js`, `p3-batch.js`) run `code-reviewer`, `security-reviewer`, `code-simplifier` and `doc-reviewer` only with `milestone: true`; `security: 'always'` still asks for one security pass. The old `.claude/workflows/p3-*.js` scripts are removed. CLAUDE.md states this rule.
  - **UI canon.** [`design/ui-canon.md`](https://github.com/spectio-org/spectio/blob/autopilot/integration/design/ui-canon.md) gathers Thomas's UI decisions: reuse what exists, harmony with depictio, the look, the patterns, the content rules, the comparison-board format and a checklist.
  - **UI agents.** The new `ui-designer` agent (Opus) draws comparison boards from the canon. `ux-reviewer` moves to Sonnet and checks a screen once, against the canon.
  - **Models.** Every other project agent runs on Sonnet.
- **Why.** Thomas wants fewer review rounds and fewer comments in all directions on UI quality: "améliorer l'efficacité de ce qui est produit pour gagner en consistance". He also wants several design options compared side by side to ease adoption, a constant look at what already exists, and harmony between Spectio and depictio.

## 2026-12-09 — Chantier order, Git fetch in central mode, the lab catalog, and two inbox answers (Thomas)

- **Decided.**
  - **Order.** Chantier A (robust launch) first, then the T5 deployment to `datasci-spectio-dev-internal`. MosaiCatcher waits for a free slot on the cluster; the T9 access design runs beside A.
  - **Git fetch in central mode.** The server refuses to fetch from private, loopback and link-local addresses, with an admin allow-list of exceptions. It is built with the T5 deployment, not with A.
  - **Lab catalog.** Registry sources are declared by the admin (shared with everyone) and by each user (personal). Tokens for private sources live in the T8 connections. WorkflowHub comes later, after the lab catalog.
  - **Inbox #160.** Today's routes (`GET /workflows:inspect`, `/catalog`) are documented now; the register and params routes, with user-scoped tokens, come in 0.0.2 with T6.
  - **Inbox #164.** The multi-user mode is named `central`.
  - **ux-reviewer back on Opus**, with `ui-designer`; the entry above moved it to Sonnet by mistake (CLAUDE.md, usage and cost).
- **Why.** The launch problems found by the corpus and MosaiCatcher (a one-minute `POST /runs`, submodules, `.tests`) block release criteria 1 and 3 more than the deployment does. A central server that fetches any URL could reach internal services, so the fetch rule comes with the first shared deployment.
- **Source:** the [Spectio roadmap of 2026-12-09](../playbooks/next-wave.md) and the session brief of the same day.

## 2026-12-09 — T9 access levels: a group tutor first, simple (Thomas)

- **Decided.**
  - A permanent `tutor` role per group, which reads every run of the group's members: metadata, logs, the work directory and results.
  - The instance roles stay `user` and `admin`.
  - There is no "Ask for help" to start with.
  - The tutor only reads. Duplicating a run under the tutor's own UNIX account is to be evaluated.
  - Grants are shaped for projects later.
  - What IT sees, and the audit view, are to be rediscussed; today's rules stay.
- **Why.** Thomas: "simple pour démarrer", for the concept and the UI.
- **Note:** [access-levels-2026-12-09.md §12](../research/access-levels-2026-12-09.md#12-thomass-answers-2026-12-09).

## 2026-12-10 — Per-user image cache and sequential pre-pull (Thomas)

- **Decided.**
  - Apptainer images go into a per-user cache: `/scratch/$USER/.spectio/images` by default, which an environment variable can change.
  - A Nextflow head pulls the pipeline's images one at a time before the engine starts.
  - A failed pull fails the run and names the image.
  - A shared read-only library, pulled by a service account, is described but not built.
- **Why.** Corpus round 4: parallel image pulls on login1 failed in `mksquashfs` (t1-issues issue 5), which blocked five nf-core pipelines.
- **Where.** [api §5.4, built 2026-12-10](../specs/api-and-data-model.md#54-environments-001).

## 2026-12-10 — T5: Git fetch guard, 7 daily backups, bootstrap link kept (Thomas)

- **Decided.**
  - In central mode the server pins the Git host's checked addresses, refuses internal ones and every redirect, and lets `ssh://` reach allow-listed hosts only. `SPECTIO_GIT_ALLOW` holds the exceptions.
  - The site keeps 7 daily backups (`SPECTIO_BACKUP_KEEP_DAILY=7`, `_WEEKLY=0`). The backup stays the pod's sidecar rather than a CronJob: the backup volume and the database volume are `ReadWriteOnce`, which a second pod could not mount on another node.
  - Until OIDC, sign-in is the existing admin bootstrap link: first admin only, single use, short-lived, `SPECTIO_BOOTSTRAP_LINK=off` once OIDC works.
- **Why.** The session brief of 2026-12-10 (T5) and the decision of 2026-12-09 on Git fetches in central mode.
- **Where.** [api §5, Imports are untrusted input](../specs/api-and-data-model.md#imports-are-untrusted-input); [Progress · T5](../progress/T5-deploy.md).

## 2026-12-10 — T5: two instances, site SSO, site details kept private (Thomas)

- **Decided.**
  - Spectio runs as two instances on the site cluster: a test instance on `:dev` and a production instance on a pinned `sha-` image.
  - Sign-in goes through the site's SSO (OIDC, the same identity provider and provider id `embl` as depictio), with no interim provider. Until it is set up, the admin bootstrap link stays on.
  - A shared OIDC library with depictio comes later, to evaluate in #365.
  - (2026-12-11) The site's overlays and infrastructure details (addresses, namespaces, quotas, storage classes) stay out of the public repository. `deploy/k8s/README.md` keeps the generic notes.
- **Why.** Thomas wants the same system as depictio, and a test instance in front of production. The repository is public.
- **Where.** `deploy/k8s/README.md`; [Progress · T5](../progress/T5-deploy.md).

## 2026-12-14 — Plan to mid-January: compatibility, simple gates, Galaxy, distillation (Thomas)

- **Decided.**
    - The four release criteria stay. Until mid-January the plan adds tracks T11 to T16.
    - **T11, any pipeline.** Any Snakemake or Nextflow pipeline and its modules must be usable: `spectio check`, the catalog corpus, pipelines from outside the catalogs, zero intrusion.
    - **T12, QC gates.** Checks on outputs in YAML, from MultiQC first. Designed now, built in January.
    - **T13, SLURM.** Standard sbatch stays. slurmrestd is evaluated in a spike.
    - **T14, Galaxy.** A research note and a mini spike, for Galaxy as Spectio's backend and as its frontend.
    - **T15, adoption.** Pilot users, a maintenance page, a matrix of existing systems, and a "bring your pipeline" guide.
    - **T16, tokens.** Token efficiency first: repeated lot types are distilled into skills for Refract models (GLM, DeepSeek, Qwen, on equal terms). A lot type moves when three trials out of three pass.
    - The budget runs until it is exhausted. Work goes on through the holidays.
- **Why.**
    - People worry most about integration, adoption, compatibility with existing systems, and maintenance, and they ask "why not Galaxy?".
    - Thomas: compatibility with any pipeline decides adoption.
    - Credits must last each week.
- **Where.** [Next wave §2, T11 to T16](../playbooks/next-wave.md#t11-any-snakemake-or-nextflow-pipeline-thomas-2026-12-14-369-350-351-457); [roadmap](../roadmap/index.md).

## 2026-12-15 — Four-week goals, five release criteria, cluster span, CI at milestones (Thomas)

- **Decided.**
    - **Goals for 2026-12-16 → 2027-01-12.** Seven goals, in priority order: G1 autonomy (autopilot v2), G2 interop evaluation, G3 corpus, G4 any pipeline, G5 API + LabID + depictio flow, G6 central UI and access levels, G7 UI redesign. Only Thomas changes them. The autopilot's direction review (`steer`) measures only these goals and splits the budget by gap, with a 5 % floor per goal and G1 + G2 ≥ 50 % in the first week. The goals file is kept with the briefs, outside the repository.
    - **Five release criteria.** [Next wave §1](../playbooks/next-wave.md#1-release-criteria) adds "any pipeline works" (G4). "UI redesign done" now means every `ui-spec` page on the canon.
    - **login1.** A dated span `cluster_ok: 2026-12-16 → 2027-01-12` in the inbox replaces the per-day OK for this period. Each lot checks in shell before it starts: login-node load, at most 3 Spectio runs and 2 pre-pulls, `/scratch/tweber` only, never Thomas's own jobs. Heavy batches at night and at weekends.
    - **CI at milestones only.** Full CI and checks run at milestones, not on every lot. Lots run focused tests; `main` is promoted at milestones. The trigger cut and the red baseline are one lot ([autopilot §15](../playbooks/autopilot.md#15-dev-mode-features-first-gates-at-the-milestone-thomas-2026-11-26) item 10).
    - **Milestone = a goal reached.** The dev-mode reviews run once at each one; a final review around 2027-01-12.
    - **Briefs stay private.** The autopilot v2 lots point to briefs in the private folder beside the repository; they are not moved into `docs/` (this drops step 6 of the T17 brief).
- **Why.** The roadmap changed too often to drive a loop; fixed goals with a measure do not. CI on every step cost too much time. login1 is a shared production cluster: a span plus shell checks is safer than a daily message.
- **Where.** [Next wave §1](../playbooks/next-wave.md#1-release-criteria); [autopilot §15](../playbooks/autopilot.md#15-dev-mode-features-first-gates-at-the-milestone-thomas-2026-11-26); `CLAUDE.md` (Cluster, Dev mode); [inbox #168](../reviews/inbox.md).


## 2026-12-15 — Steering review: first admission from the queue (assumed: steering)

- **Decided.** G7-BOARD-RUNS (board options for ui-spec §4.3, the runs list) is admitted, without its `thomas` need ([inbox #171](../reviews/inbox.md)); G7-BOARD-PERFORMANCE and G7-BOARD-TARGET stay proposed. One lot was done since the last review, so one is admitted. The replay's G1-DRIVER proposal is dropped: the v2 driver landed (`aa469f54`) and its tests pass.
- **Why.** The runs list is the page the G6 pilots will use first (04–10/01), and G7 has no other lot that can start. Board lots run on Opus, so one at a time keeps G7 near its 5 % floor in week 1.
- **Where.** [Steering review 2026-12-15](../reviews/steering-2026-12-15.md).

## 2026-12-15 — First autopilot v2 run: drain the week to 95 % before the reset (Thomas)

- **Decided.** The first v2 run starts after #518, on the evening of 2026-12-15, without the supervised night first. It runs until the weekly reset (2026-12-16 14:00) and uses the week up to about 95 % (`--weekly 22` from 73 %). This overrides, for this run only, the `CLAUDE.md` rule that above 90 % of the week no new lot starts. The Refract box stays locked while the T16 overfitting measurement runs.
- **Why.** Tokens left in the week are lost at the reset. The 5 % kept are for T16's Sonnet references and Thomas's own sessions.
- **Where.** [Autopilot §16](../playbooks/autopilot.md#16-autopilot-v2-queue-driver-steering-thomas-2026-12-15); the run's log and `docs/reviews/steering-<date>.md`.

## 2026-12-15 — Steering review 2: G2 spikes, the quarantine fix and T11's landing admitted (assumed: steering)

- **Decided.** Admitted G2-SPIKE-API-TOKEN, G2-SPIKE-GALAXY and G2-SPIKE-OOD (G2 is due 2026-12-22 and needs one spike per ecosystem; the token spike also unblocks G5-SPECTIO-MINIKUBE and the G6 real smoke). Added and admitted CI-QUARANTINE (G1, inbox #172) and T11-CHECK-LAND (G4, inbox #176; it waits on the T11 pause). G5's and G6's successors stay proposed. Five admissions for four lots done: G4 is blocked, which allows one more.
- **Why.** G2 has the closest deadline and the week-1 rule asks G1 + G2 ≥ 50 %. T11-CHECK's failure is a selector that picks a macOS-incompatible test, not a fault in its work.
- **Where.** [Steering review 2026-12-15 18:55](../reviews/steering-2026-12-15-1855.md); [inbox #176, #177](../reviews/inbox.md).

## 2026-12-15 — Steering review 3: land the two blocked lots, close G2 (assumed: steering)

- **Decided.** Admitted G2-SPIKE-OOD-LAND (inbox #179 (a)), CI-QUARANTINE-LAND (inbox #178 (a), exit check pinned to `vitest --maxWorkers=3`, the setting the worker used) and G2-CLOSE (spike results into the interop note). The blocked originals stay blocked. G7 board lots wait on #180.
- **Why.** Both blocked lots finished their work and failed on check mechanics. G2 is due 2026-12-22. The weekly window is at 76 %, so every admitted lot is small (max_usd ≤ 3).
- **Where.** [Steering review 2026-12-15 20:10](../reviews/steering-2026-12-15-2010.md); [inbox #178, #179](../reviews/inbox.md).

## 2026-12-15 — Steering review 4: replace the two landing lots that could not start (assumed: steering)

- **Decided.** Rejected G2-SPIKE-OOD-LAND and CI-QUARANTINE-LAND and admitted G2-SPIKE-OOD-LAND2 and CI-QUARANTINE-LAND2 with the same briefs and exit checks, but no `branch:` field: each starts from `autopilot/integration` and merges the original lot branch first. G2-CLOSE now depends on G2-SPIKE-OOD-LAND2. T11-CHECK-LAND (paused track) lost its `branch:` the same way.
- **Why.** The driver cannot add a second worktree for a branch that the blocked lot's worktree still holds. The error was this steer's own, so the replacements do not count as new admissions.
- **Where.** [Steering review 2026-12-15 20:15](../reviews/steering-2026-12-15-2015.md); [inbox #181](../reviews/inbox.md).

## 2026-12-15 — Steering review 5: replace the two failed landing lots (assumed: steering)

- **Decided.**
  - Rejected G2-SPIKE-OOD-LAND2 and CI-QUARANTINE-LAND2, and admitted G2-SPIKE-OOD-LAND3 and CI-QUARANTINE-LAND3. Each one merges its predecessor's branch.
  - G2-SPIKE-OOD-LAND3 must write the exact `successors: none —` line.
  - CI-QUARANTINE-LAND3 de-flakes the load-sensitive web tests with per-test timeouts: no retry, no skip, `--maxWorkers=2`.
  - G2-CLOSE now depends on G2-SPIKE-OOD-LAND3.
- **Why.** Both predecessors did their work and failed only driver checks: an ambiguous steer brief, and vitest under Mac load. Without them, G2 and G1 stay blocked.
- **Where.** [Steering review 2026-12-15 20:30](../reviews/steering-2026-12-15-2030.md); [inbox #182, #183, #184](../reviews/inbox.md).

## 2026-12-15 — Steering review 6: land T11, fix the driver's check mechanics, admit the G2 spec lots (assumed: steering)

- **Decided.**
  - Rejected T11-CHECK-LAND and admitted T11-CHECK-LAND2, which merges `lot/T11-CHECK-LAND` and renumbers its inbox entries after the highest number on `autopilot/integration`.
  - Admitted T17-DRIVER-FIX: full check log on failure (#184 b), reuse of a worktree that holds the branch (#181 b), a tolerant successors check.
  - Admitted G2-PAT-SPEC (sonnet) and G2-OOD-SPEC (`route: refract-box`, the first Refract lot, inbox #177 a).
  - Rejected G2-SPIKE-GALAXY-CRED: G2 asks one spike per ecosystem and Galaxy has one.
- **Why.** Three lots were done in the period, so three admissions, plus T11-CHECK-LAND2 for G4, which is blocked without it. Two of the six failed attempts of the day came from the successors line alone.
- **Where.** [Steering review 2026-12-15 22:25](../reviews/steering-2026-12-15-2225.md); [inbox #176, #186](../reviews/inbox.md).

## 2026-12-15 — Personal access tokens in 0.0.x: `spt_`, two scopes (assumed: steering)

- **Decided.**
  - Auth §3.2 (new): `spt_` prefix, SHA-256 at rest, scopes exactly `runs:read` and `runs:launch`, 401 / 403 / 404 behaviour, `last_used_at` written at most once a minute per token.
  - API §2 B: `service-info.auth_instructions_url` is served without auth and points to a prose page that names the bearer token and its two scopes.
- **Why.** The G2 spike launched and polled a run with scoped tokens; revocation was immediate and owner isolation held. `gates:decide` stays out until a gate-decision lot.
- **Where.** [Spike note](../research/spike-api-end-user-token-2026-12-15.md) §4–§6; lot G2-PAT-SPEC.

## 2026-12-15 — Steering 22:40: three G4 lots admitted, the first runner lot routed to Refract (assumed: steering)

- **Decided.**
  - Admitted G4-CHECKREPORT-CATALOGS (exit check narrowed to its two test files), T11-WIRE (API test in its own file, no `-k` filter) and T11-CORES (`route: refract-box`, `server-api-slice` skill).
  - Left proposed: T11-LINT, the three G5 lots, G6-RESTORE-DRILL and the G7 lots.
- **Why.** Four lots were done in the period, all on the first try. G4 is the largest open gap that no gate blocks: the corpus report exists (18 of 23 ready with no overlay) but the catalogs and the CLI `check` do not. G1's Refract share is still 0 %, and T11-CORES is the first admitted lot whose type has a routed skill.
- **Where.** [Steering review 2026-12-15 22:40](../reviews/steering-2026-12-15-2240.md).

## 2026-12-15 — Open OnDemand modes written into the specs (G2-OOD-SPEC)

- **Decided.**
  - I5 (manifest link) and I6 (Batch Connect `basic` app, `/rnode` or `/node`) are supported; I6b (Passenger) is no-go.
  - I6 has five conditions: base path or relative links, trailing-slash redirect, the head is a scheduler job, own sign-in (never trust `X-Forwarded-User`, never log `Cookie`), site `host_regex`.
- **Why.** The spike ran both modes on the OOD demo container. The proxy path works; absolute paths and a detached head do not.
- **Where.** [schedulers §6.2](../specs/schedulers-and-monitoring.md), [ui-spec §1](../specs/ui-spec.md) item 7, [spike](../research/spike-ood-batch-connect-2026-12-15.md).

## 2026-12-15 — Steering 23:05: T11-WIRE landed by a one-link fix, Refract routing made real (assumed: steering)

- **Decided.**
  - New and admitted: T11-WIRE-FIX (continues on `lot/T11-WIRE`, fixes the one anchor the strict docs build rejects) and T17-REFRACT-ROUTE (a `route: refract-box` lot is told to dispatch through `refract-dispatch`, and the journal records the route actually used).
  - Left proposed: T11-LINT, the three G5 lots, G6-RESTORE-DRILL and the G7 lots.
- **Why.** Two lots were done in the period. T11-WIRE's code and tests pass; only a link anchor failed, twice. G1's Refract share is 0 of 24 lots: G2-OOD-SPEC carried `route: refract-box` and still ran as a plain Sonnet session, because nothing in the driver or the lot prompt names the skill.
- **Where.** [Steering review 2026-12-15 23:05](../reviews/steering-2026-12-15-2305.md).

## 2026-12-15 — Steering 23:10: G5's first lot admitted for week 2 (assumed: steering)

- **Decided.** Admitted G5-LABID-LOCAL (local LabID replaces the LabID stub of the G5 demo, `route: sonnet`, max $12). Nothing else changed: T11-WIRE-FIX and T11-CORES stay admitted and run once the driver lifts the T11 pause.
- **Why.** One lot was done in the period (T17-REFRACT-ROUTE), so one admission. G5 is a week-2 goal (from 12-16) with no lot ever run; G2 has nothing left to run, and G3 waits on `manual: T1`.
- **Where.** [Steering review 2026-12-15 23:10](../reviews/steering-2026-12-15-2310.md).

## 2026-12-15 — Steering 23:15: full disk stops G5; no admission (assumed: steering)

- **Decided.** No lot admitted. Added G5-LABID-LOCAL-RESUME (`proposed`, `branch: lot/G5-LABID-LOCAL`, disk check first). G5-DEPICTIO-TEMPLATE's exit check now greps for `--depictio-local` first, so it cannot pass on the old stub flow.
- **Why.** The host disk is full (141 MiB free, inbox #192); G5-LABID-LOCAL was recorded `done` although it was blocked, because `g5-flow.sh` ignores unknown flags (inbox #193).
- **Where.** [Steering review 2026-12-15 23:15](../reviews/steering-2026-12-15-2315.md).

## 2026-12-16 — Steering 01:25: T11-WIRE landed, T11-LINT admitted (assumed: steering)

- **Decided.** T11-WIRE set to `rejected` (landed by T11-WIRE-FIX, 936c5ade). T11-LINT admitted, with an exit check that needs a `**Verdict:** go|no-go` line and both groups (bacass, rnaseq). The disk floor of inbox #192 now applies only to lots that pull images, build containers or boot LabID; light lots may run with at least 5 GB free.
- **Why.** Two lots finished in the period, both first try; T11-LINT is the only admissible lot not behind a Thomas gate (`manual: T1`, #180) or the disk (G5). The old check `grep -qi 'go'` matched any word containing "go".
- **Where.** [Steering review 2026-12-16 01:25](../reviews/steering-2026-12-16-0125.md).

## 2026-12-16 — Steering 01:35: T11-V1-CAUSE admitted (assumed: steering)

- **Decided.** T11-V1-CAUSE (proposed by T11-LINT, G4, `needs: cluster`) admitted. Its brief now states the login1 limits (≤ 3 runs at once, `/scratch/tweber`, no local pulls).
- **Why.** One lot done in the period (T11-LINT, first try, no-go for `check --lint`), so one admission. The `cluster_ok` span (2026-12-16 → 2027-01-12) covers it, it runs at night, and it is the only lot not behind a Thomas gate (`manual: T1`, #180, disk #192). It decides whether `check` can detect the v1 parser need statically (G4 verdict accuracy, and G3's ≥ 90 % agreement).
- **Where.** [Steering review 2026-12-16 01:35](../reviews/steering-2026-12-16-0135.md).

### 2026-12-16 Steering 01:40: no admissions, no new lots

T11-V1-CAUSE closed the T11 v1 thread (cause: runtime). No successor was proposed, and every other gap waits on Thomas (#169, #180, #192) or on the T17 pause. *assumed: steering* ([review](../reviews/steering-2026-12-16-0140.md)).

### 2026-12-16 Steering 08:37: G7-BOARD-PERFORMANCE and G7-BOARD-TARGET admitted

Nothing was ready, so the idle-run rule (ca4b9731) let steering admit up to 2 lots. The only proposed lots that are light and free of a Thomas gate were these two board-design lots. Their `needs: thomas` is dropped, as #171 recommended. The heavy G5 lots stay `proposed`: the disk has 12 GB free, below the 15 GB floor (#192). *assumed: steering* ([review](../reviews/steering-2026-12-16-0837.md)).

### 2026-12-16 Steering 09:10: G1-MEASURE and G4-BYP-GUIDE written and admitted

Two lots were done in the period (G7-BOARD-PERFORMANCE, G7-BOARD-TARGET), so two admissions. Every proposed lot waits on Thomas (#194, #195, #180, `manual: T1`) or on the host: 11 GB free (#192) and a broken Docker image store (#196). The two new lots need neither: a G1 measure script (G1 had none) and the G4 bring-your-pipeline guide. Both `route: sonnet`, as the Refract box cannot start (#196). *assumed: steering* ([review](../reviews/steering-2026-12-16-0910.md)).

### 2026-12-16 Steering 09:15: G4-CHECK-CONDA and G7-RENDER-FIX admitted

Two lots were done in the period (G1-MEASURE, G4-BYP-GUIDE), so two admissions. Docker's image store is still broken (#196) and the disk has 10 GB free (#192), so both are Docker-free and download-free. G4-CHECK-CONDA is G4-BYP-GUIDE's successor (conda-deployable pipelines read as `overlay`). G7-RENDER-FIX is new: three board lots could not run `tools/canvas/render.js` from their worktree, and every G7 build lot needs it. *assumed: steering* ([review](../reviews/steering-2026-12-16-0915.md))

### 2026-12-16 Steering 09:17: G4-NF-APPTAINER admitted

Two lots were done in the period (G4-CHECK-CONDA, G7-RENDER-FIX). One admission: G4-NF-APPTAINER, proposed by G4-CHECK-CONDA, Docker-free and download-free, with a focused exit check (`test_headscript.py`, `test_check.py`). It targets the 13 Nextflow `overlay` verdicts left by G4-CHECK-CONDA. Every other proposed lot still waits on Thomas (board picks #180, #194, #195; `manual: T1`, #169) or on the host (10 GB free, #192; Docker image store, #196). *assumed: steering*

### 2026-12-16 Steering 12:00: G4-NF-APPTAINER landed through a continuation lot

G4-NF-APPTAINER did its work (157/179 Nextflow and Snakemake pipelines ready with no overlay) but failed its exit check twice. The 4 failing tests fail on the parent commit too, and only on macOS (`/proc`, bash 3.2). Steering rejects the blocked lot and admits G4-NF-APPTAINER-LAND on the same branch. That lot adds `skipif` guards for those 4 cases, keyed on `/proc` and the bash version, and changes no assertion. This is recommendation (a) of the lot's inbox #199, applied for inbox #198. No lot was done in the period, so this uses the "nothing ready" allowance. *assumed: steering*

### 2026-12-16 Steering 12:05: G4-NF-DSL1 admitted

G4-NF-APPTAINER-LAND merged (94aa7a58): 157/179 ready with no overlay on integration, 10 of them DSL1. One lot was done in the period, so one admission: G4-NF-DSL1 (proposed by G4-NF-APPTAINER), which makes `check` flag DSL1 pipelines so the reported share matches what Nextflow 22.12+ can run. Docker-free, download-free, exit check on `test_check.py` only, which passes on macOS. Cap lowered from $3 to $2 because the weekly window is at 90 %. *assumed: steering*

### 2026-12-16 Steering 12:10: G4-INSPECT-TEST admitted

G4-NF-DSL1 merged (46154e55): `check` flags DSL1, so integration reports 147/179 ready with no overlay, 21 overlay, 11 unsupported, with no hand correction. Its handoff found `test_inspect_check.py::test_inspect_carries_the_check_report` red on integration since G4-NF-APPTAINER-LAND (`nf_old` now reads `ready`). One lot was done, so one admission: G4-INSPECT-TEST, test-only, Docker-free, $1, exit check on that one file. It keeps the milestone CI from inheriting a red test. *assumed: steering*

### 2026-12-16 Steering 12:30: nothing admitted, G4-ZERO-INTRUSION-CLOSE proposed

No lot ran since 12:15. The week window is at 90 %, so nothing is admitted until the 14:00 reset (inbox #200, *assumed: steering*). Proposed: G4-ZERO-INTRUSION-CLOSE (Sonnet, docs only), which closes `cli-and-shared-libraries.md` §7.6 for G4. Review: `docs/reviews/steering-2026-12-16-1230.md`.

### 2026-12-16 Steering 15:45: G4-ZERO-INTRUSION-CLOSE admitted

No lot ran since 13:30; nothing was ready. Thomas runs the driver with `--allow-over-90`, so the 90 % week rule does not hold for this run (inbox #200) and the five-hour window has reset. Admitted the one light lot in the queue, G4-ZERO-INTRUSION-CLOSE (Sonnet, docs only, $2). Heavy G5 lots stay parked: 10 GB free on `/`, under the 15 GB floor (#196). *assumed: steering*. Review: `docs/reviews/steering-2026-12-16-1545.md`.

### 2026-12-16 Steering 15:55: G4-ZERO-INTRUSION-LAND admitted

G4-ZERO-INTRUSION-CLOSE did its work (d0e8b560: §7.6 closed) but failed twice because its exit check ran `tools/docs/check.py` with a bare `python3` that has no pyyaml. The driver paused T11. The steer re-ran the check on the branch with `uv run --with pyyaml`: it passes. Admitted G4-ZERO-INTRUSION-LAND on the same branch, with the check fixed (Sonnet, $1). *assumed: steering*. Review: `docs/reviews/steering-2026-12-16-1555.md`.

### 2026-12-16 Steering 22:27: G5-LABID-LOCAL-RESUME admitted

Docker's image store now reads clean (0 images, `docker run` works, inbox #196 update) and 16 GB are free, which meets the 15 GB floor. Admitted the one heavy lot that was parked on #196, G5-LABID-LOCAL-RESUME (Sonnet, $10), with a disk re-check after the LabID pull added to its brief. Refract lots stay off until the student images are rebuilt. *assumed: steering*

### 2026-12-16 Steering 23:20: G5-DEPICTIO-TEMPLATE and T16-STUDENT-IMAGES admitted

G5-LABID-LOCAL-RESUME is done: `g5-flow.sh --mock --labid-local` registers the dataset and the WorkflowRun in a real local LabID. Nothing else was ready. Free disk is 166 GB and Docker answers. Two heavy lots were admitted: G5-DEPICTIO-TEMPLATE (Sonnet, $12), the next G5 stub, and the new T16-STUDENT-IMAGES (Sonnet, $3), which rebuilds the Refract student images so that `refract-box` lots can run again (G1, inbox #196). *assumed: steering*. Review: `docs/reviews/steering-2026-12-16-2320.md`.

### 2026-12-16 Steering 23:40: G5-PAT-SLICE and T2-PROGRESS-G5 admitted

G5-DEPICTIO-TEMPLATE and T16-STUDENT-IMAGES are done. The G5 demo now stubs only Spectio, and the product has no personal-token API, which G5-SPECTIO-MINIKUBE needs. Admitted the new G5-PAT-SLICE (auth §3.2, focused tests); G5-SPECTIO-MINIKUBE now depends on it. Admitted the new T2-PROGRESS-G5 on `refract-box`, the first Refract lot since the student images were rebuilt (G1). Review: `docs/reviews/steering-2026-12-16-2340.md`. *assumed: steering*

### 2026-12-16 Steering 23:48: G5-SPECTIO-MINIKUBE and G5-PAT-SPEC-SYNC admitted

G5-PAT-SLICE and T2-PROGRESS-G5 are done. With the PAT API in the product, G5-SPECTIO-MINIKUBE (the last G5 stub) was admitted, with G5-PAT-SPEC-SYNC (the #202 points into the specs). T2-PROGRESS-G5 ran on the Refract box, but the driver counts only `refract-agent` calls (inbox #203). Review: `docs/reviews/steering-2026-12-16-2348.md`. *assumed: steering*

## 2026-12-17 — PAT slice decisions written into the specs (assumed: inbox #202)

- **Decided.**
  - Auth §3.2: a token reaches the runs API only (`GET`/`HEAD` need `runs:read`, `POST /runs` needs `runs:launch`; anything else is 403 `forbidden`, `/tokens` included); a bearer never falls back to the cookie and carries no Origin, so the Origin check skips it; `POST /tokens` takes `{name, scopes, expires_in_days}` with 1 to 365 days, default 90; `token.created` and `token.revoked` are audited, and revoking twice is a 204; a disabled owner's token is a 401.
  - API §5 endpoint catalogue: the three `/tokens` routes, with their 0.0.x behaviour.
- **Why.** The first server slice (`/api/v1/tokens`, the `spt_` bearer) took these five points that §3.2 left open; the specs now say what the code does. Option (b), widening the reach, waits for a lot that needs it; option (c), an Origin on bearer writes, adds nothing.
- **Where.** Lot G5-PAT-SPEC-SYNC; code in `auth/tokens.py`, `api/tokens.py`, `auth/middleware.py`, `auth/writes.py`.

## 2026-12-17 — Steering 09:30: G5 minikube work landed without a cluster check; Refract count fixed (assumed: steering)

- **Decided.** G5-MINIKUBE-LAND admitted on `lot/G5-SPECTIO-MINIKUBE`: `up.sh` fixes, the in-session passing run recorded as a result file, and a check that boots nothing. G5-ROCRATE-ROUTE (the minikube lot's successor) admitted after it, routed to the Refract box with the `server-api-slice` skill, minikube removed from its check. T17-REFRACT-COUNT admitted: the one-line `dispatched()` fix of inbox #203.
- **Why.** G5-SPECTIO-MINIKUBE passed in its own session but its driver check re-ran `minikube start --wait=all` and timed out (inbox #204); the local-disk rule (Thomas, 2026-12-17) forbids checks that boot clusters. G1's Refract share reads 0/22 by `goal_g1.py` although one lot ran on the box.
- **Where.** [Steering review 2026-12-17 09:30](../reviews/steering-2026-12-17-0930.md).

## 2026-12-17 — Steering 09:50: the full real G5 run admitted; a Progress lot on the Refract box (assumed: steering)

- **Decided.** G5-DEMO-REAL-RERUN admitted, reshaped so that `g5-minikube.sh` passes its flags on and one run uses real Spectio, LabID and depictio, with a check that reads the result file. T2-PROGRESS-G5-2 admitted on the Refract box (skill `progress-section`).
- **Why.** The three 09:30 lots passed first try; the G5 flow now has a product RO-Crate route, and the remaining G5 gap is one run with every service real. G1's Refract share still reads 0 because the running driver predates the `dispatched()` fix.
- **Where.** [Steering review 2026-12-17 09:50](../reviews/steering-2026-12-17-0950.md).

## 2026-12-17 — Steering 10:35: G5 captures, G1 counted from run logs, T9 roles options (assumed: steering)

- **Decided.** Admitted G5-CAPTURES (proposed by G5-DEMO-REAL-RERUN; its check now runs `check.py` with pyyaml). Added G1-RUNLOG-COUNT (`goal_g1.py` counts a box dispatch from the lot's run log, not only from the journal label) and G6-ROLES-NOTE (an options note for the T9 roles; the choice stays with Thomas).
- **Why.** G5's real flow passed (10:28); the two captures are what is left of its proof. Two box runs read as 0 in G1 because the running driver predates the `dispatched()` fix. G6's roles have no spec at all, and a build cannot start before Thomas picks a model.
- **Where.** [Steering review 2026-12-17 10:35](../reviews/steering-2026-12-17-1035.md).

## 2026-12-17 — Steering 10:45: G5 reached, its milestone review; captures in the Progress page; smoke tutor step on group roles (assumed: steering)

- **Decided.** Added G5-MILESTONE-REVIEW (the once-per-milestone `review-code` pass over the G5 lots' code: PAT tokens, RO-Crate route, demo scripts), T2-PROGRESS-G5-3 (the two captures embedded in the T2 Progress page, on the Refract box) and G6-SMOKE-TUTOR (the smoke's tutor step keys on the group role decided on 2026-12-09; support and IT wait for inbox #205).
- **Why.** G5's proof is complete (all-real run plus 2 captures), so its milestone reviews are due. G1's Refract share reads 3/27 (11 %), well under 40 %; every Progress lot goes to the box. G6's smoke cannot test the tutor because it reads an instance role the decision ruled out.
- **Where.** [Steering review 2026-12-17 10:45](../reviews/steering-2026-12-17-1045.md).

## 2026-12-17 — Steering 10:55: tutor group role on the server, PAT hardening after it, T9 Progress page on the box (assumed: steering)

- **Decided.** Admitted G6-ME-GROUP-ROLES (the `tutor` group role of the 2026-12-09 decision, reported in `GET /me`; exit check strengthened to focused pytest), G5-PAT-HARDENING (the milestone review's security minors, after the G6 slice since both touch `test_authz_matrix.py`) and T9-PROGRESS-G6 (Refract box, `progress-section`).
- **Why.** G5 is reached and reviewed; G6's smoke cannot test the tutor until the server knows the role. G1's Refract share is 4/30: Progress lots go to the box, which ran end to end for the first time at 10:47.
- **Where.** [Steering review 2026-12-17 10:55](../reviews/steering-2026-12-17-1055.md).

## 2026-12-17 — Steering 11:15: land the T9 page with the right nav file, PAT hardening on the T2 page, box egress log (assumed: steering)

- **Decided.** Rejected T9-PROGRESS-G6 (its page is done on its branch; the steer's own exit check grepped `mkdocs.yml`, the public site that excludes `/progress/`, instead of `mkdocs.dev.yml`) and admitted T9-PROGRESS-G6-LAND on the same branch with the corrected check; it waits for the driver's T9 pause to expire. Admitted T2-PROGRESS-G5-4 (PAT hardening bullet on the T2 Progress page, Refract box) and T16-BOX-EGRESS-LOG (`net.sh down` creates `runs/` so the egress proof of every box lot is written). Inbox #206 closed with option (a).
- **Why.** Both failures of T9-PROGRESS-G6 came from the steer, not the box; the box wrote the page. G1's Refract share is 5/32; box lots need their egress proof to count cleanly.
- **Where.** [Steering review 2026-12-17 11:15](../reviews/steering-2026-12-17-1115.md).

## 2026-12-17 — Steering 11:20: the whole Snakemake catalog in the check report, a T11 Progress page on the box (assumed: steering)

- **Decided.** Admitted G4-SMK-CATALOG-ALL (the check report covers every standardized, released workflow of the Snakemake catalog, 193, instead of the top 60) and T11-PROGRESS-G4 (G4's Progress page, Refract box, after T9-PROGRESS-G6-LAND and the catalog lot).
- **Why.** G4 asks for the full catalogs; G1's Refract share is 7/38 by run log. The journal's "no dispatch" labels on four box lots come from a driver process that predates T17-REFRACT-COUNT; `goal_g1.py` is the measure.
- **Where.** [Steering review 2026-12-17 11:20](../reviews/steering-2026-12-17-1120.md).

## 2026-12-17 — Steering 12:00: name the cause of each Snakemake overlay in the check report (assumed: steering)

- **Decided.** Admitted G4-SMK-OVERLAY-REASON: `check` names why conda does not cover a Snakemake pipeline with no image (`module`, computed or missing include, a rule with no `conda:`/`wrapper:`), and the report groups the 66 overlays by that cause. Kept T9-PROGRESS-G6-LAND before T11-PROGRESS-G4.
- **Why.** G4 asks for a verdict with the reason; after the full catalog, 66 of 66 overlays share one undifferentiated reason. The two docs lots share nav files.
- **Where.** [Steering review 2026-12-17 12:00](../reviews/steering-2026-12-17-1200.md).

## 2026-12-17 — Steering 12:45: land the Snakemake overlay-cause split (assumed: steering)

- **Decided.** Rejected G4-SMK-OVERLAY-REASON as a queue entry (its work is done on its branch) and admitted G4-SMK-OVERLAY-REASON-LAND on the same branch, to write the missing handoff and successors file.
- **Why.** The lot's exit check passed (3 cause rows: 56 rule, 8 `module`, 2 computed include); the driver failed it only on the missing handoff and `queue.d` file. Re-running the whole lot would waste $2.
- **Where.** [Steering review 2026-12-17 12:45](../reviews/steering-2026-12-17-1245.md).

## 2026-12-17 — Steering 12:50: unblock the T11 Progress page, add the G2 Progress page (assumed: steering)

- **Decided.** T11-PROGRESS-G4 no longer depends on T9-PROGRESS-G6-LAND; G2-PROGRESS (Refract box, Progress page for the interop evaluation) admitted after it.
- **Why.** The driver keeps a track's pause file until the run ends, so the T9 land cannot run in this run; the dependency only ordered edits to the same index and nav files. Both lots raise the Refract share (G1: 18 % against 40 %).
- **Where.** [Steering review 2026-12-17 12:50](../reviews/steering-2026-12-17-1250.md).

## 2026-12-17 — Steering 14:35: verify the interop note, Progress page for the UI redesign (assumed: steering)

- **Decided.** G2-INTEROP-FACTCHECK (Sonnet) admitted: check the 15 **[to be validated]** lines of the interop note against primary sources, add §11. G7-PROGRESS (Refract box, `progress-section`) admitted: the Progress page for T3 / G7.
- **Why.** G2 asks for a sourced matrix by 12-22 and is the only ungated goal with open work; G7-PROGRESS raises the Refract share (G1: 21 % against 40 %). Both are light, on disjoint files.
- **Where.** [Steering review 2026-12-17 14:35](../reviews/steering-2026-12-17-1435.md).

## 2026-12-17 — Steering 14:45: G2 milestone review, T3 Progress table, check exit-code tests (assumed: steering)

- **Decided.** Admitted G2-MILESTONE-REVIEW (Sonnet, doc-reviewer once on the interop note, the OOD spike note and the T14 Progress page), G7-PROGRESS-FIX (Refract box, `progress-section`: rows from `docs/plans/ui-pages.md`) and G4-CHECK-EXIT-TESTS (Sonnet: tests for exit codes 1 and 2 of `spectio check`, cli §7.3).
- **Why.** G2 is reached and a milestone gets its review once; the T3 page left 12 rows "unknown" that G7-PAGES already answered; G4 lists tests for the check exit codes as a deliverable. Nothing else was ready; three light lots on disjoint files.
- **Where.** [Steering review 2026-12-17 14:45](../reviews/steering-2026-12-17-1445.md).

## 2026-12-17 — Steering 15:00: capability-list board, AG Grid audit, T11 exit codes (assumed: steering)

- **Decided.** Admitted G4-BOARD-CAPABILITIES (Opus, ui-designer: comparison board for the `spectio check` capability list, one pick added for Thomas), G7-TABLES-AUDIT (Sonnet: count the tables not yet in AG Grid, ui-spec §4.13) and T11-PROGRESS-EXITCODES (Refract box, `progress-section`).
- **Why.** G4's UI deliverable has no board; G7's measure has an open fact on §4.13; the T11 Progress page omits the exit-code tests that landed in `b97f7097`. Three lots done, three admitted, all light and on disjoint files.
- **Where.** [Steering review 2026-12-17 15:00](../reviews/steering-2026-12-17-1500.md).

## 2026-12-17 — Steering 15:10: land the capability board, T3 page gets the table counts (assumed: steering)

- **Decided.** Rejected G4-BOARD-CAPABILITIES as landed-by-successor and admitted G4-BOARD-CAPABILITIES-LAND (Sonnet, same branch: replace the out-of-docs link in inbox #208 with a code path). Admitted T3-PROGRESS-TABLES (Refract box, `progress-section`). No new board drawn: five board picks are already open this week (#180, #194, #195, #197, #208), under Thomas's six.
- **Why.** The board lot passed its exit check and failed only the driver's `mkdocs build --strict` gate; the T3 Progress page still says the 4.13 table count is unknown after G7-TABLES-AUDIT counted it. Two lots done, two admitted, both light and on disjoint files.
- **Where.** [Steering review 2026-12-17 15:10](../reviews/steering-2026-12-17-1510.md).

## 2026-12-17 — Steering 15:15: an admin route makes a tutor, on the Refract box (assumed: steering)

- **Decided.** Admitted G6-GROUP-MEMBER-ROLE-ROUTE (successor of G6-ME-GROUP-ROLES, left `proposed` since 11:00): an instance admin sets a group member's role (`member|admin|tutor`), routed to the Refract box with `server-api-slice`. Admitted T9-PROGRESS-ROLE-ROUTE after it (box, `progress-section`). Both lots of the last period are landed, with no successors.
- **Why.** G6's tutor role is decided (2026-12-09) and built, but no route creates a tutor, so the smoke's tutor step still skips. The route stays inside the decided model and does not prejudge #205 (support, IT). Both lots go to the box for G1's Refract share (24 %, target 40 %). Two lots done, two admitted.
- **Where.** [Steering review 2026-12-17 15:15](../reviews/steering-2026-12-17-1515.md).

## 2026-12-17 — Steering 15:25: the smoke seeds its own tutor (assumed: steering)

- **Decided.** Admitted G6-SMOKE-TUTOR-SEED (new, Sonnet): an opt-in `SMOKE_SEED_TUTOR=1` in `dev/smoke/dev-internal.sh` makes the tutor session a group tutor through the new admin route and reverts it at the end. Admitted T9-PROGRESS-SMOKE-SEED after it (Refract box, `progress-section`).
- **Why.** The admin route landed (e11ec8bc), but the smoke's `role-tutor` step still skips unless a tutor is made by hand, so G6's "T9 roles tested" has no run-ready proof. The seed stays inside the decided tutor model and leaves #205 open. Two lots done, two admitted, light and on disjoint files.
- **Where.** [Steering review 2026-12-17 15:25](../reviews/steering-2026-12-17-1525.md).

## 2026-12-17 — Steering 15:30: audit the Snakemake rules that run without an environment (assumed: steering)

- **Decided.** Admitted G4-SMK-CONDALESS-AUDIT (new, Sonnet, no code): classify the rules without `conda:`, `wrapper:` or `container:` in the 56 Snakemake pipelines that read `overlay` for an image, and count how many would be ready if `run:` blocks and POSIX-only local rules needed no image. Admitted T11-PROGRESS-CONDALESS after it (Refract box, `progress-section`).
- **Why.** G4's measure (ready with no overlay, 75 %) has its largest bucket there (56 of 77 not ready), and inbox #197 already flags `run:` rules as probably image-free **[to be validated]**. The audit measures that before any change to `check`. G6, G7 and G3 stay gated on Thomas (#205, five board picks, `manual: T1`). Two lots done, two admitted, light and on disjoint files.
- **Where.** [Steering review 2026-12-17 15:30](../reviews/steering-2026-12-17-1530.md).

## 2026-12-17 — Steering 15:45: land the condaless audit, then measure Snakefile imports (assumed: steering)

- **Decided.** Rejected G4-SMK-CONDALESS-AUDIT (work done on its branch, failed on max turns) and admitted G4-SMK-CONDALESS-AUDIT-LAND on the same branch. Admitted its successor G4-SMK-TOPLEVEL-IMPORTS (Sonnet, no code) after it; T11-PROGRESS-CONDALESS now follows the LAND.
- **Why.** The audit found the exemption worth at most 6 of 56 pipelines and recommended none; its §3.1 finding (third-party imports run in the engine's Python, unread by `check`) puts G4's 75 % in question, so it is measured next.
- **Where.** [Steering review 2026-12-17 15:45](../reviews/steering-2026-12-17-1545.md).

## 2026-12-17 — Steering 18:15: import test in `check`, imports audit on the T11 page (assumed: steering)

- **Decided.** Admitted G4-SMK-IMPORT-TEST (proposed by G4-SMK-TOPLEVEL-IMPORTS, Sonnet), with its exit check tightened to run `test_check.py` and require the "Ready with no overlay" count to move off 234 of 311. Admitted T11-PROGRESS-IMPORTS (Refract, `progress-section`).
- **Why.** The audit found 88 of 130 ready Snakemake pipelines import a third-party module at the top of a rule file (47 with no image); G4's 75 % overstates readiness until `check` reads those imports (inbox #210, assumed (a)). The Progress lot goes to Refract for G1's share.
- **Where.** [Steering review 2026-12-17 18:15](../reviews/steering-2026-12-17-1815.md).

## 2026-12-17 — Steering 19:45: imports in `run:` blocks, and a source for the engine environment (assumed: steering)

- **Decided.** Admitted G4-SMK-RUN-IMPORTS (Sonnet) and T11-PROGRESS-RUN-IMPORTS (Refract, `progress-section`, after it).
- **Why.** The import test (G4 74.0 %, 230 of 311) still skips `run:` blocks and handlers, which Snakemake runs in its own process, and its pandas and numpy rule was **[to be validated]**; `dev/snakemake.lock.txt` pins both, so a guard test can source it. The Progress lot goes to Refract for G1's share.
- **Where.** [Steering review 2026-12-17 19:45](../reviews/steering-2026-12-17-1945.md).

## 2026-12-17 — Steering 19:55: the guide and the T11 page catch up with the check report (assumed: steering)

- **Decided.** Admitted G4-GUIDE-REFRESH (Sonnet) and T11-PROGRESS-REFRESH (Refract, `progress-section`). No new reader rule for `check`: the remaining 56-pipeline image row stays `overlay` (inbox #211, assumed (a)).
- **Why.** After the run-imports lot (G4 71.4 %, 222 of 311), the bring-your-pipeline guide, a G4 deliverable, still counts 21 image pipelines and has no entry for the 18 "Python module for the engine" ones, and the T11 page still reads 75 % (234 of 311). G4 asks for a measured share and a guide, not a target share.
- **Where.** [Steering review 2026-12-17 19:55](../reviews/steering-2026-12-17-1955.md).

## 2026-12-17 — Steering 20:05: zero-intrusion row 6 (Apptainer env values) gets a lot (assumed: steering)

- **Decided.** Admitted G4-ZI-APPTAINER-ENV (Sonnet). It adds an `env` field for `APPTAINERENV_*` values on the compute environment, a head-script export and a `doctor` warning, and closes row 6 of cli §7.6. Rejected G4-ZERO-INTRUSION-CLOSE as superseded by its LAND lot.
- **Why.** The guide and the T11 page now match the check report. What G4 still asks for is the closed zero-intrusion list, and row 6 needs no cluster. Row 4 waits for real `nextflow lint` output.
- **Where.** [Steering review 2026-12-17 20:05](../reviews/steering-2026-12-17-2005.md).

## 2026-12-17 — Steering 20:10: T11 Progress bullet for Apptainer env values (assumed: steering)

- **Decided.** Admitted T11-PROGRESS-APPTAINER-ENV (Refract `progress-section`), the successor proposed by G4-ZI-APPTAINER-ENV.
- **Why.** Row 6 of cli §7.6 is done; the T11 page must say so. Only row 4 stays open, and it waits for real `nextflow lint` output.
- **Where.** [Steering review 2026-12-17 20:10](../reviews/steering-2026-12-17-2010.md).

## 2026-12-17 — Steering 20:15: probe `nextflow lint` on the Refract box for zero-intrusion row 4 (assumed: steering)

- **Decided.** Admitted G4-NF-LINT-PROBE (Refract): `nextflow lint` on bacass, funcscan and hic, default parser and v1, written up as a research note. No code or spec change in the lot.
- **Why.** Row 4 of cli §7.6 is the last open zero-intrusion row, and its `check --lint` proposal is unverified. Nothing else is ready; the probe runs remotely, so it costs no local disk.
- **Where.** [Steering review 2026-12-17 20:15](../reviews/steering-2026-12-17-2015.md).

## 2026-12-17 — Steering 20:20: record the `nextflow lint` result in zero-intrusion row 4 (assumed: steering)

- **Decided.** Admitted G4-ZI-ROW4-LINT-RESULT (Sonnet: cli §7.6 row 4 gets the measured result, `check --lint` dropped as a source of the parser value, row stays open) and T11-PROGRESS-NF-LINT (Refract: the Progress bullet).
- **Why.** G4-NF-LINT-PROBE found lint flags 0 of 3 v1-only pipelines, so the spec's proposal no longer holds; the spec owns the topic and still marks it unverified.
- **Where.** [Steering review 2026-12-17 20:20](../reviews/steering-2026-12-17-2020.md).

## 2026-12-17 — Steering 20:27: fix the stale row 4 bullet in the T11 Progress page; no other lot (assumed: steering)

- **Decided.** Admitted T11-PROGRESS-NEXT-LINT (Refract `progress-section`): the "Next" bullet that says row 4 waits for lint output now says row 4 is open, justified. No other lot written.
- **Why.** The previous lot was told "no other edit" and left the stale bullet. Beyond it, every remaining G4 item and every other goal waits on Thomas (G3 `manual: T1` #169, G6 #205, G7 and the G4 UI capability list on board picks, the conda-less default on #197), so more lots would cost steers without moving a measure.
- **Where.** [Steering review 2026-12-17 20:27](../reviews/steering-2026-12-17-2027.md).

## 2026-12-18 — Steering 19:45: land T1-PULL-JOB instead of redoing it (assumed: steering)

- **Decided.** Admitted T1-PULL-JOB-LAND (Sonnet, $2) on branch `lot/T1-PULL-JOB`: merge integration, renumber the lot's own inbox #214 (it clashes with the driver's #214), write a handoff of 30 lines or fewer. Inbox #214 option (a) applied. TUNE and START-EARLY stay proposed until the landing merges their `queue.d` file.
- **Why.** The lot's two failures were the 40-line handoff cap only (`.autopilot/runs/20261218T183856Z-T1-PULL-JOB.check.log`: 206 passed). Its measure (scrnaseq preparation 7 h → 70 min on login1) is the first G3 precondition result, and it sits unmerged.
- **Where.** [Steering review 2026-12-18 19:45](../reviews/steering-2026-12-18-1945.md).

## 2026-12-18 — Steering 21:15: three G7 lots while track T11 is paused (assumed: steering)

- **Decided.** Admitted G7-GRID-RESULTS and G7-GRID-TASKS (Sonnet, $2 each): the results explorer and the Tasks table move to the shared AG Grid, as ui-spec §4.13 already plans (FU-P3-101b). Admitted G7-BOARD-REVIEW (Opus, $6): comparison boards for §4.5 Review, parked for Thomas's pick.
- **Why.** Nothing was ready: T11 is paused for this run after two T1-PULL-JOB failures, and T1-PULL-JOB-LAND waits behind it. G7 is the goal furthest from done (5/15 built). The two grid lots need no board, because the spec is the contract. Review is the largest page with no Proposal board. The nothing-ready rule allows these: two light lots and one heavy one, with disjoint files and no image pull.
- **Where.** [Steering review 2026-12-18 21:15](../reviews/steering-2026-12-18-2115.md).

## 2026-12-18 — Steering 21:30: continue the two failed G7 grid lots on their branches (assumed: steering)

- **Decided.** Admitted G7-GRID-RESULTS-FIX (Refract, `web-state-fix`, $1.5) on `lot/G7-GRID-RESULTS` and G7-GRID-TASKS-LAND (Sonnet, $0.8) on `lot/G7-GRID-TASKS`. Web exit checks written by steer now restore the `web/node_modules` link before they run vitest.
- **Why.** The Tasks grid passed in its lot, but the driver's check failed after the lot removed the link while cleaning up. The results grid has one failing focus test (`ResultsBrowser.test.tsx:165`).
- **Where.** [Steering review 2026-12-18 21:30](../reviews/steering-2026-12-18-2130.md).

## 2026-12-18 — Steering 22:00: admit the pull job's tune and start-early lots (assumed: steering)

- **Decided.** Admitted T1-PULL-JOB-TUNE (now Sonnet, $8, login1) and T1-START-EARLY (Sonnet, $5, a design note), both proposed by T1-PULL-JOB. Their briefs now point to inbox #217.
- **Why.** The pull job landed (G3's precondition), and its cap is the next G3 gap. T3 stays paused for this run, so without these lots the run would be idle.
- **Where.** [Steering review 2026-12-18 22:00](../reviews/steering-2026-12-18-2200.md).

## 2026-12-19 — Steering 00:30: land corpus round 7, measure mag (assumed: steering)

- **Decided.** New lot G3-R7-LAND: merge integration into `docs/corpus-r7` (PR #514) and land it. Admitted T1-PULL-JOB-MAG. Rejected T1-PREPARE-STATE and T1-WORK-CLEANUP. G7-BUILD-REVIEW waits for inbox #218.
- **Why.** Round 7's greens and runner fixes are not on integration, and G3 (20 of 60 greens) is the largest gap. mag is the corpus row blocked by its image count. The two rejected lots move no goal measure.
- **Where.** [Steering review 2026-12-19 00:30](../reviews/steering-2026-12-19-0030.md).

## 2026-12-19 — Steering 01:30: finish landing round 7, round 8 waits on `manual: T1` (assumed: steering)

- **Decided.** New lot G3-R7-FINISH (admitted) finishes the blocked G3-R7-LAND on `docs/corpus-r7`. New lot G3-R8-RUN is kept `proposed` until Thomas answers inbox #221 (lift `manual: T1`).
- **Why.** The round 7 merge is done and tested. Only the handoff and successors file are missing, so the driver did not land it. Round 8 is G3's next measure, but track T1 is held by a hand-run session (#169), and steering does not take that over.
- **Where.** [Steering review 2026-12-19 01:30](../reviews/steering-2026-12-19-0130.md).

## 2026-12-19 — Steering 01:40: nothing admitted, G3 stuck on inbox #221 (assumed: steering)

- **Decided.** No lot admitted and no new lot. G3-R8-RUN stays `proposed` (track T1 `manual`, #221), G7-BUILD-REVIEW stays `proposed` (#218).
- **Why.** Round 7 has landed (G3-R7-FINISH). Every goal not yet reached waits on an answer from Thomas, and lots written only to raise the Refract share would move no goal.
- **Where.** [Steering review 2026-12-19 01:40](../reviews/steering-2026-12-19-0140.md).

## 2026-12-19 — Steering 09:45: T1 reopened, G3-PREPULL cut to verify-only (assumed: steering)

- **Decided.** #221 (a) applied on `docs/corpus-r7` too (`a98ad7d4`), because `ready.py` reads the main checkout's inbox. G3-PREPULL's brief is cut to verify-only, since the T1-PULL-JOB lots did its work. #222 asks Thomas to mark it `skipped`. Nothing new admitted.
- **Why.** With `manual: T1` still in the main checkout's copy, G3-R8-RUN stayed gated after Thomas lifted the hold. Without the cut, an Opus lot of up to $15 would have redone the pull job.
- **Where.** [Steering review 2026-12-19 09:45](../reviews/steering-2026-12-19-0945.md).

## 2026-12-19 — Steering 14:00: round 8 waits on the network, G3 tracking lots admitted (assumed: steering)

- **Decided.** #223 answered (a): G3-R8-RUN failed twice only because login1 did not resolve (EMBL VPN down). Its retry G3-R8-RETRY continues on `lot/G3-R8-RUN`, with the 5-run / 3-pull limits and the classifier wired in; the driver's `vpn` gate holds it until the network is up. Two G3 lots that need no cluster are admitted: G3-HISTORY (green rate over time from rounds 5 to 7, a docs section) and G3-REGRESS-ALERT (a regression notifies and queues a priority lot). #222 is closed: G3-PREPULL ran verify-only and is done.
- **Why.** G3 is the goal furthest from done and the only one with work that does not wait on Thomas; its tracking measures (history, regression alert) can move while login1 is out of reach.
- **Where.** [Steering review 2026-12-19 14:00](../reviews/steering-2026-12-19-1400.md).

## 2026-12-19 — Steering 14:10: one G3 lot for the check-vs-run measure (assumed: steering)

- **Decided.** G3-HISTORY and G3-REGRESS-ALERT are done. One new lot is admitted: G3-AGREEMENT, a script and a docs section that measure how often the `spectio check` verdict agrees with the real run result (rounds 6 and 7). G3-R8-RETRY stays held by the `vpn` gate; its brief already pipes `classify.py --append` into `regressions.py`. Nothing else is admitted: the other open goals wait on Thomas (#218, #205, board choices) or on the VPN (Refract box, login1).
- **Why.** G3's "check agrees with run ≥ 90 %" criterion has no measure yet, and it can be written from files on the integration branch without the network.
- **Where.** [Steering review 2026-12-19 14:10](../reviews/steering-2026-12-19-1410.md).

## 2026-12-19 — Steering 14:15: `check` reads `threads: 0`, lot G3-CHECK-THREADS (assumed: steering)

- **Decided.** G3-AGREEMENT is done (check agrees with the run in 18/25, 72 %). One new lot is admitted: G3-CHECK-THREADS. `spectio check` reports a Snakemake rule with `threads: 0` as `overlay`, and the SLURM launch passes `--set-threads <rule>=1` for it (inbox #224, option a).
- **Why.** It is the only disagreement that a launch-time check can see and Spectio can fix without the network; the two Spectio faults are already fixed and wait for round 8, which waits for the VPN.
- **Where.** [Steering review 2026-12-19 14:15](../reviews/steering-2026-12-19-1415.md), [inbox #224](../reviews/inbox.md).

## 2026-12-19 — Steering 14:20: refresh the check report, lot G4-CHECKREPORT-REFRESH (assumed: steering)

- **Decided.** G3-CHECK-THREADS is done. One light lot is admitted: G4-CHECKREPORT-REFRESH regenerates `docs/progress/check-report.md` with today's `spectio check`.
- **Why.** The G4 figure (71 %) dates from 2026-12-17 and `check` changed since. The lot needs GitHub only; round 8 (G3) and the Refract box (G1) wait for the EMBL VPN.
- **Where.** [Steering review 2026-12-19 14:20](../reviews/steering-2026-12-19-1420.md).

## 2026-12-19 — Steering 20:10: land corpus round 8, two Spectio fixes and a Snakemake-heavy round 9 plan (assumed: steering)

- **Decided.** Four light lots are admitted. G3-R8-LAND lands round 8 from `lot/G3-R8-RUN`. G3-PULLJOB-MEM (Refract box, `server-api-slice`) raises the pull job to 8 GB. G3-MODULE-INPUTS fixes how empty and list module inputs reach Nextflow. G3-R9-PLAN writes a round 9 plan with at least 30 Snakemake rows and 10 off-catalog rows per engine. G3-R8-RETRY stays superseded.
- **Why.** login1 answers (20:06, the host of `briefs/cluster.md`). The last G3-R8-RUN attempt did run round 8: NF 46, SMK 6 green, 37 of 69 finished rows. Its 10 Spectio failures come from two causes. Snakemake is now G3's gap. The driver failed the lot on a stale handoff (inbox #225).
- **Where.** [Steering review 2026-12-19 20:10](../reviews/steering-2026-12-19-2010.md).

## 2026-12-19 — Steering 20:40: merge round 8 past a history conflict, then run round 9 on login1 (assumed: steering)

- **Decided.** G3-R8-MERGE (light, on `lot/G3-R8-RUN`) merges integration into the branch and keeps the round 8 line of `history.jsonl` after the three lines G3-HISTORY wrote. G3-R9-RUN (proposed by G3-R9-PLAN, 44 rows, needs cluster) is admitted after it, with 150 turns and an early handoff. G3-R8-LAND is closed: its work is on the branch.
- **Why.** G3-R8-LAND's only failure was the squash-merge conflict in `history.jsonl`. Round 9 is the lot that moves G3's Snakemake and off-catalog counts; inbox #227 is assumed (a). Saturday night is inside the `cluster_ok` span.
- **Where.** [Steering review 2026-12-19 20:40](../reviews/steering-2026-12-19-2040.md).

## 2026-12-20 — Steering 00:40: fix the Snakemake launch refusals, then re-run them as round 10 (assumed: steering)

- **Decided.** G3-SMK-LAUNCH and G3-SMK-LISTRULES (proposed by G3-R9-RUN) are admitted, one after the other, with narrowed exit checks. G3-R10-RUN (new) re-runs round 9's Spectio and env failures on login1 after them, with `nxf_syntax_parser = "v1"` set on the corpus server (inbox #228, assumed (a)).
- **Why.** Round 9 gave 6 of 44 green. 15 of its 34 Snakemake rows were refused at launch by path rules, so G3's Snakemake count (9 of 30) cannot move without the fix.
- **Where.** [Steering review 2026-12-20 00:40](../reviews/steering-2026-12-20-0040.md).

## 2026-12-20 — Steering 03:10: fix the workdir mirror and the inspect parser, rewrite the Snakemake plan, then round 11 (assumed: steering)

- **Decided.** G3-INSPECT-TRAILING, G3-SMK-WORKDIR-PARENT and G3-R10-FIXPLAN (proposed by G3-R10-RUN) are admitted with tightened exit checks; G3-R11-RUN (new) runs the r11 plan on login1 after them. G3-R9-DRIVER-PATHS is rejected as superseded.
- **Why.** Round 10 gave 2 of 26 green; G3's Snakemake count stays at 9 of 30. Its remaining failures are 5 Spectio rows with two causes and 12 pipeline rows whose invocation is wrong in the plan.
- **Where.** [Steering review 2026-12-20 03:10](../reviews/steering-2026-12-20-0310.md).

## 2026-12-20 — Steering 05:55: pre-build Snakemake conda environments, read empty schemas as none, plan and run round 12 (assumed: steering)

- **Decided.** G3-R11-FIXPLAN and G3-SMK-EMPTY-SCHEMA (proposed by G3-R11-RUN) are admitted, the plan's exit check now asks for ≥ 18 rows and its brief carries Nextflow row 28. G3-SMK-CONDA-PREBUILD (new, inbox #230 option (a), assumed) and G3-R12-RUN (new, login1, after the three) are added.
- **Why.** Round 11 gave 2 of 18 green and no Spectio failure; Snakemake stands at 11 of 30. Conda environments that cannot be built on compute nodes are the largest cause left (5 of 16 failures, the same class in rounds 9 and 10).
- **Where.** [Steering review 2026-12-20 05:55](../reviews/steering-2026-12-20-0555.md).

## 2026-12-20 — Steering 08:35: pre-build cores, `defaults` channel, per-rule resources, round 13 plan and run (assumed: steering)

- **Decided.** G3-SMK-PREBUILD-CORES, G3-SMK-SET-RESOURCES (inbox #231 (a)) and G3-CONDA-DEFAULTS-CHANNEL (inbox #232 (a), after the cores fix) are admitted. G3-R12-FIXPLAN (new) writes the round 13 plan with at least 4 new Snakemake rows; G3-R13-RUN (new, login1) runs it after all four. G3-R12-ROWS-MORE is merged into G3-R12-FIXPLAN.
- **Why.** Round 12 gave 3 of 19 green and Snakemake stayed at 11 of 30. Three causes block 10 rows (unreachable `defaults` channel, no `--cores` in the pre-build, no per-rule resource override), and the r12 plan's ceiling (25) is below the target.
- **Where.** [Steering review 2026-12-20 08:35](../reviews/steering-2026-12-20-0835.md).

## 2026-12-20 — A launch can set a Snakemake rule's own resources: `set_resources` (G3-SMK-SET-RESOURCES, inbox #231 (a), assumed)

- **Decided.** `POST /runs` takes an optional `set_resources` for Snakemake: `{"<rule>": {"mem_mib", "time_min"}}`, with the bounds and strict types of `default_resources`. The head writes one `--set-resources rule:mem_mb=N rule:runtime=M …`. `422` on Nextflow and with a workflow profile; a rule above the environment's memory cap is refused as for `default_resources`. Per-rule values were 0.0.2 in §5.7; this is the first of them. Nextflow's `withName` is not built.
- **Why.** Round 11 rows 13 and 15 (zavolanlab/mirflowz) die `OUT_OF_MEMORY`: the rule `generate_segemehl_index_genome` declares `mem=60`, meant as GB by the pipeline's `cluster.json`, and `default_resources` cannot beat a rule's own value.
- **Checked.** Snakemake 9.27.1, a one-rule Snakefile declaring `mem=60`: `--set-resources gen:mem_mb=2000` gives `mem=2 GB, mem_mb=2000` (it replaces the declared `mem`), `gen:mem=7` is accepted too (`mem=7 MB`), several `rule:resource=value` follow one flag, and a rule declaring both `mem` and `mem_mb` is refused by Snakemake itself. So `mem_mb` alone is enough and `mem` is not a key.
- **Limit.** ~~A Resume or Relaunch does not carry `set_resources` yet~~ Lifted 2026-12-21 (G3-RESOURCES-CARRY): a `runs` column and a manifest field keep it, a Resume sends it again.
- **Where.** [api §5.7](../specs/api-and-data-model.md#57-run-resources-and-an-extra-config-file-001), note of 2026-12-20.

## 2026-12-20 — Steering 08:50: land `set_resources` on its own branch (assumed: steering)

- **Decided.** G3-SET-RESOURCES-LAND (new) continues on `lot/G3-SMK-SET-RESOURCES` and fixes the decision-log link that failed the docs gate; G3-R13-RUN now depends on it instead of the blocked lot.
- **Why.** The lot's code and tests passed; only `mkdocs build --strict` failed, on one anchor. Rows 13 and 15 of round 13 need the change.
- **Where.** [Steering review 2026-12-20 08:50](../reviews/steering-2026-12-20-0850.md).

## 2026-12-20 — Steering 21:45: fix the `set_resources` anchor in a named lot (assumed: steering)

- **Decided.** G3-SET-RESOURCES-ANCHOR (new) continues on `lot/G3-SMK-SET-RESOURCES` and changes one link: `log.md#2026-12-20--a-launch…` (two dashes) becomes `#2026-12-20-a-launch…` (one, as Python-Markdown's default slug gives). Its exit check runs the driver's own docs gate (`mkdocs.dev.yml`, fails on a WARNING line). G3-SET-RESOURCES-LAND is rejected; G3-NF-RESOURCE-FLOOR and G3-R13-RUN depend on the new lot.
- **Why.** LAND failed twice on the same warning: its check built `mkdocs.yml` and took exit 0 as a pass, while the build prints a WARNING line that the driver's gate rejects.
- **Where.** [Steering review 2026-12-20 21:45](../reviews/steering-2026-12-20-2145.md).

## 2026-12-21 — A memory floor for SLURM jobs and `process_overrides` for Nextflow (G3-NF-RESOURCE-FLOOR, inbox #231)

- **Decided.** Every SLURM job of both engines asks for 1 GiB at least; a lower value is raised and shown in the head's banner. `POST /runs` takes `process_overrides` for Nextflow, rendered as `withName` blocks in the launch's config. Launch-time config overrides count as zero-intrusion ([cli §7.6](../specs/cli-and-shared-libraries.md#76-the-zero-intrusion-audit), row 16; Thomas, 2026-12-20).
- **Assumed.** The floor raises the values Spectio writes, not a pipeline's own directive: a Nextflow config cannot read it, so a closure that keeps a higher pipeline value has nothing to compare with. `process_overrides` is the remedy for a pipeline that asks for `0 MB`.
- **Limit.** ~~No run event or run-page note yet; Resume and Relaunch do not carry `process_overrides`.~~ Lifted 2026-12-21 (G3-RESOURCES-CARRY): a run event and a note on the run page say what the floor raised; a Resume sends `process_overrides` again.
- **Where.** [api §5.7](../specs/api-and-data-model.md#57-run-resources-and-an-extra-config-file-001), note of 2026-12-21.

## 2026-12-21 — Steering 09:50: admit round 13's successors for the Snakemake gap (assumed: steering)

- **Decided.** Admitted G3-HEAD-ORPHAN-JOBS (route `refract-box`, skill `server-api-slice`), G3-NF-PULL-ROBUST, G3-R14-RESOURCE-PLAN and G3-RESOURCES-CARRY, in that order on track T1. The successors' exit checks ran `pytest packages -k …`; they now run one test file each. G3-SMK-SET-RESOURCES is closed as rejected: its branch landed through G3-SET-RESOURCES-ANCHOR (`2a7b0a67`). G3-SMK-ENGINE-VERSIONS stays proposed: it needs Thomas (inbox #236).
- **Why.** G3's Snakemake side (12 greens, 24 needed for 80 % of 30) is the largest gap the autopilot can work on alone. Six of round 13's Snakemake failures are per-job memory or the time limit, which `set_resources` cured in row 15. Runs that end `failed` with SLURM jobs still running break the cluster rule of at most 5 runs, so that fix comes first.
- **Where.** [Steering review 2026-12-21 09:50](../reviews/steering-2026-12-21-0950.md).

## 2026-12-21 — Resume and Copy carry `set_resources` and `process_overrides`; the floor is a run event (G3-RESOURCES-CARRY, assumed: brief)

- **Decided.** `set_resources` and `process_overrides` are kept on the run (migration `0025`, two `runs` columns, two manifest fields), as `default_resources` is. A Resume sends them again, Copy to a new launch prefills them, and `GET /runs/{id}` returns them as sent (null when none). A launch whose SLURM memory floor raised a value writes one run event `spectio.run.memory_floor` (`{"notes": [...]}`, the words of the head's banner); `GET /runs/{id}` gives them as `resource_notes`, and the run page shows each as a note.
- **Assumed.** No `state: recorded | not_readable` wrapper, unlike `default_resources`: a hand-edited manifest value that fails the validators reads as none. A Resume does not check the values against the parent environment's caps again.
- **Where.** [api §5.7](../specs/api-and-data-model.md#57-run-resources-and-an-extra-config-file-001), note of 2026-12-21.

## 2026-12-21 — Steering 11:10: run round 14, with the orphan-job check folded in (assumed: steering)

- **Decided.** Admitted G3-R14-RUN (six resource rows on login1). G3-R14-ORPHAN-CHECK is rejected as merged into it: the round's first failed Snakemake row is the check, and its exit check now requires an `orphan-check` note.
- **Why.** Snakemake greens (12, 24 needed) are G3's gap, and round 14 is the only lot that moves them now. One cluster lot instead of two keeps login1 use and cost down.
- **Where.** [Steering review 2026-12-21 11:10](../reviews/steering-2026-12-21-1110.md).

## 2026-12-21 — Steering 22:35: land the retry, then run round 15 with it (assumed: steering)

- **Decided.** Admitted G3-SMK-RETRY-LAND (same branch as G3-SMK-RETRY-DOUBLED, which is rejected as replaced), G3-SMK-MEM-STRING and G1-PROC-TESTS-LINUX (route `refract-box`). G3-R15-RUN waits for the first two. G3-R15-PLAN and G3-SMK-FAMILY-L-RUN are rejected as merged into G3-R15-RUN. G3-SMK-VERSION-PROPOSAL stays proposed.
- **Why.** Thomas asked for runs that end green (inbox #239). isling failed on a 100 MB rule that the retry should cure, and family L can run on the pinned Snakemake, so one round after both is worth more than two rounds before. The retry lot failed on a test that reads `/proc` and fails on macOS on integration too, not on its own code.
- **Where.** [Steering review 2026-12-21 22:35](../reviews/steering-2026-12-21-2235.md).

## 2026-12-21 — Steering 22:40: choose round 15's new Snakemake pipelines ahead of the round (assumed: steering)

- **Decided.** Admitted G3-SMK-CANDIDATES (track T11): 12 to 20 `ready` Snakemake pipelines never run, with their CI command and a pinned version. G3-R15-RUN uses the list when it exists.
- **Why.** Snakemake has 14 greens of the 24 needed, and re-runs alone may not close the gap. Track T1 is paused until about 00:30, and the choice needs no cluster.
- **Where.** [Steering review 2026-12-21 22:40](../reviews/steering-2026-12-21-2240.md).

## 2026-12-21 — Steering 22:50: measure `check` against all rounds (assumed: steering)

- **Decided.** Admitted G3-AGREEMENT-HISTORY (route `refract-box`) and G3-AGREEMENT-CAUSES, both on track T11. The rule that counts agreement and the 90 % target are unchanged (inbox #244).
- **Why.** The published agreement (18/25) reads rounds 6 and 7 only. Over the whole history it is about 35/63 (56 %), the second gap of G3 after the Snakemake greens. Both lots are light and need no cluster while track T1 is paused.
- **Where.** [Steering review 2026-12-21 22:50](../reviews/steering-2026-12-21-2250.md).

## 2026-12-21 — Steering 23:05: look for one cause behind three red Snakemake pipelines, and add the `Resources` check (assumed: steering)

- **Decided.** Admitted G3-SMK-OLD-PYTHON (new) and G3-CHECK-RESOURCES-SHADOW (route `refract-box`, skill `server-api-slice`; its check now runs all of `test_check.py`), both on track T11. G3-R15-RUN re-runs the three pipelines only if the first lot's note says how, and records the Snakemake version of each pinned row.
- **Why.** chipseq and dna-seq-gatk-variant-calling fail with the same `TypeError` text, and epigen/unsupervised_analysis with a similar one. If the cause is the engine and not the pipelines, up to three rows can turn green, and Snakemake greens are G3's largest gap. Both lots are light and need no cluster while track T1 is paused.
- **Where.** [Steering review 2026-12-21 23:05](../reviews/steering-2026-12-21-2305.md).

## 2026-12-21 — Steering 23:20: choose the Snakemake version per round 15 row, Snakemake rows first (assumed: steering)

- **Decided.** Admitted G3-R15-ENGINE-PICK (track T11), and G3-CHECK-RESOURCES-PUBLISH after G3-R15-RUN. Round 15 runs its Snakemake rows before new Nextflow ones, and re-runs dna-seq-varlociraptor with `--cores 16`.
- **Why.** Snakemake 9.18 and later break scripts under Python 3.9 or older ([analysis](../research/snakemake-old-python-2026-12-21.md)), and the 13 candidates were chosen before this was known. Snakemake has 14 greens of the 24 needed; Nextflow has 57. The check report covers 311 pipelines, so it is regenerated once, with the round 15 runs counted.
- **Where.** [Steering review 2026-12-21 23:20](../reviews/steering-2026-12-21-2320.md).

## 2026-12-22 — Corpus target 50 + 50, two `check` figures, support and IT access, Review layout (Thomas)

- **Corpus (G3).** Target: 50 Snakemake and 50 Nextflow pipelines executed end to end, at least 90 of the 100 green if possible (was 30 of each with at least 80 % green, so 24). Now: Nextflow 57, Snakemake 14, so the work left is on Snakemake.
- **`check` agreement.** Two figures are published: the raw one, and one that leaves out failures only a run can show. The 90 % agreement goal applies to the second one.
- **Support.** A support person is a tutor in each group they help; no new role.
- **IT.** An instance admin reads every run, with no reason to give and no notice to the owner.
- **Review page.** Layout A, evidence first (`Proposal-Review-A`).
- **Not done yet.** No spec or code is changed by this entry.
- **Where.** [Inbox](../reviews/inbox.md) #205, #218, #244.

## 2026-12-22 — An admin's bell, and the first gate slice (Thomas)

- **Admin's bell.** An instance admin reads every run, but the bell announces only their own runs, those shared with their groups and those of members they tutor.
- **First gate.** A real stop after a stage, then a resume with the cache; not a review at the end of the run. It touches `runner/**`, which the brief had left to the autopilot.
- **Declared in** the `gates` block of `spectio.yml` ([checking-scenarios §12](../specs/checking-scenarios.md#12-spectioyml-reference)), not in a separate `spectio-checks.yml`.
- **All checks pass.** The run goes on by itself and the automatic approval is recorded. This replaces the default of inbox #33 (wait for a person unless `auto_approve` is set).
- **Who decides.** The run's owner alone. A tutor, an admin and the members of a shared group read the gate.
- **Rejected.** A run stopped part-way ends `cancelled`, with the verdict and its reason shown beside. A gate after the last stage leaves the run `succeeded` with the verdict "rejected".
- **Where.** [api §6](../specs/api-and-data-model.md#enforcement) for the admin; the gate specs change with the gate build.

## 2026-12-22 — Steering 17:30: fix the retry on older Snakemake, then run round 16 (assumed: steering)

- **Decided.** Admitted G3-SMK-RETRY-OLD-ENGINE, then G3-R16-RUN (it waits for the first), G6-SMOKE-ROLES and G7-PAGES-REFRESH (route `refract-box`). Rejected G7-BUILD-REVIEW: the Review page was built the same day outside the queue.
- **Why.** Snakemake has 27 greens of the 50 Thomas now asks for, and every SLURM launch on 9.16.1 fails until the retry is fixed (inbox #249). The smoke script and the G7 page list still describe the state before Thomas's answers to #205 and #218.
- **Where.** [Steering review 2026-12-22 17:30](../reviews/steering-2026-12-22-1730.md).

## 2026-12-23 — Steering 02:07: round 17 for the last ten Snakemake greens, and sort the `check` disagreements (assumed: steering)

- **Decided.** Admitted G3-R15-CLASSES (route `refract-box`), G3-SMK-CANDIDATES-3, G3-R17-RUN (it waits for both) and G3-AGREEMENT-CAUSES-2 (it waits for the first).
- **Why.** Snakemake has 40 greens of 50. The `check` agreement is 72.5 % for a goal of 90 %, with the failures of rounds 15 and 16 not sorted, and runs on Snakemake 9.16.1 compared with a verdict for the shipped version (inbox #245).
- **Where.** [Steering review 2026-12-23 02:07](../reviews/steering-2026-12-23-0207.md).

## 2026-12-23 — LabID, Spectio and depictio linked both ways (Thomas)

- **Goal.** One chain: datasets chosen in LabID, processed by Spectio, shown in depictio, each object linked to the one before and the one after.
- **depictio dashboard.** On a click ("Open in depictio") at first; automatic later, for pipelines that have a depictio template.
- **LabID metadata.** Spectio keeps the link to each dataset and only the fields the person chose, never a full copy: some can be sensitive.
- **Screens.** All four elements are kept: a Source card in the launch form, source columns in the samplesheet table, a Linked panel on the run page, a Linked column in the runs list. They use the generic `external_refs`, not anything specific to LabID. A comparison board comes before any code.
- **Order.** First the bases in Spectio (each run's commit, `external_refs`), then a local demo of the three together.
- **Look (Thomas, on `design/ui-canvas/Proposal-RunLinks.dc.html`).** 1A: the Source card is one line above the wizard's steps. 2A: the source columns are a tinted group on the right of the samplesheet, marked as not sent to the pipeline. 3A: the Linked panel is a chain (inputs, this run, results), open, above the run's tabs. 4B: the Linked column says the links in words.
- **Words and logos (Thomas, same day, on the built screens).** "Linked" did not say what it meant. The panel is now "Data trail", and the list has two columns, "Data from" and "Results in", with each tool's logo. This replaces 4B and the title of 3A.
- **Access to depictio.** Single sign-on, with the person's account created when needed ([api §13.3](../specs/api-and-data-model.md#133-run-dashboard-hand-off)). No personal token to paste, no shared owner.
- **LabID changes stay local**, cut by function in four steps. Nothing goes to the LabID team for now.
- **Rights.** Only the run's owner sends it to depictio. Anyone who sees the run can read the chosen fields, and the field picker says so.
- **A person can launch from LabID.** A second pattern beside the LIMS-driven run: LabID hands over the chosen data, the person launches under their own Spectio session. Described only; nothing is built.
- **Where.** [api §2 F](../specs/api-and-data-model.md#2-integration-patterns) and [api §7](../specs/api-and-data-model.md#7-database-schema).

## 2026-12-23 — Steering 09:45: judge the pipelines we ran but never checked, and draw the Administration board (assumed: steering)

- **Decided.** Admitted G3-AGREEMENT-UNJUDGED (it waits for G3-AGREEMENT-CAUSES-2) and G7-BOARD-ADMIN (Opus; Thomas picks the layout). G3-CHECK-NOTES-UI stays proposed: where the app shows `check` is the open choice of inbox #208.
- **Why.** 74 of the 178 names in the run history have no `check` verdict, 42 of them green, so the agreement figure covers only part of the sample. G7 gained one page in a week, and every other undecided page waits for a board or a pick.
- **Where.** [Steering review 2026-12-23 09:45](../reviews/steering-2026-12-23-0945.md).

## 2026-12-23 — The commit of every run is recorded (assumed: G5-RUN-COMMIT)

- **Decided.** A workflow version stores the commit the run executed: the checkout's `HEAD` for a Git location, and for a local directory only when it is a clean Git work tree. It shows in the run detail and the RO-Crate. The fetch-once rule of a Git revision is unchanged, so a moved branch runs and records the first fetched commit. No backfill, no migration (the column existed).
- **Why.** A revision like `v1.2.0` or `main` alone is not provenance.
- **Where.** [api §5.17](../specs/api-and-data-model.md).

## 2026-12-23 — Steering 21:00: Nextflow candidates first, and two lots for "any pipeline" (assumed: steering)

- **Decided.** Admitted G4-CONFIGFILE-MERGE, G4-OFFCATALOG-MEASURE and G5-RUN-COMMIT-REBUILD (all route `refract-box`). G3-NF-CANDIDATES moves to the head of the queue. Track T3 takes no new lot until Thomas picks a layout (inbox #257).
- **Why.** Snakemake has its 50 greens, Nextflow has 34, and round 18 waits for the candidates. Spectio refused a pipeline because it reads only the first `configfile:` line. The off-catalog share of G4 had no script; by hand it is 10 green of 33 (inbox #258).
- **Where.** [Steering review 2026-12-23 21:00](../reviews/steering-2026-12-23-2100.md).

## 2026-12-23 — Steering 21:20: `check` takes an entry script, and the Nextflow parser per launch (assumed: steering)

- **Decided.** Admitted G4-CHECK-ENTRY (route `refract-box`), G4-NXF-PARSER-LAUNCH (option (c) of inbox #228, beside the server setting) and G3-AGREEMENT-UNJUDGED-SORT (it waits for the first).
- **Why.** `check` calls 7 pipelines unsupported although `POST /runs` accepts their entry script. The parser is the last open item of the zero-intrusion audit, which G4 asks to close. The agreement figure fell to 71.3 % once 43 more pipelines were counted, and 15 new disagreements are not sorted.
- **Where.** [Steering review 2026-12-23 21:20](../reviews/steering-2026-12-23-2120.md).

## 2026-12-24 — Steering 08:25: find out why off-catalog pipelines fail, and prepare the restore drill (assumed: steering)

- **Decided.** Admitted G4-ONEOF-REQUIRED, G4-OFFCATALOG-FLAG, G4-OFFCATALOG-CAUSES and G6-RESTORE-SCRIPT. G3-R19-RUN stays next on the cluster. The restore drill itself waits for Thomas (inbox #261).
- **Why.** 10 of 32 off-catalog pipelines are green, and for 16 of the other 22 it is not known whether their repository would have to change. Spectio refused nf-core/demultiplex although its test profile sets the input. G6 has one restore made by hand and no log.
- **Where.** [Steering review 2026-12-24 08:25](../reviews/steering-2026-12-24-0825.md).

## 2026-12-24 — Steering 17:45: the run target is reached, the effort moves to `check` (assumed: steering)

- **Decided.** Admitted G3-CHECK-CERTAIN-FAILURES, G3-AGREEMENT-OVERLAY-NAMED, G3-PREPULL-INSPECT and G4-NXF-PARSER-CORPUS. Rejected G3-SMK-CHECK-MISSING-MODULE. No round 20 until the off-catalog causes are read and a server carries the fixes. The agreement figure that the 90 % goal applies to does not change.
- **Why.** 52 Nextflow and 50 Snakemake whole pipelines are green, but `check` agrees with the run in 69.5 % of cases. An overlay could supply most of the missing modules, so calling those pipelines `unsupported` would raise the figure with a wrong verdict.
- **Where.** [Steering review 2026-12-24 17:45](../reviews/steering-2026-12-24-1745.md).

## 2026-12-24 — Steering 18:25: two launch fixes, then round 20 (assumed: steering)

- **Decided.** Admitted G3-CONFIG-FLAT-REGISTRY, G4-CONDA-PKGS-JOBS and G4-R20-RUN, in that order. Round 20 grows from 7 to 11 rows: ecell and eCLIP (off-catalog, a Spectio cause), demultiplex and nascent (two merged fixes to prove). G4-CONDA-PKGS-JOBS launches nothing; eCLIP reruns in the round.
- **Why.** 14 of 40 off-catalog pipelines are green, and only 3 of the other 26 are traced to Spectio. One server update then tests all the fixes together.
- **Where.** [Steering review 2026-12-24 18:25](../reviews/steering-2026-12-24-1825.md).

## 2026-12-25 — Steering 20:00: count the `/scratch` files first, then the red pipelines (assumed: steering)

- **Decided.** Admitted G3-SCRATCH-COUNT; round 20 and the two red rounds wait for it. G3-CONFIG-FLAT-RERUN is merged into G3-RED-NF. No new `check` rule for missing paths or config keys.
- **Why.** No round may start above 10 million files or without a count (Thomas, 2026-12-25). `check` agrees with the run in 71.0 % of cases, and most remaining disagreements are failures a launch value or an engine package can repair, so `unsupported` would be a wrong verdict.
- **Where.** [Steering review 2026-12-25 20:00](../reviews/steering-2026-12-25-2000.md).

## 2026-12-25 — Steering 21:15: prepare the red rounds while `/scratch` waits (assumed: steering)

- **Decided.** Admitted G4-OFFCATALOG-PLAN-GLOB, G3-ENGINE-PACKAGES, G3-R21-PLAN and G3-R22-PLAN, none of which needs the cluster. G4-R20-RERUN replaces G4-R20-RUN and waits for G3-SCRATCH-CLEAN; G4-ECLIP-RERUN is merged into it. Extra engine packages are pinned names only, installed once per set.
- **Why.** `/scratch` holds 14.7 million files, so no round starts before Thomas answers inbox #263. Of 98 red pipelines, 69 have a setting to try and 5 need extra engine packages. `offcatalog.py`, G4's measure, stops since `red/plan.yaml` was added.
- **Where.** [Steering review 2026-12-25 21:15](../reviews/steering-2026-12-25-2115.md).

## 2026-12-25 — Steering 21:45: one launcher for the three waiting rounds, and the pilots' path (assumed: steering)

- **Decided.** Admitted G3-ROUND-DRIVER and G6-PILOT-PATH. Rounds 20, 21 and 22 wait for the new launcher as well as for the `/scratch` clean-up. G3-RED-ENGPKG is merged into G3-RED-SMK, and Acanthophis moves from round 20 to round 22.
- **Why.** The round 19 launcher silently drops launch values the new plans rely on, such as extra engine packages and overlay configs, so the old failures would repeat. The pilots are to be invited before 4 January, and the path of an ordinary user has not been checked.
- **Where.** [Steering review 2026-12-25 21:45](../reviews/steering-2026-12-25-2145.md).

## 2026-12-25 — Steering 22:00: repair the pilots' path before anyone is invited (assumed: steering)

- **Decided.** Admitted G6-RUNNER-FETCH, G6-RUNNER-SETUP, G6-RUNNER-COMPUTES and G6-PILOT-REHEARSAL. The runner's default `allowed_locations` do not change.
- **Why.** Read in the code, a launch from the central server to a user's own runner cannot finish, and the pilots are due from 4 January. The corpus rounds wait for inbox #263 only.
- **Where.** [Steering review 2026-12-25 22:00](../reviews/steering-2026-12-25-2200.md), inbox #266.

## 2026-12-25 — Steering 22:55: land the runner's Git fetch, then the rest of the pilots' path (assumed: steering)

- **Decided.** Admitted G6-RUNNER-FETCH-FIX, which continues the branch of G6-RUNNER-FETCH, and G6-RUNNER-FIRST-CONNECT. G6-RUNNER-COMPUTES and G6-PILOT-REHEARSAL now wait for the fix, and the rehearsal also for the first-connect lot. G6-RUNNER-PATH (a pipeline folder on the cluster) stays proposed.
- **Why.** The fetch is built; its one failing test has a timing fault of its own. A first connect on a new account uses up the token and then fails, which every pilot would meet. A pilot can start from a Git pipeline, so the cluster folder can wait.
- **Where.** [Steering review 2026-12-25 22:55](../reviews/steering-2026-12-25-2255.md), inbox #266 and #267.

## 2026-12-26 — Steering 00:50: land the pilot rehearsal, then repeat it on Linux with SLURM (assumed: steering)

- **Decided.** Admitted G6-PILOT-REHEARSAL-LAND (continues the branch of G6-PILOT-REHEARSAL), G6-RUNNER-LOGS and G6-RUNNER-SLURM-LIVE. G6-REHEARSAL-LINUX and G6-RUNNER-FIRST-LAUNCH are merged into them. The checks of the first and the last accept a failed run, reported as failed.
- **Why.** No run launched from a central server has succeeded yet: a runner needs Linux and the rehearsal ran on a Mac. The Refract box cannot replace a Linux host, since it reaches only Refract. The run page must show the log before a pilot uses it.
- **Where.** [Steering review 2026-12-26 00:50](../reviews/steering-2026-12-26-0050.md), inbox #266 and #270.

## 2026-12-26 — Steering 04:45: try the pilot's own install, then show task logs and results of a central run (assumed: steering)

- **Decided.** Admitted G6-PILOT-INSTALL and G6-RUNNER-TASK-READS. The invitations wait until an install from Git has worked once on a login node.
- **Why.** A run launched from a central server succeeded on real SLURM, but with a copy of the code and engine plugins built by the test script. On such a run, the run page still cannot show task logs or results.
- **Where.** [Steering review 2026-12-26 04:45](../reviews/steering-2026-12-26-0445.md), inbox #266.

## 2026-12-26 — Steering 05:55: walk the pilots' path in the web pages before inviting (assumed: steering)

- **Decided.** Admitted G6-PILOT-WEB, G6-RUNNER-RESULT-RAW, G6-LAUNCH-STARTUP and T5-PROGRESS-RUNNER. The invitations wait for one walk through the web pages. G6-RUNNER-PATH stays proposed.
- **Why.** The install from Git and a launch from it worked on a login node, but only through the API; a pilot uses the pages. A report of a central run cannot be opened yet, and a four-task run took 14 minutes, of which the jobs took 13 seconds.
- **Where.** [Steering review 2026-12-26 05:55](../reviews/steering-2026-12-26-0555.md), inbox #266.

## 2026-12-26 — Steering 07:25: explain a failed or slow central run, and try Snakemake (assumed: steering)

- **Decided.** Admitted G6-RUNNER-WORKDIR-TAILS, G6-PILOT-SNAKEMAKE, G6-HEAD-STEP (with a new exit check) and G6-RUNNER-NO-SLURM. The invitations no longer wait for a lot: they wait for an instance with the new build and one real sign-in without the admin role. G6-RUNNER-PATH stays proposed.
- **Why.** The web walk passed 13 of 14 steps, and the open one would not stop a pilot. A failed central run still shows no log tail, a slow start looks like a hang, and Snakemake has never been launched from a central server.
- **Where.** [Steering review 2026-12-26 07:25](../reviews/steering-2026-12-26-0725.md), inbox #266 and #271.

## 2026-12-27 — Steering 03:45: repair the queue, open rounds 21 and 22, fix the conda builds first (assumed: steering)

- **Decided.** Repaired `.autopilot/queue.d/G4-R20-RERUN.yaml`. G3-RED-NF no longer depends on the state entry of G4-R20-RERUN, which is merged (`d206cc2b`). G3-RED-SMK now waits for G4-ENV-PREFIX-JOBS. Admitted G6-RUNNER-NO-SLURM-LAND (continues the branch of G6-RUNNER-NO-SLURM), T17-QUEUE-GUARD, G4-ENV-PREFIX-JOBS, G6-SLURM-DEFAULT-TIME and G6-DEFAULT-USABLE-PROFILE. G4-R20-LEFT stays proposed.
- **Why.** One malformed file stopped the whole queue. In round 20, parallel jobs broke a conda environment by building it at the same time; round 22 has 45 Snakemake pipelines, and 458 environments were deleted on 26 December.
- **Where.** [Steering review 2026-12-27 03:45](../reviews/steering-2026-12-27-0345.md), inbox #272 and #274.

## 2026-12-27 — Steering 12:52: prepare the rounds first, merge two leftovers into round 22 (assumed: steering)

- **Decided.** The candidate lists and the module plan go before the two G6 lots, and G3-RED-SMK (round 22) also waits for G3-MODULE-PREP. G3-RED-NF-REST and G4-R20-LEFT are merged into G3-RED-SMK, whose cap becomes $11; the learnMSA build is dropped. Admitted T17-QUEUE-TRACK. The tracks of G3 and G4 are not paused, although both drift for the second review in a row.
- **Why.** Thomas asked today for 100 whole pipelines per engine before 4 January; Nextflow is at 66 and Snakemake at 52. The rounds run one at a time, so small cluster lots cost a slot each. A queued lot with no track still stops the driver.
- **Where.** [Steering review 2026-12-27 12:52](../reviews/steering-2026-12-27-1252.md), inbox #276.

## 2026-12-27 — Steering 13:35: write the plans of the next rounds while the cluster is out of reach (assumed: steering)

- **Decided.** Admitted G3-R23-PLAN (rounds 23 and 26), G3-R24-PLAN (rounds 24 and 27), G3-CLASSIFY-KIND and G6-PILOT-DEFAULT-TIME. Rounds 23, 24 and 25 wait for the lot that prepares them. New corpus pipelines are not flagged `off_catalog` in the plans. Each Snakemake round adds up its files before launching and stays under 10 million.
- **Why.** The VPN is down, so no round can start; plans written now save cluster time. The flag would have changed the total that G4 is measured on. The new Snakemake environments could exceed the room left on `/scratch`; deleting is Thomas's decision.
- **Where.** [Steering review 2026-12-27 13:35](../reviews/steering-2026-12-27-1335.md), inbox #276 and #277.

## 2026-12-27 — Steering 20:40: `login1` is back; round 23 starts once the driver counts every run (assumed: steering)

- **Decided.** Admitted G3-DRIVER-COUNT, G3-R22-READ and G3-AGREEMENT-R22. Round 23 waits for the first; round 22's remaining rows run next to it, and are read before round 25. Five page builds are rejected as already built by the UI redesign session.
- **Why.** Two drivers on one server do not see each other's runs, which took round 22 over the limit for ten minutes. Snakemake has the larger gap (55 of 100), so its remaining rows keep their slots.
- **Where.** [Steering review 2026-12-27 20:40](../reviews/steering-2026-12-27-2040.md), inbox #276 and #277.

## 2026-12-28 — Steering 03:30: more Snakemake rows, and a clean-up before the next rounds (assumed: steering)

- **Decided.** Admitted G3-SMK-CAND-MORE (candidates and plan of a round 28) and G3-EMPTY-IMAGE (code only). The reading of round 22 ends with a clean-up of `/scratch`. Rounds run at most 7 pipelines at once. Round 26 stops once Nextflow is at 100. The order of the rounds does not change.
- **Why.** Nextflow is at 90 with 31 rows ready; Snakemake is at 55 with 40 new rows for 45 missing. The 11.4 million files leave room for the modules or for round 24, not both. Ten runs at once reached the thread limit of `login1`.
- **Where.** [Steering review 2026-12-28 03:30](../reviews/steering-2026-12-28-0330.md), inbox #276, #277 and #284.

## 2026-12-28 — Steering 09:00: clean between the modules and round 24, and round 30 for the new Snakemake rows (assumed: steering)

- **Decided.** No new lot. G3-R22-LEFT is merged: its clean-up of `/scratch` goes to the end of G3-R25-RUN, its two pipelines to G3-RED-SMK-2. G3-SMK-CAND-MORE plans round 30 instead of 28. The order Thomas set on 2026-12-28 does not change.
- **Why.** G3-SMK-CAND-MORE and G3-RED-SMK-2 both wrote `tests/pipelines/real/r28/`. A clean-up needs a moment with no run active, and the 11.4 million files leave room for the modules but not for round 24 after them. The cluster is reserved from 1 to 7 January, so a separate cluster lot would cost time the rounds need.
- **Where.** [Steering review 2026-12-28 09:00](../reviews/steering-2026-12-28-0900.md), inbox #276 and #285.

## 2026-12-28 — Steering 16:30: the plans of the next rounds while the cluster is out of reach (assumed: steering)

- **Decided.** Four lots admitted: G3-SMK-PREFLIGHT, G3-R28-PLAN and G3-R29-PLAN, which need no cluster, and G3-R30-RUN after round 29. Round 24 first reads the last outcomes of round 25, stops its server and cleans `/scratch`. The order Thomas set on 2026-12-28 does not change, and no round waits for the new lots.
- **Why.** The Mac has had no route to `login1` since about 13:30, so no lot was ready. No run may start after 31 December, 12:00. Round 26 lost most of its rows to launch values, sites and fetches, part of which can be checked before a launch. Rounds 28 and 29 had no plan file.
- **Where.** [Steering review 2026-12-28 16:30](../reviews/steering-2026-12-28-1630.md), inbox #276 and #286.

## 2026-12-28 — Steering 17:05: script the set-up of the rounds, and two product lots while the cluster is out of reach (assumed: steering)

- **Decided.** Three lots admitted, none needing the cluster: G3-ROUNDS-SETUP (new), G6-RUNNER-PATH and G3-SMK-VERSION-PROPOSAL (proposed earlier). G3-SET-RESOURCES-RESUME is rejected: already built. The order of the rounds does not change, and no round waits for these lots.
- **Why.** `login1` is still out of reach, so nothing was ready. The five plans hold 29 preparation steps and several server settings written as prose; done by hand, they would take hours from the runs, which must all start before 31 December, 12:00.
- **Where.** [Steering review 2026-12-28 17:05](../reviews/steering-2026-12-28-1705.md), inbox #276.

## 2026-12-28 — Steering 18:00: a plan for the 12 off-catalog pipelines no round retries, and three product gaps (assumed: steering)

- **Decided.** Four lots admitted, none needing the cluster: G4-OFFCATALOG-REST and G4-SHORT-COMMIT (new), G6-RUNNER-INSPECT and G3-CHECK-NOTES-UI (proposed earlier). The order of the rounds does not change, and no round waits for these lots.
- **Why.** `login1` is still out of reach, so nothing was ready. Round 28 retries 8 of the 20 red off-catalog pipelines; the other 12 were in no plan, so G4's 100 % could not be reached. A launch from an abbreviated commit fails, as read in the code by G3-ROUNDS-SETUP.
- **Where.** [Steering review 2026-12-28 18:00](../reviews/steering-2026-12-28-1800.md), inbox #276.

## 2026-12-28 — Steering 18:50: a plan for the 51 red pipelines no round retries, and the run of round 31 (assumed: steering)

- **Decided.** Four lots admitted: G6-RUNNER-SHEETS (proposed earlier), G3-RED-SMK-REST and G3-R33-PLAN (new, plans of rounds 32 and 33), and G4-R31-RUN (proposed earlier, needs the cluster). The order of the rounds does not change: 24, 28, 27, 29, 30, then 31; rounds 32 and 33 come after 7 January.
- **Why.** `login1` is still out of reach, so nothing was ready. 35 red Snakemake pipelines and 16 red Nextflow ones were in no plan, so 100 green pipelines per engine had few candidates left after round 30. Round 31 had a plan and no lot to run it.
- **Where.** [Steering review 2026-12-28 18:50](../reviews/steering-2026-12-28-1850.md), inbox #276.

## 2026-12-29 — Steering 15:50: the engine environment of round 28, second tries for round 24, and 45 pipelines without a `check` verdict (assumed: steering)

- **Decided.** Three lots admitted, none needing the cluster: G3-ENV-9161, G3-R34-PLAN and G3-AGREEMENT-UNJUDGED-2 (all new). The order of the rounds does not change: 28, 27, 29, 30, then 31. G3-R32-RUN stays proposed: it cannot run before 7 January.
- **Why.** `login1` is out of reach again. The Snakemake 9.16.1 environment failed to build in round 24, and 21 rows of rounds 28, 31 and 32 need it. The 13 reds of round 24 were in no plan. 45 whole pipelines run since round 21 have no `check` verdict, so the agreement figure leaves them out.
- **Where.** [Steering review 2026-12-29 15:50](../reviews/steering-2026-12-29-1550.md), inbox #276.

## 2026-12-29: the parameters a run really used (RQ-1)

- **What.** A Snakemake run records its resolved configuration as `run_inputs.kind = params_resolved`, from the engine itself (`snakemake.config`, sent by the logger plugin); a rebuilt index merges the config files and marks the result `files`. `tests/pipelines/real/coverage.py` counts, per engine, what each green pipeline's run page can show.
- **Why.** Thomas, 2026-12-29: a large gap for Snakemake (4 of 68 runs showed parameters). The engine's own `config` is exact, costs no extra parse and cannot hold back or fail a run; a spool event, unlike a file next to `rules.txt`, also reaches a central server and is replayed by the index rebuild. Nextflow waits: the head cannot export the script's and config's defaults as cheaply.
- **Where.** api §7 and §14.1, ui-spec §4.4.

## 2026-12-29: every task of a run is in a stage (RQ-2)

- **What.** Detection goes on where it gave up: module and `name__` prefixes, then for a short pipeline its ruled-off section comments or output folders, then "Other steps"; with nothing meaningful, one stage "All steps" (Nextflow too). Names first seen after the freeze get a detected stage. Declared stages do not change, so no gate can name a detected one.
- **Why.** Thomas, 2026-12-29: 24 of 68 Snakemake and 20 of 90 Nextflow green pipelines had no stage, and 9 more had tasks outside one. A wrong name is worse than "All steps", hence ordinary comments and generic folders group nothing.
- **Where.** ui-spec §5.1.1, api §7.

## 2026-12-29: a green says what it shows (RQ-3)

- **What.** An ended run lists what it does not record, and why (`not_recorded`); the RO-Crate names the parameters used; a late name never adds a ninth stage; an order number is not part of a stage name. `coverage.py --api` and `greens.py --complete` count apart the greens that show everything, "All steps" counting as no grouping, and each corpus round reports both figures and runs `greens.py --complete <db copy> --since <greens before>`. CI replays one recorded run per pipeline shape.
- **Why.** Thomas, 2026-12-29: "a green must also show every task in a stage, the parameters really used, the exact commit, the graph, the results, the provenance", and a gap must not come back unseen.
- **Left.** Nextflow sends no configuration, so no Nextflow run is complete; a DAG too large for one event is dropped.
- **Where.** ui-spec §4.4 and §5.1.1, api §5 and §7.

## 2026-12-29: the parameters a Nextflow run really used (RQ-4)

- **What.** nf-spectio sends the run's `params` at `onFlowBegin` as its own event, `nextflow.params`, masked as the Snakemake logger masks, recorded as `params_resolved`. Past the reader's caps the largest values are replaced, by name, instead of dropping them all.
- **Why.** After RQ-3 no Nextflow green was complete: only the values set at launch were recorded. Its own event, so that a dropped one loses neither the stage freeze nor the graph. All-or-nothing would lose every parameter of an nf-core run whose `genomes` map is large.
- **Left.** Defaults set only in an included module's file; the DAG of nf-core/raredisease and nf-core/viralmetagenome, too large for one event.
- **Where.** api §7 and §14.1, ui-spec §4.4.

## 2026-12-30 — Steering 05:55: the last cluster window goes to Snakemake second tries first (assumed: steering)

- **Decided.** Order before the maintenance: G3-R32-RUN, G4-R31-RUN, G3-R31-SMK (its results are round 35). G3-ENV-9161 and G3-R33-PLAN are rejected. Two new product lots: G4-ROOT-RESOURCES and G4-UNREAD-SCHEMA.
- **Why.** Nextflow reached its 100 whole pipelines (103); Snakemake is at 89, and no run may start after 31 December, 12:00. The environment was built by hand in round 28, and more Nextflow greens move no goal.
- **Where.** `docs/reviews/steering-2026-12-30-0555.md`, `.autopilot/queue.yaml`, inbox #276.

## 2026-12-30 — Steering 06:30: the round launches wait for Thomas (assumed: steering)

- **Decided.** G3-R32-RUN is replaced by G3-R32-LAUNCH, on the same branch. It and G4-R31-RUN now need Thomas's line in the inbox. G3-R31-SMK keeps the older runs, the dry runs of its second tries and the server update; its exit check asks for the plan of round 35, not for results.
- **Why.** The auto mode check refused the start of round 32's drivers. Another lot sending the same kind of command would be a way around that refusal, and a retry only fails again.
- **Where.** `docs/reviews/steering-2026-12-30-0630.md`, `.autopilot/queue.yaml`, inbox #292.

## 2026-12-30 — Steering 08:00: queue unchanged (assumed: steering)

- **Decided.** Nothing admitted, reordered or rejected.
- **Why.** No lot ran since 06:30. Four lots are already ready outside the current run's `--only` list, so more lots would only wait with them.
- **Where.** `docs/reviews/steering-2026-12-30-0800.md`, inbox #292 and #293.

## 2026-12-30 — Steering 08:55: round 35 joins the launches that wait for Thomas (assumed: steering)

- **Decided.** G3-R35-LAUNCH is admitted, after G3-R32-LAUNCH and G4-R31-RUN, and needs Thomas's line in the inbox like them. The first launch lot to run checks the updated server with two small known pipelines per engine before its own rows.
- **Why.** Its 13 rows that pass the dry run are the next Snakemake candidates after round 32. The server was updated this morning and no run has started on it.
- **Where.** `docs/reviews/steering-2026-12-30-0855.md`, `.autopilot/queue.yaml`, inbox #292 and #293.

## 2026-12-30: nf-spectio's version moves with its sources

- **Decided.** The plugin is now 0.0.2, and a test without Java fails when its sources change without a new version ([architecture §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal)). A copy is still never replaced in place. The wheels stay 0.0.1.
- **Why.** An upgraded server kept the plugin copy of an earlier build under the same version and recorded no parameters.

## 2026-12-30: a Snakemake launch is checked against the merged config

- **Decided.** Spectio validates the configuration Snakemake will see (files and launch values merged, schema defaults filled), and refuses no missing property when it cannot know it ([api §5.12](../specs/api-and-data-model.md)). The stored parameters do not change. Nextflow is unchanged.
- **Why.** Partial parameters that the engine would complete were refused: "'wald' is a required property".

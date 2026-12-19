# Scope audit of Spectio (2026-12-19)

**Question (Thomas).** Is Spectio too broad, given the cost of building it and maintaining it for years? Research only: no spec was changed. A decision goes through `/apply-findings`.

## 1. Answer

- **Yes, at the edges.** About a quarter of the built source (roughly 20,000 of 84,000 lines, tests excluded) is outside the core.
- **The core has holes.** Gates and QC checks are not built. The depictio and LabID links are not in the product. Kubernetes runs nothing but the server.
- **Delegating is not free.** To let depictio or Galaxy carry a feature, Spectio first needs the hand-off to them, and neither is built.

## 2. How to read the table

- **Verdict.** *core*: Spectio does it. *delegate*: another tool or the site does it, and Spectio links to it. *defer*: no new work until someone asks; built code is frozen or removed (§4 says which).
- **Core** is the brief's list (run nf-core and Snakemake unchanged on HPC and Kubernetes, per-step monitoring, gates and QC, resume, failure diagnosis, depictio and LabID link), plus what the [release criteria](../playbooks/next-wave.md) need (central UI, any pipeline).
- **Size.** Source lines without tests, counted on this branch (`04d42c66`): S < 500, M 500 to 2,000, L 2,000 to 5,000, XL > 5,000. For unbuilt items (marked *est.*), a guess at the same scale from the spec's moving parts. Not a measurement, and not a time estimate.
- **Upkeep** (low, med, high) is a judgement from moving parts: outside formats, outside APIs, security surface, UI states.
- **Paths.** `S/` = `packages/spectio-server/src/spectio_server/`, `C/` = `packages/spectio/src/spectio/`, `W/` = `web/src/`. "None" means a code search of `packages/` and `web/src` found no route, table or screen. Nothing was run.
- Spec names: api = api-and-data-model, arch = architecture-plugins-and-packaging, sched = schedulers-and-monitoring, ui = ui-spec, checks = checking-scenarios, auth = authentication-and-access, admin = admin-and-operations.

## 3. Features

| # | Feature (spec) | Verdict | Built? Evidence | Size · upkeep | Who else would carry it |
|---|---|---|---|---|---|
| 1 | Run Nextflow and Snakemake unchanged: bridges, runner, head on the login node (arch §13; sched §6) | core | yes: `engine-bridges/`, `C/runner/` | XL · high | nobody |
| 2 | Watch runs started from a terminal (arch §13.8) | core | yes: `C/runner/observed.py` | S · med | |
| 3 | Launch form from the parameter schema (ui §4.6; api §5.2, §5.12) | core | yes: `W/launch/wizard/` | L · med | |
| 4 | Per-step monitoring: tasks, processes, logs, job files, live updates (api §5, §8; ui §4.4) | core | yes: `S/projector/`, `S/api/runs_read.py`, `S/api/stream.py` | XL · med | |
| 5 | Stages above processes and rules (ui §5.1) | core | display only: `spectio_sdk/stages.py:4` refuses gate keys | M · low | |
| 6 | **Minimal gate:** checks after a stage, stop, approve, resume (synthesis §5, §5ter; checks §7) | core | **no**: `S/store/schema.py:396` "no gates in 0.0.1"; only unused `awaiting_review` states | L *est.* · high | Galaxy has a review pause for Galaxy workflows only ([landscape](landscape-2026-10-26.md)) |
| 7 | **QC checks on outputs**, MultiQC first (checks §4) | core | **no**: none | L *est.* · high | depictio recipes for the numbers, not the verdict ([note](depictio-qc-integration-2026-10-26.md)) |
| 8 | Resume, relaunch, run history (api §5.1) | core | yes: `S/resume.py`, `S/api/relaunch.py` | L · med | |
| 9 | Failure diagnosis (arch §13.7) | core | yes: `S/failure.py`, `W/runs/FailureBanner.tsx` | L · med | |
| 10 | Scheduler facts: accounting, stall, efficiency, partitions (sched §3) | core | partial: `C/runner/squeue.py:35` asks state only, so no pending reason | M · med | |
| 11 | `spectio check`, any pipeline (cli §7) | core | yes: `C/check.py` | M · med | |
| 12 | **depictio hand-off** (api §13.3) | core | **no**: `W/runs/ResultsCards.tsx:28` `DEPICTIO_PUSH_ENABLED = false`; only a demo script in `dev/demo/` | M *est.* · med | |
| 13 | **LabID link** (api §2 A, §14) | core | **no**: stubs and a local demo in `dev/demo/` | M *est.* · med | |
| 14 | RO-Crate export (api §10) | core | partial: export only, `S/api/ro_crate.py` | S · low | |
| 15 | API and personal tokens (api §4, §5; auth §3) | core | yes: `S/api/tokens.py`; two scopes | M · med | |
| 16 | Central UI: OIDC, users, groups, run sharing, audit, user-owned runners (auth; api §6) | core | yes: `S/app.py:225-241`, `S/auth/`, `S/runner_routes.py` | XL · high | |
| 17 | Environments, computes, execution profiles, kept minimal (api §5.4, §5.13) | core | yes: `S/api/computes.py`, `W/compute/` | L · med | |
| 18 | Results: open MultiQC and HTML reports, list and download (api §5.3) | core | yes: `W/runs/ReportViewer.tsx`, `S/files/` | L · med | |
| 19 | Backup, restore, migrations (admin §4.3) | core | yes: `S/backup.py`, `C/cli/admin.py` | M · med | |
| 20 | Small catalog: save a pipeline and revision (api §5.6) | core | yes: `S/api/catalog.py` | M · low | |
| 21 | Kubernetes execution (sched §4; arch §7.5) | core | **no**: `C/environments.py:213` `local` or `slurm`; `deploy/k8s/` hosts the server only | XL *est.* · high | Seqera for Nextflow **[to be validated]** |
| 22 | Bell notifications, pin and delete runs (api §5.9) | core | yes: `S/api/notifications.py`, `S/api/runs_manage.py` | S · low | |
| 23 | File explorer and previews of text, tables, JSON, images (api §5.3; ui §4.4.1) | delegate | yes: `W/runs/FilePreview.tsx`, `explorer.ts`, `DataGrid.tsx` | M · med | Open OnDemand [Files app](https://osc.github.io/ood-documentation/latest/customizations.html), where a site runs it |
| 24 | TIFF, OME-TIFF, OME-Zarr viewers (api §5.3.1) | delegate | yes: `W/runs/imaging/` | L · high | an image tool; depictio or Galaxy support **[to be validated]** |
| 25 | Path browser and sample sheet editor (api §5.15) | delegate | yes: `S/api/browse_paths.py`, `W/launch/wizard/SheetEditor.tsx` | L · med | OOD Files app (row 23); LabID for sheets **[to be validated]** |
| 26 | Config layers, admin rules, config editor and preview (api §5.14) | delegate | yes: `W/launch/config/`, `S/api/configlayers.py` | L · high | the engines' config files and site profiles; an extra file already passes (api §5.7) |
| 27 | Performance screen, resource plots (api §5.5; ui §4.12) | delegate | no: none (numbers per job exist) | L *est.* · med | [Nextflow reports](https://docs.seqera.io/nextflow/reports); Snakemake equivalent **[to be validated]** |
| 28 | Rich review views, plots across samples or runs (checks §8; api §13.6) | delegate | no: none | XL *est.* · high | depictio renderers ([note §1.5](depictio-qc-integration-2026-10-26.md)); embedding them **[to be validated]** |
| 29 | Data histories, dataset sharing, quotas (beyond a run) | delegate | no: none | L *est.* · high | [Galaxy](galaxy-scenarios-2026-12-18.md) §9.1, once outputs are pushed there (its B1) |
| 30 | Run report by email and chat (next-wave T10) | delegate | no: none | M *est.* · med | [Nextflow `-N`](https://docs.seqera.io/nextflow/notifications); Snakemake equivalent **[to be validated]** |
| 31 | Edit files, redo with new parameters, AI proposals, live checks, review queue (checks §5, §6, §11; synthesis §5bis) | defer | no: none | XL *est.* · high | |
| 32 | Workflow graph (api §5.11; ui §4.14) | defer | yes, on by default: `C/config.py:134`, `W/runs/graph/`, `S/api/graph.py` | XL · high | the engines' own DAG output **[to be validated]** |
| 33 | Runs of one module or rule (api §5.10) | defer | partial, flag off: `C/config.py:165`, `S/targets.py` | M · med | |
| 34 | nf-core and Snakemake registry search, rich pipeline pages (api §5.6) | defer | yes: `S/registries.py`, `W/catalog/PipelinePage.tsx` | M · med | the registries' own sites |
| 35 | Profile pictures (auth §3.1) | defer | yes: `S/avatars.py` | M · med | initials |
| 36 | New phone and tablet layouts (ui §4.11) | defer | yes for built screens: `W/phone.test.tsx` | cross-cutting · med | |
| 37 | Demo mode, previews, public instance (dev-env §7) | defer | demo mode yes: `W/demo/`; public instance no | M · med | |
| 38 | General plugin framework: kinds, scaffold, catalogue, viewer plugins (arch §2 to §5) | defer | no: no plugin discovery in `packages/` | L *est.* · high | |
| 39 | Brokers, task ledger screen, Postgres, Compose, Helm (arch §7; admin §3.1) | defer | no (SQLite; Kustomize only) | L *est.* · high | |
| 40 | WES, MCP, webhooks, embedded elements (api §2, §8, §9) | defer | no: none | L *est.* · high | |
| 41 | Passwords, SAML, anonymous share links, service accounts, pipeline provisioning, public projects (auth §2, §4; admin §2.3, §2.4) | defer | no: none | L *est.* · high | the site's identity provider |
| 42 | Telemetry, activity and web analytics (telemetry spec) | defer | no: none | M *est.* · med | |
| 43 | Branding, settings and plugin screens, maintenance mode (admin §4) | defer | no: none | M *est.* · low | |
| 44 | CWL, WDL, other schedulers, slurmrestd (sched §5) | defer | no: none | XL *est.* · high | Toil for CWL and WDL ([landscape](landscape-2026-10-26.md)) |
| 45 | Galaxy tool and Open OnDemand app for Spectio ([interop](interop-2026-12-15.md) I1, I2, I6) | defer | no: spikes only, `spikes/` | M *est.* · med | I5, a plain link from OOD, needs no code |
| 46 | depictio shared libraries (cli §4; [reuse](../specs/depictio-ecosystem-reuse.md)) | defer | no: code copied or ported, e.g. `S/auth/oidc.py` | L *est.* · med | |
| 47 | Docs extras: figures, casts, videos, captures (documentation-system) | defer | yes: `tools/diagrams/` (23,000 lines), `tools/media/` | XL · low | |

**Count:** 22 core, 8 delegate, 17 defer.

## 4. Top 10 cuts and deferrals

**Not retained** (Thomas, 2026-12-19): nothing is removed (§7). The list stays as a record of where the upkeep is.

"Saving" is code no longer maintained (built) or never written (unbuilt). *Remove* deletes code. *Freeze* keeps it but stops new work, so it saves less: tests and dependency updates remain.

| Rank | Cut | Action | Saving (rough) |
|---|---|---|---|
| 1 | Review system reduced to one minimal gate (rows 6, 7 first; rows 28, 31 out) | do not build | the largest: avoids two XL *est.* blocks and brings the core gate earlier |
| 2 | Workflow graph (32) | remove, or flag off and freeze | ~5,400 lines and ~1,100 test lines; a second main view to keep in step with both engines |
| 3 | Config layers, admin rules, config editor (26) | remove; keep the extra config file | ~3,700 lines; no more chasing both engines' config syntax |
| 4 | Sample sheet editor and path browser (25) | freeze; keep a typed path that is checked | ~2,000 to 3,400 lines (the higher count includes the input cards) |
| 5 | Imaging viewers (24) | remove; show the path and a download | ~2,100 lines, ~1,700 test lines, a WebGL stack |
| 6 | Explorer and previews down to report, list, download (23) | trim | ~1,800 lines; fewer file formats to serve safely |
| 7 | Registry search and rich pipeline pages (34) | freeze | ~1,800 lines; no dependence on two outside list formats |
| 8 | One-module runs and profile pictures (33, 35) | remove | ~1,600 lines; one flag and one outbound fetch gone |
| 9 | WES, MCP, webhooks, embed, extra sign-in methods (40, 41) | do not build | two L *est.* blocks, mostly security surface |
| 10 | Plugin framework, brokers, Postgres, Compose, Helm (38, 39) | do not build until a second user of each exists | two L *est.* blocks and their test matrix |

Ranks 2 to 8 together are about 18,000 to 20,000 built lines.

## 5. Questions for Thomas

1. **Smallest gate first?** Example: nf-core/rnaseq finishes alignment; one sample maps at 41 % (rule: at least 60 %); the run stops; you see that table and click *Approve* or *Stop*. No sliders, no file editing, no AI. Recommended: yes.
2. **Imaging viewers: remove?** Example: you click an OME-Zarr in Results. Today a WebGL viewer opens; after the cut you get its path and a download. Recommended: remove, unless a named user needs it now.
3. **Workflow graph: remove or freeze?** Example: on a sarek run the graph disappears; stages and the process list stay. Recommended: flag off now, remove at the next milestone if nobody asks.
4. **Config editor or plain files?** Example: a lab wants more memory for `STAR_ALIGN`. Today: a rule in Spectio's Compute page. After: three lines in their own `nextflow.config`, attached at Launch. Recommended: plain files.
5. **Is Kubernetes execution core now?** The core list says "HPC/K8s", the 2026-11-24 decision says jobs do not run on Kubernetes. Example: pilot users run rnaseq on SLURM only until a second site asks for pods. Recommended: later.
6. **depictio link before more Spectio screens?** Example: at the end of an rnaseq run, *Send to depictio* opens a dashboard; the button exists but is switched off. Recommended: yes, it is what lets rows 24 and 28 be delegated.

## 6. Not verified

- Nothing was run: "built" means code exists on this branch, not that it works.
- The external pages linked in rows 23, 27 and 30 were read on 2026-12-19; the other outside claims come from the dated notes linked beside them.
- Line counts group files by hand, so each saving may be off by a few hundred lines. Removing code may also need shared code to be rewritten.
- Whether depictio or Galaxy can show TIFF and OME-Zarr; whether depictio's renderers can be embedded.
- Whether the target site runs Open OnDemand. Without it, rows 23 and 25 fall back to the shell and `scp`.
- Snakemake equivalents for rows 27 and 30, and engine DAG output for row 32.
- Who uses the imaging viewers, the graph or the config editor today: no usage data exists.

## 7. Thomas's answers (2026-12-19) and the core

- **Nothing is removed.** The aim is only to name the core of the product. The *delegate* and *defer* verdicts of §3 mean "not core"; no freeze or removal is decided.
- **The minimal gate comes first** (question 1: yes), ahead of the depictio link.
- Questions 2 to 4 are answered by "nothing is removed". Questions 5 and 6 stay open.

The 22 core rows of §3, in two layers:

| Layer | In the product | Missing |
|---|---|---|
| **Heart:** why Spectio exists | run Nextflow and Snakemake unchanged (1), per-step monitoring (4), resume (8), failure diagnosis (9) | **gate (6)**, QC checks (7), depictio (12), LabID (13), Kubernetes execution (21) |
| **Support:** needed to use the heart | rows 2, 3, 11, 15 to 20, 22 | partial: stages, display only (5), scheduler facts (10), RO-Crate (14) |

Nothing here changes a spec. The gate becomes a build lot when Thomas asks for it.

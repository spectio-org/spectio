# UI pages: where each ui-spec screen stands (G7, 2026-12-15; refreshed 2026-12-23)

The measure for goal G7: every screen of [`ui-spec.md`](../specs/ui-spec.md) §4 on the canon (`design/ui-canon.md`). Facts come from `design/ui-canvas/`, `web/src/` and `git log`. The 2026-12-15 lot drew no board and wrote no code; the 2026-12-23 refresh is docs only.

How to read the columns.
- **Board chosen?** `Index 2026-12-01` means the board is marked "Chosen by Thomas, 2026-12-01" in `Proposal-Index.dc.html` (Launchpad-B, Launch-A, Compute-B, Home-A, Pipeline-C, Run-C). Inbox numbers are not recorded for these choices. `not recorded` means a board exists and was built, but no choice is written down. `—` means no proposal board.
- **Built on canon?** `yes` = a web page was built from a proposal board, commit given. `partly` = a web page exists but no board choice or canon check is recorded for it. `no` = no web page. `ux-reviewer` checked 4.2, 4.4, 4.5, 4.6, 4.7 and 4.14 on 2026-12-27 and its findings are fixed; a second pass the same day checked 4.3, 4.8, 4.9, 4.10, 4.12, 4.15 and the check card ([inbox #282](../reviews/inbox.md) for what was not applied); on any other row `yes` means "built from the chosen board", not "reviewed".

| id | Page | Board(s) in design/ui-canvas | Board chosen? (inbox # or —) | Built on canon? (yes / partly / no, with the commit or file) | Next step |
|---|---|---|---|---|---|
| 4.1 | Landing page (public site) | `Landing.dc.html` (marketing draft); spec says `docs/index.md` owns the real page | — (spec: board is a draft for a later release) | no: no web page; `web/src/about/AboutPage.tsx` is the About page, not the landing | none for the app; the docs landing is owned by documentation-system §2 |
| 4.2 | Overview (Home) | `Overview`, `MOverview`, `Proposal-Home-A`, `-B`, `-H`, `LiteHome`, `MLiteHome` | Home-A: Index 2026-12-01; Home-H (the one built): not recorded | yes: `2510eb6a` (Home H), `web/src/home/HomePage.tsx` | record Home-H as chosen; `ux-reviewer` 2026-12-27, findings fixed |
| 4.3 | Runs — table and rows | `RunsTable`, `RunsRows`, `RunsCompare`, `MRuns`, `LiteRuns`, `MLiteRuns`, `Proposal-Runs-A`, `-B` | A (inbox #180, Thomas 2026-12-27) | yes: `web/src/runs/RunsPage.tsx`, layout A of `Proposal-Runs-A` (2026-12-27; ui-spec §4.3 note) | `ux-reviewer` 2026-12-27, findings fixed |
| 4.4 | Run detail | `RunDetail`, `RunFailed`, `RunObserved`, `RunOutputs`, `RunScheduler`, `RunLiveChecks`, `Proposal-Run-A`, `-B`, `-C`, `-G`, `-I`, `LiteRunDetail` and the `LiteRun*` set, `MRunDetail` | Run-C: Index 2026-12-01; Run-I (graph and resources): not recorded | yes: `web/src/runs/RunDetailPage.tsx`, `7332ecd3` board Run I then `3089e6ae`, `2ab0498c` (Params-I), `11d70a61` (Results-H) | record Run-I as chosen; `ux-reviewer` 2026-12-27, findings fixed |
| 4.5 | Review | `Review*` boards (`Review`, `ReviewQueue`, `ReviewCells` and 25 more; `MReview`, `MReviewCells`, `MReviewQueue`); `Proposal-Review-A`, `-B` (#218) | A (inbox #218, Thomas 2026-12-22) | yes: `web/src/review/`, `65cdd13f` (layout A), then `6b9316c8` | build what the API does not serve yet: suggestions, bulk actions, assignment, item decisions, the Samplesheet, Parameters, Files and History tabs, report evidence and run health (ui-spec §4.5); what is built: `ux-reviewer` 2026-12-27, findings fixed |
| 4.6 | Launch and relaunch | `Launch`, `LaunchBatch`, `LaunchChain`, `LaunchMap`, `LaunchReview`, `LaunchSamplesheet`, `LaunchSnakemake`, `LaunchGitNoSchema`, `RelaunchDialog`, `Proposal-Launch-A`, `-B`, `Proposal-LaunchInputs-J`, `-K`, `LiteLaunch`, `MLaunch` | Launch-A: Index 2026-12-01; LaunchInputs-K: not recorded | yes: `web/src/launch/`, `b05421d5` (Inputs step), `a08e2a85` (Parameters cards, 3-pane picker), `8fbb5ceb` (Browse, samplesheet as a table) | `ux-reviewer` 2026-12-27, findings fixed |
| 4.7 | Workflows catalog and workflow detail | `Workflows`, `WorkflowsCatalog`, `WorkflowDiscovered`, `WorkflowImport`, `WorkflowOverlay`, `WorkflowVersions`, `WorkflowSnakemake`, `Proposal-Launchpad-A`, `-B`, `Proposal-Pipeline-A`, `-B`, `-C`, `-H`, `Proposal-Catalog-L`, `Proposal-CheckCapabilities`, `LiteCatalog` | Launchpad-B and Pipeline-C: Index 2026-12-01; Pipeline-H, Catalog-L: not recorded; CheckCapabilities-A: inbox #208 | yes: `web/src/catalog/`, `4fe84578` (add from nf-core or the Snakemake catalog), `c8a440b0` (Inputs tab, Overview), "Can it run here?" card (2026-12-27, `CheckCard.tsx`) | `ux-reviewer` 2026-12-27, findings fixed; the "Can it run here?" card is not reviewed yet |
| 4.8 | Environments | `Environments`, `EnvAccess`, `EnvCapacity`, `EnvConnect`, `EnvKubernetes`, `EnvLocal`, `EnvSoftware`, `EnvStorage`, `Proposal-Compute-A`, `-B`, `Proposal-ConfigLayers`, `Proposal-ConfigSimple`, `Proposal-Profiles`, `LiteEnvironments`, `MEnvironments` | Compute-B: Index 2026-12-01; Environments layout A: inbox #279 (assumed, 2026-12-27) | partly: `web/src/compute/` (`Environment.tsx`, `Runner.tsx`): layout A of `Proposal-Environments` on the routes served today (2026-12-27; ui-spec §4.8.2). Compute owns the section; the `Env*` boards only give content | the server routes ui-spec §4.8.2 lists, then `ux-reviewer` once |
| 4.9 | Administration | `AdminBackups`, `AdminBranding`, `AdminGroups`, `AdminHealth`, `AdminLogs`, `AdminMaintenance`, `AdminPlugins`, `AdminRestore`, `AdminTasks`, `AdminNav`, `MAdmin`, `SettingsUsers`, `SettingsServiceAccounts`, `Projects`, `ProjectDetail`, `Proposal-Admin-A`, `-B` | A (inbox #259, Thomas 2026-12-27) | partly: `web/src/admin/`: Users, Groups, Runners, Audit on layout A (`ui-build-admin`, 2026-12-27), Health with the runners on `GET /admin/health` (2026-12-27); no Backups, Branding, Logs, Maintenance, Plugins, Restore or Tasks pages | the pages left, as their routes come |
| 4.10 | User profile | `Proposal-Profile-A` (chosen, assumed, inbox #279); `Profile`, `LiteProfile`, `MLiteProfile` replaced | 2026-12-27 | built as far as the routes serve: `web/src/profile/`; `web/src/shell/account/` | `ux-reviewer` 2026-12-27, findings fixed |
| 4.11 | Phone and tablet | `M*` and `MLite*` boards (about 45), `MobileTabbar`, `MobileTopbar` | — | partly: `web/src/phone.test.tsx` only; no phone layout check against the boards is recorded | one Playwright phone pass per built page, after the pages above are reviewed |
| 4.12 | Performance (0.0.2) | `Proposal-Performance-A`, `-B` | A (inbox #194, Thomas 2026-12-27) | yes: the run's tab (`web/src/runs/PerformanceTab.tsx`) and the Performance page (`web/src/performance/`, 2026-12-27) on A; differences in the ui-spec §4.12 notes of 2026-12-27 | `ux-reviewer` 2026-12-27, findings fixed |
| 4.13 | Tables in AG Grid | none (no board; the spec is the contract) | — | partly: `ag-grid` is in `web/package.json`; shared `web/src/runs/DataGrid.tsx`, `LazyGrid.tsx` | 4 grids use AG Grid; 15 plain `<table>` elements and 6 Mantine `Table` uses (one of them the shared `AdminTable`, 13 instances) do not: see § Tables not in AG Grid; the conversion waits for the 4.13 milestone or a board |
| 4.14 | Workflow graph (0.0.2, flag `graph_view`) | `RunGraph`, `MRunGraph`, `Proposal-Run-I` | not recorded | yes: `web/src/runs/graph/` (`GraphPanel`, `Code.tsx`), `3089e6ae` (graph takes the stage, legend in the toolbar) | `ux-reviewer` 2026-12-27, findings fixed |
| 4.15 | Runs that target one module or one rule (0.0.2) | `Proposal-Target-A`, `-B` | A (inbox #195, Thomas 2026-12-27) | yes, run page on A: `web/src/runs/target.tsx`, `RunHeader.tsx`, `TargetSteps` in `RunDetailPage.tsx`; with stages, the chain opens the Stages card | `ux-reviewer` 2026-12-27; two findings open (inbox #282) |

**Pages on canon: 7 / 15** (4.2, 4.4, 4.5, 4.6, 4.7, 4.12, 4.14 are built from a board; recounted 2026-12-27). All of those are reviewed against the canon (2026-12-27).

**Picks open:** none. Chosen on 2026-12-27, layout A each time: 4.3 Runs (inbox #180), 4.9 Administration (#259), 4.12 Performance (#194), 4.15 Target (#195), and the `check` card of 4.7 (#208). **Next boards to draw:** none of these two: 4.8 Environments (Compute) and 4.10 Account have their board (layout A, assumed, inbox #279) and are built as far as the routes serve.

Open facts: which tables are still not in AG Grid (4.13) is listed in § Tables not in AG Grid (updated 2026-12-23); the Run-I, Home-H and LaunchInputs-K choices are not written in `Proposal-Index.dc.html` (its `chosen` list stops at the six of 2026-12-01).

## § Tables not in AG Grid

Updated 2026-12-23 at HEAD (the 2026-12-17 audit was at `eb282b88`): `web/src/**/*.tsx`, tests excluded. Read-only; no code changed.

**In AG Grid (4 grids):** `web/src/runs/RunsPage.tsx:873` (Runs list), `web/src/runs/FilePreview.tsx:330` (file preview), `web/src/runs/ProcessMaster.tsx:227` (units in flight; moved to the grid in `a0c8b749`) and `web/src/runs/ResultsBrowser.tsx:324` (results; `3b3f8331`), all through `LazyGrid` (`web/src/runs/LazyGrid.tsx`) over `DataGrid` (`web/src/runs/DataGrid.tsx:61`, the only `AgGridReact`).

**Plain `<table>` (15 elements, 13 files):**

| Page | file:line | Note |
|---|---|---|
| Home | `web/src/home/ActivityCard.tsx:73` | screen-reader twin of a chart (`sp-sr`), not a visible table |
| Launch, Review step | `web/src/launch/wizard/ReviewStep.tsx:96`, `:119` | changes and cache; changed parameters |
| Launch, sheet editor | `web/src/launch/wizard/SheetEditor.tsx:149` | editable sample sheet rows |
| Launch, inputs | `web/src/launch/wizard/InputsCards.tsx:647`, `:851` | inputs list; samples the pipeline will find |
| Catalog | `web/src/catalog/Markdown.tsx:184` | tables inside rendered markdown (not convertible as such) |
| Catalog, pipeline page | `web/src/catalog/PipelinePage.tsx:501` | |
| Catalog | `web/src/catalog/SheetColumns.tsx:11` | sample-sheet columns |
| Catalog | `web/src/catalog/CatalogExtras.tsx:184` | presets |
| Run detail | `web/src/runs/RunDetailPage.tsx:776` | units |
| Run detail, by process | `web/src/runs/ByProcess.tsx:324` | unused processes |
| Run detail, graph | `web/src/runs/graph/GraphPanel.tsx:668` | declarations |
| Run detail, graph | `web/src/runs/graph/GraphView.tsx:913` | graph as a list (accessible twin) |
| Run detail, sharing | `web/src/runs/RunSharing.tsx:99` | |

**Mantine `Table` (6 uses):**

| Page | file:line | Note |
|---|---|---|
| Home | `web/src/home/FinishedTable.tsx:38` | finished recently |
| Catalog, run settings | `web/src/catalog/RunSettingsTab.tsx:121` | |
| Compute, rules | `web/src/compute/RulesTab.tsx:198` | |
| Review, gate page | `web/src/review/GatePage.tsx:166`, `:194` | flagged items; gate checks (added in `65cdd13f`) |
| shared | `web/src/shell/table/AdminTable.tsx:280` | the Projects-style table (sort, columns, bulk actions); 13 instances: `review/ReviewPage.tsx:155`, `review/GatePage.tsx:413`, `catalog/RegistryPanel.tsx:154`, `catalog/PipelinePage.tsx:421`, `:466`, `catalog/CatalogTable.tsx:142`, `admin/RunnersPage.tsx:53`, `admin/UsersPage.tsx:82`, `admin/GroupsPage.tsx:79`, `:182`, `admin/AuditPage.tsx:81`, `compute/ComputeTables.tsx:139`, `:296` |

**Reading.** Most tables a user sees (Admin, Compute, Catalog list) go through `AdminTable`, which is a Mantine table, not AG Grid (the choice follows the depictio Projects look; whether it stays is open). Converting is a decision for the 4.13 milestone or a board: it needs a call on whether `AdminTable` stays and which plain tables become grids.

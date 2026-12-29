# T3 · UI redesign: every ui-spec page on the canon

!!! info "2026-12-17 · `lot/G7-PROGRESS` · boards A/B drawn for Runs, Performance, Target; picks open"

This is [next-wave T3](../playbooks/next-wave.md): the UI redesign of every screen page of [ui-spec §4](../specs/ui-spec.md), run against the rules of `design/ui-canon.md`. The direction is the [UI redesign proposal of 2026-12-01](../research/ui-redesign-proposal-2026-12-01.md); under the canon's §5 process, each new layout starts as a comparison board and Thomas picks an option before anything is built.

## What changed

- **Three board lots, done.** `G7-BOARD-RUNS` (commit 6457aaf0), `G7-BOARD-PERFORMANCE` (69bec3ac) and `G7-BOARD-TARGET` (defca6e9) drew comparison boards A and B for ui-spec §4.3 Runs, §4.12 Performance and §4.15 Target, each with A recommended, and parked the pick as inbox #180, #194 and #195.
- **Boards follow the canon.** `design/ui-canon.md` §5: a board is a `design/ui-canvas/Proposal-<Page>-<Letter>.dc.html`, listed in `Proposal-Index`, rendered at 1440 wide, with a decision strip (question, one-line differences, recommendation, build cost), panels side by side (Current, the depictio reference, the options), a states row and phone panel for the recommended option only, and the §6 checklist before handover.
- **Nothing picked, nothing built.** All three picks are open — a UI board choice is never assumed — and the build lots `G7-BUILD-RUNS`, `G7-BUILD-PERFORMANCE` and `G7-BUILD-TARGET` wait on Thomas (`needs: thomas`).
- **Proposal, no code.** The 2026-12-01 proposal is itself a document, not a build: the chrome is already depictio's (commit b4ec4b65, #447), what falls short is structure and content, and five moves carry most of the value; most of them need no server work (phases 0 to 2), while description, versions, success rate, presets, collections and permissions need new server objects.
- **#197 is outside T3.** It is a `spectio check` verdict (conda covering a pipeline's rules), not a UI pick, and is not in the table.
- **Tables audit, 2026-12-17.** The audit at `eb282b88` counted 2 AG Grid grids, 16 plain `<table>` elements in 15 files, and 4 Mantine `Table` uses; it was read-only, no code changed. The list is in [UI pages](../plans/ui-pages.md), section "Tables not in AG Grid"; recounted 2026-12-23 at HEAD: 4 grids, 15 plain `<table>` elements, 6 Mantine `Table` uses.

## Evidence

Source: [UI pages](../plans/ui-pages.md) (G7-PAGES, 2026-12-15, refreshed 2026-12-23): 6 of 15 pages built from a board (4.2, 4.4, 4.5, 4.6, 4.7, 4.14; recounted 2026-12-23), 0 of 15 reviewed against the canon.

One row per §4.x page of ui-spec §4; "yes" means built from a chosen board — nobody has run `ux-reviewer` against these pages yet. Inbox numbers are not recorded for the "Index 2026-12-01" choices.

| ui-spec §4 page | Board | Chosen | Built |
| --- | --- | --- | --- |
| 4.1 Landing page (public site) | `Landing.dc.html` (marketing draft); spec says `docs/index.md` owns the real page | — (spec: board is a draft for a later release) | no — no web page; `web/src/about/AboutPage.tsx` is the About page, not the landing |
| 4.2 Overview | Proposal-Home-A/B/H | Home-A: Index 2026-12-01; Home-H (the one built): not recorded | yes — `2510eb6a` (Home H), `web/src/home/HomePage.tsx` |
| 4.3 Runs — table and rows | Proposal-Runs-A/B | open (#180) | no — `G7-BUILD-RUNS` waits on Thomas |
| 4.4 Run detail | Proposal-Run-A/B/C/G/I | Run-C: Index 2026-12-01; Run-I (graph and resources): not recorded | yes — `web/src/runs/RunDetailPage.tsx`, `7332ecd3` (board Run I), `3089e6ae`, `2ab0498c` (Params-I), `11d70a61` (Results-H) |
| 4.5 Review | `Review*` boards (Review, ReviewQueue, ReviewCells and 25 more); Proposal-Review-A/B (#218) | A — inbox #218, Thomas 2026-12-22 | yes — `web/src/review/`, `65cdd13f` (layout A), then `6b9316c8` |
| 4.6 Launch and relaunch | Proposal-Launch-A/B, Proposal-LaunchInputs-J/K | Launch-A: Index 2026-12-01; LaunchInputs-K: not recorded | yes — `web/src/launch/`, `b05421d5` (Inputs step), `a08e2a85` (Parameters cards, 3-pane picker), `8fbb5ceb` (Browse, samplesheet as a table) |
| 4.7 Workflows catalog and workflow detail | Proposal-Launchpad-A/B, Proposal-Pipeline-A/B/C/H, Proposal-Catalog-L | Launchpad-B and Pipeline-C: Index 2026-12-01; Pipeline-H, Catalog-L: not recorded | yes — `web/src/catalog/`, `4fe84578` (add from nf-core or the Snakemake catalog), `c8a440b0` (Inputs tab, Overview) |
| 4.8 Environments | Proposal-Compute-A/B, Proposal-ConfigLayers, Proposal-ConfigSimple, Proposal-Profiles | Compute-B: Index 2026-12-01 | partly — `web/src/compute/` (`1409f15d`, `4818ff5e`), "Compute", a different shape from the `Env*` boards; `/environments` route exists (`web/src/routes.tsx:315`) |
| 4.9 Administration (formerly Settings) | `Admin*` boards (AdminBackups, AdminGroups, AdminHealth, AdminLogs and more); no Proposal board | not recorded | partly — `web/src/admin/` (Users, Groups, Audit, Runners), `83698548`; no Backups, Branding, Health, Logs, Maintenance, Plugins, Restore or Tasks pages |
| 4.10 User profile | `Profile`, `LiteProfile`, `MLiteProfile` | not recorded | partly — `web/src/profile/ProfilePage.tsx`, `web/src/shell/account/`, commit `9a45282c` |
| 4.11 Phone and tablet | `M*` and `MLite*` boards (about 45), `MobileTabbar`, `MobileTopbar` | — | partly — `web/src/phone.test.tsx` only; no phone layout check against the boards is recorded |
| 4.12 Performance (0.0.2) | Proposal-Performance-A/B | open (#194) | no — `G7-BUILD-PERFORMANCE` waits on Thomas |
| 4.13 Tables in AG Grid | none (no board; the spec is the contract) | — | partly — 4 grids use AG Grid (`web/src/runs/DataGrid.tsx`, `LazyGrid.tsx`); 15 plain `<table>` elements and 6 Mantine `Table` uses do not (see [UI pages](../plans/ui-pages.md), "Tables not in AG Grid"); the conversion waits for the 4.13 milestone or a board |
| 4.14 Workflow graph (0.0.2, flag `graph_view`) | `RunGraph`, `MRunGraph`, Proposal-Run-I | not recorded | yes — `web/src/runs/graph/` (`GraphPanel`, `Code.tsx`), `3089e6ae` (graph takes the stage, legend in the toolbar) |
| 4.15 Runs that target one module or one rule (0.0.2) | Proposal-Target-A/B | open (#195) | no — `G7-BUILD-TARGET` waits on Thomas |

- **Runs (#180).** A is a restyle of `web/src/runs/RunsPage.tsx` cut like depictio's Projects page, about half a web lot, no new API; B is three sections (Needs you, Running and queued, Finished), about 1½ web lots plus a server lot. Recommendation (a): the canon names depictio's Projects page as the model for lists.
- **Performance (#194).** A is one card stack in the spec's order with the Runs-list filter row, no spec edit, about 2 web lots on top of the server routes of api §5.5; B is depictio dashboard tiles, needs a §4.12 edit and about 2½ web lots. Recommendation (a). The boards found api §5.5 gaps (no `pipeline_order` or `sources` in the summary groups, no `run_id` on `min_task`/`max_task`, no `sort=mem_eff|cpu_eff`, no facet counts); check that #194 is still unique when it merges (#176 collided before).
- **Target (#195).** A is a named group of kit Tags after depictio's Template cell, no spec edit, about a third of a web lot (a restyle of the built screen); B moves version, source and checksum into Facts and needs a §4.15 edit, cheaper to build. Recommendation (a). Check that #195 is still unique when it merges.

## Run quality: every task in a stage (RQ-2, 2026-12-29)

Detection only, on the corpus snapshot of 2026-12-29 (latest green run of each pipeline), before and after:

| | Nextflow, of 90 | Snakemake, of 68 |
|---|---|---|
| Runs with stages | 70, then 90 | 44, then 68 |
| All tasks in a stage | 70, then 90 | 35, then 68 |
| Of which "All steps" only | 18 | 16 |
| With "Other steps" | 0 | 7 |

The rules are in [ui-spec §5.1.1](../specs/ui-spec.md). The measure replays detection on the files' text; no run was launched.

## Next

- Thomas picks an option for #180 (Runs), #194 (Performance) and #195 (Target); all three are open, A recommended in each.
- The build lots `G7-BUILD-RUNS`, `G7-BUILD-PERFORMANCE` and `G7-BUILD-TARGET` start once their pick lands; the build follows the chosen panel exactly and `ux-reviewer` checks it once against `design/ui-canon.md`.
- Next step per page, from [UI pages](../plans/ui-pages.md):
    - 4.1 — none for the app; the docs landing is owned by documentation-system §2.
    - 4.2 — record Home-H as chosen; `ux-reviewer` once.
    - 4.4 — record Run-I as chosen; `ux-reviewer` once.
    - 4.5 — build what the API does not serve yet (suggestions, bulk actions, assignment, item decisions, the Samplesheet, Parameters, Files and History tabs, report evidence and run health); then `ux-reviewer` once.
    - 4.6 — `ux-reviewer` once.
    - 4.7 — `ux-reviewer` once.
    - 4.8 — decide whether the `Env*` boards or Compute-B own §4.8 (spec change, not a board).
    - 4.9 — draw one Proposal-Admin board (sections People, Activity, Instance).
    - 4.10 — `ux-reviewer` once.
    - 4.11 — one Playwright phone pass per built page, after the pages above are reviewed.
    - 4.13 — 4 grids use AG Grid; 15 plain `<table>` elements and 6 Mantine `Table` uses do not (the list is in [UI pages](../plans/ui-pages.md), section "Tables not in AG Grid"); the conversion waits for the 4.13 milestone or a board.
    - 4.14 — `ux-reviewer` once, with Run detail.
- Picks open (Thomas chooses): 4.3 Runs (#180), 4.12 Performance (#194), 4.15 Target (#195); boards A and B are drawn for each. Order of the next boards to draw (6 or fewer a week, Thomas chooses): 4.9 Administration, 4.8 Environments (decide the owner first), 4.10 Profile.

## RQ-1: the parameters a run used (2026-12-29)

- The Parameters tab of a Snakemake run shows the configuration Snakemake used, not only what the launch form changed; with none recorded it says why. Built and covered by focused tests with a local Snakemake 9.27.1; not yet seen on a cluster run.
- Measured on the 2026-12-29 snapshot with `coverage.py`: Snakemake parameters 4 of 68. Run on the snapshot's text copy, the merge of the files would fill 53 of 68; the other 15 have a computed or conditional `configfile:` or include.

## RQ-3: a green says what it shows (2026-12-29)

- The run page lists in one line what an ended run does not record; the RO-Crate names the parameters; CI replays seven small runs (six Snakemake shapes, one Nextflow) and fails if one of them loses an item.
- `coverage.py --api` on the 2026-12-29 snapshot, stages detected again with this code and Snakemake parameters merged from the text copy (a simulation of what a new run records), of 90 Nextflow and 68 Snakemake greens: all tasks in a stage 90 and 68; meaningful grouping 72 and 52; parameters used 0 and 50; commit 38 and 19 (every run since 2026-12-26 has it); graph 87 and 67; results folder recorded 90 and 68; provenance 3 and 11; complete 0 and 9.
- Still missing: Nextflow configuration and large DAGs (product); inputs that are directories, inline values or absent (pipeline); older runs without commit or recorded parameters (history).

Ten runs per engine, from the API's answers on that copy. **Nobody looked at the pages**, and the snapshot has no result files.

| Pipeline | Overview | Stages (first three) | Graph nodes/edges | Parameters | Provenance |
|---|---|---|---|---|---|
| nf-core/atacseq | succeeded, 265 | 8: Prepare genome + Input…, Fastq align bwa…, Merged library filter… | 75/240 | 1 at launch | no commit |
| nf-core/deepmutscan | succeeded, 67 | 4: a list of 17 process names, Calculate fitness, Report | 28/84 | 2 at launch | no commit |
| nf-core/hic | succeeded, 24 | 6: Prepare genome, Hicpro, Cooler | 24/31 | 1 at launch | no commit |
| nf-core/phaseimpute | succeeded, 36 | 7: Chrcheck…, Gl glimpse1, Vcf impute glimpse1 | 22/43 | 2 at launch | commit |
| nf-core/rnavar | succeeded, 43 | 3: Prepare genome, Rnavar, Report | 51/77 | 2 at launch | no commit |
| nf-core/variantprioritization | succeeded, 19 | 5: Reference data, Input preprocessing, Prepare somatic | 13/14 | 2 at launch | commit |
| phac-nml/gasclustering | succeeded, 8 | All steps | 9/14 | 1 at launch | no commit |
| phac-nml/gasnomenclature | succeeded, 10 | All steps | 11/19 | 4 at launch | commit |
| phac-nml/mikrokondo | succeeded, 18 | 4: Input check, Clean assemble reads, Post assembly | 46/148 | 1 at launch | no commit |
| phac-nml/typingQC | succeeded, 6 | All steps | 7/5 | 4 at launch | commit |
| IKIM-Essen/ERMA | succeeded, 35 | 8: Load db, Preprocess, Postprocess | 31/44 | 19 | commit |
| MPUSP/snakemake-simple-mapping | succeeded, 28 | 8: Process reads, Bowtie2 + Bwamem2, Star + Minimap2 | 37/45 | 9 | no commit |
| arog-bioinfo/MeeW-Assembly | succeeded, 6 | 3: Assembly, Qc, Final targets | 9/8 | 10 | no commit |
| dlaehnemann/create-ecdna-testing-data | succeeded, 169 | 6: Reference, Create circle sequences, Simulate reads | 20/27 | 4 | no commit |
| modelblocks-org/module_geo_boundaries | succeeded, 14 | All steps | 14/7 | none | no commit |
| niekwit/rna-seq-salmon-deseq2 | succeeded, 32 | 7: Fastqc, Trimming, Resources | 16/18 | 8 | no commit |
| snakemake-workflows/microsatellite-instability-detection-with-msisensor-pro | succeeded, 9 | 6: Utils, Reference, Msisensor pro panel of normals | 12/8 | none | commit |
| snakemake-workflows/rna-seq-star-deseq2 | succeeded, 51 | 6: Ref, Trim, Qc | 25/38 | 8 | commit |
| vollgerlab/StainedGlass | succeeded, 18 | All steps | 26/14 | 7 | no commit |
| zavolanlab/zarp | succeeded, 72 | 3: Paired end, Single end, Main workflow | 38/67 | none | no commit |

## RQ-4: the parameters a Nextflow run used (2026-12-29)

- The Parameters tab of a new Nextflow run shows its `params` (config and script values, params file, command line), secrets masked. Seen with local runs on Nextflow 25.10.4, 26.04.6 and 26.10.5, spool to server in tests; 25.04 only read; not yet seen on a cluster run or in the deployed app.
- Older runs keep the values set at launch, and say so.

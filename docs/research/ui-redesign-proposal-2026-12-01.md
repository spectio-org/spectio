# UI redesign proposal (2026-12-01)

Status: proposal for Thomas, no code. Author: UI architect agent. Scope: the web app (`web/src`), 0.0.1 single-user and the P4 central mode.
Inputs: screenshots in the session scratchpad (`after2/`, `after3/`, `run3/`; cited as `home.png`, `launch.png`, `launch-browse.png`, `catalog.png`, `run-1.png`, `run-jobs.png`, `run-results.png`, `single-runs.png`, `alice-runs.png`), depictio's `docs/images/glass-chrome/*.png` and `server-info-account/account-settings.png`, [ui-spec](../specs/ui-spec.md) §2, §4.6, §4.7.1, §12, [api §5.6, §5.13](../specs/api-and-data-model.md), [P4 plan](../plans/P4-multi-user.md) §1 and §4, `web/src/routes.tsx`, `web/src/api.ts`, `web/src/shell/Sidebar.tsx`.
Boards: the designer draws `design/ui-canvas/Proposal-*.dc.html` in parallel. Present at the time of writing: `ProposalSidebar` and `ProposalTopbar` (nav: Home, Launchpad, Runs, Compute, Administration, About; this document agrees with it). The page boards are referred to by the intended names `Proposal-<Page>-<A|B|C>` (for example `Proposal-Launchpad-A`, `Proposal-Home-A`, `Proposal-Compute-A`); the letters match the option letters of §4. Match names to files when the boards land.
Decisions taken as given (Thomas, 2026-12-01): Launch is a four-step wizard; the catalog becomes a Launchpad with rich cards, pipeline pages, group collections, favourites, a library of pinned versions, presets, and launch permissions; the look is depictio's, with Spectio's own colour.

## 0. Summary

- **The chrome is already depictio's** (commit b4ec4b65, #447: radii, pill fields, glass topbar and sidebar). What falls short is **structure and content**: Launch is one long form that starts with a free-text path, the catalog is a bare table of locations, run rows say nothing about the pipeline, and Run detail repeats one fact four times. A new skin would not fix this.
- Five moves carry most of the value: (1) the four-step wizard with a sticky summary; (2) Launchpad cards that say what a pipeline is and how it behaved; (3) one pipeline object with versions and presets; (4) denser Runs and a compact Run detail; (5) one vocabulary (pipeline, not workflow; one meaning for "profile").
- Most of it needs **no server work** (phases 0 to 2 of §6). Description, versions, success rate, presets, collections and permissions need new server objects (§5); permissions are a security boundary and go last.

## 1. Audit

Severity: **S1** blocks the expectation (a user cannot do the main job well or is misled); **S2** costs time or trust on every visit; **S3** polish. Ranked inside each page. "Code" means read from the source, not rendered: I had no screenshot of that page.

### 1.1 Cross-page (ranked)

| # | Finding | Evidence | Sev |
|---|---|---|---|
| X1 | Two words for one thing: "workflow" (Home CTA "Launch a workflow", Runs button, Launch title, Run list column "Workflow") and "pipeline" (Catalog, Launch section "Pipeline", `Home → Your pipelines`). | `home.png`, `launch.png`, `catalog.png`, `single-runs.png` | S2 |
| X2 | "Profile" means four things: Nextflow `-profile` (Launch "Engine profile"), an execution profile (sidebar "Profiles", Launch "Profile"), the catalog entry's `profile` and `default_profile`, and the user's Profile/Account page (`/profile`). | `launch.png` (two "profile" fields on one page), `routes.tsx` (`/profile`, `/profiles`), `api.ts:932` | S1 |
| X3 | Internal ticket and jargon leak into the UI: "coming with #361", "heads run as processes", "Engine head", "Run directory /var/lib/…". | `run-results.png`, `home.png` ("Where your runs go"), `launch.png` summary | S2 |
| X4 | The same fact is repeated: a run's name and its 6-letter id twice in a row; "Nothing has run yet" three times on Home; "Load a pipeline first" twice on Launch. | `run-1.png`, `home.png`, `launch.png` | S2 |
| X5 | Pages are not designed for their data volume: one row leaves 60% of the page empty; seven queued rows each take 114 px with an empty second line. | `catalog.png`, `single-runs.png`, `alice-runs.png` | S2 |
| X6 | The catalog's "Mine" and "Shared" entries with the same name show as two identical rows or cards, with no hint which to pick. | `catalog.png`, `launch.png`, `launch-browse.png` (MosaiCatcher and rnaseq, twice each) | S1 |
| X7 | Account and Admin are reached only from the avatar or a sidebar link that looks like a workspace section; no section colour or page identity of their own. | `launch.png` sidebar (Admin without a page title tile); `AdminPage.tsx` passes `section="home"` | S3 |

### 1.2 Home (`home.png`; `/` → `home/HomePage.tsx`)

| # | Finding | Sev |
|---|---|---|
| H1 | The hero ("Launch, watch and steer your pipelines", a three-icon diagram, a button) takes a third of the viewport and explains the product to someone who already installed it. It stays when runs exist [code: it is drawn from `HomePage.tsx`; to be confirmed with a populated server]. | S2 |
| H2 | No work shown: the page has no recent runs, no running or failed runs, no favourite pipelines. For a user with runs it would be the first thing wanted. | S1 |
| H3 | "Get started" is useful once, then dead weight; "Where your runs go" is four bullets of host detail (server host name, heads, tasks, run directory). | S2 |
| H4 | Greeting "Good evening" has no name; the two cards have unequal heights and different shapes. | S3 |

### 1.3 Launch (`launch.png`, `launch-browse.png`; `/launch` → `launch/LaunchPage.tsx`, 1927 lines)

| # | Finding | Sev |
|---|---|---|
| L1 | The first thing a user meets is a gallery of raw catalog entries (name, engine, a URL truncated mid-word "friendsofstra / ndseq/…"), then a free-text Pipeline field with a Load button, then Engine buttons ("Load the pipeline to guess the engine"). Three ways to say the same thing, none authoritative. | S1 |
| L2 | One long form, with "Where it runs" and Parameters below the fold. No sense of progress, no way to see what is left. Fold sections stand in for steps. | S1 |
| L3 | The aside Summary is eight rows of "Not loaded yet / Not chosen yet" and the "Before Launch" box says "Load a pipeline first"; the header repeats it beside a disabled Launch. A summary with nothing to summarise is noise until step 1 is done. | S2 |
| L4 | Run name and Engine profile sit with the pipeline, before the compute; the summary's Profile line is a sentence ("This machine · compute local (Local) · this machine · no limit · deploys with conda and apptainer"). | S2 |
| L5 | "Browse catalog" opens a 5-row table modal over a gallery that shows the same 5 entries. The "Defaults" column is empty. | S2 |
| L6 | No presets, no "from last run" choice at the start (Copy to a new launch exists only from a run). | S2 |

### 1.4 Catalog (`catalog.png`; `/catalog`, `/catalog/$name` → `catalog/*`)

| # | Finding | Sev |
|---|---|---|
| C1 | A table of five rows: name, engine, location, an empty "Defaults" column, Mine/Shared. Nothing says what a pipeline is for, which version is pinned, whether it works (no last run, no success rate), who may launch it. The Table/Cards switch exists, the cards are as bare. | S1 |
| C2 | No Launch action on a row (ui-spec §4.7.1 lists it as Later). The page about launchable things cannot launch. | S1 |
| C3 | Duplicate rows (X6); locations unwrapped and unlinked; the only action is Add pipeline and a "…" menu. | S2 |
| C4 | No pipeline page: `/catalog/$name` is the edit form, not a place to learn about the pipeline, its versions or its runs. | S1 |

### 1.5 Runs (`single-runs.png`, `alice-runs.png`; `/runs` → `runs/RunsPage.tsx`)

| # | Finding | Sev |
|---|---|---|
| R1 | The Workflow column shows the engine mark and the engine name ("snakemake") or a bare "wf", not the pipeline, version or catalog entry. Two runs of different pipelines look alike. | S1 |
| R2 | Queued rows are 114 px high with an empty second line (`alice-runs.png`); a finished one-row list is 50 px. Row height is not stable by state. | S2 |
| R3 | Missing columns that answer "whose, where": owner (central mode), compute, version, parameters hint. Duration header is truncated ("Durati…"). | S2 |
| R4 | The run name shows its 6-letter id in a badge beside the name that already ends with it ("snakemake-CMQ8BV CMQ8BV"). | S3 |
| R5 | No peek: every inspection is a full page load and a back. | S2 |

### 1.6 Run detail (`run-1.png`, `run-jobs.png`, `run-results.png`; `/runs/$id`)

| # | Finding | Sev |
|---|---|---|
| D1 | About 510 px (more than half a laptop viewport) go to the header, a progress bar, a two-cell tile, a folded Facts card and a chip row before the tabs begin. "Succeeded · 67/67 jobs · 1 s", "67 of 67 jobs done, took 1 s", "Jobs done 67 of 67 / Took 1 s" and "67 succeeded, 0 failed, 0 retried" are one fact four times. | S1 |
| D2 | Facts folded shows "snakemake · Snakemake 9.27.1 · head exited": engine and head state, not the pipeline, its version, its parameters or its compute. | S1 |
| D3 | The default tab, Results, opens on a path and a disabled "Send to depictio, coming with #361" before the reports; the reports are below. | S2 |
| D4 | A pinned "Log" bar covers the bottom of every tab (it overlaps the "Folders" heading in `run-results.png`). | S2 |
| D5 | The Jobs table has ten columns, six of them "—" for a local run (Duration, CPU %, Peak memory, CPU eff., Mem eff.): empty columns are not hidden. | S2 |
| D6 | One "Copy to a new launch" button and a "…" menu. Relaunch, Edit and relaunch, Resume, Save as preset and Share are not distinguishable at a glance. | S2 |

### 1.7 Compute and Profiles (code; `compute/*`, `/compute`, `/profiles`)

| # | Finding | Sev |
|---|---|---|
| E1 | Two sidebar items for one relation: an execution profile is "a compute plus resources" (`ExecutionProfile.compute`, `api.ts:932`), but the user must visit two lists. | S2 |
| E2 | The name "Profiles" collides with X2. | S1 |
| E3 | Lists and forms are separate pages (`/compute/$name`, `/profiles/$name`); no master-detail like depictio's admin lists. | S3 |

### 1.8 Admin (code; `admin/*`)

| # | Finding | Sev |
|---|---|---|
| A1 | Four links (Users, Groups, Audit, Runners) in "sidebar link" style under the page head, not depictio's tab bar with icons (`admin-light.png`). | S3 |
| A2 | Nothing about pipelines: an admin cannot see which pipelines are shared, to which group, or who may launch them. | S2 |
| A3 | A non-admin sees an empty state "Administration is for instance admins of a multi-user server" instead of no entry. | S3 |

### 1.9 Account (code; `profile/ProfilePage.tsx`, `/account`, `/profile`)

| # | Finding | Sev |
|---|---|---|
| P1 | Cards "Who the server runs as", "Config paths", "This session", "Theme": server internals first, the user's own settings last. depictio's page (`account-settings.png`) is Account, Password, CLI agents, Preferences, Getting started, Server. | S2 |
| P2 | Two routes (`/account`, `/profile`) for one page. | S3 |

### 1.10 Sign-in (code)

| # | Finding | Sev |
|---|---|---|
| G1 | `routes.tsx` has no sign-in route. `GET /auth/config` and its `AuthConfig` type exist (`api.ts:1072`), so the server can tell the UI which methods to draw; nothing draws them [verified by grep: no `sign-in` route in `web/src`]. Central mode needs this page before it can be used by anyone but the bootstrap admin. | S1 for central mode |

### 1.11 Top of the list

X6, L1, L2, C1/C4, R1, D1/D2, X2, G1 (central), H2, C2.

## 2. Information architecture

### 2.1 Navigation

Sidebar (agrees with `ProposalSidebar`): **Home · Launchpad · Runs · Compute · Administration (admins) · About**. Account is the avatar menu. Section colours (accent only, as depictio does): Home indigo, Launchpad amber, Runs violet, Compute blue, Administration cobalt.

| Change | Why |
|---|---|
| **Launch leaves the sidebar** and becomes the primary button of the topbar and of every Launchpad card, Runs, Run detail and pipeline page. | Launch is an act, not a place. The place that holds launchable things is the Launchpad. (Seqera does the same: Launch is a button on a Launchpad pipeline, [docs](https://docs.seqera.io/platform-cloud/launch/launchpad).) |
| **Catalog is renamed Launchpad.** `/catalog*` redirects. | Thomas's choice; also Seqera's word, so users coming from there know it. Label to confirm (Q2). |
| **Compute and Profiles merge** into one Compute page (§4.8). | One relation, one place. |
| **"Profiles" is renamed.** Proposed vocabulary below. | X2. |

Vocabulary (to confirm, Q3):

| Today | Proposed | Meaning |
|---|---|---|
| Workflow | **Pipeline** everywhere | A Nextflow or Snakemake pipeline |
| Engine profile (`-profile`) | **Config profiles** | The pipeline's own `-profile` list (Seqera: "Config profiles" [to be validated against its launch form, whose page returned 404 to me]) |
| Execution profile | **Resource profile** (a compute plus resources) | Where and how much |
| Compute / Environment | **Compute** | The backend |
| Catalog entry | **Pipeline** (on the Launchpad) | The saved, launchable object |
| Profile page | **Account** | The user |

### 2.2 Objects and relations

```
Group ──< Membership >── User
  │                         │
  │ owns / is granted       │ owns
  ▼                         ▼
Collection ──< (ordered) >── Pipeline ──< Version (pinned revision)
                               │  │            │
                               │  └──< Preset ─┘   (params + config profiles
                               │         │            + resource profile + resources)
              Permission(grantee, role) ─┘
                               │
Compute ──< Resource profile   │
     ▲            ▲            │
     └────────────┴──── Run ───┘  (records pipeline, version, preset, resource profile; snapshot of params)
```

| Object | Today | Proposed addition | Scope |
|---|---|---|---|
| **Pipeline** | catalog entry: `name, label, engine, location, revision, profile, params_file, profiles, default_profile, scope` (`api.ts:1013`) | `description`, `homepage`, `logo`, `topics`, `default_revision`, `versions[]`, `launchable_by`, metadata cache | mine / group / shared |
| **Version** | one `revision` string | list of pinned revisions: `{revision, label, note, state: pinned or deprecated}` plus "latest tag" resolved by `ls-remote` | per pipeline |
| **Preset** | none | named: params, config profiles, resource profile, resources, note | per pipeline; mine / group / shared |
| **Collection** | none | named, ordered set of pipelines | per group, or personal |
| **Favourite** | none | `(user, pipeline)` | per user |
| **Permission** | scope only (mine / shared by admin, `P4 §4`) | `(pipeline, grantee: group, user or everyone, role: view, launch, maintain)` | per pipeline |
| **Run** | `workflow.{location, name, version}`, `profiles`, `environment` | `pipeline` (entry name), `preset_id`, `resource_profile` | |
| **Compute** / **Resource profile** | `Compute`, `ExecutionProfile` | none; renamed in the UI only | |
| **Group** | `AdminGroup`, `me.principal.groups` | none | |

Role names follow Seqera's workspace roles (Owner, Admin, Maintain, Launch, Connect, View; Launch can launch and read pipelines, Maintain can also edit them; [roles page](https://docs.seqera.io/platform-cloud/orgs-and-teams/roles), read 2026-12-01; the page does not name the Launchpad, the mapping is mine). Spectio needs three: **View** (see the pipeline, not launch), **Launch**, **Maintain** (edit, pin versions, manage presets and collections).

### 2.3 URL scheme

Rules: ids and names in the path, view state in the query, parameter values never in the URL (they can hold paths or secrets; a draft lives in `sessionStorage` under a key in the URL). Every old URL keeps working through a redirect.

| URL | Page | Query | Replaces |
|---|---|---|---|
| `/` | Home | | same |
| `/launchpad` | Launchpad | `q`, `engine`, `collection`, `scope=mine,group,shared`, `fav=1`, `view=cards,list` | `/catalog` |
| `/launchpad/$pipeline` | Pipeline page | `tab=overview,versions,presets,runs,access` | `/catalog/$name` (edit form) |
| `/launchpad/new` | Add pipeline | `from=` (an nf-core name or a Git URL) | `/catalog/new` |
| `/launchpad/collections` and `/launchpad/collections/$id` | Collections (reserved names, like `new`) | | new |
| `/launch/pipeline`, `/launch/parameters`, `/launch/where`, `/launch/review` | Wizard steps | `pipeline`, `rev`, `preset`, `from` (run id), `draft` | `/launch` |
| `/launch?location=…`, `/launch?from=…` | redirect to the step with the same state | | today's links |
| `/runs` | Runs | `state`, `pipeline`, `owner`, `compute`, `q`, `sort` | same |
| `/runs/$id` | Run detail | `tab=overview,jobs,parameters,logs,results`; the peek drawer of §4.5 is `/runs?run=<id>` | same (`runSearch` keeps its keys) |
| `/runs/$id/report`, `/results`, `/results/file`, `/workdir`, `/workdir/file` | unchanged | | same |
| `/compute`, `/compute/$name` | Compute (computes and resource profiles in one page) | `tab=computes,profiles` | `/compute*`, `/profiles*` redirect |
| `/admin/users`, `/groups`, `/audit`, `/runners` | Administration tabs | | same |
| `/account` | Account | `section=` | `/profile` redirects |
| `/sign-in` | Sign-in (central mode) | `next=` | new |
| `/about` | About (server, version, docs) | | new, small |

Pipeline names follow `^[a-z][a-z0-9-]{0,31}$` (api §5.6); `new` and `collections` are reserved. Two entries of different scope can share a name (X6): the URL key is the name, and a clash adds `?scope=mine|shared|<group>`; the UI merges such entries into one card (see §4.2).

## 3. Flows

### 3.1 Launch wizard

Layout: a stepper across the top of the main column (four numbered steps, each with a state: untouched, valid, error, with a count), the step body below, **a sticky summary aside** on the right (on a phone: a bar at the bottom that opens a sheet), **Back and Next** at the foot of the step. Every step is reachable by clicking the stepper at any time ("back at any step"); Launch exists only on step 4 (and as "Skip to review" on steps 1 to 3 when everything is already valid, see Q10). Seqera's launch is four tabs, General config, Run parameters, Advanced settings, Summary, with Launch on the Summary tab ([Launchpad docs](https://docs.seqera.io/platform-cloud/launch/launchpad), read 2026-12-01); our order differs on purpose: pipeline and version first, parameters before where, because parameter defaults depend on the pipeline and the config profiles, not on the compute.

**Precedence of values** (low to high), shown on each field as a source chip ("schema", "pipeline default", "preset <name>", "run <id>", "edited"): schema default < config / profile default (`Inspected.defaults`, source already in `api.ts:16`) < Launchpad entry defaults (`params_file`, `default_profile`) < preset < the run being relaunched (`LaunchTemplate`) < the user's edits.

#### Step 1 · Pipeline

| | |
|---|---|
| Fields | **Pipeline** (required): a compact Launchpad (search, favourites first, collection chips, cards in a 2-column grid), preselected when the user came from a card, a pipeline page or `?pipeline=`. **Version** (required, select): the entry's default pinned version first, other pinned versions, "latest tag", and **Other revision…** (a text field, shown only when the entry allows it, Q8). **Run scope** (advanced, collapsed): whole pipeline or one module or rule (0.0.2, `target`). **Advanced: a path or Git URL** (link, below the grid): the free field of today for pipelines not on the Launchpad; shown to those who may launch unlisted pipelines (Q4). |
| Behaviour | Choosing a card or a version calls inspect at once (no Load button): spinner on the card, the engine and its version come from the entry, the schema, profiles and defaults arrive. A changed version re-inspects and keeps edits that still have a field, and lists the ones that lost theirs ("2 values have no field in 3.15.0"), as Copy to a new launch does today. |
| Validation | A pipeline and a version are chosen; inspect succeeded; the engine is known. |
| Default | The pipeline's pinned default version; the last pipeline launched is highlighted (not selected). |
| Summary shows | Nothing but the stepper and "Choose a pipeline" until chosen (no grid of "Not loaded yet", L3). Then: logo, name, version, engine and its version. |
| Errors | Inspect fails: the card keeps the selection and shows the reason inline ("revision v9 not found", "path is gone", "needs a Git credential"), with Edit pipeline for maintainers. The user has View but not Launch: the card is selectable, Next is disabled with "You can view this pipeline. Ask <group admin> for Launch". Pipeline unreachable (runner offline, central mode): "Your runner is offline" with Retry. |
| Empty | No pipelines at all: admins see "Add your first pipeline" with an nf-core search and Git URL; users see "No pipelines yet. Ask an admin to add some, or use a path" (the path link only if allowed). |

#### Step 2 · Parameters

| | |
|---|---|
| Fields | **Start from** (segmented): Pipeline defaults · **Preset** (select, from this pipeline's presets) · **A previous run** (a run picker, or preselected by `?from=`). **Config profiles** (multi-select chips; default from the entry or the preset). The parameter form from the schema in **master-detail**: group list on the left (with an error count and a "changed" count per group), fields on the right; a search box over all parameters; "Changed only" and "Required only" filters; a **YAML/JSON** toggle for the whole set. Samplesheet inputs keep the existing helper (boards `LaunchSamplesheet`, `LaunchBatch`). |
| Validation | Per field from the schema (type, enum, pattern, required) on blur; required fields without a default block Next; a missing default whose source could not be read is a warning only (`defaults_complete`, as today). Paths that the containers would not see are the existing "unmounted" warning, confirmed at step 4. |
| Defaults | Per the precedence above. |
| Summary shows | Preset in use (or "no preset"), config profiles, "12 values changed", the error count per group, a **Save as preset** button. |
| Errors | The schema cannot be read: the form falls back to the inferred schema, or a raw key and value editor, with a banner ("This pipeline has no schema; values are sent as written"). A preset whose params no longer fit the version: a banner listing the keys dropped. |
| Empty | A pipeline with no parameters: "No parameters; Next". |

#### Step 3 · Where and resources

| | |
|---|---|
| Fields | **Resource profile** (cards: name, compute, resources, software, a usable or unusable reason from `Compute.usable`). Default order: preset's > entry's `default_profile` > the user's last > the server default. **Run resources** (collapsed; CPUs, memory, time per task: today's `default_resources`). **Extra config file** (collapsed; today's `config_file`). Read-only lines: where the engine head runs, where tasks run, the run directory. |
| Validation | A usable profile is chosen; resource bounds as in ui-spec §4.6 (FU-P3-110 rows); the extra file check is today's inspect `config_file`. |
| Summary shows | Resource profile, compute, "4 CPUs · 16 GiB · 2 h per task" or "from the profile". |
| Errors | No usable compute: the step is blocked with "No compute can run this. Add one in Compute" (a link; admins only get the link). The runner is offline (503): banner with Retry; the choice is kept. |
| Empty | One usable profile: preselected, the cards collapse into one line with "Change". |

#### Step 4 · Review and launch

| | |
|---|---|
| Fields | **Run name** (optional; placeholder = the name Spectio will give), notify on finish (when the notification setting exists [to be validated against the notification spec]). Review blocks, each with an Edit link to its step: Pipeline@version; Parameters (only those changed from the defaults, with the source chip; "Show all" expands); Config profiles; Where and resources; Warnings (`code_loading`: params file, extra config; outdir clash as today). **Copy as CLI** and **Copy as API request** (`LaunchBody` is already the payload; headless parity, cheap). |
| Actions | **Launch** (primary), **Save as preset…** (name, scope, note), **Back**. |
| Validation | Every step is valid; the server's refusals (`422` with a JSON pointer) are mapped back to the step and field: a banner at the top of step 4 "2 problems", each a link that jumps to the step and focuses the field. A `409` for unmounted paths shows the existing confirm. Double submit is guarded by an `Idempotency-Key` (api §4). |
| After launch | Go to Run detail of the new run; a toast "Launched <name>" with Undo not offered (cancel is on Run detail). |
| Summary shows | The same card as steps 1 to 3, now complete; this is the card the user sees all along, filled step by step. |

**Sticky summary** (all steps): head = pipeline logo, name@version, engine; body = one row per step with its state and one line of content, each a link to the step; foot = the step's primary button (Next, or Launch on step 4), disabled with the first reason as text; below it the "Before Launch" list with **every** reason, each a link (today's rule of ui-spec §4.6, kept).

**Drafts.** The wizard keeps its state in `sessionStorage` keyed by the `draft` query value. Leaving the wizard (the Launchpad, a link) and coming back within the session: "You have a launch in progress (nf-core/rnaseq 3.14.0, step 2). Resume · Discard". Closing the tab loses it (Q11 asks about server drafts).

### 3.2 Launchpad → pipeline page → launch

1. **Launchpad.** The user scans cards. **Launch** on a card goes to `/launch/parameters?pipeline=<name>&rev=<default>` with step 1 shown valid (editable). A card's menu has **Launch with preset ▸** (lists the presets) and **Open page**.
2. **Pipeline page.** Header: logo, name, description, engine mark, scope chip, favourite star, version select, **Launch** (primary) and **Launch with preset ▾**. Tabs: Overview (README excerpt, required inputs, stats), Versions, Presets, Runs, Access.
3. **Launch** from either place lands on step 2, so the pick is not asked twice; the stepper still shows step 1 as done with a link.

### 3.3 Re-launch from a run

Run detail's primary action becomes a split button:

| Action | Behaviour |
|---|---|
| **Relaunch** | Same pipeline, version, params, resource profile (from the run's `LaunchTemplate`), new run directory. Opens the wizard at **step 4** with everything filled; one click launches; Back edits. Today's Copy to a new launch. |
| **Edit and relaunch** | Same, opened at step 2. |
| **Resume** | Unchanged (a dialog; same run directory; `-resume`). |
| **Save as preset** | Opens the preset dialog prefilled with the run's params (from `LaunchTemplate.params`, only `non_default`). |
| **Share** | Unchanged (P4 run shares). |

The wizard shows a banner "From run <name>: the compute <x> is gone, <default> is selected" when `environment_notice` is set (exists today).

### 3.4 Save as preset

From step 2, step 4, or a run. A dialog: **Name** (unique per pipeline), **Scope** (Only me · Group <g> · Everyone on this server; group and shared need Maintain), **Note**, a checklist of what is saved (parameters changed from defaults, config profiles, resource profile, resources; not the extra config file, which can hold credentials; api §5.7). Saving a preset that carries a value which loads code (`code_loading`) shows the same warning as at launch. A preset is applied by choosing it at step 2 or "Launch with preset"; applying a preset to another version re-checks every key against that version's schema.

## 4. Page layouts: options and recommendation

Letters match the board names `Proposal-<Page>-<letter>`.

### 4.1 Home

| Option | Layout | For | Against |
|---|---|---|---|
| **A** | Work-first: a "Needs attention" strip (failed runs, runs waiting; reviews when gates ship), live "Running now", "Recent runs" (8, one line each), a favourites row of pipeline chips with a Launch button each. The checklist and the hero appear only when no run exists. | Answers "what is going on" at once. | More queries on load. |
| **B** | Today's hero and checklist, trimmed. | No new code. | Does not solve H2. |
| **C** | Stat tiles (runs this week, success rate, compute use) over a recent list. | Looks like a dashboard. | Numbers with no action; success rate is not yet served (§5). |

**Recommend A.** In central mode, "Recent runs" has a toggle Mine · My groups. The checklist collapses to one line "Setup 2 of 3 · Continue" and goes away when done.

### 4.2 Launchpad (`Proposal-Launchpad-*`)

| Option | Layout | For | Against |
|---|---|---|---|
| **A** | Favourites strip, collection tabs, then a card grid, with a Cards or List switch. Filter row: search, engine, scope, "has a recent failure". | Gives the "rich card" Thomas asked for; works from 5 to 100 pipelines. | Needs the metadata of §5 to be rich; falls back to bare cards without it. |
| **B** | Left filter rail (collections, engines, scope) with a card grid. | Familiar from app stores. | Costs 240 px of width on a laptop; the sidebar is already 220 px. |
| **C** | Dense list rows (Seqera's default view), expand for detail. | Best for 50+ entries. | The logo, description and success rate are the point and shrink in a row. |

**Recommend A, with C as the list switch.** Card content, top to bottom: logo (nf-core logo, else the engine mark on a coloured tile, else a monogram), name, a **description** of two lines, chips (pinned **version**, engine, scope: Mine, a group's name, Shared), a footer **last run** (state dot and "3 d ago") and **success rate** ("92% of last 25", a small bar; hidden under 3 runs), the favourite star, **Launch** (primary), a "…" menu (Launch with preset, Open page, Edit, Share, Remove). Same pipeline at two scopes: one card, chip "Shared by <group> · you have your own copy", Launch uses the personal one and the menu offers the other (X6). Group collections show as tabs; "All" is first, "Favourites" second.

The logo source is a decision (Q9): nf-core pipelines have logos in their repositories under `docs/images/` and on nf-co.re [to be validated: exact path and licence]; `https://nf-co.re/pipelines.json` has `name`, `description`, `topics`, `releases` and `stargazers_count` but no logo field (fetched 2026-12-01; it is more than 3 MB, so it must be cached server-side, never fetched per page view). A server on an air-gapped cluster cannot fetch either, so the fallback (engine mark or monogram) has to look good.

### 4.3 Pipeline page (`Proposal-Pipeline-*`)

| Option | Layout | For | Against |
|---|---|---|---|
| **A** | Header (logo, name, description, version select, Launch) + tabs: Overview · Versions · Presets · Runs · Access. | Standard; each tab is one list or form. | Five tabs for a small pipeline. |
| **B** | One scrolling page with a right rail of "Launch" controls (version, preset, button). | Everything on one screen. | Long; the rail competes with the summary used in the wizard. |
| **C** | Master-detail: versions on the left, the selected version's README, params and runs on the right. | Good for version-heavy work. | Hides Presets and Access. |

**Recommend A.** Overview: README excerpt (sanitised Markdown, no raw HTML, as decided in ui-spec §4.7), key facts (engine, nextflowVersion or Snakemake version, default revision, location), stats (runs, last run, success rate), "Presets" quick list. Versions: pinned versions with label, note, date, runs per version, set default, deprecate; "Check for new tags" (runs `ls-remote` on the runner). Presets: the list with scope and owner, Edit and Delete. Runs: the Runs list filtered to this pipeline. Access: roles per group or user, with a "Who can launch this" summary line at the top.

### 4.4 Launch wizard (`Proposal-Launch-*`)

| Option | Layout | For | Against |
|---|---|---|---|
| **A** | Horizontal stepper on top, step body, sticky summary on the right (§3.1). | Closest to Seqera's launch form and to Thomas's wording; the summary stays in view. | The summary takes a third of the width. |
| **B** | Vertical stepper in the left of the body (steps as a list with state), body in the middle, no right aside; summary is the step 4 page only. | Wide parameter forms. | The state of the whole launch is not visible during steps 1 to 3. |
| **C** | Seqera-style tabs (General, Parameters, Advanced, Summary). | Familiar. | Tabs read as unordered; the dependency "version before parameters" is not shown. |

**Recommend A**, with the parameter step in master-detail inside the body, so that on a 1440 px screen the layout is: stepper, then [group list 200 | fields | summary 300]. On a phone: the stepper becomes "Step 2 of 4 · Parameters" with a progress bar, the summary a bottom bar.

### 4.5 Runs (`Proposal-Runs-*`)

| Option | Layout | For | Against |
|---|---|---|---|
| **A** | A dense table, 48 px rows, stable height: state, name, **pipeline@version**, compute, owner (central), started, duration, progress. State chips as today. | Fixes R1 to R3 in one place. | |
| **B** | Master-detail: list on the left, a peek panel on the right (summary, failures, Open, Relaunch). | Fast triage. | Needs width; a phone gets the list only. |
| **C** | Card rows with a progress bar (what #450 built). | Friendly. | 3 times the height of A; does not scale past 20 runs. |

**Recommend A plus an optional peek drawer from B** (click a row opens the right panel, the name opens the page). Filters: state chips (kept), pipeline, owner, compute, text; saved filters later. Bulk actions as today. The name loses its duplicate id badge.

### 4.6 Run detail (`Proposal-Run-*`)

| Option | Layout | For | Against |
|---|---|---|---|
| **A** | A 96 px head (state, name, **pipeline@version**, compute, started and duration, one progress bar) with the action split button; sticky tabs: Overview · Jobs · Parameters · Logs · Results. Overview = failures first (if any), key reports, a facts rail on the right. | Content starts at 130 px, not 510; one place for each fact. | Moves Results behind a tab. |
| **B** | Seqera-like: header, then Tasks · Logs · Metrics · Configuration · Inputs · Outputs · Run Info ([run details](https://docs.seqera.io/platform-cloud/monitoring/run-details), read 2026-12-01). | Complete; familiar to Seqera users. | Seven tabs for runs that need three. |
| **C** | Master-detail: jobs on the left, the selected job's logs, files and resources on the right. | Best for debugging. | Poor for success runs where the user wants reports. |

**Recommend A.** The log becomes a tab; a "last lines" strip appears on Overview only for a running or failed run. Empty columns in Jobs are hidden when no row has a value. Remove "Send to depictio" until it works, or render it as a real button in the head's menu. Overview for a succeeded run opens on reports (MultiQC first), then folders.

### 4.7 Compute (`Proposal-Compute-*`)

| Option | Layout | For | Against |
|---|---|---|---|
| **A** | Two tabs on one page: Computes, Resource profiles; each a list with a side form. | Smallest change. | The relation stays implicit. |
| **B** | Keep two pages. | No change. | E1, E2. |
| **C** | Master-detail with a tree: each compute has its resource profiles nested; the right side is the form of the selected node. A usable badge and the unusable reason on the compute. | Shows "a profile is a compute plus resources"; depictio's admin lists use expandable rows. | One more concept to draw (nesting) and a profile on a missing compute needs a place. |

**Recommend C** (board `Proposal-Compute-A` shows the intended page; reconcile the letter). Compute is read-only for non-admins in central mode [to be validated: P4 plan §4 puts environments under the runner's account].

### 4.8 Administration

| Option | Layout | For | Against |
|---|---|---|---|
| **A** | depictio's tab bar with icons (Users, Groups, Audit, Runners, then **Launchpad**: shared pipelines, collections, who may launch what), expandable rows. | Same look as depictio (`admin-light.png`); A2 solved. | Launchpad tab arrives with phase 6. |
| **B** | Keep link style. | None. | A1. |

**Recommend A.** A non-admin has no Administration item (A3). The Groups page gains "Can launch: n pipelines" per group.

### 4.9 Account

| Option | Layout | For | Against |
|---|---|---|---|
| **A** | depictio's collapsible sections: Account · Access and tokens (runner token, CLI tokens, sessions) · Preferences (theme, default resource profile, notifications) · Groups · Server (host, run directory, config paths, version). | Same as `account-settings.png`; internals go last (P1). | |
| **B** | Keep cards, reorder. | Cheap. | Keeps jargon in front. |

**Recommend A.** `/profile` redirects to `/account`; the avatar menu has Account, Theme, Sign out.

### 4.10 Sign-in (central mode)

| Option | Layout | For | Against |
|---|---|---|---|
| **A** | depictio's centred card with the floating triangles (`auth-login-light.png`): wordmark, "Sign in to Spectio", then what `GET /auth/config` says is on: a primary "Continue with <provider>" for OIDC, an email and password form if enabled, a magic-link field if enabled; footer for the bootstrap link. | Identical to depictio, which is the point when the two are co-hosted. | The decorative background is depictio's; use Spectio's emblem triangles. |
| **B** | A plain card, no decoration. | Calm. | Different from depictio. |

**Recommend A** with the Spectio emblem colours. Error states: provider unreachable, account not provisioned ("Ask an admin to add <email>"), session expired (`next=` returns to the page). Method list and rules: [authentication-and-access](../specs/authentication-and-access.md).

### 4.11 Look

Keep the current tokens (indigo-violet primary, paper surfaces, pill fields, glass topbar), which already match depictio's. Spectio's own colour identity = the violet primary and the emblem, plus the section accents of §2.1 (depictio uses a blue primary; its section tints are orange for dashboards, green for projects). Needed additions only: a **card** component with a logo slot and a footer stat row; a **stepper**; a **split button**; a **master-detail** pane (list, divider, detail; stacked on a phone); **source chips** for parameter provenance; a **peek drawer**. The accessibility rules of CLAUDE.md (native controls, row-named actions, nothing hover-only, `aria-modal` sheets) apply to all of them.

## 5. API and data gaps

Sizing: **S** ≤ 1 day, **M** 2 to 4 days, **L** about a week or more, for server plus the typed client; UI work is counted in §6 [estimates, not measured].

| # | Need | Today | Gap and proposed shape | Size |
|---|---|---|---|---|
| G1 | **Description, homepage, topics, logo, README** on a pipeline | `Inspected` has `name`, `version`, `engine_version`, no description (`api.ts:22`). Catalog entry has `label` only. | Add `description`, `homepage`, `topics[]`, `logo_url` to the entry, filled on Add or Refresh from: the Nextflow `manifest` scope (description, homepage, version), nf-core's `pipelines.json` for nf-core names (cached, §4.2), the Snakemake Workflow Catalog for Snakemake [to be validated: its machine-readable feed]; editable by a maintainer. README: read from the repository at the pinned revision, rendered sanitised. | M (inspect fields S, nf-core cache M) |
| G2 | **Versions list** | one `revision` string | `versions: [{revision, label, note, state}]`, `default_revision`; `GET /catalog/{name}/versions:available` (tags from `git ls-remote`, run on the runner in central mode, since fetch rights are the user's); `revision` stays as an alias of `default_revision` for old clients. | M |
| G3 | **Last run, success rate** | The run records `workflow.location` and `version`; the entry's name is not on the run (api §5.6 "Later") | Record `runs.catalog_name` (and `preset_id`) at launch. Until then, match on `(location, revision)` (S). `GET /catalog` items gain `stats: {runs, last_run: {id, state, at}, success_rate, window}` computed over **the runs the caller may read** (Q5). | S now, M with the column |
| G4 | **Presets** | none | Table `catalog_presets` `{id, catalog_name, scope owner, name, note, params (JSON), config_profiles, resource_profile, resources, created_by, etag}`; routes `GET/POST /catalog/{name}/presets`, `PUT/DELETE …/{id}` with `If-Match`; apply is client-side. In single-user mode: `presets.toml` beside `catalog.toml`, same lock and state rules as api §5.4/§5.6. Never store the extra config file (credentials, api §5.7). | M server (L with the file backend and tests), M web |
| G5 | **Collections** | none | `collections` `{id, name, group_id or null, members[] ordered}`; routes `GET/POST /collections`, `PUT/DELETE`; read = members of the group; write = Maintain of the group. | M |
| G6 | **Favourites** | none | `(principal, catalog_name)`; `PUT/DELETE /me/favourites/{name}`; list inline on `GET /catalog` as `favourite: true`. Phase 1 could use `localStorage`, which does not follow the user across devices. | S |
| G7 | **Who may launch what** | scope only (mine, shared by an admin) | Table `catalog_grants` `{catalog_name, grantee_kind, grantee_id, role}`; `GET/PUT /catalog/{name}/grants`; **enforcement at `POST /runs`**: a caller without "launch unlisted" may launch only a `(location, revision)` that matches an entry whose grants give them Launch, with the revision in its `versions`. Reads are filtered by View. | **L**: it is an authorization boundary: threat model, `test_authz_matrix` rows, security review |
| G8 | **Pipeline and compute on the Runs list** | `Run.workflow.{name, version}`, `environment` exist | Filters `?pipeline=`, `?owner=`, `?compute=` on `GET /runs`; `owner` display name on the item in central mode (principal id exists). | S |
| G9 | **Dry-run validate** to map errors to steps before Launch | `POST /runs:validate` is in the api §5 catalogue, not built (api note of 2026-10-30) | Build it (same body as `POST /runs`, no side effects, `422` pointers); the wizard calls it on entering step 4. Client-side checks cover steps 1 to 3 without it. | S to M |
| G10 | **Sign-in page** | `GET /auth/config` exists (`api.ts:1072`) | None for the server; the page is UI (M). | UI M |
| G11 | **Groups readable by a non-admin** | `me.principal.groups` has `id, name`; `AdminGroup` is admin only | Enough for scope chips and collections; a group's member count and a picker of groups for sharing need `GET /groups` (the §5 catalogue lists it; check the P4 build). | S |
| G12 | **Server drafts** (cross-device launch in progress) | none | Not needed for phase 1 to 6 (Q11). | n/a |

Every external-fact line above about nf-core or Snakemake data sources is **[to be validated]** by the `fact-checker` before the spec change (CLAUDE.md rule: external facts need a source).

## 6. Phased plan

Each phase is shippable alone and has an exit check a person can see in the running app ("done = works in the deployed app", dev mode, 2026-11-26). Phases 0 to 2 touch only `web/`.

| Phase | Slice | Contents | Needs | Exit check |
|---|---|---|---|---|
| **0** | **Quick fixes** | Vocabulary (X1; rename Catalog to Launchpad label); the catalog name clash (X6: one card, scope chips); Runs rows stable height, pipeline name beside the engine, no id badge (R1, R2, R4); Run detail head halved and the four-times fact once (D1, D2); remove "coming with #361" (X3); Home without the hero once a run exists (H1); the Account page order (P1). | nothing | Screenshots of `catalog.png`, `alice-runs.png`, `run-1.png` redone: no duplicate row, row height constant, content starts under 200 px. |
| **1** | **Wizard shell** | Four steps and the stepper over the existing form fields and its summary logic; sticky summary rewritten; step 1 picks from the existing catalog (cards) with automatic inspect; step 3 uses the existing environment, profile and run-resources blocks; step 4 review with Launch; `/launch/<step>` routes and redirects of today's `?location=` and `?from=`; drafts in `sessionStorage`. | nothing | A launch of rnaseq and of the Snakemake synthetic pipeline end to end through the four steps; Back at any step keeps values; `LaunchPage` tests ported (the 1927-line file is split by step). |
| **2** | **Launchpad v1** | New nav (Launch becomes a button; Launchpad, Compute merged; About), cards with logo or monogram, engine, version, scope, favourite in `localStorage`, Launch on a card; pipeline page v1 (Overview from the entry's fields, Runs filtered by `(location, revision)`, Edit); `/catalog*` redirects. | G8 (S) | Launchpad to wizard step 2 in two clicks; Home shows favourites. |
| **3** | **Rich pipeline objects** | G1 description, logo, topics; G2 versions and the version select in step 1; G3 `catalog_name` on the run, then stats on the cards; Versions tab; Home "Recent runs" and "Needs attention". | G1, G2, G3 (M each) | A card shows description, last run, success rate; a version can be pinned and launched. |
| **4** | **Presets and relaunch** | G4 presets; Start from and Save as preset in the wizard; Launch with preset on the card; Relaunch / Edit and relaunch / Save as preset on Run detail; G9 dry-run. | G4, G9 | Save a preset from a run, launch from it on another version, see keys dropped. |
| **5** | **Runs and Run detail redesign, Compute tree** | Runs table A with peek drawer; Run detail A (tabs, facts rail, hidden empty columns); Compute master-detail C. | G8 | `single-runs.png` and `run-1.png` equivalents rendered and reviewed. Can run in parallel with 3 and 4. |
| **6** | **Central mode** | Sign-in page (G10); collections (G5) and favourites on the server (G6); groups chips (G11); Account sections A; Admin tab bar. | P4 lots 1 to 4 | Alice and Bob each see their own and their group's pipelines, as in the P4 scenario file. |
| **7** | **Permissions** | G7 grants, the Access tab, the Administration Launchpad tab, "You can view this pipeline" states in the wizard. | G7 (L), security-reviewer | `test_authz_matrix` rows for launch-by-grant pass; a user without Launch cannot start a listed pipeline through the API either. |

Order logic: 0 and 1 fix the two biggest complaints (Launch, perceived quality) with no server change; 2 gives the Launchpad shape; 3 and 4 add the richness that needs data; 5 is independent of 3 and 4; 6 and 7 follow P4 and are last because they change who can do what.

## 7. Open questions for Thomas

| # | Question | Recommendation |
|---|---|---|
| Q1 | Launch leaves the sidebar and is a button everywhere (topbar, cards, runs). OK? | Yes. |
| Q2 | Label "Launchpad" or "Pipelines"? | Launchpad: your word, Seqera's word; "Pipelines" is the page title's subtitle. |
| Q3 | Vocabulary: Config profiles (`-profile`), Resource profile (compute plus resources), drop "Environment" and "Engine profile". | Yes (§2.1). |
| Q4 | May an ordinary user launch a path or Git URL that is not on the Launchpad? In single-user mode yes. In central mode: default off, an admin switch? | Off in central mode, switch on in Administration. |
| Q5 | Success rate and last run on a card: from all runs on the server, or only runs the caller may read? | Only runs the caller may read (no leak); an admin sees all. |
| Q6 | Roles: View, Launch, Maintain per group or user, as in §2.2; anything coarser (everyone or nobody)? | Per group, plus "Everyone on this server". |
| Q7 | Who may publish group presets and collections? | Maintain on the pipeline (presets) or on the group (collections). |
| Q8 | Versions: only pinned versions are launchable for most users, "Other revision…" only for maintainers? | Yes; a flag per pipeline "allow any revision" for open labs. |
| Q9 | Logos: fetch nf-core logos on the server (needs outbound access, cached) or bundle a set, with engine marks and monograms elsewhere? | Bundle none, cache on first Add, fall back to monograms. |
| Q10 | Allow Launch from steps 1 to 3 ("Skip to review" is the safe form)? | Only "Skip to review". |
| Q11 | Launch drafts: browser session only, or on the server so a draft follows the user across devices? | Session only until someone asks. |
| Q12 | Run detail: is dropping the pinned Log bar for a Logs tab acceptable (the Overview keeps "last lines" for running or failed runs)? | Yes. |
| Q13 | Compute for non-admins in central mode: read-only, or may a user define a profile on their own runner (today's behaviour in single-user mode)? | Users edit profiles of their own runner; computes are admin only. |
| Q14 | Colour: keep Spectio's violet primary, with depictio's neutral paper and the section accents of §2.1? | Yes. |

## 8. Thomas's choices (2026-12-01)

Boards in `design/ui-canvas/Proposal-*.dc.html`; the index (`Proposal-Index.dc.html`) marks them.

| Page | Chosen | Board |
|---|---|---|
| Launchpad | B: relaunch strip, collections beside a dense table | `Proposal-Launchpad-B` |
| Pipeline page | C (round 2): A's header, stats and tabs; Overview with B's stage outline, recent runs and a quick-launch panel that opens the wizard at Review | `Proposal-Pipeline-C` |
| Launch wizard | A: stepper on top, summary card | `Proposal-Launch-A` |
| Run detail | C (round 2): A's header, progress bar and stat row; B's process list driving the selected-process pane; timeline collapsed until task times exist (G4); finished state with outcome tiles | `Proposal-Run-C` |
| Compute | B: node meters per partition, profiles as receipts, editing in a side sheet | `Proposal-Compute-B` |
| Home | A: dashboard, empty state with a three-step Get started | `Proposal-Home-A` |

## Sources

- Seqera, Launchpad: <https://docs.seqera.io/platform-cloud/launch/launchpad> (list or tiles, sort by name or updated, label filter, Add pipeline with pre-saved parameters, four launch tabs; read 2026-12-01 through a fetch summary, so wording is **[to be validated]**).
- Seqera, monitoring overview: <https://docs.seqera.io/platform-cloud/monitoring/overview> ("Save as pipeline" from a run; search filters `status`, `label`, `username`, `runName`, `is:starred`).
- Seqera, run details: <https://docs.seqera.io/platform-cloud/monitoring/run-details> (tabs Tasks, Logs, Metrics, Configuration, Inputs, Outputs, Containers, Run Info; options menu with relaunch, resume, save as pipeline).
- Seqera, roles: <https://docs.seqera.io/platform-cloud/orgs-and-teams/roles> (Owner, Admin, Maintain, Launch, Connect, View).
- Seqera's launch form page (`/platform-cloud/launch/launch`, `/launch-form`) returned 404; nothing here relies on it.
- nf-core pipeline metadata: <https://nf-co.re/pipelines.json> (fields seen: `name`, `description`, `topics`, `releases`, `stargazers_count`; no logo field; over 3 MB; read 2026-12-01).
- depictio: `docs/images/glass-chrome/{projects,dashboards,admin}-light.png`, `auth-login-light.png`, `docs/images/server-info-account/account-settings.png` (checkout of 2026-12-01).
- Spectio: `docs/specs/ui-spec.md` §2, §4.6, §4.7, §4.7.1, §12; `docs/specs/api-and-data-model.md` §4, §5, §5.6, §5.13; `docs/plans/P4-multi-user.md` §1, §4, lot 4; `web/src/routes.tsx`; `web/src/api.ts`; `web/src/shell/Sidebar.tsx`; `web/src/admin/AdminPage.tsx`; `web/src/profile/ProfilePage.tsx`; `design/ui-canvas/ProposalSidebar.dc.html`, `ProposalTopbar.dc.html`.

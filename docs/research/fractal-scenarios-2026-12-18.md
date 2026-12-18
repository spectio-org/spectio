# Fractal and Spectio: verdicts and scenarios (2026-12-18)

- **Why this note.** The [evaluation of 2026-11-23](fractal-evaluation-2026-11-23.md) says what Fractal is and lists touch points (§5) and open questions (§5.3). It gives no verdict. This note gives a go / no-go per integration (F1 to F7) and user flows, in the shape of the [Galaxy scenarios](galaxy-scenarios-2026-12-18.md).
- **Scope.** Research and writing. Nothing is built. One check ran on a laptop (§2, tag `spk`). No Fractal server and no cluster were used.
- **What this note does not redo.** The task model, execution, OME-Zarr facts and the "must not re-implement" list stay as in the evaluation ([§1 to §3](fractal-evaluation-2026-11-23.md), [§5.2](fractal-evaluation-2026-11-23.md#52-what-spectio-must-not-re-implement)).
- **Source rule.** Pinned tags, all read on 2026-12-18 through the GitHub API (no clone needed). Anything not read in a primary source is **[to be validated]**.

| Tag | Source |
|---|---|
| `srv` | [fractal-server 2.29.0](https://github.com/fractal-analytics-platform/fractal-server/tree/2.29.0) (2026-12-17) |
| `web` | [fractal-web v1.31.0](https://github.com/fractal-analytics-platform/fractal-web/tree/v1.31.0) (2026-12-17) |
| `data` | [fractal-data v0.6.6](https://github.com/fractal-analytics-platform/fractal-data/tree/v0.6.6) (2026-12-16) |
| `ftc`, `ftt` | [fractal-tasks-core 2.1.0](https://github.com/fractal-analytics-platform/fractal-tasks-core/tree/2.1.0), [fractal-task-tools 0.5.1](https://github.com/fractal-analytics-platform/fractal-task-tools/tree/0.5.1) |
| `dep` | [depictio `main` b56cc4a470ae](https://github.com/depictio/depictio/tree/b56cc4a470ae) (2026-12-18) |
| `spk` | a local run of 2026-12-18, described in §2 |

## 1. What changed since 2026-11-23

| Repository | Releases since the note | Effect on the 11-23 note |
|---|---|---|
| fractal-server | 2.28.1 (12-03), 2.28.2 (12-16), 2.29.0 (12-17) | **New `slurm_rest` runner** (below). 2.28.1 and 2.28.2 are Apptainer lifecycle, `pre_submission_cmd` and SSH retry fixes: nothing for Spectio. [changelog](https://github.com/fractal-analytics-platform/fractal-server/blob/2.29.0/docs/changelog.md) lines 3-30 |
| fractal-web | 1.30.2 (12-03), 1.31.0 (12-17) | 1.31.0 adds the `slurm_rest` backend. Compatibility table now has 1.30.2 with server 2.28.1 and 1.31.0 with 2.29.0: this answers the "no row for 2.28.x" item of §2.4 ([version-compatibility.md](https://github.com/fractal-analytics-platform/fractal-web/blob/v1.31.0/docs/version-compatibility.md), [changelog](https://github.com/fractal-analytics-platform/fractal-web/blob/v1.31.0/docs/changelog.md) lines 3-9) |
| fractal-data | v0.6.5 (12-10), v0.6.6 (12-16, rebuild only) | S3 fixes (socket leaks, `HEAD`, timeouts). S3 paths have been served since v0.6.0 (2026-03-18, [CHANGELOG](https://github.com/fractal-analytics-platform/fractal-data/blob/v0.6.6/CHANGELOG.md)). This settles the **viewer side** of S3 (evaluation §3, FC-FR-02); the **task side** stays open |
| fractal-tasks-core | none (2.1.0 still latest) | `main` still holds the unreleased ngio 1.1 migration; last commit is a CI change (12-02) |
| fractal-task-tools | none (0.5.1 still latest) | none |
| ngio | 1.1.6 (11-30) | a dependency bound only ([release](https://github.com/BioVisionCenter/ngio/releases/tag/v1.1.6)); conda-forge also has `fractal-tasks-core` 2.1.0 and `ngio` 1.1.6 (anaconda API) |
| Website | no news post since 2026-06-30 | docs unchanged |

- **`slurm_rest`.** The runner submits, polls and cancels SLURM jobs through `slurmrestd` with the Fractal user's SSO access token. SLURM must trust the same IdP, and "the SSO `sub` is the user on the cluster" (`srv` [docs/internals/integrations/slurm_rest.md](https://github.com/fractal-analytics-platform/fractal-server/blob/2.29.0/docs/internals/integrations/slurm_rest.md), [runner/executors/slurm_rest/token.py](https://github.com/fractal-analytics-platform/fractal-server/blob/2.29.0/fractal_server/runner/executors/slurm_rest/token.py) docstring). It is the first Fractal path where the IdP identity reaches the scheduler. `FRACTAL_RUNNER_BACKEND` now allows `slurm_rest` (`srv` [config/_main.py:69-71](https://github.com/fractal-analytics-platform/fractal-server/blob/2.29.0/fractal_server/config/_main.py#L69-L71)).
- **Correction to the 11-23 note (§2.2).** Stopping a job is `GET /api/v2/project/{project_id}/job/{job_id}/stop/` (202), not `POST` ([`routes/api/v2/job.py:222-226`](https://github.com/fractal-analytics-platform/fractal-server/blob/2.29.0/fractal_server/app/routes/api/v2/job.py#L222-L226), same at 2.28.0). No other claim of the 11-23 note is altered.

## 2. New facts the verdicts lean on

| Fact | Source |
|---|---|
| **A Fractal task runs with no server.** On a laptop, `projection.py` of `ftc` 2.1.0 ran as `python projection.py --args-json a.json --out-json o.json` on a synthetic image built with ngio: exit 0, an `out.json` with one `image_list_updates` entry, a new `img_mip.zarr` next to the input. A wrong enum value was refused by pydantic (`@validate_call`), not by the JSON Schema. It resolved `fractal-task-tools` 0.5.1, `ngio` 0.5.14, Python 3.13; install took 48 s with `uv`. This turns the 11-23 *inferred* claim (row 78) into observed | `spk`; [`projection.py:19-68`](https://github.com/fractal-analytics-platform/fractal-tasks-core/blob/2.1.0/fractal_tasks_core/projection.py#L19-L68) |
| The output is **NGFF 0.4, Zarr v2**: `.zattrs`, `.zgroup`, `/` as chunk separator (`0/0/0/0/0`), an empty `tables/` group | `spk` |
| **The ftc tests need no download.** The integration test builds a 2-acquisition plate with `create_empty_plate` and `create_empty_ome_zarr` ("no Zenodo downloads required") and runs the core tasks end to end on it | [`tests/integration/test_hcs_workflow.py:1-18`](https://github.com/fractal-analytics-platform/fractal-tasks-core/blob/2.1.0/tests/integration/test_hcs_workflow.py#L1-L18) |
| **fractal-server has no personal access token.** Auth routes are `current_user`, `group`, `login`, `oauth`, `register`, `users`, `viewer_paths` (file tree at 2.29.0). The bearer JWT lives `JWT_EXPIRE_SECONDS = 180`; the cookie JWT `COOKIE_EXPIRE_SECONDS = 86400`. `FRACTAL_DISABLE_BASIC_AUTH` removes the password login | `srv` [`config/_main.py:65-67, 81`](https://github.com/fractal-analytics-platform/fractal-server/blob/2.29.0/fractal_server/config/_main.py#L65-L81), [`routes/auth/__init__.py`](https://github.com/fractal-analytics-platform/fractal-server/blob/2.29.0/fractal_server/app/routes/auth/__init__.py) |
| fractal-web's "Get token" returns the **auth cookie value**; fractal-data documents it as a bearer token for command-line use. Whether `fractal-server`'s API takes that value as `Authorization: Bearer` is **[to be validated]** | `web` [`src/routes/profile/token/+server.js`](https://github.com/fractal-analytics-platform/fractal-web/blob/v1.31.0/src/routes/profile/token/%2Bserver.js); `data` [README, "Accessing files using the token"](https://github.com/fractal-analytics-platform/fractal-data/blob/v0.6.6/README.md) |
| To submit, a client first needs a **project, a dataset and a workflow with its tasks**; then `POST …/job/submit/`. A job has three states only (`submitted`, `done`, `failed`); per-image state is in the `history` routes. The server process starts the job itself (`BackgroundTasks`) | `srv` routes `project.py`, `dataset.py`, `workflow.py`, `workflow_import.py`, `submit.py`, `history.py`; [`schemas/v2/job.py`](https://github.com/fractal-analytics-platform/fractal-server/blob/2.29.0/fractal_server/app/schemas/v2/job.py) `JobStatusType` |
| Fractal image names end in `.zarr` (`projection` refuses any other, `projection.py:46-47`). **Spectio's zarr route refuses a path with no `.ome.zarr` part** (`422 file-not-allowed`). A Zarr v2 store cannot be read from a work directory at all | [api §5.3.1](../specs/api-and-data-model.md) table step 5 and "Confinement" |
| depictio treats **any `*.zarr` folder as a store**, never descends into it, and has a *bioimage* collection (OME-Zarr, OME-TIFF, SpatialData; NGFF 0.4 or 0.5; "reference only" mode: "the server must see the same path"). So ngio tables stored inside a plate are not scanned | `dep` `depictio/project_builder/stores.py:1-12, 22`; `…/forms/BioimageForm.tsx` |
| No path named `ro-crate`, `rocrate` or `provenance` exists in the file trees of `srv` 2.29.0 or `web` v1.31.0 (names only; contents not searched). Fractal's provenance is its history tables and the job folder download | file trees; `srv` route `GET …/job/{job_id}/download/` |
| nf-core already has imaging modules: `ashlar`, `basicpy`, `bioformats2raw`, `cellpose`, `mcquant`, `raw2ometiff`, `stardist` | `nf-core/modules` master tree, read 2026-12-18 |

## 3. The matrix

Every verdict is a recommendation, *(assumed, pending Thomas)*. *Go with condition* means a spike first, then a decision.

| # | Integration | Verdict | One-line reason |
|---|---|---|---|
| F1 | Fractal tasks as steps in a Nextflow or Snakemake pipeline, no fractal-server | **Go with condition** | Observed to run standalone (`spk`). Conditions: tasks write beside their input with absolute `zarr_url`, which fights engine work directories and `-resume`; compound tasks need an init-then-fan-out step |
| F2 | Launch form generated from a task's args schema | **Go with condition** | Schemas are the nine `ftc` manifests; needs `$ref` objects, `anyOf`-null and discriminated `oneOf` widgets, reserved keys hidden (evaluation §1.3, §5.1). Rendering only, no execution |
| F3 | Spectio drives an existing fractal-server (submit, follow) | **Later** (no-go for 0.0.x) | No API token (3 min bearer JWT, 24 h cookie JWT); needs project, dataset and workflow objects first; 3-state jobs; the server runs the job itself, so Spectio's stages and gates would not exist |
| F4 | Preview of Fractal OME-Zarr output | **Go with condition** for one image; **later** for plates | One image works only if the `.ome.zarr` name rule is widened and the store is in the results (v2). HCS, labels and tables are outside 0.0.1: link out to vizarr only where a site runs fractal-data |
| F5 | Fractal results in depictio and LabID (provenance) | **Go with condition** (depictio, reference only); **later** (LabID) | depictio reads `*.zarr` bioimage stores by reference. Tables inside the plate are not scanned: an export step is needed. LabID: nothing found **[to be validated]**. Spectio writes its own run crate; Fractal has none |
| F6 | Shared identity | **Later** | fractal-server issues its own JWT; the IdP token is used only by `slurm_rest`. A shared IdP gives account matching, not token reuse |
| F7a | One generated Nextflow module per Fractal task (local `main.nf` + `meta.yml`), run through Spectio's module run | **Go with condition** | Fits the existing single-target run ([api §5.10](../specs/api-and-data-model.md), local module rules); the catalog is the manifest. Overlaps nf-core imaging modules on conversion and segmentation, not on plate and ROI-table handling [inference] |
| F7b | A Fractal workflow (ordered tasks plus args) compiled to a pipeline | **Later** | Needs the image-list and filter state machine, which Spectio must not re-implement (evaluation §5.2) |

## 4. Scenarios

Effort: S = days, M = 1 to 2 weeks, L = more.

### S1. Run a Fractal task on a plate from Spectio (F1, F2, F7a). The top scenario.

*Flow (diagram below).*
1. A scientist has an OME-Zarr plate on cluster storage, converted earlier. They open Launch and pick **Fractal tasks > Threshold Segmentation** from a catalog built from the package manifest.
2. Spectio shows a form from `args_schema_parallel`. `zarr_url` is hidden (Spectio fills it per image); nested options and the `oneOf` choice render as widgets or a JSON editor.
3. They pick the plate path. Spectio lists its images and launches a generated module run: one process per image, each given an `args.json`.
4. Spectio shows one stage with per-image counts and logs. A failed image is a failed process, retried by the engine.
5. A QC gate shows a small table (labels per well). The scientist approves.
6. Spectio keeps each `out.json` (`image_list_updates`) as an artifact and previews one output image.
7. They send the plate path to depictio as a reference-only bioimage collection.

| Item | Content |
|---|---|
| Who and where | Spectio user with a cluster account; data stays in the plate directory, read and written as that Unix user |
| Token | None beyond the Spectio session. No Fractal credential exists in this flow |
| Stores | Spectio: run, parameters, artifacts, gate decision. The zarr tree: the data. depictio: a pointer. No image list: Spectio treats `image_list_updates` as an output, not as state |
| Value | High for labs that have Fractal tasks and no Fractal server, or want gates and monitoring around them |
| Effort | **M** for one parallel task (generator plus form widgets). **L** for compound tasks (init, then fan-out) |
| Risks | Tasks that write in place or beside their input fight an engine's work directory and `-resume` **[to be validated]**. Python environment on the cluster (pixi, venv, container) is an open choice (evaluation §5.3 item 3). Plate-level files written by several images at once **[to be validated]** |
| Fractal admin | None |

```mermaid
sequenceDiagram
  autonumber
  actor U as Imaging scientist
  participant S as Spectio
  participant H as Nextflow head (cluster)
  participant T as Task process (SLURM job)
  participant P as Plate dir (OME-Zarr, cluster storage)
  participant D as depictio
  U->>S: Launch "Fractal task: Threshold Segmentation", pick plate path
  S->>S: form from args schema, zarr_url and zarr_dir hidden
  S->>H: submit generated module run
  H->>P: list images of the plate
  loop one process per image
    H->>T: args.json with zarr_url
    T->>P: write label and ROI table into the image group
    T-->>H: out.json with image_list_updates
  end
  H-->>S: events, one stage, per-image counts
  S-->>U: QC gate: labels per well table
  U->>S: approve gate
  S-->>U: run done, preview of one image, out.json as artifact
  U->>S: register plate path as a depictio bioimage collection (reference only)
  S->>D: hand-off with the path and run link
```

### S2 to S6, shorter

| # | Scenario (flow in one line) | Data and token | Value | Effort | Risks and dependencies |
|---|---|---|---|---|---|
| S2 | **Quick single task.** A user opens the catalog, picks "Project Image" (MIP), points at one image, runs it as a module run, sees the preview (F7a, F4) | Image on cluster storage; session only | Medium: a fast way to try a task | **S** after S1 | Preview needs the name rule widened and the output copied to results (see S3) |
| S3 | **Review a Fractal output.** In Run detail the user opens a result image in the Viv viewer, next to the gate table (F4) | Output published to the results by copy, not link | Medium | **S** to **M**: widen the route to `*.zarr` with a sniff of `.zattrs` or `zarr.json`, security review; plates stay a link-out | A 16 MiB per-key cap and 3 read slots apply ([api §5.3.1](../specs/api-and-data-model.md)). A link-out needs a site running fractal-data and one domain for the cookie. Plate and tables are out of 0.0.1 |
| S4 | **Plate into depictio.** After S1 an export step writes the measurement table to flat parquet or CSV (ftc 2.1.0 defaults to parquet for `measure_features`); Spectio hands depictio the plate path and the table (F5) | Reference only: depictio must see the same path | Medium to high: one dashboard for features and a bioimage view | **M** (export step, hand-off) | Which depictio renderer shows a bioimage collection is **[to be validated]**. Depictio's side needs the same path, so shared storage |
| S5 | **Follow an existing fractal-server job** (F3). A lab with its own server starts a Fractal job in fractal-web; Spectio shows it beside its own runs, or starts it | A Fractal login per user. Options: password (if not disabled), or the 24 h token from "Get token", pasted by the user | Low to medium: Spectio adds no gates here | **L** | High dependency on a Fractal admin: token policy, `FRACTAL_DISABLE_BASIC_AUTH`, server reachability. Reopen when Fractal offers API tokens or the lab asks |
| S6 | **Same account on both** (F6). Same IdP; Spectio matches the user by email and shows "open in Fractal" links | none new | Low alone | **S** for links | Token reuse is not possible; `slurm_rest` makes a shared IdP and a SLURM trust likely at sites that run it **[to be validated]** |

## 5. Comparison

| Scenario | User value | Effort | Needs from a Fractal admin | Main risk |
|---|---|---|---|---|
| S1 task in a pipeline | High | M (one task), L (compound) | none | in-place writes vs engine caching |
| S2 quick single task | Medium | S after S1 | none | preview name rule |
| S3 review output | Medium | S to M | none (link-out: fractal-data) | widening a security rule |
| S4 plate into depictio | Medium to high | M | none | shared paths, unknown renderer |
| S5 follow a Fractal server | Low to medium | L | token policy, access | credentials and expiry |
| S6 shared identity | Low | S | IdP only | no token reuse |

## 6. Recommended next steps, one throwaway spike each

1. **Spike FS1: a Fractal task as a Nextflow process, on a laptop.**
   - *Proves:* the F1 conditions. Take the synthetic plate builder of `test_hcs_workflow.py` (no download). Run `projection` (parallel) and `illumination_correction` (documented as "in-place correction" in the same test) as processes, one per image, from a 30-line `main.nf` with a `conda` or `uv` environment.
   - *Done when:* a transcript shows both tasks ending 0 per image, `out.json` collected, a second run with `-resume` skipping the finished ones, and a written verdict on the in-place task (copy-in, or refuse). One more case: a compound task ("Project Image (HCS Plate)") fans out from its init output. Cost: about a day, no cluster, no Spectio code.
2. **Spike FS2: the nine `ftc` schemas in the Launch form generator.**
   - *Proves:* F2. Rendering only.
   - *Done when:* a table lists, per task, the widgets used, the reserved keys hidden, and the fields that fall back to a JSON editor (count and names), from the pinned `__FRACTAL_MANIFEST__.json` of 2.1.0.
3. **Spike FS3: a Fractal output in Spectio's Viv viewer.**
   - *Proves:* S3. Put the `spk` output in a results directory, then open it in a dev Spectio.
   - *Done when:* a transcript shows `422` for `img_mip.zarr`, then the same store renamed `.ome.zarr` opening (or the exact next refusal, for example the empty `tables/` group or the `0/0/0/0/0` keys), so the rule change is sized.

Hold F3 and F6 until a Fractal contact answers question 3.

## 7. Questions for Thomas

1. **Who is the first Fractal user?** A lab with plates and no Fractal server (then only S1 to S4 matter), or a lab with its own server (then S5 and S6)? Example: a facility that already runs fractal-web wants its users to keep it and add gates; a lab that only has tasks wants S1.
2. **Where do Fractal task packages come from on a cluster?** A shared pixi or conda environment per package version, or a container image (as the evaluation §5.3 item 3 asks)? Example: `conda-forge::fractal-tasks-core=2.1.0` in a Nextflow `conda` directive for the spike.
3. **May we contact the Fractal team** (BioVisionCenter, eXact lab) to ask for API tokens and whether task wrappers are welcome? It is outside contact, so it needs your OK. Example: a short issue on `fractal-server` titled "Machine access for a launcher".
4. **Widen the OME-Zarr route from `.ome.zarr` to `*.zarr`?** It makes Fractal output previewable but loosens a rule that went through a security review. Alternative: Spectio copies or links the store under an `.ome.zarr` name at publish time.
5. **Plates: link out or build?** A link to vizarr needs a site with fractal-data and a shared cookie domain. Example: a 96-well plate that a user wants to browse well by well.
6. **Should depictio get Fractal tables?** It needs an export step in each pipeline and a decision with the depictio team on a bioimage view. Example: `measure_features` output as one table per plate.
7. **Do you want the "Fractal tasks" catalog in 0.0.x or only as a documented recipe** (a user-written module)? Example: the catalog is nine tasks from `ftc` plus any package a site lists.

## 8. Still unverified

- A Fractal task inside a real Nextflow work directory (in-place writes, `-resume`, concurrent writes to plate-level metadata).
- Compound-task fan-out outside Fractal.
- Whether the cookie JWT from "Get token" is accepted as a bearer by `fractal-server`'s API, and how long it works.
- Whether core tasks read and write `s3://` zarr (the server accepts it; fractal-data serves it).
- Spectio's Viv viewer on a real Fractal store (name rule, `0/0/0/0/0` keys, plates).
- LabID: no Fractal mention was found, and its code was not read here.
- Which depictio renderer displays a bioimage collection.
- Whether `slurm_rest` is deployed anywhere Spectio would meet it.
- The OpenAPI bodies of the server (routes were read in code, bodies not).

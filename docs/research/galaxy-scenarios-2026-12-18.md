# Galaxy and Spectio: concrete scenarios (2026-12-18)

- **Why this note.** The G2 verdicts ([interop §2, §10.2](interop-2026-12-15.md)) say *go* or *no-go* per integration (I1 to I4). They do not say who clicks what. This note turns them into user flows, with the Galaxy extension points each one needs.
- **Scope.** Research and writing only. Nothing is built. Spectio's own state is read from `docs/`; no Galaxy server was run for this note.
- **What this note does not redo.** I1 (tool launches a run), I2 (sink uploads outputs), I3 (Galaxy as backend: no-go) and I4 (RO-Crate, read only) stay as in [interop §10.2](interop-2026-12-15.md) and the [S1 spike](spike-galaxy-both-ways-2026-12-15.md).
- **Source rule.** `G:` means `galaxyproject/galaxy` tag `v26.1.2` (`391641a4e121`), read from a sparse clone on 2026-12-18. `GD:` means the docs shipped in that tree. Anything not read in a primary source is **[to be validated]**. Every site-dependent point (egress, vault, admin choices) is marked as such.

## 1. What is new since the interop note

Four Galaxy features, all read in the tree at `v26.1.2`, were not in the interop note. They change the scenarios.

| Feature | What it is | Source |
|---|---|---|
| Workflow and tool **landing requests** | An external app creates a pre-filled run form with an unauthenticated `POST`, then sends the user's browser to `/workflow_landings/<uuid>`. The user signs in to Galaxy and claims it. | `G:lib/galaxy/webapps/galaxy/api/workflows.py:1197`, `…/api/tools.py:345`, payload `G:lib/galaxy/schema/schema.py:4395-4413` |
| **URL-based inputs, with headers and sample sheets** | A landing request, or `POST /api/tools/fetch`, can carry datasets and collections as URLs: `deferred` (not copied until used), per-URL `headers`, hashes, and `sample_sheet` collections with per-element columns. | `G:lib/galaxy/tool_util_models/parameters.py:593-640, 714-724`; `G:lib/galaxy/schema/fetch_data.py:131, 158-161` |
| **Workflow completion actions** (26.0) | On invocation end, Galaxy can export the invocation as `rocrate.zip` to a writable file source, or notify the user. Set in the invocation payload `on_complete`. | `G:lib/galaxy/schema/workflows.py:162-173`; `G:lib/galaxy/workflow/completion_hooks/export.py:34-58`; `GD:doc/source/releases/26.0_announce_user.rst:89-100` |
| **Galaxy MCP server** (26.1, off by default: `enable_mcp_server`) | An MCP-compatible client can search and run tools, invoke workflows and monitor jobs, with the user's rights. | `GD:doc/source/releases/26.1_announce_user.rst:51-65`; `G:doc/source/admin/galaxy_options.rst:6182` |

## 2. Galaxy extension points

Each row says what the point allows and its limit for Spectio. Spectio has no Galaxy code today.

| # | Extension point | Allows | Limits that matter here | Source |
|---|---|---|---|---|
| X1 | **Tool XML wrapper** | One `<command>` can call any HTTP API; its declared `<outputs>` become history datasets. An admin installs it (ToolShed or `tool_conf`). | Galaxy sees one opaque job (no stages). The job runs where the site routes it. A parameter value is stored in the job record (S1 finding 3). | [S1 note](spike-galaxy-both-ways-2026-12-15.md) §5 |
| X2 | **`<credentials>` and the vault** (since 25.1) | A tool declares secrets and variables. Each user stores them in Galaxy. Galaxy injects them as environment variables. They are never Cheetah variables, so they stay out of the stored command line. | Needs a configured vault (`vault_config_file`: `hashicorp` or `database`). The secret sits in the job script, which an admin can read. The tool must read the environment itself, not pass it on `argv`. | `G:lib/galaxy/tool_util/xsd/galaxy.xsd:77, 770-835`; `G:lib/galaxy/tool_util/deps/requirements.py:525-540`; `GD:doc/source/admin/special_topics/vault.md:1-30` |
| X3 | **Data source tools** | Send the browser to an external page, which sends data back. | A one-shot import of a result, not a job launcher. | `GD:doc/source/dev/data_source.rst:1-25` (as in interop §3.1) |
| X4 | **Interactive tools** | Serve a container's web app inside a Galaxy job, reached through Galaxy's proxy. | Needs a container, wildcard proxy and an isolated destination. Hosting Spectio there adds nothing: the run heads live on the cluster, not in the job. | `GD:doc/source/admin/special_topics/interactivetools.rst:1-40` |
| X5 | **File source plugins** | A remote store appears in Galaxy's upload dialog and the "Remote files" browser (browse, read, optionally write). Stock types include `webdav`, `s3fs`, `ftp`, `ssh`, `posix`, `http`, `drs`, `zenodo`, `invenio`, `dataverse`. | **Plugin types are found by walking the in-tree package `galaxy.files.sources`.** I found no out-of-tree loader at this tag, so a `spectio` type would be an upstream Galaxy pull request (or a fork). The `http` type cannot list a directory. | `G:lib/galaxy/files/plugins.py:19-22`; `G:lib/galaxy/util/plugin_config.py:30-45`; `G:lib/galaxy/files/sources/http.py:42-60` |
| X6 | **User-defined file sources and object stores** (templates, since 24.1) | An admin lists templates in `file_source_templates.yml`. A user then instantiates one with their own variables and secrets (vault). The template types are a fixed list (`webdav`, `s3fs`, `ftp`, `ssh`, `posix`, `azure`, …). | A user cannot invent a new type. Object-store templates do not work when the primary store is not a plain disk store. `ssh` and `webdav` templates would reach Spectio's results only if Spectio exposes SSH or WebDAV. | `GD:doc/source/admin/data.md:22-47, 276-300`; `G:lib/galaxy/files/templates/models.py` (type list); `G:lib/galaxy/files/templates/examples/ssh.yml:7`, `production_webdav.yml` |
| X7 | **Fetch by URL** | `POST /api/tools/fetch` takes `src: url` elements with optional `headers`, `deferred`, hashes and a collection layout. The admin must allow each header per URL pattern (`url_headers_conf.yml`); sensitive headers go to the vault. Local addresses are refused unless listed in `fetch_url_allowlist`. | Headers not on the allow-list are dropped silently. Spectio needs a URL that Galaxy's servers can reach. | `G:lib/galaxy/schema/fetch_data.py:158-161`; `GD:doc/source/admin/enable_headers_in_fetch_requests.md:1-60`; `G:doc/source/admin/galaxy_options.rst:4141-4150` |
| X8 | **Job runners and destinations** (`slurm`, `drmaa`, `pulsar`, `kubernetes`, `cli`, `local`, …) | Decide where a tool's job runs. This is where egress to Spectio is decided. | They run one tool's job script, not an external pipeline. Recommended isolation for user-defined tools is `docker_net: "none"`. | `G:lib/galaxy/jobs/runners/`; `GD:doc/source/admin/user_defined_tools.md:61-76`; [Galaxy jobs docs](https://docs.galaxyproject.org/en/latest/admin/jobs.html) |
| X9 | **Workflow invocation API** | `POST /api/workflows/{id}/invocations` with inputs (including URL inputs), `GET /api/invocations/{id}` to poll, `on_complete` actions. BioBlend wraps it. | Polling only: I found no outbound webhook for an invocation end; only the in-app `send_notification` action. | `G:lib/galaxy/webapps/galaxy/api/workflows.py:1113, 1499`; `G:lib/galaxy/schema/workflows.py:118-173` |
| X10 | **History and invocation export** | RO-Crate (`rocrate.zip`), BioCompute, plain archive; to a download, a file source or an RDM repository. | Export only: no RO-Crate importer ([interop §3.3](interop-2026-12-15.md), re-checked at 26.2). | `GD:doc/source/releases/24.2_announce_user.rst:15-30`; `G:lib/galaxy/workflow/completion_hooks/export.py` |
| X11 | **Identity** | OIDC sign-in (`enable_oidc`). The API also accepts an IdP-issued JWT as `Authorization: Bearer`: Galaxy checks the signature, `accepted_audiences` and a scope `<oidc_scope_prefix>:*`, and the user must have signed in once. Personal API keys go in `x-api-key`. | The bearer token must carry **Galaxy's audience and scope**, so a token minted for another app is refused. A tool job has no documented way to read the user's IdP token **[to be validated]**. | `G:lib/galaxy/webapps/base/webapp.py:559-590`; `G:lib/galaxy/authnz/managers.py:485-520`; `G:lib/galaxy/authnz/oidc_utils.py:56-98`; `GD:doc/source/admin/authentication.md:19-23` |
| X12 | **Sample sheets** (since 25.1) | A collection type `sample_sheet` that carries typed columns per element (names, conditions, file locations). It matches `list` inputs. | A newer feature; how far IWC workflows use it is **[to be validated]**. | `GD:doc/source/dev/collection_semantics.md:911-921`; `GD:doc/source/releases/25.1_announce_user.rst:39-57` |
| X13 | **Webhooks** (masthead, history menu, tool, workflow) | An admin adds a link or HTML to the Galaxy UI (for example an "Open Spectio" entry). | Documented as beta, with no API promise. Admin only. | `GD:doc/source/admin/special_topics/webhooks.rst:1-30` |
| X14 | **User-defined tools** (beta, 25.0) | A permitted user writes a YAML tool that runs a container, with no admin install. | Container only; admin must enable it and give a role; sites are advised to cut its network. Whether it supports `<credentials>` was not found **[to be validated]**. | `GD:doc/source/admin/user_defined_tools.md:19-76`; `GD:doc/source/releases/25.0_announce_user.rst:262-280` |

**Nextflow, Snakemake, IWC, nf-core.**
- Galaxy has no first-party Nextflow or Snakemake runner (interop §3.1; WES runs Galaxy workflows only, `GD:doc/source/dev/ga4gh_wes.md:57`).
- The Galaxy Workflow Foundry converts Nextflow to Galaxy as an "agent procedure", status "reviewed", and says nothing about Snakemake ([page](https://galaxyproject.github.io/foundry/pipelines/nextflow-to-galaxy/), read 2026-12-18).
- IWC is Galaxy's reviewed workflow library; nf-core is Nextflow's. They are separate registries. I found no authoritative comparison, and that is not needed here.
- A site can wrap `nextflow run` as one tool ([CFSAN/FDA, 2022](https://galaxyproject.org/news/2022-08-15-making-nextflow-work-with-galaxy-at-cfsan-fda)). That is the opaque job that Spectio's tool (A) improves on.

## 3. Spectio facts the scenarios lean on

- Personal token: `runs:read`, `runs:launch`, `spt_` prefix, hash at rest ([auth §3.2](../specs/authentication-and-access.md)).
- **The token reach is a gap for every scenario that fetches results.** A token reaches `/api/v1/runs…` only, and the spec says results answer 403 for a token ([auth §3.2, "Reach"](../specs/authentication-and-access.md)). The S1 stub had to add an outputs route. Scenarios A and B2 need "read results with a token" decided first.
- Results routes exist: `GET /runs/{id}/results?path=` (one directory), `…/results/raw/{path}` (one file), artifacts with `content` streamed or presigned ([api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), line 128).
- A run carries `external_refs`, set at launch or by `PATCH /runs/{id}` (api §5, line 126). A launch body takes a samplesheet with `labid://` inputs ([api, launch sequence diagram](../specs/api-and-data-model.md), line 33).
- `GET /runs/{id}/ro-crate` (WRROC 0.5 process profile, built today) and `POST /runs:import-crate` (api §5, line 132). The shared `GalaxyRunCrateSniffer` reads a Galaxy crate ([reuse §1.6](../specs/depictio-ecosystem-reuse.md)).

## 4. Scenarios

Effort: S = days, M = 1 to 2 weeks, L = more. Each flow names who clicks what, where data lives, which token, what each side stores, what the user sees.

### A. A Galaxy user runs an nf-core or Snakemake pipeline from a Galaxy tool (extends I1)

*Flow (diagram below).*
1. **Once.** The user opens a Spectio token page, creates a token (`runs:launch`, `runs:read`), then pastes it in Galaxy under their credentials for the tool `Run a pipeline in Spectio` (X2). Galaxy stores it in the vault.
2. The user opens the tool in Galaxy, picks a pipeline from a list, fills parameters, clicks Run.
3. Galaxy runs the tool job. The token arrives as an environment variable. The tool script calls `POST /api/v1/runs`, prints the Spectio run URL, and polls.
4. In Spectio the user (or the team) watches stages, QC gates and decisions. Galaxy shows a running job and the run URL in its log.
5. On `COMPLETE` the script downloads the declared outputs (MultiQC report, counts matrix) into the job's outputs. The history shows them.

| Item | Content |
|---|---|
| Data | Pipeline data stays on Spectio's cluster. Only chosen outputs are copied into Galaxy storage. |
| Stores | Galaxy: the token (vault), job record, copied outputs. Spectio: the run, tagged with the Galaxy job in `external_refs` (proposal). |
| Value | High: Galaxy users get any nf-core or Snakemake pipeline with gates, without Galaxy wrapping each tool. |
| Effort | **M**: one generic tool (30 lines in S1), plus the vault route, plus "token reads results". |
| Risks | A multi-hour or multi-day run keeps a Galaxy job slot and can hit the destination's walltime **[to be validated]**. Fix: split into two tools, "Launch" (prints the run URL, exits) and "Collect results" (run id in, outputs out). Egress from the job node to Spectio is a site question. The secret is readable by a Galaxy admin in the job script (X2 limit). |
| Uses | X1, X2, X8 |

```mermaid
sequenceDiagram
  autonumber
  actor U as Galaxy user
  participant G as Galaxy server
  participant J as Tool job (Galaxy node)
  participant S as Spectio
  participant C as Cluster (SLURM)
  U->>G: Account > credentials: paste Spectio token once (vault)
  U->>G: Run tool "Run a pipeline in Spectio" (pipeline, params)
  G->>J: job script, token injected as environment variable
  J->>S: POST /api/v1/runs (Bearer token)
  S->>C: submit head job, follow stages
  S-->>J: run id and run URL
  J-->>G: prints run URL (job log)
  loop every 30 s
    J->>S: GET /api/v1/runs/{id}
  end
  Note over U,S: user opens the run URL in Spectio to see stages, QC gates, decisions
  S-->>J: COMPLETE
  J->>S: GET results (declared outputs)
  J-->>G: output datasets
  G-->>U: history shows MultiQC report, counts matrix
```

### B. A Spectio run's results appear in Galaxy

Three ways, from least to most Galaxy-side work.

| Route | Flow | Data path | Token | Effort | Notes |
|---|---|---|---|---|---|
| **B1 push by upload** (I2) | In Spectio the user clicks "Send to Galaxy", picks a history. The sink uploads each file with BioBlend. | Runner or server to Galaxy, bytes copied once | Galaxy key stored in Spectio as a connection secret | **S to M** | Proven in S1 (4 files). Large files and collections untested. |
| **B2 push by reference** | The same click, but the sink calls `POST /api/tools/fetch` with `src: url`, the Spectio file URL, `deferred: true` and an `Authorization` header. | Galaxy fetches, or defers until a job needs the file | Galaxy key in Spectio; a Spectio read token Galaxy uses, header allow-listed by the Galaxy admin (X7) | **M** | Needs Galaxy to reach Spectio, `fetch_url_allowlist` if the address is private, `url_headers_conf.yml` and a vault. Needs "token reads results" (§3). Hashes can be sent so Galaxy checks the file. |
| **B3 Galaxy pulls through a file source** (X5, X6) | The user opens Galaxy's upload dialog, picks the "Spectio" remote store, browses runs and results, imports. | Galaxy reads from Spectio on demand | The user's Spectio token, kept in the template's secret field (vault) | **L**, or **M** if Spectio serves WebDAV or S3 | No `spectio` file source type exists. Options: (i) an upstream Galaxy plugin (no out-of-tree loader found, X5); (ii) a read-only **WebDAV or S3-compatible facade** in Spectio, which a stock `webdav` or `s3fs` template (X6) can already mount, and which other tools (rclone, a file manager) can use. |

- **Value.** B1 is the quickest visible win. B3 is the best long-term fit for a Galaxy user ("my Spectio runs are a folder in my upload dialog") but needs either Galaxy upstream work or a new Spectio protocol surface.
- **Risks.** Egress and token reach (B2, B3). Copies of large data (B1). Galaxy admin config for headers (B2).
- **Do not overlook.** Galaxy stores copies unless `deferred` is used; deferred files vanish if Spectio's run directory is purged **[to be validated]**.

### C. Galaxy datasets or collections as inputs to a Spectio launch

- **C1, from Galaxy (a tool).** The user selects a `sample_sheet` collection (X12) in a "Launch in Spectio" tool. The tool writes the pipeline's samplesheet (columns from the sheet), sends it with the launch, then proceeds as in A.
- **C2, from Spectio (a picker).** In the launch wizard the user picks "From Galaxy": Spectio lists histories and collections with the user's Galaxy key, and builds samplesheet rows whose inputs are `galaxy://` references (a resolver plugin, like `labid://`, [reuse §1.6](../specs/depictio-ecosystem-reuse.md)). The runner then downloads each dataset through the Galaxy API.
- **The hard part is data, not metadata.**
  - Galaxy holds reads in its object store. A cluster run needs them on a path or URL the runner can read.
  - If Galaxy's storage and Spectio's runner share a filesystem, the tool can pass paths (**[to be validated]**, site topology). Otherwise every input is copied once more (TB-scale for sequencing data).
  - Galaxy dataset downloads go through its web tier; throughput on large inputs is **[to be validated]**.
- **Value.** Medium to high for labs that already hold data in Galaxy. **Effort: L.** **Risks:** duplicate storage, key handling, quota. **Uses:** X1, X2, X7 (reverse direction), X12.

### D. Mixed workflows

- **D1 a Galaxy workflow with a Spectio step.** Free once A exists: a tool is a valid workflow step if its inputs and outputs are declared. Extra: a fixed output set or a collection with `discover_datasets`, so the step has typed outputs for the next Galaxy step. **Effort S (on top of A).** Risk: a multi-day step in a Galaxy workflow (see A).
- **D2 a Spectio pipeline, then a Galaxy workflow.** Two designs:
  - **D2a "Continue in Galaxy" (no Galaxy secret in Spectio).**
    1. On the Spectio run page the user clicks "Continue in Galaxy", picks a Galaxy workflow (a TRS or Dockstore URL, or an id).
    2. Spectio calls `POST /api/workflow_landings` on the chosen Galaxy server. The call is public and CORS-enabled (`api/workflows.py:1197`). The body names the workflow and carries the run's outputs as URL inputs, even as a `sample_sheet` collection, with headers (Galaxy encrypts headers in the state: `managers/landing.py:187`).
    3. Spectio opens `/workflow_landings/<uuid>`. The user signs in to Galaxy, claims it, reviews the pre-filled form and runs it.
    4. Galaxy fetches the files from Spectio (X7).
    - **Value:** high for the effort; the user always sees what Galaxy will do; no Galaxy key in Spectio. **Effort: S to M.** **Risks:** URLs and headers must work for Galaxy's fetch (admin allow-list); a landing request only pre-fills, so the user must finish. Landing support for URL inputs was read in code, not run **[to be validated]**.
  - **D2b automatic.** A Spectio sink invokes the workflow through the invocation API (X9) with the user's Galaxy key, polls it, and records the invocation in `external_refs`. **Effort M.** Needs the key stored in Spectio.
- **D3 a tool landing for results.** The same idea for the "collect results" tool of A: Spectio opens a tool landing (`api/tools.py:345`) pre-filled with the run id. It cannot target the fetch tool (`PROTECTED_TOOLS`, `api/tools.py:112`).

### E. Provenance round trip with LabID and RO-Crate

1. A Galaxy user runs an IWC workflow with an `on_complete` export action: `export_to_file_source`, `rocrate.zip`, to a writable file source (X10; for example an S3 or WebDAV bucket the team shares).
2. Spectio (or LabID) watches that location, reads the crate with `GalaxyRunCrateSniffer`, and registers it as an **observed run**: parameters, inputs, outputs, tool versions. depictio can then draw its dashboards from it.
3. In the other direction there is no importer in Galaxy (interop §3.3). The round trip is **by reference**: Spectio stores the Galaxy history or invocation URL in `external_refs`; the tool of A (or B1) writes the Spectio run URL into the dataset `info` or a history annotation. Both sides can follow the link.

| Item | Content |
|---|---|
| Value | Medium: one lineage view across engines, useful for audits. |
| Effort | **S** for references both ways. **M** for crate ingest (the sniffer exists; the watcher, the file source and the mapping to observed runs are new). |
| Risks | A crate may carry paths and user names (privacy): the crate import rules of [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) (zip-slip, size limits) apply. Galaxy's file source for export must be writable and set up per user or per team. |
| Uses | X5 or X6, X9, X10 |

### F. Shared identity (same OIDC IdP)

- **What it gives.** Users sign in to both apps with one account, so the Galaxy user and the Spectio user can be matched (same email or `preferred_username`). That fixes ownership and display.
- **What it does not give.** It does not remove token pasting by itself.
  - Galaxy to Spectio: the tool job cannot read the user's IdP token **[to be validated]**, and Spectio accepts its own `spt_` tokens only.
  - Spectio to Galaxy: Galaxy accepts an IdP JWT only with Galaxy's audience and scope, and only for users who have signed in once (X11). Spectio would need a token minted for that audience (token exchange, or a second consent) **[to be validated: whether the IdP supports it]**, and Spectio does not keep user IdP access tokens today **[to be validated]**.
- **Value:** low to medium alone; high only with a token-exchange flow. **Effort: M**, and **High** dependency on two admins plus the IdP owner. Keep as a later step.

### G. Other ideas

- **G1 Galaxy MCP plus Spectio MCP.** A user's AI client holds both servers: it launches a Spectio run, then calls Galaxy to import results or invoke a workflow. No glue code, rights stay per user. Galaxy's MCP is opt-in (26.1) and Spectio's facade is only specified ([api §5](../specs/api-and-data-model.md)). A written use case, like I9. **Effort S (doc)**.
- **G2 A Galaxy menu entry.** A masthead or history-menu webhook (X13) adds "Open Spectio". **S**; beta API.
- **G3 Spectio as a Galaxy job destination: no-go.** A destination receives one tool's job script, but a Spectio run is a whole pipeline with its own heads and gates. It would also be a new in-tree runner class (`lib/galaxy/jobs/runners/`). It repeats the I3 reasoning in the other direction.
- **G4 Interactive tool hosting Spectio: no.** See X4.

## 5. Comparison

| Scenario | User value | Effort | Needs from the Galaxy admin | Security notes |
|---|---|---|---|---|
| A tool launches a run | High | M | install tool; vault; egress from job nodes | secret in job script is admin-readable; token reach must allow results |
| B1 push by upload | Medium | S to M | none | Galaxy key stored in Spectio; bytes copied |
| B2 push by reference | Medium | M | header allow-list, address allow-list, vault | Spectio read token held by Galaxy for the fetch |
| B3 Galaxy pulls (file source) | High, long term | L (M with WebDAV or S3 facade) | file source template, or an upstream plugin | user token in template secret; a new Spectio protocol surface to secure |
| C1 and C2 Galaxy inputs | Medium to high | L | URL or path access to datasets | dataset copies, key handling |
| D1 workflow with Spectio step | Medium | S (after A) | none beyond A | as A |
| D2a "Continue in Galaxy" | High for the effort | S to M | allow-lists as B2 | no Galaxy secret in Spectio; public landing endpoint |
| D2b automatic invocation | Medium | M | none | Galaxy key stored in Spectio |
| E provenance round trip | Medium | S refs, M crate | writable file source | crate privacy and import limits |
| F shared IdP | Low to medium | M | IdP and two configs | token audience and scope |
| G1 MCP | Exploratory | S (doc) | `enable_mcp_server` | per-user rights on both sides |

## 6. Recommended order, one throwaway spike each

1. **Spike N1: the vault route of A (closes S1 finding 3).**
   - *Proves:* a tool with `<credentials>` and a database vault gets the Spectio token as an environment variable; the token is absent from the job record and the stored command line; a failed run and a 50 MB output behave. Also a two-tool split (launch, then collect).
   - *Done when:* one transcript shows token absent from `GET /api/jobs/{id}` and the job parameters, run `COMPLETE` and `EXECUTOR_ERROR` both ending the tool correctly, a 50 MB file landing as a dataset, and the exact "token reads results" rule written as a spec proposal. Same Galaxy `26.1.2` amd64 setup as S1.
2. **Spike N2: "Continue in Galaxy" (D2a), which tests X7 and the landing API.**
   - *Proves:* a `workflow_landings` request created without credentials opens a pre-filled form whose inputs are Spectio URLs with a header, as a `sample_sheet` collection with `deferred` on; Galaxy fetches them once an admin allow-lists header and address.
   - *Done when:* a transcript shows create (no key), claim as a user, run to `ok`, and a negative case (header not allow-listed: file refused). It also answers whether a private Spectio address needs `fetch_url_allowlist`.
3. **Spike N3: the by-reference return (E, refs only) plus B2.**
   - *Proves:* `external_refs` carries the Galaxy URL and the dataset `info` carries the Spectio run URL; B2 pushes a 50 MB file by URL with a hash check.
   - *Done when:* both links resolve, and a wrong hash is rejected by Galaxy.

Hold B3 until Thomas decides whether Spectio should serve WebDAV or S3 (question 3). Hold F until A and D2a run.

## 7. Questions for Thomas

*Answers of 2026-12-18 are marked. Hostnames of the institute's Galaxy stay out of the repository.*

1. **Who is the first Galaxy user?** *Answered: the institute's own Galaxy, run by a lab-side admin.* So the vault, header allow-list and egress can be asked for. Public servers stay out of scope for now.
2. **Which direction first?** *Reframed by Thomas: "how much can we benefit from Galaxy's features, even packaging a Snakemake or Nextflow run inside Galaxy and using its ecosystem (monitoring etc.)?"* Answered in §9; the one remaining choice is in its verdict.
3. **Should Galaxy read Spectio results directly (B3, a remote drive in the upload dialog)?** *Answered: later, decide after the spikes.* A WebDAV or S3 facade stays an open option.
4. **How does a token download results?** *Answered: a new scope `results:read`; existing tokens unchanged.* A and B2 therefore need a spec change in auth §3.2 (Reach) and a token page that offers the scope.
5. **Long runs in a Galaxy job:** are "Launch" and "Collect" as two tools acceptable, or must one tool do both (a single step in a Galaxy workflow)?
6. **Do you want Galaxy keys stored in Spectio (B1, B2, D2b)?** Or only secret-free flows (D2a, E refs) until a vault design for Spectio connections exists (T8)?
7. **Does the lab Galaxy run jobs as the real user or as a service account?** Example: if every Galaxy job reaches SLURM under one service account, a Spectio token pasted in Galaxy is the only link to the person, and cluster accounting is per Galaxy, not per user (§9, G-b).

## 8. Still unverified

- Job egress from a Galaxy node to a Spectio server (site policy).
- `<credentials>` and the vault end to end, and whether user-defined tools accept `<credentials>` (X2, X14).
- Landing requests with URL inputs and headers run end to end; `deferred` behaviour after a Spectio purge.
- Galaxy dataset download throughput for C2; shared filesystem topology.
- Whether a tool job can read the user's IdP token (F); whether the IdP supports token exchange.
- Whether any out-of-tree file source loader exists in Galaxy `dev` after `v26.1.2` (X5, read at the tag only).
- How widely IWC workflows use `sample_sheet` inputs.
- Whether Galaxy sends any outbound event at invocation end (none found; X9).
- From §9: live stdout in the job page, and with remote destinations; what the EGAPx `galaxy` executor does; whether FastOMA-style runs leave processes inside the job (inferred from the generated config); whether a running job can add datasets or messages (none found).

## 9. What Galaxy gives a run, and how far a whole pipeline can live in it (added 2026-12-18)

*Thomas's question: how much of Galaxy's ecosystem can we use, even by packaging a Snakemake or Nextflow run inside Galaxy? Sources as in the header, plus the repositories and pages linked in the tables. Read on 2026-12-18.*

### 9.1 What Galaxy gives any job or invocation for free

| Feature | What the user or admin gets | Limit for an external pipeline | Source |
|---|---|---|---|
| Job states, job info page | State, command line, parameters, destination, stdout and stderr, "rerun" with the same inputs | One job. Rerun repeats the whole tool, there is no resume of an engine's work directory **[to be validated]** | `G:lib/galaxy/webapps/galaxy/api/jobs.py:479, 543, 619-634, 671` |
| Live output | `GET /api/jobs/{id}/console_output` reads stdout while the job is `running` | Off unless the destination sets `live_tool_output_reporting`. It reads the job working directory on the Galaxy server's filesystem, so a remote destination may not work **[to be validated]** | `G:lib/galaxy/managers/jobs.py:389-412` |
| Job metrics | Runtime, cores; plugins `cgroup` (`memory.peak`, `cpu.stat`), `meminfo`, `env` | Collected by the job script, shown after the job ends. Users see them only if `expose_potentially_sensitive_job_metrics` is on; otherwise admins. They describe the whole job, not each process | `G:doc/source/admin/job_metrics.rst:100-140`; `G:doc/source/admin/galaxy_options.rst:4789` |
| Histories, sharing, tags | Outputs live in a shared, searchable history; export as an archive or RO-Crate | Only what the tool declares as output | §2 X10 |
| Quotas | Disk quotas per user (`enable_quotas`, default off). Deferred URL datasets do not count | Spectio's work and results directories are outside Galaxy's quota | `G:doc/source/admin/galaxy_options.rst:4720`; `GD:doc/source/releases/22.05_announce_user.rst:40-44` |
| Notifications | In-app notice when a workflow ends (`send_notification`), or when something is shared (`enable_notification_system`) | No e-mail or webhook found | `G:lib/galaxy/schema/workflows.py:162-173`; `G:doc/source/admin/galaxy_options.rst:6160` |
| Invocation page and report | Per-step state of a Galaxy workflow, a Markdown report, cancel | Steps are Galaxy tool jobs. An external engine is one step | `G:lib/galaxy/webapps/galaxy/api/workflows.py:1499, 1545, 1581` |
| Destinations and routing | `slurm` and `drmaa`, `cli`, `pulsar`, `kubernetes`; jobs can run as the real cluster user; TPV routes by tool and user | They place Galaxy jobs. A pipeline that submits its own SLURM jobs bypasses them | `G:lib/galaxy/jobs/runners/slurm.py:46`, `cli.py:33`; [jobs docs](https://docs.galaxyproject.org/en/latest/admin/jobs.html); `GD:doc/source/admin/user_defined_tools.md:78-100` (TPV); `G:doc/source/admin/galaxy_options.rst:5239` (real user) |
| Containers | Bioconda and BioContainers images, mulled containers, Docker or Singularity per destination | Resolved per tool requirement, not per nf-core process | `GD:doc/source/admin/container_resolvers.rst:1-25` |
| MCP server | An AI client searches tools, runs workflows, monitors jobs | Off by default; sees Galaxy objects only | §1 |

### 9.2 Whole pipelines inside Galaxy today: real examples

| Example | Engine runs where | What Galaxy shows | Containers and software | Limits |
|---|---|---|---|---|
| **FastOMA**, a Nextflow pipeline as one IUC tool ([tools-iuc `tools/fastoma/fastoma.xml`](https://github.com/galaxyproject/tools-iuc/blob/97621157bc93d4c8b6a9c86c27557b67f8737ca9/tools/fastoma/fastoma.xml), lines 12-45) | `nextflow run dessimozlab/FastOMA -r v… -c galaxy.conf` in the job. The generated config caps `process.resourceLimits` to `GALAXY_SLOTS`, `GALAXY_MEMORY_MB` and 72 h; no executor is set, so processes run **inside the one job's allocation** (inferred, the pipeline's own config was not read) | One opaque job; outputs and a collection (`discover_datasets`) at the end | Tool software from a Conda requirement. The pipeline is fetched from GitHub at run time (`-r … -latest`), so the node needs internet | Slot and memory ceiling set for the whole run; 72 h cap |
| **Verkko** (assembler built on Snakemake), IUC tool ([`verkko.xml`](https://github.com/galaxyproject/tools-iuc/blob/fcfc76140b19eed7893324b8b081982bab932e59/tools/verkko/verkko.xml), lines 61-65, 179-180) | `--local-cpus ${GALAXY_SLOTS}`, `--local-memory`: Snakemake runs locally in the job | One opaque job | Conda | A tool that uses Snakemake inside, not a user's Snakemake pipeline. No other Snakemake-in-Galaxy example found |
| **NCBI EGAPx** (Nextflow), tool pair `prepare_input` and `execute` ([richard-burhans/galaxytools `tools/ncbi_egapx`](https://github.com/richard-burhans/galaxytools/blob/3c7102ecedc2/tools/ncbi_egapx/ncbi_egapx_execute.xml), lines 14-30, 54-55) | `egapx.py … --executor galaxy` in a prepared environment (`/galaxy/env.bash`). What the `galaxy` executor does was not read **[to be validated]** | One job, but per-process statistics come back as `nextflow_stats` collections **after** the run | Custom environment image | Two tools: prepare, then run. The same split as "Launch" and "Collect" |
| **nf-core ports** (bamtofastq 2.2.1 and others) | Not an engine run: each process becomes a Galaxy tool, the pipeline a Galaxy workflow | Per-step states in the invocation page | Tool Shed wrappers, versions pinned to wrappers, not to nf-core module versions | Agent-assisted and per pipeline; no Snakemake path. [Foundry issue #803](https://github.com/galaxyproject/foundry/issues/803); [BioHackathon 2026 project 31](https://github.com/elixir-europe/biohackathon-projects-2026/blob/main/31.md) (planned: porting skill via CWL, on-the-fly user-defined tools, release sync) |

- A Galaxy developer's view, quoted in a forum thread: "You can run anything that can be run as a command line as a Galaxy tool. It will be bad and can't take advantage of scheduling steps individually and tracking the progress, but it'll work." Another answer: wrapping a whole pipeline "has many, many problems and is rarely the right solution", because one job needs the largest memory and CPU of any step for the whole duration ([Galaxy Help, 2024-08](https://help.galaxyproject.org/t/nf-core-pipeline-integration-to-local-galaxy/13225)). Opinions, not specifications.

### 9.3 Options for Spectio

| Option | Galaxy sees | Spectio's role | Effort | What Thomas gains over Spectio's own monitoring |
|---|---|---|---|---|
| **G-a** wrap the pipeline as a tool that runs the engine in the Galaxy job (the FastOMA pattern) | One job; engine on one node, sized for the whole run | None | S per pipeline, then upkeep of one XML each | Nothing: it loses stages, gates, resume and per-process detail, and does not scale to a catalogue |
| **G-b** the Spectio tool of scenario A | One job, a run URL, progress lines | Runs and follows the pipeline on the cluster | M (A) | Galaxy keeps what it does well (history, sharing, rerun of the launch, report, notifications); per-process detail stays in Spectio by link-out |
| **G-c** convert pipelines to native Galaxy tools and workflows | Per-step jobs in the invocation page | None | L per pipeline, agent-assisted, drifts from upstream | Galaxy-native monitoring, but Spectio's gates and Snakemake support are lost. A Galaxy community effort, not ours |
| **G-d** Spectio reports progress into the Galaxy job (variant of G-b) | As G-b, plus live lines | Same, plus a poll loop that prints per-process counts | S on top of A | Per-process counts inside Galaxy, in plain text only |
| **G-e** one Galaxy workflow step per Spectio stage | Per-stage steps in the invocation page | Stage-aware tools wait on one shared run | L | Per-stage state and outputs in Galaxy's native view; needs a Galaxy workflow per pipeline |

What G-d can and cannot do (read in code):
- **Can:** print one line per poll to the tool's stdout. With `live_tool_output_reporting` on the destination, it is readable while the job runs (`managers/jobs.py:395-412`). Whether Galaxy's job page shows it live is **[to be validated]**.
- **Cannot:** set Galaxy job messages while running (they come from the exit code or output regexes at the end, `G:lib/galaxy/tool_util/output_checker.py:38-55`); change job metrics; or add datasets to a running job. I found no API for any of this **[to be validated]**.

### 9.4 Verdict

- **Worth reusing:** histories and sharing, deferred-input quotas, `send_notification`, the invocation report, RO-Crate export, the Bioconda and BioContainers images for Galaxy's own tools, the MCP server. They cost Spectio nothing once scenario A or D2a exists.
- **Duplicates Spectio, do not copy:** per-process monitoring, job metrics (whole-job, after the end), rerun without resume, resource routing, gates and QC.
- **Do not package the engine inside a Galaxy job (G-a)** as a product path. It is the right way to run a pipeline for a Galaxy admin who does not want Spectio; it is the wrong way for us.
- **Choice for Thomas:** G-b with G-d's progress lines first; G-e only if a lab wants the per-stage view inside Galaxy.
- **One spike (extend N1 of §6).** Run the A tool on the lab Galaxy (or the local 26.1.2) with `live_tool_output_reporting: true` and per-process lines every 30 s, plus a G-a control (a `nextflow run` of the same corpus pipeline inside the job, FastOMA style). Done when: (1) the lines are readable through `/api/jobs/{id}/console_output` while the job is running, and in the job page if it shows them; (2) a user, not only an admin, can see the job metrics; (3) both runs report time and peak memory, so the G-a ceiling is measured; (4) the engine's own SLURM sub-jobs, if any, are noted from the lab's cluster setup.

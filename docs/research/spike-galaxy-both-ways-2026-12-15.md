# Spike: Galaxy both ways (G2-SPIKE-GALAXY)

*2026-12-15. Throwaway; code in `spikes/galaxy-both-ways/`, outside the product tree. Branch: the driver's `lot/G2-SPIKE-GALAXY` (not `spike/galaxy-both-ways`). Plan and verdict table: [interop §3 and §8](interop-2026-12-15.md).*

## 1. Verdict

| # | Integration | Verdict | Why, in one line |
|---|---|---|---|
| I1 | Galaxy tool launches a Spectio run | **GO**, on one condition | A 30-line tool launched the corpus pipeline, polled it to `COMPLETE` and put `counts_matrix.tsv` in the history as a `tabular` dataset, with a **personal access token** (not the server key). The condition: the token must not travel as a plain tool parameter (finding 3). |
| I2 | Spectio publishes outputs into a Galaxy history | **GO** | A BioBlend script with a per-user key created a history and uploaded 4 outputs, all `ok`. Another user cannot read that history. No new Spectio contract: it is an output sink plugin ([api §0](../specs/api-and-data-model.md#0-decisions-in-brief) item 5). |

Both verdicts are recommendations *(assumed — pending Thomas)*. What this spike does **not** show: a real site's job egress, large files, a long run, a Galaxy behind a reverse proxy, any real Spectio code (§6).

## 2. Setup

| Part | Version | How |
|---|---|---|
| Galaxy | `galaxy-min:26.1.2`, git `391641a4e121`, image `sha256:6f1bde71…8097`, `GET /api/version` | `docker run --platform linux/amd64` (the image has **no arm64 build**; it ran under emulation on an Apple-silicon Mac, so its start took about 4 minutes and every job about 45 s of overhead: do not read timings as Galaxy's). `:latest` is an old Python 3.7 build, so the tag is pinned. |
| BioBlend | 1.10.0 | `uv run --with bioblend` |
| Throwaway Spectio | `spectio_stub.py` = the [token spike's](spike-api-end-user-token-2026-12-15.md) `server.py` + two output routes | a real `nextflow run` of the synthetic corpus pipeline (Nextflow 26.10.4), 12 s here |
| Users | `alice`, `bob`, local Galaxy accounts created with the master key; one API key each | `galaxy_setup.py` (keys go to a `0600` file, not to the transcript) |

**The end-user token existed**, thanks to [G2-SPIKE-API-TOKEN](spike-api-end-user-token-2026-12-15.md). So the server key was **not** needed to launch: the admin key only minted two personal tokens for `alice` (`galaxy-tool`: `runs:launch` + `runs:read`; `publisher`: `runs:read`). That removes the fallback the brief allowed.

Files:

| File | What |
|---|---|
| `tools/spectio_run.xml`, `tools/spectio_run.py` | the Galaxy tool (a) and its body (standard library only) |
| `tools/tool_conf.xml` | loads the tool; Galaxy needs `GALAXY_CONFIG_OVERRIDE_TOOL_CONFIG_FILE` (finding 6) |
| `galaxy_run_tool.py` | drives (a) through BioBlend as `alice`: run the tool, wait, print the job log and the dataset |
| `bioblend_publish.py` | (b): the body of a "Galaxy history" sink |
| `negative_checks.py` | (b): isolation and bad-key checks |
| `spectio_stub.py`, `mint_tokens.py`, `galaxy_setup.py` | scaffolding |
| `transcripts/` | the four raw transcripts quoted below |

## 3. Transcript (a): Galaxy calls Spectio

The tool's `<command>` runs `python spectio_run.py` with the token in `SPECTIO_TOKEN` (not in `argv`). It launches `POST /api/v1/runs`, polls `GET /api/v1/runs/{id}` every 3 s with the same token, then `GET /api/v1/runs/{id}/outputs/quant/counts_matrix.tsv` into the declared output. Galaxy, as `alice`:

```text
tools in the panel: ['spectio_run']
job 1cd8e2f6b131e891 submitted; dataset 1cd8e2f6b131e891
  job state new (+0s)
  job state running (+3s)
  job state ok (+57s)
--- job stdout (token masked) ---
launched run_29dfe639
run_29dfe639 RUNNING (+0s)
run_29dfe639 COMPLETE (+12s)
collected quant/counts_matrix.tsv: 249 bytes
dataset: name='Spectio: quant/counts_matrix.tsv' state=ok ext=tabular size=249
sample	total	mapped	mapped_rate
S01	400	337	0.8425
S02	400	342	0.855
```

Negative run, with the read-only `publisher` token in the same tool (the 403 comes back in the job's stderr, and the dataset is `error`):

```text
  job state error (+44s)
--- job stderr ---
HTTP 403 on POST /api/v1/runs: b'{"error": "insufficient_scope", "required": "runs:launch", "granted": ["runs:read"]}'
dataset: name='Spectio: quant/counts_matrix.tsv' state=error ext=tabular size=0
```

## 4. Transcript (b): Spectio drives Galaxy through BioBlend

`bioblend_publish.py` reads the run's output list with the read-only token, then, with `alice`'s Galaxy key (`gi = GalaxyInstance(url, key)`), creates a history and calls `gi.tools.upload_file` for each output (4 of the run's 23 files here):

```text
run run_29dfe639: 23 output files; publishing 4
galaxy user: alice@example.org
history 33b43b4e7093c91f created
  uploaded final_report.html (261 B) -> dataset 33b43b4e7093c91f job 33b43b4e7093c91f
  uploaded multiqc/general_stats.tsv (339 B) -> dataset a799d38679e985db job a799d38679e985db
  uploaded multiqc/multiqc_data.json (1159 B) -> dataset 5969b1f7201f12ae job 5969b1f7201f12ae
  uploaded multiqc/multiqc_report.html (1048 B) -> dataset df7a1f0c02a5b08e job df7a1f0c02a5b08e
  dataset multiqc/general_stats.tsv: state=ok ext=tabular
  dataset final_report.html: state=ok ext=html
history state_details: {'ok': 4}
```

Credential checks (`negative_checks.py`):

```text
alice, x-api-key  GET /api/histories/<hers>        -> 200
bob,   x-api-key  GET /api/histories/<alice's>     -> 403 {'err_msg': 'History is not accessible by user', 'err_code': 403002}
bob,   x-api-key  GET /api/histories (his own list) -> names: []
no key            GET /api/histories/<alice's>     -> 403 {'err_msg': 'History is not accessible by user', 'err_code': 403002}
wrong key         GET /api/histories/<alice's>     -> 401 {'err_msg': 'Provided API key is not valid.', 'err_code': 401001}
alice, ?key=      GET /api/histories/<hers>        -> 200 (legacy query-string key)
```

## 5. Findings

1. **I1 works with a plain HTTP tool and polling.** No webhook, no inbound port: Galaxy's job only makes outbound calls. This confirms "poll first" ([interop §6](interop-2026-12-15.md)). The job runs in Galaxy's default local runner, inside the container; the host name `host.docker.internal` was reachable. At a real site the job runs on a cluster node (Slurm, Pulsar): its egress to the Spectio server is **[to be validated]** and is the first question to ask a Galaxy admin.
2. **Galaxy sees one opaque job.** Its job log shows the lines the tool prints, but Galaxy has no per-step progress; Spectio's run page is where the stages, gates and QC live. The tool should print the run URL in its output so the user can open it. Whether Galaxy shows stdout while the job still runs was not checked **[to be validated]**.
3. **A token in a plain tool parameter leaks into the job record.** The check `token in job params` printed `True`: Galaxy stores tool parameters in its database and shows them in job details. That is acceptable for a throwaway token, not for a product. The product route is Galaxy's own per-user credentials: in the 26.1.2 image a tool declares `<requirements><credentials name= version=><secret name= inject_as_env=/><variable …/></credentials></requirements>` (parser: `lib/galaxy/tool_util/deps/requirements.py:525-540`; `Secret` at `:346`), each user stores values through `POST /api/users/{id}/credentials` (`lib/galaxy/webapps/galaxy/api/credentials.py`), and Galaxy injects the secret as an environment variable. It needs a configured vault (`vault_config_file`; the spike's logs warn "No vault configured"). **Not run in this spike**: read from source only **[to be validated]** (a follow-up lot, §7).
4. **Scopes behave as in the token spike.** A read-only token cannot launch (403 `insufficient_scope`), and the message reaches the Galaxy user in the failed job's stderr. A launch-only token is not enough either: polling needs `runs:read`, so I1 needs both scopes. The launcher and the poller can be the same token here.
5. **I2 needs only the BioBlend upload call.** `gi.tools.upload_file` posts the file bytes to Galaxy's `/api/tools/fetch` ([interop §3.2](interop-2026-12-15.md): `tools.py:236`, BioBlend `tools/__init__.py:516, 612`). I set the datatype explicitly (`tabular`, `html`, `json`); without it Galaxy would sniff. Not tested: files over a few MB, many files, a nested folder as a collection, and the alternative where Galaxy **pulls** from a Spectio URL (`FetchDataPayload` targets with a URL source, interop §3.2). For large outputs the pull route avoids sending the bytes through the sink; it needs Galaxy to reach Spectio, the same egress question as finding 1.
6. **BioBlend sends the key as the `x-api-key` header**, not in the URL (`bioblend/galaxyclient.py:233`; it also strips the header on a cross-origin redirect, `:150-161`). Galaxy declares that header (`lib/galaxy/webapps/galaxy/api/__init__.py:102`) and still accepts the legacy `?key=` (last line of §4). A sink must use the header, so a key never lands in a proxy or access log.
7. **Per-user isolation is Galaxy's.** Bob cannot read Alice's history (403) and sees none of it in his list. A missing key is a 403 on a private history, a wrong key a 401: the sink must treat both as "credential problem", not "history missing".
8. **Two Galaxy details that cost time** (for the guide, not the product): the pinned image only reads `GALAXY_CONFIG_OVERRIDE_<option>`, since `GALAXY_CONFIG_<option>` was ignored for `tool_config_file` (observed: the tool did not load until the `OVERRIDE` form) **[to be validated: documented behaviour]**; Galaxy rewrites `{`, `}` and similar characters of a text parameter (a JSON value reached the tool damaged), so pipeline parameters go through a `<repeat>` of name and value pairs. A tool can be reloaded without a restart with `PUT /api/tools/{id}/reload` (master key).
9. **Cost of the tool.** One generic tool ("Run a pipeline in Spectio", with a repeat of parameters) serves every pipeline. Wrapping each pipeline or nf-core module as its own XML tool is the expensive path that [interop §3.2](interop-2026-12-15.md) rejects. The cost of a tool-per-pipeline is Galaxy's, not Spectio's.
10. **Image support.** Galaxy's `galaxy-min` has no arm64 image, so a Mac laptop needs emulation and a 4-minute start. A CI job on `amd64` Linux would not.

## 6. What this does not cover

Real job egress; a Galaxy with a job runner other than local; TLS and a reverse proxy; runs longer than a minute; failure of a Spectio run (state `EXECUTOR_ERROR` makes the tool exit 3, tested only by reading the code); files over a few MB; collections; Galaxy's vault and `<credentials>` (finding 3); interactive and data-source tool types (not needed, [interop §3.1](interop-2026-12-15.md)); publishing a tool to the Galaxy ToolShed **[to be validated]**; and the real Spectio auth code (the token server is the spike's stand-in).

## 7. FAQ: Spectio and Galaxy

**Does Galaxy run Nextflow or Snakemake pipelines?** Not on its own. Galaxy's WES routes run Galaxy workflows only (`doc/source/dev/ga4gh_wes.md:57`, [interop §3.1](interop-2026-12-15.md)). A site can wrap `nextflow run` in a tool; Galaxy then sees an opaque job.

**Can Spectio launch a Galaxy workflow?** Not as a Nextflow or Snakemake run. Converting a pipeline to a Galaxy workflow is separate work per pipeline (the [Galaxy Workflow Foundry](https://galaxyproject.github.io/foundry/) calls its conversion an "agent procedure"); it is a no-go for now (I3, [interop §3.2](interop-2026-12-15.md)).

**Can a Galaxy user start a Spectio run from Galaxy?** Yes: I1, proven here with one generic tool (`spikes/galaxy-both-ways/tools/spectio_run.xml`), a Spectio personal access token with `runs:launch` and `runs:read`, and polling. The user gets one output in the history and a Spectio run with its stages and gates.

**Where does the Spectio token live?** Not in a plain tool parameter (it shows in the job record, finding 3). Use Galaxy's per-user credentials with a vault (finding 3, **to be validated**), or a Spectio service-account token held by the Galaxy admin. Revocation is immediate on the Spectio side ([token spike §4](spike-api-end-user-token-2026-12-15.md)).

**Can Spectio put results into Galaxy?** Yes: I2. A sink plugin creates a history and uploads the chosen outputs with the user's own Galaxy API key (BioBlend `create_history`, `upload_file`; header `x-api-key`). Spectio stores the key as a connection secret and never logs it ([interop §3.2](interop-2026-12-15.md)). Each user sees only their own histories.

**Can Galaxy read Spectio's provenance?** Spectio can read Galaxy's RO-Crate export of an invocation (I4, read only). Galaxy has no importer for a crate, so the reverse is file by file through I2 ([interop §3.3](interop-2026-12-15.md)).

**Do we need to be a Galaxy admin?** Not for I2 (a normal user key is enough). For I1 an admin installs the tool, and, for the safe token path, configures a vault (finding 3).

**What about Pulsar, the Slurm runner and IWC?** They schedule Galaxy jobs, not external engines. They matter only for finding 1: the tool's job runs where Galaxy sends it, and that node needs a route to Spectio ([interop §3.2](interop-2026-12-15.md)).

**What works on a laptop?** Galaxy `26.1.2` in Docker on amd64 Linux; on Apple silicon only under emulation (finding 10).

## 8. Proposals (not applied)

1. Record I1 and I2 as **go** in the interop matrix once Thomas confirms.
2. A follow-up lot to close finding 3: the same tool with `<credentials>` and a database vault, one user storing the token through `POST /api/users/{id}/credentials`, a check that the token is absent from the job record. Plus a failed-run case and a 50 MB output through the sink.
3. In the API spec, a Spectio output listing route (`GET /api/v1/runs/{id}/outputs[/{path}]`) is what both transcripts needed; the spike added it to the stub. It is a candidate for [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) **[to be validated: it may already be covered by the artifacts endpoints]**.
4. A site question for the first Galaxy admin we meet: can a cluster job reach an external HTTPS endpoint (finding 1)?

## 9. Reproduce

```bash
# Galaxy (amd64; slow on arm64) and the throwaway Spectio
docker run -d --name galaxy-spike --platform linux/amd64 -p 127.0.0.1:8089:8080 -v "$PWD/spikes/galaxy-both-ways":/spike:ro \
  -e GALAXY_CONFIG_ADMIN_USERS=admin@example.org -e GALAXY_CONFIG_MASTER_API_KEY=spike-master-key \
  -e GALAXY_CONFIG_OVERRIDE_TOOL_CONFIG_FILE=/spike/tools/tool_conf.xml -e GALAXY_CONFIG_CONDA_AUTO_INIT=false \
  -e GALAXY_CONFIG_ALLOW_USER_CREATION=true quay.io/galaxyproject/galaxy-min:26.1.2
SPT_ADMIN_KEY=<key> python3 spikes/galaxy-both-ways/spectio_stub.py 8765     # needs nextflow + Java
SPT_ADMIN_KEY=<key> python3 spikes/galaxy-both-ways/mint_tokens.py http://127.0.0.1:8765 /tmp
uv run --with bioblend python3 spikes/galaxy-both-ways/galaxy_setup.py http://127.0.0.1:8089 spike-master-key /tmp/galaxy_keys.json
uv run --with bioblend python3 spikes/galaxy-both-ways/galaxy_run_tool.py http://127.0.0.1:8089 /tmp/galaxy_keys.json /tmp/spt_tok_galaxy-tool http://host.docker.internal:8765
```

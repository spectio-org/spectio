# Spectio — command-line interface and libraries shared with depictio and LabID

Status: draft v0.1 · 2026-10-25 · author: Thomas Weber (with Claude)
Companion docs: [`architecture-plugins-and-packaging.md`](architecture-plugins-and-packaging.md) (packages, plugins), [`admin-and-operations.md`](admin-and-operations.md) (admin commands), [`api-and-data-model.md`](api-and-data-model.md) (API rules), [`depictio-ecosystem-reuse.md`](depictio-ecosystem-reuse.md).

Sources:
- **depictio:** code audit of v1.19.2 ([`research/depictio-cli-packaging.md`](../research/depictio-cli-packaging.md)).
- **LabID:** the public repositories `labid-lib` and `labid-cli` on gitlab.com/lab-integrated-data, read through the GitLab API on 2026-10-25.

## 0. Decisions in brief

1. **One CLI, `spectio`, for users, scripts, CI, robots and admins.** It covers the whole API: launch, monitor, review, export, administer. JSON output on every command means LIMS scripts and LabID-style pipelines can drive it without writing HTTP code.
2. **Three small libraries shared by depictio, Spectio and LabID.** These are working names; the two other teams need to agree.
   - **client core:** server profiles, login, HTTP client, errors, output;
   - **shared models:** identity, tenancy, branding, references, events;
   - **run-directory readers:** Nextflow, Snakemake, RO-Crate.

   Each tool keeps its own CLI and API, but they behave the same and exchange the same objects.
3. **The base install is light.** `pip install spectio` is the CLI, the Python client and the runner: the dependencies on the allow-list of §6 (httpx, pydantic, typer, rich and a few small ones), and nothing else. The OS keyring is an optional extra (`spectio[keyring]`), because `keyring` on Linux pulls `SecretStorage` and `cryptography` (keyring 25.7.0 requires `SecretStorage>=3.2` on Linux and `jeepney`; secretstorage 3.5.0 requires `cryptography>=2.0`; PyPI metadata, 2026-10-26) and needs a D-Bus Secret Service, which HPC login nodes usually lack **[to be validated on EMBL login nodes]**; without it, tokens come from `file:` or `env:`. CI fails if the environment grows past 80 MB. depictio's base CLI pulls polars, deltalake and pandas and weighs about 0.9 GB. That is a lesson to learn from, not a pattern to copy.
4. **Clients are generated, not hand-written.** The Python client and the TypeScript client (UI, embedded elements) are generated from the OpenAPI schema in CI. A thin hand-written layer adds pagination, idempotency, waiting and streaming. depictio's 255 hand-written TypeScript types and 1,500-line `api_calls.py` show how the two sides drift otherwise.

## 1. What depictio and LabID do today

| Concern | depictio CLI | LabID (`labidcli` + `labidlib`) | Spectio choice |
|---|---|---|---|
| Framework | Typer, Rich help, help panels Get started / Projects and data / Administration / Reference, hidden aliases for renamed commands | Typer, JSON output meant for `jq` | Typer, the same panel scheme, JSON everywhere |
| Servers | one YAML file per server (`~/.depictio/CLI.yaml`); `--server local\|<file>`; env `DEPICTIO_CLI_TOKEN`, `DEPICTIO_CLI_API_BASE_URL` | **one file with several servers keyed by URL plus `default`** (`~/.labid/labidapi.yml`); `labid config setup\|show\|switch\|refresh` | LabID's model: one file, named profiles, a default |
| Auth | Bearer JWT; named long-lived tokens; provisioning key for pipelines | `POST token-auth/` with username and password; then `Bearer` (JWT) or `Token` (DRF) | Bearer; OIDC device code for SSH/HPC; token paste; depictio token exchange |
| HTTP | one httpx client; hand-rolled retries on 408/425/429/500/502/503/504 (`depictio/cli/cli/utils/http_retry.py:50`, depictio `0d1aa0a`); connect errors always retried; timeouts retried only on endpoints marked idempotent; headers with CLI version, host, instance | requests session, `list_all` pagination | depictio's policy, plus `Idempotency-Key` so POSTs become safe to retry, RFC 9457 errors, cursor pagination |
| Machine output | `--result-json FILE` on `ingest` (status, IDs, URLs); `--json` on some commands; meaningful exit codes | JSON by default | `--json` on every command, `--result-json FILE` on long ones, documented exit codes |
| Version check | the CLI sends its version; no negotiation | — | `GET /version` at start; the window and the behaviour are in [`architecture-plugins-and-packaging.md`](architecture-plugins-and-packaging.md) §12 (exit code 6 outside it) *(assumed — pending Thomas, inbox #28)* |
| Telemetry | PostHog, opt-out, `DO_NOT_TRACK`, command path only | — | same ethics and the same opt-out default ([`telemetry-and-analytics.md`](telemetry-and-analytics.md) §0.4) |
| Run-directory readers | `RunInfoReader` protocol (name, priority, footprint, markers, `read`), Nextflow and Snakemake, module list | sniffers for Nextflow runs, samplesheets, nf-prov / Galaxy RO-Crates, loaded from directories on `sys.path` | one shared package, readers through entry points, plus a Snakemake run-crate reader (§4) *(assumed — pending Thomas, inbox #28)* |

## 2. The `spectio` command tree

Help panels follow depictio's scheme. Every command accepts `--server`, `--json`, `-v/-vv`, `--log-level` and `--no-color`. Write commands also accept `--dry-run` where it makes sense and `--yes` for non-interactive use.

**Names and IDs.** Options that take a project, an environment or a workflow (`--project`, `--env`, `launch`) accept a prefixed ID or a name. A name is resolved through the list endpoints: one match is used; several matches stop with exit code 2 and list the candidates with their IDs; no match gives exit code 4. *(assumed — pending Thomas, inbox #29)*

| Panel | Command | Sub-commands and key options |
|---|---|---|
| **Get started** | `init` | create the data directory, config, first user and project `default` |
| | `serve` | `--role all\|api\|worker`, `--with-runner`, `--safe-mode`, `--no-ui`, `--tls` (HTTPS without a reverse proxy; [`architecture-plugins-and-packaging.md`](architecture-plugins-and-packaging.md) §7.2) *(assumed — pending Thomas, inbox #28)* (needs `spectio[server]`). 0.0.1 has `--force` and `--detach [--wait SECONDS]` (`--wait` 0 to 3600, default 120; it and the hidden `--no-link` are refused without `--detach`): the server in the tmux session `spectio-server`, the link printed in the calling terminal; exit 0, 2 (refused) or 3 (started, no link in time). Behaviour: [`dev-environment-and-testing.md`](dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) §15.3 req. 11, note 2026-11-08 *(assumed — standing rule, [inbox #118](../reviews/inbox.md#118-assumed-spectio-serve-detach-as-built-p3-fu-p3-44))* |
| | `local` | `up`, `open`, `status`, `down`, `wipe`, `export --out DIR` (hand-over to Compose, as in depictio) |
| | `open` | `<host> [--node <login node>] [--remote-cmd CMD] [--local-port N] [--no-browser]`: run on the laptop, opens the user's server on a cluster login node through an SSH tunnel and a one-time link (0.0.1). `local open` opens a server on this machine; `open <host>` reaches one on a cluster. Behaviour and security requirements: [`dev-environment-and-testing.md`](dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) §15.3 (Access, req. 8) *(decided — Thomas, 2026-10-29, [decision log](../decisions/log.md#2026-10-29-the-laptop-command-becomes-spectio-open-in-the-spectio-package))* |
| | `login` / `logout` / `whoami` | `--server`, `--device` (OIDC device code), `--token -` (stdin), `--with-depictio` (exchange a depictio token when the server trusts depictio), `--print-link` (hand-over magic link; [`authentication-and-access.md`](authentication-and-access.md) §2). `login` also sets up the engines once: it prints the one-shot Nextflow line and offers the shell-profile export, default no (yes runs `engine nextflow env --install`), and runs `engine snakemake profile --install`; the credential it writes follows the ingest contract ([`api-and-data-model.md`](api-and-data-model.md) §14, pending inbox #11) *(assumed — pending Thomas, inbox #28)* |
| | `server` | `add <name> <url>`, `list`, `use <name>`, `remove`, `import --from depictio\|labid` |
| | `runner` | `connect <server>` (the token from `SPECTIO_RUNNER_TOKEN` or a hidden prompt, never argv), `run` (the foreground daemon; the command the systemd unit `spectio-runner@.service` executes, [`schedulers-and-monitoring.md`](schedulers-and-monitoring.md) §6) *(assumed — pending Thomas, inbox #28)*, `status`, `list`, `drain`, `logs` |
| **Runs and review** | `run` | `launch <org>/<name>/<version>` (also accepts `<org>/<name>@<version>` as input; output always prints the canonical form *(assumed — pending Thomas, inbox #29)*; `--env`, `--params FILE`, `--samplesheet FILE`, `--project`, `--profile`, `--gates spectio.yml`, `--external-ref labid:sample/123`, `--wait`, `--until-gate`, `--idempotency-key`); `list` (`--state`, `--workflow`, `--external-ref`); `show`; `logs --follow`; `tasks`; `cancel`; `relaunch` (`--resume`, `--from-stage <stage id>`, `--fresh`, `--samplesheet v2.csv`, `--params`; maps to `:relaunch`, [`api-and-data-model.md`](api-and-data-model.md) §5.1; always a new child run, the parent stays terminal) *(assumed — pending Thomas, inbox #32)*; `params <id> [--diff <other>]` (mirrors `GET /runs/{id}/params`; `--diff` shows the changed values against another run); `adopt <launch dir>`; `watch` |
| | `gate` | `list --assigned-to me`; `show`; `decide <gate> approve\|apply\|stop\|go-back --stage <stage id>` (stage ids: [`api-and-data-model.md`](api-and-data-model.md) §7 `run_stages`) *(assumed — pending Thomas, inbox #40)* (item options `--keep`, `--exclude T1,C4`, `--redo`, `--flag`; `--rule "completeness>50,contamination<10"`; `--comment`); `--reject` is accepted as an alias of `stop`; there is no `--hold` *(assumed — pending Thomas, inbox #29)*; sends the gate etag as `If-Match`; `apply` and `go-back` exit with the code of problem `not-in-this-version` on a server without change sets ([`api-and-data-model.md`](api-and-data-model.md) §4.1) *(assumed — pending Thomas, inbox #32)*; `signal` (robots and agents add evidence); `changes` (change set, samplesheet v2 diff) |
| | `workflow` | `list`, `show`, `import nf-core/rnaseq --versions 3.27.0`, `validate spectio.yml` (against the JSON Schema of [`checking-scenarios.md`](checking-scenarios.md) §12, shipped in `spectio-sdk`) *(assumed — pending Thomas, inbox #29)*; it also rejects a rule matched by two stages ([`checking-scenarios.md`](checking-scenarios.md) §12.3), `schema` |
| | `env` | `list`, `show`, `test` (dry submit on the cluster) |
| | `project` | `list`, `create`, `use`, `share --user\|--group … --role owner\|editor\|viewer [--launcher] [--reviewer]`, `export`, `import` |
| **Data and integrations** | `export` | `rocrate <run> --out crate.zip`, `report <run>` |
| | `handoff` | `depictio <run>` (runs `depictio-cli ingest` as the sink plugin would), `labid <run>` |
| | `engine` | `nextflow env [--install\|--uninstall]` (first unpacks the wheel's `nf-spectio` into `$NXF_PLUGINS_DIR/nf-spectio-<ver>/`, idempotent; then prints the one-shot line `NXF_PLUGINS_DEFAULT=nf-spectio@<ver> nextflow run …` and the `export` line for runs started from a terminal. `--install` writes the `export` as one block between `# >>> spectio >>>` and `# <<< spectio <<<` markers to one profile file, `~/.bashrc` when `$SHELL` is bash and `~/.zshrc` when it is zsh, replacing an existing block, and for any other shell prints the line to add by hand; `--uninstall` removes the block. Never a Nextflow config file, which would replace the pipeline's plugins or be replaced by them. [Architecture §13.8](architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal), FC-320; revised 2026-10-29, inbox #69, the opt-in export and the profile rule *(assumed from the decision — pending Thomas, inbox #69)*), `snakemake profile [--install]` (the same for `--logger spectio`) *(assumed — pending Thomas, inbox #28)* |
| | `events` | `tail --type spectio.gate.*`, `replay` |
| **Administration** | `user` | `list`, `create`, `deactivate`, `set-admin`, `import --from depictio` ([`depictio-ecosystem-reuse.md`](depictio-ecosystem-reuse.md) §2, item 1) *(assumed — pending Thomas, inbox #28)* |
| | `group` | `list`, `create`, `add`, `remove`, `set-admin`, `set-pi` |
| | `service-account` | `create`, `list`, `rotate`, `revoke` |
| | `token` | `create --name --expires`, `list`, `revoke` |
| | `auth` | `method list`, `method enable oidc --issuer … --client-id …`, `method enable saml …`, `method disable <method>`, `method test <method>` ([`authentication-and-access.md`](authentication-and-access.md) §1, §5) *(assumed — pending Thomas, inbox #28)* |
| | `admin` | `background-tasks list\|show\|retry\|cancel` (the background-task ledger; `run tasks` lists engine tasks) *(assumed — pending Thomas, inbox #29)*, `logs (--level --source --run --follow)`, `logs capture-level <LEVEL>` ([`admin-and-operations.md`](admin-and-operations.md) §3.4, `PUT /logs/capture-level`), `health`, `maintenance on\|off\|status`, `announcements show\|set\|clear` (admin §4.4) *(assumed — pending Thomas, inbox #28)*, `cleanup run <job>`, `settings get\|set` |
| | `backup` | `create (--include db,files,keys,secrets --destination --encrypt)`, `list`, `verify`, `download`, `restore (--dry-run default, --force)` *(decided — Thomas, 2026-10-27, inbox #24)*, `prune`, `schedule show\|set` (verbs aligned with depictio's `backup`) |
| | `migrate` | `project <name> --to-server <profile> (--mode all\|metadata\|files, --overwrite, --dry-run)` (as depictio's `migrate --project`), `database --to postgresql://…`, `storage --to s3://…` |
| | `db` | `status`, `upgrade`, `history` |
| | `branding` | `show`, `export`, `import`, `reset` |
| | `plugin` | `list`, `install`, `new --kind --name`, `doctor`, `instance list\|add\|update\|remove` (admin §5, `/plugin-instances`) *(assumed — pending Thomas, inbox #28)* |
| | `ai` | `serve --env … --model … --gpus N --idle-stop 2h` (starts a model server as a GPU job through the runner and registers it as an endpoint; [`ui-spec.md`](ui-spec.md) §4.9), `endpoint list\|add\|remove`, `limits show\|set` *(assumed — pending Thomas, inbox #29)* |
| **Reference** | `config` | `show --effective` (with sources, secrets masked), `path` |
| | `doctor` | local checks (SQLite, disk, the data directory's file-system type and host pin, Python, plugins, server reachability, clock, proxy and CA bundle *(assumed — pending Thomas, inbox #12)*; full list in [`architecture-plugins-and-packaging.md`](architecture-plugins-and-packaging.md) §7.3) |
| | `version`, `commands`, `completion` | |

**Exit codes.** Exit codes follow the problem catalogue of [`api-and-data-model.md`](api-and-data-model.md) §4.1.

| Code | Meaning |
|---|---|
| 0 | success |
| 1 | the operation failed (for `run launch --wait`: the run failed) |
| 2 | usage error |
| 3 | not authenticated or not allowed |
| 4 | not found |
| 5 | conflict (idempotency key reused with a different body, `If-Match` failed) |
| 6 | client and server versions incompatible |
| 10 | `--until-gate` stopped at an open gate |
| 130 | interrupted |

**Examples.**

```bash
# a LIMS or CI job: launch, wait, keep the IDs
spectio run launch nf-core/rnaseq/3.27.0 --env embl-slurm --project liver-tc \
  --params params.yaml --samplesheet samples.csv --external-ref labid:study/77 \
  --idempotency-key "labid-study-77-v1" --wait --result-json run.json

# a reviewer on a phone-free day: what is waiting for me
spectio gate list --assigned-to me --json | jq -r '.[] | "\(.id) \(.run.name) \(.title)"'
spectio gate decide gate_01JB… apply --exclude T1 --comment "T1 rRNA 14.8 %"

# an admin over SSH
spectio admin health --json | jq '.checks[] | select(.status != "ok")'
spectio backup create --include db,files,keys --destination seaweedfs
```

**Plugins extend the CLI.** A `spectio.cli` entry point adds a sub-command group (e.g. `spectio labid …` from `spectio-plugin-labid`). It appears in its own help panel, "Plugins".

## 3. Configuration: one file, named servers

```yaml
# ~/.config/spectio/servers.yaml   (0600)
default: embl
servers:
  local:
    url: http://127.0.0.1:8080
    auth: single                 # single-user server on this machine, no token
  embl:
    url: https://platform.embl.de/spectio
    label: EMBL production
    token: keyring:spectio/embl  # needs spectio[keyring] (§0.3); or file:…, env:…, or the token itself
    depictio: https://platform.embl.de/depictio   # optional: enables --with-depictio and handoff
```

- **Server resolution.** Order: `--server <name|url|file|local>`, then `SPECTIO_SERVER`, then `default`, then `local` if a local server is running.
- **Overrides.** `SPECTIO_TOKEN` and `SPECTIO_API_URL` work without a file, for CI.
  - Unlike depictio, setting only one of them is valid when the other can be derived. For example, `SPECTIO_API_URL` with `auth: single` on localhost needs no token.
- **Import.** `spectio server import --from depictio` reads `~/.depictio/CLI.yaml` (URL, label). `--from labid` reads `~/.labid/labidapi.yml`, all servers. Tokens are never copied between tools: the user signs in again, or uses `--with-depictio`.
- **No storage secret in the file.** depictio's `CLI.yaml` carries the S3 write secret. Spectio's CLI never needs one, because files go through the API or are read by the runner next to the data.

## 4. Shared libraries (depictio · Spectio · LabID)

Working names below. Two shared names need agreement with MODIS, the team behind LabID: the PyPI prefix and the GitHub organisation. A neutral prefix that is free on PyPI today is `bioplatform-`.

| Package | Content | depictio | Spectio | LabID |
|---|---|---|---|---|
| **`bioplatform-client`** (client core) | server profiles file and resolver; token sources (file, env, command; keyring through the optional `[keyring]` extra, §0.3); login flows (password → token, OIDC device code, token exchange); httpx client with depictio's retry policy (408/425/429/500/502/503/504, §1) + `Idempotency-Key`; RFC 9457 errors → typed exceptions; cursor and page iterators; identity headers (`X-<App>-Client-Version`, `-Host`, `-Instance`); `/version` check; Rich / `--json` / `--result-json` output helpers; Typer app factory with help panels and renamed-command aliases; `-v/--log-level`; telemetry consent helper (`DO_NOT_TRACK`) | replaces `utils/common.py`, `http_retry.py`, `server_target.py` | base of `spectio` CLI and client | could replace `LabidClient` session handling |
| **`bioplatform-models`** (shared schemas, storage-agnostic, string IDs, no bson) | `UserRef`, `Group` (members, admins, `pi`, `pending_pi_email`, `sso_managed`), `Role` (owner / editor / viewer), `Grant`, `TokenInfo`, `BrandTheme` + presets + `merge_brand_themes` / `resolve_brand_theme` (moved from depictio), `PipelineRef` (`<org>/<name>/<version>`), `ExternalRef` (`labid:sample/123`, `depictio:project/…`, `spectio:run/…`), CloudEvent envelope, `Problem` (RFC 9457), `Page[T]` | API schemas become field-compatible; branding model moves here | API schemas built on them | references and run objects |
| **`bioplatform-runinfo`** (run-directory provenance) | depictio's `RunInfoReader` protocol (`name`, `priority`, `footprint`, `markers`, `read(run_dir) → WorkflowRunInfo`); readers for Nextflow (`pipeline_info`, `.nextflow.log`, trace), Snakemake (`.snakemake`, configs), Workflow Run RO-Crates (nf-prov, Galaxy, from LabID's sniffers; plus a new reader for Snakemake run crates written by `snakemake-report-plugin-rocrate`, a WRROC 0.5 Provenance Run Crate on RO-Crate 1.1, see [`synthesis.md`](synthesis.md) §7quinquies) *(assumed — pending Thomas, inbox #28)*; entry-point group `bioplatform.runinfo_readers` | template auto-selection in `ingest` | adopting observed runs, RO-Crate export, depictio hand-off | registering workflow runs |

**Rules for the shared packages.**
- Pure Python. The only dependencies are pydantic, httpx and typer/rich (client only).
- Semver with deprecation windows.
- Each package ships a conformance suite, so each app can test against it.
- They contain no server code and no database code.
- **Transition.** Until the packages exist, Spectio keeps the same modules under `spectio._shared` with the same public names. Extracting them later is then a rename.

## 5. Python and TypeScript clients

- **Python: `spectio.client`.**
  - The generated part is built from `/api/v1/openapi.json` with `openapi-python-client`, checked in CI, then wrapped:

```python
from spectio.client import Spectio

sp = Spectio.from_profile("embl")              # same resolution as the CLI
run = sp.runs.launch(
    workflow="nf-core/rnaseq/3.27.0", environment="embl-slurm", project="liver-tc",
    params={"aligner": "star_salmon"}, samplesheet="samples.csv",
    external_refs=["labid:study/77"], idempotency_key="labid-study-77-v1",
)
for event in sp.events.stream(run=run.id, types=["spectio.gate.opened", "spectio.run.*"]):
    ...
run.wait(until="gate")                          # or "end"
```

- **TypeScript: `@spectio/client`.**
  - Generated with `openapi-typescript` plus a small fetch wrapper.
  - The wrapper has two modes, both with a configurable `apiBase` (depictio hard-codes `/depictio/api/v1`; here it is configurable so co-hosting under `/spectio` works):
    - `session`: same origin, the HttpOnly session cookie and a CSRF header on writes ([`authentication-and-access.md`](authentication-and-access.md) §3); no token is ever readable by JavaScript; used by the web UI.
    - `bearer`: an embed token or a host plugin's token, with refresh on 401 and retry as depictio's `authFetch` does; used by the embeddable elements and host plugins (LabID).

## 6. Packaging of the CLI

| Install | Gives | Size target |
|---|---|---|
| `uv tool install spectio` | CLI + Python client + runner | < 80 MB environment, CI-checked |
| `uv tool install --managed-python "spectio[server]"` | + server (FastAPI, SQLAlchemy, Alembic, bundled UI) | — |
| `spectio[keyring]` | OS keyring token source (adds `cryptography`, needs a D-Bus Secret Service; §0.3) | — |
| other extras | backends, check bindings, keyring: the list is in [`architecture-plugins-and-packaging.md`](architecture-plugins-and-packaging.md) §7.3 *(assumed — pending Thomas, inbox #29)* | — |
| `spectio-cli` | alias package that depends on `spectio`, for discoverability (as `depictio-cli`) | — |

**Base-install allow-list.** The base `spectio` package depends only on `spectio-sdk`, pydantic, pydantic-settings, httpx, typer, rich, a YAML parser (for `servers.yaml`, §3), and a WebSocket client only if the runner transport needs one ([`architecture-plugins-and-packaging.md`](architecture-plugins-and-packaging.md) §7.7, pending inbox #12). The runtime dependencies of the generated client (`openapi-python-client`, §5) must fit this list **[to be validated]**. Everything else is an extra: `spectio[keyring]` for OS-keyring token storage (§3) and `spectio[checks]` for heavy check bindings (MultiQC, anndata; [`checking-scenarios.md`](checking-scenarios.md) §11.1). Copier runs through `uvx copier` and is not a dependency. The < 80 MB environment check stays the testable rule; the base-install job and import-linter enforce this list.

- **The runner ships in the base package**, with the built-in engines and launchers as modules ([`architecture-plugins-and-packaging.md`](architecture-plugins-and-packaging.md) §6) *(assumed — pending Thomas, inbox #29)*. Its dependencies are the CLI's, so a login node needs one `uv tool install spectio`, and the server extras never land on a cluster.
- **CI checks, borrowed from depictio:**
  - a base-install job that runs the CLI tests without server extras, so a server-only import in client code fails, on every supported Python and Linux architecture ([`dev-environment-and-testing.md`](dev-environment-and-testing.md) §11) *(decided — Thomas, 2026-10-27, inbox #26)*;
  - a wheel size and contents check;
  - the local → Compose hand-over test;
  - a test that every `/admin/*` operation of the OpenAPI document maps to a CLI command ([`admin-and-operations.md`](admin-and-operations.md) §0, item 2) *(assumed — pending Thomas, inbox #28)*.

## 7. `spectio check`: a static capability report (T11, 2026-12-15)

Thomas (2026-12-14, [next wave T11](../playbooks/next-wave.md#t11-any-snakemake-or-nextflow-pipeline-thomas-2026-12-14-369-350-351-457)): any Snakemake or Nextflow pipeline must be usable with no change to its repository. `spectio check` says, before any launch, what a pipeline offers and what Spectio would have to add. The library is `packages/spectio/src/spectio/check.py`; the command is `spectio check` in the `spectio` tree (`spectio/cli/main.py`; `python -m spectio.check` runs the same code), and `GET /workflows:inspect` carries the report (§7.5).

### 7.1 The command

```bash
spectio check <repo|path> [--rev TAG|BRANCH|COMMIT] [--software apptainer|singularity|docker|conda|none]
              [--profile test] [--engine-version 26.10.4] [--main-script path/to/entry] [--json]
```

- **Static.** It launches nothing: no engine, no container, no scheduler. It reads files only. The one network access is the `git clone` of a repository location: shallow at a tag or branch, whole for a commit, with no submodule, no terminal prompt and no hooks. A location is written as for the catalog (`spectio.locations`: an absolute path, `owner/repo` or an `https://` or `ssh://` URL; a revision never starts with `-`). A local directory is read in place.
- **Engine.** `nextflow.config` or `main.nf` makes it Nextflow; `workflow/Snakefile` or `Snakefile` makes it Snakemake; anything else is `unsupported`. `--main-script` names the entry script itself: a path inside the pipeline, never absolute, no `..`, a regular file whose real path stays inside (a link out is refused); a `.nf` name, only at the root, makes the engine Nextflow, any other file makes it Snakemake. A bad path is a usage error (exit 2), never a verdict.
- **Text patterns, not an engine parse.** The counts follow the two capability-row methods of T16 (`nfcore-capability-row` and `snakemake-capability-row` v3, branch `spike/skill-distill`), so the two can check each other. For Nextflow, comments and string contents are masked before braces are counted, so a `{` in a string or a `//` in a URL does not shift a block.
- **Inputs of the verdict.** `--software` (default `apptainer`, the corpus default) is the software deployment the launch would use; `--profile` (default `test`) the profile it would add; `--engine-version` the engine the site runs. Without `--engine-version`, a minimum version is reported, not judged; DSL1 is judged against Spectio's engine floor.

### 7.2 What it reports

One list of capabilities per engine. Each value is computed from the files named here.

| Capability | Nextflow (source) | Snakemake (source) |
|---|---|---|
| parameter schema | `nextflow_schema.json`: dialect, groups (`$defs`, else `definitions`), parameters, required | `workflow/schemas/*`, and whether a code line calls `validate(` |
| profiles | the first-level names of the `profiles` block of `nextflow.config`; `test*` listed apart | folders `profiles/` or `snakemake_profiles/` holding `config.yaml` or `config.v<N>+.yaml` |
| configfile | the params file (`-params-file`), checked against the schema | the `configfile:` value (a literal, or a name assigned in the Snakefile); the `.test/` or `.tests/` `config.yaml` files |
| containers and conda | modules (`modules/**/main.nf`) with a `container` line, with a `conda` line | `workflow/envs/*.y(a)ml`, `conda:` directives, rule `container:` lines, a top-level `container:` or `containerized:` |
| modules or wrappers | `main.nf` files under `modules/nf-core`, `modules/local`, `subworkflows/nf-core`, `subworkflows/local`; the `plugins` block | `wrapper:` directives; rules; `.smk` files |
| entry scripts | `--main-script`, else `manifest.mainScript` (default `main.nf`), then the other top-level `*.nf` | `--main-script`, else `workflow/Snakefile` or `Snakefile`; with it, `rules/`, `envs/` and `schemas/` are read next to that file |
| checkpoints | none (a Snakemake notion) | `checkpoint` lines |
| minimum engine version | `manifest.nextflowVersion` | the first `min_version("…")` |
| syntax | `DSL1` when the entry script or `nextflow.config` asks for `dsl = 1`, or has `.into {` or a process output ending in `into` (comments, strings and shell blocks ignored); else `v2` when the entry script has a typed top-level `params { … }` block; otherwise "not determined statically" (§7.6, item 4) | none |

Then three lists, each item `{what, why}`, the reason read from the files:

- **Launch values.** What Spectio sets for the launch with no change to the pipeline: an engine variable, a command-line flag, a line of Spectio's own config. Examples: `--cores N beside --jobs` when a rule reads `workflow.cores` (T1 issue 26); `apptainer.enabled = true` under `--software apptainer` for a Nextflow pipeline with no `apptainer` profile, such as nf-core/nanoseq 3.1.0 (§7.6, item 12).
- **Overlay.** What Spectio would have to add to the pipeline's configuration for this launch to work: a config file or a profile the pipeline does not have. Example: `docker.enabled = true` under `--software docker` for a pipeline with no `docker` profile. A Snakemake pipeline with no image anywhere needs none under `--software apptainer` when every rule that runs something declares `conda:` or `wrapper:`, in the files read and all they `include:` (no computed or missing include, no `module`): the default environment also deploys conda, and a note says so *(assumed — pending Thomas, [inbox #197](../reviews/inbox.md))*. When it does not, the overlay item names the first cause as its class (a `module`, a computed include, an include that cannot be read, a rule that runs without `conda:` or `wrapper:`, no rule declaring `conda:`) and puts the rule or file in `detail`, so the check report groups by class.

  A Snakemake pipeline also lists, in `capabilities.engine_modules`, the third-party Python modules imported at column 0 of the files read (the `Snakefile`, `workflow/rules/**/*.smk` and the files they `include:` by a literal path) and, indented, in their `run:` blocks and `onstart:` / `onsuccess:` / `onerror:` handlers. Snakemake runs those files and bodies in its own process, so a rule's `conda:` or an image does not supply them ([audit of 2026-12-17](../research/g4-smk-toplevel-imports-2026-12-17.md)). Dropped: the standard library, Snakemake 9.27.1's own direct requirements, relative imports, and the names of `.py` files and folders in the pipeline's tree; any other indented import (in a function or a branch) is not read. `pandas` and `numpy` are supplied by the engine environment: a note says "the engine environment needs: …", with no overlay. Any other module is an overlay item "a Python module for the engine", its names in `detail`, whatever `--software` says *(assumed — pending Thomas, [inbox #210](../reviews/inbox.md), option (a))*. The engine environment of the dev image carries `pandas` and `numpy`: `dev/snakemake.lock.txt` pins `numpy==2.5.4` (line 727) and `pandas==3.1.0` (line 809), and `dev/snakemake.lock.arm64.txt` the same names at the same lines (`numpy==2.5.5`, `pandas==3.1.1`); both are `snakemake-executor-plugin-slurm` 2.8.0 requirements ("via" comments at lines 794–796 and 868, `dev/snakemake.lock.txt`), and `dev/minikube/up.sh:88` copies the locks into the image (`dev/minikube/Dockerfile:41–48` installs the one for the architecture). A test keeps every name of `ENGINE_ENV_MODULES` pinned in both locks. Whether the Snakemake environment on a real SLURM site carries them is **[to be validated]** for SLURM: Spectio does not yet build that environment, and a site that installs the executor plugin gets both as its dependencies.
- **Unsupported.** Why no launch can work: no engine found, no entry script, an engine older than the pipeline asks for, or a DSL1 pipeline on Nextflow 22.12 or later, which removed DSL1 ([DSL1 migration](https://docs.seqera.io/nextflow/migrations/dsl1)); with an older `--engine-version`, DSL1 is a note. A Snakemake rule file that replaces the engine's `Resources` class works only up to 9.16.1: `unsupported` with no `--engine-version` or a later one, a note with an older-or-equal one. A Snakemake pipeline whose Snakefile is a symbolic link is `unsupported`: Spectio refuses it (the rule goes if that refusal is relaxed, [inbox #234](../reviews/inbox.md)). A Snakefile or rule file that reads `workflow.config_args`, present in Snakemake [7.32.4](https://github.com/snakemake/snakemake/blob/v7.32.4/snakemake/workflow.py) and gone in [8.0.0](https://github.com/snakemake/snakemake/blob/v8.0.0/snakemake/workflow.py), is `unsupported` with no `--engine-version` or 8.0 or later, a note with an older one; a file that guards the read with `hasattr` or `getattr` says nothing.

**Notes** carry what a reader should know and the check cannot decide: modules without a container, a memory directive sized from an input's bytes (`7.B * fasta.size()`, the sarek failure of round 7), a `test` profile that still sets `params.max_*`, a pipeline written for an engine older than the strict parser's default.

For Snakemake on 9.17.0 or later (or no `--engine-version`), one note names the rules with a literal integer `mem` below 1024 and no `mem_mb`, which the engine reads as MB ([research](../research/snakemake-mem-units-2026-12-21.md)). It quotes the pipeline's own GB evidence when found (`{resources.mem}G` in a rule file or `cluster*.json`, or `"mem": "4G"` in the latter) and names 9.16.1 or earlier as a way out. It never changes a request or the verdict. The API carries it in `check.notes`; the Launch form does not show it yet ([inbox #238](../reviews/inbox.md)).

### 7.3 Verdict and exit codes

| Verdict | When | Exit code |
|---|---|---|
| `ready` | no overlay and nothing unsupported; launch values may be listed | 0 |
| `overlay` | at least one overlay item, nothing unsupported | 20 |
| `unsupported` | at least one unsupported reason | 21 |
| (no report) | the location could not be read or fetched | 1 |
| (no report) | usage error | 2 |

20 and 21 sit outside the codes of §2, so a script tells a verdict from a failure. *(assumed — pending Thomas, [inbox #188](../reviews/inbox.md))*

### 7.4 JSON contract (`--json`, schema 1)

```json
{
  "schema": 1,
  "location": "nf-core/nanoseq", "rev": "3.1.0", "path": "/tmp/spectio-check-…/pipeline",
  "engine": "nextflow",
  "capabilities": {"profiles": ["conda", "docker", "singularity", "test", "…"], "min_engine": "!>=22.10.1", "…": "…"},
  "launch_values": [{"what": "apptainer.enabled = true", "why": "the pipeline has no 'apptainer' profile ('singularity' is there)"}],
  "overlay": [],
  "unsupported": [],
  "notes": ["'test' sets params.max_* (the template before resourceLimits)", "…"],
  "verdict": "ready"
}
```

- The top-level keys are fixed for schema 1. The keys of `capabilities` differ per engine (§7.2); a new one may be added without a new schema number, a key is never renamed or removed without one.
- `path` is the directory read: a temporary clone for a repository, removed when the command ends.

### 7.5 The CLI and the API

The library function `spectio.check.check(root, software=, profile=, engine_version=, main_script=)` is the one reader. The server calls it on the checkout it already makes:

- in `GET /workflows:inspect` ([api §5](api-and-data-model.md#5-endpoint-catalogue-api-v1)), adding a `check` field with the same object as `--json`, without `location`, `rev` and `path`;
- when a pipeline is added to the catalog ([api §5.6](api-and-data-model.md#56-pipeline-catalog-001)), keeping the report with the entry, so the catalog shows the verdict and the Launch form lists the launch values and the overlay before a run.

The verdict is advice: it never refuses a launch or a catalog entry. `--engine-version` is the version the server already reads for `engine_versions`. *(assumed — pending Thomas, [inbox #189](../reviews/inbox.md))*

### 7.6 The zero-intrusion audit

Every place where Spectio asked, or would ask, a pipeline to change, or set something around it, up to T1 round 7 (2026-12-15). Sources: the round 7 compatibility table (`docs/progress/T1-corpus.md`, branch `docs/corpus-r7`), the generated config (`runner/headscript.py` `nextflow_config`), the head script's Snakemake arguments, the bridges ([architecture §13](architecture-plugins-and-packaging.md)), the site wrappers `nextflow.sh` and `snakemake.sh` of login1, and the T1 issues ([t1-issues](../reviews/t1-issues-2026-12-08.md); issues 25 to 31 are on branch `docs/corpus-r7`).

| # | Place | What it sets | Decision | Why, or how |
|---|---|---|---|---|
| 1 | `.spectio/spectio.config`, loaded with `-c` | executor, `queue`, `clusterOptions` (`--account`, `--constraint`, `--gres`), generic `process.cpus`, `memory`, `time`, `apptainer.runOptions`, the local executor's caps | **keep** | The environment's values, not the pipeline's. Generic `process` settings only, so the pipeline's `withName` and `withLabel` selectors still win (Nextflow's selector priority, [config docs](https://www.nextflow.io/docs/latest/config.html) **[to be validated: the section]**); never a `plugins` block, which would replace the pipeline's (inbox #69). |
| 2 | the nf-spectio plugin through `NXF_PLUGINS_DEFAULT` | the event bridge | **keep** | An engine setting, not a file of the pipeline ([architecture §13.8](architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal)). |
| 3 | `--logger spectio` and `PYTHONPATH` for Snakemake | the event bridge | **keep** | The same, for Snakemake. |
| 4 | `nextflow.sh` sets `NXF_SYNTAX_PARSER=v1` for a hard-coded list of pipelines (T1 issue 22) | the parser | **done** (2026-12-24) | `check` reports `syntax`: `v2` when a typed `params` block is there (ampliseq 3.0.0, pairgenomealign 3.0.5); otherwise a note when the manifest asks for an engine older than 25.10, taken as the release where the strict parser became the default **[to be validated]**. The heuristic finds chipseq, smrnaseq, viralrecon and methylseq but misses bacass, funcscan and hic, which ask for 25.10.4 and still needed v1, so it cannot set the value alone. Measured 2026-12-17 ([g4-nf-lint-2026-12-17](../research/g4-nf-lint-2026-12-17.md)): Nextflow 25.10.4 `nextflow lint` flags 0 of the 3 v1-only pipelines (bacass 2.7.0, funcscan 4.0.0, hic 3.0.0) and flags the control chipseq 2.1.0 (79 errors), with the same output with and without `NXF_SYNTAX_PARSER=v1`; so `check --lint` cannot set the value. The run takes `NXF_SYNTAX_PARSER` per catalog entry or per launch, never per site. The wrapper's list then goes ([inbox #190](../reviews/inbox.md)). Built: `check` reports `syntax` (`check.py`), and the value is set per launch, `workflow.nxf_syntax_parser` on `POST /runs` ([api §5.6](api-and-data-model.md#56-pipeline-catalog-001)), kept by Resume and Copy, over the server's `[engines] nxf_syntax_parser` (`runner/loop.py`; test `test_launch_value_wins` in `packages/spectio-server/tests/api/test_nxf_parser.py`); the failure message of a refused config names it. No source sets the value automatically (the manifest heuristic misses three, lint flags none of them), so the person launching sets it. The wrapper's list is login1's, outside this repository. |
| 5 | `nextflow.sh` keeps the engine's `bin` last on `PATH` (round 7, row 84) | `PATH` | **keep (site)** | A site fix: the engine's Python 3.14 shadowed the module's own. Nothing in the pipeline. A `doctor` check is the follow-up. |
| 6 | `snakemake.sh` exports `APPTAINERENV_XDG_CACHE_HOME=/tmp` and `APPTAINERENV_CONDA_DEFAULT_CHANNELS` (T1 issue 23) | conda inside Apptainer | **done** (2026-12-17) | They belong to the compute environment of an Apptainer site, not to a wrapper. Nothing in the pipeline. Built: the optional `env` mapping of an environment and of a compute (`environments.py` `ENV_KEY`, keys `APPTAINERENV_[A-Z][A-Z0-9_]*` only, values at most 1024 characters with no control character, at most 16), recorded in the run's snapshot, exported by the head script shell-quoted before the engine (`runner/headscript.py` `engine_env`, checked again there), and `spectio doctor`'s `apptainer_env` line (`cli/doctor.py`): a `warn` for each environment that deploys with conda and Apptainer and sets no `APPTAINERENV_XDG_CACHE_HOME`, with the one-line fix. A site sets the values in `environments.toml` or `computes.toml`; the wrapper's exports are then no longer needed. |
| 7 | no `--cores` on a Snakemake SLURM launch (T1 issue 26) | `workflow.cores` | **done** (2026-12-16) | `check` lists `--cores N beside --jobs` when a rule reads `workflow.cores` (ms-proteomics, `protein_search.smk:35`). The head passes `--cores` on SLURM as the issue proposes. A launch value, not a pipeline change. Built: `check.py:484-489` (`27473efa`, 2026-12-15); `runner/headscript.py:383` passes `--cores SLURM_CORES` on a SLURM launch without a profile or concurrency flag (`9695062e`, 2026-12-16). |
| 8 | `[engines] extra_args = {snakemake = ["--directory", ".test"]}` for the corpus (T1 issue 1) | the working directory | **done** (2026-12-16) | Server-wide, and the results land in the shared checkout. `check` lists the `.test` or `.tests` configs and the launch value `--directory .test`; a per-launch working directory (a path inside the pipeline, `.test` allowed as a leading name, already in `spectio.locations`) replaces the setting. Built: `check.py:462-495` lists the `.test` configs and `--directory .test`; the corpus driver sends `workflow.workdir` and `params_file` per launch (`tests/pipelines/real/via_spectio.py:166-167`, `4b8480f7`, 2026-12-08), and `corpus.yaml` holds no `extra_args`. The server's own setting is site configuration, outside this repository **[to be validated: login1's `spectio.toml`]**. |
| 9 | the driver reads the `.test` config and sends its values as `params` (T1 issue 1) | `.spectio/params.json` as the configfile | **done** (2026-12-16) | With item 8, the pipeline's own `.test/config/config.yaml` is the params file, so files next to it (`samples.csv` of rna-longseq-de-isoform) resolve. Built with item 8: `via_spectio.py:166` sends `params: {}` and `params_file`, never the `.test` values as `params` (`4b8480f7`). |
| 10 | `default_resources.mem_mib = 8192` on Snakemake launches | a launch field | **keep** | A launch value of the run (api §5.7), not a pipeline change. |
| 11 | `withName: BWAMEM1_INDEX { memory = 1.GB }` for nf-core/sarek 3.10.0 (rows 95, 98; not built) | an overlay config | **done** (2026-12-16) | The sized-memory rule also matches BWA_INDEX in hic 3.0.0 and methylseq 4.2.0, which ran green: statically, `check` cannot tell whether the `test` profile reaches the process, so it is a note with the overlay to try, not an `overlay` verdict. Built: `check.py:300-312` (`27473efa`, 2026-12-15), a note when a `test` profile is chosen and a module sizes its memory from an input's bytes. |
| 12 | no `apptainer` profile (nf-core/nanoseq 3.1.0 and 12 others, none run) | `apptainer.enabled = true` in `.spectio/spectio.config` | **done** (2026-12-16; decision *assumed — pending Thomas, [inbox #198](../reviews/inbox.md)*) | Written when the environment's `software` lists `apptainer` ([`apptainer.enabled`](https://docs.seqera.io/nextflow/reference/config/apptainer), default `false`). Not written when the pipeline's config outside `profiles`, a chosen profile, a config layer or the extra config file already switches a software tool on (Nextflow 26.10.4 stops with "Cannot enable more than one container engine"), when a layer or the extra file sets `apptainer.enabled` either way, or when a chosen profile is not in the pipeline's `nextflow.config` or is named `conda` or `mamba`. `check` reports it as a launch value, and keeps `overlay` when the pipeline's own config enables another tool. A static reading: no pipeline was run this way. Built: `check.py:277-290` and `runner/headscript.py:42` (`b7014ab7`). |
| 13 | `-B /scratch` in the environment's Apptainer arguments (T1 issue 20) | `apptainer.runOptions` | **keep** | An environment value, written in item 1. |
| 14 | the pre-pull's `nextflow inspect` (T1 issue 30, fixed) | reports under the results | **keep** | Spectio's own command; since the fix it writes nothing into the run's results. |
| 15 | a rule with `threads: 0` (snakemake-workflows/dna-seq-varlociraptor; sbatch refuses `--cpus-per-task 0`) | `--set-threads <rule>=1` | **done** (2026-12-19; decision *assumed — steering, [inbox #224](../reviews/inbox.md)*) | A launch value, no change to the pipeline. `check` reports an `overlay` reason `rule <name> declares threads: 0; Spectio sets it to 1 on SLURM` for each such rule in the `Snakefile` and `workflow/rules/**/*.smk`, and lists the names in `zero_thread_rules`. The head script passes `--set-threads <rule>=1` on a SLURM launch, before `--cores`, unless the user's own `extra_args` name the rule. Built: `check.py` `zero_thread_rules`, `runner/headscript.py` `engine_args`. A static reading of the literal `0`: no cluster run yet (the next corpus round). |
| 16 | launch-time config overrides: the SLURM memory floor and `process_overrides` `withName` blocks (inbox #231, G3-NF-RESOURCE-FLOOR) | `process.memory` raised to 1 GiB at least, `process { withName: '<selector>' { cpus memory time } }` in `.spectio/spectio.config`; `--default-resources` and `--set-resources` for Snakemake | **keep** (Thomas, 2026-12-20) | **Rule:** a value Spectio puts into the launch's own config (`-c`) or command line is a launch value, not a change to the pipeline, so it is zero-intrusion; the pipeline's files stay as they are. Built in [api §5.7](api-and-data-model.md#57-run-resources-and-an-extra-config-file-001), note of 2026-12-21. |

**Prototype check (2026-12-15).** On shallow clones of the 17 Nextflow pipelines green in round 7, at their pinned tags (demo 1.2.0, fetchngs 1.13.0, pairgenomealign 3.0.5, epitopeprediction 3.2.0, smrnaseq 2.4.1, hic 3.0.0, funcscan 4.0.0, chipseq 2.1.0, bacass 2.7.0, ampliseq 3.0.0, rnaseq 3.27.0, methylseq 4.2.0, differentialabundance 2.0.0, taxprofiler 2.0.1, viralrecon 3.0.0, scrnaseq 4.2.0, mhcquant 3.3.0), `check --software apptainer --engine-version 26.10.4` answers `ready` for all 17, as the table's "Overlay: none"; demo and fetchngs answer `ready` with `--software conda` too. nanoseq 3.1.0 answered `overlay`, as the table then said (`ready` with a launch value since 2026-12-16, item 12). sarek 3.10.0 answers `ready` with the BWA_INDEX note (item 11). With `--engine-version 25.10.4`, ampliseq and pairgenomealign answer `unsupported` (they need 26.04).

# T2 · The G5 ecosystem-flow demo: LabID → Spectio → depictio

!!! info "2026-12-17 · `autopilot/integration` · demo runs with every service real (Spectio in minikube, LabID, depictio)"

This is [next-wave T2](../playbooks/next-wave.md): the G5 ecosystem-flow demo, one script walking LabID → Spectio → depictio. `bash dev/demo/g5-flow.sh --mock` prints one `PASS` / `FAIL` / `SKIP` line per step, then `RESULT g5-flow pass|fail`; each stub was replaced by its real service in its own lot, and all three are now real — Spectio in minikube, LabID, depictio.

## What changed

- **The flow, mock first.** Eight steps: `services`, `register-data`, `token-scope` (a `runs:read`-only token refused on launch, 403), `launch` (`POST /api/v1/runs`), `poll`, `ro-crate`, `workflowrun`, `send-to-depictio` (#361). The Spectio routes follow [the API spec](../specs/api-and-data-model.md); without `--labid-local` and `--depictio-local` those two services are stubs.
- **A real LabID (`--labid-local`; `dev/demo/labid-local.sh`).** LabID-Server pinned at `d6e70537` in docker compose (postgres, rabbitmq, Django, one Celery worker; amd64 image, 4.3 GB, emulated on arm64). `register-data` and `workflowrun` call `POST /api/v2/data_management/datasetcollections/register/` (JWT from token-auth); the crate is sent with `workflowrun.is_imported_rocrate=true`. Real-LabID facts: `input_dir` under `<volume base_path>/Data/Other`; `docker cp` keeps the host uid, chown to 57439; datasets need `owner`, `owned_by`, `collection`, `studies`, `data_type` for a workflowrun.
- **A real depictio (`--depictio-local`; depictio unpatched, v1.25.0, ~30 s to boot).** The template `depictio/template/spectio/synthetic/1.0.0/` (four data collections, a `links:` block on `sample`, one dashboard) is bind-mounted where depictio looks for templates. Gotchas: its JSON holds raw newlines (`strict=False`); the dashboard URL is `/dashboard/<id>`.
- **A real Spectio in minikube (`dev/demo/g5-minikube.sh`, new).** `up.sh`, the synthetic pipeline copied into the pod, port-forward (18081), a session from `spectio login --print-link --json` + magic-link exchange, then two one-day PATs from `POST /api/v1/tokens` (runs:read+runs:launch; runs:read only). `token-scope` gets its 403 from the real API; `launch` sends the real `LaunchIn` body (`workflow.location/engine`, `profiles`, run name carries the LabID dataset) and expects 202. On exit: tokens revoked, `minikube stop` (`G5_MINIKUBE_KEEP=1` keeps it).
- **`up.sh` fixes.** `mkdir -p "$build"` before `.build/npm.sha` is written; the start guard requires the node container to run (minikube 1.35 `status` exits 0 for a gone container); `--wait=apiserver,system_pods` instead of `--wait=all`. The matching workarounds were removed from `g5-minikube.sh`; the new start path is not exercised by its exit check.
- **A product ro-crate route.** `GET /runs/{id}/ro-crate` in new `api/ro_crate.py`: a Workflow Run Crate, WRROC 0.5 process profile, one `CreateAction` (status, start/end, instrument = workflow, result = results dir). `tests/api/test_ro_crate.py` has 4 tests; the openapi snapshot was regenerated (test_openapi fails without it). The demo reads the route in both modes and the client-side `dev/demo/crate-from-run.py` was deleted.
- **The PAT contract in the specs (docs only, no code).** [Auth §3.2](../specs/authentication-and-access.md): reach rule (runs API only, else 403), bearer never falls back to the cookie, no Origin on a bearer write, `POST /tokens` bounds 1–365 days default 90, revocation (idempotent 204, 404 for others, disabled owner → 401), audit actions `token.created` / `token.revoked`. [API §5](../specs/api-and-data-model.md): the three `/tokens` routes; decision log entry dated 2026-12-17.
- **PAT hardening (milestone findings 1–5).** A test enumerates `app.routes` and pins the 16 GET paths a `runs:read` token reaches, showing `results/raw|text|stat/{path}`, `…/shares`, `runs:summary` and `…:launch-template` routes are token-readable. RO-Crate `@id`s are now relative (`result.@id` is the results dir relative to the run dir) and URL userinfo is stripped from the workflow `@id`. At most 50 live tokens per user (422 past it, checked inside the writer), and `token.write` audit rows carry the token id (method, path, status, ip) after each successful non-GET/HEAD request by token. `last_ip` is taken from the trusted-proxy hop only when the peer is a trusted proxy. Exit check: 44 passed (test_tokens, test_ro_crate, test_authz_matrix). Findings: the [milestone review](../reviews/milestone-g5-2026-12-17.md); left undone: expired-row purge and failed-bearer logging.

## Evidence

- `--mock --labid-local`, cold start: 8 steps PASS, `RESULT g5-flow pass`, stack stopped afterwards. `--mock --depictio-local`: 8 steps PASS, dashboard from template `spectio/synthetic/1.0.0`, 12 components, data ingested.
- Checked in the browser (2026-12-16): 12 samples, 4,440 reads, mean Q30 0.904, mean mapped rate 0.836, three Plotly figures, no console error; the `links:` block carries the filter across collections.
- `g5-minikube.sh` passing run (2026-12-17): token-scope 403, launch 202, poll succeeded after 5 polls, `RESULT g5-flow pass`, minikube stopped; tail recorded in `dev/demo/results/g5-minikube-2026-12-17.txt`.
- The full run `g5-minikube.sh --labid-local --depictio-local` (it passes `"$@"` through): nothing stubbed, 16 polls, real LabID, dashboard, `RESULT g5-flow pass`; result file `dev/demo/results/g5-minikube-2026-12-17-full.txt`, exit check reads it (0 `crate-from-run`). Route: 4 tests passed; also green: test_openapi, test_authz_matrix, test_tokens (36 passed), ruff clean; `mkdocs build --strict` passed for the spec sync.
- **Cast of the all-real run (`g5-demo-flow`).** A 12 s cast that replays the committed result file of the full run above (8 steps PASS); no cluster boots when it is generated (`python3 tools/media/cast.py tools/media/casts/g5-demo-flow.yaml`).

<div class="asciinema-cast" data-cast="assets/casts/g5-demo-flow.cast"></div>

- **Screenshot of the dashboard (`g5-depictio-dashboard`).** The templated dashboard of a real depictio 1.25.0 at 1440 x 1000, light theme only, taken after `G5_DEPICTIO_KEEP=1 bash dev/demo/g5-flow.sh --mock --depictio-local`. It comes from the `--mock --depictio-local` flow: depictio is real, LabID and Spectio are stubs, and the minikube run's own dashboard was torn down; the data are the same synthetic template. It shows 12 samples, 4,440 reads, Q30 0.904 and mapped rate 0.836.

    [![The templated depictio dashboard of the G5 flow: 12 samples, 4,440 reads, mean Q30 0.904, mean mapped rate 0.836, three Plotly figures](../assets/shots/g5-depictio-dashboard_light.webp)](../assets/shots/g5-depictio-dashboard_light.webp)
- Findings: the amd64-emulated django boots in ~14 min on this Mac, longer than the first attempt waited; a flaky rabbitmq `.erlang.cookie eacces` was cured by a clean `down -v` and retry. The real crate has no `object`: the run has no inputs field yet. Disk: 138 GB free before, 133 after (minikube image build, depictio data).

## Next

- G5 is reached: the all-real run and both captures are recorded above. The milestone review runs as lot G5-MILESTONE-REVIEW.
- A longer LabID `--wait-timeout` or a retry in `labid-local.sh` only if the boot failure recurs.
- Add the crate `object` once runs get an inputs field.
- The template is domain-neutral: it plots only what the synthetic pipeline publishes.

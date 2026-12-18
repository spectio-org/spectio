# G5 demo: LabID → Spectio → depictio

`bash dev/demo/g5-flow.sh --mock` runs the G5 flow with one function per step and prints one `PASS` / `FAIL` / `SKIP`
line per step, then `RESULT g5-flow pass|fail`:

1. `services`: the stubs of `stubs.py` start (one process, three free ports on 127.0.0.1).
2. `register-data`: a LabID dataset is registered.
3. `token-scope`: a token with `runs:read` only is refused on launch (403).
4. `launch`: `POST /api/v1/runs` with the end user's token, inputs pointing at the LabID dataset.
5. `poll`: `GET /api/v1/runs/{id}` until `succeeded`.
6. `ro-crate`: `GET /api/v1/runs/{id}/ro-crate` is a Workflow Run Crate (WRROC 0.5 process profile, a `CreateAction`).
7. `workflowrun`: the run and its crate are registered in LabID as a WorkflowRun.
8. `send-to-depictio`: depictio is asked for a dashboard from a template (#361); with `--depictio-local`, the real hand-off.

**`--labid-local`: a real LabID.** `bash dev/demo/g5-flow.sh --mock --labid-local` replaces the LabID stub with
LabID-Server (public, pinned at d6e70537) in docker compose (`labid/compose.yml`: postgres, rabbitmq, Django, one Celery
worker; amd64 image, 4.3 GB, emulated on arm64, a cold boot takes about 10 minutes). The flow boots the stack when
LabID does not answer and stops it when it booted it (`labid-local.sh up|down|token|put` does the same by hand).
`register-data` and `workflowrun` both call `POST /api/v2/data_management/datasetcollections/register/` (JWT from
`POST /api/v2/token-auth/`); the crate is copied onto the container's TMP volume under `/tmp/Data/Other/` and sent with
`workflowrun.is_imported_rocrate=true`; the run is read back from `GET /api/v2/workflows/workflowruns/`. The demo admin,
a workflow with one version and a study are created by `labid-local.sh up` through the Django shell (the server image has
no `git`, so the workflow points at a remote repository). Spectio and depictio stay stubs unless `--depictio-local`.

**Without `--labid-local` and `--depictio-local`, all three services are stubs.** The Spectio routes follow `docs/specs/api-and-data-model.md`; the
personal-token scopes follow `docs/research/interop-2026-12-15.md` §6. The LabID and depictio routes are placeholders
**[to be validated]**. Each stub is replaced by its real service in its own lot (G5-LABID-LOCAL, G5-SPECTIO-MINIKUBE,
G5-DEPICTIO-TEMPLATE).

**`g5-minikube.sh`: the real Spectio.** `bash dev/demo/g5-minikube.sh [--labid-local] [--depictio-local]` (its arguments go to `g5-flow.sh`, so all three services can be real) runs `dev/minikube/up.sh`, copies the synthetic
pipeline into the pod, port-forwards (`PF_PORT`, 18081), signs in the pod's local user with a single-use link and mints
two one-day personal access tokens with `POST /api/v1/tokens` (`runs:read` + `runs:launch`, and `runs:read` only). It
then runs `g5-flow.sh` with `SPECTIO_URL`, `SPECTIO_TOKEN` and `SPECTIO_READ_TOKEN`: `token-scope`, `launch` (the real
`LaunchIn` body, `202`, the LabID dataset named in the run name: the API has no inputs field) and `poll` hit the real
API; LabID and depictio stay stubs. `ro-crate` reads the product's own `GET /api/v1/runs/{id}/ro-crate`. On exit the tokens are revoked and minikube is stopped
(`G5_MINIKUBE_KEEP=1` leaves it running).

**`--depictio-local`: a real depictio and a dashboard template.** `bash dev/demo/g5-flow.sh --mock --depictio-local`
replaces the depictio stub with depictio v1.25.0 (public images `ghcr.io/depictio/depictio-{api,viewer,worker}`, mongo,
redis, seaweedfs; about 1.5 GB) in docker compose (`depictio/compose.yml`, single-user mode, no `.env`, about 30 s to boot).
The flow boots it when it does not answer and stops it when it booted it (`G5_DEPICTIO_KEEP=1` leaves it up to open the
dashboard; `depictio-local.sh up|down|logs` does the same by hand). depictio is not patched.

- **Data.** The run's output folder is mounted read-only at `/g5-results` in the API and worker containers. It holds the
  synthetic pipeline's results (`qc/`, `multiqc/general_stats.tsv`, `quant/counts_matrix.tsv`, `quant/comparisons/*.tsv`,
  `input/samplesheet.csv`). The mock Spectio runs no engine, so `depictio/synth-results.py` writes them with the
  pipeline's own `tests/pipelines/synthetic/bin/synth.py`. depictio reads local folders only in single-user mode, from
  `DEPICTIO_LOCAL_DATA_ROOTS` (depictio `api/v1/configs/settings_models.py`, `local_data_policy`;
  `projects_endpoints/local_dirs.py:126`, `require_local_caller`).
- **Template.** `depictio/template/spectio/synthetic/1.0.0/` (`template.yaml`: four data collections and a `links:` block
  on `sample`; `dashboards/overview.yaml`: a Sample filter, four cards, four figures, a comparisons table and the raw
  tables, in depictio's `DashboardDataLite` format, `version: 1`). It is bind-mounted at
  `/app/depictio/projects/spectio`, where depictio looks for templates (`cli/cli/utils/templates.py:109`
  `_projects_roots`, `:197` `_template_dir_within`, `:216` `locate_template`).
- **Hand-off (step 8).** `POST /depictio/api/v1/projects/from_run` (`depictio/api/v1/endpoints/projects_endpoints/routes.py:1054`
  `create_project_from_run`, registered with prefix `/projects` in `endpoints/routers.py:73-74`; body `FromRunRequest`
  and flow in `projects_endpoints/from_run.py`) with `{data_root, template_id, project_name}`. The ingestion runs on the
  Celery worker: the flow polls `GET /projects/refresh_manifest/{run_id}` (`routes.py:891`) until every collection is
  `ingested`, then reads `GET /dashboards/get/{dashboard_id}`. The dashboard opens at
  `http://127.0.0.1:15080/dashboard/<dashboard_id>`. depictio's answers hold raw newlines: parse with `strict=False`.
- **Checked in the browser** (2026-12-16): 12 samples, 4,440 reads, mean Q30 0.904 and mean mapped rate 0.836 in the cards,
  three Plotly figures and the comparisons table, no console error; picking sample S07 in the filter narrows the
  `counts_matrix` card too (mapped rate 0.873), so the `links:` block carries the filter across collections.
- **Open.** The hand-off sends no Spectio run metadata beyond the project description; the real Spectio outdir and the
  crate-driven variant belong to the next lots. The template is domain-neutral: it plots only what the synthetic pipeline
  publishes.

**Captures (lot G5-CAPTURES).** `docs/assets/casts/g5-demo-flow.cast` replays the recorded all-real run (`dev/demo/results/g5-minikube-2026-12-17-full.txt`; `tools/media/casts/g5-demo-flow.yaml`). `docs/assets/shots/g5-depictio-dashboard_light.webp` is the templated depictio dashboard, taken from a real depictio kept up with `G5_DEPICTIO_KEEP=1` (the stub LabID and Spectio of `--mock` feed it). Both are listed in `docs/assets/media.yaml`.

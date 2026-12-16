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
8. `send-to-depictio`: depictio is asked for a dashboard from a template (#361).

**`--labid-local`: a real LabID.** `bash dev/demo/g5-flow.sh --mock --labid-local` replaces the LabID stub with
LabID-Server (public, pinned at d6e70537) in docker compose (`labid/compose.yml`: postgres, rabbitmq, Django, one Celery
worker; amd64 image, 4.3 GB, emulated on arm64, a cold boot takes about 10 minutes). The flow boots the stack when
LabID does not answer and stops it when it booted it (`labid-local.sh up|down|token|put` does the same by hand).
`register-data` and `workflowrun` both call `POST /api/v2/data_management/datasetcollections/register/` (JWT from
`POST /api/v2/token-auth/`); the crate is copied onto the container's TMP volume under `/tmp/Data/Other/` and sent with
`workflowrun.is_imported_rocrate=true`; the run is read back from `GET /api/v2/workflows/workflowruns/`. The demo admin,
a workflow with one version and a study are created by `labid-local.sh up` through the Django shell (the server image has
no `git`, so the workflow points at a remote repository). Spectio and depictio stay stubs.

**Without `--labid-local`, all three services are stubs.** The Spectio routes follow `docs/specs/api-and-data-model.md`; the
personal-token scopes follow `docs/research/interop-2026-12-15.md` §6, which the product does not implement yet. The
LabID and depictio routes are placeholders **[to be validated]**. `SPECTIO_URL=… SPECTIO_TOKEN=… bash dev/demo/g5-flow.sh`
points the Spectio steps at a real server (minikube via port-forward) once the token slice exists. Each stub is
replaced by its real service in its own lot (G5-LABID-LOCAL, G5-SPECTIO-MINIKUBE, G5-DEPICTIO-TEMPLATE).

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

**First cut: all three services are stubs.** The Spectio routes follow `docs/specs/api-and-data-model.md`; the
personal-token scopes follow `docs/research/interop-2026-12-15.md` §6, which the product does not implement yet. The
LabID and depictio routes are placeholders **[to be validated]**. `SPECTIO_URL=… SPECTIO_TOKEN=… bash dev/demo/g5-flow.sh`
points the Spectio steps at a real server (minikube via port-forward) once the token slice exists. Each stub is
replaced by its real service in its own lot (G5-LABID-LOCAL, G5-SPECTIO-MINIKUBE, G5-DEPICTIO-TEMPLATE).

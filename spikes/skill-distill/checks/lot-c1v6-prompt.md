You work in the Spectio repository (Python, `packages/spectio-server` is the API server). Task, from the plan:

`POST /launch:config-preview` answers `layers[]`, and each layer carries `changed_since_last_run`. Today it is always `false` (see the row of that route in `docs/specs/api-and-data-model.md`). Make it real: a layer is flagged when it is a text layer and its hash differs from the hash the same layer had in the caller's most recent run of the same pipeline (its location) and engine. A layer that run did not have counts as changed. When the caller has no such run, nothing is flagged. Update the spec row's wording if it no longer holds.

Files to read (the plan's list; read these, and only the named parts, before your first edit):
- `packages/spectio-server/src/spectio_server/api/configpreview.py`: `def config_preview` (the route) and `def _layer_view` (where each layer gets its `sha` and `changed_since_last_run`).
- `packages/spectio-server/tests/api/test_configpreview.py`: the helpers `preview` and `fake_nextflow`, the constants `PREVIEW` and `RUNS`, and `test_preview_nextflow_layers_summary_and_effective`.
- `docs/specs/api-and-data-model.md`: the row of `POST /launch:config-preview` (grep `launch:config-preview`).

Helpers the change calls (read only the named part):
- `packages/spectio-server/src/spectio_server/api/runs_read.py`: `def read` (a read connection on the request).
- `packages/spectio-server/src/spectio_server/api/runs_write.py`: where `POST /runs` records the run's environment and its `config_layers` (grep `config_layers`).
- `packages/spectio/src/spectio/environments.py`: `class ConfigLayer` (a layer's `id`, `text` and `sha`).
- `packages/spectio-server/src/spectio_server/store/schema.py`: the tables `runs`, `workflow_versions` and `workflows` (a run's owner, engine, environment and creation time; a pipeline's `location`).
- `packages/spectio-server/tests/conftest.py`: the fixtures `settings` and `writer`; `packages/spectio-server/tests/api/conftest.py`: `authed_client` and `synthetic`.

Add a test that proves the behaviour, next to the route's existing tests. Run the test file you changed with `pytest -q -p no:cacheprovider <file>` (pytest is on PATH; there is no network). Keep the change small and in the style of the code around it. Do not commit.

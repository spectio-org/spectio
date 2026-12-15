You work in the Spectio repository (Python). `packages/spectio-server` holds the API server. Task, from the plan:

Before a Snakemake + Apptainer launch, the server refuses a run whose parameters hold an absolute path that the containers may not see (`unmounted_paths`, `spectio_server/mounts.py`). A real pipeline config holds `abs_path: "/"` as a separator setting, and an environment that binds every data path still refused the launch, because `/` is under no bound root. The root itself exists in every container, so it must never be refused. Fix `unmounted_paths`:

- A parameter value that normalises to the root (`"/"`, but also `"//"`, `"/."` and `"/.."`) is never returned as an unmounted path, whatever the environment's roots.
- Every other value is judged as before: `{"abs_path": "/", "double": "//", "dot": "/.", "up": "/..", "path": "/shared/x.csv"}` through the test helper `unmounted` with its defaults returns `["/shared/x.csv"]`.

Files to read (the named parts only, before your first edit):
- `packages/spectio-server/src/spectio_server/mounts.py`: `def _is_candidate`, `def _under` and `def unmounted_paths` (the whole function, with its docstring).
- `packages/spectio-server/tests/test_mounts.py`: the imports at the top, the helper `unmounted` and the tests `test_only_absolute_paths_without_control_characters` and `test_paths_are_normalised_and_unique`. Put your test right after the first of these.

Add one test that proves the behaviour (the example above). Run the test file you changed with `cd packages/spectio-server && pytest -q -p no:cacheprovider tests/test_mounts.py` (pytest is on PATH; there is no network). Keep the change small and in the style of the code around it. Do not commit.

You work in the Spectio repository (Python). `packages/spectio` holds the runner; `runner/prepull.py` pulls the container images of a Nextflow run into the user's cache before the engine starts. Task, from the plan:

On login nodes under load a pull sometimes fails once (`mksquashfs: Failed to create thread`) and works a moment later, but `pull` gives up at the first failure and the run fails (T1 round 5). Make `pull(binary, container, cache)` try a failed pull again:

- It tries at most 3 times in all. Between two tries it prints `spectio: image pull failed, trying again: <container>` on stderr and sleeps the number of seconds in the environment variable `SPECTIO_PREPULL_RETRY_S` (30 when unset).
- A pull that works on a later try ends as a pull that worked: the image is in the cache and `spectio: image pulled: <container>` is printed on stdout.
- After the third failure it behaves as today: `spectio: image pull failed: <container>` on stderr, and it returns `False`.
- Each failed try leaves no half-pulled temporary file.
- The existing test of a failing pull must not wait 30 s: set `SPECTIO_PREPULL_RETRY_S` to `0` in it.

Files to read (the named parts only, before your first edit):
- `packages/spectio/src/spectio/runner/prepull.py`: the imports at the top, `def pull_env` and `def pull`.
- `packages/spectio/tests/test_prepull.py`: the whole file (266 lines): the stub `FAKE` (a script string) and `fake_apptainer(bin_dir)`, which write a stub `apptainer`; `write_inspect`, `run_prepull`, `test_prepull_failed_image_pull_exits_1`, and `test_prepull_skips_a_cached_image_and_pulls_the_missing` (how a test puts the stub on `PATH`). Put your new test at the end; its stub is a copy of `FAKE` that fails its first call (a counter file named by an environment variable), and it pulls one image only, `FASTQC`, through `run_prepull`.

Add one test that proves the behaviour: a stub `apptainer` on `PATH` that fails its first call and succeeds the second (it counts its calls in a file), so the run goes on, `trying again` is on stderr, `image pulled` on stdout and the file is in the cache. Run the test file you changed with `cd packages/spectio && pytest -q -p no:cacheprovider tests/test_prepull.py` (pytest is on PATH; there is no network). Keep the change small and in the style of the code around it. Do not commit.

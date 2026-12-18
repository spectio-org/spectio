You work in the Spectio repository (Python). `packages/spectio` holds the runner: it writes the files a launch runs with. Task, from the plan (T1 round 2):

A Snakemake launch can run a pipeline's own test from a `workdir` (for example `.test`): the launch directory then mirrors that directory (its `config/` copied, its other entries linked as symbolic links, `results` left out). The pipeline star-arriba-fusion-calling keeps an input in `.test/resources/`, and the mirror skips every `resources` (a link to it would let a rule that downloads there write into the repository), so the rule cannot find its input. Make a workdir's `resources/` reach the launch without that risk:

- With a `workdir`, `write_launch_files(spec)` leaves in the launch directory a real directory `resources/` (not a link) holding, for each regular file at the top of the workdir's `resources/`, a symbolic link to that file. A subdirectory of the workdir's `resources/` is not linked. A name that `resources/` of the launch directory already holds is kept as it is.
- Without a `workdir`, nothing changes: `resources` is still not linked from the pipeline's root.

Files to read (the named parts only, before your first edit):
- `packages/spectio/src/spectio/runner/headscript.py`: `ROOT_LINK_SKIPPED` with the comment above it, `def _mirrored` and `def _link_pipeline_root` (how the launch directory mirrors the pipeline's directory), and `MAX_ROOT_LINKS`.
- `packages/spectio/tests/test_headscript.py`: `def snakemake_spec`, `def _pipeline_with_test` and `test_snakemake_workdir_is_mirrored` (how a test builds a pipeline with a `.test` workdir and reads the launch directory). Put your test right after it.

Add one test that proves the behaviour: a file of the workdir's `resources/` is linked in a real `resources/` of the launch directory and reads as the file; a subdirectory is not linked; a file the launch directory's `resources/` already held is kept. Run the test file you changed with `cd packages/spectio && pytest -q -p no:cacheprovider tests/test_headscript.py` (pytest is on PATH; there is no network). Keep the change small and in the style of the code around it. Do not commit.

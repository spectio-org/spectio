You work in the Spectio repository (Python). `packages/spectio` holds the runner: it writes the files a launch runs with. Task, from the plan:

On SLURM, nf-core/hic failed (T1 round 6) because the job's `TMPDIR` (`/scratch/jobs/<id>`) is not inside the Apptainer container. The environment's `apptainer_args` (for example `-B /scratch`) reaches Snakemake launches, but a Nextflow launch drops it. Make the generated Nextflow config carry it:

- `nextflow_config(spec)` adds the line `apptainer.runOptions = '<apptainer_args>'` (the value quoted as the config's other string values are) when `spec.apptainer_args` is not empty and `"apptainer"` is in `spec.software`, for a SLURM launch and a local one alike. With no Apptainer in `software`, or empty arguments, no such line.
- Arguments that the Snakemake side already refuses (the `APPTAINER_WORDS` rule) raise `ValueError` with the message `the Apptainer arguments hold a character a shell would read`, so a shell never reads them.
- Spec: one clause in `docs/specs/api-and-data-model.md`, in the bullet "`software` and `apptainer_args` on an environment" (around line 533): after "A Nextflow environment keeps the fields; its profiles own its software", add that where `apptainer` is in `software` the generated `spectio.config` sets `apptainer.runOptions` to `apptainer_args`.

Files to read (the named parts only, before your first edit):
- `packages/spectio/src/spectio/runner/headscript.py`: `def _groovy` and `def nextflow_config` (the whole function), and lines 470–480 (how the Snakemake side checks `apptainer_args` with `APPTAINER_WORDS`).
- `packages/spectio/src/spectio/runner/types.py`: the fields `software` and `apptainer_args` of `LaunchSpec`.
- `packages/spectio/tests/test_headscript.py`: the imports at the top, `def make_spec`, and `test_nextflow_config_carries_constraint_and_gres` (how a test builds a SLURM spec and reads `nextflow_config`). Put your test right after it.
- `docs/specs/api-and-data-model.md`: the bullet to change.

Add one test that proves the behaviour: the line is there for Apptainer with arguments; absent with no arguments; absent when `software` is conda only; a `ValueError` for an argument such as `-B $(id)`. Run the test file you changed with `cd packages/spectio && pytest -q -p no:cacheprovider tests/test_headscript.py` (pytest is on PATH; there is no network). Keep the change small and in the style of the code around it. Do not commit.

You work in the Spectio repository (Python). `packages/spectio` holds the runner: it writes the files a launch runs with. Task, from the plan (T1 round 8):

A Nextflow run started as a module run (`nextflow module run`) names no profile, so nothing enabled Apptainer: its FASTQC task died with exit 127, `fastqc: command not found`. A Snakemake launch gets its software from Spectio's own settings; make the generated Nextflow config do the same when no profile is given:

- `nextflow_config(spec)` adds the line `apptainer.enabled = true` when `spec.profiles` is empty and `"apptainer"` is in `spec.software`; otherwise, with empty `spec.profiles` and `"conda"` in `spec.software`, the line `conda.enabled = true`. (Apptainer wins when both are in `software`.) A SLURM launch and a local one alike.
- When `spec.profiles` is not empty, the profiles own the software: the config gets neither line.
- Nothing else in the generated config changes.

Files to read (the named parts only, before your first edit):
- `packages/spectio/src/spectio/runner/headscript.py`: `def nextflow_config` (the whole function).
- `packages/spectio/src/spectio/runner/types.py`: the fields `software` and `profiles` of `LaunchSpec`.
- `packages/spectio/tests/test_headscript.py`: the imports at the top, `def make_spec`, `test_nextflow_config_carries_constraint_and_gres` and `test_nextflow_config_carries_the_environments_apptainer_args` (how a test builds a SLURM spec with `software` and reads `nextflow_config`). Put your test right after the second one.

Add one test that proves the behaviour: the line for Apptainer without profiles; the line for conda without profiles; no line when profiles are given. Run the test file you changed with `cd packages/spectio && pytest -q -p no:cacheprovider tests/test_headscript.py` (pytest is on PATH; there is no network). Keep the change small and in the style of the code around it. Do not commit.

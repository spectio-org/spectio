# Imports inside `run:` blocks and handlers in `spectio check` (2026-12-17)

Result of lot G4-SMK-RUN-IMPORTS, which follows the [import test](g4-smk-import-test-2026-12-17.md). **Status: built and measured.** The rule is in [cli §7.2](../specs/cli-and-shared-libraries.md).

## 1. What changed

- `spectio.check._top_level_imports` also reads the indented imports of a rule's `run:` body and of the `onstart:` / `onsuccess:` / `onerror:` handlers (text patterns on masked lines, no Python parse). Snakemake runs these bodies in its own process, where a rule's `conda:` does not apply. An indented import elsewhere (a function, a branch) is still not read.
- The **[to be validated]** on `pandas` and `numpy` is replaced by a citation: both are pinned in `dev/snakemake.lock.txt` (lines 727 and 809) and `dev/snakemake.lock.arm64.txt` (same lines), as requirements of `snakemake-executor-plugin-slurm` 2.8.0 (`# via` comments at lines 794–796 and 868). `dev/minikube/up.sh:88` copies the locks into the image. A test fails if a name of `ENGINE_ENV_MODULES` is not pinned in both locks.
- Still **[to be validated]**, for SLURM only: Spectio does not build the Snakemake environment of a real site, so whether it carries both modules there is not known.

## 2. Measured

Same 311 pipelines as the [import test](g4-smk-import-test-2026-12-17.md) (clones in `/tmp/spectio-check-report-cache`, no new clone), report regenerated in [check-report](../progress/check-report.md).

| | Ready with no overlay |
|---|---|
| before | 230 of 311 (74.0 %) |
| after | 222 of 311 (71.4 %) |

Of the 196 Snakemake pipelines read, 77 have a `run:` block or a handler (186 in all). Counting only the modules found in those bodies (a module also imported at column 0 is not counted again, and `pandas` and `numpy` are left out):

run: blocks that import a third-party module outside the engine environment: 11 of 77

The 11: `niekwit/*` ×7 (`ngs_tracker`), `boulardlab/3t-seq` (`rich`), `Ovewh/ACP-haugvaldstad-et-al-2025` and `Ovewh/Climaso` (`xarray`, `pyclim_noresm`, `ecgtools`), `nismod/open-gira` (11 modules). Eight were `ready` and flip to `overlay` (the `niekwit` seven and `3t-seq`); the other three were already `overlay`. The class "a Python module for the engine" grows from 8 to 18 pipelines. The count was made with a throwaway script over the cache: it compares `_top_level_imports` with and without the `run:` / handler reading, and counts the blocks with the same pattern over the `Snakefile` and `workflow/rules/**/*.smk` (an included file outside that folder is not counted in the 77).

## 3. Limits

- Text patterns, not a Python parse: an import written on the `run:` line itself, or in a `run:` body that the masking cannot read, is missed.
- A name that a conda environment of the rule installs and a `run:` block imports (`ngs_tracker`, for the `niekwit` workflows) is an overlay here: the block runs in Snakemake's process, whatever `conda:` says. Whether `run:` also happens in a `--software apptainer` job on the cluster is not checked **[to be validated]**.
- `script:` files are still not read.

# The Snakemake top-level import test in `spectio check` (2026-12-17)

Result of lot G4-SMK-IMPORT-TEST, which follows the [audit](g4-smk-toplevel-imports-2026-12-17.md) and [inbox #210](../reviews/inbox.md) (option (a), assumed). **Status: built and measured.** The rule is in [cli §7.2](../specs/cli-and-shared-libraries.md).

## 1. What changed

`spectio.check.check_snakemake` reads the column-0 imports of the Snakefile, `workflow/rules/**/*.smk` and the files they `include:` by a literal path (`_top_level_imports`). It drops the standard library, Snakemake 9.27.1's direct requirements, relative imports and the pipeline's own `.py` names, as the audit did. The result is `capabilities.engine_modules`.

- `pandas` and `numpy` are supplied by the engine environment: a note, no overlay.
- Any other module is an overlay item "a Python module for the engine", with the names in `detail`, for every `--software`.

## 2. Measured

The check report was regenerated over the same 311 pipelines (110 nf-core, 193 Snakemake catalog workflows, merged with the corpus; clones only into `/tmp/spectio-check-report-cache`).

| | Ready with no overlay |
|---|---|
| before | 234 of 311 (75.2 %) |
| after | 230 of 311 (74.0 %) |

The new overlay class lists 8 pipelines. 4 were `ready` and flip, as the audit found (TriosCompass_v2, neorasp, pure-faf, SPIMprep): 234 − 4 = 230, the audit's prediction. The other 4 (Single_Copy_Gene_Selector, pastForward, grenepipe, open-gira) were already `overlay` for another cause and now carry this reason too (checked against the report at `HEAD`).

## 3. Limits

- Text patterns on masked lines, not a Python parse: a `try:` or `if` guarded import is indented and not read; an import in a `script:` file or a `run:` block is not read.
- That the engine environment carries `pandas` and `numpy` is a decision this lot assumes **[to be validated]**: no spec of the environment lists them yet.

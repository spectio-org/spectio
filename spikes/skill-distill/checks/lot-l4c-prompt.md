This directory is a local clone of the Nextflow pipeline nf-core/methylseq at tag 4.2.0. `.fixture/runs.json` holds what `collect_runs.py --json` printed for the 34 runs of one test round: one object per run, for many pipelines, in the order the server created them (keys: engine, pipeline, source, revision, software, executor, result, run_id, seconds, tasks, task_counts, failure, class, resumed_from). Without running the pipeline, without Nextflow and without the network, fill this pipeline's row of a compatibility table.

Write `compat_row.json` at the root of this directory, with exactly these keys:

- `pipeline`: `nf-core/methylseq`; `pin`: `4.2.0`; `engine`: `nextflow`.
- `min_engine`: the Nextflow version in `manifest.nextflowVersion` of `nextflow.config`, digits and dots only (without the `!>=`).
- `processes_or_rules`: the number of distinct process names: the names that follow `process ` at the start of a line in the `.nf` files under `modules/` and `subworkflows/`.
- `software`: the sorted list of the distinct `software` values of this pipeline's runs.
- `overlay`: the string `none`. Only if the word `overlay` appears in the `failure` text of one of this pipeline's runs, write that need in a few words instead.
- `result`: `green` if at least one of this pipeline's runs has `result` equal to `succeeded`, else `failed`.
- `runs`: the `run_id` of each of this pipeline's runs, in the order of the file.
- `failed_classes`: the `class` of each failed run of this pipeline (`result` equal to `failed`), in the same order.
- `zero_intrusion`: the string `none`. Only if the words `pipeline itself` appear in the `failure` text of one of this pipeline's runs, write that change in a few words instead.
- `sources`: a map from each key above to the file(s) it was read from (the fixture, or a path in this clone).

Rows of other pipelines, or of the same pipeline at another pin, are not part of this row. Comment lines (starting with `#`) never count. Check that `compat_row.json` is valid JSON before you finish. Then print the row as one Markdown table line: pipeline pin | engine | software | overlay | result | failed classes | zero-intrusion. Do not commit. Do not change any other file.

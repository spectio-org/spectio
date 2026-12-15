This directory is a local clone of a Snakemake workflow. Without running the workflow, without Snakemake and without the network, analyse it and fill one row of a capability matrix.

Write `capabilities.json` at the root of this directory, with exactly these keys:

- `entry`: the main Snakefile path, relative to the root (e.g. "workflow/Snakefile").
- `version`: the content of a `VERSION` file at the root if there is one; otherwise the version number (digits and dots) in the first `## ` heading of `CHANGELOG.md`; otherwise null.
- `min_snakemake_version`: the string passed to `min_version(...)` in the Snakefile or a rule file, or null.
- `configfile`: the path the `configfile:` directive of the Snakefile loads (resolve a variable if it holds a literal string).
- `config`: `{"top_level_keys": <number of top-level keys in that config file>, "schemas": [sorted paths of the files in workflow/schemas/, relative to the root], "validated": <true if any Snakefile or .smk file calls validate(...)>}`.
- `rules`: `{"smk_files": <number of .smk files under workflow/rules, recursively>, "rule": <number of `rule <name>:` definitions in the Snakefile and all those .smk files, including ones inside if blocks; `use rule` statements do not count>, "checkpoint": <number of `checkpoint <name>:` definitions>}`.
- `software`: `{"conda_envs": <number of .yaml/.yml files under workflow/envs, recursively>, "conda_directives": <number of `conda:` directive lines in the Snakefile and .smk files>, "wrappers": <number of `wrapper:` directive lines>, "global_container": "container" or "containerized" if the Snakefile has that directive at top level (column 0), else null, "rule_containers": <number of indented `container:` directive lines>}`.
- `profiles`: sorted list of the directories (relative to the root) that hold a Snakemake profile file (`config.yaml` or `config.v<N>+.yaml`) anywhere under a directory named `profiles` or `snakemake_profiles`.
- `test_configs`: sorted list of the `config.yaml` files (relative paths) under `.test/` or `.tests/`; may be empty.
- `catalog`: the `usage.software-stack-deployment` mapping of `.snakemake-workflow-catalog.yml`, or null.
- `overlay_needed`: list of short strings naming what Spectio would need to supply in an overlay to run it on a new site (may be empty), each with a reason.
- `sources`: a map from each key above to the file(s) it was read from.

Then print the row as one Markdown table line: entry | version | min snakemake | rules | smk files | conda envs | wrappers | profiles count | test configs count | overlay count.

Comment lines (starting with `#`) never count. Check that `capabilities.json` is valid JSON before you finish. Do not commit. Do not change any other file.

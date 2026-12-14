This directory is a local clone of an nf-core Nextflow pipeline. Without running the pipeline, without Nextflow and without the network, analyse it and fill one row of a capability matrix.

Write `capabilities.json` at the root of this directory, with exactly these keys:

- `pipeline`: the manifest name (e.g. "nf-core/xyz"); `version`: the manifest version; `nextflow_version`: the manifest's nextflowVersion string; `entry`: the main script file name.
- `schema`: `{"file": ..., "groups": <number of parameter groups>, "parameters": <number of parameters across all groups>, "required": [sorted names of required parameters]}` from the parameter schema.
- `profiles`: sorted list of every profile name defined in the `profiles { }` block of `nextflow.config` (not the ones only included from other files).
- `containers`: `{"docker": bool, "singularity": bool, "conda": bool, "wave": bool}` (true when a profile of that name exists), plus `"processes_with_container": <number of modules/**/main.nf files that contain a container directive>` and `"processes_with_conda": <same for a conda directive>`.
- `modules`: `{"nf_core": n, "local": n, "subworkflows_nf_core": n, "subworkflows_local": n}`: each is the number of `main.nf` files under modules/nf-core, modules/local, subworkflows/nf-core and subworkflows/local.
- `test_profiles`: sorted list of profile names that start with "test".
- `overlay_needed`: list of short strings naming what Spectio would need to supply in an overlay to run it on a new site (may be empty), each with a reason.
- `sources`: a map from each key above to the file(s) it was read from.

Then print the row as one Markdown table line: pipeline | version | groups | parameters | profiles count | nf_core modules | local modules | subworkflows (nf-core + local) | overlay count.

Check that `capabilities.json` is valid JSON before you finish. Do not commit. Do not change any other file.

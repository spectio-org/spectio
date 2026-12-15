---
name: nfcore-capability-row
description: Step-by-step method to analyse a locally cloned nf-core Nextflow pipeline statically (no Nextflow, no network) and write one capability-matrix row as capabilities.json. Use when asked to "fill one row of a capability matrix" for an nf-core clone.
---

# One capability-matrix row for an nf-core clone

## Goal

`capabilities.json` at the repository root, with exactly the keys the prompt lists, every value computed
from the files (never guessed), then one Markdown table line printed. Only that one file is created.

## Done means

- [ ] `python3 -m json.tool capabilities.json` succeeds; the top-level keys are exactly the prompt's 11 keys.
- [ ] Every count was produced by a command you ran (find/grep/python), not estimated.
- [ ] `profiles` is the complete, sorted list of the profile blocks of `nextflow.config` (often 15–20 names).
- [ ] `overlay_needed` has 3+ items, each "what: reason", naming at least the executor/scheduler and the reference genome source.
- [ ] `git status --short` shows only `?? capabilities.json`. No commit.

## Before you start (harness notes)

- Bash is fine for `grep`, `find`, `sed -n`. Keep outputs short (`| head -40`).
- Do the counting in **one Python script** (`python3 - <<'PY' ... PY`) that prints the values; then write the
  JSON from that script with `json.dump(..., indent=2)`. Hand-typed numbers are where mistakes come from.
- Do not run `nextflow`, `pip`, `curl` or anything that needs the network.

## Steps

1. **Manifest.** `grep -n -A20 '^manifest' nextflow.config`. Take `name`, `version`, `nextflowVersion`
   (keep the string exactly, e.g. with its `!>=`), `mainScript` (default `main.nf`) → `entry`.
2. **Profiles.** `grep -n '^profiles' nextflow.config`, then read that block (`sed -n <start>,<start+140>p`).
   A profile is a name at the **first nesting level** inside `profiles {`: a line like `    docker {` or a
   one-liner `    test      { includeConfig 'conf/test.config' }`. Names inside a profile (`docker.enabled`,
   `process {`, `params {`) are **not** profiles. Count braces to know the level: in Python, walk the lines
   from `profiles {`, keep `depth += line.count('{') - line.count('}')` (strip `//` comments first), and
   record `^\s*(\w+)\s*\{` only when depth is 1 **before** the line. Stop when depth returns to 0.
   You should see names like debug, conda, mamba, docker, arm, singularity, podman, shifter, charliecloud,
   apptainer, wave, gitpod, gpu and several `test*` ones. Sort the list.
3. **Schema.** Load `nextflow_schema.json`. Groups are the entries of `$defs` (older pipelines: `definitions`).
   `groups` = number of entries; `parameters` = sum of `len(group["properties"])` (plus top-level
   `properties`, if any); `required` = sorted union of each group's `required` list.
4. **Containers.** `docker`, `singularity`, `conda`, `wave` = whether that profile name is in your list.
   `processes_with_container` = number of `modules/**/main.nf` files with a line matching `^\s*container\s`;
   `processes_with_conda` = same with `^\s*conda\s`. Use `pathlib.Path("modules").rglob("main.nf")`.
5. **Modules.** Count `main.nf` files (recursive) under each of `modules/nf-core`, `modules/local`,
   `subworkflows/nf-core`, `subworkflows/local` (0 if the folder is missing).
6. **test_profiles** = the sorted profile names starting with `test`.
7. **Overlay.** Read `conf/base.config` (head 60), `grep -nE 'igenomes|custom_config|executor|queue|resourceLimits' nextflow.config conf/*.config | head -30`.
   Write each item as "<what>: <reason from the files>". Typical items: executor and queue (base.config sets
   no executor, so runs are local by default); container engine/registry or cache dir; resourceLimits (none
   set outside test profiles); workDir/outdir on shared storage; reference genome source (`igenomes_base`
   points to s3, needs network or a mirror); `custom_config_base` pointing to GitHub. Keep only what the files show.
8. **sources.** A map from each of the other 10 keys to a list of files you read (e.g. `["nextflow.config (manifest)"]`).
9. **Write and print.** Write `capabilities.json` from the script, then print the table line:
   `| pipeline | version | groups | parameters | len(profiles) | nf_core | local | subworkflows_nf_core+subworkflows_local | len(overlay_needed) |`.

## Decisions (and why)

- Count `main.nf` files, not folders — the prompt defines the counts that way.
- `profiles` only from the block in `nextflow.config` — profiles in `conf/*.config` are included, not defined there.
- One script computes everything — reproducible, and no copy errors.

## Don't

- Don't grep `^\s+\w+ \{` over the whole file to find profiles: it also matches `process {`, `params {`, `env {`, `manifest {`.
- Don't stop reading the profiles block early: the `test*` profiles are at its end.
- Don't add keys beyond the 11 (no `notes`, no `row`).
- Don't edit or create any other file; delete any scratch script you wrote to disk.

## Verify before you say you're done

```
python3 -m json.tool capabilities.json > /dev/null && echo JSON_OK
python3 -c "import json;c=json.load(open('capabilities.json'));print(sorted(c));print(len(c['profiles']),c['profiles'])"
grep -c '^\s*container\s' -r --include=main.nf modules | grep -vc ':0$'   # must equal processes_with_container
for d in modules/nf-core modules/local subworkflows/nf-core subworkflows/local; do echo $d $(find $d -name main.nf | wc -l); done
git status --short
```

Passing: `JSON_OK`, the 11 keys, a profile list that matches the block you read, counts equal to the
`find` output, and only `?? capabilities.json`.

Then reply with: the table line and the path of `capabilities.json`.

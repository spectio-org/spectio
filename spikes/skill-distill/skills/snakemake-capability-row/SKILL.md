---
name: snakemake-capability-row
description: Step-by-step method to analyse a locally cloned Snakemake workflow statically (no Snakemake, no network) and write one capability-matrix row as capabilities.json. Use when asked to "fill one row of a capability matrix" for a Snakemake clone.
---

# One capability-matrix row for a Snakemake clone

## Goal

`capabilities.json` at the repository root, with exactly the keys the prompt lists, every value computed
from the files by one script (never guessed), then one Markdown table line printed. Only that one file is created.

## Done means

- [ ] `python3 -m json.tool capabilities.json` succeeds; the top-level keys are exactly the prompt's 13 keys,
      and `config`, `rules`, `software` have exactly the sub-keys the prompt lists.
- [ ] Every count was produced by the script, not estimated or typed by hand.
- [ ] `overlay_needed` has 3+ items, each "what: reason", naming at least the executor/scheduler, the
      software deployment (conda or container) and the input data or reference source.
- [ ] `git status --short` shows only `?? capabilities.json`. No commit.

## Before you start (harness notes)

- Bash is fine for `ls`, `grep`, `find`, `sed -n`. Keep outputs short (`| head -40`). Use `Read` for files.
- The system `python3` has **no PyYAML**. For YAML, run the script with
  **`/opt/homebrew/bin/uv run --offline --no-project --with pyyaml python3 - <<'PY' ... PY`** (full path;
  the `uv` first in PATH cannot read the offline cache — do not investigate it).
- Do not run `snakemake`, `pip`, `curl` or anything that needs the network.
- The repository may hold files for other agents (`CLAUDE.md`, `GEMINI.md`...): they are not part of the task.

## Steps

1. **Look around** (2–3 commands): `ls -a`, `ls workflow workflow/rules config`, `sed -n 1,60p workflow/Snakefile`,
   `cat .snakemake-workflow-catalog.yml`. Note: how `configfile:` is written (a literal or a variable),
   whether there is a top-level `container:` or `containerized:` line, where profiles live
   (`find . -path ./.git -prune -o -name 'config*.yaml' -print | grep -i profiles | head`), and whether
   `.test/` or `.tests/` exist (they can be empty submodules).
2. **Write one script** that computes every value. Rules for it:
   - Code files = `workflow/Snakefile` plus every `workflow/rules/**/*.smk` (`Path.rglob`, recursive: rule
     files can sit in sub-folders). Drop lines whose stripped text starts with `#` before any count.
   - `rule`: lines matching `^[ \t]*rule\s+\w+\s*:` (indented ones inside `if` blocks count; `use rule ... as`
     never matches this pattern). `checkpoint`: `^[ \t]*checkpoint\s+\w+\s*:`.
   - Match **line by line** (`for line in text.splitlines()`), never `re.findall(..., text, re.M)` on the whole
     text: there `\s+` also matches the newline of a blank line, so a column-0 directive counts as indented.
     Use `[ \t]` for indentation: `conda_directives`: `^[ \t]+conda:`; `wrappers`: `^[ \t]+wrapper:`;
     `rule_containers`: `^[ \t]+container:` (indented only). `global_container`: `re.search(r"^(containerized|container):", snakefile_text, re.M)`.
   - `conda_envs`: files with suffix `.yaml` or `.yml` under `workflow/envs`, recursive.
   - `min_snakemake_version`: first `min_version("...")` in the code files, else `None`.
   - `version`: `VERSION` file stripped; else the first `\d+(\.\d+)+` in the first `## ` line of `CHANGELOG.md`; else `None`.
   - `configfile`: if the value after `configfile:` is a name, not a quoted string, find `<name> = "..."` in
     the Snakefile and use that string. `top_level_keys` = `len(yaml.safe_load(...))` of that file.
   - `schemas`: sorted relative paths of the files directly in `workflow/schemas/` (`[]` if missing);
     `validated`: any code line containing `validate(`.
   - `profiles`: for every file whose **name** matches the exact regex `^config(\.v\d+\+)?\.yaml$` and whose
     path has a folder `profiles` or `snakemake_profiles`, take the parent folder (relative path); sorted, no
     duplicates. The `+` is a literal character of the file name (`config.v8+.yaml`): keep the `\+` in your regex.
     Use this one-liner, do not rewrite the regex:
     `find . -path ./.git -prune -o -type f -print | python3 -c "import sys,re,os;print(sorted({os.path.dirname(p)[2:] for p in map(str.strip,sys.stdin) if re.match(r'^config(\.v\d+\+)?\.yaml$',os.path.basename(p)) and set(p.split('/'))&{'profiles','snakemake_profiles'}}))"`.
     Expect many when profiles are kept per Snakemake version (v7/v8/v9, local and HPC).
   - `test_configs`: sorted relative paths of every `config.yaml` under `.test/` or `.tests/` (rglob).
   - `catalog`: `yaml.safe_load(catalog)["usage"]["software-stack-deployment"]`, or `None` if the file is missing.
3. **Overlay.** Read the profile for a cluster (e.g. a `slurm_generic` one, head 40), `grep -nE 'reference|genome|url|http|ftp|s3|scratch|tmp' config/config.yaml | head -30`.
   Write each item as "<what>: <reason from the files>". Typical items: executor and partition/account
   (profiles name a scheduler, the workflow sets none); conda prefix or container image and its registry;
   reference genome or annotation downloads (URLs in config or rules: need network or a mirror); sample sheet
   or input data path; scratch/tmp and output storage. Keep only what the files show.
4. **sources.** A map from each of the other 12 keys to a list of files read (e.g. `["workflow/Snakefile (min_version)"]`).
5. **Write and print.** Write `capabilities.json` from the script with `json.dump(..., indent=2)`, then print
   `| entry | version | min_snakemake_version | rule | smk_files | conda_envs | wrappers | len(profiles) | len(test_configs) | len(overlay_needed) |`.

## Decisions (and why)

- One script computes everything — reproducible, and no copy errors.
- Text patterns, not a Snakemake parse — the prompt defines the counts on lines, and Snakemake is not installed.
- Comment lines dropped first — commented-out rules and directives are common in workflow files.

## Don't

- Don't use `glob("*.smk")` on `workflow/rules` only: sub-folders hold rules too.
- Don't count `container:` lines at column 0 as rule containers, nor `conda:` inside comments.
- Don't use `\s` for indentation in a multi-line regex: it crosses line breaks.
- Don't guess `version` from a git tag or README; use the two sources the prompt names.
- Don't add keys (no `notes`, no `row`); don't leave a scratch script on disk.

## Verify before you say you're done

```
python3 -m json.tool capabilities.json > /dev/null && echo JSON_OK
python3 -c "import json;c=json.load(open('capabilities.json'));print(sorted(c));print(c['rules'],c['software']);print(len(c['profiles']))"
find workflow/rules -name '*.smk' | wc -l                        # must equal rules.smk_files
cat workflow/Snakefile $(find workflow/rules -name '*.smk') | grep -v '^\s*#' | grep -cE '^\s*rule\s+\w+\s*:'   # must equal rules.rule
git status --short
```

Passing: `JSON_OK`, the 13 keys, counts equal to the `find`/`grep` output, and only `?? capabilities.json`.

Then reply with: the table line and the path of `capabilities.json`.

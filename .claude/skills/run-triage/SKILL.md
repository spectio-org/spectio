---
name: run-triage
description: Step-by-step method to triage one failed Spectio run from its copied logs (head.out, engine logs, failed task files, sacct) - class Spectio / pipeline / site, the cause, one verbatim log line and a t1-issues entry - in a fixed read plan of 2 or 3 calls. Use when asked to "triage the failed run in logs/".
# Student skill for Refract (T16): copied into the student's workspace by refract-dispatch, kept off Claude's own list.
disable-model-invocation: true
---

# Triage one failed run from its logs

## Goal

`logs/` holds one failed run's logs. Write `triage.md` (the form is in the prompt): the class, the cause naming the
failing rule, process or image, one log line copied verbatim, and an issue entry. Nothing else changes; do not commit.

## Plan: at most 4 tool calls

Each call is one Bash command that prints many things at once. Do not read files one by one. The survey **includes the
file list**, so a separate `find` or `ls` first is a wasted turn. Stay at the workspace root (the survey runs in a
subshell). There is **no network**: do not run `curl` or `wget` to test a URL from the logs; the logs are the evidence.

**Call 1, the survey.** Your first call after reading this skill. Run exactly this (it is one command):

```bash
(cd logs; echo "== files"; find . -type f ! -name ".command.run" ! -name ".command.begin" | head -60; echo "== run"; cat .spectio/run.json; echo; echo "== head.out tail"; tail -40 launch/.spectio/head.out; \
echo "== head.err"; tail -20 launch/.spectio/head.err 2>/dev/null; \
echo "== error lines (file:line)"; grep -rnaE "Error|ERROR|FATAL|Exception|exit status|failed|Failed|Traceback|not found|denied|Killed|NODE_FAIL|OUT_OF_MEMORY|CANCELLED|spectio:" \
  launch/.spectio/head.out launch/.spectio/head.err launch/.snakemake/log 2>/dev/null | grep -v "Retrying" | cut -c1-260 | head -60; \
echo "== failed tasks"; for e in $(find work -name .exitcode 2>/dev/null); do d=$(dirname $e); echo "-- $d exit $(cat $e)"; \
  tail -25 $d/.command.err 2>/dev/null | cut -c1-260; done; \
echo "== sacct not COMPLETED"; grep -v COMPLETED sacct.txt | head -20)
```

**Call 2, the cause (only if call 1 does not show it).** One command with the 2–4 reads you need, for example
`grep -rnaF "<message>" logs | head; sed -n '<a>,<b>p' <file>; grep -n "<rule>" launch/.snakemake/log/*.log | head`.
Read the lines around the first real error, not the last "Exiting because a job execution failed" summary.

**Call 3, write and check, chained.** Write `triage.md` at the workspace root with a heredoc, then confirm the evidence
line is in the logs, in the same command:

```bash
cd "$(git rev-parse --show-toplevel)" && cat > triage.md <<'EOF'
...
EOF
grep -rnaF -- "<the evidence text>" logs | head -2
```

Take the line number for `(file:line)` from a `grep -n` you already ran. If the chained grep prints nothing, fix the
evidence line (copy it again) and stop.

## Class: who owns what failed

Decide by the **thing that failed**, not by where the message appeared.

- **pipeline**: a task or rule of the pipeline fails on its own: its script, tool, container or conda environment,
  its parameters, its resource directives (`threads: 0`, `memory` from a tiny file), a download URL the pipeline
  hard-codes, its test data. Clue: a `work/.../.command.err` or a rule's error with a tool's message.
- **site**: the cluster or its setup: a host the nodes cannot reach (`CondaHTTPError … repo.anaconda.com`, `Network is
  unreachable`), a node failure (`NODE_FAIL`), a loaded login node (`pthread_create failed`, `Failed to create thread`
  from `mksquashfs` while building an image), a system library missing on the nodes, a site channel or image mirror.
- **Spectio**: what Spectio did to launch: a flag its head script (`head.sh`) passes or omits to the engine (e.g. no
  `--cores` for Snakemake on SLURM), its image pre-pull (lines starting `spectio:`; a pull that failed the run), its
  environment variables or config overlay. Clue: the failing step is in `head.sh` or a `spectio:` line, before or around
  the engine, not in a pipeline task.

**Image pre-pull failures** (`spectio:` lines, then an Apptainer `FATAL`) need one more read, in call 2: does a process
that this run executes use that image? `grep -c "<image name>" logs/launch/.spectio/nextflow.log*` and look in
`config.flat` for the process that names it, and whether the run's profile (e.g. `test`) runs that process.

- The image is **not** used by the run (e.g. a GPU or optional tool's image, with a `test` profile): **Spectio**. The
  pre-pull should not fail the run for an image no task needs; the site's error is only the trigger.
- The image **is** used by a task that runs: **site** (the login node or registry failed the pull).

When two fit, name the one whose change would fix the run, and mention the other in the issue entry's Cause.

## Writing triage.md

- `Class:` one word, exactly `Spectio`, `pipeline` or `site`.
- `Cause:` name the failing rule or process (e.g. `NFCORE_X:Y:MULTIQC`, rule `merge_trimmed_fastqs`) or image, and the
  message in your own words. One or two sentences.
- `Evidence:` one whole line copied from one file, inside backticks, then `(file:line)`. No `…`, no line joins, no
  backticks inside it. Prefer the tool's own message (the exception, the HTTP error, the sbatch error) over a summary.
- Issue entry: three bullets, `**Seen:**`, `**Cause:**`, `**Proposal:**`, short. The proposal says what to change and
  where (pipeline upstream, site config, Spectio's head script or pre-pull).

## Done

`triage.md` exists, its evidence grep printed a line, and nothing else changed. Stop; do not run more reads.

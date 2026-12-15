---
name: corpus-compat-row
description: Method to fill one row of the Spectio corpus compatibility table for a Nextflow or Snakemake pipeline, from a local clone of its sources and a fixture of collect_runs output (.fixture/runs.json), written as compat_row.json by one script. Use when a task asks for a compatibility row with `compat_row.json`, a pipeline's pin, a fixture of runs and counts from the sources.
# Student skill for Refract (T16): copied into the student's workspace by refract-dispatch, kept off Claude's own list.
disable-model-invocation: true
---

# One compatibility row from the sources and the runs

The result is one new file, `compat_row.json`, with exactly the keys the task lists. Every value comes from a script that
reads the files, never from your memory or a hand count. Nothing is committed and no other file changes.

**After reading this file, your very next tool call is the script of step 1. Nothing before it (no `ls`, no look at the fixture or
the clone) and nothing after it except your one-line report.** The script already checks the file and prints the row; a second
check of the same file is a wasted turn.

## Work in 2 tool calls after this one
The task names the pipeline, the pin and every rule, so there is nothing to explore: do not run `ls`, and do not print the fixture
or look at its keys first. (The fixture's rows have the keys `engine, pipeline, source, revision, software, executor, result,
run_id, seconds, tasks, task_counts, failure, class, resumed_from`.)
1. **One call writes the file, checks it and prints the row.** Copy the script below as it is, change the two constants `PIPE`
   and `PIN` to the task's values, and keep the **one** engine part (between the `# --- Nextflow` and `# --- Snakemake` markers)
   that matches the task, deleting the other. Change nothing else: `overlay` and `zero_intrusion` stay `none`, unless the word
   `overlay` (for `overlay`) or the words `pipeline itself` (for `zero_intrusion`) appear in a `failure` text of this pipeline's
   rows; do not read the failure texts otherwise, they are long and do not change the row.
   ```bash
   python3 - <<'EOF'
   import json, re
   from pathlib import Path
   PIPE, PIN = "<pipeline>", "<pin>"
   rows = [r for r in json.load(open(".fixture/runs.json")) if r["pipeline"] == PIPE and r["revision"] == PIN]
   # --- Nextflow
   cfg = Path("nextflow.config").read_text()
   min_engine = re.search(r"nextflowVersion\s*=\s*'[^']*?(\d+(?:\.\d+)+)", cfg).group(1)
   names = {m.group(1) for d in ("modules", "subworkflows") for f in Path(d).rglob("*.nf")
            for l in f.read_text().splitlines() if (m := re.match(r"process\s+(\w+)", l))}
   src = "modules/, subworkflows/"
   # --- Snakemake
   files = [Path("workflow/Snakefile"), *sorted(Path("workflow/rules").rglob("*.smk"))]
   code = [l for f in files for l in f.read_text().splitlines() if not l.lstrip().startswith("#")]
   min_engine = next(m.group(1) for l in code if (m := re.search(r"min_version\(\s*['\"]([^'\"]+)", l)))
   names = {m.group(1) for l in code if (m := re.match(r"[ \t]*rule\s+(\w+)\s*:", l))}
   src = "workflow/Snakefile, workflow/rules/"
   # --- end of the engine part
   fx = ".fixture/runs.json"
   row = {"pipeline": PIPE, "pin": PIN, "engine": rows[0]["engine"], "min_engine": min_engine, "processes_or_rules": len(names),
          "software": sorted({r["software"] for r in rows}), "overlay": "none",
          "result": "green" if any(r["result"] == "succeeded" for r in rows) else "failed",
          "runs": [r["run_id"] for r in rows], "failed_classes": [r["class"] for r in rows if r["result"] == "failed"],
          "zero_intrusion": "none"}
   row["sources"] = {k: fx for k in row} | {"min_engine": src, "processes_or_rules": src}
   Path("compat_row.json").write_text(json.dumps(row, indent=2) + "\n")
   print(" | ".join([PIPE + " " + PIN, row["engine"], ",".join(row["software"]), row["overlay"], row["result"],
                     ",".join(row["failed_classes"]) or "-", row["zero_intrusion"]]), "|", len(names), "names")
   EOF
   python3 -m json.tool compat_row.json >/dev/null && git status --short
   ```
   Only `?? compat_row.json` may show in `git status` (`.skill/` and `.fixture/` are ignored).
2. **Report in one line** the table line the script printed. If a count or a class looks wrong, fix the script and run it once
   more; do not edit the JSON by hand.

## Rules the counts follow
- Count **distinct names**, not lines: a process or rule defined once is one, even when a file repeats a header.
- Skip comment lines (first non-blank character `#`) before counting in Snakemake files.
- `min_engine` keeps digits and dots only: `'!>=25.10.4'` gives `25.10.4`.
- Order in lists follows the fixture's order, except `software`, which is sorted.
- `class` is copied as written (`spectio`, `site`, `pipeline`, `pipeline and engine`); a successful run has none and is skipped
  in `failed_classes`. A failed Resume counts as its own failed run.

## Pitfalls
- Do not run `nextflow`, `snakemake`, `pip` or anything that needs the network.
- Do not hand-write numbers into the JSON; if a count looks odd, print the names the script found, once.

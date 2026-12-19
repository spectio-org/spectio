#!/usr/bin/env python3
"""Markdown rows of round 8 from the driver's result files.

  python3 results_table.py plan.json canary.jsonl results.jsonl results-b.jsonl

One row per plan entry: n, engine, kind, target, state (`not run` when no file has it), seconds and
the first line of the failure. The failure class (env, container, Spectio, pipeline, data) is set by
hand afterwards. The last line counts the greens of this round by engine.
"""

import json
import sys
from pathlib import Path


def main(plan_file: str, *result_files: str) -> None:
    plan = json.loads(Path(plan_file).read_text())
    rows: dict[int, dict] = {}
    for f in result_files:
        for line in Path(f).read_text().splitlines():
            r = json.loads(line)
            rows[r["n"]] = r  # a later file wins: a rerun replaces the first try
    print("| n | engine | kind | pipeline or target | state | min | failure |\n|---|---|---|---|---|---|---|")
    green = {"nextflow": 0, "snakemake": 0}
    for e in plan:
        r = rows.get(e["n"])
        state = r["state"] if r else "not run"
        if state == "succeeded":
            green[e["engine"]] += 1
        why = ((r or {}).get("failure") or "").splitlines()
        mins = round(r["seconds"] / 60) if r and r.get("seconds") else ""
        what = e["location"] + (f" ({e['rule']})" if e.get("rule") else "")
        print(f"| {e['n']} | {e['engine']} | {e['kind']} | {what} | {state} | {mins} | {why[0][:90].replace('|', '/') if why else ''} |")
    print(f"\nround 8 greens in this file set: NF {green['nextflow']}, SMK {green['snakemake']}")


if __name__ == "__main__":
    main(*sys.argv[1:])

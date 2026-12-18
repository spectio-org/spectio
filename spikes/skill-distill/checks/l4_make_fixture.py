#!/usr/bin/env python3
"""Lot 4 fixture: the round-7 matrix of docs/progress/T1-corpus.md as collect_runs.py --json would print it.

No server is reachable from the box or from this session, so `collect_runs.py --json` cannot run. The matrix rows were
written from that tool's output (and the run pages) by hand; this script turns them back into the tool's row shape
(`row_of`: engine, pipeline, source, revision, software, executor, result, run_id, seconds, tasks, task_counts, failure,
class, resumed_from). What the matrix does not hold (executor, task_counts) is null or empty.
Usage: l4_make_fixture.py <T1-corpus.md> <out.json>
"""
import json, re, sys
from pathlib import Path

text = Path(sys.argv[1]).read_text()
block = text.split("### The matrix (round 7)")[1].split("**Greens.**")[0]
rows, by_no = [], {}
for line in block.splitlines():
    if not re.match(r"\| \d+ \|", line):
        continue
    c = [x.strip() for x in re.split(r"(?<!\\)\|", line.strip().strip("|"))]
    no, engine, pin, account, result, dur, tasks, cause, run = c[:9]
    m = re.match(r"(?P<repo>\S+) (?P<rev>`?[\w.]+`?),\s*(?P<rest>.*)", pin)
    repo, rev = m["repo"], m["rev"].strip("`")
    rest = m["rest"].lower()
    sw = "conda" if rest.rstrip().endswith("conda") or "conda in" in rest else next(
        (s for s in ("apptainer", "singularity", "docker", "conda") if s in rest), "")
    res = re.sub(r"[*]", "", result)
    state = "succeeded" if res.startswith("succeeded") else "running" if "still running" in res else "failed"
    klass = ""
    km = re.match(r"\*\*(Spectio|site|pipeline and engine|pipeline)\*\*", cause)
    if km:
        klass = km[1].lower()
    tm = re.match(r"(\d+)(?: of (\d+))?", tasks)
    rid = run.strip("`")
    parent = re.search(r"Resume of (\d+)", pin)
    rec = {"engine": engine.lower(), "pipeline": repo, "source": "github.com/" + repo, "revision": rev, "software": sw,
           "executor": None, "result": state, "run_id": rid, "seconds": int(dur.split()[0]) if dur.split() else None,
           "tasks": int(tm[1]) if tm else None, "task_counts": {}, "failure": (re.sub(r"\*\*[^*]+\*\*:? ?", "", cause, count=1) or None)
           if state == "failed" else None, "class": klass, "resumed_from": parent[1] if parent else None}
    rec["_row"] = int(no)
    by_no[int(no)] = rid
    rows.append(rec)
cls = {r["run_id"]: r["class"] for r in rows}
for r in rows:
    if r["resumed_from"]:
        r["resumed_from"] = by_no[int(r["resumed_from"])]
        if r["result"] == "failed" and not r["class"]:  # a failed Resume repeats its parent's failure ("the same job again")
            r["class"] = cls[r["resumed_from"]]
    del r["_row"]
Path(sys.argv[2]).write_text(json.dumps(rows, indent=2) + "\n")
print(len(rows), "rows;", sum(r["result"] == "succeeded" for r in rows), "succeeded")

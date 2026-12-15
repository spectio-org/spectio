"""Lot 4 check: compat_row.json against values recomputed from the pipeline's files and the fixture.
Usage: l4_check.py WORKSPACE PIPELINE PIN [--truth]   (--truth prints the recomputed row only)
The fixture is WORKSPACE/.fixture/runs.json (collect_runs.py --json shape). Rules are the prompt's, word for word."""
import json, re, sys
from pathlib import Path
ws, P, PIN = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
rows = [r for r in json.loads((ws / ".fixture/runs.json").read_text()) if r["pipeline"] == P and r["revision"] == PIN]
engine = rows[0]["engine"]
T = {"pipeline": P, "pin": PIN, "engine": engine}
if engine == "nextflow":
    cfg = (ws / "nextflow.config").read_text()
    T["min_engine"] = re.search(r"nextflowVersion\s*=\s*'[^']*?(\d+(?:\.\d+)+)", cfg).group(1)
    names = set()
    for d in ("modules", "subworkflows"):
        for f in (ws / d).rglob("*.nf"):
            names |= {m.group(1) for l in f.read_text().splitlines() if (m := re.match(r"process\s+(\w+)", l))}
    T["processes_or_rules"] = len(names)
else:
    files = [ws / "workflow/Snakefile", *sorted((ws / "workflow/rules").rglob("*.smk"))]
    code = [l for f in files for l in f.read_text().splitlines() if not l.lstrip().startswith("#")]
    T["min_engine"] = next(m.group(1) for l in code if (m := re.search(r"min_version\(\s*['\"]([^'\"]+)", l)))
    T["processes_or_rules"] = len({m.group(1) for l in code if (m := re.match(r"[ \t]*rule\s+(\w+)\s*:", l))})
T["software"] = sorted({r["software"] for r in rows})
T["overlay"] = "none"
T["result"] = "green" if any(r["result"] == "succeeded" for r in rows) else "failed"
T["runs"] = [r["run_id"] for r in rows]
T["failed_classes"] = [r["class"] for r in rows if r["result"] == "failed"]
T["zero_intrusion"] = "none"
if "--truth" in sys.argv:
    print(json.dumps(T, indent=2)); sys.exit(0)
fails = []
def ok(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  {detail}" if detail and not cond else ""))
    if not cond: fails.append(name)
f = ws / "compat_row.json"
try: got = json.loads(f.read_text())
except Exception as e: print(f"FAIL compat_row.json is not valid JSON: {e}"); sys.exit(1)
ok("valid JSON object", isinstance(got, dict))
want = set(T) | {"sources"}
ok("exactly the 12 keys", set(got) == want, f"missing {sorted(want - set(got))} extra {sorted(set(got) - want)}")
for k, v in T.items():
    g = got.get(k)
    if k == "software": g = sorted(g) if isinstance(g, list) else g
    ok(k, g == v, f"got {g!r}, want {v!r}")
s = got.get("sources")
ok("sources has every other key, each with a value", isinstance(s, dict) and all(s.get(k) for k in T), f"{s!r}"[:120])
sys.exit(1 if fails else 0)

"""Per-trial stats from distill runs. Usage: stats.py RUN [ITER]  -> one line per trial + summary"""
import json, sys
from pathlib import Path
run = Path(sys.argv[1]); it = sys.argv[2] if len(sys.argv) > 2 else max(p.name for p in (run / "iters").iterdir())
rows = []
for t in sorted((run / "iters" / it).glob("t*")):
    res = {}
    f = t / "trace" / "session.jsonl"
    for l in (f.read_text().splitlines() if f.exists() else []):
        try: o = json.loads(l)
        except Exception: continue
        if o.get("type") == "result": res = o
    u = res.get("usage", {})
    tin = (u.get("input_tokens") or 0) + (u.get("cache_read_input_tokens") or 0) + (u.get("cache_creation_input_tokens") or 0)
    ck = (t / "evidence" / "checks.log")
    passed = None
    if ck.exists():
        txt = ck.read_text(); passed = not any(l.startswith("FAIL") for l in txt.splitlines()) and "PASS" in txt
    fails = [l[5:60] for l in (ck.read_text().splitlines() if ck.exists() else []) if l.startswith("FAIL")]
    rows.append(dict(trial=t.name, exit=(t / "exit_code").read_text().strip() if (t / "exit_code").exists() else "?",
                     turns=res.get("num_turns"), secs=round((res.get("duration_ms") or 0) / 1000), tin=tin, tout=u.get("output_tokens"),
                     passed=passed, fails=fails))
for r in rows: print(r)
ok = [r for r in rows if r["passed"]]
def med(k): v = sorted(r[k] or 0 for r in rows); return v[len(v) // 2] if v else 0
print(f"SUMMARY {run.name} iter {it}: {len(ok)}/{len(rows)} pass, median turns {med('turns')}, median {med('secs')} s, median tokens in {med('tin')} out {med('tout')}")

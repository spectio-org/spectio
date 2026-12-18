"""Tables of the frozen overfitting test from the run files. usage: f_report.py  (reads runs/f-<lot>-<inst>-<arm>/iters/01, checks/frozen-set.json)"""
import json, statistics as st
from pathlib import Path
SD = Path(__file__).resolve().parent.parent
fs = json.loads((SD / "checks/frozen-set.json").read_text())
def trials(run):
    out = []
    for t in sorted((run / "iters/01").glob("t*")):
        res = {}
        f = t / "trace/session.jsonl"
        for l in (f.read_text().splitlines() if f.exists() else []):
            try: o = json.loads(l)
            except Exception: continue
            if o.get("type") == "result": res = o
        u = res.get("usage", {}); ck = t / "evidence/checks.log"; txt = ck.read_text() if ck.exists() else ""
        out.append(dict(turns=res.get("num_turns"), tin=sum(u.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")),
                        tout=u.get("output_tokens") or 0, ok=("PASS" in txt and "FAIL" not in txt),
                        fails=[l[5:110] for l in txt.splitlines() if l.startswith("FAIL")], t=t.name))
    return out
tot = {}
for lot, key in (("tr", "lot1"), ("rr", "lot5")):
    print(f"\n### {key}\n| instance | Sonnet | target | skill: pass | turns med (range) | no skill: pass | turns med (range) |\n|---|---|---|---|---|---|---|")
    agg = {"sk": [], "ns": []}
    for i, v in fs[key].items():
        if not v.get("frozen"): continue
        cells = []
        for arm in ("sk", "ns"):
            r = trials(SD / f"runs/f-{lot}-{i}-{arm}"); agg[arm] += [dict(x, inst=i, target=v["target"]) for x in r]
            tu = [x["turns"] for x in r]
            cells += [f"{sum(x['ok'] for x in r)}/{len(r)}", f"{int(st.median(tu))} ({min(tu)}-{max(tu)})"]
        print(f"| {i} | {v['sonnet_turns']} | {v['target']} | " + " | ".join(cells) + " |")
    for arm in ("sk", "ns"):
        a = agg[arm]; tu = [x["turns"] for x in a]
        under = sum(x["turns"] <= x["target"] for x in a); both = sum(x["ok"] and x["turns"] <= x["target"] for x in a)
        print(f"{key} {arm}: pass {sum(x['ok'] for x in a)}/{len(a)}, turns median {st.median(tu)} range {min(tu)}-{max(tu)}, trials within target {under}/{len(a)}, pass and within target {both}/{len(a)}, tokens in {sum(x['tin'] for x in a)} out {sum(x['tout'] for x in a)}")
        for x in a:
            if not x["ok"]: print("   FAIL", x["inst"], x["t"], "turns", x["turns"], x["fails"][:3])
        tot[(key, arm)] = (sum(x['tin'] for x in a), sum(x['tout'] for x in a), len(a))
print("\nREFRACT", {f"{k[0]}-{k[1]}": v for k, v in tot.items()}, "total in", sum(v[0] for v in tot.values()), "out", sum(v[1] for v in tot.values()), "trials", sum(v[2] for v in tot.values()))

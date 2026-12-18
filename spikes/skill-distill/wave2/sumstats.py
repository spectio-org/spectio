import json, glob, statistics as st
def trial_rows(run):
    out = []
    for t in sorted(glob.glob(f"{run}/iters/01/t*")):
        res = {}
        try:
            for l in open(t + "/trace/session.jsonl"):
                try: o = json.loads(l)
                except Exception: continue
                if o.get("type") == "result": res = o
        except FileNotFoundError: pass
        u = res.get("usage", {}); tin = sum(u.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"))
        ck = open(t + "/evidence/checks.log").read() if glob.glob(t + "/evidence/checks.log") else ""
        out.append((res.get("num_turns"), tin, u.get("output_tokens") or 0, "FAIL" not in ck and "PASS" in ck))
    return out
T = {"L3a t0 (v6)": ["l3a-t0"], "L3a v7": ["l3a-v7"], "L3a v8": ["l3a-v8"], "L3b t0 (v6, /tmp noexec)": ["l3b-t0"], "L3b t0b (v6)": ["l3b-t0b"], "L3b v7": ["l3b-v7"], "L3b v8": ["l3b-v8"],
     "L4a v1": ["l4a-v1"], "L4a v2": ["l4a-v2"], "L4a v3": ["l4a-v3"], "L4a v4": ["l4a-v4"], "L4b v1": ["l4b-v1"], "L4b v2": ["l4b-v2"], "L4b v3": ["l4b-v3"], "L4b v4": ["l4b-v4"]}
gi = go = 0
for k, rs in T.items():
    rows = [r for x in rs for r in trial_rows(x)]
    turns = sorted(r[0] for r in rows); tin = sum(r[1] for r in rows); tout = sum(r[2] for r in rows); gi += tin; go += tout
    print(f"{k:28} n={len(rows)} pass={sum(r[3] for r in rows)} turns={turns} med={st.median(turns)} tin={tin//1000}k tout={tout/1000:.1f}k")
print("GLM total tokens in/out:", gi, go)
si = so = 0; cost = 0; n = 0
for f in glob.glob("ref-*-sonnet/trace/session.jsonl"):
    for l in open(f):
        try: o = json.loads(l)
        except Exception: continue
        if o.get("type") == "result":
            u = o.get("usage", {}); si += sum(u.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")); so += u.get("output_tokens") or 0; cost += o.get("total_cost_usd") or 0; n += 1
print("Sonnet refs:", n, "runs, in", si, "out", so, "usd", round(cost, 2))

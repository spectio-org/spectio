"""final.py: per-trial lists and the per-lot pooled numbers of session B, from the run files (run from spikes/skill-distill).
turns = the result event's num_turns; a trial with no result event (killed at its 25-minute limit) shows calls+1 with a star."""
import glob, json, statistics as st
from pathlib import Path
LOTS = {"lot 3": ["l3c", "l3d", "l3e"], "lot 4": ["l4c", "l4d", "l4e"], "lot 2": ["l2c", "l2d", "l2e"]}
SON = {}
def trials(run):
    out = []
    for t in sorted(glob.glob(f"runs/{run}/iters/01/t*")):
        res = None; calls = 0
        for l in open(t + "/trace/session.jsonl"):
            try: o = json.loads(l)
            except Exception: continue
            if o.get("type") == "result": res = o
            if o.get("type") == "assistant": calls += sum(1 for b in o["message"].get("content", []) if b.get("type") == "tool_use")
        ck = Path(t + "/evidence/checks.log"); txt = ck.read_text() if ck.exists() else ""
        ok = "PASS" in txt and not any(x.startswith("FAIL") for x in txt.splitlines())
        fails = [x[5:90] for x in txt.splitlines() if x.startswith("FAIL")]
        ended = res is not None
        out.append(dict(turns=res["num_turns"] if res else calls + 1, ended=ended, ok=ok, fails=fails, calls=calls))
    return out
def sonnet(i):
    """Sonnet turns per run: the sum of num_turns over the session's result events (a session resumed after a background task, as
    l2d's three were, ends several `result`s, each counting its own segment)."""
    v = []
    for f in sorted(glob.glob(f"runs/ref-{i}-q*-sonnet/trace/session.jsonl")):
        n = 0
        for l in open(f):
            try: o = json.loads(l)
            except Exception: continue
            if o.get("type") == "result": n += o["num_turns"]
        v.append(n)
    return v
def volume():
    si = so = 0; usd = 0.0; n = 0; gi = go = 0; ended = killed = 0
    for f in glob.glob("runs/ref-*-q*-sonnet/trace/session.jsonl"):
        last = 0
        for l in open(f):
            try: o = json.loads(l)
            except Exception: continue
            if o.get("type") == "result":
                u = o["usage"]; si += sum(u.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")); so += u.get("output_tokens") or 0; last = o.get("total_cost_usd") or 0
        usd += last; n += 1
    import re
    for f in glob.glob("runs/l[234][cde]-*/iters/01/t*/trace/session.jsonl"):
        if not re.search(r"runs/l[234][cde]-(sk|no|no-cut)/", f): continue
        r = None
        for l in open(f):
            try: o = json.loads(l)
            except Exception: continue
            if o.get("type") == "result": r = o
        if r: u = r["usage"]; gi += sum(u.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")); go += u.get("output_tokens") or 0; ended += 1
        else: killed += 1
    print(f"VOLUME Sonnet: {n} runs, in {si} out {so} usd {usd:.2f}; students: {ended} trials with a result: in {gi} out {go}; {killed} killed trials without usage")
for lot, ids in LOTS.items():
    pool = {"sk": [], "no": []}
    for i in ids:
        s = sonnet(i); tgt = int(1.5 * st.median(s))
        row = f"{i}: Sonnet {s} median {st.median(s)} target {tgt} |"
        for arm in ("sk", "no"):
            tr = trials(f"{i}-{arm}"); pool[arm] += [dict(t, inst=i, tgt=tgt) for t in tr]
            row += f" {arm}: " + ", ".join(f"{t['turns']}{'' if t['ended'] else '*'}{'' if t['ok'] else 'F'}" for t in tr) + \
                   f" (pass {sum(t['ok'] for t in tr)}/3, ended {sum(t['ended'] for t in tr)}/3, median {st.median(t['turns'] for t in tr):g}) |"
        print(row)
    for arm in ("sk", "no"):
        p = pool[arm]; tt = [t["turns"] for t in p]
        print(f"  {lot} {arm}: pass {sum(t['ok'] for t in p)}/{len(p)}, ended {sum(t['ended'] for t in p)}/{len(p)}, median {st.median(tt):g} ({min(tt)}-{max(tt)}), "
              f"trials at or under their target {sum(t['turns'] <= t['tgt'] for t in p)}/{len(p)}")
for run in ("l2d-no", "l2e-no", "l2e-no-cut", "l2c-no"):
    for t in trials(run): print(run, t["turns"], "ended" if t["ended"] else "killed", "PASS" if t["ok"] else t["fails"])

volume()

"""calls.py <run>...: per trial: num_turns (if the session ended), tool calls, session seconds, exit code, check verdict."""
import glob, json, sys
from pathlib import Path
for run in sys.argv[1:]:
    for t in sorted(glob.glob(f"{run}/iters/*/t*")):
        n = res = None; calls = 0
        try:
            for l in open(t + "/trace/session.jsonl"):
                try: o = json.loads(l)
                except Exception: continue
                if o.get("type") == "result": res = o
                if o.get("type") == "assistant": calls += sum(1 for b in o["message"].get("content", []) if b.get("type") == "tool_use")
        except FileNotFoundError: pass
        ec = Path(t + "/exit_code"); ck = Path(t + "/evidence/checks.log"); txt = ck.read_text() if ck.exists() else ""
        print(f"{t.split('/')[-4]}/{t.split('/')[-1]}: turns {res and res.get('num_turns')} calls {calls} exit {ec.read_text().strip() if ec.exists() else '-'} "
              f"{'PASS' if 'PASS' in txt and 'FAIL' not in txt else 'FAIL ' + '; '.join(x[:70] for x in txt.splitlines() if x.startswith('FAIL'))}")

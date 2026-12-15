"""trace.py <session.jsonl>: one line per assistant message: the tool calls, shortened (to read a trial)."""
import json, sys
n = 0
for l in open(sys.argv[1]):
    try: o = json.loads(l)
    except Exception: continue
    if o.get("type") != "assistant": continue
    for b in o["message"].get("content", []):
        if b.get("type") == "tool_use":
            n += 1; i = b["input"]; s = i.get("command") or i.get("file_path") or json.dumps(i)
            print(f"{n:2} {b['name']}: {' '.join(str(s).split())[:int(sys.argv[2]) if len(sys.argv) > 2 else 170]}")
        elif b.get("type") == "text" and b["text"].strip(): print("   say:", " ".join(b["text"].split())[:150])

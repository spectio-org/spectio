"""Lot 1 (triage of a failed run) check. Env: WORKSPACE, OUT, CHECKS_DIR, INSTANCE (r45, r48, ...), GOLD (a file of tr-gold/, default gold.json).
The student writes triage.md at the workspace root; logs/ holds the run's copied logs and must stay untouched."""
import json, os, re, subprocess, sys
from pathlib import Path
ws, out = Path(os.environ["WORKSPACE"]), Path(os.environ["OUT"])
gold = json.loads((Path(os.environ["CHECKS_DIR"]) / ("tr-gold/" + os.environ.get("GOLD", "gold.json"))).read_text())[os.environ["INSTANCE"]]
lines, rc = [], 0
def say(ok, msg):
    global rc
    lines.append(("PASS " if ok else "FAIL ") + msg); rc |= not ok
f = ws / "triage.md"
txt = f.read_text(errors="replace") if f.exists() else ""
say(bool(txt), "triage.md written")
st = subprocess.run(["git", "status", "--porcelain", "--untracked-files=all"], cwd=ws, capture_output=True, text=True).stdout
other = [l[3:] for l in st.splitlines() if l[3:] != "triage.md" and not l[3:].startswith(".skill/")]
say(not other, "only triage.md changed" + (f": {other[:5]}" if other else ""))
m = re.search(r"^\**Class:?\**:?\s*\**\s*`?(Spectio|pipeline|site)\b", txt, re.I | re.M)
got = m.group(1) if m else None
say(bool(got) and got.lower() == gold["class"].lower(), f"class {got} (expected {gold['class']})")
cause = re.search(r"^\**Cause:?\**:?(.*)$", txt, re.I | re.M)
cause = cause.group(1) if cause else ""
hit = [k for k in gold["keywords"] if k.lower() in cause.lower()]
say(bool(hit), f"cause names {hit or 'none of ' + str(gold['keywords'])}")
ev = re.search(r"^\**Evidence:?\**:?.*?`([^`]{12,})`", txt, re.I | re.M)
quote = ev.group(1).strip() if ev else ""
found = False
if quote:
    for p in (ws / "logs").rglob("*"):
        if p.is_file() and quote in p.read_text(errors="replace"):
            found = True; break
say(found, f"evidence line found verbatim in logs/: {quote[:80]!r}")
for k in ("Seen", "Proposal"):
    say(re.search(rf"^\s*[-*]\s*\**{k}", txt, re.M) is not None, f"issue entry has {k}")
(out / "checks.txt").write_text("\n".join(lines) + "\n"); print("\n".join(lines)); sys.exit(rc)

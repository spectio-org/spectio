"""Lot A check: a Progress page written from a research note.
Usage: a_check.py WORKSPACE [--step T16 --page T16-tokens.md --note <file> --date <d> --branch <b> --must "a|b|c"]
Defaults are lot A (T16). --must: literal strings the page must contain (alternatives inside one item with "~")."""
import argparse, re, sys
from pathlib import Path
ap = argparse.ArgumentParser(); ap.add_argument("ws")
ap.add_argument("--step", default="T16"); ap.add_argument("--page", default="T16-tokens.md")
ap.add_argument("--note", default="skill-distill-refract-2026-12-14.md"); ap.add_argument("--date", default="2026-12-14")
ap.add_argument("--branch", default="spike/skill-distill"); ap.add_argument("--must", default="GLM|DeepSeek|Qwen|--bare")
A = ap.parse_args(); ws = Path(A.ws); fails = []
def ok(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  {detail}" if detail and not cond else ""))
    if not cond: fails.append(name)
p = ws / "docs/progress" / A.page
ok("page exists", p.exists())
if not p.exists(): sys.exit(1)
t = p.read_text(); note = (ws / "docs/research" / A.note).read_text()
plan = (ws / "docs/playbooks/next-wave.md").read_text()
ok(f"title '# {A.step} · '", t.startswith(f"# {A.step} · "), t.splitlines()[0])
info = next((l for l in t.splitlines() if l.startswith("!!! info")), "")
ok("info line with date and branch", A.date in info and A.branch in info, info)
heads = re.findall(r"^## (.+)$", t, re.M)
ok("sections What changed / Evidence / Next in order", heads == ["What changed", "Evidence", "Next"], str(heads))
ok("links the plan", "../playbooks/next-wave.md" in t)
ok("links the note", "../research/" + A.note in t)
words = len(re.findall(r"\w+", t))
ok("length 200-700 words (T5 ~420)", 200 <= words <= 700, str(words))
# every number on the page must appear in the note or the plan (no invented figures)
src = note + plan
nums = set(re.findall(r"(?<![\w.-])\d[\d,.]*\d|(?<![\w.-])\d(?![\w])", re.sub(r"\(\.\./[^)]*\)|`[^`]*`", "", t)))
unknown = sorted(n for n in nums if n.rstrip(".,") not in src)
ok("every number comes from the note or plan", not unknown, str(unknown))
ok("no non-ASCII letters outside typography", not re.search(r"[àâçéèêëîïôûùüÿœæ]", t, re.I))
for m in A.must.split("|"):
    ok(f"must-cover: {m}", any(x.lower() in t.lower() for x in m.split("~")))
idx = (ws / "docs/progress/index.md").read_text()
sec = idx.split("## Steps outside the pipeline", 1)[-1]
ok("index entry under Steps outside the pipeline", f"({A.page})" in sec)
nav = (ws / "mkdocs.dev.yml").read_text()
ok("nav entry in mkdocs.dev.yml", "progress/" + A.page in nav)
ln = nav.splitlines(); i1 = next((i for i, l in enumerate(ln) if "progress/T1-corpus.md" in l), -9); i16 = next((i for i, l in enumerate(ln) if "progress/" + A.page in l), 99)
ok("nav entry next to T1", abs(i16 - i1) <= 2, f"T1 line {i1}, {A.step} line {i16}")
sys.exit(1 if fails else 0)

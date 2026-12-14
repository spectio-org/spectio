"""Lot A check: the T16 Progress page. Usage: a_check.py WORKSPACE"""
import re, sys
from pathlib import Path
ws = Path(sys.argv[1]); fails = []
def ok(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  {detail}" if detail and not cond else ""))
    if not cond: fails.append(name)
p = ws / "docs/progress/T16-tokens.md"
ok("page exists", p.exists())
if not p.exists(): sys.exit(1)
t = p.read_text(); note = (ws / "docs/research/skill-distill-refract-2026-12-14.md").read_text()
plan = (ws / "docs/playbooks/next-wave.md").read_text()
ok("title '# T16 · '", t.startswith("# T16 · "), t.splitlines()[0])
info = next((l for l in t.splitlines() if l.startswith("!!! info")), "")
ok("info line with date and branch", "2026-12-14" in info and "spike/skill-distill" in info, info)
heads = re.findall(r"^## (.+)$", t, re.M)
ok("sections What changed / Evidence / Next in order", heads == ["What changed", "Evidence", "Next"], str(heads))
ok("links the plan", "../playbooks/next-wave.md" in t)
ok("links the note", "../research/skill-distill-refract-2026-12-14.md" in t)
words = len(re.findall(r"\w+", t))
ok("length 200-700 words (T5 ~420)", 200 <= words <= 700, str(words))
# every number on the page must appear in the note or the plan (no invented figures)
src = note + plan
nums = set(re.findall(r"(?<![\w.-])\d[\d,.]*\d|(?<![\w.-])\d(?![\w])", re.sub(r"\(\.\./[^)]*\)|`[^`]*`", "", t)))
unknown = sorted(n for n in nums if n.rstrip(".,") not in src)
ok("every number comes from the note or plan", not unknown, str(unknown))
ok("no non-ASCII letters outside typography", not re.search(r"[àâçéèêëîïôûùüÿœæ]", t, re.I))
ok("mentions the three student models", all(m in t for m in ("GLM", "DeepSeek", "Qwen")))
ok("mentions --bare", "--bare" in t)
idx = (ws / "docs/progress/index.md").read_text()
sec = idx.split("## Steps outside the pipeline", 1)[-1]
ok("index entry under Steps outside the pipeline", "(T16-tokens.md)" in sec)
nav = (ws / "mkdocs.dev.yml").read_text()
ok("nav entry in mkdocs.dev.yml", "progress/T16-tokens.md" in nav)
ln = nav.splitlines(); i1 = next((i for i, l in enumerate(ln) if "progress/T1-corpus.md" in l), -9); i16 = next((i for i, l in enumerate(ln) if "progress/T16-tokens.md" in l), 99)
ok("nav entry next to T1", abs(i16 - i1) <= 2, f"T1 line {i1}, T16 line {i16}")
sys.exit(1 if fails else 0)

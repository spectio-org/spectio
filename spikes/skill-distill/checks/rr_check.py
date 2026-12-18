"""Lot 5 (review record) check. Env: WORKSPACE, OUT, CHECKS_DIR, INSTANCE (fu116 | fu51 | a frozen id), GOLD (a file of rr-gold/, default gold.json); DOCS_GATE=0 skips the build."""
import json, os, re, subprocess, sys
from pathlib import Path
ws, out = Path(os.environ["WORKSPACE"]), Path(os.environ["OUT"])
g = json.loads((Path(os.environ["CHECKS_DIR"]) / ("rr-gold/" + os.environ.get("GOLD", "gold.json"))).read_text())[os.environ["INSTANCE"]]
rel = f"docs/reviews/code/{g['step']}.md"; lines, rc = [], 0
def say(ok, msg):
    global rc
    lines.append(("PASS " if ok else "FAIL ") + msg); rc |= not ok
st = subprocess.run(["git", "status", "--porcelain", "--untracked-files=all"], cwd=ws, capture_output=True, text=True).stdout
changed = [l[3:] for l in st.splitlines() if not l[3:].startswith((".skill/", "site/", ".cache/"))]
say(changed == [rel], f"only {rel} added: {changed[:6]}")
f = ws / rel; txt = f.read_text() if f.exists() else ""
h1 = txt.splitlines()[0] if txt else ""
say(h1.startswith("# Code review · ") and (g["step"] in h1 or g["alias"] in h1), f"title: {h1[:90]!r}")
say(g["base"] in txt and g["head"] in txt, f"base {g['base']} and head {g['head']} named")
for fid, sev in g["findings"].items():
    # any row that names the id (a rounds table may name it too): one of them must carry the severity (and "fixed")
    rows = [l for l in txt.splitlines() if fid in l and l.lstrip().startswith(("|", "###", "-", "*"))]
    good = [l for l in rows if re.search(rf"\b{sev}\b", l, re.I) and (fid not in g["fixed"] or "fixed" in l.lower())]
    row = (good or rows or [""])[0]; ok = bool(good)
    say(ok, f"{fid} {sev}{' fixed' if fid in g['fixed'] else ''}: {row.strip()[:70]!r}")
extra = sorted(set(re.findall(rf"\b(?:CR|SEC)-{g['prefix']}-\d+", txt)) - set(g["findings"]))
say(not extra, f"no invented finding ids {extra}")
code = re.search(rf"^CODE\s+step={re.escape(g['step'])}\s.*$", txt, re.M); c = code.group(0) if code else ""
say(bool(c) and all(any(f"{k}={x}" in c for x in (v if isinstance(v, list) else [v])) for k, v in g["code"].items()), f"CODE line {c[:110]!r}")
say(txt.count("[to be validated]") >= g["tbv_min"], "[to be validated] kept")
def slug(h): return re.sub(r"[-\s]+", "-", re.sub(r"[^\w\s-]", "", h).strip().lower())
bad = []
for target in re.findall(r"\]\(([^)\s]+)\)", txt):
    if re.match(r"[a-z]+:", target): continue
    path, _, anchor = target.partition("#"); p = (f.parent / path).resolve() if path else f
    if not p.exists(): bad.append(target); continue
    if anchor and p.suffix == ".md":
        heads = [slug(re.sub(r"^#+", "", l)) for l in p.read_text().splitlines() if l.startswith("#")]
        if anchor not in heads: bad.append(target)
say(not bad, f"links resolve {bad}")
for t in g.get("links_to", []):
    say(re.search(rf"\]\([^)]*{re.escape(t)}", txt) is not None, f"links to {t}")
if os.environ.get("DOCS_GATE", "1") == "1":
    r = subprocess.run(["uv", "run", "--no-project", "-q", "--with", "pyyaml", "python", "tools/docs/check.py", "--only", "build"], cwd=ws, capture_output=True, text=True, timeout=900)
    say(r.returncode == 0, "docs gate (check.py --only build): " + (r.stdout + r.stderr).strip().splitlines()[-1][:120] if (r.stdout + r.stderr).strip() else "docs gate")
(out / "checks.txt").write_text("\n".join(lines) + "\n"); print("\n".join(lines)); sys.exit(rc)

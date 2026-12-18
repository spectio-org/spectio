"""Lot B-smk check: capabilities.json against values recomputed from the files.
Usage (needs PyYAML): bsmk_check.py WORKSPACE [--truth]   --truth prints the recomputed values only."""
import json, re, sys
from pathlib import Path
import yaml
ws = Path(sys.argv[1]); fails = []
def ok(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  {detail}" if detail and not cond else ""))
    if not cond: fails.append(name)
rel = lambda p: str(p.relative_to(ws))
snake = ws / "workflow/Snakefile"; smk = sorted((ws / "workflow/rules").rglob("*.smk"))
code = [snake] + smk
def lines(files):
    for f in files:
        for l in f.read_text().splitlines():
            if not l.lstrip().startswith("#"): yield l
def n(rx, files=code): return sum(1 for l in lines(files) if re.match(rx, l))
T = {}
T["entry"] = "workflow/Snakefile"
v = ws / "VERSION"
if v.exists(): T["version"] = v.read_text().strip()
else:
    ch = ws / "CHANGELOG.md"; h = next((l for l in ch.read_text().splitlines() if l.startswith("## ")), "") if ch.exists() else ""
    m = re.search(r"\d+(?:\.\d+)+", h); T["version"] = m.group(0) if m else None
m = next((re.search(r"min_version\(\s*['\"]([^'\"]+)", l) for l in lines(code) if "min_version(" in l), None)
T["min_snakemake_version"] = m.group(1) if m else None
st = snake.read_text()
cf = re.search(r"^configfile:\s*(.+)$", st, re.M).group(1).strip()
if cf[0] not in "'\"":  # a variable: resolve its literal assignment
    cf = re.search(rf"^{re.escape(cf)}\s*=\s*(.+)$", st, re.M).group(1).strip()
T["configfile"] = cf.strip("'\"")
sd = ws / "workflow/schemas"
T["config"] = {"top_level_keys": len(yaml.safe_load((ws / T["configfile"]).read_text()) or {}),
               "schemas": sorted(rel(p) for p in sd.iterdir() if p.is_file()) if sd.exists() else [],
               "validated": any("validate(" in l for l in lines(code))}
T["rules"] = {"smk_files": len(smk), "rule": n(r"^\s*rule\s+\w+\s*:"), "checkpoint": n(r"^\s*checkpoint\s+\w+\s*:")}
gc = re.search(r"^(containerized|container):", st, re.M)
T["software"] = {"conda_envs": len([p for p in (ws / "workflow/envs").rglob("*") if p.suffix in (".yaml", ".yml")]) if (ws / "workflow/envs").exists() else 0,
                 "conda_directives": n(r"^\s+conda:"), "wrappers": n(r"^\s+wrapper:"),
                 "global_container": gc.group(1) if gc else None, "rule_containers": n(r"^\s+container:")}
T["profiles"] = sorted({rel(p.parent) for p in ws.rglob("config*.yaml") if ".git" not in p.parts
                        and re.fullmatch(r"config(\.v\d+\+)?\.yaml", p.name) and ({"profiles", "snakemake_profiles"} & set(p.relative_to(ws).parts[:-1]))})
T["test_configs"] = sorted(rel(p) for d in (".test", ".tests") if (ws / d).exists() for p in (ws / d).rglob("config.yaml"))
cat = ws / ".snakemake-workflow-catalog.yml"
T["catalog"] = ((yaml.safe_load(cat.read_text()) or {}).get("usage") or {}).get("software-stack-deployment") if cat.exists() else None
if "--truth" in sys.argv: print(json.dumps(T, indent=1)); sys.exit(0)
p = ws / "capabilities.json"
ok("capabilities.json exists", p.exists())
if not p.exists(): sys.exit(1)
try: c = json.loads(p.read_text())
except Exception as e: ok("valid JSON", False, str(e)); sys.exit(1)
keys = set(T) | {"overlay_needed", "sources"}
ok("exact keys", set(c) == keys, f"got {sorted(c)}")
for k in ("entry", "version", "min_snakemake_version", "configfile", "profiles", "test_configs", "catalog"):
    ok(k, c.get(k) == T[k], f"{c.get(k)} vs {T[k]}")
for k in ("config", "rules", "software"):
    got = c.get(k) if isinstance(c.get(k), dict) else {}
    ok(f"{k} keys", set(got) == set(T[k]), f"{sorted(got)}")
    for kk, vv in T[k].items(): ok(f"{k}.{kk}", got.get(kk) == vv, f"{got.get(kk)} vs {vv}")
ov = c.get("overlay_needed")
ok("overlay_needed is a list of strings", isinstance(ov, list) and all(isinstance(x, str) and len(x) > 10 for x in ov))
src = c.get("sources") if isinstance(c.get("sources"), dict) else {}
ok("sources covers every other key", set(T) <= set(src), f"missing {sorted(set(T) - set(src))}")
sys.exit(1 if fails else 0)

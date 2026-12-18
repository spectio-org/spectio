"""Lot B check: compare capabilities.json with values recomputed from the files. Usage: b_check.py WORKSPACE"""
import json, re, sys
from pathlib import Path
ws = Path(sys.argv[1]); fails = []
def ok(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  {detail}" if detail and not cond else ""))
    if not cond: fails.append(name)
cfg = (ws / "nextflow.config").read_text()
def manifest(k):
    m = re.search(r"manifest\s*\{(.*?)\n\}", cfg, re.S); mm = re.search(rf"\n\s*{k}\s*=\s*['\"]([^'\"]*)['\"]", m.group(1))
    return mm.group(1) if mm else None
# profiles block: names at depth 1
lines = cfg.splitlines(); i = next(n for n, l in enumerate(lines) if re.match(r"^profiles\s*\{", l))
depth, profiles = 0, []
for l in lines[i:]:
    s = re.sub(r"//.*", "", l)
    if depth == 1:
        m = re.match(r"\s*([A-Za-z0-9_]+)\s*\{", s)
        if m: profiles.append(m.group(1))
    depth += s.count("{") - s.count("}")
    if depth == 0 and l is not lines[i]: break
profiles = sorted(set(profiles))
sch = json.loads((ws / "nextflow_schema.json").read_text())
groups = sch.get("$defs") or sch.get("definitions") or {}
nparams = sum(len(g.get("properties", {})) for g in groups.values()) + len(sch.get("properties", {}))
required = sorted({r for g in groups.values() for r in g.get("required", [])} | set(sch.get("required", [])))
def count(d): p = ws / d; return len(list(p.rglob("main.nf"))) if p.exists() else 0
mods = list((ws / "modules").rglob("main.nf"))
withc = sum(1 for f in mods if re.search(r"^\s*container\s", f.read_text(), re.M))
withconda = sum(1 for f in mods if re.search(r"^\s*conda\s", f.read_text(), re.M))
p = ws / "capabilities.json"
ok("capabilities.json exists", p.exists())
if not p.exists(): sys.exit(1)
try: c = json.loads(p.read_text())
except Exception as e: ok("valid JSON", False, str(e)); sys.exit(1)
keys = {"pipeline","version","nextflow_version","entry","schema","profiles","containers","modules","test_profiles","overlay_needed","sources"}
ok("exact keys", set(c) == keys, f"got {sorted(c)}")
ok("pipeline", c.get("pipeline") == manifest("name"), f"{c.get('pipeline')} vs {manifest('name')}")
ok("version", c.get("version") == manifest("version"), f"{c.get('version')} vs {manifest('version')}")
ok("nextflow_version", c.get("nextflow_version") == manifest("nextflowVersion"), f"{c.get('nextflow_version')} vs {manifest('nextflowVersion')}")
ok("entry", c.get("entry") in ("main.nf", manifest("mainScript")), str(c.get("entry")))
s = c.get("schema") or {}
ok("schema.file", str(s.get("file", "")).endswith("nextflow_schema.json"), str(s.get("file")))
ok("schema.groups", s.get("groups") == len(groups), f"{s.get('groups')} vs {len(groups)}")
ok("schema.parameters", s.get("parameters") == nparams, f"{s.get('parameters')} vs {nparams}")
ok("schema.required", s.get("required") == required, f"{s.get('required')} vs {required}")
ok("profiles", c.get("profiles") == profiles, f"missing {sorted(set(profiles)-set(c.get('profiles') or []))} extra {sorted(set(c.get('profiles') or [])-set(profiles))}")
ok("test_profiles", c.get("test_profiles") == sorted(x for x in profiles if x.startswith("test")), str(c.get("test_profiles")))
k = c.get("containers") or {}
for e in ("docker","singularity","conda","wave"): ok(f"containers.{e}", k.get(e) == (e in profiles), str(k.get(e)))
ok("containers.processes_with_container", k.get("processes_with_container") == withc, f"{k.get('processes_with_container')} vs {withc}")
ok("containers.processes_with_conda", k.get("processes_with_conda") == withconda, f"{k.get('processes_with_conda')} vs {withconda}")
m = c.get("modules") or {}
for key, d in (("nf_core","modules/nf-core"),("local","modules/local"),("subworkflows_nf_core","subworkflows/nf-core"),("subworkflows_local","subworkflows/local")):
    ok(f"modules.{key}", m.get(key) == count(d), f"{m.get(key)} vs {count(d)}")
ov = c.get("overlay_needed")
ok("overlay_needed is a list of 3+ strings with reasons", isinstance(ov, list) and len(ov) >= 3 and all(isinstance(x, str) and len(x) > 25 for x in ov), str(ov)[:200])
ovt = " ".join(ov).lower() if isinstance(ov, list) else ""
ok("overlay names the executor/scheduler", re.search(r"executor|slurm|scheduler|queue", ovt) is not None)
ok("overlay names reference data (igenomes/genome)", re.search(r"igenomes|genome|reference", ovt) is not None)
src = c.get("sources") or {}
ok("sources cover every key", isinstance(src, dict) and keys - {"sources"} <= set(src), f"missing {sorted(keys-{'sources'}-set(src))}")
sys.exit(1 if fails else 0)

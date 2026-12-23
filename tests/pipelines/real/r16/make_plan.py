"""Write plan.yaml of round 16: candidates.yaml in its order, then the rows carried from r15."""
import yaml
from pathlib import Path

here = Path(__file__).resolve().parent
old = {r["n"]: r for r in yaml.safe_load((here.parent / "r15/plan.yaml").read_text())["plan"]}
plan = [old[21]]  # first: the libcrypt.so.1 fix is tried on this row
for n, c in enumerate(yaml.safe_load((here / "candidates.yaml").read_text())["candidates"], 214):
    row = {"n": n, "kind": "pipeline", **{k: c[k] for k in (
        "engine", "location", "version", "software", "directory", "engine_version", "why")}}
    row["args"] = f"--configfile {c['configfile']}"
    if " upstream " in f" {c['args']} ":
        row |= {"kind": "rule", "rule": "upstream"}
    plan.append(row)
plan += [old[n] for n in (42, 113, 11, 29)]
(here / "plan.yaml").write_text(yaml.safe_dump({"plan": plan}, sort_keys=False, width=100))

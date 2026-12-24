"""Write plan.json of round 19: rows 278 to 295 of r18/candidates.yaml, then the nanostring rerun."""
import json
from pathlib import Path

import yaml

here = Path(__file__).resolve().parent
plan = []
for n, c in enumerate(yaml.safe_load((here.parent / "r18" / "candidates.yaml").read_text())["candidates"], 267):
    plan.append({"n": n, "kind": "pipeline", "engine": c["engine"], "location": c["location"],
                 "version": c["version"], "software": "apptainer",
                 "test_profile": ",".join(c["profiles"])})
# rerun of row 271: its image pull ended at apptainer.pullTimeout (20 min)
rerun = dict(next(e for e in plan if e["n"] == 271), config_base="nfconfig-slowpull")
(here / "plan.json").write_text(json.dumps([e for e in plan if e["n"] >= 278] + [rerun]) + "\n")

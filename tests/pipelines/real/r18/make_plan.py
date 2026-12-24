"""Write plan.json of round 18: candidates.yaml in its order (rows from 267)."""
import json
from pathlib import Path

import yaml

here = Path(__file__).resolve().parent
plan = []
for n, c in enumerate(yaml.safe_load((here / "candidates.yaml").read_text())["candidates"], 267):
    plan.append({"n": n, "kind": "pipeline", "engine": c["engine"], "location": c["location"],
                 "version": c["version"], "software": "apptainer",
                 "test_profile": ",".join(c["profiles"])})
(here / "plan.json").write_text(json.dumps(plan) + "\n")

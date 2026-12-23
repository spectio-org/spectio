"""Write pass2.json: the rows of pass 1 that have a launch-side workaround."""
import json
import subprocess
from pathlib import Path

import yaml

here = Path(__file__).resolve().parent
plan = {r["n"]: r for r in yaml.safe_load((here / "plan.yaml").read_text())["plan"]}
versions = yaml.safe_load(subprocess.run(
    ["gh", "api", "-H", "Accept: application/vnd.github.raw",
     "repos/altintasali/GTFforge/contents/workflow/default-config/versions.yaml?ref=v0.1.0"],
    capture_output=True, text=True, check=True).stdout)
rows = [
    plan[244] | {"set_resources": {"genomics_db_import": {"mem_mib": 8192}}},  # OOM at its own mem_mb=200
    plan[245] | {"params": versions},  # Spectio checks the params schema without the Snakefile's configfile
    plan[250] | {"engine_version": "9.27.2"},  # 9.16.1 has no Workflow.config_args
    plan[248] | {"set_resources": {r: {"mem_mib": 8192} for r in  # the rules ask mem_mb=4
                 ("filter_reformat_hmm_tbl_to_bed_w_thr", "humas_hmmer_analysis")}},
]
(here / "pass2.json").write_text(json.dumps(rows) + "\n")

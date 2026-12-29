#!/usr/bin/env python3
"""Records the spool and the rule list of each pipeline here with a real Snakemake and Spectio's
logger plugin, for `packages/spectio-server/tests/api/test_quality_shapes.py`. Run it again after
changing a pipeline:

  uv run --no-project --with snakemake==9.27.1 --with pydantic python \\
      tests/pipelines/synthetic/quality/record.py
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
OUT = REPO / "tests" / "fixtures" / "engine-events" / "quality"
PATHS = [
    REPO / "engine-bridges" / "snakemake-logger-plugin-spectio",
    REPO / "packages" / "spectio-sdk" / "src",
]
RUN = "run_01K8T2F1XTVRES000000000000"
LAUNCH_PARAMS = {"launch_params": {"samples": "other.tsv"}}


def record(shape: Path, tmp: Path) -> None:
    pipeline, launch = tmp / "repo", tmp / "launch"
    shutil.copytree(shape, pipeline)
    (launch / ".spectio").mkdir(mode=0o700, parents=True)
    env = {k: v for k, v in os.environ.items() if not k.startswith("SPECTIO_")}
    env |= {
        "PYTHONPATH": os.pathsep.join(map(str, PATHS)),
        "SPECTIO_RUN_ID": RUN,
        "SPECTIO_LAUNCH_N": "1",
        "SPECTIO_SPOOL_DIR": str(launch / ".spectio" / "events"),
    }
    cmd = [sys.executable, "-m", "snakemake", "-s", str(pipeline / "Snakefile")]
    cmd += ["--directory", str(pipeline), "--cores", "1", "--logger", "spectio"]
    if params := LAUNCH_PARAMS.get(shape.name):
        (launch / ".spectio" / "params.json").write_text(json.dumps(params))
        cmd += ["--configfile", str(launch / ".spectio" / "params.json")]
    # what the head writes to `.spectio/rules.txt`, before the run
    plain = [a for a in cmd if a not in ("--logger", "spectio")] + ["--list-rules"]
    listed = subprocess.run(
        plain, cwd=pipeline, env=env, check=True, capture_output=True, text=True
    )
    subprocess.run(cmd, cwd=pipeline, env=env, check=True, capture_output=True)
    lines = []
    for f in sorted((launch / ".spectio" / "events").glob("*.jsonl")):
        for line in f.read_text().splitlines():
            event = json.loads(line)
            if event["type"] == "snakemake.log":
                continue
            if event["type"] == "snakemake.workflow_started":
                event["data"] |= {"host": "<host>", "user": "<user>"}
            lines.append(json.dumps(event, ensure_ascii=False))
    text = "\n".join(lines) + "\n"
    for path, name in ((pipeline, "<repo>"), (launch, "<launch>"), (tmp, "<tmp>")):
        text = text.replace(str(path), name)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{shape.name}.spool.jsonl").write_text(text)
    (OUT / f"{shape.name}.rules.txt").write_text(listed.stdout)


if __name__ == "__main__":
    for shape in sorted(p for p in HERE.iterdir() if (p / "Snakefile").is_file()):
        with tempfile.TemporaryDirectory() as tmp:
            record(shape, Path(tmp).resolve())

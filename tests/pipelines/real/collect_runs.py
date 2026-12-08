#!/usr/bin/env python3
"""The T1 matrix rows of runs a Spectio server already holds, read with GET /api/v1/runs/{id}.

  python3 collect_runs.py --server http://127.0.0.1:8091 --server-key KEY run_01... run_01...

via_spectio.py launches and follows; this reads what the server recorded afterwards (the end
state, the duration from `started_at` to `ended_at`, the task counts, the failure), so a run that
was resumed, or whose driver lost the connection, still has its row. One row per run ID, in the
order given, printed as a Markdown table (and as JSON with --json). The failure class is not
stored by the server: pass it with `RUN_ID=class` (for example `run_01...=site`).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import via_spectio as v  # noqa: E402


def seconds(detail: dict) -> int | None:
    """Wall time of the run's last attempt: started_at to ended_at."""
    start, end = detail.get("started_at"), detail.get("ended_at")
    if not start or not end:
        return None
    return round((datetime.fromisoformat(end) - datetime.fromisoformat(start)).total_seconds())


def row_of(detail: dict, failure_class: str = "") -> dict:
    wf = detail.get("workflow") or {}
    env = detail.get("environment") or {}
    profiles = detail.get("profiles") or []
    software = next(
        (p for p in profiles if p in ("conda", "apptainer", "singularity", "docker")),
        "/".join(env.get("software") or []),
    )
    tasks = (detail.get("summary") or {}).get("tasks") or {}
    return {
        "engine": wf.get("engine"),
        "pipeline": wf.get("name"),
        "source": str(wf.get("location", "")).removeprefix("https://").removesuffix(".git"),
        "revision": wf.get("revision"),
        "software": software,
        "executor": env.get("name"),
        "result": detail.get("state"),
        "run_id": detail.get("id"),
        "seconds": seconds(detail),
        "tasks": tasks.get("total"),
        "task_counts": detail.get("task_counts") or {},
        "failure": v.failure_summary(detail),
        "class": failure_class,
        "resumed_from": detail.get("parent_run_id"),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--server", required=True)
    ap.add_argument("--server-key", default=os.environ.get("SPECTIO_SERVER_KEY"))
    ap.add_argument("--json", action="store_true")
    ap.add_argument("runs", nargs="+", help="RUN_ID or RUN_ID=failure-class")
    args = ap.parse_args(argv)
    if not args.server_key:
        sys.exit("give --server-key or SPECTIO_SERVER_KEY")
    api = v.Api(args.server)
    v.sign_in(api, "spectio", args.server_key)
    rows = []
    for item in args.runs:
        run_id, _, cls = item.partition("=")
        status, detail, _ = api.call("GET", f"{v.PROBLEMS}/runs/{run_id}")
        if status != 200 or not isinstance(detail, dict):
            sys.exit(f"{run_id}: {v.problem_summary(status, detail)}")
        rows.append(row_of(detail, cls))
    if args.json:
        print(json.dumps(rows, indent=2))
        return 0
    cols = ("engine", "pipeline", "software", "executor", "result", "seconds", "tasks", "run_id")
    print("| " + " | ".join((*cols, "class", "failure")) + " |")
    print("|" + "---|" * (len(cols) + 2))
    for r in rows:
        cells = [str(r.get(c) if r.get(c) is not None else "") for c in (*cols, "class", "failure")]
        print("| " + " | ".join(c.replace("|", "\\|").replace("\n", " ") for c in cells) + " |")
    return 0


if __name__ == "__main__":
    sys.exit(main())

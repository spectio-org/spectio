#!/usr/bin/env python3
"""Run the rows of tests/pipelines/real/r18/plan.yaml through a Spectio server's HTTP API.

  uv run --with pyyaml python3 -c "import yaml,json,sys; json.dump(yaml.safe_load(open('plan.yaml'))['plan'], open('plan.json','w'))"
  python3 drive_plan.py --socket /tmp/spectio-NNN/spectio.sock --key-file /tmp/spectio-NNN/server.key \
      --plan plan.json --out results.jsonl --workers 5 --stop-after-h 4 --stop-greens 16

Stdlib only (it runs on login1). One worker thread per live run, at most --workers at once; no row
is started after --stop-after-h hours, rows already running are followed to their end. Every
finished row is appended to --out as one JSON line (n, kind, location, run_id, state, seconds,
failure). The launch body per kind follows api-and-data-model.md section 5.10:
  - Nextflow pipeline: Git location + tag, engine profiles from `test_profile`, params outdir.
  - Nextflow module: registry name + `target {kind: module, version}`, the plan's params.
  - Snakemake pipeline or rule: `workdir` from the plan's directory (omitted for '.'),
    `params_file` from `--configfile`, `main_script` from `--snakefile`, `workflow_profile` from
    `--workflow-profile`, `target` for a rule.
"""

from __future__ import annotations

import argparse
import json
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
import via_spectio as v  # noqa: E402


def option(args: str, flag: str) -> str | None:
    toks = args.split()
    return toks[toks.index(flag) + 1] if flag in toks else None


def body_of(e: dict, mem_mib: int = 0) -> dict:
    sw = e["software"]
    profile = {"apptainer": "ds-apptainer-el10", "conda": "ds-conda-el10"}[sw]
    name = f"r18-{e['n']:02d}-{e['location'].split('/')[-1]}"[:60]
    body: dict = {"name": name, "execution_profile": e.get("profile", profile)}
    if e.get("engine_version"):  # api section 5.14
        body["engine_version"] = e["engine_version"]
    if e["engine"] == "nextflow" and e["kind"] == "module":
        body["workflow"] = {"location": e["location"], "engine": "nextflow"}
        body["target"] = {"kind": "module", "version": e["version"]}
        body["params"] = e["params"]
        return body
    git = f"https://github.com/{e['location']}.git"
    wf = {"location": git, "revision": e["version"], "engine": e["engine"]}
    body["workflow"] = wf
    if e["engine"] == "nextflow":
        body["profiles"] = e["test_profile"].split(",")
        # an empty local nfcore_custom.config: the head JVM's first TLS fetch from GitHub times out on a slow /scratch
        body["params"] = {"outdir": "results", "custom_config_base": str(HERE / "nfconfig")}
        return body
    args = e["args"]
    directory = e["directory"]
    if directory not in ("", "."):
        wf["workdir"] = directory
    if (cfg := option(args, "--configfile")) is not None:
        wf["params_file"] = cfg
    if (smk := option(args, "--snakefile")) is not None:
        wf["main_script"] = smk
    if (prof := option(args, "--workflow-profile")) is not None:
        wf["workflow_profile"] = prof  # api section 5.6, root-relative
    body["params"] = e.get("params", {})
    if mem_mib:  # Snakemake's own default is 1 GB a job, which kills fastp and multiqc
        body["default_resources"] = {"mem_mib": mem_mib}
    if e.get("set_resources"):  # api section 5.7, Snakemake only: {rule: {mem_mib, time_min}}
        body["set_resources"] = e["set_resources"]
    if e["kind"] == "rule":
        body["target"] = {"kind": "rule", "name": e["rule"]}
    return body


def run_row(api: v.Api, e: dict, timeout: float, out: Path, lock: threading.Lock, mem_mib: int = 0) -> None:
    body = body_of(e, mem_mib)
    t0 = time.monotonic()
    row = {"n": e["n"], "kind": e["kind"], "engine": e["engine"], "location": e["location"],
           "version": e["version"], "engine_version": e.get("engine_version"), "run_id": None, "state": "launch-refused", "failure": None}
    status, doc, _ = api.call("POST", f"{v.PROBLEMS}/runs", body, timeout=v.SLOW_S)
    if status in (201, 202) and isinstance(doc, dict):
        row["run_id"] = str(doc.get("id"))
        detail, how = v.follow(api, row["run_id"], body["name"], timeout, 20.0)
        row["state"] = how if how in ("error", "timeout") else detail.get("state", "error")
        row["failure"] = v.failure_summary(detail)
    else:
        row["failure"] = v.problem_summary(status, doc)
    row["seconds"] = round(time.monotonic() - t0)
    with lock, out.open("a") as fh:
        fh.write(json.dumps(row) + "\n")
    print(f"{row['state']:10s} n={e['n']:2d} {e['location']} {row['seconds']}s {row['run_id']}", flush=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--socket", required=True)
    ap.add_argument("--key-file", required=True)
    ap.add_argument("--plan", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--port", type=int, default=8091)
    ap.add_argument("--workers", type=int, default=5)
    ap.add_argument("--stop-after-h", type=float, default=4.0)
    ap.add_argument("--timeout-h", type=float, default=5.0)
    ap.add_argument("--skip", default="")
    ap.add_argument("--only", default="")
    ap.add_argument("--default-mem-mib", type=int, default=0)
    ap.add_argument("--stop-greens", type=int, default=0)  # start no row once --out holds this many
    a = ap.parse_args()
    plan = json.loads(Path(a.plan).read_text())
    skip = {int(x) for x in a.skip.split(",") if x}
    only = {int(x) for x in a.only.split(",") if x}
    todo = [e for e in plan if e["n"] not in skip and (not only or e["n"] in only)]
    api = v.Api(socket_path=a.socket, port=a.port)
    v.sign_in(api, "spectio", Path(a.key_file).read_text().strip())
    out, lock, deadline = Path(a.out), threading.Lock(), time.monotonic() + a.stop_after_h * 3600
    queue, qlock = list(todo), threading.Lock()

    def worker() -> None:
        while time.monotonic() < deadline:
            with qlock:
                green = out.read_text().count('"state": "succeeded"') if out.exists() else 0
                if not queue or (a.stop_greens and green >= a.stop_greens):
                    return
                e = queue.pop(0)
            try:
                run_row(api, e, a.timeout_h * 3600, out, lock, a.default_mem_mib)
            except Exception as exc:  # one row never stops the others
                print(f"ERROR n={e['n']}: {exc!r}", flush=True)
            time.sleep(15)  # launches are spread, so pulls do not start in one second

    threads = [threading.Thread(target=worker) for _ in range(a.workers)]
    for i, t in enumerate(threads):
        t.start()
        time.sleep(20 * (i + 1) if i < 3 else 5)
    for t in threads:
        t.join()
    print(f"driver done; {len(queue)} rows not started", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

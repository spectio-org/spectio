#!/usr/bin/env python3
"""Drive the launch values of the corpus round plans (r20 and later) through POST /runs.

  python3 drive_plan.py --plan tests/pipelines/real/r22/plan.yaml --socket /tmp/spectio-NNN/spectio.sock \
      --key-file /tmp/spectio-NNN/server.key --out rounds/r22.jsonl --workers 5 --stop-after-h 8 \
      --data /scratch/lot/data --checkouts /scratch/lot/checkouts --config-dir /home/me/r22-config
  python3 drive_plan.py --plan tests/pipelines/real/r22/plan.yaml --dry-run

The plan is a YAML file whose `plan:` list holds the rows (the same content as JSON works too;
PyYAML is imported only when the file is not JSON, and its absence names the one uv command that
converts it). Everything is checked before anything is launched: a key or an args flag this
driver cannot map stops it with the row's n and location.

Every row becomes one launch body (api-and-data-model.md §5.6, §5.7, §5.14):
  - workflow: https://github.com/<location>.git, `version` as revision, `engine`.
  - Nextflow: `test_profile` -> profiles; `config` (full text) written under --config-dir as
    r<wave>-<n:02d>.config and sent as `config_file` (the directory must be under the account's
    home or the pipeline, api §5.7); `env.NXF_SYNTAX_PARSER` -> workflow.nxf_syntax_parser;
    `process_overrides` as sent. As in rounds 18 and 19, params also get outdir=results and
    custom_config_base=<this folder>/nfconfig (an empty nfcore_custom.config, made at a live
    run); the row's own `params` win.
  - Snakemake: `config` (mapping) then `params` -> params; `set_resources` and
    `engine_packages` as sent; `args`: --snakefile -> workflow.main_script,
    --configfile -> workflow.params_file, --workflow-profile -> workflow.workflow_profile,
    --directory and the `directory` key -> workflow.workdir (`.` and "" omitted).
  - `kind: module`, Nextflow: `location` is the registry name (nf-core/samtools/sort) and `version`
    the registry version; the body has `target: {kind: module, version}` and the row's `params`
    only (no outdir, no custom_config_base: a module run takes no config file, api §5.10). The
    server needs [features] single_target.
  - `kind: module`, Snakemake: a wrapper's own test, launched as a pipeline from the wrapper
    repository (`location` snakemake/snakemake-wrappers, `version` a release tag): args
    --snakefile <wrapper>/test/Snakefile, `directory` <wrapper>/test, `targets` ->
    workflow.targets (the files upstream's test_wrappers.py asks for). The test Snakefiles say
    `wrapper: "master/<wrapper>"`: to run the release's wrapper code, the server needs
    SPECTIO_ENGINES_EXTRA_ARGS_SNAKEMAKE="--wrapper-prefix file://<dir>/", <dir>/master being a
    checkout of `version` (as test_wrappers.py does) [to be validated by a run].
  - A module's result line carries `module` (the registry name or the wrapper path):
    history.jsonl keys it so, with `"kind": "module"` (greens.py).
  - Both engines: `environment` -> execution_profile (else ds-<software>-el10), `engine_version` as sent,
    `default_mem_mib` -> default_resources.mem_mib, after an args
    `--default-resources mem_mb=<n>` and before the --default-mem-mib fallback.
  - Args flags no API field can carry, all dropped here, never sent silently: --sdm (checked
    first: its value must equal the row's `software`, the execution profile sets the software,
    api §5.6); --cores and the row key `needs_cores` (default_resources.cpus is refused for
    Snakemake, api §5.7); --retries (Spectio runs its own retry doubling, api §5.7);
    --keep-going; --notemp; --all-temp; --max-threads. A --default-resources value other than
    mem_mb=<n> is unmapped and stops the driver.
  - Note-only keys, never sent: why, source, prepare, confidence, red_key, off_catalog, images,
    images_total, rerun, test_config (duplicates args --configfile), snakefile (duplicates
    args --snakefile), data (a note about new test data: files, bytes).
  - $DATA and $CHECKOUT in any string value come from --data and --checkouts; $CHECKOUT is
    <checkouts>/<location>, one folder per pipeline named by its owner/repo path.
  - `driver_timeout_s` replaces --timeout-h for its row. --second-try merges each row's
    `second_try` over the row (its keys win) and runs only rows that have one.
  - Rows of r22 share some n values (5, 42, inherited from earlier rounds): --only/--skip
    select every row with that n, and the run name carries the location so two runs of one n
    stay distinct.

Live runs: one worker thread per live run, at most --workers at once. Before a row starts, the
driver counts the live runs of the server itself (server_live: every page of GET /runs, whoever
launched them), its own rows already taken that have no run id yet, and the heads of the user's
other Spectio servers (others_live: they share the same limit); a count that cannot be read
starts nothing and is tried again after the same 60 s wait. No row starts after --stop-after-h
hours (rows already running are followed to their end), a STOP file next to this script stops
new rows, and every finished row is appended to --out as one JSON line (wave, n, kind, engine,
location, version, engine_version, run_id, state, failure, seconds).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
import via_spectio as v  # noqa: E402

CONFIG_BASE = HERE / "nfconfig"
REQUIRED = ("n", "wave", "kind", "engine", "location", "version", "software")
# The row keys of r20/r21/r22 that no launch value needs (each plan header names its own).
NOTE_KEYS = frozenset(
    {
        "slot", "off_catalog", "images", "images_total", "rerun",  # catalog metadata
        "source", "why", "prepare", "confidence", "red_key",  # provenance, instructions
        "test_config", "snakefile", "data",  # notes: duplicate --configfile / --snakefile, test data
    }
)
# The row keys this driver maps to the launch body or its behaviour.
LAUNCH_KEYS = frozenset(
    {
        "n", "wave", "kind", "engine", "location", "version", "software", "args", "directory",
        "test_profile", "params", "config", "env", "engine_version", "engine_packages",
        "environment", "default_mem_mib", "set_resources", "process_overrides",
        "driver_timeout_s", "second_try", "needs_cores", "targets",
    }
)
# args flags mapped to workflow fields; --default-resources mem_mb=<n> maps to default_resources.
MAPPED_FLAGS = ("--snakefile", "--configfile", "--workflow-profile", "--directory")
# args flags dropped (the docstring says what happens to each).
DROPPED_FLAGS = (
    "--sdm", "--cores", "--retries", "--keep-going", "--notemp", "--all-temp", "--max-threads",
)
VALUE_FLAGS = set(MAPPED_FLAGS) | {"--sdm", "--cores", "--retries", "--max-threads",
                                   "--default-resources"}
BARE_FLAGS = {"--keep-going", "--notemp", "--all-temp"}
KNOWN_FLAGS = VALUE_FLAGS | BARE_FLAGS


def option(args: str, flag: str) -> str | None:
    toks = args.split()
    return toks[toks.index(flag) + 1] if flag in toks else None


def load_plan(path: str) -> list[dict]:
    """The `plan:` list of a round's plan.yaml; the same content as JSON works too. PyYAML is
    imported only when the file is not JSON: it may be missing on the login node."""
    text = Path(path).read_text()
    try:
        doc = json.loads(text)
    except ValueError:
        try:
            import yaml  # the plans are YAML; only the JSON fallback runs without it
        except ImportError:
            raise SystemExit(
                f"{path}: not JSON, and PyYAML is missing here. Convert it once:\n"
                f"  uv run --no-project --with pyyaml python3 -c 'import json,sys,yaml; "
                f"json.dump(yaml.safe_load(open(sys.argv[1])), open(sys.argv[2], \"w\"))'"
                f" {path} {path}.json\n"
                f"then pass {path}.json."
            ) from None
        doc = yaml.safe_load(text)
    plan = doc.get("plan") if isinstance(doc, dict) else doc
    if not isinstance(plan, list):
        raise SystemExit(f"{path}: no plan: list in it")
    return plan


def sub(value: object, e: dict, data: str | None, checkouts: str | None) -> object:
    """$DATA and $CHECKOUT in every string value, from --data and --checkouts; $CHECKOUT is
    <checkouts>/<location>, one folder per pipeline by its owner/repo path."""
    if isinstance(value, str):
        if data:
            value = value.replace("$DATA", data)
        if checkouts:
            value = value.replace("$CHECKOUT", f"{checkouts.rstrip('/')}/{e['location']}")
        return value
    if isinstance(value, dict):
        return {k: sub(v, e, data, checkouts) for k, v in value.items()}
    if isinstance(value, list):
        return [sub(v, e, data, checkouts) for v in value]
    return value


def placeholders(value: object, path: str = "row") -> list[str]:
    """The places a $DATA/$CHECKOUT is still literal: --data/--checkouts was not given."""
    if isinstance(value, str) and ("$DATA" in value or "$CHECKOUT" in value):
        return [path]
    if isinstance(value, dict):
        return [p for k, v in value.items() for p in placeholders(v, f"{path}.{k}")]
    if isinstance(value, list):
        return [p for i, v in enumerate(value) for p in placeholders(v, f"{path}[{i}]")]
    return []


def rows_of(
    plan: list[dict], only: set[int], skip: set[int], second: bool,
    data: str | None, checkouts: str | None,
) -> list[dict]:
    """The rows to drive, in plan order, with $DATA/$CHECKOUT replaced. With --second-try only
    the rows with `second_try`, its keys merged over the row's."""
    out = []
    for row in plan:
        if row.get("n") in skip or (only and row.get("n") not in only):
            continue
        if second and not row.get("second_try"):
            continue
        e = {**row, **row["second_try"]} if second else row
        out.append(sub(e, e, data, checkouts))
    return out


def module_of(e: dict) -> str:
    """What a module row runs: the registry name (Nextflow) or the wrapper path (Snakemake)."""
    if e["engine"] == "nextflow":
        return e["location"]
    return str(e.get("directory", "")).removesuffix("/test")


def name_of(e: dict) -> str:
    last = e["location"].rsplit("/", 1)[-1]
    if e.get("kind") == "module":  # samtools/sort and picard/sort are two modules
        last = "-".join(module_of(e).split("/")[1:]) or last
    return f"r{e['wave']}-{e['n']:02d}-{last}"[:60]


def config_path(e: dict, config_dir: str | None) -> Path:
    """Where a Nextflow row's `config` text is written: <config-dir>/r<wave>-<n:02d>.config."""
    return Path(config_dir or "<config-dir>") / f"r{e['wave']}-{e['n']:02d}.config"


def mem_of(e: dict, args: str, cli_mib: int) -> int:
    """default_resources.mem_mib: the args' --default-resources mem_mb=<n>, else the row's
    `default_mem_mib`, else --default-mem-mib."""
    dr = option(args, "--default-resources")
    if dr and dr.startswith("mem_mb="):
        return int(dr[len("mem_mb="):])
    return int(e.get("default_mem_mib") or cli_mib or 0)


def row_timeout(e: dict, timeout_h: float) -> float:
    """The follow timeout of one row: `driver_timeout_s` when it has one, else --timeout-h."""
    return float(e.get("driver_timeout_s") or timeout_h * 3600)


def body_of(e: dict, mem_mib: int = 0, config_dir: str | None = None) -> dict:
    """The POST /runs body of one plan row (api §5.6, §5.7, §5.14); $DATA/$CHECKOUT are already
    replaced in `e` by rows_of."""
    if e.get("kind") == "module" and e["engine"] == "nextflow":
        return _module_body(e, mem_mib)
    wf: dict = {
        "location": f"https://github.com/{e['location']}.git",
        "revision": e["version"],
        "engine": e["engine"],
    }
    body: dict = {"name": name_of(e), "workflow": wf}
    args = str(e.get("args") or "")
    if e["engine"] == "nextflow":
        if e.get("test_profile"):
            body["profiles"] = e["test_profile"].split(",")
        if e.get("env"):
            wf["nxf_syntax_parser"] = e["env"]["NXF_SYNTAX_PARSER"]
        if e.get("config"):  # full text; run_row writes it under --config-dir first
            body["config_file"] = str(config_path(e, config_dir))
        # as rounds 18 and 19: no nf-core test profile sets outdir, and an empty local
        # nfcore_custom.config spares the head JVM a TLS fetch that times out on a slow /scratch
        body["params"] = {
            "outdir": "results",
            "custom_config_base": str(CONFIG_BASE),
            **(e.get("params") or {}),
        }
    else:  # snakemake
        directory = str(e.get("directory") or "")
        if (d := option(args, "--directory")) is not None:
            directory = d
        if directory not in ("", "."):
            wf["workdir"] = directory
        for flag, field in (
            ("--configfile", "params_file"),
            ("--snakefile", "main_script"),
            ("--workflow-profile", "workflow_profile"),
        ):
            if (val := option(args, flag)) is not None:
                wf[field] = val
        if e.get("targets"):
            wf["targets"] = e["targets"]
        params = dict(e.get("config") or {})  # api §5.6: the mapping is launch config
        params.update(e.get("params") or {})
        body["params"] = params
    return _launch_values(e, body, args, mem_mib)


def _module_body(e: dict, mem_mib: int) -> dict:
    """A Nextflow module run (api §5.10): the registry name and version, the module's inputs."""
    body = {
        "name": name_of(e),
        "workflow": {"location": e["location"], "engine": "nextflow"},
        "target": {"kind": "module", "version": e["version"]},
        "params": e.get("params") or {},
    }
    return _launch_values(e, body, "", mem_mib)


def _launch_values(e: dict, body: dict, args: str, mem_mib: int) -> dict:
    """The values every body takes: compute, engine version, resources."""
    # as round 19: the profile follows the row's software unless the row names one
    body["execution_profile"] = e.get("environment") or f"ds-{e['software']}-el10"
    if e.get("engine_version"):
        body["engine_version"] = e["engine_version"]
    if e.get("process_overrides"):
        body["process_overrides"] = e["process_overrides"]
    if e.get("set_resources"):
        body["set_resources"] = e["set_resources"]
    if e.get("engine_packages"):
        body["engine_packages"] = e["engine_packages"]
    if mem := mem_of(e, args, mem_mib):
        body["default_resources"] = {"mem_mib": mem}
    return body


def write_config(e: dict, config_dir: str | None) -> Path:
    """A Nextflow row's `config` text under --config-dir, as its config_file names."""
    path = config_path(e, config_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(e["config"])
    return path


def flag_problems(e: dict, where: str) -> list[str]:
    """One message per args token this driver cannot map or that disagrees with the row."""
    errs: list[str] = []
    toks = str(e.get("args") or "").split()
    i = 0
    while i < len(toks):
        tok = toks[i]
        i += 1
        if not tok.startswith("--"):
            errs.append(f"{where}: args token {tok!r} is not a flag of this driver")
            continue
        if tok in BARE_FLAGS:
            continue
        if tok not in KNOWN_FLAGS:
            errs.append(f"{where}: args flag {tok} is not mapped")
            continue
        if i < len(toks) and not toks[i].startswith("--"):
            value = toks[i]
            i += 1
        else:
            errs.append(f"{where}: args flag {tok} has no value")
            continue
        if tok == "--sdm" and value != e.get("software"):
            errs.append(f"{where}: --sdm {value} but software is {e.get('software')!r}")
        if tok == "--default-resources" and not re.fullmatch(r"mem_mb=[0-9]+", value):
            errs.append(f"{where}: --default-resources {value!r} is not mem_mb=<MiB>")
    return errs


def problems(rows: list[dict]) -> list[str]:
    """One message per row this driver cannot launch; every row is checked before any launch."""
    errs: list[str] = []
    for e in rows:
        where = f"n={e.get('n')} {e.get('location', '?')}"
        for key in REQUIRED:
            if e.get(key) in (None, ""):
                errs.append(f"{where}: key {key} is missing")
        for key in e:
            if key not in LAUNCH_KEYS and key not in NOTE_KEYS:
                errs.append(f"{where}: key {key!r} is not mapped")
        engine = e.get("engine")
        if e.get("kind") not in (None, "pipeline", "module"):
            errs.append(f"{where}: kind {e.get('kind')!r} is not mapped (only 'pipeline', 'module')")
        if e.get("kind") == "module" and engine == "nextflow":
            for key in ("test_profile", "config", "env", "args", "directory", "targets"):
                if e.get(key):
                    errs.append(f"{where}: key {key!r} is not mapped on a Nextflow module")
        if engine not in (None, "nextflow", "snakemake"):
            errs.append(f"{where}: engine {engine!r} is not mapped")
        if (cfg := e.get("config")) is not None:
            if engine == "nextflow" and not isinstance(cfg, str):
                errs.append(f"{where}: config is not the text of an overlay config file")
            if engine == "snakemake" and not isinstance(cfg, dict):
                errs.append(f"{where}: config is not a mapping of params")
        if (env := e.get("env")) is not None:
            extra = sorted(set(env) - {"NXF_SYNTAX_PARSER"})
            if engine != "nextflow":
                errs.append(f"{where}: env is only mapped on a Nextflow row")
            elif extra:
                errs.append(f"{where}: env key {extra[0]!r} is not mapped (only NXF_SYNTAX_PARSER)")
        errs.extend(flag_problems(e, where))
    return errs


def others_live() -> int:
    """Live run heads of the other Spectio servers of this user (all share the --workers limit)."""
    ps = subprocess.run(["ps", "-u", str(os.getuid()), "-o", "args="], capture_output=True, text=True, check=True)
    heads = {l for l in ps.stdout.splitlines() if l.endswith("/.spectio/head.sh") and "spectio-t1/" not in l}
    return len(heads)


# The server's live run states (packages/spectio-server, store/schema.py RUN_STATES): every
# state that is not an end state (v.ENDED: succeeded, failed, cancelled) is live.
LIVE_STATES = ("preparing", "queued", "running", "pausing", "paused", "awaiting_review",
               "cancelling")


def server_live(api: v.Api) -> int:
    """The runs of the server that are not in an end state, every page of GET /runs read,
    whoever launched them. A transport error, a status other than 200 or an unexpected body
    raises ApiError: a read that fails never counts as an empty server."""
    live, cursor, seen = 0, None, set()
    while True:
        path = f"{v.PROBLEMS}/runs?limit=200&state={','.join(LIVE_STATES)}"
        if cursor is not None:
            path += f"&cursor={quote(cursor)}"
        status, doc, _ = api.call("GET", path)
        items = doc.get("items") if isinstance(doc, dict) else None
        if status != 200 or not isinstance(items, list):
            raise v.ApiError(f"GET {path}: {v.problem_summary(status, doc)}")
        for it in items:
            if not isinstance(it, dict) or not isinstance(it.get("state"), str):
                raise v.ApiError(f"GET {path}: a run of the list has no state: {it!r}")
            live += it["state"] not in v.ENDED
        cursor = doc.get("next")
        if cursor is None:
            return live
        if not isinstance(cursor, str) or cursor in seen:
            raise v.ApiError(f"GET {path}: page cursor {cursor!r} is not a new one")
        seen.add(cursor)


def may_start(api: v.Api, taken: int, others: int, workers: int) -> bool:
    """A row may start when the server's live runs plus this driver's rows already taken that
    have no run id yet plus the other servers' live heads stay under --workers. Reading the
    server can raise ApiError: the caller then starts nothing and retries."""
    return server_live(api) + taken + others < workers


def ensure_config_base() -> None:
    CONFIG_BASE.mkdir(exist_ok=True)
    (CONFIG_BASE / "nfcore_custom.config").touch()


def run_row(api: v.Api, e: dict, timeout: float, out: Path, lock: threading.Lock, a,
            taken: set, qlock: threading.Lock) -> None:
    if e["engine"] == "nextflow" and e.get("config"):
        write_config(e, a.config_dir)
    body = body_of(e, a.default_mem_mib, a.config_dir)
    t0 = time.monotonic()
    row = {"wave": e["wave"], "n": e["n"], "kind": e["kind"], "engine": e["engine"],
           "location": e["location"], "version": e["version"],
           "engine_version": e.get("engine_version"), "run_id": None,
           "state": "launch-refused", "failure": None}
    if e["kind"] == "module":
        row["module"] = module_of(e)
    status, doc, _ = api.call("POST", f"{v.PROBLEMS}/runs", body, timeout=v.SLOW_S)
    with qlock:  # the launch was answered, run id or refusal: the server's count has the row
        taken.discard(id(e))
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
    print(f"{row['state']:10s} n={e['n']:3d} {e['location']} {row['seconds']}s {row['run_id']}", flush=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--plan", required=True)
    ap.add_argument("--out", help="the results JSONL, one line per finished row")
    ap.add_argument("--socket")
    ap.add_argument("--key-file")
    ap.add_argument("--port", type=int, default=8091)
    ap.add_argument("--workers", type=int, default=5)
    ap.add_argument("--stop-after-h", type=float, default=4.0)
    ap.add_argument("--timeout-h", type=float, default=5.0)
    ap.add_argument("--skip", default="")
    ap.add_argument("--only", default="")
    ap.add_argument("--default-mem-mib", type=int, default=0)
    ap.add_argument("--stop-greens", type=int, default=0)  # start no row once --out holds this many
    ap.add_argument("--data", help="$DATA: the run lot's data folder")
    ap.add_argument("--checkouts", help="$CHECKOUT's parent: one folder per pipeline inside")
    ap.add_argument("--config-dir", help="where a Nextflow row's config text is written")
    ap.add_argument("--second-try", action="store_true",
                    help="run only rows with `second_try`, its keys merged over the row")
    ap.add_argument("--dry-run", action="store_true",
                    help="no server, no --socket/--key-file: one JSON line per row")
    a = ap.parse_args()
    plan = load_plan(a.plan)
    if errs := problems(plan):
        sys.exit("this plan has rows this driver cannot map:\n  " + "\n  ".join(errs))
    only = {int(x) for x in a.only.split(",") if x}
    skip = {int(x) for x in a.skip.split(",") if x}
    todo = rows_of(plan, only, skip, a.second_try, a.data, a.checkouts)
    if a.second_try and (errs := problems(todo)):
        sys.exit("these second_try rows cannot be mapped:\n  " + "\n  ".join(errs))
    if a.dry_run:
        for e in todo:
            print(json.dumps({
                "n": e["n"],
                "location": e["location"],
                "body": body_of(e, a.default_mem_mib, a.config_dir),
                "prepare": e.get("prepare"),
            }))
        return 0
    if not todo:
        sys.exit("nothing selected")
    if not a.out:
        sys.exit("--out is needed for a live run")
    if not a.socket or not a.key_file:
        sys.exit("--socket and --key-file are needed for a live run")
    if (need := [e for e in todo if e["engine"] == "nextflow" and e.get("config")]) and not a.config_dir:
        sys.exit(f"--config-dir is needed for the config text of {len(need)} rows (first n={need[0]['n']})")
    for e in todo:
        launch_keys = {k: e[k] for k in e if k in LAUNCH_KEYS}
        if left := placeholders(launch_keys):
            sys.exit(f"n={e['n']} {e['location']}: {', '.join(left)} still holds $DATA/$CHECKOUT:"
                     " give --data and --checkouts")
    ensure_config_base()
    api = v.Api(socket_path=a.socket, port=a.port)
    v.sign_in(api, "spectio", Path(a.key_file).read_text().strip())
    out, lock, deadline = Path(a.out), threading.Lock(), time.monotonic() + a.stop_after_h * 3600
    queue, qlock = list(todo), threading.Lock()

    taken: set[int] = set()  # this driver's rows already taken that have no run id yet

    def worker() -> None:
        while time.monotonic() < deadline:
            if (HERE / "STOP").exists():
                return
            with qlock:
                green = out.read_text().count('"state": "succeeded"') if out.exists() else 0
                if not queue or (a.stop_greens and green >= a.stop_greens):
                    return
                try:
                    start = may_start(api, len(taken), others_live(), a.workers)
                except Exception as exc:  # a failed count starts nothing; this worker lives on
                    start = None
                    print(f"live runs could not be counted: {exc!r}", flush=True)
                e = queue.pop(0) if start else None
                if e is not None:
                    taken.add(id(e))
            if e is None:  # the login node is full, or the live count could not be read
                time.sleep(60)
                continue
            try:
                run_row(api, e, row_timeout(e, a.timeout_h), out, lock, a, taken, qlock)
            except Exception as exc:  # one row never stops the others
                with qlock:
                    taken.discard(id(e))
                print(f"ERROR n={e['n']} {e['location']}: {exc!r}", flush=True)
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

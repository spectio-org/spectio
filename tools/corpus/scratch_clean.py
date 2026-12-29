#!/usr/bin/env python3
"""Free files on a scratch folder after corpus rounds (Thomas, 2026-12-27, inbox #277; valid until 2027-01-12).

It deletes two things only, under one corpus server's folder:
  - `runs/<run>/work` of ended runs whose result is in the repository;
  - conda environments that only such runs named, when no green pipeline and no kept one named them.
It keeps every `launch/`, the image cache, the test data, and anything it does not recognise. Each
environment's package list is saved before the environment goes.

1. In the repository: which runs are recorded, which pipelines are green, which ones queued plans still need.
     scratch_clean.py manifest [--keep-plan tests/pipelines/real/r24/plan.yaml ...] > manifest.json
2. On the cluster, in a SLURM job with no corpus run active. Without --apply it only prints the list.
     sbatch -c 6 --mem 8G -t 8:00:00 -o clean.out --wrap "python3 scratch_clean.py clean ROOT manifest.json --apply"

Python 3.6 or later. `manifest --keep-plan` needs pyyaml.
"""

import argparse
import datetime
import glob
import json
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

UNTIL = datetime.date(2027, 1, 12)
ROOT = re.compile(r"/scratch/[a-z0-9_]+/spectio-[A-Za-z0-9_-]+")
RUN = re.compile(r"run_[0-9A-Z]{26}")
ENV = re.compile(r"software-cache/conda/([0-9a-f]{32}_)")
MODULES = "snakemake-wrappers"
LIVE_H = 48  # hours without a sign of life after which a run with no exit file is over


def name(location):
    """`owner/repo` and `repo` name the same pipeline: history.jsonl has both forms."""
    return location.rstrip("/").split("/")[-1].lower().removesuffix(".git")


def own_name(run):
    """The pipeline a run's own record names, or None: many early runs are in no result file."""
    try:
        with open(run + "/.spectio/run.json") as f:
            return name(json.load(f)["workflow"]["location"]) or None
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return None


def manifest(real, keep_plans, free_greens=False):
    runs = {}
    for f in sorted(glob.glob(real + "/r*/results*.jsonl")):
        for line in open(f):
            if line.strip():
                r = json.loads(line)
                if r.get("run_id") and r.get("location"):
                    runs[r["run_id"]] = name(r["location"])
    sys.path.insert(0, real)
    import greens

    keep = set()
    for p in keep_plans:
        import yaml

        with open(p) as f:
            keep |= {name(r["location"]) for r in yaml.safe_load(f)["plan"]}
    green = {name(x) for v in greens.greens().values() for x in v}
    if free_greens:
        keep -= {name(x) for x in greens.greens()["snakemake"]}
    return {"runs": runs, "green": sorted(green), "keep": sorted(keep), "free_greens": free_greens}


def ended(run):
    return os.path.isfile(run + "/launch/.spectio/head.exit")


def started(run):
    """The time in the run's id: a ULID, whose first ten characters are milliseconds."""
    ms = 0
    for c in os.path.basename(run)[4:14]:
        ms = ms * 32 + "0123456789ABCDEFGHJKMNPQRSTVWXYZ".index(c)
    return ms / 1000


def live(run, recorded):
    """May still be running: no exit file, no result in the repository, and a recent sign of life.
    The folder's own date is no such sign: a clean-up changes it."""
    if ended(run) or os.path.basename(run) in recorded:
        return False
    out = run + "/launch/.spectio/head.out"
    if not os.path.isdir(run + "/launch") and time.time() - started(run) > 3600:
        return False  # it failed before its start: nothing to run was ever written
    last = max(started(run), os.path.getmtime(out) if os.path.exists(out) else 0)
    return time.time() - last < LIVE_H * 3600


def envs_named(run):
    found = set()
    logs = [run + "/launch/.spectio/head.out"]
    for sub in ("", "/*", "/*/*"):
        logs += glob.glob(run + "/launch" + sub + "/.snakemake/log/*.log")
    for p in logs:
        if os.path.isfile(p):
            with open(p, errors="ignore") as f:
                for line in f:
                    found |= set(ENV.findall(line))
    return found


def choose(root, m):
    """(work folders, environments) that may go, and the live runs."""
    protected = set(m["keep"]) | {MODULES} | (set() if m.get("free_greens") else set(m["green"]))
    runs = [r for r in sorted(glob.glob(root + "/runs/run_*")) if RUN.fullmatch(os.path.basename(r))]
    active = [os.path.basename(r) for r in runs if live(r, m["runs"])]
    work = [r + "/work" for r in runs if ended(r) and os.path.basename(r) in m["runs"] and os.path.isdir(r + "/work")]
    with ThreadPoolExecutor(12) as ex:
        used = dict(zip(runs, ex.map(envs_named, runs)))
        modules = glob.glob(root + "/r*/runs/run_*")  # a module server's own runs: they only protect
        module_envs = set().union(*ex.map(envs_named, modules))
    free, needed = set(), module_envs
    for r, e in used.items():
        pipeline = m["runs"].get(os.path.basename(r)) or own_name(r)
        (needed if pipeline is None or pipeline in protected else free).update(e)
    conda = root + "/software-cache/conda/"
    envs = [conda + e for e in sorted(free - needed) if os.path.isdir(conda + e)]
    return work, envs, active


def packages(env):
    conda = []
    for f in sorted(glob.glob(env + "/conda-meta/*.json")):
        with open(f) as h:
            d = json.load(h)
        conda.append({k: d.get(k) for k in ("name", "version", "build", "url", "md5")})
    pip = []
    for f in glob.glob(env + "/lib/python*/site-packages/*.dist-info/INSTALLER"):
        with open(f) as h:
            if h.read().strip() != "conda":
                pip.append(os.path.basename(os.path.dirname(f))[: -len(".dist-info")])
    return {"env": os.path.basename(env), "conda": conda, "pip": sorted(pip)}


def check(root, path):
    ok = re.fullmatch(re.escape(root) + r"/(runs/run_[0-9A-Z]{26}/work|software-cache/conda/[0-9a-f]{32}_)", path)
    if not ok or os.path.islink(path) or os.path.realpath(path) != path:
        raise SystemExit("refused, nothing deleted: " + path)


def remove(path):
    if ENV.search(path):  # the "ready" marker goes first, so a cut deletion never leaves a half environment in use
        try:
            os.unlink(path + ".env_setup_done")
        except FileNotFoundError:
            pass
    r = subprocess.run(["rm", "-rf", "--", path], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    return path, r.returncode, r.stdout.decode(errors="replace")[-300:]


def clean(root, m, apply, today=None):
    root = os.path.realpath(root)
    if not ROOT.fullmatch(root):
        raise SystemExit("not a corpus server's folder: " + root)
    if (today or datetime.date.today()) > UNTIL:
        raise SystemExit("the standing approval ended on " + str(UNTIL))
    if not m["runs"] or not m["green"]:
        raise SystemExit("empty manifest")
    work, envs, active = choose(root, m)
    if active:
        print("runs that may be active, environments are left alone:", *active)
        envs = []
    for p in work + envs:
        check(root, p)
    print("work folders", len(work), "| environments", len(envs))
    if not apply:
        print(*(work + envs), sep="\n")
        return 0
    with ThreadPoolExecutor(12) as ex:
        saved = list(ex.map(packages, envs))
        if saved:
            with open(root + "/env-packages-" + time.strftime("%Y%m%d-%H%M%S") + ".jsonl", "w") as f:
                f.writelines(json.dumps(r) + "\n" for r in saved)
        bad = [r for r in ex.map(remove, work + envs) if r[1]]
    for r in bad:
        print("FAILED", *r)
    print("deleted", len(work) + len(envs) - len(bad), "| failed", len(bad))
    return 1 if bad else 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd")
    a = sub.add_parser("manifest")
    a.add_argument("--real", default="tests/pipelines/real")
    a.add_argument("--keep-plan", action="append", default=[])
    a.add_argument("--free-greens", action="store_true", help="green Snakemake pipelines too (Thomas, 2026-12-29)")
    c = sub.add_parser("clean")
    c.add_argument("root")
    c.add_argument("manifest")
    c.add_argument("--apply", action="store_true")
    o = ap.parse_args()
    if o.cmd == "manifest":
        json.dump(manifest(o.real, o.keep_plan, o.free_greens), sys.stdout, indent=1)
        return 0
    if o.cmd != "clean":
        ap.error("manifest or clean")
    with open(o.manifest) as f:
        return clean(o.root, json.load(f), o.apply)


if __name__ == "__main__":
    sys.exit(main())

"""Spike: stop a Snakemake run after a stage (throwaway). Usage: run.py <snakemake> <workdir>

Each case runs in its own directory; the cases run three at a time. Prints one JSON line per launch:
how many jobs of each rule ran, and whether files of the next stages exist."""
import json, re, subprocess, sys, time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SMK, ROOT = sys.argv[1], Path(sys.argv[2])
HERE = Path(__file__).resolve().parent
SYN = HERE.parents[1] / "tests/pipelines/synthetic/snakemake/workflow/Snakefile"
CP = HERE / "checkpoint_inside.smk"
QC, ALIGN, REST = ["make_reads", "qc_stats", "qc_report"], ["split", "align", "align_done"], ["merge", "compare", "final_report"]


def launch(case, label, snakefile, *args):
    d = ROOT / case; d.mkdir(parents=True, exist_ok=True)
    t = time.time()
    p = subprocess.run([SMK, "-s", str(snakefile), "-d", str(d), "--cores", "2", "--nocolor", *args], capture_output=True, text=True)
    out = p.stdout + p.stderr
    ran = Counter(re.findall(r"^(?:local)?(?:rule|checkpoint) (\w+):", out, re.M))
    err = [l for l in out.splitlines() if re.search(r"Error|Exception|not found|No rule", l)][:3]
    return json.dumps({"case": case, "launch": label, "exit": p.returncode, "s": round(time.time() - t, 1), "ran": dict(ran), "err": err,
                       "temp_reads": len(list(d.glob("results/work/reads/*.txt")))})


def seq(case, snakefile, *launches):
    return [launch(case, label, snakefile, *args) for label, *args in launches]


CASES = [
    ("until-last-stage-only", SYN, ("gate align", "--until", "align_done"), ("go on",)),
    ("until-every-stage", SYN, ("gate qc", "--until", "qc_report"), ("gate align", "--until", "qc_report", "align_done"), ("go on",)),
    ("omit-later", SYN, ("gate qc", "--omit-from", *ALIGN, *REST), ("gate align", "--omit-from", *REST), ("go on",)),
    ("omit-later-notemp", SYN, ("gate qc", "--notemp", "--omit-from", *ALIGN, *REST), ("gate align", "--notemp", "--omit-from", *REST), ("go on", "--notemp")),
    ("until-notemp", SYN, ("gate qc", "--notemp", "--until", "qc_report"), ("gate align", "--notemp", "--until", "qc_report", "align_done"), ("go on", "--notemp")),
    ("whole", SYN, ("whole",)),
    ("until-unknown", SYN, ("until a rule absent from the first graph", "--until", "align"),),
    ("cp-until", CP, ("gate a, until b_known", "--until", "known"), ("go on",)),
    ("cp-omit", CP, ("gate a, omit late", "--omit-from", "late", "summary"), ("go on",)),
    ("cp-until-hidden", CP, ("gate a, until known+hidden", "--until", "known", "hidden"), ("go on",)),
]
with ThreadPoolExecutor(3) as pool:
    for lines in pool.map(lambda c: seq(*c), CASES):
        print("\n".join(lines), flush=True)

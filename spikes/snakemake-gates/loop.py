"""Spike, second pass: targets computed from the rule graph, then a dry run after the stop says what of
the stage is left; while something is left and progress is made, launch again. Usage: loop.py <snakemake> <workdir>"""
import json, re, subprocess, sys, time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SMK, ROOT = sys.argv[1], Path(sys.argv[2])
HERE = Path(__file__).resolve().parent
SYN = HERE.parents[1] / "tests/pipelines/synthetic/snakemake/workflow/Snakefile"


def smk(d, snakefile, *args):
    t = time.time()
    p = subprocess.run([SMK, "-s", str(snakefile), "-d", str(d), "--cores", "2", "--nocolor", *args], capture_output=True, text=True)
    return p.returncode, p.stdout, p.stderr, round(time.time() - t, 1)


def graph(d, f):
    code, out, err, s = smk(d, f, "-n", "--rulegraph")
    assert code == 0, err
    names = dict(re.findall(r'(\d+)\[label = "(\w+)', out))
    return set(names.values()), {(names[a], names[b]) for a, b in re.findall(r"(\d+) -> (\d+)", out)}, s


def left(d, f):
    code, out, err, s = smk(d, f, "-n", "--quiet", "reason")
    return dict((n, int(c)) for n, c in re.findall(r"^(\w+) +(\d+)$", out + err, re.M) if n != "total"), s


def plan(rules, edges, stages, k):
    upto = {r for s in stages[: k + 1] for r in s}
    later = {r for s in stages[k + 1 :] for r in s}
    here = rules & upto
    targets = sorted(r for r in here if not any(a == r and b in upto for a, b in edges))
    need, todo = set(), list(targets)
    while todo:
        r = todo.pop()
        for a, b in edges:
            if b == r and a not in need:
                need.add(a); todo.append(a)
    return targets, sorted(need & later), upto


def case(name, f, stages, *extra):
    d = ROOT / name; d.mkdir(parents=True, exist_ok=True)
    out, total = [], Counter()
    for k in range(len(stages) - 1):
        before = None
        for turn in range(6):
            rules, edges, s = graph(d, f)
            targets, cross, upto = plan(rules, edges, stages, k)
            if cross:
                return [json.dumps({"case": name, "gate": k, "refused": f"needs later stages: {cross}"})]
            code, o, e, t = smk(d, f, *extra, "--until", *targets)
            ran = Counter(re.findall(r"^(?:local)?(?:rule|checkpoint) (\w+):", o + e, re.M)); total += ran
            rest, sd = left(d, f)
            rest = {r: n for r, n in rest.items() if r in upto}
            out.append(json.dumps({"case": name, "gate": k, "turn": turn, "until": targets, "exit": code, "ran": dict(ran), "left_in_stage": rest, "s": [s, t, sd], "onsuccess": (o + e).count("ONSUCCESS")}))
            if not rest or rest == before:
                break
            before = rest
    code, o, e, t = smk(d, f, *extra)
    ran = Counter(re.findall(r"^(?:local)?(?:rule|checkpoint) (\w+):", o + e, re.M)); total += ran
    rest, _ = left(d, f)
    temp = len(list(d.glob("results/work/reads/*.txt")))
    smk(d, f, "--delete-temp-output")
    out.append(json.dumps({"case": name, "go on": code, "ran": dict(ran), "left": rest, "total": dict(total), "onsuccess": (o + e).count("ONSUCCESS"),
                           "temp": temp, "temp_after_delete": len(list(d.glob("results/work/reads/*.txt"))), "left_after_delete": left(d, f)[0]}))
    return out


QC, ALIGN, REST = ["make_reads", "qc_stats", "qc_report"], ["split", "align", "align_done"], ["merge", "compare", "final_report"]
CASES = [
    ("synthetic, two gates", SYN, [QC, ALIGN, REST]),
    ("checkpoint, files read by the next stage", HERE / "checkpoint_inside.smk", [["fan", "hidden", "known", "side"], ["late", "summary"]]),
    ("stages out of order", SYN, [["qc_report", "align_done"], ["make_reads", "qc_stats", "split", "align"], REST]),
    ("rule with no stage", SYN, [["qc_stats", "qc_report"], ["align", "align_done"], REST]),
]
with ThreadPoolExecutor(4) as pool:
    for lines in pool.map(lambda c: case(*c), CASES):
        print("\n".join(lines), flush=True)

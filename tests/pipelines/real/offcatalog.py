#!/usr/bin/env python3
"""Count the off-catalog pipelines that have ended green at least once.

  python3 tests/pipelines/real/offcatalog.py [--json]

Off-catalog rows are the plan rows with off_catalog: true; only whole pipelines count
(kind: pipeline), never a rule or module row. A pipeline is green when it is in greens.py's
greens (which already drops the partial ones); otherwise the class of its last failed
history row is shown. Rounds 15-17 rows are flagged like the earlier ones; unknown counts
their pipeline rows that still lack an off_catalog value, 0 when every row is flagged.
"""
import json
import sys
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
import greens  # noqa: E402

UNKNOWN_ROUNDS = ("r15", "r16", "r17")


def plan_rows(directory: Path):
    for plan in sorted(directory.glob("r[0-9]*/plan.yaml")):
        yield from yaml.safe_load(plan.read_text())["plan"]


def history(directory: Path):
    """Yield (key, row) in time order, with greens.SAME applied to the key."""
    for line in (directory / "history.jsonl").read_text().splitlines():
        for r in json.loads(line).get("rows", []):
            yield greens.SAME.get(r["key"], r["key"]), r


def collect(directory: Path = Path(__file__).parent) -> dict:
    keys = {greens.SAME.get(f"{r['engine']}/{r['location']}", f"{r['engine']}/{r['location']}")
            for r in plan_rows(directory) if r.get("off_catalog") is True and r.get("kind") == "pipeline"}
    g = greens.greens(directory / "history.jsonl")
    data = {"nextflow": [0, 0], "snakemake": [0, 0], "unknown": 0, "not_green": []}
    for key in sorted(keys):
        engine, _, name = key.partition("/")
        data[engine][1] += 1
        if name in g[engine]:
            data[engine][0] += 1
        else:
            classes = [r.get("class") for k, r in history(directory)
                       if k == key and r.get("result") == "failed"]
            data["not_green"].append([key, classes[-1] if classes else "none"])
    valued = {(r["engine"], r["location"]) for r in plan_rows(directory) if "off_catalog" in r}
    late = {(r["engine"], r["location"]) for p in sorted(directory.glob("r[0-9]*/plan.yaml"))
            if p.parent.name in UNKNOWN_ROUNDS for r in yaml.safe_load(p.read_text())["plan"]
            if r.get("kind") == "pipeline"}
    data["unknown"] = len(late - valued)
    return data


def report(data: dict) -> str:
    nf, smk = data["nextflow"], data["snakemake"]
    lines = [f"Off-catalog: NF {nf[0]}/{nf[1]}, SMK {smk[0]}/{smk[1]}",
             f"Rounds 15-17 without the flag: {data['unknown']} pipelines"]
    lines += [f"{key}\t{cls}" for key, cls in data["not_green"]]
    return "\n".join(lines)


if __name__ == "__main__":
    data = collect()
    print(json.dumps(data) if "--json" in sys.argv else report(data))

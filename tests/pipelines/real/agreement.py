#!/usr/bin/env python3
"""Does `spectio check` agree with the real runs?

  python3 agreement.py                    # Markdown table + "Check agreement: n/m (p %)"
  python3 agreement.py --json             # the numbers only
  python3 agreement.py --report R.md --rounds rounds/r6.json rounds/r7.json
  python3 agreement.py --history [FILE]       # every round in a JSON-lines history file

Reads the "Per pipeline" table of docs/progress/check-report.md (verdict per pipeline) and the
round files in rounds/ (one row per run). With --history it also reads the table of
check-report-rounds.md (pipelines that ran but are in no list); the first page wins for a
pipeline in both. The last result per (engine, pipeline) wins, rounds in
name order. Round files may name a pipeline by its last path segment ("rna-seq-star-deseq2").

A second figure, the static_* keys and the line printed after the first, leaves out the
disagreements listed in agreement-run-only.yaml (failures that only a run can show) and every
row, agreeing or not, listed in agreement-other-engine.yaml (the counted run used another
Snakemake version than the one `check` judged; --history only).

A third figure, the named_* keys and one more line with --history, is the first one with the
`overlay` disagreements of agreement-overlay-named.yaml counted as right: the run failed on
what the overlay item names, and the launch did not supply it.

  ready / overlay + succeeded            agree        unsupported + failed      agree
  ready / overlay + failed (pipeline,
    spectio)                             disagree     unsupported + succeeded   disagree
  cancelled, failures of class env, container, data or unclassified, and pipelines
  the report does not list               excluded, with the reason
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from classify import classify  # noqa: E402

REPORT = HERE.parents[2] / "docs" / "progress" / "check-report.md"
SECOND_REPORT = REPORT.with_name("check-report-rounds.md")
RUNNABLE = ("ready", "overlay")
AGREE_CLASSES = ("pipeline", "spectio")


def read_verdicts(text: str) -> dict[tuple[str, str], tuple[str, str]]:
    """(engine, pipeline) -> (verdict, source), from the "Per pipeline" table."""
    out: dict[tuple[str, str], tuple[str, str]] = {}
    section = re.search(r"^## Per pipeline\s*$(.*?)(?=^## |\Z)", text, re.M | re.S)
    for line in (section.group(1) if section else "").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) == 5 and cells[0] != "Pipeline" and not set(cells[0]) <= {"-"}:
            out[(cells[3], cells[0])] = (cells[4], cells[2])
    return out


def last_results(rows: list[dict]) -> dict[tuple[str, str], dict]:
    """The last row per (engine, pipeline name as written in the rounds)."""
    return {(r["engine"], r["pipeline"]): r for r in rows}


def match(engine: str, name: str, verdicts: dict[tuple[str, str], tuple[str, str]]) -> str | None:
    """The full report name for a round-file name: exact, else the last path segment (when
    several pipelines share it, the corpus one: the rounds run the corpus)."""
    if (engine, name) in verdicts:
        return name
    hits = [p for (e, p) in verdicts if e == engine and p.rsplit("/", 1)[-1].lower() == name.lower()]
    hits = hits if len(hits) < 2 else [p for p in hits if verdicts[(engine, p)][1] == "corpus"]
    return hits[0] if len(hits) == 1 else None


def judge(verdict: str, result: str, cls: str) -> tuple[str, str]:
    """(outcome, reason): outcome is agree, disagree or excluded."""
    if result == "cancelled":
        return "excluded", "cancelled"
    if result == "failed" and cls not in AGREE_CLASSES:
        return "excluded", f"failure class {cls}"
    if verdict in RUNNABLE:
        return ("agree", "") if result == "succeeded" else ("disagree", f"check {verdict}, run failed ({cls})")
    if verdict == "unsupported":
        return ("agree", "") if result == "failed" else ("disagree", "check unsupported, run succeeded")
    return "excluded", f"verdict {verdict}"


def history_rows(path: Path) -> list[dict]:
    """The rows of every record of a JSON-lines history file, in file order; module rows are
    left out: their key names a module, not a whole pipeline."""
    rows: list[dict] = []
    for line in path.read_text().splitlines():
        record = json.loads(line)
        for r in record.get("rows", []):
            if r.get("kind") == "module":
                continue
            engine, _, name = r["key"].partition("/")
            rows.append({"engine": engine, "pipeline": name, "result": r.get("result", ""),
                         "class": r.get("class", ""), "at": record.get("at", "")})
    return rows


def evaluate(report_text: str, rows: list[dict], history: bool = False, second_text: str = "") -> list[dict]:
    verdicts = {**read_verdicts(second_text), **read_verdicts(report_text)}
    if history:  # dedupe on the name match resolves, by latest position
        last: dict[tuple[str, str], dict] = {}
        for row in rows:
            full = match(row["engine"], row["pipeline"], verdicts)
            last[(row["engine"], full or row["pipeline"])] = row
    else:
        last = last_results(rows)
    out = []
    for (engine, name), row in last.items():
        full = match(engine, name, verdicts)
        result = row.get("result", "")
        cls = (row.get("class", "") if history else classify(row)) if result == "failed" else ""
        item = {"pipeline": full or name, "engine": engine, "verdict": verdicts.get(
            (engine, full), ("-", ""))[0], "result": result, "class": cls, "at": row.get("at", "")}
        if full is None:
            item.update(outcome="excluded", reason="not in the check report")
        elif history and result not in ("succeeded", "failed", "cancelled"):
            item.update(outcome="excluded", reason=f"result {result}")
        elif history and result == "failed" and not cls:
            item.update(outcome="excluded", reason="no failure class")
        else:
            item["outcome"], item["reason"] = judge(item["verdict"], result, cls)
        out.append(item)
    return out


def run_only_keys() -> set[tuple[str, str]]:
    """(engine, pipeline) keys listed in agreement-run-only.yaml."""
    entries = yaml.safe_load((HERE / "agreement-run-only.yaml").read_text()) or []
    return {(e["engine"], e["pipeline"]) for e in entries}


def other_engine_keys() -> set[tuple[str, str, str]]:
    """(engine, pipeline, history record) keys listed in agreement-other-engine.yaml."""
    entries = yaml.safe_load((HERE / "agreement-other-engine.yaml").read_text()) or []
    return {(e["engine"], e["pipeline"], e["at"]) for e in entries}


def named_overlay_keys() -> set[tuple[str, str, str]]:
    """(engine, pipeline, history record) keys listed in agreement-overlay-named.yaml."""
    entries = yaml.safe_load((HERE / "agreement-overlay-named.yaml").read_text()) or []
    return {(e["engine"], e["pipeline"], e["at"]) for e in entries}


def summary(items: list[dict], run_only: set[tuple[str, str]] = frozenset(),
            other_engine: set[tuple[str, str, str]] = frozenset(),
            named: set[tuple[str, str, str]] = frozenset()) -> dict:
    agree = sum(i["outcome"] == "agree" for i in items)
    counted = agree + sum(i["outcome"] == "disagree" for i in items)
    static, static_agree, other = counted, agree, 0
    for i in items:
        if i["outcome"] == "excluded":
            continue
        if (i["engine"], i["pipeline"], i.get("at")) in other_engine:
            other += 1
            static -= 1
            static_agree -= i["outcome"] == "agree"
        elif i["outcome"] == "disagree" and (i["engine"], i["pipeline"]) in run_only:
            static -= 1
    named_agree = agree + sum(i["outcome"] == "disagree" and i["verdict"] == "overlay"
                              and (i["engine"], i["pipeline"], i.get("at")) in named for i in items)
    return {"agree": agree, "counted": counted, "excluded": sum(i["outcome"] == "excluded" for i in items),
            "no_class": sum(i["reason"] == "no failure class" for i in items),
            "percent": round(100 * agree / counted, 1) if counted else None,
            "static_agree": static_agree, "static_counted": static, "static_other_engine": other,
            "static_percent": round(100 * static_agree / static, 1) if static else None,
            "named_agree": named_agree, "named_counted": counted,
            "named_percent": round(100 * named_agree / counted, 1) if counted else None}


def table(items: list[dict]) -> str:
    lines = ["| Pipeline | Verdict | Result | Class | Outcome |", "|---|---|---|---|---|"]
    for i in sorted(items, key=lambda i: (i["outcome"], i["engine"], i["pipeline"])):
        outcome = i["outcome"] + (f" ({i['reason']})" if i["outcome"] == "excluded" else "")
        lines.append(f"| {i['pipeline']} | {i['verdict']} | {i['result']} | {i['class'] or '-'} | {outcome} |")
    return "\n".join(lines)


def load_rows(paths: list[Path]) -> list[dict]:
    rows: list[dict] = []
    for p in paths:
        rows += json.loads(p.read_text())
    return rows


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--report", type=Path, default=REPORT)
    ap.add_argument("--second-report", type=Path, default=SECOND_REPORT, help="used with --history only")
    ap.add_argument("--rounds", type=Path, nargs="*",
                    default=sorted((HERE / "rounds").glob("r*.json"), key=lambda p: int(re.sub(r"\D", "", p.stem))))
    ap.add_argument("--history", type=Path, nargs="?", const=HERE / "history.jsonl", default=None,
                    help="JSON-lines history file; read instead of --rounds")
    ap.add_argument("--json", action="store_true", help="the numbers only")
    args = ap.parse_args(argv)
    if args.history is not None:
        items = evaluate(args.report.read_text(), history_rows(args.history), history=True,
                         second_text=args.second_report.read_text())
    else:
        items = evaluate(args.report.read_text(), load_rows(args.rounds))
    s = summary(items, run_only_keys(), other_engine_keys(), named_overlay_keys())
    if args.json:
        print(json.dumps(s))
        return 0
    print(table(items))
    pct = f"{s['percent']} %" if s["percent"] is not None else "n/a"
    print(f"\nCheck agreement: {s['agree']}/{s['counted']} ({pct})")
    spct = f"{s['static_percent']} %" if s["static_percent"] is not None else "n/a"
    print(f"Check agreement without run-only failures: {s['static_agree']}/{s['static_counted']} ({spct})")
    if args.history is not None:
        npct = f"{s['named_percent']} %" if s["named_percent"] is not None else "n/a"
        print(f"Check agreement, named overlay not supplied counted as right: "
              f"{s['named_agree']}/{s['named_counted']} ({npct})")
        other = s["static_other_engine"]
        print(f"Rows left out of the second figure for another engine version: {other}")
        print(f"Failed rows without a failure class (not counted): {s['no_class']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

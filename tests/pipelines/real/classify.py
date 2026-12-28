#!/usr/bin/env python3
"""Classify the failures of corpus rows, dedupe them by error signature, track the green rate.

  python3 collect_runs.py --server ... --json RUN... > rows.json
  python3 classify.py rows.json                 # classes, signatures, green rate
  python3 classify.py results.jsonl --append    # a round's results.jsonl as it is
  python3 classify.py rows.json --append --at 2026-12-15T08:01:00+01:00   # date it by the round
  python3 classify.py --table                   # Markdown table of the whole history

Input is the row list `collect_runs.py --json` prints (keys used: engine, pipeline, result,
failure, class, run_id) or one round's results.jsonl (keys used: engine, state, location,
failure, run_id, kind, module, wave, n, try): several lines of one row give one history row,
the last one in the file. A module row keeps `"kind": "module"` in the history and its key names
the module (`nextflow/<module>`, or
`snakemake/snakemake/snakemake-wrappers/<wrapper>`); greens.py and `--table` count whole
pipelines only. Classes: env (site, resources), container, spectio, pipeline, data;
anything the rules do not match is `unclassified`. A class set by hand on the row wins.
`--append` adds one line per collection to history.jsonl and prints `REGRESSION <pipeline>` for
each pipeline that was green in the last collection that held it and is not green now.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
HISTORY = HERE / "history.jsonl"
CLASSES = ("env", "container", "spectio", "pipeline", "data")
ALIASES = {"site": "env", "engine": "env", "setup": "env"}

# First match wins, so the narrow causes come before the broad ones.
RULES: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (cls, re.compile(rx, re.I))
    for cls, rx in (
        ("container", r"mksquashfs|failed to pull|unable to (pull|retrieve) image|apptainer|singularity|"
                      r"docker: |kaleido|manifest unknown|image .* not found"),
        ("env", r"out of memory|\boom\b|killed|exceeded memory|condahttperror|connection failed|"
                r"could not resolve host|rsync|timed? ?out|time limit|no space left|disk quota|"
                r"cannot create a temporary file|permission denied|modulenotfounderror|slurm"),
        ("data", r"missingioexception|missing input|no such file or directory.*(sample|fastq|csv|input)|"
                 r"samplesheet|sample sheet|empty (file|input)|checksum|no (reads|samples)|"
                 r"validation (failed|error)|schema.*(invalid|error)"),
        ("spectio", r"engine_fault|spectio|\.spectio/|workdir|launch (body|refused)|422"),
        ("pipeline", r"script compilation failed|unexpected input|syntaxerror|syntax error|"
                     r"workflowerror|exit \d+|exit status|nonzero|non-zero|error executing process|"
                     r"keyword|cannot be used"),
    )
)


def classify(row: dict) -> str:
    """The failure class of one row; "" when the run did not fail."""
    if row.get("result") == "succeeded":
        return ""
    given = ALIASES.get(str(row.get("class") or ""), str(row.get("class") or ""))
    if given in CLASSES:
        return given
    text = str(row.get("failure") or "")
    for cls, rx in RULES:
        if rx.search(text):
            return cls
    return "unclassified"


def signature(failure: str | None, lines: int = 3) -> str:
    """Hash of the last error lines with ids, hashes, paths and numbers removed."""
    kept = [ln.strip() for ln in str(failure or "").splitlines() if ln.strip()][-lines:]
    text = " ".join(kept).lower()
    for rx, sub in (
        (r"run_[0-9a-z]{26}", "<run>"),
        (r"(?:/[\w.@+-]+){2,}", "<path>"),
        (r"\b[0-9a-f]{6,}\b", "<hex>"),
        (r"\d+", "N"),
        (r"\s+", " "),
    ):
        text = re.sub(rx, sub, text)
    return hashlib.sha1(text.encode()).hexdigest()[:12] if text else ""


def dedupe(rows: list[dict]) -> dict[str, list[dict]]:
    """Failed rows grouped by signature (rows with no failure text group under "")."""
    groups: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        if r.get("result") != "succeeded":
            groups[signature(r.get("failure"))].append(r)
    return dict(groups)


def green_rate(rows: list[dict]) -> float:
    return sum(r.get("result") == "succeeded" for r in rows) / len(rows) if rows else 0.0


def read_jsonl(path: Path) -> list[dict]:
    """One round's results.jsonl as rows: `state` is the result, `location` the pipeline; several
    lines of one row (same `wave` and `n`) give one row, the last line in the file; a module row
    is named by its `module`."""
    last: dict[tuple, dict] = {}
    for line in path.read_text().splitlines():
        if line.strip():
            r = json.loads(line)
            last[(r["wave"], r["n"])] = r
    rows = []
    for r in last.values():
        row = {"engine": r["engine"], "pipeline": r["location"], "result": r.get("state"),
               "failure": r.get("failure"), "run_id": r.get("run_id")}
        if r.get("kind") == "module":
            # a wrapper is keyed under its repository (the line's location), a module by its own name
            repo = f"{r['location']}/" if r["engine"] == "snakemake" else ""
            row["pipeline"], row["kind"] = repo + r["module"], "module"
        rows.append(row)
    return rows


def _history_row(r: dict) -> dict:
    """One row of a history line; a module row keeps its kind."""
    out = {"key": f"{r.get('engine')}/{r.get('pipeline')}", "result": r.get("result"),
           "class": classify(r), "signature": signature(r.get("failure")), "run_id": r.get("run_id")}
    if r.get("kind") == "module":
        out["kind"] = "module"
    return out


def entry_of(rows: list[dict], at: str | None = None) -> dict:
    """One history line: when, the green rate, and the classified rows."""
    return {
        "at": at or datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "green_rate": round(green_rate(rows), 3),
        "rows": [_history_row(r) for r in rows],
    }


def _greens(rows: list[dict]) -> dict[str, bool]:
    """Per pipeline: green when any of its rows in this collection succeeded."""
    out: dict[str, bool] = {}
    for r in rows:
        out[r["key"]] = out.get(r["key"], False) or r["result"] == "succeeded"
    return out


def regressions(history: list[dict], new: dict) -> list[str]:
    """Pipelines green in the last earlier collection that held them and not green in `new`."""
    last: dict[str, bool] = {}
    for entry in history:
        last.update(_greens(entry["rows"]))
    return sorted(k for k, green in _greens(new["rows"]).items() if last.get(k) and not green)


def table(history: list[dict]) -> str:
    """Markdown table of the history: per collection, green pipelines by engine, failed runs by class.

    A pipeline is green when any of its rows succeeded; a cancelled run is not a failure.
    Module rows are not whole pipelines: the table leaves them out of every count.
    """
    lines = [
        "| Date | Nextflow green | Snakemake green | Failed runs by class |",
        "|---|---|---|---|",
    ]
    for entry in history:
        rows = [r for r in entry["rows"] if r.get("kind") != "module"]
        greens = _greens(rows)
        cells = []
        for engine in ("nextflow", "snakemake"):
            keys = [k for k in greens if k.split("/", 1)[0] == engine]
            cells.append(f"{sum(greens[k] for k in keys)}/{len(keys)}")
        counts: dict[str, int] = defaultdict(int)
        for r in rows:
            if r["result"] == "failed":
                counts[r["class"]] += 1
        by_class = ", ".join(f"{c} {counts[c]}" for c in (*CLASSES, "unclassified") if counts[c])
        lines.append(f"| {entry['at'][:10]} | {cells[0]} | {cells[1]} | {by_class or '-'} |")
    return "\n".join(lines)


def read_history(path: Path) -> list[dict]:
    if not path.exists():
        return []
    return [json.loads(ln) for ln in path.read_text().splitlines() if ln.strip()]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("rows", type=Path, nargs="?",
                    help="the JSON list printed by collect_runs.py --json, or a round's results.jsonl")
    ap.add_argument("--history", type=Path, default=HISTORY)
    ap.add_argument("--append", action="store_true", help="append this collection to the history")
    ap.add_argument("--at", help="date of the collection (ISO 8601), default now")
    ap.add_argument("--table", action="store_true", help="print the history as a Markdown table and stop")
    args = ap.parse_args(argv)
    if args.table:
        print(table(read_history(args.history)))
        return 0
    if args.rows is None:
        ap.error("rows is required unless --table is given")
    rows = read_jsonl(args.rows) if args.rows.suffix == ".jsonl" else json.loads(args.rows.read_text())
    new = entry_of(rows, args.at)
    for row, out in zip(rows, new["rows"]):
        print(f"{out['key']}\t{row.get('result')}\t{out['class'] or '-'}\t{out['signature'] or '-'}")
    print(f"green rate {new['green_rate']:.0%} ({sum(r['result'] == 'succeeded' for r in new['rows'])}/{len(rows)})")
    for sig, group in dedupe(rows).items():
        print(f"signature {sig or '-'}: {len(group)} run(s)")
    if args.append:
        for key in regressions(read_history(args.history), new):
            print(f"REGRESSION {key}")
        with args.history.open("a") as f:
            f.write(json.dumps(new) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())

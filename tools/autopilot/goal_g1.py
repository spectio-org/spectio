#!/usr/bin/env python3
"""Measure goal G1 (autopilot autonomy) from the lot lines of .autopilot/journal.md.

A lot is its base id: <id>-LAND, -LAND2 and -FIX are retries of <id>. steer and verify lines are
left out, costs included. Times are local, as the driver writes them.
"""

from __future__ import annotations

import argparse
import json
import pathlib
import re
from datetime import datetime, timedelta

JOURNAL = pathlib.Path(__file__).resolve().parents[2] / ".autopilot" / "journal.md"
FMT = "%Y-%m-%d %H:%M"
LINE = re.compile(
    r"^- (\d{4}-\d\d-\d\d \d\d:\d\d) lot (\S+) \(([^)]*)\): (done|failed|blocked)\b"
    r".*?, cost \$([\d.]+(?:e-?\d+)?)"
)
RETRY = re.compile(r"(-(LAND|FIX)\d*)+$")


def records(text: str) -> list[tuple[datetime, str, str, str, float]]:
    """(time, base id, model label, result, usd) of every lot attempt, oldest first."""
    found = []
    for line in text.splitlines():
        m = LINE.match(line)
        if m and m[2] not in ("steer", "verify"):
            when = datetime.strptime(m[1], FMT)
            found.append((when, RETRY.sub("", m[2]), m[3], m[4], float(m[5])))
    return sorted(found, key=lambda r: r[0])


def ratio(key: str, part: int, total: int) -> dict:
    return {key: part, "total": total, "share": round(part / total, 3) if total else None}


def measure(text: str, since: datetime, until: datetime) -> dict:
    """The G1 measures over since <= time < until."""
    every = records(text)
    first: dict[str, str] = {}
    for _, lot, _, result, _ in every:  # over the whole journal: an old failure still counts
        first.setdefault(lot, result)
    inside = [r for r in every if since <= r[0] < until]
    lots = {r[1] for r in inside}

    cost: dict[str, float] = {}
    for _, _, label, _, usd in inside:
        model = label.split("→")[-1].split(":")[0]  # "refract→sonnet: why" ran on sonnet
        cost[model] = cost.get(model, 0.0) + usd

    windows = []
    start = since
    while start < until:
        end = start + timedelta(hours=24)
        done = {r[1] for r in inside if r[3] == "done" and start <= r[0] < end}
        windows.append({"start": start.strftime(FMT), "done": len(done), "partial": end > until})
        start = end

    return {
        "since": since.strftime(FMT),
        "until": until.strftime(FMT),
        "first_try": ratio("done", sum(first[lot] == "done" for lot in lots), len(lots)),
        "refract_share": ratio(
            "refract", len({r[1] for r in inside if r[2] == "refract"}), len(lots)
        ),
        "windows": {
            "list": windows,
            "zero": sum(w["done"] == 0 and not w["partial"] for w in windows),
        },
        "cost_usd": {model: round(usd, 4) for model, usd in sorted(cost.items())},
    }


def table(report: dict) -> str:
    def share(r: dict, key: str) -> str:
        pct = "-" if r["share"] is None else f"{r['share']:.0%}"
        return f"{pct} ({r[key]}/{r['total']})"

    lines = [
        f"G1  {report['since']} → {report['until']}",
        f"first try      {share(report['first_try'], 'done')}  target >= 70%",
        f"refract share  {share(report['refract_share'], 'refract')}  target >= 40%",
        f"empty windows  {report['windows']['zero']}  target 0",
    ]
    for w in report["windows"]["list"]:
        note = "  (running)" if w["partial"] else ""
        lines.append(f"  24 h from {w['start']}  {w['done']} lots done{note}")
    lines += [f"cost {model:<9} ${usd:.2f}" for model, usd in report["cost_usd"].items()]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--since", default="2026-12-16", help="YYYY-MM-DD[ HH:MM]")
    ap.add_argument("--until", help="YYYY-MM-DD (that day included) or 'YYYY-MM-DD HH:MM'; now")
    ap.add_argument("--journal", type=pathlib.Path, default=JOURNAL)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    until = datetime.fromisoformat(a.until) if a.until else datetime.now()
    if a.until and len(a.until) == 10:
        until += timedelta(days=1)
    report = measure(a.journal.read_text(encoding="utf-8"), datetime.fromisoformat(a.since), until)
    print(json.dumps(report) if a.json else table(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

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
RUN_LOG = re.compile(r"^\d{8}T\d{6}Z-(.+?)(?:-r\d+)?\.jsonl$")
# Same names as dispatched() in auto.sh, but only where the command runs them: first word of a
# command (after ; & | ( or bash/sh, env assignments allowed), so `ls .../claude-box.sh` is no hit.
DISPATCH = re.compile(
    r"(?:^|[;&|(]|\b(?:ba)?sh)\s*(?:\w+=\S*\s+)*(?:\S*/)?(?:claude-box\.sh|refract-agent)\b"
)


def _commands(node):
    """Every tool_use command in a decoded stream-json line."""
    if isinstance(node, dict):
        if node.get("type") == "tool_use":
            yield str((node.get("input") or {}).get("command") or "")
        for v in node.values():
            yield from _commands(v)
    elif isinstance(node, list):
        for v in node:
            yield from _commands(v)


def dispatched_lots(runs: pathlib.Path | None) -> set[str]:
    """Base ids of the lots whose run log ran claude-box.sh or refract-agent (tool_use only)."""
    found: set[str] = set()
    for log in sorted(runs.glob("*.jsonl")) if runs and runs.is_dir() else []:
        m = RUN_LOG.match(log.name)
        if not m or RETRY.sub("", m[1]) in found:
            continue
        for line in log.read_text(encoding="utf-8", errors="replace").splitlines():
            try:
                event = json.loads(line[line.find("{") :])
            except ValueError:
                continue
            if any(DISPATCH.search(c) for c in _commands(event)):
                found.add(RETRY.sub("", m[1]))
                break
    return found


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


def measure(
    text: str, since: datetime, until: datetime, runs: pathlib.Path | None = None
) -> dict:
    """The G1 measures over since <= time < until. A lot is refract by its label or its run log."""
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
            "refract",
            len({r[1] for r in inside if r[2] == "refract"} | (dispatched_lots(runs) & lots)),
            len(lots),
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
    ap.add_argument("--runs", type=pathlib.Path, help="run logs dir; default: runs/ by the journal")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    until = datetime.fromisoformat(a.until) if a.until else datetime.now()
    if a.until and len(a.until) == 10:
        until += timedelta(days=1)
    runs = a.runs or a.journal.parent / "runs"
    report = measure(
        a.journal.read_text(encoding="utf-8"), datetime.fromisoformat(a.since), until, runs
    )
    print(json.dumps(report) if a.json else table(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

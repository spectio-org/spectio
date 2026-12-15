#!/usr/bin/env python3
"""Queue waits and co-occurrence of corpus runs, from sacct and from squeue samples.

  ssh login1 'sacct -u $USER -S 2026-12-14T21:00 -P -o JobID,JobName,Account,Partition,Submit,Start,End,State,ReqMem,MaxRSS,ReqCPUS,ElapsedRaw,WorkDir' > sacct.txt
  python3 queue_report.py --sacct sacct.txt --queue queue.log --names names.json --out DIR

A job belongs to a run when its WorkDir holds the run's ID (`<runs root>/run_…/launch`); other
jobs are left out. Wait is Submit to Start. A job's peak memory is the largest MaxRSS of its steps.
`queue.log` is the round-7 sampler's output: a `# <time> load a b c` line, then one
`time|id|account|partition|state|reason|submit|start|name|workdir` line per job. `names.json`
maps run IDs to pipeline names. Writes per_run.csv, per_account.csv, jobs.csv, timeline.svg and
prints the per-run table as Markdown.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import statistics
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta
from pathlib import Path

RUN = re.compile(r"run_[0-9A-Z]{26}")
UNITS = {"K": 1 / 1024, "M": 1, "G": 1024, "T": 1024 * 1024}


@dataclass
class Job:
    job_id: str
    name: str
    run_id: str
    account: str
    partition: str
    state: str
    submit: datetime
    start: datetime | None
    end: datetime | None
    wait_s: int | None
    elapsed_s: int
    cpus: int
    req_mem_mb: int | None
    peak_mb: int | None


@dataclass
class Sample:
    at: datetime
    load: float
    pending: int
    running: int


def _time(text: str) -> datetime | None:
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None


def _mb(text: str) -> int | None:
    m = re.fullmatch(r"([\d.]+)([KMGT])?[nc]?", text.strip())
    return round(float(m.group(1)) * UNITS[m.group(2) or "M"]) if m else None


def parse_sacct(text: str) -> list[Job]:
    lines = [ln.split("|") for ln in text.strip().splitlines()]
    head, rows = lines[0], lines[1:]
    jobs: dict[str, Job] = {}
    peaks: dict[str, int] = {}
    for row in rows:
        r = dict(zip(head, row))
        base, _, step = r["JobID"].partition(".")
        if step:
            mb = _mb(r.get("MaxRSS", ""))
            if mb is not None:
                peaks[base] = max(peaks.get(base, 0), mb)
            continue
        run = RUN.search(r.get("WorkDir", ""))
        submit = _time(r["Submit"])
        if not run or submit is None:
            continue
        start, end = _time(r["Start"]), _time(r["End"])
        jobs[base] = Job(
            job_id=base,
            name=r["JobName"],
            run_id=run.group(0),
            account=r["Account"],
            partition=r["Partition"],
            state=r["State"].split()[0],
            submit=submit,
            start=start,
            end=end,
            wait_s=round((start - submit).total_seconds()) if start else None,
            elapsed_s=int(r.get("ElapsedRaw") or 0),
            cpus=int(r.get("ReqCPUS") or 0),
            req_mem_mb=_mb(r.get("ReqMem", "")),
            peak_mb=None,
        )
    for job_id, job in jobs.items():
        job.peak_mb = peaks.get(job_id)
    return list(jobs.values())


def _waits(jobs: list[Job]) -> list[int]:
    return sorted(j.wait_s for j in jobs if j.wait_s is not None)


def _p90(values: list[int]) -> int | None:
    return values[min(len(values) - 1, int(0.9 * len(values)))] if values else None


def per_run(jobs: list[Job], names: dict[str, str]) -> list[dict]:
    rows = []
    for run_id in dict.fromkeys(j.run_id for j in sorted(jobs, key=lambda j: j.submit)):
        mine = [j for j in jobs if j.run_id == run_id]
        waits = _waits(mine)
        peaks = [j.peak_mb for j in mine if j.peak_mb is not None]
        starts = [j.start for j in mine if j.start]
        ends = [j.end for j in mine if j.end]
        rows.append(
            {
                "run_id": run_id,
                "pipeline": names.get(run_id, run_id[-8:]),
                "accounts": ",".join(sorted({j.account for j in mine})),
                "jobs": len(mine),
                "failed": sum(j.state not in ("COMPLETED", "RUNNING", "PENDING") for j in mine),
                "wait_median_s": round(statistics.median(waits)) if waits else None,
                "wait_p90_s": _p90(waits),
                "wait_max_s": waits[-1] if waits else None,
                "first_submit": min(j.submit for j in mine).isoformat(timespec="minutes"),
                "first_start": min(starts).isoformat(timespec="minutes") if starts else "",
                "last_end": max(ends).isoformat(timespec="minutes") if ends else "",
                "cpu_h": round(sum(j.cpus * j.elapsed_s for j in mine) / 3600, 2),
                "peak_mb": max(peaks) if peaks else None,
                "max_req_mb": max((j.req_mem_mb or 0) for j in mine) or None,
            }
        )
    return rows


def per_account(jobs: list[Job]) -> list[dict]:
    rows = []
    for account in sorted({j.account for j in jobs}):
        mine = [j for j in jobs if j.account == account]
        waits = _waits(mine)
        rows.append(
            {
                "account": account,
                "runs": len({j.run_id for j in mine}),
                "jobs": len(mine),
                "wait_median_s": round(statistics.median(waits)) if waits else None,
                "wait_p90_s": _p90(waits),
                "wait_max_s": waits[-1] if waits else None,
                "cpu_h": round(sum(j.cpus * j.elapsed_s for j in mine) / 3600, 2),
            }
        )
    return rows


def parse_queue(text: str) -> list[Sample]:
    samples: list[Sample] = []
    for line in text.splitlines():
        if line.startswith("# "):
            parts = line[2:].split()
            at = _time(parts[0])
            if at is not None:
                samples.append(Sample(at.replace(tzinfo=None), float(parts[2]), 0, 0))
        elif samples and "|" in line:
            state = line.split("|")[4]
            samples[-1].pending += state == "PENDING"
            samples[-1].running += state == "RUNNING"
    return samples


def timeline_svg(
    jobs: list[Job],
    samples: list[Sample],
    names: dict[str, str],
    lives: dict[str, tuple[datetime, datetime | None]] | None = None,
) -> str:
    """Runs as lanes (light: jobs pending, dark: jobs running), each run's life from the server
    (`lives`, created to ended: the head's pre-pull holds no job) as a thin line, and my pending
    jobs and the login node's load as lines under them. Plain SVG, no library."""
    lives = lives or {}
    first = {j.run_id: j.submit for j in sorted(jobs, key=lambda j: j.submit, reverse=True)}
    order = sorted(set(first) | set(lives), key=lambda r: lives[r][0] if r in lives else first[r])
    runs = [{"run_id": r, "pipeline": names.get(r, r[-8:])} for r in order]
    times = [j.submit for j in jobs] + [j.end for j in jobs if j.end] + [s.at for s in samples]
    times += [t for life in lives.values() for t in life if t is not None]
    t0, t1 = min(times), max(times)
    span = max((t1 - t0).total_seconds(), 1)
    left, width, lane, gap = 260, 900, 18, 6
    chart_h = 120
    height = 40 + len(runs) * (lane + gap) + chart_h + 50

    def x(t: datetime) -> float:
        return round(left + (t - t0).total_seconds() / span * width, 1)

    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{left + width + 20}" height="{height}"'
        ' font-family="sans-serif" font-size="11">',
        "<style>.p{fill:#c9d7e8}.r{fill:#2b6cb0}.f{fill:#c0392b}text{fill:#333}</style>",
        f'<text x="{left}" y="16">{t0:%Y-%m-%d %H:%M} to {t1:%H:%M}; light: pending, dark: running,'
        " red: failed, grey line: the run's life (head and pre-pull)</text>",
    ]
    for i, run in enumerate(runs):
        y = 30 + i * (lane + gap)
        out.append(f'<g class="lane"><text x="4" y="{y + 13}">{run["pipeline"][:42]}</text>')
        if run["run_id"] in lives:
            born, ended = lives[run["run_id"]]
            out.append(
                f'<line class="life" x1="{x(born)}" y1="{y + lane / 2}" x2="{x(ended or t1)}"'
                f' y2="{y + lane / 2}" stroke="#888" stroke-width="1.5"/>'
            )
        for j in (j for j in jobs if j.run_id == run["run_id"]):
            start = j.start or t1
            out.append(
                f'<rect class="p" x="{x(j.submit)}" y="{y}" width="{max(x(start) - x(j.submit), 0.5)}" height="{lane}"/>'
            )
            if j.start:
                cls = "r" if j.state in ("COMPLETED", "RUNNING") else "f"
                end = j.end or t1
                out.append(
                    f'<rect class="{cls}" x="{x(j.start)}" y="{y + 3}" width="{max(x(end) - x(j.start), 0.5)}" height="{lane - 6}"/>'
                )
        out.append("</g>")
    base = 30 + len(runs) * (lane + gap) + chart_h
    if samples:
        top = max(max(s.pending for s in samples), max(s.load for s in samples), 1)

        def path(values: list[float]) -> str:
            return " ".join(
                f"{x(s.at)},{round(base - v / top * chart_h, 1)}" for s, v in zip(samples, values)
            )

        out.append(
            f'<polyline class="pending" fill="none" stroke="#e67e22" points="{path([s.pending for s in samples])}"/>'
        )
        out.append(
            f'<polyline class="load" fill="none" stroke="#7f8c8d" points="{path([s.load for s in samples])}"/>'
        )
        out.append(f'<text x="4" y="{base - chart_h + 10}">0 to {top:.0f}</text>')
        out.append(f'<text x="4" y="{base - chart_h + 26}" fill="#e67e22">my pending jobs</text>')
        out.append(f'<text x="4" y="{base - chart_h + 42}">login1 load (1 min)</text>')
    out.append(f'<line x1="{left}" y1="{base}" x2="{left + width}" y2="{base}" stroke="#999"/>')
    hour = t0.replace(minute=0, second=0, microsecond=0)
    while hour <= t1:
        if hour >= t0:
            out.append(f'<text x="{x(hour)}" y="{base + 16}">{hour:%H:%M}</text>')
        hour += timedelta(hours=1)
    out.append("</svg>")
    return "\n".join(out)


def _csv(path: Path, rows: list[dict]) -> None:
    if not rows:
        return
    with path.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def main() -> None:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("--sacct", type=Path, required=True)
    ap.add_argument("--queue", type=Path)
    ap.add_argument("--names", type=Path, help="JSON {run_id: pipeline}")
    ap.add_argument(
        "--lives", type=Path, help="JSON {run_id: [created, ended or null]}, local time"
    )
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    names = json.loads(a.names.read_text()) if a.names else {}
    jobs = parse_sacct(a.sacct.read_text())
    samples = parse_queue(a.queue.read_text()) if a.queue else []
    a.out.mkdir(parents=True, exist_ok=True)
    runs = per_run(jobs, names)
    _csv(a.out / "per_run.csv", runs)
    _csv(a.out / "per_account.csv", per_account(jobs))
    _csv(
        a.out / "jobs.csv",
        [
            {
                **asdict(j),
                "submit": j.submit.isoformat(),
                "start": j.start and j.start.isoformat(),
                "end": j.end and j.end.isoformat(),
            }
            for j in jobs
        ],
    )
    lives = {
        r: (datetime.fromisoformat(c), datetime.fromisoformat(e) if e else None)
        for r, (c, e) in (json.loads(a.lives.read_text()) if a.lives else {}).items()
    }
    (a.out / "timeline.svg").write_text(timeline_svg(jobs, samples, names, lives))
    cols = [
        "pipeline",
        "accounts",
        "jobs",
        "failed",
        "wait_median_s",
        "wait_p90_s",
        "wait_max_s",
        "cpu_h",
        "peak_mb",
        "max_req_mb",
    ]
    print("| " + " | ".join(cols) + " |\n|" + "---|" * len(cols))
    for r in runs:
        print("| " + " | ".join("" if r[c] is None else str(r[c]) for c in cols) + " |")


if __name__ == "__main__":
    main()

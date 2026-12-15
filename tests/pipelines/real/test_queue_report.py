"""queue_report.py: per-run queue waits, accounts and the night's timeline from sacct and squeue samples."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import queue_report as q  # noqa: E402

R1 = "run_01AAAAAAAAAAAAAAAAAAAAAAAA"
R2 = "run_01BBBBBBBBBBBBBBBBBBBBBBBB"
HEAD = "JobID|JobName|Account|Partition|Submit|Start|End|State|ReqMem|MaxRSS|ReqCPUS|ElapsedRaw|WorkDir"
SACCT = f"""{HEAD}
100|nf-FASTQC|korbel|htc-el10|2026-12-14T22:00:00|2026-12-14T22:01:00|2026-12-14T22:11:00|COMPLETED|4G||2|600|/scratch/t/runs/{R1}/launch/work/ab/cd
100.batch|batch|korbel||2026-12-14T22:01:00|2026-12-14T22:01:00|2026-12-14T22:11:00|COMPLETED||1048576K|2|600|
101|nf-MULTIQC|korbel|htc-el10|2026-12-14T22:00:00|2026-12-14T22:05:00|2026-12-14T22:06:00|FAILED|2000M||1|60|/scratch/t/runs/{R1}/launch/work/ef/gh
101.batch|batch|korbel||2026-12-14T22:05:00|2026-12-14T22:05:00|2026-12-14T22:06:00|FAILED||2048000K|1|60|
200|rule_a|datasci|htc-el10|2026-12-14T22:02:00|2026-12-14T22:12:00|2026-12-14T22:22:00|COMPLETED|8G||4|600|/scratch/t/runs/{R2}/launch
300|other|korbel|htc-el8|2026-12-14T22:00:00|Unknown|Unknown|PENDING|1G||1|0|/g/someone/else
"""
QUEUE = """# 2026-12-14T22:00:00+01:00 load 30.1 29.0 28.0
2026-12-14T22:00:00+01:00|100|korbel|htc-el10|PENDING|Priority|2026-12-14T22:00:00|N/A|nf-FASTQC|/x
2026-12-14T22:00:00+01:00|101|korbel|htc-el10|PENDING|Priority|2026-12-14T22:00:00|N/A|nf-MULTIQC|/x
# 2026-12-14T22:02:00+01:00 load 41.5 30.0 28.0
2026-12-14T22:02:00+01:00|100|korbel|htc-el10|RUNNING|None|2026-12-14T22:00:00|2026-12-14T22:01:00|nf-FASTQC|/x
"""


def test_jobs_are_mapped_to_runs_by_workdir_and_steps_give_the_peak() -> None:
    jobs = q.parse_sacct(SACCT)
    assert [j.job_id for j in jobs] == ["100", "101", "200"]  # 300 is not a run's job
    first = jobs[0]
    assert first.run_id == R1 and first.account == "korbel"
    assert first.wait_s == 60 and first.elapsed_s == 600
    assert first.req_mem_mb == 4096 and first.peak_mb == 1024
    assert jobs[1].req_mem_mb == 2000 and jobs[1].peak_mb == 2000


def test_per_run_summary() -> None:
    rows = {r["run_id"]: r for r in q.per_run(q.parse_sacct(SACCT), {R1: "fetchngs"})}
    r1 = rows[R1]
    assert r1["pipeline"] == "fetchngs" and r1["jobs"] == 2 and r1["failed"] == 1
    assert r1["wait_median_s"] == 180 and r1["wait_max_s"] == 300
    assert r1["cpu_h"] == round((2 * 600 + 60) / 3600, 2)
    assert r1["peak_mb"] == 2000 and r1["accounts"] == "korbel"
    assert rows[R2]["pipeline"] == R2[-8:] and rows[R2]["accounts"] == "datasci"


def test_per_account_summary() -> None:
    acc = {a["account"]: a for a in q.per_account(q.parse_sacct(SACCT))}
    assert acc["korbel"]["jobs"] == 2 and acc["datasci"]["wait_median_s"] == 600


def test_queue_samples_give_pending_running_and_load() -> None:
    samples = q.parse_queue(QUEUE)
    assert [(s.pending, s.running, s.load) for s in samples] == [(2, 0, 30.1), (0, 1, 41.5)]


def test_timeline_svg_has_one_lane_per_run_and_the_load_line() -> None:
    jobs = q.parse_sacct(SACCT)
    svg = q.timeline_svg(jobs, q.parse_queue(QUEUE), {R1: "fetchngs"})
    assert svg.startswith("<svg") and svg.count('class="lane"') == 2
    assert "fetchngs" in svg and 'class="load"' in svg and 'class="pending"' in svg


def test_timeline_draws_each_runs_life_also_one_with_no_job() -> None:
    """The hours a run spends in its head (the image pre-pull) hold no SLURM job: each run's
    life, from the server's created to ended, is a line of its own lane, and a run that never
    reached SLURM still has a lane."""
    from datetime import datetime

    r3 = "run_01CCCCCCCCCCCCCCCCCCCCCCCC"
    lives = {
        R1: (datetime(2026, 12, 14, 21, 50), datetime(2026, 12, 14, 22, 12)),
        r3: (datetime(2026, 12, 14, 21, 55), None),
    }
    svg = q.timeline_svg(q.parse_sacct(SACCT), q.parse_queue(QUEUE), {r3: "taxprofiler"}, lives)
    assert svg.count('class="lane"') == 3 and svg.count('class="life"') == 2
    assert "taxprofiler" in svg

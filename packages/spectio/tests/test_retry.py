"""The retry with more memory or time (`runner/retry.py`, api §5.7). The records are `sacct -P`
lines written from the round 13 figures (docs/progress/T1-corpus.md), not recordings."""

from pathlib import Path

import pytest

from spectio.runner import retry

# JobIDRaw|State|ReqMem|MaxRSS|ElapsedRaw|TimelimitRaw|TotalCPU|Partition
MAKETDF = """\
409279|TIMEOUT|8G||7222|120|01:40:00|htc
409279.batch|CANCELLED||5000K|7222||00:00:01|htc
409279.0|OUT_OF_MEMORY||8657900K|7222||01:40:00|htc
"""
DOWNLOAD = """\
405217|TIMEOUT|8G||7200|120|00:00:41|htc
405217.batch|CANCELLED||211324K|7200||00:00:41|htc
"""
RECALIBRATE = """\
411584|TIMEOUT|1G||7206|120|01:55:00|htc
411584.0|FAILED||931620K|7206||01:55:00|htc
"""


def _job(text: str) -> retry.Job:
    job = retry.parse_sacct(text)
    assert job is not None
    return job


def test_retry_after_an_oom_step_doubles_the_memory_used() -> None:
    found = retry.decide("maketdf", _job(MAKETDF.replace("|TIMEOUT|", "|FAILED|")))
    assert (found.mem_mib, found.time_min) == (17 * 1024, None)
    assert found.note == "maketdf: out of memory at 8.3 GB of 8 GB, retried with 17 GB"


def test_retry_memory_is_capped_at_the_partition() -> None:
    found = retry.decide("maketdf", _job(MAKETDF), max_mib=12_000, max_min=180)
    assert (found.mem_mib, found.time_min) == (12_000, 180)
    found = retry.decide("maketdf", _job(MAKETDF), max_mib=8192, max_min=120)
    assert (found.mem_mib, found.time_min) == (None, None)
    assert "partition's limit" in (found.note or "")


def test_retry_a_busy_timeout_doubles_the_time() -> None:
    found = retry.decide("recalibrate", _job(RECALIBRATE))
    assert (found.mem_mib, found.time_min) == (None, 240)
    assert found.note == "recalibrate: time limit of 120 min reached, retried with 240 min"


def test_retry_nothing_for_a_hung_job_or_another_failure() -> None:
    found = retry.decide("download_genome", _job(DOWNLOAD))
    assert (found.mem_mib, found.time_min) == (None, None)
    assert found.note == "download_genome: stuck: no CPU used in 2 h, not given more time"
    for state in ("FAILED", "NODE_FAIL", "CANCELLED by 7"):
        job = _job(f"1|{state}|8G||60|120|00:00:50|htc\n")
        assert retry.decide("tool", job) == retry.Decision()
    assert retry.parse_sacct("") is None


def test_retry_partition_caps(monkeypatch: pytest.MonkeyPatch) -> None:
    lines = "htc*|256000+|7-00:00:00\nhtc*|512000|7-00:00:00\ngpu|64000|infinite\n"
    monkeypatch.setattr(retry, "_run", lambda args: lines)
    assert retry.partition_caps("htc") == (512_000, 10_080)
    assert retry.partition_caps(None) == (512_000, 10_080)
    assert retry.partition_caps("gpu") == (64_000, None)


def test_retry_reads_the_job_before_this_one(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    logs = tmp_path / ".snakemake/slurm_logs/rule_maketdf/s1"
    logs.mkdir(parents=True)
    for job in (409279, 409280):
        (logs / f"{job}.log").touch()
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("SLURM_JOB_ID", raising=False)
    assert retry.previous_job("maketdf", "s1") == "409280"
    monkeypatch.setenv("SLURM_JOB_ID", "409280")
    assert retry.previous_job("maketdf", "s1") == "409279"
    asked: list[list[str]] = []

    def run(args: list[str]) -> str:
        asked.append(args)
        return MAKETDF if args[0] == "sacct" else ""

    monkeypatch.setattr(retry, "_run", run)
    retry._retry.cache_clear()
    assert retry.mem("maketdf", ["s1"], 1, 8192) == 8192 and not asked
    assert retry.mem("maketdf", ["s1"], 2, 8192) == 17 * 1024
    assert asked[0][-1] == "409279"
    assert retry.runtime("maketdf", ["s1"], 2, 120) == 240
    retry._retry.cache_clear()

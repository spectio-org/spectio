"""One retry with more memory or time for a SLURM job that ran out of it (api §5.7).

Standard library only: the head copies this file into `.spectio/pylib/spectio_retry.py`, and the
launch's `--set-resources` expressions call `mem` and `runtime` inside Snakemake, on every attempt.
The decision comes from the scheduler's record of the failed job (`sacct`), not its exit code.
"""

import glob
import math
import os
import subprocess
import sys
from dataclasses import dataclass
from functools import cache

GIB = 1024  # MiB
BUSY = 0.1  # CPU time over elapsed time above which a timed-out job was working, not hung
_UNITS = {"K": 1 / 1024, "M": 1, "G": 1024, "T": 1024 * 1024}
SACCT_FIELDS = "JobIDRaw,State,ReqMem,MaxRSS,ElapsedRaw,TimelimitRaw,TotalCPU,Partition"


@dataclass(frozen=True)
class Job:
    state: str
    oom: bool  # the job or one of its steps was killed for memory
    req_mib: float | None
    rss_mib: float | None  # the largest step's; at a kill, a lower bound
    elapsed_s: int | None
    limit_min: int | None
    cpu_s: float | None
    partition: str


@dataclass(frozen=True)
class Decision:
    mem_mib: int | None = None  # the retry's value; None keeps the launch's
    time_min: int | None = None
    note: str | None = None  # in words, with the numbers, for the run's log


def _mib(text: str) -> float | None:
    text = text.rstrip("nc")  # an older ReqMem is per node or per CPU
    if not text or text[-1] not in _UNITS:
        return None
    try:
        return float(text[:-1]) * _UNITS[text[-1]]
    except ValueError:
        return None


def _seconds(text: str) -> float | None:
    """`[D-][HH:]MM:SS[.mmm]`."""
    days, _, clock = text.rpartition("-")
    try:
        total = 0.0
        for part in clock.split(":"):
            total = total * 60 + float(part)
        return total + int(days or 0) * 86_400
    except ValueError:
        return None


def parse_sacct(text: str) -> Job | None:
    """The job of `sacct -n -P -o SACCT_FIELDS -j <id>`: its own line and its steps'."""
    rows = [line.split("|") for line in text.splitlines()]
    rows = [row for row in rows if len(row) == len(SACCT_FIELDS.split(","))]
    main = next((row for row in rows if "." not in row[0]), None)
    if main is None:
        return None
    rss = [value for row in rows if (value := _mib(row[3])) is not None]
    state = main[1].split(" ")[0]
    return Job(
        state=state,
        oom=any(row[1] == "OUT_OF_MEMORY" for row in rows),
        req_mib=_mib(main[2]),
        rss_mib=max(rss, default=None),
        elapsed_s=int(main[4]) if main[4].isdigit() else None,
        limit_min=int(main[5]) if main[5].isdigit() else None,
        cpu_s=_seconds(main[6]),
        partition=main[7],
    )


def _gb(mib: float) -> str:
    return f"{round(mib / GIB, 1):g} GB"


def decide(rule: str, job: Job, max_mib: int | None = None, max_min: int | None = None) -> Decision:
    """Memory for an out-of-memory kill: twice the larger of what was asked and what was used,
    up to a whole GiB. Time for a timeout of a job that was using CPU: twice the limit. Both
    capped at the partition's. Anything else, and a timeout of a hung job, gets nothing more."""
    mem = minutes = None
    notes = []
    if job.oom or job.state == "OUT_OF_MEMORY":
        used = max(job.req_mib or 0, job.rss_mib or 0)
        if used:
            mem = math.ceil(2 * used / GIB) * GIB
            mem = mem if max_mib is None else min(mem, max_mib)
            seen = f"out of memory at {_gb(job.rss_mib or used)}"
            if job.req_mib:
                seen += f" of {_gb(job.req_mib)}"
            if job.req_mib and mem <= job.req_mib:
                notes.append(f"{seen}, already at the partition's limit")
                mem = None
            else:
                notes.append(f"{seen}, retried with {_gb(mem)}")
    if job.state == "TIMEOUT" and job.limit_min:
        busy = bool(job.elapsed_s) and (job.cpu_s or 0) / job.elapsed_s > BUSY
        if not busy:
            hours = f"{round((job.elapsed_s or 0) / 3600, 1):g} h"
            notes.append(f"stuck: no CPU used in {hours}, not given more time")
        else:
            minutes = 2 * job.limit_min
            minutes = minutes if max_min is None else min(minutes, max_min)
            if minutes <= job.limit_min:
                notes.append(f"time limit of {job.limit_min} min is the partition's limit")
                minutes = None
            else:
                notes.append(
                    f"time limit of {job.limit_min} min reached, retried with {minutes} min"
                )
    return Decision(mem, minutes, f"{rule}: {'; '.join(notes)}" if notes else None)


def _run(args: list[str]) -> str:
    try:
        done = subprocess.run(args, capture_output=True, text=True, timeout=30, check=False)  # noqa: S603
    except (OSError, subprocess.SubprocessError):
        return ""
    return done.stdout if done.returncode == 0 else ""


def partition_caps(partition: str | None) -> tuple[int | None, int | None]:
    """The most memory (MiB, the largest node's) and time (minutes) a job of `partition`, the
    site's default when None, can ask for; None for unknown or unlimited."""
    mems: list[int] = []
    minutes = None
    for line in _run(["sinfo", "-h", "-o", "%P|%m|%l"]).splitlines():
        name, _, rest = line.partition("|")
        mem, _, limit = rest.partition("|")
        if name.rstrip("*") != partition if partition else not name.endswith("*"):
            continue
        if mem.rstrip("+").isdigit():
            mems.append(int(mem.rstrip("+")))
        if (seconds := _seconds(limit)) is not None:
            # "MM:SS" is under an hour; sinfo writes hours and days in full
            minutes = int(seconds // 60)
    return max(mems, default=None), minutes


def previous_job(rule: str, wildcards: str) -> str | None:
    """The SLURM job of the last attempt, by the executor plugin's log path under the engine's
    directory: `.snakemake/slurm_logs/rule_<rule>/<wildcards>/<jobid>.log`. Inside a job, only
    jobs before it count."""
    base = os.path.join(".snakemake", "slurm_logs", f"rule_{glob.escape(rule)}")
    where = os.path.join(base, glob.escape(wildcards)) if wildcards else base
    own = os.environ.get("SLURM_JOB_ID", "")
    ids = [
        int(stem)
        for path in glob.glob(os.path.join(where, "*.log"))
        if (stem := os.path.basename(path)[:-4]).isdigit()
    ]
    ids = [i for i in ids if not own.isdigit() or i < int(own)]
    return str(max(ids)) if ids else None


@cache
def _retry(rule: str, wildcards: str, attempt: int) -> Decision:
    job_id = previous_job(rule, wildcards)
    if job_id is None:
        return Decision()
    job = parse_sacct(_run(["sacct", "-n", "-P", "-o", SACCT_FIELDS, "-j", job_id]))
    if job is None:
        return Decision()
    found = decide(rule, job, *partition_caps(job.partition))
    if found.note and "SLURM_JOB_ID" not in os.environ:  # once, in the head's output
        print(f"spectio: {found.note}", file=sys.stderr, flush=True)
    return found


def mem(rule: str, wildcards: object, attempt: int, base: int) -> int:
    if attempt < 2:
        return base
    return _retry(rule, "_".join(map(str, wildcards)), attempt).mem_mib or base


def runtime(rule: str, wildcards: object, attempt: int, base: int) -> int:
    if attempt < 2:
        return base
    return _retry(rule, "_".join(map(str, wildcards)), attempt).time_min or base

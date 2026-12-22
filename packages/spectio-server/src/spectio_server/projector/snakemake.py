"""The Snakemake mapping of api §7.2 (P1 Assumption 16), and the launch's end on the head's exit.

A task is keyed by rule + wildcards (synthesis §2ter), the wildcards as sorted `k=v` pairs joined
with ", " (no wildcard: no tag). `job_finished` and `job_error` carry the `jobid` only, so
`snakemake_jobs` keeps the task of each jobid in the launch.

Snakemake 9.27.1 logs `job_started` for the jobs it selects, then `job_info` as each one runs
(`scheduling/job_scheduler.py:333-338`; `snakemake-interface-executor-plugins` 9.4.0,
`executors/base.py:60-73,85-86,108-109`), and reports no separate submit. So `job_info` opens
the attempt: `running` when the job runs at once (a local executor, or a `localrule` job), and
`submitted` when the run's executor is SLURM and the server watches `squeue`, since the job
may sit in the queue (§7.2, #385, 2026-11-25) — it is the first for its task, or the next
after a failed one, since a retried job comes back with the same jobid and no attempt number
(T2 note, row 16); the stall watch moves it to `running` when SLURM starts it (schedulers §3.9).
`job_started` is logged only. `job_finished` gives `succeeded`, `job_error` `failed`.

No engine event ends a Snakemake launch: its head's exit code does (`head_exit`). On a non-zero
exit the run's failure takes the text of the last `error` record, or, with none and no attempt
at all, the end of the engine's output from the head report (#352, 2026-11-26), and blames the
launch's last failed job when no later attempt of its task ran. A run started from a terminal has
no exit code: once the PID check sees its head gone, its spool ends it (`spool_end`, assumed:
inbox #113).
"""

from typing import Any

from pydantic import BaseModel
from sqlalchemy import func, insert, select, update

from spectio.environments import executor_of
from spectio_sdk.events import (
    SnakemakeJobError,
    SnakemakeJobFinished,
    SnakemakeJobInfo,
    SnakemakeOutputPath,
    SnakemakeProgress,
    SnakemakeRunInfo,
    SnakemakeSlurmSubmitted,
    SnakemakeWorkflowStarted,
)
from spectio_server.failure import (
    SchedulerInfo,
    parse_smk_slurm_message,
    smk_request,
    smk_resources,
)
from spectio_server.files.taskfiles import launch_rel, log_kind, native_id
from spectio_server.ids import new_id
from spectio_server.projector import targets
from spectio_server.projector.runs import (
    OPEN_ATTEMPT_STATES,
    TERMINAL,
    Projection,
    failure_json,
)
from spectio_server.stages import freeze
from spectio_server.stages.state import DONE
from spectio_server.store.schema import (
    attempts,
    events,
    launches,
    run_output_events,
    run_processes,
    runs,
    snakemake_jobs,
    tasks,
    workflow_versions,
    workflows,
)

ERROR_EVENT = "spectio.engine.snakemake.error"
DECIDED_EVENT = "spectio.gate.decided"  # the launches before it ended well (T12)
PROGRESS_EVENT = "spectio.engine.snakemake.progress"
MAX_LOGS = 32  # paths kept per attempt: a rule's `log:` files and its SLURM job log
MAX_OUTPUTS = 64  # output paths kept per attempt (P1 Task 34)
TBD = "<TBD>"  # a checkpoint's output before it ran (T2 note)


def project(p: Projection, data: BaseModel, kind: str = "") -> None:
    """Project one `snakemake.<kind>` event, already logged."""
    if isinstance(data, SnakemakeWorkflowStarted):
        p.set_started()
        p.pin_engine_version(data.snakemake_version)
        # before the freeze: a target run has no stages
        targets.capture(p, data.target, "snakemake")
        freeze.freeze(p, data.snakefile_main)
    elif isinstance(data, SnakemakeRunInfo):
        freeze.plan_jobs(p, data.stats, _done_before(p))
    elif isinstance(data, SnakemakeProgress):  # the total grows past each checkpoint
        total = None if data.total is None else data.total + sum(_done_before(p).values())
        p.conn.execute(update(runs).where(runs.c.id == p.run_id).values(tasks_expected=total))
    elif isinstance(data, SnakemakeOutputPath):  # `temp_removed` or `protected` (P1 Task 34)
        _output_event(p, data.path, kind)
    elif p.state in TERMINAL:  # a late job event is logged only (api §8.2)
        return
    elif isinstance(data, SnakemakeJobInfo):
        _job_info(p, data)
    elif isinstance(data, SnakemakeJobFinished):
        _job_end(p, data.job_id, "succeeded")
    elif isinstance(data, SnakemakeSlurmSubmitted):
        _submitted(p, data)
    elif isinstance(data, SnakemakeJobError):
        aux = data.aux.external_jobid if data.aux else None
        _job_end(p, data.jobid, "failed", data.log, aux, parse_smk_slurm_message(data.msg))


def _done_before(p: Projection) -> dict[str, int]:
    """The jobs per rule that ended well in an earlier launch of the run (it went on past a
    gate, T12) and not again in this one: Snakemake plans and counts only what is left."""
    if p.launch_n == 1:
        return {}
    again = (
        select(attempts.c.id)
        .where(attempts.c.task_id == tasks.c.id, attempts.c.launch_n == p.launch_n)
        .exists()
    )
    rows = p.conn.execute(
        select(tasks.c.process_or_rule, func.count())
        .where(tasks.c.run_id == p.run_id, tasks.c.state.in_(DONE), ~again)
        .group_by(tasks.c.process_or_rule)
    )
    return {rule: n for rule, n in rows}


def drives(p: Projection) -> bool:
    """True when the run's workflow is a Snakemake one: its head's exit ends the launch."""
    engine = p.conn.execute(
        select(workflows.c.engine)
        .join(workflow_versions, workflow_versions.c.workflow_id == workflows.c.id)
        .join(runs, runs.c.workflow_version_id == workflow_versions.c.id)
        .where(runs.c.id == p.run_id)
    ).scalar_one()
    return bool(engine == "snakemake")


def from_terminal(p: Projection) -> bool:
    """True for a run started from a terminal (`cli-observed`): its head has no exit code."""
    origin = p.conn.execute(select(runs.c.origin).where(runs.c.id == p.run_id)).scalar_one()
    return bool(origin == "cli-observed")


def _end_time(p: Projection) -> None:
    """The engine's last record is its end; the clock only when it wrote none (inbox #79)."""
    p.event_time = p.conn.execute(
        select(events.c.engine_time)
        .where(events.c.run_id == p.run_id, events.c.engine_time.is_not(None))
        .order_by(events.c.seq.desc())
        .limit(1)
    ).scalar_one_or_none()


def head_exit(p: Projection, exit_code: int, reported: str | None = None) -> None:
    """End the launch on the head's exit code: 0 succeeds, anything else fails. `reported` is
    the head report's own message, the end of the engine's output (#352): the run's failure
    quotes it only when no `error` record came and no job started. A launch that stops at a gate
    (T12) and ends well leaves the run `running`, until `gates` evaluates it."""
    if p.state in TERMINAL or p.state == "awaiting_review":  # a second report of the same end
        return
    _end_time(p)
    p.move("running")  # a launch that wrote no event at all
    p.end_launch()
    if exit_code == 0 and p.until_stage is not None:
        p.set_launch(head_state="succeeded")
    elif exit_code == 0:
        p.move("succeeded")
    else:
        p.move("failed", _failure(p, exit_code, reported))


def spool_end(p: Projection) -> None:
    """End a run started from a terminal whose head is gone, from what its spool shows
    (CR-P3T25-01; assumed, inbox #113): `succeeded` when its last progress is done == total, no
    task is `failed` and no `error` record came after that progress (a retried job logs one
    before it); `failed` with `engine_fault` otherwise."""
    if p.state in TERMINAL:
        return
    _end_time(p)
    last = p.conn.execute(
        select(events.c.seq, events.c.payload)
        .where(events.c.run_id == p.run_id, events.c.type == PROGRESS_EVENT)
        .order_by(events.c.seq.desc())
        .limit(1)
    ).one_or_none()
    progress = last.payload if last is not None else {}
    error = p.conn.execute(
        select(events.c.payload)
        .where(
            events.c.run_id == p.run_id,
            events.c.type == ERROR_EVENT,
            events.c.seq > (last.seq if last is not None else 0),
        )
        .order_by(events.c.seq.desc())
        .limit(1)
    ).scalar_one_or_none()
    failed = p.conn.execute(
        select(tasks.c.id).where(tasks.c.run_id == p.run_id, tasks.c.state == "failed").limit(1)
    ).first()
    done, total = progress.get("done"), progress.get("total")
    p.move("running")  # a launch that wrote no event at all
    p.end_launch()
    if total is not None and done == total and failed is None and error is None:
        p.move("succeeded")
        return
    said = (error or {}).get("msg") or (
        f"its last progress: {done} of {total} jobs"
        if last is not None
        else "it holds no progress record"
    )
    message = (
        "Started from a terminal: Snakemake sends no end event and its exit code is not known, "
        f"so this end is assumed from its spool ({said})."
    )
    p.move("failed", failure_json("engine_fault", message))


def _open_state(p: Projection, data: SnakemakeJobInfo) -> str:
    """The state `job_info` opens the attempt in (api §7.2, #385, 2026-11-25): `submitted`
    while the SLURM executor may still hold the job in its queue, and `running` for a job
    that starts at once — a local executor, or a `localrule` job, which never reaches SLURM's
    queue. The stall watch moves a `submitted` attempt when SLURM runs the job; with no
    watch (no `squeue` configured) nothing would, so the attempt opens `running` as before."""
    if data.local or not p.queue_watched:
        return "running"
    env = p.conn.execute(
        select(runs.c.environment).where(runs.c.id == p.run_id)
    ).scalar_one_or_none()
    return "submitted" if executor_of(env) == "slurm" else "running"


def _job_info(p: Projection, data: SnakemakeJobInfo) -> None:
    tag = ", ".join(f"{k}={v}" for k, v in sorted(data.wildcards.items())) or None
    task_id = p.task_id(data.rule_name, tag, None)
    key = (snakemake_jobs.c.launch_id == p.launch_id) & (snakemake_jobs.c.jobid == data.jobid)
    if not p.conn.execute(update(snakemake_jobs).where(key).values(task_id=task_id)).rowcount:
        p.conn.execute(
            insert(snakemake_jobs).values(launch_id=p.launch_id, jobid=data.jobid, task_id=task_id)
        )
    if data.is_checkpoint:
        p.conn.execute(
            update(run_processes)
            .where(run_processes.c.run_id == p.run_id, run_processes.c.name == data.rule_name)
            .values(is_checkpoint=True)
        )
    last = _last_attempt(p, task_id)
    if last is not None and last.state != "failed":
        return  # already open, or a re-announced job that has ended: no new attempt
    request = None if data.local else smk_request(data.threads, data.resources)
    slurm = None if data.local else {"request": request, "custom_options": data.custom_options}
    p.conn.execute(
        insert(attempts).values(
            id=new_id("att"),
            created_at=p.now,
            task_id=task_id,
            n=1 if last is None else last.n + 1,
            launch_n=p.launch_n,
            state=_open_state(p, data),
            logs=_logs(p, [], data.log),
            resources=_resources(p, data),
            outputs=_outputs(p, data.output),
            slurm=slurm,
        )
    )
    p.sync_tasks([task_id])


def _resources(p: Projection, data: SnakemakeJobInfo) -> dict[str, Any]:
    """The requested threads, memory and runtime, and the benchmark file's path when it lies in
    the launch directory (req. 13), read when the job is viewed (P1 Task 29)."""
    found = smk_resources(data.threads, data.resources)
    roots = p.roots()
    if data.benchmark and roots is not None:
        if (rel := launch_rel(roots.launch_dir, data.benchmark)) is not None:
            found["benchmark"] = str(rel)
        else:
            p.dropped["path_outside_run"] += 1
    return found


def _logs(p: Projection, kept: list[dict[str, str]], paths: list[str]) -> list[dict[str, str]]:
    """`kept` and the paths of `paths` that resolve in the launch directory (req. 13), each
    once, with its kind, at most `MAX_LOGS` in all; the others are counted, not kept
    (SEC-P3T28-05: the events are untrusted, and this runs on the writer)."""
    roots = p.roots()
    found = list(kept)
    if roots is None:
        return found
    seen = {log["path"] for log in found}
    for path in paths:
        rel = launch_rel(roots.launch_dir, path)
        if rel is None:
            p.dropped["path_outside_run"] += 1
        elif str(rel) in seen:
            continue
        elif len(found) >= MAX_LOGS:
            p.dropped["logs_capped"] += 1
        else:
            seen.add(str(rel))
            found.append({"path": str(rel), "kind": log_kind(rel)})
    return found


def _outputs(p: Projection, paths: list[str]) -> list[str] | None:
    """The job's outputs that resolve in the launch directory, and `<TBD>`, each once, at most
    `MAX_OUTPUTS`; each is also the run's `output` row, once, which a removal or protection
    text must name to be kept (SEC-P3T33-03)."""
    roots = p.roots()
    if roots is None:
        return None
    found: list[str] = []
    for path in paths:
        rel = TBD if path == TBD else launch_rel(roots.launch_dir, path)
        if rel is None:
            p.dropped["path_outside_run"] += 1
        elif str(rel) in found:
            continue
        elif len(found) >= MAX_OUTPUTS:
            p.dropped["outputs_capped"] += 1
        else:
            found.append(str(rel))
            if rel != TBD:
                _output_row(p, str(rel), "output")
    return found


def _output_row(p: Projection, path: str, kind: str) -> bool:
    """Record (run, path, kind) once; False when it was already."""
    key = (
        (run_output_events.c.run_id == p.run_id)
        & (run_output_events.c.path == path)
        & (run_output_events.c.kind == kind)
    )
    if p.conn.execute(select(run_output_events.c.id).where(key)).first() is not None:
        return False
    p.conn.execute(
        insert(run_output_events).values(
            id=new_id("out"),
            created_at=p.now,
            run_id=p.run_id,
            path=path,
            kind=kind,
            at=p.event_time or p.now,
        )
    )
    return True


def _output_event(p: Projection, path: str, kind: str) -> None:
    """A removal or write-protection text: kept once, for an output of the run's jobs only;
    another path is counted, not kept (the texts come from Snakemake's log, untrusted)."""
    roots = p.roots()
    if roots is None or kind not in ("temp_removed", "protected"):
        return
    rel = launch_rel(roots.launch_dir, path)
    known = (
        (run_output_events.c.run_id == p.run_id)
        & (run_output_events.c.path == str(rel))
        & (run_output_events.c.kind == "output")
    )
    if rel is None:
        p.dropped["path_outside_run"] += 1
    elif p.conn.execute(select(run_output_events.c.id).where(known)).first() is None:
        p.dropped["output_unknown"] += 1
    else:
        _output_row(p, str(rel), kind)


def _open_attempt(p: Projection, jobid: int) -> Any:
    """The last attempt of the job's task, when it is still open; None otherwise."""
    task_id = p.conn.execute(
        select(snakemake_jobs.c.task_id).where(
            snakemake_jobs.c.launch_id == p.launch_id, snakemake_jobs.c.jobid == jobid
        )
    ).scalar_one_or_none()
    if task_id is None:
        return None  # an unknown job: logged, no change
    last = _last_attempt(p, task_id)
    if last is None or last.state not in OPEN_ATTEMPT_STATES:
        return None  # a job already ended: logged, no change
    return last


def _where(p: Projection, last: Any, paths: list[str], job: str | int | None) -> dict[str, Any]:
    """The attempt's new `logs` and `native_id`, from an event's paths and SLURM job ID."""
    values: dict[str, Any] = {"logs": _logs(p, last.logs or [], paths)}
    if job is not None:
        if (found := native_id(job)) is not None:
            values["native_id"] = found
        else:
            p.dropped["bad_native_id"] += 1
    return values


def _submitted(p: Projection, data: SnakemakeSlurmSubmitted) -> None:
    """The SLURM job ID and log path of a submitted job (the logger plugin's reading of the
    executor's info text, P1 Task 7)."""
    last = _open_attempt(p, data.jobid)
    if last is not None:
        values = _where(p, last, [data.log] if data.log else [], data.external_jobid)
        p.conn.execute(update(attempts).where(attempts.c.id == last.id).values(**values))


def _job_end(
    p: Projection,
    jobid: int,
    state: str,
    paths: list[str] | None = None,
    job: str | int | None = None,
    said: SchedulerInfo | None = None,
) -> None:
    last = _open_attempt(p, jobid)
    if last is None:
        return
    values = _where(p, last, paths or [], job)
    if said is not None:  # the SLURM executor plugin's state and reason, never its text
        values["scheduler"] = {"state": said.state, "reason": said.reason}
    p.conn.execute(update(attempts).where(attempts.c.id == last.id).values(state=state, **values))
    if state == "failed":  # on Snakemake, the culprit is the launch's last failed job
        p.set_launch(culprit_attempt_id=last.id)
    p.sync_tasks([last.task_id])


def _last_attempt(p: Projection, task_id: str) -> Any:
    return p.conn.execute(
        select(attempts.c.id, attempts.c.n, attempts.c.state, attempts.c.task_id, attempts.c.logs)
        .where(attempts.c.task_id == task_id, attempts.c.launch_n == p.launch_n)
        .order_by(attempts.c.n.desc())
        .limit(1)
    ).one_or_none()


def _failure(p: Projection, exit_code: int, reported: str | None = None) -> dict[str, Any]:
    """`tool_error` when the launch's last failed job is its task's last attempt, else
    `engine_fault`; the message is the last `error` record's text (already hidden, §14.1), or,
    with none and no attempt of the launch at all, the head report's own text — the end of the
    engine's output (#352, 2026-11-26) — else the exit code. When the SLURM executor plugin
    reported the culprit as `OUT_OF_MEMORY`, the message names that (T1 issue 9); an OOM that
    only sacct or the job's log shows is named by the failure view, which reads the log."""
    gate = (
        select(func.coalesce(func.max(events.c.seq), 0))
        .where(events.c.run_id == p.run_id, events.c.type == DECIDED_EVENT)
        .scalar_subquery()
    )
    payload = p.conn.execute(
        select(events.c.payload)
        .where(events.c.run_id == p.run_id, events.c.type == ERROR_EVENT, events.c.seq > gate)
        .order_by(events.c.seq.desc())
        .limit(1)
    ).scalar_one_or_none()
    msg = (payload or {}).get("msg")
    message = msg or f"snakemake exited with code {exit_code}"
    culprit = p.conn.execute(
        select(
            attempts.c.id,
            attempts.c.task_id,
            attempts.c.n,
            attempts.c.scheduler,
            tasks.c.process_or_rule,
        )
        .join(launches, launches.c.culprit_attempt_id == attempts.c.id)
        .join(tasks, tasks.c.id == attempts.c.task_id)
        .where(launches.c.id == p.launch_id, tasks.c.state == "failed")
    ).one_or_none()
    if culprit is None:
        started = p.conn.execute(  # a job began, in any state: its raw command can be in the tail
            select(attempts.c.id)
            .join(tasks, tasks.c.id == attempts.c.task_id)
            .where(tasks.c.run_id == p.run_id, attempts.c.launch_n == p.launch_n)
            .limit(1)
        ).first()
        if not msg and reported and not started:
            message = reported
        return failure_json("engine_fault", message)
    p.conn.execute(
        update(attempts).where(attempts.c.id == culprit.id).values(failure_class="tool_error")
    )
    if (culprit.scheduler or {}).get("state") == "OUT_OF_MEMORY":
        message = (
            f"Job {culprit.process_or_rule} was killed for using too much memory"
            " (SLURM OUT_OF_MEMORY)"
        )
    return failure_json("tool_error", message, culprit.task_id, culprit.n)

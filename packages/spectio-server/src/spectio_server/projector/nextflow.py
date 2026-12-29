"""The Nextflow mapping of api §7.2, and the run's end on `onFlowComplete` (§7.1, §8.2).

A task is keyed by process + tag (synthesis §2ter), or by process + Nextflow's task `name` when it
has no tag, so untagged instances of one process stay apart (that the name is stable across
retries is [to be validated], inbox #77); an attempt by its task, the launch and the engine's
`attempt` number. Attempt states only move forward. `handler.status` is never read:
`onTaskComplete` takes its state from the trace record's `status` (api §7.2).
"""

import re
from typing import Any

from pydantic import BaseModel
from sqlalchemy import exists, insert, select, update

from spectio_sdk.events import (
    NextflowFlowComplete,
    NextflowFlowCreate,
    NextflowParams,
    NextflowProcess,
    NextflowTask,
)
from spectio_server import resolved
from spectio_server.failure import nf_request, trace_resources
from spectio_server.files.taskfiles import native_id, runner_work_rel, task_work_rel
from spectio_server.ids import new_id
from spectio_server.projector import targets
from spectio_server.projector.runs import TERMINAL, Projection, failure_json
from spectio_server.stages import freeze
from spectio_server.store.schema import attempts, launches, runs, tasks

HOOK_STATES = {
    "onTaskPending": "pending",
    "onTaskSubmit": "submitted",
    "onTaskStart": "running",
    "onTaskCached": "cached",
}
TRACE_STATES = {"COMPLETED": "succeeded", "FAILED": "failed", "ABORTED": "aborted"}
_RANK = {"pending": 0, "submitted": 1, "running": 2}  # every end state ranks 3 (api §7.2)
# An end event with an error and no message, and no task to blame: Nextflow failed in its head, as
# when a container image cannot be pulled before any task starts (T1, 2026-12-08, bacass).
NO_MESSAGE = (
    "Nextflow stopped with an error that names no task, for example an image that could not be "
    "pulled before a task started. Its own output is in the run's head output (Logs)."
)
_INT = re.compile(r"-?[0-9]{1,19}")  # ASCII digits only: `str.isdigit` also takes "²"
_INT64 = range(-(2**63), 2**63)


def project(p: Projection, hook: str, data: BaseModel) -> None:
    """Project one `nextflow.<hook>` event, already logged."""
    if isinstance(data, NextflowFlowCreate) and hook == "onFlowCreate":
        _flow_create(p, data)
    elif hook == "onFlowBegin":
        p.set_started()
        freeze.freeze(p)
    elif isinstance(data, NextflowParams):
        resolved.record_sent(p.conn, p.run_id, data.model_dump(include={"values", "omitted"}))
    elif isinstance(data, NextflowProcess) and data.process:
        if hook == "onProcessCreate":
            p.process(data.process)
        elif hook == "onProcessTerminate":
            freeze.process_ended(p, data.process)
    elif isinstance(data, NextflowTask) and hook != "onFlowError":  # onFlowError has no task
        if p.state not in TERMINAL:  # a late task event is logged only (api §8.2)
            _task(p, hook, data)
    elif isinstance(data, NextflowFlowComplete):
        _flow_complete(p, data)


def _flow_create(p: Projection, data: NextflowFlowCreate) -> None:
    if data.sessionId:
        p.set_launch(engine_session_id=data.sessionId)
    p.pin_engine_version(data.nextflow)
    targets.capture(p, data.target, "nextflow")  # `nextflow module run` (api §5.10)
    # `cleanup` and whether `clusterOptions` is set, never its text (P1 Task 34, SEC-P3T1-11)
    settings = {"cleanup": data.cleanup, "cluster_options": data.clusterOptionsSet}
    p.conn.execute(update(runs).where(runs.c.id == p.run_id).values(engine_settings=settings))


def _task(p: Projection, hook: str, data: NextflowTask) -> None:
    if not data.process:
        return
    if hook == "onTaskComplete":
        status = data.trace.status if data.trace else None
        state = TRACE_STATES.get(status) if isinstance(status, str) else None
    else:
        state = HOOK_STATES.get(hook)
    if state is None:
        return
    task_id = p.task_id(data.process, data.tag, data.name)
    n = data.attempt or 1
    values: dict[str, Any] = {"state": state}
    terminated = state == "failed" and data.errorAction == "TERMINATE"
    if state == "failed":
        values["ignored"] = data.errorAction == "IGNORE"
    if terminated:
        values["failure_class"] = "tool_error"
    if (code := _exit(data)) is not None:
        values["exit"] = code
    values.update(_where(p, data))
    if resources := trace_resources(data.trace):  # requested and measured (P1 Task 29)
        values["resources"] = resources
    row = p.conn.execute(
        select(attempts.c.id, attempts.c.state, attempts.c.slurm).where(
            attempts.c.task_id == task_id, attempts.c.launch_n == p.launch_n, attempts.c.n == n
        )
    ).one_or_none()
    request = nf_request(data.trace)
    if request and (row is None or row.slurm is None):  # the request at its first sight, the
        values["slurm"] = {"request": request}  # submit (P1 Task 34)
    if row is None:
        attempt_id = new_id("att")
        p.conn.execute(
            insert(attempts).values(
                id=attempt_id,
                created_at=p.now,
                task_id=task_id,
                n=n,
                launch_n=p.launch_n,
                **values,
            )
        )
    elif _RANK.get(state, 3) > _RANK.get(row.state, 3):
        attempt_id = row.id
        p.conn.execute(update(attempts).where(attempts.c.id == attempt_id).values(**values))
    else:
        return  # a late event of a lower or equal rank: logged, no change
    if terminated:  # the first one: seq order
        p.conn.execute(
            update(launches)
            .where(launches.c.id == p.launch_id, launches.c.culprit_attempt_id.is_(None))
            .values(culprit_attempt_id=attempt_id)
        )
    p.sync_tasks([task_id])


def _where(p: Projection, data: NextflowTask) -> dict[str, str]:
    """The attempt's work directory and job ID, when the event has them: the work directory
    only when it is a task directory of the run's (req. 13); another is counted, not kept."""
    found: dict[str, str] = {}
    trace = data.trace
    workdir = data.workDir or (trace.workdir if trace else None)
    roots = p.roots()
    if isinstance(workdir, str) and roots is not None:
        remote = p.runner_run_id
        if task_work_rel(roots.work_dir, workdir) is not None or (
            remote is not None and runner_work_rel(remote, workdir) is not None
        ):
            found["work_dir"] = workdir
        else:
            p.dropped["path_outside_run"] += 1
    raw = trace.native_id if trace else None
    if raw is not None:
        if (job := native_id(raw)) is not None:
            found["native_id"] = job
        else:
            p.dropped["bad_native_id"] += 1
    return found


def _exit(data: NextflowTask) -> int | None:
    if data.exitStatus is not None:
        return data.exitStatus
    raw = data.trace.exit if data.trace else None
    if isinstance(raw, int):
        return raw
    if isinstance(raw, str) and _INT.fullmatch(raw) and int(raw) in _INT64:
        return int(raw)
    return None


def _flow_complete(p: Projection, data: NextflowFlowComplete) -> None:
    """The launch's end; the run's too, unless the launch stops at a gate (T12). A second
    completion of the same launch is logged only (api §8.2): the first leaves the run terminal,
    since ingest has already moved it out of `queued`, or the launch ended."""
    if p.state in TERMINAL:
        return
    p.set_launch(head_state="succeeded" if data.success else "failed")
    p.end_launch()
    if p.state == "cancelling":
        p.move("cancelled")
    elif data.success and p.until_stage is None:
        p.move("succeeded")
    elif data.success:
        pass  # it stopped at its gate: the run stays `running` until `gates` evaluates it (T12)
    else:
        p.move("failed", _failure(p, data.errorMessage or ""))


def _failure(p: Projection, message: str) -> dict[str, Any]:
    """`tool_error` from the launch's culprit: its first TERMINATE failure; else (an
    errorStrategy `finish`, or no errorAction, #377) its first task, by first sight, whose last
    attempt of the launch failed and was not ignored, blamed on that attempt (ties on first
    sight broken by task id, which need not follow event order); else `engine_fault`. The
    fallback leaves `culprit_attempt_id` unset. An empty engine message names the task, or with
    no task, points to the head's output (`NO_MESSAGE`)."""
    culprit = p.conn.execute(
        select(attempts.c.id, attempts.c.task_id, attempts.c.n)
        .join(launches, launches.c.culprit_attempt_id == attempts.c.id)
        .where(launches.c.id == p.launch_id)
    ).one_or_none()
    if culprit is None:
        later = attempts.alias("later")
        culprit = p.conn.execute(
            select(attempts.c.id, attempts.c.task_id, attempts.c.n)
            .join(tasks, tasks.c.id == attempts.c.task_id)
            .where(
                tasks.c.run_id == p.run_id,
                attempts.c.launch_n == p.launch_n,
                attempts.c.state == "failed",
                attempts.c.ignored.is_not(True),
                ~exists().where(  # the task's last attempt of the launch
                    later.c.task_id == attempts.c.task_id,
                    later.c.launch_n == attempts.c.launch_n,
                    later.c.n > attempts.c.n,
                ),
            )
            .order_by(tasks.c.created_at, tasks.c.id)
            .limit(1)
        ).one_or_none()
        if culprit is None:
            return failure_json("engine_fault", message or NO_MESSAGE)
        p.conn.execute(
            update(attempts).where(attempts.c.id == culprit.id).values(failure_class="tool_error")
        )
    return failure_json(
        "tool_error", message or _task_message(p, culprit.id), culprit.task_id, culprit.n
    )


def _task_message(p: Projection, attempt_id: str) -> str:
    """ "Task <process> (<tag or name>) failed with exit code <n>." for an empty engine message."""
    row = p.conn.execute(
        select(tasks.c.process_or_rule, tasks.c.tag, tasks.c.name, attempts.c.exit)
        .join(attempts, attempts.c.task_id == tasks.c.id)
        .where(attempts.c.id == attempt_id)
    ).one()
    label = row.tag or row.name
    named = f"{row.process_or_rule} ({label})" if label else row.process_or_rule
    code = f" with exit code {row.exit}" if row.exit is not None else ""
    return f"Task {named} failed{code}."

"""The runner channel's JSON (P4 plan §3; T5 Lot 3): what `RunnerSink` carries over the outgoing
HTTPS channel, one function pair per type. The server encodes commands and launches and decodes
what the runner uploads; the runner does the reverse. Neither side trusts the other's shape: a
decoder raises `ValueError` for a body it cannot read.

A launch directory is never sent: the runner derives it from its own runs root and the run ID
(dev-env §15.3 req. 10), so the server's paths mean nothing on the login node. A run started
from a terminal (`terminal`) is not carried at all: it is observed by the runner on its own
node, and a central server never gets its pointer.
"""

from collections import Counter
from pathlib import Path
from typing import Any, cast, get_args

from pydantic import ValidationError

from spectio.runner.rundir import run_paths
from spectio.runner.types import (
    Command,
    Engine,
    Failure,
    HeadReport,
    HeadState,
    LaunchRef,
    SpoolBatch,
)
from spectio_sdk.events import SpoolEvent


def launch_to_json(ref: LaunchRef) -> dict[str, Any]:
    return {
        "launch_id": ref.launch_id,
        "run_id": ref.run_id,
        "launch_n": ref.launch_n,
        "engine": ref.engine,
        "native_id": ref.native_id,
        "engine_ended": ref.engine_ended,
    }


def launch_from_json(body: Any, runs_root: Path) -> LaunchRef:
    try:
        engine = body["engine"]
        if engine not in get_args(Engine):
            raise ValueError(f"unknown engine {engine!r}")
        run_id = str(body["run_id"])
        return LaunchRef(
            launch_id=str(body["launch_id"]),
            run_id=run_id,
            launch_n=int(body["launch_n"]),
            engine=cast(Engine, engine),
            launch_dir=run_paths(runs_root, run_id).launch_dir,
            native_id=None if body.get("native_id") is None else str(body["native_id"]),
            engine_ended=bool(body.get("engine_ended", False)),
        )
    except (KeyError, TypeError) as exc:
        raise ValueError(f"not a launch: {exc!r}") from None


def command_to_json(command: Command) -> dict[str, Any]:
    return {
        "id": command.id,
        "kind": command.kind,
        "launch": launch_to_json(command.launch),
        "payload": command.payload,
    }


def command_from_json(body: Any, runs_root: Path) -> Command:
    try:
        payload = body.get("payload") or {}
        if not isinstance(payload, dict):
            raise ValueError("payload is not an object")
        return Command(
            id=str(body["id"]),
            kind=str(body["kind"]),
            launch=launch_from_json(body["launch"], runs_root),
            payload=payload,
        )
    except (KeyError, TypeError, AttributeError) as exc:
        raise ValueError(f"not a command: {exc!r}") from None


def batch_to_json(batch: SpoolBatch) -> dict[str, Any]:
    return {
        "events": [event.model_dump(mode="json") for event in batch.events],
        "cursor": batch.cursor,
        "drops": dict(batch.drops),
    }


def batch_from_json(body: Any) -> SpoolBatch:
    try:
        cursor = {str(k): int(v) for k, v in body["cursor"].items()}
        drops = Counter({str(k): int(v) for k, v in body.get("drops", {}).items()})
        events = [SpoolEvent.model_validate(e) for e in body["events"]]
    except (KeyError, TypeError, AttributeError, ValidationError) as exc:
        raise ValueError(f"not a spool batch: {type(exc).__name__}") from None
    return SpoolBatch(events=events, cursor=cursor, drops=drops)


def report_to_json(report: HeadReport) -> dict[str, Any]:
    failure = report.failure
    return {
        "state": report.state,
        "native_id": report.native_id,
        "node": report.node,
        "exit_code": report.exit_code,
        "ended": report.ended,
        "failure": None
        if failure is None
        else {"class": failure.class_, "message": failure.message, "task_id": failure.task_id},
        "output_tail": report.output_tail,
        "step": report.step,
    }


def report_from_json(body: Any) -> HeadReport:
    try:
        state = body["state"]
        if state not in get_args(HeadState):
            raise ValueError(f"unknown head state {state!r}")
        raw = body.get("failure")
        failure = (
            None
            if raw is None
            else Failure(str(raw["class"]), str(raw["message"]), raw.get("task_id"))
        )
        exit_code = body.get("exit_code")
        tail = body.get("output_tail")
        return HeadReport(
            state=cast(HeadState, state),
            native_id=body.get("native_id"),
            node=body.get("node"),
            exit_code=None if exit_code is None else int(exit_code),
            ended=bool(body["ended"]),
            failure=failure,
            output_tail=None if tail is None else str(tail),
            step=None if body.get("step") is None else str(body["step"]),
        )
    except (KeyError, TypeError, AttributeError) as exc:
        raise ValueError(f"not a head report: {exc!r}") from None

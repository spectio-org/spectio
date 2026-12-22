"""What a run's gates leave in its directory (T12): `<run>/.spectio/gates.json`, private to the
user, from which an index rebuilt from the run directories gets back the frozen plan, the
launches, the check results and the decisions.

It is a file of its own, not fields of `run.json`: that manifest is parsed strictly, so an older
version would skip the whole run. `gates.Keeper` writes it when a gate moved (`snapshot`, `write`);
`rebuild` reads it (`read`) and puts it back (`restore`). It holds what the engine's spool cannot
tell; the tasks and the stages come from the spool."""

import json
import logging
from datetime import datetime
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from sqlalchemy import Connection, insert, select, update

from spectio.fsmodes import write_file
from spectio.runner.loop import LaunchPayload
from spectio.runner.rundir import private_dir, read_small
from spectio_sdk.stages import CheckDecl
from spectio_server.ids import new_id
from spectio_server.store.schema import (
    check_results,
    decisions,
    gates,
    launches,
    principals,
    runner_commands,
    runs,
)

log = logging.getLogger(__name__)

GATES_FILE = "gates.json"
MAX_FILE = 16 * 1024 * 1024  # a gate has at most 10,000 rows per check


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class _Planned(_Strict):
    stage_id: str
    stage: str | None
    gate: str
    title: str
    checks: list[CheckDecl]
    skip: list[str]


class _Launch(_Strict):
    n: Annotated[int, Field(ge=1)]
    created_at: AwareDatetime
    until_stage: str | None
    engine_session_id: str | None
    head_native_id: str | None
    head_state: str | None
    started_at: AwareDatetime | None
    exited_at: AwareDatetime | None
    exit_code: int | None


class _Result(_Strict):
    check_key: str
    item_key: str | None
    value: float | None
    verdict: Literal["pass", "fail", "provisional", "too_large", "error"]
    severity: Literal["block", "warn", "info"]
    file: str | None
    message: str | None


class _Decision(_Strict):
    principal_id: str | None
    actor_kind: Literal["person", "agent", "service", "cli"]
    action: Literal["approve", "apply", "go_back", "stop"]
    justification: str | None
    created_at: AwareDatetime


class _Gate(_Strict):
    id: Annotated[str, Field(pattern=r"^gate_[0-9A-Za-z]{1,64}$")]  # links to it stay good
    launch: int
    stage_id: str
    gate_key: str
    title: str
    state: Literal["open", "decided", "expired", "superseded"]
    checks: list[CheckDecl]
    notes: list[str]
    opened_at: AwareDatetime
    results: list[_Result]
    decision: _Decision | None


class Kept(_Strict):
    v: Literal[1]
    owner: str | None
    state: str
    ended_at: AwareDatetime | None
    plan: Annotated[list[_Planned], Field(min_length=1)]
    payload: LaunchPayload  # the first launch's: an approval repeats it
    launches: Annotated[list[_Launch], Field(min_length=1)]
    gates: list[_Gate]

    @property
    def last(self) -> _Launch:
        return self.launches[-1]

    @property
    def settled(self) -> bool:
        """The last launch is over and its gate says what the run is: nothing is left to watch."""
        at = any(g.launch == self.last.n for g in self.gates)
        return self.last.exited_at is not None and (at or self.state == "cancelled")


def snapshot(conn: Connection, run_id: str) -> bytes | None:
    """The file's content now; None for a run with no plan or no launch command."""
    run = conn.execute(select(runs).where(runs.c.id == run_id)).one()
    payload = conn.execute(
        select(runner_commands.c.payload)
        .where(runner_commands.c.run_id == run_id, runner_commands.c.kind == "launch")
        .order_by(runner_commands.c.created_at)
        .limit(1)
    ).scalar()
    if not run.gate_plan or not isinstance(payload, dict):
        return None
    if isinstance(kept := payload.get("config_file"), dict):  # its bytes have their own file
        payload = {**payload, "config_file": {**kept, "text": None}}
    ran = conn.execute(
        select(launches).where(launches.c.run_id == run_id).order_by(launches.c.n)
    ).all()
    n_of = {launch.id: launch.n for launch in ran}
    found = []
    for gate in conn.execute(
        select(gates).where(gates.c.run_id == run_id).order_by(gates.c.opened_at)
    ).all():
        results = conn.execute(
            select(check_results).where(check_results.c.gate_id == gate.id)
        ).all()
        decision = conn.execute(select(decisions).where(decisions.c.gate_id == gate.id)).first()
        found.append(
            {
                "launch": n_of[gate.launch_id],
                **_fields(gate, _Gate, "launch", "results", "decision"),
                "results": [_fields(r, _Result) for r in results],
                "decision": None if decision is None else _fields(decision, _Decision),
            }
        )
    content = {
        "v": 1,
        "owner": run.owner_principal_id,
        "state": run.state,
        "ended_at": run.ended_at,
        "plan": run.gate_plan,
        "payload": payload,
        "launches": [_fields(launch, _Launch) for launch in ran],
        "gates": found,
    }
    data = _json(content)
    if len(data) > MAX_FILE:  # the decisions matter more than the rows they were taken on
        log.warning("the check results of %s are too large to keep in %s", run_id, GATES_FILE)
        data = _json({**content, "gates": [{**g, "results": []} for g in found]})
    return data


def _fields(row: Any, model: type[BaseModel], *but: str) -> dict[str, Any]:
    return {name: getattr(row, name) for name in model.model_fields if name not in but}


def _json(content: dict[str, Any]) -> bytes:
    return json.dumps(content, default=datetime.isoformat).encode()


def write(runs_root: Path, run_id: str, data: bytes) -> None:
    """Replace the file, unless it says the same. FileNotFoundError when the run's directory is
    gone: it is not made again."""
    with private_dir(runs_root, run_id, ".spectio") as fd:
        try:
            if read_small(fd, GATES_FILE, cap=MAX_FILE) == data:
                return
        except ValueError:  # larger than we write: not ours
            pass
        write_file(fd, GATES_FILE, data)


def read(runs_root: Path, run_id: str) -> Kept | None:
    """The run's gates; None when it has no such file. ValueError or OSError when it cannot be
    trusted or read."""
    with private_dir(runs_root, run_id, ".spectio") as fd:
        data = read_small(fd, GATES_FILE, cap=MAX_FILE)
    if data is None:
        return None
    kept = Kept.model_validate_json(data)
    if [launch.n for launch in kept.launches] != list(range(1, len(kept.launches) + 1)):
        raise ValueError(f"{GATES_FILE}: the launches do not follow each other")
    if any(g.launch > len(kept.launches) for g in kept.gates):
        raise ValueError(f"{GATES_FILE}: a gate names a launch that is not there")
    return kept


def restore(conn: Connection, run_id: str, launch_id: str, kept: Kept) -> dict[int, str]:
    """Put the plan, the launch command, the launches and the gates back on a run just inserted
    with its launch 1; the launch IDs by number. A new database gave its users new IDs: the run's
    owner is then the one `insert_run` chose, and their decisions are theirs again."""
    run = conn.execute(select(runs).where(runs.c.id == run_id)).one()
    known = set(conn.execute(select(principals.c.id)).scalars())
    owner = kept.owner if kept.owner in known else run.owner_principal_id
    mine = {"created_by": owner}

    def who(principal_id: str | None) -> str | None:
        if principal_id is not None and principal_id == kept.owner:
            return str(owner)
        return principal_id if principal_id in known else None

    conn.execute(
        update(runs)
        .where(runs.c.id == run_id)
        .values(
            gate_plan=[p.model_dump(by_alias=True) for p in kept.plan], owner_principal_id=owner
        )
    )
    ids = {1: launch_id}
    for launch in kept.launches:
        if launch.n > 1:
            ids[launch.n] = new_id("lch")
            conn.execute(
                insert(launches).values(
                    id=ids[launch.n],
                    created_at=launch.created_at,
                    run_id=run_id,
                    n=launch.n,
                    launch_dir=run.launch_dir,
                    **mine,
                )
            )
        conn.execute(
            update(launches)
            .where(launches.c.id == ids[launch.n])
            .values(
                created_at=launch.created_at,
                until_stage=launch.until_stage,
                engine_session_id=launch.engine_session_id,
                started_at=launch.started_at,
            )
        )
    conn.execute(
        insert(runner_commands).values(
            id=new_id("cmd"),
            created_at=run.created_at,
            run_id=run_id,
            launch_id=launch_id,
            kind="launch",
            payload=kept.payload.model_dump(mode="json", exclude_unset=True),
            state="done",  # the runner never leases it: a rebuild launches nothing
            **mine,
        )
    )
    for gate in kept.gates:
        conn.execute(
            insert(gates).values(
                created_at=gate.opened_at,
                run_id=run_id,
                launch_id=ids[gate.launch],
                checks=[c.model_dump(by_alias=True) for c in gate.checks],
                **_fields(gate, _Gate, "launch", "checks", "results", "decision"),
            )
        )
        if gate.results:
            conn.execute(
                insert(check_results),
                [
                    {
                        "id": new_id("chk"),
                        "created_at": gate.opened_at,
                        "run_id": run_id,
                        "gate_id": gate.id,
                        "stage_id": gate.stage_id,
                        "evaluated_at": gate.opened_at,
                        **r.model_dump(),
                    }
                    for r in gate.results
                ],
            )
        if gate.decision is not None:
            by = who(gate.decision.principal_id)
            conn.execute(
                insert(decisions).values(
                    id=new_id("dec"),
                    gate_id=gate.id,
                    created_by=by,
                    **{**gate.decision.model_dump(), "principal_id": by},
                )
            )
    return ids


def ended(conn: Connection, launch_id: str, launch: _Launch) -> None:
    """What the runner had seen of the head of a launch that is over."""
    conn.execute(
        update(launches)
        .where(launches.c.id == launch_id)
        .values(
            head_native_id=launch.head_native_id,
            head_state=launch.head_state,
            exited_at=launch.exited_at,
            exit_code=launch.exit_code,
        )
    )

"""Gates (T12, 2026-12-22; checking-scenarios §12, api §7.1): the plan a run freezes, the check of
its tables once a launch stopped at a gate, and what a decision does.

The plan is read once, when the run is prepared (`plan_of`), from the lab overlay that matches or
the workflow's own `spectio.yml`: for each stage with a `gate`, its checks and the process globs of
the stages after it. A launch stops after one gated stage (`launches.until_stage`): the runner turns
the later stages off, so the engine ends well and the run stays `running`. `Keeper.sweep` finds such
a run in the store, reads the tables in the file pool, and settles the gate in one transaction:

- every `block` check passes, and there is at least one check: the server approves it;
- else the run waits, `awaiting_review`, for its owner.

An approval starts the next launch of the same run, in the same directories, with the engine's
cache; past the last stage it ends the run. The sweep reads the store alone, so a restart loses
nothing. On Snakemake the runner stops with `--until` and says which jobs of the stages are left
(`spectio.runner.smkgate`). Only on this server's own runner: any other declared gate fails the
launch, for a gate is never ignored in silence.
"""

import csv
import io
import json
import logging
import math
import threading
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path, PurePosixPath
from typing import Any

from sqlalchemy import Connection, Row, func, insert, select, update

from spectio.runner.loop import LaunchPayload
from spectio.runner.resume import NotResumable, prove
from spectio.runner.rundir import private_dir, read_small, run_paths
from spectio.runner.smkgate import LEFT
from spectio_sdk.stages import CheckDecl, SpectioFile, table_source
from spectio_server.api.extras import read_kept
from spectio_server.api.problems import Invalid
from spectio_server.failure import dir_run_id
from spectio_server.files import results
from spectio_server.files.confine import NotAllowed, NotFound, list_confined, open_confined
from spectio_server.files.pool import FilePool, Stalled
from spectio_server.ids import new_id
from spectio_server.projector.runs import Projection
from spectio_server.stages.detect_smk import read_confined
from spectio_server.stages.freeze import MAX_SPEC_BYTES, find_overlay, parse_spectio_yml
from spectio_server.store.schema import (
    check_results,
    decisions,
    gates,
    launches,
    run_processes,
    run_stages,
    runner_commands,
    runs,
    tasks,
)
from spectio_server.store.writer import Writer

log = logging.getLogger(__name__)

SWEEP_S = 2.0
READ_S = 30.0  # one gate's tables, in the file pool
MAX_TABLE = 8 * 1024 * 1024  # bytes of one table
MAX_TABLES = 20  # files one check reads
MAX_ENTRIES = 20_000  # entries a glob visits
MAX_ITEMS = 10_000  # rows of one check


# --- The plan, frozen when the run is prepared ------------------------------------------------


def plan_of(
    overlays: Path | None,
    directory: Path,
    engine: str,
    key: str | None,
    version: str | None,
    *,
    whole: bool,
    remote: bool,
) -> tuple[list[dict[str, Any]] | None, str | None]:
    """The run's gates in stage order, or None, and what a Snakemake run does of the `temp()`
    files left at its end (`LaunchPayload.temp`). `key`: the name an overlay is matched on.
    Raises Invalid for a gate this version cannot hold: on a run of one rule (`whole` is false),
    on a user's own runner (`remote`), or in a `spectio.yml` that cannot be read."""
    found, note = (None, None) if overlays is None else find_overlay(overlays, engine, key, version)
    if found is None and note is None:
        found = _own_file(directory, engine)
    if found is None or not found.gates:
        return None, None
    if not whole:
        raise Invalid("gates", "a run of one module or rule has no gates")
    if remote:
        raise Invalid("gates", "gates are not built yet for runs on a user's own runner")
    if engine != "snakemake":
        return _plan(found, smk=False), None
    return _plan(found, smk=True), "delete" if found.delete_temp else "keep"


def _own_file(directory: Path, engine: str) -> SpectioFile | None:
    try:
        text = read_confined(directory, directory / "spectio.yml", MAX_SPEC_BYTES)
    except (OSError, ValueError):
        return None  # as the freeze: no stages from it, so no gate either
    if text is None:
        return None
    try:
        found = parse_spectio_yml(text.encode())
    except ValueError as exc:
        if any(line.startswith("gates") for line in text.splitlines()):
            raise Invalid("gates", f"spectio.yml declares gates but is refused: {exc}") from None
        return None
    if found.workflow is not None and found.workflow.engine != engine:
        return None
    return found


def _plan(found: SpectioFile, *, smk: bool) -> list[dict[str, Any]]:
    plan = []
    for n, stage in enumerate(found.stages):
        if stage.gate is None:
            continue
        gate = found.gates[stage.gate]
        plan.append(
            {
                "stage_id": stage.id,
                "stage": stage.name,
                "gate": stage.gate,
                "title": gate.title,
                "checks": [c.model_dump(by_alias=True) for c in gate.checks],
                "skip": [glob for later in found.stages[n + 1 :] for glob in later.match],
                # Snakemake is told where to stop, Nextflow what not to run
                "upto": [g for s in found.stages[: n + 1] for g in s.match] if smk else [],
            }
        )
    return plan


def stop_at(plan: list[dict[str, Any]] | None, stage_id: str | None) -> dict[str, Any] | None:
    """The plan's entry for the gated stage a launch stops after."""
    return next((g for g in plan or () if g["stage_id"] == stage_id), None)


def stop_payload(here: dict[str, Any] | None) -> dict[str, list[str]]:
    """The part of a launch command that makes it stop at `here`; nothing to stop when no stage
    follows, or with no gate ahead."""
    if here is None or not here["skip"]:
        return {"skip": [], "until": []}
    return {"skip": here["skip"], "until": here.get("upto", [])}


# --- Reading the checks' tables (in the file pool) ------------------------------------------------


@dataclass(frozen=True)
class Result:
    check: str
    severity: str
    verdict: str
    item: str | None = None
    value: float | None = None
    file: str | None = None
    message: str | None = None


class _Unreadable(Exception):
    """Why a check has no values: a sentence for the review page."""

    def __init__(self, message: str, verdict: str = "error") -> None:
        super().__init__(message)
        self.verdict = verdict


def evaluate(where: results.Where | None, checks: Iterable[dict[str, Any]]) -> list[Result]:
    """Each check on each item of its table. A check that cannot be read, whatever the reason, is
    one `error`: it holds the gate, it never leaves the run with no gate. `where`: None for a run
    whose results directory is unknown."""
    found: list[Result] = []
    for raw in checks:
        check = CheckDecl.model_validate(raw)
        try:
            if where is None:
                raise _Unreadable("the run's results directory is unknown: it sets no outdir")
            found += _check(where, check)
        except _Unreadable as exc:
            found.append(Result(check.id, check.severity, exc.verdict, message=str(exc)))
        except (NotFound, NotAllowed, OSError) as exc:
            message = f"the table cannot be read: {exc}"
            found.append(Result(check.id, check.severity, "error", message=message))
        except Exception:
            log.exception("check %s not evaluated", check.id)
            message = "the check failed inside Spectio: see the server's log"
            found.append(Result(check.id, check.severity, "error", message=message))
    return found


def _check(where: results.Where, check: CheckDecl) -> list[Result]:
    source = table_source(check.source)
    found: list[Result] = []
    files = _matching(where, source.glob)
    if not files:
        raise _Unreadable(f"no file matches {source.glob} in the results")
    for rel in files:
        for item, text in _column(where, rel, source.key, source.value):
            if len(found) >= MAX_ITEMS:
                raise _Unreadable(f"more than {MAX_ITEMS} items", "too_large")
            value = _number(text)
            if value is None:
                message = f"{text[:40]!r} is not a number" if text else "no value"
                verdict = "error"
            else:
                low = check.min is not None and value < check.min
                high = check.max is not None and value > check.max
                verdict, message = ("fail" if low or high else "pass"), None
            found.append(Result(check.id, check.severity, verdict, item, value, str(rel), message))
    if not found:
        raise _Unreadable(f"{files[0]} has no rows")
    return found


def _number(text: str) -> float | None:
    try:
        value = float(text)
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def _matching(where: results.Where, glob: str) -> list[PurePosixPath]:
    """The files under the results directory that `glob` matches (`**` crosses folders), in
    name order. A folder that is a link is never entered."""
    found: list[PurePosixPath] = []
    seen = 0
    with where.roots() as (root, work):
        if root is None:
            raise _Unreadable("the results directory does not exist")
        folders = [PurePosixPath(".")]
        while folders:
            folder = folders.pop()
            listing = list_confined(root, folder, MAX_ENTRIES, work=work)
            seen += len(listing.entries)
            if listing.truncated or seen > MAX_ENTRIES:
                raise _Unreadable(f"more than {MAX_ENTRIES} files to search", "too_large")
            for entry in listing.entries:
                rel = folder / entry.name
                if entry.type == "dir":
                    if entry.name not in results.ENGINE_DIRS:
                        folders.append(rel)
                elif rel.full_match(glob):
                    found.append(rel)
    if len(found) > MAX_TABLES:
        raise _Unreadable(f"{len(found)} files match {glob}: at most {MAX_TABLES}", "too_large")
    return sorted(found)


def _column(
    where: results.Where, rel: PurePosixPath, key: str, value: str
) -> Iterator[tuple[str, str]]:
    """(item, text) of each row of a TSV or CSV file with a header line."""
    data = _bytes(where, rel)
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise _Unreadable(f"{rel} is not a text table") from None
    header = text.split("\n", 1)[0]
    try:
        rows = csv.DictReader(io.StringIO(text), delimiter="\t" if "\t" in header else ",")
        names = rows.fieldnames or []
        for wanted in (key, value):
            if wanted not in names:
                has = ", ".join(names)[:300]
                raise _Unreadable(f"{rel} has no column {wanted!r}; it has: {has}")
        for row in rows:
            yield (row[key] or "").strip(), (row[value] or "").strip()
    except csv.Error as exc:
        raise _Unreadable(f"{rel} is not a table: {exc}") from None


def _bytes(where: results.Where, rel: PurePosixPath) -> bytes:
    with where.roots() as (root, work):
        if root is None:
            raise NotFound("the results directory does not exist")
        with open_confined(root, rel, work=work) as f:
            parts, size = [], 0
            while chunk := f.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_TABLE:
                    raise _Unreadable(f"{rel} is over {MAX_TABLE // 1024 // 1024} MiB", "too_large")
                parts.append(chunk)
    return b"".join(parts)


def held(found: Iterable[Result]) -> bool:
    """Whether the gate waits for a person: no check at all, or a `block` one not passed."""
    all_ = list(found)
    return not all_ or any(r.severity == "block" and r.verdict != "pass" for r in all_)


# --- Going on -------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Next:
    """What the next launch needs that only the file system knows, read before the transaction."""

    payload: dict[str, Any]


def next_launch(conn: Connection, run: Row[Any], runs_root: Path, files: FilePool) -> Next | None:
    """The next launch of a run stopped at a gate, or None when no stage is left. Raises
    NotResumable or Stalled when its directories cannot be used again now."""
    launch = last_launch(conn, run.id)
    here = stop_at(run.gate_plan, launch.until_stage)
    if here is not None and not here["skip"]:
        return None
    first = conn.execute(
        select(runner_commands.c.payload)
        .where(runner_commands.c.run_id == run.id, runner_commands.c.kind == "launch")
        .order_by(runner_commands.c.created_at)
        .limit(1)
    ).scalar()
    if not isinstance(first, dict):
        raise NotResumable("no_launch_command", "the run has no launch command to repeat")
    payload = dict(first)
    dirs = dir_run_id(run)
    kept = payload.get("config_file")

    def job() -> tuple[tuple[int, int], bytes | None]:
        config = read_kept(runs_root, run.id, kept["kept_as"]) if kept else None
        return prove(runs_root, dirs, run.id), config

    (device, inode), config = files.run(job, READ_S)
    if kept:
        if config is None:
            raise NotResumable("config_file_changed", "the run's kept config file is gone")
        payload["config_file"] = {**kept, "text": config.decode()}
    # The sheets are already in the launch directory: writing them again would change their
    # time, and with it the engine's cache.
    sheets = payload.pop("samplesheets", None) or {}
    launch_dir = run_paths(runs_root, run.id).launch_dir
    payload["params"] = {
        **payload.get("params", {}),
        **{name: str(launch_dir / sheet["file"]) for name, sheet in sheets.items()},
    }
    payload["resume_of"] = {
        "run_id": dirs,
        "parent_run_id": run.id,
        "engine_session_id": launch.engine_session_id,
        "device": device,
        "inode": inode,
    }
    LaunchPayload.model_validate(payload)
    return Next(payload)


def last_launch(conn: Connection, run_id: str) -> Row[Any]:
    return conn.execute(
        select(launches).where(launches.c.run_id == run_id).order_by(launches.c.n.desc()).limit(1)
    ).one()


def _go_on(p: Projection, run: Row[Any], following: Next | None, actor: dict[str, Any]) -> None:
    """Approve: the next launch, up to the next gate, or the end of the run."""
    if following is None:
        p.move("succeeded", **actor)
        return
    plan = run.gate_plan or []
    at = [g["stage_id"] for g in plan].index(p.until_stage)
    ahead = plan[at + 1] if at + 1 < len(plan) else None
    launch_id = new_id("lch")
    owner = run.owner_principal_id
    p.conn.execute(
        insert(launches).values(
            id=launch_id,
            created_at=p.now,
            created_by=owner,
            run_id=run.id,
            n=p.launch_n + 1,
            launch_dir=run.launch_dir,
            until_stage=None if ahead is None else ahead["stage_id"],
        )
    )
    p.conn.execute(
        insert(runner_commands).values(
            id=new_id("cmd"),
            created_at=p.now,
            created_by=owner,
            run_id=run.id,
            launch_id=launch_id,
            kind="launch",
            payload={**following.payload, **stop_payload(ahead)},
            state="pending",
        )
    )
    # A process with no task yet has its turn again: its end in the last launch was the gate's.
    ran = select(tasks.c.process_or_rule).where(tasks.c.run_id == run.id)
    p.conn.execute(
        update(run_processes)
        .where(run_processes.c.run_id == run.id, run_processes.c.name.not_in(ran))
        .values(ended=False)
    )
    p.move("running", **actor)


def run_of(conn: Connection, run_id: str) -> Row[Any]:
    return conn.execute(select(runs).where(runs.c.id == run_id)).one()


def decide(
    conn: Connection,
    gate: Row[Any],
    action: str,
    justification: str | None,
    principal_id: str,
    following: Next | None,
) -> None:
    """The owner's decision on an open gate, in the transaction that checked it is still open.
    `stop` part-way cancels the run; after the last stage nothing was left to run, so the run
    `succeeded` and its verdict says it was rejected (Thomas, 2026-12-22)."""
    actor: dict[str, Any] = {
        "source": "api",
        "actor_kind": "person",
        "actor_principal_id": principal_id,
    }
    p = Projection.load(conn, gate.launch_id)
    run = run_of(conn, gate.run_id)
    _record(p, gate.id, action, "person", principal_id, justification, actor)
    if action == "approve":
        _go_on(p, run, following, actor)
    else:
        here = stop_at(run.gate_plan, gate.stage_id)
        p.move("cancelled" if here is not None and here["skip"] else "succeeded", **actor)
    p.finish()


def _record(
    p: Projection,
    gate_id: str,
    action: str,
    kind: str,
    principal_id: str | None,
    justification: str | None,
    actor: dict[str, Any],
) -> None:
    p.conn.execute(update(gates).where(gates.c.id == gate_id).values(state="decided"))
    p.conn.execute(
        insert(decisions).values(
            id=new_id("dec"),
            created_at=p.now,
            created_by=principal_id,
            gate_id=gate_id,
            principal_id=principal_id,
            actor_kind=kind,
            action=action,
            justification=justification,
        )
    )
    p.log("spectio.gate.decided", {"gate_id": gate_id, "action": action}, **actor)


def verdict(action: str | None) -> str | None:
    """`approved` or `rejected` once decided."""
    return {"approve": "approved", "stop": "rejected"}.get(action or "")


def of_run(conn: Connection, run_id: str) -> dict[str, Any] | None:
    """The run's last gate, for the run page: which one, and how it was decided."""
    gate = conn.execute(
        select(gates, decisions.c.action, decisions.c.justification)
        .outerjoin(decisions, decisions.c.gate_id == gates.c.id)
        .where(gates.c.run_id == run_id)
        .order_by(gates.c.opened_at.desc())
        .limit(1)
    ).first()
    if gate is None:
        return None
    return {
        "id": gate.id,
        "title": gate.title,
        "state": gate.state,
        "verdict": verdict(gate.action),
        "justification": gate.justification,
    }


def supersede(conn: Connection, run_id: str) -> None:
    """The run is cancelled: its open gate asks nobody any more."""
    conn.execute(
        update(gates)
        .where(gates.c.run_id == run_id, gates.c.state == "open")
        .values(state="superseded")
    )


# --- The sweep ------------------------------------------------------------------------------------


def _stopped(conn: Connection) -> list[Row[Any]]:
    """The runs whose last launch stopped at a gate that is not written yet: the engine ended
    well and its head is gone."""
    last = (
        select(launches.c.run_id, func.max(launches.c.n).label("n"))
        .group_by(launches.c.run_id)
        .subquery()
    )
    query = (
        select(launches.c.id, launches.c.run_id, launches.c.until_stage)
        .join(last, (last.c.run_id == launches.c.run_id) & (last.c.n == launches.c.n))
        .join(runs, runs.c.id == launches.c.run_id)
        .outerjoin(gates, gates.c.launch_id == launches.c.id)
        .where(
            runs.c.state == "running",
            launches.c.until_stage.is_not(None),
            launches.c.head_state == "succeeded",
            launches.c.exited_at.is_not(None),
            gates.c.id.is_(None),
        )
    )
    return list(conn.execute(query).all())


def _notes(conn: Connection, run_id: str, here: dict[str, Any]) -> list[str]:
    """What the reviewer must know of how the run stopped: a declared stage that did not apply or
    did not run, and, on Nextflow, the processes that ran past the gate (no `when:` in their
    module)."""
    stages = conn.execute(
        select(run_stages.c.stage_id, run_stages.c.task_counts)
        .where(run_stages.c.run_id == run_id)
        .order_by(run_stages.c.position)
    ).all()
    ids = [s.stage_id for s in stages]
    if here["stage_id"] not in ids:
        return [f"The stage {here['stage']} was not applied to this run: see the run's stages."]
    at = ids.index(here["stage_id"])
    found = []
    if not stages[at].task_counts:
        # Snakemake reports nothing of a job done before this run, which a Resume finds
        why = ": its jobs were done before this run" if here.get("upto") else ""
        found.append(f"No task of the stage {here['stage']} ran{why}.")
    if here.get("upto"):  # `--until` runs no later stage: what it leaves out is `_left`'s
        return found
    past = conn.execute(
        select(tasks.c.process_or_rule)
        .where(tasks.c.run_id == run_id, tasks.c.stage_id.in_(ids[at + 1 :]))
        .distinct()
        .order_by(tasks.c.process_or_rule)
    ).scalars()
    if names := list(past):
        found.append(
            "These processes of later stages ran all the same, for their module reads no "
            f"task.ext.when: {', '.join(names[:10])}{'…' if len(names) > 10 else ''}."
        )
    return found


def _left(runs_root: Path, run_id: str, launch_n: int) -> list[str]:
    """What Snakemake left out of the stages up to the gate, from the dry run the head made
    after the stop: jobs behind a checkpoint, which `--until` may not reach (Thomas, 2026-12-22:
    the gate opens and names them). Read in the file pool."""
    unknown = "Spectio could not check whether jobs of these stages are left to run."
    try:
        with private_dir(runs_root, run_id, "launch", ".spectio") as fd:
            data = json.loads(read_small(fd, LEFT) or b"null")
    except (OSError, ValueError):
        return [unknown]
    if not isinstance(data, dict) or data.get("launch") != launch_n:
        return [unknown]
    jobs = data.get("left")
    if not isinstance(jobs, dict):
        return [unknown]
    if not jobs:
        return []
    named = [f"{str(rule)[:100]} ({n})" for rule, n in list(jobs.items())[:10]]
    return [
        "These rules still have jobs to run, behind a checkpoint; approving runs them: "
        f"{', '.join(named)}{'…' if len(jobs) > 10 else ''}."
    ]


@dataclass
class Keeper:
    """The thread that opens the gates (`run`), or one pass of it (`sweep`, the tests')."""

    writer: Writer
    runs_root: Path
    files: FilePool
    _said: dict[str, str] = field(default_factory=dict)  # why a launch waits, logged once

    def run(self, stop: threading.Event) -> None:
        while not stop.wait(SWEEP_S):
            try:
                self.sweep()
            except Exception:
                log.exception("gates not swept")

    def sweep(self) -> int:
        """Settle each stopped run; how many were."""
        with self.writer.engine.connect() as conn:
            found = _stopped(conn)
        done = 0
        for row in found:
            try:
                self._settle(row)
                done += 1
            except Stalled as exc:  # the next pass asks again
                if self._said.get(row.id) != str(exc):
                    self._said[row.id] = str(exc)
                    log.warning("gate of %s not evaluated yet: %s", row.run_id, exc)
            except Exception:
                if row.id not in self._said:
                    self._said[row.id] = "failed"
                    log.exception("gate of %s not evaluated", row.run_id)
        return done

    def _settle(self, row: Row[Any]) -> None:
        with self.writer.engine.connect() as conn:
            run = run_of(conn, row.run_id)
            here = stop_at(run.gate_plan, row.until_stage)
            if here is None:
                raise ValueError(f"no gate at {row.until_stage} in the run's plan")
            notes = _notes(conn, run.id, here)
            launch_n = last_launch(conn, run.id).n
        if stop_payload(here)["until"]:
            notes += self.files.run(lambda: _left(self.runs_root, run.id, launch_n), READ_S)
        known = run.results_dir
        where = None if known is None else results.Where(self.runs_root, dir_run_id(run), known)
        found = self.files.run(lambda: evaluate(where, here["checks"]), READ_S)
        waits = held(found) or bool(notes)
        following = None
        if not waits:
            try:
                with self.writer.engine.connect() as conn:
                    following = next_launch(conn, run, self.runs_root, self.files)
            except NotResumable as exc:
                notes, waits = [f"The run could not go on by itself: {exc}"], True
        self.writer.submit(
            lambda conn: _open(conn, row.id, run, here, found, notes, waits, following)
        ).result()


def _open(
    conn: Connection,
    launch_id: str,
    run: Row[Any],
    here: dict[str, Any],
    found: list[Result],
    notes: list[str],
    waits: bool,
    following: Next | None,
) -> None:
    p = Projection.load(conn, launch_id)
    if p.state != "running":  # cancelled while the tables were read
        return
    gate_id = new_id("gate")
    _insert_gate(p, gate_id, run.id, launch_id, here, found, notes, p.now)
    p.log("spectio.gate.opened", {"gate_id": gate_id, "stage_id": here["stage_id"]})
    if waits:
        p.move("awaiting_review")
    else:
        actor: dict[str, Any] = {"source": "projector", "actor_kind": "service"}
        _record(p, gate_id, "approve", "service", None, "Every blocking check passed.", actor)
        _go_on(p, run, following, actor)
    p.finish()


def _insert_gate(
    p: Projection,
    gate_id: str,
    run_id: str,
    launch_id: str,
    here: dict[str, Any],
    found: list[Result],
    notes: list[str],
    now: datetime,
) -> None:
    p.conn.execute(
        insert(gates).values(
            id=gate_id,
            created_at=now,
            run_id=run_id,
            launch_id=launch_id,
            stage_id=here["stage_id"],
            gate_key=here["gate"],
            title=here["title"],
            state="open",
            checks=here["checks"],
            notes=notes,
            opened_at=now,
        )
    )
    if found:
        p.conn.execute(
            insert(check_results),
            [
                {
                    "id": new_id("chk"),
                    "created_at": now,
                    "run_id": run_id,
                    "gate_id": gate_id,
                    "stage_id": here["stage_id"],
                    "check_key": r.check,
                    "item_key": r.item,
                    "value": r.value,
                    "verdict": r.verdict,
                    "severity": r.severity,
                    "file": r.file,
                    "message": r.message,
                    "evaluated_at": now,
                }
                for r in found
            ],
        )

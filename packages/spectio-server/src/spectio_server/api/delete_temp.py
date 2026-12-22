"""`POST /runs/{id}:delete-temp` (T12, Thomas 2026-12-22): remove the `temp()` files that a
Snakemake run with gates left. Only once it succeeded and Spectio counted some; the runner runs
Snakemake's own `--delete-temp-output`. `202` with the run, whose `temp_files.removal` is then
`running`; `409 run-state-conflict` with the `reason` otherwise."""

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import Connection, insert, select

from spectio_server import authz
from spectio_server.api import models
from spectio_server.api.problems import Problem
from spectio_server.api.runs_read import context, read, run_detail, run_row
from spectio_server.ids import new_id
from spectio_server.store.schema import runner_commands
from spectio_server.store.writer import Writer, note_change

router = APIRouter(dependencies=[Depends(authz.check_run)])


def _refuse(reason: str, detail: str) -> Problem:
    return Problem(409, "run-state-conflict", "Run state conflict", detail, reason=reason)


def _ask(conn: Connection, run_id: str, person: str) -> None:
    run_row(conn, run_id)  # 404 when it was deleted meanwhile
    sent = runner_commands.c
    query = select(sent.launch_id, sent.payload, sent.state).where(sent.run_id == run_id)
    newest = query.order_by(sent.created_at.desc()).limit(1)
    asked = conn.execute(newest.where(sent.kind == "delete_temp")).first()
    if asked is not None and asked.state in ("pending", "leased"):
        raise _refuse("removal_running", "The temporary files are being deleted already.")
    launch = conn.execute(newest.where(sent.kind == "launch")).first()
    if launch is None:  # an index rebuilt from the run directories has no launch command
        raise _refuse("no_launch_command", "Spectio no longer holds this run's launch command.")
    conn.execute(
        insert(runner_commands).values(
            id=new_id("cmd"),
            run_id=run_id,
            launch_id=launch.launch_id,
            kind="delete_temp",
            payload=launch.payload,
            state="pending",
            created_at=datetime.now(UTC),
            created_by=person,
        )
    )
    note_change(conn, run_id)


@router.post("/runs/{run_id}:delete-temp", status_code=202, response_model=models.RunDetail)
def delete_temp(request: Request, run_id: str) -> dict[str, Any]:
    with read(request) as conn:
        found = run_detail(conn, run_id, context(request))["temp_files"]
    if found is None or not found["left"]:
        raise _refuse("no_temp_files", "This run has no temporary files that Spectio can delete.")
    writer: Writer = request.app.state.writer
    person = request.state.principal.id
    writer.submit(lambda conn: _ask(conn, run_id, person)).result()
    with read(request) as conn:
        return run_detail(conn, run_id, context(request))

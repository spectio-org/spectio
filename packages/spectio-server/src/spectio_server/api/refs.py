"""`POST /runs/{run_id}/external-refs` (api §7): link a run to records of other tools after its
launch, such as its record in a LIMS or the dashboard made from its results.

The run's whole list goes to `.spectio/refs.json` before the index, so that an index rebuild keeps
it; `run.json` stays as the launch wrote it. A failure in between leaves a reference only a rebuild
would show, and the caller, told of the failure, sends it again.
"""

import threading
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, select, update

from spectio.refs import MAX_REFS, ExternalRef, ExternalRefs
from spectio.runner.rundir import run_paths, write_refs
from spectio_server import authz
from spectio_server.api import models
from spectio_server.api.problems import Problem
from spectio_server.api.runs_read import read, refs_json, refs_of, run_row
from spectio_server.store.runs import insert_refs
from spectio_server.store.schema import external_refs, runs
from spectio_server.store.writer import note_change

router = APIRouter(dependencies=[Depends(authz.check_run)])  # P4 §4: the run's owner writes
_lock = threading.Lock()  # the file holds the whole list: one writer at a time


class RefsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    external_refs: ExternalRefs = Field(min_length=1)


def _save(conn: Connection, run_id: str, by: str, new: list[ExternalRef], old: set[str]) -> None:
    run_row(conn, run_id)  # deleted meanwhile: 404
    project = conn.execute(select(runs.c.project_id).where(runs.c.id == run_id)).scalar_one()
    for r in new:
        if r.ref in old:
            mine = (external_refs.c.object_type == "run", external_refs.c.object_id == run_id)
            values = {"role": r.role, "name": r.name}
            conn.execute(
                update(external_refs).where(*mine, external_refs.c.ref == r.ref).values(**values)
            )
    mine_ = {"created_at": datetime.now(UTC), "created_by": by}
    insert_refs(conn, run_id, project, [r for r in new if r.ref not in old], mine_)
    note_change(conn, run_id)


def save_refs(state: Any, run_id: str, by: str, new: list[ExternalRef]) -> None:
    """Add references to a run: its file, then the index."""
    with _lock:
        with state.writer.engine.connect() as conn:
            row, before = run_row(conn, run_id), {r.ref: r for r in refs_of(conn, run_id)}
        if row.origin == "cli-observed":  # Spectio keeps no directory for it to survive a rebuild
            detail = "A run started from a terminal cannot be linked yet."
            raise Problem(409, "run-observed", "Run started from a terminal", detail)
        after = dict(before)
        for r in new:
            had = before.get(r.ref, r)
            after[r.ref] = ExternalRef(ref=r.ref, role=r.role or had.role, name=r.name or had.name)
        if len(after) > MAX_REFS:
            detail = f"A run holds at most {MAX_REFS} references; this makes {len(after)}."
            raise Problem(409, "too-many-refs", "Too many references", detail)
        changed = [r for ref, r in after.items() if before.get(ref) != r]
        if changed:
            whole = sorted(after.values(), key=lambda r: r.ref)
            try:
                write_refs(run_paths(state.settings.runs_root, run_id).run_dir, whole)
            except OSError as exc:
                detail = f"The run's directory cannot be written: {type(exc).__name__}."
                raise Problem(409, "run-directory", "Run directory", detail) from exc
            state.writer.submit(lambda conn: _save(conn, run_id, by, changed, set(before))).result()


@router.post("/runs/{run_id}/external-refs", response_model=models.RunRefs)
def add_refs(body: RefsIn, request: Request, run_id: str) -> dict[str, Any]:
    """Add references; one the run has already takes the role and the name sent, and keeps its own
    where none is sent. The same request twice changes nothing. Answers the run's whole list."""
    state = request.app.state
    save_refs(state, run_id, request.state.principal.id, body.external_refs)
    with read(request) as conn:
        return {"items": refs_json(refs_of(conn, run_id), state.settings.sources)}

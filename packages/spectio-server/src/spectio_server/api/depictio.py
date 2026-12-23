"""`POST /runs/{id}:depictio` (api §13.3): make a depictio project from a succeeded run's results.

`202` at once with the run, whose `depictio` says how the send goes; `200` with it, unchanged, when
the run has its dashboard or is being sent. Only with `[depictio] command` in `spectio.toml`, and
not in central mode, where the results are a runner's (api §13.3, "Whose account").
"""

from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, Request, Response

from spectio_server import authz
from spectio_server.api import models
from spectio_server.api.problems import Problem
from spectio_server.api.runs_read import context, read, results_of, run_detail, run_row

router = APIRouter(dependencies=[Depends(authz.check_run)])  # P4 §4: the run's owner sends


@router.post("/runs/{run_id}:depictio", status_code=202, response_model=models.RunDetail)
def send_to_depictio(request: Request, run_id: str, response: Response) -> dict[str, Any]:
    ctx = context(request)
    with read(request) as conn:
        row, run = run_row(conn, run_id), run_detail(conn, run_id, ctx)
    if ctx.depictio is None or run["depictio"] is None:
        detail = "This server is not set up to send this run to depictio."
        raise Problem(409, "depictio-off", "Not set up", detail)
    if run["depictio"]["state"] == "not-ready":
        detail = "Only a run that succeeded can be sent to depictio."
        raise Problem(409, "run-not-succeeded", "Run not succeeded", detail)
    results = Path(results_of(row) or "")
    if not results.is_absolute():
        detail = "Spectio does not know where this run's results are."
        raise Problem(409, "no-results", "No results", detail)
    workflow = run["workflow"]["name"]
    by = request.state.principal.id
    if run["depictio"]["state"] in ("sent", "sending") or not ctx.depictio.start(
        run_id, by, results, run["name"] or workflow or "Run", workflow
    ):
        response.status_code = 200
    with read(request) as conn:
        return run_detail(conn, run_id, ctx)

"""`GET /cluster/facts` (#401): the SLURM cluster's partitions, nodes and the user's accounts,
read only and kept for ten minutes (`spectio.cluster`). Behind the session, as every
route; a host with no SLURM answers `scheduler: null`, never an error. With several users the
server's own host says nothing of a user's cluster: the caller's runner is asked (api §5.13)."""

from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import ValidationError
from sqlalchemy import select

from spectio_server import authz
from spectio_server.api import models
from spectio_server.api.problems import Problem
from spectio_server.api.runner_computes import central, online_runner
from spectio_server.files.channel import offline
from spectio_server.store.schema import runners

router = APIRouter(
    tags=["cluster"],
    dependencies=[Depends(authz.check_runner)],  # P4 §4: the caller's runner
)


@router.get("/cluster/facts", response_model=models.ClusterFacts)
def cluster_facts(request: Request) -> dict[str, Any]:
    if not central(request):
        facts: dict[str, Any] = request.app.state.cluster.get()
        return facts
    return _runners_facts(request)


def _runners_facts(request: Request) -> dict[str, Any]:
    state = request.app.state
    runner_id = online_runner(state, request.state.principal.id)
    if runner_id is None:
        raise offline("Your runner is not connected.")
    # sinfo, scontrol and sacctmgr have 10 s each there; a later read is from the runner's cache
    answer = state.channel.call(runner_id, "", "cluster", {}, timeout_s=35.0)
    with state.writer.engine.connect() as conn:
        host = conn.execute(select(runners.c.host).where(runners.c.id == runner_id)).scalar()
    failed = Problem(
        502,
        "runner-error",
        "Runner error",
        "The runner could not say what its cluster offers: update it, then connect it again.",
    )
    if not answer.get("ok"):
        raise failed
    try:  # the runner's answer, checked as any input is
        found = models.ClusterFacts.model_validate(
            {**dict(answer.get("result") or {}), "runner": {"id": runner_id, "host": host}}
        )
    except (ValidationError, TypeError, ValueError):
        raise failed from None
    return found.model_dump()

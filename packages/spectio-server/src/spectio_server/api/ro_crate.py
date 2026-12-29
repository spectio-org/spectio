"""`GET /runs/{run_id}/ro-crate`: the run as a Workflow Run RO-Crate (WRROC 0.5 process
profile), JSON-LD, read only.

The crate has the metadata file descriptor, a root `Dataset` that conforms to the profile and
mentions the run's one `CreateAction` (its status, times and result), and the workflow as its
instrument; the parameters the run used are its `object`, one `PropertyValue` each, secrets
masked. Times are set only when the run set them, the `result` only when Spectio serves
the run's files, and the workflow's `version` only when the run knows one. No `@id` leaks what
the server alone should know: URL userinfo (a git token) is stripped from the workflow's
location, and the result is the results directory relative to the run's own directory.
"""

import json
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlsplit, urlunsplit

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response

from spectio_server import authz, resolved
from spectio_server.api.runs_read import read, results_of, run_row
from spectio_server.api.taskfiles import HEADERS

router = APIRouter(dependencies=[Depends(authz.check_run)])  # P4 §4: one check for the family

PROFILE = "https://w3id.org/ro/wfrun/process/0.5"


@router.get("/runs/{run_id}/ro-crate")
def run_ro_crate(request: Request, run_id: str) -> Response:
    """The run as a WRROC 0.5 process profile crate, `application/ld+json`."""
    with read(request) as conn:
        row = run_row(conn, run_id)
        params = resolved.used(conn, run_id)
    location = _without_userinfo(row.location)
    action: dict[str, Any] = {
        "@id": f"#run-{row.id}",
        "@type": "CreateAction",
        "name": row.name,
        "actionStatus": _status(row.state),
        "instrument": {"@id": location},
    }
    if row.started_at is not None:
        action["startTime"] = row.started_at.isoformat()
    if row.ended_at is not None:
        action["endTime"] = row.ended_at.isoformat()
    if (found := results_of(row)) is not None:
        action["result"] = [
            {"@id": _relative(found, request.app.state.settings.runs_root / row.id)}
        ]
    values = [
        {
            "@id": f"#param-{quote(str(name), safe='')}",
            "@type": "PropertyValue",
            "name": str(name),
            "value": value
            if isinstance(value, str | int | float | bool)
            else json.dumps(value, ensure_ascii=False),
        }
        for name, value in params.items()
    ]
    if values:
        action["object"] = [{"@id": v["@id"]} for v in values]
    workflow: dict[str, Any] = {
        "@id": location,
        "@type": "SoftwareApplication",
        "name": row.workflow_name or row.engine,
    }
    if row.workflow_version is not None:
        workflow["version"] = row.workflow_version
    commit: list[dict[str, Any]] = []
    if row.workflow_commit is not None:
        workflow["identifier"] = {"@id": "#commit"}
        value = {"propertyID": "gitCommit", "value": row.workflow_commit}
        commit = [{"@id": "#commit", "@type": "PropertyValue", **value}]
    graph = [
        {
            "@id": "ro-crate-metadata.json",
            "@type": "CreativeWork",
            "conformsTo": {"@id": "https://w3id.org/ro/crate/1.1"},
            "about": {"@id": "./"},
        },
        {
            "@id": "./",
            "@type": "Dataset",
            "name": f"Spectio run {row.id}",
            "mentions": {"@id": action["@id"]},
            "conformsTo": [{"@id": PROFILE}],
        },
        workflow,
        action,
        *commit,
        *values,
    ]
    body = {"@context": "https://w3id.org/ro/crate/1.1/context", "@graph": graph}
    return Response(json.dumps(body), media_type="application/ld+json", headers=HEADERS)


def _without_userinfo(location: str) -> str:
    """`location` with the `user:password@` of a URL removed; a path is returned as it is."""
    parts = urlsplit(location)
    if "@" not in parts.netloc:
        return location
    return urlunsplit(parts._replace(netloc=parts.netloc.rpartition("@")[2]))


def _relative(results_dir: str, run_dir: Path) -> str:
    """The results directory as an IRI relative to the run's directory (`launch/results/`), or
    its own name when it lies elsewhere: an absolute server path is not an IRI."""
    path = Path(results_dir)
    try:
        rel = path.relative_to(run_dir)
    except ValueError:
        rel = Path(path.name)
    return f"{rel.as_posix()}/"


def _status(state: str) -> str:
    """The schema.org action status of a run state: `failed` and `cancelled` are one."""
    if state == "succeeded":
        return "CompletedActionStatus"
    if state in ("failed", "cancelled"):
        return "FailedActionStatus"
    return "ActiveActionStatus"

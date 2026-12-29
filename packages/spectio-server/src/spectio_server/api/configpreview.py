"""`POST /launch:config-preview`: what the engine will use for a launch (api §5.14).

The layers are built as `POST /runs` builds them (`runs_write.spectio_layers`), after the files
Spectio never edits: for Nextflow `~/.nextflow/config` (shown by its path: the engine reads it on
the cluster) and the pipeline's `nextflow.config`, for Snakemake the pipeline's
`profiles/default`. The engine resolves them (`configeffective`), the answer gives at most five
summary lines with the level that set each one, the conflicts between Spectio's layers, and the
admin rules' violations, which block the launch as `POST /runs` blocks it. An engine settings
layer kept as a path is read by the runner at launch: the preview names it and says it is not
in the resolved config.
"""

from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from spectio import configlayers
from spectio.environments import Name
from spectio_server import authz, configeffective
from spectio_server.api import models
from spectio_server.api.problems import Invalid
from spectio_server.api.runner_computes import central
from spectio_server.api.runs_read import read
from spectio_server.api.runs_write import (
    LaunchIn,
    WorkflowIn,
    _catalog_entry,
    _choose,
    _resources,
    rules_of,
    spectio_layers,
)
from spectio_server.api.workflows import resolve
from spectio_server.store.schema import runs, workflow_versions, workflows

router = APIRouter(dependencies=[Depends(authz.check_runner)])

MAX_SHOWN = 64 * 1024  # a pipeline file shown read-only, as a layer's own cap

GROUPS = {"0-spectio": "spectio", "1-engine": "cluster", "2-run-settings": "pipeline"}
GROUPS["3-this-run"] = "run"
WHO = {"1-engine": "compute admins", "2-run-settings": "pipeline owners", "3-this-run": "you"}


class PreviewIn(BaseModel):
    """The launch as the form has it so far."""

    model_config = ConfigDict(extra="forbid")

    execution_profile: Name | None = None
    # the form's entry; the layers follow the pipeline's own entry, as `POST /runs` finds it
    catalog_entry: str | None = Field(None, max_length=200)
    pipeline: str
    revision: str | None = None
    engine: Literal["nextflow", "snakemake"]
    profiles: list[str] = Field(default_factory=list, max_length=20)
    run_settings: Name | None = None
    config_text: configlayers.Text | None = None


def _shown(path: Any) -> str | None:
    """A pipeline file's text for the read-only view, None when absent or too large."""
    if not path.is_file() or path.stat().st_size > MAX_SHOWN:
        return None
    return str(path.read_text(errors="replace"))


def _last_shas(request: Request, location: str, engine: str) -> dict[str, str | None] | None:
    """The layers' hashes of the caller's last run of this pipeline and engine, by layer id;
    None when there is no such run."""
    query = (
        select(runs.c.environment)
        .join(workflow_versions, workflow_versions.c.id == runs.c.workflow_version_id)
        .join(workflows, workflows.c.id == workflow_versions.c.workflow_id)
        .where(workflows.c.location == location, workflows.c.engine == engine)
        .where(runs.c.owner_principal_id == request.state.principal.id)
        .order_by(runs.c.created_at.desc())
        .limit(1)
    )
    with read(request) as conn:
        found = conn.execute(query).first()
    if found is None:
        return None
    layers = (found.environment or {}).get("config_layers") or []
    return {layer["id"]: layer.get("sha") for layer in layers}


def _layer_view(
    layer: dict[str, Any], origin: str, last: dict[str, str | None] | None
) -> dict[str, Any]:
    id_ = layer["id"]
    return {
        "id": id_,
        "file": layer["file"],
        "group": GROUPS[id_],
        "level": configeffective.LEVELS[id_],
        "origin": origin,
        "editable": id_ in WHO,
        "editable_by": WHO.get(id_),
        "why": "generated from the compute" if id_ == "0-spectio" else "",
        "text": layer.get("text"),
        "path": layer.get("path"),
        "sha": layer.get("sha"),
        # a text layer whose hash differs from the last run's, or that it did not have
        "changed_since_last_run": last is not None
        and layer.get("text") is not None
        and last.get(id_) != layer.get("sha"),
        "empty": not (layer.get("text") or layer.get("path")),
    }


def _fixed(engine: str, directory: Any) -> list[dict[str, Any]]:
    """The files the engine reads that Spectio never edits, weakest first."""

    def view(
        id_: str, file: str, group: str, origin: str, why: str, **found: Any
    ) -> dict[str, Any]:
        text, path = found.get("text"), found.get("path")
        return {
            "id": id_,
            "file": file,
            "group": group,
            "level": None,
            "origin": origin,
            "editable": False,
            "editable_by": None,
            "why": why,
            "text": text,
            "path": path,
            "sha": None,
            "changed_since_last_run": False,
            "empty": text is None and path is None,
        }

    if engine == "nextflow":
        home = [
            view(
                "home",
                "~/.nextflow/config",
                "home",
                "your Nextflow config",
                "read by Nextflow on the cluster; never edited",
                path="~/.nextflow/config",
            )
        ]
        if directory is None:  # only the runner reads the pipeline's own config
            return home
        return [
            *home,
            view(
                "pipeline",
                "nextflow.config",
                "pipeline-repo",
                "the pipeline",
                "never edited: Spectio's layers override it",
                text=_shown(directory / "nextflow.config"),
            ),
        ]
    if directory is None:
        return []
    default = directory / "profiles" / "default" / "config.yaml"
    if not default.is_file():
        return []
    return [
        view(
            "pipeline",
            "profiles/default",
            "pipeline-repo",
            "the pipeline's default profile",
            "never edited: passed first, under --workflow-profile none",
            text=_shown(default),
        )
    ]


def _command(engine: str, location: str, profiles: list[str], layers: list[dict[str, Any]]) -> str:
    if engine == "nextflow":
        parts = ["nextflow", "run", location]
        if profiles:
            parts += ["-profile", ",".join(profiles)]
        for layer in layers:
            parts += ["-c", layer["file"]]
        return " ".join(parts)
    parts = ["snakemake", "--workflow-profile", "none", "--profile", "profiles/default"]
    for layer in layers:
        parts += ["--profile", layer["file"].removesuffix("/config.yaml")]
    return " ".join(parts)


@router.post("/launch:config-preview", response_model=models.ConfigPreview)
def config_preview(body: PreviewIn, request: Request) -> dict[str, Any]:
    """The layers weakest first, what the engine will use, the conflicts and what blocks."""
    # central mode, a path (api §5.2): the folder is the runner's, this server never opens it
    runner_path = central(request) and body.pipeline.startswith("/")
    directory: Path | None = None
    location = str(Path(body.pipeline)) if runner_path else body.pipeline
    if not runner_path:
        try:
            resolved = resolve(request.app.state.settings.data_dir, body.pipeline, body.revision)
        except Invalid as exc:
            raise exc.under("pipeline") from None
        directory, location = resolved.directory, resolved.location
    launch = LaunchIn(
        workflow=WorkflowIn(location=location, engine=body.engine),
        profiles=body.profiles,
        execution_profile=body.execution_profile,
        run_settings=body.run_settings,
        config_text=body.config_text,
    )
    chosen = _choose(request, launch)
    entry = _catalog_entry(request, location)
    layers = spectio_layers(
        request,
        body.engine,
        chosen,
        entry,
        body.run_settings,
        body.config_text,
        _resources(launch, chosen),
    )
    if runner_path:
        unread = "the folder is read by your runner: its config is not resolved here"
        found = configeffective.Effective(None, "Spectio", unread)
    elif body.engine == "nextflow":
        found = configeffective.nextflow(
            request.app.state.target_engine, directory, body.profiles, layers
        )
    else:
        found = configeffective.snakemake(directory, layers)
    rules = rules_of(request, chosen.profile.compute, body.engine)
    config = found.config or {}
    violations = configeffective.check(body.engine, config, rules, layers) if found.config else []
    conflicts = configeffective.conflicts(body.engine, layers)
    for layer in layers:
        if layer.get("path") is not None:
            conflicts.append(
                {
                    "message": f"Engine settings are read from {layer['path']} on the cluster at "
                    "launch: they are not in this preview",
                    "layer_id": layer["id"],
                    "line": None,
                }
            )
    compute = chosen.profile.compute
    last = _last_shas(request, location, body.engine)
    origins = {
        "0-spectio": f"Spectio · {compute}",
        "1-engine": f"Engine settings · {compute}",
        "2-run-settings": f"Run settings · {entry} · {body.run_settings or 'default'}",
        "3-this-run": "This run",
    }
    blocking = found.config is None and any(r.mode != "free" for r in rules)
    return {
        "engine": body.engine,
        "layers": _fixed(body.engine, directory)
        + [_layer_view(layer, origins[layer["id"]], last) for layer in layers],
        "summary": configeffective.summary(body.engine, config, rules, layers),
        "conflicts": conflicts,
        "violations": violations,
        "blocked": bool(violations) or blocking,
        "effective": {
            "text": configeffective.as_text(body.engine, found.config),
            "produced_by": found.produced_by,
            "error": found.error,
        },
        "command": _command(body.engine, location, body.profiles, layers),
    }

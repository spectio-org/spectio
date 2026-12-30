"""`POST /api/v1/runs`: the 0.0.1 launch (P1 Task 17, Assumption 2; api §5, §5.16, §5.2).

The launch answers at once (api §5.16, 2026-12-09): the checks that need no checkout — the body
and `_check`, the execution profile, the engine version, the resources against the caps, the
samplesheets' size, the location's grammar and a local directory's readability — pass first;
then the run directory and its manifest are written (`write_run_manifest`, Assumption 21), and
the rows in one transaction: the workflow (one row per location, with one engine: api §7), its
version (no version yet), the run (`preparing`, origin `ui`), its parameters
(`run_inputs.kind = params`) and launch 1. `202 Accepted` answers with the run and
`Location: /api/v1/runs/{id}`.

A worker of `preparing.Preparing` then fetches the pipeline, inspects it, reads its effective
defaults and checks the parameters, the mounts and the config rules; it writes the workflow
version, the launch command (`queued` runs the runner's lease, P1 Task 9) and the run's
`queued` state in one writer transaction. A check that fails moves the run to `failed` with
`input_check`; a clone or `nextflow config` that fails with `launch_error`; a cancel during the
preparation moves it to `cancelled` and the result is dropped. The runner launches the
directory read by the preparation, the clone for a Git location; the run keeps the location as
given, the repository's URL for Git. A module run needs no pipeline: it is checked whole here
and answers `queued`.
"""

import hashlib
import json
import logging
import os
import re
import shutil
from collections.abc import Mapping
from contextlib import AbstractContextManager, nullcontext, suppress
from copy import deepcopy
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from typing import Annotated, Any, Literal, cast

import yaml
from fastapi import APIRouter, FastAPI, Request, Response
from jsonschema import validators
from jsonschema.exceptions import SchemaError
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    field_validator,
)
from referencing import Registry
from referencing.exceptions import Unresolvable
from sqlalchemy import Connection, insert, select, update

from spectio import configlayers, locations
from spectio.catalog import EngineVersion
from spectio.environments import (
    PROFILE,
    ConfigLayer,
    DefaultResources,
    Name,
    ProcessOverrides,
    SetResources,
    Snapshot,
    launch_fields,
    snapshot,
)
from spectio.fsmodes import write_file
from spectio.refs import ExternalRefs
from spectio.runner.enginepkgs import check_packages
from spectio.runner.headscript import nextflow_config
from spectio.runner.rundir import (
    MAX_TARGETS,
    RunManifest,
    Workflow,
    private_dir,
    read_run_manifest,
    read_small,
    run_paths,
    write_run_manifest,
)
from spectio.runner.types import MAX_SHEET_BYTES, LaunchSpec, sheet_file
from spectio_sdk.targets import RunTarget
from spectio_server import authz, configeffective, gates
from spectio_server.api import remote_pipeline
from spectio_server.api.computes import Chosen, choose
from spectio_server.api.environments import Store, offline
from spectio_server.api.extras import (
    KeptConfig,
    check_process_overrides,
    check_resources,
    check_set_resources,
    checked_config_file,
    column,
)
from spectio_server.api.problems import Invalid, Problem
from spectio_server.api.runner_computes import central
from spectio_server.api.workflows import (
    ENTRY_FILES,
    MAX_DEPTH,
    MAX_LOCATION,
    Found,
    NotFetched,
    Resolved,
    _jsonable,
    check_in_pipeline,
    check_main_script,
    check_revision,
    depth,
    entry_files,
    git_url,
    head_commit,
    inspect_dir,
    load_yaml,
    local_dir,
    main_scripts,
    read_params,
    refuse_control,
    resolve,
    schema_defaults,
)
from spectio_server.defaults import effective_defaults
from spectio_server.files.pool import Stalled
from spectio_server.files.results import results_dir
from spectio_server.ids import new_id
from spectio_server.mounts import (
    echoed_paths,
    env_binds,
    site_bind_paths,
    suggested_binds,
    unmounted_paths,
)
from spectio_server.preparing import Preparing
from spectio_server.projector.runs import Projection, failure_json
from spectio_server.resolved import NotKnown, configured, update_config
from spectio_server.stages.detect_smk import Unsafe
from spectio_server.store.runs import EngineConflict, insert_run, module_source
from spectio_server.store.schema import (
    launches,
    runner_commands,
    runs,
    workflow_versions,
    workflows,
)
from spectio_server.store.writer import Writer
from spectio_server.targets import (
    TargetIn,
    launch_module,
    launch_rule,
    module_params,
    require_flag,
)

router = APIRouter()
log = logging.getLogger(__name__)

# "'x' is a required property": the missing name is in the message only (api §5.12).
_REQUIRED_NAME = re.compile(r"^['\"](.+)['\"] is a required property$")
PARAM_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_.-]{0,127}")  # the runner's params key


class WorkflowIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    location: str
    revision: str | None = None
    engine: Literal["nextflow", "snakemake"]
    # A Nextflow entry script (#351), or a Snakefile's path in the pipeline (T1 issue 2)
    main_script: str | None = Field(None, max_length=1000)
    # Snakemake, a pipeline's own test (T1 issue 1, api §5.6): the directory of the pipeline the
    # launch directory mirrors (`.test`), and the pipeline's config file, given first
    workdir: str | None = Field(None, max_length=1000)
    params_file: str | None = Field(None, max_length=1000)
    # Snakemake, a test scenario (api §5.6, 2026-12-08): the scenario's workflow profile, a
    # directory of the pipeline, and its file targets, each a path of the same rule
    workflow_profile: str | None = Field(None, max_length=1000)
    targets: list[Annotated[str, Field(max_length=1000)]] | None = Field(
        None, max_length=MAX_TARGETS
    )
    # Nextflow: this launch's parser, over `[engines] nxf_syntax_parser` (api §5.6)
    nxf_syntax_parser: Literal["v1", "v2"] | None = None


class LaunchIn(BaseModel):
    """The 0.0.1 body of `POST /runs` (api §5 note of 2026-10-30)."""

    model_config = ConfigDict(extra="forbid")

    workflow: WorkflowIn
    name: str | None = Field(None, min_length=1, max_length=200)
    profiles: list[str] = Field(default_factory=list, max_length=20)
    params: dict[str, JsonValue] = Field(default_factory=dict)
    execution_profile: Name | None = None  # by name; the default when absent (#408, api §5.13)
    environment: Name | None = None  # deprecated alias of `execution_profile`, one release
    target: TargetIn | None = None  # one module or one rule (api §5.10), behind a flag
    default_resources: DefaultResources | None = None  # api §5.7 (FU-P3-110a)
    set_resources: SetResources | None = None  # a Snakemake rule's own values, api §5.7
    process_overrides: ProcessOverrides | None = None  # a Nextflow process's own, api §5.7
    config_file: str | None = None  # an absolute path, api §5.7
    # Snakemake: `name==version` packages installed beside the engine (api §5.7)
    engine_packages: list[str] = Field(default_factory=list)
    # The config layers this launch adds (api §5.14): a run settings variant of the catalog
    # entry on the profile's compute, and the launch's own text (at most 64 KiB).
    run_settings: Name | None = None
    config_text: configlayers.Text | None = None
    # Built 2026-11-25 (api §5.2): launch although some of `params`' paths are not visible in the
    # containers. Absent or false: such a launch is refused with this field.
    allow_unmounted: bool = False
    # next-wave T4: the samplesheets edited as a table, by parameter, as CSV text; each is
    # written into the run's launch directory and its parameter points at it (`_sheets`)
    samplesheets: dict[str, str] = Field(default_factory=dict, max_length=8)
    # next-wave T4: the engine version this run pins, one the chosen compute offers
    engine_version: EngineVersion | None = None
    external_refs: ExternalRefs = Field(default_factory=list)  # records of other tools (api §7)

    @field_validator("params")
    @classmethod
    def _shallow(cls, params: dict[str, JsonValue]) -> dict[str, JsonValue]:
        if depth(params) > MAX_DEPTH:
            raise ValueError(f"nested deeper than {MAX_DEPTH} levels")
        return params


def _sheets(body: LaunchIn) -> dict[str, dict[str, str]]:
    """The edited samplesheets as the launch command carries them, `{param: {file, text}}`;
    each parameter is set to its file's name here, and the runner makes it the file's path in
    the launch directory (`loop.SamplesheetPayload`). Nothing else reads the text."""
    sheets = body.samplesheets
    if sum(len(text.encode()) for text in sheets.values()) > MAX_SHEET_BYTES:
        raise Invalid("samplesheets", "at most 1 MiB of samplesheets in one launch")
    found = {}
    for param, text in sheets.items():
        if not PARAM_NAME.fullmatch(param):
            raise Invalid("samplesheets", f"{param[:40]!r} is not a parameter name")
        if "\x00" in text:
            raise Invalid(f"samplesheets.{param}", "a samplesheet is text")
        file = sheet_file(param, len(sheets) == 1)
        body.params[param] = file
        found[param] = {"file": file, "text": text}
    return found


ENGINE_FLOORS = {"nextflow": (25, 4), "snakemake": (9, 0)}  # spectio.runner.engines


def check_engine_version(request: Request, chosen: Chosen, engine: str, version: str) -> None:
    """A pinned engine version must be one the chosen compute offers (next-wave T4): the one
    installed, or one its `engine_versions` lists; and not under the floor Spectio supports."""
    installed = request.app.state.engine_versions().get(engine)
    offered = chosen.engine_versions(engine, installed)
    if version not in offered:
        listed = ", ".join(offered) or "none"
        raise Invalid("engine_version", f"the compute offers {engine} {listed}, not {version}")
    if engine == "snakemake" and version != installed and not chosen.runs_snakemake(version):
        raise Invalid(
            "engine_version",
            f"the compute names no command for Snakemake {version}, which is not the installed one",
        )
    numbers = re.match(r"(\d+)\.(\d+)", version)
    if numbers is None or tuple(map(int, numbers.groups())) < ENGINE_FLOORS[engine]:
        floor = ".".join(map(str, ENGINE_FLOORS[engine]))
        raise Invalid("engine_version", f"older than {floor}, the oldest Spectio supports")


def _check(body: LaunchIn) -> None:
    if body.name is not None:
        refuse_control("name", body.name)
    for i, profile in enumerate(body.profiles):
        if not PROFILE.fullmatch(profile):
            raise Invalid(f"profiles.{i}", "a profile name: letters, digits, '.', '_' and '-'")
    if body.workflow.engine == "snakemake" and len(body.profiles) > 1:
        raise Invalid("profiles", "a Snakemake launch takes one profile")
    if body.environment is not None and body.execution_profile is not None:
        raise Invalid("environment", "send execution_profile only: environment is its old name")


def _choose(request: Request, body: LaunchIn) -> Chosen:
    """The execution profile of the launch, by `execution_profile` or its old name."""
    if body.environment is not None:
        return choose(request, body.environment, "environment")
    return choose(request, body.execution_profile)


def _oneof_required(error: Any) -> list[list[str]] | None:
    """The choices a `oneOf`/`anyOf` error stands for (api §5.12), the names each branch misses,
    when every error in its context is a `required` one — a nested `oneOf`/`anyOf` whose context
    is all `required` included. None when a branch failed for another reason, or more than one
    matched (no context): both stay refusals."""
    if not error.context:
        return None
    branches: list[tuple[Any, list[str]]] = []
    for sub in error.context:
        if sub.validator == "required":  # one error per missing name, in the message only
            quoted = _REQUIRED_NAME.match(sub.message)
            names = None if quoted is None else [quoted.group(1)]
        elif sub.validator in ("oneOf", "anyOf"):
            nested = _oneof_required(sub)
            # kept as alternatives: "a, b" would read as both being needed
            names = None if nested is None else [" or ".join(", ".join(n) for n in nested)]
        else:
            names = None
        if names is None:  # a type, an enum, a pattern: the choice stays a refusal
            return None
        if branches and branches[-1][0] is sub.schema:  # the same branch of the choice
            branches[-1][1].extend(names)
        else:
            branches.append((sub.schema, names))
    return [names for _schema, names in branches]


def _holds(layer: Mapping[str, Any], path: list[str | int]) -> bool:
    """Whether `layer` has a value at `path`."""
    node: Any = layer
    for part in path:
        if isinstance(node, Mapping) and part in node:
            node = node[part]
        elif isinstance(node, list) and isinstance(part, int) and part < len(node):
            node = node[part]
        else:
            return False
    return True


def _fill_defaults(cls: Any, schema: dict[str, Any], params: dict[str, Any]) -> None:
    """Set each schema `default` that `params` lacks, at any depth and in place, as Snakemake's
    `validate` does (`snakemake/utils.py`, `extend_with_default`)."""
    properties_of = cls.VALIDATORS["properties"]

    def set_defaults(validator: Any, properties: Any, instance: Any, found: Any) -> Any:
        if isinstance(instance, dict):
            for name, prop in properties.items():
                if isinstance(prop, dict) and "default" in prop:
                    instance.setdefault(name, deepcopy(prop["default"]))
        yield from properties_of(validator, properties, instance, found)

    filling = validators.extend(cls, {"properties": set_defaults})  # type: ignore[no-untyped-call]
    for _ in filling(schema, registry=Registry()).iter_errors(params):
        pass  # a pass of its own: a `required` listed before `properties` sees the defaults


def _snakemake_config(
    directory: Path | None,
    body: LaunchIn,
    main_script: str | None,
    defaults: dict[str, dict[str, Any]],
    given: list[Mapping[str, Any]],
) -> tuple[dict[str, Any], bool]:
    """The `config` the engine will see (api §5.12): the pipeline's `configfile:` files, then the
    launch's `given` layers, merged as Snakemake merges them; and whether it is all known.
    `directory` None: a folder only a runner reads. A profile may set configuration too."""
    pipeline = {k: v["value"] for k, v in defaults.items() if v["source"] == "config"}
    complete = not (body.profiles or body.workflow.workflow_profile)
    if directory is None:
        complete = False
    else:
        try:
            read, _ = configured(directory, main_script, body.workflow.workdir, [])
            pipeline = _jsonable(read) or pipeline  # none read: `config/config.yaml`, as inspect
        except (NotKnown, Unsafe, OSError, ValueError, TypeError, RecursionError):
            complete = False
    config: dict[str, Any] = {}
    for layer in (pipeline, *given):
        update_config(config, deepcopy(layer))
    return config, complete


def _check_params(
    found: Found,
    params: dict[str, Any],
    complete: bool = True,
    given: frozenset[str] = frozenset(),
    layers: list[Mapping[str, Any]] | None = None,
) -> list[dict[str, str]]:
    """Validate against the pipeline's own schema (draft 7 or 2020-12, from its `$schema`).
    `params` are the *effective* ones (api §5.12): the sources' defaults under the form's
    values. When the sources are not complete, a `required` error is returned as a warning
    instead of raised: the engine's own check has the last word. No `$ref` is retrieved (no
    file, no URL: api §5, Imports are untrusted input): an empty registry replaces jsonschema's
    default one, which fetches; one that cannot resolve is a 422. A value that nobody in the
    launch gave (`given` holds the names that the form or the test scenario did) is the
    pipeline's own default: one that its own schema rejects, a number for a `string` (nf-core/
    sarek's `freebayes_filter`, T1 round 6), is the pipeline's fault, a warning here.
    `layers` (Snakemake) are what the launch gave: a nested value is given when one of them holds
    its whole path, and the schema's defaults are filled in before the check."""
    if found.schema is None or found.schema_source == "inferred":
        return []
    if not isinstance(found.schema.get("$schema", ""), str):
        raise Invalid("params", "the pipeline's schema cannot be used: $schema is not a URI")
    cls = validators.validator_for(found.schema, default=validators.Draft7Validator)
    try:  # a schema that is not valid JSON Schema is not checked (T1 issue 18), as with no schema
        cls.check_schema(found.schema)
    except SchemaError as exc:
        return [{"field": "params", "message": f"schema not checked: {exc.message}"[:300]}]
    try:
        if layers is not None:
            params = deepcopy(params)
            _fill_defaults(cls, found.schema, params)
        errors = sorted(
            cls(found.schema, registry=Registry()).iter_errors(params),
            key=lambda e: [str(p) for p in e.path],
        )
    except (Unresolvable, RecursionError) as exc:  # `{"$ref": "#"}` recurses
        raise Invalid(
            "params", f"the pipeline's schema cannot be used: {type(exc).__name__}"
        ) from None
    found_errors: list[tuple[dict[str, str], bool]] = []
    own_defaults: list[dict[str, str]] = []
    for error in errors:
        path = [str(p) for p in error.absolute_path]
        # api §5.12: a `oneOf`/`anyOf` whose branches all miss only a name (nf-core/demultiplex's
        # `input` or its `flowcell_*` trio) counts as `required`, its message naming the choices
        choices = _oneof_required(error) if error.validator in ("oneOf", "anyOf") else None
        # soft/hard by the validator, not the words of the message (CR-04)
        required = error.validator == "required" or choices is not None
        if layers is None:
            from_launch = bool(path) and path[0] in given
        else:
            from_launch = any(_holds(layer, list(error.absolute_path)) for layer in layers)
        if not required and path and not from_launch:
            own_defaults.append(
                {"field": ".".join(["params", *path]), "message": f"{error.message} (a default)"}
            )
            continue
        message = error.message
        if choices is not None:
            message = "needs one of: " + "; or ".join(", ".join(names) for names in choices)
        elif required:  # one error per missing name, in the message only
            quoted = _REQUIRED_NAME.match(message)
            if quoted is not None:  # the error's own name, not the first missing one (§5.12)
                path.append(quoted.group(1))
        entry = {"field": ".".join(["params", *path]), "message": message}
        found_errors.append((entry, required))
    if not found_errors:
        return own_defaults
    if complete:
        raise Invalid.many([entry for entry, _ in found_errors])
    # api §5.12: with a source unread, a `required` error is a warning; every other one —
    # a type, an enum, a pattern — stays a refusal. jsonschema's own message names the miss.
    hard = [entry for entry, soft in found_errors if not soft]
    if hard:
        raise Invalid.many(hard)
    return [*own_defaults, *(entry for entry, soft in found_errors if soft)]


@router.post("/runs", status_code=202)
def create_run(body: LaunchIn, request: Request, response: Response) -> dict[str, Any]:
    """The launch (api §5.16, 2026-12-09): the checks that need no checkout, the run in
    `preparing`, `202` at once. The pipeline is fetched and checked in the background, which
    moves the run `queued` or `failed`. A module run needs no pipeline: it is checked whole here
    and answers `queued`."""
    _check(body)
    engine = body.workflow.engine
    _check_engine_packages(body)
    if body.target is not None:
        require_flag(request.app.state.settings)
        if body.target.kind == "module":
            if body.samplesheets:
                raise Invalid("samplesheets", "a module run takes no samplesheet")
            return _launch_module(body, body.target, request, response)
        if engine != "snakemake":
            raise Invalid("target.kind", "a Nextflow run targets a module, not a rule")
    sheets = _sheets(body)  # before the params are checked: each names its file
    plan = _plan(request, body, sheets)
    if plan.runner_path:
        _check_runner_path(request, body, plan)
    return _create_preparing(body, request, response, plan)


def _check_engine_packages(body: LaunchIn) -> None:
    """Pinned names on a Snakemake launch, else `422` (api §5.7); kept sorted, each once."""
    if not body.engine_packages:
        return
    if body.workflow.engine != "snakemake":
        raise Invalid("engine_packages", "Only a Snakemake launch takes engine packages")
    try:
        body.engine_packages = check_packages(body.engine_packages)
    except ValueError as exc:
        raise Invalid("engine_packages", str(exc)) from None


@dataclass(frozen=True)
class Plan:
    """What a launch settles before it answers `202` (api §5.16): every value that needs no
    checkout, and the workflow as the run keeps it. The preparation adds the workflow's version,
    its main script and the checks of the pipeline's own files."""

    workflow: Workflow
    location: str
    revision: str | None
    source: str
    chosen: Chosen
    environment: dict[str, Any]
    resources: dict[str, Any] | None
    layers: list[dict[str, Any]]
    target: RunTarget | None
    sheets: dict[str, dict[str, str]]
    entry: str | None
    runner_path: bool = False  # a folder only the runner opens


def _check_runner_path(request: Request, body: LaunchIn, plan: Plan) -> None:
    """A central launch of a folder (api §5.2): what only the server's own disk could answer is
    refused, then the caller's runner checks the folder (`503 runner-offline`, `422`)."""
    check_runner_rules(
        request, plan.workflow.engine, plan.chosen.profile.compute, "workflow.location"
    )
    remote_pipeline.check(request.app, request.state.principal.id, plan.location)


def check_runner_rules(request: Request, engine: str, compute: str | None, field: str) -> None:
    """Config rules are checked on the config the engine resolves, which the server cannot do for
    a folder it does not see: refused while a rule applies (fail closed)."""
    if compute is None:
        return
    if any(rule.mode != "free" for rule in rules_of(request, compute, engine)):
        raise Invalid(
            field,
            "config rules apply to this compute, and they cannot be checked for a folder that "
            "only your runner reads: launch a Git repository",
        )


def _plan(request: Request, body: LaunchIn, sheets: dict[str, dict[str, str]]) -> Plan:
    """The checks of `POST /runs` that need no checkout (api §5.16): the location's grammar and
    a local directory's readability, the execution profile, the pinned engine version, the
    resources against the caps, the catalog entry and the config layers. Raises the `422` it
    always did."""
    engine = body.workflow.engine
    remote = central(request)
    if remote and body.config_file is not None:  # read from the server's own disk (api §5.7)
        raise Invalid("config_file", "not supported on a central server")
    location, revision, source = _location(body.workflow, remote)
    chosen = _choose(request, body)
    if body.engine_version is not None:
        check_engine_version(request, chosen, engine, body.engine_version)
    resources = _resources(body, chosen)
    check_set_resources(body.set_resources, engine, body.profiles, chosen.env)
    check_process_overrides(body.process_overrides, engine, chosen.env)
    environment = snapshot(chosen.env)
    entry = _catalog_entry(request, location)
    layers = spectio_layers(
        request, engine, chosen, entry, body.run_settings, body.config_text, resources
    )
    # api §5.14: the run's snapshot keeps every layer that exists; a launch with none of layers
    # 1 to 3 reads and writes exactly as before
    if any(layer["id"] != "0-spectio" for layer in layers):
        environment["config_layers"] = layers
    target = None if body.target is None else launch_rule(body.target)
    try:
        workflow = Workflow(
            location=location,
            revision=revision,
            engine=engine,
            main_script=body.workflow.main_script,
            workdir=body.workflow.workdir,
            params_file=body.workflow.params_file,
            workflow_profile=body.workflow.workflow_profile,
            targets=body.workflow.targets,
            nxf_syntax_parser=body.workflow.nxf_syntax_parser,
        )
    except ValueError:  # a path field that is not a pipeline path: the preparation refuses it by
        # name (`_own_test`, `_main_script`), as the `422` always did; it never reaches a launch
        workflow = Workflow(location=location, revision=revision, engine=engine)
    return Plan(
        workflow=workflow,
        location=location,
        revision=revision,
        source=source,
        chosen=chosen,
        environment=environment,
        resources=resources,
        layers=layers,
        target=target,
        sheets=sheets,
        entry=entry,
        runner_path=remote and source == "local",
    )


def _location(workflow: WorkflowIn, remote: bool = False) -> tuple[str, str | None, str]:
    """The location and revision a run keeps, and its source: the checks of `workflows.resolve`
    that need no checkout (the location's grammar, a revision, a local directory's
    readability). The fetch of a Git location is the preparation's (api §5.16). `remote`
    (central mode): a directory is on the runner's file system, checked and read by the runner
    (`remote_pipeline`), never opened here."""
    location = workflow.location
    if len(location) > MAX_LOCATION:
        raise Invalid("workflow.location", f"longer than {MAX_LOCATION} characters")
    if location.startswith("/"):
        try:
            refuse_control("location", location)
            directory = Path(location) if remote else local_dir(location)
        except Invalid as exc:
            raise exc.under("workflow") from None
        return str(directory), None, "local"
    try:
        url, _parts = git_url(location)
        return url, check_revision(workflow.revision), "git"
    except Invalid as exc:
        raise exc.under("workflow") from None


def _short(location: str) -> str:
    """The last part of a location, for a run's provisional name: `rnaseq` for a repository,
    the directory's own name for a local path."""
    last = location.rstrip("/").rsplit("/", 1)[-1].removesuffix(".git")
    return last or location


# --- The preparation (api §5.16) --------------------------------------------------------------

PREPARATION = "preparation.json"  # the body a restart prepares the run from
MAX_PREPARATION = 8 * 1024 * 1024  # its file, past any body the 1 MiB request cap admits


def _create_preparing(
    body: LaunchIn, request: Request, response: Response, plan: Plan
) -> dict[str, Any]:
    """Write the run directory and manifest, insert the run in `preparing` (no workflow version,
    no launch command), answer `202`, then schedule the preparation. The manifest is written
    before the rows (Assumption 21); `shutil.rmtree` keeps a directory without its row from
    being left behind."""
    state = request.app.state
    run_id = new_id("run")
    now = datetime.now(UTC)
    name = body.name or f"{_short(plan.location)}-{run_id[-6:]}"
    paths = run_paths(state.settings.runs_root, run_id)
    manifest = RunManifest(
        run_id=run_id,
        name=name,
        workflow=plan.workflow,
        params=body.params,
        profiles=body.profiles,
        created_at=now,
        environment=plan.environment,
        target=plan.target,
        default_resources=plan.resources,
        config_file=None,  # read and checked by the preparation (api §5.7)
        **overrides_of(body),
        external_refs=body.external_refs,
    )
    write_run_manifest(paths.run_dir, manifest)
    try:
        _write_preparation(paths.run_dir, body)
        payload = getattr(request.state, "runner_payload", None)
        if payload is not None:
            _write_runner_payload(paths.run_dir, payload)
        state.writer.submit(
            lambda conn: _insert_preparing(
                conn, manifest, plan, now, state.settings.runs_root, request.state.principal.id
            )
        ).result()
    except BaseException:  # no run directory without its row
        shutil.rmtree(paths.run_dir, ignore_errors=True)
        raise
    response.headers["Location"] = f"/api/v1/runs/{run_id}"
    preparing: Preparing = state.preparing
    preparing.submit(
        run_id,
        (plan.location, plan.revision),
        lambda: _prepare(request.app, run_id, body, plan),
    )
    # the answer is what the launch settled, not a read of the row: a preparation of a local
    # pipeline can be done before the answer is written, and the `202` says `preparing` (§5.16)
    return {
        "id": run_id,
        "name": name,
        "state": "preparing",
        "origin": "ui",
        "created_at": now.isoformat(),
        "workflow": {
            "location": plan.workflow.location,
            "revision": plan.workflow.revision,
            "engine": plan.workflow.engine,
            "name": None,  # the preparation writes it with the version (§5.16)
            "version": None,
            "main_script": body.workflow.main_script,  # #351
            "workdir": body.workflow.workdir,  # T1 issue 1
            "params_file": body.workflow.params_file,
            "workflow_profile": body.workflow.workflow_profile,  # the scenarios (2026-12-08)
            "targets": body.workflow.targets,
        },
        "profiles": body.profiles,
        "params": body.params,
        "target": None if plan.target is None else plan.target.model_dump(),
    }


def _insert_preparing(
    conn: Connection,
    manifest: RunManifest,
    plan: Plan,
    now: datetime,
    runs_root: Path,
    owner: str,
) -> None:
    """The rows the `202` writes: the workflow (its name comes with the version), its version
    without one, the run `preparing`, its parameters and launch 1. No launch command yet: the
    preparation writes it with the version (`_finish`)."""
    try:
        insert_run(
            conn,
            manifest,
            source=plan.source,
            runs_root=runs_root,
            now=now,
            state="preparing",
            origin="ui",
            workflow_name=None,
            workflow_version=None,
            workflow_version_source=None,
            default_outdir=None,
            owner=owner,
        )
    except EngineConflict as exc:
        raise Invalid(
            "workflow.engine",
            f"this pipeline was launched with {exc.engine} before; "
            "a location keeps one engine in 0.0.1",
        ) from None


def _write_preparation(run_dir: Path, body: LaunchIn) -> None:
    """Keep the body a restart prepares the run from, in the run's private `.spectio/`."""
    with private_dir(run_dir.parent, run_dir.name, ".spectio", create=True) as fd:
        write_file(fd, PREPARATION, body.model_dump_json().encode())


def _read_preparation(run_dir: Path) -> LaunchIn | None:
    """The body `_write_preparation` kept, or None when it is gone or unreadable."""
    try:
        with private_dir(run_dir.parent, run_dir.name, ".spectio") as fd:
            data = read_small(fd, PREPARATION, cap=MAX_PREPARATION)
    except (OSError, ValueError):
        return None
    if data is None:
        return None
    try:
        return LaunchIn.model_validate_json(data)
    except ValueError:
        return None


def _remove_preparation(run_dir: Path) -> None:
    try:
        with private_dir(run_dir.parent, run_dir.name, ".spectio") as fd:
            os.unlink(PREPARATION, dir_fd=fd)
            with suppress(FileNotFoundError):
                os.unlink(PREPARATION_RUNNER, dir_fd=fd)
    except (OSError, ValueError):
        pass


PREPARATION_RUNNER = "preparation-runner.json"  # central mode: what the runner answered


def _write_runner_payload(run_dir: Path, payload: dict[str, Any]) -> None:
    with private_dir(run_dir.parent, run_dir.name, ".spectio", create=True) as fd:
        write_file(fd, PREPARATION_RUNNER, json.dumps(payload).encode())


def _read_runner_payload(run_dir: Path) -> dict[str, Any] | None:
    try:
        with private_dir(run_dir.parent, run_dir.name, ".spectio") as fd:
            data = read_small(fd, PREPARATION_RUNNER, cap=MAX_PREPARATION)
        found = None if data is None else json.loads(data)
    except (OSError, ValueError):
        return None
    return found if isinstance(found, dict) else None


def _app_request(app: FastAPI) -> Request:
    """A request the background can read `app.state` from (its helpers take one)."""
    return Request(cast(Any, {"type": "http", "app": app}))


def _message(exc: Invalid) -> str:
    """An `Invalid` in the words of the `422` it was: `params.input: …`."""
    return "; ".join(f"{e['field']}: {e['message']}" for e in exc.errors)


def _prepare(app: FastAPI, run_id: str, body: LaunchIn, plan: Plan | None = None) -> None:
    """Fetch and check the pipeline in the background, then move the run `preparing` →
    `queued` in one writer transaction (api §5.16). `plan` is `create_run`'s: a restart plans
    again, which may itself fail. Every failure moves the run `failed` — `input_check` for a
    check, `launch_error` for a clone, a `nextflow config` or anything unexpected — unless it
    was cancelled meanwhile, in which case the result is dropped."""
    preparing: Preparing = app.state.preparing
    try:
        preparing.step(run_id, "fetching the pipeline")
        request = _app_request(app)
        if plan is None:
            run_dir = run_paths(app.state.settings.runs_root, run_id).run_dir
            if central(request):  # the runner has not polled this process yet
                payload = _read_runner_payload(run_dir)
                if payload is None:
                    raise Invalid("execution_profile", "the launch's record is gone: launch again")
                request.state.runner_payload = payload
            plan = _plan(request, body, _sheets(body))
        engine = plan.workflow.engine
        source: AbstractContextManager[tuple[Resolved, str | None]]
        if plan.runner_path:  # the runner's copy, for as long as these checks last
            with app.state.writer.engine.connect() as conn:
                owner = conn.execute(
                    select(runs.c.owner_principal_id).where(runs.c.id == run_id)
                ).scalar_one()
            wanted = ("params_file", "main_script", "workdir", "workflow_profile")
            source = remote_pipeline.fetched(
                app, owner, plan.location, {k: getattr(body.workflow, k) for k in wanted}
            )
        else:
            try:
                resolved = resolve(
                    app.state.settings.data_dir, body.workflow.location, body.workflow.revision
                )
            except NotFetched:
                raise
            except Invalid as exc:
                raise exc.under("workflow") from None
            source = nullcontext((resolved, None))
        with source as (resolved, runner_commit):
            files = ENTRY_FILES[engine]
            present = entry_files(resolved.directory)
            scripts = main_scripts(resolved.directory)  # read once, inspect_dir reuses them
            # a Snakefile named by `main_script` proves the engine as `main.nf` does: `_main_script`
            # then checks that it is a regular file of the pipeline (G3-SMK-LAUNCH, round 9)
            named = engine == "snakemake" and body.workflow.main_script is not None
            if (
                not set(files) & set(present)
                and not named
                and not (engine == "nextflow" and scripts)
            ):
                names = " or ".join(files)
                raise Invalid(
                    "workflow.engine", f"no {names} in this pipeline: is it a {engine} one?"
                )
            main_script = _main_script(
                body.workflow, resolved.directory, "main.nf" in present, scripts
            )
            own_values = _own_test(body, resolved.directory)
            try:
                found = inspect_dir(
                    resolved.directory,
                    resolved.default_name,
                    scripts,
                    git_name=resolved.git_name,
                    revision=resolved.revision,
                )
            except Invalid as exc:
                raise exc.under("workflow") from None
            preparing.step(run_id, "reading its config")
            config_file, config_bytes = _config_file(request, body, resolved)
            # the effective parameters (api §5.12): the sources' defaults under the form's values;
            # only when the schema is usable, `_check_params` has nothing to validate against
            # otherwise, and `nextflow config` would start the JVM for nothing (CR-03). A `required`
            # miss with a source unread stays a warning (as it was, unshown: the body has no place).
            if found.schema is not None and found.schema_source != "inferred":
                # `nextflow config` never runs here on a folder of the runner's user
                defaults, complete = (
                    ({}, False)
                    if plan.runner_path
                    else effective_defaults(
                        resolved.directory,
                        app.state.target_engine,
                        engine,
                        body.profiles,
                        found.schema,
                    )
                )
                merged = {key: given["value"] for key, given in defaults.items()} | own_values
                if engine == "snakemake":
                    extra, extra_read = _values_of(config_bytes)
                    layers = [_jsonable(x) for x in (own_values, extra, body.params)]
                    merged, known = _snakemake_config(
                        None if plan.runner_path else resolved.directory,
                        body,
                        main_script,
                        defaults,
                        layers,
                    )
                    _check_params(found, merged, known and extra_read, layers=layers)
                else:
                    if plan.runner_path:  # the schema's own defaults only, `complete` False
                        merged = schema_defaults(found.schema) | own_values
                    merged |= body.params
                    _check_params(found, merged, complete, frozenset(own_values) | set(body.params))
            if body.engine_version is not None:
                check_engine_version(request, plan.chosen, engine, body.engine_version)
            preparing.step(run_id, "checking the parameters")
            if plan.runner_path:
                _check_mounts(request, body, plan.chosen.env, Path(resolved.location))
                check_runner_rules(
                    request, engine, plan.chosen.profile.compute, "workflow.location"
                )
            else:
                _check_mounts(request, body, plan.chosen.env, resolved.directory)
                enforce_rules(
                    request,
                    engine,
                    plan.chosen.profile.compute,
                    resolved.directory,
                    body.profiles,
                    plan.layers,
                )
            # T12: the run's gates, frozen now; a gate this version cannot hold fails the launch
            gate_plan = gates.plan_of(
                app.state.settings.data_dir / "overlays",
                resolved.directory,
                engine,
                found.name if engine == "nextflow" else resolved.default_name,
                found.version,
                whole=plan.target is None,
                remote=app.state.auth_mode == authz.CENTRAL,
            )
            commit = (
                runner_commit
                if plan.runner_path
                else head_commit(resolved.directory, clean=resolved.source == "local")
            )
            # the run's name is the pipeline's when the body gave none (with the provisional one
            # `202` answered: the checkout names it); then the workflow version, the launch command
            # and `queued` are one transaction
            runs_root = app.state.settings.runs_root
            name = body.name or f"{found.name}-{run_id[-6:]}"
            manifest = read_run_manifest(run_paths(runs_root, run_id).run_dir)
            manifest = manifest.model_copy(
                update={"name": name, "config_file": config_file, "commit": commit}
            )
            write_run_manifest(run_paths(runs_root, run_id).run_dir, manifest)
            app.state.writer.submit(
                lambda conn: _finish(
                    conn,
                    run_id,
                    body,
                    plan,
                    found,
                    resolved,
                    main_script,
                    config_file,
                    config_bytes,
                    name,
                    datetime.now(UTC),
                    runs_root,
                    gate_plan,
                    commit,
                    app.state.auth_mode == authz.CENTRAL,
                )
            ).result()
    except NotFetched as exc:
        _fail_with(app, run_id, "launch_error", _message(exc))
    except Invalid as exc:
        _fail_with(app, run_id, "input_check", _message(exc))
    except Problem as exc:
        if exc.slug == "config-rule-violation" and exc.extra.get("violations"):
            _fail_with(app, run_id, "input_check", exc.detail)
        else:  # `nextflow config` failed, or a store could not be read: a launch error
            _fail_with(app, run_id, "launch_error", exc.detail)
    except Exception as exc:  # a bug, or a file system that vanished: never leaves `preparing`
        log.exception("preparing run %s failed", run_id)
        _fail_with(app, run_id, "launch_error", f"preparing the run failed: {type(exc).__name__}")
    finally:
        _remove_preparation(run_paths(app.state.settings.runs_root, run_id).run_dir)


def _fail_with(app: FastAPI, run_id: str, class_: str, message: str) -> None:
    """Move a run still `preparing` to `failed`, one writer transaction (§5.16); a run the user
    cancelled meanwhile is left `cancelled`."""
    message = message[:4096]  # the server's cap (SEC-NFERR-03)
    try:
        app.state.writer.submit(lambda conn: _fail(conn, run_id, class_, message)).result()
    except Exception:  # the writer is gone: the log says so, the row says `preparing`
        log.exception("failing run %s after a preparation error failed", run_id)


def _fail(conn: Connection, run_id: str, class_: str, message: str) -> bool:
    row = conn.execute(
        select(runs.c.state, launches.c.id)
        .join(launches, launches.c.run_id == runs.c.id)
        .where(runs.c.id == run_id)
        .order_by(launches.c.n.desc())
        .limit(1)
    ).one_or_none()
    if row is None or row.state != "preparing":  # cancelled meanwhile: the result is dropped
        return False
    p = Projection.load(conn, row.id)
    p.move("failed", failure=failure_json(class_, message), source="api")
    p.finish()
    return True


def _finish(
    conn: Connection,
    run_id: str,
    body: LaunchIn,
    plan: Plan,
    found: Found,
    resolved: Resolved,
    main_script: str | None,
    config_file: dict[str, Any] | None,
    config_bytes: dict[str, Any] | None,
    name: str,
    now: datetime,
    runs_root: Path,
    gate_plan: list[dict[str, Any]] | None = None,
    commit: str | None = None,
    remote: bool = False,
) -> bool:
    """One writer transaction (api §5.16): the workflow version and name, the run's name, results
    directory and config file, its `launch` command, and `preparing` → `queued`. A run the user
    cancelled meanwhile keeps no command and stays `cancelled`."""
    row = conn.execute(
        select(
            runs.c.state,
            runs.c.workflow_version_id,
            runs.c.launch_dir,
            runs.c.results_dir,
            runs.c.owner_principal_id,
        ).where(runs.c.id == run_id)
    ).one_or_none()
    if row is None or row.state != "preparing":
        return False
    conn.execute(
        update(workflow_versions)
        .where(workflow_versions.c.id == row.workflow_version_id)
        .values(version=found.version, version_source=found.version_source, commit=commit)
    )
    workflow_id = conn.execute(
        select(workflow_versions.c.workflow_id).where(
            workflow_versions.c.id == row.workflow_version_id
        )
    ).scalar_one()
    conn.execute(update(workflows).where(workflows.c.id == workflow_id).values(name=found.name))
    outdir = schema_defaults(found.schema).get("outdir")
    results = results_dir(
        plan.workflow.engine,
        run_id,
        runs_root,
        row.launch_dir,
        body.params,
        outdir if isinstance(outdir, str) else None,
    )
    values: dict[str, Any] = {"name": name}
    if results != row.results_dir:
        values["results_dir"] = results
    if config_file is not None:
        values["config_file"] = column(KeptConfig, config_file)
    if gate_plan:
        values["gate_plan"] = gate_plan
    conn.execute(update(runs).where(runs.c.id == run_id).values(**values))
    launch_id = conn.execute(
        select(launches.c.id)
        .where(launches.c.run_id == run_id)
        .order_by(launches.c.n.desc())
        .limit(1)
    ).scalar_one()
    location, pinned = payload_location(remote, resolved, commit)
    payload = launch_payload(
        body,
        plan.workflow.model_copy(update={"main_script": main_script}),
        location,
        plan.environment,
        plan.resources,
        config_bytes,
        plan.target,
        plan.sheets,
    )
    payload |= pinned
    if gate_plan:  # the first launch stops at the first gate
        payload["skip"] = gate_plan[0]["skip"]
        conn.execute(
            update(launches)
            .where(launches.c.id == launch_id)
            .values(until_stage=gate_plan[0]["stage_id"])
        )
    conn.execute(
        insert(runner_commands).values(
            id=new_id("cmd"),
            run_id=run_id,
            launch_id=launch_id,
            kind="launch",
            payload=payload,
            state="pending",
            created_at=now,
            created_by=row.owner_principal_id,
        )
    )
    p = Projection.load(conn, launch_id)
    p.move("queued", source="api")
    p.finish()
    return True


def resume_preparing(app: FastAPI) -> int:
    """Prepare again every run a restart finds `preparing` (api §5.16), from the body its run
    directory kept: the server's answer to "a restart finds `preparing` rows and prepares them
    again". Returns how many were scheduled."""
    writer: Writer = app.state.writer
    run_ids = writer.submit(
        lambda conn: list(
            conn.execute(select(runs.c.id).where(runs.c.state == "preparing")).scalars()
        )
    ).result()
    scheduled = 0
    for run_id in run_ids:
        run_dir = run_paths(app.state.settings.runs_root, run_id).run_dir
        body = _read_preparation(run_dir)
        if body is None:  # no body to prepare it from: it cannot launch
            _fail_with(app, run_id, "launch_error", "the launch's record is gone: launch it again")
            continue
        try:
            location, revision, _source = _location(
                body.workflow, app.state.auth_mode == authz.CENTRAL
            )
        except Invalid:
            location, revision = body.workflow.location, body.workflow.revision
        app.state.preparing.submit(
            run_id, (location, revision), partial(_prepare, app, run_id, body)
        )
        scheduled += 1
    return scheduled


def _main_script(
    workflow: WorkflowIn, directory: Path, has_main: bool, scripts: list[str]
) -> str | None:
    """The Nextflow entry script (#351): a bare `*.nf` name, a regular file at the pipeline's
    root reached through no symlink. Without `main.nf` one must be chosen: never guessed."""
    given = workflow.main_script
    if given is None:
        if workflow.engine == "nextflow" and not has_main:
            names = ", ".join(scripts)
            raise Invalid("workflow.main_script", f"no main.nf: choose the main script ({names})")
        return None
    if workflow.engine == "snakemake":  # a Snakefile by its path in the pipeline (T1 issue 2)
        return check_in_pipeline(directory, given, "workflow.main_script", "file")
    return check_main_script(directory, given, "workflow.main_script")


OWN_TEST = ("workdir", "params_file", "workflow_profile", "targets")


def _own_test(body: LaunchIn, directory: Path) -> dict[str, Any]:
    """A Snakemake pipeline's own test (T1 issue 1, the scenarios of 2026-12-08): `workdir` and
    `workflow_profile`, directories of the pipeline, and `params_file`, a config file of it,
    each reached through no link; `targets`, paths by the same rule (outputs: not read). Returns
    the params file's values, under the form's when the parameters are checked (api §5.12)."""
    workflow = body.workflow
    if workflow.nxf_syntax_parser is not None and workflow.engine != "nextflow":
        raise Invalid("workflow.nxf_syntax_parser", "only a Nextflow pipeline takes it")
    for field in OWN_TEST:
        if getattr(workflow, field) is not None and workflow.engine != "snakemake":
            raise Invalid(f"workflow.{field}", "only a Snakemake pipeline takes it")
    for field in ("workdir", "workflow_profile"):
        value = getattr(workflow, field)
        if value is not None:
            check_in_pipeline(directory, value, f"workflow.{field}", "directory")
    if workflow.workflow_profile is not None and body.profiles:
        raise Invalid("workflow.workflow_profile", "a Snakemake launch takes one profile")
    for i, value in enumerate(workflow.targets or []):
        try:
            locations.check_pipeline_path(value)
        except ValueError as exc:
            raise Invalid(f"workflow.targets.{i}", str(exc)) from None
    if workflow.targets and body.target is not None:
        raise Invalid("workflow.targets", "a run targets a rule or files, not both")
    if workflow.params_file is None:
        return {}
    field = "workflow.params_file"
    try:
        locations.check_params_file(workflow.params_file)
    except ValueError as exc:
        raise Invalid(field, str(exc)) from None
    check_in_pipeline(directory, workflow.params_file, field, "file")
    try:
        return read_params(directory, workflow.params_file)
    except ValueError as exc:
        raise Invalid(field, str(exc)) from None


def _launch_module(
    body: LaunchIn, given: TargetIn, request: Request, response: Response
) -> dict[str, Any]:
    """A run of one Nextflow module (api §5.10): no pipeline to resolve, no schema; the module's
    inputs are its parameters, and a registry module always runs at a pinned version."""
    if body.workflow.engine != "nextflow":
        raise Invalid("target.kind", "a Snakemake run targets a rule, not a module")
    if body.workflow.revision is not None:
        raise Invalid("workflow.revision", "a module has a version, not a revision")
    if body.config_file is not None:  # its roots are a pipeline's (api §5.7, §5.10)
        raise Invalid("config_file", "a module run takes no extra config file")
    for field in ("main_script", "nxf_syntax_parser", *OWN_TEST):  # #351, T1: a pipeline's own
        if getattr(body.workflow, field) is not None:
            raise Invalid(f"workflow.{field}", f"a module run takes no {field}")
    state = request.app.state
    module = launch_module(
        state.settings, state.target_engine, state.files, body.workflow.location, given, body.params
    )
    body.params = module_params(module, body.params)  # what the engine's params file takes
    t = module.target
    found = Found([], "nextflow", t.name, t.version, [], None, "none")
    chosen = _choose(request, body)
    if body.engine_version is not None:
        check_engine_version(request, chosen, "nextflow", body.engine_version)
    environment = snapshot(chosen.env)
    resources = _resources(body, chosen)
    check_set_resources(body.set_resources, "nextflow", [], chosen.env)
    check_process_overrides(body.process_overrides, "nextflow", chosen.env)
    # No catalog entry: a module has no run settings, but the compute's engine settings and the
    # launch's own text still apply (api §5.14).
    layers = spectio_layers(
        request, "nextflow", chosen, None, body.run_settings, body.config_text, resources
    )
    if any(layer["id"] != "0-spectio" for layer in layers):
        environment["config_layers"] = layers
    enforce_rules(
        request, "nextflow", chosen.profile.compute, None, [], layers
    )  # no pipeline config of its own
    extras = (resources, None, None)
    workflow = Workflow(location=module.location, revision=None, engine="nextflow")
    source = module_source(t)
    return _create(
        body, request, response, workflow, module.location, source, found, environment, t, extras
    )


def overrides_of(body: LaunchIn) -> dict[str, dict[str, Any] | None]:
    """`set_resources` (Snakemake only, checked by `check_set_resources`) and `process_overrides`
    (Nextflow only, checked by `check_process_overrides`) as sent, for the run's manifest and
    the launch command; None when absent or `{}`."""

    def sent(found: Any) -> dict[str, Any] | None:
        return {k: v.model_dump(exclude_none=True) for k, v in found.items()} if found else None

    return {
        "set_resources": sent(body.set_resources),
        "process_overrides": sent(body.process_overrides),
    }


def payload_location(
    remote: bool, resolved: Resolved, commit: str | None
) -> tuple[str, dict[str, str]]:
    """Where the runner finds the pipeline: the checkout or the directory, on a file system it
    shares with the server. In central mode (`remote`) a Git pipeline is its URL and the
    resolved commit, which the runner fetches itself (api §5.2)."""
    if not remote:
        return str(resolved.directory), {}
    if resolved.source != "git":  # a folder of the runner's: `directory` may be a copy
        return resolved.location, {}
    if commit is None:
        raise NotFetched("location", "not fetched: the commit of the checkout cannot be read")
    return resolved.location, {"commit": commit}


def launch_payload(
    body: LaunchIn,
    workflow: Workflow,
    location: str,
    environment: dict[str, Any],
    resources: dict[str, Any] | None,
    config_bytes: dict[str, Any] | None,
    target: RunTarget | None,
    sheets: dict[str, dict[str, str]] | None = None,
) -> dict[str, Any]:
    """The `launch` command's payload (api §5.2, §5.6, §5.7, §5.10, §5.14; next-wave T4): what
    the runner launches, the parameters as their files, the run's snapshot, and the launch's own
    parts. `POST /runs` writes it in the preparation's transaction with the workflow version."""
    payload: dict[str, Any] = {
        "location": location,
        "profiles": body.profiles,
        "params": body.params,
        "environment": environment,
        **extras_payload(resources, config_bytes),
    }
    payload |= {k: v for k, v in overrides_of(body).items() if v}  # api §5.7
    for field in ("main_script", "nxf_syntax_parser", *OWN_TEST):  # #351, T1, the scenarios
        value = getattr(workflow, field)
        if value is not None:
            payload[field] = value
    if sheets:  # next-wave T4
        payload["samplesheets"] = sheets
    if body.engine_packages:
        payload["engine_packages"] = body.engine_packages
    if body.engine_version is not None:  # next-wave T4
        payload["engine_version"] = body.engine_version
    if target is not None:
        payload["target"] = target.model_dump(exclude_none=True)
    return payload


def _create(
    body: LaunchIn,
    request: Request,
    response: Response,
    workflow: Workflow,
    location: str,
    source: str,
    found: Found,
    environment: dict[str, Any],
    target: RunTarget | None,
    extras: tuple[dict[str, Any] | None, dict[str, Any] | None, dict[str, Any] | None],
    sheets: dict[str, dict[str, str]] | None = None,  # `_sheets`
) -> dict[str, Any]:
    resources, config_file, config_bytes = extras
    runs_root = request.app.state.settings.runs_root
    run_id = new_id("run")
    short = found.name.rsplit("/", 1)[-1] if source.startswith("module-") else found.name
    name = body.name or f"{short}-{run_id[-6:]}"
    now = datetime.now(UTC)
    paths = run_paths(runs_root, run_id)
    manifest = RunManifest(
        run_id=run_id,
        name=name,
        workflow=workflow,
        params=body.params,
        profiles=body.profiles,
        created_at=now,
        environment=environment,
        target=target,
        default_resources=resources,
        config_file=config_file,
        **overrides_of(body),
        external_refs=body.external_refs,
    )
    write_run_manifest(paths.run_dir, manifest)
    payload = launch_payload(
        body, workflow, location, environment, resources, config_bytes, target, sheets
    )
    writer: Writer = request.app.state.writer
    try:
        writer.submit(
            lambda conn: _insert(
                conn, manifest, source, found, payload, now, runs_root, request.state.principal.id
            )
        ).result()
    except BaseException:
        shutil.rmtree(paths.run_dir, ignore_errors=True)  # no run directory without its row
        raise
    response.headers["Location"] = f"/api/v1/runs/{run_id}"
    answer: dict[str, Any] = {
        "id": run_id,
        "name": name,
        "state": "queued",
        "origin": "ui",
        "created_at": now.isoformat(),
        "workflow": {
            "location": workflow.location,
            "revision": workflow.revision,
            "engine": workflow.engine,
            "name": found.name,
            "version": found.version,
            "main_script": workflow.main_script,  # #351
            "workdir": workflow.workdir,  # T1 issue 1
            "params_file": workflow.params_file,
            "workflow_profile": workflow.workflow_profile,  # the scenarios (2026-12-08)
            "targets": workflow.targets,
        },
        "profiles": body.profiles,
        "params": body.params,
        "target": None if target is None else target.model_dump(),
    }
    return answer


def _check_mounts(request: Request, body: LaunchIn, env: Snapshot, pipeline: Path) -> None:
    """The paths of `params` the containers would not see (built 2026-11-25, api §5.2), for a
    Snakemake launch with Apptainer deployed by Spectio and no profile (the profile owns its
    software). Read configuration only: no container, no stat, and a path a Snakefile builds
    while it runs is not seen. Refused until the launch binds the paths or the user confirms
    with `allow_unmounted`. The pipeline's directory counts as visible: Snakemake binds it
    (its `apptainer exec` lines, seen on a cluster 2026-11-25), passed as a root of its own —
    never as a bind, which is parsed (CR-05)."""
    if (
        body.workflow.engine != "snakemake"
        or body.profiles
        or "apptainer" not in env.software
        or body.allow_unmounted
    ):
        return
    invisible = unmounted_paths(
        body.params,
        env.apptainer_args,
        home=Path.home(),
        launch_dir=request.app.state.settings.runs_root,
        site_binds=site_bind_paths(),
        env_binds=env_binds(),
        extra_roots=[str(pipeline)],
    )
    if not invisible:
        return
    safe = echoed_paths(invisible)  # only a plain path is echoed or suggested (SEC-mounts-01)
    shown = safe[:5]
    named = ", ".join(shown) or f"{len(invisible)} path{'s' if len(invisible) > 1 else ''}"
    more = len(invisible) - len(shown) if shown else 0
    if more > 0:
        named = f"{named}, and {more} more"
    binds = ",".join(suggested_binds(safe))
    how = (
        f" Add -B {binds} to the Apptainer options of compute {env.compute or env.name},"
        " or confirm to launch anyway."
        if binds
        else " Confirm to launch anyway."
    )
    raise Invalid("allow_unmounted", f"May not be visible in the containers: {named}.{how}")


def _resources(body: LaunchIn, chosen: Chosen) -> dict[str, Any] | None:
    """`default_resources` as sent, checked against the engine, the profile and the
    environment's caps (api §5.7); None when absent or `{}`, which changes nothing. The
    profile's CPUs on SLURM, which the snapshot has no place for, are the default of a Nextflow
    run that sends none (api §5.13)."""
    found = body.default_resources
    cpus = chosen.profile.resources.cpus
    if cpus is not None and chosen.env.executor == "slurm" and body.workflow.engine == "nextflow":
        if found is None or found.cpus is None:
            found = (found or DefaultResources()).model_copy(update={"cpus": cpus})
    if found is None or found == DefaultResources():
        return None
    check_resources(found, body.workflow.engine, body.profiles, chosen.env)
    return found.model_dump(mode="json")


def extras_payload(
    resources: dict[str, Any] | None, config_bytes: dict[str, Any] | None
) -> dict[str, Any]:
    """The launch command's `default_resources` and `config_file` (api §5.7), when set."""
    found = {"default_resources": resources, "config_file": config_bytes}
    return {k: v for k, v in found.items() if v is not None}


def _values_of(sent: dict[str, Any] | None) -> tuple[dict[str, Any], bool]:
    """The extra config file's mapping, and whether it was read."""
    if sent is None:
        return {}, True
    try:
        values = load_yaml(sent["text"])  # JSON is YAML
    except (ValueError, TypeError, RecursionError, yaml.YAMLError):
        return {}, False
    return (values, True) if isinstance(values, dict) else ({}, False)


def _config_file(
    request: Request, body: LaunchIn, resolved: Resolved
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """The extra config file, checked and read (`extras.checked_config_file`, api §5.7): what
    the run keeps of it, and the launch command's `{kept_as, sha256, size, text}`."""
    if body.config_file is None:
        return None, None
    kept = checked_config_file(request, body.config_file, resolved.directory, body.workflow.engine)
    text = kept.pop("text")
    sent = {k: kept[k] for k in ("kept_as", "sha256", "size")}
    return {"path": body.config_file, **kept}, {**sent, "text": text}


# --- Config layers (api §5.14) ----------------------------------------------------------------


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def _layer(id_: str, file: str, text: str | None = None, path: str | None = None) -> dict[str, Any]:
    """One layer of the run's snapshot, through the model the payload checks again."""
    return ConfigLayer(
        id=id_,  # type: ignore[arg-type]
        file=file,
        text=text,
        path=path,
        sha=None if text is None else _sha(text),
    ).model_dump(mode="json")


def spectio_layers(
    request: Request,
    engine: str,
    chosen: Chosen,
    entry: str | None,
    run_settings: str | None,
    config_text: str | None,
    resources: dict[str, Any] | None,
) -> list[dict[str, Any]]:
    """Spectio's layers of a launch on `chosen`, weakest first (api §5.14), as `POST /runs`
    and `POST /launch:config-preview` both build them: `0-spectio` for Nextflow, then those of
    layers 1 to 3 that exist."""
    engine_layer = _engine_layer(request, chosen.profile.compute, engine)
    run_layer = _run_layer(request, engine, run_settings, chosen, entry)
    this_run = _this_run_layer(config_text, engine)
    layers: list[dict[str, Any]] = []
    if engine == "nextflow":  # Snakemake's generated values stay command-line flags (§5.14)
        layers.append(_layer("0-spectio", "0-spectio.config", _spectio_text(chosen, resources)))
    layers += [found for found in (engine_layer, run_layer, this_run) if found is not None]
    return layers


def rules_of(request: Request, compute: str, engine: str) -> list[configlayers.Rule]:
    """The admin rules of the compute and engine (api §5.14); none while nothing is stored."""
    found = _stored(request, request.app.state.rules, configlayers.engine_key(compute, engine))
    return [] if found is None else list(found.rules)


def enforce_rules(
    request: Request,
    engine: str,
    compute: str | None,
    directory: Path | None,
    profiles: list[str],
    layers: list[dict[str, Any]],
) -> None:
    """Block a launch whose engine-resolved config breaks a rule (api §5.14): `422
    config-rule-violation` with the violations, nothing changed. A config the engine cannot
    resolve is refused too while a rule applies: the rules cannot be checked."""
    if compute is None:  # a run recorded before computes (#408): no rules to read
        return
    rules = [r for r in rules_of(request, compute, engine) if r.mode != "free"]
    if not rules:
        return
    if engine == "nextflow":
        found = configeffective.nextflow(
            request.app.state.target_engine, directory, profiles, layers
        )
    else:
        found = configeffective.snakemake(directory, layers)
    if found.config is None:
        detail = f"The config could not be resolved, so the rules cannot be checked: {found.error}"
        raise Problem(422, "config-rule-violation", "Config rules not met", detail, violations=[])
    violations = configeffective.check(engine, found.config, rules, layers)
    if violations:
        detail = "; ".join(v["message"] for v in violations)
        raise Problem(
            422, "config-rule-violation", "Config rules not met", detail, violations=violations
        )


def _stored(request: Request, store: Store[Any], key: str) -> Any | None:
    """The entry `key` of a layer's file; None while it is not stored (an unusable file is a
    refusal, as the config layers' own routes answer it)."""
    found = store.read(request.app.state.settings, request.app.state.files)
    if found.state == "unreachable":
        raise offline(Stalled(found.detail or f"the {store.noun} file is unreachable"))
    if found.state not in ("missing", "ok"):
        detail = f"The {store.noun} file is {found.state}: {found.detail}"
        title = f"{store.noun.capitalize()} file unusable"
        raise Problem(409, f"{store.noun}-file-unusable", title, detail)
    return next((e for e in found.entries if e.name == key), None)


def _catalog_entry(request: Request, location: str) -> str | None:
    """The catalog entry of a launched location (api §5.6): the first, in the file's order,
    whose location it is; None when the pipeline is not in the catalog."""
    store: Store[Any] = request.app.state.catalog
    found = store.read(request.app.state.settings, request.app.state.files)
    if found.state == "unreachable":
        raise offline(Stalled(found.detail or "the catalog file is unreachable"))
    if found.state not in ("missing", "ok"):
        detail = f"The catalog file is {found.state}: {found.detail}"
        raise Problem(409, "catalog-file-unusable", "Catalog file unusable", detail)
    return next((e.name for e in found.entries if e.location == location), None)


def _engine_layer(request: Request, compute: str, engine: str) -> dict[str, Any] | None:
    """Layer 1 of the compute and engine (api §5.14): the admins' text, or its path,
    recorded as a path alone: the runner reads it at launch, never this server."""
    key = configlayers.engine_key(compute, engine)
    stored = _stored(request, request.app.state.engine_settings, key)
    if stored is None:
        return None
    file = "1-engine.config" if engine == "nextflow" else "profiles/1-engine/config.yaml"
    if stored.mode == "text":
        return _layer("1-engine", file, stored.text) if stored.text else None
    path = stored.path
    if path is None:  # mode path always names one; checked again here
        return None
    # The server never reads it: a path set through the API must not let anyone copy a file of
    # the server's host into a run (central mode). The runner reads it at launch, on the
    # cluster, as the user, and checks its size there (api §5.14).
    return _layer("1-engine", file, path=path)


def _run_layer(
    request: Request, engine: str, wanted: str | None, chosen: Chosen, entry: str | None
) -> dict[str, Any] | None:
    """Layer 2: the run settings variant of the catalog entry on the profile's compute (api
    §5.14). The default variant when the body names none; an unknown name is `422`."""
    if entry is None:
        if wanted is not None:
            raise Invalid(
                "run_settings", "this pipeline is not a catalog entry: it has no run settings"
            )
        return None
    compute = chosen.profile.compute
    found = _stored(request, request.app.state.run_settings, configlayers.run_key(entry, compute))
    if found is None:
        if wanted is not None:
            raise Invalid("run_settings", f"there are no run settings for {entry} on {compute}")
        return None
    variant = (
        next((v for v in found.variants if v.default), None)
        if wanted is None
        else next((v for v in found.variants if v.name == wanted), None)
    )
    if wanted is not None and variant is None:
        names = ", ".join(v.name for v in found.variants)
        raise Invalid("run_settings", f"there is no variant {wanted!r}: {names}")
    if variant is None or not variant.text:
        return None
    file = (
        "2-run-settings.config" if engine == "nextflow" else "profiles/2-run-settings/config.yaml"
    )
    return _layer("2-run-settings", file, variant.text)


def _this_run_layer(text: str | None, engine: str) -> dict[str, Any] | None:
    """Layer 3: the launch's own text (api §5.14), at most 64 KiB (checked by the body)."""
    if not text:
        return None
    file = "3-this-run.config" if engine == "nextflow" else "profiles/3-this-run/config.yaml"
    return _layer("3-this-run", file, text)


def _spectio_text(chosen: Chosen, resources: dict[str, Any] | None) -> str:
    """Layer 0's text: the file Spectio generates for a Nextflow launch (api §5.4, §5.7), the
    same values the runner generates it from."""
    spec = LaunchSpec(
        run_id="",
        launch_n=1,
        engine="nextflow",
        engine_cmd="",
        location=Path(),
        launch_dir=Path(),
        work_dir=Path(),
        default_resources=(
            None if resources is None else DefaultResources.model_validate(resources)
        ),
        **launch_fields(chosen.env),
    )
    return nextflow_config(spec)


def _insert(
    conn: Connection,
    m: RunManifest,
    source: str,
    found: Found,
    payload: dict[str, Any],
    now: datetime,
    runs_root: Path,
    owner: str,
) -> None:
    outdir = schema_defaults(found.schema).get("outdir")
    try:
        launch_id = insert_run(
            conn,
            m,
            source=source,
            runs_root=runs_root,
            now=now,
            state="queued",
            origin="ui",
            workflow_name=found.name,
            workflow_version=found.version,
            workflow_version_source=found.version_source,
            default_outdir=outdir if isinstance(outdir, str) else None,
            owner=owner,  # a run belongs to whoever launched it (P4 §1)
        )
    except EngineConflict as exc:
        raise Invalid(
            "workflow.engine",
            f"this pipeline was launched with {exc.engine} before; "
            "a location keeps one engine in 0.0.1",
        ) from None
    conn.execute(
        insert(runner_commands).values(
            id=new_id("cmd"),
            run_id=m.run_id,
            launch_id=launch_id,
            kind="launch",
            payload=payload,
            state="pending",
            created_at=now,
            created_by=owner,
        )
    )

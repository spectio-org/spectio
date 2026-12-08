"""`POST /api/v1/runs`: the 0.0.1 launch (P1 Task 17, Assumption 2; api §5, §5.2).

The body is checked whole before anything is written: the location and revision (the rules of
`workflows.resolve`), the chosen engine's file, the profiles and the name, and the parameters
against the pipeline's schema (`nextflow_schema.json` or `config.schema.yaml`; types inferred
from `config/config.yaml` only shape the form and are not enforced). Then the run directory and
its manifest are written (`write_run_manifest`, Assumption 21), and the rows in one transaction:
the workflow (one row per location, with one engine: api §7), its version, the run (`queued`,
origin `ui`), its parameters (`run_inputs.kind = params`), launch 1 and its `launch` command,
which the runner leases (P1 Task 9). The runner launches the directory read here, the clone for
a Git location; the run keeps the location as given, the repository's URL for Git.
"""

import hashlib
import re
import shutil
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Request, Response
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
from sqlalchemy import Connection, insert

from spectio import configlayers, locations
from spectio.catalog import EngineVersion
from spectio.environments import (
    PROFILE,
    ConfigLayer,
    DefaultResources,
    Name,
    Snapshot,
    launch_fields,
    snapshot,
)
from spectio.runner.headscript import nextflow_config
from spectio.runner.rundir import (
    MAX_TARGETS,
    RunManifest,
    Workflow,
    run_paths,
    write_run_manifest,
)
from spectio.runner.types import MAX_SHEET_BYTES, LaunchSpec, sheet_file
from spectio_sdk.targets import RunTarget
from spectio_server import configeffective
from spectio_server.api.computes import Chosen, choose
from spectio_server.api.environments import Store, offline
from spectio_server.api.extras import check_resources, checked_config_file
from spectio_server.api.problems import Invalid, Problem
from spectio_server.api.workflows import (
    ENTRY_FILES,
    MAX_DEPTH,
    Found,
    Resolved,
    check_in_pipeline,
    check_main_script,
    depth,
    entry_files,
    inspect_dir,
    main_scripts,
    read_params,
    refuse_control,
    resolve,
    schema_defaults,
)
from spectio_server.defaults import effective_defaults
from spectio_server.files.pool import Stalled
from spectio_server.ids import new_id
from spectio_server.mounts import (
    echoed_paths,
    env_binds,
    site_bind_paths,
    suggested_binds,
    unmounted_paths,
)
from spectio_server.store.runs import EngineConflict, insert_run, module_source
from spectio_server.store.schema import runner_commands
from spectio_server.store.writer import Writer
from spectio_server.targets import TargetIn, launch_module, launch_rule, require_flag

router = APIRouter()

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
    config_file: str | None = None  # an absolute path, api §5.7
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


def _check_params(
    found: Found, params: dict[str, Any], complete: bool = True
) -> list[dict[str, str]]:
    """Validate against the pipeline's own schema (draft 7 or 2020-12, from its `$schema`).
    `params` are the *effective* ones (api §5.12): the sources' defaults under the form's
    values. When the sources are not complete, a `required` error is returned as a warning
    instead of raised: the engine's own check has the last word. No `$ref` is retrieved (no
    file, no URL: api §5, Imports are untrusted input): an empty registry replaces jsonschema's
    default one, which fetches; one that cannot resolve is a 422."""
    if found.schema is None or found.schema_source == "inferred":
        return []
    if not isinstance(found.schema.get("$schema", ""), str):
        raise Invalid("params", "the pipeline's schema cannot be used: $schema is not a URI")
    cls = validators.validator_for(found.schema, default=validators.Draft7Validator)
    try:
        cls.check_schema(found.schema)
        errors = sorted(
            cls(found.schema, registry=Registry()).iter_errors(params), key=lambda e: list(e.path)
        )
    except (SchemaError, Unresolvable, RecursionError) as exc:  # `{"$ref": "#"}` recurses
        reason = exc.message if isinstance(exc, SchemaError) else type(exc).__name__
        raise Invalid("params", f"the pipeline's schema cannot be used: {reason}") from None
    found_errors: list[tuple[dict[str, str], bool]] = []
    for error in errors:
        path = [str(p) for p in error.absolute_path]
        # soft/hard by the validator, not the words of the message (CR-04)
        required = error.validator == "required"
        if required:  # one error per missing name, in the message only
            quoted = _REQUIRED_NAME.match(error.message)
            if quoted is not None:  # the error's own name, not the first missing one (§5.12)
                path.append(quoted.group(1))
        entry = {"field": ".".join(["params", *path]), "message": error.message}
        found_errors.append((entry, required))
    if not found_errors:
        return []
    if complete:
        raise Invalid.many([entry for entry, _ in found_errors])
    # api §5.12: with a source unread, a `required` error is a warning; every other one —
    # a type, an enum, a pattern — stays a refusal. jsonschema's own message names the miss.
    hard = [entry for entry, soft in found_errors if not soft]
    if hard:
        raise Invalid.many(hard)
    return [entry for entry, soft in found_errors if soft]


@router.post("/runs", status_code=201)
def create_run(body: LaunchIn, request: Request, response: Response) -> dict[str, Any]:
    _check(body)
    engine = body.workflow.engine
    if body.target is not None:
        require_flag(request.app.state.settings)
        if body.target.kind == "module":
            if body.samplesheets:
                raise Invalid("samplesheets", "a module run takes no samplesheet")
            return _launch_module(body, body.target, request, response)
        if engine != "snakemake":
            raise Invalid("target.kind", "a Nextflow run targets a module, not a rule")
    sheets = _sheets(body)  # before the params are checked: each names its file
    try:
        resolved = resolve(
            request.app.state.settings.data_dir, body.workflow.location, body.workflow.revision
        )
    except Invalid as exc:
        raise exc.under("workflow") from None
    files = ENTRY_FILES[engine]
    present = entry_files(resolved.directory)
    scripts = main_scripts(resolved.directory)  # read once, inspect_dir reuses them
    if not set(files) & set(present) and not (engine == "nextflow" and scripts):
        names = " or ".join(files)
        raise Invalid("workflow.engine", f"no {names} in this pipeline: is it a {engine} one?")
    main_script = _main_script(body.workflow, resolved.directory, "main.nf" in present, scripts)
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
    # the effective parameters (api §5.12): the sources' defaults under the form's values; the
    # 0.0.1 body carries no params file, whose values the form sends within `params` (§5.6).
    # Only when the schema is usable: `_check_params` has nothing to validate against otherwise,
    # and `nextflow config` would start the JVM for nothing (CR-03).
    if found.schema is None or found.schema_source == "inferred":
        param_warnings = None
    else:
        defaults, complete = effective_defaults(
            resolved.directory,
            request.app.state.target_engine,
            engine,
            body.profiles,
            found.schema,
        )
        merged = {name: given["value"] for name, given in defaults.items()} | own_values
        merged |= body.params
        param_warnings = _check_params(found, merged, complete)
    # the values as resolved now: the run keeps them whatever the file says later (req. 18)
    chosen = _choose(request, body)
    if body.engine_version is not None:
        check_engine_version(request, chosen, engine, body.engine_version)
    environment = snapshot(chosen.env)
    _check_mounts(request, body, chosen.env, resolved.directory)
    resources = _resources(body, chosen)
    config_file, config_bytes = _config_file(request, body, resolved)
    entry = _catalog_entry(request, resolved.location)
    layers = spectio_layers(
        request, engine, chosen, entry, body.run_settings, body.config_text, resources
    )
    # api §5.14: the run's snapshot keeps every layer that exists; a launch with none of layers
    # 1 to 3 reads and writes exactly as before
    if any(layer["id"] != "0-spectio" for layer in layers):
        environment["config_layers"] = layers
    enforce_rules(
        request, engine, chosen.profile.compute, resolved.directory, body.profiles, layers
    )

    target = None if body.target is None else launch_rule(body.target)
    return _create(
        body,
        request,
        response,
        Workflow(
            location=resolved.location,
            revision=resolved.revision,
            engine=engine,
            main_script=main_script,
            workdir=body.workflow.workdir,
            params_file=body.workflow.params_file,
            workflow_profile=body.workflow.workflow_profile,
            targets=body.workflow.targets,
        ),
        str(resolved.directory),
        resolved.source,
        found,
        environment,
        target,
        (resources, config_file, config_bytes),
        param_warnings,
        sheets,
    )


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
    for field in ("main_script", *OWN_TEST):  # #351, T1: a pipeline's own
        if getattr(body.workflow, field) is not None:
            raise Invalid(f"workflow.{field}", f"a module run takes no {field}")
    state = request.app.state
    module = launch_module(
        state.settings, state.target_engine, state.files, body.workflow.location, given, body.params
    )
    t = module.target
    found = Found([], "nextflow", t.name, t.version, [], None, "none")
    chosen = _choose(request, body)
    if body.engine_version is not None:
        check_engine_version(request, chosen, "nextflow", body.engine_version)
    environment = snapshot(chosen.env)
    resources = _resources(body, chosen)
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
    warnings: list[dict[str, str]] | None = None,  # the `201` answer's (api §5.12)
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
    )
    write_run_manifest(paths.run_dir, manifest)
    payload: dict[str, Any] = {
        "location": location,
        "profiles": body.profiles,
        "params": body.params,
        "environment": environment,
        **extras_payload(resources, config_bytes),
    }
    for field in ("main_script", *OWN_TEST):  # #351, T1 issues 1 and 2, the scenarios
        if getattr(workflow, field) is not None:
            payload[field] = getattr(workflow, field)
    if sheets:  # next-wave T4
        payload["samplesheets"] = sheets
    if body.engine_version is not None:  # next-wave T4
        payload["engine_version"] = body.engine_version
    if target is not None:
        payload["target"] = target.model_dump(exclude_none=True)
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
    if warnings:  # a `required` error with the sources not complete (api §5.12)
        answer["warnings"] = warnings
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

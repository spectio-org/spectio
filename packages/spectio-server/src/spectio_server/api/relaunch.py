"""Resume and Copy to a new launch (P1 Task 30; api §5 and §5.1, notes of 2026-10-28; dev-env
§15.3 req. 7, 10 and 16).

`POST /runs/{id}:relaunch` takes `{mode: "resume"}`, with Resume with changes' `params_patch`
and `resources` (next-wave T4; every other field or mode is `422 not-in-this-version`). From a
`failed` or `cancelled` run it creates a child run, `queued`, with its own run directory and
`.spectio/`, whose head runs in the lineage's launch and work directories; the parent keeps
its state. The checks of `spectio_server.resume` come first, outside the writer, then the
store's again in the transaction that inserts the child (`BEGIN IMMEDIATE`, the writer's), so
two parallel requests make one child. The runner checks
the directories once more before the head starts. A refusal is `409 run-state-conflict` with
the `reason` of `actions.resume`. The session (req. 2) and the Origin check of req. 7
(`auth.writes`) run before any route.

`GET /runs/{id}:launch-template` is the `POST /runs` body of the run, for Copy to a new launch,
with `non_default` (the parameters that differ from the pipeline's schema defaults),
`code_loading` (the values that load code or configuration, req. 16) and `samplesheets` (the
sheets the form edited, from the launch command, 2026-12-08).

`GET /runs/{id}/config-file` serves the run's kept extra config file (api §5.7), the copy in its
own `.spectio/`, never a command row.
"""

import hashlib
import os
import re
import shutil
import stat
from contextlib import AbstractContextManager, nullcontext
from datetime import UTC, datetime
from itertools import pairwise
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, JsonValue, ValidationError
from sqlalchemy import Connection, insert, select, update

from spectio.environments import DefaultResources, NotAllowed, Snapshot, resume_snapshot
from spectio.runner.loop import LaunchPayload
from spectio.runner.resume import NotResumable
from spectio.runner.rundir import (
    RunManifest,
    Workflow,
    read_run_manifest,
    run_paths,
    write_run_manifest,
)
from spectio_sdk.targets import RunTarget
from spectio_server import authz, gates
from spectio_server.api import models, remote_pipeline
from spectio_server.api.computes import profiles_view
from spectio_server.api.extras import check_resources, read_kept
from spectio_server.api.problems import Invalid, Problem, not_found
from spectio_server.api.remote_pipeline import TIMEOUT_S
from spectio_server.api.runner_computes import central, online_runner
from spectio_server.api.runs_read import context, read, refs_of, run_detail, run_row
from spectio_server.api.runs_write import (
    check_runner_rules,
    enforce_rules,
    extras_payload,
    payload_location,
)
from spectio_server.api.taskfiles import HEADERS, TEXT_CSP
from spectio_server.api.workflows import (
    MAX_DEPTH,
    Resolved,
    check_in_pipeline,
    check_main_script,
    depth,
    head_commit,
    inspect_dir,
    resolve,
    schema_defaults,
)
from spectio_server.failure import dir_run_id
from spectio_server.files.channel import offline
from spectio_server.files.pool import READ_TIMEOUT_S, Stalled
from spectio_server.ids import new_id
from spectio_server.resume import check_dirs, launch_payload, row_refusal
from spectio_server.store.runs import insert_run, module_source
from spectio_server.store.schema import launches, run_inputs, runner_commands, runs
from spectio_server.store.writer import Writer
from spectio_server.targets import local_module, pooled, registry_module, require_flag

router = APIRouter(dependencies=[Depends(authz.check_run)])  # P4 §4: one check for the family

CONFIG_PARAMS = ("custom_config_base",)  # nf-core's: where institutional configs load from
CONFIG_OPTIONS = {"nextflow": ("-c", "-config"), "snakemake": ("--configfile", "--configfiles")}


class RelaunchIn(BaseModel):
    """The body of `:relaunch` (api §5.1): `mode: resume`, and since next-wave T4 its
    `params_patch` (parameters set, or taken out with null) and `resources` (the child's
    `default_resources`; `{}` or null for none)."""

    model_config = ConfigDict(extra="forbid")

    mode: Literal["resume", "rerun_from", "fresh"]
    from_stage: JsonValue = None
    params_patch: JsonValue = None
    samplesheets: JsonValue = None
    resources: JsonValue = None
    gates: JsonValue = None
    dry_run: JsonValue = None


CHANGES = ("params_patch", "resources")  # what Resume with changes may send (next-wave T4)
PARAM_KEY = re.compile(r"[A-Za-z_][A-Za-z0-9_.-]{0,127}")  # as `LaunchPayload.params`


def _params_patch(given: JsonValue) -> dict[str, Any]:
    """`params_patch`: top-level parameters set (or taken out, with null) over the parent's."""
    if given is None:
        return {}
    if not isinstance(given, dict):
        raise Invalid("params_patch", "an object of parameters and their new values")
    for key in given:
        if not PARAM_KEY.fullmatch(key):
            raise Invalid("params_patch", f"{key[:40]!r} is not a parameter name")
    if depth(given) > MAX_DEPTH:
        raise Invalid("params_patch", f"nested deeper than {MAX_DEPTH} levels")
    return dict(given)


def _resources(
    given: JsonValue, engine: str, profiles: list[str], env: Snapshot
) -> dict[str, Any] | None:
    """The child's `default_resources` (api §5.7), checked as a launch checks them."""
    if not given:
        return None
    try:
        found = DefaultResources.model_validate(given)
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(p) for p in first["loc"])
        raise Invalid(f"resources.{where}" if where else "resources", first["msg"]) from None
    if found == DefaultResources():
        return None
    try:
        check_resources(found, engine, profiles, env)
    except Invalid as exc:  # named as this body names them
        renamed = [
            {**e, "field": e["field"].replace("default_resources", "resources")} for e in exc.errors
        ]
        raise Invalid.many(renamed) from None
    return found.model_dump(mode="json")


def _conflict(reason: str, detail: str) -> Problem:
    return Problem(409, "run-state-conflict", "Run state conflict", detail, reason=reason)


def _not_in_this_version(detail: str) -> Problem:
    return Problem(422, "not-in-this-version", "Not in this version", detail)


REFUSED = {
    "running": "The run, or its head, is still running.",
    "not_failed_or_cancelled": "Only a failed or cancelled run can be resumed.",
    "resume_in_progress": "Another run of this launch directory has not ended yet.",
    "session_id_refused": "The run's Nextflow session ID is not a UUID.",
}


def _params(conn: Connection, run_id: str) -> dict[str, Any]:
    found = conn.execute(
        select(run_inputs.c.content)
        .where(run_inputs.c.run_id == run_id, run_inputs.c.kind == "params")
        .order_by(run_inputs.c.version.desc())
        .limit(1)
    ).scalar()
    return dict(found or {})


def _profiles(runs_root: Path, run_id: str, launched: LaunchPayload | None) -> list[str] | None:
    """The run's profiles: its `launch` command's, else its manifest's (a run rebuilt from its
    run directories has no command, CR-P3T30-04); None when neither can be read."""
    if launched is not None:
        return launched.profiles
    try:
        return read_run_manifest(run_paths(runs_root, run_id).run_dir).profiles
    except (OSError, ValueError):
        return None


OWN_TEST = ("workdir", "params_file", "workflow_profile", "targets", "nxf_syntax_parser")


def _own_test(runs_root: Path, run_id: str, launched: LaunchPayload | None) -> dict[str, Any]:
    """The run's Snakemake `workdir`, `params_file` (T1 issue 1), `workflow_profile` and
    `targets` (the scenarios of 2026-12-08), and a Nextflow run's `nxf_syntax_parser`, those
    that are set: its launch command's, else its manifest's; none when neither can be read."""
    source: Any = launched
    if source is None:
        try:
            source = read_run_manifest(run_paths(runs_root, run_id).run_dir).workflow
        except (OSError, ValueError):
            return {}
    found = {field: getattr(source, field) for field in OWN_TEST}
    return {field: value for field, value in found.items() if value is not None}


def _insert_child(
    conn: Connection,
    parent_id: str,
    m: RunManifest,
    source: str,
    payload: dict[str, Any],
    now: datetime,
    runs_root: Path,
    owner: str,
    commit: str | None,
) -> None:
    parent = run_row(conn, parent_id)
    parent_run = gates.run_of(conn, parent_id)
    reason = row_refusal(conn, parent)  # again, in this BEGIN IMMEDIATE transaction
    if reason is not None:
        raise _conflict(reason, REFUSED.get(reason, reason))
    launch_id = insert_run(
        conn,
        m,
        source=source,
        runs_root=runs_root,
        now=now,
        state="queued",
        origin="ui",
        workflow_name=parent.workflow_name,
        workflow_version=parent.workflow_version,
        workflow_version_source=parent.workflow_version_source,  # the parent's, as its version
        workflow_commit=commit,
        owner=owner,  # the Resume child belongs to whoever relaunches (P4 §1), the check_run
        # dependency having found them the owner of the parent
    )
    # T12: the child keeps its parent's gates, and stops where the parent's last launch did, so a
    # Resume never passes a gate nobody approved
    here = gates.stop_at(parent_run.gate_plan, gates.last_launch(conn, parent_id).until_stage)
    if here is not None:
        conn.execute(
            update(runs).where(runs.c.id == m.run_id).values(gate_plan=parent_run.gate_plan)
        )
        conn.execute(
            update(launches).where(launches.c.id == launch_id).values(until_stage=here["stage_id"])
        )
        payload = {**payload, "skip": here["skip"]}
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


@router.post("/runs/{run_id}:relaunch", status_code=201, response_model=models.RunDetail)
def relaunch(body: RelaunchIn, request: Request, run_id: str, response: Response) -> dict[str, Any]:
    if body.mode != "resume" or body.model_fields_set - {"mode", *CHANGES}:
        raise _not_in_this_version(
            "Spectio relaunches with {mode: resume}, its params_patch and resources only."
        )
    patch = _params_patch(body.params_patch)
    settings = request.app.state.settings
    ctx = context(request)
    with read(request) as conn:
        parent = run_row(conn, run_id)
        reason = row_refusal(conn, parent)
        params = _params(conn, run_id)
        launched = launch_payload(conn, run_id)
    if reason == "cli_observed":
        raise _not_in_this_version("Spectio did not start this run's head: it cannot resume it.")
    if reason is not None:
        raise _conflict(reason, REFUSED[reason])
    try:  # the launch rules again, on the parent's own snapshot (api §5.4, Resume)
        snap = resume_snapshot(parent.environment, settings)
    except NotAllowed as exc:
        raise Invalid("environment", str(exc)) from None
    environment = snap.model_dump(mode="json")
    profiles = _profiles(settings.runs_root, run_id, launched)
    if profiles is None:
        raise _conflict("profiles_unknown", "The run's profiles cannot be read from its manifest.")
    if patch:  # Resume with changes (next-wave T4): `null` takes a value out
        params = {k: v for k, v in (params | patch).items() if v is not None}
    remote = central(request)  # the folders are the runner's, never this server's
    if remote:
        device, inode = _runner_proves(request, parent)
    else:
        try:
            device, inode = check_dirs(ctx, parent)
        except NotResumable as exc:
            raise _conflict(exc.reason, str(exc)) from None
    target = None if parent.target is None else RunTarget.model_validate(parent.target)
    own_test = _own_test(settings.runs_root, run_id, launched)
    if target is not None:
        require_flag(settings)
    if target is not None and target.kind == "module":  # no pipeline to fetch (api §5.10)
        target = _module_again(request, parent.location, target)
        location, source = parent.location, module_source(target)
        default_name = target.name.rsplit("/", 1)[-1]
        directory = None
        commit = None
    else:
        runner_path = remote and parent.location.startswith("/")
        source_of: AbstractContextManager[tuple[Resolved, str | None]]
        if runner_path:  # the runner's copy of the folder, as Launch reads it
            wanted = {name: own_test.get(name) for name in ("params_file", "workdir")}
            wanted["workflow_profile"] = own_test.get("workflow_profile")
            wanted["main_script"] = parent.main_script
            source_of = remote_pipeline.fetched(
                request.app, request.state.principal.id, parent.location, wanted
            )
        else:
            try:
                resolved = resolve(settings.data_dir, parent.location, parent.revision)
            except Invalid as exc:
                raise exc.under("workflow") from None
            source_of = nullcontext((resolved, None))
        with source_of as (resolved, runner_commit):
            _check_again(parent, own_test, resolved.directory)
            # what the child runs, read now: not the parent's, the files may have changed
            commit = (
                runner_commit
                if runner_path
                else head_commit(resolved.directory, clean=resolved.source == "local")
            )
        source = resolved.source
        location = resolved.location if runner_path else str(resolved.directory)
        default_name = resolved.default_name
        directory = resolved.directory

    # api §5.14: the rules as they are now, on the layers the parent ran with
    if remote and parent.location.startswith("/"):
        check_runner_rules(request, parent.engine, environment.get("compute"), "workflow.location")
    else:
        enforce_rules(
            request,
            parent.engine,
            environment.get("compute"),
            directory,
            profiles,
            environment.get("config_layers") or [],
        )
    resources, config, config_bytes = _parent_extras(request, parent)
    if "resources" in body.model_fields_set:  # Resume with changes: `{}` or null, none
        resources = _resources(body.resources, parent.engine, profiles, snap)

    with read(request) as conn:
        # the same inputs, so the same records; the parent's own record and results stay its own
        linked = [r for r in refs_of(conn, run_id) if r.role not in ("record", "result")]
    child_id = new_id("run")
    now = datetime.now(UTC)
    manifest = RunManifest(
        run_id=child_id,
        name=f"{parent.workflow_name or default_name}-{child_id[-6:]}",
        workflow=Workflow(
            location=parent.location,
            revision=parent.revision,
            engine=parent.engine,
            main_script=parent.main_script,  # Resume keeps the entry script (#351)
            **own_test,  # and the pipeline's own test (T1 issue 1, the scenarios)
        ),
        params=params,
        profiles=profiles,
        created_at=now,
        parent_run_id=run_id,
        commit=commit,  # what is checked out now, not the parent's (api §5.17)
        environment=environment,
        target=None if target is None else target.model_copy(update={"checksum_changed": None}),
        default_resources=resources,
        config_file=config,
        set_resources=parent.set_resources,  # Resume sends them again (api §5.7)
        process_overrides=parent.process_overrides,
        external_refs=linked,
    )
    pinned: dict[str, str] = {}
    if directory is not None:  # a module has no checkout (api §5.10)
        try:
            payload_at, pinned = payload_location(remote, resolved, commit)
        except Invalid as exc:
            raise exc.under("workflow") from None
    else:
        payload_at = location
    payload = {
        "location": payload_at,
        **pinned,
        "profiles": profiles,
        "params": params,
        "resume_of": {
            "run_id": dir_run_id(parent),
            "parent_run_id": run_id,
            "engine_session_id": parent.engine_session_id,
            "device": device,
            "inode": inode,
        },
        "environment": environment,
        **extras_payload(resources, config_bytes),
        **{k: v for k in ("set_resources", "process_overrides") if (v := getattr(parent, k))},
    }
    if parent.main_script is not None:
        payload["main_script"] = parent.main_script
    if launched is not None and launched.engine_version is not None:  # the pin stays (T4)
        payload["engine_version"] = launched.engine_version
    if launched is not None and launched.engine_packages:
        payload["engine_packages"] = launched.engine_packages
    payload |= own_test
    if manifest.target is not None:  # Resume keeps the target (api §5.10 Relaunch)
        payload["target"] = manifest.target.model_dump(exclude_none=True)
    paths = run_paths(settings.runs_root, child_id)
    write_run_manifest(paths.run_dir, manifest)
    writer: Writer = request.app.state.writer
    try:
        writer.submit(
            lambda conn: _insert_child(
                conn,
                run_id,
                manifest,
                source,
                payload,
                now,
                settings.runs_root,
                request.state.principal.id,
                commit,
            )
        ).result()
    except BaseException:
        shutil.rmtree(paths.run_dir, ignore_errors=True)  # no run directory without its row
        raise
    response.headers["Location"] = f"/api/v1/runs/{child_id}"
    with read(request) as conn:
        return run_detail(conn, child_id, ctx)


PROOF_REFUSED = {  # `prove`'s reasons, in words: the runner sends the reason only
    "running": "The run's head may still be running on the cluster.",
    "head_unverified": "The run's head cannot be checked from your runner.",
    "launch_dir_refused": "Your runner refuses the run's launch directory.",
}


def _runner_proves(request: Request, parent: Any) -> tuple[int, int]:
    """`prove` on the caller's runner: the launch directory's device and inode, which the lease
    of the child compares again. Refused as on this disk (api §5.4, Resume)."""
    runner_id = online_runner(request.app.state, request.state.principal.id)
    if runner_id is None:
        raise offline("Your runner is not connected.")
    args = {"run_id": dir_run_id(parent), "parent_run_id": parent.id}
    answer = request.app.state.channel.call(runner_id, "", "prove", args, TIMEOUT_S)
    if answer.get("ok"):
        found = answer.get("result") or {}
        device, inode = found.get("device"), found.get("inode")
        if type(device) is int and type(inode) is int:
            return device, inode
    reason = str(answer.get("error"))
    if reason in PROOF_REFUSED:
        raise _conflict(reason, PROOF_REFUSED[reason])
    detail = "Your runner could not check the run's folders: update it, then connect it again."
    raise Problem(502, "runner-error", "Runner error", detail)


def _check_again(parent: Any, own_test: dict[str, Any], directory: Path) -> None:
    """The entry script and the pipeline's own test, checked again as Launch does."""
    if parent.main_script is not None:  # SEC-ENTRY-02
        if parent.engine == "snakemake":  # a Snakefile's path (T1 issue 2)
            check_in_pipeline(directory, parent.main_script, "workflow.main_script", "file")
        else:
            check_main_script(directory, parent.main_script, "workflow.main_script")
    kinds = {"workdir": "directory", "params_file": "file", "workflow_profile": "directory"}
    for field, kind in kinds.items():
        if field in own_test:  # T1 issue 1, the scenarios
            check_in_pipeline(directory, own_test[field], f"workflow.{field}", kind)


def _module_again(request: Request, location: str, target: RunTarget) -> RunTarget:
    """A module target under the launch's rules again (api §5.10, CR-161S-03): a registry one
    still allowed, its checksum left for the child's head to report (and compare); a local one
    read again, so the child keeps the hash and version of what it runs."""
    if target.source == "registry":
        registry_module(request.app.state.settings, target.name, target.version)
        if target.name != location:
            raise Invalid("workflow.location", "differs from the run's module")
        return target.model_copy(update={"hash": None, "checksum_changed": None})
    remote_pipeline.refuse(request, location, "workflow.location")
    found = local_module(request.app.state.files, location).target
    return target.model_copy(update={"hash": found.hash, "version": found.version})


CHANGED = "The kept config file of the parent changed: use Copy to a new launch"


def _kept(request: Request, run_id: str, kept_as: str) -> bytes | None:
    """`read_kept` in the file pool; `503` when the file system does not answer."""
    runs_root = request.app.state.settings.runs_root
    try:
        return request.app.state.files.run(  # type: ignore[no-any-return]
            lambda: read_kept(runs_root, run_id, kept_as), READ_TIMEOUT_S
        )
    except (Stalled, OSError) as exc:
        raise Problem(503, "runner-offline", "File system not answering", str(exc)) from None


def _parent_extras(
    request: Request, parent: Any
) -> tuple[dict[str, Any] | None, dict[str, Any] | None, dict[str, Any] | None]:
    """The parent's `default_resources` and `config_file` for the child's manifest, and the
    launch command's bytes, copied from the parent's run directory and checked against its
    recorded SHA-256 (api §5.7, Resume). A field that is not readable, or a changed copy, is
    `422`: Copy to a new launch reads the user's file again."""
    for field in ("default_resources", "config_file"):
        found = getattr(parent, field)
        if found is not None and found.get("state") != "recorded":
            raise Invalid(field, f"The parent's {field} cannot be read: use Copy to a new launch")
    resources, config = _recorded(parent.default_resources), _recorded(parent.config_file)
    if config is None:
        return resources, None, None
    data = _kept(request, parent.id, config["kept_as"])
    if data is None or hashlib.sha256(data).hexdigest() != config["sha256"]:
        raise Invalid("config_file", CHANGED)
    sent = {"kept_as": config["kept_as"], "sha256": config["sha256"], "size": len(data)}
    return resources, config, {**sent, "text": data.decode()}


@router.get("/runs/{run_id}/config-file", response_class=Response)
def config_file(request: Request, run_id: str) -> Response:
    """The run's kept extra config file as text (api §5.7), with the text routes' headers and an
    `ETag` that is the SHA-256 of the bytes served; `404` when the run has none kept."""
    with read(request) as conn:
        row = run_row(conn, run_id)
    config = _recorded(row.config_file)
    data = None if config is None else _kept(request, row.id, config["kept_as"])
    if data is None:
        raise not_found(f"no kept config file for run {row.id}")
    headers = {
        **HEADERS,
        "Content-Security-Policy": TEXT_CSP,
        "ETag": f'"{hashlib.sha256(data).hexdigest()}"',
    }
    return Response(data, media_type="text/plain; charset=utf-8", headers=headers)


# --- Copy to a new launch -----------------------------------------------------------------


MAX_LINK_HOPS = 40  # Linux's MAXSYMLINKS


def writable_by_others(path: str) -> bool:
    """Whether someone else may change what the path loads (SEC-P3T30-01, SEC-P3T30-02): the
    path is resolved one component at a time, without following anything first. Flagged: a
    directory on the way, or the target, owned by a user other than this one and root, or
    writable by group or others; a symlink owned by another user, as one can repoint it. A
    sticky directory (`/tmp`) is excepted only above the nearest existing part: a missing file
    in it, or the directory itself as a workflow, can still be planted. A link's own mode says
    nothing; its target is resolved the same way, up to 40 links."""
    me = os.geteuid()

    def others(st: os.stat_result, sticky_ok: bool) -> bool:
        sticky = sticky_ok and stat.S_ISDIR(st.st_mode) and st.st_mode & stat.S_ISVTX
        return st.st_uid not in (me, 0) or bool(
            st.st_mode & (stat.S_IWGRP | stat.S_IWOTH) and not sticky
        )

    current, hops = "/", 0
    todo = os.path.join(os.getcwd(), path).split("/")[::-1]  # not normalised: `link/..`
    try:
        while todo:
            name = todo.pop()
            if name in ("", "."):
                continue
            if name == "..":  # `current` holds no link: its parent is the real one
                current = os.path.dirname(current)
                continue
            holder = os.lstat(current)
            child = os.path.join(current, name)
            try:
                st = os.lstat(child)
            except OSError:  # missing: `current` is the nearest existing part
                return others(holder, sticky_ok=False)
            if others(holder, sticky_ok=True):
                return True
            if stat.S_ISLNK(st.st_mode):
                hops += 1
                if hops > MAX_LINK_HOPS or st.st_uid not in (me, 0):
                    return True
                target = os.readlink(child)
                todo += target.split("/")[::-1]
                if target.startswith("/"):
                    current = "/"
                continue
            current = child
        return others(os.lstat(current), sticky_ok=False)
    except OSError:  # changed while it was walked: flagged
        return True


def code_loading(
    location: str,
    local: bool,
    params: dict[str, Any],
    engine: str,
    extra: list[str],
    stat: bool = True,
) -> list[dict[str, Any]]:
    """`stat` false (central mode): the paths are the runner's, never looked up on this disk."""
    values = [("workflow.location", location)] if local else []
    values += [(f"params.{k}", params[k]) for k in CONFIG_PARAMS if isinstance(params.get(k), str)]
    options = CONFIG_OPTIONS.get(engine, ())
    values += [(f"engine.{a}", b) for a, b in pairwise(extra) if a in options]
    return [
        {
            "field": field,
            "value": value,
            "writable_by_others": stat and value.startswith("/") and writable_by_others(value),
        }
        for field, value in values
    ]


@router.get("/runs/{run_id}:launch-template", response_model=models.LaunchTemplate)
def launch_template(request: Request, run_id: str) -> dict[str, Any]:
    settings = request.app.state.settings
    with read(request) as conn:
        row = run_row(conn, run_id)
        params = _params(conn, run_id)
        payload = launch_payload(conn, run_id)
    target = None if row.target is None else RunTarget.model_validate(row.target)
    name, notice = _template_environment(request, row.environment)
    # a Copy keeps a module's version (§5.10)
    module = target if target is not None and target.kind == "module" else None
    own_test = _own_test(settings.runs_root, run_id, payload)
    stat = not central(request)
    template: dict[str, Any] = {
        # a module's version is the target's, not a revision
        "workflow": {
            "location": row.location,
            "revision": None if module else row.revision,
            "engine": row.engine,
            "main_script": row.main_script,  # #351
            **dict.fromkeys(OWN_TEST),  # T1 issue 1, the scenarios (2026-12-08)
            **own_test,
        },
        "profiles": _profiles(settings.runs_root, run_id, payload) or [],
        "params": params,
        "environment": name,
        "execution_profile": name,
        "environment_notice": notice,
        "target": None if target is None else _target_in(target),
        "default_resources": _recorded(row.default_resources),
        "set_resources": row.set_resources,  # Copy sends them again (api §5.7)
        "process_overrides": row.process_overrides,
        "config_file": None,  # a module run has none (api §5.10)
        # the edited sheets, as the launch command carries them: Copy keeps them (2026-12-08)
        "samplesheets": {k: v.text for k, v in (payload.samplesheets if payload else {}).items()},
    }
    if module is not None:  # a local module's directory loads code as a pipeline's does
        local = module.source == "local"  # (SEC-161S-02)
        extra = settings.engines.extra_args.get("nextflow", [])
        files = request.app.state.files
        loading = pooled(
            files, lambda: code_loading(row.location, local, params, "nextflow", extra, stat)
        )
        return {**template, "non_default": list(params), "code_loading": loading}
    runner_path = not stat and row.location.startswith("/")
    schema: dict[str, Any] | None = None
    try:
        source_of: AbstractContextManager[tuple[Resolved, str | None]]
        if runner_path:  # the caller's own runner reads it (api §5.2), never this server
            source_of = remote_pipeline.fetched(
                request.app,
                request.state.principal.id,
                row.location,
                {"main_script": row.main_script},
            )
        else:
            source_of = nullcontext((resolve(settings.data_dir, row.location, row.revision), None))
        with source_of as (resolved, _):
            found = inspect_dir(
                resolved.directory,
                resolved.default_name,
                git_name=resolved.git_name,
                revision=resolved.revision,
            )
            schema = found.schema if found.schema_source != "inferred" else None
    except Invalid as exc:
        if not runner_path:
            raise exc.under("workflow") from None
    except Problem:  # the runner is away: every value of the run then counts as set
        if not runner_path:
            raise
    defaults = schema_defaults(schema)
    extra = settings.engines.extra_args.get(row.engine, [])
    local = row.location.startswith("/")
    config = _recorded(row.config_file)
    path = None if config is None else config["path"]

    def loads() -> list[dict[str, Any]]:
        found = code_loading(row.location, local, params, row.engine, extra, stat)
        if path is not None:  # api §5.7, code_loading
            found.append(
                {
                    "field": "config_file",
                    "value": path,
                    "writable_by_others": stat and writable_by_others(path),
                }
            )
        return found

    loading = pooled(request.app.state.files, loads)
    return {
        **template,
        "non_default": [k for k in params if k not in defaults or params[k] != defaults[k]],
        "code_loading": loading,
        "config_file": path,
    }


def _recorded(column: dict[str, Any] | None) -> dict[str, Any] | None:
    """A `recorded` column of api §5.7 without its `state`; None otherwise."""
    if column is None or column.get("state") != "recorded":
        return None
    return {k: v for k, v in column.items() if k != "state"}


def _target_in(target: RunTarget) -> dict[str, Any] | None:
    """The `target` of a `POST /runs` body: what the launch takes, not what it derives. A file
    target has no launch form: the Copy is of the whole pipeline (CR-161S-07); a rule reached
    with `--until` or `--allowed-rules` is copied as a rule target, which the form shows."""
    if target.kind == "module":
        pinned = {"version": target.version} if target.source == "registry" else {}
        return {"kind": "module", **pinned}
    if target.kind == "file":
        return None
    return {"kind": "rule", "name": target.name}


def _template_environment(
    request: Request, column: dict[str, Any] | None
) -> tuple[str, str | None]:
    """The run's execution profile by name (its `environment`'s name, which a migration keeps),
    or the default with a notice when that name is gone or the file cannot be used now (api
    §5.4, A run keeps what it ran with; §5.13)."""
    name = None if column is None or column.get("state") != "recorded" else column.get("name")
    try:
        found, entries, default = profiles_view(request)
    except Problem as exc:  # central mode: no runner to ask, and the launch will say so
        return name or "local", f"The execution profiles cannot be read now: {exc.detail}"
    if name is None or any(p.name == name for p, _ in entries):
        return name or default, None
    if found.state not in ("ok", "missing"):  # only the built-ins are listed (CR-P3FU86BCD-03)
        why = f"cannot be read: the execution profiles file is {found.state}"
        return default, f"The execution profile {name} of this run {why}; {default} is chosen."
    return (
        default,
        f"The execution profile {name} of this run no longer exists: {default} is chosen.",
    )

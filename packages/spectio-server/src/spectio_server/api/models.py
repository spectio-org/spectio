"""The response models of the read routes (P1 Tasks 18 and 20; api §5, §7; follow-up FU-P3-21).

They type the OpenAPI document that `web/src/api.ts` is written from. The routes still build plain
dictionaries; FastAPI checks each one against its model. The state enums repeat those of
`store.schema`, and `test_openapi.py` checks that they agree.
"""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, model_validator

from spectio.refs import Role
from spectio_sdk.targets import RunTarget

RunState = Literal[
    "preparing",
    "queued",
    "running",
    "pausing",
    "paused",
    "awaiting_review",
    "cancelling",
    "succeeded",
    "failed",
    "cancelled",
]
TaskState = Literal[
    "pending",
    "submitted",
    "running",
    "succeeded",
    "failed",
    "cached",
    "stored",
    "aborted",
    "not_scheduled",
]
StageState = Literal["not_started", "running", "awaiting_review", "completed", "failed", "skipped"]
GateState = Literal["open", "decided", "expired", "superseded"]
GateVerdict = Literal["approved", "rejected"]
CheckVerdict = Literal["pass", "fail", "provisional", "too_large", "error"]
Severity = Literal["block", "warn", "info"]
RunOrigin = Literal["ui", "api", "wes", "cli-observed", "cli-adopted"]


class WorkflowRef(BaseModel):
    engine: str | None
    engine_version: str | None
    location: str
    name: str | None
    version: str | None
    revision: str | None  # the Git revision launched; null for a local path
    commit: str | None  # the commit checked out; null when unknown (api §5.17)
    main_script: str | None  # a Nextflow entry script other than `main.nf` (#351)


class Head(BaseModel):
    """The last launch's head; `session` is null for a run started from a terminal, whose head
    is `checked` only when its pointer's boot ID is the server's (architecture §13.8)."""

    session: str | None
    node: str
    alive: bool
    exit_code: int | None
    checked: bool


class TaskSummary(BaseModel):
    done: int
    total: int
    failed: int
    cached: int
    lower_bound: bool  # a checkpoint is open: the total may grow (P1 Task 34)


class RunSummary(BaseModel):
    tasks: TaskSummary
    last_failure: dict[str, JsonValue] | None
    stage_mode: Literal["declared", "detected", "quarters"]  # api §7 (P1 Task 27)
    open_checkpoints: list[str]  # Snakemake checkpoint rules with a job left (P1 Task 34)
    dag_updates: int  # the count of `snakemake.dag_updated`


class EnvironmentSlurm(BaseModel):
    partition: str | None
    account: str | None
    time_min: int | None
    mem_mib: int | None
    constraint: str | None = None  # #401; null in a run recorded before it
    gres: str | None = None


class EnvironmentLocal(BaseModel):
    cpus: int | None
    mem_mib: int | None


class RunConfigLayer(BaseModel):
    """One config layer of a run (api §5.14), as the run's snapshot kept it: its id, the file
    the runner writes in `.spectio/`, its text and hash, and the cluster path of a layer of
    mode `path`."""

    id: Literal["0-spectio", "1-engine", "2-run-settings", "3-this-run"]
    file: str
    text: str | None
    path: str | None
    sha: str | None


class RunEnvironment(BaseModel):
    """The run's own environment, as resolved at launch (FU-P3-86a, api §5.4); its fields are
    null unless `state` is `recorded`."""

    name: str | None
    label: str | None
    executor: Literal["local", "slurm"] | None
    slurm: EnvironmentSlurm | None
    local: EnvironmentLocal | None
    software: list[Literal["conda", "apptainer"]] | None  # null unless `recorded` (inbox #161)
    apptainer_args: str | None
    compute: str | None  # #408: the compute and profile it was built from; null before
    execution_profile: str | None
    # api §5.14: a run without layers answers exactly the environment it did before, so the key
    # is left out when null (a wrap serializer would erase the schema in the OpenAPI snapshot)
    config_layers: list[RunConfigLayer] | None = Field(default=None, exclude_if=lambda v: v is None)
    state: Literal["recorded", "not_recorded", "not_readable"]

    @model_validator(mode="before")
    @classmethod
    def _recorded_before_software(cls, data: Any) -> Any:
        """A run recorded before inbox #161 has neither software key in its column, one before
        #408 neither name: null, as a field the snapshot did not record (CR-01). The schema keeps
        them required: always present."""
        if isinstance(data, dict):
            nulls = dict.fromkeys(("software", "apptainer_args", "compute", "execution_profile"))
            return {**nulls, **data}
        return data


class RunDefaultResources(BaseModel):
    """A launch's `default_resources` (FU-P3-110a, api §5.7); its fields are null unless `state`
    is `recorded`."""

    cpus: int | None
    mem_mib: int | None
    time_min: int | None
    state: Literal["recorded", "not_readable"]


class RunConfigFile(BaseModel):
    """What a run keeps of its extra config file (FU-P3-110a, api §5.7): the user's `path`, the
    name `kept_as` in its `.spectio/`, the SHA-256 and size of the bytes, and `includes` when a
    Nextflow file holds `includeConfig`; null fields unless `state` is `recorded`."""

    path: str | None
    kept_as: Literal["extra.config", "extra.yaml", "extra.json"] | None
    sha256: str | None
    size: int | None
    includes: bool | None
    state: Literal["recorded", "not_readable"]


class EnvironmentProfiles(BaseModel):
    nextflow: str | None
    snakemake: str | None


class ComputeSlurm(BaseModel):
    account: str | None


class ComputeEngineVersions(BaseModel):
    nextflow: list[str] = []
    snakemake: list[str] = []
    snakemake_cmds: dict[str, str] = {}  # version -> the command that runs it (api §5.14)


class ComputeItem(BaseModel):
    """One compute of `GET /computes` (#408, api §5.13): a built-in or one of the file's;
    `usable: false` with its reason, such as a SLURM one on a local server."""

    name: str
    label: str | None
    executor: Literal["local", "slurm"]
    slurm: ComputeSlurm | None
    local: EnvironmentLocal | None
    software: list[Literal["conda", "apptainer"]]  # the methods available on this backend
    apptainer_args: str
    # the engine versions offered besides the installed one (next-wave T4); null: none listed
    engine_versions: ComputeEngineVersions | None = None
    builtin: bool
    usable: bool
    unusable_reason: str | None
    etag: str


class ProfileResources(BaseModel):
    partition: str | None
    constraint: str | None
    gres: str | None
    time_min: int | None
    mem_mib: int | None
    cpus: int | None


class ExecutionProfileItem(BaseModel):
    """One execution profile of `GET /execution-profiles` (#408, api §5.13): the resources one
    run asks of one compute."""

    name: str
    label: str | None
    compute: str
    resources: ProfileResources
    software: list[Literal["conda", "apptainer"]]  # a subset of the compute's
    engine_profiles: EnvironmentProfiles  # the default profile of each engine
    builtin: bool
    default: bool
    etag: str


class EnvironmentsFile(BaseModel):
    path: str
    state: Literal["missing", "ok", "refused", "invalid", "unreachable"]
    detail: str | None


class ComputeList(BaseModel):
    items: list[ComputeItem]
    file: EnvironmentsFile


class ExecutionProfileList(BaseModel):
    items: list[ExecutionProfileItem]
    default: str
    file: EnvironmentsFile


class RegistryRelease(BaseModel):
    tag: str
    published_at: str | None
    engine_requirement: str | None  # nf-core's `nextflow_version` of the release


class RegistryItem(BaseModel):
    """One pipeline of a registry list (next-wave T4, api §5.6 "Registries")."""

    name: str
    location: str  # as Add pipeline saves it: `nf-core/<name>` or the repository's URL
    engine: Literal["nextflow", "snakemake"]
    description: str | None
    topics: list[str]
    stars: int
    releases: list[RegistryRelease]  # newest first; the Snakemake catalog gives the latest only
    latest: str | None
    software: list[str]  # the Snakemake catalog's software stack deployment methods
    updated_at: str | None


class RegistryList(BaseModel):
    source: Literal["nf-core", "snakemake"]
    url: str  # where the server reads it
    state: Literal["ok", "stale", "loading", "offline"]
    fetched_at: str | None
    detail: str | None  # why the last fetch failed
    items: list[RegistryItem]


class CatalogPreset(BaseModel):
    name: str
    description: str | None = None
    values: dict[str, Any]


class CatalogItem(BaseModel):
    """One entry of `GET /catalog` (FU-P3-87b, api §5.6): a named pipeline location with its
    launch defaults."""

    name: str
    label: str | None
    engine: Literal["nextflow", "snakemake"]
    location: str
    revision: str | None
    profile: str | None
    params_file: str | None
    profiles: list[str] | None  # the execution profiles it offers (#408); null: all
    default_profile: str | None
    inputs: str | None = None  # the inputs descriptor, YAML (inputs K)
    presets: list[CatalogPreset] | None = None  # next-wave T4: named Inputs and Parameters values
    engine_version: str | None = None  # next-wave T4: the version Launch preselects
    etag: str
    # central mode's list only: the caller's own entry, or one shared by an admin
    scope: Literal["mine", "shared"] | None = None


class CatalogList(BaseModel):
    items: list[CatalogItem]
    # the file's states (single mode); null: the table of central mode (plan §0)
    file: EnvironmentsFile | None


class EngineSettingsItem(BaseModel):
    """Layer 1 (api §5.14) of one compute and engine: the admins' text in the engine's own
    language, or a path on the cluster, snapshotted at each launch."""

    mode: Literal["text", "path"]
    text: str
    path: str | None
    snapshot_sha: str | None
    snapshot_at: str | None
    etag: str


class RunVariant(BaseModel):
    """One named text of layer 2, what a launcher picks; exactly one is the default."""

    name: str
    label: str | None
    text: str
    default: bool


class RunSettingsItem(BaseModel):
    variants: list[RunVariant]
    etag: str


class AdminRule(BaseModel):
    """One rule of layer 4: Free, Bounded (a maximum, an allowed list or both) or Locked."""

    key: str
    label: str | None
    engine_key: str
    mode: Literal["free", "bounded", "locked"]
    value: str | int | float | None
    max: str | int | float | None
    allowed: list[str] | None


class RulesItem(BaseModel):
    rules: list[AdminRule]
    etag: str


class ConfigText(BaseModel):
    """The body of `POST /config:format` and `POST /config:lint` (api §5.14): one engine's
    config text, at most 64 KiB."""

    engine: Literal["nextflow", "snakemake"]
    text: str


class ConfigDiagnostic(BaseModel):
    """One finding on a config text (the contract's `ConfigPreview.layers[].diagnostics`
    shape): a 1-based `line` and `col`, the `end_col` it stops before."""

    line: int
    col: int
    end_col: int
    severity: Literal["error", "warning"]
    message: str


class ConfigLint(BaseModel):
    diagnostics: list[ConfigDiagnostic]


class ConfigFormat(BaseModel):
    text: str
    diagnostics: list[ConfigDiagnostic]


ConfigLevel = Literal["Cluster", "Pipeline", "This run"]


class ConfigPreviewLayer(BaseModel):
    """One whole file the engine reads (api §5.14): Spectio's layers, or a file it never edits
    (`level` null)."""

    id: str
    file: str
    group: Literal["pipeline-repo", "home", "spectio", "cluster", "pipeline", "run", "admin"]
    level: ConfigLevel | None
    origin: str
    editable: bool
    editable_by: str | None
    why: str
    text: str | None
    path: str | None
    sha: str | None
    changed_since_last_run: bool
    empty: bool


class ConfigSummaryLine(BaseModel):
    key: str
    label: str
    value: str
    level: ConfigLevel
    layer_id: str
    locked: bool


class ConfigConflict(BaseModel):
    message: str
    layer_id: str
    line: int | None


class ConfigViolation(BaseModel):
    """An admin rule the resolved config breaks: the launch is blocked, nothing is changed."""

    setting: str
    value: str
    allowed: str
    layer_id: str
    line: int | None
    message: str


class ConfigEffective(BaseModel):
    text: str | None
    produced_by: str
    error: str | None


class ConfigPreview(BaseModel):
    """`POST /launch:config-preview` (api §5.14)."""

    engine: Literal["nextflow", "snakemake"]
    layers: list[ConfigPreviewLayer]
    summary: list[ConfigSummaryLine]
    conflicts: list[ConfigConflict]
    violations: list[ConfigViolation]
    blocked: bool
    effective: ConfigEffective
    command: str | None


class RunShareGroup(BaseModel):
    id: str
    name: str


class RunShare(BaseModel):
    """One group a run is shared with (P4 §1): read-only for the group's members."""

    group: RunShareGroup
    shared_by: str | None
    created_at: str


class RunShareList(BaseModel):
    items: list[RunShare]


class AdminGroupMember(BaseModel):
    principal_id: str
    # GROUP_MEMBER_ROLES (store/schema.py): set through the admin `PUT` members route.
    role: Literal["member", "admin", "tutor"]


class AdminGroup(BaseModel):
    """One group as the admin pages read it (P4 §1): what a run is shared with."""

    id: str
    name: str
    source: str
    members: list[AdminGroupMember]
    created_at: str


class AdminGroupList(BaseModel):
    items: list[AdminGroup]


class AdminUser(BaseModel):
    """One person who may sign in (P4 §2, §4): an email an admin invited, or the bootstrap
    admin, whose email is still null until their first sign-in."""

    principal_id: str
    email: str | None
    instance_role: Literal["admin", "user"]
    disabled_at: str | None
    created_at: str


class AdminUserList(BaseModel):
    items: list[AdminUser]


class HealthCheck(BaseModel):
    """One check of the server about itself (admin §3.5). `unknown`: it could not be made."""

    id: str
    name: str
    state: Literal["ok", "warning", "error", "unknown"]
    summary: str
    action: str | None  # what to do; null when `ok`
    checked_at: str


class AdminHealth(BaseModel):
    checks: list[HealthCheck]


class AuditEntry(BaseModel):
    """One row of the audit log (P4 §1): who did what to which object, when. The diff is
    redacted data — names, IDs, counts — never a secret."""

    id: str
    principal_id: str | None
    action: str
    object_type: str | None
    object_id: str | None
    diff: dict[str, JsonValue] | None
    ip: str | None
    created_at: str


class AuditList(BaseModel):
    items: list[AuditEntry]
    next: str | None


class RunHistoryEvent(BaseModel):
    """One `events` row of source `api` (P4 §1): a user action on the run, with its actor."""

    seq: int
    type: str
    actor_principal_id: str | None
    actor_kind: str | None
    payload: dict[str, JsonValue] | None
    created_at: str


class RunHistory(BaseModel):
    items: list[RunHistoryEvent]


class RunLinks(BaseModel):
    """A run's references to one type of record of another tool, with one role (api §7)."""

    source: str
    source_name: str  # as the instance calls it, else `source`
    type: str
    type_name: str  # the word for `count` of them, else `type`
    role: Role | None  # null: the caller did not say
    count: int
    url: str | None  # where it opens when there is one, and the instance knows


class RunRefOut(BaseModel):
    """A record of another tool, `<source>:<type>/<id>` (api §7): the caller's word, no proof."""

    ref: str
    role: Role | None
    name: str | None
    url: str | None  # from the instance's configuration; null when it has none


class RunRefs(BaseModel):
    items: list[RunRefOut]


class Run(BaseModel):
    id: str
    name: str | None
    state: RunState
    # The step of a `preparing` run (api §5.16): "fetching the pipeline", "reading its config",
    # "checking the parameters"; null in any other state.
    preparing_step: str | None = None
    origin: RunOrigin | None
    created_at: str
    started_at: str | None
    ended_at: str | None
    workflow: WorkflowRef
    profiles: list[str]
    environment: RunEnvironment | None  # null for a run started from a terminal
    target: RunTarget | None  # one module or one rule; null: the whole pipeline (api §5.10)
    pinned: bool  # first in the runs list (FU-P3-115a)
    links: list[RunLinks]  # records of other tools, counted (api §7)
    failure: dict[str, JsonValue] | None
    head: Head | None
    task_counts: dict[str, int]
    summary: RunSummary


class Scheduler(BaseModel):
    """What the scheduler said of a failed job (P1 Task 29): its state and reason, from `sacct`
    or the engine's own message, and requested and used memory and time, from `sacct` or the
    trace. `accounting` says whether `sacct` answered, is being asked, or is unavailable (off,
    not on SLURM, no job ID, or no answer)."""

    state: str | None
    reason: str | None
    state_source: Literal["sacct", "engine_message"] | None
    req_mem_bytes: int | None
    max_rss_bytes: int | None
    time_limit_s: int | None
    elapsed_s: int | None
    usage_source: Literal["sacct", "trace"] | None
    accounting: Literal["available", "pending", "unavailable"]


class Failure(BaseModel):
    """A job that failed on its last attempt (P1 Task 29); `log_tail` is the last 20 lines of
    its log, escape sequences removed, or null when it could not be read. `work_dir` is the
    directory the job files listing shows, for the failure summary's Copy (P1 Task 32).
    `stopped_with_head`: it did not fail on its own, the engine's head stopped while it ran
    (class `head_lost`): context for the run's failure, not its cause (minikube, 2026-12-07)."""

    task_id: str
    attempt_n: int
    process: str
    tag: str | None
    exit_code: int | None
    message: str | None
    native_id: str | None
    scheduler: Scheduler
    log_tail: str | None
    work_dir: str | None
    stopped_with_head: bool = False


class PathEntry(BaseModel):
    name: str = Field(max_length=255)
    type: Literal["dir", "file"]
    size: int | None
    mtime: float | None


class PathListing(BaseModel):
    """One path of the launch's runner (`GET /paths`): a file's size, or a folder's entries,
    folders first, at most 1,000 (`truncated` when there were more). `path` is resolved (links
    and `..`); `root` is the allowed root that holds it, `parent` null at a root; `roots` are
    every allowed root of that runner."""

    path: str
    type: Literal["dir", "file"]
    size: int | None
    root: str
    parent: str | None
    roots: list[str] = Field(max_length=64)
    entries: list[PathEntry] = Field(max_length=1000)
    truncated: bool


class TreeEntry(BaseModel):
    path: str = Field(max_length=1024)  # relative to the listed folder: `sample/bam/cell.bam`
    type: Literal["dir", "file"]
    size: int | None


class PathTree(BaseModel):
    """A folder of the launch's runner two levels down (`GET /paths:tree`, inputs K): names,
    kinds and sizes only, at most 5,000 entries (`truncated` when there were more)."""

    path: str
    root: str
    entries: list[TreeEntry] = Field(max_length=5000)
    truncated: bool


class PathWritable(BaseModel):
    """Whether the launch's runner can write a folder, or create it (`GET /paths:writable`, the
    Output card, 2026-12-08). `at` is the deepest folder that exists on the way: the one whose
    permission answers when `path` does not exist yet. Nothing is created to find out."""

    path: str
    root: str
    state: Literal["writable", "creatable", "read-only", "not-a-folder"]
    at: str


class RecentFolder(BaseModel):
    path: str
    pipeline: str | None
    at: datetime


class RecentFolders(BaseModel):
    """The folders of the caller's last 5 launches on its runner (`GET /paths:recent`)."""

    items: list[RecentFolder] = Field(max_length=20)


class SheetIn(BaseModel):
    """`POST /paths:sheet` (inputs K): a sheet file of the launch's runner and, for a samplesheet
    parameter, the schema inspect gave for it (`samplesheets`). `kind: pep` reads a PEP project
    file, then its `sample_table`."""

    model_config = ConfigDict(extra="forbid")

    path: str = Field(max_length=4096)
    sheet_schema: dict[str, Any] | None = Field(None, alias="schema")
    kind: Literal["sheet", "pep"] = "sheet"


class SheetProblem(BaseModel):
    row: int | None  # from 1; null: the sheet as a whole
    column: str | None
    message: str
    # a required column's error, or an enum's: Launch is refused; any other error only warns
    # (2026-12-08)
    blocking: bool = False


class SheetFile(BaseModel):
    row: int
    column: str
    value: str
    state: Literal["missing", "outside"]
    # the column's schema says `exists`: Launch is refused while the file is missing
    blocking: bool


class SheetCheck(BaseModel):
    """What the runner read and the server found (inputs K): the rows (at most 1,000 shown), the
    schema's errors (at most 200) and the path cells that are missing or outside the roots."""

    path: str
    size: int
    format: Literal["csv", "tsv", "yaml", "json"]
    columns: list[str]
    rows: list[dict[str, Any] | str] = Field(max_length=1000)
    row_count: int
    errors: list[SheetProblem]
    files: list[SheetFile]
    table: str | None = None  # kind pep: the sample table read


class Command(BaseModel):
    """The engine command as the head script runs it (P1 Task 30): `text` is `argv` quoted for a
    POSIX shell, and names the parameters file, never a value."""

    argv: list[str]
    text: str


class RunRef(BaseModel):
    id: str
    name: str | None
    state: RunState


ResumeReason = Literal[
    "running",
    "head_unverified",
    "resume_in_progress",
    "cli_observed",
    "not_failed_or_cancelled",
    "launch_dir_refused",
    "session_id_refused",
]


class ResumeAction(BaseModel):
    allowed: bool
    reason: ResumeReason | None


class Actions(BaseModel):
    resume: ResumeAction


class EngineSettings(BaseModel):
    """What the engine said of its temporary files (P1 Task 34): Nextflow's `cleanup`;
    Snakemake's `--notemp`, null in 0.0.1 (no event carries it)."""

    cleanup: bool | None
    notemp: bool | None


class Stall(BaseModel):
    """Tasks held as running whose SLURM jobs are gone from squeue and sacct past the grace
    period, and when the last of them was seen (FU-P3-126, schedulers §3.9)."""

    tasks: int
    since: str


class RunGate(BaseModel):
    """The run's last gate (T12): the run page links to it and shows its verdict."""

    id: str
    title: str
    state: GateState
    verdict: GateVerdict | None
    justification: str | None


class DepictioSend(BaseModel):
    """The run's results in depictio (api §13.3). `detail`: why it failed, or what is missing."""

    state: Literal["not-ready", "ready", "sending", "failed", "sent"]
    detail: str | None


class ResolvedParams(BaseModel):
    """The configuration a run used. `source`: the engine's own, or merged from the run's files
    at an index rebuild. A key `origins` does not name comes from the pipeline."""

    source: Literal["engine", "files"]
    values: dict[str, JsonValue]
    origins: dict[str, Literal["launch", "config_file"]]


class NotRecorded(BaseModel):
    item: Literal["commit", "parameters", "stages", "graph", "results"]
    reason: str


class RunDetail(Run):
    not_recorded: list[NotRecorded] = []  # what an ended run does not show, and why
    gate: RunGate | None  # null when the run met no gate yet
    owner_principal_id: str | None = None  # the run's owner (P4 §1): the one who may share it
    params: dict[str, JsonValue]  # what the launch form sent
    params_resolved: ResolvedParams | None = None  # what the run used (ui-spec §4.4)
    params_reason: str | None = None  # why there is no `params_resolved`
    external_refs: list[RunRefOut]
    depictio: DepictioSend | None  # null: this server does not send this run to depictio
    stages_note: str | None  # why declared stages were not applied (P1 Task 27)
    stages_basis: list[str] = []  # what the detected stages were grouped by (ui-spec §5.1.1)
    stall: Stall | None  # null unless the stall check found one (FU-P3-126)
    failures: list[Failure]  # the first 10 (P1 Task 29)
    failures_total: int
    command: Command | None  # null for a run started from a terminal (P1 Task 30)
    parent_run_id: str | None
    resumed_as: list[RunRef]
    actions: Actions
    results_dir: str | None  # null when unknown, and for a run started from a terminal
    engine_settings: EngineSettings
    default_resources: RunDefaultResources | None  # null when the launch set none (api §5.7)
    config_file: RunConfigFile | None
    # the launch's per-rule (Snakemake) and per-process (Nextflow) values as sent, null when none
    set_resources: dict[str, dict[str, int]] | None
    process_overrides: dict[str, dict[str, int]] | None
    resource_notes: list[str]  # what the SLURM memory floor raised at launch (api §5.7)
    head_logs: list[Literal["head-out", "head-err"]]  # the head logs there are (FU-P3-124)


class TemplateWorkflow(BaseModel):
    location: str
    revision: str | None
    engine: Literal["nextflow", "snakemake"]
    main_script: str | None  # #351
    workdir: str | None = None  # a Snakemake pipeline's own test (T1 issue 1)
    params_file: str | None = None
    workflow_profile: str | None = None  # a test scenario (api §5.6, 2026-12-08)
    targets: list[str] | None = None
    nxf_syntax_parser: Literal["v1", "v2"] | None = None


class CodeLoading(BaseModel):
    """A value that loads code or configuration (dev-env §15.3 req. 16): `field` is a dotted
    path, `params.<name>`, `workflow.location`, or `engine.<option>` for an engine option of
    `spectio.toml`; `writable_by_others` when the path, or a directory above it, is."""

    field: str
    value: str
    writable_by_others: bool


class LaunchTemplate(BaseModel):
    """A `POST /runs` body prefilled from a run, for Copy to a new launch (P1 Task 30), with the
    parameters that differ from the pipeline's defaults and the values that load code."""

    workflow: TemplateWorkflow
    profiles: list[str]
    params: dict[str, JsonValue]
    non_default: list[str]
    code_loading: list[CodeLoading]
    environment: str  # the run's, preselected by name, or the default when it is gone (§5.4)
    execution_profile: str  # the same name (#408, §5.13)
    environment_notice: str | None  # why the default is preselected instead
    target: dict[str, JsonValue] | None  # the launch's `target` (api §5.10)
    default_resources: dict[str, int | None] | None  # as sent (api §5.7)
    set_resources: dict[str, dict[str, int]] | None = None  # as sent (api §5.7)
    process_overrides: dict[str, dict[str, int]] | None = None
    config_file: str | None  # the original path, read again at the new launch
    # the sheets edited in the form (a table, a typed list of IDs), by parameter, as sent: a Copy
    # sends them again (2026-12-08)
    samplesheets: dict[str, str] = Field(default_factory=dict)


class RunList(BaseModel):
    items: list[Run]
    next: str | None
    total: int  # every run the filters keep, whatever the page


class SummaryGroup(BaseModel):
    key: str
    count: int


class Summary(BaseModel):
    groups: list[SummaryGroup]


class RunsDay(BaseModel):
    day: str  # YYYY-MM-DD at the caller's offset
    succeeded: int = 0
    failed: int = 0
    cancelled: int = 0
    active: int = 0
    tasks_done: int = 0


class RunsActivity(BaseModel):
    days: list[RunsDay]  # the days that have runs, oldest first


class Features(BaseModel):
    single_target: bool  # runs of one module or one rule (api §5.10)


class ServerVersion(BaseModel):
    version: str
    node: str
    runs_root: str
    account: str
    executor: str
    features: Features


class MeGroup(BaseModel):
    """One group the caller belongs to (P4 §4): what a run can be shared with."""

    id: str
    name: str
    # The caller's role in the group (decision 2026-12-09): `tutor` reads the group members' runs.
    role: Literal["member", "admin", "tutor"] = "member"


class Principal(BaseModel):
    user: str
    uid: int
    # P4 §4: who the caller is in multi-user mode; in single mode the one implicit user, an
    # admin of no group. The 0.0.1 fields (`user`, `uid`) stay: the Unix user the server runs as.
    id: str | None = None
    email: str | None = None
    display_name: str | None = None
    role: Literal["admin", "user"] | None = None
    groups: list[MeGroup] = []
    # The picture shown: the upload, else the sign-in provider's, else null (initials). The URL
    # carries a version, so a changed picture is a new URL (`api.me_avatar`).
    avatar_url: str | None = None
    avatar_source: Literal["upload", "provider"] | None = None
    avatar_has_provider: bool = False


class AvatarAnswer(BaseModel):
    """`PUT /me/avatar`: the picture now shown."""

    avatar_url: str | None
    avatar_source: Literal["upload", "provider"] | None
    avatar_has_provider: bool


class MeSession(BaseModel):
    started_at: str | None
    expires_at: str | None


class MePaths(BaseModel):
    config_file: str
    data_dir: str
    db_dir: str
    observed_dir: str


class Me(BaseModel):
    """`GET /me` in 0.0.1 (api §5.8): paths only, never a secret or a file's contents."""

    principal: Principal
    session: MeSession
    paths: MePaths | None = None  # null with several users: the server's folders are not theirs


class GpuKind(BaseModel):
    type: str | None  # null when the GRES names no model (`gpu:4`)
    count: int


class NodeGroup(BaseModel):
    """The nodes of a partition that share CPUs, memory, features and GPUs."""

    nodes: int
    idle: int
    cpus: int
    mem_mib: int
    features: list[str]  # usable in `--constraint`
    gpus: list[GpuKind]


class ClusterPartition(BaseModel):
    name: str
    default: bool
    allowed: bool  # the user's accounts and groups may use it; true when unknown
    max_time_min: int | None  # null: unlimited
    groups: list[NodeGroup]


class RunsFolder(BaseModel):
    """A runner's runs folder and the free space of its disk (api §5.13)."""

    path: str = Field(max_length=4096)
    free_bytes: int | None = Field(ge=0)
    total_bytes: int | None = Field(ge=0)


class RunnerRef(BaseModel):
    id: str
    host: str | None


class ClusterFacts(BaseModel):
    """`GET /cluster/facts` (#401): what SLURM says of its partitions, nodes and the user's
    accounts, for the environment form. `scheduler` is null when this host has no SLURM. With
    several users they are the facts of the caller's runner, which `runner` names, and `runs`
    is its runs folder; both are null with one user."""

    runner: RunnerRef | None = Field(default=None, exclude_if=lambda v: v is None)
    runs: RunsFolder | None = Field(default=None, exclude_if=lambda v: v is None)

    scheduler: Literal["slurm"] | None
    fetched_at: str | None
    partitions: list[ClusterPartition]
    accounts: list[str]


NotificationKind = Literal["run_succeeded", "run_failed", "run_cancelled", "gate_waiting"]


class Notification(BaseModel):
    id: str
    kind: NotificationKind
    run_id: str
    run_name: str | None
    engine: str | None  # the run's `workflow.engine`, as `WorkflowRef`
    at: str  # an ended run's `ended_at`, else `state_changed_at` (api §5.9, 2026-11-11)
    read: bool


class Notifications(BaseModel):
    """`GET /me/notifications` in 0.0.1 (api §5.9): derived from the run records."""

    items: list[Notification]
    unread: int
    read_up_to: str | None


ProcessStatus = Literal[
    "pending",
    "running",
    "done",
    "failed",
    "stopped",
    "awaiting_checkpoint",
    "not_needed",
    "up_to_date",
    "no_tasks",
]


class JobCount(BaseModel):
    done: int
    total: int  # a lower bound while a checkpoint is open


class Requested(BaseModel):
    """The most common request of the jobs; `varies` when they differ."""

    cpus: int | None
    mem_bytes: int | None
    time_limit_s: int | None
    varies: bool


class Used(BaseModel):
    peak_rss_bytes_max: int | None
    elapsed_s_max: float | None


class ProcessEfficiency(BaseModel):
    """Over the last attempts of its tasks (schedulers §3.6): ratios, 0.63 for 63 %."""

    jobs: JobCount
    measured: int
    pending_accounting: int  # ended jobs sacct has not answered yet (CR-P3FU119-01)
    cpu_mean: float | None
    cpu_max: float | None
    mem_mean: float | None
    mem_max: float | None
    requested: Requested
    used: Used


class Process(BaseModel):
    process: str
    stage_id: str | None
    counts: dict[str, int]
    retries: int
    status: ProcessStatus  # computed, never stored (P1 Task 34; ui-spec §5.2)
    is_checkpoint: bool
    lower_bound: bool
    efficiency: ProcessEfficiency
    pipeline_order: int  # 0 first: the rule graph's topological order, else `items`' (FU-P3-82)
    first_start: str | None = None  # its first attempt's record time
    last_end: str | None = None  # its last end; null while a task is open or unmeasured


class ProcessList(BaseModel):
    items: list[Process]


class PerfTask(BaseModel):
    task_id: str
    tag: str | None


class PerfStats(BaseModel):
    """One metric over the measured attempts of a process or rule (api §5.5)."""

    n: int
    min: float
    q1: float
    median: float
    q3: float
    max: float
    mean: float
    min_task: PerfTask
    max_task: PerfTask


class PerfWaste(BaseModel):
    metric: Literal["cpu_eff", "mem_eff"]
    below: float
    jobs: int


class PerfProcess(BaseModel):
    process_or_rule: str
    stage_id: str | None
    pipeline_order: int
    n: int  # the attempts counted here
    measured: int
    jobs: JobCount
    sources: dict[str, int]
    requested: Requested
    stats: dict[str, PerfStats | None]  # the metrics asked for
    waste: list[PerfWaste]


class PerfPoint(BaseModel):
    """One attempt: the metrics asked for, the others left out."""

    task_id: str
    attempt: int
    process_or_rule: str
    tag: str | None
    partition: str | None
    source: Literal["trace", "benchmark", "sacct"] | None
    cpu_percent: float | None = None
    cpu_eff: float | None = None
    peak_rss_bytes: int | None = None
    peak_vmem_bytes: int | None = None
    mem_eff: float | None = None
    realtime_s: float | None = None
    time_eff: float | None = None
    wait_s: float | None = None
    rchar_bytes: int | None = None
    wchar_bytes: int | None = None
    read_bytes: int | None = None
    write_bytes: int | None = None


class PerfPoints(BaseModel):
    items: list[PerfPoint]
    truncated: bool
    stride: int


class RunPerformance(BaseModel):
    """`GET /runs/{id}/performance` (api §5.5)."""

    run_id: str
    measured: int
    total: int
    cached: int
    pending_accounting: int
    processes_truncated: bool
    processes: list[PerfProcess]
    points: PerfPoints | None = None  # left out with `points=false`


class PerfRunTask(PerfTask):
    run_id: str


class PerfAcrossStats(PerfStats):
    min_task: PerfRunTask
    max_task: PerfRunTask


class PerfKey(BaseModel):
    """The `group_by` keys asked for, the others left out."""

    process_or_rule: str | None = None
    partition: str | None = None
    pipeline: str | None = None
    run_id: str | None = None
    run_name: str | None = None
    period_start: str | None = None


class PerfGroup(BaseModel):
    key: PerfKey
    runs: int
    n: int
    pipeline_order: int | None
    sources: dict[str, int]
    stats: dict[str, PerfAcrossStats | None]


class PerfTotals(BaseModel):
    jobs: int
    runs: int


class PerfSummary(BaseModel):
    """`GET /performance:summary` (api §5.5)."""

    totals: PerfTotals
    groups: list[PerfGroup]
    truncated: bool
    scanned: int


class PerfAttempt(BaseModel):
    attempt_id: str
    run_id: str
    run_name: str | None
    task_id: str
    attempt: int
    tag: str | None
    process_or_rule: str
    engine: str | None
    pipeline: str | None
    pipeline_version: str | None
    environment: str | None
    state: str
    run_state: str
    submitted_at: str | None
    started_at: str | None
    ended_at: str | None
    partition: str | None
    source: Literal["trace", "benchmark", "sacct"] | None
    cpus: int | None
    mem_bytes: int | None
    time_limit_s: int | None
    cpu_percent: float | None
    cpu_eff: float | None
    peak_rss_bytes: int | None
    peak_vmem_bytes: int | None
    mem_eff: float | None
    realtime_s: float | None
    time_eff: float | None
    wait_s: float | None
    rchar_bytes: int | None
    wchar_bytes: int | None
    read_bytes: int | None
    write_bytes: int | None


class PerfAttemptList(BaseModel):
    items: list[PerfAttempt]
    next: str | None


class FacetValue(BaseModel):
    value: str
    n: int


class FacetEnvironment(BaseModel):
    name: str
    n: int


class PerfFacets(BaseModel):
    """`GET /performance/facets` (api §5.5): per value, the jobs it would keep."""

    pipeline: list[FacetValue]
    pipeline_version: list[FacetValue]
    process_or_rule: list[FacetValue]
    partition: list[FacetValue]
    environment: list[FacetEnvironment]
    engine: list[FacetValue]
    truncated: bool


class Stage(BaseModel):
    id: str
    position: int
    name: str | None
    source: Literal["declared", "detected"]
    state: StageState
    task_counts: dict[str, int]


class StageList(BaseModel):
    items: list[Stage]


class Resources(BaseModel):
    """Requested (`cpus`, `memory_bytes`, `time_s`) and measured values of the task's last
    attempt; `source` names where the measures come from (P1 Task 29). Unknown: null."""

    cpus: int | None
    memory_bytes: int | None
    time_s: float | None
    realtime_s: float | None
    cpu_percent: float | None
    peak_rss_bytes: int | None
    source: Literal["trace", "benchmark", "sacct"] | None


class SlurmRequest(BaseModel):
    """What the engine asked SLURM for (api §5 note of 2026-11-07)."""

    partition: str | None
    account: str | None
    qos: str | None
    cpus: int | None
    mem_bytes: int | None
    mem_per_cpu_bytes: int | None
    time_limit_s: int | None
    gres: str | None
    constraint: str | None
    nodes: int | None
    tasks: int | None


class SlurmAllocated(BaseModel):
    """What SLURM gave the job, from `sacct` once it ended."""

    partition: str | None
    account: str | None
    qos: str | None
    ncpus: int | None
    req_mem_bytes: int | None
    time_limit_s: int | None
    alloc_tres: str | None
    nnodes: int | None


class Slurm(BaseModel):
    """`custom_options`: `slurm_extra` or `clusterOptions` was set, the text never kept."""

    request: SlurmRequest
    allocated: SlurmAllocated | None
    custom_options: bool | None


class Efficiency(BaseModel):
    """A job's CPU and memory efficiency (schedulers §3.6), `cpu` and `mem` ratios, never
    clamped; `peak_rss_bytes` and `elapsed_s` the values they come from."""

    cpu: float | None
    mem: float | None
    elapsed_s: float | None
    peak_rss_bytes: int | None
    state: Literal["running", "pending_accounting", "available", "unavailable"]
    source: Literal["sacct", "trace", "benchmark"] | None
    reason: (
        Literal[
            "local", "no_job_id", "accounting_off", "not_found", "cached", "max_query_time_range"
        ]
        | None
    )


class Task(BaseModel):
    id: str
    process: str
    tag: str | None
    wildcards: dict[str, str] | None  # a Snakemake job's wildcards, from its tag; null otherwise
    name: str | None
    state: TaskState
    stage_id: str | None
    attempt_n: int | None  # the last attempt's number, for its files (P1 Tasks 28, 29)
    resources: Resources
    slurm: Slurm | None  # null on a local run (P1 Task 34)
    efficiency: Efficiency


class TaskList(BaseModel):
    items: list[Task]
    next: str | None


FileKind = Literal[
    "script",
    "wrapper",
    "stdout",
    "stderr",
    "job_log",
    "exit",
    "marker",
    "trace",
    "rule_log",
    "slurm_log",
]
FileState = Literal["present", "not_yet", "absent", "deleted_after_success", "cleaned"]


class TaskFile(BaseModel):
    """One file of an attempt (P1 Task 28): `size` and `mtime` (ISO 8601) only when `present`."""

    name: str
    kind: FileKind
    size: int | None
    mtime: str | None
    state: FileState
    note: str | None


class TaskOutput(BaseModel):
    """One output of a Snakemake job's `job_info`: `tbd` for a checkpoint's `<TBD>`."""

    path: str
    state: Literal["present", "not_yet", "absent", "temp_removed", "tbd"]
    protected: bool
    removed_at: str | None


class TaskFiles(BaseModel):
    task_id: str
    attempt: int
    work_dir: str | None  # Nextflow: the task's work directory; Snakemake: the launch directory
    native_id: str | None  # the executor's job ID (SLURM), when known
    files: list[TaskFile]
    outputs: list[TaskOutput] | None  # Snakemake's; null for a Nextflow attempt (P1 Task 34)


class ResultEntry(BaseModel):
    """One entry of a results folder (P1 Task 31): a folder's `size` is null, and so are both
    for a `link_outside`; `mtime` is ISO 8601."""

    name: str
    type: Literal["dir", "file", "link_outside"]
    size: int | None
    mtime: str | None


class ResultStat(BaseModel):
    """The listing's entry for one results path (api §5.3), with the root and the path the
    server answered for."""

    root: str
    path: str
    name: str
    type: Literal["dir", "file", "link_outside"]
    size: int | None
    mtime: str | None


class ResultReport(BaseModel):
    path: str  # relative to the results root
    title: str
    group: str | None  # the folder it shares with other reports, such as FastQC's
    size: int | None
    mtime: str | None


class ResultTypeCount(BaseModel):
    type: str  # the lower-case extension, `vcf.gz` for a compressed one; "" for none
    files: int


class ResultTally(BaseModel):
    """Files counted below a folder: their number, bytes, latest change, and the types with
    the most files."""

    files: int
    size: int
    mtime: str | None
    types: list[ResultTypeCount]


class ResultFolder(ResultTally):
    name: str
    first: list[str]  # its first three names, folders first, a folder's ending in `/`


class ResultSummary(ResultTally):
    """The whole results directory, for the Results tab; `partial` when the walk stopped at its
    cap, so the counts are a lower bound."""

    folders: list[ResultFolder]
    partial: bool


class WorkDir(BaseModel):
    """One folder of a Nextflow attempt's work directory (api §5.3, FU-P3-85e): the results
    listing without `reports`, names that start with `.` hidden."""

    root: str
    path: str
    exists: bool
    entries: list[ResultEntry]
    truncated: bool


class Results(BaseModel):
    """One folder of a run's results directory, and the reports found below its root."""

    root: str
    path: str
    exists: bool
    entries: list[ResultEntry]
    truncated: bool
    reports: list[ResultReport]
    summary: ResultSummary | None  # the root listing's; null below it and while it is missing


# --- The provenance of a run's results (T2a, MosaiCatcher's format) -------------------------


class ProvenancePipeline(BaseModel):
    """The pipeline of one invocation, as its record names it (a missing field is null)."""

    version: str | None
    commit: str | None


class ProvenanceContainer(BaseModel):
    """The container an invocation ran, when it ran one (a missing field is null)."""

    image: str | None  # `container.uri`, else `container.image_path`
    digest: str | None


class ProvenanceInvocation(BaseModel):
    """The last invocation of one sample folder: its ids, its status, its times, its pipeline
    and its container, each null when the record does not say."""

    run_id: str | None
    invocation_id: str | None
    status: str | None
    started: str | None  # the record's `start`
    ended: str | None  # the record's `end`
    pipeline: ProvenancePipeline
    container: ProvenanceContainer


class ProvenanceOutput(BaseModel):
    """One key output of a sample's `manifest.json`, as the manifest records it."""

    path: str  # relative to the sample folder
    role: str | None
    size: int | None


class ProvenanceSample(BaseModel):
    """One sample folder's provenance: the last invocation, how many there were, and the
    manifest's key outputs; `last_invocation` is null when none of its lines could be read."""

    sample: str  # the folder's path below the results root
    last_invocation: ProvenanceInvocation | None
    invocations: int  # the lines of `invocations.jsonl` that parsed
    outputs: list[ProvenanceOutput]


class Provenance(BaseModel):
    """The pipeline provenance of a run's results (T2a), one entry per sample folder; `warnings`
    names the files and lines that could not be read, and is left out when there are none."""

    samples: list[ProvenanceSample]
    warnings: list[str] = []


# --- The workflow graph (issue #160; api §5.11), behind the `graph_view` feature -------------


class FeatureList(BaseModel):
    features: list[str]


class GraphGroup(BaseModel):
    id: str  # `stage:<id>`, `sub:<A:B>` (Nextflow), `file:<path>` (Snakemake rule file)
    kind: Literal["stage", "subworkflow"]
    name: str
    parent: str | None
    condition: str | None


class GraphSource(BaseModel):
    file: str
    line: int | None


class GraphLayout(BaseModel):
    x: float
    y: float


class GraphMetrics(BaseModel):
    duration_s: float | None
    cpu_mean: float | None
    mem_max: float | None
    failed: int


class GraphNode(BaseModel):
    id: str  # the stored process or rule name
    name: str
    kind: Literal["process", "rule", "checkpoint", "gate"]
    stage_id: str | None
    subworkflow: str | None
    source: GraphSource | None
    condition: str | None
    params: list[str]
    layout: GraphLayout | None = None  # BioFlow-Insight's position, when it produced the graph
    # The runtime overlay: on `/runs/{id}/graph` only
    status: ProcessStatus | None = None
    counts: dict[str, int] | None = None
    retries: int | None = None
    pipeline_order: int | None = None
    metrics: GraphMetrics | None = None
    first_start: str | None = None
    last_end: str | None = None
    temp: bool | None = None  # Snakemake: a `temp()` output of the rule was removed
    used: bool | None = None  # a task in this run, or a planned job (#376); false: drawn folded
    code: str | None = None  # BioFlow-Insight (Launch): the process's code, as text


class SourceBlock(BaseModel):
    file: str  # relative to the pipeline directory
    line: int  # 1-based, where the definition starts
    code: str
    truncated: bool  # longer than static.MAX_CODE_LINES lines


class GraphEdge(BaseModel):
    source: str
    target: str
    condition: str | None  # BioFlow-Insight's `if` around the link, when it gave one


class GraphDocument(BaseModel):
    version: Literal[1]
    engine: str
    producer: Literal["smk-rulegraph", "nf-dag", "bioflow-insight", "stages-only"]
    complete: bool
    estimate: bool  # static edges (BioFlow-Insight): may hold cycles or miss runtime links
    groups: list[GraphGroup]
    nodes: list[GraphNode]
    edges: list[GraphEdge]


class ProcessOutput(BaseModel):
    path: str  # relative to `root`, else absolute
    root: Literal["launch", "results", "absolute", "work"]  # work: the attempt's work directory
    task_id: str | None
    attempt_n: int | None
    state: Literal["present", "missing", "removed", "unknown"]
    temp: bool
    size: int | None = None  # bytes, when `present`
    work_path: str | None = None  # Nextflow: the copy in the attempt's work directory


class ProcessOutputs(BaseModel):
    items: list[ProcessOutput]


class OutputHead(BaseModel):
    text: str  # the first lines, at most 40 and 16 KiB
    more: bool
    gzip: bool


class GateRun(BaseModel):
    id: str
    name: str
    state: RunState
    engine: str | None
    workflow: str | None


class GateStage(BaseModel):
    id: str
    name: str


class GateSummary(BaseModel):
    """How many of the gate's checks passed, failed as a warning, or failed and hold the run."""

    model_config = ConfigDict(populate_by_name=True)

    pass_: int = Field(alias="pass")
    warn: int
    fail: int


class GateCheck(BaseModel):
    """One declared check and its results in numbers; `unread`: items with no usable value, or 1
    with no item when the table itself could not be read (`message` says why)."""

    id: str
    source: str
    min: float | None
    max: float | None
    severity: Severity
    status: Literal["pass", "warn", "fail"]
    items: int
    passed: int
    failed: int
    unread: int
    worst: float | None
    message: str | None


class Resolution(BaseModel):
    action: Literal["approve", "apply", "go_back", "stop"]
    verdict: GateVerdict | None
    decided_at: datetime
    actor_kind: Literal["person", "agent", "service", "cli"]
    principal_id: str | None  # null when the server approved it
    name: str | None
    justification: str | None


class GateDecider(BaseModel):
    id: str | None
    name: str | None


class Gate(BaseModel):
    """A gate a run stopped at (T12; api §5 Gates)."""

    id: str
    key: str
    title: str
    state: GateState
    opened_at: datetime
    run: GateRun
    stage: GateStage
    summary: GateSummary
    checks: list[GateCheck]
    notes: list[str]
    decider: GateDecider  # the run's owner, who alone decides
    can_decide: bool
    resolution: Resolution | None


class GateList(BaseModel):
    items: list[Gate]
    total: int


class GateDetail(Gate):
    position: int | None  # of the stage in the run; null when the stage was not applied
    stages: int
    next_stages: list[str]  # what an approval runs
    etag: str  # as the ETag header: a decision sends it back in If-Match


class CheckResult(BaseModel):
    check_key: str
    item_key: str | None
    value: float | None
    verdict: CheckVerdict
    severity: Severity
    file: str | None
    message: str | None


class CheckResultList(BaseModel):
    items: list[CheckResult]
    total: int

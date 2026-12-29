"""The spool event contract of driven runs: api-and-data-model.md §14.1.

`SpoolEvent` is the envelope of one spool line (no extra key). `parse_data` returns the
allow-listed model of its type: keys outside the allow-list are dropped, so `script`, `env`,
`commandLine` and the like are never kept (P1 Assumption 3).
"""

import math
import re
from datetime import UTC, datetime
from typing import Annotated, Any, ClassVar, Literal, Self

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    StrictInt,
    ValidationError,
    ValidatorFunctionWrapHandler,
    field_validator,
    model_validator,
)

from spectio_sdk.targets import RunTarget, reported

MAX_LINE_BYTES = 65536  # one line, without its "\n"
ROTATE_BYTES = 33554432  # the writer opens the next file before passing it
MAX_FILE_BYTES = 67108864  # the reader ignores anything past it in one file
MAX_SPOOL_FILES = 1024  # files the reader takes per launch; the rest are skipped and counted
MAX_EVENT_NODES = 4096  # JSON values in one event's `data`, itself included
MAX_EVENT_DEPTH = 32  # nesting of `data`, which is depth 1

# A driven run's spool file: <producer>-<launch>-<nnnn>.jsonl, nnnn from 0001 (§14.1).
SPOOL_FILE_NAME = re.compile(
    r"(nf-spectio|snakemake-logger-spectio)-([1-9][0-9]{0,18})-(?!0000)[0-9]{4}\.jsonl"
)
# A run started from a terminal (architecture §13.8): `<run ID>-<producer>-<nnnn>.jsonl`, launch 1.
TERMINAL_SPOOL_FILE_NAME = re.compile(
    r"(run_[0-7][0-9A-HJKMNP-TV-Z]{25})-(nf-spectio|snakemake-logger-spectio)-(?!0000)[0-9]{4}\.jsonl"
)

MAX_MESSAGE_CHARS = 4096  # error texts are cut here

_ULID = "[0-7][0-9A-HJKMNP-TV-Z]{25}"  # Crockford base32, 128 bits
_RFC3339 = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})")
_INT64_MAX = 2**63 - 1

Int64 = Annotated[StrictInt, Field(ge=0, le=_INT64_MAX)]
PositiveInt64 = Annotated[StrictInt, Field(ge=1, le=_INT64_MAX)]
SignedInt64 = Annotated[StrictInt, Field(ge=-_INT64_MAX - 1, le=_INT64_MAX)]  # exit codes


def _check_json(value: JsonValue) -> None:
    """Refuse what a JSON parser lets through but no consumer should see."""
    if isinstance(value, bool) or value is None:
        return
    if isinstance(value, int) and not -_INT64_MAX - 1 <= value <= _INT64_MAX:
        raise ValueError("integer outside the 64-bit range")
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError("NaN or infinity")
    if isinstance(value, str) and "\x00" in value:
        raise ValueError("NUL in a string")
    if isinstance(value, list):
        for item in value:
            _check_json(item)
    if isinstance(value, dict):
        for key, item in value.items():
            _check_json(key)
            _check_json(item)


# Never stored, whoever sends them and at any depth (api §14.1; P1 Assumption 3).
DENIED_KEYS = frozenset(
    {"script", "env", "homeDir", "commandLine", "configText", "cmd", "shellcmd", "rule_msg"}
)


def _drop_denied(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _drop_denied(v) for k, v in value.items() if k not in DENIED_KEYS}
    if isinstance(value, list):
        return [_drop_denied(item) for item in value]
    return value


class UnknownEventType(ValueError):
    """The event's type has no allow-list: the line is dropped and counted."""


class SpoolEvent(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    v: Annotated[StrictInt, Field(ge=1, le=1)]  # Literal[1] would accept true
    id: Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")]
    run: Annotated[str, Field(pattern=rf"^run_{_ULID}$")]
    launch: PositiveInt64
    producer: Annotated[
        str, Field(pattern=r"^(nf-spectio|snakemake-logger-spectio)/[0-9A-Za-z.+-]{1,32}$")
    ]
    seq: PositiveInt64
    time: AwareDatetime
    type: Annotated[str, Field(pattern=r"^(nextflow|snakemake)\.[A-Za-z_]{1,64}$")]
    data: dict[str, JsonValue]

    @field_validator("time", mode="before")
    @classmethod
    def _time_is_rfc3339(cls, value: object) -> object:
        if not isinstance(value, str) or not _RFC3339.fullmatch(value):
            raise ValueError("time must be an RFC 3339 string with a time zone")
        return value

    @field_validator("time")
    @classmethod
    def _time_in_range(cls, value: datetime) -> datetime:
        try:
            year = value.astimezone(UTC).year
        except OverflowError:
            year = 0
        if not 1970 <= year <= 9999:
            raise ValueError("time outside 1970-9999 UTC")
        return value

    @field_validator("data")
    @classmethod
    def _data_is_plain_json(cls, value: dict[str, JsonValue]) -> dict[str, JsonValue]:
        _check_json(value)
        return value

    @model_validator(mode="after")
    def _producer_matches_engine(self) -> Self:
        engine = "nextflow" if self.producer.startswith("nf-spectio/") else "snakemake"
        if not self.type.startswith(engine + "."):
            raise ValueError(f"producer {self.producer} cannot send {self.type}")
        return self


class _Data(BaseModel):
    # strict: "7" or true is not an integer; the envelope already refused NaN and NUL.
    model_config = ConfigDict(extra="ignore", frozen=True, strict=True, allow_inf_nan=False)

    # Fields whose keys are labels the workflow chose (wildcard names), kept as declared.
    _verbatim_keys: ClassVar[frozenset[str]] = frozenset()

    @model_validator(mode="before")
    @classmethod
    def _drop_denied_keys(cls, data: Any) -> Any:
        # The allow-list drops top-level keys; this also reaches free-form values.
        if not isinstance(data, dict):
            return data
        return {
            k: v if k in cls._verbatim_keys else _drop_denied(v)
            for k, v in data.items()
            if k not in DENIED_KEYS
        }


# Greedy: a command that quotes the marker text itself is still hidden whole (hiding more is safe).
_QUOTED_COMMAND = re.compile(
    r"(?s)Command '.*' (returned non-zero exit status \d+|died with <[^>]*>)"
)


def hide_quoted_commands(text: str) -> str:
    """`text` with each closed `Command '…' returned non-zero exit status N` quote replaced."""
    return _QUOTED_COMMAND.sub(r"Command «hidden» \1", text)


def _hide_command(msg: str | None) -> str | None:
    """Replace the command an error text quotes; fail closed when the quote is not closed."""
    if msg is None:
        return None
    # Cut first: the pattern's cost stays bounded, and a quote the cut leaves open fails closed.
    msg = hide_quoted_commands(msg[:MAX_MESSAGE_CHARS])
    if "Command '" in msg:
        msg = msg.split("\n", 1)[0]
        if "Command '" in msg:
            msg = msg.split("Command '", 1)[0] + "Command «hidden»"
    return msg


def _lenient_target(cls: type, value: Any, handler: Any) -> RunTarget | None:
    """A target that does not fit is dropped, never the event that carries it (api §5.10)."""
    return reported(value)


# --- Nextflow (nf-spectio) -----------------------------------------------------------------

TraceValue = str | SignedInt64 | float | None


class NextflowTrace(_Data):
    """The trace record, without `script` and `env`."""

    task_id: TraceValue = None
    hash: TraceValue = None
    native_id: TraceValue = None
    process: TraceValue = None
    tag: TraceValue = None
    name: TraceValue = None
    status: TraceValue = None
    exit: TraceValue = None
    module: TraceValue = None
    container: TraceValue = None
    cpus: TraceValue = None
    time: TraceValue = None
    disk: TraceValue = None
    memory: TraceValue = None
    attempt: TraceValue = None
    submit: TraceValue = None
    start: TraceValue = None
    complete: TraceValue = None
    duration: TraceValue = None
    realtime: TraceValue = None
    queue: TraceValue = None
    pct_cpu: TraceValue = Field(None, alias="%cpu")
    pct_mem: TraceValue = Field(None, alias="%mem")
    rss: TraceValue = None
    vmem: TraceValue = None
    peak_rss: TraceValue = None
    peak_vmem: TraceValue = None
    rchar: TraceValue = None
    wchar: TraceValue = None
    syscr: TraceValue = None
    syscw: TraceValue = None
    read_bytes: TraceValue = None
    write_bytes: TraceValue = None
    vol_ctxt: TraceValue = None
    inv_ctxt: TraceValue = None
    workdir: TraceValue = None
    scratch: TraceValue = None
    error_action: TraceValue = None
    cpu_model: TraceValue = None
    accelerator: TraceValue = None
    accelerator_type: TraceValue = None


class NextflowEvent(_Data):
    runName: str | None = None
    sessionId: str | None = None


class NextflowFlowCreate(NextflowEvent):
    nextflow: str | None = None
    resume: bool | None = None
    workDir: str | None = None
    cleanup: bool | None = None  # the session's `config.cleanup` (P1 Task 33)
    clusterOptionsSet: bool | None = None  # never the text (SEC-P3T1-11)
    target: RunTarget | None = None  # `nextflow module run` (api §5.10, #161)

    _target = field_validator("target", mode="wrap")(_lenient_target)


_ProcessName = Annotated[str, Field(max_length=1024)]


class NextflowDag(_Data):
    """The process-level DAG `nf-spectio` sends on `onFlowBegin` (issue #160; api §5.11):
    operators walked through, at most 2000 processes and within the event cap
    (`MAX_EVENT_NODES`: processes + 3 x edges <= 4000), else only `truncated`."""

    processes: Annotated[list[_ProcessName], Field(max_length=2000)] = []
    edges: Annotated[
        list[Annotated[list[_ProcessName], Field(min_length=2, max_length=2)]],
        Field(max_length=MAX_EVENT_NODES // 3),
    ] = []
    truncated: bool | None = None


class NextflowFlowBegin(NextflowEvent):
    dag: NextflowDag | None = None

    @field_validator("dag", mode="wrap")
    @classmethod
    def _drop_bad_dag(cls, value: Any, handler: ValidatorFunctionWrapHandler) -> NextflowDag | None:
        """A malformed `dag` is dropped alone; the event carries the stage freeze."""
        try:
            return handler(value)  # type: ignore[no-any-return]
        except ValidationError:
            return None


class NextflowFlowComplete(NextflowEvent):
    success: bool | None = None
    exitStatus: SignedInt64 | None = None
    errorMessage: str | None = None

    @field_validator("errorMessage")
    @classmethod
    def _cap(cls, value: str | None) -> str | None:
        return None if value is None else value[:MAX_MESSAGE_CHARS]


class NextflowParams(NextflowEvent):
    """`nextflow.params`: not a hook, but the plugin's own, at `onFlowBegin`: the `params` the run
    uses (api §14.1). Untrusted text of the pipeline; the writer caps it at 48 KiB and 4000
    values, and says `omitted` when it cannot."""

    values: dict[str, JsonValue] = {}
    omitted: Literal["too_large", "unreadable"] | None = None


class NextflowProcess(NextflowEvent):
    process: str | None = None
    processId: Int64 | None = None


class NextflowTask(NextflowEvent):
    taskId: str | None = None
    hash: str | None = None
    name: str | None = None
    process: str | None = None
    tag: str | None = None
    attempt: Int64 | None = None
    status: str | None = None
    exitStatus: SignedInt64 | None = None
    errorAction: str | None = None
    cached: bool | None = None
    workDir: str | None = None
    trace: NextflowTrace | None = None


class NextflowFilePublish(NextflowEvent):
    source: str | None = None
    target: str | None = None
    labels: list[str] | None = None


# --- Snakemake (snakemake-logger-plugin-spectio) -------------------------------------------


class SnakemakeLog(_Data):
    level: str | None = None


class SnakemakeWorkflowStarted(_Data):
    workflow_id: str | None = None
    snakemake_version: str | None = None
    rundir: str | None = None
    host: str | None = None
    user: str | None = None
    snakefile_main: str | None = None  # the main Snakefile's path (P1 Task 27)
    target: RunTarget | None = None  # a rule or file target (api §5.10, #161)

    _target = field_validator("target", mode="wrap")(_lenient_target)


class SnakemakeConfig(_Data):
    """`snakemake.config`: not a Snakemake event, but the logger plugin's own, after
    `workflow_started`: the configuration the run uses (api §14.1). Untrusted text of the
    pipeline; the writer caps it at 48 KiB and says `omitted` past it."""

    values: dict[str, JsonValue] = {}
    origins: dict[str, Literal["launch", "config_file"]] = {}
    omitted: Literal["too_large", "unreadable"] | None = None


class SnakemakeRunInfo(_Data):
    stats: dict[str, Int64] = {}


class SnakemakeResourcesInfo(_Data):
    cores: Int64 | None = None


class SnakemakeRulegraph(_Data):
    rulegraph: dict[str, JsonValue] = {}


_PARAMS_CHANGED = "Params have changed since last execution"


class SnakemakeJobInfo(_Data):
    _verbatim_keys = frozenset({"wildcards"})  # a wildcard may be named `env` (SEC-P3T1-12)

    jobid: Int64
    rule_name: str
    wildcards: dict[str, str] = {}
    input: list[str] = []
    output: list[str] = []
    log: list[str] = []
    benchmark: str | None = None
    reason: str | None = None
    is_checkpoint: bool | None = None
    is_handover: bool | None = None
    local: bool | None = None
    priority: SignedInt64 | None = None
    threads: Int64 | None = None
    resources: dict[str, JsonValue] = {}
    # Whether `slurm_extra` was set, its text never sent (P1 Task 34, SEC-P3T1-11).
    custom_options: bool | None = None

    @field_validator("reason")
    @classmethod
    def _cut_params_detail(cls, value: str | None) -> str | None:
        # The detail quotes the params' values before and now, which can be a shell command
        # with `export` values (SEC-P3T1-08; fixture snakemake-9.27.1_tool_error_rerun). It is
        # cut, and everything after it: the quoted values may hold the "; " separator.
        if value is None:
            return None
        head, marker, _ = value.partition(_PARAMS_CHANGED)
        return head + marker

    @field_validator("resources")
    @classmethod
    def _drop_slurm_extra(cls, value: dict[str, JsonValue]) -> dict[str, JsonValue]:
        # Raw sbatch flags: snakemake-executor-plugin-slurm 2.8.0 appends them to the sbatch call
        # (submit_string.py:206-207), so they may carry what `--export` passes (SEC-P3T1-11).
        return {k: v for k, v in value.items() if k != "slurm_extra"}


class SnakemakeJobStarted(_Data):
    jobs: list[Int64]


class SnakemakeJobFinished(_Data):
    job_id: Int64


class SnakemakeJobAux(_Data):
    """`aux` of `job_error`: the executor's job ID only (`snakemake-interface-executor-plugins`
    9.4.0, `remote.py:259-267`; P1 Task 28)."""

    external_jobid: str | Int64 | None = None


class SnakemakeJobError(_Data):
    jobid: Int64
    rule_name: str | None = None
    input: list[str] = []
    output: list[str] = []
    log: list[str] = []  # the rule's logs and, on SLURM, the job's log (P1 Task 28)
    aux: SnakemakeJobAux | None = None
    # The error text, cut at MAX_MESSAGE_CHARS, read by the projector for the SLURM executor
    # plugin's state and reason (P1 Task 29) and never stored: `exclude` keeps it out of every
    # dump, so out of the event log (api §14.1).
    msg: str | None = Field(None, exclude=True)

    @field_validator("msg")
    @classmethod
    def _cap(cls, value: str | None) -> str | None:
        return None if value is None else value[:MAX_MESSAGE_CHARS]


class SnakemakeSlurmSubmitted(_Data):
    """Not a Snakemake event: the logger plugin's reading of the info text "Job N has been
    submitted with SLURM jobid X (log: P)." (`snakemake-executor-plugin-slurm` 2.8.0,
    `__init__.py:1224-1227`), with a regular expression versioned per plugin release
    (P1 Tasks 7 and 28). Its text is never sent."""

    jobid: Int64
    external_jobid: str
    log: str | None = None


class SnakemakeOutputPath(_Data):
    """`snakemake.temp_removed` and `snakemake.protected`: not Snakemake events, but the logger
    plugin's reading of the info texts "Removing temporary output <path>." (`dag.py:1054-1056`)
    and "Write-protecting output file <path>." (`dag.py:932-936`) of Snakemake 9.27.1 (P1
    Task 33). `path` is as Snakemake wrote it, relative to the launch directory for a relative
    output; its text is never sent."""

    path: str


class SnakemakeDagUpdated(_Data):
    """Not a Snakemake event: the text "Updating checkpoint dependencies." (`dag.py:2245`,
    Snakemake 9.27.1), logged when jobs depend on a finished checkpoint (P1 Task 33)."""


class SnakemakeShellcmd(_Data):
    """Kept as a record; its content (the job's command) is not."""


class SnakemakeProgress(_Data):
    done: Int64
    total: Int64


class SnakemakeError(_Data):
    """`msg` is kept with the quoted command hidden: it can carry `export` values."""

    exception: str | None = None
    msg: str | None = None

    @field_validator("msg")
    @classmethod
    def _hide(cls, value: str | None) -> str | None:
        return _hide_command(value)


_TASK_HOOKS = ("onTaskPending", "onTaskSubmit", "onTaskStart", "onTaskComplete", "onTaskCached")

DATA_MODELS: dict[str, type[_Data]] = {
    "nextflow.onFlowCreate": NextflowFlowCreate,
    "nextflow.onFlowBegin": NextflowFlowBegin,
    "nextflow.onFlowComplete": NextflowFlowComplete,
    "nextflow.onFlowError": NextflowTask,
    "nextflow.params": NextflowParams,
    "nextflow.onProcessCreate": NextflowProcess,
    "nextflow.onProcessTerminate": NextflowProcess,
    **{f"nextflow.{hook}": NextflowTask for hook in _TASK_HOOKS},
    "nextflow.onFilePublish": NextflowFilePublish,
    "snakemake.log": SnakemakeLog,
    "snakemake.workflow_started": SnakemakeWorkflowStarted,
    "snakemake.config": SnakemakeConfig,
    "snakemake.run_info": SnakemakeRunInfo,
    "snakemake.resources_info": SnakemakeResourcesInfo,
    "snakemake.rulegraph": SnakemakeRulegraph,
    "snakemake.job_info": SnakemakeJobInfo,
    "snakemake.job_started": SnakemakeJobStarted,
    "snakemake.job_finished": SnakemakeJobFinished,
    "snakemake.job_error": SnakemakeJobError,
    "snakemake.slurm_submitted": SnakemakeSlurmSubmitted,
    "snakemake.temp_removed": SnakemakeOutputPath,
    "snakemake.protected": SnakemakeOutputPath,
    "snakemake.dag_updated": SnakemakeDagUpdated,
    "snakemake.shellcmd": SnakemakeShellcmd,
    "snakemake.progress": SnakemakeProgress,
    "snakemake.error": SnakemakeError,
}


def parse_data(event: SpoolEvent) -> BaseModel:
    """Return the allow-listed model of the event's data; raise `UnknownEventType`."""
    model = DATA_MODELS.get(event.type)
    if model is None:
        raise UnknownEventType(event.type)
    return model.model_validate(event.data)

"""What the runner hands to the server; the runner never imports the server (architecture §6)."""

import re
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Protocol, TypeVar

from spectio.environments import (
    ConfigLayer,
    DefaultResources,
    LocalValues,
    ProcessOverrides,
    SetResources,
    SlurmValues,
)
from spectio.runner.observed import ObservedRun
from spectio_sdk.events import SpoolEvent
from spectio_sdk.targets import RunTarget


@dataclass(frozen=True)
class SpoolBatch:
    """One read of a launch's spool; the caller stores all three in one transaction.

    `cursor` maps a spool file name to the bytes read from it, or to `REFUSED` for a file that
    is never read again and whose drop is counted. Keys that start with "#" are the reader's own:
    the hash of a name outside the grammar (`REFUSED`), and `EXCESS`. `drops` counts what this
    read dropped, by reason (api §14.1).
    """

    events: list[SpoolEvent]
    cursor: dict[str, int]
    drops: Counter[str]


REFUSED = -1  # a cursor offset: the file is never read, and its drop is counted
EXCESS = "#excess"  # a cursor key: the most names found with no slot, already counted
# A samplesheet the launch form edited as a table (next-wave T4): written into the launch
# directory under this name, its parameter pointing at it; all of one launch's at most this much.
SHEET_FILE = re.compile(r"samplesheet(-[A-Za-z_][A-Za-z0-9_.-]{0,127})?\.csv")
MAX_SHEET_BYTES = 1048576


def sheet_file(param: str, alone: bool) -> str:
    """The name a samplesheet is written as: `samplesheet.csv`, or one per parameter."""
    return "samplesheet.csv" if alone else f"samplesheet-{param}.csv"


@dataclass(frozen=True)
class Failure:
    """Why a run failed: `runs.failure` (api §7). `class_` is a `failure_class` (api §7)."""

    class_: str
    message: str
    task_id: str | None = None


# The launcher's states of a head; never the engine's `succeeded` / `failed` (CR-P3T04-01).
HeadState = Literal["starting", "running", "exited", "unknown"]


@dataclass(frozen=True)
class HeadReport:
    """What the runner saw of a launch's head process (schedulers §3.1.1, P1 Assumption 15).

    `state` is the head's own state as the launcher sees it (`running` while it lives);
    `ended` is true once it has exited. `failure` is set when the launch could not start, or the
    head ended with no terminal engine event: the runner decides the class (`launch_error`,
    `engine_missing`, `engine_version`, `head_lost`, `engine_fault`). A Snakemake head never
    writes a terminal engine event: for a Snakemake launch the runner reports the exit code,
    setting `engine_fault` with the end of the head's output when it exited non-zero — the
    projector quotes it only when no job started (#352) — and `head_lost` when the exit code is
    unknown. The projector lets a known exit code win over `head_lost` / `engine_fault`
    (CR-P3T05-01). `output_tail` is the end of the head's output of a Nextflow head that ended
    on its engine's own end event with a non-zero exit code: the projector quotes it when the
    run then failed with no culprit task and no engine message (T1, 2026-12-08).
    """

    state: HeadState
    native_id: str | None
    node: str | None
    exit_code: int | None
    ended: bool
    failure: Failure | None
    output_tail: str | None = None
    step: str | None = None  # the head's current step, a code of `.spectio/head.step`


Engine = Literal["nextflow", "snakemake"]


@dataclass(frozen=True)
class ResumeSource:
    """Where a Resume runs (P1 Task 30; api §5.1 note 2026-10-28; dev-env §15.3 req. 16): the
    parent's launch and work directories, the device and inode the runner found the launch
    directory at, the parent's Nextflow session (None: `-resume` with no ID), and whether
    Snakemake's `--unlock` runs first (the parent's head is proven gone)."""

    launch_dir: Path
    work_dir: Path
    device: int
    inode: int
    engine_session_id: str | None = None
    unlock: bool = False


@dataclass(frozen=True)
class ExtraFile:
    """The run's extra config file (api §5.7): its bytes, kept in `.spectio/` as `kept_as`
    once they match `sha256`. `text` is None where only the name is needed (the copied
    command), or once the launch command is answered (`sink.ack`)."""

    kept_as: str
    sha256: str
    text: str | None = None


@dataclass(frozen=True)
class LaunchSpec:
    """One launch of a run, as the head script runs it (P1 Task 9, Assumption 13).

    `engine_cmd` is a shell command from `spectio.toml` (the user's own); every other value is
    quoted or written to a file, never read as shell words. `environment` names the run's
    environment, and `slurm` (on the SLURM executor) or `local` (its caps, None for none) are
    its values (FU-P3-86c, api §5.4); `slurm` is None on the local executor. `env` holds extra
    variables for the engine, set after the login profile. `default_resources` and
    `config_file` are the run's own (api §5.7).
    `launch_dir` holds the launch's `.spectio/`; the engine runs there too, except for a Resume,
    which runs in `resume_of`'s directories. `target` limits the run to one module or one rule
    (api §5.10); a registry module's `location` is its name, every other one a directory.
    `slurm_accounting` is the site's accounting as `site_accounting` found it (FU-P3-106b),
    None when unknown or not a SLURM Snakemake launch. `software` and `apptainer_args` are the
    environment's Snakemake software deployment (inbox #161), and `software_cache` the directory
    the conda environments and Apptainer images are kept in, shared by the runs
    (`config.software_cache_dir`); `image_cache` is the per-user Apptainer image cache
    (`config.image_cache_dir`). `main_script` is a Nextflow entry script other than `main.nf`
    (#351). `config_layers` are the run's config layers, weakest first (api §5.14): each one with
    text is written into `.spectio/`, and the engine gets each in order.
    """

    run_id: str
    launch_n: int
    engine: Engine
    engine_cmd: str
    location: Path
    launch_dir: Path
    work_dir: Path
    profiles: list[str] = field(default_factory=list)
    params: dict[str, Any] = field(default_factory=dict)
    environment: str | None = None
    slurm: SlurmValues | None = None
    local: LocalValues | None = None
    default_time_min: int | None = None  # used only where nothing else sets a time (§5.4)
    env: dict[str, str] = field(default_factory=dict)
    nxf_opts: str | None = None
    # [engines] nextflow_task_metrics: on, the head script exports nothing; off, it exports
    # SPECTIO_TASK_METRICS=false, which turns nf-spectio's enableMetrics() off.
    task_metrics: bool = True
    nxf_syntax_parser: str | None = None  # `v1` or `v2`, as NXF_SYNTAX_PARSER (#368)
    extra_args: list[str] = field(default_factory=list)
    resume_of: ResumeSource | None = None
    target: RunTarget | None = None
    default_resources: DefaultResources | None = None
    set_resources: SetResources | None = None  # a Snakemake rule's own values (api §5.7)
    process_overrides: ProcessOverrides | None = None  # a Nextflow process's own values
    config_file: ExtraFile | None = None
    slurm_accounting: bool | None = None
    engine_version: str | None = None  # what `engine_cmd` reports; None: unknown
    software: list[str] = field(default_factory=list)
    apptainer_args: str = ""
    site_env: dict[str, str] = field(default_factory=dict)  # the environment's `env` (cli §7.6)
    main_script: str | None = None
    workdir: str | None = None
    params_file: str | None = None
    workflow_profile: str | None = None  # a test scenario (api §5.6, 2026-12-08)
    # Snakemake: `name==version` packages installed beside the engine (`runner.enginepkgs`)
    engine_packages: tuple[str, ...] = ()
    targets: tuple[str, ...] = ()
    software_cache: Path | None = None
    image_cache: Path | None = None  # the per-user Apptainer image cache
    config_layers: tuple[ConfigLayer, ...] = ()
    # the samplesheets the form edited, (file, text): written into `launch_dir` (`SHEET_FILE`)
    sheets: tuple[tuple[str, str], ...] = ()
    # the process globs of the stages after a gate, which this launch does not run (T12)
    skip: tuple[str, ...] = ()

    @property
    def engine_dir(self) -> Path:
        """The directory the engine runs in."""
        return self.launch_dir if self.resume_of is None else self.resume_of.launch_dir

    @property
    def engine_work_dir(self) -> Path:
        return self.work_dir if self.resume_of is None else self.resume_of.work_dir


@dataclass(frozen=True)
class TerminalHead:
    """The head of a run started from a terminal, from its pointer (architecture §13.8): the
    PID check only, on its host and boot; no launcher ever sees it (req. 12, No signal)."""

    host: str
    pid: int
    start: str
    boot_id: str


@dataclass(frozen=True)
class LaunchRef:
    """A launch the runner watches: a `launches` row (api §7). `native_id` is the head's id as
    the launcher gave it, None until the head is started. `terminal` is set for a run started
    from a terminal (`cli-observed`), whose `launch_dir` is its pointer's, and `native_id` None.
    `engine_ended` is true once a Nextflow launch's own end event (`onFlowComplete`) is
    ingested: its head's end is then reported after one last spool read, with no grace."""

    launch_id: str
    run_id: str
    launch_n: int
    engine: Engine
    launch_dir: Path
    native_id: str | None = None
    terminal: TerminalHead | None = None
    engine_ended: bool = False


@dataclass(frozen=True)
class Command:
    """A leased `runner_commands` row (api §7): `launch` or `cancel` in 0.0.1. A `launch`
    payload is `{location, profiles, params}`; the engine is the launch's."""

    id: str
    kind: str
    launch: LaunchRef
    payload: dict[str, Any] = field(default_factory=dict)


class RunnerSink(Protocol):
    """What the runner loop reads and writes; the server implements it through its `Writer`,
    so that the runner never imports the server (architecture §6)."""

    def lease_commands(self) -> list[Command]: ...
    def ack(self, command_id: str, ok: bool, detail: str | None) -> None: ...
    def active_launches(self) -> list[LaunchRef]: ...
    def cursor(self, launch_id: str) -> dict[str, int]: ...
    def ingest(self, launch_id: str, batch: SpoolBatch) -> None: ...
    def head_report(self, launch_id: str, report: HeadReport) -> None: ...
    def add_observed(self, run: ObservedRun) -> bool:
        """Add a run started from a terminal, unless the index has it; True when the index
        holds it as an ended `cli-observed` run (its pointer then moves to `ended/`)."""
        ...


T = TypeVar("T")


class Stalled(Exception):
    """The file system did not answer in time, or every file reader is waiting."""


class FileRunner(Protocol):
    """Runs a whole file-system job with a timeout: the server's `FilePool`. Raises `Stalled`
    when it does not answer in time (SEC-P3T25-01)."""

    def run(self, fn: Callable[[], T], timeout_s: float) -> T: ...


class Launcher(Protocol):
    """Starts and watches heads (schedulers §3.1.1): `LocalLauncher`, and `TmuxLauncher` on a
    SLURM login node (P1 Task 10)."""

    def submit(self, spec: LaunchSpec) -> str: ...
    def poll(self, ids: list[str]) -> dict[str, HeadReport]: ...
    def cancel(self, native_id: str, grace_s: int = 60) -> None: ...
    def adopt(self, launch: LaunchRef) -> HeadReport: ...
    def forget(self, ids: Iterable[str]) -> None:
        """Drop what is held for these heads: their launches are no longer active."""
        ...

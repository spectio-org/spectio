"""Run directories: `<runs_root>/<run_id>/{.spectio/run.json, launch/.spectio/…, work}` (P1 Task 9,
Assumption 21).

Below the runs root, each directory is created 0700 and opened one path component at a time
with O_NOFOLLOW; it must be a real directory of the user with no group or other bits, and the
runs root must be the user's and not writable by group or others (dev-env §15.3 req. 10). Files
are opened relative to the checked descriptor, with O_NOFOLLOW, and the small ones read back
are size-capped and parsed strictly. The run ID, and so every path, is derived and checked,
never read from a file.
"""

import errno
import os
import re
import shutil
import stat
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    TypeAdapter,
)

from spectio.fsmodes import write_file as write_file  # its home before P1 Task 15
from spectio.locations import check_pipeline_path
from spectio.refs import ExternalRef, ExternalRefs
from spectio_sdk.targets import RunTarget

RUN_ID = re.compile(r"run_[0-7][0-9A-HJKMNP-TV-Z]{25}")  # a ULID with its prefix (api §7)
_REFS: TypeAdapter[list[ExternalRef]] = TypeAdapter(ExternalRefs)
MAX_REFS_FILE = 4 * 1048576  # 1000 references with the longest names, twice over
MAX_SMALL_FILE = 1048576  # a manifest, PID, exit or marker file is never larger
# A Nextflow entry script other than `main.nf` (#351): a bare file name at the pipeline's root
MAIN_SCRIPT = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]*\.nf")
MAX_TARGETS = 32  # file targets of a Snakemake test scenario (api §5.6, 2026-12-08)


def _entry_script(value: str) -> str:
    """A run's entry script: a MAIN_SCRIPT name, or a Snakefile by its path inside the pipeline
    (T1 issue 2)."""
    return value if MAIN_SCRIPT.fullmatch(value) else check_pipeline_path(value)


InPipeline = Annotated[str, AfterValidator(check_pipeline_path)]
EntryScript = Annotated[str, AfterValidator(_entry_script)]
# Snakemake file targets (api §5.6, 2026-12-08): paths of the same rule, so never an option
Targets = Annotated[list[InPipeline], Field(max_length=MAX_TARGETS)]

# A runs directory is on a nearly full disk when its file system has less than 10 GiB free, or
# is 90% used with less than 1 TiB free (FU-P3-74). The percentage catches a large shared file
# system that other people fill, as the EMBL /home was, 97% used (login-node audit 2026-11-08
# §6); the 1 TiB spare keeps a huge file system that is merely mostly used quiet, as the EMBL
# /scratch was, 93% used with 86 TiB free (2026-11-24); the floor catches a small disk whose
# percentage still looks fine, since one run's work directory can take GiBs.
FULL_PCT = 90
MIN_FREE = 10 * 2**30
MIN_FREE_IF_FULL = 2**40  # the free space that makes a FULL_PCT-used file system fine
_RUNS_ROOT_FIX = (
    "point SPECTIO_RUNS_ROOT (runs_root in spectio.toml, spectio init --runs-root) at a larger "
    "scratch or group file system"
)

_DIR_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


@dataclass(frozen=True)
class RunPaths:
    run_dir: Path
    launch_dir: Path
    work_dir: Path


class Workflow(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    location: str
    revision: str | None = None
    engine: Literal["nextflow", "snakemake"]
    # The Nextflow entry script, run by its path in the pipeline directory (#351), or the
    # Snakefile's path in the pipeline (T1 issue 2); None: `main.nf`, or Snakemake's own
    main_script: EntryScript | None = None
    # Snakemake (T1 issue 1): the pipeline directory the launch directory mirrors (`.test`),
    # and the pipeline's own config file, given to the engine first (api §5.6)
    workdir: InPipeline | None = None
    params_file: InPipeline | None = None
    # Snakemake, a test scenario (api §5.6, 2026-12-08): the scenario's workflow profile, a
    # directory of the pipeline, and its file targets
    workflow_profile: InPipeline | None = None
    targets: Targets | None = None
    # Nextflow: this launch's parser, over `[engines] nxf_syntax_parser` (api §5.6)
    nxf_syntax_parser: Literal["v1", "v2"] | None = None


class RunManifest(BaseModel):
    """`.spectio/run.json`: what the index is rebuilt from (Assumption 21)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    run_id: str = Field(pattern=rf"^{RUN_ID.pattern}$")
    name: str
    workflow: Workflow
    params: dict[str, JsonValue]
    profiles: list[str]
    created_at: AwareDatetime
    # A Resume's parent (P1 Task 30): the child runs in its lineage's directories
    parent_run_id: str | None = Field(None, pattern=rf"^{RUN_ID.pattern}$")
    # The run's environment as resolved at launch (FU-P3-86a, api §5.4): read at rebuild with
    # the validators of `spectio.environments`, so a bad one makes it `not_readable`, not the
    # run unreadable; none before FU-P3-86 (`not_recorded`).
    environment: dict[str, JsonValue] | None = None
    # One module or one rule (api §5.10, #161); None: the whole pipeline.
    target: RunTarget | None = None
    # The launch's `default_resources` and `config_file` (FU-P3-110a, api §5.7): read at rebuild
    # with the routes' validators, so a bad one is `not_readable` for that field only.
    default_resources: dict[str, JsonValue] | None = None
    config_file: dict[str, JsonValue] | None = None
    # The launch's per-rule and per-process values (api §5.7): kept so a Resume sends them again;
    # read at rebuild with the routes' validators, so a bad one reads as none.
    set_resources: dict[str, JsonValue] | None = None
    process_overrides: dict[str, JsonValue] | None = None
    external_refs: ExternalRefs = Field(default_factory=list)  # records of other tools (api §7)
    # The commit the run executed (G5-RUN-COMMIT, api §5.17): kept so a rebuild restores it;
    # read at rebuild with the routes' rule, so a bad one reads as none.
    commit: JsonValue | None = None


def run_paths(runs_root: Path, run_id: str) -> RunPaths:
    if not RUN_ID.fullmatch(run_id):
        raise ValueError(f"{run_id!r} is not a run ID")
    run_dir = runs_root / run_id
    return RunPaths(run_dir, run_dir / "launch", run_dir / "work")


def open_private(root: Path, parts: Sequence[str], create: bool = False) -> int:
    """A descriptor on `root/parts…`, each part a private directory of the user, created 0700
    when `create`. `root` must be the user's and not writable by others. Raises
    PermissionError for a directory that is not private, OSError for a symlink or a file."""
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY)  # the configured root, as given
    try:
        st = os.fstat(fd)
        if st.st_uid != os.geteuid() or st.st_mode & (stat.S_IWGRP | stat.S_IWOTH):
            raise PermissionError(f"runs root {root}: not the user's, or writable by others")
        for part in parts:
            if not part or "/" in part or part in (".", ".."):
                raise ValueError(f"{part!r} is not one path component")
            if create:
                try:
                    os.mkdir(part, 0o700, dir_fd=fd)
                except FileExistsError:
                    pass
            child = os.open(part, _DIR_FLAGS, dir_fd=fd)
            os.close(fd)
            fd = child
            st = os.fstat(fd)
            if st.st_uid != os.geteuid() or st.st_mode & 0o077:
                raise PermissionError(f"{part}: not a private directory of this user (req. 10)")
    except BaseException:
        os.close(fd)
        raise
    return fd


@contextmanager
def private_dir(root: Path, *parts: str, create: bool = False) -> Iterator[int]:
    fd = open_private(root, parts, create)
    try:
        yield fd
    finally:
        os.close(fd)


def make_run_dirs(runs_root: Path, run_id: str) -> RunPaths:
    """Create the run's directories, and the launch's `.spectio/events`, 0700 (SEC-P3T3-09)."""
    paths = run_paths(runs_root, run_id)
    for parts in ((run_id, "launch", ".spectio", "events"), (run_id, "work")):
        os.close(open_private(runs_root, parts, create=True))
    return paths


def runs_disk(runs_root: Path) -> tuple[str, str]:
    """`ok` or `warn`, and a detail, for the free space of the file system that holds
    `runs_root`, or its nearest existing parent before it is created; never raises. The used
    percentage is rounded up, as `df` shows it."""
    try:
        measured = next(p for p in (runs_root, *runs_root.parents) if p.is_dir())
        usage = shutil.disk_usage(measured)
    except OSError as exc:
        return "warn", f"cannot measure the free space of {runs_root}: {exc}"
    pct = -(-100 * usage.used // ((usage.used + usage.free) or 1))  # integer ceiling
    space = f"{usage.free / 2**30:.1f} GiB free, {pct}% used"
    nearly_full = usage.free < MIN_FREE or (pct >= FULL_PCT and usage.free < MIN_FREE_IF_FULL)
    if not nearly_full:
        return "ok", f"{space} at {measured}"
    where = (
        f"{runs_root}"
        if measured == runs_root
        else f"{runs_root} (not created yet, measured at {measured})"
    )
    return "warn", f"{where} is on a nearly full file system ({space}): {_RUNS_ROOT_FIX}"


def check_launch_dir(runs_root: Path, run_id: str, launch_dir: Path) -> None:
    """Refuse a launch directory that is not the run's, or whose path is not private."""
    if launch_dir != run_paths(runs_root, run_id).launch_dir:
        raise PermissionError(f"{launch_dir} is not the launch directory of {run_id}")
    os.close(open_private(runs_root, (run_id, "launch")))


def read_small(dir_fd: int, name: str, cap: int = MAX_SMALL_FILE) -> bytes | None:
    """The bytes of a regular file of the user that others cannot write, or None when missing.
    Raises PermissionError when it is refused, ValueError when larger than `cap`."""
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dir_fd)
    except FileNotFoundError:
        return None
    except OSError as exc:
        if exc.errno == errno.ELOOP:
            raise PermissionError(f"{name} is a symlink") from exc
        raise
    with os.fdopen(fd, "rb") as f:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_uid != os.geteuid():
            raise PermissionError(f"{name}: not a regular file of this user")
        if st.st_mode & (stat.S_IWGRP | stat.S_IWOTH):
            raise PermissionError(f"{name}: writable by others")
        data = f.read(cap + 1)
    if len(data) > cap:
        raise ValueError(f"{name} is larger than {cap} bytes")
    return data


def write_run_manifest(run_dir: Path, manifest: RunManifest) -> None:
    """Write `<run_dir>/.spectio/run.json` (P1 Tasks 17 and 30 call it when the run is created)."""
    if run_dir.name != manifest.run_id:
        raise ValueError(f"the run ID {manifest.run_id} is not the directory's name")
    run_paths(run_dir.parent, manifest.run_id)
    with private_dir(run_dir.parent, manifest.run_id, ".spectio", create=True) as fd:
        write_file(fd, "run.json", manifest.model_dump_json().encode())


def read_run_manifest(run_dir: Path) -> RunManifest:
    """The manifest, parsed strictly; its run ID must be the directory's name (req. 10)."""
    run_paths(run_dir.parent, run_dir.name)
    with private_dir(run_dir.parent, run_dir.name, ".spectio") as fd:
        data = read_small(fd, "run.json")
    if data is None:
        raise FileNotFoundError(f"{run_dir}/.spectio/run.json")
    manifest = RunManifest.model_validate_json(data, strict=True)
    if manifest.run_id != run_dir.name:
        raise ValueError(f"the manifest's run ID {manifest.run_id} is not {run_dir.name}")
    return manifest


def write_refs(run_dir: Path, refs: list[ExternalRef]) -> None:
    """Write `.spectio/refs.json`: every reference of the run, those of its manifest too, once
    one was added after the launch. The manifest itself stays as the launch wrote it."""
    run_paths(run_dir.parent, run_dir.name)
    with private_dir(run_dir.parent, run_dir.name, ".spectio") as fd:
        write_file(fd, "refs.json", _REFS.dump_json(refs))


def read_refs(run_dir: Path) -> list[ExternalRef] | None:
    """What `write_refs` wrote; None when nothing was added after the launch."""
    run_paths(run_dir.parent, run_dir.name)
    with private_dir(run_dir.parent, run_dir.name, ".spectio") as fd:
        data = read_small(fd, "refs.json", cap=MAX_REFS_FILE)
    return None if data is None else _REFS.validate_json(data)

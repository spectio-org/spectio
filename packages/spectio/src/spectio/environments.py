"""Environments as typed data (FU-P3-86a; api §5.4; dev-env §15.3 req. 18).

One strict model, shared by the routes, the runner and the index rebuild: every field is a name
of a closed character set, matched in full, or an integer in bounds, with strict types (no
`true`, `"5"` or `5.0` for an integer). The built-ins come from `Settings`: `local` always,
`slurm` on a server set up with SLURM.

A run keeps its own snapshot, `{name, label, executor, slurm, local, software,
apptainer_args, env, compute, execution_profile, config_layers}` (the last two from #408 and §5.14;
`config_layers` only when the launch had config layers), in its manifest and in
`runs.environment` with a `state`; every per-run decision reads that column, never
`settings.executor` or an `environments` row (SEC-PRE-FU86-R1-01).
"""

import re
import unicodedata
from dataclasses import dataclass
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, ValidationError, model_validator

from spectio.config import Settings, SlurmName
from spectio.locations import MAX_LOCATION

PROFILE = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}")  # never a path, a comma or an option
NAME = re.compile(r"[a-z][a-z0-9-]{0,31}")
RESERVED = frozenset({"local", "slurm", "new"})  # the built-ins, and the screen route `new`
# Controls, format characters (the bidi overrides among them), separators, unassigned and
# private-use code points: a label is shown as text, and none of these reads as text.
_NOT_TEXT = frozenset({"Cc", "Cf", "Cn", "Co", "Cs", "Zl", "Zp"})
NO_SLURM = "This server was set up with spectio init --local: it has no SLURM"
LOCAL_CAPS = {"cpus": 2, "mem_mib": 8192}  # the built-in `local` on a login node (audit §7)
# The software a Snakemake launch deploys with (inbox #161), each named at most once, in the
# user's order. A Nextflow environment keeps the field; its profiles own its software.
SOFTWARE_TOOLS = ("conda", "apptainer")
MAX_APPTAINER_ARGS = 500
APPTAINER_WORDS = re.compile(r"[A-Za-z0-9_./:,=@+% -]*")
# The compute environment's own variables for the engine (cli §7.6 row 6): Apptainer's
# `APPTAINERENV_*` pass-through only, never `PATH` or `LD_*`; the head script exports each value
# shell-quoted, and the key is the only part that reaches the script unquoted.
ENV_KEY = re.compile(r"APPTAINERENV_[A-Z][A-Z0-9_]*")
MAX_ENV = 16
MAX_ENV_VALUE = 1024
# A node constraint and a generic resource (#401): no space, quote, backslash, `$` or `~`, since
# Snakemake evaluates its resource values (SEC-PRE-FU86-01); the constraint keeps SLURM's operators.
CONSTRAINT = re.compile(r"[A-Za-z0-9_.=:,&|!*\[\]()-]{1,200}")
GRES = re.compile(r"[A-Za-z0-9_.:,=-]{1,100}")
SnapshotState = Literal["recorded", "not_recorded", "not_readable"]


def _name(value: str) -> str:
    if not NAME.fullmatch(value):
        raise ValueError(f"{value[:40]!r} is not an environment name")
    return value


def _profile(value: str) -> str:
    if not PROFILE.fullmatch(value):
        raise ValueError(f"{value[:70]!r} is not a profile name")
    return value


def _label(value: str) -> str:
    if not 1 <= len(value) <= 80 or any(unicodedata.category(c) in _NOT_TEXT for c in value):
        raise ValueError("a label is 1 to 80 characters, with no control or format character")
    return value


def _software(values: list[str]) -> list[str]:
    if len(set(values)) != len(values):
        raise ValueError(f"software names a tool twice: {values[:5]}")
    return values


def _apptainer_args(value: str) -> str:
    """At most MAX_APPTAINER_ARGS characters of APPTAINER_WORDS only (SEC-362-01): Snakemake
    pastes the value unquoted into the shell command of every container job
    (`deployment/singularity.py` `shellcmd`, 9.27.1), so a quote, `;`, `$`, a backtick or a
    control character would become shell syntax there."""
    if len(value) > MAX_APPTAINER_ARGS or not APPTAINER_WORDS.fullmatch(value):
        raise ValueError(
            f"the Apptainer arguments are at most {MAX_APPTAINER_ARGS} characters of letters,"
            " digits, spaces and _ . / : , = @ + % -"
        )
    return value


def env_value(key: str, value: str) -> str:
    """One `env` entry, checked as the model does and again by the head script."""
    if not ENV_KEY.fullmatch(key):
        raise ValueError(f"{key[:40]!r} is not an APPTAINERENV_ variable name (A-Z, 0-9, _)")
    if len(value) > MAX_ENV_VALUE or any(unicodedata.category(c) in _NOT_TEXT for c in value):
        raise ValueError(
            f"the value of {key} is at most {MAX_ENV_VALUE} characters, with no control character"
        )
    return value


def _env(values: dict[str, str]) -> dict[str, str]:
    if len(values) > MAX_ENV:
        raise ValueError(f"env holds at most {MAX_ENV} variables")
    for key, value in values.items():
        env_value(key, value)
    return values


def _constraint(value: str) -> str:
    if not CONSTRAINT.fullmatch(value):
        raise ValueError(
            "a constraint is at most 200 characters of letters, digits and _.=:,&|!*[]()-"
        )
    return value


def _gres(value: str) -> str:
    if not GRES.fullmatch(value):
        raise ValueError("gres is at most 100 characters of letters, digits and _.:,=-")
    return value


Name = Annotated[str, AfterValidator(_name)]
Label = Annotated[str, AfterValidator(_label)]
ProfileName = Annotated[str, AfterValidator(_profile)]
MemMib = Annotated[int, Field(ge=1, le=4_194_304)]
Software = Annotated[list[Literal["conda", "apptainer"]], AfterValidator(_software)]
ApptainerArgs = Annotated[str, AfterValidator(_apptainer_args)]
Env = Annotated[dict[str, str], AfterValidator(_env)]
Constraint = Annotated[str, AfterValidator(_constraint)]
Gres = Annotated[str, AfterValidator(_gres)]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class SlurmValues(_Strict):
    partition: SlurmName | None = None
    account: SlurmName | None = None
    time_min: Annotated[int, Field(ge=1, le=43_200)] | None = None
    mem_mib: MemMib | None = None
    constraint: Constraint | None = None  # `--constraint`: node features (#401)
    gres: Gres | None = None  # `--gres`: generic resources, such as `gpu:H100:1` (#401)


class LocalValues(_Strict):
    """The most the tasks may request at once; the user's cgroup stays the only hard cap."""

    cpus: Annotated[int, Field(ge=1, le=256)] | None = None
    mem_mib: MemMib | None = None


class DefaultResources(_Strict):
    """A run's `default_resources` (api §5.7), in the units of §5.4."""

    cpus: Annotated[int, Field(ge=1, le=256)] | None = None
    mem_mib: MemMib | None = None
    time_min: Annotated[int, Field(ge=1, le=43_200)] | None = None


class RuleResources(_Strict):
    """One Snakemake rule's own values in `set_resources` (api §5.7), in the units of §5.4."""

    mem_mib: MemMib | None = None
    time_min: Annotated[int, Field(ge=1, le=43_200)] | None = None


RULE_NAME = r"^[A-Za-z_][A-Za-z0-9_]{0,127}$"
SetResources = Annotated[
    dict[Annotated[str, Field(pattern=RULE_NAME)], RuleResources], Field(max_length=200)
]


class ProcessResources(_Strict):
    """One Nextflow process selector's own values in `process_overrides` (api §5.7), in the
    units of §5.4."""

    cpus: Annotated[int, Field(ge=1, le=256)] | None = None
    mem_mib: MemMib | None = None
    time_min: Annotated[int, Field(ge=1, le=43_200)] | None = None


# a `withName` selector: names, globs, `|` and `!` of Nextflow's own syntax; no quote, space,
# backslash or bracket (it is written into a config file, api §5.7)
PROCESS_SELECTOR = r"^[A-Za-z0-9_:.*|!-]{1,200}$"
ProcessOverrides = Annotated[
    dict[Annotated[str, Field(pattern=PROCESS_SELECTOR)], ProcessResources],
    Field(max_length=200),
]


class Profiles(_Strict):
    nextflow: ProfileName | None = None
    snakemake: ProfileName | None = None


# api §5.14: one config layer's text, at most, in UTF-8 bytes (as configlayers.MAX_TEXT).
MAX_LAYER_TEXT = 64 * 1024


class ConfigLayer(_Strict):
    """One config layer of a run's snapshot (api §5.14), weakest first: `0-spectio` (generated),
    `1-engine` (the compute admins' engine settings), `2-run-settings` (the pipeline owners'
    variant) and `3-this-run` (the launch's text). `file` is the name the runner keeps it as in
    `.spectio/`; `text` is what the engine gets, with its `sha`. An engine settings layer of
    mode `path` also carries the cluster `path`; when the server could not read it, `text` and
    `sha` are null and the runner reads the path itself at launch."""

    id: Literal["0-spectio", "1-engine", "2-run-settings", "3-this-run"]
    file: str = Field(max_length=MAX_LOCATION)
    text: str | None = None
    path: Annotated[str, Field(max_length=MAX_LOCATION)] | None = None
    sha: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")] | None = None

    @model_validator(mode="after")
    def _one_place(self) -> "ConfigLayer":
        if self.file not in (f"{self.id}.config", f"profiles/{self.id}/config.yaml"):
            raise ValueError("file is not this layer's name")
        if (self.text is None) != (self.sha is None):
            raise ValueError("a layer without text has no sha, and one with text has its sha")
        if self.text is None and self.path is None:
            raise ValueError("a layer without text records the path it is read from")
        if self.text is not None:
            if len(self.text.encode()) > MAX_LAYER_TEXT:
                raise ValueError(f"a layer's text is at most {MAX_LAYER_TEXT // 1024} KiB")
            if any(unicodedata.category(c) in _NOT_TEXT for c in self.text if c not in "\n\t"):
                raise ValueError("a layer's text has no control or format character")
        if self.path is not None and not self.path.startswith("/"):
            raise ValueError("a path on the cluster is absolute")
        return self


class Snapshot(_Strict):
    """What a run ran with: its manifest's `environment`, and `runs.environment` less `state`.

    `software` and `apptainer_args` are what a Snakemake launch deploys with (inbox #161); the
    default deploys with both tools; an environment written before the field gets that default.
    `software_auto` says no one chose `software` (neither the compute nor the profile): the
    runner then deploys with those of its tools it finds on the login shell's PATH
    (`found_software`), so a launch never requires a tool the machine does not have (minikube,
    2026-12-07: "Error running conda info")."""

    name: Name
    label: Label | None = None
    executor: Literal["local", "slurm"]
    slurm: SlurmValues | None = None
    local: LocalValues | None = None
    software: Software = ["conda", "apptainer"]
    software_auto: bool = False
    apptainer_args: ApptainerArgs = ""
    # `APPTAINERENV_*` variables the head script exports before the engine (cli §7.6 row 6)
    env: Env = {}
    # the compute and execution profile it was built from (#408); null before, and for a run
    # started from an environment of the old file
    compute: Name | None = None
    execution_profile: Name | None = None
    # The run's config layers, weakest first (api §5.14); null when the launch had none, as a
    # run recorded before the layers did. The files a by-hand rerun passes to the engine.
    config_layers: list[ConfigLayer] | None = None

    @model_validator(mode="after")
    def _one_executor(self) -> "Snapshot":
        if self.slurm is not None and self.executor != "slurm":
            raise ValueError("slurm values need executor slurm")
        if self.local is not None and self.executor != "local":
            raise ValueError("local values need executor local")
        return self

    def model_dump(self, **kwargs: Any) -> dict[str, Any]:
        """The snapshot as the manifest, `runs.environment` and the launch command keep it:
        `config_layers` only when the run has layers, so an old run and a launch without any
        read and write exactly as before (api §5.14)."""
        found = super().model_dump(**kwargs)
        if found.get("config_layers") is None:
            found.pop("config_layers", None)
        if not found.get("env", True):  # an environment without values reads as before
            found.pop("env", None)
        if not found.get("software_auto", True):  # a chosen software reads as before
            found.pop("software_auto", None)
        return found


class Environment(Snapshot):
    """A definition: a snapshot's fields and the default profile of each engine."""

    profiles: Profiles = Profiles()


@dataclass(frozen=True)
class Builtin:
    environment: Environment
    usable: bool = True
    unusable_reason: str | None = None


def builtins(settings: Settings) -> list[Builtin]:
    """`slurm` (on a server set up with SLURM), then `local`, from `settings`."""
    if settings.executor != "slurm":
        return [Builtin(Environment(name="local", label="This machine", executor="local"))]
    local = Environment(
        name="local", label="Login node", executor="local", local=LocalValues(**LOCAL_CAPS)
    )
    return [_slurm(settings), Builtin(local)]


def _slurm(settings: Settings) -> Builtin:
    """Its `[slurm]` partition and account; a value that is not a SLURM name (UX-PRE-FU86-R1-23)
    makes it unusable."""
    label = "SLURM (from spectio init)"
    try:
        values = SlurmValues(partition=settings.slurm.partition, account=settings.slurm.account)
    except ValidationError as exc:  # only a hand-built Settings: SlurmOpts checks each value
        key = next(str(e["loc"][0]) for e in exc.errors())
        reason = f"{key} in spectio.toml is not a valid name: run spectio init"
        empty = Environment(name="slurm", label=label, executor="slurm", slurm=SlurmValues())
        return Builtin(empty, False, reason)
    return Builtin(Environment(name="slurm", label=label, executor="slurm", slurm=values))


def server_builtin(settings: Settings) -> Builtin:
    """The built-in of the server's own kind: the default environment."""
    return next(b for b in builtins(settings) if b.environment.name == settings.executor)


def snapshot(env: Snapshot) -> dict[str, Any]:
    """The manifest's `environment`: the run's values as resolved, without the profiles. An
    environment that does not set `software` leaves it to the runner (`software_auto`)."""
    found = env.model_dump(exclude={"profiles"})
    if "software" not in env.model_fields_set:
        found["software_auto"] = True
    return Snapshot.model_validate(found).model_dump(mode="json")


# What each deployment method runs: Snakemake's conda method calls `conda info` (the minikube
# error of 2026-12-07); its Apptainer method calls `apptainer` **[to be validated]**.
SOFTWARE_COMMANDS = {"conda": "conda", "apptainer": "apptainer"}


def found_software(software: list[str], found: dict[str, str | None]) -> list[str]:
    """Those of `software` whose command `found` has a path for (`loginshell.which`)."""
    return [tool for tool in software if found.get(SOFTWARE_COMMANDS.get(tool, tool))]


_UNKNOWN = dict.fromkeys(
    (
        "name",
        "label",
        "executor",
        "slurm",
        "local",
        "software",
        "apptainer_args",
        "compute",
        "execution_profile",
    )
)


def run_column(raw: object) -> dict[str, Any]:
    """`runs.environment` from a manifest's `environment` (req. 10): `recorded` when it passes
    the validators, `not_readable` when not, `not_recorded` when there is none."""
    if raw is None:
        return {**_UNKNOWN, "state": "not_recorded"}
    try:
        found = Snapshot.model_validate(raw)
    except ValidationError:
        return {**_UNKNOWN, "state": "not_readable"}
    return {**found.model_dump(mode="json"), "state": "recorded"}


def read_as(column: dict[str, Any] | None, settings: Settings) -> dict[str, Any] | None:
    """The snapshot a run is read with (api §5.4, Resume): its own when `recorded`; the
    built-in of the server's kind when `not_recorded` (a run from before FU-P3-86: today's
    behaviour, CR-P3FU86A-02); None when `not_readable` or for a run started from a terminal."""
    state = None if column is None else column.get("state")
    if column is None or state == "not_readable":
        return None
    if state == "not_recorded":
        return snapshot(server_builtin(settings).environment)
    return column


def executor_of(column: dict[str, Any] | None) -> str | None:
    """The run's executor from its `runs.environment`; None when unknown (a run started from a
    terminal, a manifest without a snapshot or one that fails the validators)."""
    return None if column is None else column.get("executor")


def as_snapshot(column: dict[str, Any]) -> Snapshot:
    """A `runs.environment` column, or a `snapshot()`, as the model, through the validators."""
    return Snapshot.model_validate({k: v for k, v in column.items() if k != "state"})


# The time per job of a launch on the built-in `slurm` compute that sets none (inbox #272): a
# site's own default can be minutes, which ends an ordinary job.
DEFAULT_TIME_MIN = 120


def launch_fields(env: Snapshot) -> dict[str, Any]:
    """`LaunchSpec`'s `environment`, `slurm` and `local` from a run's snapshot (FU-P3-86c), with
    the software its Snakemake launches deploy with (inbox #161) and its config layers (§5.14)."""
    slurm = (env.slurm or SlurmValues()) if env.executor == "slurm" else None
    return {
        "environment": env.name,
        "slurm": slurm,
        # `compute` is None on the snapshot of an older run, whose name is then the built-in's
        "default_time_min": (
            DEFAULT_TIME_MIN if slurm is not None and (env.compute or env.name) == "slurm" else None
        ),
        "local": env.local if slurm is None else None,
        "software": list(env.software),
        "apptainer_args": env.apptainer_args,
        "site_env": dict(env.env),
        "config_layers": tuple(env.config_layers or ()),
    }


class NotAllowed(ValueError):
    """A snapshot that this server's launch rules refuse; the message says why."""


def resume_snapshot(column: dict[str, Any] | None, settings: Settings) -> Snapshot:
    """What a Resume runs with: the launch rules applied again to the parent's `runs.environment`
    (api §5.4, Resume; SEC-PRE-FU86-R1-03). Raises NotAllowed for a `not_readable` parent, or a
    SLURM one on a server with no SLURM. A `local` parent without caps on a SLURM server gets the
    built-in `local` caps; a `not_recorded` one the built-in of the server's kind (`read_as`)."""
    own = read_as(column, settings)
    if own is None:
        raise NotAllowed("This run's environment cannot be read: copy it to a new launch instead")
    env = as_snapshot(own)
    if env.executor == "slurm" and settings.executor != "slurm":
        raise NotAllowed("This run ran on SLURM; this server has no SLURM")
    if env.executor == "local" and settings.executor == "slurm" and not _capped(env.local):
        return env.model_copy(update={"local": LocalValues(**LOCAL_CAPS)})
    return env


def check_on_server(env: Snapshot, settings: Settings) -> None:
    """The runner's own check of a payload's snapshot against its server's kind (defence in
    depth, SEC-P3FU86BCD-02): raises NotAllowed for SLURM on a server with no SLURM, which
    `choose()` and `resume_snapshot()` already refuse. A `local` without caps is not refused:
    a file's environment may have none on a SLURM server (api §5.4)."""
    if env.executor == "slurm" and settings.executor != "slurm":
        raise NotAllowed("This run asks for SLURM; this server has no SLURM")


def _capped(local: LocalValues | None) -> bool:
    return local is not None and (local.cpus is not None or local.mem_mib is not None)

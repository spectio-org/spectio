"""Computes and execution profiles (#408; api §5.13): an environment (§5.4) split in two.

A **compute** is a backend: the executor, the SLURM account or the local caps, the software
methods on it and the Apptainer arguments. An **execution profile** is what one run asks of one
compute: partition, constraint, GRES, time, memory, CPUs, the software it deploys with and the
default engine profiles. Both are strict models that reuse the validators of
`spectio.environments`, and live in `computes.toml` and `execution-profiles.toml` next to
`spectio.toml` (`spectio.envfile`).

A run still keeps today's snapshot (`environments.Snapshot`): `resolve` builds it from one
compute and one profile, so the head script and every reader of `runs.environment` are unchanged.
`split` is the other way, for the built-ins and for the migration of `environments.toml`.
"""

import re
from dataclasses import dataclass
from functools import cache
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

from spectio import envfile
from spectio import environments as envs
from spectio.catalog import EngineVersion
from spectio.config import Settings, SlurmName
from spectio.environments import (
    ApptainerArgs,
    Constraint,
    Env,
    Gres,
    Label,
    LocalValues,
    MemMib,
    Name,
    Profiles,
    SlurmValues,
    Snapshot,
    Software,
)
from spectio.loginshell import run_login

COMPUTES_FILE = "computes.toml"
PROFILES_FILE = "execution-profiles.toml"
MAX_COMPUTES = 32
MAX_PROFILES = 64
# an `env` name that reads like a secret's: its compute is not sent over the runner channel
SECRET_ENV = re.compile(r"TOKEN|SECRET|PASSW|PASSWD|CREDENTIAL|APIKEY|_KEY(_|$)")
SLURM_ONLY = ("partition", "constraint", "gres", "time_min")  # no meaning on a local compute


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class ComputeSlurm(_Strict):
    account: SlurmName | None = None


MAX_ENGINE_VERSIONS = 10


def _engine_cmd(value: str) -> str:
    if not value.startswith("/") or len(value) > 4096 or not value.isprintable():
        raise ValueError("an absolute path of an executable")
    return value


# the path of one installed engine, run as given (the runner quotes it): never a shell line
EngineCmd = Annotated[str, AfterValidator(_engine_cmd)]


class EngineVersions(_Strict):
    """The engine versions a compute offers besides the one installed (next-wave T4): a Nextflow
    version runs through `NXF_VER`, which the Nextflow launcher downloads into its cache once;
    Snakemake has no such switch: a listed version with a command in `snakemake_cmds` runs that
    command (an installation of its own, such as `<venv>/bin/snakemake`), and one without is
    pinned only when it is the installed one."""

    nextflow: Annotated[list[EngineVersion], Field(max_length=MAX_ENGINE_VERSIONS)] = []
    snakemake: Annotated[list[EngineVersion], Field(max_length=MAX_ENGINE_VERSIONS)] = []
    snakemake_cmds: dict[EngineVersion, EngineCmd] = {}

    @model_validator(mode="after")
    def _listed_cmds(self) -> "EngineVersions":
        if set(self.snakemake_cmds) - set(self.snakemake):
            raise ValueError("snakemake_cmds names a version that snakemake does not list")
        return self


class Compute(_Strict):
    name: Name
    label: Label | None = None
    executor: Literal["local", "slurm"]
    slurm: ComputeSlurm | None = None
    local: LocalValues | None = None
    software: Software = ["conda", "apptainer"]
    apptainer_args: ApptainerArgs = ""
    env: Env = {}  # `APPTAINERENV_*` values of the site (cli §7.6 row 6)
    engine_versions: EngineVersions | None = None  # next-wave T4

    @model_validator(mode="after")
    def _one_executor(self) -> "Compute":
        if self.slurm is not None and self.executor != "slurm":
            raise ValueError("slurm values need executor slurm")
        if self.local is not None and self.executor != "local":
            raise ValueError("local values need executor local")
        return self


class Resources(_Strict):
    """What a run asks for; null is the engine's or SLURM's default."""

    partition: SlurmName | None = None
    constraint: Constraint | None = None
    gres: Gres | None = None
    time_min: Annotated[int, Field(ge=1, le=43_200)] | None = None
    mem_mib: MemMib | None = None
    cpus: Annotated[int, Field(ge=1, le=256)] | None = None


class ExecutionProfile(_Strict):
    name: Name
    label: Label | None = None
    compute: Name
    resources: Resources = Resources()
    software: Software = ["conda", "apptainer"]  # a subset of the compute's
    engine_profiles: Profiles = Profiles()


# the built-ins' names are reserved, as for environments; only the profiles file has a `default`
COMPUTES = envfile.Kind(COMPUTES_FILE, "computes", Compute, MAX_COMPUTES, envs.RESERVED, False)
PROFILES = envfile.Kind(
    PROFILES_FILE, "execution-profiles", ExecutionProfile, MAX_PROFILES, envs.RESERVED, True
)


def check(compute: Compute, profile: ExecutionProfile) -> tuple[str, str] | None:
    """The first rule the pair breaks, as (field of the profile, message); None when it holds."""
    missing = [s for s in profile.software if s not in compute.software]
    if missing:
        return "software", f"{compute.name} has no {', '.join(missing)}"
    if compute.executor == "slurm":
        return None
    for key in SLURM_ONLY:
        if getattr(profile.resources, key) is not None:
            return f"resources.{key}", f"{key} applies to a SLURM compute: {compute.name} is local"
    caps = compute.local
    if caps is not None:
        cpus, mem = profile.resources.cpus, profile.resources.mem_mib
        if caps.cpus is not None and (cpus or 0) > caps.cpus:
            return "resources.cpus", f"At most {caps.cpus} CPUs in {compute.name}"
        if caps.mem_mib is not None and (mem or 0) > caps.mem_mib:
            return "resources.mem_mib", f"At most {caps.mem_mib} MiB in {compute.name}"
    return None


def resolve(compute: Compute, profile: ExecutionProfile) -> Snapshot:
    """The run's snapshot (§5.4's shape) from a compute and a profile that `check` accepts. On
    SLURM, `resources.cpus` has no place in it: a launch applies it (`runs_write`). On a local
    compute the profile's CPUs and memory replace the compute's caps."""
    r = profile.resources
    slurm = local = None
    if compute.executor == "slurm":
        account = None if compute.slurm is None else compute.slurm.account
        values = SlurmValues(
            partition=r.partition,
            account=account,
            time_min=r.time_min,
            mem_mib=r.mem_mib,
            constraint=r.constraint,
            gres=r.gres,
        )
        slurm = values if values != SlurmValues() else None
    else:
        caps = compute.local or LocalValues()
        capped = LocalValues(
            cpus=caps.cpus if r.cpus is None else r.cpus,
            mem_mib=caps.mem_mib if r.mem_mib is None else r.mem_mib,
        )
        local = capped if capped != LocalValues() else None
    return Snapshot(
        name=profile.name,
        label=profile.label or compute.label,
        executor=compute.executor,
        slurm=slurm,
        local=local,
        software=list(profile.software),
        # nobody chose it: the runner keeps those of its tools it finds (minikube, 2026-12-07)
        software_auto=not chose(profile) and not chose(compute),
        apptainer_args=compute.apptainer_args,
        env=compute.env,
        compute=compute.name,
        execution_profile=profile.name,
    )


def snakemake_cmd(name: str | None, version: str) -> str | None:
    """The command the compute `name` of `computes.toml` gives for Snakemake `version`; None
    when it has none, or the file cannot be used (the installed engine then answers)."""
    found = envfile.read_kind(COMPUTES, COMPUTES.path(), [], None)
    for compute in found.entries:
        if compute.name == name and compute.engine_versions is not None:
            return compute.engine_versions.snakemake_cmds.get(version)
    return None


def chose(model: Compute | ExecutionProfile) -> bool:
    """Whether `software` was set, not left at its default."""
    return "software" in model.model_fields_set


def split(env: envs.Environment) -> tuple[Compute, ExecutionProfile]:
    """The compute and the profile, both named as `env`, that `resolve` turns back into it."""
    values = env.slurm or SlurmValues()
    # only a chosen software is passed on, so `resolve` still knows nobody chose it
    software: dict[str, Any] = (
        {"software": env.software} if "software" in env.model_fields_set else {}
    )
    compute = Compute(
        name=env.name,
        label=env.label,
        executor=env.executor,
        slurm=ComputeSlurm(account=values.account) if values.account else None,
        local=env.local,
        **software,
        apptainer_args=env.apptainer_args,
        env=env.env,
    )
    resources = Resources(
        partition=values.partition,
        constraint=values.constraint,
        gres=values.gres,
        time_min=values.time_min,
        mem_mib=values.mem_mib,
    )
    profile = ExecutionProfile(
        name=env.name,
        label=env.label,
        compute=env.name,
        resources=resources,
        **software,
        engine_profiles=env.profiles,
    )
    return compute, profile


@dataclass(frozen=True)
class Builtin:
    compute: Compute
    profile: ExecutionProfile
    usable: bool = True
    unusable_reason: str | None = None


def builtins(settings: Settings) -> list[Builtin]:
    """One compute and one profile of the same name per built-in environment: `slurm` (on a
    server set up with SLURM), then `local`."""
    return [
        Builtin(*split(b.environment), b.usable, b.unusable_reason) for b in envs.builtins(settings)
    ]


@cache
def _sbatch_found() -> bool:
    """Whether the login shell (the head runs engines through `bash -l`) finds `sbatch`: the
    built-in slurm compute is usable only on a machine SLURM is on (api §5.13). `run_login`
    returns 1 when `type -P` finds nothing; any other code (0, the 124 of a timeout, ...) keeps
    the built-in usable. Looked up once per process."""
    return run_login("type -P sbatch").returncode != 1


def runner_view(settings: Settings) -> dict[str, Any]:
    """What a runner tells the central server of its computes and profiles (api §5.13): its
    built-ins and its two files, only ever read. Nothing else of its settings goes, and the
    `env` of a compute with a name like a secret's (`SECRET_ENV`) stays here."""

    def dump(model: BaseModel) -> dict[str, Any]:
        # unset stays unset: `resolve` reads whether `software` was chosen
        return model.model_dump(mode="json", exclude_unset=True)

    def offered(b: Builtin) -> dict[str, Any]:
        # a slurm built-in needs `sbatch` on the machine; `local` never looks it up
        usable, reason = b.usable, b.unusable_reason
        if usable and b.compute.executor == "slurm" and not _sbatch_found():
            usable, reason = False, "SLURM's `sbatch` was not found on the runner's machine"
        return {
            "compute": dump(b.compute),
            "profile": dump(b.profile),
            "usable": usable,
            "unusable_reason": reason,
        }

    built = builtins(settings)
    names = [b.compute.name for b in built]
    computes = envfile.read_kind(COMPUTES, COMPUTES.path(), [], None)
    profiles = envfile.read_kind(PROFILES, PROFILES.path(), names, None)
    withheld = [c.name for c in computes.entries if any(map(SECRET_ENV.search, c.env))]
    return {
        "executor": settings.executor,
        "builtins": [offered(b) for b in built],
        "computes": {
            "path": str(COMPUTES.path()),
            "state": computes.state,
            "detail": computes.detail,
            "entries": [
                {k: v for k, v in dump(c).items() if k != "env" or c.name not in withheld}
                for c in computes.entries
            ],
        },
        "profiles": {
            "path": str(PROFILES.path()),
            "state": profiles.state,
            "detail": profiles.detail,
            "default": profiles.default,
            "entries": [dump(p) for p in profiles.entries],
        },
        "withheld": withheld,
    }

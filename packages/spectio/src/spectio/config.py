"""Spectio's settings, in layers (architecture §7.3), lowest priority first: built-in defaults,
then `spectio.toml`, then `SPECTIO_*` variables, then flags (the keyword arguments of
`Settings`).

`spectio.toml` is `$SPECTIO_CONFIG`, else `~/.spectio/spectio.toml`: the data directory in the
shared home holds it (dev-env §15.3, Where data lives), whatever `data_dir` says.
"""

import getpass
import json
import os
import re
import shlex
import stat
import tomllib
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from pydantic.fields import FieldInfo
from pydantic_settings import (
    BaseSettings,
    PydanticBaseSettingsSource,
    SettingsConfigDict,
    TomlConfigSettingsSource,
)

from spectio.fsmodes import write_secret
from spectio.refs import Sources

NF_SPECTIO_VERSION = "0.0.2"  # the nf-spectio the wheel carries; moves with its sources (§13.8)
DEFAULT_PORT = 8080  # architecture §7.3
# The oldest uv whose managed Pythons were seen to carry an SQLite with the WAL-reset fix: uv 0.9.29
# gave SQLite 3.50.4, uv 0.13.7 with Python 3.13.14 gave 3.53.1 (login-node audit 2026-11-08 §8).
MIN_UV = (0, 13, 7)
LOOPBACK = "127.0.0.1"  # the only address 0.0.1 listens on (dev-env §15.3 req. 1)
# A SLURM partition or account (api §5.4): no quote, backslash, `~`, `$`, comma or leading `-`,
# matched in full, since Snakemake evaluates its resource values (SEC-PRE-FU86-01).
SLURM_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}")


class UnsafeConfig(ValueError):
    """`spectio.toml`, or its directory, could be changed by another user."""


def check_config(path: Path) -> None:
    """Refuse `spectio.toml` if another user could change it, since it holds the shell commands
    the head script runs (SEC-P3T08-03): it must be a regular file of this user, and the
    directories holding it and its target this user's or root's, none of them writable by group
    or others. A missing file is fine: there is nothing to read."""
    try:
        st = os.stat(path)
    except (FileNotFoundError, NotADirectoryError):
        return
    if not stat.S_ISREG(st.st_mode) or st.st_uid != os.geteuid() or st.st_mode & 0o022:
        raise UnsafeConfig(
            f"{path} must be a file of yours that others cannot write (owner uid {st.st_uid}, "
            f"mode {stat.S_IMODE(st.st_mode):o}): chmod go-w {path}"
        )
    for parent in {path.parent, Path(os.path.realpath(path)).parent}:
        st = os.stat(parent)
        if st.st_uid not in (0, os.geteuid()) or st.st_mode & 0o022:
            raise UnsafeConfig(
                f"{path}: its directory {parent} must be yours and not writable by others "
                f"(owner uid {st.st_uid}, mode {stat.S_IMODE(st.st_mode):o})"
            )


def default_data_dir() -> Path:
    return Path.home() / ".spectio"


def config_path() -> Path:
    return Path(os.environ.get("SPECTIO_CONFIG") or default_data_dir() / "spectio.toml")


def _absolute(path: Path) -> Path:
    path = path.expanduser()
    if not path.is_absolute():
        raise ValueError(f"{path} must be an absolute path")
    return path


def slurm_name(value: str) -> str:
    if not SLURM_NAME.fullmatch(value):
        raise ValueError(f"{value!r} is not a SLURM name")
    return value


AbsPath = Annotated[Path, AfterValidator(_absolute)]
SlurmName = Annotated[str, AfterValidator(slurm_name)]
Seconds = Annotated[float, Field(gt=0, allow_inf_nan=False)]
Days = Annotated[float, Field(gt=0, le=3650, allow_inf_nan=False)]


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SlurmOpts(_Model):
    """The engines' SLURM executors, for their task jobs (P1 Assumption 14), and `sacct`, for
    failed jobs and job resources (dev-env §15.3 req. 15): their paths, resolved once by
    `spectio init`, and `accounting = false` to never call sacct. `squeue` is the stall check
    (FU-P3-126, schedulers §3.9), which works without accounting."""

    partition: SlurmName | None = None
    account: SlurmName | None = None
    accounting: bool = True
    sacct: AbsPath | None = None
    squeue: AbsPath | None = None


class EngineOpts(_Model):
    """How the head script runs each engine: a shell command, from the login shell's PATH or
    given as is (P1 Assumption 14). `nextflow_task_metrics` is the plugin's `enableMetrics()`:
    off, a task's trace record has no per-task CPU and memory, and a container without `ps`
    (procps) can still run (architecture §13.7)."""

    nextflow_cmd: str | None = None
    snakemake_cmd: str | None = None
    nxf_opts: str = "-Xmx2g"
    nextflow_task_metrics: bool = True
    # #368: Nextflow's config/script parser, for pipelines whose config the strict one refuses
    nxf_syntax_parser: Literal["v1", "v2"] | None = None
    extra_args: dict[Literal["nextflow", "snakemake"], list[str]] = {}  # per engine


class ServerOpts(_Model):
    """`host` exists only so that a value other than 127.0.0.1 is refused by name: `spectio
    serve` aborts on it (dev-env §15.3 req. 1); there is no `--host` flag."""

    host: str = LOOPBACK
    # `graph_view`: the workflow graph (issue #160), on by default since Thomas, 2026-12-07; an
    # empty list (`SPECTIO_SERVER_FEATURES=""`) turns it off
    features: list[Literal["graph_view"]] = ["graph_view"]
    # How long a sign-in link stays valid, in seconds (auth §2.1): 15 minutes; a dev cluster may
    # set up to 24 hours (`SPECTIO_SERVER_LINK_TTL_S`, Thomas 2026-12-07). Still single use.
    link_ttl_s: Annotated[int, Field(ge=60, le=86400)] = 15 * 60


class RunnerOpts(_Model):
    head_watch_s: Seconds = 5
    spool_s: Seconds = 2
    # Where a launch of a central server may run a pipeline from: path prefixes and URL
    # prefixes (P4 plan §3). Unset: no limit, as for a local server's own runner; `spectio
    # runner connect` writes `default_allowed_locations()` when it is unset.
    allowed_locations: list[str] | None = None


def default_allowed_locations() -> list[str]:
    return [str(Path.home()), "https://github.com/", "https://git.embl.de/"]


class AuthOpts(_Model):
    """How long a browser session lasts (#375; dev-env §15.3 "Access"): it ends after
    `session_idle_days` with no request, and in any case `session_max_days` after it started."""

    session_idle_days: Days = 7
    session_max_days: Days = 30


class FeatureOpts(_Model):
    """Features behind a flag (dev-env §15.1). `single_target`: runs that target one module or
    one rule (api §5.10); `module_namespaces`: the registry namespaces such a run may use."""

    single_target: bool = False
    module_namespaces: list[Annotated[str, Field(pattern=r"^[a-z0-9][a-z0-9_-]{0,63}$")]] = [
        "nf-core"
    ]


class DepictioOpts(_Model):
    """How a succeeded run is sent to depictio (api §13.3): `command` is the person's own
    `depictio-cli`, signed in as them; empty, there is no "Open in depictio". `templates` names
    the depictio template of a workflow; without one, depictio detects it from the results.
    In central mode a runner has `command` and `url`, depictio's origin, and sends nowhere else;
    the server has `url` (its provisioning key is in the environment, `auth.central`)."""

    command: list[str] = []
    url: Annotated[str, Field(pattern=r"^https?://[^/\s?#]+$")] | None = None
    templates: dict[str, str] = {}
    timeout_s: Annotated[int, Field(ge=10, le=86400)] = 30 * 60


# One flat name per setting, SPECTIO_<AREA>_<FIELD>, no `__` nesting (architecture §7.3).
_ENV: dict[str, tuple[str, ...]] = {
    "SPECTIO_DATA_DIR": ("data_dir",),
    "SPECTIO_DB_DIR": ("db_dir",),
    "SPECTIO_RUNS_ROOT": ("runs_root",),
    "SPECTIO_SOFTWARE_CACHE": ("software_cache",),
    "SPECTIO_IMAGE_CACHE": ("image_cache",),
    "SPECTIO_CACHE_CAP_GB": ("cache_cap_gb",),
    "SPECTIO_PORT": ("port",),
    "SPECTIO_EXECUTOR": ("executor",),
    "SPECTIO_SERVER_HOST": ("server", "host"),
    "SPECTIO_SERVER_FEATURES": ("server", "features"),
    "SPECTIO_SERVER_LINK_TTL_S": ("server", "link_ttl_s"),
    "SPECTIO_AUTH_SESSION_IDLE_DAYS": ("auth", "session_idle_days"),
    "SPECTIO_AUTH_SESSION_MAX_DAYS": ("auth", "session_max_days"),
    "SPECTIO_SLURM_PARTITION": ("slurm", "partition"),
    "SPECTIO_SLURM_ACCOUNT": ("slurm", "account"),
    "SPECTIO_SLURM_ACCOUNTING": ("slurm", "accounting"),
    "SPECTIO_SLURM_SACCT": ("slurm", "sacct"),
    "SPECTIO_SLURM_SQUEUE": ("slurm", "squeue"),
    "SPECTIO_ENGINES_NEXTFLOW_CMD": ("engines", "nextflow_cmd"),
    "SPECTIO_ENGINES_SNAKEMAKE_CMD": ("engines", "snakemake_cmd"),
    "SPECTIO_ENGINES_NXF_OPTS": ("engines", "nxf_opts"),
    "SPECTIO_ENGINES_NEXTFLOW_TASK_METRICS": ("engines", "nextflow_task_metrics"),
    "SPECTIO_ENGINES_NXF_SYNTAX_PARSER": ("engines", "nxf_syntax_parser"),
    "SPECTIO_ENGINES_EXTRA_ARGS_NEXTFLOW": ("engines", "extra_args", "nextflow"),
    "SPECTIO_ENGINES_EXTRA_ARGS_SNAKEMAKE": ("engines", "extra_args", "snakemake"),
    "SPECTIO_RUNNER_HEAD_WATCH_S": ("runner", "head_watch_s"),
    "SPECTIO_RUNNER_SPOOL_S": ("runner", "spool_s"),
    "SPECTIO_FEATURES_SINGLE_TARGET": ("features", "single_target"),
    "SPECTIO_FEATURES_MODULE_NAMESPACES": ("features", "module_namespaces"),
}


class _FlatEnv(PydanticBaseSettingsSource):
    """The `SPECTIO_*` variables of `_ENV`, nested as the settings are."""

    def get_field_value(self, field: FieldInfo, field_name: str) -> tuple[Any, str, bool]:
        return None, field_name, False  # unused: __call__ reads the whole table

    def __call__(self) -> dict[str, Any]:
        found: dict[str, Any] = {}
        for name, keys in _ENV.items():
            value = os.environ.get(name)
            if value is None:
                continue
            node = found
            for key in keys[:-1]:
                node = node.setdefault(key, {})
            if "extra_args" in keys or keys[-1] == "module_namespaces":
                node[keys[-1]] = shlex.split(value)
            elif keys[-1] == "features":  # comma-separated
                node[keys[-1]] = [v.strip() for v in value.split(",") if v.strip()]
            else:
                node[keys[-1]] = value
        return found


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="forbid")

    data_dir: AbsPath = Field(default_factory=default_data_dir)
    db_dir: AbsPath | None = None  # unset: default_db_dir() at each start (§15.3 fallback)
    runs_root: AbsPath = Field(default_factory=lambda: Path.home() / "spectio-runs")
    # conda environments and Apptainer images of Snakemake launches (inbox #161); unset:
    # `<runs_root>/.software-cache`, on the runs' storage, never the size-capped home
    software_cache: AbsPath | None = None
    # the per-user Apptainer image cache, Nextflow's and Snakemake's; unset: `image_cache_dir()`
    image_cache: AbsPath | None = None
    # `spectio doctor --clean-caches` keeps images and conda environments under this many GB
    # (inbox #213)
    cache_cap_gb: float = Field(200, gt=0)
    port: int = Field(DEFAULT_PORT, ge=1024, le=65535)
    executor: Literal["slurm", "local"] = "slurm"  # local: P1 Assumption 23
    host: str | None = None  # the login node spectio init ran on (the host pin)
    server: ServerOpts = ServerOpts()
    auth: AuthOpts = AuthOpts()
    slurm: SlurmOpts = SlurmOpts()
    engines: EngineOpts = EngineOpts()
    runner: RunnerOpts = RunnerOpts()
    features: FeatureOpts = FeatureOpts()
    sources: Sources = {}  # the tools a run may be linked to (api §7); in `spectio.toml` only
    depictio: DepictioOpts = DepictioOpts()  # in `spectio.toml` only: it names a command

    @classmethod
    def settings_customise_sources(
        cls,
        settings_cls: type[BaseSettings],
        init_settings: PydanticBaseSettingsSource,
        env_settings: PydanticBaseSettingsSource,
        dotenv_settings: PydanticBaseSettingsSource,
        file_secret_settings: PydanticBaseSettingsSource,
    ) -> tuple[PydanticBaseSettingsSource, ...]:
        path = config_path()
        check_config(path)
        toml = TomlConfigSettingsSource(settings_cls, toml_file=path)
        return init_settings, _FlatEnv(settings_cls), toml


def software_cache_dir(settings: Settings) -> Path:
    """Where Snakemake launches keep conda environments and Apptainer images, shared by the
    runs (inbox #161): `software_cache`, else `.software-cache` under the runs root, which
    `spectio init` puts on large storage; a home directory is often capped (50 GB at EMBL)."""
    return settings.software_cache or settings.runs_root / ".software-cache"


def image_cache_dir(settings: Settings) -> Path:
    """Where launches keep Apptainer images, one cache per user: `image_cache`, else
    `/scratch/<user>/.spectio/images` where `/scratch` is a directory (a cluster's per-user
    scratch), else `images` under the software cache."""
    if settings.image_cache is not None:
        return settings.image_cache
    scratch = Path("/scratch")
    if scratch.is_dir():
        return scratch / getpass.getuser() / ".spectio" / "images"
    return software_cache_dir(settings) / "images"


_BARE = re.compile(r"[A-Za-z0-9_-]+")  # a TOML bare key; any other key is written quoted


def _toml_key(key: str) -> str:
    return key if _BARE.fullmatch(key) else _toml_value(key)


def _toml_value(value: Any) -> str:
    if isinstance(value, dict):  # an inline table (engine names; a preset's parameter keys)
        return "{" + ", ".join(f"{_toml_key(k)} = {_toml_value(v)}" for k, v in value.items()) + "}"
    if isinstance(value, list):
        return "[" + ", ".join(_toml_value(v) for v in value) + "]"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int | float):
        return repr(value)
    # A JSON string is a TOML basic string, but for DEL, which TOML wants escaped; not
    # ensure_ascii, whose surrogate pairs TOML rejects (SEC-P3T08-05).
    return json.dumps(str(value), ensure_ascii=False).replace("\x7f", "\\u007f")


def render_toml(settings: Settings) -> str:
    """`spectio.toml` for `settings`: unset values left out, no `[server]`, and no `[slurm]` in
    local mode."""
    data = settings.model_dump(mode="json", exclude_none=True)
    del data["server"]  # its one allowed value is the default (dev-env §15.3 req. 1)
    if settings.executor == "local":
        del data["slurm"]
    if settings.auth == AuthOpts():
        del data["auth"]  # the defaults: written only once someone changes one
    if settings.features == FeatureOpts():
        del data["features"]  # off by default: written only once someone turns one on
    if not settings.sources:
        del data["sources"]
    if settings.depictio == DepictioOpts():
        del data["depictio"]
    top = [f"{k} = {_toml_value(v)}" for k, v in data.items() if not isinstance(v, dict)]
    tables = [
        "\n".join([f"[{name}]", *(f"{k} = {_toml_value(v)}" for k, v in table.items())])
        for name, table in data.items()
        if isinstance(table, dict)
    ]
    return "\n\n".join(["\n".join(top), *tables]) + "\n"


def write_config(settings: Settings, path: Path | None = None) -> Path:
    """Write `spectio.toml` atomically, mode 0600, in a directory that must exist."""
    path = path or config_path()
    text = render_toml(settings)
    tomllib.loads(text)  # a render that would not load never replaces the file
    write_secret(path, text.encode())
    return path

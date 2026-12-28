"""The engines and their bridges (P1 Task 9, Assumptions 14 and 17).

`check_engine` runs the engine's version command through the login shell, as the head script
will run the engine, and refuses one that is missing or older than the floor (architecture
§13.4; Review Focus 4). The bridges come from `bridge_dir()`: `$SPECTIO_BRIDGES_DIR` (the Task 6
and Task 7 build output, in a checkout) or the wheel's `spectio/_bridges` (Task 21).
"""

import os
import re
import secrets
import shlex
import shutil
import stat
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from importlib.resources import files
from pathlib import Path

from spectio.config import NF_SPECTIO_VERSION
from spectio.loginshell import run_login, which

NEXTFLOW_VERSION = re.compile(r"version ([0-9][0-9.]*)")  # as nf-spectio's build.sh reads it
SNAKEMAKE_VERSION = re.compile(r"([0-9]+\.[0-9]+(?:\.[0-9]+)?)")
NF_SPECTIO_DIR = f"nf-spectio-{NF_SPECTIO_VERSION}"
SNAKEMAKE_LOGGER = "snakemake_logger_plugin_spectio"  # the Task 7 module, put on PYTHONPATH

# engine: (version flag, pattern, floor, name) — floors from P1 Global Constraints.
_ENGINES = {
    "nextflow": ("-version", NEXTFLOW_VERSION, (25, 4), "Nextflow"),
    "snakemake": ("--version", SNAKEMAKE_VERSION, (9, 0), "Snakemake"),
}


class EngineError(Exception):
    """The engine cannot run this launch; `class_` is the run's `failure_class` (api §7)."""

    class_ = "engine_missing"


class EngineMissing(EngineError):
    pass


class EngineTooOld(EngineError):
    class_ = "engine_version"


@dataclass(frozen=True)
class EngineInfo:
    path: str  # the engine found on the login PATH, or the command as given
    version: str


# A rule file that imports the name `Resources` from the pipeline's own module gets Snakemake's
# class of that name from 9.16.3 on (measured with `--list-rules`: 9.16.0 and 9.16.1 parse it,
# 9.16.3 and 9.17.0 to 9.27.2 fail; 9.16.2 not tested).
_OWN_RESOURCES = re.compile(r"^\s*from\s+[\w.]+\s+import\s+[^#\n]*\bResources\b", re.M)
_MIN_VERSION = re.compile(r"^[^#\n]*\bmin_version\(\s*['\"]([0-9][0-9.]*)['\"]", re.M)
_LAST_OWN_RESOURCES = (9, 16, 1)
_MAX_RULE_FILE = 256 * 1024
_MAX_RULE_FILES = 500


def _numbers(version: str) -> tuple[int, ...]:
    return tuple(int(n) for n in re.findall(r"\d+", version)[:3])


def _rule_texts(root: Path) -> Iterator[str]:
    """The Snakefiles and `.smk` files of a pipeline, symbolic links left out, within bounds."""
    seen = 0
    for top, dirs, names in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in (".git", ".snakemake"))
        for name in sorted(names):
            path = Path(top, name)
            if name != "Snakefile" and not name.endswith(".smk"):
                continue
            st = os.lstat(path)
            if stat.S_ISREG(st.st_mode) and st.st_size <= _MAX_RULE_FILE:
                yield path.read_text(errors="replace")
                seen += 1
                if seen >= _MAX_RULE_FILES:
                    return


@dataclass(frozen=True)
class Needs:
    """What a pipeline's rule files ask of Snakemake: `min_version`, and the known
    incompatibility above."""

    low: tuple[int, ...] = ()
    high: tuple[int, ...] | None = None

    def parses(self, version: str) -> bool:
        number = _numbers(version)
        return number >= self.low and (self.high is None or number <= self.high)

    def words(self) -> str:
        def dotted(numbers: tuple[int, ...]) -> str:
            return ".".join(map(str, numbers))

        said = [f"{dotted(self.low)} or later"] if self.low else []
        if self.high is not None:
            said.append(f"{dotted(self.high)} or older")
        return " and ".join(said)


def snakemake_needs(root: Path) -> Needs:
    low: tuple[int, ...] = ()
    high: tuple[int, ...] | None = None
    for text in _rule_texts(root):
        low = max([low, *(_numbers(v) for v in _MIN_VERSION.findall(text))])
        if _OWN_RESOURCES.search(text):
            high = _LAST_OWN_RESOURCES
    return Needs(low, high)


def propose_engine_version(root: Path, installed: str, offered: Sequence[str]) -> str | None:
    """The Snakemake version the pipeline at `root` parses on, when the installed one is not such
    a version: the newest of `offered` that satisfies what the rule files ask. None when the
    installed one will do, or none does."""
    needs = snakemake_needs(root)
    if needs.parses(installed):
        return None
    return max((v for v in offered if needs.parses(v)), key=_numbers, default=None)


def check_engine(engine: str, cmd: str | None = None) -> EngineInfo:
    """The engine `cmd` runs (default: the engine on the login shell's PATH), with its version.

    Raises EngineMissing when it is not found or its version command fails, EngineTooOld when
    its version is under the floor; the message names the command and the version found.
    """
    flag, pattern, floor, name = _ENGINES[engine]
    if cmd is None:
        found = which(engine)[engine]
        if found is None:
            raise EngineMissing(f"{engine} not found on the login shell's PATH")
        path, cmd = found, shlex.quote(found)
    else:
        path = cmd
    out = run_login(f"{cmd} {flag}")
    if out.returncode == 124:  # a timed-out version check gets one more try (T1 review §12):
        out = run_login(f"{cmd} {flag}")  # a login profile can miss once and answer in time
    match = pattern.search(out.stdout) if out.returncode == 0 else None
    if not match:
        first = "".join((out.stderr or out.stdout).strip().splitlines()[:1])
        raise EngineMissing(f"`{cmd} {flag}` exited {out.returncode}: {first}")
    version = match.group(1)
    if tuple(int(n) for n in version.split(".")[:2]) < floor:
        raise EngineTooOld(
            f"{cmd}: {name} {version} is older than {'.'.join(map(str, floor))}, "
            "the oldest Spectio supports"
        )
    return EngineInfo(path, version)


def bridge_dir() -> Path:
    given = os.environ.get("SPECTIO_BRIDGES_DIR")
    return Path(given) if given else Path(str(files("spectio") / "_bridges"))


class BridgeMissing(FileNotFoundError):
    pass


def bridge(name: str) -> Path:
    path = bridge_dir() / name
    if not path.is_dir():
        raise BridgeMissing(f"{path} is missing: build the bridges or set SPECTIO_BRIDGES_DIR")
    return path


def nf_plugin_copy(env: Mapping[str, str]) -> Path:
    """`$NXF_PLUGINS_DIR/nf-spectio-<ver>` (default `$NXF_HOME/plugins`, architecture §13.8),
    with `~` expanded. Raises ValueError on a relative directory: the server and the head, which
    runs in the launch directory, would read it differently (SEC-P3T09-05)."""
    nxf_home = Path(env.get("NXF_HOME") or Path.home() / ".nextflow").expanduser()
    plugins = Path(env.get("NXF_PLUGINS_DIR") or nxf_home / "plugins").expanduser()
    if not plugins.is_absolute():
        raise ValueError(
            f"the Nextflow plugins directory {plugins} (NXF_PLUGINS_DIR or NXF_HOME) "
            "is not an absolute path"
        )
    return plugins / NF_SPECTIO_DIR


def existing_copy(dest: Path) -> bool:
    """Whether a copy is there; raises PermissionError when it is not a real directory of this
    user's that group and others cannot write, since every head loads it (SEC-P3T09-06)."""
    try:
        st = os.lstat(dest)
    except FileNotFoundError:
        return False
    if not stat.S_ISDIR(st.st_mode) or st.st_uid != os.geteuid() or st.st_mode & 0o022:
        raise PermissionError(
            f"{dest} is not a directory of yours that only you can write "
            f"(owner uid {st.st_uid}, mode {stat.filemode(st.st_mode)}): remove it"
        )
    return True


def _make_private(tree: Path) -> None:
    """Clear the group and other write bits copytree kept from the bridge (under umask 002 the
    copy would be refused at the next launch: CR-P3T09-R5-01); refuse a symlink in it."""
    for top, dirs, names in os.walk(tree):
        for path in (Path(top), *(Path(top, n) for n in (*dirs, *names))):
            st = os.lstat(path)
            if stat.S_ISLNK(st.st_mode):
                raise PermissionError(f"the bundled nf-spectio holds a symlink: {path.name}")
            os.chmod(path, stat.S_IMODE(st.st_mode) & ~0o022)


def unpack_nf_spectio(env: Mapping[str, str] | None = None) -> Path:
    """Copy the bundled nf-spectio into the plugins directory; an existing copy of the same
    version is kept as it is, so a second call changes nothing (architecture §13.8)."""
    dest = nf_plugin_copy(os.environ if env is None else env)
    if existing_copy(dest):
        return dest
    source = bridge(NF_SPECTIO_DIR)
    dest.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    tmp = dest.with_name(f".{dest.name}.{secrets.token_hex(8)}")
    shutil.copytree(source, tmp, symlinks=True)
    try:
        _make_private(tmp)
        tmp.rename(dest)
    except OSError:
        shutil.rmtree(tmp)
        if not existing_copy(dest):  # not merely a copy made at the same time
            raise
    return dest

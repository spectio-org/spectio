"""`GET /api/v1/workflows:inspect`, `GET /api/v1/workflows:revisions` (the tags and branches of a
repository, one `git ls-remote`), and the pipeline rules `POST /runs` shares (P1 Task 17,
Assumption 2; api §5; UX-G2-04).

A location is an absolute path to a directory this account can read, or a Git repository: an
`owner/repo` name (GitHub), or an `https://` or `ssh://` URL, under the import rule of
[api §5, Imports are untrusted input]: no other transport, no credentials in the URL, plain
path parts only. A repository is fetched once per revision into
`<data dir>/pipelines/<host>/<path…>/<revision>/`, by `git` run as an argument list with
`-c protocol.allow=never` and only the allowed transports turned back on; a commit is fetched
then checked out. Neither a location nor a revision may hold a control character
(SEC-P3T09-R5-05), and a revision never starts with `-` (G5). Those checks live in
`spectio.locations`, shared with the catalog file (SEC-PRE-FU87-02).

Inspect reads the directory, never runs it: the engine files present (`main.nf`, `Snakefile`,
`workflow/Snakefile`), the Nextflow entry scripts (#351), the engine they point to (none for
both or neither), the Nextflow manifest's name and version and the profiles, and the parameter
schema with where it came from. A pipeline's identity comes from the manifest, or, for a Git
location, from the URL's path and a `VERSION` file or the revision's tag (#400).
"""

import contextlib
import errno
import json
import os
import re
import secrets
import selectors
import shutil
import signal
import stat
import subprocess
import threading
import time
from collections import OrderedDict
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal
from urllib.parse import quote

import yaml
from fastapi import APIRouter, Request

from spectio import check as pipeline_check
from spectio import envfile, locations
from spectio.config import Settings
from spectio.environments import PROFILE
from spectio.runner.engines import EngineError, check_engine
from spectio.runner.rundir import MAIN_SCRIPT, private_dir
from spectio_server.api import git_guard
from spectio_server.api.inputs import detect as detect_inputs
from spectio_server.api.problems import Invalid, Problem
from spectio_server.files.pool import READ_TIMEOUT_S, Stalled

router = APIRouter()

GIT_SCHEMES = locations.GIT_SCHEMES  # api §5; a test adds "file" for a local repo
GIT_TIMEOUT_S = 300
LS_REMOTE_TIMEOUT_S = 30  # `workflows:revisions` lists refs, it does not fetch objects
REVISIONS_TTL_S = 300.0  # how long a repository's refs are kept
REVISIONS_KEPT = 64  # repositories whose refs are kept; the oldest goes first
LS_REMOTE_MAX_BYTES = 4 * 1024 * 1024  # a listing longer than this is refused, not buffered
LS_REMOTE_SLOTS = 4  # `git ls-remote` calls at once; a fifth is `429`
MAX_TAGS = 500
MAX_BRANCHES = 200
VERSIONS_TTL_S = 300.0  # how long the engines' versions are kept (FU-P3-109)
VERSIONS_FAILED_TTL_S = 10.0  # the same, when an engine was not found (CR-P3FU109-03)
MAX_LOCATION = locations.MAX_LOCATION
COMMIT = re.compile(r"[0-9a-f]{40}|[0-9a-f]{64}")
# What a fetch failure says when the revision, not the repository, is wrong.
NO_REVISION = re.compile(r"Remote branch .* not found|couldn't find remote ref|not our ref", re.I)
ENTRY_FILES: dict[str, tuple[str, ...]] = {
    "nextflow": ("main.nf",),
    "snakemake": ("Snakefile", "workflow/Snakefile"),
}
SMK_SCHEMAS = ("config.schema.yaml", "workflow/schemas/config.schema.yaml")
MAX_FILE = 1048576  # a file inspect reads: nextflow.config, nextflow_schema.json
MAX_PARAMS_FILE = 256 * 1024  # a catalog entry's params file (api §5.6, SEC-PRE-FU87-07)
MAX_DEPTH = 32  # of the params (FU-P3-17), sent or read from a params file
NO_ALIASES = "YAML aliases are not read"
MAX_NUMBER = 128  # characters of a YAML number (SEC-161S4-01)
MAX_YAML = 256 * 1024  # a Snakemake schema or config file inspect parses (req. 21, SEC-161S4-04)
MAX_SCHEMA_DEPTH = 64  # a schema or config inspect returns; the response encoder stops near 255
MAX_TOKENS = 131_072  # YAML tokens in one file: about 2 s of pure-Python PyYAML (SEC-161S5-04)
MAX_MAIN_SCRIPTS = 50  # the `*.nf` files at a pipeline's root inspect reads (#351)
MAX_MAIN_SCRIPT_BYTES = 8 * MAX_FILE  # read of them in all (SEC-ENTRY-01)
MAX_SCRIPT_NAMES = 1000  # `*.nf` names collected before they are sorted (SEC-ENTRY-01)
UNNAMED_WORKFLOW = re.compile(r"^[ \t]*workflow[ \t]*\{", re.M)  # an entry workflow (#351)
VERSION_LINE = re.compile(r"[0-9A-Za-z._+-]{1,64}")  # a VERSION file's first line (#400)
README_NAMES = ("README.md", "readme.md", "README")  # inspect's `readme` (api §5, 2026-12-07)
MAX_README = 128 * 1024
MAX_SAMPLESHEETS = 8  # inspect's `samplesheets` (api §5, 2026-12-07)
SHEET_PATH = re.compile(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+){0,7}")  # a relative, plain path


class Unreadable(ValueError):
    """A refusal in the server's own words, which quote no file content: shown as it is
    (SEC-161S5-03). Any other error of a parser or constructor may quote the file."""


class TooLarge(Unreadable):
    """A file past a size, token or depth bound: an optional file such as `config/config.yaml`
    is then left out rather than refused (CR-161S6-01, -02, CR-161S7-01)."""


SchemaSource = Literal["nextflow_schema.json", "config.schema.yaml", "inferred", "none"]
VersionSource = Literal["manifest", "file", "tag"]  # where the version came from (#400)


@dataclass(frozen=True)
class Resolved:
    """A location checked, and fetched when it is Git."""

    location: str  # as stored: the absolute path, or the repository's URL
    revision: str | None
    source: Literal["local", "git"]
    directory: Path  # what is read and launched
    default_name: str  # the directory's, or the repository's, name
    git_name: str | None = None  # the URL path's `<org>/<repo>` (#400); a local path has none


@dataclass(frozen=True)
class Found:
    engine_files: list[str]
    engine: str | None
    name: str
    version: str | None
    profiles: list[str]
    schema: dict[str, Any] | None
    schema_source: SchemaSource
    main_scripts: list[str] = field(default_factory=list)
    version_source: VersionSource | None = None  # where `version` came from (#400)


class NotFetched(Invalid):
    """A Git clone or fetch failed (api §5.16): the server could not reach or check out the
    pipeline, which fails the run with `launch_error`, not an input check. An `Invalid` still, so
    that the inspect and revision routes answer it as they always did."""


@contextlib.contextmanager
def _as_invalid(field: str) -> Iterator[None]:
    """A ValueError of `spectio.locations`, as `Invalid` for `field`."""
    try:
        yield
    except ValueError as exc:
        raise Invalid(field, str(exc)) from None


def refuse_control(field: str, value: str) -> None:
    """`locations.refuse_control`, raising Invalid (field `field`)."""
    with _as_invalid(field):
        locations.refuse_control(value)


# --- Locations -------------------------------------------------------------------------------


def git_url(location: str) -> tuple[str, tuple[str, ...]]:
    """`locations.git_url` under GIT_SCHEMES, raising Invalid (field `location`)."""
    with _as_invalid("location"):
        return locations.git_url(location, GIT_SCHEMES)


def check_revision(revision: str | None) -> str:
    with _as_invalid("revision"):
        return locations.check_revision(revision)


def resolve(data_dir: Path, location: str, revision: str | None) -> Resolved:
    """Check a location (fields `location`, `revision`) and fetch it when it is Git."""
    if len(location) > MAX_LOCATION:
        raise Invalid("location", f"longer than {MAX_LOCATION} characters")
    refuse_control("location", location)
    if location.startswith("/"):
        directory = local_dir(location)
        return Resolved(str(directory), None, "local", directory, directory.name)
    url, parts = git_url(location)
    revision = check_revision(revision)
    directory = fetch(data_dir, url, parts, revision)
    # The URL path's `<org>/<repo>` (#400): the last two parts after the host, `.git` gone
    git_name = "/".join(parts[-2:]) if len(parts) > 2 else None
    return Resolved(url, revision, "git", directory, parts[-1], git_name)


def local_dir(location: str) -> Path:
    """An absolute location (field `location`) that is a directory this account can read."""
    directory = Path(location)
    try:
        readable = directory.is_dir() and os.access(directory, os.R_OK | os.X_OK)
    except OSError:  # a name too long, among others
        readable = False
    if not readable:
        raise Invalid("location", f"{location} is not a directory this account can read")
    return directory


# What would make `git status` run a command or fetch from a remote, in a repository's own config
_UNSAFE_CONFIG = r"^(filter\.|protocol\.|extensions\.partialclone|remote\..*\.promisor)"
COMMIT_TIMEOUT_S = 30
MAX_GIT_LISTING = 16 * 1048576


def head_commit(directory: Path, *, clean: bool) -> str | None:
    """The commit checked out in `directory`, the top of a Git work tree, or None: never an
    error, so that it never fails a launch. With `clean` (a local directory), also None unless
    nothing is uncommitted. A local repository is somebody's own: its config must run no command
    here (no fsmonitor, no hook, no filter) and reach no remote; submodules, and files Git is
    told not to look at, cannot be vouched for, so they give None too."""

    def git(*args: str) -> subprocess.CompletedProcess[str]:
        argv = ["git", "-c", "protocol.allow=never", "-c", "core.fsmonitor=false"]
        argv += ["-c", f"core.hooksPath={os.devnull}", "--no-optional-locks", "-C", str(directory)]
        return _run_capped([*argv, *args], _git_env(True), COMMIT_TIMEOUT_S, MAX_GIT_LISTING)

    try:
        head = git("rev-parse", "--show-toplevel", "HEAD")
        lines = head.stdout.splitlines()
        if head.returncode != 0 or len(lines) != 2 or not COMMIT.fullmatch(lines[1]):
            return None
        if not os.path.samefile(lines[0], directory):  # a directory inside another work tree
            return None
        if not clean:
            return lines[1]
        config = git("config", "--show-scope", "--name-only", "--get-regexp", _UNSAFE_CONFIG)
        # exit 1: no such key; "command" is our own `-c`, the rest is the repository's
        if config.returncode not in (0, 1) or any(
            not line.startswith("command\t") for line in config.stdout.splitlines()
        ):
            return None
        index = git("ls-files", "--stage", "-v", "-z")
        entries = index.stdout.split("\0")[:-1]
        if index.returncode != 0 or not all(
            e.startswith("H ") and not e.startswith("H 160000 ") for e in entries
        ):
            return None
        status = git("status", "--porcelain", "-z", "--untracked-files=all")
        return lines[1] if status.returncode == 0 and not status.stdout else None
    except (OSError, ValueError, OutputTooLarge):
        return None


class OutputTooLarge(Exception):
    """A git command printed more than its cap; its process group was killed."""


def _kill_group(proc: subprocess.Popen[bytes] | subprocess.Popen[str]) -> None:
    with contextlib.suppress(ProcessLookupError):
        os.killpg(proc.pid, signal.SIGKILL)


PROXY_VARS = ("http_proxy", "https_proxy", "all_proxy", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY")


def _git_env(isolated: bool) -> dict[str, str]:
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0"}
    if git_guard.GUARD is not None:  # a proxy resolves the host itself: the pin would not hold
        for name in PROXY_VARS:
            env.pop(name, None)
    if not isolated:
        env.setdefault("GIT_SSH_COMMAND", "ssh -o BatchMode=yes")
        return env
    # No user or system config (credential helpers, `url.*.insteadOf`), no ssh agent, and an ssh
    # connect that gives up.
    env.pop("SSH_AUTH_SOCK", None)
    env["GIT_CONFIG_GLOBAL"] = os.devnull
    env["GIT_CONFIG_NOSYSTEM"] = "1"
    ssh = env.get("GIT_SSH_COMMAND", "ssh -o BatchMode=yes")
    env["GIT_SSH_COMMAND"] = f"{ssh} -o ConnectTimeout=10"
    return env


def _run_capped(
    argv: list[str], env: dict[str, str], timeout: float, max_out: int
) -> subprocess.CompletedProcess[str]:
    """Run git reading at most `max_out` bytes of standard output: more kills its process group
    (`OutputTooLarge`); the deadline does too (exit code 124)."""
    deadline = time.monotonic() + timeout
    out, err = bytearray(), bytearray()
    with subprocess.Popen(  # noqa: S603 - an argument list, no shell
        argv,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        start_new_session=True,
    ) as proc:
        assert proc.stdout is not None and proc.stderr is not None  # noqa: S101 - PIPEs
        try:
            with selectors.DefaultSelector() as pipes:
                pipes.register(proc.stdout, selectors.EVENT_READ, out)
                pipes.register(proc.stderr, selectors.EVENT_READ, err)
                while pipes.get_map():
                    left = deadline - time.monotonic()
                    if left <= 0:
                        raise TimeoutError
                    for key, _ in pipes.select(left):
                        chunk = os.read(key.fd, 65536)
                        if not chunk:
                            pipes.unregister(key.fileobj)
                        elif key.data is out:
                            out += chunk
                            if len(out) > max_out:
                                raise OutputTooLarge
                        elif len(err) < 65536:  # the rest is drained, not kept
                            err += chunk
            proc.wait(timeout=max(deadline - time.monotonic(), 0.1))
        except (TimeoutError, subprocess.TimeoutExpired):
            _kill_group(proc)
            proc.wait()
            return subprocess.CompletedProcess(argv, 124, "", f"timed out after {timeout:g} s")
        except BaseException:
            _kill_group(proc)
            raise
    return subprocess.CompletedProcess(
        argv,
        proc.returncode,
        out.decode("utf-8", "replace"),
        err.decode("utf-8", "replace"),
    )


def run_git(
    argv: list[str],
    timeout: float = GIT_TIMEOUT_S,
    *,
    max_out: int | None = None,
    isolated: bool = False,
) -> subprocess.CompletedProcess[str]:
    """Run git with no terminal: it fails rather than ask for a password or a passphrase
    [to be validated on the EMBL login nodes]. A timeout kills its whole process group. With
    `max_out`, standard output is capped (`OutputTooLarge`); `isolated` drops the user's git
    config and ssh agent."""
    env = _git_env(isolated)
    if max_out is not None:
        return _run_capped(argv, env, timeout, max_out)
    with subprocess.Popen(  # noqa: S603 - an argument list, no shell
        argv,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        start_new_session=True,
    ) as proc:
        try:
            out, err = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            _kill_group(proc)
            proc.communicate()
            return subprocess.CompletedProcess(argv, 124, "", f"timed out after {timeout:g} s")
    return subprocess.CompletedProcess(argv, proc.returncode, out, err)


def _failure_class(code: int, stderr: str) -> str:
    """What a failed `ls-remote` says, as one class: git's own words can quote a URL, a path or a
    host's banner, so they are never returned."""
    if code == 124 or re.search(r"timed out|timeout", stderr, re.I):
        return "timed out"
    if re.search(
        r"authentication failed|permission denied|could not read (username|password)"
        r"|terminal prompts disabled|\b40[13]\b|forbidden|access denied",
        stderr,
        re.I,
    ):
        return "refused"
    if re.search(r"not found|does not exist|does not appear to be a git repository", stderr, re.I):
        return "not found"
    return "unreachable"


def _git(
    *args: str,
    timeout: float | None = None,
    did: str = "fetched",
    max_out: int | None = None,
    isolated: bool = False,
) -> str:
    """Run git under the protocol allow-list and return its standard output. With `max_out`,
    git's own stderr is not returned: only a class (not found, unreachable, timed out, refused)."""
    allow = [a for s in GIT_SCHEMES for a in ("-c", f"protocol.{s}.allow=always")]
    argv = ["git", "-c", "protocol.allow=never", *allow, *args]
    options: dict[str, Any] = {}  # only what was asked for: a caller's fake takes no more
    if timeout is not None:
        options["timeout"] = timeout
    if max_out is not None:
        options["max_out"] = max_out
    if isolated:
        options["isolated"] = True
    try:
        out = run_git(argv, **options)
    except OutputTooLarge:
        raise NotFetched("location", "the repository lists too many refs") from None
    except OSError as exc:
        raise NotFetched("location", f"git cannot run on this machine: {exc}") from None
    if out.returncode != 0:
        if max_out is not None:
            raise NotFetched("location", f"not {did}: {_failure_class(out.returncode, out.stderr)}")
        said = " ".join(out.stderr.strip().splitlines()[-3:])[:500]
        field = "revision" if NO_REVISION.search(out.stderr) else "location"
        raise NotFetched(field, f"not {did}: {said or f'git exited {out.returncode}'}")
    return out.stdout


def _cache_refused(
    data_dir: Path, where: tuple[str, ...], exc: OSError, reason: str | None
) -> NotFetched:
    """The refusal (#352) of a pipeline cache that is a symlink, a file, or not private to the
    account; it names the first part that is not a real directory (a part's name can repeat, so
    not by name), else `pipelines`."""
    path = data_dir / "pipelines"
    for i in range(1, len(where) + 1):
        part = data_dir.joinpath(*where[:i])
        if part.is_symlink() or not part.is_dir():
            path = part
            break
    return NotFetched(
        "location",
        f"the pipeline cache {path} cannot be used ({reason or exc.strerror}): data_dir must"
        " hold a real directory 'pipelines' that only this account can write; check the data_dir"
        " setting",
    )


def _pins(url: str) -> list[str]:
    """The fetch guard's git options for `url` in central mode (`git_guard`), none in single
    mode; a refused location is NotFetched."""
    if git_guard.GUARD is None:
        return []
    try:
        return git_guard.GUARD.pins(url)
    except git_guard.Blocked as exc:
        raise NotFetched("location", f"not fetched: {exc}") from None


_SCP = re.compile(r"(?:[^@/:]+@)?([^/:]+):(?!//)(.+)")
MAX_SUBMODULE_DEPTH = 4


def _config_z(argv: list[str]) -> dict[str, str]:
    """`git config -z --get-regexp` as {key: value}: NUL-separated records, the key up to the
    first newline, so that a newline inside a value cannot forge a record."""
    out = run_git(argv, isolated=True)
    if out.returncode != 0:  # nothing matched
        return {}
    pairs = (r.partition("\n") for r in out.stdout.split("\0") if r)
    return {key: value for key, _, value in pairs}


def _submodule_urls(directory: Path) -> list[tuple[str, str]]:
    """`(path, url)` of each submodule, the URL as git itself resolved it (`git submodule init`
    writes it to the repository's config, a relative URL against the origin), then rewritten as
    SUBMODULE_FLAGS rewrite it: `git@github.com:` and `ssh://` to https, the scp form to ssh."""
    init = run_git(
        ["git", *SUBMODULE_FLAGS, "-C", str(directory), "submodule", "init"], isolated=True
    )
    if init.returncode != 0:
        raise NotFetched("location", "not fetched: the submodules could not be read")
    regexp = r"^submodule\..*\.(path|url)$"
    paths = _config_z(
        ["git", "-C", str(directory), "config", "-z", "-f", ".gitmodules", "--get-regexp", regexp]
    )
    urls = _config_z(
        ["git", "-C", str(directory), "config", "--local", "-z", "--get-regexp", regexp]
    )
    found = []
    for key, url in urls.items():
        if not key.endswith(".url"):
            continue
        if url.startswith("git@github.com:"):
            url = "https://github.com/" + url.removeprefix("git@github.com:")
        elif url.startswith("ssh://"):
            url = "https://" + url.removeprefix("ssh://")
        elif (scp := _SCP.fullmatch(url)) and "://" not in url:
            url = f"ssh://{scp[1]}/{scp[2]}"  # scp form: ssh, allow-listed hosts only
        name = key.removeprefix("submodule.").removesuffix(".url")
        found.append((paths.get(f"submodule.{name}.path", name), url))
    return found


# The submodules' own git calls (T1 issue 7): the protocol allow-list of the checkout, plus
# `file://` refused (a submodule of the pipeline is untrusted input too), and the two SSH forms
# rewritten to https, so that a host without a key can fetch them.
SUBMODULE_FLAGS = (
    "-c",
    "protocol.allow=never",
    "-c",
    "protocol.https.allow=always",
    "-c",
    "protocol.ssh.allow=always",
    "-c",
    "protocol.file.allow=never",
    "-c",
    "url.https://github.com/.insteadOf=git@github.com:",
    "-c",
    "url.https://.insteadOf=ssh://",
)
_SUBMODULE = re.compile(r"submodule path '([^']{1,200})'")
MAX_SUBMODULE_NAME = 100


def _submodules(directory: Path, depth: int = 0) -> None:
    """The fetched repository's submodules (T1 issue 7): `git submodule update --init
    --recursive` under SUBMODULE_FLAGS, so that a workdir's test data (rna-longseq-de-isoform's
    `.test/ngs-test-data`, MosaiCatcher's `workflow/data` and `.tests`) is there with its
    revision. A failure is a launch error that names the submodule (from git's own "submodule
    path '<name>'"), never its text. In central mode every submodule URL goes through the fetch
    guard first, one level at a time (a nested `.gitmodules` is read once its parent is there)."""
    pins: list[str] = []
    found: list[tuple[str, str]] = []
    if git_guard.GUARD is not None:
        found = _submodule_urls(directory)
        if found and depth >= MAX_SUBMODULE_DEPTH:
            raise NotFetched("location", "not fetched: submodules nest too deep")
        opts: list[str] = []  # each `-c` value once
        for _, sub in found:
            opts += [o for o in _pins(sub)[1::2] if o not in opts]
        pins = [a for o in opts for a in ("-c", o)]
        if not found:
            return
    recursive = [] if git_guard.GUARD is not None else ["--recursive"]
    base = ["git", *SUBMODULE_FLAGS, *pins, "-C", str(directory), "submodule", "update", "--init"]
    # Shallow first: a whole nf-core/test-datasets (snakemake-workflows/chipseq's test data) did
    # not clone within GIT_TIMEOUT_S (T1 round 7); a host that serves no single commit gets the
    # plain update after it.
    try:
        for argv in ([*base, "--depth", "1", *recursive], [*base, *recursive]):
            out = run_git(
                argv, **({"isolated": True} if git_guard.GUARD else {})
            )  # a fake takes no more
            if out.returncode == 0:
                break
    except OSError as exc:
        raise NotFetched("location", f"git cannot run on this machine: {exc}") from None
    if out.returncode != 0:
        hit = _SUBMODULE.search(out.stderr)
        name = "".join(c for c in hit[1] if c.isprintable())[:MAX_SUBMODULE_NAME] if hit else ""
        what = f"the submodule {name!r}" if name else "a submodule"
        said = _failure_class(out.returncode, out.stderr)
        raise NotFetched("location", f"not fetched: {what} could not be checked out ({said})")
    for path, _ in found:  # central mode: the next level, guarded the same way
        _submodules(directory / path, depth + 1)


def fetch(data_dir: Path, url: str, parts: tuple[str, ...], revision: str) -> Path:
    """`<data dir>/pipelines/<parts…>/<revision>`, fetched once: into a temporary name, then
    renamed, so that a fetch cut short is never taken for a whole one. The submodules are
    updated with the revision (T1 issue 7), before the rename."""
    where = ("pipelines", *parts)
    try:
        with private_dir(data_dir, *where, create=True):  # each part 0700 and the user's (req. 10)
            pass
    except (NotADirectoryError, PermissionError) as exc:
        reason = (
            "not usable by you (owner, mode or access)"
            if isinstance(exc, PermissionError)
            else None
        )
        raise _cache_refused(data_dir, where, exc, reason) from None
    except OSError as exc:  # other errors (ENOSPC, EROFS, EIO...) stay server errors
        if exc.errno != errno.ELOOP:  # O_NOFOLLOW on a symlink
            raise
        raise _cache_refused(data_dir, where, exc, None) from None
    parent = data_dir.joinpath(*where)
    target = parent / quote(revision, safe="")  # one path part: '/' becomes %2F
    if target.is_dir():
        return target
    pins = _pins(url)  # central mode: checked before any git call (git_guard)
    tmp = parent / f".{target.name}.{secrets.token_hex(6)}"
    try:
        if COMMIT.fullmatch(revision):
            _git("init", str(tmp))
            _git(
                *pins,
                "-C",
                str(tmp),
                "fetch",
                "--depth",
                "1",
                "--",
                url,
                revision,
                isolated=git_guard.GUARD is not None,
            )
            _git("-C", str(tmp), "checkout", "--detach", "FETCH_HEAD")
        else:
            _git(
                *pins,
                "clone",
                "--depth",
                "1",
                "--branch",
                revision,
                "--",
                url,
                str(tmp),
                isolated=git_guard.GUARD is not None,
            )
        _submodules(tmp)
        try:
            tmp.rename(target)
        except OSError:
            if not target.is_dir():  # another request fetched it first: keep theirs
                raise
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return target


# --- What a directory holds ------------------------------------------------------------------


def _open(root: Path, *parts: str) -> int:
    """A descriptor on `root/parts…`, each part opened from the descriptor of the one before
    with O_NOFOLLOW: a symlink, in the tree or out of it, raises OSError (ELOOP), so a cloned
    repository cannot point inspect at the user's other files (SEC-P3T17-05, SEC-P3T17-08,
    the walk of dev-env §15.3 req. 13)."""
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    try:
        for i, part in enumerate(parts):
            flags = os.O_NOFOLLOW | (os.O_DIRECTORY if i < len(parts) - 1 else os.O_NONBLOCK)
            child = os.open(part, os.O_RDONLY | flags, dir_fd=fd)
            os.close(fd)
            fd = child
    except OSError:
        os.close(fd)
        raise
    return fd


def _regular(root: Path, rel: str) -> bool:
    """Whether `root/rel` is a regular file inside `root`, reached through no symlink."""
    try:
        fd = _open(root, *rel.split("/"))
    except OSError:
        return False
    try:
        return stat.S_ISREG(os.fstat(fd).st_mode)
    finally:
        os.close(fd)


def _read(root: Path, *parts: str, cap: int = MAX_FILE) -> str | None:
    """`root/parts…` when it is a regular file inside `root` (see `_open`), of at most `cap`
    bytes, else None."""
    try:
        fd = _open(root, *parts)
    except OSError:  # missing, a symlink (ELOOP), not a directory
        return None
    with os.fdopen(fd, "rb") as f:  # closes the descriptor whatever happens next
        try:
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                return None
            raw = f.read(cap + 1)
        except OSError as exc:  # an I/O error after the open (FU-P3-17)
            raise Unreadable(f"{parts[-1]} cannot be read: {exc.strerror}") from None
    if len(raw) > cap:
        raise TooLarge(f"{parts[-1]} is larger than {cap} bytes")
    return raw.decode()


def depth(value: Any) -> int:
    """How deep `value` nests, iteratively: a deep value never reaches the recursion limit."""
    deepest, todo = 0, [(value, 1)]
    while todo:
        item, level = todo.pop()
        deepest = max(deepest, level)
        if isinstance(item, dict):
            todo.extend((v, level + 1) for v in item.values())
        elif isinstance(item, list):
            todo.extend((v, level + 1) for v in item)
    return deepest


def read_params(root: Path, rel: str) -> dict[str, Any]:
    """The top-level map of the params file `rel` (checked by `locations.check_params_file`)
    inside `root`, through `_open`'s walk (api §5.6). Raises ValueError with an error in words
    that names `rel` and quotes none of the file's bytes (SEC-PRE-FU87-03)."""
    try:
        fd = _open(root, *rel.split("/"))
    except OSError as exc:
        if exc.errno == errno.ELOOP:
            raise ValueError(
                f"{rel} is reached through a symbolic link, which is not read"
            ) from None
        if exc.errno in (errno.ENOENT, errno.ENOTDIR):
            raise ValueError(f"the pipeline has no such file as {rel}") from None
        raise ValueError(f"{rel} cannot be opened: {exc.strerror}") from None
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):  # a directory, a FIFO
            raise ValueError(f"{rel} is not a regular file")
        with os.fdopen(fd, "rb", closefd=False) as f:
            raw = f.read(MAX_PARAMS_FILE + 1)
    except OSError as exc:
        raise ValueError(f"{rel} cannot be read: {exc.strerror}") from None
    finally:
        os.close(fd)
    if len(raw) > MAX_PARAMS_FILE:
        raise ValueError(f"{rel} is larger than {MAX_PARAMS_FILE} bytes")
    kind = "JSON" if rel.endswith(".json") else "YAML"
    try:
        text = raw.decode()
        values = _jsonable(json.loads(text)) if kind == "JSON" else load_yaml(text)
    except UnicodeDecodeError:
        raise ValueError(f"{rel} is not UTF-8 text") from None
    except RecursionError:
        raise ValueError(f"{rel} is nested too deep to be read") from None
    # Their messages quote the file: not shown. TypeError: a key that is not a string, such
    # as a YAML date (SEC-P3FU87B-01).
    except (ValueError, TypeError, yaml.YAMLError) as exc:
        why = NO_ALIASES if str(exc) == NO_ALIASES else f"not {kind}"
        raise ValueError(f"{rel} cannot be read: {why}") from None
    if not isinstance(values, dict):
        raise ValueError(f"{rel} is not a map of parameter names to values")
    if depth(values) > MAX_DEPTH:
        raise ValueError(f"{rel} is nested deeper than {MAX_DEPTH} levels")
    return values


def _jsonable(value: Any) -> Any:
    """YAML dates and the like as strings, so that the response can carry them. Raises
    ValueError on NaN or an infinity, which JSON cannot carry (CR-P3FU87B-01), and TypeError on
    a key that is not a string, a number, a boolean or null. A lone surrogate (`"\\ud800"`) is
    refused: the response could not be encoded (SEC-161S5-02)."""
    text = json.dumps(value, default=str, allow_nan=False, ensure_ascii=False)
    try:
        text.encode()
    except UnicodeEncodeError:
        raise Unreadable("a string escape that is not Unicode text") from None
    return json.loads(text)


class _Loader(yaml.SafeLoader):
    """Safe YAML with no alias, which would let a small file grow huge in the response, and no
    flow nesting past `2 * MAX_DEPTH`, refused by the scanner before PyYAML's parse time grows
    with the square of the depth (SEC-161S2-01). The scanner's own level: quoted brackets do
    not hide it (SEC-161S3-01). Too deep raises `RecursionError` (CR-161S3-02, CR-161S4-05).
    One pass: aliases are refused as nodes are composed. Numbers are at most `MAX_NUMBER`
    characters: a long `1:59:59…` takes quadratic time to convert (SEC-161S4-01). At most
    `MAX_TOKENS` tokens: each costs more the deeper the flow (SEC-161S5-04).

    Accepted residual (SEC-161S5-05): integer keys that collide in Python's hash make a
    mapping quadratic in its keys, under 1 s at `MAX_YAML`; a larger cap would need a check."""

    def fetch_more_tokens(self) -> None:
        if self.tokens_taken > MAX_TOKENS:
            raise TooLarge(f"more than {MAX_TOKENS} YAML tokens")
        super().fetch_more_tokens()

    def fetch_flow_collection_start(self, TokenClass: Any) -> None:
        if self.flow_level >= 2 * MAX_DEPTH:
            raise RecursionError(f"nested deeper than {2 * MAX_DEPTH} brackets")
        super().fetch_flow_collection_start(TokenClass)

    def compose_node(self, parent: Any, index: Any) -> Any:
        if self.check_event(yaml.AliasEvent):
            raise Unreadable(NO_ALIASES)
        return super().compose_node(parent, index)


def _short_number(construct: Callable[[Any, Any], Any]) -> Callable[[Any, Any], Any]:
    def checked(loader: Any, node: Any) -> Any:
        if len(node.value) > MAX_NUMBER:
            raise Unreadable(f"a number longer than {MAX_NUMBER} characters")
        return construct(loader, node)

    return checked


# the subclass gets its own copy of the table: SafeLoader is not changed (tested)
_Loader.add_constructor("tag:yaml.org,2002:int", _short_number(_Loader.construct_yaml_int))
_Loader.add_constructor("tag:yaml.org,2002:float", _short_number(_Loader.construct_yaml_float))


def load_yaml(text: str) -> Any:
    """`text` read by `_Loader`, as JSON values."""
    try:
        return _jsonable(yaml.load(text, Loader=_Loader))  # noqa: S506 (a SafeLoader)
    # SafeConstructor on a bad explicit tag (`!!bool foo`, `!!timestamp ''`, `!!int ''`), and
    # defence in depth for a float out of range: a refusal, never a 500 (SEC-161S5-01)
    except (LookupError, AttributeError, OverflowError):
        raise Unreadable("a value this server does not read") from None


# An unterminated string or comment runs to the end, so no position is scanned twice
# (SEC-P3T17-03: a rescan per quote was quadratic); a final lone backslash is part of it
# (CR-P3T17-03).
_TOKENS = re.compile(
    r"'(?:\\.|[^'\\])*+(?:'|\\?\Z)|\"(?:\\.|[^\"\\])*+(?:\"|\\?\Z)|/\*.*?(?:\*/|\Z)|//[^\n]*",
    re.S,
)


def _block(text: str, name: str) -> str | None:
    """The body of the first `name { … }` block, braces matched."""
    found = re.search(rf"(?<![\w.]){name}\s*\{{", text)
    if found is None:
        return None
    depth, start = 1, found.end()
    for i in range(start, len(text)):
        depth += {"{": 1, "}": -1}.get(text[i], 0)
        if depth == 0:
            return text[start:i]
    return None


def nextflow_config(root: Path) -> tuple[str | None, str | None, list[str]]:
    """The manifest's name and version and the profiles' names, read from `nextflow.config`
    without running it; `includeConfig` files are not followed (best effort)."""
    text = _read(root, "nextflow.config")
    if text is None:
        return None, None, []
    strings: list[str] = []

    def keep(m: re.Match[str]) -> str:  # comments go; strings become placeholders
        if m.group(0)[0] not in "'\"":
            return " "
        strings.append(m.group(0)[1:-1])
        return f"'{len(strings) - 1}'"

    code = _TOKENS.sub(keep, text)
    manifest = _block(code, "manifest") or ""

    def value(key: str) -> str | None:
        m = re.search(rf"(?<![\w.]){key}\s*=\s*'(\d+)'", manifest) or re.search(
            rf"manifest\.{key}\s*=\s*'(\d+)'", code
        )
        return strings[int(m.group(1))] if m else None

    profiles, depth = [], 0
    for m in re.finditer(
        r"(?<![\w-])([A-Za-z_][\w-]*+)\s*+\{|\{|\}", _block(code, "profiles") or ""
    ):
        if m.group(0) == "}":
            depth -= 1
            continue
        if depth == 0 and m.group(1):
            profiles.append(m.group(1))
        depth += 1
    return value("name"), value("version"), profiles


REQUIREMENT = re.compile(
    r"!?\s*(?:[<>=]=?\s*)?[0-9][0-9A-Za-z.+_-]{0,31}\+?(?:\s*,\s*[<>=]=?\s*[0-9][0-9A-Za-z.+_-]{0,31})?"
)
MIN_VERSION = re.compile(
    r"^[ \t]*min_version\(\s*[\"']([0-9][0-9A-Za-z.+_-]{0,31})[\"']\s*\)", re.M
)
SNAKEFILES = ("Snakefile", "workflow/Snakefile")


def engine_requirement(root: Path, engine: str | None) -> str | None:
    """The engine versions the pipeline declares it runs with (next-wave T4), as written:
    Nextflow's `manifest.nextflowVersion` (`!>=25.04.0`, `1.2+`; the docs.seqera.io manifest
    reference), or `>=<v>` for a Snakefile's `min_version("<v>")` (snakemake.readthedocs.io,
    "Depend on a Minimum Snakemake Version"); None when it declares none, or not in this form."""
    if engine == "nextflow":
        text = _read(root, "nextflow.config")
        if text is None:
            return None
        strings: list[str] = []

        def keep(m: re.Match[str]) -> str:
            if m.group(0)[0] not in "'\"":
                return " "
            strings.append(m.group(0)[1:-1])
            return f"'{len(strings) - 1}'"

        code = _TOKENS.sub(keep, text)
        manifest = _block(code, "manifest") or ""
        m = re.search(r"(?<![\w.])nextflowVersion\s*=\s*'(\d+)'", manifest) or re.search(
            r"manifest\.nextflowVersion\s*=\s*'(\d+)'", code
        )
        found = strings[int(m.group(1))].strip() if m else None
        return found if found and REQUIREMENT.fullmatch(found) else None
    if engine == "snakemake":
        for name in SNAKEFILES:
            text = _read(root, *name.split("/"))
            if text is not None:
                m = MIN_VERSION.search(text)
                return f">={m.group(1)}" if m else None
    return None


CLAUSE = re.compile(r"^\s*(>=|<=|>|<)?\s*([0-9][0-9A-Za-z.+_-]*?)(\+)?\s*$")


def requirement_words(requirement: str | None) -> str | None:
    """The requirement in words (T1 review §7): the `!` of `!>=25.10.4` does not negate the
    range — it only makes Nextflow stop instead of warning, which the launch's version warning
    says — so the words are of the range alone: `25.10.4 or later`, `1.2 or later within major
    1` (`1.2+`), `>=1.2, <=1.5` is `1.2 or later and 1.5 or earlier`, `1.2.3` is `1.2.3 exactly`;
    None for None or a form `engine_requirement` keeps out."""
    if requirement is None:
        return None
    said: list[str] = []
    for clause in requirement.lstrip("!").split(","):
        m = CLAUSE.fullmatch(clause)
        if m is None:
            return None
        op, version, plus = m.groups()
        if plus:
            said.append(f"{version} or later within major {version.split('.')[0]}")
        elif op == ">=":
            said.append(f"{version} or later")
        elif op == "<=":
            said.append(f"{version} or earlier")
        elif op == ">":
            said.append(f"later than {version}")
        elif op == "<":
            said.append(f"earlier than {version}")
        else:
            said.append(f"{version} exactly")
    return " and ".join(said)


def version_file(root: Path) -> str | None:
    """The first line of a `VERSION` file at `root`, the fetched repository's root (#400):
    stripped, at most 64 characters of `[0-9A-Za-z._+-]`, read through `_read` (no symlink, as
    every file inspect reads). A file that is missing, a symlink, unreadable, not UTF-8 or
    larger than `MAX_FILE`, and a first line that holds anything else, is not a version."""
    try:
        text = _read(root, "VERSION")
    except (Unreadable, UnicodeDecodeError):  # optional: left out, never a refusal
        return None
    if text is None:
        return None
    line = text.split("\n", 1)[0].strip()
    return line if VERSION_LINE.fullmatch(line) else None


def tag_version(directory: Path, revision: str) -> str | None:
    """The revision when it names a tag of the fetched repository (#400), one leading `v`
    stripped when a digit follows; else None. The clone's own refs are read, as every file
    inspect reads (loose, or packed in `packed-refs`): no remote is contacted, and no git runs.
    A ref store the walk cannot read (packed-refs past `MAX_FILE`, a reftable clone) gives no
    version, never a wrong one."""
    name = f"refs/tags/{revision}"
    if not _regular(directory, f".git/{name}"):
        try:
            packed = _read(directory, ".git", "packed-refs")
        except (Unreadable, UnicodeDecodeError):
            return None
        if packed is None or not any(
            line.endswith(f" {name}")
            for line in packed.splitlines()
            if line and not line.startswith(("#", "^"))
        ):
            return None
    stripped = revision[1:]
    return stripped if revision[0] == "v" and stripped[:1].isdigit() else revision


def snakemake_profiles(root: Path) -> list[str]:
    """The profiles the head can use: `profiles/<name>/config.yaml` (P1 Task 9)."""
    try:
        fd = _open(root, "profiles")
    except OSError:  # missing or a symlink
        return []
    try:
        names = os.listdir(fd)
    except NotADirectoryError:
        return []
    finally:
        os.close(fd)
    # `_open` reaches config.yaml only through real directories: symlinks and files drop out
    return sorted(n for n in names if _regular(root, f"profiles/{n}/config.yaml"))


def _type(value: Any) -> dict[str, Any]:
    types: list[tuple[type, str]] = [(bool, "boolean"), (int, "integer"), (float, "number")]
    types += [(str, "string"), (list, "array"), (dict, "object")]
    found = next((t for kind, t in types if isinstance(value, kind)), None)
    return {"default": value} if found is None else {"type": found, "default": value}


def schema_of(root: Path) -> tuple[dict[str, Any] | None, SchemaSource]:
    text = _read(root, "nextflow_schema.json")
    if text is not None:
        schema = _jsonable(json.loads(text))  # no lone surrogate (SEC-161S5-02)
        return _object(schema, "nextflow_schema.json"), "nextflow_schema.json"
    for rel in SMK_SCHEMAS:
        text = _read(root, *rel.split("/"), cap=MAX_YAML)
        if text is not None:
            schema = load_yaml(text)
            if schema is None:  # empty or comment-only (a `## TODO` stub): no schema, as absent
                continue
            return _object(schema, rel), "config.schema.yaml"
    # past MAX_YAML, MAX_TOKENS or MAX_SCHEMA_DEPTH no form is inferred, as with no config: it
    # only gives the form's defaults, so the pipeline still launches (CR-161S6-01, CR-161S7-01)
    try:
        text = _read(root, "config", "config.yaml", cap=MAX_YAML)
        config = None if text is None else _object(load_yaml(text), "config/config.yaml")
    except TooLarge:
        config = None
    if config is None:
        return None, "none"
    props = {str(k): _type(v) for k, v in config.items()}
    return {"type": "object", "properties": props}, "inferred"


def _object(value: Any, name: str) -> dict[str, Any]:
    """A mapping nested at most `MAX_SCHEMA_DEPTH` levels: deeper, the response could not be
    encoded, a 500 (SEC-161S6-02)."""
    if not isinstance(value, dict):
        raise Unreadable(f"{name} is not a mapping")
    if depth(value) > MAX_SCHEMA_DEPTH:
        raise TooLarge(f"{name} is nested deeper than {MAX_SCHEMA_DEPTH} levels")
    return value


def _optional(read: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
    """`read(*args, **kwargs)`, or None when the file is missing, unreadable, too large or not
    parsed: an extra of inspect is left out, never a refusal."""
    try:
        return read(*args, **kwargs)
    except (Unreadable, UnicodeDecodeError, RecursionError, ValueError, TypeError, yaml.YAMLError):
        return None


def check_of(root: Path, engine_version: str | None) -> dict[str, Any] | None:
    """Inspect's `check` (cli §7.5): the report of `spectio check` on the checkout, without
    `path`; advice only, so a directory it cannot read leaves it out, never a refusal."""
    try:
        report = pipeline_check.check(root, engine_version=engine_version)
    except (OSError, ValueError, UnicodeDecodeError, RecursionError):
        return None
    report.pop("path", None)
    return report


def readme_of(root: Path) -> str | None:
    """The pipeline's README at its root, as text, when it is at most MAX_README bytes."""
    for name in README_NAMES:
        text = _optional(_read, root, name, cap=MAX_README)
        if text:
            return str(text)
    return None


def _properties(schema: dict[str, Any]) -> Iterator[tuple[str, Any]]:
    """Every parameter of a schema: its `properties`, then those of each `$defs` (or
    `definitions`) group."""
    groups = [schema]
    for key in ("definitions", "$defs"):
        defs = schema.get(key)
        groups += list(defs.values()) if isinstance(defs, dict) else []
    for group in groups:
        props = group.get("properties") if isinstance(group, dict) else None
        yield from props.items() if isinstance(props, dict) else []


def _sheet_paths(schema: dict[str, Any] | None, engine: str | None, root: Path) -> dict[str, str]:
    """The samplesheet schema of each parameter that names one: a `format: file-path` with a
    `schema` key (nf-core's `assets/schema_input.json`), a plain relative path; for Snakemake,
    also the `samples` and `units` sheets of `workflow/schemas/` (snakemake-workflows)."""
    found: dict[str, str] = {}
    for name, prop in _properties(schema or {}):
        # only a file-path names a sheet: nanoseq's `protocol` has a `schema` key (survey §3.1)
        is_file = isinstance(prop, dict) and prop.get("format") == "file-path"
        rel = prop.get("schema") if is_file else None
        if isinstance(rel, str) and SHEET_PATH.fullmatch(rel) and ".." not in rel.split("/"):
            found[str(name)] = rel
    if engine == "snakemake":
        for name in ("samples", "units"):
            rel = f"workflow/schemas/{name}.schema.yaml"
            if name not in found and _regular(root, rel):
                found[name] = rel
    return dict(list(found.items())[:MAX_SAMPLESHEETS])


def _sheet(root: Path, rel: str) -> dict[str, Any] | None:
    text = _read(root, *rel.split("/"), cap=MAX_YAML)
    if text is None:
        return None
    value = _jsonable(json.loads(text)) if rel.endswith(".json") else load_yaml(text)
    return _object(value, rel)


def samplesheets_of(
    root: Path, schema: dict[str, Any] | None, engine: str | None
) -> dict[str, dict[str, Any] | None]:
    """Each samplesheet parameter's schema (see `_sheet_paths`), read as every file inspect reads
    (no symlink, at most MAX_YAML bytes); None when it cannot be read."""
    return {
        name: _optional(_sheet, root, rel)
        for name, rel in _sheet_paths(schema, engine, root).items()
    }


def entry_files(directory: Path) -> list[str]:
    """The ENTRY_FILES that are regular files in `directory`, reached through no symlink."""
    return [f for names in ENTRY_FILES.values() for f in names if _regular(directory, f)]


def main_scripts(directory: Path) -> list[str]:
    """The Nextflow entry scripts at the root of `directory` (#351): `main.nf` first when it is
    a regular file, then each other `*.nf` regular file, reached through no symlink, whose text
    holds an unnamed `workflow {` block, by name. At most MAX_SCRIPT_NAMES names are collected
    before they are sorted, and the first MAX_MAIN_SCRIPTS of them read, each up to MAX_FILE
    bytes and MAX_MAIN_SCRIPT_BYTES in all; a file that cannot be read, or is larger, is left
    out (SEC-ENTRY-01, -04)."""
    found = ["main.nf"] if _regular(directory, "main.nf") else []
    names: list[str] = []
    try:
        with os.scandir(directory) as entries:
            for entry in entries:
                if entry.name == "main.nf" or not MAIN_SCRIPT.fullmatch(entry.name):
                    continue
                if entry.is_file(follow_symlinks=False):  # no directory, FIFO nor symlink
                    names.append(entry.name)
                    if len(names) >= MAX_SCRIPT_NAMES:
                        break
    except OSError:
        return found
    left = MAX_MAIN_SCRIPT_BYTES
    for name in sorted(names)[:MAX_MAIN_SCRIPTS]:
        if left <= 0:
            break
        cap = min(MAX_FILE, left)
        try:
            text = _read(directory, name, cap=cap)  # `_read` checks the file again
        except (OSError, Unreadable, UnicodeDecodeError):  # TooLarge is an Unreadable
            left -= cap  # at most what was read
            continue
        if text is None:
            continue
        left -= len(text.encode())
        if UNNAMED_WORKFLOW.search(text):
            found.append(name)
    return found


def check_main_script(directory: Path, name: str, field: str) -> str:
    """A chosen Nextflow entry script (#351): a bare `*.nf` name, a regular file at the root of
    `directory` reached through no symlink; raises Invalid (`field`)."""
    if not MAIN_SCRIPT.fullmatch(name):
        raise Invalid(field, "a file name ending in .nf, at the pipeline's root")
    if not _regular(directory, name):
        raise Invalid(field, f"{name} is not a file at the pipeline's root")
    return name


def check_in_pipeline(directory: Path, value: str, field: str, kind: str) -> str:
    """A path inside the pipeline (`locations.check_pipeline_path`: dotted names allowed but
    `.git`, `.snakemake` and `.spectio`; T1 issues 1 and 2, 2026-12-08) to a regular file
    (`kind` "file") or a directory ("directory") of `directory`, reached through no symbolic
    link (`_open`); raises Invalid (`field`)."""
    try:
        locations.check_pipeline_path(value)
    except ValueError as exc:
        raise Invalid(field, str(exc)) from None
    try:
        fd = _open(directory, *value.split("/"))
    except OSError:
        fd = None
    if fd is not None:
        try:
            mode = os.fstat(fd).st_mode
        finally:
            os.close(fd)
        if stat.S_ISDIR(mode) if kind == "directory" else stat.S_ISREG(mode):
            return value
    raise Invalid(field, f"{value} is not a {kind} of the pipeline reached through no link")


def inspect_dir(
    directory: Path,
    default_name: str,
    scripts: list[str] | None = None,
    git_name: str | None = None,
    revision: str | None = None,
) -> Found:
    """What the launch form needs from a pipeline directory. Raises Invalid (`location`) when
    a schema or config file cannot be read. A directory with a Nextflow entry script other
    than `main.nf` is a Nextflow pipeline too (#351); `scripts`: `main_scripts`, when the
    caller has read them already. `git_name` and `revision` (#400): `resolve`'s `<org>/<repo>`
    of a Git location's URL path and its revision, which name the pipeline when the Nextflow
    manifest does not."""
    files = entry_files(directory)
    scripts = main_scripts(directory) if scripts is None else scripts
    engines = [
        e
        for e, names in ENTRY_FILES.items()
        if set(names) & set(files) or (e == "nextflow" and scripts)
    ]
    engine = engines[0] if len(engines) == 1 else None  # both or neither: no guess
    try:
        name, version, nf_profiles = nextflow_config(directory)
        schema, source = schema_of(directory)
    # Only the server's own words are shown: the messages of PyYAML, its constructors and the
    # decoder quote the file (SEC-161S3-04, SEC-161S5-03). JSONDecodeError: a position only.
    except UnicodeDecodeError:
        raise Invalid("location", "the pipeline's files cannot be read: not UTF-8 text") from None
    except (Unreadable, RecursionError, json.JSONDecodeError) as exc:
        raise Invalid("location", f"the pipeline's files cannot be read: {exc}") from None
    except (ValueError, TypeError, yaml.YAMLError):
        raise Invalid(
            "location", "the pipeline's files cannot be read: not JSON or YAML this server reads"
        ) from None
    version_source: VersionSource | None = "manifest" if version is not None else None
    if version is None and revision is not None:  # a fetched repository (#400)
        from_file = version_file(directory)
        if from_file is not None:
            version, version_source = from_file, "file"
        else:
            from_tag = tag_version(directory, revision)
            if from_tag is not None:
                version, version_source = from_tag, "tag"
    profiles = {"nextflow": nf_profiles, "snakemake": snakemake_profiles(directory)}
    shown = [p for e in (engines if engine is None else [engine]) for p in profiles[e]]
    return Found(
        engine_files=files,
        engine=engine,
        name=name or git_name or default_name,
        version=version,
        profiles=list(dict.fromkeys(shown)),
        schema=schema,
        schema_source=source,
        main_scripts=scripts,
        version_source=version_source,
    )


def _daemon(target: Callable[[], None]) -> None:
    threading.Thread(target=target, name="spectio-engine-versions", daemon=True).start()


class EngineVersions:
    """The version of each engine the server would launch with, or None (UX-296, UX-G2-04).
    Each check runs a login shell, and Nextflow starts a JVM: a second or more (FU-P3-109), so
    it runs off the request path: `warm` starts it at server start, and a stale answer is
    returned as is while one background refresh replaces it (CR-P3FU109-01). The answer is kept
    for `ttl_s`, one with an engine not found only for `failed_ttl_s` (CR-P3FU109-03). Only the
    very first call, before any answer, waits for the check."""

    def __init__(
        self,
        settings: Settings,
        ttl_s: float = VERSIONS_TTL_S,
        failed_ttl_s: float = VERSIONS_FAILED_TTL_S,
        clock: Callable[[], float] = time.monotonic,
        spawn: Callable[[Callable[[], None]], None] = _daemon,
    ) -> None:
        self._settings, self._ttl, self._failed_ttl = settings, ttl_s, failed_ttl_s
        self._clock, self._spawn = clock, spawn
        self._lock = threading.Lock()
        self._kept: tuple[float, dict[str, str | None]] | None = None
        self._refreshing = False
        self._ready = threading.Event()

    def _one(self, engine: str) -> str | None:
        try:
            return check_engine(engine, getattr(self._settings.engines, f"{engine}_cmd")).version
        except (EngineError, OSError):
            return None

    def _refresh(self) -> None:
        try:  # both engines at once: a cold check costs the slower one, not their sum
            found: dict[str, str | None] = dict.fromkeys(ENTRY_FILES)

            def one(engine: str) -> None:
                found[engine] = self._one(engine)

            # daemon threads, not a ThreadPoolExecutor, whose workers the interpreter joins at
            # exit: a slow check would hold a SIGTERM'd `spectio serve` (FU-P3-108c)
            threads = [threading.Thread(target=one, args=(e,), daemon=True) for e in ENTRY_FILES]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join()
            with self._lock:
                self._kept = (self._clock(), found)
        finally:
            with self._lock:
                self._refreshing = False
            self._ready.set()

    def warm(self) -> None:
        """Start a refresh unless one runs or the answer is fresh."""
        with self._lock:
            kept = self._kept
            ttl = self._failed_ttl if kept and None in kept[1].values() else self._ttl
            if self._refreshing or (kept is not None and self._clock() - kept[0] < ttl):
                return
            self._refreshing = True
        self._spawn(self._refresh)

    def __call__(self) -> dict[str, str | None]:
        self.warm()
        self._ready.wait()
        with self._lock:
            kept = self._kept
        return dict(kept[1]) if kept else dict.fromkeys(ENTRY_FILES)


def _params(request: Request, resolved: Resolved, engine: str | None, rel: str) -> Any:
    """Inspect's `params_file` (api §5.6): every top-level key of the file in `values`, or
    `values: null` and an `error` in words whatever went wrong, never a refusal; and what in it,
    or the file itself, loads code (SEC-PRE-FU87-01)."""
    # relaunch imports this module, so its check is imported here
    from spectio_server.api.relaunch import code_loading, writable_by_others

    values: dict[str, Any] | None = None
    error: str | None = None
    try:
        values = read_params(resolved.directory, rel)
    except ValueError as exc:
        error = envfile._clean(str(exc))  # at most 200 characters, no control one
    local = resolved.source == "local"
    file = str(resolved.directory / rel)

    def flagged() -> list[dict[str, Any]]:
        found = code_loading(resolved.location, local, values or {}, engine or "", [])
        if local:
            found.append(
                {
                    "field": "params_file",
                    "value": file,
                    "writable_by_others": writable_by_others(file),
                }
            )
        return found

    try:
        loading = request.app.state.files.run(flagged, READ_TIMEOUT_S)
    except Stalled as exc:
        raise Problem(503, "runner-offline", "File system not answering", str(exc)) from None
    return {"path": rel, "values": values, "code_loading": loading, "error": error}


def _config_check(request: Request, resolved: Resolved, path: str, engine: str | None) -> Any:
    """Inspect's `config_file` (FU-P3-121): the checks and the read of `POST /runs` (api §5.7),
    so the form says before Launch what Launch would refuse; `error` in Launch's words, null
    when it would be accepted. Only the path and the error are answered, never the bytes."""
    from spectio_server.api.extras import checked_config_file  # extras imports this module

    if engine is None:
        return {"path": path, "error": "choose the engine first"}
    try:
        checked_config_file(request, path, resolved.directory, engine)
    except Invalid as exc:
        return {"path": path, "error": exc.errors[0]["message"]}
    return {"path": path, "error": None}


def _profiles(given: str | None) -> list[str]:
    """Inspect's `profiles` (api §5.12): a comma list, each name as `POST /runs` takes it."""
    found = [] if given is None else [p for p in given.split(",") if p]
    for profile in found:
        if not PROFILE.fullmatch(profile):
            raise Invalid("profiles", "profile names: letters, digits, '.', '_' and '-'")
    return found


@router.get("/workflows:inspect")
def inspect(
    request: Request,
    location: str,
    revision: str | None = None,
    params_file: str | None = None,
    config_file: str | None = None,
    engine: Literal["nextflow", "snakemake"] | None = None,
    profiles: str | None = None,
    catalog: str | None = None,
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    chosen = _profiles(profiles)  # checked before anything is fetched, as params_file is
    if params_file is not None:  # before anything is fetched (SEC-PRE-FU87-04)
        with _as_invalid("params_file"):
            locations.check_params_file(params_file)
    resolved = resolve(settings.data_dir, location, revision)
    found = inspect_dir(
        resolved.directory,
        resolved.default_name,
        git_name=resolved.git_name,
        revision=resolved.revision,
    )
    params = None if params_file is None else _params(request, resolved, found.engine, params_file)
    # defaults imports targets, which imports this module
    from spectio_server.defaults import effective_defaults

    file_values = None if params is None else params.get("values")
    defaults, complete = effective_defaults(
        resolved.directory,
        request.app.state.target_engine,
        found.engine,
        chosen,
        found.schema,
        file_values if isinstance(file_values, dict) else None,
    )
    config = None
    if config_file is not None:
        config = _config_check(request, resolved, config_file, engine or found.engine)
    versions = request.app.state.engine_versions()
    sheets = samplesheets_of(resolved.directory, found.schema, found.engine)
    # inputs K: the catalog entry's descriptor, when the launch comes from one
    from spectio_server.api.catalog import descriptor_for  # catalog imports computes, …

    descriptor = None if catalog is None else descriptor_for(request, catalog, location)
    # the scenarios of 2026-12-08 (api §5.6): a Snakemake pipeline's tests and its software
    from spectio_server.api.scenarios import scenarios_of, software_of  # imports this module

    smk = found.engine == "snakemake"
    declared = _optional(engine_requirement, resolved.directory, found.engine)
    return {
        "location": resolved.location,
        "revision": resolved.revision,
        "engine": found.engine,
        "engine_files": found.engine_files,
        "main_scripts": found.main_scripts,  # #351
        "name": found.name,
        "version": found.version,
        "version_source": found.version_source,  # #400
        "engine_version": versions.get(found.engine) if found.engine else None,
        "engine_versions": versions,
        # next-wave T4: the versions the pipeline declares it supports, as it writes them
        "engine_requirement": declared,
        # T1 review §7: the same in words — `!>=25.10.4` reads as `25.10.4 or later`
        "engine_requirement_words": requirement_words(declared),
        "schema": found.schema,
        "schema_source": found.schema_source,
        "defaults": defaults,  # api §5.12: each parameter's value and where it comes from
        "defaults_complete": complete,
        "profiles": found.profiles,
        "params_file": params,
        "config_file": config,
        # api §5 (2026-12-07): the pipeline page's Inputs tab and README; left out when unread
        "samplesheets": sheets,
        "readme": readme_of(resolved.directory),
        # inputs K: the main input, its alternatives, references and output, for the cards
        "inputs": detect_inputs(found.schema, found.engine, defaults, sheets, descriptor),
        "tests": scenarios_of(resolved.directory) if smk else [],
        "software": software_of(resolved.directory) if smk else None,
        # cli §7.5: the static capability report; advice, never a refusal
        "check": check_of(resolved.directory, versions.get(found.engine) if found.engine else None),
    }


# --- Revisions of a repository ---------------------------------------------------------------

_SEMVER = re.compile(r"[vV]?(\d+(?:\.\d+)*)(?:[-.+]?(.*))?")
_revisions_kept: OrderedDict[str, tuple[float, dict[str, Any] | Invalid]] = OrderedDict()
_revisions_lock = threading.Lock()
_url_locks: dict[str, list[Any]] = {}  # url -> [lock, callers]: one `ls-remote` per URL at a time
_ls_slots = threading.BoundedSemaphore(LS_REMOTE_SLOTS)


def _now() -> float:
    return time.monotonic()


def _natural(text: str) -> tuple[tuple[int, int, str], ...]:
    """`rc2` before `rc10`: digits compare as numbers."""
    return tuple(
        (1, int(piece), "") if piece.isdigit() else (0, 0, piece)
        for piece in re.split(r"(\d+)", text)
        if piece
    )


def _newest_first(name: str) -> tuple[Any, ...]:
    """Sort key of a tag, to sort in reverse: a version beats a name, a higher one a lower one, a
    release its own pre-release (`1.0` over `1.0rc1`); names that are no version sort by name."""
    found = _SEMVER.fullmatch(name)
    if found is None:
        return (0, (), 0, (), name)
    numbers = [int(n) for n in found.group(1).split(".")]
    while len(numbers) > 1 and numbers[-1] == 0:
        numbers.pop()
    pre = found.group(2) or ""
    return (1, tuple(numbers), 0 if pre else 1, _natural(pre), name)


def parse_refs(listing: str) -> dict[str, Any]:
    """`git ls-remote --symref` output as `{default_branch, tags, branches}`: a peeled tag
    (`^{}`) gives its annotated tag the commit it points to; a name Spectio would refuse as a
    revision, and a line whose commit is not a full hex id, are left out."""

    def usable(name: str) -> bool:
        try:
            locations.check_revision(name)
        except ValueError:
            return False
        return True

    default: str | None = None
    tags: dict[str, str] = {}
    branches: dict[str, str] = {}
    for line in listing.splitlines():
        sha, _, ref = line.partition("\t")
        if sha.startswith("ref: refs/heads/") and ref == "HEAD":
            named = sha.removeprefix("ref: refs/heads/")
            default = named if usable(named) else None
        elif not COMMIT.fullmatch(sha):
            continue
        elif ref.startswith("refs/heads/"):
            branches[ref.removeprefix("refs/heads/")] = sha
        elif ref.startswith("refs/tags/"):
            name = ref.removeprefix("refs/tags/")
            peeled = name.endswith("^{}")
            name = name.removesuffix("^{}")
            if peeled or name not in tags:
                tags[name] = sha

    ordered = sorted((n for n in tags if usable(n)), key=_newest_first, reverse=True)
    names = sorted(n for n in branches if usable(n))
    if default in names:  # the default branch first
        names.remove(default)
        names.insert(0, str(default))
    return {
        "default_branch": default,
        "tags": [{"name": n, "commit": tags[n]} for n in ordered[:MAX_TAGS]],
        "branches": [{"name": n, "commit": branches[n]} for n in names[:MAX_BRANCHES]],
    }


def _kept_answer(url: str) -> dict[str, Any] | None:
    """A kept answer for `url`: its refs (`REVISIONS_TTL_S`), or its refusal, raised again
    (`VERSIONS_FAILED_TTL_S`)."""
    with _revisions_lock:
        kept = _revisions_kept.get(url)
        if kept is None:
            return None
        when, value = kept
        if isinstance(value, Invalid):
            if _now() - when >= VERSIONS_FAILED_TTL_S:
                return None
        elif _now() - when >= REVISIONS_TTL_S:
            return None
        _revisions_kept.move_to_end(url)
    if isinstance(value, Invalid):
        raise Invalid(value.errors[0]["field"], value.errors[0]["message"])
    return value


def _keep_answer(url: str, value: dict[str, Any] | Invalid) -> None:
    with _revisions_lock:
        _revisions_kept[url] = (_now(), value)
        _revisions_kept.move_to_end(url)
        while len(_revisions_kept) > REVISIONS_KEPT:
            _revisions_kept.popitem(last=False)


def list_revisions(url: str) -> dict[str, Any]:
    """The tags and branches of a Git repository, kept for `REVISIONS_TTL_S` (a failure, for
    `VERSIONS_FAILED_TTL_S`). No credential: no prompt, and no credential helper (the URL holds
    none). One lookup per URL at a time and `LS_REMOTE_SLOTS` in all (`429` beyond)."""
    kept = _kept_answer(url)
    if kept is not None:
        return kept
    with _revisions_lock:
        gate = _url_locks.setdefault(url, [threading.Lock(), 0])
        gate[1] += 1
    try:
        with gate[0]:
            kept = _kept_answer(url)  # a lookup of the same URL may have just ended
            if kept is not None:
                return kept
            if not _ls_slots.acquire(blocking=False):
                raise Problem(
                    429,
                    "rate-limited",
                    "Too many revision lookups",
                    "too many revision lookups, retry shortly",
                )
            try:
                listing = _git(
                    *_pins(url),
                    "-c",
                    "credential.helper=",
                    "-c",
                    "http.followRedirects=false",
                    "-c",
                    "http.lowSpeedLimit=1000",
                    "-c",
                    "http.lowSpeedTime=10",
                    "ls-remote",
                    "--symref",
                    "--",
                    url,
                    "HEAD",
                    "refs/heads/*",
                    "refs/tags/*",
                    timeout=LS_REMOTE_TIMEOUT_S,
                    did="listed",
                    max_out=LS_REMOTE_MAX_BYTES,
                    isolated=True,
                )
            except Invalid as exc:
                _keep_answer(url, exc)
                raise
            finally:
                _ls_slots.release()
            found = {"location": url, **parse_refs(listing)}
            _keep_answer(url, found)
            return found
    finally:
        with _revisions_lock:
            gate[1] -= 1
            if gate[1] == 0:
                _url_locks.pop(url, None)


@router.get("/workflows:revisions")
def revisions(location: str) -> dict[str, Any]:
    if len(location) > MAX_LOCATION:
        raise Invalid("location", f"longer than {MAX_LOCATION} characters")
    refuse_control("location", location)
    if location.startswith("/"):
        raise Invalid("location", "a local directory has no Git tags or branches")
    url, _ = git_url(location)  # the only value git sees
    return list_revisions(url)


def schema_defaults(schema: dict[str, Any] | None) -> dict[str, Any]:
    """The `default` of each parameter, at the top or in a group of `$defs` / `definitions`
    (the nf-core layout)."""
    found: dict[str, Any] = {}
    if not isinstance(schema, dict):
        return found
    groups = [schema]
    for key in ("$defs", "definitions"):
        if isinstance(schema.get(key), dict):
            groups += [g for g in schema[key].values() if isinstance(g, dict)]
    for group in groups:
        properties = group.get("properties")
        if isinstance(properties, dict):
            for name, prop in properties.items():
                if isinstance(prop, dict) and "default" in prop:
                    found.setdefault(name, prop["default"])
    return found

"""The git rules of a pipeline fetch, one copy for the server (`spectio_server.api.workflows`) and
the runner (`spectio.runner.checkout`): no terminal, a time limit, a protocol allow-list, fetch of
one commit, submodules held to https and ssh.

What differs between the two is passed in: `git` runs a git command and raises on failure, `run`
runs one and returns its result, `pins_for` gives the `-c` options that make a URL safe."""

import contextlib
import os
import re
import selectors
import signal
import subprocess
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

GIT_TIMEOUT_S = 300


class FetchError(Exception):
    """A fetch that failed: the field at fault (`location`) and a message that quotes no git
    output."""

    def __init__(self, field: str, message: str) -> None:
        super().__init__(message)
        self.field = field
        self.message = message


class OutputTooLarge(Exception):
    """A git command printed more than its cap; its process group was killed."""


def _kill_group(proc: subprocess.Popen[bytes] | subprocess.Popen[str]) -> None:
    with contextlib.suppress(ProcessLookupError):
        os.killpg(proc.pid, signal.SIGKILL)


PROXY_VARS = ("http_proxy", "https_proxy", "all_proxy", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY")


def git_env(isolated: bool, *, drop_proxy: bool = False) -> dict[str, str]:
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0"}
    if drop_proxy:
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


def run_capped(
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
    env: dict[str, str],
    timeout: float = GIT_TIMEOUT_S,
    max_out: int | None = None,
) -> subprocess.CompletedProcess[str]:
    """Run git with no terminal: it fails rather than ask for a password or a passphrase
    [to be validated on the EMBL login nodes]. A timeout kills its whole process group. With
    `max_out`, standard output is capped (`OutputTooLarge`)."""
    if max_out is not None:
        return run_capped(argv, env, timeout, max_out)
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


def failure_class(code: int, stderr: str) -> str:
    """What a failed git command says, as one class: git's own words can quote a URL, a path or a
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


def protocol_flags(schemes: tuple[str, ...]) -> list[str]:
    """No protocol but `schemes`."""
    allow = [a for s in schemes for a in ("-c", f"protocol.{s}.allow=always")]
    return ["-c", "protocol.allow=never", *allow]


def fetch_commit(
    git: Callable[..., Any],
    into: Path,
    url: str,
    commit: str,
    opts: list[str],
    *,
    isolated: bool,
) -> None:
    """`commit` of `url`, and nothing else, checked out in the new directory `into`."""
    git("init", str(into))
    git(
        *opts,
        "-C",
        str(into),
        "fetch",
        "--depth",
        "1",
        "--",
        url,
        commit,
        isolated=isolated,
    )
    git("-C", str(into), "checkout", "--detach", "FETCH_HEAD")


# --- Submodules ------------------------------------------------------------------------------

_SCP = re.compile(r"(?:[^@/:]+@)?([^/:]+):(?!//)(.+)")
MAX_SUBMODULE_DEPTH = 4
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

Run = Callable[..., "subprocess.CompletedProcess[str]"]


def _config_z(run: Run, argv: list[str]) -> dict[str, str]:
    """`git config -z --get-regexp` as {key: value}: NUL-separated records, the key up to the
    first newline, so that a newline inside a value cannot forge a record."""
    out = run(argv, isolated=True)
    if out.returncode != 0:  # nothing matched
        return {}
    pairs = (r.partition("\n") for r in out.stdout.split("\0") if r)
    return {key: value for key, _, value in pairs}


def _submodule_urls(run: Run, directory: Path) -> list[tuple[str, str]]:
    """`(path, url)` of each submodule, the URL as git itself resolved it (`git submodule init`
    writes it to the repository's config, a relative URL against the origin), then rewritten as
    SUBMODULE_FLAGS rewrite it: `git@github.com:` and `ssh://` to https, the scp form to ssh."""
    init = run(["git", *SUBMODULE_FLAGS, "-C", str(directory), "submodule", "init"], isolated=True)
    if init.returncode != 0:
        raise FetchError("location", "not fetched: the submodules could not be read")
    regexp = r"^submodule\..*\.(path|url)$"
    paths = _config_z(
        run,
        ["git", "-C", str(directory), "config", "-z", "-f", ".gitmodules", "--get-regexp", regexp],
    )
    urls = _config_z(
        run, ["git", "-C", str(directory), "config", "--local", "-z", "--get-regexp", regexp]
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


def submodules(
    directory: Path,
    run: Run,
    pins_for: Callable[[str], list[str]] | None,
    *,
    isolated: bool,
    depth: int = 0,
) -> None:
    """The fetched repository's submodules (T1 issue 7): `git submodule update --init
    --recursive` under SUBMODULE_FLAGS, so that a workdir's test data (rna-longseq-de-isoform's
    `.test/ngs-test-data`, MosaiCatcher's `workflow/data` and `.tests`) is there with its
    revision. A failure is an error that names the submodule (from git's own "submodule path
    '<name>'"), never its text. With `pins_for`, every submodule URL goes through it first, one
    level at a time (a nested `.gitmodules` is read once its parent is there)."""
    pins: list[str] = []
    found: list[tuple[str, str]] = []
    if pins_for is not None:
        found = _submodule_urls(run, directory)
        if found and depth >= MAX_SUBMODULE_DEPTH:
            raise FetchError("location", "not fetched: submodules nest too deep")
        opts: list[str] = []  # each `-c` value once
        for _, sub in found:
            opts += [o for o in pins_for(sub)[1::2] if o not in opts]
        pins = [a for o in opts for a in ("-c", o)]
        if not found:
            return
    recursive = [] if pins_for is not None else ["--recursive"]
    base = ["git", *SUBMODULE_FLAGS, *pins, "-C", str(directory), "submodule", "update", "--init"]
    # Shallow first: a whole nf-core/test-datasets (snakemake-workflows/chipseq's test data) did
    # not clone within GIT_TIMEOUT_S (T1 round 7); a host that serves no single commit gets the
    # plain update after it.
    try:
        for argv in ([*base, "--depth", "1", *recursive], [*base, *recursive]):
            out = run(argv, **({"isolated": True} if isolated else {}))  # a fake takes no more
            if out.returncode == 0:
                break
    except OSError as exc:
        raise FetchError("location", f"git cannot run on this machine: {exc}") from None
    if out.returncode != 0:
        hit = _SUBMODULE.search(out.stderr)
        name = "".join(c for c in hit[1] if c.isprintable())[:MAX_SUBMODULE_NAME] if hit else ""
        what = f"the submodule {name!r}" if name else "a submodule"
        said = failure_class(out.returncode, out.stderr)
        raise FetchError("location", f"not fetched: {what} could not be checked out ({said})")
    for path, _ in found:  # the next level, checked the same way
        submodules(directory / path, run, pins_for, isolated=isolated, depth=depth + 1)


COMMIT = re.compile(r"[0-9a-f]{40}|[0-9a-f]{64}")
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
        return run_capped([*argv, *args], git_env(True), COMMIT_TIMEOUT_S, MAX_GIT_LISTING)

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

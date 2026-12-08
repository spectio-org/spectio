"""How a pipeline location and revision are written (api §5, Imports are untrusted input; api
§5.6, SEC-PRE-FU87-02): pure checks shared by the server's inspect and `POST /runs`
(`spectio_server.api.workflows`, which wraps the errors in `Invalid` for its field) and by the
catalog file (`spectio.catalog`). Each raises ValueError with a message that never quotes the
value; none reads a directory or contacts a remote.

A location is an absolute path, or a Git repository: an `owner/repo` name (GitHub), or an
`https://` or `ssh://` URL, with no credentials and plain path parts only. Neither a location
nor a revision may hold a control character (SEC-P3T09-R5-05), and a revision never starts with
`-` (G5).
"""

import re
import unicodedata
from collections.abc import Sequence
from urllib.parse import urlsplit

GIT_SCHEMES: tuple[str, ...] = ("https", "ssh")
MAX_LOCATION = 4096  # characters (FU-P3-17)
GITHUB = "https://github.com"
SHORT_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_][A-Za-z0-9._-]{0,99}")
URL_CHARS = re.compile(r"[A-Za-z0-9._~:/@+-]+")  # no space, quote, `%`, `?`, `#` or backslash
HOST = re.compile(r"[a-z0-9]([a-z0-9.-]{0,252}[a-z0-9])?")
PART = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._-]{0,99}")  # never "", "." or ".."
REVISION = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._/-]{0,199}")  # never an option, never a path
# A path inside the pipeline (api §5.6, §5.7): 1 to 8 names, a leading `.` allowed (`.test`,
# `.tests`, `.github`: the test scenarios of 2026-12-08), never starting with `-`, never `.`,
# `..` or a name Git, Snakemake or Spectio keeps for itself (any case: a case-insensitive file
# system reads `.GIT` as `.git`).
PIPELINE_PART = re.compile(r"[A-Za-z0-9_.][A-Za-z0-9._-]{0,99}")
PIPELINE_RESERVED = frozenset({".", "..", ".git", ".snakemake", ".spectio"})
MAX_PIPELINE_PARTS = 8
PARAMS_SUFFIXES = (".json", ".yaml", ".yml")
CONFIG_SUFFIXES = {"nextflow": (".config",), "snakemake": PARAMS_SUFFIXES}  # api §5.7
MAX_CONFIG_PARTS = 32
OUTSIDE_ROOTS = "Choose a file in your home directory or in the pipeline"


def refuse_control(value: str) -> None:
    """Control characters, and the format and separator ones (Cf, Zl, Zp: bidi overrides,
    zero-width spaces, line separators) that hide or reorder text (FU-P3-17)."""
    if any(
        ord(c) < 32 or 127 <= ord(c) < 160 or unicodedata.category(c) in ("Cf", "Zl", "Zp")
        for c in value
    ):
        raise ValueError("must not hold control, format or separator characters")


def git_url(location: str, schemes: tuple[str, ...] = GIT_SCHEMES) -> tuple[str, tuple[str, ...]]:
    """The URL of a Git location, and the parts of the directory it is fetched into (`host`,
    then the path)."""
    if SHORT_NAME.fullmatch(location):
        location = f"{GITHUB}/{location}"
    try:
        url = urlsplit(location)
    except ValueError:  # its message quotes the netloc, credentials included (SEC-P3FU87A-01)
        raise ValueError("not a URL") from None
    if url.scheme not in schemes or not location.startswith(f"{url.scheme}://"):
        allowed = ", ".join(f"{s}://" for s in schemes)
        raise ValueError(f"give an absolute path, an owner/repo name or a URL ({allowed})")
    if not URL_CHARS.fullmatch(location):
        raise ValueError("the URL holds a character Spectio does not accept")
    try:
        host, user, password = url.hostname or "", url.username, url.password
        url.port  # noqa: B018 - raises ValueError on a bad port
    except ValueError:  # its message quotes the port
        raise ValueError("not a URL: a port is not a number from 0 to 65535") from None
    if password is not None or (user is not None and url.scheme != "ssh"):
        raise ValueError("credentials do not belong in the URL")
    if host.startswith("-") or (user or "").startswith("-"):  # ssh would read it as an option
        raise ValueError("the URL names no valid host")
    if url.scheme == "file":
        if host not in ("", "localhost"):
            raise ValueError("a file:// URL names no host")
        host = "local"
    elif not HOST.fullmatch(host):
        raise ValueError("the URL names no valid host")
    parts = url.path.strip("/").split("/")
    parts[-1] = parts[-1].removesuffix(".git")
    if len(parts) > 20 or not all(PART.fullmatch(p) for p in parts):
        raise ValueError("the URL's path must be plain names: no '.', '..' or ''")
    return location, (host, *parts)


def check_location(location: str) -> str:
    """A location as `workflows.resolve` takes it, without the fetch and without reading the
    directory (api §5.6)."""
    if len(location) > MAX_LOCATION:
        raise ValueError(f"longer than {MAX_LOCATION} characters")
    refuse_control(location)
    if not location.startswith("/"):
        git_url(location)
    return location


def check_revision(revision: str | None) -> str:
    if not revision:
        raise ValueError("a Git repository needs a revision: a tag, a branch or a commit")
    refuse_control(revision)
    if not REVISION.fullmatch(revision) or ".." in revision or revision.endswith("/"):
        raise ValueError(
            "a tag, a branch or a commit: letters, digits, '.', '_', '-' and '/', "
            "never starting with '-'"
        )
    return revision


def check_pipeline_path(value: str) -> str:
    """A path inside the pipeline (api §5.6): 1 to 8 PIPELINE_PART names joined by `/`, none of
    them in PIPELINE_RESERVED; never absolute, empty, or starting with `-`. Reads nothing: the
    caller opens it from the pipeline's directory with no symbolic link on the way, so it
    resolves inside the checkout."""
    parts = value.split("/")
    if len(parts) > MAX_PIPELINE_PARTS or not all(
        PIPELINE_PART.fullmatch(p) and p.lower() not in PIPELINE_RESERVED for p in parts
    ):
        raise ValueError(
            "a path inside the pipeline: 1 to 8 names joined by '/', "
            "never '.', '..', .git, .snakemake or .spectio"
        )
    return value


def check_params_file(value: str) -> str:
    """A path inside the pipeline (`check_pipeline_path`), ending .json, .yaml or .yml
    (api §5.6)."""
    check_pipeline_path(value)
    if not value.endswith(PARAMS_SUFFIXES):
        raise ValueError("a .json, .yaml or .yml file")
    return value


def check_config_file(value: str, roots: Sequence[str], engine: str) -> tuple[str, tuple[str, ...]]:
    """The extra config file of a launch (api §5.7, FU-P3-110a): an absolute path under one of
    `roots` (the user's home, both as written and resolved, and the pipeline's directory), then
    1 to `MAX_CONFIG_PARTS` PART names, the last with a suffix of `engine`. Returns the root
    as given in `roots` (a trailing '/' kept), the longest that holds the path, and the parts
    after it; reads nothing."""
    if len(value) > MAX_LOCATION:
        raise ValueError(f"longer than {MAX_LOCATION} characters")
    refuse_control(value)
    if not value.startswith("/"):
        raise ValueError("an absolute path, starting with '/'")
    under = [r for r in roots if value.startswith(r.rstrip("/") + "/")]
    if not under:
        raise ValueError(OUTSIDE_ROOTS)
    root = max(under, key=lambda r: len(r.rstrip("/")))
    parts = tuple(value[len(root.rstrip("/")) + 1 :].split("/"))
    if len(parts) > MAX_CONFIG_PARTS or not all(PART.fullmatch(p) for p in parts):
        raise ValueError(
            f"1 to {MAX_CONFIG_PARTS} plain names after the directory: no '.', '..' or ''"
        )
    suffixes = CONFIG_SUFFIXES[engine]
    if not parts[-1].endswith(suffixes):
        raise ValueError(f"a {' or '.join(suffixes)} file")
    return root, parts

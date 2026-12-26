"""A run's results directory, read only (P1 Task 31; api §5 note of 2026-10-28, Results;
dev-env §15.3 req. 13 and 14).

`results_dir` is the directory recorded on the run at launch (`runs.results_dir`): Nextflow's
`params.outdir` resolved against the launch directory, Snakemake's launch directory. One
outside the launch directory is opened by its path, then refused by inode when it is or holds
the runs root or the home directory, or lies in the runs root (SEC-P3T31-01). Below it, every
read is the confined walk of `files.confine`; a last-component symlink is followed only
into a task directory of the run's work directory (a `publishDir` in `'symlink'` mode). No part
of a path may be `.spectio` or `.snakemake`, compared without case: those hold the head's and
the engine's own files, which are served by their routes or not at all.

A listing reads one folder, at most `MAX_ENTRIES` entries (`scandir` stops there), folders
first. The survey walks the tree below the root breadth first and stops after `SEARCH_ENTRIES`
entries visited or `SEARCH_S` seconds (req. 14, SEC-157). It finds the reports, the `.html` and
`.htm` files to `REPORT_DEPTH` levels below the root, of which MultiQC's come first and
`MAX_REPORTS` are kept (CR-P3T31-01: a cap on the search would drop a MultiQC report found
late). It also counts the files it visits, at any depth, by type: in all, and for each folder at
the root, with that folder's first `PREVIEW` names (the Results tab's header and folder cards).
A `.zarr` folder counts as one file and is not walked. A cut walk marks the counts `partial`. Every
function that touches the file system runs in the file pool (`files.pool`) and returns data,
never an open file.

The reads below the root (`list_results`, `stat_result`, `open_raw`, `read_chunk`,
`read_result_text`) take any `Tree`: a results directory (`Where`), or a Nextflow attempt's work
directory (`files.taskfiles.TaskDir`, FU-P3-85e), each with its own roots and hidden names.
"""

import os
import posixpath
import stat
import time
from collections import Counter, deque
from collections.abc import Callable, Iterator, Mapping
from contextlib import AbstractContextManager, ExitStack, contextmanager
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from typing import Any, BinaryIO, Protocol, cast

from spectio.runner.rundir import run_paths
from spectio_server.files.confine import (
    MAX_READ,
    Entry,
    NotAllowed,
    NotFound,
    RemoteFile,
    RemoteRoot,
    Root,
    entry_confined,
    list_confined,
    open_confined,
    open_dir,
    open_root,
    read_at,
    safe_rel,
    servable_name,
)
from spectio_server.files.taskfiles import Served, read_text, run_root

MAX_ENTRIES = 1000  # of one listing
MAX_REPORTS = 50
REPORT_DEPTH = 4  # a report at most this many levels below the root (a file at the root: 1)
SEARCH_ENTRIES = 10_000
SEARCH_S = 5.0
CHUNK = MAX_READ  # one read of a raw file
REPORT_SUFFIXES = (".html", ".htm")
ENGINE_DIRS = frozenset({".spectio", ".snakemake", ".nextflow"})  # never part of a results path
MULTIQC = "multiqc_report.html"
PREVIEW = 3  # the first names of a root folder the survey keeps
MAX_TYPES = 12  # the types kept per count, most files first
MAX_FOLDERS = 100  # the root folders counted
COMPRESSED = frozenset({"gz", "bgz", "bz2", "xz", "zst"})  # `x.vcf.gz` is of type `vcf.gz`
MISSING = "the directory does not exist yet"

clock = time.monotonic  # the search's clock (a test moves it)


class Tree(Protocol):
    """A root the reads below it are confined to: `roots()` opens it (None while it does not
    exist yet) with the run's work directory its links may point into; `shown` keeps the
    entries a listing shows."""

    def roots(self) -> AbstractContextManager[tuple[Root | None, Root | None]]: ...

    def shown(self, entry: Entry) -> bool: ...


@dataclass(frozen=True)
class Where:
    """A run's results directory and the run whose work directory its links may point into
    (a Resume's lineage root)."""

    runs_root: Path
    run_id: str
    results_dir: str
    # central mode: the run's `launch` directory on its owner's runner, for every read
    remote: Callable[[str], RemoteRoot] | None = None

    def roots(self) -> AbstractContextManager[tuple[Root | None, Root | None]]:
        return _roots(self) if self.remote is None else _remote_roots(self, self.remote)

    def shown(self, entry: Entry) -> bool:
        """Not an engine directory, and a name the raw route serves (SEC-P3T31-04)."""
        return entry.name.casefold() not in ENGINE_DIRS and servable_name(entry.name)


@dataclass(frozen=True)
class Report:
    path: str
    title: str
    group: str | None
    size: int | None = None
    mtime: float | None = None


@dataclass
class Tally:
    """The files counted below one folder: how many, their bytes, the latest change, by type."""

    files: int = 0
    size: int = 0
    mtime: float | None = None
    types: Counter[str] = field(default_factory=Counter)

    def add(self, name: str, size: int | None, mtime: float | None) -> None:
        self.files += 1
        self.size += size or 0
        if mtime is not None and (self.mtime is None or mtime > self.mtime):
            self.mtime = mtime
        self.types[file_type(name)] += 1

    def top_types(self) -> list[tuple[str, int]]:
        return sorted(self.types.items(), key=lambda t: (-t[1], t[0]))[:MAX_TYPES]


@dataclass(frozen=True)
class Folder:
    name: str
    tally: Tally
    first: list[str]  # its first `PREVIEW` names, folders first, a folder's ending in `/`


@dataclass(frozen=True)
class Survey:
    reports: list[Report]
    tally: Tally  # every file counted
    folders: list[Folder]  # the root's folders, by name, at most `MAX_FOLDERS`
    partial: bool  # the walk stopped at a cap: the counts are a lower bound


def file_type(name: str) -> str:
    """The lower-case extension, with the one before a compression suffix (`vcf.gz`); `""`
    for none."""
    parts = name.lower().split(".")[1:]
    if not parts or not parts[-1]:
        return ""
    if parts[-1] in COMPRESSED and len(parts) > 1:
        return f"{parts[-2]}.{parts[-1]}"
    return parts[-1]


# --- At launch ---------------------------------------------------------------------------


def results_dir(
    engine: str,
    run_id: str,
    runs_root: Path,
    launch_dir: str,
    params: Mapping[str, Any],
    default_outdir: str | None,
) -> str | None:
    """The results directory of a run, as text, or None when it is unknown: Snakemake's launch
    directory; Nextflow's `params.outdir` (else the schema's default), resolved against the
    launch directory and normalised. None also for an `outdir` whose listing would serve more
    than results: one that holds the runs root or the home directory (`/`, `..`, `$HOME`), one
    under the runs root but not in the run's launch directory (a work directory, `.spectio/`,
    another run), one with an `ENGINE_DIRS` part, one with a `..` part (or a `.` part, when
    absolute), one with a dot directory (`~/.ssh`) outside or below the launch directory, or
    one `servable_name` refuses (SEC-P3T31-06). The launch directory itself (`.`) is served
    with its `.nextflow/` hidden (CR-P3T31-08). The check is on the text; `_roots` checks the
    folder itself when it serves it."""
    if engine == "snakemake":
        return launch_dir
    outdir = params.get("outdir", default_outdir)
    if not isinstance(outdir, str) or not outdir or not servable_name(outdir):
        return None
    absolute = outdir.startswith("/")
    bad = (".", "..") if absolute else ("..",)  # a relative `.` is dropped by normpath (CR-07)
    if any(part in bad for part in outdir.split("/")[absolute:]):
        return None  # the system may resolve `..` through a link: never guessed from the text
    found = posixpath.normpath(posixpath.join(launch_dir, outdir))
    found = "/" + found.lstrip("/")  # `//x` is `/x` (normpath keeps two slashes)
    root = str(runs_root)
    if _holds(found, root) or _holds(found, str(Path.home())):
        return None
    if _holds(root, found) and not _holds(launch_dir, found):
        return None
    if any(part.casefold() in ENGINE_DIRS for part in found.split("/")):
        return None
    below = found[len(launch_dir) :] if _holds(launch_dir, found) else found
    if any(part.startswith(".") for part in below.split("/")):
        return None  # `~/.ssh`, a dot directory in the launch directory (SEC-P3T31-03)
    return found


def _holds(folder: str, path: str) -> bool:
    """`path` is `folder` or below it, by their text."""
    folder = folder.rstrip("/") + "/"
    return (path.rstrip("/") + "/").startswith(folder)


# --- Names -------------------------------------------------------------------------------


def check_rel(path: str) -> PurePosixPath | None:
    """`path` as a relative path below the results root, None for the root itself (`""`);
    raises NotAllowed as `safe_rel` does, and for an engine directory on the way."""
    if path == "":
        return None
    rel = safe_rel(path)
    if any(part.casefold() in ENGINE_DIRS for part in rel.parts):
        raise NotAllowed("not a results file: the engine's own directory")
    return rel


@contextmanager
def _remote_roots(
    where: Where, remote: Callable[[str], RemoteRoot]
) -> Iterator[tuple[Root | None, Root | None]]:
    """`_roots` through the runner: only a results directory in the launch directory, which is
    all the runner serves of one. The runner follows the published links itself, so there is no
    work directory here."""
    launch_dir = str(run_paths(where.runs_root, where.run_id).launch_dir)
    if not _holds(launch_dir, where.results_dir):
        raise NotFound("results outside the launch directory are not read through a runner yet")
    rel = where.results_dir[len(launch_dir) + 1 :]
    top = remote("launch")
    root: RemoteRoot | None = top.sub(safe_rel(rel).parts) if rel else top
    try:
        if root is not None:
            root.entries(())
    except NotFound:
        root = None
    # the readers of a results directory use only what a RemoteRoot does (list, stat, open)
    yield cast("Root | None", root), None


@contextmanager
def _roots(where: Where) -> Iterator[tuple[Root | None, Root | None]]:
    """The results root (None while it does not exist) and the run's work directory (None when
    it cannot be opened: no link is then followed)."""
    launch_dir = str(run_paths(where.runs_root, where.run_id).launch_dir)
    with ExitStack() as stack:
        work: Root | None
        try:
            work = stack.enter_context(run_root(where.runs_root, where.run_id, "work"))
        except (NotFound, NotAllowed):
            work = None
        root: Root | None
        try:
            if where.results_dir == launch_dir:
                root = stack.enter_context(run_root(where.runs_root, where.run_id, "launch"))
            elif _holds(launch_dir, where.results_dir):
                launch = stack.enter_context(run_root(where.runs_root, where.run_id, "launch"))
                rel = safe_rel(where.results_dir[len(launch_dir) + 1 :])
                root = open_dir(launch, rel)
                stack.callback(os.close, root.fd)
            else:
                root = open_root(where.results_dir)
                stack.callback(os.close, root.fd)
                _refuse_aliases(root.fd, where.runs_root)
        except NotFound:
            root = None
        yield root, work


_UP = getattr(os, "O_PATH", os.O_RDONLY) | os.O_DIRECTORY | os.O_CLOEXEC


def _chain(fd: int) -> list[tuple[int, int]]:
    """(st_dev, st_ino) of the folder `fd` and of each folder above it, up to `/`, walked with
    `openat(fd, "..")`: the folders as the system holds them, whatever path named them."""
    found: list[tuple[int, int]] = []
    fd = os.dup(fd)
    try:
        while True:
            st = os.fstat(fd)
            if found and found[-1] == (st.st_dev, st.st_ino):
                return found  # `/` is its own parent
            found.append((st.st_dev, st.st_ino))
            parent = os.open("..", _UP, dir_fd=fd)
            os.close(fd)
            fd = parent
    finally:
        os.close(fd)


def _chain_of(path: Path) -> list[tuple[int, int]]:
    fd = os.open(path, _UP)
    try:
        return _chain(fd)
    finally:
        os.close(fd)


def _refuse_aliases(fd: int, runs_root: Path) -> None:
    """Raise NotAllowed for a root opened by its absolute path that is the runs root, the home
    directory or a folder above either, or lies below the runs root: compared by inode, so no
    `//`, `/proc/self/root` or symlinked folder on the way names them by another path
    (SEC-P3T31-01). Also for one whose path, as the kernel holds it, has a dot directory, or
    that is or lies in `~/.nextflow`, by inode (SEC-P3T31-03)."""
    mine, runs, home = _chain(fd), _chain_of(runs_root), _chain_of(Path.home())
    if mine[0] in runs or mine[0] in home or runs[0] in mine:
        raise NotAllowed("not a results directory: it holds or lies in Spectio's runs")
    if any(part.startswith(".") for part in os.readlink(f"/proc/self/fd/{fd}").split("/")):
        raise NotAllowed("not a results directory: a hidden folder")
    try:
        secrets = _chain_of(Path.home() / ".nextflow")[0]
    except OSError:
        return  # no ~/.nextflow
    if secrets in mine:
        raise NotAllowed("not a results directory: it lies in ~/.nextflow")


# --- Listing and search ------------------------------------------------------------------


def list_results(where: Tree, rel: PurePosixPath | None) -> tuple[bool, list[Entry], bool]:
    """(exists, entries folders first then by name, truncated) of one folder; raises NotFound
    for a missing folder below an existing root, NotAllowed for a refused one."""
    with where.roots() as (root, work):
        if root is None:
            if rel is None:
                return False, [], False
            raise NotFound(MISSING)
        found = list_confined(root, rel or PurePosixPath("."), MAX_ENTRIES, work=work)
    entries = sorted(filter(where.shown, found.entries), key=lambda e: (e.type != "dir", e.name))
    return True, entries, found.truncated


def _report(rel: PurePosixPath, size: int | None, mtime: float | None) -> Report:
    multiqc = rel.name.endswith(MULTIQC)
    title = "MultiQC report" if multiqc else rel.name.rsplit(".", 1)[0]
    group = None if str(rel.parent) == "." else str(rel.parent)
    return Report(str(rel), title, group, size, mtime)


def stat_result(where: Tree, rel: PurePosixPath) -> Entry:
    """The listing's entry for `rel` (`stat` route, api §5.3); raises NotFound when the listing
    would not show it, NotAllowed for a refused folder on the way."""
    with where.roots() as (root, work):
        if root is None:
            raise NotFound(MISSING)
        found = entry_confined(root, rel, work=work)
    if found is None:
        raise NotFound(f"{rel}: no such entry")
    return found


def survey(where: Where) -> Survey:
    """The reports below the root, at most `MAX_REPORTS`, MultiQC's first, then by path (a
    folder's together); and the files counted, in all and by root folder."""
    walk = _Walk()
    with where.roots() as (root, work):
        if isinstance(root, RemoteRoot):
            walk.run_remote(root)
        elif root is not None:
            walk.run(root, work)
    reports = sorted(walk.reports, key=lambda r: (not r.path.endswith(MULTIQC), r.path))
    folders = [
        Folder(name, walk.folders[name], _first(walk.children[name]))
        for name in sorted(walk.folders)[:MAX_FOLDERS]
    ]
    return Survey(reports[:MAX_REPORTS], walk.tally, folders, walk.partial)


def _first(children: list[tuple[bool, str]]) -> list[str]:
    return [name + ("" if is_file else "/") for is_file, name in sorted(children)[:PREVIEW]]


@dataclass
class _Walk:
    reports: list[Report] = field(default_factory=list)
    tally: Tally = field(default_factory=Tally)
    folders: dict[str, Tally] = field(default_factory=dict)
    children: dict[str, list[tuple[bool, str]]] = field(default_factory=dict)
    partial: bool = False

    def run(self, root: Root, work: Root | None) -> None:
        start, visited = clock(), 0
        todo: deque[PurePosixPath] = deque([PurePosixPath(".")])
        while todo:
            folder = todo.popleft()
            try:
                fd = open_dir(root, folder).fd if str(folder) != "." else os.dup(root.fd)
            except (NotAllowed, NotFound, OSError):
                continue
            try:
                with os.scandir(fd) as items:
                    for item in items:
                        visited += 1
                        if visited > SEARCH_ENTRIES or clock() - start > SEARCH_S:
                            self.partial = True
                            return
                        if not servable_name(item.name):
                            continue  # counted, never queued nor reported (SEC-P3T31-04)
                        found = _kind(root, folder / item.name, fd, work)
                        if found is not None:
                            self.visit(folder / item.name, *found)
                            if found[0] == "dir":
                                todo.append(folder / item.name)
            finally:
                os.close(fd)

    def run_remote(self, root: RemoteRoot) -> None:
        """`run` through the runner, one listing per folder, under the same caps. A link the
        runner did not follow is not counted; a name it sends is checked."""
        start, visited = clock(), 0
        todo: deque[PurePosixPath] = deque([PurePosixPath(".")])
        while todo:
            folder = todo.popleft()
            if clock() - start > SEARCH_S:
                self.partial = True
                return
            try:
                found, cut = root.entries(folder.parts)
            except (NotAllowed, NotFound):
                continue
            self.partial = self.partial or cut
            for name, st in found.items():
                visited += 1
                if visited > SEARCH_ENTRIES:
                    self.partial = True
                    return
                if name in ("", ".", "..") or "/" in name or not servable_name(name):
                    continue
                if name.casefold() in ENGINE_DIRS or stat.S_ISLNK(st.st_mode):
                    continue
                kind = "file"
                if stat.S_ISDIR(st.st_mode):
                    kind = "zarr" if name.lower().endswith(".zarr") else "dir"
                self.visit(folder / name, kind, cast("os.stat_result", st))
                if kind == "dir":
                    todo.append(folder / name)

    def visit(self, rel: PurePosixPath, kind: str, st: os.stat_result | None) -> None:
        """Count `rel`: a folder at the root starts its own count, a `.zarr` folder counts as
        one file, and an HTML file to `REPORT_DEPTH` levels is a report."""
        top = rel.parts[0]
        if len(rel.parts) == 2 and top in self.children:
            self.children[top].append((kind == "file", rel.name))
        if kind == "dir" and len(rel.parts) == 1:
            self.folders[top] = Tally()
            self.children[top] = []
        elif kind == "zarr" or kind == "file":
            size = st.st_size if kind == "file" and st is not None else None
            mtime = st.st_mtime if st is not None else None
            for tally in (self.tally, self.folders.get(top) if len(rel.parts) > 1 else None):
                if tally is not None:
                    tally.add(rel.name, size, mtime)
            if (
                kind == "file"
                and len(rel.parts) <= REPORT_DEPTH
                and rel.name.lower().endswith(REPORT_SUFFIXES)
            ):
                self.reports.append(_report(rel, size, mtime))


def _kind(
    root: Root, rel: PurePosixPath, dir_fd: int, work: Root | None
) -> tuple[str, os.stat_result | None] | None:
    """`dir` (a folder to walk), `zarr` (a `.zarr` folder), or `file` (a regular file of the
    user, or a published link to one), with its `stat`; None otherwise."""
    if rel.name.casefold() in ENGINE_DIRS:
        return None
    try:
        st = os.stat(rel.name, dir_fd=dir_fd, follow_symlinks=False)
    except OSError:
        return None
    if st.st_uid != os.geteuid():
        return None
    if stat.S_ISDIR(st.st_mode):
        return ("zarr", st) if rel.name.lower().endswith(".zarr") else ("dir", st)
    if stat.S_ISREG(st.st_mode):
        return "file", st
    if stat.S_ISLNK(st.st_mode):
        try:
            with open_confined(root, rel, work=work) as f:
                st = os.fstat(f.fileno())
        except (NotAllowed, NotFound, OSError):
            return None
        return ("file", st) if stat.S_ISREG(st.st_mode) else None
    return None


# --- Raw files ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Raw:
    """A results file at its first opening: its size, its identity, and its first bytes."""

    size: int
    # (st_dev, st_ino), or through a runner its (dev, inode, size, mtime); compared on every
    # later chunk
    ident: tuple[int, ...]
    first: bytes  # at most `head` bytes from the start; empty for a file over the cap


class Replaced(NotAllowed):
    """The file read for a later chunk is not the one first opened (api §5.3)."""


def open_raw(where: Tree, rel: PurePosixPath, cap: int | None, head: int) -> Raw:
    """The file `rel` at its first opening, its first `head` bytes (at most `CHUNK`) read only
    when its size is at most `cap` (None: no cap); raises NotFound or NotAllowed. A ranged
    imaging read asks 4 bytes or none, then reads its range from its own start (api §5.3.1)."""
    with where.roots() as (root, work):
        if root is None:
            raise NotFound(MISSING)
        with open_confined(root, rel, work=work) as f:
            if isinstance(f, RemoteFile):
                if not f.ident:
                    raise NotAllowed("the runner is too old to send files: update it")
                size, ident = f.size, f.ident
            else:
                st = os.fstat(f.fileno())
                size, ident = st.st_size, (st.st_dev, st.st_ino)
            small = cap is None or size <= cap
            want = min(size, head, CHUNK) if small and head else 0
            return Raw(size, ident, _same(f, rel, 0, want, ident) if want else b"")


def _same(f: BinaryIO, rel: PurePosixPath, start: int, n: int, ident: tuple[int, ...]) -> bytes:
    """`n` bytes from `start`; raises Replaced when the file they came from is not `ident`."""
    if isinstance(f, RemoteFile):  # each answer says which file its bytes are of
        data, now = f.read_stamped(start, n)
    else:
        st = os.fstat(f.fileno())
        data, now = read_at(f, start, n), (st.st_dev, st.st_ino)
    if now != ident:
        raise Replaced(f"{rel}: replaced while it was read")
    return data


def read_chunk(
    where: Tree, rel: PurePosixPath, start: int, n: int, ident: tuple[int, ...]
) -> bytes:
    """At most `n` bytes (at most `CHUNK`) of the file `rel` from `start`; raises Replaced when
    the file opened is not `ident`."""
    with where.roots() as (root, work):
        if root is None:
            raise NotFound(MISSING)
        with open_confined(root, rel, work=work) as f:
            return _same(f, rel, start, min(n, CHUNK), ident)


def read_result_text(
    where: Tree,
    rel: PurePosixPath,
    *,
    max_bytes: int,
    byte_range: tuple[int, int | None] | None,
) -> Served:
    """The text of the file `rel`, by the Job files reader (api §5.3)."""
    with where.roots() as (root, work):
        if root is None:
            raise NotFound(MISSING)
        with open_confined(root, rel, work=work) as f:
            return read_text(f, rel.name, max_bytes=max_bytes, byte_range=byte_range)

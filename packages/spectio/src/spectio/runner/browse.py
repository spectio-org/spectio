"""One directory of the runner's machine, listed for the launch form's Browse (next-wave T4,
2026-12-07): the server's own runner in local mode, the user's runner over the channel in central
mode (`channel.answer_request`, op `browse`).

The rules, each one tested (`tests/test_browse.py`):

- the path is absolute; `os.path.realpath` resolves its symlinks and `..`, and the result must lie
  in one of the allowed roots: the runner's home, its runs root, its `allowed_locations` (path
  entries) and `/scratch/<user>` when it exists. Anything else is `outside`;
- the resolved path is then walked from the root's descriptor, one component at a time with
  `O_NOFOLLOW`, so a directory swapped for a symlink after the check is refused, never followed;
- a listing shows what this account can read (`os.access`): an entry it cannot read is left out,
  and a directory it cannot list is `unreadable`. A link is shown only when its target lies in a
  root, as its target's kind. Names that start with `.` or hold a control character are left out;
- at most `LIST_MAX` entries, folders first, and `truncated` says when there were more;
- nothing here opens a file for reading: only directories are opened, files are `stat`ed;
- `tree` (inputs K, 2026-12-08) lists a folder two levels down under the same rules, at most
  5,000 entries, for the picker's counts and a folder input's preview of samples;
- `writable` (inputs follow-ups, 2026-12-08) says whether this account can write a folder or
  create it, from the deepest folder that exists, under the same walk; it creates nothing.
"""

import getpass
import os
import stat
from pathlib import Path
from typing import Any

LIST_MAX = 1000
PATH_MAX = 4096
# `tree` (inputs K): what a folder holds two levels down, for the picker's counts and a folder
# input's preview of samples
TREE_DEPTH = 2
TREE_MAX = 5000


class Refused(Exception):
    """A browse this runner will not answer; `code` is one of `not-allowed` (not an absolute
    path), `outside` (out of the roots), `not-found`, `unreadable`."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def roots(runs_root: Path, allowed: list[str] | None, home: Path | None = None) -> list[str]:
    """The allowed roots, resolved, each once, those that are directories: home, the runs
    root, each path of `allowed_locations` (a URL prefix is not a folder), `/scratch/<user>`."""
    found = [home or Path.home(), runs_root, *(Path(a) for a in allowed or [] if "://" not in a)]
    found.append(Path("/scratch") / getpass.getuser())
    out: list[str] = []
    for path in found:
        real = os.path.realpath(path)
        if real not in out and os.path.isdir(real):
            out.append(real)
    return out


def _within(real: str, root: str) -> bool:
    return real == root or real.startswith(root.rstrip("/") + "/")


def _root_of(real: str, allowed: list[str]) -> str | None:
    """The deepest root that holds `real`: the walk starts there."""
    holding = [r for r in allowed if _within(real, r)]
    return max(holding, key=len) if holding else None


def _shown(name: str) -> bool:
    if name.startswith("."):
        return False
    try:
        name.encode()  # a lone surrogate is not a name the UI can send back
    except UnicodeEncodeError:
        return False
    return not any(ord(c) < 32 or 0x7F <= ord(c) <= 0x9F for c in name)


def _walk(root: str, parts: list[str]) -> int:
    """A descriptor on `root/parts…`, each step `O_NOFOLLOW`: a link on the way is refused."""
    try:
        fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
    except FileNotFoundError:
        raise Refused("not-found") from None
    except OSError:
        raise Refused("unreadable") from None
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
    try:
        for name in parts:
            try:
                child = os.open(name, flags, dir_fd=fd)
            except FileNotFoundError:
                raise Refused("not-found") from None
            except OSError as exc:
                # a link swapped in (ELOOP, or ENOTDIR on some systems) or no permission
                code = "unreadable" if isinstance(exc, PermissionError) else "outside"
                raise Refused(code) from None
            os.close(fd)
            fd = child
        return fd
    except BaseException:
        os.close(fd)
        raise


def _kind(mode: int) -> str | None:
    return "dir" if stat.S_ISDIR(mode) else "file" if stat.S_ISREG(mode) else None


def browse(path: str, allowed: list[str], cap: int = LIST_MAX) -> dict[str, Any]:
    """`path` on this machine: a file's kind and size, or a directory's entries."""
    if not isinstance(path, str) or not path.startswith("/") or "\x00" in path:
        raise Refused("not-allowed")
    if len(path.encode(errors="replace")) > PATH_MAX:
        raise Refused("not-allowed")
    real = os.path.realpath(path)
    root = _root_of(real, allowed)
    if root is None:
        raise Refused("outside")
    rel = [p for p in real[len(root) :].split("/") if p]
    parent = os.path.dirname(real) if real != root else None
    base = {
        "path": real,
        "root": root,
        "parent": parent if parent is not None and _root_of(parent, allowed) else None,
    }
    fd = _walk(root, rel[:-1]) if rel else _walk(root, [])
    try:
        if rel:  # the last step: a file is stat'ed, never opened
            try:
                st = os.stat(rel[-1], dir_fd=fd, follow_symlinks=False)
            except FileNotFoundError:
                raise Refused("not-found") from None
            except PermissionError:
                raise Refused("unreadable") from None
            kind = _kind(st.st_mode)
            if kind is None:  # a link swapped in since realpath, a FIFO, a device
                raise Refused("outside" if stat.S_ISLNK(st.st_mode) else "not-allowed")
            if kind == "file":
                if not os.access(rel[-1], os.R_OK, dir_fd=fd, follow_symlinks=False):
                    raise Refused("unreadable")
                return {
                    **base,
                    "type": "file",
                    "size": st.st_size,
                    "entries": [],
                    "truncated": False,
                }
            child = _walk_one(fd, rel[-1])
            os.close(fd)
            fd = child
        return {**base, "type": "dir", "size": None, **_list(fd, real, allowed, cap)}
    finally:
        os.close(fd)


def _walk_one(fd: int, name: str) -> int:
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
    try:
        return os.open(name, flags, dir_fd=fd)
    except PermissionError:
        raise Refused("unreadable") from None
    except OSError:
        raise Refused("outside") from None


def _list(fd: int, real: str, allowed: list[str], cap: int) -> dict[str, Any]:
    try:
        names = sorted(os.listdir(fd))
    except PermissionError:
        raise Refused("unreadable") from None
    dirs: list[dict[str, Any]] = []
    files: list[dict[str, Any]] = []
    truncated = False
    cap = max(1, min(cap, LIST_MAX))
    for name in names:
        if not _shown(name):
            continue
        if len(dirs) + len(files) >= cap:
            truncated = True
            break
        try:
            st = os.stat(name, dir_fd=fd, follow_symlinks=False)
            if stat.S_ISLNK(st.st_mode):  # shown only when it lands in a root
                target = os.path.realpath(os.path.join(real, name))
                if _root_of(target, allowed) is None:
                    continue
                st = os.stat(target)
                readable = os.access(target, os.R_OK | (os.X_OK if stat.S_ISDIR(st.st_mode) else 0))
            else:
                mode = os.R_OK | (os.X_OK if stat.S_ISDIR(st.st_mode) else 0)
                readable = os.access(name, mode, dir_fd=fd, follow_symlinks=False)
        except OSError:
            continue
        kind = _kind(st.st_mode)
        if kind is None or not readable:
            continue
        entry = {
            "name": name,
            "type": kind,
            "size": st.st_size if kind == "file" else None,
            "mtime": st.st_mtime,
        }
        (dirs if kind == "dir" else files).append(entry)
    return {"entries": [*dirs, *files], "truncated": truncated}


def resolve_in(path: str, allowed: list[str]) -> tuple[str, str, list[str]]:
    """`path` resolved (links, `..`), the root that holds it and the steps from that root; the
    checks `browse` makes first, for the other reads of this machine (`tree`, `sheetread`)."""
    if not isinstance(path, str) or not path.startswith("/") or "\x00" in path:
        raise Refused("not-allowed")
    if len(path.encode(errors="replace")) > PATH_MAX:
        raise Refused("not-allowed")
    real = os.path.realpath(path)
    root = _root_of(real, allowed)
    if root is None:
        raise Refused("outside")
    return real, root, [p for p in real[len(root) :].split("/") if p]


def tree(
    path: str, allowed: list[str], depth: int = TREE_DEPTH, cap: int = TREE_MAX
) -> dict[str, Any]:
    """The names, kinds and sizes inside the folder `path`, `depth` folders down: each entry's
    `path` is relative to it (`sample/bam/cell.bam`). The same rules as `browse`: the walk is
    `O_NOFOLLOW` from the root, hidden names and unreadable entries are left out, a link is shown
    only when its target lies in a root and is never descended, no file is opened. At most `cap`
    entries, `truncated` when there were more."""
    real, root, rel = resolve_in(path, allowed)
    if os.path.exists(real) and not os.path.isdir(real):
        raise Refused("not-allowed")  # a file has no tree
    depth = max(0, min(depth, TREE_DEPTH))
    cap = max(1, min(cap, TREE_MAX))
    fd = _walk(root, rel)
    entries: list[dict[str, Any]] = []
    truncated = False

    def visit(fd: int, prefix: str, folder: str, level: int) -> None:
        nonlocal truncated
        try:
            names = sorted(os.listdir(fd))
        except OSError:
            return
        for name in names:
            if truncated or not _shown(name):
                continue
            if len(entries) >= cap:
                truncated = True
                return
            try:
                st = os.stat(name, dir_fd=fd, follow_symlinks=False)
                link = stat.S_ISLNK(st.st_mode)
                if link:
                    target = os.path.realpath(os.path.join(folder, name))
                    if _root_of(target, allowed) is None:
                        continue
                    st = os.stat(target)
            except OSError:
                continue
            kind = _kind(st.st_mode)
            if kind is None:
                continue
            entries.append(
                {
                    "path": prefix + name,
                    "type": kind,
                    "size": st.st_size if kind == "file" else None,
                }
            )
            if kind == "dir" and not link and level < depth:
                try:
                    child = os.open(
                        name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=fd
                    )
                except OSError:
                    continue
                try:
                    visit(child, f"{prefix}{name}/", os.path.join(folder, name), level + 1)
                finally:
                    os.close(child)

    try:
        visit(fd, "", real, 0)
    finally:
        os.close(fd)
    return {"path": real, "root": root, "entries": entries, "truncated": truncated}


def writable(path: str, allowed: list[str]) -> dict[str, Any]:
    """Whether this account can write the folder `path`, or create it (inputs follow-ups,
    2026-12-08: the Output card's check). Nothing is created or opened for writing: the walk is
    `O_NOFOLLOW` from the root, as `browse`'s, down to the deepest folder that exists, and
    `os.access` answers for that folder. `state` is `writable` (the folder exists and this account
    can write it), `creatable` (it does not exist yet, and its deepest existing folder, `at`, is
    writable), `read-only` (it, or that folder, is not writable) or `not-a-folder` (a file, or a
    file on the way)."""
    real, root, rel = resolve_in(path, allowed)
    fd = _walk(root, [])
    at, steps = root, 0
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
    try:
        for name in rel:
            try:
                st = os.stat(name, dir_fd=fd, follow_symlinks=False)
            except FileNotFoundError:
                break
            except PermissionError:
                raise Refused("unreadable") from None
            if not stat.S_ISDIR(st.st_mode):
                if stat.S_ISLNK(st.st_mode):  # a link swapped in since realpath
                    raise Refused("outside")
                return {"path": real, "root": root, "state": "not-a-folder", "at": at}
            try:
                child = os.open(name, flags, dir_fd=fd)
            except PermissionError:
                raise Refused("unreadable") from None
            except OSError:
                raise Refused("outside") from None
            os.close(fd)
            fd = child
            at, steps = os.path.join(at, name), steps + 1
        can = os.access(at, os.W_OK | os.X_OK)
    finally:
        os.close(fd)
    exists = steps == len(rel)
    state = "read-only" if not can else "writable" if exists else "creatable"
    return {"path": real, "root": root, "state": state, "at": at}

"""A pipeline folder of this machine, for a central launch (api §5.2): the server mounts no file
system of the user's, so the runner checks the folder against `allowed_locations` and sends a
copy of the few files a launch reads. The server runs its checks on that copy.

Only fixed file names are read (and the launch's own params file and Snakefile, by suffix, and
the sheet schemas `nextflow_schema.json` names), from a folder that holds an entry file, each
through no symbolic link, under a size cap."""

import base64
import json
import os
import stat
from pathlib import Path
from typing import Any

from spectio import locations
from spectio.gitfetch import head_commit
from spectio.runner.browse import PATH_MAX, Refused
from spectio.runner.loop import location_allowed

MAX_FILE = 1048576  # the server's cap on a file it parses; one byte more shows it is over
MAX_TOTAL = 4 * MAX_FILE  # of all the files, well under the reply's body cap
MAX_NAMES = 50  # root `*.nf` files, and profiles
ENTRIES = ("main.nf", "Snakefile", "workflow/Snakefile")
FIXED = (
    *ENTRIES,
    "nextflow.config",
    "nextflow_schema.json",
    "config.schema.yaml",
    "workflow/schemas/config.schema.yaml",
    "config/config.yaml",
    "spectio.yml",
)
# What only the launch form shows (inspect's `readme` and `samplesheets`): left out, never
# refused, when it does not fit under the caps.
README_NAMES = ("README.md", "readme.md", "README")
SMK_SHEETS = ("workflow/schemas/samples.schema.yaml", "workflow/schemas/units.schema.yaml")
SHEET_SUFFIXES = (".json", ".yaml", ".yml")
MAX_SHEETS = 8


def _open(root: int, rel: str) -> int:
    """`rel` under the descriptor `root`, each part with O_NOFOLLOW."""
    fd = os.dup(root)
    parts = rel.split("/")
    try:
        for i, part in enumerate(parts):
            last = i == len(parts) - 1
            flags = os.O_NOFOLLOW | (os.O_NONBLOCK if last else os.O_DIRECTORY)
            child = os.open(part, os.O_RDONLY | flags, dir_fd=fd)
            os.close(fd)
            fd = child
    except OSError:
        os.close(fd)
        raise
    return fd


def _read(root: int, rel: str) -> bytes | None:
    try:
        fd = _open(root, rel)
    except OSError:  # missing, or a link
        return None
    with os.fdopen(fd, "rb") as f:
        return f.read(MAX_FILE + 1) if stat.S_ISREG(os.fstat(fd).st_mode) else None


def _names(root: int, rel: str) -> list[str]:
    try:
        fd = _open(root, rel) if rel else os.dup(root)
    except OSError:
        return []
    try:
        return sorted(os.listdir(fd))
    except OSError:
        return []
    finally:
        os.close(fd)


def _wanted(value: Any, suffixes: tuple[str, ...]) -> str | None:
    """A file the launch names, when it is a pipeline path of one of `suffixes`; else None (the
    server then refuses it by its field, as for any file that is not there)."""
    if not isinstance(value, str) or not value.endswith(suffixes):
        return None
    try:
        return locations.check_pipeline_path(value)
    except ValueError:
        return None


def snapshot(args: dict[str, Any], allowed: list[str] | None) -> dict[str, Any]:
    """`{}` when `args.path` is a pipeline folder this runner may launch (`args.files` false);
    else also its commit, `files` (base64) and the `dirs` asked about that exist. Refused:
    `outside` (allowed_locations), `not-allowed`, `not-found`, `unreadable`, `too-large`."""
    path = str(args["path"])
    if not path.startswith("/") or len(path) > PATH_MAX or "\x00" in path:
        raise Refused("not-allowed")
    if allowed is not None and not location_allowed(path, allowed):
        raise Refused("outside")
    real = os.path.realpath(path)
    try:
        root = os.open(real, os.O_RDONLY | os.O_DIRECTORY)
    except PermissionError:
        raise Refused("unreadable") from None
    except OSError:
        raise Refused("not-found") from None
    try:
        if not os.access(real, os.R_OK | os.X_OK):
            raise Refused("unreadable")
        if args.get("files") is False:
            return {}
        return _copy(Path(real), root, args)
    finally:
        os.close(root)


def _sheet_names(root: int) -> list[str]:
    """The sheet schemas `nextflow_schema.json` names (a `format: file-path` with a `schema`
    key), each a pipeline path of a schema's suffix, as the server picks them."""
    try:
        schema = json.loads(_read(root, "nextflow_schema.json") or b"{}")
    except (ValueError, RecursionError):
        return []
    if not isinstance(schema, dict):
        return []
    groups = [schema]
    for key in ("definitions", "$defs"):
        if isinstance(schema.get(key), dict):
            groups += schema[key].values()
    found = []
    for group in groups:
        props = group.get("properties") if isinstance(group, dict) else None
        for prop in props.values() if isinstance(props, dict) else []:
            if isinstance(prop, dict) and prop.get("format") == "file-path":
                name = _wanted(prop.get("schema"), SHEET_SUFFIXES)
                if name is not None:
                    found.append(name)
    return list(dict.fromkeys(found))[:MAX_SHEETS]


def _copy(real: Path, root: int, args: dict[str, Any]) -> dict[str, Any]:
    scripts = [n for n in _names(root, "") if n.endswith(".nf")][:MAX_NAMES]
    wanted = [
        _wanted(args.get("params_file"), locations.PARAMS_SUFFIXES),
        _wanted(args.get("main_script"), (".nf", ".smk", "Snakefile")),
    ]
    named = [
        *FIXED,
        *scripts,
        *(f"profiles/{n}/config.yaml" for n in _names(root, "profiles")[:MAX_NAMES]),
        *(n for n in wanted if n is not None),
    ]
    files: dict[str, str] = {}
    total = 0
    # an entry first: a folder with none is no pipeline, and nothing of it is sent
    extras: list[str] = []
    if not (scripts or any(_read(root, n) is not None for n in (*ENTRIES, wanted[1]) if n)):
        named = []
    else:
        extras = [*README_NAMES, *_sheet_names(root), *SMK_SHEETS]
    for rel in dict.fromkeys(named):
        try:
            locations.check_pipeline_path(rel)
        except ValueError:
            continue
        data = _read(root, rel)
        if data is None:
            continue
        total += len(data)
        if total > MAX_TOTAL:
            raise Refused("too-large")
        files[rel] = base64.b64encode(data).decode("ascii")
    for rel in extras:
        data = None if rel in files else _read(root, rel)
        if data is None or len(data) > MAX_FILE or total + len(data) > MAX_TOTAL:
            continue
        total += len(data)
        files[rel] = base64.b64encode(data).decode("ascii")
    dirs = []
    for key in ("workdir", "workflow_profile"):
        value = args.get(key)
        if isinstance(value, str):
            try:
                os.close(_open(root, locations.check_pipeline_path(value) + "/."))
            except (OSError, ValueError):
                continue
            dirs.append(value)
    return {"commit": head_commit(real, clean=True), "files": files, "dirs": dirs}

"""A pipeline's effective parameters: the default of each source and where it comes from
(api-and-data-model.md §5.12, inbox #161).

The sources, each one's keys over the previous one's: the schema's `default`s; the pipeline's
own config — the `params` of `nextflow config -o json <dir>` (with `-profile <p1,p2>` for the
chosen profiles), or, for Snakemake, the files of its top-level `configfile:` lines — each a
literal, or the literal of a variable the line names, assigned on an earlier top-level line
(inbox #161) — read in order and merged as Snakemake merges them (v9.27.2 workflow.py:1806-1814,
utils.py:612), else `config/config.yaml`; the params file.
`nextflow config` runs through the login shell, as the module and rule commands do (§5.10): an
argument list in an empty temporary directory, with that helper's timeout and output cap. Its
answer is kept in memory per directory and profile list, and per the mtime_ns of the files the
answer depends on (SEC-04/CR-02), within 128 entries per map (SEC-02/CR-08); a failed answer is
not kept (SEC-03/CR-02), so a later success is seen.

A source that cannot be read — the command fails or times out, a `configfile:` line is indented
among several or names no file this server can read — leaves the defaults *not complete*, the
readable files still giving their values: a parameter is then missing only when no source gives
it, and the engine's own check has the last word.
"""

import json
import keyword
import os
import re
import threading
from pathlib import Path
from typing import Any

import yaml

from spectio_server.api.problems import Problem
from spectio_server.api.workflows import (
    MAX_YAML,
    Unreadable,
    _jsonable,
    _read,
    load_yaml,
    schema_defaults,
)
from spectio_server.targets import Engine, bounded, snakefile_of

# A literal `configfile: "<path>"` line of a Snakefile, double or single quoted; any other
# `configfile:` (a variable, a call) names no file this server can read (§5.12) — except a
# variable assigned a literal on an earlier top-level line (inbox #161): `CONFIGFILE_NAME`
# names it, `ASSIGNMENT` is the last such assignment above the line, and the literal goes
# through the same checks as a written-out path. `CONFIGFILE_LINE` counts the lines: every
# top-level one is read, in order, and its file merged (§5.12)
CONFIGFILE = re.compile(r"^[ \t]*configfile[ \t]*:[ \t]*(?:\"([^\"\r\n]+)\"|'([^'\r\n]+)')", re.M)
CONFIGFILE_NAME = re.compile(
    r"^[ \t]*configfile[ \t]*:[ \t]*([A-Za-z_][A-Za-z0-9_]*)[ \t]*(?:#.*)?$", re.M
)
ASSIGNMENT = re.compile(
    r"^([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*(?:\"([^\"\r\n]+)\"|'([^'\r\n]+)')", re.M
)
CONFIGFILE_LINE = re.compile(r"^[ \t]*configfile[ \t]*:", re.M)

# A path with a control character (SEC-05/CR-02) names no file this server reads: os.open would
# raise on a null byte, and the rest have no place in a pipeline's config file name
CONTROL = re.compile(r"[\x00-\x1f]")

# An entry of either map of DefaultsCache (SEC-02/CR-08)
MAX_CACHED = 128
# At most so many `configfile:` files of one Snakefile (SEC-02/CR-08): more is not complete
MAX_CONFIG_FILES = 16


def _stamp(path: Path) -> tuple[int, int]:
    """The mtime_ns and size of a file or directory of the cache key (SEC-04/CR-02), (0, 0) when
    it is missing: the size tells apart two edits within one tick of a coarse clock."""
    try:
        st = path.stat()
    except OSError:
        return (0, 0)
    return (st.st_mtime_ns, st.st_size)


def _evict(store: dict[Any, Any]) -> None:
    """Keep a map of the cache within `MAX_CACHED`, dropping the least recently used (the first
    key: hits and fresh entries move to the end)."""
    while len(store) > MAX_CACHED:
        del store[next(iter(store))]


def _smk_files(directory: Path) -> tuple[int, ...]:
    """The stamps of the files a Snakemake pipeline's config defaults come from (SEC-04/CR-02):
    its Snakefile and every config file `_config_files` names (the Snakefile again when none)."""
    snakefile, rels, _, _ = _config_files(directory)
    stamps = [_stamp(snakefile), *(_stamp(directory / rel) for rel in rels)]
    if not rels:  # no file was named: the Snakefile again, so the key keeps its shape
        stamps.append(_stamp(snakefile))
    return tuple(n for stamp in stamps for n in stamp)


def _nf_files(directory: Path) -> tuple[int, ...]:
    """The stamps of the files a `nextflow config` answer depends on (SEC-04/CR-02):
    `nextflow.config`, the `conf/` directory and its `*.config` files (at most 64), which a
    directory's own mtime does not follow when one is edited in place."""
    conf = directory / "conf"
    try:
        names = sorted(e.name for e in os.scandir(conf) if e.name.endswith(".config"))[:64]
    except OSError:
        names = []
    stamps = [
        _stamp(directory / "nextflow.config"),
        _stamp(conf),
        *(_stamp(conf / n) for n in names),
    ]
    return tuple(n for stamp in stamps for n in stamp)


def _fingerprint(directory: Path, name: str | None) -> tuple[int, ...]:
    """The cache key's part for the files the answer depends on (SEC-04/CR-02)."""
    if name == "nextflow":
        return _nf_files(directory)
    if name == "snakemake":
        return _smk_files(directory)
    return ()


class DefaultsCache:
    """The answers behind `effective_defaults`, kept in memory per pipeline directory, profile
    list and the mtime_ns of the files the answer depends on (§5.12): a repeated inspect or
    launch reads no file and starts the JVM at most once, and an edited `nextflow.config` or
    config file is read again (SEC-04/CR-02). At most 128 entries per map, the least recently
    used evicted (SEC-02/CR-08). A failed `nextflow config` or an unreadable source is not kept
    (SEC-03/CR-02): the next request reads again, so a later success is seen."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        # (directory, mtimes of nextflow.config and conf/) -> the no-profile answer
        self._base: dict[tuple[str, tuple[int, ...]], dict[str, Any] | None] = {}
        # (directory, profiles, mtimes of the source files) -> the answer and whether it is complete
        self._kept: dict[
            tuple[str, tuple[str, ...], tuple[int, ...]],
            tuple[dict[str, dict[str, Any]], bool],
        ] = {}

    def lookup(
        self, directory: Path, engine: Engine, name: str | None, profiles: list[str]
    ) -> tuple[dict[str, dict[str, Any]], bool]:
        """`{name: {"value", "source"}}` of the pipeline's own sources — no schema defaults, no
        params file — and whether they are complete. `name` None: no engine source applies."""
        key = (str(directory), tuple(profiles), _fingerprint(directory, name))
        with self._lock:
            kept = self._kept.get(key)
            if kept is not None:  # the hit becomes the most recently used
                self._kept[key] = self._kept.pop(key)
        if kept is not None:
            return kept
        if name == "nextflow":  # computed off the lock: the command takes seconds
            found = self._nextflow(directory, engine, profiles, key[2])
        elif name == "snakemake":
            found = _configfile_defaults(directory)
        else:
            found = ({}, True)
        with self._lock:
            if found[1]:  # a failed read is not cached (SEC-03/CR-02)
                self._kept[key] = found
                _evict(self._kept)
        return found

    def _nextflow(
        self, directory: Path, engine: Engine, profiles: list[str], files: tuple[int, ...]
    ) -> tuple[dict[str, dict[str, Any]], bool]:
        """The config's `params` without a profile (`"config"`, §5.12) and what the chosen
        profiles changed on them (`"profile"`): each profile answer is compared with the
        no-profile one."""
        where = (str(directory), files)
        with self._lock:
            base = self._base.get(where)
            if base is not None:
                self._base[where] = self._base.pop(where)
        if base is None:  # computed off the lock: the command takes seconds
            base = self._config_params(engine, directory, [])
            with self._lock:
                if base is not None:  # a failed command is not cached (SEC-03/CR-02)
                    self._base[where] = base
                    _evict(self._base)
        values = {k: {"value": v, "source": "config"} for k, v in (base or {}).items()}
        complete = base is not None
        if profiles:
            chosen = self._config_params(engine, directory, profiles)
            complete = complete and chosen is not None
            for k, v in (chosen or {}).items():
                source = "profile" if base is None or base.get(k) != v else "config"
                values[k] = {"value": v, "source": source}
        return values, complete

    def _config_params(
        self, engine: Engine, directory: Path, profiles: list[str]
    ) -> dict[str, Any] | None:
        """The `params` of `nextflow config`'s JSON answer, or None: the command failed, timed
        out (rc 124), printed past the output cap (rc 125) or answered no JSON, or the
        inspection pool is busy (§5.12: the source counts as not read)."""
        argv = ["config", "-o", "json", str(directory)]
        if profiles:
            argv[1:1] = ["-profile", ",".join(profiles)]
        try:
            rc, out, _ = bounded(engine, "nextflow", argv)
        except Problem:  # 503 Busy: no free slot (CR-161S2-03); never a 500 or a 503 of the form
            return None
        if rc != 0:
            return None
        try:  # a login profile may print first: what follows the JSON is not read
            answer = _jsonable(json.JSONDecoder().raw_decode(out, out.index("{"))[0])
        except (ValueError, RecursionError):
            return None
        params = answer.get("params") if isinstance(answer, dict) else None
        if not isinstance(params, dict):
            return None
        # `input = null` in nextflow.config is "not set" (nf-core): such a key gives no value, in
        # the base config as in a profile — a profile that sets a value to null keeps the base
        # config's value (§5.12), like a profile that leaves it out
        return {k: v for k, v in params.items() if v is not None}


def _config_files(directory: Path) -> tuple[Path, list[str], bool, bool]:
    """The Snakefile, the config files its `configfile:` lines name relative to the pipeline's
    root, in order, whether it names them (§5.12, inbox #161), and whether every line was
    resolved. A single line behaves as before, indented or not; among several, an indented line
    (a conditional) or one that names no file this server can read — a call, a keyword, an
    unassigned variable, a path that leaves the root or holds a control character
    (SEC-05/CR-02) — is left out and the last value is False, and past MAX_CONFIG_FILES so are
    the rest. No line: the `config/config.yaml` fallback. The one place the cache key and the
    read both take the files from."""
    snakefile = snakefile_of(directory)
    try:
        text = _read(directory, *snakefile.relative_to(directory).parts) or ""
    except (Unreadable, UnicodeDecodeError):
        return snakefile, [], True, False
    lines = list(CONFIGFILE_LINE.finditer(text))
    if not lines:
        return snakefile, ["config/config.yaml"], False, True
    rels: list[str] = []
    resolved = len(lines) <= MAX_CONFIG_FILES
    for line in lines[:MAX_CONFIG_FILES]:  # each line names its own file
        if (literal := CONFIGFILE.match(text, line.start())) is not None:
            rel = literal.group(1) or literal.group(2)
        elif (
            named := CONFIGFILE_NAME.match(text, line.start())
        ) is not None and not keyword.iskeyword(named.group(1)):
            rel = None
            for assign in reversed(list(ASSIGNMENT.finditer(text, 0, line.start()))):
                if assign.group(1) == named.group(1):
                    rel = assign.group(2) or assign.group(3)
                    break
        else:
            rel = None
        if rel is None or (
            (len(lines) > 1 and text[line.start()] in " \t")
            or rel.startswith("/")
            or CONTROL.search(rel)
            or any(p in ("", ".", "..") for p in rel.split("/"))
        ):  # among several lines, an indented or unreadable one is skipped, not complete
            resolved = False
            continue
        rels.append(rel)
    return snakefile, rels, True, resolved


def _configfile_defaults(directory: Path) -> tuple[dict[str, dict[str, Any]], bool]:
    """The config files a Snakemake pipeline loads (§5.12), read without running anything and
    merged in the order the Snakefile names them, as Snakemake does (v9.27.2
    workflow.py:1806-1814: one `update_config` per file)."""
    _, rels, declared, resolved = _config_files(directory)
    merged: dict[str, Any] = {}
    complete = resolved
    for rel in rels:
        values, ok = _yaml_defaults(directory, rel, declared=declared)
        complete = complete and ok
        if values:
            _update_config(merged, values)
    return {k: {"value": v, "source": "config"} for k, v in merged.items()}, complete


def _update_config(merged: dict[str, Any], values: dict[str, Any]) -> None:
    """Merges `values` into `merged` as Snakemake's `update_config` does (utils.py:612): a
    mapping key by key into the earlier mapping (a non-mapping earlier value is replaced by
    it), any other value, a list too, replaced."""
    for k, v in values.items():
        if isinstance(v, dict) and isinstance(merged.get(k), dict):
            _update_config(merged[k], v)
        else:
            merged[k] = v


def _yaml_defaults(
    directory: Path, rel: str, *, declared: bool
) -> tuple[dict[str, Any] | None, bool]:
    """`rel` inside `directory` as a raw config mapping, through `_read`'s walk (no symlink)
    and with inspect's YAML caps, and whether it was read; None when the file is not there.
    `declared`: the Snakefile names the file, so one that is missing was not read; the
    fallback `config/config.yaml` may simply not exist."""
    try:  # a file that is not UTF-8 is not read either: never a 500 (CR-345R-02)
        text = _read(directory, *rel.split("/"), cap=MAX_YAML)
    except (Unreadable, UnicodeDecodeError):
        return None, False
    if text is None:
        return None, not declared
    try:
        values = load_yaml(text)
    except (ValueError, TypeError, RecursionError, yaml.YAMLError):
        return None, False
    if not isinstance(values, dict):
        return None, False
    return values, True


CACHE = DefaultsCache()  # the server's own; a test passes a fresh one


def effective_defaults(
    directory: Path,
    engine: Engine,
    name: str | None,
    profiles: list[str],
    schema: dict[str, Any] | None = None,
    params_file: dict[str, Any] | None = None,
    cache: DefaultsCache | None = None,
) -> tuple[dict[str, dict[str, Any]], bool]:
    """The effective parameters' defaults of a pipeline (§5.12): `{name: {"value", "source"}}`
    of its top-level names, and whether the sources are complete. The sources, each one's keys
    over the previous one's: the schema's `default`s (`"schema"`), the pipeline's own config
    (`"config"`, or `"profile"` for a value a chosen profile changed), the params file. `schema`
    is the pipeline's, as `inspect_dir` read it; `params_file` the chosen file's values."""
    values, complete = (cache or CACHE).lookup(directory, engine, name, profiles)
    return declared_defaults(schema, params_file, values), complete


def declared_defaults(
    schema: dict[str, Any] | None,
    params_file: dict[str, Any] | None,
    config: dict[str, dict[str, Any]] | None = None,
) -> dict[str, dict[str, Any]]:
    """`effective_defaults` without an engine: the schema's `default`s under `config` (the
    resolved config's entries, none for a folder only a runner reads) and the params file."""
    # a `"default": null` is "no default" (nf-core/hic: `restriction_site`, type string): no value
    defaults = {
        k: {"value": v, "source": "schema"}
        for k, v in schema_defaults(schema).items()
        if v is not None
    }
    defaults.update(config or {})
    for k, v in (params_file or {}).items():
        defaults[k] = {"value": v, "source": "params_file"}
    return defaults

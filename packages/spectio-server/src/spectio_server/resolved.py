"""The parameters a run really used: `run_inputs.kind = 'params_resolved'` (ui-spec §4.4).

A run sends what its engine holds (api §14.1): Snakemake's merged `config` (`snakemake.config`),
Nextflow's `params` (`nextflow.params`). For a Snakemake run
of a rebuilt index without that event, `from_files` merges the config files in Snakemake's order,
and says so (`source: files`); it gives up rather than guess. `params` (what the launch form
sent, which Relaunch uses) is never touched. All of it is text of the pipeline or of the user:
size caps, confined reads, a safe YAML loader, and the visibility of the launch parameters.
"""

import itertools
import json
import logging
import os
import re
from collections.abc import Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import yaml
from sqlalchemy import Connection, insert, select

from spectio.runner.rundir import RunManifest, run_paths
from spectio_server.ids import new_id
from spectio_server.stages.detect_smk import INCLUDE, Unsafe, read_confined, rule_files
from spectio_server.stages.freeze import StageSources, _git_copy, _NoAliasLoader
from spectio_server.store.schema import run_inputs, runs

log = logging.getLogger(__name__)

KIND = "params_resolved"
MAX_BYTES = 49152  # = the logger plugin's MAX_CONFIG_BYTES
MAX_FILE_BYTES = 262144  # one config file
# `configfile: "x"`, on one line or with the string alone on the next, unindented (an indented
# one is conditional) and a literal: anything else is only known by running the Snakefile.
_DIRECTIVE = re.compile(r"^(\s*)configfile\s*:\s*(.*)$")
_LITERAL = re.compile(r"""^\s*["']([^"'{}]+)["']\s*(?:#.*)?$""")
_ANY_INCLUDE = re.compile(r"^\s*include\s*:")


# A key is secret by its whole words, split at `_`, `-` and camelCase: `tokenizer` and
# `max_tokens` are not.
_KEY_WORD = re.compile(r"[A-Z]+(?![a-z])|[A-Z]?[a-z]+|[0-9]+")
_SECRET_WORDS = {"password", "passwd", "secret", "token", "apikey", "credential", "credentials"}
_SECRET_PAIRS = {("api", "key"), ("access", "key"), ("private", "key")}
_URL_LOGIN = re.compile(r"(?<=://)[^/\s?#:@]*:[^/\s?#]*@")  # `user:password@` of a URL


def _secret(key: str) -> bool:
    words = [w.lower() for w in _KEY_WORD.findall(key)]
    pairs = itertools.pairwise(words)
    return any(w in _SECRET_WORDS for w in words) or any(p in _SECRET_PAIRS for p in pairs)


def masked(value: Any) -> Any:
    """`value` (JSON) with `***` for each secret key's value, at any depth, and for the login of
    a URL. The logger plugin masks first, the same way."""
    if isinstance(value, dict):
        return {k: "***" if _secret(k) else masked(v) for k, v in value.items()}
    if isinstance(value, list):
        return [masked(v) for v in value]
    return _URL_LOGIN.sub("***@", value) if isinstance(value, str) else value


class NotKnown(ValueError):
    """The files do not say what the run used."""


def used(conn: Connection, run_id: str) -> dict[str, Any]:
    """The parameters a run used, secrets masked: the engine's configuration when it was
    recorded, else the values set at launch."""
    found = (latest(conn, run_id) or {}).get("values")
    if not found:
        found = conn.execute(
            select(run_inputs.c.content)
            .where(run_inputs.c.run_id == run_id, run_inputs.c.kind == "params")
            .order_by(run_inputs.c.version.desc())
            .limit(1)
        ).scalar()
    shown: dict[str, Any] = masked(found or {})
    return shown


def record_sent(conn: Connection, run_id: str, sent: dict[str, Any]) -> None:
    """Record a `nextflow.params` event. Nextflow does not say where a value came from: a key
    the launch form sent is `launch`, any other the pipeline's."""
    if sent["omitted"]:
        record(conn, run_id, {"source": "engine", "omitted": sent["omitted"]})
        return
    launch = conn.execute(
        select(run_inputs.c.content)
        .where(run_inputs.c.run_id == run_id, run_inputs.c.kind == "params")
        .order_by(run_inputs.c.version.desc())
        .limit(1)
    ).scalar()
    values = sent["values"]
    origins = {k: "launch" for k in launch or {} if k in values}
    record(conn, run_id, {"source": "engine", "values": values, "origins": origins})


def latest(conn: Connection, run_id: str) -> dict[str, Any] | None:
    found = conn.execute(
        select(run_inputs.c.content)
        .where(run_inputs.c.run_id == run_id, run_inputs.c.kind == KIND)
        .order_by(run_inputs.c.version.desc())
        .limit(1)
    ).scalar()
    return found if isinstance(found, dict) else None


def record(conn: Connection, run_id: str, content: dict[str, Any]) -> None:
    """A new version when `content` differs from the last one (a later launch may change it)."""
    if latest(conn, run_id) == content:
        return
    version = conn.execute(
        select(run_inputs.c.version)
        .where(run_inputs.c.run_id == run_id, run_inputs.c.kind == KIND)
        .order_by(run_inputs.c.version.desc())
        .limit(1)
    ).scalar()
    owner = conn.execute(select(runs.c.created_by).where(runs.c.id == run_id)).scalar_one()
    conn.execute(
        insert(run_inputs).values(
            id=new_id("rin"),
            run_id=run_id,
            version=(version or 0) + 1,
            kind=KIND,
            content=content,
            created_at=datetime.now(UTC),
            created_by=owner,
        )
    )


# --- From the files (index rebuild) ----------------------------------------------------------


def _load(root: Path, path: Path) -> dict[str, Any] | None:
    """A config file's mapping; None when it is not there."""
    text = read_confined(root, path, MAX_FILE_BYTES)
    if text is None:
        return None
    try:
        value = json.loads(text)
    except ValueError:
        try:
            value = yaml.load(text, Loader=_NoAliasLoader)  # noqa: S506 (a SafeLoader)
        except (yaml.YAMLError, ValueError, RecursionError):
            raise NotKnown(f"{path.name} is not read") from None
    if not isinstance(value, dict):
        raise NotKnown(f"{path.name} is not a mapping")
    return value


def update_config(config: dict[Any, Any], over: Mapping[Any, Any]) -> None:
    """Snakemake's `update_config` (`utils.py:612-640`, 9.27.1): maps merge key by key."""
    for key, value in over.items():
        if isinstance(value, Mapping):
            old = config.get(key)
            new: dict[Any, Any] = old if isinstance(old, dict) else {}
            update_config(new, value)
            config[key] = new
        else:
            config[key] = value


def _directives(main: Path) -> list[str]:
    """The `configfile:` paths of the main Snakefile and of the files it includes, in order."""
    root = Path(os.path.realpath(main.parent))
    found: list[str] = []
    for f in rule_files(main):
        lines = (read_confined(root, f.path) or "").splitlines()
        for n, line in enumerate(lines):
            if _ANY_INCLUDE.match(line) and not INCLUDE.match(line):
                raise NotKnown("an include with a computed path")
            if not (m := _DIRECTIVE.match(line)):
                continue
            rest = m.group(2) or next((x for x in lines[n + 1 :] if x.strip()), "")
            literal = _LITERAL.match(rest)
            if m.group(1) or literal is None:
                raise NotKnown("a configfile: that is conditional or computed")
            found.append(literal.group(1))
    return found


def _default_profile_sets_config(root: Path, base: Path, main: Path) -> bool:
    """Snakemake applies `profiles/default` on its own: its `config` would be missed."""
    for folder in (base / "profiles" / "default", main.parent / "profiles" / "default"):
        for name in ("config.yaml", "config.v8+.yaml", "config.v9+.yaml"):
            found = _load(root, folder / name)
            if found is not None and {"config", "configfile"} & found.keys():
                return True
    return False


def configured(
    root: Path,
    main_script: str | None,
    workdir: str | None,
    given: list[tuple[Path, Path, str]],
) -> tuple[dict[str, Any], dict[str, str]]:
    """Snakemake's `config` from the files, and each given key's origin: the pipeline's
    `configfile:` directives, then the command line's `--configfile` files (`given`: the
    directory each must lie in, the file, its origin), on top of them as Snakemake applies them.
    Raises NotKnown, Unsafe or OSError."""
    root = Path(os.path.realpath(root))
    base = root / workdir if workdir else root
    if main_script is not None:
        main = root / main_script
    else:
        main = root / "workflow" / "Snakefile"
        if not main.is_file():
            main = root / "Snakefile"
    if read_confined(root, main) is None:
        raise NotKnown("the pipeline's Snakefile is not there")
    if _default_profile_sets_config(root, base, main):
        raise NotKnown("the pipeline's default profile sets configuration")
    over: dict[str, Any] = {}
    origins: dict[str, str] = {}
    for confine, path, origin in given:
        found = _load(Path(os.path.realpath(confine)), path)
        if found is None:
            raise NotKnown(f"{path.name} is not there")
        update_config(over, found)
        origins.update(dict.fromkeys(map(str, found), origin))
    config: dict[str, Any] = {}
    for name in _directives(main):
        found = _load(root, base / name)
        if found is not None:
            update_config(config, found)
        elif not given:
            raise NotKnown(f"{name} is not there")
    update_config(config, over)
    return config, origins


def merge(
    root: Path,
    main_script: str | None,
    workdir: str | None,
    given: list[tuple[Path, Path, str]],
) -> dict[str, Any]:
    """The content of `params_resolved`: `configured`, masked and capped."""
    config, origins = configured(root, main_script, workdir, given)
    values = masked(json.loads(json.dumps(config, default=str), parse_constant=str))
    content = {"source": "files", "values": values, "origins": origins}
    if len(json.dumps(content, ensure_ascii=False).encode()) > MAX_BYTES:
        return {"source": "files", "omitted": "too_large"}
    return content


def from_files(sources: StageSources, manifest: RunManifest) -> dict[str, Any] | None:
    """`merge` for a run of a rebuilt index, from its manifest, its `.spectio/` and the
    pipeline's copy; None when they do not say."""
    workflow = manifest.workflow
    if workflow.engine != "snakemake" or sources.runs_root is None:
        return None
    # a chosen profile may set configuration; a Resume child runs in its parent's directory
    if manifest.profiles or workflow.workflow_profile or manifest.parent_run_id:
        return None
    where = workflow.location
    if not where.startswith("/"):
        where = _git_copy(sources, where, workflow.revision) or ""
    if not where:
        return None
    root = Path(where)
    own = run_paths(sources.runs_root, manifest.run_id).launch_dir / ".spectio"
    given: list[tuple[Path, Path, str]] = []
    if workflow.params_file is not None:
        given.append((root, root / workflow.params_file, "config_file"))
    if manifest.config_file is not None:
        kept = str(manifest.config_file.get("kept_as"))
        if os.path.basename(kept) != kept:
            return None
        given.append((own, own / kept, "config_file"))
    given.append((own, own / "params.json", "launch"))
    try:
        return merge(root, workflow.main_script, workflow.workdir, given)
    except (NotKnown, Unsafe, OSError, ValueError, TypeError, RecursionError) as exc:
        log.info("run %s: resolved parameters not rebuilt: %s", manifest.run_id, exc)
        return None

"""`spectio check <repo|path>`: a static capability report of a pipeline (cli §7).

It launches nothing and reads only files: the one network access is the `git clone` of a
repository location. The report lists what the pipeline offers (parameter schema, profiles,
configfile, containers and conda, modules or wrappers, entry scripts, checkpoints, minimum engine
version), the launch values Spectio would set, and what would need an overlay, with the reason.
The verdict is `ready`, `overlay` or `unsupported`, with exit code 0, 20 or 21 (cli §7.3).

Text patterns, not an engine parse: the counts follow the T16 capability-row methods
(nfcore-capability-row, snakemake-capability-row v3), so they can be compared with them.
"""

import argparse
import contextvars
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Iterator, Sequence
from pathlib import Path
from typing import Any

from spectio.locations import check_pipeline_path, check_revision, git_url
from spectio.runner.engines import _LAST_OWN_RESOURCES

SCHEMA_VERSION = 1
EXIT = {"ready": 0, "overlay": 20, "unsupported": 21}
EXIT_ERROR = 1  # the location could not be read or fetched
# Spectio's engine floors (runner/engines.py `_ENGINES`): a pipeline that asks for less is fine.
FLOOR = {"nextflow": (25, 4), "snakemake": (9, 0)}
# Nextflow's strict parser (v2) is the default from 25.10 [to be validated]; a pipeline that
# asks for an older engine was most likely written for v1 (round 7: chipseq, smrnaseq, hic,
# funcscan, viralrecon, methylseq and bacass needed v1).
STRICT_DEFAULT = (25, 10)
# Nextflow 22.12 removed DSL1: an engine from there on cannot run a DSL1 pipeline.
DSL1_REMOVED = (22, 12)
DSL1_LINK = "https://docs.seqera.io/nextflow/migrations/dsl1"
SOFTWARE = ("apptainer", "singularity", "docker", "conda", "none")
VERSION = re.compile(r"(\d+)\.(\d+)(?:\.(\d+))?")
GIT_TIMEOUT_S = 300


def _version(text: str | None) -> tuple[int, ...] | None:
    match = VERSION.search(text or "")
    return tuple(int(n) for n in match.groups() if n is not None) if match else None


def _dotted(version: tuple[int, ...]) -> str:
    return ".".join(map(str, version))


def _item(what: str, why: str, detail: str = "") -> dict[str, str]:
    """An overlay or launch item. `why` is a class (the report groups by it); `detail` names the
    rule or file behind it."""
    return {"what": what, "why": why} | ({"detail": detail} if detail else {})


# --- Groovy text: comments out, string interiors masked, so braces can be counted -------------


def mask(text: str) -> str:
    """`text` with comments turned into spaces and the inside of string literals into `_`,
    the same length, so an offset in the result is an offset in `text`."""
    out = list(text)
    i, n = 0, len(text)
    while i < n:
        if text.startswith("//", i):
            j = text.find("\n", i)
            j = n if j < 0 else j
            out[i:j] = " " * (j - i)
            i = j
        elif text.startswith("/*", i):
            j = text.find("*/", i + 2)
            j = n if j < 0 else j + 2
            out[i:j] = [c if c == "\n" else " " for c in text[i:j]]
            i = j
        elif text[i] in "'\"":
            quote = text[i] * 3 if text.startswith(text[i] * 3, i) else text[i]
            j = i + len(quote)
            while j < n and not text.startswith(quote, j):
                if len(quote) == 1 and text[j] == "\n":
                    break  # an unclosed one-line string: stop at the line end
                j += 2 if text[j] == "\\" else 1
            out[i + len(quote) : j] = [c if c == "\n" else "_" for c in text[i + len(quote) : j]]
            i = j + len(quote)
        else:
            i += 1
    return "".join(out)


def block(text: str, masked: str, name: str) -> str | None:
    """The body of the top-level `name { … }` block of a config or script, or None."""
    depth = 0
    for match in re.finditer(r"[{}]|\b" + re.escape(name) + r"\s*\{", masked):
        found = match.group()
        if found == "}":
            depth -= 1
        elif found == "{":
            depth += 1
        elif depth == 0:
            start = match.end()
            end = _closing(masked, start)
            return text[start:end]
        else:
            depth += 1
    return None


def _closing(masked: str, start: int) -> int:
    depth = 1
    for i in range(start, len(masked)):
        if masked[i] == "{":
            depth += 1
        elif masked[i] == "}":
            depth -= 1
            if depth == 0:
                return i
    return len(masked)


def first_level(body: str) -> dict[str, str]:
    """The `name { … }` entries at the first level of a block body (a `profiles` block)."""
    masked = mask(body)
    found: dict[str, str] = {}
    depth = 0
    i = 0
    while i < len(masked):
        if masked[i] == "{":
            if depth == 0:
                head = re.search(r"([A-Za-z_][\w-]*)\s*$", masked[:i])
                if head:
                    end = _closing(masked, i + 1)
                    found[head.group(1)] = body[i + 1 : end]
                    i = end + 1
                    continue
            depth += 1
        elif masked[i] == "}":
            depth -= 1
        i += 1
    return found


def _setting(body: str | None, key: str) -> str | None:
    match = re.search(r"\b" + key + r"\s*=\s*['\"]([^'\"]*)['\"]", body or "")
    return match.group(1) if match else None


_ROOT: contextvars.ContextVar[Path | None] = contextvars.ContextVar("check_root", default=None)


def _read(path: Path) -> str:
    """The text of a file of the pipeline; "" when it is missing or, as a link, leads out of the
    directory being checked (the report is shown to the user, so no other file may reach it)."""
    try:
        root = _ROOT.get()
        if root is not None and not path.resolve().is_relative_to(root):
            return ""
        return path.read_text(errors="replace")
    except OSError:
        return ""


def _lines_match(path: Path, pattern: re.Pattern[str]) -> bool:
    return any(pattern.match(line) for line in _read(path).splitlines())


# --- Nextflow ---------------------------------------------------------------------------------

# A software tool switched on in a config. Nextflow 26.10.4 refuses two container engines at once
# ("Cannot enable more than one container engine").
SOFTWARE_ON = re.compile(
    r"\b(?:docker|podman|sarus|shifter|udocker|singularity|apptainer|charliecloud|conda|mamba)"
    r"\s*(?:\.\s*|\{[^{}]*?\b)enabled\s*=\s*true\b"
)
CONFIG_INCLUDE = re.compile(r"includeConfig\s+['\"]([^'\"$]+)['\"]")


def _with_includes(root: Path, text: str) -> str:
    """A config text followed by the files it includes by a literal path, one level deep."""
    return text + "".join("\n" + _read(root / inc) for inc in CONFIG_INCLUDE.findall(text))


def enables_software(root: Path, chosen: Sequence[str]) -> bool:
    """Whether the pipeline's config switches a software tool on for a launch with the `chosen`
    profiles: outside its `profiles` block, or in one of them. A profile `nextflow.config` does
    not define (an institutional one) cannot be read, so it counts as one that does."""
    text = _read(root / "nextflow.config")
    body = block(text, mask(text), "profiles") or ""
    profiles = first_level(body)
    if any(name in ("conda", "mamba") or name not in profiles for name in chosen):
        return True
    outside = text.replace(body, "") if body else text
    texts = [outside, *(profiles[name] for name in chosen)]
    return any(SOFTWARE_ON.search(mask(_with_includes(root, t))) for t in texts)


CONTAINER = re.compile(r"^\s*container\s")
CONDA = re.compile(r"^\s*conda\s")
# A memory directive proportional to an input's size, `7.B * fasta.size()`: on the tiny files of
# a test profile it rounds to 0 MB, which SLURM reads as the whole node (round 7, sarek).
SIZED_MEMORY = re.compile(r"memory\s*[={]?[^\n]*\d+\s*\.\s*B\s*\*[^\n]*\.size\(\)")
OLD_CAPS = re.compile(r"\bmax_(cpus|memory|time)\s*=")
# Matched on masked text, so comments, strings and shell blocks do not count. The marks of
# DSL1: the version asked for, the `into` channel operator, and `into` closing a process
# output declaration (DSL2 has neither).
DSL1 = re.compile(
    r"\bnextflow\.(?:enable|preview)\.dsl\s*=\s*1\b"
    r"|\.\s*into\s*\{"
    r"|^[ \t]*(?:tuple|set|file|path|val|env|stdout)\b[^\n]*[ \t)]into(?:[ \t]+[A-Za-z_(]|\()",
    re.M,
)


def check_nextflow(
    root: Path, software: str, profile: str | None, main_script: str | None = None
) -> dict[str, Any]:
    config_text = _read(root / "nextflow.config")
    config_masked = mask(config_text)
    manifest = block(config_text, config_masked, "manifest")
    profiles = first_level(block(config_text, config_masked, "profiles") or "")
    plugins = re.findall(
        r"\bid\s+['\"]([^'\"]+)['\"]", block(config_text, config_masked, "plugins") or ""
    )
    entry = main_script or _setting(manifest, "mainScript") or "main.nf"
    main_text = _read(root / entry)
    min_engine = _setting(manifest, "nextflowVersion")
    modules = sorted((root / "modules").rglob("main.nf")) if (root / "modules").is_dir() else []
    with_container = [m for m in modules if _lines_match(m, CONTAINER)]
    with_conda = [m for m in modules if _lines_match(m, CONDA)]

    caps: dict[str, Any] = {
        "name": _setting(manifest, "name"),
        "version": _setting(manifest, "version"),
        "parameter_schema": _schema(root / "nextflow_schema.json"),
        "profiles": sorted(profiles),
        "test_profiles": sorted(p for p in profiles if p.startswith("test")),
        "configfile": "params file (-params-file), checked against the schema",
        "containers": len(with_container),
        "conda": len(with_conda),
        "modules": {
            d: sum(1 for _ in (root / d).rglob("main.nf")) if (root / d).is_dir() else 0
            for d in (
                "modules/nf-core",
                "modules/local",
                "subworkflows/nf-core",
                "subworkflows/local",
            )
        },
        "entry_scripts": [entry, *sorted(p.name for p in root.glob("*.nf") if p.name != entry)],
        "checkpoints": None,  # a Snakemake notion
        "min_engine": min_engine,
        "plugins": plugins,
    }
    launch: list[dict[str, str]] = []
    overlay: list[dict[str, str]] = []
    unsupported: list[str] = []
    notes: list[str] = []

    if not (root / entry).is_file():
        unsupported.append(f"the entry script {entry} is missing")
    asked = _version(min_engine)
    dsl1 = any(DSL1.search(mask(t)) for t in (main_text, config_text))
    if dsl1:
        caps["syntax"] = "DSL1"
    elif block(main_text, mask(main_text), "params") is not None:
        caps["syntax"] = "v2: a typed top-level params block in the entry script"
    else:
        caps["syntax"] = "not determined statically"
        if asked is not None and asked < STRICT_DEFAULT:
            notes.append(
                f"written for Nextflow {min_engine}, before the strict parser was the default: "
                "it may need NXF_SYNTAX_PARSER=v1 (a heuristic: round 7 also needed v1 for "
                "pipelines that ask for 25.10.4)"
            )

    if software != "none" and software not in profiles:
        hint = (
            " ('singularity' is there)"
            if software == "apptainer" and "singularity" in profiles
            else ""
        )
        item = _item(
            f"{software}.enabled = true", f"the pipeline has no '{software}' profile{hint}"
        )
        chosen = [profile] if profile in profiles else []
        # Apptainer only: the one setting Spectio's own config writes (runner/headscript.py)
        ours = software == "apptainer" and not enables_software(root, chosen)
        (launch if ours else overlay).append(item)
    if software in ("apptainer", "singularity", "docker") and len(with_container) < len(modules):
        notes.append(
            f"{len(modules) - len(with_container)} of {len(modules)} modules declare no container: "
            "they run in the task's default environment (or need Wave)"
        )
    if software == "conda" and len(with_conda) < len(modules):
        notes.append(
            f"{len(modules) - len(with_conda)} of {len(modules)} modules declare no conda "
            "environment: they run with the node's own software"
        )
    if profile:
        if profile not in profiles:
            notes.append(f"no '{profile}' profile: the launch needs its own params file")
        else:
            if OLD_CAPS.search(mask(_with_includes(root, profiles[profile]))):
                notes.append(f"'{profile}' sets params.max_* (the template before resourceLimits)")
            if profile.startswith("test"):
                for module in modules:
                    if SIZED_MEMORY.search(mask(_read(module))):
                        process = re.search(r"process\s+(\w+)", _read(module))
                        name = process.group(1) if process else module.parent.name
                        notes.append(
                            f"{name} ({module.relative_to(root)}) sizes its memory from an "
                            "input's bytes: on tiny test files it can round to 0 MB, which SLURM "
                            f"reads as a whole node; if so, withName: {name} {{ memory = 1.GB }}"
                        )
    return {
        "capabilities": caps,
        "launch_values": launch,
        "overlay": overlay,
        "unsupported": unsupported,
        "notes": notes,
        "min_engine": asked,
        "dsl1": dsl1,
    }


def _schema(path: Path) -> dict[str, Any] | None:
    try:
        schema = json.loads(_read(path))
    except ValueError:
        return None
    groups = schema.get("$defs") or schema.get("definitions") or {}
    params = len(schema.get("properties") or {}) + sum(
        len(g.get("properties") or {}) for g in groups.values() if isinstance(g, dict)
    )
    required = sorted(
        {r for g in groups.values() if isinstance(g, dict) for r in g.get("required") or []}
    )
    return {
        "file": path.name,
        "dialect": schema.get("$schema"),
        "groups": len(groups),
        "parameters": params,
        "required": required,
    }


# --- Snakemake (snakemake-capability-row v3 keys) -----------------------------------------------

PROFILE_FILE = re.compile(r"^config(\.v\d+\+)?\.yaml$")


# Python comments and strings: a comment goes, a string's content too. The lines of a long string
# stay, indented past any rule, so line numbers hold and a rule's body does not end inside one.
PY_NOISE = re.compile(
    r"('''|\"\"\")(?:\\.|(?!\1).)*\1|#[^\n]*|'(?:\\.|[^'\\\n])*'|\"(?:\\.|[^\"\\\n])*\"", re.S
)
RULE = re.compile(r"(\s*)(?:rule|checkpoint)(?:\s+(\w+))?\s*:")
INCLUDE = re.compile(r"\s*include:\s*(['\"])([^'\"{}]+)\1\s*(#.*)?$")
ACTIONS = {"shell", "script", "notebook", "run", "cwl", "template_engine", "wrapper"}


def _rule_bodies(lines: list[str]) -> Iterator[tuple[str, list[tuple[int, str]]]]:
    """The name and body (indent, stripped line) of each rule and checkpoint in masked `lines`."""
    for i, line in enumerate(lines):
        if not (rule := RULE.match(line)):
            continue
        body: list[tuple[int, str]] = []
        for inner in lines[i + 1 :]:
            if not inner.strip():
                continue
            indent = len(inner) - len(inner.lstrip())
            if indent <= len(rule.group(1)):
                break
            body.append((indent, inner.strip()))
        yield rule.group(2) or "<unnamed>", body


def _rule_keys(lines: list[str]) -> Iterator[tuple[str, set[str]]]:
    """The name and directive names of each rule and checkpoint in masked `lines`."""
    for name, body in _rule_bodies(lines):
        first = min((indent for indent, _ in body), default=0)
        yield (
            name,
            {
                key.group(1)
                for indent, inner in body
                if indent == first and (key := re.match(r"(\w+)\s*:", inner))
            },
        )


def _snakemake_files(root: Path, main_script: str | None = None) -> list[Path]:
    """The Snakefile and the rule files read: with `main_script`, that file is the Snakefile and
    its folder supplies `rules/` (cli §7.1); without it, today's paths only, nothing guessed."""
    snakefile: Path | None
    if main_script is not None:
        snakefile = root / main_script
    else:
        snakefile = next(
            (root / p for p in ("workflow/Snakefile", "Snakefile") if (root / p).is_file()), None
        )
    files = [snakefile] if snakefile else []
    rules = (
        (root / main_script).parent if main_script is not None else root / "workflow"
    ) / "rules"
    if rules.is_dir():
        files += sorted(rules.rglob("*.smk"))
    return files


# A rule file that imports its own `Resources` class or defines one: Snakemake uses the
# name itself and parses the pipeline's only up to `_LAST_OWN_RESOURCES`
# (runner/engines.py `_OWN_RESOURCES`).
OWN_RESOURCES = re.compile(
    r"(?:from\s+(?!snakemake\b)[\w.]+\s+import\b[^\n]*\bResources\b|class\s+Resources\b)"
)

# `workflow.config_args` is there in Snakemake 7.32.4 and gone in 8.0.0 (snakemake/workflow.py
# at v7.32.4 vs v8.0.0). A file that guards the read with hasattr or getattr survives the
# removal, so it is not flagged.
CONFIG_ARGS = re.compile(r"\bworkflow\.config_args\b")
CONFIG_ARGS_GUARD = re.compile(r"(?:has|get)attr\s*\(\s*workflow\s*,\s*['\"]config_args['\"]")
CONFIG_ARGS_REMOVED = (8, 0)

LITERAL = re.compile(r"\d+(?:_\d+)*")


def literal_resources(
    root: Path, main_script: str | None = None
) -> dict[str, tuple[int | bool | None, int | bool | None]]:
    """Each rule's `(mem_mb, runtime)` as its file states it, for the retry with more (api §5.7):
    the integer when it is a literal, None when the rule asks for none, False when the rule's own
    code decides (any other expression or spelling, `retries:`, or a name defined twice)."""
    found: dict[str, tuple[int | bool | None, int | bool | None]] = {}
    for path in _snakemake_files(root, main_script):
        for name, body in _rule_bodies(_py_lines(_read(path))):
            if name == "<unnamed>":
                continue
            entries, retries = _resource_entries(body)
            values: list[int | bool | None] = []
            for prefixes, key in ((("mem",), "mem_mb"), (("runtime", "time"), "runtime")):
                given = [(k, v.strip()) for k, v in entries if k.startswith(prefixes)]
                if retries:
                    values.append(False)
                elif not given:
                    values.append(None)
                elif len(given) == 1 and given[0][0] == key and LITERAL.fullmatch(given[0][1]):
                    values.append(int(given[0][1]))
                else:
                    values.append(False)
            found[name] = (False, False) if name in found else (values[0], values[1])
    return found


def _resource_entries(body: list[tuple[int, str]]) -> tuple[list[tuple[str, str]], bool]:
    """The `name=value` entries of a rule body's `resources:`, and whether it sets `retries:`."""
    first = min((indent for indent, _ in body), default=0)
    own: list[str] = []
    block = retries = False
    for indent, inner in body:
        if indent == first:
            retries = retries or inner.startswith("retries")
            block = bool(re.match(r"resources\s*:", inner))
            if block:
                own.append(inner.partition(":")[2])
        elif block:
            own.append(inner)
    return re.findall(r"(?:^|,)\s*(\w+)\s*=\s*([^,]*)", ",".join(own)), retries


# Snakemake 9.17.0 made a bare `mem` the same resource as `mem_mb`, in MB
# (docs/research/snakemake-mem-units-2026-12-21.md §1).
MEM_IS_MB = (9, 17, 0)
# Below this a bare integer `mem` is warned about; the number converts nothing.
SMALL_MEM = 1024
# The pipeline's own word that its `mem` is in GB: a shell command or a cluster file.
SHELL_GB = re.compile(r"\{resources\.mem\}G\b")
CLUSTER_GB = re.compile(SHELL_GB.pattern + r'|"mem"\s*:\s*"\d+G"')
MAX_NAMED = 12


def _first_match(root: Path, files: list[Path], pattern: re.Pattern[str]) -> str:
    """The first match of `pattern` outside comment lines, as "`text` (file:line)", or ""."""
    for path in files:
        for number, line in enumerate(_read(path).splitlines(), 1):
            if not line.lstrip().startswith("#") and (found := pattern.search(line)):
                return f"`{found[0]}` ({path.relative_to(root)}:{number})"
    return ""


def _bare_mem_note(root: Path, main_script: str | None = None) -> str | None:
    """The note on rules whose small literal `mem`, with no `mem_mb`, is read as MB (inbox #238).
    Advice only: no request is changed."""
    files = _snakemake_files(root, main_script)
    found: dict[str, int] = {}
    for path in files:
        for name, body in _rule_bodies(_py_lines(_read(path))):
            given = {k: v.strip() for k, v in _resource_entries(body)[0]}
            mem = given.get("mem", "")
            if "mem_mb" not in given and LITERAL.fullmatch(mem) and int(mem) < SMALL_MEM:
                found[name] = int(mem)
    if not found:
        return None
    named = ", ".join(f"{name} (mem={mem})" for name, mem in sorted(found.items())[:MAX_NAMED])
    if len(found) > MAX_NAMED:
        named += f" and {len(found) - MAX_NAMED} more"
    note = (
        f"rules with a bare `mem` below {SMALL_MEM} and no `mem_mb`: {named}. Snakemake "
        f"{_dotted(MEM_IS_MB)} and later reads it as MB"
    )
    shell = _first_match(root, files, SHELL_GB)
    cluster = sorted(p for p in root.rglob("cluster*.json") if ".git" not in p.parts)
    if evidence := shell or _first_match(root, cluster, CLUSTER_GB):
        note += f", but the pipeline reads it as GB: {evidence}"
    note += (
        ". Spectio changes no request: set `mem_mb` for these rules (set_resources), or use "
        "Snakemake 9.16.1 or earlier"
    )
    if shell:
        note += " (from 9.17.0, `mem_mb` alone leaves the command with a unit like `MBG`)"
    return note


ZERO_THREADS = re.compile(r"threads\s*:\s*0\s*$")


def zero_thread_rules(root: Path, main_script: str | None = None) -> list[str]:
    """The Snakemake rules whose `threads:` is the literal 0 (sorted, once each): SLURM refuses
    `--cpus-per-task 0`, so the launch sets them to 1 with `--set-threads` (inbox #224)."""
    found: set[str] = set()
    for path in _snakemake_files(root, main_script):
        for name, body in _rule_bodies(_py_lines(_read(path))):
            first = min((indent for indent, _ in body), default=0)
            if any(i == first and ZERO_THREADS.match(line) for i, line in body):
                found.add(name)
    return sorted(found - {"<unnamed>"})


def _py_lines(text: str) -> list[str]:
    """The lines of a Snakefile with comments and the inside of strings masked (`PY_NOISE`)."""
    return PY_NOISE.sub(
        lambda m: "" if m[0][0] == "#" else '""' + ("\n" + " " * 999) * m[0].count("\n"), text
    ).split("\n")


# Python modules the engine can import with no overlay: the engine environment carries them, as
# requirements of snakemake-executor-plugin-slurm, pinned in dev/snakemake.lock*.txt (cli §7.2).
# Snakemake 9.27.1's own direct requirements (PyPI metadata, as import names) and the standard
# library are always there.
ENGINE_ENV_MODULES = frozenset({"pandas", "numpy"})
SNAKEMAKE_REQUIRES = frozenset(
    "conda_inject configargparse connection_pool docutils dpath git humanfriendly immutables "
    "jinja2 jsonschema nbformat packaging platformdirs psutil pulp yaml referencing requests "
    "smart_open sqlmodel tabulate tenacity throttler wrapt yte snakemake".split()
)
TOP_IMPORT = re.compile(r"(?:import\s+(?P<plain>[^\n]+)|from\s+(?P<from>[\w.]+)\s+import\b)")
# A body Snakemake runs as Python in its own process: a rule's `run:` and the workflow handlers.
PY_BODY = re.compile(r"\s*(?:run|onstart|onsuccess|onerror)\s*:\s*$")


def _top_level_imports(root: Path, files: list[Path]) -> set[str]:
    """The third-party Python modules imported at column 0 of `files` and the files they
    `include:` by a literal path, and in their `run:` blocks and `onstart:` / `onsuccess:` /
    `onerror:` handlers. Snakemake runs those in its own process, so a rule's `conda:` or an
    image does not supply them. Standard library, Snakemake's own requirements,
    relative imports and names of the pipeline's own `.py` files and folders do not count."""
    own = {p.stem for p in root.rglob("*.py")} | {p.name for p in root.rglob("*") if p.is_dir()}
    found: set[str] = set()
    todo = [f.resolve() for f in files]
    seen: set[Path] = set()
    while todo:
        path = todo.pop()
        if path in seen:
            continue
        seen.add(path)
        text = _read(path)
        body: int | None = None  # indent of the `run:` or handler line whose body we are in
        for line, raw in zip(_py_lines(text), text.split("\n"), strict=True):
            if not line.strip():
                continue
            indent = len(line) - len(line.lstrip())
            if body is not None and indent <= body:
                body = None
            if body is None and PY_BODY.match(line):
                body = indent
            elif included := INCLUDE.match(raw):
                todo.append((path.parent / included.group(2)).resolve())
            elif imported := TOP_IMPORT.match(line if body is None else line.lstrip()):
                names = (
                    [imported["from"]]
                    if imported["from"]
                    else [n.split(" as ")[0].strip() for n in imported["plain"].split(",")]
                )
                found.update(n.split(".")[0] for n in names if n and not n.startswith("."))
    return {
        m
        for m in found
        if m not in sys.stdlib_module_names | SNAKEMAKE_REQUIRES | own | {"__future__"}
    }


def _conda_gap(files: list[Path]) -> tuple[str, str] | None:
    """Why conda does not cover `files` and all they include, as `(class, detail)`, or None when
    it does: every rule that runs something declares `conda:` or `wrapper:`, and at least one
    does. What cannot be read statically (a computed or unreadable include, a `module`) is a gap."""
    todo = [f.resolve() for f in files]
    seen: set[Path] = set()
    covered = False
    while todo:
        path = todo.pop()
        if path in seen:
            continue
        seen.add(path)
        text = _read(path)
        if not text:
            return "an include that cannot be read", path.name
        lines = _py_lines(text)
        for line, raw in zip(lines, text.split("\n"), strict=True):
            if module := re.match(r"\s*module\s+(\w+)\s*:", line):
                return "a `module`", module.group(1)
            if re.match(r"\s*include\s*:", line):
                if not (included := INCLUDE.match(raw)):
                    return "a computed include", f"{path.name}: {raw.strip()}"
                todo.append((path.parent / included.group(2)).resolve())
        for name, keys in _rule_keys(lines):
            if keys & {"conda", "wrapper"}:
                covered = True
            elif keys & ACTIONS:
                return "a rule that runs without `conda:` or `wrapper:`", f"{name} in {path.name}"
    return None if covered else ("no rule declares `conda:` or `wrapper:`", "")


def check_snakemake(root: Path, software: str, main_script: str | None = None) -> dict[str, Any]:
    snakefile = (
        root / main_script  # the Snakefile of --main-script: no guessing (cli §7.1)
        if main_script is not None
        else next(
            (root / p for p in ("workflow/Snakefile", "Snakefile") if (root / p).is_file()), None
        )
    )
    code_files = _snakemake_files(root, main_script)
    own_resources = next(
        (
            str(f.relative_to(root))
            for f in ([snakefile] if snakefile else [])
            + sorted(p for p in root.rglob("*.smk") if ".git" not in p.parts)
            if any(OWN_RESOURCES.match(line) for line in _py_lines(_read(f)))
        ),
        None,
    )
    config_args = next(
        (
            str(f.relative_to(root))
            for f in code_files
            if (text := _read(f))
            and not CONFIG_ARGS_GUARD.search(text)
            and any(CONFIG_ARGS.search(line) for line in _py_lines(text))
        ),
        None,
    )
    lines = [
        line
        for f in code_files
        for line in _read(f).splitlines()
        if not line.strip().startswith("#")
    ]

    def count(pattern: str) -> int:
        return sum(1 for line in lines if re.match(pattern, line))

    snake_text = _read(snakefile) if snakefile else ""
    min_version = next(
        (m.group(1) for line in lines if (m := re.search(r"min_version\(\s*['\"]([^'\"]+)", line))),
        None,
    )
    configfile = None
    if match := re.search(r"^configfile:\s*(.+)$", snake_text, re.M):
        value = match.group(1).strip()
        if value[:1] in "'\"":
            configfile = value.strip("'\"")
        elif named := re.search(rf"^{re.escape(value)}\s*=\s*['\"]([^'\"]+)", snake_text, re.M):
            configfile = named.group(1)
    base = (root / main_script).parent if main_script is not None else root / "workflow"
    envs = base / "envs"
    files = [p for p in root.rglob("*") if ".git" not in p.parts and p.is_file()]
    caps: dict[str, Any] = {
        "parameter_schema": sorted(p.name for p in (base / "schemas").glob("*") if p.is_file())
        if (base / "schemas").is_dir()
        else [],
        "validated": any("validate(" in line for line in lines),
        "profiles": sorted(
            {
                str(p.parent.relative_to(root))
                for p in files
                if PROFILE_FILE.match(p.name) and {"profiles", "snakemake_profiles"} & set(p.parts)
            }
        ),
        "test_configs": sorted(
            str(p.relative_to(root))
            for p in files
            if p.name == "config.yaml" and {".test", ".tests"} & set(p.relative_to(root).parts)
        ),
        "configfile": configfile,
        "conda_envs": sum(1 for p in envs.rglob("*") if p.suffix in (".yaml", ".yml"))
        if envs.is_dir()
        else 0,
        "conda_directives": count(r"^[ \t]+conda:"),
        "rule_containers": count(r"^[ \t]+container:"),
        "global_container": bool(re.search(r"^(containerized|container):", snake_text, re.M)),
        "wrappers": count(r"^[ \t]+wrapper:"),
        "entry_scripts": [str(snakefile.relative_to(root))] if snakefile else [],
        "rules": count(r"^[ \t]*rule\s+\w+\s*:"),
        "checkpoints": count(r"^[ \t]*checkpoint\s+\w+\s*:"),
        "min_engine": min_version,
        "smk_files": len(code_files),
    }
    modules = sorted(_top_level_imports(root, code_files))
    caps["engine_modules"] = modules
    launch: list[dict[str, str]] = []
    overlay: list[dict[str, str]] = []
    unsupported: list[str] = []
    notes: list[str] = []
    if supplied := [m for m in modules if m in ENGINE_ENV_MODULES]:
        notes.append(
            f"the engine environment needs: {', '.join(supplied)} (a rule file imports "
            "them at the top level; Snakemake runs that file itself, so `conda:` does not "
            "supply them)"
        )
    if missing := [m for m in modules if m not in ENGINE_ENV_MODULES]:
        overlay.append(
            _item(
                "a Python module for the engine",
                "a rule file imports it at the top level, and neither `conda:` nor an image "
                "supplies the engine's own Python",
                ", ".join(missing),
            )
        )
    if snakefile is None:
        unsupported.append("no workflow/Snakefile or Snakefile")
    elif snakefile.is_symlink():
        # Spectio refuses a symlinked Snakefile (inbox #234); this rule goes if that refusal
        # is relaxed.
        unsupported.append(
            f"the Snakefile {snakefile.relative_to(root)} is a symbolic link, "
            "which Spectio refuses to launch"
        )
    if any("workflow.cores" in line for line in lines):
        launch.append(
            _item(
                "--cores N beside --jobs",
                "a rule reads workflow.cores, which Snakemake leaves empty on SLURM "
                "without --cores (T1 issue 26)",
            )
        )
    zero_threads = zero_thread_rules(root, main_script)
    overlay += [
        _item(
            "a rule with `threads: 0`",
            f"rule {name} declares threads: 0; Spectio sets it to 1 on SLURM",
        )
        for name in zero_threads
    ]
    if caps["test_configs"]:
        launch.append(
            _item(
                "--directory .test (or .tests)",
                "the pipeline's test runs from its test directory, with paths relative "
                "to it (T1 issue 1)",
            )
        )
    if software == "conda" and caps["conda_directives"] < caps["rules"] and caps["wrappers"] == 0:
        notes.append(
            f"{caps['rules'] - caps['conda_directives']} of {caps['rules']} rules declare no "
            "conda environment: they run with the engine's own software"
        )
    if software in ("apptainer", "singularity", "docker"):
        if not caps["global_container"] and caps["rule_containers"] == 0:
            # Spectio's default environment deploys conda beside Apptainer (inbox #161).
            gap = _conda_gap(code_files) if software == "apptainer" else ("", "")
            if gap is None:
                notes.append(
                    "no image, but every rule that runs something declares `conda:` or "
                    "`wrapper:`: a launch without a profile deploys them with conda, which the "
                    "environment lists by default and the machine must have"
                )
            else:
                why = "no rule and no top-level `container:` names an image"
                if gap[0]:
                    why += f", and conda does not cover it: {gap[0]}"
                overlay.append(_item("a container image", why, gap[1]))
    return {
        "capabilities": caps,
        "launch_values": launch,
        "overlay": overlay,
        "unsupported": unsupported,
        "notes": notes,
        "zero_thread_rules": zero_threads,
        "min_engine": _version(min_version),
        "own_resources": own_resources,
        "config_args": config_args,
    }


# --- Engine detection, verdict, fetch ---------------------------------------------------------


def detect(root: Path, main_script: str | None = None) -> str | None:
    if main_script is not None:  # a .nf name is Nextflow, any other file Snakemake
        return "nextflow" if main_script.endswith(".nf") else "snakemake"
    if (root / "nextflow.config").is_file() or (root / "main.nf").is_file():
        return "nextflow"
    if (root / "workflow/Snakefile").is_file() or (root / "Snakefile").is_file():
        return "snakemake"
    return None


def check(
    root: Path,
    *,
    software: str = "apptainer",
    profile: str | None = "test",
    engine_version: str | None = None,
    main_script: str | None = None,
) -> dict[str, Any]:
    """The report of the pipeline in `root` (cli §7.2). Files whose real path is outside `root`
    are not read. `main_script` names the entry script (cli §7.1); a bad one raises ValueError,
    so the CLI answers a usage error, never a verdict."""
    token = _ROOT.set(root.resolve())
    try:
        return _check(root, software, profile, engine_version, _entry_script(root, main_script))
    finally:
        _ROOT.reset(token)


def _entry_script(root: Path, main_script: str | None) -> str | None:
    """The entry script named by `--main-script`: a path inside the pipeline, checked as a
    launch's is, that names a regular file whose real path stays inside `root`."""
    if main_script is None:
        return None
    check_pipeline_path(main_script)
    if main_script.endswith(".nf") and "/" in main_script:
        raise ValueError(f"--main-script: {main_script}: a .nf entry script is at the root")
    path = root / main_script
    if not path.is_file() or not path.resolve().is_relative_to(root.resolve()):
        raise ValueError(f"--main-script: {main_script} is not a file inside the pipeline")
    return main_script


def _check(
    root: Path,
    software: str,
    profile: str | None,
    engine_version: str | None,
    main_script: str | None,
) -> dict[str, Any]:
    engine = detect(root, main_script)
    report: dict[str, Any] = {"schema": SCHEMA_VERSION, "path": str(root), "engine": engine}
    found: dict[str, Any]
    if engine is None:
        found = {
            "capabilities": {},
            "launch_values": [],
            "overlay": [],
            "notes": [],
            "unsupported": ["neither a Nextflow nor a Snakemake pipeline"],
            "min_engine": None,
        }
    elif engine == "nextflow":
        found = check_nextflow(root, software, profile, main_script)
    else:
        found = check_snakemake(root, software, main_script)
    asked = found.pop("min_engine")
    have = _version(engine_version)
    if found.pop("dsl1", False):
        why = (
            "the pipeline is written in DSL1, which Nextflow "
            f"{_dotted(DSL1_REMOVED)} and later cannot run ({DSL1_LINK})"
        )
        # With no engine named, Spectio's floor applies, which is past the removal.
        new = (have or FLOOR["nextflow"]) >= DSL1_REMOVED
        found["unsupported" if new else "notes"].append(why)
    if own := found.pop("own_resources", None):
        why = (
            f"{own} replaces Snakemake's `Resources` class, which the engine runs only "
            f"up to {_dotted(_LAST_OWN_RESOURCES)}"
        )
        # With no engine named, the site's engine is likelier to be past the limit.
        if have is None or have > _LAST_OWN_RESOURCES:
            found["unsupported"].append(why)
        else:
            found["notes"].append(why)
    if config_args := found.pop("config_args", None):
        why = (
            f"{config_args} reads workflow.config_args, which Snakemake removed in "
            f"{_dotted(CONFIG_ARGS_REMOVED)} (there in 7.32.4)"
        )
        # With no engine named, the site's engine is likelier to be past the removal.
        if have is None or have >= CONFIG_ARGS_REMOVED:
            found["unsupported"].append(why)
        else:
            found["notes"].append(why)
    # With no engine named, the site's engine is likelier to be a later one.
    if engine == "snakemake" and (have is None or have >= MEM_IS_MB):
        if note := _bare_mem_note(root, main_script):
            found["notes"].append(note)
    if engine is not None and asked is not None and have is not None and asked > have:
        found["unsupported"].append(
            f"the pipeline needs {engine} {_dotted(asked)}, the engine is {_dotted(have)}"
        )
    elif engine is not None and asked is not None and asked > FLOOR[engine] and have is None:
        found["notes"].append(f"needs {engine} {_dotted(asked)} or later")
    report.update(found)
    report["verdict"] = (
        "unsupported" if found["unsupported"] else "overlay" if found["overlay"] else "ready"
    )
    return report


def _git(*args: str) -> None:
    """One git command: argv only, no prompt, no hooks from a template; raises on failure."""
    git = shutil.which("git")
    if git is None:
        raise OSError("git is not installed")
    subprocess.run(  # noqa: S603 - argv, a checked URL or path, `--` before positionals
        [git, "-c", "advice.detachedHead=false", "-c", "core.hooksPath=/dev/null", *args],
        check=True,
        capture_output=True,
        text=True,
        timeout=GIT_TIMEOUT_S,
        env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
    )


def fetch(location: str, rev: str | None, into: Path) -> Path:
    """The pipeline's directory: `location` itself when it is a directory and no `rev` is
    asked; otherwise a clone of it into `into` (shallow at a tag or branch, whole for a
    commit), with no submodule. The one network access of `check`."""
    path = Path(location).expanduser()
    if path.is_dir() and rev is None:
        return path
    source = str(path.resolve()) if path.is_dir() else git_url(location)[0]
    dest = into / "pipeline"
    if rev is None:
        _git("clone", "--quiet", "--depth", "1", "--", source, str(dest))
        return dest
    check_revision(rev)
    try:
        _git("clone", "--quiet", "--depth", "1", "--branch", rev, "--", source, str(dest))
    except subprocess.CalledProcessError:  # a commit is not a --branch: clone, then check out
        shutil.rmtree(dest, ignore_errors=True)
        _git("clone", "--quiet", "--", source, str(dest))
        _git("-C", str(dest), "checkout", "--quiet", rev, "--")
    return dest


def text(report: dict[str, Any]) -> str:
    """The human report: the capabilities, then what Spectio would set or add, then the verdict."""
    out = [f"{report['path']}: {report['engine'] or 'unknown engine'}"]
    for key, value in report["capabilities"].items():
        if isinstance(value, dict):
            value = ", ".join(f"{k} {v}" for k, v in value.items() if not isinstance(v, list))
        elif isinstance(value, list):
            value = f"{len(value)}: {', '.join(map(str, value[:12]))}" + (
                " …" if len(value) > 12 else ""
            )
        out.append(f"  {key:<17} {value}")
    for title, key in (("launch value", "launch_values"), ("overlay", "overlay")):
        out += [
            f"  {title}: {i['what']} ({i['why']}{': ' + i['detail'] if i.get('detail') else ''})"
            for i in report[key]
        ]
    out += [f"  unsupported: {u}" for u in report["unsupported"]]
    out += [f"  note: {n}" for n in report["notes"]]
    out.append(f"verdict: {report['verdict']}")
    return "\n".join(out)


def run(
    location: str,
    rev: str | None,
    software: str,
    profile: str,
    engine_version: str | None,
    as_json: bool,
    main_script: str | None = None,
) -> int:
    """`spectio check` (cli §7.1): print the report; the exit code of cli §7.3."""
    with tempfile.TemporaryDirectory(prefix="spectio-check-") as tmp:
        try:
            root = fetch(location, rev, Path(tmp))
        except (ValueError, OSError, subprocess.SubprocessError) as exc:
            print(f"spectio check: {location}: not fetched: {exc}", file=sys.stderr)
            return EXIT_ERROR
        try:
            report = check(
                root,
                software=software,
                profile=profile or None,
                engine_version=engine_version,
                main_script=main_script,
            )
        except ValueError as exc:  # a bad --main-script: a usage error, never a verdict (§7.3)
            print(f"spectio check: {exc}", file=sys.stderr)
            return 2
        report["location"], report["rev"] = location, rev
    print(json.dumps(report, indent=2) if as_json else text(report))
    return EXIT[report["verdict"]]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="spectio check", description=__doc__.splitlines()[0])
    parser.add_argument("location", help="a pipeline directory, owner/repo or a Git URL")
    parser.add_argument("--rev", help="a tag, a branch or a commit")
    parser.add_argument("--software", choices=SOFTWARE, default="apptainer")
    parser.add_argument("--profile", default="test", help="the launch profile ('' for none)")
    parser.add_argument("--engine-version", help="the engine the site runs, e.g. 26.10.4")
    parser.add_argument(
        "--main-script", help="the entry script: a path inside the pipeline (cli §7.1)"
    )
    parser.add_argument("--json", action="store_true", help="the report as one JSON object")
    try:
        args = parser.parse_args(argv)
    except SystemExit as exit_:  # a usage error is exit 2 (cli §7.3), returned like the others
        return exit_.code if isinstance(exit_.code, int) else 2
    return run(
        args.location,
        args.rev,
        args.software,
        args.profile,
        args.engine_version,
        args.json,
        args.main_script,
    )


if __name__ == "__main__":
    sys.exit(main())

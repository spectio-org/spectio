"""What the engine will use, and what the admin rules say of it (api §5.14).

A launch's layers are whole texts the engine merges (`-c` files for Nextflow, `--profile`
directories for Snakemake). This module resolves them as the engine does and reads the result:

- **Nextflow**: `nextflow -q -c <0> -c <1> … config -o json [-profile …] <dir>`, run through the
  same bounded login-shell helper as the parameters' defaults (§5.12); the later `-c` wins (N1).
- **Snakemake**: the pipeline's `profiles/default/config.yaml`, then each layer's `config.yaml`,
  merged per top-level key, the later one winning (S2 to S6), as Spectio passes them under
  `--workflow-profile none` (spike §1.7).

`check` compares the resolved values with the rules of the compute and engine: a Locked value
must be equal, a Bounded one at most its `max` and within its `allowed` list. A value is read at
every place the engine applies it: the generic setting and each `withName`/`withLabel` selector
(Nextflow), the default resources and each rule's `set-resources` (Snakemake). Nothing is ever
changed: a violation blocks the launch.
"""

import json
import re
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from spectio.configlayers import Rule
from spectio_server.api.problems import Problem
from spectio_server.targets import Engine, bounded

LEVELS = {"0-spectio": "Cluster", "1-engine": "Cluster", "2-run-settings": "Pipeline"}
LEVELS["3-this-run"] = "This run"

# The lines of "What the engine will use", in order: the engine key and its label.
SUMMARY = {
    "nextflow": [
        ("process.executor", "Executor"),
        ("process.queue", "Partition"),
        ("executor.queueSize", "Parallel jobs"),
        ("process.memory", "Memory per task"),
        ("process.time", "Time per task"),
        ("process.cpus", "CPUs per task"),
        ("process.clusterOptions", "sbatch flags"),
    ],
    "snakemake": [
        ("executor", "Executor"),
        ("jobs", "Parallel jobs"),
        ("slurm_partition", "Partition"),
        ("mem_mb", "Memory per job"),
        ("runtime", "Time per job"),
        ("software-deployment-method", "Software"),
    ],
}
MAX_SUMMARY = 5

_UNITS_MIB = {"b": 1 / 2**20, "kb": 1 / 1024, "mb": 1, "gb": 1024, "tb": 1024**2}
_UNITS_MIN = {"ms": 1 / 60000, "s": 1 / 60, "m": 1, "min": 1, "h": 60, "d": 1440}


@dataclass(frozen=True)
class Found:
    """One place the engine applies a setting: `where` is "" for the generic value, else the
    selector (`withName:FOO`) or the rule (`set-resources.align`)."""

    value: Any
    where: str


@dataclass(frozen=True)
class Effective:
    """The resolved config (None when the engine could not resolve it) and how it was made."""

    config: dict[str, Any] | None
    produced_by: str
    error: str | None


# --- Resolve ---------------------------------------------------------------------------------


def nextflow(
    engine: Engine, directory: Path | None, profiles: list[str], layers: list[dict[str, Any]]
) -> Effective:
    """`nextflow config`'s JSON answer with the layers' texts as `-c` files, weakest first. A
    layer known only by its path (engine settings read on the cluster) is not passed. No
    `directory` (a module run): the layers alone, read from an empty directory."""
    texts = [layer for layer in layers if layer.get("text") is not None]
    with tempfile.TemporaryDirectory(prefix="spectio-preview-") as tmp:
        argv = ["-q"]
        for layer in texts:
            file = Path(tmp) / Path(layer["file"]).name
            file.write_text(layer["text"])
            argv += ["-c", str(file)]
        argv += ["config", "-o", "json"]
        if profiles:
            argv += ["-profile", ",".join(profiles)]
        argv.append(str(directory or tmp))
        by = "nextflow config -o json" + (f" -profile {','.join(profiles)}" if profiles else "")
        try:
            rc, out, err = bounded(engine, "nextflow", argv)
        except Problem as exc:  # 503 Busy: no free slot
            return Effective(None, by, exc.detail)
    if rc != 0:
        first = next((line.strip() for line in err.splitlines() if line.strip()), f"exit {rc}")
        return Effective(None, by, first[:500])
    try:  # a login profile may print first: what follows the JSON is not read
        answer = json.JSONDecoder().raw_decode(out, out.index("{"))[0]
    except (ValueError, RecursionError):
        return Effective(None, by, "nextflow config answered no JSON")
    if not isinstance(answer, dict):
        return Effective(None, by, "nextflow config answered no JSON object")
    return Effective(answer, by, None)


def snakemake(directory: Path | None, layers: list[dict[str, Any]]) -> Effective:
    """The profiles merged per top-level key, later winning: the pipeline's `profiles/default`
    first, then each layer's text. A YAML error names its layer."""
    by = "Spectio: the profiles merged per top-level key, as Snakemake merges them"
    merged: dict[str, Any] = {}
    default = None if directory is None else directory / "profiles" / "default" / "config.yaml"
    sources: list[tuple[str, str | None]] = []
    if default is not None and default.is_file():
        sources.append(("profiles/default", default.read_text(errors="replace")))
    sources += [(layer["id"], layer.get("text")) for layer in layers]
    for name, text in sources:
        if not text:
            continue
        try:
            found = yaml.safe_load(text)
        except yaml.YAMLError as exc:
            return Effective(None, by, f"{name}: {str(exc).splitlines()[0]}")
        if found is None:
            continue
        if not isinstance(found, dict):
            return Effective(None, by, f"{name}: a profile is a mapping of keys")
        merged.update(found)
    return Effective(merged, by, None)


def as_text(engine: str, config: dict[str, Any] | None) -> str | None:
    """The resolved config as people read it: `key = value` lines for Nextflow, as
    `nextflow config -o flat` prints them, the merged profile's YAML for Snakemake."""
    if config is None:
        return None
    if engine == "snakemake":
        return yaml.safe_dump(config, sort_keys=False)
    lines: list[str] = []

    def walk(prefix: str, value: Any) -> None:
        if isinstance(value, dict) and value:
            for key, inner in value.items():
                part = f"'{key}'" if ":" in key else key
                walk(f"{prefix}.{part}" if prefix else part, inner)
        else:
            shown = f"'{value}'" if isinstance(value, str) else json.dumps(value)
            lines.append(f"{prefix} = {shown}")

    walk("", config)
    return "\n".join(lines) + "\n"


# --- Read ------------------------------------------------------------------------------------


def _resources(value: Any) -> dict[str, Any]:
    """Snakemake's resources, given as a mapping or as `name=value` strings."""
    if isinstance(value, dict):
        return value
    found: dict[str, Any] = {}
    for item in value if isinstance(value, list) else []:
        if isinstance(item, str) and "=" in item:
            key, _, raw = item.partition("=")
            found[key.strip()] = raw.strip().strip("'\"")
    return found


def lookup(engine: str, config: dict[str, Any], key: str) -> list[Found]:
    """Every place the engine applies `key`: the generic value first, then the selectors or
    rules that set their own."""
    found: list[Found] = []
    if engine == "nextflow":
        head, _, last = key.rpartition(".")
        node: Any = config
        for part in key.split("."):
            node = node.get(part) if isinstance(node, dict) else None
        if node is not None and not isinstance(node, dict):
            found.append(Found(node, ""))
        if head == "process" and isinstance(config.get("process"), dict):
            for name, inner in config["process"].items():
                if name.startswith(("withName:", "withLabel:")) and isinstance(inner, dict):
                    if last in inner:
                        found.append(Found(inner[last], name))
        return found
    if key in config and not isinstance(config[key], dict | list):
        found.append(Found(config[key], ""))
    name = key.removeprefix("resources.")
    defaults = _resources(config.get("default-resources", []))
    if name in defaults:
        found.append(Found(defaults[name], ""))
    per_rule = config.get("set-resources")
    if isinstance(per_rule, dict):
        for rule, inner in per_rule.items():
            resources = _resources(inner)
            if name in resources:
                found.append(Found(resources[name], f"set-resources.{rule}"))
    if key == "threads" and isinstance(config.get("set-threads"), dict):
        found += [Found(v, f"set-threads.{rule}") for rule, v in config["set-threads"].items()]
    return found


def _number(key: str, value: Any) -> float | None:
    """A rule's value as a number: memory in MiB and time in minutes when it carries a unit
    (`'8 GB'`, `'2h'`), plain numbers otherwise; None when it cannot be read."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        return float(value)
    if not isinstance(value, str):
        return None
    text = re.sub(r"(?<=\d)\.(?=[a-z])", " ", value.strip().lower())  # Nextflow's `8.GB`
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*([a-z]*)", text)
    if match is None:
        return None
    number, unit = float(match.group(1)), match.group(2)
    if not unit:
        return number
    units = _UNITS_MIN if any(w in key.lower() for w in ("time", "runtime")) else _UNITS_MIB
    factor = units.get(unit)
    return None if factor is None else number * factor


def _same(key: str, value: Any, wanted: Any) -> bool:
    if str(value).strip() == str(wanted).strip():
        return True
    a, b = _number(key, value), _number(key, wanted)
    return a is not None and b is not None and a == b


def _broken(rule: Rule, value: Any) -> str | None:
    """Why `value` breaks `rule`, or None when it is allowed."""
    if rule.mode == "locked" and not _same(rule.engine_key, value, rule.value):
        return f"locked to {rule.value}"
    if rule.mode != "bounded":
        return None
    if rule.allowed is not None and str(value).strip() not in rule.allowed:
        return "one of " + ", ".join(rule.allowed)
    if rule.max is not None:
        number, most = _number(rule.engine_key, value), _number(rule.engine_key, rule.max)
        if number is None or most is None:
            return f"at most {rule.max} (this value cannot be read as one)"
        if number > most:
            return f"at most {rule.max}"
    return None


def setter(engine: str, layers: list[dict[str, Any]], key: str) -> str | None:
    """The last Spectio layer whose text sets `key`, or None (the pipeline's own config, or the
    engine's default). Read from the texts: a Nextflow assignment of the key's last name, or the
    key in a Snakemake profile (its resources included)."""
    last = key.rpartition(".")[2]
    pattern = re.compile(rf"(^|[\s.{{;]){re.escape(last)}\s*=", re.MULTILINE)
    for layer in reversed(layers):
        text = layer.get("text")
        if not text:
            continue
        if engine == "nextflow":
            if pattern.search(text):
                return str(layer["id"])
            continue
        try:
            found = yaml.safe_load(text)
        except yaml.YAMLError:
            continue
        if isinstance(found, dict) and lookup("snakemake", found, key):
            return str(layer["id"])
    return None


# --- Check and summarise ---------------------------------------------------------------------


def check(
    engine: str, config: dict[str, Any], rules: list[Rule], layers: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """The violations of the rules by the resolved config: one per place a value breaks one."""
    violations: list[dict[str, Any]] = []
    for rule in rules:
        if rule.mode == "free":
            continue
        layer = setter(engine, layers, rule.engine_key) or "pipeline"
        for place in lookup(engine, config, rule.engine_key):
            allowed = _broken(rule, place.value)
            if allowed is None:
                continue
            setting = rule.engine_key + (f" ({place.where})" if place.where else "")
            violations.append(
                {
                    "setting": setting,
                    "value": str(place.value),
                    "allowed": allowed,
                    "layer_id": layer,
                    "line": None,
                    "message": f"{rule.label or rule.key}: {place.value} is not allowed, {allowed}",
                }
            )
    return violations


def _shown(value: Any) -> str:
    """A summary value; a closure (`{ task.attempt * 4.GB }`) is computed per task by the engine."""
    text = str(value)
    return "dynamic, computed per task" if text.lstrip().startswith("{") else text


def summary(
    engine: str, config: dict[str, Any], rules: list[Rule], layers: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """At most five lines of what the engine will use, with the level that set each one and a
    lock where a rule locks it."""
    locked = {r.engine_key for r in rules if r.mode == "locked"}
    lines: list[dict[str, Any]] = []
    for key, label in SUMMARY[engine]:
        found = [place for place in lookup(engine, config, key) if place.where == ""]
        if not found:
            continue
        layer = setter(engine, layers, key)
        lines.append(
            {
                "key": key,
                "label": label,
                "value": _shown(found[-1].value),
                "level": LEVELS.get(layer or "", "Pipeline"),
                "layer_id": layer or "pipeline",
                "locked": key in locked,
            }
        )
        if len(lines) == MAX_SUMMARY:
            break
    return lines


def conflicts(engine: str, layers: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """A summary key set by more than one Spectio layer: the stronger one wins, said in one
    sentence."""
    found: list[dict[str, Any]] = []
    for key, label in SUMMARY[engine]:
        setters = [
            layer["id"]
            for layer in layers
            if layer.get("text") and setter(engine, [layer], key) == layer["id"]
        ]
        if len(setters) > 1:
            found.append(
                {
                    "message": f"{label}: {setters[-1]} overrides {', '.join(setters[:-1])}",
                    "layer_id": setters[-1],
                    "line": None,
                }
            )
    return found

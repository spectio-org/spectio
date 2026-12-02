"""Format and lint an engine's config text (api §5.14; the contract's "Format and lint").

`lint(engine, text)` answers the diagnostics of one config text, `format(engine, text)` its
re-formatted text and the diagnostics, both in the shape of
`ConfigPreview.layers[].diagnostics`: `{line, col, end_col, severity, message}`, 1-based lines
and columns. They cover, per engine:

- **Nextflow**: `nextflow lint -o json` for the syntax errors, and `nextflow -C <file> config`
  for each `WARN: Unrecognized config option '<x>'` (spike §2.1, §2.2; the strict parser's
  JSON carries no end, so an error covers to its line's end). `format` runs
  `nextflow lint -format -o json` on a fresh temporary copy and reads the file back; with an
  error the text comes back unchanged (`-format` formats clean files only). The two runs are
  20 s each, an argument list with no shell. The runner is injectable for tests; the binary is
  `shutil.which("nextflow")`, or `SPECTIO_NEXTFLOW` for a checkout that keeps it elsewhere.
  With neither the functions raise `NextflowMissing`, which the route answers
  503 `nextflow-missing`.
- **Snakemake**: a profile `config.yaml` against the stack fact sheet
  (`spectio/data/smk-stack.json`, the spike's sheet): a top-level key the pinned CLI does not
  know is an error (snakemake exits 2 on it, spike §1.5), and a resource name under
  `set-resources`/`default-resources` that neither Snakemake nor the pinned SLURM plugin knows
  is a warning — snakemake submits such a job in silence (spike §1.5). `format` re-emits the
  YAML with 2-space indentation in a round trip (ruamel.yaml) that keeps the comments.
"""

import io
import json
import os
import re
import shutil
import subprocess
import tempfile
from collections.abc import Callable, Iterator
from functools import cache
from importlib.resources import files
from pathlib import Path
from typing import Any, Literal

import yaml
from pydantic import BaseModel, ConfigDict
from ruamel.yaml import YAML

from spectio.configlayers import Engine

NF_TIMEOUT_S = 20.0  # one nextflow lint or config run, before it gives up
# Snakemake's own resource names, beyond the SLURM plugin's (api §5.14; spike §1.3, §2.2).
CORE_RESOURCES = frozenset(
    {"mem_mb", "mem_mib", "disk_mb", "disk_mib", "runtime", "threads", "tmpdir"}
)
_UNRECOGNIZED = re.compile(r"^WARN: Unrecognized config option '(.+)'$", re.MULTILINE)
_WORD = "(?<![A-Za-z0-9_]){}(?![A-Za-z0-9_])"  # a name as a word, not inside another
Runner = Callable[[list[str]], subprocess.CompletedProcess[str]]


class Diagnostic(BaseModel):
    """One finding on the text (the contract's `ConfigPreview.layers[].diagnostics` shape):
    a 1-based `line` and `col`, the `end_col` it stops before, and what it says."""

    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)

    line: int
    col: int
    end_col: int
    severity: Literal["error", "warning"]
    message: str


class NextflowMissing(Exception):
    """No `nextflow` binary was found; the route answers 503 `nextflow-missing`."""


def _one(
    line: int, col: int, end_col: int, severity: Literal["error", "warning"], message: str
) -> Diagnostic:
    return Diagnostic(line=line, col=col, end_col=end_col, severity=severity, message=message)


def _end_of_line(text: str, line: int) -> int:
    """The column after the line's last character: nextflow gives no end, so its diagnostics
    cover to there (1:2 when the text has no such line)."""
    lines = text.splitlines() or [""]
    if not 1 <= line <= len(lines):
        return 2
    return max(len(lines[line - 1]) + 1, 2)


def _find(text: str, word: str) -> tuple[int, int]:
    """The 1-based line and column of `word`'s first occurrence as a whole word, 1:1 when the
    text does not name it."""
    hit = re.search(_WORD.format(re.escape(word)), text)
    if hit is None:
        return 1, 1
    at = hit.start()
    return text.count("\n", 0, at) + 1, at - text.rfind("\n", 0, at)


# --- The Snakemake fact sheet ----------------------------------------------------------------


@cache
def _stack() -> dict[str, Any]:
    """The Snakemake fact sheet of the pinned stack (spike engine-stack, `smk-stack.json`)."""
    sheet = files("spectio").joinpath("data", "smk-stack.json")
    return dict(json.loads(sheet.read_text(encoding="utf-8")))


def profile_keys() -> frozenset[str]:
    """The profile keys the pinned Snakemake's CLI knows (the sheet's `cli[].profile_key`)."""
    return frozenset(str(flag["profile_key"]) for flag in _stack()["cli"])


def slurm_resources() -> frozenset[str]:
    """The resource names the pinned SLURM plugin reads (the sheet's `slurm_resources`)."""
    return frozenset(map(str, _stack()["slurm_resources"]))


def slurm_plugin_version() -> str:
    """The pinned `snakemake-executor-plugin-slurm`, for the unknown-resource warning."""
    return str(_stack()["versions"]["snakemake-executor-plugin-slurm"])


# --- The Nextflow checks ---------------------------------------------------------------------


def nextflow_binary() -> str | None:
    """The `nextflow` to run: the one on the PATH, or `SPECTIO_NEXTFLOW` (how the tests reach
    a checkout's binary, `/Users/<user>/.pixi/bin/nextflow` and the like)."""
    return shutil.which("nextflow") or os.environ.get("SPECTIO_NEXTFLOW")


def run_nextflow(args: list[str]) -> subprocess.CompletedProcess[str]:
    """One nextflow call, an argument list with no shell, `TimeoutError` after `NF_TIMEOUT_S`."""
    try:
        return subprocess.run(  # noqa: S603 - an argument list, no shell
            args,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            errors="replace",
            timeout=NF_TIMEOUT_S,
            check=False,
        )
    except subprocess.TimeoutExpired:
        raise TimeoutError(f"nextflow {args[1]} did not answer in {NF_TIMEOUT_S:g} s") from None


def _json_report(stdout: str) -> dict[str, Any] | None:
    """The lint JSON at the end of `nextflow lint`'s stdout, after any `WARN:` line it printed;
    None when nextflow died before one."""
    lines = stdout.splitlines()
    start = next((i for i, line in enumerate(lines) if line.startswith("{")), None)
    if start is None:
        return None
    try:
        report = json.loads("\n".join(lines[start:]))
    except ValueError:
        return None
    return report if isinstance(report, dict) else None


def _crash(text: str, found: subprocess.CompletedProcess[str]) -> list[Diagnostic]:
    """One error for a nextflow that died without its JSON report: the first line it said."""
    said = (found.stderr or found.stdout or "").strip().splitlines()
    message = f"nextflow lint failed: {said[0] if said else 'no report'}"
    return [_one(1, 1, _end_of_line(text, 1), "error", message)]


def _report_diagnostics(text: str, report: dict[str, Any]) -> list[Diagnostic]:
    """The lint JSON's errors and warnings, 1-based `startLine`/`startColumn` as they come."""
    pairs: tuple[tuple[Literal["error", "warning"], str], ...] = (
        ("error", "errors"),
        ("warning", "warnings"),
    )
    found: list[Diagnostic] = []
    for severity, key in pairs:
        for entry in report.get(key) or []:
            line = max(int(entry.get("startLine") or 1), 1)
            col = max(int(entry.get("startColumn") or 1), 1)
            message = str(entry.get("message") or "")
            found.append(_one(line, col, _end_of_line(text, line), severity, message))
    return found


def _unknown_options(stdout: str, text: str) -> list[Diagnostic]:
    """Each `WARN: Unrecognized config option '<x>'` of `nextflow config`, at the line that
    names `<x>`'s last segment (spike §2.2: a selector warns as its scope's option)."""
    found: list[Diagnostic] = []
    for option in _UNRECOGNIZED.findall(stdout):
        name = option.rpartition(".")[2] or option
        line, col = _find(text, name)
        found.append(
            _one(
                line,
                col,
                col + len(name),
                "warning",
                f"Unrecognized config option '{option}'",
            )
        )
    return found


def _copy(text: str, tmp: str) -> str:
    """The text as one file of the fresh temporary directory, for nextflow to read (and, with
    `-format`, to rewrite)."""
    path = Path(tmp) / "nextflow.config"
    path.write_text(text, encoding="utf-8")
    return str(path)


def lint_nextflow(text: str, runner: Runner | None = None) -> list[Diagnostic]:
    """The diagnostics of one Nextflow config text: `nextflow lint`'s errors and warnings,
    then `nextflow -C <file> config`'s unrecognized options."""
    binary = nextflow_binary()
    if binary is None:
        raise NextflowMissing("nextflow not found on the PATH")
    run = runner or run_nextflow
    with tempfile.TemporaryDirectory(prefix="spectio-config-lint-") as tmp:
        path = _copy(text, tmp)
        found = run([binary, "lint", "-o", "json", path])
        report = _json_report(found.stdout)
        diagnostics = _crash(text, found) if report is None else _report_diagnostics(text, report)
        resolved = run([binary, "-C", path, "config"])
        diagnostics += _unknown_options(resolved.stdout, text)
    return diagnostics


def format_nextflow(text: str, runner: Runner | None = None) -> tuple[str, list[Diagnostic]]:
    """The text as `nextflow lint -format` wrote it, or the errors with the text unchanged."""
    binary = nextflow_binary()
    if binary is None:
        raise NextflowMissing("nextflow not found on the PATH")
    run = runner or run_nextflow
    with tempfile.TemporaryDirectory(prefix="spectio-config-lint-") as tmp:
        path = _copy(text, tmp)
        found = run([binary, "lint", "-format", "-o", "json", path])
        report = _json_report(found.stdout)
        if report is None:
            return text, _crash(text, found)
        diagnostics = _report_diagnostics(text, report)
        if any(d.severity == "error" for d in diagnostics):
            return text, diagnostics  # `-format` formats files that have no errors only
        return Path(path).read_text(encoding="utf-8"), diagnostics


# --- The Snakemake checks --------------------------------------------------------------------


def lint_snakemake(text: str) -> list[Diagnostic]:
    """The diagnostics of one Snakemake profile text: the YAML's own error first, then the
    fact sheet's checks."""
    try:
        data = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        return [_yaml_error(text, exc)]
    return _checks(text, data)


def format_snakemake(text: str) -> tuple[str, list[Diagnostic]]:
    """The YAML re-emitted with 2-space indentation, with the checks of `lint_snakemake` —
    the text unchanged where an error stops it. A round trip (ruamel.yaml) keeps the comments
    and the key order."""
    diagnostics = lint_snakemake(text)
    if any(d.severity == "error" for d in diagnostics):
        return text, diagnostics
    rt = YAML()  # round trip: comments, order and quoting kept
    rt.indent(mapping=2, sequence=4, offset=2)
    rt.width = 4096
    data = rt.load(text)
    if data is None or data == {}:
        return text, diagnostics
    out = io.StringIO()
    rt.dump(data, out)
    return out.getvalue(), diagnostics


def _yaml_error(text: str, exc: yaml.YAMLError) -> Diagnostic:
    """The parser's error, at the 1-based line and column it marks."""
    mark = getattr(exc, "problem_mark", None)
    line, col = (mark.line + 1, mark.column + 1) if mark is not None else (1, 1)
    return _one(line, col, _end_of_line(text, line), "error", str(exc).splitlines()[0])


def _checks(text: str, data: Any) -> list[Diagnostic]:
    """The profile against the fact sheet: one error per top-level key the pinned CLI does not
    know, one warning per resource name the pinned SLURM plugin does not know."""
    if data is None:
        return []  # an empty profile: nothing to check
    if not isinstance(data, dict):
        return [_one(1, 1, _end_of_line(text, 1), "error", "a profile is a mapping of keys")]
    found: list[Diagnostic] = []
    for key, value in data.items():
        if str(key) in profile_keys():
            if str(key) in ("set-resources", "default-resources"):
                found += _resources(text, value, str(key))
            continue
        line, col = _find(text, str(key))
        found.append(
            _one(
                line,
                col,
                col + len(str(key)),
                "error",
                f"unrecognized profile key '{key}' (snakemake exits 2 on it)",
            )
        )
    return found


def _resources(text: str, value: Any, section: str) -> list[Diagnostic]:
    """The resource names of one `set-resources`/`default-resources`: an unknown one warns,
    since snakemake builds the sbatch without it (spike §1.5)."""
    known = CORE_RESOURCES | slurm_resources()
    why = f"unknown to snakemake-executor-plugin-slurm {slurm_plugin_version()}"
    found: list[Diagnostic] = []
    for name in _resource_names(value, section == "set-resources"):
        if name in known:
            continue
        line, col = _find(text, name)
        found.append(_one(line, col, col + len(name), "warning", f"resource {name!r} is {why}"))
    return found


def _resource_names(value: Any, rule_scoped: bool) -> Iterator[str]:
    """The resource names one `set-resources`/`default-resources` value carries, whatever shape
    the profile wrote it in: `{rule: {mem_mb: 1}}`, `{rule: "mem_mb=1"}`, `{"rule:mem_mb": 1}`,
    `"mem_mb=1000"`, `["slurm_partition=htc"]`."""
    if isinstance(value, dict):
        for name, inner in value.items():
            word = str(name)
            if isinstance(inner, dict):
                yield from _resource_names(inner, False)  # `{rule: {mem_mb: 1}}`
            elif ":" in word or not rule_scoped:
                yield _name(word)  # `{"rule:mem_mb": 1}`, or a resource of the default ones
            elif isinstance(inner, (list, str)):  # `{rule: "mem_mb=1"}` or a list of words
                yield from _resource_names(inner, False)
    elif isinstance(value, list):
        for item in value:
            yield from _resource_names(item, rule_scoped)
    elif isinstance(value, str):
        for word in value.split():
            yield _name(word)


def _name(word: str) -> str:
    """The resource of one CLI word: `mem_mb=1000` and `rule:mem_mb=1000` name `mem_mb`."""
    return word.partition("=")[0].rpartition(":")[2].strip()


# --- The two engines -------------------------------------------------------------------------


def lint(engine: Engine, text: str, *, nextflow: Runner | None = None) -> list[Diagnostic]:
    """`config:lint` (the contract's "Format and lint"): the text's diagnostics, per engine."""
    if engine == "nextflow":
        return lint_nextflow(text, nextflow)
    return lint_snakemake(text)


def format(
    engine: Engine, text: str, *, nextflow: Runner | None = None
) -> tuple[str, list[Diagnostic]]:
    """`config:format`: the re-formatted text — or the given one where an error stopped it —
    with the diagnostics."""
    if engine == "nextflow":
        return format_nextflow(text, nextflow)
    return format_snakemake(text)

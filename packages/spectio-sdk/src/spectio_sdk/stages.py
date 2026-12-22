"""The `stages[]` and `gates` of `spectio.yml`, and which file applies to a run (P1 Task 27).

The shape of checking-scenarios §12.1 built so far: a file holds `workflow`, `stages[]` and
`gates` (T12, 2026-12-22: a title and checks on a table; no watch, no `important`), with
`delete_temp` beside them, and every other key is refused. A stage's `match` holds `fnmatchcase`
globs on the fully qualified process
name (Nextflow) or the rule name (Snakemake). Parsing YAML is the server's: this module takes the
loaded value, so the SDK needs no YAML library.
"""

import re
from typing import Annotated, Literal, NamedTuple, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

Engine = Literal["nextflow", "snakemake"]
Text = Annotated[str, Field(min_length=1, max_length=200)]
Glob = Annotated[str, Field(min_length=1, max_length=1024)]
# Never `detected:<n>`, the IDs of detected stages (api §7 `run_stages.stage_id`).
StageId = Annotated[str, Field(pattern=r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$")]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)


class WorkflowKey(_Strict):
    name: Text
    engine: Engine
    version: Annotated[str, Field(max_length=100)] | None = None  # a range: ">=3.27.0 <4"


class StageDecl(_Strict):
    id: StageId
    name: Text
    match: Annotated[list[Glob], Field(min_length=1, max_length=200)]
    description: Annotated[str, Field(max_length=2000)] | None = None
    gate: StageId | None = None  # a key of `gates`: the run stops after this stage


# `table:<glob under the results directory>#<key column>:<value column>`; no `..`, never absolute.
_TABLE = re.compile(r"table:(?P<glob>[^#]+)#(?P<key>[^:#]+):(?P<value>.+)")


class TableSource(NamedTuple):
    glob: str
    key: str  # the column that names the item, such as `Sample`
    value: str


def table_source(source: str) -> TableSource:
    """The parts of a check's `from`. Raises ValueError for any other source."""
    found = _TABLE.fullmatch(source)
    if found is None:
        raise ValueError("`from` must read table:<glob>#<key column>:<value column>")
    if found["glob"].startswith("/") or ".." in found["glob"].split("/"):
        raise ValueError("the glob of `from` stays under the results directory")
    return TableSource(found["glob"], found["key"], found["value"])


class CheckDecl(_Strict):
    """One check of a gate: every item's value within `min` and `max` (both included). A failed
    `block` holds the run; a failed `warn` is only shown (checking-scenarios §12.4)."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True, populate_by_name=True)

    id: StageId
    source: Annotated[str, Field(alias="from", max_length=1024)]
    min: Annotated[float, Field(allow_inf_nan=False)] | None = None
    max: Annotated[float, Field(allow_inf_nan=False)] | None = None
    severity: Literal["block", "warn"] = "block"

    @model_validator(mode="after")
    def _usable(self) -> Self:
        table_source(self.source)
        if self.min is None and self.max is None:
            raise ValueError("a check needs `min`, `max` or both")
        if self.min is not None and self.max is not None and self.min > self.max:
            raise ValueError("`min` is above `max`")
        return self


class GateDecl(_Strict):
    """A gate: with no check, it always waits for a person."""

    title: Text
    checks: Annotated[list[CheckDecl], Field(max_length=50)] = []

    @model_validator(mode="after")
    def _unique_checks(self) -> Self:
        ids = [c.id for c in self.checks]
        if len(set(ids)) != len(ids):
            raise ValueError("two checks have the same id")
        return self


class SpectioFile(_Strict):
    workflow: WorkflowKey | None = (
        None  # a lab overlay needs it; the workflow's own file may omit it
    )
    stages: Annotated[list[StageDecl], Field(min_length=1, max_length=50)]
    gates: Annotated[dict[StageId, GateDecl], Field(max_length=50)] = {}
    # Snakemake with gates: remove the `temp()` files that are left once the run has ended well
    delete_temp: bool = False

    @model_validator(mode="after")
    def _unique_ids(self) -> Self:
        ids = [s.id for s in self.stages]
        if len(set(ids)) != len(ids):
            raise ValueError("two stages have the same id")
        return self

    @model_validator(mode="after")
    def _gates_named_once(self) -> Self:
        named = [s.gate for s in self.stages if s.gate is not None]
        if len(set(named)) != len(named):
            raise ValueError("two stages name the same gate")
        if set(named) != set(self.gates):  # a gate nobody would ever meet is a typo
            raise ValueError("each gate is named by one stage's `gate`, and each `gate` exists")
        if self.delete_temp and not self.gates:
            raise ValueError("`delete_temp` is for a pipeline with gates")
        if self.delete_temp and self.workflow is not None and self.workflow.engine != "snakemake":
            raise ValueError("`delete_temp` is for Snakemake only")
        return self


_BOUND = re.compile(r"(>=|<=|==|!=|>|<|=)?\s*v?(\d+(?:\.\d+)*)")


def _version(text: str) -> tuple[int, ...]:
    """The leading numbers of a version, `3.27.0` → (3, 27, 0); `v2.5.1` and `3.27.0dev` too."""
    found = re.match(r"v?(\d+(?:\.\d+)*)", text.strip())
    if found is None:
        raise ValueError(f"not a version: {text[:40]!r}")
    return tuple(int(n) for n in found.group(1).split("."))


def _cmp(a: tuple[int, ...], b: tuple[int, ...]) -> int:
    width = max(len(a), len(b))
    a, b = a + (0,) * (width - len(a)), b + (0,) * (width - len(b))
    return (a > b) - (a < b)


def version_in_range(version: str, spec: str) -> bool:
    """Whether `version` meets every bound of `spec` (`">=3.27.0 <4"`, commas allowed); a bound
    with no operator means `==`. Raises ValueError on a spec or a version it cannot read."""
    bounds = [b for b in re.split(r"[\s,]+", spec.strip()) if b]
    have = _version(version)
    ok = {
        ">=": lambda c: c >= 0,
        "<=": lambda c: c <= 0,
        ">": lambda c: c > 0,
        "<": lambda c: c < 0,
        "!=": lambda c: c != 0,
    }
    for bound in bounds:
        found = _BOUND.fullmatch(bound)
        if found is None:
            raise ValueError(f"not a version bound: {bound[:40]!r}")
        op, want = found.group(1) or "==", _version(found.group(2))
        if not ok.get(op, lambda c: c == 0)(_cmp(have, want)):
            return False
    return True


def applies(found: SpectioFile, engine: str, name: str | None, version: str | None) -> bool:
    """Whether a lab overlay is for this run (checking-scenarios §12.7 note): the engine, and the
    name (Nextflow: `manifest.name`; Snakemake: the last part of `workflow.name` is the pipeline
    directory's name); the version range only on Nextflow, and only when the run's version is
    known. A range that cannot be read does not match."""
    key = found.workflow
    if key is None or key.engine != engine or name is None:
        return False
    if engine == "snakemake":
        return key.name.rsplit("/", 1)[-1] == name
    if key.name != name:
        return False
    if key.version is None or version is None:
        return True
    try:
        return version_in_range(version, key.version)
    except ValueError:
        return False

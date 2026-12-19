"""Config layers and admin rules (api §5.14): the engine settings, the run settings and the
rules, as three definitions files next to `spectio.toml`, read and written by `spectio.envfile`.

**Engine settings** (layer 1) are per compute and engine: the compute admins' text in the
engine's own language, or a path on the cluster, snapshotted at each launch. **Run settings**
(layer 2) are per catalog entry and compute: the pipeline owners' named variants, one of them
the default. **Rules** (layer 4) are per compute and engine: what each engine setting may be —
Free, Bounded or Locked — enforced at launch by a later lot.

Each file's entry is keyed by the two names it binds, joined with `.` (`mylab.nextflow`,
`rna.mylab`), a character no name may hold, so one `[<table>."<key>"]` per pair and the key
splits back unambiguously. A text is stored as a TOML multi-line string, at most 64 KiB each.
"""

import math
import re
import unicodedata
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

from spectio import envfile
from spectio.config import _toml_value
from spectio.environments import NAME, Label, Name
from spectio.locations import MAX_LOCATION, refuse_control

ENGINES = ("nextflow", "snakemake")
Engine = Literal["nextflow", "snakemake"]
ENGINE_SETTINGS_FILE = "engine-settings.toml"
RUN_SETTINGS_FILE = "run-settings.toml"
RULES_FILE = "rules.toml"
MAX_TEXT = 64 * 1024  # bytes of one engine text, UTF-8 (api §5.14)
MAX_VARIANTS = 5
MAX_RULES = 64  # rules per compute and engine
MAX_RULE_VALUE = 200  # a locked or bounded value
MAX_ALLOWED = 16  # the values one bounded rule allows
MAX_ALLOWED_CHARS = 64  # one allowed value
# The pairs: `<compute>.<engine>` and `<catalog entry>.<compute>`, each part a NAME, joined by
# a `.` (which a name never holds).
KEY = re.compile(r"[a-z][a-z0-9.-]{0,64}")
KEY_RULE = "a letter first, then a-z, 0-9, '.' and '-', at most 65 characters"
ENGINE_KEY = re.compile(r"[A-Za-z0-9_.:-]{1,100}")
# Controls, format characters, separators, unassigned and private-use code points: a text is
# shown as text and rendered as a TOML multi-line string, where none of these belongs.
_NOT_TEXT = frozenset({"Cc", "Cf", "Cn", "Co", "Cs", "Zl", "Zp"})
EMPTY: frozenset[str] = frozenset()  # no reserved name: the files may name any compute or entry


def pair(primary: str, secondary: str) -> str:
    """The file's entry key of one pair: the two names joined with `.`."""
    return f"{primary}.{secondary}"


def unpair(name: str) -> tuple[str, str]:
    """The pair back from its key: the second name is the key's last `.`-word."""
    head, _, tail = name.rpartition(".")
    return head, tail


def engine_key(compute: str, engine: str) -> str:
    return pair(compute, engine)


def run_key(entry: str, compute: str) -> str:
    return pair(entry, compute)


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


# --- The values the three stores share -------------------------------------------------------


def _text(value: str) -> str:
    if len(value.encode()) > MAX_TEXT or any(
        unicodedata.category(c) in _NOT_TEXT for c in value if c not in "\n\t"
    ):
        raise ValueError(
            f"a text is at most {MAX_TEXT // 1024} KiB, with no control or format character"
        )
    return value


Text = Annotated[str, AfterValidator(_text)]


def _cluster_path(value: str) -> str:
    refuse_control(value)
    if not value.startswith("/"):
        raise ValueError("a path on the cluster is absolute")
    if len(value) > MAX_LOCATION:
        raise ValueError(f"a path on the cluster is at most {MAX_LOCATION} characters")
    return value


ClusterPath = Annotated[str, AfterValidator(_cluster_path)]
Sha256 = Annotated[str, Field(pattern=r"[0-9a-f]{64}")]


def _utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        raise ValueError("a moment in time carries its offset")
    return value.astimezone(UTC)


SnapshotAt = Annotated[datetime, Field(strict=False), AfterValidator(_utc)]


# --- Layer 1: engine settings, per compute and engine ----------------------------------------


class EngineSettingsLayer(_Strict):
    """Layer 1 (api §5.14) of one compute and engine: a text in the engine's own language, or a
    path on the cluster, snapshotted at each launch. In a request body `name` is None: the
    route names the pair."""

    name: str | None = None
    mode: Literal["text", "path"] = "text"
    text: Text = ""
    path: ClusterPath | None = None
    snapshot_sha: Sha256 | None = None
    snapshot_at: SnapshotAt | None = None

    @model_validator(mode="after")
    def _one_place(self) -> "EngineSettingsLayer":
        if self.name is not None:
            compute, engine = unpair(self.name)
            if engine not in ENGINES or not NAME.fullmatch(compute):
                raise ValueError("name is not '<compute>.<engine>'")
        if self.mode == "path":
            if self.path is None:
                raise ValueError("mode path needs a path")
            if self.text:
                raise ValueError("mode path has no text: the file at the path is the text")
        elif self.path is not None or self.snapshot_sha is not None or self.snapshot_at is not None:
            raise ValueError("mode text has no path and no snapshot")
        return self


# --- Layer 2: run settings, per catalog entry and compute ------------------------------------


class Variant(_Strict):
    """One named text a launcher picks; exactly one variant of an entry is the default."""

    name: Name
    label: Label | None = None
    text: Text
    default: bool = False


class RunSettings(_Strict):
    name: str | None = None
    variants: Annotated[list[Variant], Field(min_length=1, max_length=MAX_VARIANTS)]

    @model_validator(mode="after")
    def _variants(self) -> "RunSettings":
        if self.name is not None:
            entry, compute = unpair(self.name)
            if not (NAME.fullmatch(entry) and NAME.fullmatch(compute)):
                raise ValueError("name is not '<catalog entry>.<compute>'")
        names = [v.name for v in self.variants]
        if len(set(names)) != len(names):
            raise ValueError("two variants have one name")
        if sum(v.default for v in self.variants) != 1:
            raise ValueError("exactly one variant is the default")
        return self


# --- Layer 4: admin rules, per compute and engine --------------------------------------------


def _rule_value(value: str) -> str:
    refuse_control(value)
    if not 1 <= len(value) <= MAX_RULE_VALUE:
        raise ValueError(f"a value is 1 to {MAX_RULE_VALUE} characters")
    return value


def _engine_key(value: str) -> str:
    """An engine's own setting name, such as `executor.queueSize` or `slurm_partition`."""
    if not ENGINE_KEY.fullmatch(value):
        raise ValueError("an engine key is letters, digits and _ . : -, at most 100")
    return value


def _allowed(value: str) -> str:
    refuse_control(value)
    if not 1 <= len(value) <= MAX_ALLOWED_CHARS:
        raise ValueError(f"an allowed value is 1 to {MAX_ALLOWED_CHARS} characters")
    return value


RuleValue = Annotated[str, AfterValidator(_rule_value)] | int | float
Allowed = Annotated[
    list[Annotated[str, AfterValidator(_allowed)]], Field(min_length=1, max_length=MAX_ALLOWED)
]
RuleMode = Literal["free", "bounded", "locked"]


class Rule(_Strict):
    """One rule of an admin: Free, Bounded (a maximum, an allowed list or both) or Locked."""

    key: Name
    label: Label | None = None
    engine_key: Annotated[str, AfterValidator(_engine_key)]
    mode: RuleMode
    value: RuleValue | None = None
    max: RuleValue | None = None
    allowed: Allowed | None = None

    @model_validator(mode="after")
    def _mode(self) -> "Rule":
        for field in ("value", "max"):
            number = getattr(self, field)
            if isinstance(number, float) and not math.isfinite(number):
                raise ValueError(f"{field} is a number, not an infinity")
        if self.mode == "locked":
            if self.value is None:
                raise ValueError("mode locked needs a value")
            if self.max is not None or self.allowed is not None:
                raise ValueError("mode locked has neither a max nor an allowed list")
        elif self.mode == "bounded":
            if self.value is not None:
                raise ValueError("mode bounded has no value")
            if self.max is None and self.allowed is None:
                raise ValueError("mode bounded needs a max or an allowed list")
        elif self.value is not None or self.max is not None or self.allowed is not None:
            raise ValueError("mode free has no value, max or allowed list")
        return self


class Rules(_Strict):
    name: str | None = None
    rules: Annotated[list[Rule], Field(max_length=MAX_RULES)] = []

    @model_validator(mode="after")
    def _rules(self) -> "Rules":
        if self.name is not None:
            compute, engine = unpair(self.name)
            if engine not in ENGINES or not NAME.fullmatch(compute):
                raise ValueError("name is not '<compute>.<engine>'")
        keys = [r.key for r in self.rules]
        if len(set(keys)) != len(keys):
            raise ValueError("two rules have one key")
        return self


# --- The files, one `[<table>.<key>]` per pair -----------------------------------------------


def _multi_line(text: str) -> str:
    """A TOML multi-line basic string: the newline after the delimiter is TOML's to trim, and
    every quote is escaped, so the closing delimiter can meet no other."""
    escaped = text.replace("\\", "\\\\").replace('"', '\\"')
    return '"""\n' + escaped + '"""'


def _value(key: str, value: Any) -> str:
    """One field's TOML: the engine texts as multi-line strings, the rest the plain way."""
    if key == "text":
        return _multi_line(str(value))
    if isinstance(value, datetime):
        return value.isoformat()
    return _toml_value(value)


def _render(default: str | None, entries: Iterable[Any], table: str) -> bytes:
    """`envfile.render`'s way, with the pairs' keys and the texts multi-line: scalar fields
    first, then one `[[<table>.<key>.<field>]]` table per entry of a list of records."""
    if default is not None:
        raise ValueError(f"{table} has no default")
    lines = ["# Written by Spectio: a write keeps no comment."]
    for entry in sorted(entries, key=lambda e: str(e.name)):
        values = entry.model_dump(exclude_none=True)
        head = f'{table}."{values.pop("name")}"'  # quoted: the key holds the pair's `.`
        records = [
            k
            for k, v in values.items()
            if isinstance(v, list) and isinstance(next(iter(v), None), dict)
        ]
        lines += ["", f"[{head}]"]
        lines += [f"{k} = {_value(k, v)}" for k, v in values.items() if k not in records]
        for key in records:
            for item in values[key]:
                lines += ["", f"[[{head}.{key}]]"]
                lines += [f"{k} = {_value(k, v)}" for k, v in item.items()]
    return ("\n".join(lines) + "\n").encode()


# The files' caps keep every write the models accept under `max_bytes`, so a write never fails
# on the file's size: the entries times the most one entry may hold (a text renders to twice
# its bytes when every character needs an escape).
ENGINE_SETTINGS = envfile.Kind(
    ENGINE_SETTINGS_FILE,
    "engine-settings",
    EngineSettingsLayer,
    64,
    EMPTY,
    False,
    max_bytes=64 * (2 * MAX_TEXT + 2048),
    key=KEY,
    key_rule=KEY_RULE,
    render=_render,
)
RUN_SETTINGS = envfile.Kind(
    RUN_SETTINGS_FILE,
    "run-settings",
    RunSettings,
    100,
    EMPTY,
    False,
    max_bytes=100 * (5 * 2 * MAX_TEXT + 4096),
    key=KEY,
    key_rule=KEY_RULE,
    render=_render,
)
RULES = envfile.Kind(
    RULES_FILE,
    "rules",
    Rules,
    64,
    EMPTY,
    False,
    max_bytes=64 * 64 * 4096,
    key=KEY,
    key_rule=KEY_RULE,
    render=_render,
)


def empty_engine_settings(compute: str, engine: str) -> EngineSettingsLayer:
    """What `GET` answers while nothing is stored: a text layer that says nothing."""
    return EngineSettingsLayer(name=engine_key(compute, engine))


def empty_run_settings(entry: str, compute: str) -> RunSettings:
    """One variant, named `default`, that says nothing."""
    return RunSettings(
        name=run_key(entry, compute), variants=[Variant(name="default", text="", default=True)]
    )


def empty_rules(compute: str, engine: str) -> Rules:
    """No rule: every setting is free."""
    return Rules(name=engine_key(compute, engine))

"""The pipeline catalog as typed data and its file (FU-P3-87a; api §5.6; dev-env §15.3 req. 18).

An entry is a named pipeline location with optional launch defaults, one `[pipelines.<name>]`
table in `catalog.toml` next to `environments.toml`, read and written by `spectio.envfile` (the
same reads, states, identity check, lock and rename). The model is strict, as those of §5.4: a
location or revision refused by `spectio.locations` raises ValueError inside pydantic, so a bad
value written by hand makes the file `invalid`, never a 500, and its detail never quotes it.
Saving checks how the fields are written, not what they name: nothing here reads the directory
or contacts a remote.
"""

import re
from pathlib import Path
from typing import Annotated, Any, Literal

import yaml
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    ValidationInfo,
    field_validator,
    model_validator,
)

from spectio import envfile, locations
from spectio.environments import Label, Name, ProfileName

FILE = "catalog.toml"
MAX_ENTRIES = 100
MAX_PROFILES = 20

Location = Annotated[str, AfterValidator(locations.check_location)]
ParamsFile = Annotated[str, AfterValidator(locations.check_params_file)]

# --- The inputs descriptor (next-wave inputs K, 2026-12-08) ----------------------------------
# What no pipeline schema says about its main input, kept with the catalog entry, not in the
# pipeline's repository: the main key and its kind, a folder's naming convention, the key that
# switches its mode, the keys the form shows first and where a reference's choices come from.
# Stored as YAML text (`inputs`), at most 16 KB, edited raw in the catalog form.

MAX_DESCRIPTOR = 16 * 1024
KEY = re.compile(r"[A-Za-z_][A-Za-z0-9_.-]{0,63}")
PART = re.compile(r"[A-Za-z0-9_.{}*-]{1,64}")
Key = Annotated[str, Field(pattern=f"^{KEY.pattern}$")]
Words = Annotated[str, Field(min_length=1, max_length=120)]
Suffix = Annotated[str, Field(pattern=r"^[A-Za-z0-9_.-]{1,32}$")]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class ModeChoice(_Strict):
    """One value of the mode key, the sub-folder it reads and the files it expects."""

    value: bool | int | str
    label: Words
    folder: Annotated[str, Field(pattern=r"^[A-Za-z0-9_.-]{1,64}$")] | None = None
    suffix: Suffix | None = None  # a data file's name ends with it: `.sort.mdup.bam`
    index: Suffix | None = None  # each data file has a companion `<file><index>`: `.bai`
    pairs: bool = False  # mates `<cell>.1.<…>` and `<cell>.2.<…>`


class Mode(_Strict):
    key: Key
    choices: Annotated[list[ModeChoice], Field(min_length=2, max_length=6)]


class NameCheck(_Strict):
    """A file name the pipeline refuses: a regular expression and the warning to show."""

    pattern: Annotated[str, Field(min_length=1, max_length=200)]
    message: Words

    @field_validator("pattern")
    @classmethod
    def _compiles(cls, pattern: str) -> str:
        try:
            re.compile(pattern)
        except re.error:
            raise ValueError("not a regular expression") from None
        return pattern


class Reference(_Strict):
    """A reference chosen by name: `key`, its choices the keys of the config map `choices_from`."""

    key: Key
    choices_from: Key
    title: Words | None = None  # the References card's title (2026-12-08); none: "Reference data"


class Descriptor(_Strict):
    main: Key
    kind: Literal["folder", "sheet", "glob", "ids", "file"]
    label: Words | None = None
    # `/`-separated parts from the main folder: `{sample}`, `{mode}` (the chosen mode's folder),
    # literal names, and last the file part with `{cell}`: `{sample}/{mode}/{cell}.*`
    convention: Annotated[str, Field(max_length=200)] | None = None
    mode: Mode | None = None
    samples_key: Key | None = None  # the ticked samples go there; all ticked sends nothing
    first: Annotated[list[Key], Field(max_length=20)] = []
    reference: Reference | None = None
    output: Literal["outdir", "workdir", "data_folder"] | None = None
    checks: Annotated[list[NameCheck], Field(max_length=5)] = []

    @field_validator("convention")
    @classmethod
    def _convention(cls, convention: str | None) -> str | None:
        if convention is None:
            return None
        parts = convention.split("/")
        named = all(PART.fullmatch(p) and p not in (".", "..") for p in parts)
        if not named or "{cell}" not in parts[-1]:
            raise ValueError("parts like {sample}/{mode}/{cell}.*, the last with {cell}")
        return convention


def parse_descriptor(text: str) -> Descriptor:
    """The descriptor of a catalog entry's `inputs` text; ValueError in words when refused."""
    if len(text.encode()) > MAX_DESCRIPTOR:
        raise ValueError(f"inputs: at most {MAX_DESCRIPTOR // 1024} KB")
    try:
        value: Any = yaml.safe_load(text)
    except (yaml.YAMLError, RecursionError):
        raise ValueError("inputs: not YAML") from None
    if not isinstance(value, dict):
        raise ValueError("inputs: a YAML mapping, with main and kind")
    try:
        return Descriptor.model_validate(value)
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(p) for p in first["loc"])
        raise ValueError(f"inputs.{where}: {first['msg']}") from None


def _descriptor_text(text: str) -> str:
    parse_descriptor(text)
    return text


class Entry(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)

    name: Name
    label: Label | None = None
    engine: Literal["nextflow", "snakemake"]
    location: Location
    # required for Git, `null` for a path; checked as a field, so a refusal names `revision`
    revision: str | None = Field(None, validate_default=True)
    profile: ProfileName | None = None
    params_file: ParamsFile | None = None
    # the execution profiles this pipeline offers and the one Launch selects (#408); saving
    # checks that each exists (`spectio_server.api.catalog`)
    profiles: Annotated[list[Name], Field(min_length=1, max_length=MAX_PROFILES)] | None = None
    default_profile: Name | None = None
    # the inputs descriptor as YAML (inputs K); checked when saved, read by inspect
    inputs: Annotated[str, AfterValidator(_descriptor_text)] | None = None

    @model_validator(mode="after")
    def _profiles(self) -> "Entry":
        if self.profiles is not None and len(set(self.profiles)) != len(self.profiles):
            raise ValueError("profiles names a profile twice")
        if self.profiles is not None and self.default_profile not in {*self.profiles, None}:
            raise ValueError("default_profile is not one of profiles")
        return self

    @field_validator("revision")
    @classmethod
    def _revision(cls, revision: str | None, info: ValidationInfo) -> str | None:
        location = info.data.get("location")  # absent when the location was refused
        if location is None:
            return revision
        if not location.startswith("/"):
            return locations.check_revision(revision)
        if revision is not None:
            raise ValueError("a path takes no revision")
        return revision


KIND = envfile.Kind(FILE, "pipelines", Entry, MAX_ENTRIES, frozenset({"new"}), False)


def catalog_path() -> Path:
    """The one path of the file, beside `envfile.environments_path()`."""
    return KIND.path()

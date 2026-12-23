"""References to records of other tools, `<source>:<type>/<id>` (api §7 `external_refs`), such as
`labid:dataset/456`. A label the caller gives, not a proof that the record exists or is theirs.

The instance says in `spectio.toml` how a source is named and where its records open:

    [sources.labid]
    name = "LabID"
    types = {dataset = {one = "dataset", many = "datasets", url = "https://labid.example/d/{id}"}}
"""

from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field

MAX_REFS = 1000  # per run: one per input dataset, and a few for the run itself
_SOURCE = r"[a-z][a-z0-9-]{0,31}"
_TYPE = r"[a-z][a-z0-9_-]{0,31}"
_ID = r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}"
_TEXT = r"^[^\x00-\x1f\x7f]+$"
PATTERN = rf"^{_SOURCE}:{_TYPE}/{_ID}$"
FILTER = rf"^{_SOURCE}(:{_TYPE}(/{_ID})?)?$"  # a whole reference, a source and type, a source

# What the record is to the run: what it read, its own record elsewhere, what became of it
Role = Literal["input", "record", "result"]


class ExternalRef(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    ref: Annotated[str, Field(pattern=PATTERN)]
    role: Role | None = None  # None: the caller did not say
    # What people call the record: one line of text, never markup
    name: Annotated[str, Field(min_length=1, max_length=200, pattern=_TEXT)] | None = None


def _once(refs: list[ExternalRef]) -> list[ExternalRef]:
    return list({r.ref: r for r in reversed(refs)}.values())[::-1]  # each once, the first given


# A plain string is a reference with no role and no name
ExternalRefs = Annotated[
    list[
        Annotated[
            ExternalRef,
            BeforeValidator(
                lambda v: {"ref": v} if isinstance(v, str) else v,
                json_schema_input_type=str | ExternalRef,
            ),
        ]
    ],
    Field(max_length=MAX_REFS),
    AfterValidator(_once),
]


def _address(value: str) -> str:
    """An http(s) address with `{id}` after the host. A reference's ID holds no `/`, `?`, `#`, `%`
    or `:`, so it cannot change which site or page the address names."""
    try:
        parts = urlsplit(value)
        host, _ = parts.hostname, parts.port
    except ValueError as exc:
        raise ValueError("not an address") from exc
    if parts.scheme not in ("http", "https") or not host:
        raise ValueError("must be an http or https address")
    if parts.username is not None or parts.password is not None:
        raise ValueError("must hold no user name or password")
    if "{id}" in parts.netloc or "{id}" not in value:
        raise ValueError("must hold {id}, after the host")
    if any(c.isspace() or not c.isprintable() for c in value):
        raise ValueError("must hold no space")
    return value


Words = Annotated[str, Field(min_length=1, max_length=40, pattern=_TEXT)]


class SourceType(BaseModel):
    """A kind of record of a source: its words, and where one opens (`url`; None: no link)."""

    model_config = ConfigDict(extra="forbid")

    one: Words | None = None
    many: Words | None = None
    url: Annotated[str, Field(max_length=2000), AfterValidator(_address)] | None = None


class Source(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Words | None = None
    types: dict[Annotated[str, Field(pattern=rf"^{_TYPE}$")], SourceType] = {}


Sources = dict[Annotated[str, Field(pattern=rf"^{_SOURCE}$")], Source]


def kind_of(ref: str) -> str:
    return ref.partition("/")[0]


def ref_url(sources: Sources, ref: str) -> str | None:
    """Where the record opens, from the instance's configuration only."""
    kind, _, id_ = ref.partition("/")
    source, _, type_ = kind.partition(":")
    found = sources[source].types.get(type_) if source in sources else None
    return found.url.replace("{id}", id_) if found is not None and found.url else None


def kind_words(sources: Sources, kind: str, count: int) -> dict[str, Any]:
    """The names a page shows for `count` records of a kind; the bare words when not configured."""
    source, _, type_ = kind.partition(":")
    known = sources.get(source) or Source()
    words = known.types.get(type_) or SourceType()
    return {
        "source": source,
        "source_name": known.name or source,
        "type": type_,
        "type_name": (words.one if count == 1 else words.many) or type_,
    }

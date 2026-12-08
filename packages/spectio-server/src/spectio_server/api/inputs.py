"""What a pipeline takes as its inputs, for the Parameters step's cards (next-wave inputs K,
2026-12-08; board Proposal-LaunchInputs-K; rules: launch-inputs-survey-2026-12-08 §3.4).

Inspect's `inputs`: the main input ("What do you analyse?"), its alternatives, the references, the
output and the keys shown first. Read from the pipeline's schema or config, then from the catalog
entry's descriptor (`spectio.catalog.Descriptor`), which wins where it speaks. Nothing here reads
a file: the schema, the effective defaults and the sheets are inspect's.

Nextflow (nf-schema): a parameter with `format: file-path` and a `schema` key is a samplesheet, a
list of IDs when its sheet's `items.type` is `string`; `file-path-pattern` is a glob,
`directory-path` a folder, `path` a file or folder. The main inputs are the branches of a `oneOf`
of `required` lists (at the top or in a group), else `input`. `outdir` is the output.

Nothing here is specific to one field of science (Thomas, 2026-12-08): reference-like inputs are
the file parameters of a group the pipeline itself names so (a key or title holding one of
REFERENCE_WORDS: nf-core's "Reference genome options", a "Databases" or "Models" group), and the
card takes that group's title. A preset is offered only when the pipeline declares its names: a
parameter `<p>` whose plural `<p>s` is a map in the resolved config (`nextflow config`,
`defaults.py`; igenomes' `genome` and `params.genomes`), or a descriptor's `reference`.

Snakemake: the `samples` and `units` tables, a `pepfile` key; the results go into the working
directory. Without a schema, a default holding `*`, `?` or `{a,b}` is a glob.
"""

from collections.abc import Iterator
from typing import Any

from spectio.catalog import Descriptor

KINDS = {
    "file-path-pattern": "glob",
    "directory-path": "folder",
    "file-path": "file",
    "path": "path",
}
OUTDIRS = ("outdir", "out_dir")
# a schema group whose key or title holds one of these holds reference-like inputs
REFERENCE_WORDS = ("reference", "database", "model", "annotation", "index", "resource")
MAX_REFERENCES = 12
MAX_CHOICES = 200


def _reference_group(name: str, body: dict[str, Any]) -> bool:
    title = body.get("title")
    words = f"{name} {title if isinstance(title, str) else ''}".lower()
    return any(w in words for w in REFERENCE_WORDS)


def _groups(schema: dict[str, Any]) -> Iterator[tuple[str, dict[str, Any]]]:
    """The schema itself (name ``), then each `$defs` or `definitions` group, by its key."""
    yield "", schema
    for key in ("definitions", "$defs"):
        defs = schema.get(key)
        for name, group in (defs or {}).items() if isinstance(defs, dict) else []:
            if isinstance(group, dict):
                yield str(name), group


def _properties(schema: dict[str, Any]) -> dict[str, tuple[str, dict[str, Any]]]:
    found: dict[str, tuple[str, dict[str, Any]]] = {}
    for group, body in _groups(schema):
        props = body.get("properties")
        for name, prop in props.items() if isinstance(props, dict) else []:
            if isinstance(prop, dict):
                found.setdefault(str(name), (group, prop))
    return found


def alternatives(schema: dict[str, Any]) -> list[list[str]]:
    """The branches of the first `oneOf` whose every branch is `{"required": [names]}`."""
    for _, body in _groups(schema):
        branches = body.get("oneOf")
        if not isinstance(branches, list) or len(branches) < 2:
            continue
        names = [b.get("required") if isinstance(b, dict) else None for b in branches]
        if all(isinstance(n, list) and n and all(isinstance(x, str) for x in n) for n in names):
            return [[str(x) for x in n] for n in names if isinstance(n, list)]
    return []


def _glob(value: Any) -> bool:
    return isinstance(value, str) and any(c in value for c in "*?{")


def kind_of(prop: dict[str, Any], sheet: dict[str, Any] | None, default: Any = None) -> str:
    """`sheet`, `ids`, `glob`, `folder`, `file`, `path` or `text`."""
    fmt = prop.get("format")
    if fmt == "file-path" and isinstance(prop.get("schema"), str):
        items = (sheet or {}).get("items")
        return "ids" if isinstance(items, dict) and items.get("type") == "string" else "sheet"
    if isinstance(fmt, str) and fmt in KINDS:
        return KINDS[fmt]
    return "glob" if _glob(prop.get("default", default)) else "text"


def _required(schema: dict[str, Any]) -> set[str]:
    found: set[str] = set()
    for _, body in _groups(schema):
        names = body.get("required")
        found |= {str(n) for n in names} if isinstance(names, list) else set()
    return found


def _item(
    key: str, prop: dict[str, Any], kind: str, required: bool, label: str | None = None
) -> dict[str, Any]:
    pattern = prop.get("pattern")
    return {
        "key": key,
        "kind": kind,
        "required": required,
        "exists": prop.get("exists") is True,
        "pattern": pattern if isinstance(pattern, str) else None,
        "label": label,
    }


def _choices(defaults: dict[str, Any], name: str) -> list[str] | None:
    """The keys of the map parameter `name` in the effective defaults, or None."""
    value = (defaults.get(name) or {}).get("value")
    if not isinstance(value, dict) or not value:
        return None
    return [str(k) for k in value][:MAX_CHOICES]


def detect(
    schema: dict[str, Any] | None,
    engine: str | None,
    defaults: dict[str, Any],
    sheets: dict[str, Any],
    descriptor: Descriptor | None = None,
) -> dict[str, Any]:
    """Inspect's `inputs` (see the module's words)."""
    schema = schema or {}
    props = _properties(schema)
    required = _required(schema)
    branches = alternatives(schema)
    main: list[dict[str, Any]] = []

    def add(key: str, kind: str | None = None, label: str | None = None) -> None:
        if key in {m["key"] for m in main}:
            return
        _, prop = props.get(key, ("", {}))
        default = (defaults.get(key) or {}).get("value")
        found = kind or kind_of(prop, sheets.get(key), default)
        main.append(_item(key, prop, found, key in required, label))

    if descriptor is not None:
        add(descriptor.main, descriptor.kind, descriptor.label)
    elif engine == "snakemake":
        for key in ("samples", "units"):
            if key in sheets:
                add(key, "table")
        if not main and ("pepfile" in props or "pepfile" in defaults):
            add("pepfile", "pep")
    elif branches:
        for branch in branches:
            for key in branch:
                add(key)
    elif "input" in props or "input" in defaults:
        add("input")
    else:
        sheet = next(
            (k for k, (_, p) in props.items() if kind_of(p, sheets.get(k)) == "sheet"), None
        )
        globbed = next((k for k, d in defaults.items() if _glob((d or {}).get("value"))), None)
        if sheet or globbed:
            add(str(sheet or globbed))

    # a preset, only where the pipeline declares its names (the module's words)
    genome: dict[str, Any] | None = None
    title: str | None = None
    if descriptor is not None and descriptor.reference is not None:
        ref = descriptor.reference
        genome = {"key": ref.key, "choices": _choices(defaults, ref.choices_from)}
        title = ref.title
    else:
        declared = ((k, _choices(defaults, f"{k}s")) for k in props)
        key, choices = next(((k, c) for k, c in declared if c), (None, None))
        genome = None if key is None else {"key": key, "choices": choices}

    shown = {m["key"] for m in main} | ({genome["key"]} if genome else set())
    groups = dict(_groups(schema))
    references = [
        k
        for k, (group, p) in props.items()
        if group
        and _reference_group(group, groups[group])
        and p.get("format") in KINDS
        and k not in shown
    ][:MAX_REFERENCES]
    if title is None:
        keys = [*references, *([genome["key"]] if genome else [])]
        name = next((props[k][0] for k in keys if k in props and props[k][0]), None)
        found = None if name is None else groups[name].get("title")
        title = found if isinstance(found, str) and found.strip() else None
    outdir = next((k for k in OUTDIRS if k in props), None)
    output: str | None
    if descriptor is not None and descriptor.output is not None:
        output = descriptor.output
    else:
        output = "outdir" if outdir else "workdir" if engine == "snakemake" else None
    mode = None
    if descriptor is not None and descriptor.mode is not None:
        mode = descriptor.mode.model_dump()
    return {
        "main": main,
        # each branch's keys; empty: no alternative (ampliseq: [["input"], ["input_fasta"]])
        "alternatives": branches if descriptor is None else [],
        "genome": genome,  # a preset the pipeline declares (the module's words)
        "references": references,
        "references_title": title,  # the group's or the descriptor's; None: "Reference data"
        "outdir": outdir if output == "outdir" else None,
        "output": output,
        "first": list(descriptor.first) if descriptor is not None else [],
        "convention": descriptor.convention if descriptor is not None else None,
        "mode": mode,
        "samples_key": descriptor.samples_key if descriptor is not None else None,
        "checks": [c.model_dump() for c in descriptor.checks] if descriptor is not None else [],
        "source": "descriptor" if descriptor is not None else "schema" if props else "config",
    }

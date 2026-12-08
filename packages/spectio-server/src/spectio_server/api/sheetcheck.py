"""A sheet's rows checked against its schema, for `POST /paths:sheet` (next-wave inputs K).

The schema is the one inspect gave for the parameter (`samplesheets`): nf-core's array of objects
(`items`), or a Snakemake table's object schema (one row). CSV and TSV cells are strings: a column
typed `integer`, `number` or `boolean` is cast first, as nf-schema does, so "3" passes as 3. Each
row is validated against the row schema with jsonschema, its draft from `$schema`, no `$ref`
retrieved (an empty registry, as `runs_write._check_params`); nf-schema's own keywords (`exists`,
`meta`, `format: file-path`) are unknown to it and pass. A schema it cannot use is a sheet-level
error, never a 500. A column with `format` `file-path`, `path` or `directory-path` is a path
column: the runner checks its cells; `exists: true` makes a missing one block Launch, any other
missing one only warns. A schema error blocks Launch when it is on a column the row schema
requires, or is an `enum` or `required` error; any other only warns (2026-12-08).
"""

import json
from typing import Any

from jsonschema import validators
from jsonschema.exceptions import SchemaError
from referencing import Registry
from referencing.exceptions import Unresolvable

from spectio import sheets
from spectio_server.api.problems import Invalid
from spectio_server.api.workflows import MAX_SCHEMA_DEPTH, depth

MAX_SCHEMA_BYTES = 64 * 1024
MAX_ERRORS = 200
MAX_SHOWN = 1000
PATH_FORMATS = ("file-path", "path", "directory-path")


def schema_of(schema: dict[str, Any] | None) -> dict[str, Any] | None:
    """The schema as sent, checked for size and depth (422 `schema`)."""
    if schema is None:
        return None
    if depth(schema) > MAX_SCHEMA_DEPTH or len(json.dumps(schema)) > MAX_SCHEMA_BYTES:
        raise Invalid("schema", f"at most {MAX_SCHEMA_BYTES // 1024} KB, {MAX_SCHEMA_DEPTH} levels")
    return schema


def row_schema(schema: dict[str, Any] | None) -> dict[str, Any] | None:
    """The schema of one row: `items` of an array schema, else the schema itself."""
    if schema is None:
        return None
    items = schema.get("items")
    return items if isinstance(items, dict) else schema


def _columns(schema: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    props = (row_schema(schema) or {}).get("properties")
    return (
        {str(k): v for k, v in props.items() if isinstance(v, dict)}
        if isinstance(props, dict)
        else {}
    )


def path_columns(schema: dict[str, Any] | None) -> list[str]:
    return [k for k, v in _columns(schema).items() if v.get("format") in PATH_FORMATS]


def _types(prop: dict[str, Any]) -> list[str]:
    kind = prop.get("type")
    return (
        [kind]
        if isinstance(kind, str)
        else [str(k) for k in kind]
        if isinstance(kind, list)
        else []
    )


def _cast(value: Any, prop: dict[str, Any]) -> Any:
    if not isinstance(value, str):
        return value
    kinds = _types(prop)
    if "string" in kinds:
        return value
    if "boolean" in kinds and value.lower() in ("true", "false"):
        return value.lower() == "true"
    if "integer" in kinds:
        try:
            return int(value)
        except ValueError:
            pass
    if "number" in kinds:
        try:
            return float(value)
        except ValueError:
            pass
    return value


def check(path: str, text: str, schema: dict[str, Any] | None) -> dict[str, Any]:
    """The rows of `text`, its columns, and every error the schema finds, row by row."""
    try:
        rows = sheets.parse(path, text)
    except sheets.NotASheet as exc:
        raise Invalid("path", f"the sheet cannot be read: {exc}") from None
    columns_of = _columns(schema)
    seen: list[str] = list(columns_of)
    for row in rows:
        if isinstance(row, dict):
            seen += [str(k) for k in row if str(k) not in seen]
    typed = [
        {k: _cast(v, columns_of.get(str(k), {})) for k, v in r.items()}
        if isinstance(r, dict)
        else r
        for r in rows
    ]
    errors: list[dict[str, Any]] = []
    one = row_schema(schema)
    if one is not None:
        try:
            cls = validators.validator_for(schema or one, default=validators.Draft7Validator)
            cls.check_schema(one)
            validator = cls(one, registry=Registry())
            need = one.get("required")
            required = {str(n) for n in need} if isinstance(need, list) else set()
            for i, row in enumerate(typed, start=1):
                for error in validator.iter_errors(row):
                    if len(errors) >= MAX_ERRORS:
                        break
                    where = [str(p) for p in error.absolute_path]
                    column = where[0] if where else _missing(error)
                    blocking = error.validator in ("required", "enum") or column in required
                    errors.append(
                        {
                            "row": i,
                            "column": column,
                            "message": error.message[:300],
                            "blocking": blocking,
                        }
                    )
        except (SchemaError, Unresolvable, RecursionError, TypeError) as exc:
            reason = exc.message if isinstance(exc, SchemaError) else type(exc).__name__
            errors = [
                {
                    "row": None,
                    "column": None,
                    "message": f"the sheet's schema cannot be used: {reason}"[:300],
                }
            ]
    return {
        "path": path,
        "format": sheets.kind_of(path, text),
        "columns": seen if any(isinstance(r, dict) for r in rows) else [],
        "rows": rows[:MAX_SHOWN],
        "row_count": len(rows),
        "errors": errors,
    }


def _missing(error: Any) -> str | None:
    """The column a `required` error names: jsonschema puts it in the message only."""
    if error.validator == "required":
        message = str(error.message)
        if message.startswith("'") and "'" in message[1:]:
            return message[1 : message.index("'", 1)]
    return None


def files(found: list[Any], schema: dict[str, Any] | None) -> list[dict[str, Any]]:
    """The runner's path cells, each marked blocking when its column says `exists`."""
    columns = _columns(schema)
    out: list[dict[str, Any]] = []
    for item in found[:2000]:
        if not isinstance(item, dict) or item.get("state") not in ("missing", "outside"):
            continue
        column = str(item.get("column"))
        out.append(
            {
                "row": int(item.get("row") or 0),
                "column": column,
                "value": str(item.get("value"))[:4096],
                "state": item["state"],
                "blocking": bool(columns.get(column, {}).get("exists")),
            }
        )
    return out

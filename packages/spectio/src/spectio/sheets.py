"""A samplesheet's text as rows, the way nf-schema reads one (next-wave inputs K, 2026-12-08).

The type comes from the file's extension: `csv`, `tsv`, `yaml`/`yml`, `json`; any other name is
read as CSV or TSV by comparing the comma and tab counts of its first line, as nf-schema's
`FilesHelper.getFileType` does (survey launch-inputs-survey-2026-12-08 §3.1). CSV and TSV give
one mapping per row, header names as keys, every value a string, an empty cell left out (nf-schema
treats it as missing). YAML and JSON must hold a list: of mappings (a table) or of strings (a list
of IDs, fetchngs). Shared by the runner (which checks the file cells it was asked about) and the
server (which validates the rows against the sheet's schema).
"""

import csv
import io
import json
from pathlib import PurePosixPath
from typing import Any

import yaml

# the extensions read as a sheet; anything else is refused before the file is opened
EXTENSIONS = frozenset({".csv", ".tsv", ".yaml", ".yml", ".json"})
MAX_ROWS = 5000


class NotASheet(ValueError):
    """The text is not a table this module reads: the reason, in words, never the text."""


def kind_of(name: str, text: str) -> str:
    """`csv`, `tsv`, `yaml` or `json`, by extension, else by the first line's separators."""
    suffix = PurePosixPath(name).suffix.lower()
    if suffix in (".yaml", ".yml"):
        return "yaml"
    if suffix in (".csv", ".tsv", ".json"):
        return suffix[1:]
    first = text.split("\n", 1)[0]
    return "tsv" if first.count("\t") > first.count(",") else "csv"


def _delimited(text: str, sep: str) -> list[dict[str, Any]]:
    reader = csv.reader(io.StringIO(text), delimiter=sep)
    try:
        header = next(reader)
    except StopIteration:
        return []
    header = [h.strip() for h in header]
    if not any(header):
        raise NotASheet("the first line names no column")
    rows: list[dict[str, Any]] = []
    for cells in reader:
        if not any(c.strip() for c in cells):
            continue  # a blank line
        if len(rows) >= MAX_ROWS:
            raise NotASheet(f"more than {MAX_ROWS} rows")
        row = {h: c.strip() for h, c in zip(header, cells, strict=False) if h and c.strip()}
        rows.append(row)
    return rows


def parse(name: str, text: str) -> list[Any]:
    """The rows of a sheet: mappings for a table, strings for a list of IDs."""
    kind = kind_of(name, text)
    try:
        if kind in ("csv", "tsv"):
            return list(_delimited(text, "," if kind == "csv" else "\t"))
        value = json.loads(text) if kind == "json" else yaml.safe_load(text)
    except (csv.Error, ValueError, yaml.YAMLError, RecursionError):
        raise NotASheet(f"not {kind.upper()} this server reads") from None
    if not isinstance(value, list):
        raise NotASheet(f"the {kind.upper()} file holds no list of rows")
    if len(value) > MAX_ROWS:
        raise NotASheet(f"more than {MAX_ROWS} rows")
    if not all(isinstance(v, dict | str) for v in value):
        raise NotASheet("each row is a mapping or a string")
    return value


def is_remote(value: str) -> bool:
    """A URL (`s3://`, `https://`…): its existence is the run's preflight, not checked here."""
    head = value.split("/", 1)[0]
    return head.endswith(":") and len(head) > 2


def cell_path(value: str, folder: str) -> str:
    """A path cell as an absolute path: a relative one against the sheet's folder (how nf-schema
    resolves it is to be validated, survey §6 question 4)."""
    return value if value.startswith("/") else str(PurePosixPath(folder) / value)


def file_cells(rows: list[Any], columns: list[str], cap: int = 2000) -> list[tuple[int, str, str]]:
    """`(row number from 1, column, value)` of each non-empty local path cell in `columns`."""
    found: list[tuple[int, str, str]] = []
    for i, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            continue
        for column in columns:
            value = row.get(column)
            if isinstance(value, str) and value and not is_remote(value):
                found.append((i, column, value))
                if len(found) >= cap:
                    return found
    return found

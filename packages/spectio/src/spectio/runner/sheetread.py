"""Read one samplesheet of the runner's machine for the launch form's check (next-wave inputs K,
2026-12-08): the server's own runner in local mode, the user's runner over the channel (op `sheet`).

The one place a launch-form read opens a file. The rules, each tested (`tests/test_sheetread.py`):

- only a sheet: the name, as given and once resolved, ends in `.csv`, `.tsv`, `.yaml`, `.yml` or
  `.json` (`spectio.sheets.EXTENSIONS`); anything else is `not-a-sheet` before any open;
- the path checks of `browse` (absolute, links and `..` resolved, inside a root), then the walk
  from the root's descriptor `O_NOFOLLOW`, the file itself opened `O_NOFOLLOW | O_NONBLOCK` and
  `fstat`ed: a regular file of at most `SHEET_MAX` bytes, else `too-large` (a FIFO or device is
  `not-allowed`); UTF-8 text, else `not-a-sheet`;
- the path cells it is asked about (`columns`) are checked for existence only, each resolved and
  checked against the roots first: a cell outside them is `outside`, never `stat`ed. At most
  2,000 cells.
"""

import os
import stat
from pathlib import PurePosixPath
from typing import Any

from spectio import sheets
from spectio.runner.browse import Refused, _root_of, _walk, resolve_in

SHEET_MAX = 256 * 1024


def _read(root: str, rel: list[str]) -> bytes:
    if not rel:
        raise Refused("not-a-sheet")
    fd = _walk(root, rel[:-1])
    try:
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
        try:
            file = os.open(rel[-1], flags, dir_fd=fd)
        except FileNotFoundError:
            raise Refused("not-found") from None
        except PermissionError:
            raise Refused("unreadable") from None
        except OSError:  # ELOOP: a link swapped in since realpath
            raise Refused("outside") from None
    finally:
        os.close(fd)
    try:
        st = os.fstat(file)
        if not stat.S_ISREG(st.st_mode):
            raise Refused("not-allowed")
        if st.st_size > SHEET_MAX:
            raise Refused("too-large")
        data = os.read(file, SHEET_MAX + 1)
        if len(data) > SHEET_MAX:  # grew since fstat
            raise Refused("too-large")
        return data
    except PermissionError:
        raise Refused("unreadable") from None
    finally:
        os.close(file)


def existence(value: str, folder: str, allowed: list[str]) -> str:
    """`ok`, `missing` or `outside` for one path cell, checked within the roots only."""
    real = os.path.realpath(sheets.cell_path(value, folder))
    if _root_of(real, allowed) is None:
        return "outside"
    return "ok" if os.path.exists(real) else "missing"


def read_sheet(path: str, allowed: list[str], columns: list[str] | None = None) -> dict[str, Any]:
    """The sheet's text, its size, and for each path cell of `columns` that is not `ok`, its
    row, column, value and state."""
    if PurePosixPath(str(path)).suffix.lower() not in sheets.EXTENSIONS:
        raise Refused("not-a-sheet")
    real, root, rel = resolve_in(path, allowed)
    if PurePosixPath(real).suffix.lower() not in sheets.EXTENSIONS:
        raise Refused("not-a-sheet")  # a link named .csv to some other file
    data = _read(root, rel)
    try:
        text = data.decode()
    except UnicodeDecodeError:
        raise Refused("not-a-sheet") from None
    problems: list[dict[str, Any]] = []
    if columns:
        try:
            rows = sheets.parse(real, text)
        except sheets.NotASheet:
            rows = []  # the server parses again and says why
        folder = str(PurePosixPath(real).parent)
        for row, column, value in sheets.file_cells(rows, [str(c) for c in columns[:50]]):
            state = existence(value, folder, allowed)
            if state != "ok":
                problems.append({"row": row, "column": column, "value": value, "state": state})
    return {"path": real, "size": len(data), "text": text, "files": problems}

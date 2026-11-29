"""`GET /runs/{run_id}/provenance`: the pipeline provenance of a run's results, read only (T2a).

Every sample folder of the results directory records what ran on it, invocation after
invocation, in `<sample>/config/provenance/` (MosaiCatcher's format):
`invocations.jsonl`, one JSON line per Snakemake invocation, and `manifest.json`, the folder's
current state. The route looks for the folders at most `MAX_SAMPLE_DEPTH` levels below the
results root and answers, per sample, the last invocation (its run, its status, its times, its
pipeline and its container), how many invocations the folder has, and the manifest's key
outputs. Nothing malformed is an error: a line that is not JSON, or a file that cannot be read,
is skipped with an entry in `warnings`, and a run without provenance answers `{"samples": []}`.

Every path is walked with the confinement of `files.confine`, below the results root that
`files.results` opens for the results routes (a link is never followed: a sample folder, or a
`config` or `provenance` on the way, that is one is ignored), and the whole read runs in the
file pool like the results reads, whose `_where` it answers the same way.
"""

import json
import os
from pathlib import PurePosixPath
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response

from spectio_server import authz
from spectio_server.api.models import Provenance
from spectio_server.api.problems import not_found
from spectio_server.api.runs_read import read, results_of, run_row
from spectio_server.api.taskfiles import HEADERS, in_pool
from spectio_server.failure import dir_run_id
from spectio_server.files import results as files
from spectio_server.files.confine import (
    MAX_READ,
    NotAllowed,
    NotFound,
    Root,
    list_confined,
    open_confined,
    open_dir,
    read_at,
    size_of,
)

router = APIRouter(dependencies=[Depends(authz.check_run)])  # P4 §4: one check for the family

MAX_SAMPLE_DEPTH = 2  # a sample folder at most this many levels below the results root
MAX_SAMPLES = 200  # samples answered at once; more is a warning, the rest is not read
MAX_FILE = 4 << 20  # the most read of one provenance file (its end when it is larger)


def _where(request: Request, run_id: str) -> files.Where:
    """The run's results directory; 404 when it has none, as the results routes answer."""
    with read(request) as conn:
        row = run_row(conn, run_id)
    found = results_of(row)
    if found is None:
        raise not_found("this run has no results directory Spectio can show")
    return files.Where(request.app.state.settings.runs_root, dir_run_id(row), found)


@router.get("/runs/{run_id}/provenance", response_model=Provenance)
def run_provenance(request: Request, run_id: str) -> Response:
    """The provenance of every sample folder of the run's results: the last invocation, the
    count and the manifest's outputs, with a `warnings` entry for everything skipped."""
    where = _where(request, run_id)
    warnings: list[str] = []
    samples = in_pool(request, lambda: read_provenance(where, warnings), missing="not-found")
    body = Provenance.model_validate({"samples": samples, "warnings": warnings})
    data = body.model_dump()
    if not data["warnings"]:
        del data["warnings"]  # a clean answer is `{"samples": []}`, with no `warnings` key
    return Response(json.dumps(data), media_type="application/json", headers=HEADERS)


def read_provenance(where: files.Where, warnings: list[str]) -> list[dict[str, Any]]:
    """The samples of the run's results directory, as the `Provenance` model takes them; a
    sample that cannot be read contributes a warning, never an error."""
    with where.roots() as (root, work):
        if root is None:
            return []
        found: list[dict[str, Any]] = []
        for sample in _sample_dirs(where, root, work):
            if len(found) >= MAX_SAMPLES:
                warnings.append(f"more than {MAX_SAMPLES} samples: the rest are not read")
                break
            record = _read_sample(root, sample, warnings)
            if record is not None:
                found.append(record)
    return sorted(found, key=lambda s: s["sample"])


def _sample_dirs(where: files.Where, root: Root, work: Root | None) -> list[PurePosixPath]:
    """The folders at most `MAX_SAMPLE_DEPTH` levels below the results root, links and engine
    directories excluded, sorted by name; a folder that cannot be listed is not one."""
    found: list[PurePosixPath] = []
    todo = [PurePosixPath(".")]
    while todo:
        folder = todo.pop()
        for entry in _dirs(where, root, folder, work):
            found.append(entry)
            if len(entry.parts) < MAX_SAMPLE_DEPTH:
                todo.append(entry)
    return sorted(set(found))


def _dirs(
    where: files.Where, root: Root, folder: PurePosixPath, work: Root | None
) -> list[PurePosixPath]:
    """The folder's entries that are directories a listing would show (not a link, not an
    engine's own, a name the server serves); a folder that cannot be listed has none."""
    try:
        entries = list_confined(root, folder, files.MAX_ENTRIES, work=work).entries
    except (NotAllowed, NotFound):
        return []
    return [folder / e.name for e in entries if e.type == "dir" and where.shown(e)]


def _read_sample(root: Root, sample: PurePosixPath, warnings: list[str]) -> dict[str, Any] | None:
    """One sample's provenance, or None when it has no `config/provenance` folder; its two
    files are read below that folder, confined, and every problem becomes a warning."""
    try:
        pdir = open_dir(root, sample / "config" / "provenance")
    except (NotAllowed, NotFound):
        return None
    try:
        last, count = _invocations(pdir, sample, warnings)
        outputs = _outputs(pdir, sample, warnings)
    finally:
        os.close(pdir.fd)
    return {
        "sample": str(sample),
        "last_invocation": last,
        "invocations": count,
        "outputs": outputs,
    }


def _read(pdir: Root, name: str, sample: PurePosixPath, warnings: list[str]) -> bytes | None:
    """The bytes of one provenance file, its last `MAX_FILE` bytes when it is larger (its first,
    partial line dropped, with a warning); None when it is missing or refused, with a warning."""
    where = f"{sample}/config/provenance/{name}"
    try:
        f = open_confined(pdir, PurePosixPath(name))
    except NotFound:
        warnings.append(f"{where} is missing")
        return None
    except NotAllowed as exc:
        warnings.append(f"{where}: {exc}")
        return None
    with f:
        size = size_of(f)
        start = max(0, size - MAX_FILE)
        if start:
            warnings.append(f"{where} is larger than {MAX_FILE} bytes: only its end is read")
        data = b"".join(read_at(f, at, size - at) for at in range(start, size, MAX_READ))
    if start and b"\n" in data:
        data = data.split(b"\n", 1)[1]  # the cut line at the front is partial, not read
    return data


def _invocations(
    pdir: Root, sample: PurePosixPath, warnings: list[str]
) -> tuple[dict[str, Any] | None, int]:
    """(the last invocation, how many lines parsed) of `invocations.jsonl`; a line that is not
    JSON, or not an object, is skipped with a warning."""
    data = _read(pdir, "invocations.jsonl", sample, warnings)
    if data is None:
        return None, 0
    last: dict[str, Any] | None = None
    count = 0
    for n, line in enumerate(data.decode("utf-8", "replace").splitlines(), start=1):
        if not line.strip():
            continue  # the empty line of a file that ends with a newline
        try:
            record = json.loads(line)
        except ValueError:
            warnings.append(f"{sample}/config/provenance/invocations.jsonl: line {n} is not JSON")
            continue
        if not isinstance(record, dict):
            warnings.append(
                f"{sample}/config/provenance/invocations.jsonl: line {n} is not an object"
            )
            continue
        count += 1
        last = _invocation(record)
    return last, count


def _invocation(record: dict[str, Any]) -> dict[str, Any]:
    """The fields of one invocation the route answers, as `ProvenanceInvocation` takes them;
    a section that is not an object, or a field that is not a string, is null."""
    pipeline, container = record.get("pipeline"), record.get("container")
    return {
        "run_id": _text(record, "run_id"),
        "invocation_id": _text(record, "invocation_id"),
        "status": _text(record, "status"),
        "started": _text(record, "start"),
        "ended": _text(record, "end"),
        "pipeline": {"version": _text(pipeline, "version"), "commit": _text(pipeline, "commit")},
        "container": {
            "image": _text(container, "uri") or _text(container, "image_path"),
            "digest": _text(container, "digest"),
        },
    }


def _text(record: Any, key: str) -> str | None:
    """`record[key]` when it is a string, else None: a record's types are never trusted."""
    value = record.get(key) if isinstance(record, dict) else None
    return value if isinstance(value, str) else None


def _outputs(pdir: Root, sample: PurePosixPath, warnings: list[str]) -> list[dict[str, Any]]:
    """The key outputs of `manifest.json`, each (path, role, size) as the manifest records them;
    a manifest that is not JSON, or not an object, is answered empty, with a warning."""
    data = _read(pdir, "manifest.json", sample, warnings)
    if data is None:
        return []
    where = f"{sample}/config/provenance/manifest.json"
    try:
        manifest = json.loads(data.decode("utf-8", "replace"))
    except ValueError:
        warnings.append(f"{where} is not JSON")
        return []
    if not isinstance(manifest, dict):
        warnings.append(f"{where} is not an object")
        return []
    return _output_entries(manifest.get("outputs"), where, warnings)


def _output_entries(outputs: Any, where: str, warnings: list[str]) -> list[dict[str, Any]]:
    """The manifest's `outputs` as the `ProvenanceOutput` model takes them: a list of objects,
    or an object keyed by path; an entry without a path is skipped with a warning."""
    if isinstance(outputs, dict):
        outputs = [
            dict(entry, path=path) if isinstance(entry, dict) else {"path": path}
            for path, entry in outputs.items()
        ]
    if not isinstance(outputs, list):
        warnings.append(f"{where} has no outputs")
        return []
    found: list[dict[str, Any]] = []
    for entry in outputs:
        path = entry.get("path") if isinstance(entry, dict) else None
        if isinstance(path, str) and path:
            found.append({"path": path, "role": _text(entry, "role"), "size": _size(entry)})
        else:
            warnings.append(f"{where}: an output without a path")
    return found


def _size(entry: dict[str, Any]) -> int | None:
    """`entry["size"]` when it is a whole number, else None."""
    value = entry.get("size")
    return value if isinstance(value, int) and not isinstance(value, bool) else None

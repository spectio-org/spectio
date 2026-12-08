"""The pipeline registries Add pipeline searches (next-wave T4, api §5.6 "Registries").

Two public lists, read from the files their projects publish, never from a URL a user gives:

- **nf-core**: `https://nf-co.re/pipelines.json`, the website's own list (`remote_workflows`,
  each with its `releases`: `tag_name`, `published_at`, `nextflow_version`), read 2026-12-08.
- **Snakemake workflow catalog**: `data.json` at the root of
  `github.com/snakemake/snakemake-workflow-catalog` (a list of repositories with `full_name`,
  `standardized`, `latest_release`, `software_stack_deployment`), read 2026-12-08. Only the
  standardized workflows are kept: the others declare no usage and no configuration.

Each list is fetched by the server in a background thread, at most `max_bytes`, over `https`
only (a redirect elsewhere is refused), parsed into a slim projection whose every field is
checked (a location as `spectio.locations` writes it, a tag as a revision, no control
character), and kept in memory and in `<data dir>/registries/<source>.json`, so a restart or a
machine offline still answers. A list is fresh for `TTL_S`; an older one is answered as it is,
`stale`, while one refresh runs. With nothing kept yet the answer is `loading` (the screen asks
again) and, after a failure, `offline` with the reason.
"""

import json
import logging
import os
import re
import threading
import time
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

from spectio import locations

log = logging.getLogger(__name__)

Source = Literal["nf-core", "snakemake"]
TTL_S = 6 * 3600.0  # a list is fresh for six hours
RETRY_S = 300.0  # after a failed fetch, the next one waits five minutes
TIMEOUT_S = 30.0  # per socket operation
MAX_ITEMS = 2000
MAX_RELEASES = 30
MAX_TOPICS = 10
MAX_TEXT = 300
TAG = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._/-]{0,99}")
NAME = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")  # an nf-core pipeline
FULL_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_][A-Za-z0-9._-]{0,99}")
REQUIREMENT = re.compile(r"[!<>=0-9A-Za-z.+_, -]{1,64}")
SOFTWARE = ("conda", "apptainer", "singularity", "apptainer+conda", "singularity+conda")
# what a Snakemake catalog record carries that Spectio never reads: dropped while parsing, so the
# 60 MB file is not held twice in memory
DROPPED = frozenset(
    {"formatting", "linting", "config_readme", "rulegraph", "schemas", "wrappers"}
    | {"non_standardized_reason", "mandatory_flags"}
)


@dataclass(frozen=True)
class Feed:
    url: str
    max_bytes: int
    parse: Callable[[bytes], list[dict[str, Any]]]


def _text(value: Any, limit: int = MAX_TEXT) -> str | None:
    """A string with its control, format and separator characters taken out, cut at `limit`."""
    if not isinstance(value, str):
        return None
    kept = "".join(c if c.isprintable() else " " for c in value).strip()
    return kept[:limit] or None


def _topics(value: Any) -> list[str]:
    if isinstance(value, str):  # the Snakemake catalog writes some as a JSON string
        try:
            value = json.loads(value)
        except ValueError:
            return []
    if not isinstance(value, list):
        return []
    found = [_text(t, 40) for t in value if isinstance(t, str)]
    return [t for t in found if t][:MAX_TOPICS]


def _count(value: Any) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else 0


def _tag(value: Any) -> str | None:
    return value if isinstance(value, str) and TAG.fullmatch(value) else None


def _located(location: str) -> str | None:
    try:
        return locations.check_location(location)
    except ValueError:
        return None


def parse_nf_core(data: bytes) -> list[dict[str, Any]]:
    """The pipelines of nf-core's `pipelines.json`, not the archived ones; releases newest first."""
    doc = json.loads(data)
    rows = doc.get("remote_workflows") if isinstance(doc, dict) else None
    items: list[dict[str, Any]] = []
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict) or row.get("archived") is True:
            continue
        name = row.get("name")
        if not isinstance(name, str) or not NAME.fullmatch(name):
            continue
        location = _located(f"nf-core/{name}")
        if location is None:
            continue
        releases: list[dict[str, Any]] = []
        for r in row.get("releases") or []:
            tag = _tag(r.get("tag_name")) if isinstance(r, dict) else None
            if tag is None or tag == "dev":
                continue
            wants = r.get("nextflow_version")
            releases.append(
                {
                    "tag": tag,
                    "published_at": _text(r.get("published_at"), 32),
                    "engine_requirement": wants
                    if isinstance(wants, str) and REQUIREMENT.fullmatch(wants)
                    else None,
                }
            )
        releases.sort(key=lambda r: r["published_at"] or "", reverse=True)
        items.append(
            {
                "name": f"nf-core/{name}",
                "location": location,
                "engine": "nextflow",
                "description": _text(row.get("description")),
                "topics": _topics(row.get("topics")),
                "stars": _count(row.get("stargazers_count")),
                "releases": releases[:MAX_RELEASES],
                "latest": releases[0]["tag"] if releases else None,
                "software": [],
                "updated_at": _text(row.get("pushed_at") or row.get("updated_at"), 32),
            }
        )
    return sorted(items, key=lambda i: i["name"])[:MAX_ITEMS]


def _slim(record: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in record.items() if k not in DROPPED}


def parse_snakemake(data: bytes) -> list[dict[str, Any]]:
    """The standardized workflows of the Snakemake workflow catalog's `data.json`."""
    doc = json.loads(data, object_hook=_slim)
    items: list[dict[str, Any]] = []
    for row in doc if isinstance(doc, list) else []:
        if not isinstance(row, dict) or row.get("standardized") is not True:
            continue
        full = row.get("full_name")
        if not isinstance(full, str) or not FULL_NAME.fullmatch(full):
            continue
        location = _located(f"https://github.com/{full}")
        if location is None:
            continue
        latest = _tag(row.get("latest_release"))
        stack = row.get("software_stack_deployment")
        software = [m for m in SOFTWARE if stack.get(m) is True] if isinstance(stack, dict) else []
        updated = row.get("updated_at")
        when = (
            datetime.fromtimestamp(updated, UTC).isoformat(timespec="seconds")
            if isinstance(updated, int | float) and 0 < updated < 1e11
            else None
        )
        items.append(
            {
                "name": full,
                "location": location,
                "engine": "snakemake",
                "description": _text(row.get("description")),
                "topics": _topics(row.get("topics")),
                "stars": _count(row.get("stargazers_count")),
                "releases": []
                if latest is None
                else [{"tag": latest, "published_at": None, "engine_requirement": None}],
                "latest": latest,
                "software": software,
                "updated_at": when,
            }
        )
    items.sort(key=lambda i: (-i["stars"], i["name"].lower()))
    return items[:MAX_ITEMS]


FEEDS: dict[str, Feed] = {
    "nf-core": Feed("https://nf-co.re/pipelines.json", 32 * 1024 * 1024, parse_nf_core),
    "snakemake": Feed(
        "https://raw.githubusercontent.com/snakemake/snakemake-workflow-catalog/main/data.json",
        128 * 1024 * 1024,
        parse_snakemake,
    ),
}


class _HttpsOnly(urllib.request.HTTPRedirectHandler):
    """Redirects are followed to `https` URLs only."""

    def redirect_request(
        self, req: Any, fp: Any, code: Any, msg: Any, headers: Any, newurl: str
    ) -> Any:
        if not newurl.startswith("https://"):
            raise OSError("a redirect away from https was refused")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_opener = urllib.request.build_opener(_HttpsOnly())


def fetch(url: str, max_bytes: int) -> bytes:
    """The body of `url`, at most `max_bytes` (more is refused, not cut). Raises OSError."""
    if not url.startswith("https://"):
        raise OSError("only https is fetched")
    request = urllib.request.Request(  # noqa: S310 - https only, checked above
        url, headers={"User-Agent": "spectio", "Accept": "application/json"}
    )
    with _opener.open(request, timeout=TIMEOUT_S) as response:
        chunks, size = [], 0
        while chunk := response.read(1024 * 1024):
            size += len(chunk)
            if size > max_bytes:
                raise OSError(f"the list is larger than {max_bytes // (1024 * 1024)} MiB")
            chunks.append(chunk)
    return b"".join(chunks)


def _daemon(target: Callable[[], None]) -> None:
    threading.Thread(target=target, name="spectio-registries", daemon=True).start()


@dataclass
class _Kept:
    fetched_at: float | None = None
    items: list[dict[str, Any]] | None = None
    refreshing: bool = False
    failed_at: float | None = None
    error: str | None = None


class Registries:
    """The lists, kept per source; `get` never waits for the network."""

    def __init__(
        self,
        cache_dir: Path,
        feeds: dict[str, Feed] = FEEDS,
        fetcher: Callable[[str, int], bytes] = fetch,
        clock: Callable[[], float] = time.time,
        spawn: Callable[[Callable[[], None]], None] = _daemon,
    ) -> None:
        self._dir, self._feeds, self._fetch = cache_dir, feeds, fetcher
        self._clock, self._spawn = clock, spawn
        self._lock = threading.Lock()
        self._kept: dict[str, _Kept] = {}

    def _file(self, source: str) -> Path:
        return self._dir / f"{source}.json"

    def _load(self, source: str) -> _Kept:
        """The list kept on disk by an earlier process, if it reads back."""
        try:
            doc = json.loads(self._file(source).read_text())
            return _Kept(float(doc["fetched_at"]), list(doc["items"]))
        except (OSError, ValueError, KeyError, TypeError):
            return _Kept()

    def _save(self, source: str, kept: _Kept) -> None:
        try:
            self._dir.mkdir(mode=0o700, parents=True, exist_ok=True)
            tmp = self._file(source).with_suffix(".tmp")
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as f:
                json.dump({"fetched_at": kept.fetched_at, "items": kept.items}, f)
            os.replace(tmp, self._file(source))
        except OSError as exc:  # the memory copy still answers
            log.warning("registries: %s not kept on disk: %s", source, exc)

    def _refresh(self, source: str) -> None:
        feed = self._feeds[source]
        try:
            items = feed.parse(self._fetch(feed.url, feed.max_bytes))
            error = None
        except (OSError, ValueError, RecursionError) as exc:
            items, error = None, _text(str(exc), 200) or exc.__class__.__name__
            log.warning("registries: %s not fetched: %s", source, error)
        with self._lock:
            kept = self._kept[source]
            kept.refreshing = False
            if items is None:
                kept.failed_at, kept.error = self._clock(), error
                return
            kept.fetched_at, kept.items, kept.failed_at, kept.error = (
                self._clock(),
                items,
                None,
                None,
            )
        self._save(source, kept)

    def get(self, source: str) -> dict[str, Any]:
        now = self._clock()
        with self._lock:
            kept = self._kept.get(source)
            if kept is None:
                kept = self._kept[source] = self._load(source)
            fresh = kept.fetched_at is not None and now - kept.fetched_at < TTL_S
            waited = kept.failed_at is not None and now - kept.failed_at < RETRY_S
            start = not fresh and not waited and not kept.refreshing
            if start:
                kept.refreshing = True
            state = (
                "ok"
                if fresh
                else "stale"
                if kept.items is not None
                else "loading"
                if kept.refreshing
                else "offline"
            )
            answer = {
                "source": source,
                "url": self._feeds[source].url,
                "state": state,
                "fetched_at": None
                if kept.fetched_at is None
                else datetime.fromtimestamp(kept.fetched_at, UTC).isoformat(timespec="seconds"),
                "detail": kept.error,
                "items": kept.items or [],
            }
        if start:
            self._spawn(lambda: self._refresh(source))
        return answer

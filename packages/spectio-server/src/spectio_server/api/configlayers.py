"""Config layers and admin rules: their three files and routes (api §5.14).

`engine-settings.toml`, `run-settings.toml` and `rules.toml` are read and written by the
definitions' `Store` (`spectio.envfile`: the pool, timeout, five states, identity check, lock
and rename), with the `<layer>-file-unusable` problems, exactly as the computes are. The routes
(`GET`, `PUT` of `/computes/{name}/engine-settings/{engine}`, of `/catalog/{entry}/run-settings`
with its `compute`, and of `/computes/{name}/rules/{engine}`) are mounted in `create_app`'s
conditional set, next to the computes' (`check_runner`: the permission levels of api §5.14 are a
later lot). `PUT` needs `If-Match` with the layer's ETag, `*` refused; while nothing is stored
the ETag is that of the empty default, so a first write carries it. `GET` on nothing stored
answers the empty default with its ETag. Each write logs its route and the pair it wrote.

Central mode keeps the catalog in the database; its run settings are a later lot (T7): until
then a `catalog.toml` entry answers, and with none there the pair is not found.
"""

import logging
from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, Depends, Request, Response

from spectio import configlayers, envfile
from spectio.catalog import Entry
from spectio_server import authz
from spectio_server.api import models
from spectio_server.api.computes import computes_view
from spectio_server.api.environments import Store, etag, if_match, offline
from spectio_server.api.problems import Invalid, Problem
from spectio_server.files.pool import Stalled

log = logging.getLogger(__name__)
router = APIRouter(dependencies=[Depends(authz.check_runner)])
# the files are the server's, one set for every user: in central mode an admin's alone to write
ADMIN = [Depends(authz.check_admin)]

Empty = Callable[[str, str], Any]  # the pair's two names -> the layer's empty default


# --- What the routes name --------------------------------------------------------------------


def _compute(request: Request, name: str) -> None:
    """404 unless `name` is a compute (a built-in or one of the file's); 503 while the computes
    file is unreachable (the built-ins are still listed)."""
    found, entries = computes_view(request)
    if any(c.name == name for c, *_ in entries):
        return
    if found.state == "unreachable":
        raise offline(Stalled(found.detail or "the computes file is unreachable"))
    why = "" if found.state in ("missing", "ok") else f" (the computes file is {found.state})"
    raise Problem(404, "not-found", "Not found", f"No such compute{why}.")


def _catalog_entry(request: Request, name: str) -> None:
    """404 unless `name` is a catalog entry, exactly as `GET /catalog/{name}` answers it."""
    store: Store[Entry] = request.app.state.catalog
    found = store.read(request.app.state.settings, request.app.state.files)
    if found.state == "unreachable":
        raise offline(Stalled(found.detail or "the catalog file is unreachable"))
    if any(e.name == name for e in found.entries):
        return
    why = "" if found.state in ("missing", "ok") else f" (the catalog file is {found.state})"
    raise Problem(404, "not-found", "Not found", f"No such catalog entry{why}.")


# --- The reads and writes, shared by the three files -----------------------------------------


def _read(request: Request, store: Store[Any], key: str) -> Any | None:
    """The entry `key` of the layer's file, None while it is not stored; 503 while the file is
    unreachable, 409 while it cannot be used."""
    found = store.read(request.app.state.settings, request.app.state.files)
    if found.state == "unreachable":
        raise offline(Stalled(found.detail or f"the {store.noun} file is unreachable"))
    if found.state not in ("missing", "ok"):
        detail = f"The {store.noun} file is {found.state}: {found.detail}"
        title = f"{store.noun.capitalize()} file unusable"
        raise Problem(409, f"{store.noun}-file-unusable", title, detail)
    return next((e for e in found.entries if e.name == key), None)


def _put(
    request: Request, store: Store[Any], route: str, what: str, key: str, body: Any, empty: Empty
) -> Any:
    """Replace the entry `key` with `body` (its `name` set by the route, never the caller), over
    the entry's ETag — or, while nothing is stored, over the empty default's; `what` names the
    layer to the caller. Returns what was written."""
    if body.name is not None:
        raise Invalid("name", "the route names these settings: send no name")
    tags = if_match(request, what)
    entry = body.model_copy(update={"name": key})

    def change(current: envfile.File[Any]) -> tuple[str | None, list[Any]]:
        known = next((e for e in current.entries if e.name == key), None)
        if etag(known or empty(*configlayers.unpair(key))) not in tags:
            detail = f"The {what} changed since they were read: read them again."
            raise Problem(412, "etag-mismatch", "ETag mismatch", detail)
        if known is None and len(current.entries) >= store.kind.max_entries:
            raise Invalid("body", f"at most {store.kind.max_entries} {store.noun} pairs")
        kept = [e for e in current.entries if e.name != key]
        return None, sorted([*kept, entry], key=lambda e: str(e.name))

    written = store.update(request.app.state.settings, request.app.state.files, change)
    stored = next(e for e in written.entries if e.name == key)
    log.info("%s %s: stored", route, key)
    return stored


# --- Layer 1: engine settings of a compute and engine ----------------------------------------


def _engine_item(entry: configlayers.EngineSettingsLayer) -> dict[str, Any]:
    return {**entry.model_dump(mode="json", exclude={"name"}), "etag": etag(entry)}


@router.get("/computes/{name}/engine-settings/{engine}", response_model=models.EngineSettingsItem)
def get_engine_settings(
    request: Request, response: Response, name: str, engine: configlayers.Engine
) -> dict[str, Any]:
    _compute(request, name)
    key = configlayers.engine_key(name, engine)
    stored = _read(request, request.app.state.engine_settings, key)
    entry = stored or configlayers.empty_engine_settings(name, engine)
    response.headers["ETag"] = etag(entry)
    return _engine_item(entry)


@router.put(
    "/computes/{name}/engine-settings/{engine}",
    dependencies=ADMIN,
    response_model=models.EngineSettingsItem,
)
def put_engine_settings(
    request: Request,
    response: Response,
    name: str,
    engine: configlayers.Engine,
    body: configlayers.EngineSettingsLayer,
) -> dict[str, Any]:
    _compute(request, name)
    key = configlayers.engine_key(name, engine)
    stored = _put(
        request,
        request.app.state.engine_settings,
        "PUT /computes/{name}/engine-settings/{engine}",
        "engine settings",
        key,
        body,
        configlayers.empty_engine_settings,
    )
    response.headers["ETag"] = etag(stored)
    return _engine_item(stored)


# --- Layer 2: run settings of a catalog entry and compute ------------------------------------


def _run_item(settings: configlayers.RunSettings) -> dict[str, Any]:
    return {**settings.model_dump(mode="json", exclude={"name"}), "etag": etag(settings)}


@router.get("/catalog/{entry}/run-settings", response_model=models.RunSettingsItem)
def get_run_settings(
    request: Request, response: Response, entry: str, compute: str
) -> dict[str, Any]:
    _catalog_entry(request, entry)
    _compute(request, compute)
    key = configlayers.run_key(entry, compute)
    stored = _read(request, request.app.state.run_settings, key)
    settings = stored or configlayers.empty_run_settings(entry, compute)
    response.headers["ETag"] = etag(settings)
    return _run_item(settings)


@router.put(
    "/catalog/{entry}/run-settings", dependencies=ADMIN, response_model=models.RunSettingsItem
)
def put_run_settings(
    request: Request,
    response: Response,
    entry: str,
    compute: str,
    body: configlayers.RunSettings,
) -> dict[str, Any]:
    _catalog_entry(request, entry)
    _compute(request, compute)
    key = configlayers.run_key(entry, compute)
    stored = _put(
        request,
        request.app.state.run_settings,
        "PUT /catalog/{entry}/run-settings",
        "run settings",
        key,
        body,
        configlayers.empty_run_settings,
    )
    response.headers["ETag"] = etag(stored)
    return _run_item(stored)


# --- Layer 4: admin rules of a compute and engine --------------------------------------------


def _rules_item(rules: configlayers.Rules) -> dict[str, Any]:
    return {**rules.model_dump(mode="json", exclude={"name"}), "etag": etag(rules)}


@router.get("/computes/{name}/rules/{engine}", response_model=models.RulesItem)
def get_rules(
    request: Request, response: Response, name: str, engine: configlayers.Engine
) -> dict[str, Any]:
    _compute(request, name)
    key = configlayers.engine_key(name, engine)
    stored = _read(request, request.app.state.rules, key)
    found = stored or configlayers.empty_rules(name, engine)
    response.headers["ETag"] = etag(found)
    return _rules_item(found)


@router.put("/computes/{name}/rules/{engine}", dependencies=ADMIN, response_model=models.RulesItem)
def put_rules(
    request: Request,
    response: Response,
    name: str,
    engine: configlayers.Engine,
    body: configlayers.Rules,
) -> dict[str, Any]:
    _compute(request, name)
    key = configlayers.engine_key(name, engine)
    stored = _put(
        request,
        request.app.state.rules,
        "PUT /computes/{name}/rules/{engine}",
        "rules",
        key,
        body,
        configlayers.empty_rules,
    )
    response.headers["ETag"] = etag(stored)
    return _rules_item(stored)

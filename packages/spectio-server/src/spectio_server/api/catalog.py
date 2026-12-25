"""The pipeline catalog's routes (FU-P3-87b; api §5.6; dev-env §15.3 req. 18; P4 plan §4).

Single mode: `catalog.toml` is read and written by the definitions' `Store` (`spectio.envfile`:
the same pool, timeout, five states, identity check, lock and rename), with the `catalog-file-*`
problems, exactly as before multi-user. Central mode: the catalog is the `catalog_entries` table,
an entry per owner and name — personal entries their owner's alone, shared ones (owner null)
published by an instance admin (`POST /catalog/{name}:publish`, a copy of the admin's own entry);
`GET` answers the caller's own plus the shared ones, or one scope of them (`?scope=`), and the
writes go through the one writer. In both modes saving checks how the fields are written
(`spectio.catalog.Entry`), never what they name: no directory is read and no remote contacted,
except that the execution profiles an entry names must exist (#408). `PUT` and `DELETE` need
`If-Match` with the item's ETag (`*` is refused). Each write logs its route, the name and the
old and new values.
"""

import logging
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import Connection, delete, func, insert, or_, select, update

from spectio import envfile
from spectio.catalog import MAX_ENTRIES, Descriptor, Entry, parse_descriptor
from spectio_server import audit, authz
from spectio_server.api import models
from spectio_server.api.computes import profiles_view
from spectio_server.api.environments import Store, etag, if_match, offline
from spectio_server.api.problems import Invalid, Problem, not_found
from spectio_server.files.pool import Stalled
from spectio_server.ids import new_id
from spectio_server.store.schema import catalog_entries
from spectio_server.store.writer import Writer

log = logging.getLogger(__name__)
# P4 §4: an entry's scope (its owner, or the shared catalog) is checked per route; publishing and
# the shared entries are an instance admin's alone
router = APIRouter(dependencies=[Depends(authz.check_catalog)])

CatalogFile = envfile.File[Entry]
Change = Callable[[CatalogFile], list[Entry]]  # the current file → its new entries


def _read(request: Request) -> CatalogFile:
    store: Store[Entry] = request.app.state.catalog
    return store.read(request.app.state.settings, request.app.state.files)


def _item(entry: Entry) -> dict[str, Any]:
    return {**entry.model_dump(mode="json"), "etag": etag(entry)}


def _not_found(found: CatalogFile) -> Problem:
    if found.state == "unreachable":
        return offline(Stalled(found.detail or "the catalog file is unreachable"))
    why = "" if found.state in ("missing", "ok") else f" (the catalog file is {found.state})"
    return Problem(404, "not-found", "Not found", f"No such catalog entry{why}.")


def _check_profiles(request: Request, body: Entry) -> None:
    """Each execution profile the entry names must exist (#408): the built-ins and the file's.
    Not checked in central mode, where the names are each user's runner's (the launch checks)."""
    if _tabled(request):
        return
    known = {p.name for p, _ in profiles_view(request)[1]}
    for i, name in enumerate(body.profiles or []):
        if name not in known:
            raise Invalid(f"profiles.{i}", f"there is no execution profile {name}")
    if body.default_profile is not None and body.default_profile not in known:
        raise Invalid("default_profile", f"there is no execution profile {body.default_profile}")


def _get(found: CatalogFile, name: str) -> Entry:
    entry = next((e for e in found.entries if e.name == name), None)
    if entry is None:
        raise _not_found(found)
    return entry


def _find(current: CatalogFile, name: str, tags: set[str]) -> None:
    if etag(_get(current, name)) not in tags:
        detail = "The catalog entry changed since it was read: read it again."
        raise Problem(412, "etag-mismatch", "ETag mismatch", detail)


def _value(found: CatalogFile, name: str) -> dict[str, Any] | None:
    entry = next((e for e in found.entries if e.name == name), None)
    return None if entry is None else entry.model_dump(mode="json")


def _write(request: Request, route: str, name: str, change: Change) -> None:
    store: Store[Entry] = request.app.state.catalog
    old: list[dict[str, Any] | None] = []

    def logged(current: CatalogFile) -> tuple[str | None, list[Entry]]:
        old.append(_value(current, name))
        return None, change(current)

    written = store.update(request.app.state.settings, request.app.state.files, logged)
    log.info("catalog %s %s: %s -> %s", route, name, old[0], _value(written, name))


def _tabled(request: Request) -> bool:
    """Central mode keeps the catalog in `catalog_entries`, not `catalog.toml` (plan §0)."""
    return bool(request.app.state.auth_mode != authz.SINGLE)


def _row(conn: Connection, owner: str | None, name: str) -> Any:
    """The entry `name` of one owner (None: the shared catalog), or None."""
    return conn.execute(
        select(
            catalog_entries.c.id, catalog_entries.c.owner_principal_id, catalog_entries.c.body
        ).where(
            catalog_entries.c.owner_principal_id.is_(None)
            if owner is None
            else catalog_entries.c.owner_principal_id == owner,
            catalog_entries.c.name == name,
        )
    ).first()


def _resolve(conn: Connection, request: Request, name: str) -> Any:
    """The entry `name` as the caller sees it (plan §4): theirs first, else the shared one."""
    principal = request.state.principal
    mine = None if principal.single else _row(conn, principal.id, name)
    return mine if mine is not None else _row(conn, None, name)


def _entry(row: Any) -> Entry:
    return Entry.model_validate(dict(row.body))


def _gone(name: str) -> Problem:
    return not_found(f"no catalog entry {name[:64]!r}")


@router.get("/catalog", response_model=models.CatalogList, response_model_exclude_unset=True)
def list_catalog(
    request: Request, scope: Literal["all", "personal", "shared"] = "all"
) -> dict[str, Any]:
    if not _tabled(request):
        found = _read(request)
        store: Store[Entry] = request.app.state.catalog
        return {
            "items": [_item(e) for e in found.entries],  # in name order; none unless `ok`
            "file": {"path": str(store.path), "state": found.state, "detail": found.detail},
        }
    principal = request.state.principal
    where = []  # the caller's own entries, the shared ones, or both (plan §4)
    if scope != "shared":
        where.append(catalog_entries.c.owner_principal_id == principal.id)
    if scope != "personal":
        where.append(catalog_entries.c.owner_principal_id.is_(None))
    with request.app.state.writer.engine.connect() as conn:
        rows = conn.execute(
            select(catalog_entries.c.body, catalog_entries.c.owner_principal_id)
            .where(or_(*where))
            .order_by(catalog_entries.c.name, catalog_entries.c.id)
        ).fetchall()
    # `scope`: whose the entry is, for the picker's Mine / Shared badge
    items = [
        {**_item(_entry(r)), "scope": "shared" if r.owner_principal_id is None else "mine"}
        for r in rows
    ]
    return {"items": items, "file": None}


@router.get("/catalog/{name}", response_model=models.CatalogItem, response_model_exclude_unset=True)
def get_entry(request: Request, response: Response, name: str) -> dict[str, Any]:
    if not _tabled(request):
        entry = _get(_read(request), name)
        response.headers["ETag"] = etag(entry)
        return _item(entry)
    with request.app.state.writer.engine.connect() as conn:
        row = _resolve(conn, request, name)
    if row is None:  # a concurrent delete, between `check_catalog` and here
        raise _gone(name)
    entry = _entry(row)
    response.headers["ETag"] = etag(entry)
    return _item(entry)


@router.post(
    "/catalog",
    status_code=201,
    response_model=models.CatalogItem,
    response_model_exclude_unset=True,
)
def create_entry(body: Entry, request: Request, response: Response) -> dict[str, Any]:
    if body.name == "new":  # the screen route `/catalog/new`
        raise Invalid("name", "new is a reserved name")
    _check_profiles(request, body)
    if _tabled(request):
        principal = request.state.principal
        writer: Writer = request.app.state.writer

        def added(conn: Connection) -> None:
            if _row(conn, principal.id, body.name) is not None:
                raise Problem(
                    409,
                    "catalog-entry-exists",
                    "Catalog entry exists",
                    f"A catalog entry named {body.name} exists.",
                )
            count = conn.execute(
                select(func.count()).where(catalog_entries.c.owner_principal_id == principal.id)
            ).scalar_one()
            if count >= MAX_ENTRIES:
                raise Invalid("name", f"at most {MAX_ENTRIES} catalog entries")
            conn.execute(
                insert(catalog_entries).values(
                    id=new_id("cat"),
                    owner_principal_id=principal.id,
                    name=body.name,
                    body=body.model_dump(mode="json"),
                    created_at=datetime.now(UTC),
                )
            )

        writer.submit(added).result()
        log.info("catalog POST /catalog %s: personal entry of %s", body.name, principal.id)
        response.headers["Location"] = f"/api/v1/catalog/{body.name}"
        response.headers["ETag"] = etag(body)
        return _item(body)

    def change(current: CatalogFile) -> list[Entry]:
        if any(e.name == body.name for e in current.entries):
            detail = f"A catalog entry named {body.name} exists."
            raise Problem(409, "catalog-entry-exists", "Catalog entry exists", detail)
        if len(current.entries) >= MAX_ENTRIES:
            raise Invalid("name", f"at most {MAX_ENTRIES} catalog entries")
        return [*current.entries, body]

    _write(request, "POST /catalog", body.name, change)
    response.headers["Location"] = f"/api/v1/catalog/{body.name}"
    response.headers["ETag"] = etag(body)
    return _item(body)


@router.put("/catalog/{name}", response_model=models.CatalogItem, response_model_exclude_unset=True)
def replace_entry(name: str, body: Entry, request: Request, response: Response) -> dict[str, Any]:
    tags = if_match(request, "catalog entry")
    if body.name != name:
        raise Invalid("name", "a name cannot change: add the entry again, then delete this one")
    _check_profiles(request, body)
    if _tabled(request):
        values = body.model_dump(mode="json")
        writer: Writer = request.app.state.writer

        def changed(conn: Connection) -> None:
            row = authz.writable_catalog_entry(conn, request.state.principal, name)
            if row is None:  # a concurrent delete, between `check_catalog` and here
                raise _gone(name)
            if etag(_entry(row)) not in tags:
                detail = "The catalog entry changed since it was read: read it again."
                raise Problem(412, "etag-mismatch", "ETag mismatch", detail)
            conn.execute(
                update(catalog_entries).where(catalog_entries.c.id == row.id).values(body=values)
            )

        writer.submit(changed).result()
        log.info("catalog PUT /catalog/{name} %s", name)
        response.headers["ETag"] = etag(body)
        return _item(body)

    def change(current: CatalogFile) -> list[Entry]:
        _find(current, name, tags)
        return [body if e.name == name else e for e in current.entries]

    _write(request, "PUT /catalog/{name}", name, change)
    response.headers["ETag"] = etag(body)
    return _item(body)


@router.delete("/catalog/{name}", status_code=204)
def delete_entry(name: str, request: Request) -> Response:
    tags = if_match(request, "catalog entry")
    if _tabled(request):
        writer: Writer = request.app.state.writer

        def gone(conn: Connection) -> None:
            row = authz.writable_catalog_entry(conn, request.state.principal, name)
            if row is None:  # a concurrent delete, between `check_catalog` and here
                raise _gone(name)
            if etag(_entry(row)) not in tags:
                detail = "The catalog entry changed since it was read: read it again."
                raise Problem(412, "etag-mismatch", "ETag mismatch", detail)
            conn.execute(delete(catalog_entries).where(catalog_entries.c.id == row.id))

        writer.submit(gone).result()
        log.info("catalog DELETE /catalog/{name} %s", name)
        return Response(status_code=204)

    def change(current: CatalogFile) -> list[Entry]:
        _find(current, name, tags)
        return [e for e in current.entries if e.name != name]

    _write(request, "DELETE /catalog/{name}", name, change)
    return Response(status_code=204)


@router.post(
    "/catalog/{name}:publish",
    status_code=201,
    response_model=models.CatalogItem,
    response_model_exclude_unset=True,
    dependencies=[Depends(authz.check_admin)],
)
def publish_entry(name: str, request: Request, response: Response) -> dict[str, Any]:
    """Publish an entry to the shared catalog (plan §4): an instance admin's own entry, copied
    into it (owner null) for every user to read. Single mode has one shared catalog already:
    the entry itself, 404 when there is none."""
    if not _tabled(request):
        entry = _get(_read(request), name)
        response.headers["ETag"] = etag(entry)
        return _item(entry)
    principal = request.state.principal
    writer: Writer = request.app.state.writer

    def published(conn: Connection) -> Entry:
        mine = _row(conn, principal.id, name)
        if mine is None:
            raise not_found(f"no personal catalog entry {name[:64]!r}")
        if _row(conn, None, name) is not None:
            raise Problem(
                409,
                "catalog-entry-exists",
                "Catalog entry exists",
                f"A shared catalog entry named {name} exists.",
            )
        shared_id = new_id("cat")
        conn.execute(
            insert(catalog_entries).values(
                id=shared_id,
                owner_principal_id=None,
                name=name,
                body=mine.body,
                published_by=None if principal.single else principal.id,
                published_at=datetime.now(UTC),
                created_at=datetime.now(UTC),
            )
        )
        # the audit row names the entry, never its body: a field could hold a secret
        audit.record(
            conn, principal.id, "catalog.published", ("catalog_entry", shared_id), {"name": name}
        )
        log.info("catalog publish %s: shared by %s", name, principal.id)
        return Entry.model_validate(dict(mine.body))

    entry = writer.submit(published).result()
    response.headers["ETag"] = etag(entry)
    return _item(entry)


def descriptor_for(request: Request, name: str, location: str) -> Descriptor | None:
    """The inputs descriptor of the caller's catalog entry `name` (inputs K), when that entry
    names `location`; None when there is none, or it cannot be read: inspect never fails on it."""
    try:
        if not _tabled(request):
            entry: Entry | None = next((e for e in _read(request).entries if e.name == name), None)
        else:
            with request.app.state.writer.engine.connect() as conn:
                row = _resolve(conn, request, name)
            entry = None if row is None else _entry(row)
    except (Problem, Stalled, ValueError):
        return None
    if entry is None or entry.inputs is None or entry.location != location:
        return None
    try:
        return parse_descriptor(entry.inputs)
    except ValueError:
        return None

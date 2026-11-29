"""What the `spectio` CLI asks of the server package: the database directory, the rows of a
new install, and doctor's database checks.

The CLI imports this module only, and only inside the commands that need it, so `spectio`
alone still runs (architecture §6); the import-linter contracts name these edges.
"""

import os
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import Connection, delete, insert, select, update
from sqlalchemy.exc import SQLAlchemyError

from spectio_server.ids import new_id
from spectio_server.store.db import (
    DB_FILE,
    MOUNTINFO,
    NETWORK_FS,
    UnsafeDatabase,
    _owner,
    _private_dir,
    check_sqlite_version,
    checked_db_dir,
    default_db_dir,
    fs_type,
    open_db,
    preferred_db_dir,
)
from spectio_server.store.schema import (
    environments,
    principals,
    projects,
    runners,
    sessions,
    users,
)
from spectio_server.store.writer import Writer

__all__ = [
    "UnsafeDatabase",
    "db_checks",
    "default_db_dir",
    "ensure_tenancy",
    "init_store",
    "preferred_db_dir",
    "revoke_all_sessions",
]


def init_store(db_dir: Path, *, user: str, kind: str, config: dict[str, Any], version: str) -> bool:
    """The rows of P1 Assumption 18: the user's principal, project `default`, one environment
    (`kind`, `config`) and its runner. Run again, it updates the environment and adds nothing.
    True when the rows were created."""
    engine, _ = open_db(db_dir)
    writer = Writer(engine)
    try:
        return writer.submit(
            lambda conn: ensure_tenancy(conn, user, kind, config, version)
        ).result()
    finally:
        writer.close()
        engine.dispose()


def revoke_all_sessions(db_dir: Path) -> int:
    """Delete every browser session of the database in `db_dir` (`spectio logout --all`): the
    number deleted. It opens the database itself, so it works with the server running (its next
    request finds no session) or stopped. A directory with no database holds no session and gets
    none."""
    db_dir = checked_db_dir(db_dir)
    if not (db_dir / DB_FILE).exists():
        return 0
    try:
        engine, _ = open_db(db_dir)
        writer = Writer(engine)
        try:
            return writer.submit(lambda conn: conn.execute(delete(sessions)).rowcount).result()
        finally:
            writer.close()
            engine.dispose()
    except (SQLAlchemyError, sqlite3.DatabaseError) as exc:
        raise UnsafeDatabase(f"the sessions in {db_dir} could not be deleted: {exc}") from exc


def ensure_tenancy(
    conn: Connection, user: str, kind: str, config: dict[str, Any], version: str
) -> bool:
    """The rows of a new install; then, at each start, the server's built-in environment row,
    found by its name (`kind`, the built-in of the server's kind), never "the oldest row": a
    re-init to the other kind adds that one's row and changes no other (FU-P3-86a). No run reads
    these rows for its executor: its own `runs.environment` does (api §5.4)."""
    found = conn.execute(select(environments.c.id).where(environments.c.name == kind)).scalar()
    if found is not None:
        conn.execute(
            update(environments).where(environments.c.id == found).values(kind=kind, config=config)
        )
        return False
    now = datetime.now(UTC)
    tenancy = conn.execute(
        select(projects.c.owning_group_id, projects.c.created_by).order_by(projects.c.created_at)
    ).first()
    if tenancy is None:
        usr, grp = new_id("usr"), new_id("grp")
        # The first principal names itself as creator; there is no `system` row to name.
        conn.execute(
            insert(principals).values(
                id=usr, kind="user", display_name=user, created_at=now, created_by=usr
            )
        )
        # Its `users` row (P4 §1): the implicit user of single mode, an instance admin.
        conn.execute(insert(users).values(principal_id=usr, instance_role="admin", created_at=now))
        conn.execute(
            insert(projects).values(
                id=new_id("prj"),
                owning_group_id=grp,
                name="default",
                created_at=now,
                created_by=usr,
            )
        )
    else:  # the tenancy exists: only this built-in's row is new
        grp, usr = tenancy
    mine = {"created_at": now, "created_by": usr}
    env = new_id("env")
    conn.execute(
        insert(environments).values(
            id=env, owning_group_id=grp, name=kind, kind=kind, config=config, **mine
        )
    )
    if tenancy is None:
        conn.execute(
            insert(runners).values(
                id=new_id("rnr"),
                environment_id=env,
                principal_id=usr,
                version=version,
                owner_principal_id=usr,  # its owner in multi-user mode (P4 §4)
                **mine,
            )
        )
    return tenancy is None


def db_checks(
    db_dir: Path, mountinfo: Path | None = None, *, fallback: bool = False
) -> list[tuple[str, str, str]]:
    """`(status, check, detail)` for the SQLite library and the database directory: the
    network-file-system and 0700 checks (architecture §7.2), or a warning when it is missing,
    since the next start rebuilds it (P1 Assumption 21). `fallback`: `db_dir` is the default,
    so a squatted one is a warning, since the next start uses a `mkdtemp` directory (§15.3)."""
    found = []
    try:
        check_sqlite_version(sqlite3.sqlite_version)
        found.append(("ok", "sqlite", sqlite3.sqlite_version))
    except UnsafeDatabase as exc:
        found.append(("fail", "sqlite", str(exc)))
    if not db_dir.exists() and not db_dir.is_symlink():
        found.append(("warn", "db_dir", f"{db_dir} is missing: the next start rebuilds it"))
        return found
    private, owner = _private_dir(db_dir, os.getuid())
    if not private:
        who = f"(owner {_owner(owner)})"
        found.append(
            (
                "warn",
                "db_dir",
                f"{db_dir} is not a private directory of this user {who}: "
                "the next start uses a mkdtemp directory",
            )
            if fallback
            else (
                "fail",
                "db_dir",
                f"{db_dir} must be a directory of this user with mode 0700 {who}",
            )
        )
        return found
    try:
        kind = fs_type(db_dir, mountinfo or MOUNTINFO)
    except UnsafeDatabase as exc:
        found.append(("fail", "db_dir", str(exc)))
        return found
    if kind in NETWORK_FS:
        found.append(
            (
                "fail",
                "db_dir",
                f"{db_dir} is on a {kind} file system, where SQLite is unsafe: "
                "choose a node-local directory with spectio init --db-dir",
            )
        )
    else:
        found.append(("ok", "db_dir", f"{db_dir} ({kind}, 0700)"))
    return found

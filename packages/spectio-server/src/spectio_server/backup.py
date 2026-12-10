"""`spectio admin backup` and `spectio admin restore` (P4 plan §6, "Backup" and "Restore, tested").

A backup is one consistent copy of the live database, made with the SQLite online backup API
(the server keeps serving), then checked with `PRAGMA integrity_check`. It is a `spectio-<UTC
stamp>.db` file and a `.json` beside it with the Alembic revision, the SHA-256 and the size. The
audit log is a table of the file, so it is in the copy. Retention keeps the newest backup of each
of the last 14 days and of each of the last 8 ISO weeks (`retention`: an overlay can change both).

A restore refuses a backup whose checksum, integrity or revision does not hold (the revision
must be one this release's migrations know: a database written by newer code is not served by
older code), refuses to run while a server holds `serve.lock`, keeps the database it replaces
as `spectio.db.before-restore`, removes the stale WAL files and puts the copy back in WAL mode
(a backup is a single file in rollback-journal mode, readable from a read-only volume).
Nothing here opens the store through `open_db`: the next start does that, and migrates a
backup from an older revision.
"""

import fcntl
import hashlib
import json
import logging
import os
import sqlite3
import tempfile
from collections.abc import Mapping
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory

from spectio_server.store.db import DB_FILE, check_sqlite_version

KEEP_DAILY = 14
KEEP_WEEKLY = 8
STAMP = "%Y%m%dT%H%M%SZ"
PREFIX = "spectio-"
BEFORE_RESTORE = f"{DB_FILE}.before-restore"
LOCK = "serve.lock"
log = logging.getLogger(__name__)


class BackupError(Exception):
    """A backup or restore that cannot go on; the message says why."""


@dataclass(frozen=True)
class Backup:
    path: Path
    revision: str
    sha256: str
    size: int


def _known_revisions() -> set[str]:
    config = Config()
    config.set_main_option("script_location", "spectio_server:migrations")
    return {r.revision for r in ScriptDirectory.from_config(config).walk_revisions()}


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _check(path: Path) -> str:
    """The Alembic revision of the database file `path`, after an integrity check."""
    try:
        with closing(sqlite3.connect(f"file:{path}?mode=ro&immutable=1", uri=True)) as conn:
            result = [row[0] for row in conn.execute("PRAGMA integrity_check")]
            if result != ["ok"]:
                raise BackupError(f"{path.name} fails integrity_check: {result[:3]}")
            row = conn.execute("SELECT version_num FROM alembic_version").fetchone()
    except sqlite3.Error as exc:
        raise BackupError(f"{path.name} is not a Spectio database: {exc}") from exc
    if row is None:
        raise BackupError(f"{path.name} has no Alembic revision")
    return str(row[0])


def _clear(path: Path, *tables: str) -> None:
    """Delete every row of the given tables of the database file `path` (those that exist)."""
    with closing(sqlite3.connect(path)) as conn:
        for table in tables:
            if conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)
            ).fetchone():
                conn.execute(f"DELETE FROM {table}")  # noqa: S608 - fixed names from this module
        conn.commit()


def backup(db_dir: Path, dest: Path, now: datetime | None = None) -> Backup:
    """Copy `db_dir/spectio.db` into `dest` and apply the retention."""
    check_sqlite_version(sqlite3.sqlite_version)
    source = db_dir / DB_FILE
    if not source.is_file():
        raise BackupError(f"no database at {source}")
    now = now or datetime.now(UTC)
    dest.mkdir(mode=0o700, parents=True, exist_ok=True)
    final = dest / f"{PREFIX}{now.strftime(STAMP)}.db"
    fd, tmp_name = tempfile.mkstemp(prefix=".partial-", suffix=".db", dir=dest)  # mode 0600
    os.close(fd)
    tmp = Path(tmp_name)
    try:
        with (
            closing(sqlite3.connect(f"file:{source}?mode=ro", uri=True, timeout=30)) as src,
            closing(sqlite3.connect(tmp)) as dst,
        ):
            src.backup(dst)
            dst.execute(
                "PRAGMA journal_mode=DELETE"
            )  # the copy is one file: no -wal or -shm to read it
        # sign-ins in flight hold the nonce and the PKCE verifier in clear: never in a backup
        _clear(tmp, "oidc_logins")
        revision = _check(tmp)
        digest = _sha256(tmp)
        size = tmp.stat().st_size
        os.replace(tmp, final)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
    meta = {"revision": revision, "sha256": digest, "size": size, "created": now.isoformat()}
    side = final.with_suffix(".json")
    side.write_text(json.dumps(meta, indent=2) + "\n")
    side.chmod(0o600)
    prune(dest, *retention(os.environ))
    return Backup(final, revision, digest, size)


def retention(env: Mapping[str, str]) -> tuple[int, int]:
    """`SPECTIO_BACKUP_KEEP_DAILY` and `SPECTIO_BACKUP_KEEP_WEEKLY` (T5: 7 and 0 on dev-internal),
    else KEEP_DAILY and KEEP_WEEKLY; the newest backup always stays."""
    try:
        daily = int(env.get("SPECTIO_BACKUP_KEEP_DAILY") or KEEP_DAILY)
        weekly = int(env.get("SPECTIO_BACKUP_KEEP_WEEKLY") or KEEP_WEEKLY)
    except ValueError:
        raise BackupError("SPECTIO_BACKUP_KEEP_DAILY and _WEEKLY must be whole numbers") from None
    return max(daily, 1), max(weekly, 0)


def prune(dest: Path, daily: int = KEEP_DAILY, weekly: int = KEEP_WEEKLY) -> list[Path]:
    """Delete the backups outside the retention; the files removed."""
    files = sorted(dest.glob(f"{PREFIX}*.db"), reverse=True)  # newest first: the stamp sorts
    keep: set[Path] = set()
    days: set[str] = set()
    weeks: set[tuple[int, int]] = set()
    for file in files:
        stamp = datetime.strptime(file.stem[len(PREFIX) :], STAMP)
        day, week = file.stem[len(PREFIX) : len(PREFIX) + 8], stamp.isocalendar()[:2]
        if day not in days and len(days) < daily:
            days.add(day)
            keep.add(file)
        if week not in weeks and len(weeks) < weekly:
            weeks.add(week)
            keep.add(file)
    gone = [f for f in files if f not in keep]
    for file in gone:
        file.unlink()
        file.with_suffix(".json").unlink(missing_ok=True)
    return gone


def restore(file: Path, db_dir: Path) -> Backup:
    """Replace `db_dir/spectio.db` with the backup `file`, after the checks."""
    side = file.with_suffix(".json")
    try:
        meta = json.loads(side.read_text())
    except (OSError, ValueError) as exc:
        raise BackupError(f"{side} is missing or unreadable: {exc}") from exc
    if _sha256(file) != meta.get("sha256"):
        raise BackupError(f"{file.name} does not match the SHA-256 in {side.name}")
    revision = _check(file)
    if revision not in _known_revisions():
        raise BackupError(
            f"{file.name} is at revision {revision}, which this release does not know: "
            "it is newer than the code; restore with the release that made it"
        )
    check_sqlite_version(sqlite3.sqlite_version)
    try:
        lock = os.open(db_dir / LOCK, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600)
    except OSError as exc:
        raise BackupError(f"{db_dir} cannot be opened: {exc}") from exc
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise BackupError(
                f"a server holds {db_dir / LOCK}: stop it (scale the Deployment to zero) first"
            ) from None
        target = db_dir / DB_FILE
        fd, tmp_name = tempfile.mkstemp(prefix=".restore-", dir=db_dir)  # mode 0600
        tmp = Path(tmp_name)
        try:
            with os.fdopen(fd, "wb") as out, file.open("rb") as src:
                while chunk := src.read(1 << 20):
                    out.write(chunk)
                out.flush()
                os.fsync(out.fileno())
            with closing(
                sqlite3.connect(tmp)
            ) as conn:  # the store's mode (open_db sets it only on an empty file)
                if conn.execute("PRAGMA journal_mode=WAL").fetchone()[0] != "wal":
                    raise BackupError("the restored database cannot be put in WAL mode")
            # sessions revoked since the backup must not come back; in-flight sign-ins are stale
            _clear(tmp, "sessions", "oidc_logins")
            if target.exists():
                os.replace(target, db_dir / BEFORE_RESTORE)
            for suffix in ("-wal", "-shm"):  # the old database's, never the new one's
                Path(f"{target}{suffix}").unlink(missing_ok=True)
            os.replace(tmp, target)
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
    finally:
        os.close(lock)
    log.warning(
        "restore: all sessions were cleared, users sign in again; revocations made after the "
        "backup (users disabled, runner credentials revoked) must be applied again"
    )
    return Backup(file, revision, meta["sha256"], int(meta.get("size", 0)))

"""`spectio admin backup` and `restore` (P4 plan §6): an online copy that checks out, the
retention, and a restore that refuses a bad checksum, a newer revision and a running server."""

import json
import os
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import Connection, text

from spectio.config import Settings
from spectio_server import backup
from spectio_server.store.writer import Writer


def _count(writer: Writer) -> int:
    with writer.engine.connect() as conn:
        return int(conn.execute(text("SELECT count(*) FROM projects")).scalar_one())


def test_backup_then_restore_brings_a_deleted_row_back(
    settings: Settings, writer: Writer, tmp_path: Path
) -> None:
    assert settings.db_dir is not None
    before = _count(writer)
    done = backup.backup(settings.db_dir, tmp_path / "bk")
    assert done.path.stat().st_mode & 0o077 == 0
    assert json.loads(done.path.with_suffix(".json").read_text())["revision"] == done.revision
    writer.submit(lambda c: c.execute(text("DELETE FROM projects"))).result()
    writer.close()
    writer.engine.dispose()
    assert backup.restore(done.path, settings.db_dir).revision == done.revision
    assert (settings.db_dir / backup.BEFORE_RESTORE).is_file()
    from spectio_server.store.db import open_db

    engine, new = open_db(settings.db_dir)
    with engine.connect() as conn:
        assert conn.execute(text("PRAGMA journal_mode")).scalar_one() == "wal"
        assert conn.execute(text("SELECT count(*) FROM projects")).scalar_one() == before
    engine.dispose()
    assert not new


def test_a_backup_has_no_sign_ins_in_flight_and_a_restore_no_sessions(
    settings: Settings, writer: Writer, tmp_path: Path
) -> None:
    import sqlite3

    assert settings.db_dir is not None
    now = "2026-11-30 08:00:00.000000"

    def seed(conn: Connection) -> None:
        conn.execute(
            text(
                "INSERT INTO sessions (id, digest, created_at, last_seen_at) "
                "VALUES (:i, :d, :n, :n)"
            ),
            {"i": "s1", "d": b"x" * 32, "n": now},
        )
        conn.execute(
            text(
                "INSERT INTO oidc_logins (id, provider, nonce, code_verifier, return_to, browser, "
                "created_at) VALUES ('o1', 'dex', 'nonce', 'verifier', '/', 'b', :n)"
            ),
            {"n": now},
        )

    writer.submit(seed).result()
    done = backup.backup(settings.db_dir, tmp_path / "bk")

    def count(path: Path, table: str) -> int:
        with sqlite3.connect(path) as conn:
            sql = f"SELECT count(*) FROM {table}"  # noqa: S608
            return int(conn.execute(sql).fetchone()[0])

    assert count(done.path, "oidc_logins") == 0
    assert count(done.path, "sessions") == 1  # the sessions stay in the file; restore clears them
    writer.close()
    writer.engine.dispose()
    backup.restore(done.path, settings.db_dir)
    assert count(settings.db_dir / "spectio.db", "sessions") == 0
    assert count(settings.db_dir / "spectio.db", "oidc_logins") == 0


def test_restore_refuses_a_changed_file_and_a_newer_revision(
    settings: Settings, writer: Writer, tmp_path: Path
) -> None:
    assert settings.db_dir is not None
    done = backup.backup(settings.db_dir, tmp_path / "bk")
    side = done.path.with_suffix(".json")
    meta = json.loads(side.read_text())
    side.write_text(json.dumps({**meta, "sha256": "0" * 64}))
    with pytest.raises(backup.BackupError, match="SHA-256"):
        backup.restore(done.path, settings.db_dir)
    side.write_text(json.dumps(meta))
    import sqlite3

    with sqlite3.connect(done.path) as conn:
        conn.execute("UPDATE alembic_version SET version_num = '9999_from_the_future'")
    meta["sha256"] = backup._sha256(done.path)
    side.write_text(json.dumps(meta))
    with pytest.raises(backup.BackupError, match="newer than the code"):
        backup.restore(done.path, settings.db_dir)


def test_restore_refuses_while_a_server_holds_the_lock(
    settings: Settings, writer: Writer, tmp_path: Path
) -> None:
    import fcntl

    assert settings.db_dir is not None
    done = backup.backup(settings.db_dir, tmp_path / "bk")
    fd = os.open(settings.db_dir / backup.LOCK, os.O_RDWR | os.O_CREAT, 0o600)
    fcntl.flock(fd, fcntl.LOCK_EX)
    try:
        with pytest.raises(backup.BackupError, match="holds"):
            backup.restore(done.path, settings.db_dir)
    finally:
        os.close(fd)


def test_retention_keeps_14_days_and_8_weeks(tmp_path: Path) -> None:
    start = datetime(2026, 1, 1, 3, tzinfo=UTC)
    for i in range(120):  # one a day, and a second one on some days
        for hour in (0, 5) if i % 10 == 0 else (0,):
            name = (start + timedelta(days=i, hours=hour)).strftime(backup.STAMP)
            (tmp_path / f"spectio-{name}.db").write_bytes(b"")
            (tmp_path / f"spectio-{name}.json").write_text("{}")
    gone = backup.prune(tmp_path)
    kept = sorted(tmp_path.glob("spectio-*.db"))
    assert gone and 14 <= len(kept) <= 22
    assert kept[-1].name.startswith("spectio-20260430")  # the newest day stays
    assert len(list(tmp_path.glob("*.json"))) == len(kept)


def test_retention_from_the_environment_keeps_7_copies(tmp_path: Path) -> None:
    """T5 site instances: SPECTIO_BACKUP_KEEP_DAILY=7 and _WEEKLY=0 keep the last 7 days."""
    assert backup.retention({}) == (backup.KEEP_DAILY, backup.KEEP_WEEKLY)
    daily, weekly = backup.retention(
        {"SPECTIO_BACKUP_KEEP_DAILY": "7", "SPECTIO_BACKUP_KEEP_WEEKLY": "0"}
    )
    start = datetime(2026, 1, 1, 3, tzinfo=UTC)
    for i in range(30):
        (tmp_path / f"spectio-{(start + timedelta(days=i)).strftime(backup.STAMP)}.db").write_bytes(
            b""
        )
    backup.prune(tmp_path, daily, weekly)
    kept = sorted(tmp_path.glob("spectio-*.db"))
    assert len(kept) == 7 and kept[-1].name.startswith("spectio-20260130")
    with pytest.raises(backup.BackupError):
        backup.retention({"SPECTIO_BACKUP_KEEP_DAILY": "seven"})

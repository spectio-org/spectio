"""`spectio admin backup` and `spectio admin restore` (P4 plan §6): the CLI side of
`spectio_server.backup`."""

from pathlib import Path

import typer

from spectio.config import Settings


def run_admin(action: str, path: Path) -> int:
    try:
        settings = Settings()
    except ValueError as exc:  # a bad spectio.toml or SPECTIO_* value
        typer.echo(f"spectio admin: {exc}", err=True)
        return 2
    try:
        from spectio_server import backup
        from spectio_server.store.db import UnsafeDatabase, checked_db_dir, default_db_dir
    except ImportError:
        typer.echo(
            "spectio admin: the server package is missing: install spectio[server]", err=True
        )
        return 2
    try:
        db_dir = checked_db_dir(settings.db_dir or default_db_dir(fixed=True))
        if action == "backup":
            done = backup.backup(db_dir, path)
            typer.echo(f"backup {done.path} revision {done.revision} sha256 {done.sha256}")
        else:
            done = backup.restore(path, db_dir)
            typer.echo(f"restored {done.path} (revision {done.revision}) into {db_dir}")
    except (backup.BackupError, UnsafeDatabase) as exc:
        typer.echo(f"spectio admin {action}: {exc}", err=True)
        return 2
    return 0

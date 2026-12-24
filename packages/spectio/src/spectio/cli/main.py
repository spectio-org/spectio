"""The `spectio` command (cli-and-shared-libraries.md §2)."""

import math
from importlib.metadata import version
from pathlib import Path
from typing import Annotated

import typer

from spectio.check import SOFTWARE
from spectio.check import run as run_check
from spectio.cli.admin import run_admin
from spectio.cli.doctor import run_doctor
from spectio.cli.init import run_init
from spectio.cli.login import run_login, run_logout
from spectio.cli.open import run_open
from spectio.cli.runner import run_connect
from spectio.cli.serve import DETACH_WAIT_S, run_detach, run_serve
from spectio.config import Settings

app = typer.Typer(no_args_is_help=True, add_completion=False)

Opt = typer.Option

runner_app = typer.Typer(no_args_is_help=True, add_completion=False, help="This node's runner.")
app.add_typer(runner_app, name="runner")
admin_app = typer.Typer(no_args_is_help=True, add_completion=False, help="Operate the server.")
app.add_typer(admin_app, name="admin")


def _print_version(value: bool) -> None:
    if value:
        typer.echo(f"spectio {version('spectio')}")
        raise typer.Exit


@app.callback()
def main(
    _version: Annotated[
        bool | None,
        Opt("--version", callback=_print_version, is_eager=True, help="Print the version"),
    ] = None,
) -> None:
    """Spectio: launch and monitor Nextflow and Snakemake runs."""


@app.command()
def init(
    data_dir: Annotated[Path | None, Opt(help="Default ~/.spectio")] = None,
    db_dir: Annotated[Path | None, Opt(help="Node-local; default $TMPDIR/spectio-<uid>")] = None,
    runs_root: Annotated[Path | None, Opt(help="Shared; default ~/spectio-runs")] = None,
    port: Annotated[int | None, Opt(help="Default 8080, or a free port")] = None,
    local: Annotated[bool, Opt("--local", help="One Linux machine, no scheduler")] = False,
    partition: Annotated[str | None, Opt(help="SLURM partition of the engines' jobs")] = None,
    account: Annotated[str | None, Opt(help="SLURM account of the engines' jobs")] = None,
    nextflow: Annotated[str | None, Opt(help="Command that runs Nextflow")] = None,
    snakemake: Annotated[str | None, Opt(help="Command that runs Snakemake")] = None,
) -> None:
    """Create the data directory, spectio.toml, project "default" and its environment."""
    raise typer.Exit(
        run_init(
            local,
            data_dir=data_dir,
            db_dir=db_dir,
            runs_root=runs_root,
            port=port,
            partition=partition,
            account=account,
            nextflow=nextflow,
            snakemake=snakemake,
        )
    )


@app.command()
def check(
    location: Annotated[str, typer.Argument(help="A pipeline directory, owner/repo or a Git URL")],
    rev: Annotated[str | None, Opt(help="A tag, a branch or a commit")] = None,
    software: Annotated[str, Opt(help=f"One of {', '.join(SOFTWARE)}")] = "apptainer",
    profile: Annotated[str, Opt(help="The launch profile ('' for none)")] = "test",
    engine_version: Annotated[
        str | None, Opt(help="The engine the site runs, e.g. 26.10.4")
    ] = None,
    main_script: Annotated[
        str | None, Opt(help="The entry script: a path inside the pipeline")
    ] = None,
    as_json: Annotated[bool, Opt("--json", help="The report as one JSON object")] = False,
) -> None:
    """What a pipeline offers and what Spectio adds; exit 0, 20 (overlay) or 21 (unsupported)."""
    if software not in SOFTWARE:
        raise typer.BadParameter(
            f"{software!r} is not one of {', '.join(SOFTWARE)}", param_hint="--software"
        )
    raise typer.Exit(
        run_check(location, rev, software, profile, engine_version, as_json, main_script)
    )


@app.command()
def doctor(
    clean_caches: Annotated[
        bool,
        Opt(
            "--clean-caches",
            help="First remove images and conda environments unused for 30 days, then the"
            " least recently used until the caches are under cache_cap_gb",
        ),
    ] = False,
) -> None:
    """Check this machine for Spectio: one ok, warn or fail line per check."""
    try:
        settings = Settings()
    except ValueError as exc:  # a bad spectio.toml or SPECTIO_* value
        typer.echo(f"fail config {exc}")
        raise typer.Exit(1) from exc
    raise typer.Exit(run_doctor(settings, clean_caches=clean_caches))


@app.command()
def serve(
    force: Annotated[
        bool, Opt("--force", help="Start even if server.json names a server on another node")
    ] = False,
    detach: Annotated[
        bool, Opt("--detach", help="Run it in the tmux session spectio-server; print the link")
    ] = False,
    wait: Annotated[
        float,
        Opt(
            "--wait", min=0, max=3600, help="--detach: seconds to wait for the link (exit 3 after)"
        ),
    ] = DETACH_WAIT_S,
    no_link: Annotated[bool, Opt("--no-link", hidden=True)] = False,  # spectio open's start
    pane: Annotated[bool, Opt("--pane", hidden=True)] = False,  # the pane --detach starts
) -> None:
    """Start the server on 127.0.0.1, at the port spectio init recorded.

    Exit codes: 0, it served and stopped (with --detach, a link was printed); 2, refused;
    3, --detach started it but got no link in time: it is still starting."""
    if not math.isfinite(wait):  # nan passes the range, and no deadline would pass
        raise typer.BadParameter("must be a number of seconds", param_hint="'--wait'")
    if not detach and (wait != DETACH_WAIT_S or no_link):
        raise typer.BadParameter("only with --detach", param_hint="'--wait' or '--no-link'")
    if detach and not pane:
        raise typer.Exit(run_detach(force, wait, not no_link))
    raise typer.Exit(run_serve(force, pane))


@app.command()
def login(
    print_link: Annotated[
        bool, Opt("--print-link", help="Print a new link to the server of this node")
    ] = False,
    as_json: Annotated[bool, Opt("--json", help="One line for spectio open: the ticket")] = False,
) -> None:
    """Get a new single-use token link from the running server (valid 15 minutes)."""
    raise typer.Exit(run_login(print_link, as_json))


@app.command()
def logout(
    all_sessions: Annotated[
        bool, Opt("--all", help="Sign out every browser session of this node's server")
    ] = False,
) -> None:
    """Revoke browser sessions: after it, each browser needs a new link."""
    raise typer.Exit(run_logout(all_sessions))


@app.command("open")
def open_(
    host: Annotated[str, typer.Argument(help="The cluster, as ssh names it")],
    node: Annotated[
        str | None, Opt(help="Login node for a first start; overrides server.json")
    ] = None,
    remote_cmd: Annotated[
        str | None, Opt(help="Shell text that runs spectio there, e.g. a full path")
    ] = None,
    local_port: Annotated[
        int | None, Opt(help="Laptop end of the tunnel; default a free port")
    ] = None,
    no_browser: Annotated[bool, Opt("--no-browser", help="Print the link only")] = False,
) -> None:
    """On the laptop: open your server on a cluster login node, through an SSH tunnel."""
    raise typer.Exit(run_open(host, node, remote_cmd, local_port, not no_browser))


@runner_app.command("connect")
def runner_connect(
    server: Annotated[str, typer.Argument(help="The central server, https://<host>")],
) -> None:
    """Bind this runner to your account on a central server and serve it over HTTPS. The
    one-time token from Profile is read from SPECTIO_RUNNER_TOKEN, else asked for (hidden)
    when no credential is stored; it is never an argument."""
    try:
        settings = Settings()
    except ValueError as exc:  # a bad spectio.toml or SPECTIO_* value
        typer.echo(f"fail config {exc}")
        raise typer.Exit(1) from exc
    raise typer.Exit(run_connect(server, settings))


@admin_app.command("backup")
def admin_backup(
    to: Annotated[Path, Opt("--to", help="Directory that receives spectio-<stamp>.db")],
) -> None:
    """Copy the live database (SQLite online backup, integrity-checked, with its revision and
    SHA-256 beside it); keeps the newest of each of 14 days and 8 weeks."""
    raise typer.Exit(run_admin("backup", to))


@admin_app.command("restore")
def admin_restore(
    file: Annotated[Path, typer.Argument(help="A spectio-<stamp>.db made by admin backup")],
) -> None:
    """Replace the database with a backup, after the checks; the server must be stopped."""
    raise typer.Exit(run_admin("restore", file))

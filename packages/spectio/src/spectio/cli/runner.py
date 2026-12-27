"""`spectio runner connect` (P4 plan §3; T5 Lot 3): bind this login-node runner to one user of a
central server, then serve its commands and file reads over the outgoing channel
(`spectio.runner.channel`). The token comes from "Connect a runner" in the user's Profile: one
use, 15 minutes. It is read from `SPECTIO_RUNNER_TOKEN` or a hidden prompt (stdin when it is
not a terminal), never from argv, where `ps` would show it. With none and a credential kept by
the last connect, that credential is used again. A runner with no `[runner] allowed_locations`
gets the default one in its `spectio.toml`: the launches a server sends stay inside it."""

import getpass
import logging
import os
import signal
import sys
import threading
from functools import partial
from importlib.metadata import version

import typer

from spectio import cluster
from spectio.computes import runner_view
from spectio.config import Settings, default_allowed_locations, write_config
from spectio.runner import channel
from spectio.runner.depictio import Sends
from spectio.runner.engines import NF_SPECTIO_DIR, bridge_dir
from spectio.runner.local import LocalLauncher
from spectio.runner.loop import RunnerLoop
from spectio.runner.tmux import TmuxLauncher

LOGIN_SHELL_TIMEOUT_S = 180  # of the engine checks, unless the user has set the variable


def run_connect(server: str, settings: Settings) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    # a cluster login node can take over 100 s for `nextflow -version` (measured on one, 2026-12-26)
    os.environ.setdefault("SPECTIO_LOGIN_SHELL_TIMEOUT", str(LOGIN_SHELL_TIMEOUT_S))
    token = os.environ.get("SPECTIO_RUNNER_TOKEN") or None
    try:  # before the token is spent: a first launch needs the runs root (pilot rehearsal)
        settings.runs_root.mkdir(mode=0o700, exist_ok=True)
    except OSError as exc:
        typer.echo(f"refused: the runs root {settings.runs_root} cannot be made: {exc}")
        return 2
    try:
        if token is None and channel.load(settings.data_dir) is None:
            token = getpass.getpass("Registration token (from Profile): ").strip() or None
        if token is not None:
            record = channel.connect(server, token, settings.data_dir, version("spectio"))
            typer.echo(f"connected as runner {record['runner_id']} to {record['server']}")
        else:
            stored = channel.load(settings.data_dir)
            origin = channel.check_server(server)
            if stored is None or stored["server"] != origin:
                typer.echo(
                    f"no credential for {origin}: set SPECTIO_RUNNER_TOKEN (from your Profile)"
                )
                return 2
            record = stored
    except channel.ChannelError as exc:
        typer.echo(f"refused: {exc}")
        return 2
    if sys.platform != "linux":
        typer.echo("warning: a runner needs Linux (/proc): here a launch stays queued")
    if not (bridge_dir() / NF_SPECTIO_DIR).is_dir():
        typer.echo(
            f"warning: no engine plugins in {bridge_dir()}: runs will fail. Reinstall with "
            "Java and Nextflow on the PATH"
        )
    if settings.runner.allowed_locations is None:
        settings.runner.allowed_locations = default_allowed_locations()
        write_config(settings)
        typer.echo(f"[runner] allowed_locations written: {settings.runner.allowed_locations}")
    sink = channel.ChannelSink(
        channel.Http(record["server"], record["credential"]),
        settings.runs_root,
        settings.runner.allowed_locations,
        Sends(settings.depictio, settings.data_dir),
        partial(runner_view, settings),
        partial(cluster.runner_view, cluster.Facts(settings), settings.runs_root),
    )
    launcher = LocalLauncher() if settings.executor == "local" else TmuxLauncher()
    loop = RunnerLoop(sink, launcher, settings, tick_s=settings.runner.spool_s)
    stop = threading.Event()
    poller = threading.Thread(target=sink.poll_loop, args=(stop,), name="spectio-channel")
    poller.daemon = True
    poller.start()
    for ended in (signal.SIGTERM, signal.SIGHUP):  # as Ctrl-C: a send leaves nothing behind
        signal.signal(ended, signal.default_int_handler)
    try:
        loop.run(stop)
    except KeyboardInterrupt:
        stop.set()
    finally:
        sink.sends.close()
    return 0

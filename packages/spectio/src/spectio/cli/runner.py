"""`spectio runner connect` (P4 plan §3; T5 Lot 3): bind this login-node runner to one user of a
central server, then serve its commands and file reads over the outgoing channel
(`spectio.runner.channel`). The token comes from "Connect a runner" in the user's Profile: one
use, 15 minutes. Without `--token` the credential kept by the last connect is used again."""

import logging
import threading
from importlib.metadata import version

import typer

from spectio.config import Settings
from spectio.runner import channel
from spectio.runner.local import LocalLauncher
from spectio.runner.loop import RunnerLoop
from spectio.runner.tmux import TmuxLauncher


def run_connect(server: str, token: str | None, settings: Settings) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    try:
        if token is not None:
            record = channel.connect(server, token, settings.data_dir, version("spectio"))
            typer.echo(f"connected as runner {record['runner_id']} to {record['server']}")
        else:
            stored = channel.load(settings.data_dir)
            origin = channel.check_server(server)
            if stored is None or stored["server"] != origin:
                typer.echo(f"no credential for {origin}: pass --token from your Profile")
                return 2
            record = stored
    except channel.ChannelError as exc:
        typer.echo(f"refused: {exc}")
        return 2
    sink = channel.ChannelSink(
        channel.Http(record["server"], record["credential"]), settings.runs_root
    )
    launcher = LocalLauncher() if settings.executor == "local" else TmuxLauncher()
    loop = RunnerLoop(sink, launcher, settings, tick_s=settings.runner.spool_s)
    stop = threading.Event()
    poller = threading.Thread(target=sink.poll_loop, args=(stop,), name="spectio-channel")
    poller.daemon = True
    poller.start()
    try:
        loop.run(stop)
    except KeyboardInterrupt:
        stop.set()
    return 0

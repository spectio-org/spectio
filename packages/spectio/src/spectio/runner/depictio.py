"""Run `depictio-cli ingest` on a run's results (api §13.3), on the machine that holds them: the
server's own in single mode, the login node of the run's owner in central mode, where `Sends`
runs it in a thread and the server asks how it goes.
"""

import contextlib
import json
import logging
import os
import shutil
import signal
import subprocess
import tempfile
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

from spectio.config import DepictioOpts
from spectio.refs import ExternalRef
from spectio.text import strip_escapes

log = logging.getLogger(__name__)
MAX_RESULT = 1024 * 1024
TAIL = 600  # characters of a failure that the person reads
OUTPUT = 32 * 1024
PREFIX = "depictio-send-"
_running: set[subprocess.Popen[bytes]] = set()


class Failed(Exception):
    """The send did not end with a dashboard; the message is what the person reads."""


def _env(config: Path | None) -> dict[str, str]:
    """This process's environment without Spectio's own settings and secrets; with `config`, the
    account it names and no other."""
    dropped = ("SPECTIO_",) if config is None else ("SPECTIO_", "DEPICTIO_CLI_")
    kept = {k: v for k, v in os.environ.items() if not k.startswith(dropped)}
    if config is not None:
        kept["DEPICTIO_CLI_CONFIG_PATH"] = str(config)
    return {**kept, "NO_COLOR": "1", "TERM": "dumb", "COLUMNS": "200"}


def _run(argv: list[str], timeout_s: float, config: Path | None) -> tuple[int, str]:
    """The exit code and the end of the output; the whole process group is stopped in time."""
    with tempfile.TemporaryFile() as out:
        try:
            proc = subprocess.Popen(  # noqa: S603 - an argument list, no shell
                argv,
                env=_env(config),
                stdin=subprocess.DEVNULL,
                stdout=out,
                stderr=subprocess.STDOUT,
                start_new_session=True,
            )
        except OSError as exc:
            raise Failed(f"{argv[0]} cannot be started: {exc.strerror}.") from exc
        _running.add(proc)
        try:
            code = proc.wait(timeout_s)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()
            raise Failed(f"depictio did not finish in {timeout_s / 60:.0f} minutes.") from None
        finally:
            _running.discard(proc)
        out.seek(max(0, out.seek(0, os.SEEK_END) - OUTPUT))
        return code, strip_escapes(out.read().decode("utf-8", "replace")).strip()


def _result(kind: str, found: dict[str, Any]) -> ExternalRef:
    if not isinstance(found["id"], str):  # null when depictio made none
        raise ValueError(kind)
    title = found.get("title") or found.get("name")
    name = " ".join(strip_escapes(str(title)).split())[:200] if title else None
    return ExternalRef(ref=f"depictio:{kind}/{found['id']}", role="result", name=name or None)


def _secrets(account: Any, named: bool = False) -> list[str]:
    """The values of a configuration that must not be shown: a token, a password, a key."""
    if isinstance(account, dict):
        words = ("token", "password", "secret")
        return [
            s
            for key, value in account.items()
            for s in _secrets(value, any(w in str(key).lower() for w in words))
        ]
    return [account] if named and isinstance(account, str) and len(account) >= 8 else []


def _why(output: str) -> str:
    """The CLI's last error line (it starts them with a cross), else the end of what it said."""
    errors = [line.strip("✗ ") for line in output.splitlines() if line.lstrip().startswith("✗")]
    return errors[-1][:TAIL] if errors else output[-TAIL:]


def ingest(
    opts: DepictioOpts,
    results: str,
    project: str,
    template: str | None,
    account: dict[str, Any] | None = None,
    tmp_dir: Path | None = None,
) -> tuple[list[ExternalRef], str | None]:
    """The references of the project and of its main dashboard, and a note when some step failed.
    `account` is the CLI's configuration for this call, in a private file that goes with it; none:
    the CLI's own."""
    with tempfile.TemporaryDirectory(prefix=PREFIX, dir=tmp_dir) as tmp:
        answer = Path(tmp) / "result.json"
        config = None if account is None else Path(tmp) / "account.yaml"
        if config is not None:  # the directory is this user's alone (0700); JSON is YAML
            config.touch(0o600)
            config.write_text(json.dumps(account))
        argv = [*opts.command, "ingest", results, f"--project={project}", "--update-config"]
        argv += ["--triggered-by", "spectio", "--result-json", str(answer)]
        argv += [f"--template={template}"] if template else []
        code, tail = _run(argv, opts.timeout_s, config)
        for secret in _secrets(account):  # the server and every reader of the run see it
            tail = tail.replace(secret, "[hidden]")
        try:
            with answer.open("rb") as file:
                found = json.loads(file.read(MAX_RESULT))
            refs = [_result("project", found["project"])]
            refs.append(_result("dashboard", found["dashboards"][0]))
        except (OSError, ValueError, LookupError, TypeError):  # a ValidationError is a ValueError
            raise Failed(
                _why(tail) or f"depictio-cli ended with code {code} and no output."
            ) from None
    note = None if code == 0 else "Some steps failed: a part of the dashboard may be empty."
    return refs, note


class Sends:
    """The sends of a runner, one at a time (the CLI holds a lock per user). In memory: after a
    restart the server is told `unknown`, and the person sends the run again. `tmp_dir`, private
    to this runner, holds the account's file during a send: what a killed runner left is removed."""

    def __init__(self, opts: DepictioOpts, tmp_dir: Path | None = None) -> None:
        self.opts, self.tmp_dir = opts, tmp_dir
        self._threads: list[threading.Thread] = []
        for left in tmp_dir.glob(f"{PREFIX}*") if tmp_dir else ():
            shutil.rmtree(left, ignore_errors=True)
        self._found: dict[str, dict[str, Any]] = {}
        self._lock = threading.Lock()
        self._one = threading.Semaphore(1)

    def start(
        self,
        run_id: str,
        results: str,
        project: str,
        template: str | None,
        account: Callable[[], dict[str, Any]],
    ) -> None:
        """Nothing when this run is being sent already: the server asked twice."""
        with self._lock:
            if self._found.get(run_id, {}).get("state") == "sending":
                return
            self._found[run_id] = {"state": "sending"}
        args = (run_id, results, project, template, account)
        thread = threading.Thread(target=self._send, args=args, name="depictio", daemon=True)
        self._threads = [t for t in self._threads if t.is_alive()] + [thread]
        thread.start()

    def close(self) -> None:
        """The runner ends: stop the CLI, which would outlive it, and let its file go."""
        self.opts = DepictioOpts()  # what waits its turn has no command: it fails
        for proc in list(_running):
            with contextlib.suppress(ProcessLookupError):
                os.killpg(proc.pid, signal.SIGKILL)
        for thread in self._threads:
            thread.join(5)

    def status(self, run_id: str) -> dict[str, Any]:
        with self._lock:
            return dict(self._found.get(run_id, {"state": "unknown"}))

    def _send(
        self,
        run_id: str,
        results: str,
        project: str,
        template: str | None,
        account: Callable[[], dict[str, Any]],
    ) -> None:
        found: dict[str, Any]
        try:
            with self._one:
                if not self.opts.command:
                    raise Failed("The runner ended.")
                refs, note = ingest(self.opts, results, project, template, account(), self.tmp_dir)
            found = {"state": "sent", "detail": note, "refs": [r.model_dump() for r in refs]}
        except Failed as exc:
            found = {"state": "failed", "detail": str(exc)}
        except Exception as exc:  # the thread's end: the server must not wait for ever
            log.exception("run %s: not sent to depictio", run_id)
            found = {"state": "failed", "detail": f"The runner failed: {type(exc).__name__}."}
        with self._lock:
            self._found[run_id] = found

"""Send a finished run's results to depictio (api §13.3), when the server runs beside them: the
person's own `depictio-cli ingest`, in a thread, one at a time (the CLI holds a lock per user).

The state of a send is in memory only. Its result is not: the project and the dashboard become two
`external_refs` of the run. The project's name holds the run's short ID and the CLI is asked to
refresh a project that exists, so a send cut short, by a restart too, is simply sent again.
"""

import json
import logging
import os
import signal
import subprocess
import tempfile
import threading
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from spectio.config import DepictioOpts
from spectio.refs import ExternalRef
from spectio.text import strip_escapes

log = logging.getLogger(__name__)
MAX_RESULT = 1024 * 1024
TAIL = 600


class Failed(Exception):
    """The send did not end with a dashboard; the message is what the person reads."""


@dataclass(frozen=True)
class Send:
    state: Literal["sending", "failed", "sent"]
    detail: str | None = None


def _env() -> dict[str, str]:
    """The server's environment without its own settings and secrets."""
    kept = {k: v for k, v in os.environ.items() if not k.startswith("SPECTIO_")}
    return {**kept, "NO_COLOR": "1", "TERM": "dumb", "COLUMNS": "200"}


def _run(argv: list[str], timeout_s: float) -> tuple[int, str]:
    """The exit code and the end of the output; the whole process group is stopped in time."""
    with tempfile.TemporaryFile() as out:
        try:
            proc = subprocess.Popen(  # noqa: S603 - an argument list, no shell
                argv,
                env=_env(),
                stdin=subprocess.DEVNULL,
                stdout=out,
                stderr=subprocess.STDOUT,
                start_new_session=True,
            )
        except OSError as exc:
            raise Failed(f"{argv[0]} cannot be started: {exc.strerror}.") from exc
        try:
            code = proc.wait(timeout_s)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()
            raise Failed(f"depictio did not finish in {timeout_s / 60:.0f} minutes.") from None
        out.seek(max(0, out.seek(0, os.SEEK_END) - 4 * TAIL))
        return code, strip_escapes(out.read().decode("utf-8", "replace")).strip()[-TAIL:]


def _result(kind: str, found: dict[str, Any]) -> ExternalRef:
    if not isinstance(found["id"], str):  # null when depictio made none
        raise ValueError(kind)
    title = found.get("title") or found.get("name")
    name = " ".join(strip_escapes(str(title)).split())[:200] if title else None
    return ExternalRef(ref=f"depictio:{kind}/{found['id']}", role="result", name=name or None)


def _why(output: str) -> str:
    """The CLI's last error line (it starts them with a cross), else the end of what it said."""
    errors = [line.strip("✗ ") for line in output.splitlines() if line.lstrip().startswith("✗")]
    return errors[-1] if errors else output


def ingest(
    opts: DepictioOpts, results: Path, project: str, template: str | None
) -> tuple[list[ExternalRef], str | None]:
    """The references of the project and of its main dashboard, and a note when some step failed."""
    with tempfile.TemporaryDirectory(prefix="spectio-depictio-") as tmp:
        answer = Path(tmp) / "result.json"
        argv = [*opts.command, "ingest", str(results), "--project", project, "--update-config"]
        argv += ["--triggered-by", "spectio", "--result-json", str(answer)]
        code, tail = _run(argv + (["--template", template] if template else []), opts.timeout_s)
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


class Depictio:
    """The sends of this server. `save` keeps references on a run; `notify` tells its page."""

    def __init__(
        self,
        opts: DepictioOpts,
        save: Callable[[str, str, list[ExternalRef]], object],
        notify: Callable[[str], None],
    ) -> None:
        self.opts = opts
        self._save, self._notify = save, notify
        self._sends: dict[str, Send] = {}
        self._lock = threading.Lock()
        self._one = threading.Semaphore(1)

    def state(self, run_id: str, run_state: str, refs: list[ExternalRef]) -> dict[str, Any]:
        with self._lock:
            send = self._sends.get(run_id)
        if send is not None and send.state == "sending":
            return {"state": "sending", "detail": None}
        # `refs` may have been read just before the end of the send: its own word counts too
        if any(r.ref.startswith("depictio:dashboard/") for r in refs):
            return {"state": "sent", "detail": send.detail if send else None}
        if send is not None:
            return {"state": send.state, "detail": send.detail}
        return {"state": "ready" if run_state == "succeeded" else "not-ready", "detail": None}

    def start(self, run_id: str, by: str, results: Path, name: str, workflow: str | None) -> bool:
        """False when this run is being sent already: two clicks make one project."""
        with self._lock:
            send = self._sends.get(run_id)
            if send is not None and send.state == "sending":
                return False
            self._sends[run_id] = Send("sending")
        project = f"{name[:150]} ({run_id[-6:]})"
        args = (run_id, by, results, project, self.opts.templates.get(workflow or ""))
        threading.Thread(target=self._send, args=args, name="depictio", daemon=True).start()
        return True

    def _send(
        self, run_id: str, by: str, results: Path, project: str, template: str | None
    ) -> None:
        try:
            with self._one:
                refs, note = ingest(self.opts, results, project, template)
            self._save(run_id, by, refs)
            done = Send("sent", note)
        except Failed as exc:
            done = Send("failed", str(exc))
        except Exception as exc:  # the thread's end: the page must not wait for ever
            log.exception("run %s: not sent to depictio", run_id)
            done = Send("failed", f"The links could not be kept: {type(exc).__name__}.")
        with self._lock:
            self._sends[run_id] = done
        self._notify(run_id)

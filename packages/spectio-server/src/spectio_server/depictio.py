"""Send a finished run's results to depictio (api §13.3): `ingest` runs in a thread per send, one
at a time per person. In single mode it is the person's own `depictio-cli`, beside the server; in
central mode `ByRunner`, which has the owner's runner run it, in the owner's depictio account.

The state of a send is in memory only. Its result is not: the project and the dashboard become two
`external_refs` of the run. The project's name holds the run's short ID and the CLI is asked to
refresh a project that exists, so a send cut short, by a restart too, is simply sent again.
"""

import logging
import threading
import time
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal

from sqlalchemy import Engine, select

from spectio.config import DepictioOpts
from spectio.refs import ExternalRef
from spectio.runner.channel import ChannelError, Http
from spectio.runner.depictio import Failed
from spectio.text import strip_escapes
from spectio_server.api.problems import Problem
from spectio_server.files.channel import ChannelFiles
from spectio_server.store.schema import identities, users

log = logging.getLogger(__name__)
MAX_SENDING = 20  # per person: each holds a thread
STATUS_S = 3.0  # between two questions to the runner
LOST_S = 300.0  # a runner that says nothing for this long has lost the send

Sent = tuple[list[ExternalRef], str | None]
# the run, its owner, its results, the project's name, the template
Ingest = Callable[[str, str, str, str, str | None], Sent]


@dataclass(frozen=True)
class Send:
    state: Literal["sending", "failed", "sent"]
    by: str
    detail: str | None = None


def _project(name: str, run_id: str) -> str:
    """The project's name: the run's, with its short ID once. No `/`: depictio 1.25 looks a project
    up by a URL that ends in its name, and finds none that holds one."""
    plain, short = name[:150].replace("/", "-"), run_id[-6:]
    return plain if plain.endswith(short) else f"{plain} ({short})"


class Depictio:
    """The sends of this server. `save` keeps references on a run; `notify` tells its page."""

    def __init__(
        self,
        opts: DepictioOpts,
        ingest: Ingest,
        save: Callable[[str, str, list[ExternalRef]], object],
        notify: Callable[[str], None],
    ) -> None:
        self.opts = opts
        self._ingest, self._save, self._notify = ingest, save, notify
        self._sends: dict[str, Send] = {}
        self._lock = threading.Lock()
        self._one: defaultdict[str, threading.Lock] = defaultdict(threading.Lock)  # by person

    def state(self, run_id: str, run_state: str, refs: list[ExternalRef]) -> dict[str, Any]:
        with self._lock:
            send = self._sends.get(run_id)
        if send is not None and send.state == "sending":
            return {"state": "sending", "detail": None}
        if any(r.ref.startswith("depictio:dashboard/") for r in refs):
            return {"state": "sent", "detail": send.detail if send else None}
        if send is not None and send.state == "sent":  # `refs` were read just before its end:
            return {"state": "sending", "detail": None}  # the page asks again, told by `notify`
        if send is not None:
            return {"state": send.state, "detail": send.detail}
        return {"state": "ready" if run_state == "succeeded" else "not-ready", "detail": None}

    def start(self, run_id: str, by: str, results: str, name: str, workflow: str | None) -> bool:
        """False when this run is being sent already: two clicks make one project. 429 when this
        person has `MAX_SENDING` sends that did not end."""
        with self._lock:
            send = self._sends.get(run_id)
            if send is not None and send.state == "sending":
                return False
            if (
                sum(s.state == "sending" and s.by == by for s in self._sends.values())
                >= MAX_SENDING
            ):
                detail = "Too many runs are being sent to depictio: wait for one to end."
                raise Problem(429, "too-many-requests", "Too many requests", detail)
            self._sends[run_id] = Send("sending", by)
            one = self._one[by]
        project = _project(name, run_id)
        template = self.opts.templates.get(workflow or "")
        args = (one, run_id, by, results, project, template)
        threading.Thread(target=self._send, args=args, name="depictio", daemon=True).start()
        return True

    def _send(
        self,
        one: threading.Lock,
        run_id: str,
        by: str,
        results: str,
        project: str,
        template: str | None,
    ) -> None:
        try:
            with one:
                refs, note = self._ingest(run_id, by, results, project, template)
            self._save(run_id, by, refs)
            done = Send("sent", by, note)
        except Failed as exc:
            done = Send("failed", by, str(exc))
        except Exception as exc:  # the thread's end: the page must not wait for ever
            log.exception("run %s: not sent to depictio", run_id)
            done = Send("failed", by, f"Spectio failed: {type(exc).__name__}.")
        with self._lock:
            self._sends[run_id] = done
        self._notify(run_id)


REFUSED = {
    "no-command": "Your runner is not set up for depictio: set [depictio] command and url in its "
    "spectio.toml.",
    "other-url": "Your runner is set up for another depictio than this server's.",
    "outside": "The results are outside the folders your runner may read.",
    "not-found": "Your runner does not find the results' folder.",
}


class ByRunner:
    """The ingestion in central mode (api §13.3, "Whose account"): the server alone holds the
    provisioning key. It gets the owner's token from depictio for this one send, hands it to the
    owner's runner over the channel, in memory, and never keeps or logs it."""

    def __init__(
        self,
        url: str,
        key: str,
        timeout_s: float,
        engine: Engine,
        channel: ChannelFiles,
        runner_of: Callable[[str], str],
    ) -> None:
        self.url, self._key, self.timeout_s = url, key, timeout_s
        self.engine, self.channel, self.runner_of = engine, channel, runner_of

    def __call__(
        self, run_id: str, by: str, results: str, project: str, template: str | None
    ) -> Sent:
        try:
            runner = self.runner_of(run_id)  # before an account is made for nothing
            args: dict[str, Any] = {"results": results, "project": project, "template": template}
            args |= {"url": self.url, "account": self._account(self._email(by))}
            answer = self.channel.call(runner, run_id, "depictio", args)
        except Problem as exc:
            raise Failed(exc.detail or exc.title) from None
        if not answer["ok"]:
            refused = REFUSED.get(str(answer.get("error")))
            raise Failed(refused or "Your runner refused the send: update it and try again.")
        return self._wait(runner, run_id)

    def _email(self, principal_id: str) -> str:
        """The address the identity provider verified at the person's last sign-in, never the one
        they were invited with: an address can pass to someone else (SEC-002)."""
        with self.engine.connect() as conn:
            found = conn.execute(
                select(identities.c.email)
                .join(users, identities.c.principal_id == users.c.principal_id)
                .where(users.c.principal_id == principal_id, users.c.disabled_at.is_(None))
                .where(identities.c.email.is_not(None))
            ).scalar()
        if not found:
            raise Failed("Your account has no verified email: sign out, then sign in again.")
        return str(found)

    def _account(self, email: str) -> dict[str, Any]:
        try:
            found = Http(self.url).call(
                "POST",
                "/depictio/api/v1/auth/provision_user",
                {"email": email},
                extra={"api-key": self._key},
            )
            return {"user_id": found["user_id"], "token": dict(found["token"])}
        except ChannelError as exc:
            log.warning("depictio gave no account: %s", exc)
            if exc.status in (401, 403, 503):
                why = "depictio does not let this server open accounts: ask its administrator."
                raise Failed(why) from None
            raise Failed("depictio cannot be reached: try again later.") from None
        except (KeyError, TypeError, ValueError):
            raise Failed("depictio's answer is not one Spectio reads.") from None

    def _wait(self, runner: str, run_id: str) -> Sent:
        until = time.monotonic() + self.timeout_s
        heard = time.monotonic()
        while time.monotonic() < until:
            time.sleep(STATUS_S)
            try:
                answer = self.channel.call(runner, run_id, "depictio-status", {})
            except Problem:  # offline, or busy: the send goes on without us
                if time.monotonic() - heard > LOST_S:
                    raise Failed("Your runner stopped answering: send the run again.") from None
                continue
            heard = time.monotonic()
            found = answer.get("result") or {}
            state, detail = found.get("state"), _line(found.get("detail"))
            if state == "sent":
                return _refs(found.get("refs")), detail
            if state == "failed":
                raise Failed(detail or "depictio-cli failed.")
            if state != "sending":
                raise Failed("Your runner restarted during the send: send the run again.")
        raise Failed(f"depictio did not finish in {self.timeout_s / 60:.0f} minutes.")


def _line(text: Any) -> str | None:
    return strip_escapes(text)[:600] if isinstance(text, str) and text else None


def _refs(raw: Any) -> list[ExternalRef]:
    """What the runner says it made: links to depictio only, a project and a dashboard."""
    try:
        refs = [ExternalRef(ref=r["ref"], role="result", name=r.get("name")) for r in raw]
    except (KeyError, TypeError, AttributeError, ValueError):
        refs = []
    kinds = sorted(r.ref.partition("/")[0] for r in refs)
    if kinds != ["depictio:dashboard", "depictio:project"]:
        raise Failed("Your runner's answer is not one Spectio reads: update it and try again.")
    return refs

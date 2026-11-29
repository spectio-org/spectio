"""The channel-backed file pool of central mode (P4 plan §3 rules 3 and 5; T5 Lot 3).

The server mounts no cluster file system. A read of a run's files is a request put in the queue
of one runner, the one of the run's owner; that runner takes it on its next poll, reads under
its own account, confined to the run's roots (`spectio.runner.channel.read_confined`), and
answers `POST /runner/reply/<id>`. The server never connects to a runner.

A request belongs to one runner: only that runner's credential takes it from the queue or
answers it. A runner that has not polled for `ONLINE_S` is offline, and so is one that does not
answer within `timeout_s`: the caller gets `503 runner-offline` (`api.environments.offline`),
never a hang. The queue is bounded per runner. State is in memory: a restart drops the requests
in flight, which their callers see as an offline runner.
"""

import threading
import time
from dataclasses import dataclass, field
from typing import Any

from spectio_server.api.problems import Problem
from spectio_server.ids import new_id

ONLINE_S = 60.0  # a runner polls for 25 s at a time: one missed poll is not offline
TIMEOUT_S = 15.0  # what a caller waits for the runner's answer
BACKLOG = 8  # requests waiting for one runner: each holds a server thread up to TIMEOUT_S
POLLS = 64  # runners that may hold a long poll at once: each holds a server thread


def offline(detail: str = "The runner of this run's owner is not connected.") -> Problem:
    return Problem(503, "runner-offline", "Runner offline", detail)


@dataclass
class Request:
    id: str
    runner_id: str
    run_id: str
    op: str
    args: dict[str, Any]
    taken: bool = False
    answer: dict[str, Any] | None = None
    done: threading.Event = field(default_factory=threading.Event)


class ChannelFiles:
    def __init__(self, clock: Any = time.monotonic) -> None:
        self._clock = clock
        self._cond = threading.Condition()
        self._seen: dict[str, float] = {}
        self._queue: dict[str, list[Request]] = {}
        self._by_id: dict[str, Request] = {}
        self._polls: dict[str, int] = {}  # runner id -> the one live long poll's ticket
        self._ticket = 0

    # the runner's side: poll and reply

    def begin_poll(self, runner_id: str) -> int | None:
        """A ticket for a long poll of this runner, which supersedes its older one; None (429)
        when `POLLS` other runners hold one."""
        with self._cond:
            if runner_id not in self._polls and len(self._polls) >= POLLS:
                return None
            self._ticket += 1
            self._polls[runner_id] = self._ticket
            self._cond.notify_all()  # wakes the superseded poll
            return self._ticket

    def polling(self, runner_id: str, ticket: int) -> bool:
        with self._cond:
            return self._polls.get(runner_id) == ticket

    def end_poll(self, runner_id: str, ticket: int) -> None:
        with self._cond:
            if self._polls.get(runner_id) == ticket:
                del self._polls[runner_id]

    def seen(self, runner_id: str) -> None:
        with self._cond:
            self._seen[runner_id] = self._clock()

    def online(self, runner_id: str) -> bool:
        with self._cond:
            at = self._seen.get(runner_id)
            return at is not None and self._clock() - at < ONLINE_S

    def take(self, runner_id: str) -> list[Request]:
        """The requests waiting for this runner, now taken: it answers them or they time out."""
        with self._cond:
            waiting = [r for r in self._queue.get(runner_id, []) if not r.taken]
            for request in waiting:
                request.taken = True
            return waiting

    def wait(self, timeout_s: float) -> None:
        """Sleep until a request is queued, or `timeout_s`: the poll's idle time."""
        with self._cond:
            self._cond.wait(timeout_s)

    def answer(self, runner_id: str, request_id: str, answer: dict[str, Any]) -> bool:
        """Deliver a runner's answer; False unless the request is this runner's own."""
        with self._cond:
            request = self._by_id.get(request_id)
            if request is None or request.runner_id != runner_id or request.answer is not None:
                return False
            request.answer = answer
        request.done.set()
        return True

    def owns(self, runner_id: str, request_id: str) -> bool | None:
        """None: no such request; else whether it is this runner's."""
        with self._cond:
            request = self._by_id.get(request_id)
            return None if request is None else request.runner_id == runner_id

    # the server's side: ask

    def call(
        self,
        runner_id: str,
        run_id: str,
        op: str,
        args: dict[str, Any],
        timeout_s: float = TIMEOUT_S,
    ) -> dict[str, Any]:
        """Ask `runner_id` and wait for its answer: `{"ok": true, "result": …}` or
        `{"ok": false, "error": <code>, "detail": …}`. `503 runner-offline` when the runner is
        not connected or does not answer in time, and `429` when its queue is full."""
        if not self.online(runner_id):
            raise offline()
        request = Request(new_id("req"), runner_id, run_id, op, args)
        with self._cond:
            queue = self._queue.setdefault(runner_id, [])
            if len(queue) >= BACKLOG:
                raise Problem(
                    429, "too-many-requests", "Too many requests", "Too many reads wait for it."
                )
            queue.append(request)
            self._by_id[request.id] = request
            self._cond.notify_all()
        try:
            if not request.done.wait(timeout_s) or request.answer is None:
                raise offline("The runner did not answer in time.")
            return request.answer
        finally:
            with self._cond:
                self._by_id.pop(request.id, None)
                queue = self._queue.get(runner_id, [])
                if request in queue:
                    queue.remove(request)

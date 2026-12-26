"""The directories of a run on its owner's runner (central mode), as `files.confine.RemoteRoot`s:
the file modules then read them as they read this server's own. The server derives every path;
the runner confines it (`spectio.runner.channel`). No runner online is `503 runner-offline`."""

from collections.abc import Callable
from typing import Any

from fastapi import Request

from spectio_server.api.problems import Problem
from spectio_server.files.confine import NotAllowed, NotFound, RemoteRoot


def remote_dirs(
    request: Request, run_id: str, dir_run: str, *, follow: bool = False
) -> Callable[[str], RemoteRoot]:
    """`launch` or `work` of `dir_run` (the run whose directories the engine used), asked of the
    runner of `run_id`'s owner. With `follow` (the results), the runner follows a link of
    `launch` into a task directory of the run."""
    # here: `runner_routes` imports the file routes, which import this module
    from spectio_server.runner_routes import LIST_MAX, decoded, owner_runner

    def of(root: str) -> RemoteRoot:
        def ask(op: str, args: dict[str, Any]) -> dict[str, Any]:
            state = request.app.state
            if follow and root == "launch":
                args = {**args, "follow": True}
            answer = state.channel.call(
                owner_runner(state, run_id), dir_run, op, {"root": root, **args}
            )
            if answer["ok"]:
                return dict(answer["result"] or {})
            if answer.get("error") == "not-found":
                raise NotFound("not there")
            if answer.get("error") == "not-allowed":
                raise NotAllowed("not readable on the runner")
            raise Problem(502, "runner-error", "Runner error", "The runner could not read that.")

        def read(
            parts: tuple[str, ...], offset: int, length: int
        ) -> tuple[bytes, int, tuple[int, ...]]:
            args = {"path": list(parts), "offset": offset, "length": length}
            answer = ask("read", args)
            ident = answer.get("ident")  # none from an older runner
            if not (isinstance(ident, list) and all(type(n) is int for n in ident)):
                ident = []
            return (*decoded(answer), tuple(ident))

        def list_(parts: tuple[str, ...]) -> dict[str, Any]:
            return ask("list", {"path": list(parts), "cap": LIST_MAX})

        return RemoteRoot(read, list_)

    return of

"""The runner's side of the outgoing channel (P4 plan §3; T5 Lot 3): `spectio runner connect`.

The runner on the login node never receives a connection. It redeems a one-time registration
token for a runner credential (`connect`, kept 0600 in the data directory), then long-polls
`GET /runner/poll`: the commands of its owner's runs come back in the poll, and so do the file
requests the server's UI makes. Everything else the local runner does through the database
(`RunnerSink`) goes up as a request: `ChannelSink` is that sink over HTTPS, so `RunnerLoop` runs
unchanged. The server's launch directories are ignored: each is derived from this runner's own
runs root (`wire.launch_from_json`).

A file request is read under this account and confined to one root of one run (`read_confined`,
`list_confined`): the walk goes from the runs root's descriptor one component at a time with
`O_NOFOLLOW`, refuses `..` and any name that is not one plain component, serves regular files of
this user only, and caps a read at 8 MiB (the spike's `runner.py`, runner-channel-spike-2026-11-25).
A `read` answers the file's identity too, so the server can tell a file replaced between two
chunks. With `follow`, asked for results only, a link of the launch directory is followed into a
task directory of the same run (a `publishDir` in `'symlink'` mode), as the server's own reads do
(`files.confine`): the target is taken from its text and walked from the run's `work` directory,
again with `O_NOFOLLOW`.

The credential travels in an `Authorization` header: a server that is not `https` is refused,
except on loopback.
"""

import base64
import errno
import grp
import http.client
import json
import logging
import os
import re
import socket
import stat
import threading
from collections import deque
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from spectio.config import DepictioOpts
from spectio.runner import browse, depictio, pipeline, sheetread, wire
from spectio.runner.observed import ObservedRun
from spectio.runner.resume import NotResumable, prove
from spectio.runner.rundir import RUN_ID, private_dir, read_small, run_paths, write_file
from spectio.runner.types import Command, HeadReport, LaunchRef, SpoolBatch

log = logging.getLogger(__name__)

CREDENTIAL_FILE = "runner-channel.json"
READ_MAX = 8 * 1024 * 1024
LIST_MAX = 1000
POLL_WAIT_S = 25
HTTP_TIMEOUT_S = 60
NAME_MAX = 255
LOOPBACK = frozenset({"127.0.0.1", "localhost", "::1"})
ROOTS = ("launch", "work")
_TASK_DIR = (re.compile(r"[0-9a-f]{2}"), re.compile(r"[0-9a-f]{30}"))

_DIR = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
_FILE = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_NOCTTY | os.O_CLOEXEC


class ChannelError(Exception):
    """The server refused, or could not be reached: the message is safe to print."""

    def __init__(self, message: str, status: int | None = None) -> None:
        super().__init__(message)
        self.status = status


class Refused(Exception):
    """A request the runner will not serve; `code` is what it answers (`not-allowed`,
    `not-found`)."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


# the confined reads


def _parts(parts: Any) -> list[str]:
    if not isinstance(parts, list) or len(parts) > 64:
        raise Refused("not-allowed")
    for part in parts:
        if (
            not isinstance(part, str)
            or part in ("", ".", "..")
            or "/" in part
            or "\x00" in part
            or len(part.encode(errors="replace")) > NAME_MAX
        ):
            raise Refused("not-allowed")
    return list(parts)


def _step(fd: int, name: str, flags: int) -> int:
    try:
        return os.open(name, flags, dir_fd=fd)
    except FileNotFoundError:
        raise Refused("not-found") from None
    except NotADirectoryError:
        raise Refused("not-allowed") from None
    except OSError as exc:
        if exc.errno in (errno.ELOOP, errno.EMLINK):  # a symlink, never followed
            raise Refused("not-allowed") from None
        if exc.errno == errno.ENOENT:
            raise Refused("not-found") from None
        raise Refused("not-allowed") from None


def _open_dir(runs_root: Path, run_id: str, root: str, parts: Sequence[str]) -> int:
    """A descriptor on `runs_root/<run_id>/<root>/<parts…>`: each step opened from the one
    before with `O_NOFOLLOW`, so no directory is a link, whatever the order of events."""
    if root not in ROOTS:
        raise Refused("not-allowed")
    try:
        run_paths(runs_root, run_id)  # the run ID's grammar
    except ValueError:
        raise Refused("not-allowed") from None
    try:
        fd = os.open(runs_root, os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)  # as configured
    except OSError:
        raise Refused("not-found") from None
    try:
        for name in (run_id, root, *parts):
            child = _step(fd, name, _DIR)
            os.close(fd)
            fd = child
        return fd
    except BaseException:
        os.close(fd)
        raise


def _published(runs_root: Path, run_id: str, names: list[str], dir_fd: int) -> list[str]:
    """The parts below `work` that the link `names` of `launch` points to: a file of a task
    directory, `<2 hex>/<30 hex>/…`, with no part that starts with `.`; anything else is
    refused."""
    try:
        st = os.stat(names[-1], dir_fd=dir_fd, follow_symlinks=False)
        if not stat.S_ISLNK(st.st_mode) or st.st_uid != os.geteuid():
            raise Refused("not-allowed")
        target = os.readlink(names[-1], dir_fd=dir_fd)
    except OSError:
        raise Refused("not-allowed") from None
    paths = run_paths(runs_root, run_id)
    whole = os.path.normpath(os.path.join(paths.launch_dir, *names[:-1], target))
    base = f"{os.path.normpath(paths.work_dir)}/"
    if not whole.startswith(base):
        raise Refused("not-allowed")
    inside = _parts(whole[len(base) :].split("/"))
    in_task = len(inside) > 2 and all(
        p.fullmatch(part) for p, part in zip(_TASK_DIR, inside[:2], strict=True)
    )
    if not in_task or any(part.startswith(".") for part in inside[2:]):
        raise Refused("not-allowed")
    return inside


def _open_file(runs_root: Path, run_id: str, root: str, names: list[str], follow: bool) -> int:
    """A descriptor on the file `names` under the run's `root`; with `follow`, a link of the
    launch directory is read at its task's file, where a second link is refused."""
    dir_fd = _open_dir(runs_root, run_id, root, names[:-1])
    try:
        try:
            return _step(dir_fd, names[-1], _FILE)
        except Refused as exc:
            if not (follow and root == "launch" and exc.code == "not-allowed"):
                raise
            inside = _published(runs_root, run_id, names, dir_fd)
    finally:
        os.close(dir_fd)
    return _open_file(runs_root, run_id, "work", inside, follow=False)


def read_confined(
    runs_root: Path,
    run_id: str,
    root: str,
    parts: Any,
    offset: int,
    length: int,
    *,
    follow: bool = False,
) -> dict[str, Any]:
    """`length` bytes at `offset` of a regular file of this user under the run's `root`."""
    names = _parts(parts)
    if not names or offset < 0 or length < 1:
        raise Refused("not-allowed")
    length = min(length, READ_MAX)
    fd = _open_file(runs_root, run_id, root, names, follow)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_uid != os.geteuid():
            raise Refused("not-allowed")
        data = os.pread(fd, length, offset)
        st = os.fstat(fd)  # after the read: a write during it shows in the identity
    finally:
        os.close(fd)
    return {
        "data_b64": base64.b64encode(data).decode("ascii"),
        "size": st.st_size,
        "offset": offset,
        "eof": offset + len(data) >= st.st_size,
        "ident": [st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns],
    }


def _linked_file(
    runs_root: Path, run_id: str, root: str, names: list[str]
) -> os.stat_result | None:
    """The file a link of the launch directory publishes, or None when it is not followed."""
    try:
        fd = _open_file(runs_root, run_id, root, _parts(names), follow=True)
    except Refused:
        return None
    try:
        st = os.fstat(fd)
    finally:
        os.close(fd)
    return st if stat.S_ISREG(st.st_mode) and st.st_uid == os.geteuid() else None


def list_confined(
    runs_root: Path,
    run_id: str,
    root: str,
    parts: Any,
    cap: int,
    *,
    follow: bool = False,
) -> dict[str, Any]:
    """The entries of a directory under the run's `root`: files and folders; a link shows as
    `link`, or with `follow` as the task's file it publishes (`_published`)."""
    names = _parts(parts)
    fd = _open_dir(runs_root, run_id, root, names)
    entries: list[dict[str, Any]] = []
    truncated = False
    try:
        for name in sorted(os.listdir(fd)):
            if len(entries) >= min(cap, LIST_MAX):
                truncated = True
                break
            try:
                st = os.stat(name, dir_fd=fd, follow_symlinks=False)
            except OSError:
                continue
            kind = (
                "dir"
                if stat.S_ISDIR(st.st_mode)
                else "file"
                if stat.S_ISREG(st.st_mode)
                else "link"
                if stat.S_ISLNK(st.st_mode)
                else None
            )
            if kind is None or st.st_uid != os.geteuid():
                continue
            if kind == "link" and follow and root == "launch":
                found = _linked_file(runs_root, run_id, root, [*names, name])
                if found is not None:
                    kind, st = "file", found
            entries.append(
                {
                    "name": name.encode(errors="replace").decode(errors="replace"),
                    "type": kind,
                    "size": st.st_size if kind == "file" else None,
                    "mtime": st.st_mtime,
                }
            )
    finally:
        os.close(fd)
    return {"entries": entries, "truncated": truncated}


def answer_request(
    runs_root: Path, request: dict[str, Any], allowed_locations: list[str] | None = None
) -> dict[str, Any]:
    """The reply body for one file request; a refusal is a reply too, never an exception. A
    `browse` lists a folder of this machine for the launch form (`browse.browse`), within this
    runner's roots."""
    try:
        args = request["args"]
        if request["op"] == "browse":
            allowed = browse.roots(runs_root, allowed_locations)
            path = args.get("path") or (allowed[0] if allowed else "")  # none: home
            found = browse.browse(path, allowed, int(args.get("cap", browse.LIST_MAX)))
            return {"ok": True, "result": {**found, "roots": allowed}}
        if request["op"] == "tree":  # inputs K: a folder two levels down, names and sizes only
            allowed = browse.roots(runs_root, allowed_locations)
            return {"ok": True, "result": browse.tree(str(args["path"]), allowed)}
        if request["op"] == "writable":  # the Output card: can it write or create the folder
            allowed = browse.roots(runs_root, allowed_locations)
            return {"ok": True, "result": browse.writable(str(args["path"]), allowed)}
        if request["op"] == "sheet":  # inputs K: one samplesheet's text, at most 256 KB
            allowed = browse.roots(runs_root, allowed_locations)
            columns = args.get("columns") or []
            if not isinstance(columns, list):
                raise TypeError("columns")
            found = sheetread.read_sheet(str(args["path"]), allowed, [str(c) for c in columns])
            return {"ok": True, "result": found}
        if request["op"] == "pipeline":  # a central launch of a folder here (api §5.2)
            return {"ok": True, "result": pipeline.snapshot(args, allowed_locations)}
        if request["op"] == "prove":  # Resume: the parent's directories, on this machine
            ids = [str(args["run_id"]), str(args["parent_run_id"])]
            if not all(RUN_ID.fullmatch(i) for i in ids):
                raise Refused("not-allowed")
            try:
                device, inode = prove(runs_root, ids[0], ids[1])
            except NotResumable as exc:
                return {"ok": False, "error": exc.reason}
            return {"ok": True, "result": {"device": device, "inode": inode}}
        run_id = str(request["run_id"])
        if request["op"] == "read":
            result = read_confined(
                runs_root,
                run_id,
                args["root"],
                args["path"],
                int(args["offset"]),
                int(args["length"]),
                follow=args.get("follow") is True,
            )
        elif request["op"] == "list":
            result = list_confined(
                runs_root,
                run_id,
                args["root"],
                args["path"],
                int(args.get("cap", LIST_MAX)),
                follow=args.get("follow") is True,
            )
        else:
            raise Refused("not-allowed")
        return {"ok": True, "result": result}
    except (Refused, browse.Refused) as exc:
        return {"ok": False, "error": exc.code}
    except (KeyError, TypeError, ValueError):
        return {"ok": False, "error": "not-allowed"}
    except OSError:
        return {"ok": False, "error": "io-error"}


# the HTTP side


def check_server(server: str) -> str:
    """The server's origin, `https` (or loopback, for a local proof): the credential is a bearer
    secret."""
    parts = urlsplit(server)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.path not in ("", "/"):
        raise ChannelError(f"{server!r} is not a server origin, like https://spectio.example")
    if parts.scheme == "http" and parts.hostname not in LOOPBACK:
        raise ChannelError("the runner credential is sent over https only")
    return f"{parts.scheme}://{parts.netloc}"


class Http:
    def __init__(self, server: str, credential: str | None = None) -> None:
        self.origin = check_server(server)
        self.credential = credential

    def call(
        self,
        method: str,
        path: str,
        body: Any = None,
        timeout: float = HTTP_TIMEOUT_S,
        extra: dict[str, str] | None = None,
    ) -> Any:
        parts = urlsplit(self.origin)
        cls = http.client.HTTPSConnection if parts.scheme == "https" else http.client.HTTPConnection
        conn = cls(parts.netloc, timeout=timeout)
        headers = {"Accept": "application/json", **(extra or {})}
        payload = None
        if body is not None:
            payload = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        if self.credential:
            headers["Authorization"] = f"Bearer {self.credential}"
        try:
            conn.request(method, path, payload, headers)
            response = conn.getresponse()
            raw = response.read(32 * 1024 * 1024)
        except (OSError, http.client.HTTPException) as exc:
            raise ChannelError(f"the server cannot be reached: {exc}") from None
        finally:
            conn.close()
        if response.status >= 400:
            try:
                detail = json.loads(raw).get("detail", "")
            except (ValueError, AttributeError):
                detail = ""
            raise ChannelError(f"the server answered {response.status}: {detail}", response.status)
        return json.loads(raw) if raw else None


def _prepare(data_dir: Path) -> None:
    """Make the data directory, 0700, or refuse the one that is there: before the token is
    redeemed, since the server burns it whether or not the credential can then be kept."""
    try:
        try:
            os.mkdir(data_dir, 0o700)
        except FileExistsError:
            pass
        with private_dir(data_dir):
            if not os.access(data_dir, os.W_OK | os.X_OK):
                raise PermissionError("not writable")
    except OSError as exc:
        raise ChannelError(f"the data directory {data_dir} cannot be used: {exc}") from None


def _store(data_dir: Path, record: dict[str, str]) -> None:
    with private_dir(data_dir) as fd:
        write_file(fd, CREDENTIAL_FILE, json.dumps(record).encode())


def load(data_dir: Path) -> dict[str, str] | None:
    """The stored `{server, runner_id, credential}`, or None when this runner never connected."""
    _prepare(data_dir)
    with private_dir(data_dir) as fd:
        raw = read_small(fd, CREDENTIAL_FILE, cap=4096)
    if raw is None:
        return None
    try:
        record = json.loads(raw)
        return {k: str(record[k]) for k in ("server", "runner_id", "credential")}
    except (ValueError, KeyError, TypeError):
        return None


def unix_groups() -> list[str]:
    names = []
    for gid in os.getgroups():
        try:
            names.append(grp.getgrgid(gid).gr_name)
        except KeyError:
            continue
    return sorted(set(names))


def connect(server: str, token: str, data_dir: Path, version: str) -> dict[str, str]:
    """Redeem the registration token and keep the credential it returns, 0600, replacing the
    previous one. The token is burned by the server whatever happens next."""
    http_ = Http(server)
    _prepare(data_dir)
    answer = http_.call(
        "POST",
        "/runner/connect",
        {
            "token": token,
            "version": version,
            "host": socket.gethostname(),
            "unix_groups": unix_groups(),
        },
    )
    record = {
        "server": http_.origin,
        "runner_id": str(answer["runner_id"]),
        "credential": str(answer["credential"]),
    }
    _store(data_dir, record)
    return record


def _depictio_account(origin: str, account: dict[str, Any]) -> dict[str, Any]:
    """The CLI's configuration for this account, asked of depictio itself: it holds the storage
    key of the whole depictio instance, which never goes through the Spectio server."""
    token = {**account["token"], "user_id": account["user_id"]}
    try:
        found = Http(origin, token["access_token"]).call(
            "POST", "/depictio/api/v1/auth/generate_agent_config", token
        )
    except ChannelError as exc:
        raise depictio.Failed(f"depictio gave no configuration: {exc}") from None
    return {**found, "api_base_url": origin}


def start_depictio(
    sends: depictio.Sends, request: dict[str, Any], allowed: list[str]
) -> dict[str, Any]:
    """Start a send (api §13.3) with this runner's own command, to the depictio its own settings
    name, on a folder inside this runner's roots, never a root itself: a server cannot have it
    send a home directory elsewhere (SEC-001)."""
    if not sends.opts.command or not sends.opts.url:
        return {"ok": False, "error": "no-command"}
    try:
        args, run_id = request["args"], str(request["run_id"])
        origin, account = check_server(str(args["url"])), dict(args["account"])
        if origin != sends.opts.url:
            return {"ok": False, "error": "other-url"}
        results = os.path.realpath(str(args["results"]))
        inside = any(Path(results).is_relative_to(root) for root in allowed)
        if not inside or results in allowed:
            return {"ok": False, "error": "outside"}
        if not os.path.isdir(results):
            return {"ok": False, "error": "not-found"}
        template = None if args.get("template") is None else str(args["template"])
        project = str(args["project"])
    except (KeyError, TypeError, ValueError, ChannelError):
        return {"ok": False, "error": "not-allowed"}
    sends.start(run_id, results, project, template, lambda: _depictio_account(origin, account))
    return {"ok": True, "result": {}}


class ChannelSink:
    """`RunnerSink` over the channel: a poll thread (`poll_loop`) feeds `lease_commands` and
    answers file requests; the rest are calls the runner loop makes itself."""

    def __init__(
        self,
        http_: Http,
        runs_root: Path,
        allowed_locations: list[str] | None = None,
        sends: depictio.Sends | None = None,
        computes: Callable[[], dict[str, Any]] | None = None,
        cluster: Callable[[], dict[str, Any]] | None = None,
    ) -> None:
        self.sends = sends or depictio.Sends(DepictioOpts())
        self.http = http_
        self.computes = computes  # `spectio.computes.runner_view` of this runner's settings
        self.cluster = cluster  # `spectio.cluster.runner_view`
        self.runs_root = runs_root
        self.allowed_locations = allowed_locations  # a root of Browse (`browse.roots`)
        self._commands: deque[Command] = deque()
        self._seen: set[str] = set()
        self._lock = threading.Lock()

    # the poll thread

    def poll_once(self, wait_s: float = POLL_WAIT_S) -> int:
        """One poll: queue its commands, answer its file requests. The number of items."""
        got = self.http.call("GET", f"/runner/poll?wait={wait_s:g}", timeout=wait_s + 30)
        for body in got.get("commands", []):
            try:
                command = wire.command_from_json(body, self.runs_root)
            except ValueError:
                log.warning("a command the server sent is not readable: skipped")
                continue
            with self._lock:
                if command.id not in self._seen:  # a redelivery waits for its first
                    self._seen.add(command.id)
                    self._commands.append(command)
        for request in got.get("requests", []):
            self.http.call(
                "POST",
                f"/runner/reply/{request['id']}",
                self._answer(request),
            )
        return len(got.get("commands", [])) + len(got.get("requests", []))

    def _answer(self, request: dict[str, Any]) -> dict[str, Any]:
        if request.get("op") == "computes" and self.computes is not None:
            try:
                return {"ok": True, "result": self.computes()}
            except OSError:
                return {"ok": False, "error": "io-error"}
        if request.get("op") == "cluster" and self.cluster is not None:
            return {"ok": True, "result": self.cluster()}
        if request.get("op") == "depictio":
            allowed = browse.roots(self.runs_root, self.allowed_locations)
            return start_depictio(self.sends, request, allowed)
        if request.get("op") == "depictio-status":
            return {"ok": True, "result": self.sends.status(str(request.get("run_id")))}
        return answer_request(self.runs_root, request, self.allowed_locations)

    def poll_loop(self, stop: threading.Event) -> None:
        delay = 1.0
        while not stop.is_set():
            try:
                self.poll_once()
                delay = 1.0
            except ChannelError as exc:
                if exc.status == 401:
                    log.error("the server refused this runner's credential: connect it again")
                    return
                log.warning("channel: %s", exc)
                stop.wait(delay)
                delay = min(delay * 2, 30.0)

    # RunnerSink

    def lease_commands(self) -> list[Command]:
        with self._lock:
            found = list(self._commands)
            self._commands.clear()
        return found

    def ack(self, command_id: str, ok: bool, detail: str | None) -> None:
        self.http.call("POST", f"/runner/reply/{command_id}", {"ok": ok, "detail": detail})
        with self._lock:
            self._seen.discard(command_id)

    def active_launches(self) -> list[LaunchRef]:
        found = self.http.call("GET", "/runner/launches")
        refs = []
        for body in found.get("launches", []):
            try:
                refs.append(wire.launch_from_json(body, self.runs_root))
            except ValueError:
                log.warning("a launch the server sent is not readable: skipped")
        return refs

    def cursor(self, launch_id: str) -> dict[str, int]:
        found = self.http.call("GET", f"/runner/cursor/{launch_id}")
        return {str(k): int(v) for k, v in found["cursor"].items()}

    def ingest(self, launch_id: str, batch: SpoolBatch) -> None:
        self.http.call(
            "POST", "/runner/events", {"launch_id": launch_id, **wire.batch_to_json(batch)}
        )

    def head_report(self, launch_id: str, report: HeadReport) -> None:
        self.http.call("POST", f"/runner/head/{launch_id}", wire.report_to_json(report))

    def add_observed(self, run: ObservedRun) -> bool:
        return False  # runs started from a terminal are not carried (wire.py)

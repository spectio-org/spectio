#!/usr/bin/env python3
"""Run the T1 corpus through a Spectio server (its HTTP API), one run per pipeline and software.

  python3 via_spectio.py --server http://127.0.0.1:18080  # a port-forward, as smoke.sh makes one
  python3 via_spectio.py --socket /path/to/spectio.sock  # the login node's server, on its socket
  python3 via_spectio.py --engine nextflow --name demo
  python3 via_spectio.py --all --limit 4  # everything, four runs at most

The corpus is corpus.yaml plus corpus-proposal-2026-11-30.yaml (both in this directory), merged
into one list of entries (the proposal's pipeline sections; its module sections are not
launched: a module run needs a server flag). run_corpus.py is imported for its corpus loading and
validation, and every merged entry is checked here again: a pinned revision (a release tag or a
commit SHA), plain-token paths, profiles and parameters.

Each entry becomes one run per software profile it names (nf-core: docker for the current corpus,
the proposal's conda/apptainer/singularity/docker; the Snakemake picks: conda). For each run:

  1. register   POST /api/v1/catalog: an entry named nf-<pipeline> or smk-<pipeline> with the Git
                location and its pinned revision (and the params file, when it has one). A 409
                (someone registered it already) is fine.
  2. launch     POST /api/v1/runs: workflow {location, revision, engine}, the engine profiles
                (nf-core: test plus the software; Snakemake: none, the server deploys conda
                itself), and the parameters the corpus args carry as `--key value` pairs. A
                Snakemake pipeline is launched as its authors test it (api §5.6): the entry's
                `workdir` (`.test`), `--configfile` as `workflow.params_file` and `main_script`
                (a Snakefile such as `.test/Snakefile_1`) go into `workflow`. Tokens the 0.0.1
                launch body cannot carry (--sdm, --cores, --all-temp, -n, env:KEY) are recorded
                per row; env:NXF_SYNTAX_PARSER is carried, as workflow.nxf_syntax_parser.
  3. follow     GET /api/v1/runs/{id} every --poll seconds until succeeded, failed or cancelled;
                at --timeout, POST /api/v1/runs/{id}:cancel and wait for the end state.

Sign-in (single mode), as smoke.sh's e2e_client.py does it: a ticket exchanged for the session
cookie. --server-key KEY (or SPECTIO_SERVER_KEY) mints the link over the API itself, for a server
behind a port-forward where `spectio login` cannot run; otherwise `spectio login --print-link
--json` runs on this machine (--spectio names its binary). --server and --socket are mutually
exclusive; a socket's Host header port comes from --port.

Output: <out>/matrix.json and <out>/matrix.md, one row per engine x pipeline x source x software x
executor: the result, the Spectio run id, the duration, the task counts and the failure summary.
Without --out, <out> is a fresh private directory (mode 0700) under ${TMPDIR:-/tmp}, checked by
run_corpus.make_workdir like an explicit --workdir and printed at the start.

Exit 0 when every run ended succeeded, else 1. A launch the API refuses, an entry no run was
selected from and an API that never answers are failures too, never a traceback.
"""

from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import os
import re
import socket
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
PROPOSAL = "corpus-proposal-2026-11-30.yaml"

ENDED = ("succeeded", "failed", "cancelled")
# As spectio.environments (engine and execution profile names) and spectio.catalog (Name).
PROFILE = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}")
CATALOG_NAME = re.compile(r"[a-z][a-z0-9-]{0,31}")
NAME_MAX = 32
LOOPBACK = ("127.0.0.1", "localhost", "::1")
# The ticket of `spectio login --print-link --json` and of a link's URL fragment (cli/login.py).
SENTINEL = re.compile(r"spectio-ticket-v1 (\{.*\})")
TICKET = re.compile(r"[A-Za-z0-9_-]{43}")
COOKIE = "spectio_session_"
POLL_S = 5.0
TIMEOUT_S = 7200.0  # 2 h, as corpus.yaml's runner_limits.time
CANCEL_WAIT_S = 180.0  # cancelling → cancelled, within the grace e2e_client allows for
GET_TRIES = 12  # failed polls in a row (a minute at 5 s) before a run is left with state "error"
PROBLEMS = "/api/v1"
SLOW_S = 600.0  # a launch clones the repository and reads its config: 50 s seen


class ApiError(Exception):
    """The server did not answer: a transport failure, not one of its problems."""


# --- The corpus: both files, one list of entries ---------------------------------------------


def nf_params(tokens: list[str]) -> tuple[dict[str, str], list[str]]:
    """The `--key value` pairs of nf-core arguments, and the tokens left over: a bare flag, or a
    key without a value, cannot go into the launch body's `params`."""
    params: dict[str, str] = {}
    unmapped: list[str] = []
    i = 0
    while i < len(tokens):
        if (
            tokens[i].startswith("--")
            and i + 1 < len(tokens)
            and not tokens[i + 1].startswith("--")
        ):
            params[tokens[i][2:]] = tokens[i + 1]
            i += 2
        else:
            unmapped.append(tokens[i])
            i += 1
    return params, unmapped


def smk_configfile(tokens: list[str]) -> tuple[str | None, list[str]]:
    """The first `--configfile` path of the tokens, and the tokens left over (a second --configfile
    keeps its value: Snakemake takes a list, the 0.0.1 launch body one params file)."""
    configfile: str | None = None
    rest: list[str] = []
    i = 0
    while i < len(tokens):
        if tokens[i] == "--configfile" and i + 1 < len(tokens):
            if configfile is None:
                configfile = tokens[i + 1]
            else:
                rest.extend(("--configfile", tokens[i + 1]))
            i += 2
        else:
            rest.append(tokens[i])
            i += 1
    return configfile, rest


def corpus_entries() -> list[dict]:
    """run_corpus.CORPUS, adapted to what a launch through Spectio sends: nf-core entries as Git
    locations of their pinned releases, the catalog workflows as theirs, and corpus.yaml's
    offcatalog section (Nextflow pipelines outside nf-core) with its own software."""
    rc = _corpus_module()
    out = []
    # (the corpus row, its GitHub source, its software, its tier, its section): nf-core runs docker,
    # as run_corpus launches `-profile test,docker`; an offcatalog row names its own software.
    rows = [
        (e, f"nf-core/{e['name']}", ["docker"], e["tier"], "corpus.yaml:nfcore")
        for e in rc.CORPUS["nfcore"]
    ] + [
        (e, e["repo"], [e["software"]], "manual", "corpus.yaml:offcatalog")
        for e in rc.CORPUS.get("offcatalog", [])
    ]
    for e, source, software, tier, origin in rows:
        params, unmapped = nf_params(str(e.get("args", "")).split())
        out.append(
            {
                "engine": "nextflow",
                "name": e["name"],
                "location": f"https://github.com/{source}.git",
                "revision": str(e["version"]),
                "software": software,
                "base_profiles": ["test"],
                "params": params,
                "params_file": None,
                "workdir": None,
                "main_script": None,
                "unmapped": unmapped
                + [f"env:{k}" for k in e.get("env", {}) if k != "NXF_SYNTAX_PARSER"],
                "nxf_syntax_parser": e.get("env", {}).get("NXF_SYNTAX_PARSER"),
                "tier": tier,
                "class": e.get("class", ""),
                "note": e.get("note", ""),
                "from": origin,
            }
        )
    for e in rc.CORPUS["snakemake_catalog"]:
        configfile, rest = smk_configfile(str(e.get("args", "")).split())
        out.append(
            {
                "engine": "snakemake",
                "name": e["repo"].split("/")[1],
                "location": f"https://github.com/{e['repo']}.git",
                "revision": str(e["tag"]),
                "software": ["conda"],  # every catalog entry's args say --sdm conda
                "base_profiles": [],  # a Snakemake launch takes none: the server deploys conda
                "params": {},
                "params_file": configfile,
                "workdir": e.get("directory"),
                "main_script": e.get("snakefile"),  # none: the pipeline's own workflow/Snakefile
                "unmapped": rest,
                "tier": e["tier"],
                "class": e.get("class", ""),
                "note": e.get("note", ""),
                "from": "corpus.yaml:snakemake_catalog",
            }
        )
    return out


def proposal_entries() -> list[dict]:
    """corpus-proposal-2026-11-30.yaml's pipeline sections, adapted: the pin's tag or commit as
    the revision, its software list as one run each, the test command's --configfile as the
    params file, and the entry's `workdir` and `main_script` (Snakemake: the pipeline's own test
    runs in `.test`, some from `.test/Snakefile`). The module sections are left out: a module run
    needs a server flag."""
    import yaml

    doc = yaml.safe_load((HERE / PROPOSAL).read_text())
    out = []
    for section, engine in (
        ("nextflow_pipelines", "nextflow"),
        ("snakemake_pipelines", "snakemake"),
    ):
        for e in doc.get(section, []):
            pin = e.get("pin") or {}
            revision = str(pin.get("tag") or pin.get("commit") or "")
            configfile, rest = smk_configfile(str(e.get("test", "")).split())
            out.append(
                {
                    "engine": engine,
                    "name": str(e["name"]),
                    "location": str(e["git"]),
                    "revision": revision,
                    "software": [str(s) for s in e.get("software", [])],
                    "base_profiles": ["test"] if engine == "nextflow" else [],
                    "params": {},
                    "params_file": configfile,
                    "workdir": e.get("workdir"),
                    "main_script": e.get("main_script"),
                    "unmapped": rest,
                    "tier": "proposal",
                    "class": "",
                    "note": "",
                    "from": f"corpus-proposal-2026-11-30.yaml:{section}",
                }
            )
    return out


def validate_entries(entries: list[dict]) -> list[str]:
    """One message per invalid field of the merged entries, in run_corpus's words: the revision
    is pinned, the location an https URL of plain tokens ending .git, the params file a plain
    path, the profiles and software plain names, the params plain tokens, the syntax parser
    v1 or v2."""
    rc = _corpus_module()
    errs = []
    for e in entries:
        n = f"{e['from']} entry {e['name']}"
        if not rc.PINNED.fullmatch(e["revision"]):
            errs.append(
                f"{n}: revision {e['revision']!r} is neither a release tag nor a 40-hex commit SHA"
            )
        loc = e["location"]
        if not (
            loc.startswith("https://")
            and loc.endswith(".git")
            and rc.PATH.fullmatch(loc[len("https://") :])
        ):
            errs.append(f"{n}: location {loc!r} is not an https URL of plain tokens ending .git")
        pf = e["params_file"]
        if pf is not None and not (
            rc.PATH.fullmatch(pf) and pf.endswith((".json", ".yaml", ".yml"))
        ):
            errs.append(
                f"{n}: params_file {pf!r} is not a plain path to a .json, .yaml or .yml file"
            )
        for key in ("workdir", "main_script"):
            v = e[key]
            if v is not None and not (
                rc.PATH.fullmatch(v) and not v.startswith("/") and ".." not in v.split("/")
            ):
                errs.append(f"{n}: {key} {v!r} is not a plain path inside the pipeline")
        if e["engine"] == "nextflow" and (e["workdir"] or e["main_script"]):
            errs.append(f"{n}: workdir and main_script are for a Snakemake pipeline")
        if e.get("nxf_syntax_parser") not in (None, "v1", "v2"):
            errs.append(f"{n}: nxf_syntax_parser {e['nxf_syntax_parser']!r} is neither v1 nor v2")
        if not e["software"]:
            errs.append(f"{n}: no software profile named")
        for i, name in enumerate([*e["base_profiles"], *e["software"]]):
            if not PROFILE.fullmatch(name):
                errs.append(f"{n}: profile {i} {name!r} has characters outside [A-Za-z0-9_.-]")
        for key, value in e["params"].items():
            bad = [t for t in (key, str(value)) if not rc.ARG.fullmatch(t)]
            if bad:
                errs.append(f"{n}: params {key}={value!r}: tokens {bad} outside [A-Za-z0-9._/=:,-]")
        if not CATALOG_NAME.fullmatch(catalog_name(e)):
            errs.append(f"{n}: catalog name {catalog_name(e)!r} is not [a-z][a-z0-9-]{{0,31}}")
    return errs


def load_entries() -> list[dict]:
    """The merged corpus, or exit with one message per invalid field, as run_corpus validates
    corpus.yaml before anything else."""
    entries = corpus_entries() + proposal_entries()
    errs = validate_entries(entries) + _corpus_module().validate(_corpus_module().CORPUS)
    if errs:
        sys.exit("the corpus is invalid:\n  " + "\n  ".join(errs))
    return entries


def catalog_name(entry: dict) -> str:
    """`nf-<pipeline>` or `smk-<pipeline>`, lower-cased; a name longer than the catalog's 32
    characters keeps a short digest, so two long names never collide."""
    base = ("nf-" if entry["engine"] == "nextflow" else "smk-") + entry["name"].lower()
    if len(base) <= NAME_MAX:
        return base
    digest = hashlib.sha256(entry["name"].encode()).hexdigest()[:6]
    return f"{base[: NAME_MAX - 7]}-{digest}"


# --- The server's API ------------------------------------------------------------------------


class _UnixHTTP(http.client.HTTPConnection):
    """HTTP on the server's Unix socket, as e2e_client.py opens it."""

    def __init__(self, path: str, timeout: float) -> None:
        super().__init__("127.0.0.1", timeout=timeout)
        self.socket_path = path

    def connect(self) -> None:
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        try:
            sock.settimeout(self.timeout)
            sock.connect(self.socket_path)
        except BaseException:
            sock.close()
            raise
        self.sock = sock


class Api:
    """The server's HTTP API on a tunnel's loopback URL (--server) or its Unix socket (--socket),
    as e2e_client.py speaks it: `Host` and `Origin` name the loopback end a browser would use, so
    the Host allow-list (req. 4) and the cross-site check (req. 7) accept the calls, and the
    session rides in the cookie the ticket exchange set, named after the Host port."""

    def __init__(
        self, server: str | None = None, socket_path: str | None = None, port: int = 8080
    ) -> None:
        if (server is None) == (socket_path is None):
            raise SystemExit("give --server URL or --socket PATH, exactly one")
        if server is not None:
            parts = urlsplit(server)
            name = (parts.hostname or "").lower()
            if (
                parts.scheme != "http"
                or name not in LOOPBACK
                or parts.query
                or (parts.path or "/") != "/"
            ):
                raise SystemExit(
                    f"--server {server!r}: a loopback http:// URL, as the port-forward of"
                    " dev/minikube/smoke.sh makes one (the Host allow-list takes no other name)"
                )
            self.host_header = parts.netloc
            self._new_conn = self._tcp(parts.hostname or name, parts.port or 80)
        else:
            self.host_header = f"127.0.0.1:{port}"
            self._new_conn = self._unix(socket_path)  # type: ignore[arg-type]
        self.socket_path = socket_path
        self.origin = f"http://{self.host_header.lower()}"
        self.cookie: str | None = None

    def _tcp(self, host: str, port: int):
        def new(timeout: float) -> http.client.HTTPConnection:
            return http.client.HTTPConnection(host, port, timeout=timeout)

        return new

    def _unix(self, path: str):
        def new(timeout: float) -> http.client.HTTPConnection:
            return _UnixHTTP(path, timeout)

        return new

    def call(
        self,
        method: str,
        path: str,
        body: dict | None = None,
        headers: dict | None = None,
        timeout: float = 30.0,
    ) -> tuple[int, object, dict[str, list[str]]]:
        """(status, JSON body or its text, headers with their values as lists). An OSError or a
        broken response raises ApiError: the server is gone, not the request wrong."""
        head: dict[str, str] = {
            "Host": self.host_header,
            "Origin": self.origin,
            "Accept": "application/json",
        }
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            head["Content-Type"] = "application/json"
        if self.cookie:
            head["Cookie"] = self.cookie
        if headers:
            head.update(headers)
        conn = self._new_conn(timeout)
        try:
            conn.request(method, path, body=data, headers=head)
            answer = conn.getresponse()
            raw = answer.read()
            cookies = answer.msg.get_all("Set-Cookie") or []
        except (OSError, http.client.HTTPException) as exc:
            where = self.socket_path or self.host_header
            raise ApiError(f"{method} {path} on {where}: {exc}") from None
        finally:
            conn.close()
        try:
            doc = json.loads(raw) if raw else None
        except ValueError:
            doc = {"detail": raw[:300].decode(errors="replace")}
        return answer.status, doc, {"set-cookie": cookies}


def session_cookie(headers: dict[str, list[str]]) -> str | None:
    """`name=value` of the session cookie the exchange set, named after the Host's port."""
    for value in headers.get("set-cookie", []):
        pair = value.split(";", 1)[0].strip()
        if pair.startswith(COOKIE):
            return pair
    return None


def ticket_from_login(spectio: str) -> str:
    """The ticket of `spectio login --print-link --json`, run on this machine, as e2e_client.py
    gets one for the server on this node (a socket, or a local server)."""
    try:
        out = subprocess.run(
            [spectio, "login", "--print-link", "--json"], capture_output=True, text=True, timeout=60
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise SystemExit(f"{spectio} login --print-link --json cannot run here: {exc}") from None
    if out.returncode != 0:
        raise SystemExit(f"{spectio} login --print-link --json failed: {out.stderr.strip()[:300]}")
    for line in out.stdout.splitlines():
        if (m := SENTINEL.fullmatch(line)) and (t := json.loads(m[1]).get("ticket")):
            if isinstance(t, str) and TICKET.fullmatch(t):
                return t
    raise SystemExit(f"{spectio} login --print-link --json printed no ticket")


def ticket_from_key(api: Api, key: str) -> str:
    """A link minted with the server key (POST /api/v1/auth/links): for a server behind a
    port-forward, where the key lives on the server's side only."""
    status, doc, _ = api.call(
        "POST", f"{PROBLEMS}/auth/links", headers={"Authorization": f"Bearer {key}"}
    )
    if status != 200 or not isinstance(doc, dict):
        raise SystemExit(f"the server gave no link for its key: HTTP {status}: {doc}")
    ticket = str(doc.get("url", "")).partition("#")[2]
    if not TICKET.fullmatch(ticket):
        raise SystemExit("the server's link holds no ticket")
    return ticket


def sign_in(api: Api, spectio: str, server_key: str | None) -> None:
    """Exchange a ticket (from the server key, else from `spectio login`) for the session cookie."""
    ticket = ticket_from_key(api, server_key) if server_key else ticket_from_login(spectio)
    status, doc, headers = api.call(
        "POST", f"{PROBLEMS}/auth/magic-links:exchange", {"ticket": ticket}
    )
    if status != 204:
        raise SystemExit(f"the ticket was refused: HTTP {status}: {doc}")
    cookie = session_cookie(headers)
    if cookie is None:
        raise SystemExit("the exchange set no session cookie")
    api.cookie = cookie


def problem_summary(status: int, doc: object) -> str:
    """One line for a problem's document: its detail, then each error's field and message."""
    if not isinstance(doc, dict):
        return f"HTTP {status}: {doc}"
    line = str(doc.get("detail", ""))[:200]
    errors = doc.get("errors")
    if isinstance(errors, list):
        line = "; ".join(
            [
                line,
                *(f"{e.get('field')}: {e.get('message')}" for e in errors if isinstance(e, dict)),
            ]
        )[:300]
    return f"HTTP {status}: {line}"


# --- One run ---------------------------------------------------------------------------------


def register(api: Api, entry: dict) -> str:
    """The pipeline in the server's catalog, with its Git source and pinned revision. An entry
    that exists (409) is fine: the run below repeats location and revision itself."""
    body: dict = {
        "name": catalog_name(entry),
        "engine": entry["engine"],
        "location": entry["location"],
        "revision": entry["revision"],
    }
    if entry["params_file"]:
        body["params_file"] = entry["params_file"]
    status, doc, _ = api.call("POST", f"{PROBLEMS}/catalog", body)
    if status == 201:
        return "registered"
    if status == 409:
        return "exists"
    return f"failed: {problem_summary(status, doc)}"


def engine_profiles(entry: dict, software: str) -> list[str]:
    """The engine profiles of a run: nf-core's `-profile test,<software>`. A Snakemake launch
    names none: its software comes from the environment (a profile named `conda` would be read
    as the workflow's own profiles/conda directory, api §5.7)."""
    return [*entry["base_profiles"], software] if entry["engine"] == "nextflow" else []


def launch_body(
    entry: dict,
    software: str,
    execution_profile: str | None,
    params: dict,
    mem_mib: int | None = None,
) -> dict:
    """The 0.0.1 body of POST /runs (api §5): the Git workflow with its pinned revision, the
    engine's profiles, and the effective parameters. `execution_profile` says where and with
    which software it runs; `{software}` in it stands for the run's software
    (`slurm-{software}` is `slurm-apptainer`). `mem_mib` is the run's default memory per job:
    a Snakemake rule without `resources:` gets 1000 MB, and fastp or xengsort were OOM-killed."""
    eng = "nf" if entry["engine"] == "nextflow" else "smk"
    workflow = {
        "location": entry["location"],
        "revision": entry["revision"],
        "engine": entry["engine"],
    }
    # A Snakemake pipeline's own test (api §5.6): its directory, config file and Snakefile.
    for key in ("workdir", "params_file", "main_script"):
        if entry.get(key):
            workflow[key] = entry[key]
    # A Nextflow release the strict config parser rejects (corpus.yaml env NXF_SYNTAX_PARSER=v1).
    if entry["engine"] == "nextflow" and entry.get("nxf_syntax_parser"):
        workflow["nxf_syntax_parser"] = entry["nxf_syntax_parser"]
    body = {
        "workflow": workflow,
        "name": f"t1-{eng}-{entry['name'].lower()}-{software}",
        "profiles": engine_profiles(entry, software),
        "params": params,
    }
    if execution_profile:
        body["execution_profile"] = execution_profile.replace("{software}", software)
    if mem_mib:
        body["default_resources"] = {"mem_mib": mem_mib}
    return body


def follow(api: Api, run_id: str, name: str, timeout: float, poll: float) -> tuple[dict, str]:
    """The run's last detail and how it got there: its end state, or 'timeout' after a cancel,
    or 'error' when GET_TRIES polls in a row stopped answering."""
    deadline = time.monotonic() + timeout
    seen, fails = "", 0
    while True:
        try:
            status, doc, _ = api.call("GET", f"{PROBLEMS}/runs/{run_id}")
        except ApiError as exc:  # a server restarting: the run goes on, so poll again
            status, doc = 0, {"detail": str(exc)[:200]}
        if status == 200 and isinstance(doc, dict) and "state" in doc:
            fails = 0
            state = str(doc.get("state"))
            if state != seen:
                print(f"  {name}: {state} tasks={doc.get('task_counts') or {}}", flush=True)
                seen = state
            if state in ENDED:
                return doc, state
        else:
            fails += 1
            if fails >= GET_TRIES:
                return {"state": "error", "detail": problem_summary(status, doc)}, "error"
        if time.monotonic() >= deadline:
            api.call("POST", f"{PROBLEMS}/runs/{run_id}:cancel")
            until = time.monotonic() + CANCEL_WAIT_S
            while time.monotonic() < until:
                time.sleep(min(poll, 5.0))
                status, doc, _ = api.call("GET", f"{PROBLEMS}/runs/{run_id}")
                if status == 200 and isinstance(doc, dict) and doc.get("state") in ENDED:
                    return doc, "timeout"
            return doc if isinstance(doc, dict) else {}, "timeout"
        time.sleep(poll)


def failure_summary(detail: dict) -> str | None:
    """The run's own failure (its last message), else the first failed task, or None."""
    last = detail.get("failure")
    if isinstance(last, dict) and last.get("message"):
        return str(last["message"])[:300]
    failures = detail.get("failures") or []
    if failures and isinstance(failures[0], dict):
        first = failures[0]
        where = first.get("process_or_rule") or first.get("process") or "a task"
        why = first.get("exit")
        return f"{where} exit {why}" if why is not None else str(where)[:300]
    return None


def run_one(
    api: Api,
    entry: dict,
    software: str,
    registered: str,
    execution_profile: str | None,
    timeout: float,
    poll: float,
    mem_mib: int | None = None,
) -> dict:
    """Register once, launch, follow to the end, and collect the row."""
    name = f"{entry['name']}/{software}"
    row = {
        "engine": entry["engine"],
        "pipeline": entry["name"],
        "source": entry["location"][len("https://") : -len(".git")],
        "software": software,
        "executor": execution_profile or "default",
        "result": "error",
        "revision": entry["revision"],
        "run_id": None,
        "seconds": None,
        "task_counts": {},
        "failure": None,
        "registered": registered,
        "params_file": entry["params_file"],
        "workdir": entry.get("workdir"),
        "main_script": entry.get("main_script"),
        "params_sent": dict(entry["params"]),
        "unmapped": list(entry["unmapped"]),
        "profiles_sent": engine_profiles(entry, software),
    }
    params = dict(entry["params"])
    if entry["engine"] == "nextflow":
        params.setdefault("outdir", "results")  # required, and no nf-core test profile sets it
    row["params_sent"] = params
    t0 = time.monotonic()
    status, doc, _ = api.call(
        "POST",
        f"{PROBLEMS}/runs",
        launch_body(entry, software, execution_profile, params, mem_mib),
        timeout=SLOW_S,
    )
    if status not in (201, 202) or not isinstance(doc, dict):  # 202: preparing in the background (api §5.16)
        row["result"], row["failure"] = "launch-refused", problem_summary(status, doc)
        print(f"FAIL  {entry['engine']:9s} {name}: launch refused: {row['failure']}", flush=True)
        return row
    row["run_id"] = run_id = str(doc.get("id"))
    detail, how = follow(api, run_id, name, timeout, poll)
    row["result"] = how if how in ("error", "timeout") else detail.get("state", "error")
    row["failure"] = failure_summary(detail)
    if how == "error":  # the polls stopped answering: say what they last saw
        row["failure"] = detail.get("detail") or row["failure"]
    row["task_counts"] = detail.get("task_counts") or {}
    if how == "timeout":
        row["failure"] = row["failure"] or f"still {detail.get('state', '?')} after {timeout:.0f} s"
    if execution_profile:
        row["executor"] = execution_profile.replace("{software}", software)
    else:
        used = detail.get("environment")
        row["executor"] = str((used.get("name") if isinstance(used, dict) else used) or "default")
    row["seconds"] = round(time.monotonic() - t0)
    print(
        f"{'PASS' if row['result'] == 'succeeded' else 'FAIL'}  {entry['engine']:9s} "
        f"{name:44s} {row['seconds']:6d}s  run {run_id}",
        flush=True,
    )
    return row


# --- The matrix ------------------------------------------------------------------------------

COLUMNS = ("engine", "pipeline", "source", "software", "executor", "result")


def cell(value: object) -> str:
    """A Markdown cell: pipes and newlines out, empty for None."""
    if value is None:
        return ""
    return str(value).replace("|", "\\|").replace("\n", " ")


def write_matrix(out: Path, rows: list[dict], meta: dict) -> None:
    (out / "matrix.json").write_text(json.dumps({"meta": meta, "rows": rows}, indent=2) + "\n")
    head = f"| {' | '.join(COLUMNS)} | seconds | run | failure |"
    lines = [head, f"| {' | '.join('---' for _ in COLUMNS)} | ---: | --- | --- |"]
    for row in rows:
        lines.append(
            f"| {' | '.join(cell(row.get(c)) for c in COLUMNS)} | {cell(row.get('seconds'))} "
            f"| {cell(row.get('run_id'))} | {cell(row.get('failure'))} |"
        )
    counts: dict[str, int] = {}
    for row in rows:
        counts[str(row["result"])] = counts.get(str(row["result"]), 0) + 1
    lines.append("")
    lines.append(f"{len(rows)} runs: " + ", ".join(f"{k} {v}" for k, v in sorted(counts.items())))
    (out / "matrix.md").write_text("\n".join(lines) + "\n")


def run(argv: list[str], api: Api | None = None) -> int:
    """The whole drive; `api` replaces the real one (the unit tests). Returns the exit code."""
    args = parse_args(argv)
    entries = load_entries()
    selected = [
        e
        for e in entries
        if (not args.engine or e["engine"] == args.engine)
        and (not args.name or e["name"] == args.name)
    ]
    if args.list:
        for e in selected:
            soft = ",".join(e["software"])
            print(f"{e['engine']:9s} {e['name']:32s} {e['revision'][:8]:8s} {soft:32s} {e['from']}")
        return 0
    if args.all and (args.engine or args.name):
        sys.exit("--all selects everything; drop it beside --engine or --name")
    runs = selected_runs(selected, args.software)
    if args.limit is not None:
        runs = runs[: args.limit]
    if not runs:
        sys.exit("nothing selected")
    out = _corpus_module().make_workdir(args.out)
    print(f"out: {out}", flush=True)
    api = api if api is not None else Api(args.server, args.socket, args.port)
    try:
        sign_in(api, args.spectio, args.server_key or os.environ.get("SPECTIO_SERVER_KEY"))
    except ApiError as exc:
        sys.exit(f"the server does not answer: {exc}")
    meta = {
        "server": args.server or f"socket:{args.socket}",
        "executor": args.execution_profile or "",
        "timeout_s": args.timeout,
        "when": time.strftime("%Y-%m-%dT%H:%M:%S"),
    }
    rows: list[dict] = []
    registered: dict[int, str] = {}
    for entry, software in runs:
        if id(entry) not in registered:
            try:
                registered[id(entry)] = register(api, entry)
            except ApiError as exc:
                registered[id(entry)] = f"failed: {exc}"
        try:
            rows.append(
                run_one(
                    api,
                    entry,
                    software,
                    registered[id(entry)],
                    args.execution_profile,
                    args.timeout,
                    args.poll,
                    args.default_mem_mib,
                )
            )
        except ApiError as exc:
            row = {c: "" for c in COLUMNS}
            row |= {
                "engine": entry["engine"],
                "pipeline": entry["name"],
                "result": "error",
                "failure": str(exc)[:300],
            }
            rows.append(row)
    write_matrix(out, rows, meta)
    bad = [r for r in rows if r.get("result") != "succeeded"]
    print(
        f"{'PASS' if rows and not bad else 'FAIL'}: {len(rows) - len(bad)}/{len(rows)} succeeded; "
        f"matrix: {out / 'matrix.md'}",
        flush=True,
    )
    return 1 if bad or not rows else 0


def selected_runs(selected: list[dict], software: str | None = None) -> list[tuple[dict, str]]:
    """(entry, software) pairs in corpus order: one run per software profile of an entry, or with
    `software` one run per entry with that software (the corpus' lists name what an engine
    supports; this host runs the one it has)."""
    return [(e, s) for e in selected for s in ([software] if software else e["software"])]


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(
        description=__doc__.splitlines()[0], formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument(
        "--server", help="http://127.0.0.1:PORT of a tunnel, as dev/minikube/smoke.sh makes one"
    )
    ap.add_argument(
        "--socket", help="the server's Unix socket, on the machine that serves (like e2e_client)"
    )
    ap.add_argument(
        "--port",
        type=int,
        default=8080,
        help="with --socket: the Host header's port (default 8080)",
    )
    ap.add_argument(
        "--server-key",
        help="POST /api/v1/auth/links mints the link (a port-forwarded server);"
        " else SPECTIO_SERVER_KEY, else `spectio login --print-link --json`",
    )
    ap.add_argument("--spectio", default="spectio", help="the spectio binary of the login flow")
    ap.add_argument("--engine", choices=["nextflow", "snakemake"])
    ap.add_argument("--name", help="one pipeline of the corpus, by its name")
    ap.add_argument("--all", action="store_true", help="explicitly run every entry (the default)")
    ap.add_argument("--limit", type=int, help="run at most N runs")
    ap.add_argument(
        "--execution-profile",
        help="the execution profile (the matrix's executor column); {software} stands for the"
        " run's software (slurm-{software}: slurm-apptainer, slurm-conda)",
    )
    ap.add_argument(
        "--default-mem-mib",
        type=int,
        help="the launch's default memory per job, in MiB (default_resources.mem_mib)",
    )
    ap.add_argument(
        "--software",
        choices=["conda", "apptainer", "singularity", "docker"],
        help="run every selected entry with this software instead of the lists in the corpus",
    )
    ap.add_argument(
        "--timeout", type=float, default=TIMEOUT_S, help="per run, in seconds (default 7200)"
    )
    ap.add_argument("--poll", type=float, default=POLL_S, help="seconds between two polls of a run")
    ap.add_argument(
        "--out",
        help="where matrix.json and matrix.md go; default a fresh private"
        " directory under ${TMPDIR:-/tmp}, checked like run_corpus's --workdir",
    )
    ap.add_argument("--list", action="store_true", help="print the merged corpus and exit")
    args = ap.parse_args(argv)
    if args.limit is not None and args.limit < 1:
        ap.error("--limit must be at least 1")
    if args.poll < 0 or args.timeout < 0:
        ap.error("--poll and --timeout must not be negative")
    return args


def _corpus_module():
    """run_corpus (this directory), whose corpus loading, validation and workdir checks are
    reused. Imported here, not at the top, so `--help` runs under a bare python3 without yaml."""
    if str(HERE) not in sys.path:
        sys.path.insert(0, str(HERE))
    import run_corpus

    return run_corpus


def main(argv: list[str] | None = None) -> int:
    return run(argv)


if __name__ == "__main__":
    sys.exit(main())

"""Fixtures of the API tests (P1 Tasks 17 and 18).

`authed_client` is a TestClient on `http://127.0.0.1:<port>` with that Origin (dev-env §15.3 req. 4
and 7) and a session cookie (req. 2, P1 Task 12); the API is served in local mode only until
P1 Task 16 (inbox #86). `client` is the same app on a machine that looks shared, so its API is
not mounted. `served` is the app on a real port, and `session` the cookie a browser holds there.
"""

import subprocess
import threading
import time
from collections.abc import Iterator
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import httpx2
import pytest
import uvicorn
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import insert, update

from spectio.computes import runner_view
from spectio.config import Settings
from spectio.runner.pipeline import snapshot
from spectio.runner.rundir import RunManifest, Workflow
from spectio.runner.spool import read_spool
from spectio_server import app as app_mod
from spectio_server.api import computes, remote_pipeline, runner_computes
from spectio_server.app import create_app
from spectio_server.auth.middleware import cookie_name
from spectio_server.projector.ingest import ingest
from spectio_server.stages.freeze import StageSources
from spectio_server.store.runs import insert_run
from spectio_server.store.schema import principals, run_stages, runs, tasks, users
from spectio_server.store.writer import Writer

from ..conftest import free_port

SYNTHETIC = Path(__file__).resolve().parents[4] / "tests" / "pipelines" / "synthetic"
FIXTURES = Path(__file__).resolve().parents[4] / "tests" / "fixtures" / "engine-events"
FLAKY_RUN = "run_01K8T2F1XTVRES000000000000"  # the run of every converted T2 fixture
ENGINE_VERSIONS = {"nextflow": "26.10.4", "snakemake": "9.27.1"}


class QuietEngine:
    """The default target engine of every test client (CR-01): a `nextflow config` that answers
    `{"params": {}}` and exits 0, so no test starts the JVM and every launch sees complete
    sources. A test that needs another answer replaces `client.app.state.target_engine` (the
    `ConfigEngine` of test_defaults, the `FakeEngine` of test_targets)."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, list[str]]] = []

    def __call__(self, engine: str, argv: list[str]) -> tuple[int, str, str]:
        self.calls.append((engine, list(argv)))
        return 0, '{"params": {}}', ""


def client_for(
    settings: Settings, writer: Writer, web_dir: Path | None = None, *, signed_in: bool = True
) -> TestClient:
    """`web_dir` is the built screens (P1 Task 19); none by default, so `/` is the plain page.
    `signed_in`: the client holds a session cookie, as after the link exchange (P1 Task 12)."""
    app = create_app(settings, writer, web_dir=web_dir or Path("/nonexistent/web/dist"))
    app.state.engine_versions = lambda: dict(ENGINE_VERSIONS)  # no login shell in the tests
    app.state.target_engine = QuietEngine()  # CR-01: no real nextflow behind a test launch
    origin = f"http://127.0.0.1:{settings.port}"  # what a browser on the loopback sends (req. 4, 7)
    client = TestClient(app, base_url=origin, headers={"Origin": origin})
    if signed_in:
        client.cookies.set(cookie_name(f"127.0.0.1:{settings.port}"), app.state.sessions.create())
    return client


@pytest.fixture
def authed_client(settings: Settings, writer: Writer) -> TestClient:
    return client_for(settings, writer)


@pytest.fixture
def client(settings: Settings, writer: Writer, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    """The app on a machine that looks shared: no `/api/v1` route is mounted (inbox #86)."""
    with monkeypatch.context() as patch:  # create_app decides once: the others stay lone
        patch.setattr(app_mod, "shared_host", lambda: "a process of uid 1001 runs here")
        return client_for(settings, writer)


def add_run(
    writer: Writer,
    settings: Settings,
    run_id: str,
    name: str,
    state: str = "queued",
    *,
    engine: str = "nextflow",
    created_at: datetime | None = None,
    location: str | None = None,
    **values: Any,
) -> str:
    """A run and its launch 1, as `POST /runs` writes them, then `values` set on the run.
    Returns the launch's ID."""
    manifest = RunManifest(
        run_id=run_id,
        name=name,
        workflow=Workflow.model_validate(
            {"location": location or f"/pipelines/{engine}", "engine": engine}
        ),
        params={"reads": 4},
        profiles=[],
        created_at=created_at or datetime.now(UTC),
    )

    def write(conn: Any) -> str:
        launch_id = insert_run(
            conn,
            manifest,
            source="local",
            runs_root=settings.runs_root,
            now=manifest.created_at,
            state=state,
            origin="ui",
            workflow_name=f"lab/{engine}",
            workflow_version="1.2.0" if engine == "nextflow" else None,
        )
        if values:
            conn.execute(update(runs).where(runs.c.id == run_id).values(**values))
        return launch_id

    return writer.submit(write).result()


def replay(
    writer: Writer,
    tmp_path: Path,
    launch_id: str,
    fixture: str,
    run_id: str,
    subs: dict[str, str] | None = None,
    runs_root: Path | None = None,
) -> None:
    """A T2 fixture read through the real spool reader and ingested, batch by batch, with each
    `subs` key (a placeholder such as `<launch>/work`) replaced by its value, in order;
    `runs_root`: the projector keeps the event paths under that root (attempt work dirs)."""
    launch_dir = tmp_path / "spool-launch"
    (launch_dir / ".spectio" / "events").mkdir(mode=0o700, parents=True)
    (launch_dir / ".spectio").chmod(0o700)
    target = launch_dir / ".spectio" / "events" / "nf-spectio-1-0001.jsonl"
    text = (FIXTURES / fixture).read_text()
    for old, new in (subs or {}).items():
        text = text.replace(old, new)
    target.write_text(text)
    target.chmod(0o600)
    cursor: dict[str, int] = {}
    while (batch := read_spool(launch_dir, run_id, 1, cursor, max_lines=100)).events:
        sources = None if runs_root is None else StageSources(None, runs_root)
        writer.submit(partial(ingest, launch_id=launch_id, batch=batch, sources=sources)).result()
        cursor = batch.cursor


@pytest.fixture
def replayed_flaky(settings: Settings, writer: Writer, tmp_path: Path) -> str:
    """The T2 `flaky` run of Nextflow 26.10.4, launched from the UI and replayed: no head report,
    so its head is unknown."""
    launch_id = add_run(writer, settings, FLAKY_RUN, "rnaseq-flaky")
    replay(writer, tmp_path, launch_id, "nextflow-26.10.4_plugin_flaky.spool.jsonl", FLAKY_RUN)
    return FLAKY_RUN


SEEDED_RUN = "run_01K8T2F1XTVRES000000000001"


@pytest.fixture
def seeded_stages(settings: Settings, writer: Writer) -> str:
    """A run with two stages and three processes, written directly (P1 Task 27 fills them)."""
    add_run(writer, settings, SEEDED_RUN, "rnaseq-staged", "running")
    now = datetime.now(UTC)

    def write(conn: Any) -> None:
        for stage_id, position, name, source, state in (
            ("align", 2, "Align", "declared", "not_started"),
            ("detected:1", 1, "Quality control", "detected", "running"),
        ):
            conn.execute(
                insert(run_stages).values(
                    id=f"stg_{position}",
                    created_at=now,
                    run_id=SEEDED_RUN,
                    stage_id=stage_id,
                    position=position,
                    name=name,
                    source=source,
                    state=state,
                    task_counts={"running": 1} if state == "running" else {},
                )
            )
        processes: tuple[tuple[str, str | None], ...] = (
            ("NFCORE_RNASEQ:RNASEQ:FASTQC", "detected:1"),
            ("NFCORE_RNASEQ:RNASEQ:ALIGN:STAR", "align"),
            ("NFCORE_RNASEQ:RNASEQ:MULTIQC", None),
        )
        for i, (process, stage) in enumerate(processes):
            conn.execute(
                insert(tasks).values(
                    id=f"tsk_0{i}",
                    created_at=now,
                    run_id=SEEDED_RUN,
                    process_or_rule=process,
                    tag="S1",
                    state="running" if i == 0 else "not_scheduled",
                    stage_id=stage,
                )
            )

    writer.submit(write).result()
    return SEEDED_RUN


@pytest.fixture
def synthetic() -> Path:
    return SYNTHETIC


def git(*args: str, cwd: Path) -> None:
    subprocess.run(
        ["git", "-c", "user.name=t", "-c", "user.email=t@example.org", *args],  # noqa: S607
        cwd=cwd,
        check=True,
        capture_output=True,
    )


@pytest.fixture
def git_repo(tmp_path: Path) -> Path:
    """A local repository `<tmp>/repos/lab/hello` with a Nextflow pipeline, tagged v1.0."""
    repo = tmp_path / "repos" / "lab" / "hello"
    repo.mkdir(parents=True)
    (repo / "main.nf").write_text("workflow { println 'hello' }\n")
    (repo / "nextflow.config").write_text(
        "manifest {\n    name = 'lab/hello'\n    version = '1.0'\n}\n"
        "profiles {\n    local { executor.name = 'local' }\n}\n"
    )
    git("init", "-q", "-b", "main", cwd=repo)
    git("add", ".", cwd=repo)
    git("commit", "-q", "-m", "first", cwd=repo)
    git("tag", "v1.0", cwd=repo)
    return repo


@pytest.fixture(autouse=True)
def lone_host(monkeypatch: pytest.MonkeyPatch) -> None:
    """The API tests run as on one person's machine, whatever the test host is (SEC-P3T17-06)."""
    monkeypatch.setattr(app_mod, "shared_host", lambda: None)


@pytest.fixture
def served_app(settings: Settings, writer: Writer) -> FastAPI:
    return create_app(settings, writer)


@pytest.fixture
def session(served_app: FastAPI, served: str) -> dict[str, str]:
    """The cookie of a signed-in browser on `served` (P1 Task 12), named after its port."""
    return {cookie_name(served.removeprefix("http://")): served_app.state.sessions.create()}


@pytest.fixture
def served(served_app: FastAPI) -> Iterator[str]:
    """The app on a real loopback port, as `spectio serve` runs it."""
    app = served_app
    port = free_port()
    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=port,
        lifespan="off",
        log_level="warning",
        timeout_graceful_shutdown=1,
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        thread.join(0.01)
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    thread.join(10)


# --- The central mode of P4 plan §4 (T5): shared by the authz and sharing tests ---------------

RUNS = "/api/v1/runs"
CENTRAL = "central"


def gate(run_id: str) -> str:
    """The 404 detail of a run the caller cannot see (`runs_read.run_row`'s own text)."""
    return f"no run {run_id[:64]!r}"


def behind(response: Any, run_id: str) -> None:
    """The response is the authz gate itself: 404, the run family's own text, nothing leaked."""
    assert response.status_code == 404, response.text
    assert response.json()["detail"] == gate(run_id), response.text


def not_behind(response: Any, run_id: str) -> None:
    """The gate passed: the route itself answered, whatever it answered."""
    assert not (response.status_code == 404 and response.json().get("detail") == gate(run_id)), (
        response.text
    )


def launch(client: TestClient, location: Path = SYNTHETIC / "nextflow") -> str:
    """A run of the pipeline at `location`, `202` at once (api §5.16), then prepared: it answers
    its ID once it is `queued` (or `failed`)."""
    body = {"workflow": {"location": str(location), "engine": "nextflow"}}
    response = client.post(RUNS, json=body)
    assert response.status_code == 202, response.text
    run_id = str(response.json()["id"])
    wait_prepared(client, run_id)
    return run_id


def settled(client: TestClient, response: Any) -> Any:
    """For tests of what a launch checks, not of how it answers: the `202` waited out, then the
    old shape of the answer (api §5.16) -- `201` with the run once `queued`, `422` with the
    failure's message once `failed`, whose `field: message` lines become the problem's errors."""
    if response.status_code != 202:
        return response
    run = wait_prepared(client, response.json()["id"])
    if run["state"] != "failed":
        return httpx2.Response(201, json=run, headers=response.headers)
    message = run["failure"]["message"]
    errors = []
    for part in message.split("; "):
        field, _, text = part.partition(": ")
        errors.append({"field": field, "message": text})
    return httpx2.Response(
        422,
        json={"type": "/problems/validation-failed", "errors": errors, "failure": run["failure"]},
        headers={"content-type": "application/problem+json"},
    )


def wait_prepared(client: TestClient, run_id: str, timeout: float = 30.0) -> dict[str, Any]:
    """Api §5.16: the run, read again until its preparation is done (`preparing` left behind)."""
    deadline = time.monotonic() + timeout
    while True:
        found = client.get(f"{RUNS}/{run_id}")
        assert found.status_code == 200, found.text
        run = found.json()
        if run["state"] != "preparing":
            return dict(run)
        assert time.monotonic() < deadline, f"run {run_id} still preparing after {timeout} s"
        time.sleep(0.02)


@pytest.fixture
def central(settings: Settings, writer: Writer, monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    """The app in central mode and one client per persona, each with its own session.

    Alice owns the run under test; bob is the group member it is shared with; carol another
    user; dave an instance admin. `usr_*` IDs, not `new_id`, so a failure names its persona."""
    monkeypatch.setenv("SPECTIO_AUTH_MODE", CENTRAL)
    app = create_app(settings, writer, web_dir=Path("/nonexistent/web/dist"))
    app.state.engine_versions = lambda: dict(ENGINE_VERSIONS)
    app.state.target_engine = QuietEngine()

    def stand_in(request: Any) -> Any:
        """A launch reads the caller's runner's computes (api §5.13): these tests are about who
        sees what, so a plain runner stands in. The real channel is tests/security's."""
        return runner_computes._parse(runner_view(settings))

    monkeypatch.setattr(computes, "runner_files", stand_in)
    # and for a launch's folder (api §5.2), read on this machine
    monkeypatch.setattr(
        remote_pipeline, "_ask", lambda app, owner, args, field: snapshot(args, None)
    )
    origin = f"http://127.0.0.1:{settings.port}"
    cookie = cookie_name(f"127.0.0.1:{settings.port}")
    ids: dict[str, str] = {}
    clients: dict[str, TestClient] = {}
    now = datetime.now(UTC)

    def person(name: str, role: str) -> TestClient:
        pid = f"usr_{name}"

        def write(conn: Any) -> None:
            conn.execute(
                insert(principals).values(
                    id=pid, kind="user", display_name=name, created_at=now, created_by=pid
                )
            )
            conn.execute(insert(users).values(principal_id=pid, instance_role=role, created_at=now))

        writer.submit(write).result()
        ids[name] = pid
        client = TestClient(app, base_url=origin, headers={"Origin": origin})
        client.cookies.set(cookie, app.state.sessions.create(pid))
        clients[name] = client
        return client

    for name, role in (("alice", "user"), ("bob", "user"), ("carol", "user"), ("dave", "admin")):
        person(name, role)
    return SimpleNamespace(app=app, ids=ids, clients=clients, settings=settings, writer=writer)

"""A central launch of a pipeline folder on the cluster (api §5.2): the caller's runner checks the
folder against its `allowed_locations` and reads it; the server never opens it.

The runner here has its own data and runs directories and its own `allowed_locations`; the
server's ways to open a folder are made to fail."""

import json
import shutil
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import select, update

from spectio.runner import channel, pipeline, resume
from spectio_server.api import (
    configpreview,
    graph,
    relaunch,
    remote_pipeline,
    runs_write,
    workflows,
)
from spectio_server.store.schema import launches, runner_commands, runs

from ..api.conftest import SYNTHETIC, settled
from .test_runner_binding import RUNS, central, rows, runner_view  # noqa: F401 - `central`
from .test_runner_fetch import runner_of, tick


@contextmanager
def runner(
    server: SimpleNamespace, person: Any, allowed: list[str], runs_root: Path | None = None
) -> Iterator[list[str]]:
    """`person`'s runner polling: it answers as `ChannelSink` does; yields the ops it was asked."""
    state = server.app.state
    asked: list[str] = []
    stop = threading.Event()
    runs_root = runs_root or server.settings.runs_root

    def serve() -> None:
        while not stop.is_set():
            state.channel.seen(person.runner_id)
            for request in state.channel.take(person.runner_id):
                asked.append(request.op)
                if request.op == "computes":
                    answer = {"ok": True, "result": runner_view(server.settings)}
                else:
                    body = {"op": request.op, "run_id": request.run_id, "args": request.args}
                    answer = channel.answer_request(runs_root, body, allowed)
                state.channel.answer(person.runner_id, request.id, answer)
            stop.wait(0.01)

    state.channel.seen(person.runner_id)
    thread = threading.Thread(target=serve, daemon=True)
    thread.start()
    try:
        yield asked
    finally:
        stop.set()
        thread.join(5)


@pytest.fixture
def folder(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    where = tmp_path.resolve() / "cluster" / "pipeline"
    shutil.copytree(SYNTHETIC / "nextflow", where)

    def server_opens(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("the server opened a folder of the runner's")

    for module, name in (
        (runs_write, "local_dir"),
        (runs_write, "resolve"),
        (relaunch, "resolve"),
        (workflows, "resolve"),
        (graph, "resolve"),
        (configpreview, "resolve"),
    ):
        monkeypatch.setattr(module, name, server_opens)
    monkeypatch.setattr(relaunch, "check_dirs", server_opens)
    monkeypatch.setattr(resume, "processes_in", lambda directory: [])  # /proc: Linux only
    return where


def post(person: Any, url: str, body: dict[str, Any]) -> Any:
    return settled(person.browser, person.browser.post(url, json=body))


def launch(folder: Path, **more: Any) -> dict[str, Any]:
    return {"workflow": {"location": str(folder), "engine": "nextflow"}, **more}


def test_a_folder_of_the_runners_launches_and_resumes(
    central: SimpleNamespace,  # noqa: F811
    folder: Path,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    alice = central.alice
    alice.connect()
    allowed = [str(folder.parent)]
    with runner(central, alice, allowed) as asked:
        response = post(alice, RUNS, launch(folder))
    assert response.status_code == 201, response.text
    run_id = response.json()["id"]
    assert asked.count("pipeline") == 2  # the check of the POST, then the read
    (command,) = rows(central, select(runner_commands))
    assert command.payload["location"] == str(folder)
    assert not list(central.settings.data_dir.glob("runner-*"))  # the copy is gone
    with runner(central, alice, allowed) as asked:
        template = alice.browser.get(f"{RUNS}/{run_id}:launch-template")
    assert template.status_code == 200, template.text
    assert asked.count("pipeline") == 1
    monkeypatch.setattr(remote_pipeline, "TIMEOUT_S", 0.1)
    away = alice.browser.get(f"{RUNS}/{run_id}:launch-template")  # the runner stopped polling
    assert away.status_code == 200, away.text

    settings = runner_of(tmp_path, allowed)
    (spec,) = tick(central, settings, monkeypatch).specs
    assert spec.location == folder

    session = "0b1c2d3e-1111-2222-3333-444455556666"

    def ended(conn: Any) -> None:
        conn.execute(update(runs).where(runs.c.id == run_id).values(state="failed"))
        conn.execute(
            update(launches).where(launches.c.run_id == run_id).values(engine_session_id=session)
        )

    central.writer.submit(ended).result()
    with runner(central, alice, allowed, settings.runs_root) as asked:
        child = post(alice, f"{RUNS}/{run_id}:relaunch", {"mode": "resume"})
    assert child.status_code == 201, child.text
    assert {"prove", "pipeline"} <= set(asked)
    query = select(runner_commands).where(runner_commands.c.run_id == child.json()["id"])
    (command,) = rows(central, query)
    assert command.payload["location"] == str(folder)
    assert command.payload["resume_of"]["parent_run_id"] == run_id


@pytest.mark.parametrize("how", ["outside", "a-link-out", "missing", "too-large"])
def test_the_runner_refuses_the_folder(
    central: SimpleNamespace,  # noqa: F811
    folder: Path,
    how: str,
) -> None:
    alice = central.alice
    alice.connect()
    allowed = [str(folder.parent)]
    path = folder
    if how == "outside":
        allowed = [str(folder.parent / "elsewhere")]
    elif how == "a-link-out":
        inside = folder.parent / "inside"
        inside.mkdir()
        (inside / "link").symlink_to(folder)
        allowed, path = [str(inside)], inside / "link"
    elif how == "missing":
        path = folder / "nothing"
    else:
        for i in range(5):  # over the total the runner sends
            (folder / f"big{i}.nf").write_bytes(b"/" * pipeline.MAX_FILE)
    with runner(central, alice, allowed):
        response = post(alice, RUNS, launch(path))
    if how == "too-large":  # read by the preparation, not by the check of the POST
        assert response.json()["failure"]["class"] == "input_check", response.text
        assert "too large" in response.text
    else:
        assert response.status_code == 422, response.text
        assert response.json()["errors"][0]["field"] == "workflow.location"
        assert rows(central, select(runs)) == []
    assert rows(central, select(runner_commands)) == []


def test_only_the_callers_runner_is_asked(
    central: SimpleNamespace,  # noqa: F811
    folder: Path,
) -> None:
    alice, bob = central.alice, central.bob
    alice.connect()
    bob.connect()
    with runner(central, bob, [str(folder.parent)]) as asked:
        response = post(alice, RUNS, launch(folder))
    assert response.status_code == 503, response.text
    assert "runner-offline" in response.text
    assert "pipeline" not in asked and "prove" not in asked
    assert rows(central, select(runs)) == []


def test_an_extra_config_file_is_refused(
    central: SimpleNamespace,  # noqa: F811
    folder: Path,
) -> None:
    alice = central.alice
    alice.connect()
    with runner(central, alice, [str(folder.parent)]):
        response = post(alice, RUNS, launch(folder, config_file="extra.config"))
    assert response.status_code == 422, response.text
    assert response.json()["errors"][0]["field"] == "config_file"


def inspect(person: Any, location: Path, **more: Any) -> Any:
    query = {"location": str(location), **more}
    return person.browser.get("/api/v1/workflows:inspect", params=query)


def test_inspect_of_a_runners_folder_answers_its_engine_and_params(
    central: SimpleNamespace,  # noqa: F811
    folder: Path,
) -> None:
    (folder / "p.yaml").write_text("outdir: /srv/out\n")
    alice = central.alice
    alice.connect()
    with runner(central, alice, [str(folder.parent)]) as asked:
        response = inspect(alice, folder, params_file="p.yaml", config_file="/etc/x.config")
    assert response.status_code == 200, response.text
    found = response.json()
    assert asked == ["pipeline"]
    assert (found["location"], found["engine"]) == (str(folder), "nextflow")
    assert found["schema"] is not None
    assert found["params_file"]["values"] == {"outdir": "/srv/out"}
    assert found["defaults"]["outdir"] == {"value": "/srv/out", "source": "params_file"}
    assert found["defaults_complete"] is False
    assert found["config_file"]["error"] == "not supported on a central server"
    assert found["check"] is None
    loading = found["params_file"]["code_loading"]
    assert [i["value"] for i in loading if i["field"] == "params_file"] == [f"{folder}/p.yaml"]
    assert not any(i["writable_by_others"] for i in loading)
    assert not list(central.settings.data_dir.glob("runner-*"))


def test_inspect_asks_only_the_callers_runner(
    central: SimpleNamespace,  # noqa: F811
    folder: Path,
) -> None:
    alice, bob = central.alice, central.bob
    alice.connect()
    bob.connect()
    with runner(central, bob, [str(folder.parent)]) as asked:
        response = inspect(alice, folder)
    assert response.status_code == 503, response.text
    assert "pipeline" not in asked


def test_inspect_is_refused_outside_allowed_locations(
    central: SimpleNamespace,  # noqa: F811
    folder: Path,
) -> None:
    alice = central.alice
    alice.connect()
    with runner(central, alice, [str(folder.parent / "elsewhere")]):
        response = inspect(alice, folder)
    assert response.status_code == 422, response.text
    assert response.json()["errors"][0]["field"] == "location"


@pytest.mark.parametrize("route", ["workflows:graph", "workflows:source", "targets:inspect"])
def test_the_server_reads_no_folder_elsewhere(
    central: SimpleNamespace,  # noqa: F811
    folder: Path,
    route: str,
) -> None:
    alice = central.alice
    alice.connect()
    url = f"/api/v1/{route}"
    if route == "targets:inspect":
        central.settings.features.single_target = True
        body = {"engine": "nextflow", "location": str(folder)}
        response = alice.browser.post(url, json=body)
    else:
        response = alice.browser.get(url, params={"location": str(folder), "name": "x"})
    assert response.status_code == 422, response.text
    assert "your runner reads" in response.text


@pytest.mark.parametrize("engine", ["nextflow", "snakemake"])
def test_the_config_preview_does_not_open_the_folder(
    central: SimpleNamespace,  # noqa: F811
    folder: Path,
    engine: str,
) -> None:
    alice = central.alice
    alice.connect()
    with runner(central, alice, [str(folder.parent)]):
        body = {"pipeline": str(folder), "engine": engine}
        response = alice.browser.post("/api/v1/launch:config-preview", json=body)
    assert response.status_code == 200, response.text
    assert "pipeline" not in [layer["id"] for layer in response.json()["layers"]]


def test_a_git_launch_reads_no_config_file_of_the_servers(
    central: SimpleNamespace,  # noqa: F811
    folder: Path,
) -> None:
    alice = central.alice
    alice.connect()
    workflow = {"location": "https://example.org/org/repo", "engine": "nextflow", "revision": "1.0"}
    with runner(central, alice, [str(folder.parent)]):
        response = post(alice, RUNS, {"workflow": workflow, "config_file": "/etc/x.config"})
    assert response.status_code == 422, response.text
    assert response.json()["errors"][0]["field"] == "config_file"
    assert rows(central, select(runs)) == []


def test_the_runner_sends_only_the_files_a_launch_reads(folder: Path) -> None:
    (folder / "secret.txt").write_text("not for the server")
    (folder / "nextflow_schema.json").unlink(missing_ok=True)
    (folder / "nextflow_schema.json").symlink_to(folder / "secret.txt")
    allowed = [str(folder.parent)]
    found = pipeline.snapshot({"path": str(folder)}, allowed)
    assert "main.nf" in found["files"]
    assert not {"secret.txt", "nextflow_schema.json"} & set(found["files"])
    assert pipeline.snapshot({"path": str(folder), "files": False}, allowed) == {}


def test_inspect_of_a_runners_folder_answers_its_samplesheet_and_readme(
    central: SimpleNamespace,  # noqa: F811
    folder: Path,
) -> None:
    sheet = {"type": "array", "items": {"properties": {"sample": {}, "fastq_1": {}}}}
    (folder / "assets").mkdir(exist_ok=True)
    (folder / "assets" / "schema_input.json").write_text(json.dumps(sheet))
    prop = {"type": "string", "format": "file-path", "schema": "assets/schema_input.json"}
    (folder / "nextflow_schema.json").write_text(json.dumps({"properties": {"input": prop}}))
    (folder / "README.md").write_text("# Pilot\n")
    alice = central.alice
    alice.connect()
    with runner(central, alice, [str(folder.parent)]):
        response = inspect(alice, folder)
    assert response.status_code == 200, response.text
    found = response.json()
    assert found["samplesheets"] == {"input": sheet}
    assert found["readme"] == "# Pilot\n"


@pytest.mark.parametrize(
    "how", ["up", "absolute", "a-link", "a-linked-dir", "not-a-schema", "deep", "too-large"]
)
def test_the_runner_sends_no_samplesheet_schema_from_elsewhere(folder: Path, how: str) -> None:
    outside = folder.parent / "outside"
    outside.mkdir()
    (outside / "s.json").write_text("{}")
    (folder / "secret.txt").write_text("not for the server")
    rel = {
        "up": "../outside/s.json",
        "absolute": str(outside / "s.json"),
        "a-link": "link.json",
        "a-linked-dir": "linked/s.json",
        "not-a-schema": "secret.txt",
        "deep": "s.json",
        "too-large": "s.json",
    }[how]
    (folder / "link.json").symlink_to(outside / "s.json")
    (folder / "linked").symlink_to(outside)
    text = json.dumps({"properties": {"input": {"format": "file-path", "schema": rel}}})
    if how == "deep":
        text = "[" * 100_000
    if how == "too-large":  # left out: the folder is still sent
        (folder / "s.json").write_bytes(b" " * (pipeline.MAX_FILE + 1))
    (folder / "nextflow_schema.json").write_text(text)
    found = pipeline.snapshot({"path": str(folder)}, [str(folder.parent)])
    assert "main.nf" in found["files"]
    assert not {rel, "secret.txt", "s.json"} & set(found["files"])

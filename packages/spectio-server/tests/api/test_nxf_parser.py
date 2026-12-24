"""`workflow.nxf_syntax_parser` (api §5.6; cli §7.6 item 4; inbox #228 option (c)): the
Nextflow parser of one launch, over `[engines] nxf_syntax_parser`, kept by Resume and Copy."""

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from spectio.config import Settings
from spectio.runner import loop, resume
from spectio.runner.engines import EngineInfo
from spectio.runner.rundir import make_run_dirs, read_run_manifest, run_paths
from spectio_server.sink import StoreSink
from spectio_server.store.schema import launches, runs
from spectio_server.store.writer import Writer

from .conftest import settled
from .test_launch import RUNS, RecordingLauncher, fields, table


@pytest.fixture(autouse=True)
def engine_found(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(loop, "check_engine", lambda engine, cmd: EngineInfo("nextflow", "26.10.4"))


def nf_root(tmp_path: Path) -> Path:
    root = tmp_path / "nf"
    root.mkdir()
    (root / "main.nf").write_text("workflow {\n}\n")
    return root


def launch(client: TestClient, root: Path, engine: str = "nextflow", **workflow: Any) -> Any:
    body = {"workflow": {"location": str(root), "engine": engine, **workflow}, "params": {}}
    return settled(client, client.post(RUNS, json=body))


def site(settings: Settings, value: str) -> Settings:
    engines = settings.engines.model_copy(update={"nxf_syntax_parser": value})
    return settings.model_copy(update={"engines": engines})


def parser_of(writer: Writer, settings: Settings, run_id: str) -> str | None:
    """The value of the launch spec the runner hands to its launcher."""
    launcher = RecordingLauncher()
    loop.RunnerLoop(StoreSink(writer, settings.runs_root), launcher, settings).tick()
    (spec,) = [s for s in launcher.specs if s.run_id == run_id]
    return spec.nxf_syntax_parser


@pytest.mark.parametrize(("own", "server"), [("v1", "v2"), ("v2", "v1")])
def test_launch_value_wins(
    authed_client: TestClient,
    tmp_path: Path,
    settings: Settings,
    writer: Writer,
    own: str,
    server: str,
) -> None:
    response = launch(authed_client, nf_root(tmp_path), nxf_syntax_parser=own)
    assert response.status_code == 201, response.text
    run_id = response.json()["id"]
    manifest = read_run_manifest(run_paths(settings.runs_root, run_id).run_dir)
    assert manifest.workflow.nxf_syntax_parser == own
    assert parser_of(writer, site(settings, server), run_id) == own


def test_no_launch_value_keeps_the_server_setting(
    authed_client: TestClient, tmp_path: Path, settings: Settings, writer: Writer
) -> None:
    response = launch(authed_client, nf_root(tmp_path), nxf_syntax_parser=None)
    assert response.status_code == 201, response.text
    assert parser_of(writer, site(settings, "v1"), response.json()["id"]) == "v1"


def test_snakemake_refuses_the_field(authed_client: TestClient, tmp_path: Path) -> None:
    root = tmp_path / "smk"
    root.mkdir()
    (root / "Snakefile").write_text("rule all:\n")
    response = launch(authed_client, root, "snakemake", nxf_syntax_parser="v1")
    assert fields(response) == ["workflow.nxf_syntax_parser"]


def test_bad_value_is_refused(authed_client: TestClient, tmp_path: Path, writer: Writer) -> None:
    response = launch(authed_client, nf_root(tmp_path), nxf_syntax_parser="v3")
    assert response.status_code == 422, response.text
    assert fields(response) == ["workflow.nxf_syntax_parser"]
    assert table(writer, runs) == []


def test_resume_and_copy_keep_the_value(
    authed_client: TestClient,
    tmp_path: Path,
    settings: Settings,
    writer: Writer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(resume, "processes_in", lambda path: [])  # no /proc on every system
    response = launch(authed_client, nf_root(tmp_path), nxf_syntax_parser="v1")
    assert response.status_code == 201, response.text
    run_id = response.json()["id"]
    template = authed_client.get(f"{RUNS}/{run_id}:launch-template").json()
    assert template["workflow"]["nxf_syntax_parser"] == "v1"

    make_run_dirs(settings.runs_root, run_id)  # its head ran and failed
    parser_of(writer, settings, run_id)  # the parent's command is taken

    def failed(conn: Any) -> None:
        conn.execute(update(runs).where(runs.c.id == run_id).values(state="failed"))
        conn.execute(
            update(launches)
            .where(launches.c.run_id == run_id)
            .values(engine_session_id="5f1c8a43-7f62-4a5e-9d4f-0a1b2c3d4e5f")
        )

    writer.submit(failed).result()
    child = authed_client.post(f"{RUNS}/{run_id}:relaunch", json={"mode": "resume"})
    assert child.status_code == 201, child.text
    child_id = child.json()["id"]
    manifest = read_run_manifest(run_paths(settings.runs_root, child_id).run_dir)
    assert manifest.workflow.nxf_syntax_parser == "v1"
    assert parser_of(writer, site(settings, "v2"), child_id) == "v1"

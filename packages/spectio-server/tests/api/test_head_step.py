"""The head's current step on the run page (G6-HEAD-STEP; api §5.16): the head script writes a
code in `.spectio/head.step`, the runner sends it on its head report, and the server shows it as
`preparing_step` until the run has a task."""

import re
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import select, update

from spectio.config import Settings
from spectio.runner import loop as loop_mod
from spectio.runner.headscript import render_head_script
from spectio.runner.local import LocalLauncher
from spectio.runner.rundir import make_run_dirs
from spectio.runner.types import HeadReport, LaunchSpec
from spectio.runner.wire import report_from_json, report_to_json
from spectio_server.sink import StoreSink
from spectio_server.store.schema import runs
from spectio_server.store.writer import Writer

from .conftest import add_run

RUN = "run_01K8T2F1XTVRES000000000301"


class Kept:
    """The sink side of a runner: it keeps what would be uploaded."""

    def __init__(self) -> None:
        self.reports: list[HeadReport] = []

    def head_report(self, launch_id: str, report: HeadReport) -> None:
        self.reports.append(report)


def test_head_step_reaches_the_run_through_the_runner(
    authed_client: TestClient, writer: Writer, settings: Settings
) -> None:
    launch_id = add_run(writer, settings, RUN, "slow", "queued")
    owner = writer.submit(
        lambda c: c.execute(select(runs.c.owner_principal_id)).scalar_one()
    ).result()
    server = StoreSink(writer, settings.runs_root, central=True)
    (ref,) = server.launches_for(owner)
    spool = make_run_dirs(settings.runs_root, RUN).launch_dir / ".spectio"
    kept = Kept()
    runner = loop_mod.RunnerLoop(kept, LocalLauncher(), settings)  # type: ignore[arg-type]
    running = HeadReport("running", "123", "node", None, False, None)

    def upload(report: HeadReport) -> Any:
        runner._report(ref, report)
        server.head_report_for(owner, launch_id, report_from_json(report_to_json(kept.reports[-1])))
        return authed_client.get(f"/api/v1/runs/{RUN}").json()

    def write_step(code: str) -> None:
        path = spool / "head.step"
        path.write_text(code + "\n")
        path.chmod(0o600)

    write_step("config")
    assert upload(running)["preparing_step"] == "Reading the configuration"
    write_step("images")
    assert upload(running)["preparing_step"] == "Listing images"
    listed = authed_client.get("/api/v1/runs").json()["items"]
    assert [r["preparing_step"] for r in listed] == ["Listing images"]
    write_step("<b>not a step</b>")  # only the known codes are shown
    assert upload(running)["preparing_step"] == "Listing images"
    write_step("nextflow")
    assert upload(running)["preparing_step"] == "Starting Nextflow"

    counts = update(runs).where(runs.c.id == RUN).values(task_counts={"running": 1})
    writer.submit(lambda c: c.execute(counts)).result()
    assert authed_client.get(f"/api/v1/runs/{RUN}").json()["preparing_step"] is None
    writer.submit(lambda c: c.execute(update(runs).values(task_counts={}))).result()
    ended = HeadReport("exited", "123", "node", 1, True, None)
    server.head_report_for(owner, launch_id, ended)
    assert authed_client.get(f"/api/v1/runs/{RUN}").json()["preparing_step"] is None


def _steps(tmp_path: Path, **kw: Any) -> list[str]:
    spec = LaunchSpec(
        run_id=RUN,
        launch_n=1,
        engine_cmd="false",
        location=tmp_path / "pipeline",
        launch_dir=tmp_path / "launch",
        work_dir=tmp_path / "work",
        image_cache=tmp_path / "images",
        software_cache=tmp_path / "software",
        **kw,
    )
    return re.findall(r"echo (\w+) > \S*head\.step", render_head_script(spec))


def test_head_script_names_each_step_in_order(tmp_path: Path) -> None:
    assert _steps(tmp_path, engine="nextflow") == ["nextflow"]
    prepulled = _steps(tmp_path, engine="nextflow", software=["apptainer"])
    assert prepulled == ["config", "images", "pull", "nextflow"]
    assert _steps(tmp_path, engine="snakemake") == ["rules", "snakemake"]

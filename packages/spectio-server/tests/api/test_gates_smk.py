"""Gates on Snakemake (T12, 2026-12-22): what differs from `test_gates.py`. The stop itself is the
runner's (`packages/spectio/tests/test_smkgate.py` and `test_headscript.py`)."""

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select, update

from spectio.config import Settings
from spectio.runner.rundir import private_dir, write_file
from spectio.runner.types import HeadReport
from spectio_server import gates as core
from spectio_server.projector.ingest import apply_head_report
from spectio_server.sink import _answer
from spectio_server.store.schema import run_processes, runner_commands, runs
from spectio_server.store.writer import Writer

from .conftest import RUNS, wait_prepared
from .test_gates import BAD, GOOD, SPEC, Run

SMK_SPEC = (
    SPEC.replace("engine: nextflow", "engine: snakemake")
    .replace("name: lab/gated", "name: gated")
    .replace("'QC'", "'qc'")
    .replace("'ALIGN'", "'align', 'hidden'")
    .replace("'REPORT'", "'report'")
)
SNAKEFILE = "".join(f"rule {r}:\n    output: '{r}.txt'\n" for r in ("qc", "align", "report"))


class SmkRun(Run):
    engine, producer = "snakemake", "snakemake-logger-spectio/0.0.1"

    def launch(self, *jobs: str, left: Any = None, code: int = 0, error: str | None = None) -> None:
        """One launch as the logger plugin tells it, then the head's exit."""
        launch = self.last
        n = len(jobs)
        stats = {rule: jobs.count(rule) for rule in jobs} | {"total": n}
        main = str(self.home / "Snakefile")
        bodies: list[tuple[str, dict[str, Any]]] = [
            ("workflow_started", {"snakemake_version": "9.27.1", "snakefile_main": main}),
            ("run_info", {"stats": stats}),
        ]
        for i, rule in enumerate(jobs, 1):
            tag = {"i": str(i)}
            bodies += [
                ("job_info", {"jobid": i, "rule_name": rule, "wildcards": tag, "threads": 1}),
                ("job_finished", {"job_id": i}),
                ("progress", {"done": i, "total": n}),
            ]
        if error is not None:
            bodies.append(("error", {"msg": error}))
        self.events(*bodies)
        if launch.until_stage is not None:
            self.kept("gate-left.json", {"launch": launch.n, "left": left or {}})
        report = HeadReport(
            state="exited", native_id=None, node=None, exit_code=code, ended=True, failure=None
        )
        for _ in range(2):  # a report can come twice
            self.writer.submit(lambda conn: apply_head_report(conn, launch.id, report)).result()

    def kept(self, name: str, data: Any) -> None:
        with private_dir(self.settings.runs_root, self.id, "launch", ".spectio", create=True) as fd:
            write_file(fd, name, json.dumps(data).encode())

    def table(self, text: str) -> None:  # the results are the launch directory
        folder = self.results.parent / "multiqc"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "general_stats.tsv").write_text(text)

    @property
    def detail(self) -> Any:
        return self.client.get(f"{RUNS}/{self.id}").json()


@pytest.fixture
def home(tmp_path: Path) -> Path:
    home = tmp_path / "gated"
    home.mkdir()
    (home / "Snakefile").write_text(SNAKEFILE)
    (home / "spectio.yml").write_text(SMK_SPEC)
    return home


@pytest.fixture(autouse=True)
def no_processes(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(core, "prove", lambda *_: (1, 2))


@pytest.fixture
def run(authed_client: TestClient, writer: Writer, settings: Settings, home: Path) -> SmkRun:
    return SmkRun(authed_client, writer, settings, home)


def test_the_launch_is_told_where_to_stop(run: SmkRun) -> None:
    sent = run.commands()[0].payload
    assert run.last.until_stage == "qc"
    assert (sent["until"], sent["temp"]) == (["qc"], "keep")
    assert sent["skip"] == ["align", "hidden", "report"]


def test_two_gates_up_to_the_end(run: SmkRun) -> None:
    run.table(BAD)
    run.launch("qc", "qc")
    assert run.state == "running" and run.sweep() == 1 and run.state == "awaiting_review"
    assert run.decide("approve").status_code < 300
    sent = run.commands()[-1].payload
    assert sent["until"] == ["qc", "align", "hidden"] and sent["skip"] == ["report"]
    run.launch("align")
    assert run.sweep() == 1 and run.gate()["notes"] == []
    assert run.decide("approve").status_code < 300
    sent = run.commands()[-1].payload
    assert (sent["until"], sent["skip"], sent["temp"]) == ([], [], "keep")
    run.launch("report")
    assert run.state == "succeeded"


def test_the_counts_span_the_launches(run: SmkRun) -> None:
    run.table(GOOD)
    run.launch("qc", "qc")
    run.sweep()  # all green: it goes on by itself
    run.launch("align")
    assert run.detail["summary"]["tasks"]["total"] == 3
    planned = {r.name: r.jobs_planned for r in run.rows(run_processes)}
    assert (planned["qc"], planned["align"]) == (2, 1)


def test_jobs_left_behind_a_checkpoint_hold_the_gate(run: SmkRun) -> None:
    run.table(GOOD)
    run.launch("qc", left={"hidden": 3})
    run.sweep()
    assert run.state == "awaiting_review"
    assert "hidden (3)" in run.gate()["notes"][0]


def test_a_stop_that_was_not_checked_holds_the_gate(run: SmkRun) -> None:
    run.table(GOOD)
    run.launch("qc")
    run.kept("gate-left.json", {"launch": 7, "left": {}})  # another launch's
    run.sweep()
    assert run.state == "awaiting_review" and "could not check" in run.gate()["notes"][0]


def test_a_failure_quotes_its_own_launch(run: SmkRun) -> None:
    run.table(BAD)
    run.launch("qc", error="a retried job of the first launch")
    run.sweep()
    run.decide("approve")
    run.launch("align", code=1)
    failure = run.detail["failure"]["message"]
    assert run.state == "failed" and "first launch" not in failure


def test_the_temp_files_are_said_once_it_ended(
    authed_client: TestClient, writer: Writer, settings: Settings, home: Path
) -> None:
    (home / "spectio.yml").write_text(SMK_SPEC + "delete_temp: true\n")
    run = SmkRun(authed_client, writer, settings, home)
    assert run.commands()[0].payload["temp"] == "delete"
    run.table(GOOD)
    run.launch("qc")
    run.sweep()
    assert run.detail["temp_files"] is None
    run.launch("align")
    run.sweep()
    run.decide("approve")
    run.launch("report")
    run.kept("temp.json", {"left": 0, "deleted": 12})
    assert run.detail["temp_files"] == {"left": 0, "deleted": 12, "removal": None}


def test_delete_temp_needs_gates_and_snakemake(authed_client: TestClient, home: Path) -> None:
    (home / "spectio.yml").write_text(SPEC + "delete_temp: true\n")  # a Nextflow file
    body = {"workflow": {"location": str(home), "engine": "snakemake"}}
    found = wait_prepared(authed_client, authed_client.post(RUNS, json=body).json()["id"])
    assert found["state"] == "failed" and "Snakemake only" in found["failure"]["message"]


def _ended(run: SmkRun, left: int = 12) -> str:
    run.table(GOOD)
    run.launch("qc")
    run.sweep()
    run.launch("align")
    run.sweep()
    run.decide("approve")
    run.launch("report")
    run.kept("temp.json", {"left": left, "deleted": 0})
    assert run.state == "succeeded"
    return f"{RUNS}/{run.id}:delete-temp"


def test_the_temp_files_are_deleted_on_request(run: SmkRun, writer: Writer) -> None:
    url = _ended(run)
    asked = run.client.post(url)
    assert asked.status_code == 202, asked.text
    assert asked.json()["temp_files"] == {"left": 12, "deleted": 0, "removal": "running"}
    launch, sent = run.commands()[-1], run.rows(runner_commands)[-1]
    assert sent.kind == "delete_temp" and sent.launch_id == run.last.id
    assert sent.payload == launch.payload  # the runner makes the script again from it
    again = run.client.post(url)
    assert (again.status_code, again.json()["reason"]) == (409, "removal_running")
    writer.submit(lambda conn: _answer(conn, sent.id, False)).result()
    assert run.detail["temp_files"]["removal"] == "failed"
    assert run.client.post(url).status_code == 202  # it can be tried again


def test_nothing_to_delete_is_refused(run: SmkRun) -> None:
    running = run.client.post(f"{RUNS}/{run.id}:delete-temp")
    assert (running.status_code, running.json()["reason"]) == (409, "no_temp_files")
    assert run.client.post(_ended(run, left=0)).status_code == 409
    assert {c.kind for c in run.rows(runner_commands)} == {"launch"}


def test_a_removal_and_another_use_of_the_directory_exclude_each_other(
    run: SmkRun, writer: Writer
) -> None:
    url = _ended(run)

    def other(state: str) -> None:
        """A failed run of the same launch directory, as the parent of a Resume is."""
        with writer.engine.connect() as conn:
            row = dict(conn.execute(select(runs).where(runs.c.id == run.id)).one()._mapping)
        row |= {"id": "run_01K8T9HEAD0000000000000T0C", "state": state}
        writer.submit(lambda conn: conn.execute(insert(runs).values(**row))).result()

    other("awaiting_review")
    refused = run.client.post(url)
    assert (refused.status_code, refused.json()["reason"]) == (409, "resume_in_progress")
    failed = update(runs).where(runs.c.id == "run_01K8T9HEAD0000000000000T0C")
    writer.submit(lambda conn: conn.execute(failed.values(state="failed"))).result()
    assert run.client.post(url).status_code == 202
    again = run.client.post(
        f"{RUNS}/run_01K8T9HEAD0000000000000T0C:relaunch", json={"mode": "resume"}
    )
    assert (again.status_code, again.json()["reason"]) == (409, "removal_running")
    gone = run.client.post(f"{RUNS}:delete", json={"ids": [run.id]})
    assert gone.status_code == 409 and "being deleted" in gone.json()["errors"][0]["message"]
    history = run.client.get(f"{RUNS}/{run.id}/history").json()["items"]
    assert "spectio.run.temp_deleted" in [e["type"] for e in history]

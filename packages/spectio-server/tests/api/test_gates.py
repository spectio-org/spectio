"""Gates (T12, 2026-12-22): the plan frozen at launch, the stop after a gated stage, the checks,
the owner's decision and what each one does to the run (api §5 Gates, §7.1).

The engine is played by its events: the head script and the real stop are tested in
`packages/spectio/tests/test_headscript.py` and by the run of `docs/progress/T12-gates.md`."""

from collections import Counter
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from spectio.config import Settings
from spectio.runner.resume import NotResumable
from spectio.runner.rundir import make_run_dirs, run_paths
from spectio.runner.types import HeadReport, SpoolBatch
from spectio_sdk.events import SpoolEvent
from spectio_server import gates as core
from spectio_server.projector.ingest import apply_head_report, ingest
from spectio_server.stages.freeze import StageSources
from spectio_server.store.schema import (
    check_results,
    decisions,
    gates,
    launches,
    runner_commands,
    runs,
)
from spectio_server.store.writer import Writer

from .conftest import RUNS, wait_prepared
from .test_authz_matrix import share

GATES = "/api/v1/gates"
SESSION = "6d8d3a9e-6a2c-4c0f-9f0e-0a4b7f6f2f11"
T0 = datetime(2026, 12, 22, 9, 0, tzinfo=UTC)
SPEC = """\
workflow: {name: lab/gated, engine: nextflow}
stages:
  - {id: qc, name: Quality control, match: ['QC'], gate: qc-review}
  - {id: align, name: Align, match: ['ALIGN'], gate: align-review}
  - {id: report, name: Report, match: ['REPORT']}
gates:
  qc-review:
    title: Is the read quality good enough?
    checks:
      - {id: reads, from: 'table:multiqc/general_stats.tsv#sample:reads', min: 100}
      - {id: dup, from: 'table:multiqc/general_stats.tsv#sample:dup', max: 0.5, severity: warn}
  align-review: {title: 'Is the alignment good enough?'}
"""
GOOD = "sample\treads\tdup\nS1\t400\t0.1\nS2\t380\t0.2\n"
BAD = "sample\treads\tdup\nS1\t400\t0.9\nS2\t40\t0.2\n"


@pytest.fixture
def pipeline(tmp_path: Path) -> Path:
    home = tmp_path / "gated"
    home.mkdir()
    (home / "main.nf").write_text("workflow { }\n")
    (home / "nextflow.config").write_text("manifest { name = 'lab/gated' }\n")
    (home / "spectio.yml").write_text(SPEC)
    return home


@pytest.fixture(autouse=True)
def no_processes(monkeypatch: pytest.MonkeyPatch) -> None:
    """`prove` reads `/proc`: here no head ever ran."""
    monkeypatch.setattr(core, "prove", lambda *_: (1, 2))


class Run:
    """A gated run whose engine the test plays."""

    engine, producer = "nextflow", "nf-spectio/0.0.1"

    def __init__(
        self,
        client: TestClient,
        writer: Writer,
        settings: Settings,
        home: Path,
        params: dict[str, Any] | None = None,
    ) -> None:
        self.client, self.writer, self.settings, self.home = client, writer, settings, home
        body = {
            "workflow": {"location": str(home), "engine": self.engine},
            "params": {"outdir": "results"} if params is None else params,
        }
        response = client.post(RUNS, json=body)
        assert response.status_code == 202, response.text
        self.id = str(response.json()["id"])
        self.seq = 0
        assert wait_prepared(client, self.id)["state"] == "queued"
        make_run_dirs(settings.runs_root, self.id)
        self.results = run_paths(settings.runs_root, self.id).launch_dir / "results"

    def rows(self, table: Any) -> list[Any]:
        with self.writer.engine.connect() as conn:
            return list(
                conn.execute(
                    select(table).where(table.c.run_id == self.id).order_by(table.c.created_at)
                )
            )

    @property
    def last(self) -> Any:
        return max(self.rows(launches), key=lambda r: r.n)

    @property
    def state(self) -> str:
        return str(self.client.get(f"{RUNS}/{self.id}").json()["state"])

    def commands(self) -> list[Any]:
        return [c for c in self.rows(runner_commands) if c.kind == "launch"]

    def table(self, text: str) -> None:
        (self.results / "multiqc").mkdir(parents=True, exist_ok=True)
        (self.results / "multiqc" / "general_stats.tsv").write_text(text)

    def events(self, *bodies: tuple[str, dict[str, Any]]) -> None:
        launch = self.last
        found = []
        for hook, data in bodies:
            self.seq += 1
            found.append(
                SpoolEvent.model_validate(
                    {
                        "v": 1,
                        "id": f"evt_{self.id[-6:]}_{self.seq}",
                        "run": self.id,
                        "launch": launch.n,
                        "producer": self.producer,
                        "seq": self.seq,
                        "time": (T0 + timedelta(seconds=self.seq)).isoformat(),
                        "type": f"{self.engine}.{hook}",
                        "data": data,
                    }
                )
            )
        batch = SpoolBatch(events=found, cursor={}, drops=Counter())
        sources = StageSources(None, self.settings.runs_root)
        self.writer.submit(
            lambda conn: ingest(conn, launch_id=launch.id, batch=batch, sources=sources)
        ).result()

    def engine_runs(self, *processes: str, success: bool = True, exits: bool = True) -> None:
        """One launch: the DAG's processes, one task of each of `processes`, the end."""
        launch = self.last
        self.writer.submit(
            lambda conn: conn.execute(
                update(launches).where(launches.c.id == launch.id).values(engine_session_id=SESSION)
            )
        ).result()
        names = ("QC", "ALIGN", "REPORT")
        self.events(
            *(("onProcessCreate", {"process": p}) for p in names),
            ("onFlowBegin", {}),
            *(
                (
                    "onTaskComplete",
                    {
                        "process": p,
                        "tag": "S1",
                        "name": f"{p} (S1)",
                        "trace": {"status": "COMPLETED"},
                    },
                )
                for p in processes
            ),
            *(("onProcessTerminate", {"process": p}) for p in names),
            ("onFlowComplete", {"success": success}),
        )
        if exits:
            self.head_exits(launch.id)

    def head_exits(self, launch_id: str) -> None:
        report = HeadReport(
            state="exited", native_id=None, node=None, exit_code=0, ended=True, failure=None
        )
        self.writer.submit(lambda conn: apply_head_report(conn, launch_id, report)).result()

    def sweep(self) -> int:
        app: Any = self.client.app
        return core.Keeper(self.writer, self.settings.runs_root, app.state.files).sweep()

    def gate(self, client: TestClient | None = None) -> Any:
        found = (client or self.client).get(GATES, params={"run": self.id}).json()["items"]
        return found[0] if found else None

    def decide(self, action: str, client: TestClient | None = None, **body: Any) -> Any:
        client = client or self.client
        gate = self.gate()["id"]
        tag = self.client.get(f"{GATES}/{gate}").headers["etag"]
        return client.post(
            f"{GATES}/{gate}/decisions", json={"action": action, **body}, headers={"If-Match": tag}
        )


@pytest.fixture
def run(authed_client: TestClient, writer: Writer, settings: Settings, pipeline: Path) -> Run:
    return Run(authed_client, writer, settings, pipeline)


@pytest.fixture
def held(run: Run) -> Iterator[Run]:
    """Stopped at the first gate, with one failing check."""
    run.table(BAD)
    run.engine_runs("QC")
    assert run.sweep() == 1
    yield run


# --- The plan and the stop --------------------------------------------------------------------


def test_the_first_launch_stops_at_the_first_gate(run: Run) -> None:
    assert run.last.until_stage == "qc"
    assert run.commands()[0].payload["skip"] == ["ALIGN", "REPORT"]


def test_a_pipeline_with_no_gate_is_launched_whole(
    authed_client: TestClient, writer: Writer, settings: Settings, pipeline: Path
) -> None:
    (pipeline / "spectio.yml").unlink()
    run = Run(authed_client, writer, settings, pipeline)
    assert run.last.until_stage is None and not run.commands()[0].payload.get("skip")
    run.engine_runs("QC", "ALIGN", "REPORT")
    assert run.state == "succeeded" and run.sweep() == 0 and run.gate() is None


def test_a_gate_that_cannot_be_held_fails_the_launch(
    authed_client: TestClient, pipeline: Path
) -> None:
    """A mistake in the gates is said, never a run that goes past them."""
    (pipeline / "spectio.yml").write_text(SPEC.replace("gate: qc-review", "gate: nowhere"))
    body = {"workflow": {"location": str(pipeline), "engine": "nextflow"}}
    run_id = authed_client.post(RUNS, json=body).json()["id"]
    found = wait_prepared(authed_client, run_id)
    assert found["state"] == "failed" and "gates" in found["failure"]["message"]


def test_the_run_is_not_over_while_its_head_is_there(run: Run) -> None:
    run.table(GOOD)
    run.engine_runs("QC", exits=False)
    assert run.state == "running" and run.sweep() == 0


def test_a_launch_that_failed_opens_no_gate(run: Run) -> None:
    run.engine_runs("QC", success=False)
    assert run.state == "failed" and run.sweep() == 0


# --- The checks -------------------------------------------------------------------------------


def test_a_failed_check_holds_the_run(held: Run) -> None:
    assert held.state == "awaiting_review" and len(held.rows(launches)) == 1
    gate = held.gate()
    assert gate["state"] == "open" and gate["can_decide"] and gate["resolution"] is None
    assert gate["title"] == "Is the read quality good enough?"
    assert gate["stage"] == {"id": "qc", "name": "Quality control"}
    assert gate["summary"] == {"pass": 0, "warn": 1, "fail": 1} and gate["notes"] == []
    reads, dup = gate["checks"]
    assert (reads["status"], reads["items"], reads["failed"], reads["worst"]) == ("fail", 2, 1, 40)
    assert (dup["status"], dup["severity"], dup["worst"]) == ("warn", "warn", 0.9)
    one = held.client.get(f"{GATES}/{gate['id']}").json()
    assert (one["position"], one["stages"]) == (1, 3)
    assert one["next_stages"] == ["Align", "Report"]
    items = held.client.get(f"{GATES}/{gate['id']}/checks", params={"check": "reads"}).json()
    assert items["total"] == 2
    assert (items["items"][0]["item_key"], items["items"][0]["verdict"]) == ("S2", "fail")
    assert items["items"][0]["file"] == "multiqc/general_stats.tsv"
    assert held.sweep() == 0  # one gate per launch


def test_green_checks_let_the_run_go_on_by_itself(run: Run) -> None:
    run.table(GOOD)
    run.engine_runs("QC")
    assert run.sweep() == 1
    assert run.state == "running" and run.last.n == 2 and run.last.until_stage == "align"
    resolution = run.gate()["resolution"]
    assert resolution["verdict"] == "approved" and resolution["actor_kind"] == "service"
    second = run.commands()[1].payload
    assert second["skip"] == ["REPORT"]
    assert second["resume_of"]["run_id"] == run.id == second["resume_of"]["parent_run_id"]
    assert second["resume_of"]["engine_session_id"] == SESSION
    # a gate with no check always waits
    run.engine_runs("ALIGN")
    assert run.sweep() == 1 and run.state == "awaiting_review"


def test_a_failed_warning_does_not_hold(run: Run) -> None:
    run.table(GOOD.replace("0.2", "0.9"))
    run.engine_runs("QC")
    run.sweep()
    assert run.state == "running" and run.gate()["summary"]["warn"] == 1


@pytest.mark.parametrize(
    ("text", "said"),
    [
        (None, "results"),
        ("name\tn\nS1\t4\n", "no column 'sample'"),
        ("sample\treads\tdup\n", "no rows"),
        ("sample\treads\tdup\nS1\tmany\t0.1\n", "not a number"),
        ("sample\treads\tdup\nS1\tnan\t0.1\n", "not a number"),
    ],
)
def test_a_check_that_cannot_be_read_holds_the_run(run: Run, text: str | None, said: str) -> None:
    if text is not None:
        run.table(text)
    run.engine_runs("QC")
    run.sweep()
    assert run.state == "awaiting_review"
    assert said in run.gate()["checks"][0]["message"]


def test_a_run_with_no_known_results_waits(
    authed_client: TestClient, writer: Writer, settings: Settings, pipeline: Path
) -> None:
    run = Run(authed_client, writer, settings, pipeline, params={})
    run.engine_runs("QC")
    assert run.sweep() == 1 and run.state == "awaiting_review"
    assert "outdir" in run.gate()["checks"][0]["message"]


def test_a_process_that_ran_past_the_gate_is_named(run: Run) -> None:
    run.table(GOOD)
    run.engine_runs("QC", "REPORT")
    run.sweep()
    assert run.state == "awaiting_review"
    assert "REPORT" in run.gate()["notes"][0]


def test_a_link_out_of_the_results_is_not_read(run: Run, tmp_path: Path) -> None:
    (tmp_path / "secret.tsv").write_text(GOOD)
    (run.results / "multiqc").mkdir(parents=True)
    (run.results / "multiqc" / "general_stats.tsv").symlink_to(tmp_path / "secret.tsv")
    run.engine_runs("QC")
    run.sweep()
    assert run.state == "awaiting_review"


# --- The decision ------------------------------------------------------------------------------


def test_approve_runs_the_rest_up_to_the_end(held: Run) -> None:
    answer = held.decide("approve", justification="S2 is a blank")
    assert answer.status_code == 201, answer.text
    assert answer.json()["resolution"]["justification"] == "S2 is a blank"
    assert held.state == "running" and held.last.until_stage == "align"
    held.engine_runs("ALIGN")
    held.sweep()
    assert held.state == "awaiting_review"
    assert held.decide("approve").status_code == 201
    assert held.last.n == 3 and held.last.until_stage is None
    held.engine_runs("REPORT")
    assert held.state == "succeeded" and len(held.rows(gates)) == 2


def test_stop_part_way_cancels_the_run(held: Run) -> None:
    missing = held.decide("stop", justification="  ")
    assert missing.status_code == 422 and held.state == "awaiting_review"
    assert held.decide("stop", justification="Too few reads").status_code == 201
    found = held.client.get(f"{RUNS}/{held.id}").json()
    assert found["state"] == "cancelled" and len(held.commands()) == 1
    assert found["gate"]["verdict"] == "rejected"
    assert found["gate"]["justification"] == "Too few reads"


@pytest.mark.parametrize(("action", "verdict"), [("approve", "approved"), ("stop", "rejected")])
def test_a_gate_after_the_last_stage_leaves_a_run_that_succeeded(
    authed_client: TestClient,
    writer: Writer,
    settings: Settings,
    pipeline: Path,
    action: str,
    verdict: str,
) -> None:
    (pipeline / "spectio.yml").write_text(
        "stages:\n  - {id: all, name: All, match: ['*'], gate: end}\n"
        "gates: {end: {title: 'Good enough to share?'}}\n"
    )
    run = Run(authed_client, writer, settings, pipeline)
    run.engine_runs("QC", "ALIGN", "REPORT")
    run.sweep()
    assert run.state == "awaiting_review"
    assert run.decide(action, justification="seen").status_code == 201
    found = run.client.get(f"{RUNS}/{run.id}").json()
    assert (found["state"], found["gate"]["verdict"]) == ("succeeded", verdict)
    assert len(run.commands()) == 1


def test_if_match_and_a_second_decision(held: Run) -> None:
    gate = held.gate()["id"]
    url = f"{GATES}/{gate}/decisions"
    tag = held.client.get(f"{GATES}/{gate}").headers["etag"]
    assert held.client.post(url, json={"action": "approve"}).status_code == 428
    assert held.decide("approve").status_code == 201
    late = held.client.post(
        url, json={"action": "stop", "justification": "no"}, headers={"If-Match": tag}
    )
    assert late.status_code == 412 and "already approved" in late.json()["detail"]
    assert len(held.commands()) == 2
    with held.writer.engine.connect() as conn:
        assert len(conn.execute(select(decisions)).all()) == 1


@pytest.mark.parametrize("action", ["apply", "go_back"])
def test_actions_of_later_versions(held: Run, action: str) -> None:
    answer = held.decide(action)
    assert answer.status_code == 422 and answer.json()["type"].endswith("not-in-this-version")


def test_directories_that_cannot_be_used_again_leave_the_gate_open(
    held: Run, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(*_: Any) -> Any:
        raise NotResumable("running", "a process runs there")

    monkeypatch.setattr(core, "prove", refuse)
    answer = held.decide("approve")
    assert answer.status_code == 409 and answer.json()["reason"] == "running"
    assert held.gate()["state"] == "open"


def test_a_late_event_does_not_pass_the_gate(held: Run) -> None:
    held.events(("onFlowComplete", {"success": True}))
    held.head_exits(held.last.id)
    assert held.state == "awaiting_review"


# --- Cancel, resume, notifications -------------------------------------------------------------


def test_cancel_at_a_gate(held: Run) -> None:
    assert held.client.post(f"{RUNS}/{held.id}:cancel").status_code == 202
    assert held.state == "cancelled" and held.gate()["state"] == "superseded"
    assert not held.gate()["can_decide"]
    assert [c.kind for c in held.rows(runner_commands)] == ["launch"]


def test_resume_after_a_rejection_stops_at_the_same_gate(
    held: Run, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("spectio_server.resume.prove", lambda *_: (1, 2), raising=False)
    assert held.decide("stop", justification="wrong reference").status_code == 201
    answer = held.client.post(f"{RUNS}/{held.id}:relaunch", json={"mode": "resume"})
    if answer.status_code == 409:
        pytest.skip(f"no /proc here: {answer.json()['detail']}")
    assert answer.status_code == 201, answer.text
    child = answer.json()["id"]
    with held.writer.engine.connect() as conn:
        launch = conn.execute(select(launches).where(launches.c.run_id == child)).one()
        plan = conn.execute(select(runs.c.gate_plan).where(runs.c.id == child)).scalar_one()
        payload = conn.execute(
            select(runner_commands.c.payload).where(runner_commands.c.run_id == child)
        ).scalar_one()
    assert launch.until_stage == "qc" and [g["stage_id"] for g in plan] == ["qc", "align"]
    assert payload["skip"] == ["ALIGN", "REPORT"]


def test_the_bell_says_a_gate_waits(held: Run) -> None:
    found = held.client.get("/api/v1/me/notifications").json()
    assert "gate_waiting" in str(found) and held.id in str(found)


# --- Who reads, who decides ---------------------------------------------------------------------


def test_only_the_owner_decides(central: SimpleNamespace, pipeline: Path) -> None:
    """The run's engine is played on this server: gates on a user's own runner come later."""
    alice = central.clients["alice"]
    with pytest.MonkeyPatch.context() as patch:
        real = core.plan_of
        patch.setattr(core, "plan_of", lambda *a, **k: real(*a, **{**k, "remote": False}))
        run = Run(alice, central.writer, central.settings, pipeline)
    run.table(BAD)
    run.engine_runs("QC")
    run.sweep()
    share(central, run.id)
    gate = run.gate()["id"]
    for name in ("bob", "dave"):  # a member of a shared group, an instance admin: they read
        reader = central.clients[name]
        assert run.gate(reader)["can_decide"] is False
        assert reader.get(f"{GATES}/{gate}/checks").status_code == 200
        assert run.decide("approve", reader).status_code == 403
    carol = central.clients["carol"]
    assert run.gate(carol) is None
    hidden = carol.get(f"{GATES}/{gate}")
    unknown = carol.get(f"{GATES}/gate_unknown")
    assert hidden.status_code == unknown.status_code == 404
    assert run.decide("approve", carol).status_code == 404
    assert run.decide("approve").status_code == 201


def test_gates_on_a_users_own_runner_are_refused(central: SimpleNamespace, pipeline: Path) -> None:
    body = {"workflow": {"location": str(pipeline), "engine": "nextflow"}}
    run_id = central.clients["alice"].post(RUNS, json=body).json()["id"]
    found = wait_prepared(central.clients["alice"], run_id)
    assert found["state"] == "failed" and "own runner" in found["failure"]["message"]


def test_results_are_kept_per_item(held: Run) -> None:
    assert len(held.rows(check_results)) == 4

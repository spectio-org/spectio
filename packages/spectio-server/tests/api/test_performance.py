"""`GET /runs/{id}/performance` (api §5.5): the shape, the fixed names and caps, who may read."""

from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select

from spectio.config import Settings
from spectio_server.api import performance
from spectio_server.store.schema import attempt_metrics, attempts, tasks
from spectio_server.store.writer import Writer

from .conftest import RUNS, add_run, behind, client_for, launch
from .test_run_shares import team_for

RUN = "run_01K8T2F1XTVRES0000000000P1"
NOW = datetime(2026, 12, 1, tzinfo=UTC)
ROUTE = f"{RUNS}/{RUN}/performance"


def seed(
    writer: Writer, run_id: str, processes: dict[str, list[float | None]], prefix: str = "a"
) -> None:
    """One ended task per value of each process: `cpu_eff` = the value, `mem_eff` half of it."""

    def write(conn: Any) -> None:
        n = 0
        for process, values in processes.items():
            for value in values:
                key = f"{prefix}{n:05d}"
                n += 1
                conn.execute(
                    insert(tasks).values(
                        id=f"tsk_{key}",
                        created_at=NOW,
                        run_id=run_id,
                        process_or_rule=process,
                        tag=f"S{n}",
                        state="succeeded",
                    )
                )
                conn.execute(
                    insert(attempts).values(
                        id=f"att_{key}",
                        created_at=NOW,
                        task_id=f"tsk_{key}",
                        n=1,
                        launch_n=1,
                        state="succeeded",
                    )
                )
                conn.execute(
                    insert(attempt_metrics).values(
                        attempt_id=f"att_{key}",
                        run_id=run_id,
                        task_id=f"tsk_{key}",
                        attempt=1,
                        tag=f"S{n}",
                        process_or_rule=process,
                        project_id="prj",
                        run_state="succeeded",
                        state="succeeded",
                        source=None if value is None else "trace",
                        cpus=2,
                        cpu_eff=value,
                        mem_eff=None if value is None else value / 2,
                    )
                )

    writer.submit(write).result()


@pytest.fixture
def seeded(settings: Settings, writer: Writer) -> TestClient:
    add_run(writer, settings, RUN, "r", "succeeded")
    seed(writer, RUN, {"FASTQC": [0.1, 0.2, 0.4, 0.8, None], "ALIGN": [0.9]})
    return client_for(settings, writer)


def test_perf_answer(seeded: TestClient) -> None:
    found = seeded.get(ROUTE, params={"metrics": "cpu_eff"})
    assert found.status_code == 200, found.text
    body = found.json()
    assert (body["run_id"], body["total"], body["measured"], body["cached"]) == (RUN, 6, 5, 0)
    assert (body["pending_accounting"], body["processes_truncated"]) == (0, False)
    fastqc, align = body["processes"]
    assert (fastqc["process_or_rule"], fastqc["pipeline_order"], align["pipeline_order"]) == (
        "FASTQC",
        0,
        1,
    )
    assert (fastqc["n"], fastqc["measured"], fastqc["jobs"]) == (5, 4, {"done": 5, "total": 5})
    assert fastqc["sources"] == {"trace": 4}
    assert fastqc["requested"] == {
        "cpus": 2,
        "mem_bytes": None,
        "time_limit_s": None,
        "varies": False,
    }
    # numpy.percentile([.1, .2, .4, .8], [25, 50, 75])
    assert fastqc["stats"] == {
        "cpu_eff": {
            "n": 4,
            "min": 0.1,
            "q1": 0.175,
            "median": 0.3,
            "q3": 0.5,
            "max": 0.8,
            "mean": 0.375,
            "min_task": {"task_id": "tsk_a00000", "tag": "S1"},
            "max_task": {"task_id": "tsk_a00003", "tag": "S4"},
        }
    }
    # mem_eff under 0.25: 0.05, 0.1, 0.2; cpu_eff: 0.1, 0.2 only
    assert fastqc["waste"] == [{"metric": "mem_eff", "below": 0.25, "jobs": 3}]
    points = body["points"]
    assert (points["truncated"], points["stride"], len(points["items"])) == (False, 1, 6)
    assert points["items"][0] == {
        "task_id": "tsk_a00000",
        "attempt": 1,
        "process_or_rule": "FASTQC",
        "tag": "S1",
        "partition": None,
        "source": "trace",
        "cpu_eff": 0.1,
    }


def test_perf_filters(seeded: TestClient) -> None:
    body = seeded.get(ROUTE, params={"process": "ALIGN", "points": "false"}).json()
    assert [p["process_or_rule"] for p in body["processes"]] == ["ALIGN"]
    assert "points" not in body and set(body["processes"][0]["stats"]) == {"cpu_eff", "mem_eff"}
    none = seeded.get(ROUTE, params={"process": "NOPE"}).json()
    assert (none["total"], none["processes"], none["points"]["items"]) == (0, [], [])
    empty = seeded.get(ROUTE, params={"metrics": "wait_s"}).json()
    assert empty["processes"][0]["stats"] == {"wait_s": None}


def test_perf_last_attempt(seeded: TestClient, writer: Writer) -> None:
    """`attempts=last` (the default) counts a task's last attempt only, and none while it runs."""

    def retry(conn: Any) -> None:
        for key, state in (("a00005", "failed"), ("a00004", "running")):
            conn.execute(
                insert(attempts).values(
                    id=f"att_{key}_2",
                    created_at=NOW,
                    task_id=f"tsk_{key}",
                    n=2,
                    launch_n=1,
                    state=state,
                )
            )

    writer.submit(retry).result()
    assert seeded.get(ROUTE).json()["total"] == 4
    assert seeded.get(ROUTE, params={"attempts": "all"}).json()["total"] == 6


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"metrics": "owner_id"}, "metrics"),
        ({"metrics": "cpu_eff;DROP TABLE runs"}, "metrics"),
        ({"metrics": "cpu_eff,mem_eff,wait_s,realtime_s,time_eff"}, "metrics"),
        ({"process": ["p"] * 21}, "process"),
        ({"process": "p" * 257}, "process"),
        ({"attempts": "first"}, "attempts"),
    ],
)
def test_perf_refuses(seeded: TestClient, params: dict[str, Any], field: str) -> None:
    found = seeded.get(ROUTE, params=params)
    assert found.status_code == 422, found.text
    assert [e["field"] for e in found.json()["errors"]] == [field]
    assert "DROP" not in found.text


def test_perf_points_caps(seeded: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(performance, "MAX_POINTS_PROCESS", 2)
    points = seeded.get(ROUTE).json()["points"]
    assert (points["stride"], points["truncated"], len(points["items"])) == (3, True, 3)
    monkeypatch.setattr(performance, "MAX_POINTS", 2)
    points = seeded.get(ROUTE).json()["points"]
    assert (points["stride"], len(points["items"])) == (6, 2)
    stats = seeded.get(ROUTE).json()["processes"][0]["stats"]
    assert stats["cpu_eff"]["n"] == 4  # never over the capped points


def test_perf_processes_and_rows_caps(seeded: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(performance, "MAX_PROCESSES", 1)
    body = seeded.get(ROUTE).json()
    assert body["processes_truncated"] is True
    assert [p["process_or_rule"] for p in body["processes"]] == ["FASTQC"]
    assert {p["process_or_rule"] for p in body["points"]["items"]} == {"FASTQC"}
    monkeypatch.setattr(performance, "MAX_ROWS", 5)
    found = seeded.get(ROUTE)
    assert (found.status_code, found.json()["type"]) == (422, "/problems/range-too-wide")


def test_perf_time_budget(seeded: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    seed_many: dict[str, list[float | None]] = {"BIG": [0.5] * 3000}
    seed(seeded.app.state.writer, RUN, seed_many, prefix="b")  # type: ignore[attr-defined]
    monkeypatch.setattr(performance, "BUDGET_S", -1.0)
    found = seeded.get(ROUTE)
    assert (found.status_code, found.json()["type"]) == (422, "/problems/range-too-wide")
    monkeypatch.undo()
    assert seeded.get(ROUTE).status_code == 200  # the handler is taken off the connection


def test_perf_unknown_run(seeded: TestClient) -> None:
    assert seeded.get(f"{RUNS}/run_01K8T2F1XTVRES0000000000ZZ/performance").status_code == 404


def test_perf_tenancy_other_user(central: SimpleNamespace, writer: Writer) -> None:
    """A run the caller cannot see is 404."""
    run_id = launch(central.clients["alice"])
    seed(writer, run_id, {"FASTQC": [0.5]})
    route = f"{RUNS}/{run_id}/performance"
    assert central.clients["alice"].get(route).json()["total"] == 1
    behind(central.clients["carol"].get(route), run_id)


def test_perf_tenancy_shared_run(central: SimpleNamespace, writer: Writer) -> None:
    """A share reads its own run only. There is no share-link session yet (auth spec): the share
    that exists is a group's."""
    c = central.clients
    shared, other = launch(c["alice"]), launch(c["alice"])
    seed(writer, shared, {"FASTQC": [0.5]})
    seed(writer, other, {"FASTQC": [0.7]}, prefix="c")
    team = team_for(central, "team", [central.ids["alice"], central.ids["bob"]])
    assert c["alice"].put(f"{RUNS}/{shared}/shares/{team}").status_code == 200
    found = c["bob"].get(f"{RUNS}/{shared}/performance").json()
    assert [p["task_id"] for p in found["points"]["items"]] == ["tsk_a00000"]
    behind(c["bob"].get(f"{RUNS}/{other}/performance"), other)


def test_perf_reads_the_database_only(
    seeded: TestClient, writer: Writer, monkeypatch: pytest.MonkeyPatch
) -> None:
    def never(*args: Any, **kwargs: Any) -> None:
        raise AssertionError("the route reads no file and calls no sacct")

    state = seeded.app.state  # type: ignore[attr-defined]
    monkeypatch.setattr(state.accounting, "want", never)
    monkeypatch.setattr(state.files, "run", never)
    assert seeded.get(ROUTE).status_code == 200
    with writer.engine.connect() as conn:
        assert conn.execute(select(attempt_metrics.c.attempt_id).limit(1)).first()

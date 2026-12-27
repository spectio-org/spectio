"""`attempt_metrics` (api §5.5; schedulers §3.7): the rows written when an attempt ends, what
`sacct` and a benchmark file add, the backfill of past runs, and the rows that go with a run."""

import json
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, insert, inspect, select, update

from spectio.config import Settings
from spectio.runner.sacct import SacctRow
from spectio_server import metrics
from spectio_server.failure import CACHE_FILE
from spectio_server.files.pool import FilePool
from spectio_server.metrics_fill import Filler
from spectio_server.store.schema import attempt_metrics, projects, runs
from spectio_server.store.writer import Writer

from .api.conftest import client_for, lone_host  # noqa: F401 - autouse: a lone host
from .api.test_failure import API, RUN, Run, write_private
from .test_efficiency import GIB, NATIVE, finish, submit

EPOCH_MS = int(datetime.now(UTC).timestamp() * 1000)
SACCT = SacctRow(
    state="COMPLETED",
    exit_code=0,
    reason=None,
    total_cpu_s=52.0,
    elapsed_s=65,
    ncpus=2,
    max_rss_bytes=2 * GIB,
    req_mem_bytes=2 * GIB,
    time_limit_s=600,
    partition="htc",
    account="lab",
    qos="normal",
    work_dir="/somewhere",
)


def stored(writer: Writer) -> list[dict[str, Any]]:
    query = select(attempt_metrics).order_by(attempt_metrics.c.tag, attempt_metrics.c.attempt)
    with writer.engine.connect() as conn:
        return [dict(r._mapping) for r in conn.execute(query)]


def nf_done(run: Run, i: int = 0, status: str = "COMPLETED", **trace: Any) -> None:
    full = {
        "cpus": 2,
        "memory": 2 * GIB,
        "time": 600_000,
        "%cpu": 150.0,
        "peak_rss": GIB,
        "peak_vmem": 3 * GIB,
        "realtime": 60_000,
        "rchar": 100,
        "wchar": 200,
        "read_bytes": 300,
        "write_bytes": 400,
        "submit": EPOCH_MS - 70_000,
        "start": EPOCH_MS - 60_000,
        "queue": "htc",
        **trace,
    }
    run.nf_task(i, 1, status, **full)


def test_perf_schema_columns(writer: Writer) -> None:
    """api §5.5: the exact column set; no path, host, node, account, QOS or command."""
    columns = {c["name"] for c in inspect(writer.engine).get_columns("attempt_metrics")}
    assert columns == set(
        "attempt_id run_id task_id attempt tag process_or_rule engine pipeline pipeline_version "
        "environment_id project_id owner_id run_state state submitted_at started_at ended_at "
        "partition source cpus mem_bytes time_limit_s cpu_percent cpu_eff peak_rss_bytes "
        "peak_vmem_bytes mem_eff realtime_s time_eff wait_s rchar_bytes wchar_bytes read_bytes "
        "write_bytes".split()
    )
    indexes = {
        tuple(i["column_names"]) for i in inspect(writer.engine).get_indexes("attempt_metrics")
    }
    assert indexes == {
        ("project_id", "ended_at"),
        ("project_id", "process_or_rule", "ended_at"),
        ("project_id", "pipeline", "process_or_rule", "ended_at"),
        ("project_id", "partition", "ended_at"),
        ("run_id",),
    }


def test_perf_row_from_trace(settings: Settings, writer: Writer) -> None:
    run = Run(settings, writer, slurm=True)
    nf_done(run)
    (row,) = stored(writer)
    assert (row["run_id"], row["attempt"], row["tag"], row["state"]) == (RUN, 1, "S00", "succeeded")
    assert (row["pipeline"], row["pipeline_version"], row["engine"]) == (
        "lab/nextflow",
        "1.2.0",
        "nextflow",
    )
    assert (row["source"], row["partition"], row["run_state"]) == ("trace", "htc", "running")
    assert (row["cpus"], row["mem_bytes"], row["time_limit_s"]) == (2, 2 * GIB, 600)
    assert (row["cpu_percent"], row["cpu_eff"], row["mem_eff"], row["time_eff"]) == (
        150.0,
        0.75,
        0.5,
        0.1,
    )
    assert (row["peak_rss_bytes"], row["peak_vmem_bytes"], row["realtime_s"]) == (
        GIB,
        3 * GIB,
        60.0,
    )
    assert (row["rchar_bytes"], row["wchar_bytes"]) == (100, 200)
    assert (row["read_bytes"], row["write_bytes"], row["wait_s"]) == (300, 400, 10.0)
    assert row["submitted_at"] < row["started_at"] and row["ended_at"] is not None


def test_perf_row_bad_values_are_null(settings: Settings, writer: Writer) -> None:
    """A partition out of charset, a start before the submit, a time outside the run's window."""
    run = Run(settings, writer, slurm=True)
    nf_done(run, 0, queue="a b;c", submit=EPOCH_MS - 1000, start=EPOCH_MS - 2000)
    nf_done(run, 1, submit=1000, start=2000)
    first, second = stored(writer)
    assert first["partition"] is None and first["wait_s"] is None
    assert second["submitted_at"] is None and second["started_at"] is None
    assert second["wait_s"] is None


def test_perf_partition_null_when_local(settings: Settings, writer: Writer) -> None:
    local = {"environment": {"executor": "local", "state": "recorded"}}
    run = Run(settings, writer, slurm=True)
    writer.submit(
        lambda c: c.execute(update(runs).where(runs.c.id == RUN).values(**local))
    ).result()
    nf_done(run)
    assert stored(writer)[0]["partition"] is None


def test_perf_rows_per_ended_attempt(settings: Settings, writer: Writer) -> None:
    """A failed and a killed attempt have a row; a cached or running one has none; the run's
    end is copied to them."""
    run = Run(settings, writer)
    nf_done(run, 0, "FAILED")
    run.nf_task(1, 1, "ABORTED")
    run.push("nextflow.onTaskSubmit", process="ALIGN", tag="S02", attempt=1, trace={})
    run.push("nextflow.onTaskCached", process="ALIGN", tag="S03", attempt=1, trace={})
    assert [(r["tag"], r["state"], r["run_state"]) for r in stored(writer)] == [
        ("S00", "failed", "running"),
        ("S01", "aborted", "running"),
    ]
    run.push("nextflow.onFlowComplete", success=False)
    rows = stored(writer)
    assert [(r["tag"], r["state"], r["run_state"]) for r in rows] == [
        ("S00", "failed", "failed"),
        ("S01", "aborted", "failed"),
        ("S02", "aborted", "failed"),  # closed with the launch
    ]
    assert rows[1]["source"] is None and rows[1]["cpu_eff"] is None


def test_perf_row_smk_request_then_sacct(settings: Settings, writer: Writer) -> None:
    """A Snakemake job has its request at once; `sacct` then gives its measure and partition."""
    run = Run(settings, writer, "snakemake", slurm=True)
    submit(run, "snakemake")
    finish(run, "snakemake")
    (row,) = stored(writer)
    assert (row["source"], row["cpus"], row["mem_bytes"], row["time_limit_s"]) == (
        None,
        2,
        2 * GIB,
        600,
    )
    writer.submit(lambda c: metrics.apply_sacct(c, RUN, {NATIVE: SACCT, "1": None})).result()
    (row,) = stored(writer)
    assert (row["source"], row["partition"], row["cpu_eff"], row["mem_eff"]) == (
        "sacct",
        "htc",
        0.4,
        1.0,
    )
    assert (row["cpu_percent"], row["realtime_s"], row["time_eff"]) == (80.0, 65.0, 0.1083)
    assert "lab" not in [str(v) for v in row.values()] and "normal" not in row.values()


def forget(writer: Writer) -> None:
    """The database as before migration 0030: no row, no run filled."""

    def change(conn: Any) -> None:
        conn.execute(delete(attempt_metrics))
        conn.execute(update(runs).values(metrics_filled=False))

    writer.submit(change).result()


def filler(settings: Settings, writer: Writer) -> Filler:
    return Filler(writer, settings.runs_root, FilePool())


@pytest.mark.parametrize("engine", ["nextflow", "snakemake"])
def test_perf_backfill(settings: Settings, writer: Writer, engine: str) -> None:
    """A past run is filled from the database, its benchmark files and `sacct.json`; once."""
    run = Run(settings, writer, engine, slurm=True)
    submit(run, engine)
    finish(run, engine)
    run.end()
    forget(writer)
    task = filler(settings, writer)
    assert task.step() is True
    (row,) = stored(writer)
    assert row["source"] == {"nextflow": "trace", "snakemake": "benchmark"}[engine]
    assert (row["cpu_eff"], row["mem_eff"], row["run_state"]) == (0.75, 0.5, "succeeded")
    assert row["ended_at"] is not None
    assert task.step() is False  # marked

    answered = {"state": "COMPLETED", "total_cpu_s": 52.0, "elapsed_s": 65, "ncpus": 2}
    answered |= {"max_rss_bytes": 2 * GIB, "req_mem_bytes": 2 * GIB}
    cache = run.paths.run_dir / ".spectio" / CACHE_FILE
    write_private(cache, json.dumps({"v": 1, "jobs": {NATIVE: answered}}))
    forget(writer)
    filler(settings, writer).step()
    (row,) = stored(writer)
    assert (row["source"], row["cpu_eff"], row["mem_eff"]) == ("sacct", 0.4, 1.0)


def test_perf_backfill_batches_and_restarts(
    settings: Settings, writer: Writer, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Stopped half way, a run is not marked; the next start finishes it, with no row twice."""
    from spectio_server import metrics_fill

    run = Run(settings, writer)
    for i in range(5):
        nf_done(run, i)
    run.end()
    forget(writer)
    monkeypatch.setattr(metrics_fill, "BATCH", 2)
    stop = threading.Event()
    real = metrics.record

    def once(*args: Any, **kwargs: Any) -> None:
        real(*args, **kwargs)
        stop.set()

    monkeypatch.setattr(metrics, "record", once)
    filler(settings, writer).step(stop)
    assert len(stored(writer)) == 2
    monkeypatch.setattr(metrics, "record", real)
    filler(settings, writer).step()
    assert len(stored(writer)) == 5


def test_perf_tenancy_deleted_run(settings: Settings, writer: Writer) -> None:
    """The rows go with the run, neither a late event nor the backfill brings them back."""
    run = Run(settings, writer)
    nf_done(run)
    run.end()
    client: TestClient = client_for(settings, writer)
    assert client.get(f"{API}/runs/{RUN}/performance").json()["total"] == 1
    assert client.post(f"{API}/runs:delete", json={"ids": [RUN]}).status_code == 200
    assert stored(writer) == []
    assert client.get(f"{API}/runs/{RUN}/performance").status_code == 404
    nf_done(run, 1)
    filler(settings, writer).step()
    assert stored(writer) == []


def test_perf_tenancy_moved_run(settings: Settings, writer: Writer) -> None:
    """`project_id` follows the run: `metrics.sync_run`, in the transaction that moves it."""
    run = Run(settings, writer)
    nf_done(run)

    def move(conn: Any) -> None:
        conn.execute(
            insert(projects).values(
                id="prj_other", created_at=datetime.now(UTC), owning_group_id="grp_other"
            )
        )
        conn.execute(update(runs).where(runs.c.id == RUN).values(project_id="prj_other"))
        metrics.sync_run(conn, RUN)

    writer.submit(move).result()
    assert stored(writer)[0]["project_id"] == "prj_other"


def test_perf_sacct_answer_reaches_the_rows(
    settings: Settings, writer: Writer, tmp_path: Path
) -> None:
    """What the server's accounting answers is stored, through `create_app`'s `on_rows`."""
    from spectio_server.app import create_app

    from .api.test_failure import Fake, accounting

    fake = Fake(tmp_path)
    gate = accounting(settings, fake)
    create_app(settings, writer, web_dir=Path("/nonexistent"), accounting=gate)
    run = Run(settings, writer, "snakemake", slurm=True)
    where = submit(run, "snakemake")
    finish(run, "snakemake")
    fake.at(NATIVE, where)
    gate.load(RUN)
    gate.want(RUN, [(NATIVE, str(where))], datetime.now(UTC).timestamp() - 60)
    assert gate.step()
    writer.submit(lambda c: None).result()  # the rows are written after the step
    (row,) = stored(writer)
    assert (row["source"], row["cpu_eff"]) == ("sacct", 0.4)


@pytest.mark.parametrize("engine", ["nextflow", "snakemake"])
def test_perf_sweep_at_run_end(settings: Settings, writer: Writer, engine: str) -> None:
    """schedulers §3.7: an ended SLURM run nobody opened is asked once, its accounting values
    reach the rows, and a run with no new end asks nothing."""
    from functools import partial

    from .api.test_failure import Fake, accounting

    fake = Fake(settings.runs_root.parent)
    gate = accounting(settings, fake)
    gate.on_rows = lambda run_id, rows: writer.submit(
        partial(metrics.apply_sacct, run_id=run_id, found=rows)
    )
    run = Run(settings, writer, engine, slurm=True)
    where = submit(run, engine)
    finish(run, engine)
    run.end()
    fake.at(NATIVE, where)
    task = Filler(writer, settings.runs_root, FilePool(), gate, settings)

    def ended(at: datetime) -> None:
        def change(conn: Any) -> None:
            conn.execute(update(runs).values(ended_at=at, metrics_filled=False))

        writer.submit(change).result()

    ended(datetime.now(UTC) - timedelta(days=2))  # history: an upgraded server asks nothing
    assert task.step() is True
    assert gate.step() is False

    ended(datetime.now(UTC))
    assert task.step() is True
    assert gate.step() is True
    writer.submit(lambda c: None).result()
    (row,) = stored(writer)
    assert (row["source"], row["cpu_eff"], row["wait_s"]) == ("sacct", 0.4, 0)
    assert fake.ids() == [NATIVE]
    assert gate.step() is False  # one call for the run

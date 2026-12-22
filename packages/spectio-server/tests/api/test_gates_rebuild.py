"""The index rebuilt from the run directories keeps the gates (T12): the plan, the launches, the
checks and the decisions, from `<run>/.spectio/gates.json`. The engine is played as in `test_gates`;
its events are also written to the spool, which the rebuild reads."""

import json
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from spectio.config import Settings
from spectio.fsmodes import write_file
from spectio.runner.loop import OWNER
from spectio.runner.rundir import private_dir, run_paths
from spectio_server.bootstrap import ensure_tenancy
from spectio_server.gatefile import GATES_FILE
from spectio_server.rebuild import rebuild_index
from spectio_server.sink import StoreSink
from spectio_server.stages.freeze import StageSources
from spectio_server.store.db import open_db
from spectio_server.store.schema import check_results, decisions, gates, launches, runs, tasks
from spectio_server.store.writer import Writer

from .conftest import client_for
from .test_gates import BAD, GATES, GOOD, Run, no_processes, pipeline  # noqa: F401

PID = b"999999999 999999999 1 00000000-0000-0000-0000-000000000000 elsewhere\n"  # never here


class Spooled(Run):
    """A gated run whose events are on disk too, with the head files of its last launch."""

    def events(self, *bodies: tuple[str, dict[str, Any]]) -> None:
        first, n = self.seq + 1, self.last.n
        super().events(*bodies)
        lines = []
        for seq, (hook, data) in enumerate(bodies, first):
            lines.append(
                json.dumps(
                    {
                        "v": 1,
                        "id": f"evt_{self.id[-6:]}_{seq}",
                        "run": self.id,
                        "launch": n,
                        "producer": "nf-spectio/0.0.1",
                        "seq": seq,
                        "time": f"2026-12-22T09:{seq // 60:02d}:{seq % 60:02d}+00:00",
                        "type": f"nextflow.{hook}",
                        "data": data,
                    }
                )
            )
        with private_dir(self.settings.runs_root, self.id, "launch", ".spectio") as fd:
            write_file(fd, OWNER, f"{n}\n".encode())
        with private_dir(self.settings.runs_root, self.id, "launch", ".spectio", "events") as fd:
            write_file(fd, f"nf-spectio-{n}-{first:04d}.jsonl", ("\n".join(lines) + "\n").encode())

    @property
    def file(self) -> Path:
        return run_paths(self.settings.runs_root, self.id).run_dir / ".spectio" / GATES_FILE


@pytest.fixture
def run(
    authed_client: TestClient,
    writer: Writer,
    settings: Settings,
    pipeline: Path,  # noqa: F811
) -> Spooled:
    return Spooled(authed_client, writer, settings, pipeline)


@pytest.fixture
def held(run: Spooled) -> Spooled:
    run.table(BAD)
    run.engine_runs("QC")
    assert run.sweep() == 1
    return run


@pytest.fixture
def lost(settings: Settings, tmp_path: Path) -> Iterator[Callable[[Run], Spooled]]:
    """The database is gone: the same run, read by a server whose index was just rebuilt."""
    opened: list[tuple[Writer, Any]] = []

    def rebuild(run: Run) -> Spooled:
        run.sweep()  # what the gates' thread does every two seconds
        db_dir = tmp_path / f"db{len(opened) + 2}"
        db_dir.mkdir(mode=0o700)
        engine, _ = open_db(db_dir)
        fresh = Writer(engine)
        opened.append((fresh, engine))
        config = {"runs_root": str(settings.runs_root)}
        fresh.submit(lambda c: ensure_tenancy(c, "me", "local", config, "0.0.1")).result()
        sources = StageSources(None, settings.runs_root)
        assert rebuild_index(fresh, settings.runs_root, sources=sources).skipped == 0
        again = Spooled.__new__(Spooled)
        again.client, again.writer = client_for(settings, fresh), fresh
        again.settings, again.home, again.id = settings, run.home, run.id
        again.seq, again.results = run.seq, run.results
        return again

    yield rebuild
    for fresh, engine in opened:
        fresh.close()
        engine.dispose()


def state_of(run: Run) -> str:
    with run.writer.engine.connect() as conn:  # not the route: `prove` needs /proc
        return str(conn.execute(select(runs.c.state).where(runs.c.id == run.id)).scalar_one())


def kept(run: Run, table: Any) -> list[tuple[Any, ...]]:
    """The rows as a reader sees them: neither the row IDs nor the time they were written."""
    left_out = {"created_at", "created_by", "launch_id", "principal_id"}
    if table in (check_results, decisions, tasks):
        left_out.add("id")
    names = [c for c in table.c.keys() if c not in left_out]
    with run.writer.engine.connect() as conn:
        return sorted(
            tuple(str(v) for v in r) for r in conn.execute(select(*(table.c[n] for n in names)))
        )


def test_an_open_gate_is_still_open_and_can_be_approved(
    held: Spooled, lost: Callable[[Run], Spooled]
) -> None:
    before = held.gate()
    again = lost(held)
    assert state_of(again) == "awaiting_review"
    after = again.gate()
    assert {**after, "run": None, "decider": None} == {**before, "run": None, "decider": None}
    assert again.gate()["can_decide"]
    assert kept(again, check_results) == kept(held, check_results)
    assert kept(again, gates) == kept(held, gates)
    assert again.sweep() == 0  # settled once, not evaluated again
    answer = again.decide("approve", justification="S2 is a blank")
    assert answer.status_code == 201, answer.text
    assert again.last.n == 2 and again.last.until_stage == "align"
    assert again.commands()[-1].payload["skip"] == ["REPORT"]
    again.engine_runs("ALIGN")
    assert again.sweep() == 1 and state_of(again) == "awaiting_review"


def test_decisions_and_launches_survive(held: Spooled, lost: Callable[[Run], Spooled]) -> None:
    assert held.decide("approve", justification="S2 is a blank").status_code == 201
    held.engine_runs("ALIGN")
    assert held.sweep() == 1
    again = lost(held)
    assert state_of(again) == "awaiting_review"
    assert [(r.n, r.until_stage) for r in again.rows(launches)] == [(1, "qc"), (2, "align")]
    assert kept(again, decisions) == kept(held, decisions)
    assert kept(again, gates) == kept(held, gates)
    ran = [(t.process_or_rule, t.state) for t in again.rows(tasks)]
    assert sorted(ran) == [("ALIGN", "succeeded"), ("QC", "succeeded")]
    found = again.client.get(GATES, params={"run": again.id}).json()["items"]
    first = next(g for g in found if g["state"] == "decided")
    assert first["resolution"]["justification"] == "S2 is a blank"
    # a second loss changes nothing more
    assert kept(lost(again), decisions) == kept(held, decisions)


def test_a_rejected_run_stays_cancelled(held: Spooled, lost: Callable[[Run], Spooled]) -> None:
    assert held.decide("stop", justification="Too few reads").status_code == 201
    again = lost(held)
    assert state_of(again) == "cancelled"
    assert again.gate()["resolution"]["verdict"] == "rejected"
    assert again.sweep() == 0


def test_a_run_cancelled_at_a_gate_stays_cancelled(
    held: Spooled, lost: Callable[[Run], Spooled]
) -> None:
    from spectio_server.api.cancel import _cancel

    owner = held.rows(launches)[0].created_by
    held.writer.submit(lambda conn: _cancel(conn, held.id, owner)).result()
    again = lost(held)
    assert state_of(again) == "cancelled" and again.gate()["state"] == "superseded"


def test_a_launch_past_the_gate_goes_back_to_the_runner(
    run: Spooled, lost: Callable[[Run], Spooled]
) -> None:
    """Its head is alive: the runner adopts launch 2, not launch 1, and it stops at its gate."""
    run.table(GOOD)
    run.engine_runs("QC")
    assert run.sweep() == 1 and run.last.n == 2
    launch_dir = run_paths(run.settings.runs_root, run.id).launch_dir
    with private_dir(run.settings.runs_root, run.id, "launch", ".spectio") as fd:
        write_file(fd, OWNER, b"2\n")
        write_file(fd, "head.pid", PID)
    again = lost(run)
    assert launch_dir.is_dir() and state_of(again) in ("running", "failed")
    sink = StoreSink(again.writer, again.settings.runs_root)
    assert [r.launch_n for r in sink.active_launches()] in ([2], [])
    assert again.gate()["resolution"]["actor_kind"] == "service"


def test_an_approved_launch_that_never_started_is_said_lost(
    held: Spooled, lost: Callable[[Run], Spooled]
) -> None:
    """Approved, then the server and its database went before the runner took the launch: the
    head files are still those of launch 1, and must not be read as launch 2's."""
    assert held.decide("approve").status_code == 201
    again = lost(held)
    assert state_of(again) == "failed" and again.last.head_native_id is None
    with again.writer.engine.connect() as conn:
        failure = conn.execute(select(runs.c.failure).where(runs.c.id == again.id)).scalar_one()
    assert failure["class"] == "head_lost" and "launch 2" in failure["message"]


@pytest.mark.parametrize("text", [b"{", b'{"v": 1, "surprise": true}'])
def test_a_file_that_cannot_be_read_lets_nothing_pass(
    held: Spooled, lost: Callable[[Run], Spooled], text: bytes
) -> None:
    from spectio_server.resume import row_refusal

    held.sweep()
    with private_dir(held.settings.runs_root, held.id, ".spectio") as fd:
        write_file(fd, GATES_FILE, text)
    held.sweep = lambda: 0  # type: ignore[method-assign]  # the server never wrote it again
    again = lost(held)
    assert state_of(again) == "failed"
    with again.writer.engine.connect() as conn:
        from spectio_server.api.runs_read import run_row

        row = run_row(conn, again.id)
        failure = conn.execute(select(runs.c.failure).where(runs.c.id == again.id)).scalar_one()
        assert row_refusal(conn, row) == "gates_unreadable"
    assert "gates" in failure["message"]


def test_the_file_is_private_and_written_once(held: Spooled) -> None:
    held.sweep()
    first = held.file.stat()
    assert first.st_mode & 0o777 == 0o600
    held.sweep()
    assert held.file.stat().st_ino == first.st_ino  # an atomic write makes a new file


def test_a_run_with_no_gate_has_no_file(
    authed_client: TestClient,
    writer: Writer,
    settings: Settings,
    pipeline: Path,  # noqa: F811
) -> None:
    (pipeline / "spectio.yml").unlink()
    run = Spooled(authed_client, writer, settings, pipeline)
    run.engine_runs("QC", "ALIGN", "REPORT")
    run.sweep()
    assert not run.file.exists()


def test_a_deleted_directory_is_not_made_again(held: Spooled) -> None:
    import shutil

    gone = run_paths(held.settings.runs_root, held.id).run_dir
    shutil.rmtree(gone)
    held.writer.submit(
        lambda c: c.execute(update(runs).where(runs.c.id == held.id).values(name="again"))
    ).result()
    held.sweep()
    assert not gone.exists()

"""`GET /runs/{id}/logs`, the run page's log, on a central server (G6-RUNNER-LOGS): the runner's
runs root is not the server's, so the log is only there to be read through the channel."""

# ruff: noqa: F811  (the imported fixtures, taken as arguments)

import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import update

from spectio.runner import channel
from spectio_server.api import logs
from spectio_server.files.confine import TAIL
from spectio_server.store.schema import runs, workflows

from .test_runner_binding import RUNS, Person, bound, central  # noqa: F401  (fixtures)


@pytest.fixture
def launch(tmp_path: Path, bound: SimpleNamespace) -> Path:
    """Alice's launch directory, on her runner's machine."""
    found: Path = tmp_path / "runner-runs" / bound.alice.run_id / "launch"
    (found / ".spectio").mkdir(parents=True)
    return found


def runs_root(launch: Path) -> Path:
    return Path(launch).parent.parent


@contextmanager
def serving(person: Person, root: Path) -> Iterator[list[dict[str, Any]]]:
    """This person's runner polling and answering while the block runs; the requests it got."""
    got: list[dict[str, Any]] = []
    stop = threading.Event()

    def serve() -> None:
        while not stop.is_set():
            for request in person.poll(wait=0.05)["requests"]:
                got.append(request)
                person.runner.post(
                    f"/runner/reply/{request['id']}",
                    json=channel.answer_request(root, request),
                    headers=person.auth(),
                )

    person.poll()  # seen before the first read
    thread = threading.Thread(target=serve, daemon=True)
    thread.start()
    try:
        yield got
    finally:
        stop.set()
        thread.join(10)


def log(person: Person, run_id: str, **params: Any) -> Any:
    return person.browser.get(f"{RUNS}/{run_id}/logs", params=params)


def set_run(central: SimpleNamespace, run_id: str, **values: Any) -> None:
    central.writer.submit(
        lambda conn: conn.execute(update(runs).where(runs.c.id == run_id).values(**values))
    ).result()


@pytest.mark.parametrize(
    ("source", "name"),
    [("engine", "nextflow.log"), ("head-out", "head.out"), ("head-err", "head.err")],
)
def test_each_source_is_read_through_the_owners_runner(
    bound: SimpleNamespace,
    launch: Path,
    source: str,
    name: str,
) -> None:
    (launch / ".spectio" / name).write_text("\x1b[31mred\x1b[0m line\n")
    with serving(bound.alice, runs_root(launch)) as got:
        response = log(bound.alice, bound.alice.run_id, source=source)
    assert response.status_code == 200, response.text
    assert response.text == "red line\n"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert {r["run_id"] for r in got} == {bound.alice.run_id}


def test_the_nextflow_log_of_the_launch_directory_is_the_fallback(
    bound: SimpleNamespace,
    launch: Path,
) -> None:
    (launch / ".nextflow.log").write_text("own\n")
    with serving(bound.alice, runs_root(launch)):
        assert log(bound.alice, bound.alice.run_id).text == "own\n"


def test_only_the_tail_of_a_long_log_is_read(
    bound: SimpleNamespace,
    launch: Path,
) -> None:
    body = "a" * TAIL + "b" * 100
    (launch / ".spectio" / "nextflow.log").write_text(body)
    with serving(bound.alice, runs_root(launch)):
        assert log(bound.alice, bound.alice.run_id).text == body[-TAIL:]


def test_the_newest_snakemake_log_of_the_run_is_read(
    bound: SimpleNamespace,
    launch: Path,
) -> None:
    bound.writer.submit(
        lambda conn: conn.execute(update(workflows).values(engine="snakemake"))
    ).result()
    (launch / ".snakemake" / "log").mkdir(parents=True)
    (launch / ".snakemake" / "log" / "2026-01-01T000000.snakemake.log").write_text("smk\n")
    with serving(bound.alice, runs_root(launch)):
        response = log(bound.alice, bound.alice.run_id)
    assert response.status_code == 200, response.text
    assert response.text == "smk\n"


def test_a_missing_log_is_404_and_a_missing_launch_directory_410(
    bound: SimpleNamespace,
    launch: Path,
    tmp_path: Path,
) -> None:
    run_id = bound.alice.run_id
    set_run(bound, run_id, state="running")
    with serving(bound.alice, runs_root(launch)):
        missing = log(bound.alice, run_id)
    with serving(bound.alice, tmp_path / "empty"):
        cleaned = log(bound.alice, run_id)
        set_run(bound, run_id, state="queued")
        queued = log(bound.alice, run_id)
    assert (missing.status_code, missing.json()["type"]) == (404, "/problems/log-not-found")
    assert (cleaned.status_code, cleaned.json()["type"]) == (410, "/problems/log-cleaned")
    assert (queued.status_code, queued.json()["type"]) == (404, "/problems/log-not-found")


def test_a_linked_log_is_not_served(
    bound: SimpleNamespace,
    launch: Path,
) -> None:
    (launch / ".spectio" / "head.out").symlink_to("/etc/passwd")
    with serving(bound.alice, runs_root(launch)):
        response = log(bound.alice, bound.alice.run_id, source="head-out")
    assert (response.status_code, response.json()["type"]) == (404, "/problems/log-not-found")


def test_an_offline_runner_is_503(
    bound: SimpleNamespace,
    launch: Path,
) -> None:
    bound.app.state.channel._seen.clear()
    for follow in (False, True):
        response = log(bound.alice, bound.alice.run_id, follow=follow)
        assert response.status_code == 503
        assert response.json()["type"] == "/problems/runner-offline"
    assert bound.app.state.follows.open == 0


def test_another_users_log_is_404_and_no_runner_is_asked(
    bound: SimpleNamespace,
    launch: Path,
) -> None:
    (launch / ".spectio" / "nextflow.log").write_text("secret\n")
    with serving(bound.alice, runs_root(launch)) as got:
        response = log(bound.bob, bound.alice.run_id)
    assert response.status_code == 404
    assert got == []


def test_a_followed_log_streams_new_lines_until_the_run_ends(
    bound: SimpleNamespace,
    launch: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(logs, "POLL_S", 0.05)
    run_id = bound.alice.run_id
    path = launch / ".spectio" / "nextflow.log"
    path.write_text("one\n")
    set_run(bound, run_id, state="running")

    def finish() -> None:
        with path.open("a") as f:
            f.write("two\n")
        set_run(bound, run_id, state="succeeded")

    later = threading.Timer(0.5, finish)
    with serving(bound.alice, runs_root(launch)):
        later.start()
        response = log(bound.alice, run_id, follow=True)
    later.join(5)
    assert response.status_code == 200
    assert response.text == "one\ntwo\n"
    assert bound.app.state.follows.open == 0

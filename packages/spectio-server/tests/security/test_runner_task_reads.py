"""A central server's task files and head logs (G6-RUNNER-TASK-READS): the runner's runs root is
not the server's, so what the run page shows of a task is only there to be read through the
channel."""

# ruff: noqa: F811  (the imported fixtures, taken as arguments)

from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import select, update

from spectio.runner.rundir import run_paths
from spectio_server.store.schema import tasks, workflows

from .test_runner_binding import RUNS, Person, bound, central, launch_of, rows  # noqa: F401
from .test_runner_logs import serving, set_run

API = "/api/v1"
HASH = ("3f", "0123456789abcdef0123456789abcd")


@pytest.fixture
def run_dir(tmp_path: Path, bound: SimpleNamespace) -> Path:
    """Alice's run directory, on her runner's machine."""
    found: Path = tmp_path / "runner-runs" / bound.alice.run_id
    (found / "launch" / ".spectio").mkdir(parents=True)
    found.joinpath("work", *HASH).mkdir(parents=True)
    return found


def root_of(run_dir: Path) -> Path:
    return run_dir.parent


def server_launch(central: SimpleNamespace) -> Path:
    """The launch directory the server derives for alice's run, on its own disk."""
    return run_paths(central.settings.runs_root, central.alice.run_id).launch_dir


def send(central: SimpleNamespace, person: Person, type_: str, data: dict[str, Any]) -> str:
    """One event of the person's run from their runner; the ID of the task it made."""
    event = {
        "v": 1,
        "id": "evt_taskreads1",
        "run": person.run_id,
        "launch": 1,
        "producer": "nf-spectio/0.0.1"
        if type_.startswith("nextflow")
        else "snakemake-logger-spectio/1",
        "seq": 1,
        "time": "2026-12-26T09:00:00Z",
        "type": type_,
        "data": data,
    }
    response = person.runner.post(
        "/runner/events",
        json={
            "launch_id": launch_of(central, person.run_id),
            "events": [event],
            "cursor": {},
            "drops": {},
        },
        headers=person.auth(),
    )
    assert response.status_code == 204, response.text
    return str(rows(central, select(tasks.c.id).where(tasks.c.run_id == person.run_id))[0].id)


@pytest.fixture
def task(bound: SimpleNamespace, run_dir: Path) -> str:
    """A running Nextflow task, its work directory a path of the runner's machine."""
    workdir = str(run_dir.joinpath("work", *HASH))
    data = {"process": "ALIGN", "attempt": 1, "workDir": workdir, "trace": {"workdir": workdir}}
    return send(bound, bound.alice, "nextflow.onTaskStart", data)


def files(person: Person, task_id: str, name: str = "", **kwargs: Any) -> Any:
    url = f"{API}/tasks/{task_id}/attempts/1/files"
    return person.browser.get(f"{url}/{name}" if name else url, **kwargs)


def test_the_files_of_a_task_are_listed_and_read_through_the_runner(
    bound: SimpleNamespace, run_dir: Path, task: str
) -> None:
    work = run_dir.joinpath("work", *HASH)
    (work / ".command.err").write_text("\x1b[31mboom\x1b[0m\n")
    (work / ".command.run").write_text("export SECRET=abc123\n")
    with serving(bound.alice, root_of(run_dir)) as got:
        listing = files(bound.alice, task)
        read = files(bound.alice, task, ".command.err")
        ranged = files(bound.alice, task, ".command.err", headers={"range": "bytes=0-3"})
        wrapper = files(bound.alice, task, ".command.run")
    assert listing.status_code == 200, listing.text
    body = listing.json()
    states = {f["name"]: f["state"] for f in body["files"]}
    assert states[".command.err"] == "present" and states[".command.sh"] == "not_yet"
    assert body["work_dir"] == str(work)
    assert read.text == "boom\n"
    assert read.headers["content-security-policy"].startswith("sandbox")
    assert ranged.status_code == 206
    assert "abc123" not in wrapper.text and "SECRET" in wrapper.text
    assert {r["run_id"] for r in got} == {bound.alice.run_id}


def test_a_linked_job_file_is_not_served(bound: SimpleNamespace, run_dir: Path, task: str) -> None:
    run_dir.joinpath("work", *HASH, ".command.out").symlink_to("/etc/passwd")
    with serving(bound.alice, root_of(run_dir)):
        response = files(bound.alice, task, ".command.out")
    assert (response.status_code, response.json()["type"]) == (422, "/problems/file-not-allowed")


def test_a_cleaned_work_directory_is_410_and_an_offline_runner_503(
    bound: SimpleNamespace, run_dir: Path, task: str, tmp_path: Path
) -> None:
    with serving(bound.alice, tmp_path / "empty"):
        cleaned = files(bound.alice, task, ".command.err")
    bound.app.state.channel._seen.clear()
    offline = files(bound.alice, task)
    assert (cleaned.status_code, cleaned.json()["type"]) == (410, "/problems/log-cleaned")
    assert (offline.status_code, offline.json()["type"]) == (503, "/problems/runner-offline")


def test_another_users_task_is_404_and_no_runner_is_asked(
    bound: SimpleNamespace, run_dir: Path, task: str
) -> None:
    with serving(bound.alice, root_of(run_dir)) as got:
        listing = files(bound.bob, task)
        read = files(bound.bob, task, ".command.err")
    assert (listing.status_code, read.status_code) == (404, 404)
    assert got == []


def test_a_snakemake_log_given_by_its_runner_path_is_read(
    bound: SimpleNamespace, run_dir: Path
) -> None:
    bound.writer.submit(
        lambda conn: conn.execute(update(workflows).values(engine="snakemake"))
    ).result()
    log = run_dir / "launch" / "logs" / "a.log"
    log.parent.mkdir()
    log.write_text("rule a\n")
    data = {
        "jobid": 1,
        "rule_name": "a",
        "log": [str(log)],
    }
    task_id = send(bound, bound.alice, "snakemake.job_info", data)
    with serving(bound.alice, root_of(run_dir)):
        response = files(bound.alice, task_id, "logs/a.log")
    assert response.status_code == 200, response.text
    assert response.text == "rule a\n"


def test_the_run_says_which_head_logs_the_runner_holds(
    bound: SimpleNamespace, run_dir: Path
) -> None:
    (run_dir / "launch" / ".spectio" / "head.err").write_text("warn\n")
    with serving(bound.alice, root_of(run_dir)):
        found = bound.alice.browser.get(f"{RUNS}/{bound.alice.run_id}")
    bound.app.state.channel._seen.clear()
    offline = bound.alice.browser.get(f"{RUNS}/{bound.alice.run_id}")
    assert found.json()["head_logs"] == ["head-err"]
    assert offline.json()["head_logs"] == []


def test_results_in_the_launch_directory_are_listed_and_read_through_the_runner(
    bound: SimpleNamespace, run_dir: Path
) -> None:
    out = run_dir / "launch" / "results"
    (out / "qc").mkdir(parents=True)
    (out / "counts.tsv").write_text("a\t1\n")
    (out / "linked").symlink_to("/etc/passwd")
    set_run(bound, bound.alice.run_id, results_dir=str(server_launch(bound) / "results"))
    url = f"{RUNS}/{bound.alice.run_id}/results"
    with serving(bound.alice, root_of(run_dir)):
        listing = bound.alice.browser.get(url)
        found = bound.alice.browser.get(f"{url}/stat/counts.tsv")
        text = bound.alice.browser.get(f"{url}/text/counts.tsv")
        linked = bound.alice.browser.get(f"{url}/text/linked")
    assert listing.status_code == 200, listing.text
    types = {e["name"]: e["type"] for e in listing.json()["entries"]}
    assert types == {"qc": "dir", "counts.tsv": "file", "linked": "link_outside"}
    assert found.json()["size"] == 4
    assert text.text == "a\t1\n"
    assert linked.status_code == 422
    assert bound.bob.browser.get(url).status_code == 404

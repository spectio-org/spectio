"""A central server's failure log tails and work directory explorer
(G6-RUNNER-WORKDIR-TAILS), read through a runner whose runs root is not the server's."""

# ruff: noqa: F811  (the imported fixtures, taken as arguments)

from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from .test_runner_binding import RUNS, Person, bound, central  # noqa: F401
from .test_runner_logs import serving
from .test_runner_task_reads import API, HASH, root_of, run_dir, send  # noqa: F401


@pytest.fixture
def failed(bound: SimpleNamespace, run_dir: Path) -> str:
    """A failed Nextflow task, its work directory a path of the runner's machine."""
    workdir = str(run_dir.joinpath("work", *HASH))
    trace = {"workdir": workdir, "status": "FAILED", "exit": 1}
    data = {"process": "ALIGN", "attempt": 1, "workDir": workdir, "trace": trace}
    return send(bound, bound.alice, "nextflow.onTaskComplete", data)


def work(run_dir: Path) -> Path:
    return run_dir.joinpath("work", *HASH)


def failure(person: Person) -> dict[str, Any]:
    response = person.browser.get(f"{RUNS}/{person.run_id}")
    assert response.status_code == 200, response.text
    [found] = response.json()["failures"]
    return dict(found)


def explore(person: Person, task_id: str, path: str = "", **kwargs: Any) -> Any:
    url = f"{API}/tasks/{task_id}/attempts/1/workdir"
    return person.browser.get(f"{url}/{path}" if path else url, **kwargs)


def test_a_failed_runs_log_tail_is_read_through_the_runner(
    bound: SimpleNamespace, run_dir: Path, failed: str
) -> None:
    lines = "".join(f"line {i}\n" for i in range(50))
    (work(run_dir) / ".command.log").write_text(lines + "\x1b[31mboom\x1b[0m\n")
    with serving(bound.alice, root_of(run_dir)):
        found = failure(bound.alice)
    assert found["log_tail"].splitlines()[-1] == "boom"
    assert len(found["log_tail"].splitlines()) == 20


def test_a_linked_log_is_not_followed_and_the_next_one_is_read(
    bound: SimpleNamespace, run_dir: Path, failed: str, tmp_path: Path
) -> None:
    (tmp_path / "secret").write_text("SECRET")
    (work(run_dir) / ".command.log").symlink_to(tmp_path / "secret")
    (work(run_dir) / ".command.err").write_text("why\n")
    with serving(bound.alice, root_of(run_dir)):
        found = failure(bound.alice)
    assert found["log_tail"] == "why"


def test_an_offline_runner_leaves_no_tail_and_no_error(
    bound: SimpleNamespace, run_dir: Path, failed: str
) -> None:
    (work(run_dir) / ".command.log").write_text("why\n")
    bound.app.state.channel._seen.clear()
    assert failure(bound.alice)["log_tail"] is None


def test_the_work_directory_is_explored_through_the_runner(
    bound: SimpleNamespace, run_dir: Path, failed: str
) -> None:
    found = work(run_dir)
    (found / "out.txt").write_text("hello\n")
    (found / "page.html").write_text("<p>x</p>")
    (found / ".command.run").write_text("SECRET")
    (found / "sub").mkdir()
    (found / "sub" / "a.tsv").write_text("a\n")
    with serving(bound.alice, root_of(run_dir)):
        listing = explore(bound.alice, failed)
        inner = explore(bound.alice, failed, "?path=sub")
        stat = explore(bound.alice, failed, "stat/out.txt")
        text = explore(bound.alice, failed, "text/out.txt")
        raw = explore(bound.alice, failed, "raw/page.html")
        hidden = [explore(bound.alice, failed, f"{r}/.command.run") for r in ("text", "raw")]
    assert listing.status_code == 200, listing.text
    assert [e["name"] for e in listing.json()["entries"]] == ["sub", "out.txt", "page.html"]
    assert listing.json()["root"] == str(found)
    assert [e["name"] for e in inner.json()["entries"]] == ["a.tsv"]
    assert stat.json()["size"] == 6
    assert text.text == "hello\n"
    assert raw.content == b"<p>x</p>"
    assert raw.headers["content-disposition"].startswith("attachment")
    assert [h.status_code for h in hidden] == [422, 422]


@pytest.mark.parametrize("target", ["outside", "other-task", "folder"])
def test_a_link_in_the_work_directory_is_refused(
    bound: SimpleNamespace, run_dir: Path, failed: str, tmp_path: Path, target: str
) -> None:
    other = run_dir / "work" / "aa" / ("b" * 30) if target == "other-task" else tmp_path / "out"
    other.mkdir(parents=True)
    (other / "secret").write_text("SECRET")
    (work(run_dir) / "x").symlink_to(other if target == "folder" else other / "secret")
    path = "x/secret" if target == "folder" else "x"
    with serving(bound.alice, root_of(run_dir)):
        listing = explore(bound.alice, failed)
        answers = [explore(bound.alice, failed, f"{r}/{path}") for r in ("text", "raw")]
    assert {e["name"]: e["type"] for e in listing.json()["entries"]}["x"] == "link_outside"
    assert [a.status_code for a in answers] == [422, 422]
    assert not any("SECRET" in a.text for a in answers)


def test_another_user_gets_404_and_an_offline_runner_503(
    bound: SimpleNamespace, run_dir: Path, failed: str
) -> None:
    (work(run_dir) / "out.txt").write_text("x")
    with serving(bound.alice, root_of(run_dir)) as got:
        others = [explore(bound.bob, failed, p) for p in ("", "text/out.txt", "raw/out.txt")]
    assert [o.status_code for o in others] == [404, 404, 404]
    assert got == []
    bound.app.state.channel._seen.clear()
    offline = [explore(bound.alice, failed, p) for p in ("", "raw/out.txt")]
    assert [(o.status_code, o.json()["type"]) for o in offline] == [
        (503, "/problems/runner-offline")
    ] * 2


def test_a_cleaned_work_directory_is_410(
    bound: SimpleNamespace, run_dir: Path, failed: str, tmp_path: Path
) -> None:
    with serving(bound.alice, tmp_path / "empty"):
        listing = explore(bound.alice, failed)
        found = failure(bound.alice)
    assert (listing.status_code, listing.json()["type"]) == (410, "/problems/log-cleaned")
    assert found["log_tail"] is None

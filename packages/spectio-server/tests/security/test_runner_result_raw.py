"""A central server's result files (G6-RUNNER-RESULT-RAW): raw files, the report search and the
published links of `work/`, read through a runner whose runs root is not the server's."""

# ruff: noqa: F811  (the imported fixtures, taken as arguments)

import os
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from spectio.runner import channel
from spectio_server.files import results as files

from .test_runner_binding import RUNS, bound, central  # noqa: F401
from .test_runner_logs import serving, set_run
from .test_runner_task_reads import HASH, root_of, run_dir, server_launch  # noqa: F401

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + (1).to_bytes(4, "big") * 2 + b"\x08\x02\0\0\0"


@pytest.fixture
def out(bound: SimpleNamespace, run_dir: Path) -> Path:
    """Alice's results folder, in the launch directory of her runner's machine."""
    found = run_dir / "launch" / "results"
    (found / "multiqc").mkdir(parents=True)
    set_run(
        bound,
        bound.alice.run_id,
        results_dir=str(server_launch(bound) / "results"),
        state="succeeded",
    )
    return found


def url(bound: SimpleNamespace, path: str = "") -> str:
    base = f"{RUNS}/{bound.alice.run_id}/results"
    return f"{base}/{path}" if path else base


def raw(bound: SimpleNamespace, path: str, **kwargs: Any) -> Any:
    return bound.alice.browser.get(url(bound, f"raw/{path}"), **kwargs)


def publish(run_dir: Path, out: Path, name: str, text: str) -> None:
    """A task's file, published into `results` as a link (`publishDir` in `'symlink'` mode)."""
    target = run_dir.joinpath("work", *HASH, name)
    target.write_text(text)
    (out / name).symlink_to(target)


def test_the_report_is_listed_and_served_with_its_restrictive_headers(
    bound: SimpleNamespace, run_dir: Path, out: Path
) -> None:
    page = "<h1>QC</h1>"
    (out / "multiqc" / "multiqc_report.html").write_text(page)
    (out / "counts.tsv").write_text("a\t1\n")
    with serving(bound.alice, root_of(run_dir)):
        listing = bound.alice.browser.get(url(bound))
        report = raw(bound, "multiqc/multiqc_report.html")
        download = raw(bound, "multiqc/multiqc_report.html?download=true")
        table = raw(bound, "counts.tsv")
    body = listing.json()
    assert [r["title"] for r in body["reports"]] == ["MultiQC report"]
    assert body["summary"]["files"] == 2
    assert report.status_code == 200, report.text
    assert report.text == page
    csp = report.headers["content-security-policy"]
    assert csp.startswith("sandbox") and "connect-src 'none'" in csp
    assert "allow-same-origin" not in csp
    assert report.headers["x-content-type-options"] == "nosniff"
    assert "content-disposition" not in report.headers
    assert download.headers["content-disposition"].startswith("attachment")
    assert table.headers["content-disposition"].startswith("attachment")
    assert table.content == b"a\t1\n"


def test_a_large_file_comes_in_chunks_and_an_image_inline(
    bound: SimpleNamespace, run_dir: Path, out: Path
) -> None:
    data = os.urandom(files.CHUNK * 2 + 17)
    (out / "big.bin").write_bytes(data)
    (out / "plot.png").write_bytes(PNG)
    (out / "stack.tif").write_bytes(b"II*\x00" + b"x" * 100)
    with serving(bound.alice, root_of(run_dir)):
        big = raw(bound, "big.bin")
        image = raw(bound, "plot.png?as=image", headers={"sec-fetch-dest": "image"})
        tiff = raw(
            bound, "stack.tif?as=tiff", headers={"sec-fetch-dest": "empty", "range": "bytes=2-9"}
        )
    assert big.content == data
    assert image.headers["content-type"] == "image/png", image.text
    assert image.content == PNG
    assert (tiff.status_code, tiff.content) == (206, b"*\x00" + b"x" * 6), tiff.text


def test_a_file_published_from_the_runs_work_directory_is_read(
    bound: SimpleNamespace, run_dir: Path, out: Path
) -> None:
    publish(run_dir, out, "linked.html", "<p>ok</p>")
    with serving(bound.alice, root_of(run_dir)):
        listing = bound.alice.browser.get(url(bound))
        found = bound.alice.browser.get(url(bound, "stat/linked.html"))
        text = bound.alice.browser.get(url(bound, "text/linked.html"))
        served = raw(bound, "linked.html")
    body = listing.json()
    assert {e["name"]: e["type"] for e in body["entries"]}["linked.html"] == "file"
    assert [r["path"] for r in body["reports"]] == ["linked.html"]
    assert found.json()["size"] == 9
    assert text.text == served.text == "<p>ok</p>"
    assert served.headers["content-security-policy"].startswith("sandbox")


@pytest.mark.parametrize(
    "where",
    ["other-run", "home", "dot-dot", "job-file", "launch", "chain", "not-a-task"],
)
def test_a_link_that_leaves_the_runs_published_files_is_refused(
    bound: SimpleNamespace, run_dir: Path, out: Path, tmp_path: Path, where: str
) -> None:
    other = root_of(run_dir) / bound.bob.run_id / "work" / HASH[0] / HASH[1]
    home = tmp_path / "elsewhere"
    task = run_dir.joinpath("work", *HASH)
    for folder in (other, home):
        folder.mkdir(parents=True)
        (folder / "secret").write_text("SECRET")
    (run_dir / "launch" / "secret").write_text("SECRET")
    (run_dir / "work" / "secret").write_text("SECRET")
    (task / ".command.run").write_text("SECRET")
    (task / "hop").symlink_to(home / "secret")
    target = {
        "other-run": other / "secret",
        "home": home / "secret",
        "dot-dot": f"../../work/{HASH[0]}/{HASH[1]}/../../../../../elsewhere/secret",
        "job-file": task / ".command.run",
        "launch": run_dir / "launch" / "secret",
        "chain": task / "hop",
        "not-a-task": run_dir / "work" / "secret",
    }[where]
    (out / "x.html").symlink_to(target)
    with serving(bound.alice, root_of(run_dir)):
        listing = bound.alice.browser.get(url(bound))
        answers = [
            raw(bound, "x.html"),
            bound.alice.browser.get(url(bound, "text/x.html")),
        ]
    body = listing.json()
    assert {e["name"]: e["type"] for e in body["entries"]}["x.html"] == "link_outside"
    assert body["reports"] == []
    assert [a.status_code for a in answers] == [422, 422]
    assert not any("SECRET" in a.text for a in answers)


def test_another_user_gets_404_and_an_offline_runner_503(
    bound: SimpleNamespace, run_dir: Path, out: Path
) -> None:
    (out / "a.html").write_text("x")
    with serving(bound.alice, root_of(run_dir)) as got:
        other = bound.bob.browser.get(url(bound, "raw/a.html"))
    assert other.status_code == 404
    assert got == []
    bound.app.state.channel._seen.clear()
    offline = raw(bound, "a.html")
    assert (offline.status_code, offline.json()["type"]) == (503, "/problems/runner-offline")


def test_a_file_changed_while_it_is_sent_aborts_the_download(
    bound: SimpleNamespace,
    run_dir: Path,
    out: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    path = out / "big.bin"
    path.write_bytes(b"a" * (files.CHUNK * 2))
    answer = channel.answer_request

    def changing(root: Path, request: dict[str, Any]) -> dict[str, Any]:
        reply = answer(root, request)
        if request["op"] == "read" and request["args"]["length"] > 1:
            os.utime(path, ns=(1, 1))  # written again after the first chunk
        return reply

    monkeypatch.setattr(channel, "answer_request", changing)
    with serving(bound.alice, root_of(run_dir)), pytest.raises(Exception, match="already started"):
        raw(bound, "big.bin")
    assert "replaced while it was read" in caplog.text


def test_a_runner_that_gives_no_identity_sends_no_file(
    bound: SimpleNamespace, run_dir: Path, out: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (out / "a.txt").write_text("x")
    answer = channel.answer_request

    def older(root: Path, request: dict[str, Any]) -> dict[str, Any]:
        reply = answer(root, request)
        reply.get("result", {}).pop("ident", None)
        return reply

    monkeypatch.setattr(channel, "answer_request", older)
    with serving(bound.alice, root_of(run_dir)):
        response = raw(bound, "a.txt")
    assert response.status_code == 422, response.text


def test_the_runner_follows_a_link_only_when_asked_for_the_launch_directory(
    bound: SimpleNamespace, run_dir: Path, out: Path
) -> None:
    publish(run_dir, out, "a.txt", "x")
    ask = {"run_id": bound.alice.run_id, "op": "read"}
    args = {"root": "launch", "path": ["results", "a.txt"], "offset": 0, "length": 1}
    plain = channel.answer_request(root_of(run_dir), {**ask, "args": args})
    followed = channel.answer_request(root_of(run_dir), {**ask, "args": {**args, "follow": True}})
    assert plain == {"ok": False, "error": "not-allowed"}
    assert followed["ok"]

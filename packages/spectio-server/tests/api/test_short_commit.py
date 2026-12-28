"""A revision that is an abbreviated commit (G4-SHORT-COMMIT, api §5): a branch or tag of that
name wins, else the one commit it names is fetched, and the run records it in full."""

import hashlib
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from spectio.config import Settings
from spectio_server.api import git_guard
from spectio_server.api import workflows as wf
from spectio_server.api.git_guard import Guard

from .conftest import git
from .test_run_commit import API, commit_of, head, new_commit, run_of


@pytest.fixture(autouse=True)
def file_urls(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(wf, "GIT_SCHEMES", ("https", "ssh", "file"))  # a local repository


def inspect(client: TestClient, repo: Path, revision: str) -> tuple[int, str]:
    response = client.get(
        f"{API}/workflows:inspect", params={"location": repo.as_uri(), "revision": revision}
    )
    return response.status_code, response.text


@pytest.mark.parametrize("filtered", [True, False])  # a server without the filter: a whole clone
def test_short_commit_is_launched_and_recorded_in_full(
    authed_client: TestClient, git_repo: Path, settings: Settings, filtered: bool
) -> None:
    git("config", "uploadpack.allowFilter", str(filtered).lower(), cwd=git_repo)
    wanted = head(git_repo)
    new_commit(git_repo)  # no branch or tag names `wanted` but v1.0, moved away below
    git("tag", "-d", "v1.0", cwd=git_repo)
    run = run_of(authed_client, git_repo.as_uri(), revision=wanted[:8])
    assert run["workflow"]["commit"] == wanted
    assert run["workflow"]["revision"] == wanted[:8]
    kept = [p.name for p in (settings.data_dir / "pipelines").rglob("*") if p.name == wanted[:8]]
    assert kept == [wanted[:8]]
    assert not list((settings.data_dir / "pipelines").rglob(".*.*"))  # no temporary left


def test_a_tag_that_looks_like_hex_wins(authed_client: TestClient, git_repo: Path) -> None:
    first = head(git_repo)
    new_commit(git_repo)
    name = head(git_repo)[:8]
    git("tag", name, first, cwd=git_repo)  # named as the second commit, on the first
    run = run_of(authed_client, git_repo.as_uri(), revision=name)
    assert commit_of(authed_client, run["id"]) == first


def test_unknown_abbreviation(authed_client: TestClient, git_repo: Path) -> None:
    missing = "0000000" if not head(git_repo).startswith("0000000") else "1111111"
    status, text = inspect(authed_client, git_repo, missing)
    assert status == 422, text
    assert '"revision"' in text and "full commit" in text
    assert "fatal" not in text


def colliding_commits(repo: Path) -> str:
    """Two branches on two commits whose IDs share their first 7 characters; returns them."""
    tree = subprocess.run(
        ["git", "-C", str(repo), "rev-parse", "HEAD^{tree}"],  # noqa: S607
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    seen: dict[str, bytes] = {}
    for i in range(10_000_000):
        body = (
            f"tree {tree}\nauthor t <t@example.org> 0 +0000\n"
            f"committer t <t@example.org> 0 +0000\n\n{i}\n"
        ).encode()
        prefix = hashlib.sha1(b"commit %d\0%s" % (len(body), body)).hexdigest()[:7]  # noqa: S324
        if prefix in seen:
            break
        seen[prefix] = body
    for branch, content in (("one", seen[prefix]), ("two", body)):
        oid = subprocess.run(
            ["git", "-C", str(repo), "hash-object", "-t", "commit", "-w", "--stdin"],  # noqa: S607
            input=content,
            check=True,
            capture_output=True,
        ).stdout.decode()
        git("branch", branch, oid.strip(), cwd=repo)
    return prefix


def test_ambiguous_abbreviation(authed_client: TestClient, git_repo: Path) -> None:
    status, text = inspect(authed_client, git_repo, colliding_commits(git_repo))
    assert status == 422, text
    assert '"revision"' in text and "full commit" in text


def test_central_mode_pins_every_call_that_connects(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    full = "abc1234" + "0" * 33
    monkeypatch.setattr(
        "spectio_server.api.git_guard.socket.getaddrinfo",
        lambda host, port, *a, **k: [(2, 1, 6, "", ("140.82.121.4", port))],
    )
    monkeypatch.setattr(git_guard, "GUARD", Guard())
    calls: list[tuple[list[str], dict[str, object]]] = []

    def fake_git(argv: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        calls.append((argv, kwargs))
        if "--branch" in argv:
            return subprocess.CompletedProcess(argv, 128, "", "Remote branch abc1234 not found")
        if "clone" in argv or "init" in argv:
            Path(argv[-1]).mkdir(parents=True, exist_ok=True)
        out = f"{full}\n" if "rev-parse" in argv else ""
        return subprocess.CompletedProcess(argv, 1 if "config" in argv else 0, out, "")

    monkeypatch.setattr(wf, "run_git", fake_git)
    wf.fetch(tmp_path, "https://github.com/a/b", ("github.com", "a", "b"), "abc1234")
    connecting = [c for c in calls if "clone" in c[0] or "fetch" in c[0]]
    assert len(connecting) == 3  # --branch, the clone without files, the commit
    for argv, kwargs in connecting:
        assert "http.curloptResolve=github.com:443:140.82.121.4" in argv
        assert "http.followRedirects=false" in argv
        assert kwargs["isolated"] is True
    assert full in connecting[-1][0]
    local = next(argv for argv, _ in calls if "rev-parse" in argv)
    assert "protocol.allow=never" in local and not any("always" in a for a in local)

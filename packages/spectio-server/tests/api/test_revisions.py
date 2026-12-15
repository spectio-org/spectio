"""`GET /api/v1/workflows:revisions`: the tags and branches of a Git repository."""

import subprocess
import sys
import threading
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from spectio.config import Settings
from spectio_server.api import workflows as wf
from spectio_server.api.problems import Invalid
from spectio_server.store.writer import Writer

from .conftest import client_for, git

REVISIONS = "/api/v1/workflows:revisions"
A, B, C = "a" * 40, "b" * 40, "c" * 40

LISTING = "\n".join(
    [
        "ref: refs/heads/master\tHEAD",
        f"{A}\tHEAD",
        f"{A}\trefs/heads/dev",
        f"{A}\trefs/heads/master",
        f"{B}\trefs/tags/1.9",
        f"{B}\trefs/tags/3.10.0",
        f"{C}\trefs/tags/3.9.0",
        f"{B}\trefs/tags/3.10.0-rc1",
        f"{C}\trefs/tags/nightly",
        f"{A}\trefs/tags/v3.10.0",
        f"{B}\trefs/tags/v3.10.0^{{}}",
        f"{A}\trefs/tags/bad name",
    ]
)


class FakeLsRemote:
    """Stands for `_git`: records each call, answers `listing` or raises."""

    def __init__(self) -> None:
        self.calls: list[tuple[tuple[str, ...], dict[str, Any]]] = []
        self.listing = LISTING
        self.error: Exception | None = None

    def __call__(self, *args: str, **kwargs: Any) -> str:
        self.calls.append((args, kwargs))
        if self.error is not None:
            raise self.error
        return self.listing


@pytest.fixture
def ls_remote(monkeypatch: pytest.MonkeyPatch) -> FakeLsRemote:
    fake = FakeLsRemote()
    monkeypatch.setattr(wf, "_git", fake)
    monkeypatch.setattr(wf, "_ls_slots", threading.BoundedSemaphore(wf.LS_REMOTE_SLOTS))
    wf._revisions_kept.clear()
    return fake


def get(client: TestClient, location: str) -> Any:
    return client.get(REVISIONS, params={"location": location})


def test_revisions_contract(authed_client: TestClient, ls_remote: FakeLsRemote) -> None:
    answer = get(authed_client, "nf-core/rnaseq")
    assert answer.status_code == 200, answer.text
    body = answer.json()
    assert body["location"] == "https://github.com/nf-core/rnaseq"
    assert body["default_branch"] == "master"
    # newest first: the highest version, a release over its pre-release, then names
    assert [t["name"] for t in body["tags"]] == [
        "v3.10.0",
        "3.10.0",
        "3.10.0-rc1",
        "3.9.0",
        "1.9",
        "nightly",
    ]
    # a peeled tag is folded into its tag: the commit it points to
    assert body["tags"][0] == {"name": "v3.10.0", "commit": B}
    assert body["branches"] == [
        {"name": "master", "commit": A},
        {"name": "dev", "commit": A},
    ]


def test_revisions_hardened_call(authed_client: TestClient, ls_remote: FakeLsRemote) -> None:
    get(authed_client, "https://gitlab.example.org/lab/pipeline.git")
    ((args, kwargs),) = ls_remote.calls
    assert args == (
        "-c",
        "credential.helper=",
        "-c",
        "http.followRedirects=false",
        "-c",
        "http.lowSpeedLimit=1000",
        "-c",
        "http.lowSpeedTime=10",
        "ls-remote",
        "--symref",
        "--",
        "https://gitlab.example.org/lab/pipeline.git",
        "HEAD",
        "refs/heads/*",
        "refs/tags/*",
    )
    assert kwargs["timeout"] == wf.LS_REMOTE_TIMEOUT_S
    assert kwargs["max_out"] == wf.LS_REMOTE_MAX_BYTES == 4 * 1024 * 1024
    assert kwargs["isolated"] is True


def test_revisions_cached_per_url(
    authed_client: TestClient, ls_remote: FakeLsRemote, monkeypatch: pytest.MonkeyPatch
) -> None:
    now = [1000.0]
    monkeypatch.setattr(wf, "_now", lambda: now[0])
    get(authed_client, "nf-core/rnaseq")
    get(authed_client, "nf-core/rnaseq")
    assert len(ls_remote.calls) == 1
    get(authed_client, "nf-core/sarek")
    assert len(ls_remote.calls) == 2
    now[0] += wf.REVISIONS_TTL_S + 1
    get(authed_client, "nf-core/rnaseq")
    assert len(ls_remote.calls) == 3


def test_revisions_cache_is_bounded(
    authed_client: TestClient, ls_remote: FakeLsRemote, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(wf, "REVISIONS_KEPT", 2)
    for name in ("a/one", "a/two", "a/three"):
        get(authed_client, name)
    assert len(wf._revisions_kept) == 2
    assert "https://github.com/a/one" not in wf._revisions_kept


def test_revisions_local_path_refused(authed_client: TestClient, ls_remote: FakeLsRemote) -> None:
    answer = get(authed_client, "/srv/pipelines/rnaseq")
    assert answer.status_code == 422
    body = answer.json()
    assert body["type"] == "/problems/validation-failed"
    assert body["errors"][0]["field"] == "location"
    assert "no Git tags or branches" in body["errors"][0]["message"]
    assert ls_remote.calls == []


@pytest.mark.parametrize(
    "location",
    [
        "https://user:secret@github.com/nf-core/rnaseq",
        "git://github.com/nf-core/rnaseq",
        "ext::sh -c touch% /tmp/pwned",
        "https://github.com/nf-core/../../etc",
        "nf-core/rn\x00aseq",
        "ssh://-oX@h/r",
        "ssh://git@-h/r",
        "https://-h/x",
        "ext::sh -c id",
        "file:///etc",
    ],
)
def test_revisions_refuses_bad_locations(
    authed_client: TestClient, ls_remote: FakeLsRemote, location: str
) -> None:
    answer = get(authed_client, location)
    assert answer.status_code == 422
    assert answer.json()["errors"][0]["field"] == "location"
    assert "secret" not in answer.text
    assert ls_remote.calls == []


def test_revisions_git_failure_is_a_problem(
    authed_client: TestClient, ls_remote: FakeLsRemote
) -> None:
    ls_remote.error = Invalid("location", "not listed: repository not found")
    answer = get(authed_client, "nf-core/nope")
    assert answer.status_code == 422
    assert answer.json()["errors"][0]["message"] == "not listed: repository not found"


def test_revisions_needs_a_session(
    settings: Settings, writer: Writer, ls_remote: FakeLsRemote
) -> None:
    client = client_for(settings, writer, signed_in=False)
    answer = get(client, "nf-core/rnaseq")
    assert answer.status_code in (401, 403)
    assert ls_remote.calls == []


def test_revisions_real_git_listing(
    authed_client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The real `git ls-remote` on a local repository, with the argument list of the route."""
    repo = tmp_path / "repo"
    repo.mkdir()
    git("init", "-q", "-b", "main", cwd=repo)
    git("commit", "-q", "--allow-empty", "-m", "x", cwd=repo)
    git("tag", "v1.0", cwd=repo)
    git("tag", "-a", "-m", "t", "v2.0", cwd=repo)
    git("branch", "dev", cwd=repo)
    git("update-ref", "refs/pull/1/head", "HEAD", cwd=repo)
    monkeypatch.setattr(wf, "GIT_SCHEMES", (*wf.GIT_SCHEMES, "file"))
    wf._revisions_kept.clear()
    body = get(authed_client, f"file://{repo}").json()
    assert body["default_branch"] == "main"
    assert [t["name"] for t in body["tags"]] == ["v2.0", "v1.0"]
    assert [b["name"] for b in body["branches"]] == ["main", "dev"]
    assert all(len(r["commit"]) == 40 for r in body["tags"] + body["branches"])


def test_revisions_drops_bad_commits_and_default(
    authed_client: TestClient, ls_remote: FakeLsRemote
) -> None:
    ls_remote.listing = "\n".join(
        [
            "ref: refs/heads/-x\tHEAD",
            f"{A}\trefs/heads/main",
            "zz\trefs/heads/short",
            f"{'A' * 40}\trefs/heads/upper",
            f"{A[:39]}\trefs/tags/v1",
            f"{B}\trefs/tags/v2",
            f"{'b' * 64}\trefs/tags/v3",
            f"{'b' * 41}\trefs/tags/v4",
        ]
    )
    body = get(authed_client, "nf-core/rnaseq").json()
    assert body["default_branch"] is None
    assert [b["name"] for b in body["branches"]] == ["main"]
    assert [t["name"] for t in body["tags"]] == ["v3", "v2"]


def _completed(code: int, out: str = "", err: str = "") -> subprocess.CompletedProcess[str]:
    return subprocess.CompletedProcess([], code, out, err)


def test_revisions_output_is_capped() -> None:
    """The real capped reader: 5 MiB of output is refused, 4 MiB is not."""
    over = "import sys; sys.stdout.write('x' * 5_000_000)"
    with pytest.raises(wf.OutputTooLarge):
        wf.run_git([sys.executable, "-c", over], timeout=30, max_out=wf.LS_REMOTE_MAX_BYTES)
    fits = "import sys; sys.stdout.write('x' * 1000)"
    done = wf.run_git([sys.executable, "-c", fits], timeout=30, max_out=wf.LS_REMOTE_MAX_BYTES)
    assert done.returncode == 0 and len(done.stdout) == 1000


def test_revisions_capped_reader_times_out() -> None:
    done = wf.run_git(
        [sys.executable, "-c", "import time; time.sleep(30)"], timeout=0.5, max_out=1000
    )
    assert done.returncode == 124


def test_revisions_too_many_refs_is_422(
    authed_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def overflow(argv: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
        raise wf.OutputTooLarge

    monkeypatch.setattr(wf, "run_git", overflow)
    wf._revisions_kept.clear()
    answer = get(authed_client, "nf-core/huge")
    assert answer.status_code == 422
    assert answer.json()["errors"][0]["message"] == "the repository lists too many refs"


@pytest.mark.parametrize(
    ("code", "stderr", "said"),
    [
        (128, "fatal: unable to access 'https://h/x/': Could not resolve host: h", "unreachable"),
        (
            128,
            "remote: Repository not found.\nfatal: repository 'https://h/x/' not found",
            "not found",
        ),
        (
            128,
            "fatal: could not read Username for 'https://h': terminal prompts disabled",
            "refused",
        ),
        (124, "timed out after 30 s", "timed out"),
    ],
)
def test_revisions_error_is_a_class_only(
    authed_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    code: int,
    stderr: str,
    said: str,
) -> None:
    monkeypatch.setattr(wf, "run_git", lambda argv, **kw: _completed(code, "", stderr))
    wf._revisions_kept.clear()
    answer = get(authed_client, "nf-core/nope")
    assert answer.status_code == 422
    assert answer.json()["errors"][0]["message"] == f"not listed: {said}"
    assert "h/x" not in answer.text


def test_revisions_failure_is_kept_briefly(
    authed_client: TestClient, ls_remote: FakeLsRemote, monkeypatch: pytest.MonkeyPatch
) -> None:
    now = [1000.0]
    monkeypatch.setattr(wf, "_now", lambda: now[0])
    ls_remote.error = Invalid("location", "not listed: unreachable")
    assert get(authed_client, "nf-core/nope").status_code == 422
    assert get(authed_client, "nf-core/nope").status_code == 422
    assert len(ls_remote.calls) == 1
    now[0] += wf.VERSIONS_FAILED_TTL_S + 1
    assert get(authed_client, "nf-core/nope").status_code == 422
    assert len(ls_remote.calls) == 2


def test_revisions_lookups_are_limited(authed_client: TestClient, ls_remote: FakeLsRemote) -> None:
    for _ in range(wf.LS_REMOTE_SLOTS):
        assert wf._ls_slots.acquire(blocking=False)
    try:
        answer = get(authed_client, "nf-core/rnaseq")
        assert answer.status_code == 429
        assert answer.json()["detail"] == "too many revision lookups, retry shortly"
        assert ls_remote.calls == []
        assert wf._url_locks == {}
    finally:
        for _ in range(wf.LS_REMOTE_SLOTS):
            wf._ls_slots.release()
    assert get(authed_client, "nf-core/rnaseq").status_code == 200


def test_git_env_isolates_ls_remote(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SSH_AUTH_SOCK", "/run/agent.sock")
    monkeypatch.delenv("GIT_SSH_COMMAND", raising=False)
    env = wf._git_env(isolated=True)
    assert "SSH_AUTH_SOCK" not in env
    assert env["GIT_CONFIG_GLOBAL"] == "/dev/null"
    assert env["GIT_CONFIG_NOSYSTEM"] == "1"
    assert env["GIT_SSH_COMMAND"] == "ssh -o BatchMode=yes -o ConnectTimeout=10"
    assert wf._git_env(isolated=False)["SSH_AUTH_SOCK"] == "/run/agent.sock"

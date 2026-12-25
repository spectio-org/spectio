"""The Git fetch guard of central mode (T5, `api.git_guard`): no fetch reaches an internal
address, the address checked is the one git connects to, redirects are refused, and the admin
allow-list lets an internal Git server through."""

import ipaddress
import os
import shutil
import socket
import subprocess
from pathlib import Path
from typing import Any

import pytest

from spectio import gitfetch
from spectio_server.api import git_guard, workflows
from spectio_server.api.git_guard import Blocked, Guard


def answer(monkeypatch: pytest.MonkeyPatch, *ips: str) -> list[str]:
    """Make every lookup answer `ips`; the hosts asked, in order."""
    asked: list[str] = []

    def fake(host: str, port: int, *args: object, **kwargs: object) -> list[tuple[Any, ...]]:
        asked.append(host)
        family = socket.AF_INET6 if ":" in ips[0] else socket.AF_INET
        return [(family, socket.SOCK_STREAM, 6, "", (ip, port)) for ip in ips]

    monkeypatch.setattr("spectio_server.api.git_guard.socket.getaddrinfo", fake)
    return asked


@pytest.mark.parametrize(
    "ip",
    [
        "10.1.2.3",  # RFC 1918
        "172.16.0.9",
        "192.168.1.1",
        "127.0.0.1",  # loopback
        "169.254.169.254",  # link-local: the cloud metadata address
        "100.64.0.1",  # CGNAT
        "0.0.0.0",  # noqa: S104 - unspecified, the address tested
        "224.0.0.1",  # multicast
        "::1",
        "fc00::1",  # unique local
        "fe80::1",  # link-local
        "::ffff:10.0.0.1",  # IPv4-mapped private
    ],
)
def test_an_internal_address_is_refused(monkeypatch: pytest.MonkeyPatch, ip: str) -> None:
    answer(monkeypatch, ip)
    with pytest.raises(Blocked) as info:
        Guard().pins("https://git.example.org/a/b.git")
    assert ip not in str(info.value)  # the refusal never names the address


def test_one_internal_answer_among_public_ones_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    answer(monkeypatch, "140.82.121.4", "10.0.0.1")
    with pytest.raises(Blocked):
        Guard().pins("https://github.com/a/b")


def test_a_public_host_is_pinned_and_redirects_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    answer(monkeypatch, "140.82.121.4", "140.82.121.3")
    assert Guard().pins("https://github.com:8443/a/b") == [
        "-c",
        "http.followRedirects=false",
        "-c",
        "http.curloptResolve=github.com:8443:140.82.121.4,140.82.121.3",
    ]


def test_an_ipv6_answer_is_pinned_in_brackets(monkeypatch: pytest.MonkeyPatch) -> None:
    answer(monkeypatch, "2606:4700::1")
    assert (
        Guard().pins("https://h.example/a")[-1]
        == "http.curloptResolve=h.example:443:[2606:4700::1]"
    )


def test_a_host_that_does_not_resolve_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail(*args: object, **kwargs: object) -> None:
        raise socket.gaierror("no such host")

    monkeypatch.setattr("spectio_server.api.git_guard.socket.getaddrinfo", fail)
    with pytest.raises(Blocked, match="does not resolve"):
        Guard().pins("https://nowhere.example/a")


def test_ssh_reaches_only_an_allow_listed_host(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = answer(monkeypatch, "140.82.121.4")
    with pytest.raises(Blocked, match="ssh://"):
        Guard().pins("ssh://git@github.com/a/b")
    allowed = Guard.from_env({"SPECTIO_GIT_ALLOW": "gitlab.internal"})
    assert allowed.pins("ssh://git@gitlab.internal/a/b") == ["-c", "http.followRedirects=false"]
    assert asked == []


def test_the_allow_list_takes_hosts_and_cidrs(monkeypatch: pytest.MonkeyPatch) -> None:
    guard = Guard.from_env({"SPECTIO_GIT_ALLOW": " Git.Example.ORG , 10.20.0.0/16,,fd00::/8"})
    assert guard.hosts == frozenset({"git.example.org"})
    assert guard.nets == (ipaddress.ip_network("10.20.0.0/16"), ipaddress.ip_network("fd00::/8"))
    answer(monkeypatch, "10.20.4.5")
    assert (
        guard.pins("https://gitlab.site/a")[-1] == "http.curloptResolve=gitlab.site:443:10.20.4.5"
    )
    answer(monkeypatch, "10.21.4.5")
    with pytest.raises(Blocked):
        guard.pins("https://gitlab.site/a")


def test_fetch_resolves_once_and_hands_git_the_pinned_address(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """A DNS answer that changes after the check is never used: the lookup happens once, and
    every git call that connects carries the address checked."""
    asked = answer(monkeypatch, "140.82.121.4")
    monkeypatch.setattr(git_guard, "GUARD", Guard())
    calls: list[list[str]] = []

    def fake_git(argv: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        calls.append(argv)
        if "clone" in argv:
            Path(argv[-1]).mkdir(parents=True)
        return subprocess.CompletedProcess(argv, 1 if "config" in argv else 0, "", "")

    monkeypatch.setattr(workflows, "run_git", fake_git)
    workflows.fetch(tmp_path, "https://github.com/a/b", ("github.com", "a", "b"), "main")
    assert asked == ["github.com"]
    clone = next(c for c in calls if "clone" in c)
    assert "http.curloptResolve=github.com:443:140.82.121.4" in clone
    assert "http.followRedirects=false" in clone


def test_fetch_of_an_internal_host_runs_no_git(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    answer(monkeypatch, "169.254.169.254")
    monkeypatch.setattr(git_guard, "GUARD", Guard())
    monkeypatch.setattr(workflows, "run_git", lambda *a, **k: pytest.fail("git ran"))
    with pytest.raises(workflows.NotFetched, match="internal address"):
        workflows.fetch(tmp_path, "https://evil.example/a", ("evil.example", "a"), "main")


def test_single_mode_has_no_guard(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(git_guard, "GUARD", None)
    assert workflows._pins("https://10.0.0.1/a") == []


def superproject(tmp_path: Path, gitmodules: str, *paths: str) -> Path:
    """A repository whose origin is github.com/org/pipe, with `.gitmodules` and a gitlink for
    each of `paths` (what `git submodule init` registers)."""
    repo = tmp_path / "pipe"
    repo.mkdir()

    def git(*args: str) -> None:
        subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True)  # noqa: S607

    git("init", "-q")
    git("remote", "add", "origin", "https://github.com/org/pipe")
    (repo / ".gitmodules").write_text(gitmodules)
    git("add", ".gitmodules")
    for path in paths:
        git("update-index", "--add", "--cacheinfo", f"160000,{'1' * 40},{path}")
    return repo


def resolve_as(monkeypatch: pytest.MonkeyPatch, names: dict[str, str]) -> None:
    """Names answer from `names`; an IP literal answers itself, as getaddrinfo does."""

    def fake(host: str, port: int, *args: object, **kwargs: object) -> list[tuple[Any, ...]]:
        ip = names.get(host, host)
        ipaddress.ip_address(ip)  # anything else is a test mistake
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port))]

    monkeypatch.setattr("spectio_server.api.git_guard.socket.getaddrinfo", fake)


needs_git = pytest.mark.skipif(shutil.which("git") is None, reason="git is not installed")


@needs_git
def test_submodule_urls_are_the_ones_git_resolves(tmp_path: Path) -> None:
    repo = superproject(
        tmp_path,
        '[submodule "data"]\n\tpath = data\n\turl = ../data.git\n'
        '[submodule "inner"]\n\tpath = inner\n\turl = git@gitlab.internal:grp/inner.git\n'
        '[submodule "gh"]\n\tpath = gh\n\turl = git@github.com:o/gh.git\n',
        "data",
        "inner",
        "gh",
    )
    assert sorted(gitfetch._submodule_urls(workflows.run_git, repo)) == [
        ("data", "https://github.com/org/data.git"),
        ("gh", "https://github.com/o/gh.git"),
        ("inner", "ssh://gitlab.internal/grp/inner.git"),
    ]


@needs_git
def test_a_relative_url_that_climbs_out_of_the_host_is_refused(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """git, unlike urljoin, lets `../` climb past the host: the URL checked is git's."""
    repo = superproject(
        tmp_path,
        '[submodule "s"]\n\tpath = s\n\turl = ../../../169.254.169.254/latest\n',
        "s",
    )
    resolve_as(monkeypatch, {"github.com": "140.82.121.4"})
    monkeypatch.setattr(git_guard, "GUARD", Guard())
    with pytest.raises(workflows.NotFetched, match="internal address"):
        workflows._submodules(repo)


@needs_git
def test_a_newline_in_a_value_cannot_forge_a_url(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    repo = superproject(
        tmp_path,
        '[submodule "s"]\n\tpath = s\n\turl = https://169.254.169.254/latest\n'
        '[submodule "t"]\n\tpath = "t\\nsubmodule.s.url https://github.com/ok/ok"\n'
        "\turl = https://github.com/ok/t\n",
        "s",
    )
    resolve_as(monkeypatch, {"github.com": "140.82.121.4"})
    monkeypatch.setattr(git_guard, "GUARD", Guard())
    with pytest.raises(workflows.NotFetched, match="internal address"):
        workflows._submodules(repo)


def test_nat64_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    answer(monkeypatch, "64:ff9b::a9fe:a9fe")  # 169.254.169.254 through NAT64
    with pytest.raises(Blocked):
        Guard().pins("https://h.example/a")


def test_the_guard_drops_proxies_from_git(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("https_proxy", "http://proxy.site:3128")
    monkeypatch.setattr(git_guard, "GUARD", Guard())
    assert "https_proxy" not in workflows._git_env(isolated=True)
    monkeypatch.setattr(git_guard, "GUARD", None)
    assert workflows._git_env(isolated=False)["https_proxy"] == "http://proxy.site:3128"


def test_git_connects_to_the_pinned_address(tmp_path: Path) -> None:
    """git itself honours the pin: a name that cannot resolve is reached at the pinned
    (closed, loopback) port, so the error is a refused connection, not a failed lookup."""
    if shutil.which("git") is None:
        pytest.skip("git is not installed")
    with socket.socket() as probe:  # a loopback port with nothing listening
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    out = subprocess.run(
        [  # noqa: S607 - the git on PATH, as the server runs it
            "git",
            "-c",
            f"http.curloptResolve=pinned.invalid:{port}:127.0.0.1",
            "ls-remote",
            f"https://pinned.invalid:{port}/a/b",
        ],
        capture_output=True,
        text=True,
        timeout=30,
        env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
    )
    assert out.returncode != 0
    assert "Could not resolve host" not in out.stderr
    assert "127.0.0.1" in out.stderr or "connect" in out.stderr.lower()

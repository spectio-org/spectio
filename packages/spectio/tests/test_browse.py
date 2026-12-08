"""Browse for a path parameter (next-wave T4, 2026-12-07): the runner lists one folder, within
its roots, as its user reads it, and never opens a file (`spectio.runner.browse`)."""

import os
from pathlib import Path

import pytest

from spectio.runner import browse
from spectio.runner.channel import answer_request


@pytest.fixture
def tree(tmp_path: Path) -> tuple[Path, list[str]]:
    home = tmp_path / "home"
    (home / "data" / "fastq").mkdir(parents=True)
    (home / "data" / "sheet.csv").write_text("sample,fastq_1\n")
    (home / "data" / ".hidden").write_text("x")
    (tmp_path / "secret").mkdir()
    (tmp_path / "secret" / "key.txt").write_text("k")
    runs = tmp_path / "runs"
    runs.mkdir()
    return home, browse.roots(runs, None, home=home)


def test_a_folder_lists_folders_first_without_hidden_names(tree: tuple[Path, list[str]]) -> None:
    home, allowed = tree
    found = browse.browse(str(home / "data"), allowed)
    assert found["type"] == "dir" and found["path"] == os.path.realpath(home / "data")
    assert [(e["name"], e["type"]) for e in found["entries"]] == [
        ("fastq", "dir"),
        ("sheet.csv", "file"),
    ]
    assert found["entries"][1]["size"] == len("sample,fastq_1\n")
    assert found["parent"] == os.path.realpath(home) and found["truncated"] is False
    assert browse.browse(str(home), allowed)["parent"] is None  # a root has no parent


def test_a_file_is_stated_not_read(tree: tuple[Path, list[str]]) -> None:
    home, allowed = tree
    found = browse.browse(str(home / "data" / "sheet.csv"), allowed)
    assert (found["type"], found["size"], found["entries"]) == ("file", 15, [])
    assert "sample" not in repr(found)  # no content in the answer


@pytest.mark.parametrize(
    "rel",
    ["../secret", "data/../../secret/key.txt", "data/../../../../etc"],
)
def test_dotdot_out_of_the_roots_is_refused(tree: tuple[Path, list[str]], rel: str) -> None:
    home, allowed = tree
    with pytest.raises(browse.Refused) as exc:
        browse.browse(f"{home}/{rel}", allowed)
    assert exc.value.code == "outside"


def test_a_symlink_out_of_the_roots_is_refused_and_not_listed(
    tree: tuple[Path, list[str]],
) -> None:
    home, allowed = tree
    secret = home.parent / "secret"
    (home / "data" / "out").symlink_to(secret)
    (home / "data" / "back").symlink_to(home / "data" / "fastq")  # inside: shown as a folder
    with pytest.raises(browse.Refused) as exc:
        browse.browse(str(home / "data" / "out"), allowed)
    assert exc.value.code == "outside"
    with pytest.raises(browse.Refused):
        browse.browse(str(home / "data" / "out" / "key.txt"), allowed)
    names = [(e["name"], e["type"]) for e in browse.browse(str(home / "data"), allowed)["entries"]]
    assert ("out", "dir") not in names and ("back", "dir") in names


def test_a_folder_swapped_for_a_link_after_the_check_is_not_followed(
    tree: tuple[Path, list[str]],
) -> None:
    """The walk from the root is O_NOFOLLOW: a component that is a link is refused."""
    home, _ = tree
    (home / "swapped").symlink_to(home.parent / "secret")
    with pytest.raises(browse.Refused) as exc:
        browse._walk(os.path.realpath(home), ["swapped"])
    assert exc.value.code == "outside"


@pytest.mark.skipif(os.geteuid() == 0, reason="root reads everything")
def test_an_unreadable_folder_is_refused_and_left_out(tree: tuple[Path, list[str]]) -> None:
    home, allowed = tree
    locked = home / "data" / "locked"
    locked.mkdir()
    (home / "data" / "closed.csv").write_text("x")
    os.chmod(locked, 0)
    os.chmod(home / "data" / "closed.csv", 0)
    try:
        with pytest.raises(browse.Refused) as exc:
            browse.browse(str(locked), allowed)
        assert exc.value.code == "unreadable"
        with pytest.raises(browse.Refused) as exc:
            browse.browse(str(home / "data" / "closed.csv"), allowed)
        assert exc.value.code == "unreadable"
        names = [e["name"] for e in browse.browse(str(home / "data"), allowed)["entries"]]
        assert "locked" not in names and "closed.csv" not in names
    finally:
        os.chmod(locked, 0o700)


def test_the_listing_stops_at_its_cap_and_says_so(tree: tuple[Path, list[str]]) -> None:
    home, allowed = tree
    many = home / "many"
    many.mkdir()
    for i in range(12):
        (many / f"f{i:02}").write_text("")
    found = browse.browse(str(many), allowed, cap=10)
    assert len(found["entries"]) == 10 and found["truncated"] is True
    assert browse.browse(str(many), allowed)["truncated"] is False


@pytest.mark.parametrize("path", ["relative/path", "", "/a\x00b"])
def test_not_an_absolute_path(tree: tuple[Path, list[str]], path: str) -> None:
    _, allowed = tree
    with pytest.raises(browse.Refused) as exc:
        browse.browse(path, allowed)
    assert exc.value.code == "not-allowed"


def test_roots_are_home_runs_root_and_allowed_paths(tmp_path: Path) -> None:
    home, runs, lab = tmp_path / "h", tmp_path / "r", tmp_path / "lab"
    for p in (home, runs, lab):
        p.mkdir()
    found = browse.roots(runs, [str(lab), "https://github.com/", str(tmp_path / "gone")], home)
    assert found[:3] == [os.path.realpath(p) for p in (home, runs, lab)]
    assert all("://" not in r for r in found) and os.path.realpath(tmp_path / "gone") not in found


def test_the_channel_answers_a_browse_within_the_runners_roots(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Central mode: op `browse` of the server's request, answered or refused, never raised."""
    home = tmp_path / "home"
    (home / "in").mkdir(parents=True)
    monkeypatch.setenv("HOME", str(home))
    runs = tmp_path / "runs"
    runs.mkdir()
    ok = answer_request(runs, {"id": "r", "run_id": "", "op": "browse", "args": {"path": ""}})
    assert ok["ok"] and ok["result"]["path"] == os.path.realpath(home)
    assert ok["result"]["roots"][:2] == [os.path.realpath(home), os.path.realpath(runs)]
    out = {"id": "r", "run_id": "", "op": "browse", "args": {"path": str(tmp_path)}}
    assert answer_request(runs, out) == {"ok": False, "error": "outside"}

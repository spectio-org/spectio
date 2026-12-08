"""`GET /paths` (next-wave T4, 2026-12-07): Browse for a path parameter in local mode, through the
server's own runner, within its roots; the rules themselves are tested in
`packages/spectio/tests/test_browse.py`."""

import os
from pathlib import Path

from fastapi.testclient import TestClient

from spectio.config import Settings

API = "/api/v1/paths"


def test_no_path_lists_home_with_the_roots(authed_client: TestClient, settings: Settings) -> None:
    home = Path(os.environ["HOME"])
    (home / "reads").mkdir()
    (home / "sheet.csv").write_text("sample\n")
    found = authed_client.get(API)
    assert found.status_code == 200, found.text
    body = found.json()
    assert body["path"] == os.path.realpath(home) and body["type"] == "dir"
    assert body["roots"][:2] == [os.path.realpath(home), os.path.realpath(settings.runs_root)]
    names = [(e["name"], e["type"]) for e in body["entries"]]
    assert (
        names[:2] == [("reads", "dir"), ("spectio-runs", "dir")] and ("sheet.csv", "file") in names
    )
    assert all(not n.startswith(".") for n, _ in names)  # .spectio, the data dir, is hidden


def test_a_pasted_file_is_checked_by_the_same_route(authed_client: TestClient) -> None:
    home = Path(os.environ["HOME"])
    (home / "sheet.csv").write_text("sample\n")
    body = authed_client.get(API, params={"path": f"{home}/./sheet.csv"}).json()
    assert (body["type"], body["size"], body["entries"]) == ("file", 7, [])
    assert body["path"] == os.path.realpath(home / "sheet.csv")
    missing = authed_client.get(API, params={"path": f"{home}/nope.csv"})
    assert missing.status_code == 404


def test_outside_the_roots_is_refused_after_links_and_dotdot(
    authed_client: TestClient, tmp_path: Path
) -> None:
    home = Path(os.environ["HOME"])
    (tmp_path / "other").mkdir()
    (home / "escape").symlink_to(tmp_path / "other")
    for path in (f"{home}/../other", f"{home}/escape", "/etc"):
        found = authed_client.get(API, params={"path": path})
        assert found.status_code == 403, path
        assert found.json()["type"] == "/problems/path-outside"
    relative = authed_client.get(API, params={"path": "home/me"})
    assert relative.status_code == 422 and relative.json()["type"] == "/problems/path-not-allowed"


def test_an_unreadable_folder_is_a_403(authed_client: TestClient) -> None:
    if os.geteuid() == 0:
        return  # root reads everything
    locked = Path(os.environ["HOME"]) / "locked"
    locked.mkdir()
    os.chmod(locked, 0)
    try:
        found = authed_client.get(API, params={"path": str(locked)})
        assert found.status_code == 403 and found.json()["type"] == "/problems/path-unreadable"
    finally:
        os.chmod(locked, 0o700)

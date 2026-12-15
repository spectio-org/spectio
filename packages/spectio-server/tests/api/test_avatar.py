"""A person's profile picture: the provider's (stored at login, fetched by the server) and an
upload (`PUT /me/avatar`), served from this origin only, never as SVG (`api.me_avatar`)."""

import socket
import struct
import threading
import time
import zlib
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from spectio_server import avatars
from spectio_server.api import me_avatar
from spectio_server.auth.central import CentralConfigError, _picture_hosts
from spectio_server.auth.oidc import Provider
from spectio_server.auth.provision import provision
from spectio_server.store.schema import avatars as avatars_table
from spectio_server.store.schema import users

from .conftest import client_for

ME = "/api/v1/me"
MINE = "/api/v1/me/avatar"
ISSUER = "https://idp.example"
HOSTS = ("*.googleusercontent.com",)


def png(width: int = 8, height: int = 8) -> bytes:
    def chunk(kind: bytes, body: bytes) -> bytes:
        return (
            struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
        )

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", b"") + chunk(b"IEND", b"")


def jpeg(width: int = 8, height: int = 8) -> bytes:
    frame = struct.pack(">BHHB", 8, height, width, 1) + b"\x01\x11\x00"
    return (
        b"\xff\xd8\xff\xe0\x00\x04\x00\x00"
        + b"\xff\xc0"
        + struct.pack(">H", 2 + len(frame))
        + frame
        + b"\xff\xd9"
    )


def webp(width: int = 8, height: int = 8) -> bytes:
    bits = (width - 1) | ((height - 1) << 14)
    payload = b"\x2f" + struct.pack("<I", bits) + b"\x00" * 8
    body = b"WEBP" + b"VP8L" + struct.pack("<I", len(payload)) + payload + b"\x00"  # padded even
    return b"RIFF" + struct.pack("<I", len(body)) + body


SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'


def put(client: TestClient, data: bytes, kind: str = "image/png", **headers: str) -> Any:
    return client.put(MINE, content=data, headers={"Content-Type": kind, **headers})


def me(client: TestClient) -> dict[str, Any]:
    return client.get(ME).json()["principal"]  # type: ignore[no-any-return]


def test_sniff_accepts_the_three_formats_and_nothing_else() -> None:
    assert avatars.sniff(png()) == "image/png"
    assert avatars.sniff(jpeg()) == "image/jpeg"
    assert avatars.sniff(webp()) == "image/webp"
    for bad in (SVG, b"<html>", b"GIF89a" + b"\x00" * 30, b"", png()[:20], png(5000, 8), png(0, 8)):
        assert avatars.sniff(bad) is None
    assert avatars.sniff(b"\xff\xd8\xff" + b"\x00" * 40) is None  # no frame header


def test_a_picture_url_is_plain_https_or_nothing() -> None:
    assert avatars.safe_picture_url("https://lh3.googleusercontent.com/a/x=s96-c", HOSTS)
    for bad in (
        None,
        42,
        "",
        "http://lh3.googleusercontent.com/a",
        "javascript:alert(1)",
        "data:image/png;base64,AAAA",
        "https://user:pw@lh3.googleusercontent.com/a.png",
        "https://lh3.googleusercontent.com/a b.png",
        "https:///a.png",
        "https://lh3.googleusercontent.com/" + "a" * avatars.MAX_URL,
    ):
        assert avatars.safe_picture_url(bad, HOSTS) is None


def test_the_server_fetches_nothing_from_a_private_or_insecure_address() -> None:
    assert avatars.fetch_picture("http://example.org/a.png", ["example.org"]) is None
    assert avatars.fetch_picture("https://localhost/a.png", ["localhost"]) is None
    assert avatars.fetch_picture("https://127.0.0.1/a.png", ["127.0.0.1"]) is None
    assert avatars.fetch_picture("https://169.254.169.254/latest", ["169.254.169.254"]) is None


def test_no_picture_at_first(authed_client: TestClient) -> None:
    mine = me(authed_client)
    assert mine["avatar_url"] is None and mine["avatar_source"] is None
    assert mine["avatar_has_provider"] is False
    assert authed_client.get(f"/api/v1/users/{mine['id']}/avatar").status_code == 404


def test_upload_serve_and_remove(authed_client: TestClient) -> None:
    answer = put(authed_client, png())
    assert answer.status_code == 200, answer.text
    mine = me(authed_client)
    assert mine["avatar_source"] == "upload" and answer.json()["avatar_url"] == mine["avatar_url"]
    assert mine["avatar_url"].startswith(f"/api/v1/users/{mine['id']}/avatar?v=")
    got = authed_client.get(mine["avatar_url"])
    assert got.status_code == 200 and got.content == png()
    assert got.headers["content-type"] == "image/png"
    assert got.headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in got.headers["content-security-policy"]
    assert got.headers["cache-control"] == "private, no-cache"
    again = authed_client.get(mine["avatar_url"], headers={"If-None-Match": got.headers["etag"]})
    assert again.status_code == 304
    # a second upload replaces the first
    assert put(authed_client, jpeg(), "image/jpeg").status_code == 200
    assert authed_client.get(mine["avatar_url"]).headers["content-type"] == "image/jpeg"
    assert put(authed_client, webp(), "image/webp").status_code == 200
    assert authed_client.delete(MINE).status_code == 204
    assert me(authed_client)["avatar_url"] is None
    assert authed_client.delete(MINE).status_code == 204  # nothing to remove is not an error


@pytest.mark.parametrize(
    ("data", "kind"),
    [
        (SVG, "image/svg+xml"),
        (SVG, "image/png"),  # SVG that says it is a PNG
        (b"GIF89a" + b"\x00" * 30, "image/gif"),
        (png(), "image/jpeg"),  # a PNG that says it is a JPEG
        (png(), "text/html"),
        (png()[:30], "image/png"),  # truncated
        (png(9000, 9000), "image/png"),  # a header that claims too much
    ],
)
def test_other_types_and_other_bytes_are_refused(
    authed_client: TestClient, data: bytes, kind: str
) -> None:
    assert put(authed_client, data, kind).status_code == 415
    assert me(authed_client)["avatar_url"] is None


def test_an_empty_or_a_big_upload_is_refused(authed_client: TestClient) -> None:
    assert put(authed_client, b"").status_code in (415, 422)
    big = png() + b"\x00" * avatars.MAX_BYTES
    answer = put(authed_client, big)
    assert answer.status_code == 413
    assert me(authed_client)["avatar_url"] is None


def test_an_upload_needs_the_origin_and_a_session(authed_client: TestClient, settings: Any) -> None:
    assert put(authed_client, png(), Origin="").status_code == 403
    authed_client.cookies.clear()
    assert put(authed_client, png()).status_code == 401
    assert authed_client.get(MINE).status_code in (401, 404, 405)


def test_nobody_writes_another_persons_picture(central: SimpleNamespace) -> None:
    alice, bob = central.clients["alice"], central.clients["bob"]
    assert put(alice, png()).status_code == 200
    mine = me(alice)
    theirs = f"/api/v1/users/{central.ids['alice']}/avatar"
    # there is no route to write it, and bob's own writes touch bob's row only
    assert bob.put(theirs, json={}).status_code == 405
    assert (
        bob.put(theirs, content=jpeg(), headers={"Content-Type": "image/jpeg"}).status_code == 415
    )
    assert bob.delete(theirs).status_code == 405
    assert put(bob, jpeg(), "image/jpeg").status_code == 200
    assert bob.delete(MINE).status_code == 204
    assert me(alice)["avatar_url"] == mine["avatar_url"]
    assert alice.get(theirs).content == png()
    assert bob.get(theirs).content == png()  # any signed-in user can see a picture
    assert bob.get("/api/v1/users/usr_nobody/avatar").status_code == 404


def sign_in(central: SimpleNamespace, who: str, **claims: Any) -> None:
    pid = central.ids[who]

    def write(conn: Any) -> None:
        conn.execute(update(users).where(users.c.principal_id == pid).values(email=f"{who}@x.org"))
        got = provision(
            conn,
            ISSUER,
            {"sub": who, "email": f"{who}@x.org", "email_verified": True, **claims},
            [],
            HOSTS,
        )
        assert got == pid

    central.writer.submit(write).result()


def test_the_provider_picture_is_stored_fetched_by_the_server_and_overridden_by_an_upload(
    central: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    fetched: list[str] = []

    def fetch(url: str, hosts: Any) -> tuple[str, bytes]:
        fetched.append(url)
        return "image/jpeg", jpeg()

    monkeypatch.setattr(avatars, "fetch_picture", fetch)
    alice = central.clients["alice"]
    url = "https://lh3.googleusercontent.com/a/photo=s96-c"
    sign_in(central, "alice", picture=url)
    mine = me(alice)
    assert mine["avatar_source"] == "provider" and mine["avatar_has_provider"] is True
    assert fetched == []  # nothing is fetched until a picture is read
    assert url not in alice.get(ME).text  # the browser is never given the third-party URL
    got = alice.get(mine["avatar_url"])
    assert got.status_code == 200 and got.headers["content-type"] == "image/jpeg"
    alice.get(mine["avatar_url"])
    assert fetched == [url]  # kept after the first read
    assert put(alice, png()).status_code == 200
    assert me(alice)["avatar_source"] == "upload"
    assert alice.get(me(alice)["avatar_url"]).content == png()
    assert alice.delete(MINE).status_code == 204
    assert me(alice)["avatar_source"] == "provider"  # back to the provider's
    # a new picture URL at the next login drops the kept copy
    sign_in(central, "alice", picture="https://lh3.googleusercontent.com/a/other")
    kept = central.writer.engine.connect().execute(select(avatars_table.c.source)).fetchall()
    assert kept == []
    alice.get(me(alice)["avatar_url"])
    assert fetched[-1].endswith("/other")


def test_a_picture_claim_that_is_not_https_is_not_stored(central: SimpleNamespace) -> None:
    alice = central.clients["alice"]
    for claim in (
        "http://lh3.googleusercontent.com/a",
        "javascript:alert(1)",
        "https://h/" + "x" * 3000,
    ):
        sign_in(central, "alice", picture=claim)
        assert me(alice)["avatar_has_provider"] is False
    sign_in(central, "alice", picture="https://lh3.googleusercontent.com/a")
    assert me(alice)["avatar_has_provider"] is True
    sign_in(central, "alice")  # a login with no claim clears it
    assert me(alice)["avatar_has_provider"] is False


def test_a_provider_picture_that_cannot_be_fetched_is_not_found_and_not_retried(
    central: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[str] = []

    def fetch(url: str, hosts: Any) -> None:
        calls.append(url)

    monkeypatch.setattr(avatars, "fetch_picture", fetch)
    sign_in(central, "alice", picture="https://lh3.googleusercontent.com/gone")
    alice = central.clients["alice"]
    link = me(alice)["avatar_url"]
    assert alice.get(link).status_code == 404
    assert alice.get(link).status_code == 404
    assert len(calls) == 1


@pytest.fixture(autouse=True)
def _no_failures_kept() -> None:
    me_avatar._failed.clear()


# --- SEC-AV-01: the fetch is bounded in time, not repeated, not parallel without limit ---------


class Body:
    """What `avatars._open` returns: a context manager with a body read in chunks."""

    def __init__(self, chunks: list[bytes], pause: float = 0.0) -> None:
        self.chunks, self.pause = list(chunks), pause

    def __enter__(self) -> "Body":
        return self

    def __exit__(self, *args: Any) -> None:
        return None

    def read(self, n: int) -> bytes:
        time.sleep(self.pause)
        return self.chunks.pop(0) if self.chunks else b""


def test_a_fetch_reads_in_chunks_and_gives_up_at_its_deadline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    url = "https://lh3.googleusercontent.com/a"
    monkeypatch.setattr(avatars, "_open", lambda request: Body([png()]))
    assert avatars.fetch_picture(url, HOSTS) == ("image/png", png())
    monkeypatch.setattr(avatars, "_open", lambda request: Body([b"\x00" * 16384] * 200))
    assert avatars.fetch_picture(url, HOSTS) is None  # more than 1 MiB
    monkeypatch.setattr(avatars, "FETCH_DEADLINE_S", 0.1)
    slow = Body([png()[:10]] * 100, pause=0.03)  # a trickle that never ends
    monkeypatch.setattr(avatars, "_open", lambda request: slow)
    started = time.monotonic()
    assert avatars.fetch_picture(url, HOSTS) is None
    assert time.monotonic() - started < 1


def test_concurrent_reads_of_one_picture_start_one_fetch(
    central: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    release, calls = threading.Event(), []

    def fetch(url: str, hosts: Any) -> tuple[str, bytes]:
        calls.append(url)
        release.wait(5)
        return "image/png", png()

    monkeypatch.setattr(avatars, "fetch_picture", fetch)
    request = SimpleNamespace(app=central.app)
    got: list[Any] = []
    threads = [
        threading.Thread(
            target=lambda: got.append(
                me_avatar._provider_copy(request, "usr_alice", "https://x.googleusercontent.com/a")  # type: ignore[arg-type]
            )
        )
        for _ in range(8)
    ]
    for t in threads:
        t.start()
    time.sleep(0.3)
    release.set()
    for t in threads:
        t.join(5)
    assert len(calls) == 1
    assert sorted(g is None for g in got) == [False] + [True] * 7


def test_no_more_than_four_fetches_run_at_once(
    central: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    release, calls = threading.Event(), []

    def fetch(url: str, hosts: Any) -> tuple[str, bytes]:
        calls.append(url)
        release.wait(5)
        return "image/png", png()

    monkeypatch.setattr(avatars, "fetch_picture", fetch)
    request = SimpleNamespace(app=central.app)
    urls = [f"https://x.googleusercontent.com/{i}" for i in range(6)]
    threads = [
        threading.Thread(
            target=me_avatar._provider_copy,
            args=(request, "usr_alice", u),
        )
        for u in urls
    ]
    for t in threads:
        t.start()
    time.sleep(0.4)
    assert len(calls) == me_avatar.MAX_FETCHES
    refused = [u for u in urls if ("usr_alice", u) not in me_avatar._failed]
    assert len(refused) == 2  # answered as no picture, and free to be asked for again
    release.set()
    for t in threads:
        t.join(5)


def test_the_failed_table_is_pruned_and_capped(monkeypatch: pytest.MonkeyPatch) -> None:
    old = ("usr_old", "https://x.googleusercontent.com/old")
    me_avatar._failed[old] = time.monotonic() - me_avatar.FAILED_FOR_S - 1
    assert me_avatar._mark_failed(("usr_a", "u"))
    assert old not in me_avatar._failed
    assert not me_avatar._mark_failed(("usr_a", "u"))  # lately asked for
    monkeypatch.setattr(me_avatar, "MAX_FAILED", 5)
    for i in range(20):
        me_avatar._mark_failed(("usr_b", str(i)))
    assert len(me_avatar._failed) <= 5
    assert ("usr_b", "19") in me_avatar._failed  # the newest stay


# --- SEC-AV-02: only the provider's picture hosts, and the address checked is the one used ----


def test_picture_hosts_are_names_or_subdomain_patterns() -> None:
    assert avatars.host_allowed("lh3.googleusercontent.com", HOSTS)
    assert not avatars.host_allowed("googleusercontent.com", HOSTS)
    assert not avatars.host_allowed("evilgoogleusercontent.com", HOSTS)
    assert not avatars.host_allowed("lh3.googleusercontent.com.evil.org", HOSTS)
    assert avatars.host_allowed("pics.example.org", ["pics.example.org"])
    assert not avatars.host_allowed("a.pics.example.org", ["pics.example.org"])
    assert not avatars.host_allowed("lh3.googleusercontent.com", [])


def test_a_provider_picture_comes_from_google_by_default_and_from_nowhere_otherwise() -> None:
    def provider(issuer: str, hosts: tuple[str, ...] | None = None) -> Provider:
        return Provider("p", issuer, "c", "https://s/cb", picture_hosts=hosts)

    assert provider("https://accounts.google.com").allowed_picture_hosts == HOSTS
    assert provider("https://dex.example.org").allowed_picture_hosts == ()
    assert provider("https://dex.example.org", ("*.cdn.org",)).allowed_picture_hosts == (
        "*.cdn.org",
    )
    assert provider("https://accounts.google.com", ()).allowed_picture_hosts == ()
    assert _picture_hosts("p", None) is None
    assert _picture_hosts("p", ["*.cdn.org", "a.org"]) == ("*.cdn.org", "a.org")
    for bad in ("*.cdn.org", ["*"], ["*.org*"], ["cdn"], [1], ["a b.org"]):
        with pytest.raises(CentralConfigError):
            _picture_hosts("p", bad)


def test_a_picture_claim_off_the_providers_hosts_is_not_stored(central: SimpleNamespace) -> None:
    alice = central.clients["alice"]

    def login(hosts: tuple[str, ...], picture: str) -> None:
        pid = central.ids["alice"]
        central.writer.submit(
            lambda c: provision(
                c,
                ISSUER,
                {
                    "sub": "alice",
                    "email": "alice@x.org",
                    "email_verified": True,
                    "picture": picture,
                },
                [],
                hosts,
            )
        ).result()
        assert pid

    central.writer.submit(
        lambda c: c.execute(
            update(users).where(users.c.principal_id == "usr_alice").values(email="alice@x.org")
        )
    ).result()
    login(HOSTS, "https://evil.example.org/a.png")
    assert me(alice)["avatar_has_provider"] is False
    login((), "https://lh3.googleusercontent.com/a")  # a provider with no picture hosts
    assert me(alice)["avatar_has_provider"] is False
    login(HOSTS, "https://lh3.googleusercontent.com/a")
    assert me(alice)["avatar_has_provider"] is True


def test_the_fetch_resolves_once_and_connects_to_what_it_checked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A name that answers public, then private, as in DNS rebinding: the connection goes to the
    first answer, which the fetch itself checked, and the second is never asked for."""
    answers = [[(2, 1, 6, "", ("142.250.74.100", 443))], [(2, 1, 6, "", ("10.0.0.5", 443))]]
    resolved: list[Any] = []
    connected: list[Any] = []

    def getaddrinfo(*args: Any, **kwargs: Any) -> Any:
        resolved.append(args[0])
        return answers.pop(0)

    def create_connection(address: Any, *args: Any, **kwargs: Any) -> Any:
        connected.append(address)
        raise OSError("no network in tests")

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)
    monkeypatch.setattr(socket, "create_connection", create_connection)
    assert avatars.fetch_picture("https://lh3.googleusercontent.com/a", HOSTS) is None
    assert connected == [("142.250.74.100", 443)] and len(resolved) == 1


def test_the_fetch_refuses_a_private_answer_and_ignores_the_proxy_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connected: list[Any] = []
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [(2, 1, 6, "", ("10.0.0.5", 443))])
    monkeypatch.setattr(socket, "create_connection", lambda *a, **k: connected.append(a))
    assert avatars.fetch_picture("https://lh3.googleusercontent.com/a", HOSTS) is None
    assert connected == []
    import urllib.request as ur

    monkeypatch.setenv("https_proxy", "http://proxy.example:3128")
    assert not [h for h in cast(Any, avatars._opener()).handlers if isinstance(h, ur.ProxyHandler)]


# --- SEC-AV-03, 04: one answer for no picture, the session needed, disabled users out ----------


def test_an_unknown_user_and_a_user_with_no_picture_get_the_same_answer(
    central: SimpleNamespace,
) -> None:
    bob = central.clients["bob"]
    known = bob.get(f"/api/v1/users/{central.ids['alice']}/avatar")
    unknown = bob.get("/api/v1/users/usr_nobody/avatar")
    assert known.status_code == unknown.status_code == 404
    assert known.json() == unknown.json()


def test_reading_a_picture_needs_a_live_session(
    central: SimpleNamespace, settings: Any, writer: Any
) -> None:
    assert put(central.clients["alice"], png()).status_code == 200
    theirs = f"/api/v1/users/{central.ids['alice']}/avatar"
    assert client_for(settings, writer, signed_in=False).get(theirs).status_code == 401
    assert central.clients["bob"].get(theirs).status_code == 200
    central.writer.submit(
        lambda c: c.execute(
            update(users)
            .where(users.c.principal_id == "usr_bob")
            .values(disabled_at=datetime.now(UTC))
        )
    ).result()
    assert central.clients["bob"].get(theirs).status_code == 401


# --- SEC-AV-05: a JPEG keeps no EXIF, Photoshop block or trailing bytes ------------------------


def exif_jpeg() -> bytes:
    def seg(marker: int, body: bytes) -> bytes:
        return bytes([0xFF, marker]) + struct.pack(">H", len(body) + 2) + body

    frame = struct.pack(">BHHB", 8, 8, 8, 1) + b"\x01\x11\x00"
    scan = b"\x12\xff\x00\x34\xff\xd0\x56"  # stuffed FF00 and a restart marker inside the data
    return (
        b"\xff\xd8"
        + seg(0xE0, b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00")
        + seg(0xE1, b"Exif\x00\x00GPS 52.5N 13.4E SERIAL123")
        + seg(0xED, b"Photoshop 3.0\x008BIM")
        + seg(0xFE, b"a comment")
        + seg(0xC0, frame)
        + seg(0xDA, b"\x01\x01\x00\x00\x3f\x00")
        + scan
        + b"\xff\xd9"
        + b"TRAILING-SECRET-BYTES"
    )


def test_strip_jpeg_drops_metadata_and_trailing_bytes_and_keeps_the_image() -> None:
    source = exif_jpeg()
    assert avatars.sniff(source) == "image/jpeg"
    out = avatars.strip_jpeg(source)
    assert out is not None and avatars.sniff(out) == "image/jpeg"
    for gone in (b"Exif", b"GPS", b"Photoshop", b"a comment", b"TRAILING"):
        assert gone not in out
    assert b"JFIF" in out and b"\x12\xff\x00\x34\xff\xd0\x56" in out  # the scan is as it was
    assert out.endswith(b"\xff\xd9") and out.count(b"\xff\xd9") == 1
    assert avatars.strip_jpeg(source[: source.index(b"\xff\xd9")]) is None  # no end marker


def test_an_uploaded_jpeg_is_stored_stripped(authed_client: TestClient) -> None:
    assert put(authed_client, exif_jpeg(), "image/jpeg").status_code == 200
    got = authed_client.get(me(authed_client)["avatar_url"]).content
    assert b"Exif" not in got and b"TRAILING" not in got and got.startswith(b"\xff\xd8")
    cut = exif_jpeg()
    cut = cut[: cut.index(b"\xff\xd9")]
    assert put(authed_client, cut, "image/jpeg").status_code == 415


def test_a_fetched_jpeg_is_stripped_too(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(avatars, "_open", lambda request: Body([exif_jpeg()]))
    found = avatars.fetch_picture("https://lh3.googleusercontent.com/a", HOSTS)
    assert found is not None and b"Exif" not in found[1] and b"TRAILING" not in found[1]

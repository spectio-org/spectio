"""A person's profile picture: the provider's (stored at login, fetched by the server) and an
upload (`PUT /me/avatar`), served from this origin only, never as SVG (`api.me_avatar`)."""

import struct
import zlib
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from spectio_server import avatars
from spectio_server.auth.provision import provision
from spectio_server.store.schema import avatars as avatars_table
from spectio_server.store.schema import users

ME = "/api/v1/me"
MINE = "/api/v1/me/avatar"
ISSUER = "https://idp.example"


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
    assert avatars.safe_picture_url("https://lh3.googleusercontent.com/a/x=s96-c")
    for bad in (
        None,
        42,
        "",
        "http://lh3.googleusercontent.com/a",
        "javascript:alert(1)",
        "data:image/png;base64,AAAA",
        "https://user:pw@host/a.png",
        "https://host/a b.png",
        "https:///a.png",
        "https://host/" + "a" * avatars.MAX_URL,
    ):
        assert avatars.safe_picture_url(bad) is None


def test_the_server_fetches_nothing_from_a_private_or_insecure_address() -> None:
    assert avatars.fetch_picture("http://example.org/a.png") is None
    assert avatars.fetch_picture("https://localhost/a.png") is None
    assert avatars.fetch_picture("https://127.0.0.1/a.png") is None
    assert avatars.fetch_picture("https://169.254.169.254/latest") is None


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
        )
        assert got == pid

    central.writer.submit(write).result()


def test_the_provider_picture_is_stored_fetched_by_the_server_and_overridden_by_an_upload(
    central: SimpleNamespace, monkeypatch: pytest.MonkeyPatch
) -> None:
    fetched: list[str] = []

    def fetch(url: str) -> tuple[str, bytes]:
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

    def fetch(url: str) -> None:
        calls.append(url)

    monkeypatch.setattr(avatars, "fetch_picture", fetch)
    sign_in(central, "alice", picture="https://lh3.googleusercontent.com/gone")
    alice = central.clients["alice"]
    link = me(alice)["avatar_url"]
    assert alice.get(link).status_code == 404
    assert alice.get(link).status_code == 404
    assert len(calls) == 1

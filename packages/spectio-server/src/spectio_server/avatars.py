"""Profile pictures: what the server accepts as an image, and how it fetches a provider's.

Nothing here decodes an image (Pillow is not a dependency): `sniff` reads the magic bytes and
the size field of the header of the three formats the screens accept (PNG, JPEG, WebP) and
refuses everything else, SVG and any other markup included. Bytes that pass are served with
their own content type, `nosniff` and a sandboxing CSP (`api.me_avatar`); the browser is the
only decoder, and the web screens resize an upload to 256 px before sending it.

The provider's `picture` claim is a URL the server fetches itself, so the browser makes no
third-party request and the CSP (`img-src 'self'`) stays as it is. The fetch is https only, to a
host the provider's `picture_hosts` allow-list names (`auth.oidc.Provider.allowed_picture_hosts`:
`*.googleusercontent.com` for Google, none otherwise unless configured), with no proxy and no
redirect, a total deadline, a 1 MiB bound, and the connection made to an address the fetch itself
resolved and found public (a claim naming `https://localhost/` fetches nothing, and a name that
resolves public for a check and private for the connection cannot happen). A JPEG's EXIF and
Photoshop segments and anything after its end are dropped (`strip_jpeg`).
"""

import http.client
import ipaddress
import socket
import struct
import time
import urllib.error
import urllib.request
from collections.abc import Iterable
from typing import Any
from urllib.parse import urlsplit

MAX_BYTES = 1048576
MAX_SIDE = 4096  # a header that claims more is refused: a browser would still have to decode it
MAX_URL = 2048
FETCH_TIMEOUT_S = 3.0  # each connect and read
FETCH_DEADLINE_S = 8.0  # the whole fetch, body included
CHUNK = 16384
TYPES = ("image/png", "image/jpeg", "image/webp")


def _png(data: bytes) -> tuple[int, int] | None:
    if data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR" or b"IEND" not in data[-16:]:
        return None
    width, height = struct.unpack(">II", data[16:24])
    return width, height


def _jpeg(data: bytes) -> tuple[int, int] | None:
    if data[:3] != b"\xff\xd8\xff":
        return None
    i = 2
    while i + 9 < len(data):
        if data[i] != 0xFF:
            return None
        marker = data[i + 1]
        if marker == 0xFF:  # fill byte
            i += 1
            continue
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:  # no length
            i += 2
            continue
        (length,) = struct.unpack(">H", data[i + 2 : i + 4])
        if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            height, width = struct.unpack(">HH", data[i + 5 : i + 9])
            return width, height
        if marker == 0xDA:  # the scan begins before any frame header
            return None
        i += 2 + length
    return None


def _webp(data: bytes) -> tuple[int, int] | None:
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP" or len(data) < 30:
        return None
    if struct.unpack("<I", data[4:8])[0] + 8 != len(data):
        return None
    kind = data[12:16]
    if kind == b"VP8 " and data[23:26] == b"\x9d\x01\x2a":
        width, height = struct.unpack("<HH", data[26:30])
        return width & 0x3FFF, height & 0x3FFF
    if kind == b"VP8L" and data[20] == 0x2F:
        bits = struct.unpack("<I", data[21:25])[0]
        return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
    if kind == b"VP8X":
        width = int.from_bytes(data[24:27], "little") + 1
        height = int.from_bytes(data[27:30], "little") + 1
        return width, height
    return None


def sniff(data: bytes) -> str | None:
    """The content type of `data` when it is a PNG, JPEG or WebP whose header is whole and whose
    sides are 1..`MAX_SIDE`; None otherwise (SVG, HTML, a polyglot with another magic number,
    a truncated file)."""
    for kind, read in (("image/png", _png), ("image/jpeg", _jpeg), ("image/webp", _webp)):
        try:
            size = read(data)
        except (struct.error, IndexError):
            size = None
        if size is not None:
            width, height = size
            return kind if 1 <= width <= MAX_SIDE and 1 <= height <= MAX_SIDE else None
    return None


def host_allowed(host: str, patterns: Iterable[str]) -> bool:
    """Whether `host` is named by a pattern: an exact host name, or `*.example.org` for any
    subdomain of it (never `example.org` itself, never a bare `*`)."""
    host = host.lower().rstrip(".")
    for pattern in patterns:
        if pattern.startswith("*."):
            if host.endswith(pattern[1:]) and len(host) > len(pattern) - 1:
                return True
        elif host == pattern:
            return True
    return False


def safe_picture_url(claim: Any, hosts: Iterable[str]) -> str | None:
    """The `picture` claim when it is a plain https URL on one of `hosts` (patterns of
    `host_allowed`), no credentials, no whitespace or control character, at most `MAX_URL` long;
    None otherwise (and always None when `hosts` is empty)."""
    if not isinstance(claim, str) or not claim or len(claim) > MAX_URL:
        return None
    if not claim.isascii() or any(c.isspace() or ord(c) < 32 for c in claim):
        return None
    try:
        parts = urlsplit(claim)
        _ = parts.port  # a malformed port raises
    except ValueError:
        return None
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.password:
        return None
    return claim if host_allowed(parts.hostname, hosts) else None


def strip_jpeg(data: bytes) -> bytes | None:
    """`data` without its APP1 (EXIF, XMP), APP13 (Photoshop) and comment segments and without
    anything after the end-of-image marker; None when the segments do not reach one. Pure
    Python, no decoding: the entropy-coded data of a scan is copied as it is."""
    out = bytearray(b"\xff\xd8")
    i, n = 2, len(data)
    while i + 1 < n:
        if data[i] != 0xFF:
            return None
        marker = data[i + 1]
        if marker == 0xFF:  # a fill byte
            i += 1
            continue
        if marker == 0xD9:  # the end: what follows is dropped
            return bytes(out + b"\xff\xd9")
        if marker in (0x01, 0xD8) or 0xD0 <= marker <= 0xD7:  # no length
            out += data[i : i + 2]
            i += 2
            continue
        if i + 4 > n:
            return None
        end = i + 2 + struct.unpack(">H", data[i + 2 : i + 4])[0]
        if end > n:
            return None
        if marker not in (0xE1, 0xED, 0xFE):
            out += data[i:end]
        i = end
        if marker == 0xDA:  # the scan's data runs to the next marker that is not stuffing or RSTn
            j = i
            while j + 1 < n and not (
                data[j] == 0xFF
                and data[j + 1] not in (0x00, 0xFF)
                and not 0xD0 <= data[j + 1] <= 0xD7
            ):
                j += 1
            out += data[i:j]
            i = j
    return None


def clean(kind: str, data: bytes) -> bytes | None:
    """The bytes to keep of an image that passed `sniff`: a JPEG without its metadata (None when
    it cannot be stripped), the others as they are."""
    return strip_jpeg(data) if kind == "image/jpeg" else data


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


def _public(address: str) -> bool:
    try:
        return ipaddress.ip_address(address.split("%")[0]).is_global
    except ValueError:
        return False


class _PinnedConnection(http.client.HTTPSConnection):
    """Resolves the host once, refuses unless every address is public, and connects to the first:
    the check and the connection cannot see different answers (DNS rebinding). TLS still checks
    the certificate against the host name."""

    def connect(self) -> None:
        found = socket.getaddrinfo(self.host, self.port, type=socket.SOCK_STREAM)
        addresses = [str(info[4][0]) for info in found]
        if not addresses or not all(_public(a) for a in addresses):
            raise OSError(f"{self.host} is not a public address")
        sock = socket.create_connection((addresses[0], self.port), self.timeout)
        self.sock = self._context.wrap_socket(sock, server_hostname=self.host)  # type: ignore[attr-defined]


class _PinnedHandler(urllib.request.HTTPSHandler):
    def https_open(self, req: urllib.request.Request) -> http.client.HTTPResponse:
        return self.do_open(_PinnedConnection, req, context=self._context)  # type: ignore[attr-defined]


def _opener() -> urllib.request.OpenerDirector:
    """No proxy (an environment's `https_proxy` would hide the address from the check) and no
    redirect."""
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect, _PinnedHandler)


def _open(request: urllib.request.Request) -> Any:
    return _opener().open(request, timeout=FETCH_TIMEOUT_S)


def fetch_picture(url: str, hosts: Iterable[str]) -> tuple[str, bytes] | None:
    """`(content type, bytes)` of the image at `url`, or None when its host is not one of `hosts`,
    it is not fetchable within `FETCH_DEADLINE_S`, or it is not an accepted image. Never raises;
    a failure is not explained to the caller, which has nothing to show for it."""
    checked = safe_picture_url(url, hosts)
    if checked is None:
        return None
    request = urllib.request.Request(  # noqa: S310 - https only, checked above
        checked, headers={"Accept": ", ".join(TYPES)}, method="GET"
    )
    deadline = time.monotonic() + FETCH_DEADLINE_S
    data = bytearray()
    try:
        with _open(request) as answer:
            while len(data) <= MAX_BYTES:
                if time.monotonic() > deadline:
                    return None
                chunk = answer.read(CHUNK)
                if not chunk:
                    break
                data += chunk
    except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError):
        return None
    if len(data) > MAX_BYTES:
        return None
    kind = sniff(bytes(data))
    kept = None if kind is None else clean(kind, bytes(data))
    return None if kind is None or kept is None else (kind, kept)

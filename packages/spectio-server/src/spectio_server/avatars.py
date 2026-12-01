"""Profile pictures: what the server accepts as an image, and how it fetches a provider's.

Nothing here decodes an image (Pillow is not a dependency): `sniff` reads the magic bytes and
the size field of the header of the three formats the screens accept (PNG, JPEG, WebP) and
refuses everything else, SVG and any other markup included. Bytes that pass are served with
their own content type, `nosniff` and a sandboxing CSP (`api.me_avatar`); the browser is the
only decoder, and the web screens resize an upload to 256 px before sending it.

The provider's `picture` claim is a URL the server fetches itself, so the browser makes no
third-party request and the CSP (`img-src 'self'`) stays as it is. The fetch is https only, with
no redirect, a short timeout, a 1 MiB bound, and only to a host whose addresses are all public
(a claim naming `https://localhost/` or `https://10.0.0.5/` fetches nothing).
"""

import ipaddress
import socket
import struct
import urllib.error
import urllib.request
from typing import Any
from urllib.parse import urlsplit

MAX_BYTES = 1048576
MAX_SIDE = 4096  # a header that claims more is refused: a browser would still have to decode it
MAX_URL = 2048
FETCH_TIMEOUT_S = 5.0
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


def safe_picture_url(claim: Any) -> str | None:
    """The `picture` claim when it is a plain https URL with a host, no credentials and no
    whitespace or control character, at most `MAX_URL` long; None otherwise."""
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
    return claim


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


def _public_host(host: str, port: int) -> bool:
    try:
        found = {info[4][0] for info in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)}
    except OSError:
        return False
    try:
        return bool(found) and all(
            ipaddress.ip_address(str(a).split("%")[0]).is_global for a in found
        )
    except ValueError:
        return False


def fetch_picture(url: str) -> tuple[str, bytes] | None:
    """`(content type, bytes)` of the image at `url`, or None when it is not fetchable, not an
    accepted image, or the host is not public. Never raises; a failure is not explained to the
    caller, which has nothing to show for it."""
    checked = safe_picture_url(url)
    if checked is None:
        return None
    parts = urlsplit(checked)
    if not _public_host(parts.hostname or "", parts.port or 443):
        return None
    request = urllib.request.Request(  # noqa: S310 - https only, checked above
        checked, headers={"Accept": ", ".join(TYPES)}, method="GET"
    )
    try:
        opener = urllib.request.build_opener(_NoRedirect)
        with opener.open(request, timeout=FETCH_TIMEOUT_S) as answer:
            data = answer.read(MAX_BYTES + 1)
    except (urllib.error.URLError, OSError, ValueError):
        return None
    if len(data) > MAX_BYTES:
        return None
    kind = sniff(data)
    return None if kind is None else (kind, data)

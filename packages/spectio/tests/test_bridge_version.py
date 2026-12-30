"""nf-spectio's version moves with its sources (architecture §13.8). No Java needed.

`unpack_nf_spectio` keeps an existing `nf-spectio-<version>` copy, so sources changed under the
same version never reach an upgraded server.
"""

import hashlib
import re
from pathlib import Path

from spectio.config import NF_SPECTIO_VERSION

BRIDGE = Path(__file__).parents[3] / "engine-bridges" / "nf-spectio"
RECORD = BRIDGE / "sources.sha256"  # one line: "<version> <hash of the sources>"


def sources_hash() -> str:
    digest = hashlib.sha256()
    for path in sorted((BRIDGE / "src" / "spectio").glob("*.groovy")):
        digest.update(f"{path.name}\0".encode() + path.read_bytes() + b"\0")
    return digest.hexdigest()


def test_nf_spectio_version_moves_with_its_sources() -> None:
    version, recorded = RECORD.read_text().split()
    assert sources_hash() == recorded, (
        f"nf-spectio's sources changed but {RECORD.name} still describes {version}. "
        "1. Raise the plugin's version (NF_SPECTIO_VERSION in spectio/config.py, VERSION in "
        "build.sh, version in build.gradle, PRODUCER in SpectioPlugin.groovy, and the "
        "nf-spectio-<version> mentions in the docs and tests/packaging/contents). "
        f"2. Write '<new version> {sources_hash()}' to engine-bridges/nf-spectio/sources.sha256 "
        "(run this test again after step 1: PRODUCER is in the sources, so the hash moves)."
    )
    assert version == NF_SPECTIO_VERSION, f"{RECORD.name} is for {version}"


def test_nf_spectio_version_is_the_same_everywhere() -> None:
    for name, pattern in (
        ("build.sh", r"^VERSION=(\S+)$"),
        ("build.gradle", r"^version = '([^']+)'"),
        ("src/spectio/SpectioPlugin.groovy", r"PRODUCER = 'nf-spectio/([^']+)'"),
    ):
        found = re.findall(pattern, (BRIDGE / name).read_text(), re.M)
        assert found == [NF_SPECTIO_VERSION], name

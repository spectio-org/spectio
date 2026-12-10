"""The pre-pull of a pipeline's images, `python -m spectio.runner.prepull` (image cache).

Before the engine of a Nextflow launch starts, the head script runs `nextflow inspect -format
json` and this module on what it wrote (`<launch>/.spectio/inspect.json`): each image the
inspection named pulled into the per-user image cache (`spec.image_cache`) ONE AT A TIME — the
engine pulls them in parallel, and one mksquashfs per image is more than a login node's shared
memory holds. Each image lands under the name Nextflow itself computes
(SingularityCache.simpleName), so the engine, which skips an image whose file is in its cache,
starts with every one of them there. A JSON file that cannot be read or parsed, or no
apptainer or singularity on PATH, pulls nothing: the engine then pulls as before.
"""

import contextlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

# apptainer first, as Nextflow's own names go (NXF_APPTAINER_CACHEDIR): whichever is on PATH.
BINARIES = ("apptainer", "singularity")


def simple_name(container: str) -> str:
    """The file name Nextflow keeps an image under in its cache (SingularityCache.simpleName):
    everything up to and including `://` dropped, every `:` and `/` a `-`, `.img` appended —
    `.sif` only when the URL names one. A string with no scheme is a Docker image, its name
    from the string as given."""
    url = container.split("://", 1)[-1]
    return url.replace(":", "-").replace("/", "-") + (".sif" if ".sif" in url else ".img")


def containers(doc: object) -> list[str]:
    """The unique non-empty container strings of `nextflow inspect -format json`'s output, in
    the order the processes were listed."""
    found: list[str] = []
    if not isinstance(doc, dict) or not isinstance(doc.get("processes"), list):
        return found
    for process in doc["processes"]:
        container = process.get("container") if isinstance(process, dict) else None
        if isinstance(container, str) and container and container not in found:
            found.append(container)
    return found


def pull(binary: str, container: str, cache: Path) -> bool:
    """Pull one image into the cache, one at a time: True once it is there. Nextflow pulls
    every URL with `pull --name <file> <url>` and then moves the file; a string with no scheme
    is a Docker image, pulled as `docker://<string>`. A failed pull leaves no half-pulled file."""
    target = cache / simple_name(container)
    if target.exists():  # Nextflow skips an image whose file is in the cache
        print(f"spectio: image cached: {container}")
        return True
    tmp = cache / f".{target.name}.{os.getpid()}.tmp"
    url = container if "://" in container else f"docker://{container}"
    done = subprocess.run(  # noqa: S603 - an argument list, no shell of ours
        [binary, "pull", "--name", str(tmp), url], check=False
    )
    if done.returncode != 0:
        with contextlib.suppress(OSError):
            tmp.unlink()
        print(f"spectio: image pull failed: {container}", file=sys.stderr)
        return False
    os.replace(tmp, target)
    print(f"spectio: image pulled: {container}")
    return True


def main(argv: list[str]) -> int:
    """`<inspect.json> <cache_dir>`: pull the images the inspection named; 0 also when nothing
    could be pulled (the engine then pulls as before), 1 at the first failure."""
    try:
        doc = json.loads(Path(argv[1]).read_text())
    except (OSError, ValueError) as e:
        print(f"spectio: pre-pull skipped: {e}")
        return 0
    binary = next((found for found in map(shutil.which, BINARIES) if found), None)
    if binary is None:
        print(f"spectio: pre-pull skipped: neither {BINARIES[0]} nor {BINARIES[1]} on PATH")
        return 0
    cache = Path(argv[2])
    for container in containers(doc):
        if not pull(binary, container, cache):
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

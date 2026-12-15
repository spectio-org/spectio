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
import fcntl
import json
import os
import shutil
import subprocess
import sys
import time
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


def registry(flat: Path | None) -> str | None:
    """The registry the engine puts before an image with none, from `nextflow config -flat`
    (`apptainer.registry = 'quay.io'`; singularity's when apptainer has none), or None when the
    file is missing or names none."""
    try:
        text = flat.read_text() if flat else ""
    except OSError:
        return None
    found = {}
    for line in text.splitlines():
        key, _, value = line.partition(" = ")
        if key in ("apptainer.registry", "singularity.registry"):
            found[key] = value.strip().strip("'\"")
    return found.get("apptainer.registry") or found.get("singularity.registry") or None


def qualified(container: str, registry: str | None) -> str:
    """The image as the engine names it: with the registry in front when the string has no
    scheme and its first part is no host name (a `.` or `:` in it, or `localhost`) —
    `biocontainers/fastqc:1` is `quay.io/biocontainers/fastqc:1` for nf-core."""
    if registry is None or "://" in container:
        return container
    first = container.split("/", 1)[0]
    if "/" in container and ("." in first or ":" in first or first == "localhost"):
        return container
    return f"{registry.rstrip('/')}/{container}"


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


MKSQUASHFS_PROCS = "8"
PULL_TRIES = 3
PULL_RETRY_S = "30"
# Pulls of all the user's runs at once, through the shared cache: two ran side by side on login1
# all evening, a third broke mksquashfs ("Failed to create thread", T1 round 7).
PULL_SLOTS = "2"


@contextlib.contextmanager
def image_lock(cache: Path, name: str):
    """The image's own lock, held from the check that its file is missing to the move of the
    pulled file: two runs that want one image pull it once, also from two slots."""
    locks = cache / ".locks"
    locks.mkdir(mode=0o700, exist_ok=True)
    fd = os.open(locks / f"image-{name}", os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


@contextlib.contextmanager
def pull_slot(cache: Path):
    """One of the cache's pull slots (`SPECTIO_PREPULL_SLOTS`, default 2), held with flock by
    whichever run of the user pulls: the lock goes with the process, also when it is killed."""
    slots = max(1, int(os.environ.get("SPECTIO_PREPULL_SLOTS", PULL_SLOTS)))
    locks = cache / ".locks"
    locks.mkdir(mode=0o700, exist_ok=True)
    files = [os.open(locks / f"pull-slot-{n}", os.O_RDWR | os.O_CREAT, 0o600) for n in range(slots)]
    try:
        while True:
            for fd in files:
                try:
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    continue
                try:
                    yield
                finally:
                    fcntl.flock(fd, fcntl.LOCK_UN)
                return
            time.sleep(1)
    finally:
        for fd in files:
            os.close(fd)


def pull_env(cache: Path) -> dict[str, str]:
    """The environment of a pull: mksquashfs limited to eight threads unless the site sets its own.
    The engine's wrapper sets Apptainer's blob cache (`APPTAINER_CACHEDIR`) but the head runs
    this module without the wrapper: with none set the blobs would fill `~/.apptainer`, a home
    quota (T1 round 5, `disk quota exceeded`). Unset, they go into a private `.blobs` directory
    of the image cache."""
    env = dict(os.environ)
    # mksquashfs starts one thread per CPU by default: "Failed to create thread" on a busy login
    # node (T1 round 5: 2 of 3 pulls failed that way; with 1 or 2 threads one passed, but 2 took
    # over 10 minutes for one image under load 60).
    env.setdefault("APPTAINER_MKSQUASHFS_PROCS", MKSQUASHFS_PROCS)
    if not (env.get("APPTAINER_CACHEDIR") or env.get("SINGULARITY_CACHEDIR")):
        blobs = cache / ".blobs"
        blobs.mkdir(mode=0o700, exist_ok=True)
        env["APPTAINER_CACHEDIR"] = str(blobs)
    return env


def pull(binary: str, container: str, cache: Path) -> bool:
    """Pull one image into the cache, one at a time: True once it is there. Nextflow pulls
    every URL with `pull --name <file> <url>` and then moves the file; a string with no scheme
    is a Docker image, pulled as `docker://<string>`. A failed pull leaves no half-pulled file
    and is tried three times, 30 s apart."""
    target = cache / simple_name(container)
    if target.exists():  # Nextflow skips an image whose file is in the cache
        print(f"spectio: image cached: {container}", flush=True)
        return True
    with image_lock(cache, target.name):
        if target.exists():  # another run pulled it while this one waited
            print(f"spectio: image cached: {container}", flush=True)
            return True
        return pull_locked(binary, container, cache, target)


def pull_locked(binary: str, container: str, cache: Path, target: Path) -> bool:
    """The pull itself, under the image's lock: a pull slot for each try, then the move."""
    tmp = cache / f".{target.name}.{os.getpid()}.tmp"
    url = container if "://" in container else f"docker://{container}"
    for attempt in range(1, PULL_TRIES + 1):
        with pull_slot(cache):
            done = subprocess.run(  # noqa: S603 - an argument list, no shell of ours
                [binary, "pull", "--name", str(tmp), url], check=False, env=pull_env(cache)
            )
        with contextlib.suppress(OSError):
            if done.returncode != 0:
                tmp.unlink()
        if done.returncode == 0:
            break
        # mksquashfs's "Failed to create thread" comes and goes with the login node's load
        if attempt < PULL_TRIES:
            print(
                f"spectio: image pull failed, trying again: {container}",
                file=sys.stderr,
                flush=True,
            )
            time.sleep(float(os.environ.get("SPECTIO_PREPULL_RETRY_S", PULL_RETRY_S)))
    else:
        print(
            f"spectio: image pull failed, left to the engine: {container}",
            file=sys.stderr,
            flush=True,
        )
        return False
    os.replace(tmp, target)
    print(f"spectio: image pulled: {container}", flush=True)
    return True


def main(argv: list[str]) -> int:
    """`<inspect.json> <cache_dir> [<config.flat>]`: pull the images the inspection named, with
    the registry of the config in front of one that has none. Always 0: an image that could not
    be pulled is left to the engine, which pulls it only if a task of the run uses it (`inspect`
    names every process's image, T1 round 7)."""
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
    named = registry(Path(argv[3])) if len(argv) > 3 else None
    for container in containers(doc):
        pull(binary, qualified(container, named), cache)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

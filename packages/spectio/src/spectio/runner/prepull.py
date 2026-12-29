"""The pre-pull of a pipeline's images, `python -m spectio.runner.prepull` (image cache).

Before the engine of a Nextflow launch starts, the head script runs `nextflow inspect -format
json` and this module on what it wrote (`<launch>/.spectio/inspect.json`): each image the
inspection named pulled into the per-user image cache (`spec.image_cache`) ONE AT A TIME — the
engine pulls them in parallel, and one mksquashfs per image is more than a login node's shared
memory holds. Each image lands under the name Nextflow itself computes
(SingularityCache.simpleName), so the engine, which skips an image whose file is in its cache,
starts with every one of them there. A JSON file that cannot be read or parsed, or no
apptainer or singularity on PATH, pulls nothing: the engine then pulls as before.

Hygiene (inbox #213): each pull's blob cache and build files live in a temporary directory, gone
after the pull (only the image stays); each image the head uses gets a touch file, the last use
`spectio doctor --clean-caches` goes by (`clean_caches`).

Pull job (inbox #213, option C): on a SLURM environment the head runs this module with `--job`,
which submits the same pull as one job on a compute node (`sbatch --wait`) and relays the
job's output, line by line, while it runs; a cancel of the head cancels the job.
"""

import contextlib
import fcntl
import getpass
import json
import os
import re
import shlex
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from collections.abc import Sequence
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


def inspect_document(text: str) -> object:
    """The JSON document of `nextflow inspect -format json`'s output: the first one that starts a
    line, so what a pipeline prints before it (nf-core/airrflow 5.1.2: `[PIPELINE] ...` and
    `[WORKDIR] ...`) or after it (`workflow.onComplete`) is ignored. ValueError when there is
    none."""
    decoder = json.JSONDecoder()
    first: ValueError | None = None
    for match in re.finditer(r"^[ \t]*[{\[]", text, re.MULTILINE):
        try:
            return decoder.raw_decode(text, match.end() - 1)[0]
        except ValueError as e:
            first = first or e
    raise first or ValueError("no JSON document in the inspection")


SAID_MAX = 200
# URL user info and query strings, and `token=...`-like values: not for a log line.
URL_SECRET = re.compile(r"(?<=://)[^/\s'\"]*(?=@)|(?<=\?)[^\s'\"]+")
VALUE_SECRET = re.compile(r"(?i)((?:token|password|secret|key)=)[^\s'\"&]+")


def last_said(inspection: Path) -> str:
    """The last line `nextflow inspect` printed, for the skip line: of its output, else of its
    errors (`inspect.err`, beside it); Nextflow's pointer to its log is passed over. "" when it
    printed nothing."""
    for path in (inspection, inspection.with_suffix(".err")):
        try:
            lines = path.read_text(errors="replace").splitlines()
        except OSError:
            continue
        for line in reversed(lines):
            line = line.strip()
            if line and not line.startswith("-- Check "):
                line = URL_SECRET.sub("***", line)
                line = VALUE_SECRET.sub(r"\1***", line)
                return "".join(c if c.isprintable() else " " for c in line)[:SAID_MAX]
    return ""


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


USED = ".used"  # <cache>/.used/<entry>: a touch file per entry, its mtime the last use


def pull_env(work: Path) -> dict[str, str]:
    """The environment of a pull: mksquashfs limited to eight threads unless the site sets its own.
    The engine's wrapper sets Apptainer's blob cache (`APPTAINER_CACHEDIR`) but the head runs
    this module without the wrapper: with none set the blobs would fill `~/.apptainer`, a home
    quota (T1 round 5, `disk quota exceeded`). Unset, they go into `work`, the pull's temporary
    directory, which also takes the build files (`APPTAINER_TMPDIR`, unless set; its default is
    /tmp, often small: https://apptainer.org/docs/user/main/build_env.html). A value the user
    set wins."""
    env = dict(os.environ)
    # mksquashfs starts one thread per CPU by default: "Failed to create thread" on a busy login
    # node (T1 round 5: 2 of 3 pulls failed that way; with 1 or 2 threads one passed, but 2 took
    # over 10 minutes for one image under load 60).
    env.setdefault("APPTAINER_MKSQUASHFS_PROCS", MKSQUASHFS_PROCS)
    if not (env.get("APPTAINER_CACHEDIR") or env.get("SINGULARITY_CACHEDIR")):
        env["APPTAINER_CACHEDIR"] = str(work / "blobs")
    if not (env.get("APPTAINER_TMPDIR") or env.get("SINGULARITY_TMPDIR")):
        # Apptainer does not make it: "failed to create build parent dir: stat …/build: no such
        # file or directory" (login1, 2026-12-18)
        (work / "build").mkdir(exist_ok=True)
        env["APPTAINER_TMPDIR"] = str(work / "build")
    return env


def touch_used(cache: Path, name: str) -> None:
    """Record a use of the cache entry `name` now; a failure to write it is no failure to pull."""
    with contextlib.suppress(OSError):
        marks = cache / USED
        marks.mkdir(mode=0o700, exist_ok=True)
        (marks / name).touch()


def _cached(target: Path) -> bool:
    """An entry the engine skips: a directory, or a file with bytes — a cached file of
    size 0 (a pull interrupted before its move, say) is no image and counts as absent."""
    return target.is_dir() or (target.is_file() and target.stat().st_size > 0)


def pull(binary: str, container: str, cache: Path, position: str) -> bool:
    """Pull one image into the cache, one at a time: True once it is there. Nextflow pulls
    every URL with `pull --name <file> <url>` and then moves the file; a string with no scheme
    is a Docker image, pulled as `docker://<string>`. A failed pull leaves no half-pulled file
    and is tried three times, 30 s apart. Its blobs and build files are in a directory of their
    own, under `$TMPDIR` (else under the cache), removed whatever the outcome. `position` is
    "n of m ", for the line printed before the image."""
    target = cache / simple_name(container)
    cached = _cached(target)  # Nextflow skips an image whose file is in the cache
    print(f"spectio: image {position}{container}", flush=True)
    if cached:
        touch_used(cache, target.name)
        print(f"spectio: image cached: {container}", flush=True)
        return True
    with image_lock(cache, target.name):
        if _cached(target):  # another run pulled it while this one waited
            print(f"spectio: image cached: {container}", flush=True)
            return True
        return pull_locked(binary, container, cache, target)


def pull_locked(binary: str, container: str, cache: Path, target: Path) -> bool:
    """The pull itself, under the image's lock: a pull slot for each try, then the move."""
    tmp = cache / f".{target.name}.{os.getpid()}.tmp"
    url = container if "://" in container else f"docker://{container}"
    work = Path(tempfile.mkdtemp(prefix=".pull-", dir=os.environ.get("TMPDIR") or cache))
    try:
        for attempt in range(1, PULL_TRIES + 1):
            with pull_slot(cache):
                done = subprocess.run(  # noqa: S603 - an argument list, no shell of ours
                    [binary, "pull", "--name", str(tmp), url], check=False, env=pull_env(work)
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
    finally:
        shutil.rmtree(work, ignore_errors=True)
    os.replace(tmp, target)
    touch_used(cache, target.name)
    print(f"spectio: image pulled: {container}", flush=True)
    return True


def _size(path: Path) -> int:
    """Bytes under `path` (a file's own), links not followed."""
    if path.is_symlink() or not path.is_dir():
        return path.lstat().st_size
    return sum((Path(root) / f).lstat().st_size for root, _, files in os.walk(path) for f in files)


def cache_units(cache: Path, grouped: bool = False) -> list[tuple[str, list[Path], int, float]]:
    """The entries of a cache as `(name, paths, bytes, last use)`, the hidden ones (`.used`, a
    pull's `.pull-*` directory) left out. The last use is the touch file's mtime, else the
    entry's own (never a file's atime, which noatime mounts leave alone). `grouped`: the files
    that share the name up to the first `.` are one entry (a conda prefix keeps `<hash>` beside
    `<hash>.yaml`)."""
    found: dict[str, list[Path]] = {}
    for path in sorted(cache.iterdir()) if cache.is_dir() else []:
        if not path.name.startswith("."):
            found.setdefault(path.name.split(".")[0] if grouped else path.name, []).append(path)
    units = []
    for name, paths in found.items():
        marks = [cache / USED / p.name for p in paths]
        stamps = [m.stat().st_mtime for m in marks if m.exists()]
        stamps = stamps or [p.lstat().st_mtime for p in paths]
        units.append((name, paths, sum(_size(p) for p in paths), max(stamps)))
    return units


def cache_size(caches: Sequence[tuple[Path, bool]]) -> tuple[int, int]:
    """`(entries, bytes)` over `(directory, grouped)` caches."""
    units = [u for cache, grouped in caches for u in cache_units(cache, grouped)]
    return len(units), sum(u[2] for u in units)


def clean_caches(
    caches: Sequence[tuple[Path, bool]],
    cap_bytes: int,
    max_age_days: float = 30,
    now: float | None = None,
) -> list[tuple[str, int]]:
    """Free the user's caches (inbox #213): every entry unused for `max_age_days` goes, then the
    least recently used ones until the whole is at or under `cap_bytes`. Returns `(name, bytes)`
    of each removed entry, in the order removed. `caches` are `(directory, grouped)` pairs, an
    image cache and a conda prefix pooled, so one cap holds for both."""
    now = time.time() if now is None else now
    for cache, _ in caches:  # the blob directory an earlier version kept in the image cache
        shutil.rmtree(cache / ".blobs", ignore_errors=True)
    units = [u for cache, grouped in caches for u in cache_units(cache, grouped)]
    units.sort(key=lambda u: u[3])  # oldest use first
    total = sum(u[2] for u in units)
    removed: list[tuple[str, int]] = []
    for name, paths, size, used in units:
        if now - used <= max_age_days * 86400 and total <= cap_bytes:
            break  # sorted: everything after is newer and the cap holds
        for path in paths:
            if path.is_dir() and not path.is_symlink():
                shutil.rmtree(path, ignore_errors=True)
            else:
                with contextlib.suppress(OSError):
                    path.unlink()
            with contextlib.suppress(OSError):
                (path.parent / USED / path.name).unlink()
        total -= size
        removed.append((name, size))
    return removed


RELAY_S = "2"  # how often the head reads the pull job's output
MKSQUASHFS_JOB_ARGS = "-mem 1G"  # Apptainer's own `mksquashfs mem` example, apptainer.conf
NODE_TMP = "/tmp"  # noqa: S108 - a compute node's own disk; SPECTIO_PULL_NODE_TMP="" turns it off


def _in_node_tmp(command: str, node_tmp: str) -> str:
    """`command` (shell text) run with `$TMPDIR` a fresh directory under `node_tmp` (a shell word,
    already quoted), removed when the job ends, killed by its time limit included (SLURM's SIGTERM).
    A node whose `node_tmp` cannot be written to keeps the job's own `$TMPDIR`. The default
    `$TMPDIR` of the job is on the shared `/scratch` there (login1, 2026-12-18), where layers and
    squashfs files are written over the network."""
    if node_tmp == shlex.quote(""):
        return command
    made = f"d=$(mktemp -d {node_tmp}/spectio-pull.XXXXXX 2>/dev/null)"
    return (
        f"{made} || exec {command}; trap 'rm -rf \"$d\"' EXIT; trap 'exit 143' TERM INT; "
        f'TMPDIR="$d" {command}; exit $?'
    )


# One warning per file of an image, 64 000 lines (10 MB) for 39 images on login1's nodes, from
# Apptainer's unpacking where the file system has no user xattrs; the job's own output keeps them.
NOISE = 'setxattr "user.rootlesscontainers"'


def _relay(out: Path, at: int, final: bool) -> int:
    """Print what the job wrote to `out` past byte `at`, whole lines only until `final`; the
    new offset."""
    try:
        with out.open("rb") as f:
            f.seek(at)
            data = f.read()
    except OSError:  # not written yet
        return at
    if not final:
        data = data[: data.rfind(b"\n") + 1]
    kept = (
        line
        for line in data.decode(errors="replace").splitlines(keepends=True)
        if NOISE not in line
    )
    sys.stdout.write("".join(kept))
    sys.stdout.flush()
    return at + len(data)


def _job_state(ident: Path) -> str:
    """The final state of the job whose ID `sbatch --parsable` wrote to `ident`, from `sacct`
    (`-X`: the job, not its steps), without a "by <uid>" after CANCELLED; "" when it cannot be
    told (no sacct, no accounting, no ID): the exit code then decides alone."""
    sacct = shutil.which("sacct")
    try:
        job_id = ident.read_text().strip().split(";")[0]
        if not (sacct and job_id):
            return ""
        done = subprocess.run(  # noqa: S603 - an argument list, an ID sbatch printed
            [sacct, "-j", job_id, "-X", "-n", "-P", "-o", "State"],
            capture_output=True,
            text=True,
            check=False,
            timeout=60,
        )
    except (OSError, subprocess.SubprocessError):
        return ""
    words = done.stdout.split() if done.returncode == 0 else []
    return words[0] if words else ""


def _progress(out: Path) -> str:
    """ "n of m": the images done (pulled or cached) of the total, from the job's output."""
    try:
        lines = out.read_text(errors="replace").splitlines()
    except OSError:
        return "? of ?"
    total = 0
    done = sum(
        1 for ln in lines if ln.startswith(("spectio: image pulled:", "spectio: image cached:"))
    )
    for line in lines:
        match = re.match(r"spectio: image \d+ of (\d+): ", line)
        if match:
            total = int(match.group(1))
    return f"{done} of {total}"


def _oom_seen(out: Path) -> bool:
    try:
        return bool(OOM.search(out.read_text(errors="replace")))
    except OSError:
        return False


PULL_MEM_MAX_G = 32  # a retry stops at this: the largest `--mem` an out-of-memory pull job gets
OOM = re.compile(r"oom_kill|exit status 137")  # slurmstepd's and mksquashfs's lines in the output


def _more_mem(options: Sequence[str]) -> list[str] | None:
    """`options` with `--mem=<n>G` doubled, None when it has none or doubling passes the cap."""
    for i, option in enumerate(options):
        match = re.fullmatch(r"--mem=(\d+)G", option)
        if match and int(match[1]) * 2 <= PULL_MEM_MAX_G:
            return [*options[:i], f"--mem={int(match[1]) * 2}G", *options[i + 1 :]]
    return None


def pull_job(sbatch: str, name: str, out: Path, options: Sequence[str], args: Sequence[str]) -> int:
    """Run `python -m spectio.runner.prepull <args>` as one SLURM job (`sbatch --wait`, named
    `name`, its output in `out`) and relay its lines while it runs; sbatch's exit code, the
    job's own (https://slurm.schedmd.com/sbatch.html, `--wait`). SIGTERM or SIGINT, a Cancel
    of the head, cancels the job by name (only this user's jobs) and exits 143.

    A job whose output shows an out-of-memory kill (`oom_kill`, mksquashfs's exit status 137, or
    state OUT_OF_MEMORY) is submitted again with double the `--mem`, up to `PULL_MEM_MAX_G`: the
    images it pulled are in the cache, the second job pulls the rest (round 13, lsmquant:
    numorph_analyze killed under 8G)."""
    wrapped = _in_node_tmp(
        shlex.join([sys.executable, "-m", "spectio.runner.prepull", *args]),
        shlex.quote(os.environ.get("SPECTIO_PULL_NODE_TMP", NODE_TMP).rstrip("/")),
    )
    ident = out.with_name(out.name + ".jobid")  # `--parsable` prints the job ID once, on submit
    # mksquashfs takes 25% of the node's memory for its caches (`-mem-percent`, squashfs-tools
    # 4.7.5 `-help-all`), not of the job's: under `--mem=4G` (now 8G) it was killed
    # (exit 137) on a large image (login1, 2026-12-18). sbatch passes the head's environment
    # on (`--export` ALL).
    env = dict(os.environ)
    env.setdefault("APPTAINER_MKSQUASHFS_ARGS", MKSQUASHFS_JOB_ARGS)
    running: list[subprocess.Popen] = []

    def cancel(signum: int, _frame: object) -> None:
        scancel = shutil.which("scancel") or "scancel"
        subprocess.run(  # noqa: S603 - an argument list
            [scancel, f"--name={name}", f"--user={getpass.getuser()}"], check=False
        )
        for job in running:
            job.terminate()
        raise SystemExit(143)

    signal.signal(signal.SIGTERM, cancel)
    signal.signal(signal.SIGINT, cancel)
    poll = float(os.environ.get("SPECTIO_PREPULL_RELAY_S", RELAY_S))
    while True:
        with contextlib.suppress(OSError):
            out.unlink()  # a Resume's or an earlier launch's, or the job before this one
        command = [sbatch, "--wait", "--parsable", f"--job-name={name}", f"--output={out}"]
        with ident.open("wb") as ident_file:
            job = subprocess.Popen(  # noqa: S603 - a list
                [*command, *options, f"--wrap={wrapped}"], env=env, stdout=ident_file
            )
        running[:] = [job]
        at = 0
        while job.poll() is None:
            at = _relay(out, at, final=False)
            time.sleep(poll)
        time.sleep(poll)  # the job's last lines, written on the node, reach a shared file late
        _relay(out, at, final=True)
        state = _job_state(ident)
        more = _more_mem(options)
        if more is None or not (state == "OUT_OF_MEMORY" or _oom_seen(out)):
            break
        was = next(o for o in options if o.startswith("--mem="))
        now = next(o for o in more if o.startswith("--mem="))
        print(
            f"spectio: image pull job ran out of memory at {was[6:]}: again with {now[6:]}",
            flush=True,
        )
        options = more
    if state == "TIMEOUT" or (state == "CANCELLED" and job.returncode == 0):
        # A job past its time limit, or cancelled while pending (`sbatch --wait` then exited 0,
        # job 281626 on login1), has pulled part of the images; they are in the cache and the
        # engine pulls the rest itself, as it did before the pre-pull. A pull that failed is
        # FAILED, not this, and still fails the run.
        why = "ran out of time" if state == "TIMEOUT" else "was cancelled"
        print(
            f"spectio: image pull job {why} at {_progress(out)}: the engine pulls the rest",
            flush=True,
        )
        return 0
    if job.returncode != 0:
        print(
            f"spectio: image pull job failed (exit {job.returncode}), its output: {out}",
            file=sys.stderr,
            flush=True,
        )
    return job.returncode


def main(argv: list[str]) -> int:
    """`<inspect.json> <cache_dir> [<config.flat>]`: pull the images the inspection named, with
    the registry of the config in front of one that has none. 0 also when nothing could be
    pulled (the engine then pulls as before), and 0 when an image could not be pulled: it is left
    to the engine, which pulls it only if a task of the run uses it (`inspect` names every
    process's image, T1 round 7).

    A `<config.flat>` that is not there (the listing failed) pulls no image with no registry.

    `--job <out> <name> <sbatch option>... -- <the arguments above>`: the same as one SLURM job
    (`pull_job`); with no `sbatch` on PATH, on the head as before."""
    if len(argv) > 1 and argv[1] == "--job":
        sep = argv.index("--")
        out, name, *options = argv[2:sep]
        sbatch = shutil.which("sbatch")
        if sbatch is None:
            print("spectio: no sbatch on PATH: images pulled on the head", flush=True)
            return main([argv[0], *argv[sep + 1 :]])
        return pull_job(sbatch, name, Path(out), options, argv[sep + 1 :])
    try:
        doc = inspect_document(Path(argv[1]).read_text())
    except (OSError, ValueError) as e:
        said = last_said(Path(argv[1]))
        print(f"spectio: pre-pull skipped: {e}" + (f"; it printed: {said}" if said else ""))
        return 0
    binary = next((found for found in map(shutil.which, BINARIES) if found), None)
    if binary is None:
        print(f"spectio: pre-pull skipped: neither {BINARIES[0]} nor {BINARIES[1]} on PATH")
        return 0
    cache = Path(argv[2])
    flat = Path(argv[3]) if len(argv) > 3 else None
    named = registry(flat)
    images = []
    for container in containers(doc):
        # The head removes the file of a `config -flat` that failed: the registry is unknown,
        # so an image the engine would put one before is not pulled (from docker.io).
        if flat and not flat.exists() and qualified(container, "registry.unknown") != container:
            print(f"spectio: no registry known, left to the engine: {container}")
        else:
            images.append(qualified(container, named))
    for n, image in enumerate(images, 1):
        pull(binary, image, cache, f"{n} of {len(images)}: ")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

"""`spectio.runner.prepull`: the images a `nextflow inspect -format json` named, pulled into
the per-user image cache one at a time, each under the name Nextflow itself uses."""

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

from spectio.config import Settings
from spectio.runner.prepull import clean_caches, qualified, registry, simple_name, touch_used

FASTQC = "https://depot.galaxyproject.org/singularity/fastqc:0.12.1--hdfd78af_0"
MULTIQC = "docker://biocontainers/multiqc:1.21"
SALMON = "biocontainers/salmon:1.10.3"  # no scheme: a Docker image, pulled as docker://<string>

FAKE = """#!/bin/bash
# pull --name <file> <url>: writes the image file first, as the real one leaves a partial one
name=$3
url=$4
printf 'fake image of %s' "$url" > "$name"
[ -n "$MARK" ] && printf '%s %s' "$APPTAINER_CACHEDIR" "$APPTAINER_MKSQUASHFS_PROCS" > "$MARK"
[ -n "$MARK" ] && printf '%s' "$APPTAINER_TMPDIR" > "$MARK.tmp"
# what the real one leaves behind: blobs and build files, where it was told to put them
# the real one makes its blob cache but not its build directory (login1, 2026-12-18)
[ -d "$APPTAINER_TMPDIR" ] || { echo "stat $APPTAINER_TMPDIR: no such file" >&2; exit 1; }
mkdir -p "$APPTAINER_CACHEDIR/blobs" && touch "$APPTAINER_CACHEDIR/blobs/layer"
[ "$url" = "$PULL_FAILS" ] && { echo "cannot pull $url" >&2; exit 1; }
exit 0
"""


def fake_apptainer(bin_dir: Path) -> None:
    bin_dir.mkdir(parents=True, exist_ok=True)
    path = bin_dir / "apptainer"
    path.write_text(FAKE)
    path.chmod(0o755)


def write_inspect(where: Path, urls: list[str | None]) -> Path:
    """The JSON `nextflow inspect -format json` writes: one process per container URL."""
    processes = [{"name": f"P{i}", "container": url} for i, url in enumerate(urls)]
    where.write_text(json.dumps({"processes": processes}))
    return where


def run_prepull(inspect: Path, cache: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "spectio.runner.prepull", str(inspect), str(cache)],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


def entries(cache: Path) -> list[Path]:
    """What the cache holds, but for its hidden entries (the pull slots' locks, the touch files of `.used`)."""
    return [e for e in cache.iterdir() if e.name not in (".locks", ".used")]


def test_simple_name_of_an_image() -> None:
    """The cache file name Nextflow itself computes (SingularityCache.simpleName): everything
    up to and including `://` dropped, every `:` and `/` a `-`, `.img` appended — `.sif` only
    when the URL names one; a Docker string with no scheme keeps its own name."""
    assert simple_name(FASTQC) == (
        "depot.galaxyproject.org-singularity-fastqc-0.12.1--hdfd78af_0.img"
    )
    assert simple_name(MULTIQC) == "biocontainers-multiqc-1.21.img"
    assert simple_name(SALMON) == "biocontainers-salmon-1.10.3.img"
    assert simple_name("https://example.org/imgs/tool.sif:1") == "example.org-imgs-tool.sif-1.sif"


def test_prepull_skips_a_cached_image_and_pulls_the_missing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An image whose file is in the cache is skipped, the missing ones each pulled — a Docker
    string with no scheme as `docker://<string>` — and each container named once, an empty one
    never."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    cache = tmp_path / "cache"
    cache.mkdir()
    (cache / simple_name(FASTQC)).write_text("there")
    inspect = write_inspect(tmp_path / "inspect.json", [FASTQC, "", MULTIQC, FASTQC, SALMON])
    done = run_prepull(inspect, cache)
    assert done.returncode == 0, done.stderr
    assert done.stdout.count(f"spectio: image cached: {FASTQC}") == 1
    assert f"spectio: image pulled: {MULTIQC}" in done.stdout
    assert f"spectio: image pulled: {SALMON}" in done.stdout
    for url in (MULTIQC, f"docker://{SALMON}"):
        assert (cache / simple_name(url)).read_text() == f"fake image of {url}"
    assert not [e for e in entries(cache) if e.name.startswith(".")]  # no temporary file


def test_an_empty_cached_image_is_pulled_again(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A cached image file of size 0 counts as absent and is pulled again; an entry that is
    a directory, or a file with bytes, stays cached."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    cache = tmp_path / "cache"
    cache.mkdir()
    (cache / simple_name(FASTQC)).write_text("")  # a file of size 0: no image in it
    (cache / simple_name(MULTIQC)).write_text("there")
    (cache / simple_name(SALMON)).mkdir()
    inspect = write_inspect(tmp_path / "inspect.json", [FASTQC, MULTIQC, SALMON])
    done = run_prepull(inspect, cache)
    assert done.returncode == 0, done.stderr
    assert f"spectio: image pulled: {FASTQC}" in done.stdout
    assert (cache / simple_name(FASTQC)).read_text() == f"fake image of {FASTQC}"
    assert done.stdout.count(f"spectio: image cached: {MULTIQC}") == 1
    assert f"spectio: image cached: {SALMON}" in done.stdout
    assert (cache / simple_name(SALMON)).is_dir()  # no pull onto a directory


def test_prepull_leaves_a_failed_image_to_the_engine_and_goes_on(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A pull that fails three times names its image on stderr, removes the half-pulled file
    and goes on with the next images: `inspect` names every process's image, also one the
    profile never runs (nf-core/rnaseq 3.27.0's `clara-parabricks`, T1 round 7), and the
    engine pulls whatever a task does need. Exit 0."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    monkeypatch.setenv("PULL_FAILS", "docker://" + SALMON)
    monkeypatch.setenv("SPECTIO_PREPULL_RETRY_S", "0")
    cache = tmp_path / "cache"
    cache.mkdir()
    inspect = write_inspect(tmp_path / "inspect.json", [SALMON, MULTIQC])
    done = run_prepull(inspect, cache)
    assert done.returncode == 0, done.stderr
    assert f"spectio: image pull failed, left to the engine: {SALMON}" in done.stderr
    assert f"spectio: image pulled: {MULTIQC}" in done.stdout
    assert [e.name for e in entries(cache)] == [simple_name(MULTIQC)]  # no partial file


@pytest.mark.parametrize("there", [False, True])
def test_prepull_skips_an_unusable_inspect(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, there: bool
) -> None:
    """A JSON file that cannot be read or parsed pulls nothing and fails nothing (the engine
    then pulls the images as before); so does no apptainer or singularity on PATH."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    cache = tmp_path / "cache"
    cache.mkdir()
    inspect = tmp_path / "inspect.json"
    if there:  # a file that is no JSON
        inspect.write_text("not json")
    done = run_prepull(inspect, cache)
    assert done.returncode == 0
    assert "spectio: pre-pull skipped:" in done.stdout
    empty = tmp_path / "empty"
    empty.mkdir()
    monkeypatch.setenv("PATH", str(empty))  # no binary on PATH: skipped as well
    done = run_prepull(inspect, cache)
    assert done.returncode == 0
    assert "spectio: pre-pull skipped:" in done.stdout
    assert not entries(cache)


@pytest.mark.parametrize("lead", ["", "\n  "])
def test_prepull_reads_inspect_output_with_trailing_text(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, lead: str
) -> None:
    """The pipeline's `workflow.onComplete` prints after the JSON document (nf-gwas, round 10:
    `Pipeline completed at: ...`): the document is read, what follows ignored, the images pulled."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    cache = tmp_path / "cache"
    cache.mkdir()
    inspect = write_inspect(tmp_path / "inspect.json", [MULTIQC])
    inspect.write_text(
        lead + inspect.read_text() + "\nPipeline completed at: 2026-12-20\nExecution status: OK\n"
    )
    done = run_prepull(inspect, cache)
    assert done.returncode == 0, done.stderr
    assert "pre-pull skipped" not in done.stdout
    assert f"spectio: image pulled: {MULTIQC}" in done.stdout


def test_prepull_keeps_apptainers_blobs_out_of_home(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """With no blob cache in the environment a pull gets a temporary one under `$TMPDIR` (the
    head has no wrapper to set it, and `~/.apptainer` is a home quota), the build files
    (`APPTAINER_TMPDIR`) in it too, eight mksquashfs threads, and all of it is gone after the
    pull: only the image stays. One already set is left alone."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    monkeypatch.delenv("APPTAINER_CACHEDIR", raising=False)
    monkeypatch.delenv("SINGULARITY_CACHEDIR", raising=False)
    monkeypatch.delenv("APPTAINER_TMPDIR", raising=False)
    monkeypatch.setenv("MARK", str(tmp_path / "mark"))
    scratch = tmp_path / "tmpdir"
    scratch.mkdir()
    monkeypatch.setenv("TMPDIR", str(scratch))
    cache = tmp_path / "cache"
    cache.mkdir()
    done = run_prepull(write_inspect(tmp_path / "inspect.json", [FASTQC]), cache)
    assert done.returncode == 0, done.stderr
    blobs, procs = (tmp_path / "mark").read_text().split()
    assert Path(blobs).parent.parent == scratch and procs == "8"  # <TMPDIR>/.pull-x/blobs
    assert Path((tmp_path / "mark.tmp").read_text()).parent == Path(blobs).parent
    assert not list(scratch.iterdir())  # the blobs and build files removed after the pull
    assert [e.name for e in entries(cache)] == [simple_name(FASTQC)]  # only the image stays
    monkeypatch.setenv("APPTAINER_CACHEDIR", str(tmp_path / "mine"))
    other = tmp_path / "cache2"
    other.mkdir()
    run_prepull(write_inspect(tmp_path / "i2.json", [FASTQC]), other)
    assert (tmp_path / "mark").read_text().startswith(str(tmp_path / "mine"))
    assert not list(scratch.iterdir())


def test_prepull_without_tmpdir_works_under_the_cache_and_cleans_up(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """No `$TMPDIR`: the temporary directory is made under the image cache and removed after the
    pull, also after a pull that fails (left to the engine, exit 0)."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    for name in ("APPTAINER_CACHEDIR", "SINGULARITY_CACHEDIR", "APPTAINER_TMPDIR", "TMPDIR"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("MARK", str(tmp_path / "mark"))
    monkeypatch.setenv("PULL_FAILS", MULTIQC)
    monkeypatch.setenv("SPECTIO_PREPULL_RETRY_S", "0")
    cache = tmp_path / "cache"
    cache.mkdir()
    done = run_prepull(write_inspect(tmp_path / "inspect.json", [FASTQC, MULTIQC]), cache)
    assert done.returncode == 0, done.stderr
    assert Path((tmp_path / "mark").read_text().split()[0]).parent.parent == cache
    assert [e.name for e in entries(cache)] == [simple_name(FASTQC)]  # no `.pull-*` left


def test_prepull_prints_the_position_of_each_image(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`spectio: image n of m: <image>` before each image, cached or pulled, so the head's
    output says how far the preparation is."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    cache = tmp_path / "cache"
    cache.mkdir()
    (cache / simple_name(FASTQC)).write_text("there")
    done = run_prepull(write_inspect(tmp_path / "inspect.json", [FASTQC, MULTIQC, SALMON]), cache)
    assert done.returncode == 0, done.stderr
    heads = [x for x in done.stdout.splitlines() if " of 3: " in x]
    assert heads == [
        f"spectio: image 1 of 3: {FASTQC}",
        f"spectio: image 2 of 3: {MULTIQC}",
        f"spectio: image 3 of 3: {SALMON}",
    ]
    assert done.stdout.index(heads[0]) < done.stdout.index(f"image cached: {FASTQC}")
    assert done.stdout.index(heads[1]) < done.stdout.index(f"image pulled: {MULTIQC}")


def test_prepull_records_the_last_use_of_each_image(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A touch file per image, for a pulled one and a cached one alike."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    cache = tmp_path / "cache"
    cache.mkdir()
    (cache / simple_name(FASTQC)).write_text("there")
    run_prepull(write_inspect(tmp_path / "inspect.json", [FASTQC, MULTIQC]), cache)
    assert sorted(x.name for x in (cache / ".used").iterdir()) == sorted(
        [simple_name(FASTQC), simple_name(MULTIQC)]
    )


DAY = 86400


def make_entry(cache: Path, name: str, size: int, used_days_ago: float, now: float) -> None:
    """An image of `size` bytes whose touch file says it was last used `used_days_ago`."""
    (cache / name).write_bytes(b"x" * size)
    touch_used(cache, name)
    stamp = now - used_days_ago * DAY
    os.utime(cache / ".used" / name, (stamp, stamp))
    os.utime(cache / name, (now, now))  # a recent file mtime must not hide an old last use


def test_clean_caches_removes_the_old_then_the_least_recently_used(tmp_path: Path) -> None:
    """Entries unused for 30 days go first; then, oldest use first, whatever brings the caches
    under the cap. The last use is the touch file's, not the file's own time."""
    now = 1_000_000_000.0
    images, conda = tmp_path / "images", tmp_path / "conda"
    images.mkdir()
    conda.mkdir()
    make_entry(images, "ancient.img", 10, 45, now)  # over 30 days: goes whatever the size
    make_entry(images, "a.img", 10, 20, now)
    make_entry(images, "b.img", 10, 10, now)
    make_entry(images, "c.img", 10, 1, now)
    (conda / "abc123").mkdir()  # a conda environment and the file beside it: one entry
    (conda / "abc123" / "bin").write_bytes(b"x" * 10)
    (conda / "abc123.yaml").write_bytes(b"x" * 5)
    os.utime(conda / "abc123", (now - 15 * DAY,) * 2)  # no touch file: its own time
    os.utime(conda / "abc123.yaml", (now - 15 * DAY,) * 2)
    caches = [(images, False), (conda, True)]
    # 10+10+10 images + 15 conda = 45 bytes after the ancient one; cap 30: drop a (20 days) then
    # abc123 (15 days), and stop there since 20 bytes is under the cap
    removed = clean_caches(caches, cap_bytes=30, now=now)
    assert removed == [("ancient.img", 10), ("a.img", 10), ("abc123", 15)]
    assert sorted(x.name for x in images.iterdir() if x.name != ".used") == ["b.img", "c.img"]
    assert not list(conda.iterdir())
    assert sorted(x.name for x in (images / ".used").iterdir()) == ["b.img", "c.img"]
    assert clean_caches(caches, cap_bytes=30, now=now) == []  # under the cap and recent: nothing


def test_clean_caches_under_the_cap_keeps_recent_entries(tmp_path: Path) -> None:
    now = 1_000_000_000.0
    make_entry(tmp_path, "a.img", 10, 29, now)
    assert clean_caches([(tmp_path, False)], cap_bytes=1000, now=now) == []
    assert (tmp_path / "a.img").exists()


def doctor_lines(tmp_path: Path, capsys: pytest.CaptureFixture[str], clean: bool) -> list[str]:
    from spectio.cli.doctor import run_doctor

    cache = tmp_path / "images"
    settings = Settings(
        image_cache=cache, software_cache=tmp_path / "sw", runs_root=tmp_path / "runs",
        cache_cap_gb=1e-8,  # 10 bytes
    )  # fmt: skip
    run_doctor(settings, env={}, mountinfo=tmp_path / "none", clean_caches=clean)
    return capsys.readouterr().out.splitlines()


def test_doctor_shows_the_cache_size_and_cleans_on_request(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    """`spectio doctor` sizes the caches against the cap (a warning over it); with
    `--clean-caches` the least recently used go first and the line then reads under the cap."""
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    cache = tmp_path / "images"
    cache.mkdir()
    now = time.time()
    make_entry(cache, "old.img", 8, 3, now)
    make_entry(cache, "new.img", 8, 1, now)
    lines = doctor_lines(tmp_path, capsys, clean=False)
    (size,) = [x for x in lines if x.split()[1] == "cache_size"]
    assert size.startswith("warn") and "over the cap" in size and "--clean-caches" in size
    lines = doctor_lines(tmp_path, capsys, clean=True)
    assert [x for x in lines if x.split()[1] == "cache_clean"] == [
        "ok cache_clean 1 entries removed, 0.0 GB freed"
    ]
    (size,) = [x for x in lines if x.split()[1] == "cache_size"]
    assert size.startswith("ok") and "1 entries" in size
    assert not (cache / "old.img").exists() and (cache / "new.img").exists()


def test_the_registry_of_the_config_goes_before_an_image_with_none(tmp_path: Path) -> None:
    """`inspect` names `biocontainers/x`; the engine pulls `quay.io/biocontainers/x` (the
    config's registry), under that name. A scheme, or a host name first, is left alone."""
    flat = tmp_path / "config.flat"
    flat.write_text("apptainer.enabled = true\napptainer.registry = 'quay.io'\n")
    reg = registry(flat)
    assert reg == "quay.io"
    assert qualified("biocontainers/fastqc:1", reg) == "quay.io/biocontainers/fastqc:1"
    assert qualified("community.wave.seqera.io/library/x:1", reg).startswith("community.")
    assert qualified("https://depot.galaxyproject.org/singularity/x:1", reg).startswith("https")
    assert qualified("docker.io/library/ubuntu:20.04", reg) == "docker.io/library/ubuntu:20.04"
    assert qualified("biocontainers/fastqc:1", None) == "biocontainers/fastqc:1"
    assert registry(tmp_path / "missing") is None
    flat.write_text("singularity.registry = 'ghcr.io'\n")
    assert registry(flat) == "ghcr.io"


def test_prepull_pulls_under_the_engines_name_with_the_registry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    cache = tmp_path / "cache"
    cache.mkdir()
    flat = tmp_path / "config.flat"
    flat.write_text("apptainer.registry = 'quay.io'\n")
    inspect = write_inspect(tmp_path / "inspect.json", [SALMON])
    done = subprocess.run(
        [sys.executable, "-m", "spectio.runner.prepull", str(inspect), str(cache), str(flat)],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    assert (cache / "quay.io-biocontainers-salmon-1.10.3.img").exists()


def test_failed_config_listing_pulls_no_unqualified_image(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Corpus round 19, row 287: `config -flat` ended with `Cannot read config file include:
    https://raw.githubusercontent.com/nf-core/configs/master/nfcore_custom.config`
    (SSLHandshakeException), the head removed its output, and an image with no registry was
    pulled from docker.io (`manifest unknown`). It is left to the engine; the others are
    pulled."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    cache = tmp_path / "cache"
    cache.mkdir()
    inspect = write_inspect(tmp_path / "inspect.json", [SALMON, MULTIQC])
    flat = tmp_path / "config.flat"  # not there: the listing failed
    done = subprocess.run(
        [sys.executable, "-m", "spectio.runner.prepull", str(inspect), str(cache), str(flat)],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    assert [e.name for e in entries(cache)] == [simple_name(MULTIQC)]
    assert f"left to the engine: {SALMON}" in done.stdout
    assert "image 1 of 1: " in done.stdout


def test_prepull_tries_a_failed_pull_again(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A pull that fails once (mksquashfs's "Failed to create thread" under load) is tried
    again and the run goes on; the first failure is not the end."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    flaky = bin_dir / "apptainer"
    flaky.write_text(
        '#!/bin/bash\nn=0; [ -e "$COUNT" ] && read -r n < "$COUNT"; echo $((n+1)) > "$COUNT"\n'
        '[ "$n" -lt 1 ] && exit 1\nprintf x > "$3"\n'
    )
    flaky.chmod(0o755)
    monkeypatch.setenv("PATH", str(bin_dir))
    monkeypatch.setenv("COUNT", str(tmp_path / "count"))
    monkeypatch.setenv("SPECTIO_PREPULL_RETRY_S", "0")
    cache = tmp_path / "cache"
    cache.mkdir()
    done = run_prepull(write_inspect(tmp_path / "inspect.json", [FASTQC]), cache)
    assert done.returncode == 0, done.stderr
    assert "trying again" in done.stderr and "image pulled" in done.stdout
    assert (cache / simple_name(FASTQC)).exists()


COUNTING = """#!/bin/bash
# pull --name <file> <url>: notes how many pulls run at this moment, then writes the image
touch "$ACTIVE/$$"; ls "$ACTIVE" | wc -l >> "$SEEN"; sleep 0.4
printf x > "$3"; echo "$4" >> "$PULLED"; rm -f "$ACTIVE/$$"
"""


def test_runs_that_prepull_at_once_share_two_pull_slots(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Three runs pre-pulling at once broke mksquashfs on login1 ("Failed to create thread",
    T1 round 7), two did not: the pulls of all runs of the user share the cache's two slots,
    and an image another run pulled while this one waited is not pulled again."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    (bin_dir / "apptainer").write_text(COUNTING)
    (bin_dir / "apptainer").chmod(0o755)
    (tmp_path / "active").mkdir()
    monkeypatch.setenv("PATH", f"{bin_dir}:/usr/bin:/bin")
    monkeypatch.setenv("ACTIVE", str(tmp_path / "active"))
    monkeypatch.setenv("SEEN", str(tmp_path / "seen"))
    monkeypatch.setenv("PULLED", str(tmp_path / "pulled"))
    cache = tmp_path / "cache"
    cache.mkdir()
    images = [f"biocontainers/tool{i}:1.0" for i in range(4)]
    runs = [
        subprocess.Popen(
            [
                sys.executable,
                "-m",
                "spectio.runner.prepull",
                str(write_inspect(tmp_path / f"inspect{n}.json", [images[n], images[0]])),
                str(cache),
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        for n in range(4)
    ]
    assert [r.wait(timeout=60) for r in runs] == [0, 0, 0, 0]
    seen = [int(x) for x in (tmp_path / "seen").read_text().split()]
    assert max(seen) <= 2
    pulled = (tmp_path / "pulled").read_text().split()
    assert sorted(pulled) == sorted(f"docker://{i}" for i in images)  # tool0 once only


SBATCH = """#!/bin/bash
# sbatch --wait ... --output=<file> --wrap=<command>: runs the command here, its output in the file
for a; do case $a in --output=*) out=${a#--output=};; --wrap=*) cmd=${a#--wrap=};; esac; done
printf '%s\\n' "$@" > "$SBATCH_ARGS"
printf '%s' "$APPTAINER_MKSQUASHFS_ARGS" > "$SBATCH_ARGS.mksquashfs"
echo 42
[ -n "$SBATCH_SLEEP" ] && sleep "$SBATCH_SLEEP"
bash -c "$cmd" > "$out" 2>&1
rc=$?
[ -n "$SBATCH_RC" ] && exit "$SBATCH_RC"
exit $rc
"""
SACCT = """#!/bin/bash
# sacct -j <id> -X -n -P -o State: the state the test sets (default COMPLETED)
printf '%s\\n' "$@" > "$SACCT_ARGS"
echo "${SACCT_STATE:-COMPLETED}"
"""
SCANCEL = """#!/bin/bash
printf '%s\\n' "$@" > "$SCANCEL_ARGS"
"""


def fake_slurm(bin_dir: Path) -> None:
    for name, body in (("sbatch", SBATCH), ("scancel", SCANCEL), ("sacct", SACCT)):
        path = bin_dir / name
        path.write_text(body)
        path.chmod(0o755)


def job_argv(launch: Path, inspect: Path, cache: Path) -> list[str]:
    options = ["--cpus-per-task=1", "--mem=4G", "--time=240", "--account=lab"]
    job = ["--job", str(launch / "pull.out"), "spectio-pull-r1", *options, "--"]
    return [sys.executable, "-m", "spectio.runner.prepull", *job, str(inspect), str(cache)]


@pytest.fixture
def slurm_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A fake apptainer, sbatch and scancel first on PATH, the relay without waiting."""
    bin_dir = tmp_path / "bin"
    fake_apptainer(bin_dir)
    fake_slurm(bin_dir)
    monkeypatch.setenv("PATH", f"{bin_dir}{os.pathsep}{os.environ['PATH']}")
    monkeypatch.setenv("SPECTIO_PREPULL_RELAY_S", "0.05")
    monkeypatch.setenv("SPECTIO_PREPULL_RETRY_S", "0")
    monkeypatch.setenv("SBATCH_ARGS", str(tmp_path / "sbatch.args"))
    monkeypatch.setenv("SCANCEL_ARGS", str(tmp_path / "scancel.args"))
    monkeypatch.setenv("SACCT_ARGS", str(tmp_path / "sacct.args"))
    return tmp_path


def test_a_pull_job_pulls_on_a_node_and_the_head_relays_its_lines(slurm_env: Path) -> None:
    """With `--job`, the pull is one `sbatch --wait` job named after the run, with the options
    the head gave, the pre-pull itself as its command; the head prints the job's n-of-m lines
    and ends with its exit code (inbox #213, option C)."""
    inspect = write_inspect(slurm_env / "inspect.json", [FASTQC, SALMON])
    cache = slurm_env / "cache"
    cache.mkdir()
    done = subprocess.run(
        job_argv(slurm_env, inspect, cache), capture_output=True, text=True, timeout=60
    )
    assert done.returncode == 0, done.stderr
    assert f"spectio: image 1 of 2: {FASTQC}" in done.stdout
    assert f"spectio: image pulled: {SALMON}" in done.stdout
    assert (cache / simple_name(SALMON)).exists()
    args = (slurm_env / "sbatch.args").read_text().splitlines()
    assert args[:4] == [
        "--wait",
        "--parsable",
        "--job-name=spectio-pull-r1",
        f"--output={slurm_env}/pull.out",
    ]
    assert {"--cpus-per-task=1", "--mem=4G", "--time=240", "--account=lab"} <= set(args)
    assert args[-1].startswith("--wrap=") and "-m spectio.runner.prepull" in args[-1]
    # mksquashfs's caches held within the job's memory, unless the user set its arguments
    assert (slurm_env / "sbatch.args.mksquashfs").read_text() == "-mem 1G"


def test_a_failed_pull_job_fails_with_its_last_lines(
    slurm_env: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A job that exits non-zero fails the head with the job's exit code, its lines relayed
    (the run's failure quotes the end of head.out, as for a pull on the head). An image that
    cannot be pulled is no such failure: it is left to the engine, exit 0 (round 7)."""
    monkeypatch.setenv("PULL_FAILS", MULTIQC)
    monkeypatch.setenv("SBATCH_RC", "1")
    inspect = write_inspect(slurm_env / "inspect.json", [MULTIQC])
    cache = slurm_env / "cache"
    cache.mkdir()
    done = subprocess.run(
        job_argv(slurm_env, inspect, cache), capture_output=True, text=True, timeout=60
    )
    assert done.returncode == 1
    assert (
        f"spectio: image pull failed, left to the engine: {MULTIQC}" in done.stdout
    )  # the job's stderr, relayed
    assert "spectio: image pull job failed (exit 1)" in done.stderr


def test_with_no_sbatch_the_pull_stays_on_the_head(
    slurm_env: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (slurm_env / "bin" / "sbatch").unlink()
    inspect = write_inspect(slurm_env / "inspect.json", [FASTQC])
    cache = slurm_env / "cache"
    cache.mkdir()
    done = subprocess.run(
        job_argv(slurm_env, inspect, cache), capture_output=True, text=True, timeout=60
    )
    assert done.returncode == 0, done.stderr
    assert "no sbatch on PATH" in done.stdout and (cache / simple_name(FASTQC)).exists()
    assert not (slurm_env / "sbatch.args").exists()


def test_a_cancel_of_the_head_cancels_the_pull_job(
    slurm_env: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """SIGTERM, the head's Cancel, cancels the job by its name and this user only, exit 143."""
    monkeypatch.setenv("SBATCH_SLEEP", "30")
    inspect = write_inspect(slurm_env / "inspect.json", [FASTQC])
    head = subprocess.Popen(
        job_argv(slurm_env, inspect, slurm_env), stdout=subprocess.PIPE, text=True
    )
    deadline = time.time() + 20
    while not (slurm_env / "sbatch.args").exists() and time.time() < deadline:
        time.sleep(0.05)
    head.terminate()
    assert head.wait(timeout=20) == 143
    cancel = (slurm_env / "scancel.args").read_text().splitlines()
    assert cancel[0] == "--name=spectio-pull-r1" and cancel[1].startswith("--user=")


def run_job(slurm_env: Path, images: list[str]) -> subprocess.CompletedProcess[str]:
    inspect = write_inspect(slurm_env / "inspect.json", images)
    cache = slurm_env / "cache"
    cache.mkdir(exist_ok=True)
    return subprocess.run(
        job_argv(slurm_env, inspect, cache), capture_output=True, text=True, timeout=60
    )


def test_the_job_state_is_read_from_the_id_sbatch_printed(slurm_env: Path) -> None:
    done = run_job(slurm_env, [FASTQC])
    assert done.returncode == 0, done.stderr
    args = (slurm_env / "sacct.args").read_text().splitlines()
    assert args[:2] == ["-j", "42"] and "State" in args
    assert "ran out of time" not in done.stdout  # a completed job says nothing more
    assert "42" not in done.stdout  # the ID is read, not shown on the head's output


def test_a_job_that_times_out_hands_the_rest_to_the_engine(
    slurm_env: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """TIMEOUT (sbatch --wait exits non-zero) does not fail the run: the line says how far the
    job got and the head goes on, the engine pulling the rest."""
    monkeypatch.setenv("SACCT_STATE", "TIMEOUT")
    monkeypatch.setenv("SBATCH_RC", "1")
    done = run_job(slurm_env, [FASTQC, SALMON])
    assert done.returncode == 0, done.stderr
    line = "spectio: image pull job ran out of time at 2 of 2: the engine pulls the rest"
    assert line in done.stdout
    assert "pull job failed" not in done.stderr


def test_a_job_cancelled_while_pending_hands_over_too(
    slurm_env: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`sbatch --wait` exited 0 for a job cancelled while pending (login1, job 281626): the
    state, not the exit code, tells; nothing was pulled, the engine pulls everything."""
    monkeypatch.setenv("SACCT_STATE", "CANCELLED")
    monkeypatch.setenv("PULL_FAILS", FASTQC)  # the fake job pulled nothing
    monkeypatch.setenv("SBATCH_RC", "0")
    done = run_job(slurm_env, [FASTQC])
    assert done.returncode == 0, done.stderr
    assert "was cancelled at 0 of 1: the engine pulls the rest" in done.stdout


def test_a_failed_job_still_fails_the_run_whatever_sacct_says_of_the_rest(
    slurm_env: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SACCT_STATE", "FAILED")
    monkeypatch.setenv("PULL_FAILS", MULTIQC)
    monkeypatch.setenv("SBATCH_RC", "1")
    done = run_job(slurm_env, [MULTIQC])
    assert done.returncode == 1
    assert "spectio: image pull job failed (exit 1)" in done.stderr


def test_with_no_sacct_the_exit_code_decides(slurm_env: Path) -> None:
    (slurm_env / "bin" / "sacct").unlink()
    done = run_job(slurm_env, [FASTQC])
    assert done.returncode == 0, done.stderr


def test_the_job_works_in_a_directory_of_the_nodes_own_disk_removed_after(
    slurm_env: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The job's command runs with `$TMPDIR` a fresh `spectio-pull.*` directory under the node's
    `/tmp` (here a directory of the test's), gone when the job ends; the blobs and build files
    of each pull are made under it."""
    node = slurm_env / "node"
    node.mkdir()
    monkeypatch.setenv("SPECTIO_PULL_NODE_TMP", str(node))
    monkeypatch.setenv("MARK", str(slurm_env / "mark"))
    done = run_job(slurm_env, [FASTQC])
    assert done.returncode == 0, done.stderr
    assert (slurm_env / "mark.tmp").read_text().startswith(f"{node}/spectio-pull.")
    assert list(node.iterdir()) == []


def test_a_node_without_a_writable_tmp_keeps_the_jobs_own_tmpdir(
    slurm_env: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SPECTIO_PULL_NODE_TMP", str(slurm_env / "no-such-dir"))
    done = run_job(slurm_env, [FASTQC])
    assert done.returncode == 0, done.stderr
    assert (slurm_env / "cache" / simple_name(FASTQC)).exists()


def test_the_relay_leaves_out_apptainers_xattr_warnings_but_keeps_them_in_the_jobs_output(
    slurm_env: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Apptainer warns once per file it unpacks (64 000 lines for 39 images, login1): the head's
    copy of the job's output does not carry them, `pull.out` does."""
    warn = 'warn xattr{run/utmp} ignoring ENOTSUP on setxattr "user.rootlesscontainers"'
    (slurm_env / "bin" / "apptainer").write_text(
        (slurm_env / "bin" / "apptainer")
        .read_text()
        .replace("exit 0\n", f"echo '{warn}' >&2\nexit 0\n")
    )
    done = run_job(slurm_env, [FASTQC])
    assert done.returncode == 0, done.stderr
    assert "rootlesscontainers" not in done.stdout and "image pulled" in done.stdout
    assert "rootlesscontainers" in (slurm_env / "pull.out").read_text()


# `nextflow inspect -format json` of nf-core/airrflow 5.1.2, reproduced 2026-12-21 (Nextflow
# 26.10.4): the pipeline prints two lines on stdout before the JSON document.
AIRRFLOW_INSPECT = """[PIPELINE] nf-core/airrflow 5.1.2 | profile=standard
[WORKDIR] /tmp/work
{
    "processes": [
        {
            "name": "FASTP",
            "container": "quay.io/biocontainers/fastp:0.23.4--h5f740d0_0"
        }
    ]
}
"""


def test_prepull_reads_the_json_after_lines_a_pipeline_printed_first(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """airrflow prints `[PIPELINE] ...` and `[WORKDIR] ...` before the document (round 13, row
    122: "pre-pull skipped: Expecting value"): the document is found and its images pulled."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    cache = tmp_path / "cache"
    cache.mkdir()
    inspect = tmp_path / "inspect.json"
    inspect.write_text(AIRRFLOW_INSPECT)
    done = run_prepull(inspect, cache)
    assert done.returncode == 0, done.stderr
    assert "pre-pull skipped" not in done.stdout
    assert "spectio: image pulled: quay.io/biocontainers/fastp:0.23.4--h5f740d0_0" in done.stdout


SBATCH_OOM_FIRST = """#!/bin/bash
# the first job's pull is killed for memory (lsmquant, round 13); the next one runs its command
for a; do case $a in --output=*) out=${a#--output=};; --wrap=*) cmd=${a#--wrap=};; esac; done
printf '%s\\n' "$@" | grep -- '^--mem=' >> "$SBATCH_ARGS.mem"
echo 42
if [ ! -e "$SBATCH_ARGS.second" ]; then
  : > "$SBATCH_ARGS.second"
  echo 'slurmstepd: error: Detected 3 oom_kill events in StepId=42.batch.' > "$out"
  exit 0
fi
bash -c "$cmd" > "$out" 2>&1
"""


def test_a_pull_job_killed_for_memory_is_submitted_again_with_double_the_memory(
    slurm_env: Path,
) -> None:
    """lsmquant, round 13: numorph_analyze was `oom_kill`ed in the 8G pull job and the engine
    failed on it. The head submits the job again with 16G; the images the first one left are
    pulled by the second."""
    (slurm_env / "bin" / "sbatch").write_text(SBATCH_OOM_FIRST)
    inspect = write_inspect(slurm_env / "inspect.json", [FASTQC])
    cache = slurm_env / "cache"
    cache.mkdir()
    argv = job_argv(slurm_env, inspect, cache)
    argv[argv.index("--mem=4G")] = "--mem=8G"
    done = subprocess.run(argv, capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, done.stderr
    assert "spectio: image pull job ran out of memory at 8G: again with 16G" in done.stdout
    assert (slurm_env / "sbatch.args.mem").read_text().split() == ["--mem=8G", "--mem=16G"]
    assert (cache / simple_name(FASTQC)).exists()


# `.spectio/inspect.err` of run_01MAKG17G1YPBTY54WWV9RSW76 (nascent, round 19, row 278), paths
# shortened: `config -flat`'s error, then what `inspect` wrote when `timeout` stopped it.
NASCENT_INSPECT_ERR = """\
ERROR ~ Unable to parse config file: '/scratch/u/pipelines/nf-core/nascent/2.3.0/nextflow.config'

  Cannot read config file include: https://raw.githubusercontent.com/nf-core/configs/master/nfcore_custom.config


 -- Check '/scratch/u/runs/r/launch/.spectio/nextflow.log' file for details
ERROR ~ Session shutdown already initiated -- Hook cannot be added: nextflow.processor.TaskPollingMonitor$_start_closure1

 -- Check '/scratch/u/runs/r/launch/.spectio/nextflow.log' file for details
"""  # noqa: E501


@pytest.mark.parametrize(
    ("out", "err", "said"),
    [
        ("", NASCENT_INSPECT_ERR, "ERROR ~ Session shutdown already initiated -- Hook cannot"),
        ("WARN: x\nPipeline failed\n\n", NASCENT_INSPECT_ERR, "Pipeline failed"),
        (
            "",
            "Cannot get https://bot:hunter2@host/a?sig=hunter2 token=hunter2\x1b[0m\n",
            "Cannot get https://***@host/a?*** token=***",
        ),
        ("", "x" * 5000 + "\n", "x" * 200),
    ],
)
def test_skip_says_what_inspect_printed(tmp_path: Path, out: str, err: str, said: str) -> None:
    """The skip line carries the last line `nextflow inspect` printed (its stderr when it wrote
    no output), without the pointer to the log, with no secret and no control character, cut."""
    inspect = tmp_path / "inspect.json"
    inspect.write_text(out)
    (tmp_path / "inspect.err").write_text(err)
    done = run_prepull(inspect, tmp_path / "cache")
    assert done.returncode == 0, done.stderr
    skipped = "spectio: pre-pull skipped: no JSON document in the inspection; it printed: "
    assert done.stdout.startswith(skipped + said)
    assert "hunter2" not in done.stdout
    assert len(done.stdout) <= len(skipped) + 201

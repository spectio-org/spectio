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
mkdir -p "$APPTAINER_CACHEDIR/blobs" "$APPTAINER_TMPDIR" && touch "$APPTAINER_CACHEDIR/blobs/layer"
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
    """What the cache holds, but for its hidden entries (the touch files of `.used`)."""
    return [e for e in cache.iterdir() if e.name != ".used"]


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


def test_prepull_failed_image_pull_exits_1(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A pull that fails names its image on stderr and stops: exit 1, the half-pulled
    temporary file removed, the images after it never pulled."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    monkeypatch.setenv("PULL_FAILS", FASTQC)
    monkeypatch.setenv("SPECTIO_PREPULL_RETRY_S", "0")
    cache = tmp_path / "cache"
    cache.mkdir()
    inspect = write_inspect(tmp_path / "inspect.json", [FASTQC, MULTIQC])
    done = run_prepull(inspect, cache)
    assert done.returncode == 1
    assert f"spectio: image pull failed: {FASTQC}" in done.stderr
    assert not entries(cache)  # the partial file removed, MULTIQC never reached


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
    pull, also after a pull that fails."""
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
    assert done.returncode == 1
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

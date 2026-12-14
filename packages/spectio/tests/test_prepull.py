"""`spectio.runner.prepull`: the images a `nextflow inspect -format json` named, pulled into
the per-user image cache one at a time, each under the name Nextflow itself uses."""

import json
import subprocess
import sys
from pathlib import Path

import pytest

from spectio.runner.prepull import qualified, registry, simple_name

FASTQC = "https://depot.galaxyproject.org/singularity/fastqc:0.12.1--hdfd78af_0"
MULTIQC = "docker://biocontainers/multiqc:1.21"
SALMON = "biocontainers/salmon:1.10.3"  # no scheme: a Docker image, pulled as docker://<string>

FAKE = """#!/bin/bash
# pull --name <file> <url>: writes the image file first, as the real one leaves a partial one
name=$3
url=$4
printf 'fake image of %s' "$url" > "$name"
[ -n "$MARK" ] && printf '%s %s' "$APPTAINER_CACHEDIR" "$APPTAINER_MKSQUASHFS_PROCS" > "$MARK"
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
    """What the cache holds, but for the blob cache's and the pull slots' own directories."""
    return [e for e in cache.iterdir() if e.name not in (".blobs", ".locks")]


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


def test_prepull_keeps_apptainers_blobs_out_of_home(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """With no blob cache in the environment the pull gets a private `.blobs` directory in the
    image cache (the head has no wrapper to set it); one already set is left alone."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    monkeypatch.delenv("APPTAINER_CACHEDIR", raising=False)
    monkeypatch.delenv("SINGULARITY_CACHEDIR", raising=False)
    monkeypatch.setenv("MARK", str(tmp_path / "mark"))
    cache = tmp_path / "cache"
    cache.mkdir()
    done = run_prepull(write_inspect(tmp_path / "inspect.json", [FASTQC]), cache)
    assert done.returncode == 0
    assert (cache / ".blobs").is_dir() and (cache / ".blobs").stat().st_mode & 0o777 == 0o700
    assert (
        tmp_path / "mark"
    ).read_text() == f"{cache / '.blobs'} 8"  # and eight mksquashfs threads
    monkeypatch.setenv("APPTAINER_CACHEDIR", str(tmp_path / "mine"))
    other = tmp_path / "cache2"
    other.mkdir()
    run_prepull(write_inspect(tmp_path / "i2.json", [FASTQC]), other)
    assert not (other / ".blobs").exists()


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

"""`spectio.runner.prepull`: the images a `nextflow inspect -format json` named, pulled into
the per-user image cache one at a time, each under the name Nextflow itself uses."""

import json
import subprocess
import sys
from pathlib import Path

import pytest

from spectio.runner.prepull import simple_name

FASTQC = "https://depot.galaxyproject.org/singularity/fastqc:0.12.1--hdfd78af_0"
MULTIQC = "docker://biocontainers/multiqc:1.21"
SALMON = "biocontainers/salmon:1.10.3"  # no scheme: a Docker image, pulled as docker://<string>

FAKE = """#!/bin/bash
# pull --name <file> <url>: writes the image file first, as the real one leaves a partial one
name=$3
url=$4
printf 'fake image of %s' "$url" > "$name"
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
    assert not [e for e in cache.iterdir() if e.name.startswith(".")]  # no temporary file


def test_prepull_failed_image_pull_exits_1(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A pull that fails names its image on stderr and stops: exit 1, the half-pulled
    temporary file removed, the images after it never pulled."""
    fake_apptainer(tmp_path / "bin")
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    monkeypatch.setenv("PULL_FAILS", FASTQC)
    cache = tmp_path / "cache"
    cache.mkdir()
    inspect = write_inspect(tmp_path / "inspect.json", [FASTQC, MULTIQC])
    done = run_prepull(inspect, cache)
    assert done.returncode == 1
    assert f"spectio: image pull failed: {FASTQC}" in done.stderr
    assert not list(cache.iterdir())  # the partial file removed, MULTIQC never reached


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
    assert not list(cache.iterdir())

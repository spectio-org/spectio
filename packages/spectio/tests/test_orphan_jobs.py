"""A failed engine leaves SLURM jobs running; the head cancels them before head.exit."""

import os
import shlex
import shutil
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_headscript import make_spec, run_head, stub_engine

from spectio.config import NF_SPECTIO_VERSION
from spectio.runner.engines import NF_SPECTIO_DIR

JOBS = [("101", "{dir}"), ("102", "{dir}/work"), ("103", "/elsewhere")]


@pytest.fixture
def bridges(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """The bridge directory as the Task 6 and Task 7 builds leave it (test_headscript's)."""
    root = tmp_path / "bridges"
    meta = root / NF_SPECTIO_DIR / "classes" / "META-INF"
    meta.mkdir(parents=True)
    (meta / "MANIFEST.MF").write_text(
        f"Plugin-Id: nf-spectio\nPlugin-Version: {NF_SPECTIO_VERSION}\n"
    )
    logger = root / "snakemake_logger_plugin_spectio"
    logger.mkdir()
    (logger / "__init__.py").write_text("# the Task 7 logger\n")
    monkeypatch.setenv("SPECTIO_BRIDGES_DIR", str(root))
    return root


def slurm_bin(tmp: Path, jobs: list[tuple[str, str]], scancel: bool = True) -> Path:
    """A directory to put first on PATH: `squeue` prints `jobs`, `scancel` logs its arguments."""
    bin_dir = tmp / "slurm-bin"
    bin_dir.mkdir()
    listing = bin_dir / "jobs"
    listing.write_text("".join(f"{job} {work}\n" for job, work in jobs))
    squeue = bin_dir / "squeue"
    squeue.write_text(
        "#!/bin/bash\n"
        f"printf '%s\\n' \"$*\" >> {shlex.quote(str(bin_dir / 'squeue.args'))}\n"
        f"cat {shlex.quote(str(listing))}\n"
    )
    squeue.chmod(0o755)
    if scancel:
        fake = bin_dir / "scancel"
        fake.write_text(
            f"#!/bin/bash\nprintf '%s\\n' \"$1\" >> {shlex.quote(str(bin_dir / 'scancel.log'))}\n"
        )
        fake.chmod(0o755)
    return bin_dir


def head_run(
    tmp: Path, monkeypatch: pytest.MonkeyPatch, body: str, scancel: bool = True
) -> tuple[Path, int]:
    """A head whose engine exits with `body`'s status while `squeue` lists the test's jobs.

    Returns the fake SLURM bin directory (first on PATH) and the head's exit code.
    """
    monkeypatch.setenv("USER", "runner")
    engine = stub_engine(tmp / "engine-bin", body)
    spec = make_spec(tmp / "runs", engine_cmd=shlex.quote(str(engine)))
    bin_dir = slurm_bin(
        tmp, [(job, work.format(dir=spec.engine_dir)) for job, work in JOBS], scancel=scancel
    )
    monkeypatch.setenv("PATH", f"{bin_dir}{os.pathsep}{os.environ['PATH']}")
    code = run_head(spec).returncode
    assert (spec.launch_dir / ".spectio" / "head.exit").read_text().split()[0] == str(code)
    return bin_dir, code


def test_a_failed_engine_cancels_only_its_own_slurm_jobs(
    home: Path, bridges: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Round 13: a failed engine leaves SLURM jobs running, so the head cancels the user's
    jobs whose work directory is its engine directory or below it, and keeps the code."""
    bin_dir, code = head_run(tmp_path, monkeypatch, "exit 1\n")
    assert code == 1
    assert (bin_dir / "scancel.log").read_text().split() == ["101", "102"]
    assert (bin_dir / "squeue.args").read_text() == "-h -u runner -o %i %Z\n"


def test_a_successful_engine_cancels_nothing(
    home: Path, bridges: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An engine that exits 0 leaves every job alone: `squeue` is not even asked."""
    bin_dir, code = head_run(tmp_path, monkeypatch, "exit 0\n")
    assert code == 0
    assert not (bin_dir / "scancel.log").exists()
    assert not (bin_dir / "squeue.args").exists()


def test_without_scancel_the_head_exit_is_still_written(
    home: Path, bridges: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """No `scancel` anywhere on PATH: the step fails quietly and head.exit keeps its code."""
    timeout_dir = Path(shutil.which("timeout") or "/usr/bin/timeout").parent
    monkeypatch.setenv("PATH", f"{timeout_dir}:/usr/bin:/bin")  # `timeout` stays; no scancel
    bin_dir, code = head_run(tmp_path, monkeypatch, "exit 1\n", scancel=False)
    assert code == 1
    assert (bin_dir / "squeue.args").exists()


def test_a_cancelled_engine_still_cancels_its_slurm_jobs(
    home: Path, bridges: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A Cancel's exit 143 is a failed run too: the orphaned jobs are cancelled."""
    bin_dir, code = head_run(tmp_path, monkeypatch, "exit 143\n")
    assert code == 143
    assert (bin_dir / "scancel.log").read_text().split() == ["101", "102"]

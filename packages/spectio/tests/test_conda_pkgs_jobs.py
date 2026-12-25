"""Environment builds in concurrent Snakemake jobs, and why the head's pre-build failed.

The jobs of a SLURM launch inherit the head's `CONDA_PKGS_DIRS`; several on one node then
download the same package into one directory and lose each other's `.partial` file (seen with
niekwit/eCLIP, 2026-12-21). conda expands variables in that setting (24.7.1, `pkgs_dirs`)."""

import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))  # importlib mode: tests are not on the path
from test_headscript import (  # the head script tests' fixture and stub engine
    PLACED,
    bridges,  # noqa: F401
    exported,
    run_head,
    snakemake_spec,
    stub_engine,
)

from spectio.runner import headscript

# A stub engine: the pre-build prints its lines and fails; the engine records its environment.
STUB = """#!/bin/bash
case "$*" in
  *--conda-create-envs-only*)
    export -p > prebuild.env
    echo 'Creating conda environment mapping.yaml...'
    echo 'CondaHTTPError: https://user:hunter2@host.example/x?token=abc123 password=s3cret'
    echo
    exit ${PREBUILD_STATUS:-1};;
  *--list-rules*) exit 0;;
esac
export -p > env.out
"""


@pytest.fixture(autouse=True)
def node_local(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    local = tmp_path / "node-local"
    local.mkdir()
    monkeypatch.setattr(headscript, "CONDA_PKGS_BASE", str(local))
    return local


def _expanded(value: str, job: str, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv("SLURM_JOB_ID", job)
    return Path(os.path.expandvars(value))  # what conda does with the setting


def test_each_slurm_job_gets_its_own_package_cache(
    home: Path,
    bridges: Path,  # noqa: F811
    node_local: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    spec = snakemake_spec(home, software_cache=home / "cache", software=["conda"], slurm=PLACED)
    stub_engine(home / "bin", STUB)
    assert run_head(spec).returncode == 0
    value = exported(spec)["CONDA_PKGS_DIRS"]
    first = _expanded(value, "406397", monkeypatch)
    second = _expanded(value, "406398", monkeypatch)
    assert first != second
    assert first.parent == second.parent and first.parent.parent == node_local
    assert not first.parent.exists()  # the head's own is still removed


def test_a_local_launch_and_a_user_cache_are_left_alone(
    home: Path,
    bridges: Path,  # noqa: F811
    node_local: Path,
) -> None:
    spec = snakemake_spec(home, software_cache=home / "cache", software=["conda"])
    stub_engine(home / "bin", STUB)
    assert run_head(spec).returncode == 0
    assert Path(exported(spec)["CONDA_PKGS_DIRS"]).parent == node_local
    given = snakemake_spec(
        home,
        software_cache=home / "cache",
        software=["conda"],
        slurm=PLACED,
        env={"CONDA_PKGS_DIRS": str(home / "mine")},
    )
    assert "SLURM_JOB_ID" not in headscript.render_head_script(given)


@pytest.mark.parametrize(("status", "why"), [(1, "exit 1"), (124, "no end after 3600 s")])
def test_the_head_log_says_why_the_prebuild_failed(
    home: Path,
    bridges: Path,  # noqa: F811
    status: int,
    why: str,
) -> None:
    spec = snakemake_spec(
        home,
        software_cache=home / "cache",
        software=["conda"],
        env={"PREBUILD_STATUS": str(status)},
    )
    stub_engine(home / "bin", STUB)
    assert run_head(spec).returncode == 0  # the engine starts anyway
    log = (spec.launch_dir / ".spectio" / "head.out").read_text()
    (line,) = [x for x in log.splitlines() if x.startswith("spectio: snakemake --conda-create")]
    assert why in line and "CondaHTTPError: https://***@host.example/x?***" in line
    assert not any(secret in line for secret in ("hunter2", "abc123", "s3cret"))
    assert "Creating conda environment mapping.yaml..." in log  # the output still reaches it
    assert not (spec.launch_dir / ".spectio" / "prebuild.log").exists()


def test_a_prebuild_that_ends_well_says_nothing(
    home: Path,
    bridges: Path,  # noqa: F811
) -> None:
    spec = snakemake_spec(
        home, software_cache=home / "cache", software=["conda"], env={"PREBUILD_STATUS": "0"}
    )
    stub_engine(home / "bin", STUB)
    assert run_head(spec).returncode == 0
    log = (spec.launch_dir / ".spectio" / "head.out").read_text()
    assert "--conda-create-envs-only failed" not in log and "CondaHTTPError" in log

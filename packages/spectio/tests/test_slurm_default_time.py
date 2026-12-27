"""A launch on the built-in `slurm` compute that sets no time gets a default time per job
(inbox #272, api §5.4)."""

from pathlib import Path
from typing import Any

import pytest

from spectio import environments as envs
from spectio.computes import Compute, ExecutionProfile, Resources, builtins, resolve
from spectio.config import Settings
from spectio.environments import launch_fields
from spectio.runner.headscript import engine_args, nextflow_config
from spectio.runner.types import DefaultResources, LaunchSpec


def builtin(name: str, **resources: Any) -> dict[str, Any]:
    """The `LaunchSpec` fields of a launch on the built-in compute `name`."""
    found = builtins(Settings(executor="slurm"))
    b = next(b for b in found if b.compute.name == name)
    profile = b.profile.model_copy(update={"resources": Resources(**resources)})
    return launch_fields(resolve(b.compute, profile))


def spec(tmp_path: Path, engine: str, fields: dict[str, Any], **kw: Any) -> LaunchSpec:
    values: dict[str, Any] = {
        "run_id": "run_01M0000000000000000000000",
        "launch_n": 1,
        "engine": engine,
        "engine_cmd": engine,
        "location": tmp_path / "pipeline",
        "launch_dir": tmp_path / "launch",
        "work_dir": tmp_path / "work",
    }
    return LaunchSpec(**{**values, **fields, **kw})


def times(tmp_path: Path, engine: str, fields: dict[str, Any], **kw: Any) -> list[str]:
    """The default time the launch gives its jobs, as the engine reads it."""
    found = spec(tmp_path, engine, fields, **kw)
    if engine == "nextflow":
        lines = nextflow_config(found).splitlines()
        return [line for line in lines if line.startswith("process.time")]
    return [arg for arg in engine_args(found) if arg.startswith("runtime=")]


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


DEFAULT = {"nextflow": "process.time = { 120.m * task.attempt }", "snakemake": "runtime=120"}
ENGINES = ["nextflow", "snakemake"]


@pytest.mark.parametrize("engine", ENGINES)
def test_nothing_set_gives_the_default_time(tmp_path: Path, engine: str) -> None:
    assert times(tmp_path, engine, builtin("slurm")) == [DEFAULT[engine]]


@pytest.mark.parametrize("engine", ENGINES)
def test_a_launch_value_wins(tmp_path: Path, engine: str) -> None:
    found = times(
        tmp_path, engine, builtin("slurm"), default_resources=DefaultResources(time_min=45)
    )
    assert len(found) == 1 and "45" in found[0]


@pytest.mark.parametrize("engine", ENGINES)
def test_a_compute_value_wins(tmp_path: Path, engine: str) -> None:
    found = times(tmp_path, engine, builtin("slurm", time_min=30))
    assert len(found) == 1 and "30" in found[0]


@pytest.mark.parametrize("engine", ENGINES)
def test_the_local_compute_gets_nothing(tmp_path: Path, engine: str) -> None:
    assert times(tmp_path, engine, builtin("local")) == []


def test_a_compute_of_the_users_own_gets_nothing(tmp_path: Path) -> None:
    compute = Compute(name="mine", executor="slurm")
    fields = launch_fields(resolve(compute, ExecutionProfile(name="mine", compute="mine")))
    for engine in ENGINES:
        assert times(tmp_path, engine, fields) == []


def test_the_environment_of_an_older_run_gets_it(tmp_path: Path) -> None:
    env = envs.builtins(Settings(executor="slurm"))[0].environment
    fields = launch_fields(envs.as_snapshot(envs.snapshot(env)))
    assert times(tmp_path, "snakemake", fields) == ["runtime=120"]


@pytest.mark.parametrize(
    "text", ["process { time = { 4.h * task.attempt } }", "process.time = '8h'"]
)
def test_a_pipelines_process_time_wins(tmp_path: Path, text: str) -> None:
    write(tmp_path / "pipeline/conf/base.config", text)
    assert times(tmp_path, "nextflow", builtin("slurm")) == []


def test_a_max_time_param_is_not_a_process_time(tmp_path: Path) -> None:
    write(tmp_path / "pipeline/nextflow.config", "params.max_time = '240h'")
    assert times(tmp_path, "nextflow", builtin("slurm")) == [DEFAULT["nextflow"]]


def test_a_pipelines_default_runtime_wins(tmp_path: Path) -> None:
    write(
        tmp_path / "pipeline/profiles/default/config.yaml",
        "default-resources:\n  runtime: 600\n",
    )
    assert times(tmp_path, "snakemake", builtin("slurm")) == []


def test_default_resources_of_the_pipeline_are_not_replaced(tmp_path: Path) -> None:
    write(
        tmp_path / "pipeline/workflow/profiles/default/config.yaml",
        "default-resources:\n  mem_mb: 4000\n",
    )
    assert "--default-resources" not in engine_args(spec(tmp_path, "snakemake", builtin("slurm")))


def test_a_rules_own_runtime_is_not_overridden(tmp_path: Path) -> None:
    """`--default-resources` only fills what a rule leaves out; a retry keeps the rule's own."""
    write(
        tmp_path / "pipeline/Snakefile",
        "rule long:\n    resources:\n        runtime=300,\n    shell: 'true'\n",
    )
    args = engine_args(spec(tmp_path, "snakemake", builtin("slurm"), engine_version="9.27.1"))
    assert "long:runtime=__import__('spectio_retry').runtime('long',wildcards,attempt,300)" in args

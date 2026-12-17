"""The environment's `env` values (cli §7.6 row 6, T1 issue 23): `APPTAINERENV_*` variables that
belong to the compute environment of an Apptainer site, not to a wrapper script. Validated
strictly, exported quoted by the head script, and checked by `spectio doctor`."""

import shlex
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from spectio import computes
from spectio import environments as envs
from spectio.cli.doctor import run_doctor
from spectio.config import Settings, write_config
from spectio.runner.headscript import engine_env, render_head_script
from spectio.runner.types import LaunchSpec

RUN_ID = "run_01K8T9HEAD0000000000000T09"


def base(**more: Any) -> dict[str, Any]:
    return {"name": "hpc", "executor": "local", **more}


@pytest.mark.parametrize(
    "env",
    [
        {"APPTAINERENV_XDG_CACHE_HOME": "/tmp"},  # noqa: S108
        {"APPTAINERENV_CONDA_DEFAULT_CHANNELS": "conda-forge,bioconda", "APPTAINERENV_A1": "x y"},
        {},
    ],
)
def test_valid_env_passes(env: dict[str, str]) -> None:
    assert envs.Environment.model_validate(base(env=env)).env == env
    assert envs.Environment.model_validate(base()).env == {}  # optional


@pytest.mark.parametrize(
    "env",
    [
        {"PATH": "/x"},
        {"LD_PRELOAD": "/x"},
        {"APPTAINERENV_": "x"},
        {"APPTAINERENV_lower": "x"},
        {"APPTAINERENV_1A": "x"},
        {"apptainerenv_A": "x"},
        {"XAPPTAINERENV_A": "x"},
        {"APPTAINERENV_A\n": "x"},
        {"APPTAINERENV_A": "x\ny"},
        {"APPTAINERENV_A": "x\ry"},
        {"APPTAINERENV_A": "x\x00y"},
        {"APPTAINERENV_A": "a" * 1025},
        {"APPTAINERENV_A": 5},
        {f"APPTAINERENV_V{n}": "x" for n in range(40)},
    ],
)
def test_bad_keys_and_values_fail(env: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        envs.Environment.model_validate(base(env=env))


def test_env_reaches_the_snapshot_and_the_launch() -> None:
    env = envs.Environment.model_validate(base(env={"APPTAINERENV_XDG_CACHE_HOME": "/tmp"}))  # noqa: S108
    recorded = envs.run_column(envs.snapshot(env))
    assert recorded["env"] == {"APPTAINERENV_XDG_CACHE_HOME": "/tmp"}  # noqa: S108
    fields = envs.launch_fields(envs.as_snapshot(recorded))
    assert fields["site_env"] == {"APPTAINERENV_XDG_CACHE_HOME": "/tmp"}  # noqa: S108
    # an environment without values reads and writes as before
    assert "env" not in envs.snapshot(envs.Environment.model_validate(base()))


def test_compute_carries_env_to_the_snapshot() -> None:
    env = envs.Environment.model_validate(base(env={"APPTAINERENV_XDG_CACHE_HOME": "/tmp"}))  # noqa: S108
    compute, profile = computes.split(env)
    assert compute.env == env.env
    assert computes.resolve(compute, profile).env == env.env


def spec(**more: Any) -> LaunchSpec:
    return LaunchSpec(
        run_id=RUN_ID,
        launch_n=1,
        engine="snakemake",
        engine_cmd="snakemake",
        location=Path("/srv/p"),
        launch_dir=Path("/srv/runs/l1"),
        work_dir=Path("/srv/runs/w1"),
        **more,
    )


def test_head_script_carries_the_quoted_export() -> None:
    value = "/tmp/a b'; touch x #"  # noqa: S108
    found = spec(site_env={"APPTAINERENV_XDG_CACHE_HOME": value})
    assert engine_env(found)["APPTAINERENV_XDG_CACHE_HOME"] == value
    script = render_head_script(found)
    # the value is one shell word, quoted: never `touch x` as a command
    # the inner script is one quoted word of the head script (each `'` of it written `'"'"'`);
    # undone, its export line reads back as shell words that hold the value whole
    (line,) = [x for x in script.splitlines() if x.startswith("export SPECTIO_RUN_ID=")]
    assert f"APPTAINERENV_XDG_CACHE_HOME={value}" in shlex.split(line.replace("'\"'\"'", "'"))


def test_head_script_refuses_a_hand_built_bad_key_or_value() -> None:
    for bad in ({"PATH": "/x"}, {"APPTAINERENV_A": "x\ny"}, {"APPTAINERENV_A=B": "x"}):
        with pytest.raises(ValueError):
            render_head_script(spec(site_env=bad))


def configured(home: Path) -> Settings:
    db_dir = home.parent / "db"
    db_dir.mkdir(mode=0o700, exist_ok=True)
    settings = Settings(db_dir=db_dir, host="h", executor="local")
    (home / ".spectio").mkdir(mode=0o700, exist_ok=True)
    write_config(settings)
    return settings


def doctor_lines(capsys: pytest.CaptureFixture[str], settings: Settings) -> list[str]:
    run_doctor(settings)
    return capsys.readouterr().out.splitlines()


def test_doctor_warns_without_xdg_cache_home(
    home: Path, capsys: pytest.CaptureFixture[str], tools: Callable[..., Path]
) -> None:
    tools("conda", "apptainer")
    settings = configured(home)
    path = home / ".spectio" / "environments.toml"
    path.write_text('[environments.hpc]\nexecutor = "local"\nsoftware = ["conda", "apptainer"]\n')
    path.chmod(0o600)
    (found,) = [x for x in doctor_lines(capsys, settings) if x.split()[1] == "apptainer_env"]
    assert found.startswith("warn apptainer_env ") and "hpc" in found
    assert "APPTAINERENV_XDG_CACHE_HOME" in found and "env = " in found  # the one-line fix

    path.write_text(
        '[environments.hpc]\nexecutor = "local"\nsoftware = ["conda", "apptainer"]\n'
        '[environments.hpc.env]\nAPPTAINERENV_XDG_CACHE_HOME = "/tmp"\n'
    )
    lines = doctor_lines(capsys, settings)
    (found,) = [x for x in lines if x.split()[1] == "apptainer_env"]
    # the built-in `local` deploys with both tools too, so it is the one still named
    assert found.startswith("warn apptainer_env ") and "hpc" not in found and "local" in found


def test_doctor_is_silent_without_both_tools(
    home: Path, capsys: pytest.CaptureFixture[str], tools: Callable[..., Path]
) -> None:
    tools("conda")  # no Apptainer on the login PATH: issue 23 cannot happen
    lines = doctor_lines(capsys, configured(home))
    assert not [x for x in lines if x.split()[1] == "apptainer_env"]

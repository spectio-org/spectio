"""The head script and the engine checks (P1 Task 9, Assumptions 13, 14 and 17; Review Focus 1
and 4). The head script runs a stub engine through the login shell, which records its argument
list and its environment in the launch directory."""

import contextlib
import hashlib
import json
import os
import shlex
import shutil
import signal
import stat
import subprocess
import time
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path
from typing import Literal

import pytest

from spectio import loginshell
from spectio.environments import (
    ConfigLayer,
    DefaultResources,
    LocalValues,
    ProcessResources,
    RuleResources,
    SlurmValues,
)
from spectio.runner import headscript
from spectio.runner.engines import (
    EngineMissing,
    EngineTooOld,
    check_engine,
    nf_plugin_copy,
    unpack_nf_spectio,
)
from spectio.runner.headscript import (
    LOCK,
    banner,
    dry_args,
    engine_args,
    engine_env,
    floor_notes,
    gate_config,
    list_rules_args,
    nextflow_config,
    render_head_script,
    write_launch_files,
)
from spectio.runner.local import start_temp_removal
from spectio.runner.resume import check_dirs
from spectio.runner.rundir import make_run_dirs
from spectio.runner.types import ExtraFile, LaunchSpec, ResumeSource
from spectio_sdk.targets import RunTarget

RUN_ID = "run_01K8T9HEAD0000000000000T09"
BASH = shutil.which("bash") or "/bin/bash"
BASH_VERSION = tuple(
    int(part)
    for part in subprocess.run(
        [BASH, "-c", 'echo "${BASH_VERSINFO[0]} ${BASH_VERSINFO[1]}"'],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.split()
)
needs_proc = pytest.mark.skipif(
    not Path("/proc").is_dir(), reason="the resume head script needs /proc (Linux)"
)
STUB = """#!/bin/bash
case "$1" in
  -version) echo "      version 26.10.4 build 5960"; exit 0;;
  --version) echo 9.27.1; exit 0;;
esac
printf '%s\\0' "$@" > argv.out
export -p > env.out
exit 0
"""


def stub_engine(where: Path, body: str = STUB) -> Path:
    where.mkdir(parents=True, exist_ok=True)
    path = where / "engine"
    path.write_text(body)
    path.chmod(0o755)
    return path


def make_spec(runs_root: Path, engine: str = "nextflow", **kw: object) -> LaunchSpec:
    runs_root.mkdir(mode=0o700, exist_ok=True)
    paths = make_run_dirs(runs_root, RUN_ID)
    values: dict[str, object] = {
        "run_id": RUN_ID,
        "launch_n": 1,
        "engine": engine,
        "engine_cmd": "false",
        "location": runs_root.parent / "pipeline",
        "launch_dir": paths.launch_dir,
        "work_dir": paths.work_dir,
    }
    values.update(kw)
    return LaunchSpec(**values)  # type: ignore[arg-type]


def run_head(spec: LaunchSpec) -> subprocess.CompletedProcess[str]:
    head = write_launch_files(spec)
    return subprocess.run(
        [BASH, str(head)], capture_output=True, text=True, timeout=60, check=False
    )


def argv(spec: LaunchSpec) -> list[str]:
    return (spec.launch_dir / "argv.out").read_text().split("\0")[:-1]


def exported(spec: LaunchSpec) -> dict[str, str]:
    """The engine's environment, from `export -p` (`declare -x NAME="value"` lines)."""
    found = {}
    for line in (spec.launch_dir / "env.out").read_text().splitlines():
        words = shlex.split(line.removeprefix("declare -x "))
        if words and "=" in words[0]:
            name, _, value = words[0].partition("=")
            found[name] = value
    return found


@pytest.fixture
def bridges(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A bridges directory as the Task 6 and Task 7 builds leave it: `$SPECTIO_BRIDGES_DIR`."""
    root = tmp_path / "bridges"
    meta = root / "nf-spectio-0.0.1" / "classes" / "META-INF"
    meta.mkdir(parents=True)
    (meta / "MANIFEST.MF").write_text("Plugin-Id: nf-spectio\nPlugin-Version: 0.0.1\n")
    logger = root / "snakemake_logger_plugin_spectio"
    logger.mkdir()
    (logger / "__init__.py").write_text("# the Task 7 logger\n")
    monkeypatch.setenv("SPECTIO_BRIDGES_DIR", str(root))
    return root


def test_head_script_shell_metacharacters(home: Path, bridges: Path) -> None:
    location = home / "p" / "a b'$(x)"
    value = "x\n$(rm -rf ~)"
    engine = stub_engine(home / "bin")
    spec = make_spec(
        home / "runs",
        engine_cmd=shlex.quote(str(engine)),
        location=location,
        params={"x": value},
    )
    text = render_head_script(spec)
    assert subprocess.run([BASH, "-n"], input=text, text=True, check=False).returncode == 0
    assert "$(rm" not in text
    assert run_head(spec).returncode == 0
    params_file = spec.launch_dir / ".spectio" / "params.json"
    assert json.loads(params_file.read_text()) == {"x": value}
    args = argv(spec)
    assert args[:2] == ["run", str(location)]  # one word, verbatim
    assert value not in args


def test_head_script_nextflow_args(home: Path, bridges: Path) -> None:
    engine = stub_engine(home / "bin")
    spec = make_spec(
        home / "runs",
        engine_cmd=shlex.quote(str(engine)),
        profiles=["test", "local"],
        nxf_opts="-Xmx1g",
        extra_args=["-resume"],
    )
    assert run_head(spec).returncode == 0
    spectio_dir = spec.launch_dir / ".spectio"
    args = argv(spec)
    assert args[args.index("-params-file") + 1] == str(spectio_dir / "params.json")
    assert args[args.index("-c") + 1] == str(spectio_dir / "spectio.config")
    assert args[args.index("-profile") + 1] == "test,local"
    assert args[args.index("-work-dir") + 1] == str(spec.work_dir)
    assert args[-1] == "-resume"
    assert "-plugins" not in args
    env = exported(spec)
    assert env["NXF_PLUGINS_DEFAULT"] == "nf-spectio@0.0.1"
    assert env["NXF_OPTS"] == "-Xmx1g"
    assert env["SPECTIO_RUN_ID"] == RUN_ID and env["SPECTIO_LAUNCH_N"] == "1"
    assert env["SPECTIO_SPOOL_DIR"] == str(spectio_dir / "events")
    assert "SPECTIO_TASK_METRICS" not in env  # on by default: nothing exported
    assert "plugins" not in (spectio_dir / "spectio.config").read_text()  # inbox #69


def test_head_script_task_metrics_off(home: Path, bridges: Path) -> None:
    """`[engines] nextflow_task_metrics = false`: the head script exports
    SPECTIO_TASK_METRICS=false, which turns `enableMetrics()` off in nf-spectio; on, nothing is
    exported (the test above), and Snakemake never sees the variable either way."""
    spec = make_spec(
        home / "runs",
        engine_cmd=shlex.quote(str(stub_engine(home / "bin"))),
        task_metrics=False,
    )
    assert run_head(spec).returncode == 0
    assert exported(spec)["SPECTIO_TASK_METRICS"] == "false"
    smk = replace(spec, engine="snakemake", engine_cmd="snakemake")
    assert "SPECTIO_TASK_METRICS" not in engine_env(smk)


def test_head_script_nextflow_syntax_parser(home: Path, bridges: Path) -> None:
    """#368: `[engines] nxf_syntax_parser = "v1"` exports NXF_SYNTAX_PARSER to the Nextflow
    head, for pipelines whose config the strict parser of 26.10.4 refuses; unset leaves
    Nextflow its own default, Snakemake never sees it, a user's own value wins, and any other
    value is refused."""
    engine = stub_engine(home / "bin")
    spec = make_spec(home / "runs", engine_cmd=shlex.quote(str(engine)), nxf_syntax_parser="v1")
    assert run_head(spec).returncode == 0
    assert exported(spec)["NXF_SYNTAX_PARSER"] == "v1"
    assert "NXF_SYNTAX_PARSER" not in engine_env(replace(spec, nxf_syntax_parser=None))
    sm = make_spec(home / "runs", engine="snakemake", nxf_syntax_parser="v1")
    assert "NXF_SYNTAX_PARSER" not in engine_env(sm)
    user = engine_env(replace(spec, env={"NXF_SYNTAX_PARSER": "v2"}))
    assert user["NXF_SYNTAX_PARSER"] == "v2"  # spec.env wins (applied last)
    with pytest.raises(ValueError, match="NXF_SYNTAX_PARSER"):
        engine_env(replace(spec, nxf_syntax_parser="v3"))


def test_engine_finds_the_unpacked_nf_spectio(
    home: Path, bridges: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """SEC-P3T09-03: the login profile exports another NXF_HOME and spec.env is empty, as in
    production; the engine is still pointed at the plugins directory nf-spectio was unpacked to,
    never at one without it (where Nextflow would look the name up in the registry)."""
    monkeypatch.setenv("NXF_HOME", str(home / "server-nxf"))
    with (home / ".bash_profile").open("a") as f:
        f.write(f"export NXF_HOME={shlex.quote(str(home / 'login-nxf'))}\n")
    spec = make_spec(home / "runs", engine_cmd=shlex.quote(str(stub_engine(home / "bin"))))
    assert run_head(spec).returncode == 0
    plugins = Path(exported(spec)["NXF_PLUGINS_DIR"])
    assert plugins == home / "server-nxf" / "plugins"
    assert (plugins / "nf-spectio-0.0.1" / "classes" / "META-INF" / "MANIFEST.MF").is_file()


def test_nextflow_config_on_slurm(home: Path, bridges: Path) -> None:
    spec = make_spec(home / "runs", slurm=SlurmValues(partition="htc", account="lab"))
    write_launch_files(spec)
    config = (spec.launch_dir / ".spectio" / "spectio.config").read_text()
    assert "process.executor = 'slurm'" in config
    assert "process.queue = 'htc'" in config
    assert "process.clusterOptions = '--account=lab'" in config
    assert "plugins" not in config
    # A quote no `[slurm]` name can hold (SEC-PRE-FU86-01): checked again here, as Snakemake's
    # values are (CR-P3FU86A-04), so a hand-built SlurmValues never reaches `_groovy`
    for bad in (
        SlurmValues.model_construct(account="lab'x"),
        SlurmValues.model_construct(partition="h'tc"),
    ):
        spec = make_spec(home / "runs", slurm=bad)
        with pytest.raises(ValueError, match="not a SLURM name"):
            nextflow_config(spec)


def test_head_script_snakemake_args(home: Path, bridges: Path) -> None:
    engine = stub_engine(home / "bin")
    location = home / "pipeline"
    (location / "workflow").mkdir(parents=True)
    (location / "workflow" / "Snakefile").write_text("")
    spec = make_spec(
        home / "runs",
        engine="snakemake",
        engine_cmd=shlex.quote(str(engine)),
        location=location,
        profiles=["slurm"],
        slurm=SlurmValues(partition="htc"),
    )
    assert run_head(spec).returncode == 0
    spectio_dir = spec.launch_dir / ".spectio"
    args = argv(spec)
    assert args[args.index("--snakefile") + 1] == str(location / "workflow" / "Snakefile")
    assert args[args.index("--logger") + 1] == "spectio"
    assert args[args.index("--configfile") + 1] == str(spectio_dir / "params.json")
    assert args[args.index("--executor") + 1] == "slurm"
    assert args[args.index("--workflow-profile") + 1] == str(location / "profiles" / "slurm")
    # The profile owns resources and concurrency (CR-P3T09-04, CR-P3T09-06).
    assert not {"--default-resources", "--jobs", "--cores"} & set(args)
    env = exported(spec)
    assert env["PYTHONPATH"] == str(spectio_dir / "pylib")
    assert (spectio_dir / "pylib" / "snakemake_logger_plugin_spectio" / "__init__.py").is_file()
    assert "NXF_PLUGINS_DEFAULT" not in env


def snakemake_spec(home: Path, **kw: object) -> LaunchSpec:
    location = home / "pipeline"
    (location / "workflow").mkdir(parents=True, exist_ok=True)
    (location / "workflow" / "Snakefile").write_text("")
    engine = shlex.quote(str(stub_engine(home / "bin")))
    return make_spec(home / "runs", engine="snakemake", engine_cmd=engine, location=location, **kw)


PLACED = SlurmValues(partition="htc", account="lab", constraint="avx512&zen4", gres="gpu:H100:1")


def test_nextflow_config_carries_constraint_and_gres(home: Path, bridges: Path) -> None:
    """#401: one `clusterOptions`, the account first; a constraint alone is one too."""
    spec = make_spec(home / "runs", slurm=PLACED)
    write_launch_files(spec)
    config = (spec.launch_dir / ".spectio" / "spectio.config").read_text()
    assert (
        "process.clusterOptions = '--account=lab --constraint=avx512&zen4 --gres=gpu:H100:1'"
        in config
    )
    only = nextflow_config(make_spec(home / "runs", slurm=SlurmValues(constraint="gpu=H100")))
    assert "process.clusterOptions = '--constraint=gpu=H100'" in only
    assert "clusterOptions" not in nextflow_config(
        make_spec(home / "runs", slurm=SlurmValues(partition="htc"))
    )
    for bad in (
        SlurmValues.model_construct(constraint="a'b"),
        SlurmValues.model_construct(gres="gpu 1"),
    ):
        with pytest.raises(ValueError, match="not a SLURM"):
            nextflow_config(make_spec(home / "runs", slurm=bad))


def test_nextflow_config_deploys_the_software_where_no_profile_does(
    home: Path, bridges: Path
) -> None:
    """T1 round 8: a module run (`nextflow module run`) names no profile, so nothing enabled
    Apptainer and FASTQC died with exit 127, "fastqc: command not found". Without profiles the
    environment's software is enabled in Spectio's config; with them the profile owns it, as for
    Snakemake (inbox #161)."""
    slurm = SlurmValues(partition="htc")
    bare = make_spec(home / "runs", slurm=slurm, software=["apptainer"])
    assert "apptainer.enabled = true\n" in nextflow_config(bare)
    conda = make_spec(home / "runs", slurm=slurm, software=["conda"])
    assert "conda.enabled = true\n" in nextflow_config(conda)
    profiled = make_spec(
        home / "runs", slurm=slurm, software=["apptainer"], profiles=["test", "apptainer"]
    )
    assert "enabled" not in nextflow_config(profiled)


def test_nextflow_config_carries_the_environments_apptainer_args(home: Path, bridges: Path) -> None:
    """T1 round 6: nf-core/hic's `hicPlotDistVsCounts` died because SLURM's `TMPDIR`
    (`/scratch/jobs/<id>`) is not in the container; the environment's `-B /scratch` reaches
    Nextflow as `apptainer.runOptions`, only where Apptainer deploys the software."""
    slurm = SlurmValues(partition="htc")
    given = make_spec(
        home / "runs", slurm=slurm, software=["apptainer"], apptainer_args="-B /scratch"
    )
    assert "apptainer.runOptions = '-B /scratch'\n" in nextflow_config(given)
    assert "runOptions" not in nextflow_config(make_spec(home / "runs", slurm=slurm))
    conda = make_spec(home / "runs", slurm=slurm, software=["conda"], apptainer_args="-B /scratch")
    assert "runOptions" not in nextflow_config(conda)
    with pytest.raises(ValueError, match="Apptainer arguments"):
        nextflow_config(make_spec(home / "runs", software=["apptainer"], apptainer_args="-B $(id)"))


def test_snakemake_default_resources_carry_constraint_and_gres(home: Path, bridges: Path) -> None:
    """#401: Snakemake's SLURM plugin reads the `constraint` and `gres` resources; each is a
    Python string literal, as the partition is, and one shell word after quoting."""
    spec = snakemake_spec(home, slurm=PLACED)
    assert run_head(spec).returncode == 0
    args = argv(spec)
    at = args.index("--default-resources")
    assert args[at + 1 : at + 5] == [
        "slurm_partition='htc'",
        "slurm_account='lab'",
        "constraint='avx512&zen4'",
        "gres='gpu:H100:1'",
    ]
    with pytest.raises(ValueError, match="not a SLURM constraint"):
        engine_args(replace(spec, slurm=SlurmValues.model_construct(constraint="a b")))


@pytest.mark.parametrize(
    ("slurm", "added"),
    [(None, ["--cores", "all"]), (SlurmValues(partition="htc"), ["--jobs", "100"])],
)
def test_snakemake_concurrency_without_a_profile(
    home: Path, bridges: Path, slurm: SlurmValues | None, added: list[str]
) -> None:
    """CR-P3T09-04: Snakemake 9 refuses to run without --cores (local) or --jobs (SLURM); with
    no workflow profile and no such option in extra_args, the head passes one."""
    spec = snakemake_spec(home, slurm=slurm)
    assert run_head(spec).returncode == 0
    args = argv(spec)
    flag = args.index(added[0])
    assert args[flag : flag + 2] == added
    if slurm is None:
        assert not {"--cores", "--jobs"} - {added[0]} & set(args)
    else:  # `--cores 8` beside `--jobs` (T11-CORES), before `--local-cores`
        assert args[-4:] == ["--cores", "8", "--local-cores", "2"] and "--jobs" in args
    if slurm is not None:  # no profile: Spectio's partition and account apply
        assert args[args.index("--default-resources") + 1] == "slurm_partition='htc'"
    last = [] if slurm is None else ["--local-cores", "2"]  # after extra_args (SEC-P3FU86A-02)
    for given in (["-j", "8"], ["--cores=2"], ["-c4"], ["--jobs", "3"]):
        args = engine_args(replace(spec, extra_args=given))
        end = len(args) - len(last)
        assert args[end:] == last and args[end - len(given) : end] == given
        assert added[0] not in args[: end - len(given)]


def test_snakemake_slurm_zero_thread_rules_run_with_one(home: Path, bridges: Path) -> None:
    """Inbox #224: sbatch refuses `--cpus-per-task 0`, so a rule that declares `threads: 0` gets
    `--set-threads <rule>=1` on SLURM, before `--cores`; the user's own value for it stands."""
    spec = snakemake_spec(home, slurm=SlurmValues(partition="htc"))
    (spec.location / "workflow" / "Snakefile").write_text(
        "rule a:\n    threads: 0\n    shell: 'true'\nrule b:\n    threads: 2\n"
        "rule c:\n    threads: 0\n"
    )
    args = engine_args(spec)
    at = args.index("--set-threads")
    assert args[at : at + 4] == ["--set-threads", "a=1", "c=1", "--cores"]
    given = engine_args(replace(spec, extra_args=["--set-threads", "a=4"]))
    assert given.count("--set-threads") == 2 and "a=1" not in given and "c=1" in given
    assert "--set-threads" not in engine_args(replace(spec, slurm=None))
    (spec.location / "workflow" / "Snakefile").write_text("rule a:\n    threads: 1\n")
    assert "--set-threads" not in engine_args(spec)


def test_snakemake_slurm_local_cores_last(home: Path, bridges: Path) -> None:
    """SEC-P3FU86A-02: `--local-cores 2` comes after `extra_args`, with a workflow profile too,
    so an earlier `--local-cores` in `extra_args` never lifts it (api §5.4)."""
    spec = snakemake_spec(home, slurm=SlurmValues(partition="htc"))
    for given, profiles in ((["--local-cores", "64"], []), (["--local-cores=64"], ["slurm"])):
        args = engine_args(replace(spec, extra_args=given, profiles=profiles))
        assert args[-2:] == ["--local-cores", "2"] and args.count("--local-cores") == 1 + (
            given[0] == "--local-cores"
        )
    assert "--local-cores" not in engine_args(snakemake_spec(home))


def test_workflow_profile_keeps_its_default_resources(home: Path, bridges: Path) -> None:
    """CR-P3T09-06: `--default-resources` on the command line would replace the profile's whole
    `default-resources` (its `runtime` here); with a profile, none is passed."""
    profile = home / "pipeline" / "profiles" / "slurm"
    profile.mkdir(parents=True)
    (profile / "config.yaml").write_text("jobs: 5\ndefault-resources:\n  runtime: 5\n")
    spec = snakemake_spec(
        home, profiles=["slurm"], slurm=SlurmValues(partition="htc", account="lab")
    )
    args = engine_args(spec)
    assert args[args.index("--workflow-profile") + 1] == str(profile)
    assert not {"--default-resources", "--jobs", "--cores"} & set(args)


SOFTWARE_FLAGS = (
    "--software-deployment-method",
    "--conda-prefix",
    "--apptainer-prefix",
    "--apptainer-args",
)


def test_snakemake_deploys_the_environment_software(home: Path, bridges: Path) -> None:
    """inbox #161: without a workflow profile, the environment's software deploys, its conda
    environments and Apptainer images under the data directory's shared cache, and its
    Apptainer arguments as one word; each flag before extra_args."""
    spec = snakemake_spec(
        home,
        software_cache=home / "data" / "cache",
        software=["conda", "apptainer"],
        apptainer_args="--bind /g,/scratch",
        extra_args=["--touch"],
    )
    args = engine_args(spec)
    at = args.index("--software-deployment-method")
    assert args[at + 1 : at + 3] == ["conda", "apptainer"]
    assert args[args.index("--conda-prefix") + 1] == str(home / "data" / "cache" / "conda")
    assert args[args.index("--apptainer-prefix") + 1] == str(home / "data" / "cache" / "apptainer")
    assert "--apptainer-args=--bind /g,/scratch" in args  # one word (CR-02)
    assert args.index("--touch") > args.index("--logger")  # before extra_args
    plain = engine_args(replace(spec, software=[], apptainer_args=""))
    assert not set(SOFTWARE_FLAGS) & set(plain)
    kept = [
        a
        for a in args
        if a
        not in (
            *SOFTWARE_FLAGS,
            "conda",
            "apptainer",
            "--apptainer-args=--bind /g,/scratch",
            str(home / "data" / "cache" / "conda"),
            str(home / "data" / "cache" / "apptainer"),
        )
    ]
    assert plain == kept


def test_snakemake_tool_caches_follow_the_software_cache(home: Path, bridges: Path) -> None:
    """inbox #161: Apptainer's layer cache defaults to the home directory; a launch that deploys
    the tool points it into the software cache, and creates each directory 0700. conda's package
    cache is the head script's own, per launch (#378), never the software cache's. A workflow
    profile owns its software: nothing is set beside it."""
    cache = home / "big" / "cache"
    spec = snakemake_spec(home, software_cache=cache, software=["apptainer", "conda"])
    env = engine_env(spec)
    assert env["APPTAINER_CACHEDIR"] == str(cache / "apptainer-cache")
    assert "CONDA_PKGS_DIRS" not in env  # the head script's own, per launch (#378)
    assert "CONDA_PKGS_DIRS" not in engine_env(replace(spec, software=["apptainer"]))
    assert "APPTAINER_CACHEDIR" not in engine_env(replace(spec, profiles=["slurm"]))
    write_launch_files(spec)
    for name in ("conda", "apptainer", "apptainer-cache"):
        assert stat.S_IMODE((cache / name).stat().st_mode) == 0o700
    assert not (cache / "conda-pkgs").exists()  # never made (#378)
    assert stat.S_IMODE(cache.stat().st_mode) == 0o700


def test_nextflow_image_cache(home: Path, bridges: Path) -> None:
    """The per-user Apptainer image cache: a Nextflow launch points Nextflow at it by both
    variable names, a spec.env value wins (applied after), and it is made 0700 at write time;
    unset, neither name is set and nothing is made. Snakemake never sees the variables."""
    cache = home / "scratch" / "me" / ".spectio" / "images"
    engine = shlex.quote(str(stub_engine(home / "bin")))
    spec = make_spec(home / "runs", engine_cmd=engine, image_cache=cache)
    env = engine_env(spec)
    assert env["NXF_SINGULARITY_CACHEDIR"] == str(cache)
    assert env["NXF_APPTAINER_CACHEDIR"] == str(cache)
    mine = engine_env(replace(spec, env={"NXF_APPTAINER_CACHEDIR": str(home / "mine")}))
    assert mine["NXF_APPTAINER_CACHEDIR"] == str(home / "mine")  # spec.env wins
    assert mine["NXF_SINGULARITY_CACHEDIR"] == str(cache)
    write_launch_files(replace(spec, image_cache=None))
    assert not cache.exists()  # unset: nothing is made
    plain = engine_env(replace(spec, image_cache=None))
    assert "NXF_SINGULARITY_CACHEDIR" not in plain and "NXF_APPTAINER_CACHEDIR" not in plain
    write_launch_files(spec)
    assert stat.S_IMODE(cache.stat().st_mode) == 0o700
    smk = engine_env(snakemake_spec(home, image_cache=cache))
    assert "NXF_SINGULARITY_CACHEDIR" not in smk and "NXF_APPTAINER_CACHEDIR" not in smk


def test_nextflow_head_prepulls_the_images_before_the_engine(home: Path, bridges: Path) -> None:
    """Before the engine starts, the head inspects the pipeline and pre-pulls its Apptainer
    images into the per-user cache one at a time, so the engine's parallel pulls no longer run
    one mksquashfs per image: the inspect line first, then prepull, both before the engine."""
    cache = home / "scratch" / "me" / ".spectio" / "images"
    engine = shlex.quote(str(stub_engine(home / "bin")))
    spec = make_spec(home / "runs", engine_cmd=engine, image_cache=cache, software=["apptainer"])
    text = render_head_script(spec)
    assert text.index("inspect -format json") < text.index("spectio.runner.prepull")
    assert text.index("spectio.runner.prepull") < text.index("-work-dir")  # before the engine
    for profiles in (["apptainer"], ["singularity"]):  # a profile asks for Apptainer too
        spec = make_spec(home / "runs", engine_cmd=engine, image_cache=cache, profiles=profiles)
        assert "spectio.runner.prepull" in render_head_script(spec)


def test_the_inspect_keeps_its_events_apart_and_the_registry_is_read(
    home: Path, bridges: Path
) -> None:
    """The bridge's onFlowComplete in `events/` would end the run as succeeded before the
    engine ran, so the inspection spools to `inspect-events`; and `inspect` names `biocontainers/x`
    without the registry the engine adds, so `config -flat` (profiles and script only) writes it
    for the pre-pull (T1 round 5)."""
    cache = home / "scratch" / "me" / ".spectio" / "images"
    engine = shlex.quote(str(stub_engine(home / "bin")))
    spec = make_spec(
        home / "runs", engine_cmd=engine, image_cache=cache, profiles=["test", "apptainer"]
    )
    lines = render_head_script(spec).splitlines()
    inspect = next(line for line in lines if "inspect -format json" in line)
    assert inspect.lstrip().startswith("SPECTIO_SPOOL_DIR=")
    assert "/.spectio/inspect-events " in inspect and "/.spectio/events" not in inspect
    flat = next(line for line in lines if " config -flat " in line)
    assert "-profile test,apptainer" in flat and "-c " not in flat and "-params-file" not in flat
    assert "/.spectio/config.flat" in flat.split(" > ")[1]
    prepull = next(line for line in lines if "spectio.runner.prepull" in line)
    assert "/.spectio/inspect.json" in prepull and "/.spectio/config.flat" in prepull


def test_a_slurm_launch_pulls_its_images_in_one_job(home: Path, bridges: Path) -> None:
    """On a SLURM environment the pre-pull is one job on a compute node (inbox #213, option C):
    named after the run, 4 CPUs, 8 GB, the environment's account and partition, its time limit
    capped at 4 h, never its gres; elsewhere the pull stays on the head."""
    cache = home / "scratch" / "me" / ".spectio" / "images"
    engine = shlex.quote(str(stub_engine(home / "bin")))
    slurm = SlurmValues(partition="htc", account="lab", time_min=1440, gres="gpu:1")
    spec = make_spec(
        home / "runs", engine_cmd=engine, image_cache=cache, software=["apptainer"], slurm=slurm
    )
    line = next(x for x in render_head_script(spec).splitlines() if "runner.prepull" in x)
    words = shlex.split(line)
    job = words[words.index("--job") : words.index("--")]
    assert job[1].endswith("/.spectio/pull.out") and job[2] == f"spectio-pull-{spec.run_id}"
    assert job[3:] == [
        "--cpus-per-task=4",
        "--mem=8G",
        "--time=480",
        "--account=lab",
        "--partition=htc",
    ]
    assert words[words.index("--") + 1].endswith("/.spectio/inspect.json")
    short = replace(spec, slurm=SlurmValues(time_min=30))
    assert " --time=30 --" in render_head_script(short)
    local = replace(spec, slurm=None)
    assert "--job" not in render_head_script(local)


def test_head_prepulls_only_a_nextflow_launch_with_apptainer_and_a_cache(
    home: Path, bridges: Path
) -> None:
    """No pre-pull without a per-user image cache, without Apptainer (a profile named neither
    apptainer nor singularity), for a Resume or a module run; a Snakemake launch pulls its
    images one at a time in its own process already."""
    cache = home / "scratch" / "me" / ".spectio" / "images"
    engine = shlex.quote(str(stub_engine(home / "bin")))
    assert "spectio.runner.prepull" not in render_head_script(
        make_spec(home / "runs", engine_cmd=engine, software=["apptainer"])  # no image cache
    )
    assert "spectio.runner.prepull" not in render_head_script(
        make_spec(home / "runs", engine_cmd=engine, image_cache=cache, profiles=["standard"])
    )
    assert "spectio.runner.prepull" not in render_head_script(
        resume_spec(home, engine_cmd=engine, image_cache=cache, software=["apptainer"])
    )
    assert "spectio.runner.prepull" not in render_head_script(
        make_spec(  # a module run has no pipeline directory to inspect
            home / "runs",
            engine_cmd=engine,
            image_cache=cache,
            software=["apptainer"],
            location=Path("nf-core/fastqc"),
            target=REGISTRY_MODULE,
        )
    )
    assert "spectio.runner.prepull" not in render_head_script(
        snakemake_spec(home, image_cache=cache, software=["apptainer"])
    )


def test_snakemake_apptainer_prefix_uses_the_image_cache(home: Path, bridges: Path) -> None:
    """The per-user Apptainer image cache: a Snakemake launch that deploys Apptainer points
    `--apptainer-prefix` at it (the conda prefix stays under the software cache), never doubles
    the user's own flag, and makes it 0700 only when Apptainer is deployed without a profile;
    unset keeps the software cache's `apptainer` directory."""
    cache = home / "scratch" / "me" / ".spectio" / "images"
    software = home / "data" / "cache"
    spec = snakemake_spec(
        home, software_cache=software, image_cache=cache, software=["conda", "apptainer"]
    )
    args = engine_args(spec)
    assert args[args.index("--apptainer-prefix") + 1] == str(cache)
    assert args[args.index("--conda-prefix") + 1] == str(software / "conda")
    old = engine_args(replace(spec, image_cache=None))
    assert old[old.index("--apptainer-prefix") + 1] == str(software / "apptainer")
    given = engine_args(replace(spec, extra_args=["--apptainer-prefix", "/my/img"]))
    assert given[given.index("--apptainer-prefix") + 1] == "/my/img"  # never doubled
    write_launch_files(spec)
    assert stat.S_IMODE(cache.stat().st_mode) == 0o700
    # no Apptainer deployed, or a workflow profile owns the software: nothing is made (CR-02)
    other = home / "elsewhere" / "images"
    write_launch_files(replace(spec, image_cache=other, software=["conda"]))
    write_launch_files(replace(spec, image_cache=other, profiles=["slurm"]))
    assert not other.exists()


CONDA_PKGS_STUB = """#!/bin/bash
printf '%s\\0' "$@" > argv.out
export -p > env.out
exit 7  # the head must keep the engine's exit status once the cache is removed (#378)
"""


def test_snakemake_conda_pkgs_dir_is_per_launch_and_removed(
    home: Path, bridges: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#378: conda's package downloads into a directory on the shared software cache come back
    empty and fail their checksum, while an environment built from a prefix there works; so the
    head makes a fresh private directory on the node's local storage, one per launch, and removes
    it once the engine has ended, keeping the engine's exit status as its own."""
    local = tmp_path / "node-local"  # stands for /tmp; TMPDIR (the test's own) is not used
    local.mkdir()
    assert headscript.CONDA_PKGS_BASE == "/tmp"  # noqa: S108
    monkeypatch.setattr(headscript, "CONDA_PKGS_BASE", str(local))
    monkeypatch.setenv("TMPDIR", str(tmp_path / "shared-scratch"))  # a profile's, ignored
    spec = snakemake_spec(home, software_cache=home / "cache", software=["conda"])
    stub_engine(home / "bin", CONDA_PKGS_STUB)
    text = render_head_script(spec)
    # like rm and timeout: the login profile's PATH may hold no mktemp
    mktemp = f"{shutil.which('mktemp') or 'mktemp'} -d {local}/spectio-conda.XXXXXX"
    assert mktemp in text and "${TMPDIR" not in text
    # after the PYTHONPATH export, before the rule listing
    assert text.index("export PYTHONPATH=") < text.index(mktemp) < text.index("--list-rules")
    assert "trap spectio_rm_pkgs EXIT" in text  # removed on every exit, early ones too
    assert run_head(spec).returncode == 7  # the engine's status, never the removal's
    where = Path(exported(spec)["CONDA_PKGS_DIRS"])
    assert where.parent == local and where.name.startswith("spectio-conda.")
    assert not where.exists()  # removed when the engine ended
    # CR-378-01: a cancel before the engine starts exits early and still removes it
    head = write_launch_files(spec)
    (spec.launch_dir / ".spectio" / "cancel").write_text("")
    early = subprocess.run([BASH, str(head)], capture_output=True, text=True, timeout=60)
    assert early.returncode == 143
    assert not list(local.glob("spectio-conda.*"))
    # no conda deployed, or a workflow profile: the head makes no directory
    assert "mktemp" not in render_head_script(replace(spec, software=["apptainer"]))
    assert "mktemp" not in render_head_script(replace(spec, profiles=["slurm"]))


def test_snakemake_conda_pkgs_dirs_given_by_the_user_wins(home: Path, bridges: Path) -> None:
    """#378: a CONDA_PKGS_DIRS in the environment's env is the user's own: the head makes no
    directory and removes none; the engine runs with the user's value."""
    given = str(home / "my-pkgs")
    spec = snakemake_spec(
        home, software_cache=home / "cache", software=["conda"], env={"CONDA_PKGS_DIRS": given}
    )
    text = render_head_script(spec)
    assert "mktemp" not in text and "spectio_rm_pkgs" not in text
    assert run_head(spec).returncode == 0
    assert exported(spec)["CONDA_PKGS_DIRS"] == given


def test_snakemake_condarc_points_defaults_at_conda_forge(home: Path, bridges: Path) -> None:
    """#232 (a): a login node may not reach `repo.anaconda.com`, which an environment file that
    lists `defaults` makes conda read; the head writes a condarc under the run's `.spectio/` whose
    `default_channels` is conda-forge and exports it before the pre-build, so jobs inherit it."""
    spec = snakemake_spec(home, software_cache=home / "cache", software=["conda"])
    stub_engine(home / "bin", CONDA_PKGS_STUB)
    text = render_head_script(spec)
    # before the pre-build and the engine
    assert text.index("export CONDARC=") < text.index("--conda-create-envs-only")
    assert run_head(spec).returncode == 7
    rc = spec.launch_dir / ".spectio" / "condarc"
    assert exported(spec)["CONDARC"] == str(rc)
    assert rc.read_text() == "default_channels:\n  - https://conda.anaconda.org/conda-forge\n"
    # no conda deployed, a workflow profile, or a CONDARC of the user's own: none is written
    assert "CONDARC" not in render_head_script(replace(spec, software=["apptainer"]))
    assert "CONDARC" not in render_head_script(replace(spec, profiles=["slurm"]))
    given = replace(spec, env={"CONDARC": str(home / "my-condarc")})
    assert "export CONDARC=" not in render_head_script(given)
    assert run_head(given).returncode == 7
    assert exported(given)["CONDARC"] == str(home / "my-condarc")


PREBUILD_STUB = """#!/bin/bash
printf '%s\\0' "$@" >> calls.out; printf '\\n' >> calls.out
case " $* " in *" --conda-create-envs-only "*) exit 5;; esac
exit 0
"""


def test_snakemake_conda_prebuild_runs_before_the_engine_and_may_fail(
    home: Path, bridges: Path
) -> None:
    """Inbox #230 (a): a conda launch builds its environments in the head, with the engine's own
    prefix, before the engine starts; a failed build is logged and the engine runs anyway."""
    spec = snakemake_spec(home, software_cache=home / "cache", software=["conda"])
    stub_engine(home / "bin", PREBUILD_STUB)
    text = render_head_script(spec)
    assert text.index("--list-rules") < text.index("--conda-create-envs-only")
    assert text.index("--conda-create-envs-only") < text.index("--logger")  # before the engine
    result = run_head(spec)
    assert result.returncode == 0  # the engine's status, not the failed build's
    assert "--conda-create-envs-only failed" in result.stdout
    calls = [
        c.split("\0")[:-1] for c in (spec.launch_dir / "calls.out").read_text().split("\n")[:-1]
    ]
    assert [c for c in calls if "--list-rules" in c]
    (build,) = [c for c in calls if "--conda-create-envs-only" in c]
    assert build[build.index("--conda-prefix") + 1] == str(home / "cache" / "conda")
    assert build[build.index("--software-deployment-method") + 1] == "conda"
    engine = [c for c in calls if "--logger" in c]
    assert len(engine) == 1 and "--conda-create-envs-only" not in engine[0]
    assert calls.index(build) < calls.index(engine[0])


def test_snakemake_conda_prebuild_cores_match_the_launch(home: Path, bridges: Path) -> None:
    """Round 12 rows 102 and 110: the pre-build carries the launch's `--cores` (SLURM default,
    a local cap, else `all`), unless the user's extra_args set the concurrency themselves."""
    from spectio.runner.headscript import _conda_prebuild_args

    def cores(**kw: object) -> list[str]:
        args = _conda_prebuild_args(snakemake_spec(home, software=["conda"], **kw))
        assert args is not None and args[-1] == "--conda-create-envs-only"
        return [args[i + 1] for i, a in enumerate(args) if a == "--cores"]

    assert cores() == ["all"]
    assert cores(local=LocalValues(cpus=4)) == ["4"]
    assert cores(slurm=SlurmValues(partition="htc")) == ["8"]
    assert cores(extra_args=["--cores", "2"]) == ["2"]  # the user's alone, not doubled
    assert cores(extra_args=["--jobs", "3"]) == []


def test_snakemake_conda_prebuild_only_for_a_conda_launch(home: Path, bridges: Path) -> None:
    """Inbox #230: no build step without conda (Apptainer only, nothing deployed), beside a
    workflow profile, or for Nextflow; `--use-conda` or a method list in extra_args counts."""

    def has(**kw: object) -> bool:
        return "--conda-create-envs-only" in render_head_script(snakemake_spec(home, **kw))

    cache = home / "cache"
    assert has(software_cache=cache, software=["conda"])
    assert has(software_cache=cache, software=["conda", "apptainer"])
    assert has(extra_args=["--use-conda"])
    assert has(extra_args=["--software-deployment-method", "conda", "--cores", "1"])
    assert has(extra_args=["--software-deployment-method=conda"])
    assert not has(software_cache=cache, software=["apptainer"])
    assert not has()
    assert not has(software_cache=cache, software=["conda"], profiles=["slurm"])
    # the user's own method list replaces Spectio's: apptainer only, so no environments to build
    assert not has(software=["conda"], extra_args=["--software-deployment-method", "apptainer"])
    nextflow = make_spec(home / "nf", software=["conda"])
    assert "--conda-create-envs-only" not in render_head_script(nextflow)


def test_snakemake_software_cache_chosen_by_the_user_keeps_its_mode(
    home: Path, bridges: Path
) -> None:
    """CR-01: a cache directory that exists keeps its mode (a shared one stays shared, one the
    user does not own is not chmod-ed); beside a workflow profile nothing is created (CR-02)."""
    cache = home / "group" / "cache"
    cache.mkdir(parents=True, mode=0o755)
    cache.chmod(0o2775)
    write_launch_files(snakemake_spec(home, software_cache=cache, software=["conda"]))
    assert stat.S_IMODE(cache.stat().st_mode) == 0o2775
    assert stat.S_IMODE((cache / "conda").stat().st_mode) == 0o700
    other = home / "other" / "cache"
    spec = snakemake_spec(home, software_cache=other, software=["conda"], profiles=["slurm"])
    write_launch_files(spec)
    assert not other.exists()


def test_snakemake_software_flags_parse_as_snakemake_reads_them(home: Path, bridges: Path) -> None:
    """CR-02, CR-03: an Apptainer value starting with `-` stays one word, and the method's
    values end at a flag Spectio always writes, even when extra_args starts with a target."""
    spec = snakemake_spec(
        home,
        software_cache=None,
        software=["conda", "apptainer"],
        apptainer_args="--nv",
        extra_args=["all"],
    )
    args = engine_args(spec)
    at = args.index("--software-deployment-method")
    assert args[at + 1 : at + 4] == ["conda", "apptainer", "--apptainer-args=--nv"]
    bare = engine_args(replace(spec, apptainer_args=""))
    at = bare.index("--software-deployment-method")
    assert bare[at + 1 : at + 4] == ["conda", "apptainer", "--logger"]


def test_snakemake_software_without_a_data_dir_keeps_its_method(home: Path, bridges: Path) -> None:
    """No data directory (a spec built by hand): the methods are still asked for, and the
    Apptainer arguments given; no prefix can be named."""
    spec = snakemake_spec(home, software=["conda"], apptainer_args="--bind /g")
    args = engine_args(spec)
    assert args[args.index("--software-deployment-method") + 1] == "conda"
    assert "--apptainer-args=--bind /g" in args
    assert "--conda-prefix" not in args and "--apptainer-prefix" not in args


@pytest.mark.parametrize("given", [["slurm"], []])
def test_snakemake_profile_owns_the_software(home: Path, bridges: Path, given: list[str]) -> None:
    """A workflow profile owns the software settings, as it owns the resources: no flag is
    passed beside it."""
    spec = snakemake_spec(
        home,
        profiles=given,
        software_cache=home / "data" / "cache",
        software=["conda", "apptainer"],
    )
    args = engine_args(spec)
    assert bool(set(SOFTWARE_FLAGS) & set(args)) == (not given)  # flags iff no profile


@pytest.mark.parametrize(
    ("given", "flag", "value"),
    [
        (["--software-deployment-method=conda"], "--software-deployment-method", "=conda"),
        (["--conda-prefix", "/my/conda"], "--conda-prefix", "/my/conda"),
        (["--conda-prefix=/my/conda"], "--conda-prefix", "=/my/conda"),
        (["--apptainer-prefix", "/my/img"], "--apptainer-prefix", "/my/img"),
        (["--apptainer-args", "--bind /mine"], "--apptainer-args", "--bind /mine"),
    ],
)
def test_snakemake_software_flag_not_doubled(
    home: Path,
    bridges: Path,
    given: list[str],
    flag: str,
    value: str,
) -> None:
    """A flag the user already gives in extra_args is never doubled, as with
    `--slurm-status-command`: theirs stays, Spectio's is not added."""
    spec = snakemake_spec(
        home,
        software_cache=home / "data" / "cache",
        software=["conda", "apptainer"],
        apptainer_args="--bind /g",
        extra_args=given,
    )
    args = engine_args(spec)
    assert sum(1 for a in args if a == flag or a.startswith(flag + "=")) == 1
    if value.startswith("="):  # the user's own attached form, kept whole
        assert given[0] in args
    else:
        assert args[args.index(flag) + 1] == value


def test_snakemake_software_refuses_an_unknown_tool(home: Path, bridges: Path) -> None:
    """The software names are checked again where they are used, as the SLURM names are."""
    spec = snakemake_spec(home, software=["npm"])
    with pytest.raises(ValueError, match="conda, apptainer"):
        engine_args(spec)
    with pytest.raises(ValueError, match="twice"):
        engine_args(replace(spec, software=["conda", "conda"]))


def _pipeline_with_config(home: Path) -> Path:
    config = home / "pipeline" / "config"
    config.mkdir(parents=True, exist_ok=True)
    (config / "config.yaml").write_text("outdir: results\n")
    return config


def test_snakemake_pipeline_config_is_copied(home: Path, bridges: Path) -> None:
    """inbox #161: the pipeline's `config/` is copied into the launch directory, so
    `configfile: "config/config.yaml"` and `config/samples.tsv` resolve as they do from the
    repository root. A symbolic link is never followed, and a file over 10 MiB is skipped."""
    config = _pipeline_with_config(home)
    (config / "samples.tsv").write_text("sample\nA\n")
    (config / "link.yaml").symlink_to("/etc/hosts")
    (config / "big.tsv").write_bytes(b"x" * (10 * 1024 * 1024 + 1))
    spec = snakemake_spec(home)
    assert run_head(spec).returncode == 0
    copied = spec.launch_dir / "config"
    assert (copied / "config.yaml").read_text() == "outdir: results\n"
    assert (copied / "samples.tsv").read_text() == "sample\nA\n"
    assert not (copied / "link.yaml").exists() and not (copied / "link.yaml").is_symlink()
    assert not (copied / "big.tsv").exists()


def test_snakemake_pipeline_config_symlink_or_fifo_not_copied(home: Path, bridges: Path) -> None:
    """SEC-362-02, -03: a `config` that is a symbolic link is not followed, and a FIFO inside
    is skipped rather than failing the copy."""
    config = _pipeline_with_config(home)
    os.mkfifo(config / "pipe")
    spec = snakemake_spec(home)
    assert run_head(spec).returncode == 0
    assert (spec.engine_dir / "config" / "config.yaml").exists()
    assert not (spec.engine_dir / "config" / "pipe").exists()

    elsewhere = home / "elsewhere"
    shutil.rmtree(config)
    shutil.copytree(spec.engine_dir / "config", elsewhere)
    config.symlink_to(elsewhere)
    shutil.rmtree(spec.engine_dir / "config")
    assert run_head(spec).returncode == 0
    assert not (spec.engine_dir / "config").exists()


def test_snakemake_pipeline_config_over_the_limit_leaves_nothing(
    home: Path, bridges: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """CR-07: a copy stopped at the limit removes what it wrote, so a Resume never keeps a
    partial config/."""
    from spectio.runner import headscript

    config = _pipeline_with_config(home)
    for i in range(3):
        (config / f"t{i}.tsv").write_text("x\n")
    monkeypatch.setattr(headscript, "MAX_CONFIG_ENTRIES", 2)
    spec = snakemake_spec(home)
    with pytest.raises(ValueError, match="config/"):
        headscript.write_launch_files(spec)
    assert not (spec.engine_dir / "config").exists()


def test_snakemake_pipeline_config_copied_once(home: Path, bridges: Path) -> None:
    """A launch directory that has `config/` keeps its copy: writing the launch files again
    copies nothing, so the pipeline's later edit never changes a running launch's config."""
    config = _pipeline_with_config(home)
    spec = snakemake_spec(home)
    assert write_launch_files(spec).is_file()
    (config / "config.yaml").write_text("outdir: changed\n")
    assert write_launch_files(replace(spec, launch_n=2)).is_file()
    assert (spec.launch_dir / "config" / "config.yaml").read_text() == "outdir: results\n"


def test_snakemake_pipeline_config_on_a_resume(home: Path, bridges: Path) -> None:
    """The engine of a Resume runs in the parent's launch directory: the copy already there is
    kept; a parent launched before the feature had none, and gets the pipeline's copy."""
    config = _pipeline_with_config(home)
    child = resume_spec(home, "snakemake")
    assert child.resume_of is not None
    parent_config = child.resume_of.launch_dir / "config" / "config.yaml"
    parent_config.parent.mkdir()  # the parent launch copied it, as the feature does
    parent_config.write_text("outdir: results\n")
    (config / "config.yaml").write_text("outdir: changed\n")
    assert write_launch_files(child).is_file()
    assert parent_config.read_text() == "outdir: results\n"  # kept, never taken over
    grandchild = resume_spec(home, "snakemake", launch_n=3)
    parent_config.unlink()
    parent_config.parent.rmdir()  # a parent launched before the feature: no config yet
    assert write_launch_files(grandchild).is_file()
    assert parent_config.read_text() == "outdir: changed\n"  # the pipeline's current one


def test_snakemake_pipeline_root_is_linked(home: Path, bridges: Path) -> None:
    """#367: the pipeline's top-level files and directories are linked into the launch
    directory, so `open("VERSION")` and `workflow/data/x.bed.gz` resolve as they do from the
    repository root; `.git`, `.snakemake`, `config` and the output directories are not."""
    _pipeline_with_config(home)
    location = home / "pipeline"
    (location / "VERSION").write_text("1.2.3\n")
    (location / "workflow" / "data").mkdir(parents=True)
    (location / "workflow" / "data" / "x.bed.gz").write_text("")
    for name in (".git", ".snakemake", "results", "resources", "logs", "benchmarks", ".nextflow"):
        (location / name).mkdir()
    (location / ".spectio-launch.lock").write_text("")  # Spectio's own name (SEC-367-02)
    spec = snakemake_spec(home)
    assert run_head(spec).returncode == 0
    version = spec.engine_dir / "VERSION"
    assert version.is_symlink() and version.read_text() == "1.2.3\n"
    data = spec.engine_dir / "workflow" / "data" / "x.bed.gz"
    assert (spec.engine_dir / "workflow").is_symlink() and data.read_text() == ""
    for name in (".git", ".snakemake", "results", "resources", "logs", "benchmarks", ".nextflow"):
        assert not (spec.engine_dir / name).exists()
    assert not (spec.engine_dir / ".spectio-launch.lock").is_symlink()
    assert not (spec.engine_dir / "config").is_symlink()  # copied, never linked
    assert (spec.engine_dir / "config" / "config.yaml").read_text() == "outdir: results\n"


def test_snakemake_pipeline_root_link_keeps_an_existing_name(home: Path, bridges: Path) -> None:
    """#367: a name the launch directory has already is kept, a dangling link included: a
    Resume keeps what it has."""
    (home / "pipeline").mkdir()
    (home / "pipeline" / "VERSION").write_text("new\n")
    spec = snakemake_spec(home)
    kept = spec.engine_dir / "VERSION"
    kept.write_text("kept\n")
    dangling = spec.engine_dir / "workflow"  # a link left by an earlier launch
    dangling.symlink_to(home / "gone")
    assert run_head(spec).returncode == 0
    assert kept.read_text() == "kept\n" and not kept.is_symlink()
    assert dangling.is_symlink() and not dangling.exists()  # dangling, never replaced


def test_snakemake_pipeline_root_symlink_not_linked(home: Path, bridges: Path) -> None:
    """#367: a symbolic link at the pipeline's top level is skipped, as links, FIFOs and
    sockets are never linked."""
    location = home / "pipeline"
    location.mkdir()
    (location / "VERSION").write_text("1.2.3\n")
    elsewhere = home / "elsewhere"
    elsewhere.mkdir()
    (elsewhere / "notes.md").write_text("x\n")
    (location / "docs").symlink_to(elsewhere)
    spec = snakemake_spec(home)
    assert run_head(spec).returncode == 0
    docs = spec.engine_dir / "docs"
    assert not docs.is_symlink() and not docs.exists()
    assert (spec.engine_dir / "VERSION").is_symlink()


def test_snakemake_pipeline_root_link_stops_at_the_limit(
    home: Path, bridges: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#367: past MAX_ROOT_LINKS entries the linking stops, and the launch still happens."""
    from spectio.runner import headscript

    (home / "pipeline").mkdir()
    for i in range(3):
        (home / "pipeline" / f"file{i}.txt").write_text("x\n")
    monkeypatch.setattr(headscript, "MAX_ROOT_LINKS", 2)
    spec = snakemake_spec(home)
    assert run_head(spec).returncode == 0
    linked = [e for e in spec.engine_dir.iterdir() if e.is_symlink()]
    assert len(linked) == 2


def test_nextflow_copies_no_pipeline_config(home: Path, bridges: Path) -> None:
    _pipeline_with_config(home)
    spec = make_spec(
        home / "runs",
        engine_cmd=shlex.quote(str(stub_engine(home / "bin"))),
        location=home / "pipeline",
    )
    assert run_head(spec).returncode == 0
    assert not (spec.launch_dir / "config").exists()


def test_pythonpath_prepended_to_the_login_profiles(home: Path, bridges: Path) -> None:
    """CR-P3T09-05: a PYTHONPATH the login profile (or a module) sets is kept, after pylib."""
    with (home / ".bash_profile").open("a") as f:
        f.write("export PYTHONPATH=/x\n")
    spec = snakemake_spec(home)
    assert run_head(spec).returncode == 0
    pylib = spec.launch_dir / ".spectio" / "pylib"
    assert exported(spec)["PYTHONPATH"] == f"{pylib}:/x"


@pytest.mark.parametrize(
    ("field", "value"), [("run_id", "run_x\ntouch /tmp/p"), ("run_id", "x"), ("launch_n", 0)]
)
def test_head_script_refuses_a_bad_run_id(
    home: Path, bridges: Path, field: str, value: object
) -> None:
    """CR-P3T09-10, SEC-P3T09-07: the run ID and launch number go into a comment of head.sh."""
    with pytest.raises(ValueError, match=r"run ID|launch number"):
        render_head_script(make_spec(home / "runs", "nextflow", **{field: value}))


@pytest.mark.parametrize("profile", ["../x", "a,b", "", "-x"])
def test_profile_names_refused(home: Path, bridges: Path, profile: str) -> None:
    with pytest.raises(ValueError, match="profile"):
        render_head_script(make_spec(home / "runs", profiles=[profile]))


def test_head_env_cleared(
    home: Path, bridges: Path, login: Callable[..., None], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SPECTIO_SERVER_X", "1")
    monkeypatch.setenv("NXF_DEBUG", "3")
    login_dir = home / "loginbin"
    login_dir.mkdir()
    login(login_dir)
    engine = stub_engine(home / "bin")
    spec = make_spec(home / "runs", engine_cmd=shlex.quote(str(engine)))
    assert run_head(spec).returncode == 0
    env = exported(spec)
    assert "SPECTIO_SERVER_X" not in env and "NXF_DEBUG" not in env
    assert env["HOME"] == str(home)
    assert env["PATH"] == str(login_dir)  # the login shell's


def test_engine_missing_and_too_old(home: Path, login: Callable[..., None]) -> None:
    with pytest.raises(EngineMissing) as missing:
        check_engine("nextflow")
    assert missing.value.class_ == "engine_missing"
    assert "nextflow" in str(missing.value)
    old = home / "old"
    stub_engine(old, '#!/bin/sh\necho "      version 24.10.0 build 5928"\n').rename(
        old / "nextflow"
    )
    login(old)
    with pytest.raises(EngineTooOld) as too_old:
        check_engine("nextflow")
    assert too_old.value.class_ == "engine_version"
    assert str(old / "nextflow") in str(too_old.value) and "24.10.0" in str(too_old.value)
    broken = home / "broken"
    with pytest.raises(EngineMissing, match="exited 127"):
        check_engine("snakemake", shlex.quote(str(broken)))
    info = check_engine("snakemake", shlex.quote(str(stub_engine(home / "bin"))))
    assert info.version == "9.27.1"


def test_login_timeout_from_the_environment(
    home: Path, login: Callable[..., None], monkeypatch: pytest.MonkeyPatch
) -> None:
    """T1 review §12: SPECTIO_LOGIN_SHELL_TIMEOUT overrides TIMEOUT_S, for a login profile
    that calls `squeue`/`sinfo` and can take a minute when the scheduler is overloaded."""
    login(Path("/usr/bin"), Path("/bin"))
    monkeypatch.setenv("SPECTIO_LOGIN_SHELL_TIMEOUT", "1")
    started = time.monotonic()
    done = loginshell.run_login("sleep 30")
    assert done.returncode == 124 and "timed out after 1" in done.stderr
    assert time.monotonic() - started < 15
    for bad in ("nope", "0", "-1", ""):
        monkeypatch.setenv("SPECTIO_LOGIN_SHELL_TIMEOUT", bad)
        assert loginshell.timeout_s() == loginshell.TIMEOUT_S


def test_engine_version_check_retries_a_timeout(
    home: Path, login: Callable[..., None], monkeypatch: pytest.MonkeyPatch
) -> None:
    """T1 review §12: the version check is retried once when the login shell times out, so a
    profile that misses the 30 s once (a loaded slurmctld) does not fail the launch."""
    monkeypatch.setenv("SPECTIO_LOGIN_SHELL_TIMEOUT", "1")
    counter = home / "counted"
    sleep = shutil.which("sleep") or "/bin/sleep"  # the login PATH holds the stub only
    body = f"#!/bin/bash\n[ -f {shlex.quote(str(counter))} ] && {{ echo 9.27.1; exit 0; }}\n"
    body += f": > {shlex.quote(str(counter))}\n{shlex.quote(sleep)} 5\n"
    engine = stub_engine(home / "slow", body)
    login(home / "slow")
    info = check_engine("snakemake", shlex.quote(str(engine)))
    assert info.version == "9.27.1"


def test_engine_version_check_stops_after_one_retry(
    home: Path, login: Callable[..., None], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A login shell that times out twice is still missing: one retry, not a loop."""
    monkeypatch.setenv("SPECTIO_LOGIN_SHELL_TIMEOUT", "1")
    sleep = shutil.which("sleep") or "/bin/sleep"
    engine = stub_engine(home / "slow", f"#!/bin/bash\n{shlex.quote(sleep)} 30\n")
    login(home / "slow")
    with pytest.raises(EngineMissing, match="exited 124"):
        check_engine("snakemake", shlex.quote(str(engine)))


def test_unpack_is_idempotent(home: Path, bridges: Path) -> None:
    env = {"NXF_HOME": str(home / "nxf")}
    copy = unpack_nf_spectio(env)
    assert copy == home / "nxf" / "plugins" / "nf-spectio-0.0.1"
    manifest = copy / "classes" / "META-INF" / "MANIFEST.MF"
    manifest.write_text("kept")
    assert unpack_nf_spectio(env) == copy
    assert manifest.read_text() == "kept"  # an existing copy is never replaced
    assert unpack_nf_spectio({**env, "NXF_PLUGINS_DIR": str(home / "pd")}).parent == home / "pd"


def test_plugins_dir_is_absolute(home: Path) -> None:
    """SEC-P3T09-05: `~` is expanded, and a relative directory, which the server and the head
    (in the launch directory) would read differently, is refused."""
    copy = "nf-spectio-0.0.1"
    assert nf_plugin_copy({"NXF_PLUGINS_DIR": "~/p"}) == home / "p" / copy
    assert nf_plugin_copy({"NXF_HOME": "~/n"}) == home / "n" / "plugins" / copy
    for env in ({"NXF_HOME": "nxf"}, {"NXF_PLUGINS_DIR": "p"}):
        with pytest.raises(ValueError, match="absolute"):
            nf_plugin_copy(env)


@pytest.mark.parametrize("planted", ["symlink", "group-writable", "file"])
def test_unpack_refuses_an_untrusted_copy(home: Path, bridges: Path, planted: str) -> None:
    """SEC-P3T09-06: an existing nf-spectio copy is kept only if it is a real directory of the
    user's that group and others cannot write; every head loads it."""
    plugins = home / "nxf" / "plugins"
    plugins.mkdir(parents=True)
    copy = plugins / "nf-spectio-0.0.1"
    if planted == "symlink":
        (home / "elsewhere").mkdir()
        copy.symlink_to(home / "elsewhere")
    elif planted == "group-writable":
        copy.mkdir()
        copy.chmod(0o775)
    else:
        copy.write_text("")
    with pytest.raises(PermissionError, match=r"nf-spectio-0\.0\.1"):
        unpack_nf_spectio({"NXF_HOME": str(home / "nxf")})


def test_unpack_private_under_umask_002(home: Path, bridges: Path) -> None:
    """CR-P3T09-R5-01, SEC-P3T09-R5-01: under umask 002, from a bridge copy at 0775 with a file
    at 0664, the unpacked copy has no group or other write bit, so the next call keeps it."""
    source = bridges / "nf-spectio-0.0.1"
    for path in (source, *source.rglob("*")):
        path.chmod(0o775 if path.is_dir() else 0o664)
    env = {"NXF_HOME": str(home / "nxf")}
    old = os.umask(0o002)
    try:
        copy = unpack_nf_spectio(env)
        assert unpack_nf_spectio(env) == copy
    finally:
        os.umask(old)
    for path in (copy, *copy.rglob("*")):
        assert not os.lstat(path).st_mode & 0o022, path
    assert stat.S_IMODE(os.lstat(copy.parent).st_mode) == 0o700  # made new here


def test_unpack_refuses_a_symlink_in_the_bridge(home: Path, bridges: Path) -> None:
    """CR-P3T09-R5-01: the bundled copy holds no symlink; one is refused, not copied."""
    (bridges / "nf-spectio-0.0.1" / "link").symlink_to("/etc")
    with pytest.raises(PermissionError, match="symlink"):
        unpack_nf_spectio({"NXF_HOME": str(home / "nxf")})
    assert not (home / "nxf" / "plugins" / "nf-spectio-0.0.1").exists()


def test_login_timeout_bounded_by_a_detached_child(
    home: Path, login: Callable[..., None], monkeypatch: pytest.MonkeyPatch
) -> None:
    """SEC-P3T09-R5-04: a child that left the group and holds the pipes (`setsid sleep 600 &`
    in the login profile) does not hold run_login past its timeout and a short wait."""
    monkeypatch.setattr(loginshell, "TIMEOUT_S", 1)
    login(Path("/usr/bin"), Path("/bin"))
    pid_file = home / "detached.pid"
    with (home / ".bash_profile").open("a") as f:
        f.write(f"setsid sleep 600 & echo $! > {shlex.quote(str(pid_file))}\n")
    started = time.monotonic()
    try:
        done = loginshell.run_login("sleep 30")
        assert done.returncode == 124
        assert time.monotonic() - started < 15
    finally:
        with contextlib.suppress(OSError, ValueError):
            os.kill(int(pid_file.read_text()), signal.SIGKILL)


def test_login_timeout_kills_the_group(
    home: Path, login: Callable[..., None], monkeypatch: pytest.MonkeyPatch
) -> None:
    """SEC-P3T08-04: a timed-out command leaves nothing running."""
    monkeypatch.setattr(loginshell, "TIMEOUT_S", 1)
    pid_file = home / "pid"
    login(Path("/usr/bin"), Path("/bin"))
    done = loginshell.run_login(f"sleep 30 & echo $! > {shlex.quote(str(pid_file))}; wait")
    assert done.returncode == 124
    pid = int(pid_file.read_text())
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        try:
            state = Path(f"/proc/{pid}/stat").read_text().rsplit(") ", 1)[1][0]
        except (FileNotFoundError, ProcessLookupError):
            # Gone: reaped before the open (ENOENT) or between the open and the read (ESRCH).
            return
        if state == "Z":
            return
        time.sleep(0.05)
    pytest.fail(f"sleep {pid} still runs after the timeout")


def test_login_output_capped(home: Path, login: Callable[..., None]) -> None:
    """CR-161S-02, SEC-161S-06: past `max_bytes` of output the command's group is killed."""
    login(Path("/usr/bin"), Path("/bin"))
    started = time.monotonic()
    done = loginshell.run_login("yes", max_bytes=1000)
    assert done.returncode == 125 and "larger than 1000 bytes" in done.stderr
    assert len(done.stdout) <= 1000 and time.monotonic() - started < 15
    assert loginshell.run_login("echo hi", max_bytes=1000).stdout == "hi\n"


@pytest.mark.engines
def test_nfcore_style_pins_kept(
    home: Path, tmp_path: Path, login: Callable[..., None], monkeypatch: pytest.MonkeyPatch
) -> None:
    """FC-318: a pipeline that declares nf-schema@2.7.2 resolves it and nf-spectio@0.0.1."""
    nextflow = os.environ.get("NEXTFLOW") or shutil.which("nextflow")
    java = shutil.which("java")
    if not nextflow or not java:
        pytest.fail("Nextflow and Java must be on the PATH, or NEXTFLOW set")
    repo = Path(__file__).resolve().parents[3]
    bridges = tmp_path / "bridges"
    subprocess.run(
        [str(repo / "engine-bridges" / "nf-spectio" / "build.sh"), str(bridges)],
        env={**os.environ, "NEXTFLOW": nextflow},
        check=True,
        capture_output=True,
    )
    monkeypatch.setenv("SPECTIO_BRIDGES_DIR", str(bridges))
    nxf_home = home / ".nextflow"
    monkeypatch.setenv("NXF_HOME", str(nxf_home))
    pipeline = tmp_path / "pipeline"
    pipeline.mkdir()
    (pipeline / "nextflow.config").write_text("plugins {\n  id 'nf-schema@2.7.2'\n}\n")
    (pipeline / "main.nf").write_text(
        "include { paramsSummaryMap } from 'plugin/nf-schema'\n"
        "workflow { println paramsSummaryMap(workflow) }\n"
    )
    login(Path(nextflow).parent, Path(java).parent, Path("/usr/bin"), Path("/bin"))
    proxy = os.environ.get("JAVA_TOOL_OPTIONS")  # a site's profile would set its proxy
    if proxy:
        with (home / ".bash_profile").open("a") as f:
            f.write(f"export JAVA_TOOL_OPTIONS={shlex.quote(proxy)}\n")
    unpack_nf_spectio()
    check_engine("nextflow", shlex.quote(nextflow))
    spec = make_spec(
        tmp_path / "runs",
        engine_cmd=shlex.quote(nextflow),
        location=pipeline,  # no spec.env: the production loop passes none (SEC-P3T09-03)
    )
    done = run_head(spec)
    out = (spec.launch_dir / ".spectio" / "head.out").read_text()
    assert done.returncode == 0, out
    assert (nxf_home / "plugins" / "nf-schema-2.7.2").is_dir()
    spool = list((spec.launch_dir / ".spectio" / "events").glob("nf-spectio-1-*.jsonl"))
    assert spool and spool[0].stat().st_size > 0, out


LISTING_STUB = """#!/bin/bash
for a in "$@"; do
  if [ "$a" = --list-rules ]; then
    printf '%s\\0' "$@" > list-argv.out
    [ -n "$LIST_FAILS" ] && { echo partial; echo 'Building DAG of jobs...' >&2
      printf "KeyError in file Snakefile, line 3:\\n  'samples'\\t\\033[31mred\\033[0m\\n" >&2; exit 1; }
    [ -n "$LIST_SLEEPS" ] && "$LIST_SLEEPS" 30
    printf 'all\\ncount_reads (Count reads)\\n'; exit 0
  fi
done
printf '%s\\0' "$@" > argv.out
exit 0
"""


@pytest.mark.parametrize("fails", [False, True])
def test_snakemake_head_list_rules_writes_rules_txt(home: Path, bridges: Path, fails: bool) -> None:
    """The head writes `.spectio/rules.txt` from `snakemake --list-rules` with the launch's
    configuration (P1 Task 27), 0600; a failing listing leaves none, says so on stderr and
    never stops the run."""
    spec = snakemake_spec(home, extra_args=["--config", "x=1"])
    stub_engine(home / "bin", LISTING_STUB)
    if fails:
        spec = replace(spec, env={"LIST_FAILS": "1"})
    assert run_head(spec).returncode == 0
    spectio_dir = spec.launch_dir / ".spectio"
    listed = (spec.launch_dir / "list-argv.out").read_text().split("\0")[:-1]
    assert listed == [
        "--snakefile",
        str(spec.location / "workflow" / "Snakefile"),
        "--directory",
        str(spec.launch_dir),
        "--configfile",
        str(spectio_dir / "params.json"),
        "--config",
        "x=1",
        "--list-rules",
    ]
    assert "--logger" not in listed
    assert "--list-rules" not in argv(spec)  # the run itself
    rules = spectio_dir / "rules.txt"
    assert not (spectio_dir / "rules.txt.tmp").exists()
    if fails:
        assert not rules.exists()
        failed = [
            line
            for line in (spectio_dir / "head.out").read_text().splitlines()
            if "--list-rules failed" in line
        ]
        # snakemake's own first error line is kept, on one line, without the control characters
        assert failed == [
            "spectio: snakemake --list-rules failed: KeyError in file Snakefile, line 3:"
            " (stages from the rule files)"
        ]
        assert not (spectio_dir / "rules.err.tmp").exists()
    else:
        assert rules.read_text() == "all\ncount_reads (Count reads)\n"
        assert stat.S_IMODE(rules.stat().st_mode) == 0o600


@pytest.mark.skipif(BASH_VERSION < (4, 2), reason="cancel during the listing needs bash >= 4.2")
def test_cancel_during_the_listing(home: Path, bridges: Path) -> None:
    """CR-P3T27-01: a Cancel while `--list-rules` runs (the runner writes `.spectio/cancel`,
    then signals the group) stops the listing and the engine never starts; head.exit is 143."""
    spec = replace(snakemake_spec(home), env={"LIST_SLEEPS": shutil.which("sleep") or "/bin/sleep"})
    stub_engine(home / "bin", LISTING_STUB)
    head = write_launch_files(spec)
    proc = subprocess.Popen([BASH, str(head)], start_new_session=True)
    spectio_dir = spec.launch_dir / ".spectio"
    try:
        deadline = time.monotonic() + 20
        while not (spec.launch_dir / "list-argv.out").exists():
            assert time.monotonic() < deadline, "the listing never started"
            time.sleep(0.05)
        time.sleep(0.3)
        (spectio_dir / "cancel").write_text("")
        os.killpg(proc.pid, signal.SIGTERM)
        assert proc.wait(timeout=15) == 143
    finally:
        with contextlib.suppress(ProcessLookupError):
            os.killpg(proc.pid, signal.SIGKILL)
    assert not (spec.launch_dir / "argv.out").exists()
    assert (spectio_dir / "head.exit").read_text().split()[0] == "143"


def test_nextflow_head_lists_no_rules(home: Path, bridges: Path) -> None:
    spec = make_spec(home / "runs", engine_cmd=shlex.quote(str(stub_engine(home / "bin"))))
    assert "--list-rules" not in render_head_script(spec)


# --- Resume (P1 Task 30; api §5.1 note 2026-10-28; dev-env §15.3 req. 16) -------------------

PARENT_ID = "run_01K8T9HEAD0000000000000P30"
SESSION = "5f1c8a43-7f62-4a5e-9d4f-0a1b2c3d4e5f"
RESUME_STUB = """#!/bin/bash
for a in "$@"; do
  [ "$a" = --unlock ] && { printf '%s\\0' "$@" > unlock.out; exit 0; }
  [ "$a" = --list-rules ] && exit 1
done
printf '%s\\0' "$@" > argv.out
export -p > env.out
umask > umask.out
[ -e .spectio-launch.lock ] && echo "$(< .spectio-launch.lock)" > lock.out
exit 0
"""


def resume_spec(home: Path, engine: str = "nextflow", **kw: object) -> LaunchSpec:
    """A child launch that resumes PARENT_ID in its launch and work directories."""
    spec = make_spec(home / "runs", engine, **kw)
    parent = make_run_dirs(home / "runs", PARENT_ID)
    st = parent.launch_dir.stat()
    resume = ResumeSource(
        launch_dir=parent.launch_dir,
        work_dir=parent.work_dir,
        device=st.st_dev,
        inode=st.st_ino,
        engine_session_id=SESSION if engine == "nextflow" else None,
    )
    return replace(spec, resume_of=resume)


@needs_proc
def test_resume_head_script_nf(home: Path, bridges: Path) -> None:
    """The child's head runs in the parent's launch directory, with `-resume <session id>` and
    the parent's work directory; its spool and engine log stay in its own `.spectio/`; the
    engine runs under umask 022 and while the launch-directory lock names the child."""
    engine = shlex.quote(str(stub_engine(home / "bin", RESUME_STUB)))
    spec = resume_spec(home, engine_cmd=engine)
    assert spec.resume_of is not None
    parent_dir = spec.resume_of.launch_dir
    assert run_head(spec).returncode == 0
    args = (parent_dir / "argv.out").read_text().split("\0")[:-1]
    assert args[args.index("-resume") + 1] == SESSION
    assert args[args.index("-work-dir") + 1] == str(spec.resume_of.work_dir)
    own = spec.launch_dir / ".spectio"
    assert args[args.index("-params-file") + 1] == str(own / "params.json")
    assert (parent_dir / "umask.out").read_text().strip() == "0022"
    assert (parent_dir / "lock.out").read_text().strip() == RUN_ID
    assert not (parent_dir / ".spectio-launch.lock").exists()  # removed when the head ends
    assert (own / "head.exit").is_file() and not (parent_dir / ".spectio" / "head.exit").exists()
    env = exported(replace(spec, launch_dir=parent_dir))
    assert env["SPECTIO_SPOOL_DIR"] == str(own / "events")
    assert env["NXF_LOG_FILE"] == str(own / "nextflow.log")


@needs_proc
@pytest.mark.parametrize("unlock", [False, True])
def test_resume_head_script_smk(home: Path, bridges: Path, unlock: bool) -> None:
    """`--unlock` runs first only when the runner proved the parent's head gone, then the run
    with `--rerun-incomplete` in the parent's launch directory."""
    location = home / "pipeline"
    (location / "workflow").mkdir(parents=True)
    (location / "workflow" / "Snakefile").write_text("")
    engine = shlex.quote(str(stub_engine(home / "bin", RESUME_STUB)))
    spec = resume_spec(home, "snakemake", engine_cmd=engine, location=location)
    assert spec.resume_of is not None
    source = replace(spec.resume_of, unlock=unlock)
    spec = replace(spec, resume_of=source)
    parent_dir = source.launch_dir
    assert run_head(spec).returncode == 0
    args = (parent_dir / "argv.out").read_text().split("\0")[:-1]
    assert args[args.index("--directory") + 1] == str(parent_dir)
    assert "--rerun-incomplete" in args and "--unlock" not in args
    unlocked = parent_dir / "unlock.out"
    assert unlocked.exists() == unlock
    if unlock:
        found = unlocked.read_text().split("\0")[:-1]
        assert found[found.index("--directory") + 1] == str(parent_dir)
    assert not (parent_dir / ".spectio" / "rules.txt").exists()  # never the parent's files


UMASK_002_STUB = """#!/bin/bash
umask 002  # a login profile's umask (user-private groups)
{mkdir} -p .nextflow/cache  # as Nextflow makes its own directory: an existing one is kept
exit 0
"""


def test_req16_nextflow_dir_private_under_umask_002(home: Path, bridges: Path) -> None:
    """The head makes `.nextflow/` 0700 before the engine runs (CR-P3T30-02): a first launch
    whose login profile sets umask 002 can still be resumed."""
    body = UMASK_002_STUB.format(mkdir=shutil.which("mkdir") or "/bin/mkdir")
    engine = shlex.quote(str(stub_engine(home / "bin", body)))
    spec = make_spec(home / "runs", engine_cmd=engine)
    assert run_head(spec).returncode == 0
    assert stat.S_IMODE((spec.launch_dir / ".nextflow").stat().st_mode) == 0o700
    check_dirs(home / "runs", RUN_ID)  # not refused


def test_req16_dir_swapped(home: Path, bridges: Path) -> None:
    """The launch directory replaced after the check: `stat .` gives another device and inode,
    so the head refuses and the engine never runs."""
    engine = shlex.quote(str(stub_engine(home / "bin", RESUME_STUB)))
    spec = resume_spec(home, engine_cmd=engine)
    assert spec.resume_of is not None
    parent_dir = spec.resume_of.launch_dir
    parent_dir.rename(parent_dir.with_name("launch.old"))
    parent_dir.mkdir(mode=0o700)
    done = run_head(spec)
    assert done.returncode != 0
    assert not (parent_dir / "argv.out").exists()
    assert "not the one checked" in (spec.launch_dir / ".spectio" / "head.out").read_text()


def test_lock_held_refuses_a_second_head(home: Path, bridges: Path) -> None:
    """`.spectio-launch.lock` (O_EXCL) already there: another head runs in the directory, so this
    one starts no engine and leaves the other's lock alone."""
    engine = shlex.quote(str(stub_engine(home / "bin", RESUME_STUB)))
    spec = resume_spec(home, engine_cmd=engine)
    assert spec.resume_of is not None
    lock = spec.resume_of.launch_dir / ".spectio-launch.lock"
    lock.write_text(PARENT_ID + "\n")
    assert run_head(spec).returncode == 75
    assert not (spec.resume_of.launch_dir / "argv.out").exists()
    assert lock.read_text() == PARENT_ID + "\n"


def test_head_pid_not_written_stops_the_head(home: Path, bridges: Path) -> None:
    """No head.pid means no engine ran (SEC-P3T30-03): when the head cannot write head.pid, it
    stops before the cancel check, the lock and the engine, so Resume may trust its absence."""
    engine = shlex.quote(str(stub_engine(home / "bin", RESUME_STUB)))
    spec = make_spec(home / "runs", engine_cmd=engine)
    (spec.launch_dir / ".spectio" / "head.pid.tmp").mkdir(parents=True)
    assert run_head(spec).returncode != 0
    assert not (spec.launch_dir / "argv.out").exists()
    assert not (spec.launch_dir / ".spectio-launch.lock").exists()
    assert not (spec.launch_dir / ".spectio" / "head.pid").exists()


@pytest.mark.parametrize("session", ["x; rm -rf ~", "5f1c8a43", SESSION + "\n"])
def test_req16_session_id_uuid_in_the_head(home: Path, bridges: Path, session: str) -> None:
    spec = resume_spec(home)
    assert spec.resume_of is not None
    spec = replace(spec, resume_of=replace(spec.resume_of, engine_session_id=session))
    with pytest.raises(ValueError, match="UUID"):
        render_head_script(spec)


# --- FU-P3-86c: the environment's values (api §5.4, How values reach the engines) ----------

CAPS = LocalValues(cpus=2, mem_mib=8192)  # the built-in `local` of a SLURM server


def test_req18_snapshot_nextflow_values(home: Path) -> None:
    slurm = SlurmValues(partition="htc", account="lab", time_min=90, mem_mib=4096)
    config = nextflow_config(make_spec(home / "runs", slurm=slurm))
    assert "process.time = { 90.m * task.attempt }" in config
    assert "process.memory = { 4096.MB * task.attempt }" in config
    config = nextflow_config(make_spec(home / "runs", local=CAPS))
    assert "process.executor = 'local'" in config
    assert "executor {\n  $local {\n    cpus = 2\n    memory = '8192 MB'\n  }\n}" in config
    assert "$local" not in nextflow_config(make_spec(home / "runs"))


def test_req18_snapshot_snakemake_slurm_values(home: Path, bridges: Path) -> None:
    slurm = SlurmValues(partition="htc", account="lab", time_min=90, mem_mib=4096)
    args = engine_args(snakemake_spec(home, slurm=slurm))
    at = args.index("--default-resources")
    assert args[at + 1 : at + 5] == [
        "slurm_partition='htc'",
        "slurm_account='lab'",
        "runtime=90",
        "mem_mb=4096",
    ]
    assert args[-4:] == ["--cores", "8", "--local-cores", "2"]
    assert args.index("--jobs") < args.index("--cores")


@pytest.mark.parametrize("given", [["--cores", "16"], ["--jobs", "8"], ["-c32"], ["-j4"]])
def test_slurm_cores_extra_args_win(home: Path, bridges: Path, given: list[str]) -> None:
    slurm = SlurmValues(partition="htc", account="lab", time_min=90, mem_mib=4096)
    args = engine_args(snakemake_spec(home, slurm=slurm, extra_args=given))
    assert args.count("--cores") == (1 if given == ["--cores", "16"] else 0)  # never Spectio's 8


@pytest.mark.parametrize("profiles", [[], ["slurm"]])
@pytest.mark.parametrize("given", [[], ["--jobs", "8"], ["--cores", "16"], ["-c32"]])
def test_req18_snapshot_local_cores_last(
    home: Path, bridges: Path, profiles: list[str], given: list[str]
) -> None:
    """SEC-PRE-FU86-R1-02: a capped `local` environment gets `--cores <cpus>` last, after
    `extra_args` and with a workflow profile too, then `--resources mem_mb` after a bare
    `--default-resources` (Snakemake's own defaults)."""
    spec = snakemake_spec(home, local=CAPS, profiles=profiles, extra_args=given)
    args = engine_args(spec)
    tail = ["--default-resources", "--resources", "mem_mb=8192", "--cores", "2"]
    assert args[-5:] == tail
    assert args[-5 - len(given) : -5] == given
    assert "--local-cores" not in args and "all" not in args


def test_req18_snapshot_later_cores_wins_on_snakemake(home: Path) -> None:
    """The [to be validated] of api §5.4: a later `--cores` wins over an earlier `--jobs`, `-j`,
    `--cores` or a workflow profile's `cores` (Snakemake 9.27.1 `cli.py:2103-2109`: `--jobs`
    is an alias only while `--cores` is unset). It runs only on that version, the one it cites
    (CR-P3FU86BCD-06)."""
    snakemake = shutil.which("snakemake")
    if snakemake is None:
        pytest.skip("no snakemake on PATH")
    version = subprocess.run([snakemake, "--version"], capture_output=True, text=True, timeout=60)
    if version.stdout.strip() != "9.27.1":
        pytest.skip(f"snakemake {version.stdout.strip() or '?'} on PATH, not 9.27.1")
    where = home / "smk"
    (where / "prof").mkdir(parents=True)
    (where / "Snakefile").write_text(
        'rule all:\n    output: "out.txt"\n    shell: "echo {workflow.cores} > {output}"\n'
    )
    (where / "prof" / "config.yaml").write_text("cores: 8\n")
    for given in (["--jobs", "8"], ["-j", "8"], ["--cores", "8"], ["--workflow-profile", "prof"]):
        (where / "out.txt").unlink(missing_ok=True)
        subprocess.run(
            [
                snakemake,
                "-q",
                *given,
                "--default-resources",
                "--resources",
                "mem_mb=8192",
                "--cores",
                "2",
            ],
            cwd=where,
            capture_output=True,
            check=True,
            timeout=120,
        )
        assert (where / "out.txt").read_text().strip() == "2", given


def test_req18_snapshot_bare_double_dash_refused(home: Path, bridges: Path) -> None:
    """SEC-P3FU86A-R3-01: a bare `--` in a Snakemake `extra_args` would turn the caps after it
    into targets, so the launch is refused."""
    for env in ({"slurm": SlurmValues()}, {"local": CAPS}):
        spec = snakemake_spec(home, extra_args=["--", "all"], **env)
        with pytest.raises(ValueError, match="bare --"):
            engine_args(spec)


@pytest.mark.parametrize(
    "bad",
    [
        {"local": LocalValues.model_construct(cpus=True, mem_mib=None)},
        {"local": LocalValues.model_construct(cpus=257, mem_mib=None)},
        {"local": LocalValues.model_construct(cpus=None, mem_mib="1; rm")},  # type: ignore[arg-type]
        {"slurm": SlurmValues.model_construct(time_min=5.0)},  # type: ignore[arg-type]
        {"slurm": SlurmValues.model_construct(mem_mib=0)},
    ],
)
def test_req18_snapshot_values_checked_where_used(
    home: Path, bridges: Path, bad: dict[str, object]
) -> None:
    """SEC-PRE-FU86-R1-06: each integer is `type(v) is int` in its bounds where it is used."""
    for build in (engine_args, nextflow_config):
        with pytest.raises(ValueError, match="not an integer"):
            build(snakemake_spec(home, **bad))


def test_req18_snapshot_head_out_names_the_environment(home: Path, bridges: Path) -> None:
    """SEC-PRE-FU86-R1-10: the first line of head.out names the environment and its values."""
    engine = shlex.quote(str(stub_engine(home / "bin")))
    slurm = SlurmValues(partition="htc", account="mylab")
    spec = make_spec(home / "runs", engine_cmd=engine, environment="mylab", slurm=slurm)
    assert run_head(spec).returncode == 0
    first = (spec.launch_dir / ".spectio" / "head.out").read_text().splitlines()[0]
    assert first == "Spectio: environment mylab (SLURM: partition htc, account mylab)"
    local = make_spec(home / "runs", engine_cmd=engine, environment="local", local=CAPS)
    assert run_head(local).returncode == 0
    first = (local.launch_dir / ".spectio" / "head.out").read_text().splitlines()[0]
    assert first == "Spectio: environment local (local: cpus 2, memory 8192 MiB)"


# --- Run targets: one module or one rule (api §5.10, #161) --------------------------------------

REGISTRY_MODULE = RunTarget(
    kind="module", name="nf-core/fastqc", version="0.0.0-6d1763b", source="registry"
)


def test_module_run_args_pin_the_version(home: Path) -> None:
    """A registry module runs `nextflow module run <name> -version <v>`, never unpinned."""
    spec = make_spec(home / "runs", location=Path("nf-core/fastqc"), target=REGISTRY_MODULE)
    spectio = spec.launch_dir / ".spectio"
    assert engine_args(spec) == [
        "module", "run", "nf-core/fastqc", "-version", "0.0.0-6d1763b",
        "-params-file", str(spectio / "params.json"),
        "-c", str(spectio / "spectio.config"), "-work-dir", str(spec.work_dir),
    ]  # fmt: skip
    with pytest.raises(ValueError, match="pinned version"):
        engine_args(replace(spec, target=REGISTRY_MODULE.model_copy(update={"version": None})))
    with pytest.raises(ValueError, match="pinned version"):
        engine_args(replace(spec, target=REGISTRY_MODULE.model_copy(update={"version": "latest"})))


def test_local_module_run_args(home: Path) -> None:
    module = home / "modules" / "local" / "hello"
    target = RunTarget(kind="module", name="hello", version="1.0", source="local", path=str(module))
    spec = make_spec(home / "runs", location=module, target=target, profiles=["test"])
    args = engine_args(spec)
    assert args[:3] == ["module", "run", str(module)] and "-version" not in args
    assert args[-2:] == ["-profile", "test"]


def test_snakemake_rule_target_follows_the_directory(home: Path, bridges: Path) -> None:
    """The rule is a positional: it comes right after `--directory D`, never after an option that
    takes several values (`--configfile`), which would swallow it (spike finding 6)."""
    spec = snakemake_spec(home, target=RunTarget(kind="rule", name="qc_report", flag="target"))
    args = engine_args(spec)
    at = args.index("--directory")
    assert args[at + 2] == "qc_report" and args.count("qc_report") == 1
    assert args[at + 3] == "--configfile"


@pytest.mark.parametrize(
    "stop",
    [
        *("--until", "--omit-from=x", "--allowed-rules", "--forcerun", "-R"),
        *("-U", "-O", "-Rmerge", "-Ux", "-Ox"),  # SEC-161S-04: short and attached forms
        *("--unt", "--omit=x", "--allowed", "--forcer"),  # argparse takes a long prefix
        *("-pU", "-pUmerge", "-nRx", "-FR"),  # SEC-161S2-02: grouped short options
    ],
)
def test_a_rule_target_never_meets_a_stop_flag(home: Path, bridges: Path, stop: str) -> None:
    spec = snakemake_spec(home, target=RunTarget(kind="rule", name="merge"), extra_args=[stop, "x"])
    with pytest.raises(ValueError, match="beside a target"):
        engine_args(spec)
    assert engine_args(replace(spec, target=None))  # a whole-pipeline run keeps them


@pytest.mark.parametrize(
    "kept",
    [
        *("--force", "--forceall", "--cores=2", "-n", "--rerun-incomplete", "-pn"),
        *("--printshellcmds", "-p", "--keep-going", "--rerun-triggers=mtime"),  # CR-161S2-07
    ],
)
def test_a_rule_target_keeps_the_other_flags(home: Path, bridges: Path, kept: str) -> None:
    """`--force` is Snakemake's own option: argparse matches it exactly, not as `--forcerun`."""
    spec = snakemake_spec(home, target=RunTarget(kind="rule", name="merge"), extra_args=[kept])
    assert kept in engine_args(spec)


def test_a_bad_rule_name_is_refused(home: Path, bridges: Path) -> None:
    spec = snakemake_spec(home, target=RunTarget(kind="rule", name="-n"))
    with pytest.raises(ValueError, match="rule name"):
        engine_args(spec)


# --- FU-P3-110b: default resources and the extra config file (api §5.7, req. 20) -------------

NF_EXTRA = "process.memory = '1 GB'\nprocess { withName: 'BIG' { memory = '3 GB' } }\n"


def extra(text: str = NF_EXTRA, kept_as: str = "extra.config") -> ExtraFile:
    return ExtraFile(kept_as, hashlib.sha256(text.encode()).hexdigest(), text)


def test_req20_nextflow_resources_in_spectio_config(home: Path) -> None:
    run = DefaultResources(cpus=4, mem_mib=2048, time_min=60)
    config = nextflow_config(make_spec(home / "runs", local=CAPS, default_resources=run))
    assert "process.cpus = 4\nprocess.memory = '2048 MB'\nprocess.time = '60m'\n" in config
    slurm = SlurmValues(partition="htc", time_min=90, mem_mib=4096)
    only_mem = DefaultResources(mem_mib=2000)
    config = nextflow_config(make_spec(home / "runs", slurm=slurm, default_resources=only_mem))
    # the run's key replaces the environment's; one the run leaves out keeps the environment's
    assert "process.memory = { 2000.MB * task.attempt }" in config and "4096" not in config
    assert (
        config.count("process.time = { 90.m * task.attempt }") == 1 and "process.cpus" not in config
    )


def test_req20_snakemake_one_default_resources_list(home: Path, bridges: Path) -> None:
    run = DefaultResources(mem_mib=2000, time_min=5)
    slurm = SlurmValues(partition="htc", time_min=90, mem_mib=4096)
    args = engine_args(snakemake_spec(home, slurm=slurm, default_resources=run))
    assert args.count("--default-resources") == 1
    at = args.index("--default-resources")
    assert args[at + 1 : at + 5] == [
        "slurm_partition='htc'",
        "runtime=5",
        "mem_mb=2000",
        "--retries",
    ]
    args = engine_args(snakemake_spec(home, local=CAPS, default_resources=run))
    tail = ["--default-resources", "mem_mb=2000", "runtime=5", "--resources", "mem_mb=8192"]
    assert args[-7:] == [*tail, "--cores", "2"]
    args = engine_args(snakemake_spec(home, default_resources=DefaultResources(time_min=5)))
    assert args[-2:] == ["--default-resources", "runtime=5"] and args.count("all") == 1


@pytest.mark.parametrize(
    ("kw", "why"),
    [
        ({"default_resources": DefaultResources(cpus=2)}, "threads"),
        ({"default_resources": DefaultResources(time_min=5), "profiles": ["slurm"]}, "profile"),
        ({"default_resources": DefaultResources.model_construct(mem_mib=True)}, "not an integer"),
    ],
)
def test_req20_snakemake_resources_refused_in_the_head(
    home: Path, bridges: Path, kw: dict[str, object], why: str
) -> None:
    with pytest.raises(ValueError, match=why):
        engine_args(snakemake_spec(home, **kw))


def test_set_resources_argv(home: Path, bridges: Path) -> None:
    """One `--set-resources`, `rule:name=value` per value, sorted by rule (api §5.7)."""
    values = {
        "b_rule": RuleResources(time_min=5),
        "gen_index": RuleResources(mem_mib=61_440, time_min=30),
        "empty": RuleResources(),
    }
    args = engine_args(snakemake_spec(home, set_resources=values))
    at = args.index("--set-resources")
    assert args[at : at + 4] == [
        "--set-resources",
        "b_rule:runtime=5",
        "gen_index:mem_mb=61440",
        "gen_index:runtime=30",
    ]
    assert args.count("--set-resources") == 1
    assert "--set-resources" not in engine_args(snakemake_spec(home))


@pytest.mark.parametrize(
    ("kw", "why"),
    [
        ({"set_resources": {"gen": RuleResources(time_min=5)}, "profiles": ["slurm"]}, "profile"),
        ({"set_resources": {"a b": RuleResources(time_min=5)}}, "not a rule name"),
        ({"set_resources": {"gen": RuleResources.model_construct(mem_mib=True)}}, "not an integer"),
    ],
)
def test_set_resources_refused_in_the_head(
    home: Path, bridges: Path, kw: dict[str, object], why: str
) -> None:
    with pytest.raises(ValueError, match=why):
        engine_args(snakemake_spec(home, **kw))


def test_set_resources_not_on_nextflow(home: Path) -> None:
    spec = make_spec(home / "runs", set_resources={"gen": RuleResources(time_min=5)})
    with pytest.raises(ValueError, match="only a Snakemake launch"):
        write_launch_files(spec)


def test_req20_nextflow_resources_checked_where_used(home: Path) -> None:
    bad = DefaultResources.model_construct(cpus=257)
    with pytest.raises(ValueError, match="not an integer"):
        nextflow_config(make_spec(home / "runs", default_resources=bad))


def test_req20_nextflow_extra_config_first(home: Path, bridges: Path) -> None:
    engine = shlex.quote(str(stub_engine(home / "bin")))
    spec = make_spec(home / "runs", engine_cmd=engine, config_file=extra())
    assert run_head(spec).returncode == 0
    own = spec.launch_dir / ".spectio"
    args = argv(spec)
    assert args[args.index("-c") + 1] == f"{own}/extra.config,{own}/spectio.config"
    kept = own / "extra.config"
    assert kept.read_text() == NF_EXTRA and stat.S_IMODE(kept.stat().st_mode) == 0o600


def test_req20_snakemake_extra_configfile_before_params(home: Path, bridges: Path) -> None:
    text = "ref:\n  build: GRCh38\n"
    spec = snakemake_spec(home, config_file=extra(text, "extra.yaml"))
    write_launch_files(spec)
    own = spec.launch_dir / ".spectio"
    for args in (engine_args(spec), list_rules_args(spec)):
        at = args.index("--configfile")
        assert args[at + 1 : at + 3] == [f"{own}/extra.yaml", f"{own}/params.json"]
    assert (own / "extra.yaml").read_text() == text


@pytest.mark.parametrize(
    "bad",
    [
        ExtraFile("extra.config", "0" * 64, NF_EXTRA),  # the bytes changed
        ExtraFile("../extra.config", hashlib.sha256(b"x").hexdigest(), "x"),
        ExtraFile("extra.config", hashlib.sha256(b"x").hexdigest(), None),  # cleared
    ],
)
def test_req20_extra_file_checked_before_the_engine(
    home: Path, bridges: Path, bad: ExtraFile
) -> None:
    spec = make_spec(home / "runs", config_file=bad)
    with pytest.raises(ValueError, match="config file"):
        write_launch_files(spec)
    assert not (spec.launch_dir / ".spectio" / "head.sh").exists()


def test_req20_nextflow_comma_in_the_launch_directory_refused(home: Path) -> None:
    spec = make_spec(home / "ru,ns", config_file=extra())
    with pytest.raises(ValueError, match="comma"):
        engine_args(spec)


def test_req20_banner_names_the_run_values_and_the_file(home: Path, bridges: Path) -> None:
    engine = shlex.quote(str(stub_engine(home / "bin")))
    found = extra()
    spec = make_spec(
        home / "runs",
        engine_cmd=engine,
        environment="local",
        local=CAPS,
        default_resources=DefaultResources(cpus=1, time_min=30),
        config_file=found,
    )
    assert run_head(spec).returncode == 0
    first = (spec.launch_dir / ".spectio" / "head.out").read_text().splitlines()[0]
    assert first == (
        "Spectio: environment local (local: cpus 2, memory 8192 MiB);"
        f" run: cpus 1, time 30 min; config extra.config (sha256 {found.sha256[:12]})"
    )


@pytest.mark.engines
def test_req20_order_on_nextflow(home: Path, tmp_path: Path, bridges: Path) -> None:
    """The [to be validated] of api §5.7: in `-c a,b` the later file wins over the same generic
    key, and the user's `withName` still wins over both."""
    nextflow = os.environ.get("NEXTFLOW") or shutil.which("nextflow")
    if nextflow is None or shutil.which("java") is None:
        pytest.skip("no nextflow and java on PATH")
    run = DefaultResources(mem_mib=2048)
    spec = make_spec(tmp_path / "runs", config_file=extra(), default_resources=run)
    write_launch_files(spec)
    spec.location.mkdir(exist_ok=True)
    (spec.location / "main.nf").write_text("workflow {}\n")
    args = engine_args(spec)
    files = args[args.index("-c") + 1]
    done = subprocess.run(
        # -c is a launcher option: before `config` (checked on Nextflow 25.10.9)
        [nextflow, "-q", "-c", files, "config", "-flat", str(spec.location)],
        capture_output=True,
        text=True,
        check=True,
        timeout=300,
    )
    assert "process.memory = '2048 MB'" in done.stdout
    assert "process.'withName:BIG'.memory = '3 GB'" in done.stdout


@pytest.mark.engines
def test_req20_order_on_snakemake(home: Path, bridges: Path) -> None:
    """The deep merge of api §5.7: the workflow's own `configfile:`, then the extra file, then
    the form's params, key by key."""
    snakemake = shutil.which("snakemake")
    if snakemake is None:
        pytest.skip("no snakemake on PATH")
    spec = snakemake_spec(
        home,
        params={"ref": {"release": 112}},
        config_file=extra("ref:\n  build: GRCh38\n", "extra.yaml"),
    )
    (spec.location / "config.yaml").write_text("ref: {build: GRCh37, release: 100, x: own}\n")
    (spec.location / "workflow" / "Snakefile").write_text(
        f'configfile: "{spec.location}/config.yaml"\n'
        'rule all:\n    output: "out.json"\n'
        "    run:\n        import json; json.dump(config, open(output[0], 'w'))\n"
    )
    write_launch_files(spec)
    subprocess.run(
        [snakemake, "-q", *list_rules_args(spec)[:-1], "--cores", "1"],
        capture_output=True,
        check=True,
        timeout=300,
    )
    found = json.loads((spec.engine_dir / "out.json").read_text())
    assert found["ref"] == {"build": "GRCh38", "release": 112, "x": "own"}


# --- FU-P3-106b: the SLURM status command (inbox #156 item 1) --------------------------------


@pytest.mark.parametrize(("accounting", "cmd"), [(False, "squeue"), (True, "sacct"), (None, None)])
def test_snakemake_slurm_status_command(
    home: Path, bridges: Path, accounting: bool | None, cmd: str | None
) -> None:
    """FU-P3-106b: the SLURM plugin 2.8.0 picks sacct whenever it is on PATH, and on a site
    without slurmdbd sacct exits 1, the jobs are dropped and the run hangs; so the site's
    accounting decides the command — squeue off, sacct on, nothing unknown — right after
    `--executor slurm`, before extra_args."""
    spec = snakemake_spec(
        home,
        slurm=SlurmValues(partition="htc"),
        extra_args=["--keep-going"],
        slurm_accounting=accounting,
    )
    args = engine_args(spec)
    if cmd is None:
        assert "--slurm-status-command" not in args
    else:
        at = args.index("--slurm-status-command")
        assert at < args.index("--keep-going") and args[at + 1] == cmd
        assert args.count("--slurm-status-command") == 1


@pytest.mark.parametrize(
    "given", [["--slurm-status-command", "sacct"], ["--slurm-status-command=sacct"]]
)
def test_the_users_status_command_wins(home: Path, bridges: Path, given: list[str]) -> None:
    """A `--slurm-status-command` in [engines] extra_args.snakemake is the user's alone:
    Spectio never adds its own beside it, whatever the site's accounting."""
    spec = snakemake_spec(
        home, slurm=SlurmValues(partition="htc"), extra_args=given, slurm_accounting=False
    )
    args = engine_args(spec)
    found = [
        arg
        for arg in args
        if arg == "--slurm-status-command" or arg.startswith("--slurm-status-command=")
    ]
    assert found == [given[0]] and "squeue" not in args


def test_no_status_command_off_snakemake_slurm(home: Path, bridges: Path) -> None:
    """A local Snakemake launch and a Nextflow one (SLURM or not) never see the flag: only
    the Snakemake SLURM plugin has a status command to set."""
    assert "--slurm-status-command" not in engine_args(
        snakemake_spec(home, local=CAPS, slurm_accounting=False)
    )
    assert "--slurm-status-command" not in engine_args(
        make_spec(home / "runs", slurm=SlurmValues(partition="htc"), slurm_accounting=False)
    )


def test_nextflow_main_script(tmp_path: Path) -> None:
    """#351: a chosen entry script is run by its path in the pipeline directory: Nextflow
    26.10.4 ignores `-main-script` for a local directory ("Cannot find script file", checked on
    the login node 2026-11-25), and reads the directory's `nextflow.config` for a script path;
    none keeps Nextflow's own `main.nf`."""
    spec = make_spec(tmp_path / "runs", main_script="main_cellpose.nf")
    args = engine_args(spec)
    assert args[:2] == ["run", str(spec.location / "main_cellpose.nf")]
    assert "-main-script" not in args
    assert engine_args(replace(spec, main_script=None))[:2] == ["run", str(spec.location)]


@pytest.mark.parametrize("bad", ["../x.nf", "sub/x.nf", "-x.nf", ".nf", "x.config", "a b.nf"])
def test_nextflow_main_script_refused(tmp_path: Path, bad: str) -> None:
    """Defence in depth: the name is checked again where the argument list is built."""
    with pytest.raises(ValueError, match="main script"):
        engine_args(make_spec(tmp_path / "runs", main_script=bad))


# --- Config layers (api §5.14) ---------------------------------------------------------------


def config_layer(
    id_: Literal["0-spectio", "1-engine", "2-run-settings", "3-this-run"],
    text: str,
    engine: str = "nextflow",
) -> ConfigLayer:
    """A layer as the launch writes it into the snapshot: its text and hash."""
    name = f"{id_}.config" if engine == "nextflow" else f"profiles/{id_}/config.yaml"
    return ConfigLayer(id=id_, file=name, text=text, sha=hashlib.sha256(text.encode()).hexdigest())


def test_config_layers_nextflow_one_c_in_order(home: Path, bridges: Path) -> None:
    """api §5.14: each layer is its own `-c` file, the user's extra file still first, and the
    layers weakest first — the later file wins (N1). `0-spectio` is today's generated file."""
    engine = shlex.quote(str(stub_engine(home / "bin")))
    layers = (
        config_layer("0-spectio", ""),
        config_layer("1-engine", "process.memory = '10 GB'\n"),
        config_layer("2-run-settings", "process.cpus = 3\n"),
        config_layer("3-this-run", "executor.queueSize = 5\n"),
    )
    spec = make_spec(home / "runs", engine_cmd=engine, config_file=extra(), config_layers=layers)
    assert run_head(spec).returncode == 0
    own = spec.launch_dir / ".spectio"
    args = argv(spec)
    assert args.count("-c") == 1
    assert args[args.index("-c") + 1] == ",".join(
        [
            f"{own}/extra.config",
            f"{own}/0-spectio.config",
            f"{own}/1-engine.config",
            f"{own}/2-run-settings.config",
            f"{own}/3-this-run.config",
        ]
    )
    assert (own / "1-engine.config").read_text() == "process.memory = '10 GB'\n"
    assert (own / "2-run-settings.config").read_text() == "process.cpus = 3\n"
    assert (own / "3-this-run.config").read_text() == "executor.queueSize = 5\n"
    # 0-spectio is generated as today's file, under the layer name; the old name is not written
    assert (own / "0-spectio.config").read_text() == nextflow_config(spec)
    assert not (own / "spectio.config").exists()


def test_config_layers_snakemake_profiles_in_order(home: Path, bridges: Path) -> None:
    """api §5.14: one `--profile` directory per layer, weakest first, each a `config.yaml`."""
    layers = (
        config_layer("1-engine", "a: 1\n", "snakemake"),
        config_layer("2-run-settings", "b: 2\n", "snakemake"),
        config_layer("3-this-run", "c: 3\n", "snakemake"),
    )
    spec = snakemake_spec(home, config_layers=layers)
    assert run_head(spec).returncode == 0
    own = spec.launch_dir / ".spectio"
    args = argv(spec)
    found = [args[i + 1] for i, arg in enumerate(args) if arg == "--profile"]
    assert found == [
        f"{own}/profiles/1-engine",
        f"{own}/profiles/2-run-settings",
        f"{own}/profiles/3-this-run",
    ]
    assert "--workflow-profile" not in args  # the pipeline has no profiles/default
    assert (own / "profiles" / "2-run-settings" / "config.yaml").read_text() == "b: 2\n"
    assert stat.S_IMODE((own / "profiles").stat().st_mode) == 0o700


def test_config_layers_snakemake_pipeline_default_first(home: Path, bridges: Path) -> None:
    """api §5.14, spike §1.7: the pipeline's implicit `profiles/default` would be read after
    the layers and win, so it is turned off and re-injected as the first `--profile`."""
    spec = snakemake_spec(home, config_layers=(config_layer("1-engine", "a: 1\n", "snakemake"),))
    default = spec.location / "profiles" / "default"
    default.mkdir(parents=True)
    (default / "config.yaml").write_text("x: 1\n")
    args = engine_args(spec)
    assert args[args.index("--workflow-profile") + 1] == "none"
    profiles = [args[i + 1] for i, arg in enumerate(args) if arg == "--profile"]
    assert profiles == [str(default), str(spec.launch_dir / ".spectio" / "profiles" / "1-engine")]


def test_config_layers_snakemake_chosen_profile_below_the_layers(home: Path) -> None:
    """A chosen pipeline profile would be read after the layers as a workflow profile and win
    (S10): with layers it goes first as a plain `--profile`, under `--workflow-profile none`."""
    spec = snakemake_spec(
        home, profiles=("slurm",), config_layers=(config_layer("1-engine", "a: 1\n", "snakemake"),)
    )
    args = engine_args(spec)
    assert args[args.index("--workflow-profile") + 1] == "none"
    profiles = [args[i + 1] for i, arg in enumerate(args) if arg == "--profile"]
    assert profiles == [
        str(spec.location / "profiles" / "slurm"),
        str(spec.launch_dir / ".spectio" / "profiles" / "1-engine"),
    ]


def test_config_layers_path_read_by_the_runner(home: Path, bridges: Path) -> None:
    """When the server could not read an engine settings path, the runner reads it at launch
    (api §5.14); its snapshot keeps the path alone."""
    source = home / "lab" / "engine.conf"
    source.parent.mkdir()
    source.write_text("process.memory = '5 GB'\n")
    layer = ConfigLayer(id="1-engine", file="1-engine.config", path=str(source))
    spec = make_spec(home / "runs", config_layers=(layer,))
    write_launch_files(spec)
    assert (spec.launch_dir / ".spectio" / "1-engine.config").read_text() == (
        "process.memory = '5 GB'\n"
    )


def test_config_layers_text_checked_against_sha(home: Path, bridges: Path) -> None:
    """A layer whose text no longer matches its SHA-256 is refused before the engine starts."""
    layer = config_layer("3-this-run", "a = 1\n")
    spec = make_spec(home / "runs", config_layers=(layer.model_copy(update={"text": "a = 2\n"}),))
    with pytest.raises(ValueError, match="SHA-256"):
        write_launch_files(spec)


# --- A pipeline's own test (T1 issues 1 and 2): workdir, params file, Snakefile ---------------


def _pipeline_with_test(home: Path) -> Path:
    """A snakemake-workflows layout: `.test/` holds the test's config, sample sheet and reads."""
    _pipeline_with_config(home)
    location = home / "pipeline"
    (location / "workflow").mkdir(exist_ok=True)
    test = location / ".test"
    (test / "config").mkdir(parents=True)
    (test / "config" / "config.yaml").write_text("samples: config/samples.tsv\n")
    (test / "config-simple").mkdir()
    (test / "config-simple" / "config.yml").write_text("samples: samples.csv\n")
    (test / "data").mkdir()
    (test / "data" / "a.fastq").write_text("@a\n")
    (test / "Snakefile_1").write_text('include: "../workflow/Snakefile"\n')
    (test / "results").mkdir()  # an output directory: never linked
    return location


def test_snakemake_test_snakefile_and_params_file(home: Path) -> None:
    """`--snakefile` names the chosen Snakefile, and the pipeline's own config file comes first,
    by its path in the pipeline, so `workflow.configfiles[0]`'s neighbours resolve; the run's
    extra file and Spectio's params follow and win (api §5.7)."""
    location = _pipeline_with_test(home)
    kept = extra("a: 1\n", "extra.yaml")
    spec = snakemake_spec(
        home,
        workdir=".test",
        main_script=".test/Snakefile_1",
        params_file=".test/config-simple/config.yml",
        config_file=kept,
    )
    args = engine_args(spec)
    assert args[args.index("--snakefile") + 1] == str(location / ".test" / "Snakefile_1")
    # the engine works in the level of the launch directory that mirrors the workdir
    assert args[args.index("--directory") + 1] == str(spec.launch_dir / ".test")
    at = args.index("--configfile")
    assert args[at + 1 : at + 4] == [
        str(location / ".test" / "config-simple" / "config.yml"),
        str(spec.launch_dir / ".spectio" / "extra.yaml"),
        str(spec.launch_dir / ".spectio" / "params.json"),
    ]
    assert list_rules_args(spec)[:2] == ["--snakefile", str(location / ".test" / "Snakefile_1")]


@pytest.mark.parametrize("field", [("main_script", "../Snakefile"), ("params_file", "/etc/x.yaml")])
def test_snakemake_test_paths_checked_again(home: Path, field: tuple[str, str]) -> None:
    _pipeline_with_test(home)
    spec = snakemake_spec(home, **{field[0]: field[1]})
    with pytest.raises(ValueError, match="inside the pipeline"):
        engine_args(spec)


def test_nextflow_takes_no_workdir_nor_params_file(home: Path) -> None:
    for kw in (
        {"workdir": ".test"},
        {"params_file": ".test/p.yaml"},
        {"workflow_profile": ".test/profile"},
        {"targets": ("results/x",)},
    ):
        with pytest.raises(ValueError, match="Snakemake"):
            engine_args(make_spec(home / "runs", **kw))


# --- A test scenario (api §5.6, 2026-12-08): its workflow profile and its file targets ------


def test_scenario_profile_and_targets(home: Path) -> None:
    """rna-longseq-de-isoform's CI: `--workflow-profile .test/profile` beside Spectio's own
    software and concurrency; dna-seq-varlociraptor's giab case: file targets, placed right
    after `--directory D`, where no `--configfile` can take them as config files."""
    location = _pipeline_with_test(home)
    (location / ".test" / "profile").mkdir()
    targets = ("results/final-calls/NA12878.present.fdr-controlled.vcf.gz", ".test/out.txt")
    spec = snakemake_spec(
        home,
        workdir=".test",
        params_file=".test/config-simple/config.yml",
        workflow_profile=".test/profile",
        targets=targets,
        software=["conda"],
    )
    args = engine_args(spec)
    at = args.index("--directory")
    assert args[at + 2 : at + 4] == list(targets)
    assert args[at + 4] == "--configfile"
    assert args[args.index("--workflow-profile") + 1] == str(location / ".test" / "profile")
    assert args.count("--workflow-profile") == 1
    assert "--software-deployment-method" in args  # the profile owns no software
    assert args[args.index("--cores") + 1] == "all"  # nor the concurrency


def test_scenario_profile_goes_first_among_the_layers(home: Path) -> None:
    """With config layers the scenario's profile is a plain `--profile` before them, in place of
    the pipeline's `profiles/default`, so the layers still win (S10, spike §1.7)."""
    location = _pipeline_with_test(home)
    (location / ".test" / "profile").mkdir()
    (location / "profiles" / "default").mkdir(parents=True)
    layers = (config_layer("1-engine", "a: 1\n", "snakemake"),)
    spec = snakemake_spec(home, workflow_profile=".test/profile", config_layers=layers)
    args = engine_args(spec)
    at = args.index("--workflow-profile")
    assert args[at : at + 4] == [
        "--workflow-profile",
        "none",
        "--profile",
        str(location / ".test" / "profile"),
    ]
    assert args[at + 4] == "--profile" and args[at + 5].endswith("1-engine")
    assert str(location / "profiles" / "default") not in args
    assert args.count("--workflow-profile") == 1


@pytest.mark.parametrize(
    "kw",
    [
        {"workflow_profile": "../profile"},
        {"workflow_profile": ".git/hooks"},
        {"targets": ("--forceall",)},
        {"targets": ("-n",)},
        {"targets": ("results/../../x",)},
        {"targets": ("/etc/passwd",)},
        {"targets": tuple(f"r/{i}" for i in range(33))},
    ],
)
def test_scenario_paths_checked_again(home: Path, kw: dict[str, object]) -> None:
    _pipeline_with_test(home)
    with pytest.raises(ValueError, match=r"inside the pipeline|at most 32"):
        engine_args(snakemake_spec(home, **kw))


def test_scenario_takes_one_profile_and_no_rule_beside_files(home: Path) -> None:
    location = _pipeline_with_test(home)
    (location / ".test" / "profile").mkdir()
    with pytest.raises(ValueError, match="one profile"):
        engine_args(snakemake_spec(home, workflow_profile=".test/profile", profiles=("slurm",)))
    rule = RunTarget(kind="rule", name="align", flag="target")
    with pytest.raises(ValueError, match="not both"):
        engine_args(snakemake_spec(home, targets=("results/x",), target=rule))


def test_snakemake_workdir_is_mirrored(home: Path, bridges: Path) -> None:
    """With `workdir`, the launch directory mirrors it instead of the repository root: its
    `config/` copied, its other entries mirrored, so `config/samples.tsv` and `data/…` resolve
    as under `snakemake --directory .test`, while the outputs are written in the launch
    directory. A directory of the mirror is a real directory holding links to its files (T1
    issue 8), not a link itself."""
    _pipeline_with_test(home)
    spec = snakemake_spec(home, workdir=".test")
    assert write_launch_files(spec).is_file()
    launch = spec.launch_dir / ".test"  # the engine's directory, the workdir's place
    config = launch / "config"
    assert not config.is_symlink()
    assert (config / "config.yaml").read_text() == "samples: config/samples.tsv\n"
    data = launch / "data"
    assert not data.is_symlink() and data.is_dir()
    assert (data / "a.fastq").is_symlink() and (data / "a.fastq").read_text() == "@a\n"
    simple = launch / "config-simple"
    assert not simple.is_symlink() and (simple / "config.yml").is_symlink()
    assert not (launch / "results").exists()
    assert not (launch / "workflow").exists()  # the workdir's own entries only
    assert (spec.launch_dir / "workflow").is_symlink()  # the root's, one level up (round 10)


def test_snakemake_workdir_directories_are_real_and_walkable(home: Path, bridges: Path) -> None:
    """T1 issue 8: a directory of the workdir is a real directory of links, recursively, so a
    pipeline that walks its working directory finds the reads (rna-longseq-de-isoform's
    `os.walk(Path.cwd())`): `os.walk` lists a link to a directory but never enters it."""
    _pipeline_with_test(home)
    test = home / "pipeline" / ".test"
    (test / "ngs-test-data" / "raw").mkdir(parents=True)
    (test / "ngs-test-data" / "raw" / "a.fastq").write_text("@a\n")
    (test / "ngs-test-data" / "README").write_text("x\n")
    spec = snakemake_spec(home, workdir=".test")
    assert write_launch_files(spec).is_file()
    launch = spec.launch_dir / ".test"
    assert (launch / "ngs-test-data").is_dir() and not (launch / "ngs-test-data").is_symlink()
    assert (launch / "ngs-test-data" / "raw").is_dir()
    assert (launch / "ngs-test-data" / "raw" / "a.fastq").is_symlink()
    walked = {str(Path(top, name)) for top, _, names in os.walk(launch) for name in names}
    assert str(launch / "ngs-test-data" / "raw" / "a.fastq") in walked
    assert str(launch / "ngs-test-data" / "README") in walked


def test_snakemake_workdir_resources_inputs_are_linked_file_by_file(
    home: Path, bridges: Path
) -> None:
    """A workdir's `resources/` holds test inputs (star-arriba-fusion-calling): its files are
    linked into a real `resources/` of the launch directory, so a rule that writes there does
    not write into the repository; a subdirectory is a real directory of links too (T1 issue
    8), and a name already there is kept."""
    _pipeline_with_test(home)
    resources = home / "pipeline" / ".test" / "resources"
    resources.mkdir()
    (resources / "sample.vcf").write_text("##vcf\n")
    (resources / "sub").mkdir()
    (resources / "sub" / "more.vcf").write_text("##vcf2\n")
    spec = snakemake_spec(home, workdir=".test")
    (spec.launch_dir / ".test" / "resources").mkdir(parents=True)
    (spec.launch_dir / ".test" / "resources" / "kept.txt").write_text("mine\n")
    assert write_launch_files(spec).is_file()
    out = spec.launch_dir / ".test" / "resources"
    assert not out.is_symlink()
    assert (out / "sample.vcf").is_symlink() and (out / "sample.vcf").read_text() == "##vcf\n"
    assert (out / "sub").is_dir() and not (out / "sub").is_symlink()
    assert (out / "sub" / "more.vcf").is_symlink()
    assert (out / "kept.txt").read_text() == "mine\n"


@pytest.mark.parametrize("kind", ["link", "file", "missing", "inner-link", "traversal"])
def test_snakemake_workdir_refused(home: Path, bridges: Path, kind: str) -> None:
    """A workdir reached through a symbolic link (out of the checkout), a file or nothing is
    refused before anything is linked."""
    location = _pipeline_with_test(home)
    outside = home / "outside"
    outside.mkdir()
    (outside / "secret").write_text("x\n")
    workdir = ".test"
    if kind == "link":
        shutil.rmtree(location / ".test")
        (location / ".test").symlink_to(outside)
    elif kind == "file":
        shutil.rmtree(location / ".test")
        (location / ".test").write_text("")
    elif kind == "missing":
        shutil.rmtree(location / ".test")
    elif kind == "inner-link":
        (location / ".test" / "sub").symlink_to(outside)
        workdir = ".test/sub"
    else:
        workdir = "../outside"
    spec = snakemake_spec(home, workdir=workdir)
    with pytest.raises(ValueError, match="workdir"):
        write_launch_files(spec)
    assert not (spec.launch_dir / "secret").exists()


def test_snakemake_workdir_parent_paths_resolve(home: Path, bridges: Path) -> None:
    """Round 10 (zarp, mirflowz): the engine works in `launch/<workdir>`, the workdir keeping
    its position in the tree, so `../scripts/x.sh` and `../input_files/samples.tsv` reach the
    pipeline root's entries as in the checkout. The root's top-level directories are links to
    the pipeline, its output directories are not linked, the workdir's own entries are real."""
    location = _pipeline_with_test(home)
    (location / "scripts").mkdir()
    (location / "scripts" / "trim.sh").write_text("#!/bin/sh\n")
    (location / "input_files").mkdir()
    (location / "input_files" / "samples.tsv").write_text("a\n")
    (location / "results").mkdir(exist_ok=True)
    (location / "logs").mkdir()
    spec = snakemake_spec(home, workdir=".test")
    assert write_launch_files(spec).is_file()
    run = spec.launch_dir / ".test"
    assert run.is_dir() and not run.is_symlink()
    assert (run / ".." / "scripts" / "trim.sh").read_text() == "#!/bin/sh\n"
    assert (run / ".." / "input_files" / "samples.tsv").read_text() == "a\n"
    assert (run / "data" / "a.fastq").read_text() == "@a\n"
    assert not (spec.launch_dir / "results").exists() and not (spec.launch_dir / "logs").exists()
    assert not (spec.launch_dir / ".test" / "results").exists()  # never linked, as before


def test_snakemake_deep_workdir_keeps_every_level(home: Path, bridges: Path) -> None:
    """A workdir of several names: each level a real directory with its siblings linked."""
    location = _pipeline_with_test(home)
    (location / "scripts").mkdir()
    (location / "scripts" / "trim.sh").write_text("#!/bin/sh\n")
    deep = location / "tests" / "integration"
    deep.mkdir(parents=True)
    (deep / "f.txt").write_text("f\n")
    (location / "tests" / "other.txt").write_text("o\n")
    spec = snakemake_spec(home, workdir="tests/integration")
    assert write_launch_files(spec).is_file()
    base = spec.launch_dir
    assert (base / "tests").is_dir() and not (base / "tests").is_symlink()
    assert (base / "tests" / "other.txt").read_text() == "o\n"
    assert (base / "scripts").is_symlink()
    assert (base / "tests" / "integration" / ".." / ".." / "scripts" / "trim.sh").is_file()
    args = engine_args(spec)
    assert args[args.index("--directory") + 1] == str(base / "tests" / "integration")


def test_snakemake_workdir_parent_links_stay_inside_the_pipeline(home: Path, bridges: Path) -> None:
    """The mirror of the levels above the workdir links no symbolic link of the pipeline, and
    nothing outside it."""
    location = _pipeline_with_test(home)
    outside = home / "outside"
    outside.mkdir()
    (outside / "secret").write_text("x\n")
    (location / "escape").symlink_to(outside)
    (location / "ok.txt").write_text("ok\n")
    spec = snakemake_spec(home, workdir=".test")
    assert write_launch_files(spec).is_file()
    assert not os.path.lexists(spec.launch_dir / "escape")
    assert (spec.launch_dir / "ok.txt").resolve() == (location / "ok.txt").resolve()
    for top, dirs, names in os.walk(spec.launch_dir):
        for name in [*dirs, *names]:
            path = Path(top, name)
            if path.is_symlink():
                assert path.resolve().is_relative_to(location.resolve())


def test_an_edited_samplesheet_is_written_into_the_launch_directory(
    home: Path, bridges: Path
) -> None:
    """next-wave T4: the form's table, written beside `.spectio/` as the payload names it, 0600;
    a name other than `samplesheet[-<param>].csv` is refused."""
    text = "sample,fastq_1\nS01,/data/S01_R1.fastq.gz\n"
    spec = make_spec(home / "runs", sheets=(("samplesheet.csv", text),))
    write_launch_files(spec)
    written = spec.launch_dir / "samplesheet.csv"
    assert written.read_text() == text and written.stat().st_mode & 0o777 == 0o600
    for name in ("../x.csv", ".spectio/params.json", "sheet.csv"):
        with pytest.raises(ValueError, match="file name"):
            write_launch_files(make_spec(home / "runs", sheets=((name, "x"),)))


def test_the_inspect_writes_no_report_into_the_results(home: Path, bridges: Path) -> None:
    """nf-core enables the report, timeline, trace and DAG in its config, and `inspect` ran
    them: every run held a second, empty set in `results/pipeline_info` (T1 round 7). The
    inspection alone reads a last config file that turns the four off."""
    cache = home / "scratch" / "me" / ".spectio" / "images"
    engine = shlex.quote(str(stub_engine(home / "bin")))
    spec = make_spec(
        home / "runs", engine_cmd=engine, image_cache=cache, profiles=["test", "apptainer"]
    )
    text = render_head_script(spec)
    lines = text.splitlines()
    inspect = next(line for line in lines if "inspect -format json" in line)
    config = inspect.split(" > ")[0].split()[-1]
    assert inspect.split(" > ")[0].split()[-2] == "-c" and config.endswith(
        "/.spectio/inspect.config"
    )
    write = text.index(config)
    assert write < text.index("inspect -format json")
    for name in ("report", "timeline", "trace", "dag"):
        assert f"{name}.enabled = false" in text[write - 300 : text.index("inspect -format json")]
    engine_line = next(line for line in lines if "-work-dir" in line)
    assert "inspect.config" not in engine_line


def test_nextflow_config_enables_apptainer_unless_something_else_does(
    home: Path, bridges: Path
) -> None:
    """cli §7.6 item 12: a pipeline with no `apptainer` profile gets `apptainer.enabled` from
    Spectio's config; a second engine would stop Nextflow, so nothing is added beside one."""
    location = home / "nf"
    location.mkdir()
    (location / "nextflow.config").write_text(
        "profiles {\n  test { params.x = 1 }\n  singularity { singularity.enabled = true }\n}\n"
    )

    def enabled(**kw: object) -> bool:
        kw.setdefault("software", ["apptainer"])
        spec = make_spec(home / "runs", location=location, **kw)
        return "apptainer.enabled = true\n" in nextflow_config(spec)

    assert enabled() and enabled(profiles=["test"])
    assert not enabled(software=["conda"])
    assert not enabled(profiles=["test", "singularity"])
    assert not enabled(profiles=["conda"])
    assert not enabled(profiles=["embl_hd"])  # not the pipeline's: cannot be read
    for text in ("singularity.enabled = true\n", "apptainer.enabled = false\n"):
        sha = hashlib.sha256(text.encode()).hexdigest()
        layer = ConfigLayer(id="1-engine", file="1-engine.config", text=text, sha=sha)
        assert not enabled(config_layers=[layer])
    (location / "nextflow.config").write_text("docker.enabled = true\n")
    assert not enabled()


def _memory(text: str) -> list[str]:
    return [line for line in text.splitlines() if "memory" in line]


def test_floor_raises_a_low_memory_on_slurm(home: Path, bridges: Path) -> None:
    """api §5.7: a SLURM job asks for 1 GiB at least; the banner of head.out says so."""
    spec = make_spec(home / "runs", slurm=SlurmValues(partition="htc", mem_mib=1))
    assert _memory(nextflow_config(spec)) == ["process.memory = { 1024.MB * task.attempt }"]
    assert floor_notes(spec) == ["memory raised from 1 to 1024 MiB"]
    assert "floor: memory raised from 1 to 1024 MiB" in (banner(spec) or "")
    smk = snakemake_spec(home, slurm=SlurmValues(partition="htc", mem_mib=1))
    assert "mem_mb=1024" in " ".join(engine_args(smk))


def test_floor_keeps_a_higher_value_and_spares_local(home: Path, bridges: Path) -> None:
    high = make_spec(home / "runs", slurm=SlurmValues(partition="htc", mem_mib=8192))
    assert _memory(nextflow_config(high)) == ["process.memory = { 8192.MB * task.attempt }"]
    assert floor_notes(high) == []
    local = make_spec(home / "runs", default_resources=DefaultResources(mem_mib=16))
    assert _memory(nextflow_config(local)) == ["process.memory = '16 MB'"]
    assert floor_notes(local) == []


def test_floor_on_a_snakemake_rule_set_on_slurm(home: Path, bridges: Path) -> None:
    values = {"low": RuleResources(mem_mib=10), "high": RuleResources(mem_mib=4096)}
    args = engine_args(
        snakemake_spec(home, slurm=SlurmValues(partition="htc"), set_resources=values)
    )
    assert {
        f"high:mem_mb={_attempt_call('mem', 'high', 4096)}",
        f"low:mem_mb={_attempt_call('mem', 'low', 1024)}",
    } <= set(args)


def test_override_renders_a_withname_block(home: Path, bridges: Path) -> None:
    overrides = {
        "NFCORE_SAREK:.*:BWAMEM": ProcessResources(mem_mib=8192, cpus=4, time_min=60),
        "FASTQC": ProcessResources(mem_mib=2048),
        "EMPTY": ProcessResources(),
    }
    text = nextflow_config(make_spec(home / "runs", process_overrides=overrides))
    assert (
        "process {\n  withName: 'FASTQC' {\n    memory = '2048 MB'\n  }\n}\n"
        "process {\n  withName: 'NFCORE_SAREK:.*:BWAMEM' {\n"
        "    cpus = 4\n    memory = '8192 MB'\n    time = '60m'\n  }\n}\n"
    ) in text
    assert "EMPTY" not in text


def test_override_on_slurm_is_floored_and_checked_again(home: Path, bridges: Path) -> None:
    slurm = SlurmValues(partition="htc")
    spec = make_spec(
        home / "runs", slurm=slurm, process_overrides={"X": ProcessResources(mem_mib=5)}
    )
    assert "memory = '1024 MB'" in nextflow_config(spec)
    assert floor_notes(spec) == ["process X memory raised from 5 to 1024 MiB"]
    bad = {"a'b": ProcessResources(mem_mib=5)}
    with pytest.raises(ValueError, match="not a process selector"):
        nextflow_config(make_spec(home / "runs", process_overrides=bad))
    bad_value = {"X": ProcessResources.model_construct(mem_mib=True)}
    with pytest.raises(ValueError, match="not an integer"):
        nextflow_config(make_spec(home / "runs", process_overrides=bad_value))


def test_override_not_on_snakemake(home: Path, bridges: Path) -> None:
    spec = snakemake_spec(home, process_overrides={"X": ProcessResources(mem_mib=5)})
    with pytest.raises(ValueError, match="only a Nextflow launch"):
        engine_args(spec)


def _attempt_call(kind: str, rule: str, base: int) -> str:
    return f"__import__('spectio_retry').{kind}('{rule}',wildcards,attempt,{base})"


RETRY_RULES = """
rule literal:
    resources:
        mem_mb=8000,
        runtime=60
rule bare:
    shell: "true"
rule inline:
    resources: mem_mb=2_000
rule own_code:
    resources:
        mem_mb=lambda wildcards, attempt: 100 * attempt,
        runtime=10
rule own_unit:
    resources:
        mem="8GB"
rule own_retries:
    retries: 3
    resources:
        mem_mb=100
"""


def _retry_pipeline(home: Path) -> Path:
    pipeline = home / "pipeline"
    (pipeline / "workflow").mkdir(parents=True, exist_ok=True)
    (pipeline / "workflow/Snakefile").write_text(RETRY_RULES)
    return pipeline


def test_retry_rules_get_an_attempt_expression_on_slurm(home: Path, bridges: Path) -> None:
    """Literal and unset values double on a retry; the rule's own code is left alone."""
    spec = snakemake_spec(home, slurm=SlurmValues(partition="htc", mem_mib=4096))
    _retry_pipeline(home)
    args = engine_args(spec)
    at = args.index("--set-resources")
    assert args[at + 1 : args.index("--retries")] == [
        f"bare:mem_mb={_attempt_call('mem', 'bare', 4096)}",
        f"inline:mem_mb={_attempt_call('mem', 'inline', 2000)}",
        f"literal:mem_mb={_attempt_call('mem', 'literal', 8000)}",
        f"literal:runtime={_attempt_call('runtime', 'literal', 60)}",
        f"own_code:runtime={_attempt_call('runtime', 'own_code', 10)}",
    ]
    assert args[args.index("--retries") + 1] == "1"
    write_launch_files(spec)
    assert (spec.launch_dir / ".spectio/pylib/spectio_retry.py").is_file()


@pytest.mark.parametrize(
    "kw",
    [
        {"slurm": None},
        {"slurm_accounting": False},
        {"extra_args": ["--retries", "3"]},
        {"extra_args": ["--set-resources=bare:mem_mb=1"]},
    ],
)
def test_retry_is_left_out(home: Path, bridges: Path, kw: dict[str, object]) -> None:
    values = {"slurm": SlurmValues(partition="htc", mem_mib=4096), **kw}
    spec = snakemake_spec(home, **values)
    _retry_pipeline(home)
    args = engine_args(spec)
    assert not any("spectio_retry" in arg for arg in args)


def test_retry_is_left_to_a_profile_that_sets_resources(home: Path, bridges: Path) -> None:
    spec = snakemake_spec(home, slurm=SlurmValues(partition="htc", mem_mib=4096))
    profile = _retry_pipeline(home) / "profiles/default"
    profile.mkdir(parents=True)
    (profile / "config.yaml").write_text("set-resources:\n  bare:\n    mem_mb: 5\n")
    assert "--retries" not in engine_args(spec)


def test_retry_nextflow_block_and_cap(home: Path) -> None:
    slurm = SlurmValues(partition="htc", time_min=90, mem_mib=4096)
    spec = make_spec(home / "runs", slurm=slurm)
    text = nextflow_config(spec, (6000, None))
    assert (
        "process.memory = { [4096.MB * task.attempt, 6000.MB].min() }\n"
        "process.time = { 90.m * task.attempt }\n"
        "process.errorStrategy = "
        "{ task.exitStatus in [137, 140, 143] ? 'retry' : 'terminate' }\n"
        "process.maxRetries = 1\n"
    ) in text


def test_retry_keeps_the_nextflow_pipelines_own_strategy(home: Path) -> None:
    conf = home / "pipeline/conf"
    conf.mkdir(parents=True)
    (conf / "base.config").write_text("process { errorStrategy = 'finish' }\n")
    spec = make_spec(home / "runs", slurm=SlurmValues(mem_mib=4096))
    text = nextflow_config(spec)
    assert "process.memory = '4096 MB'" in text and "errorStrategy" not in text


# --- A launch that stops at a gate (T12) -------------------------------------------------------


def test_a_gated_launch_reads_its_stop_config_last(home: Path) -> None:
    spec = make_spec(home / "spectio-runs", skip=("ALIGN", "*:CALL_[AB]?"))
    args = engine_args(spec)
    assert args[args.index("-c") + 1].split(",")[-1].endswith("/.spectio/gate.config")
    ungated = engine_args(make_spec(home / "spectio-runs"))
    assert "gate.config" not in " ".join(ungated)


def test_the_stop_config_turns_the_later_stages_off() -> None:
    text = gate_config(("ALIGN", "*:CALL_[!AB]?", "it's.x"))
    assert "withName: 'ALIGN|.*:CALL_[^AB].|it\\\\\\'s\\\\.x'" in text
    assert "ext.when = false" in text
    with pytest.raises(ValueError, match="control character"):
        gate_config(("A\n}",))


def test_only_a_whole_pipeline_stops_at_a_gate(home: Path) -> None:
    target = RunTarget(kind="rule", name="qc")
    gate = {"skip": ("align",), "until": ("qc",)}
    with pytest.raises(ValueError, match="stops at a gate"):
        engine_args(make_spec(home / "spectio-runs", "snakemake", target=target, **gate))
    with pytest.raises(ValueError, match="stops at a gate"):  # it would run past the gate
        engine_args(make_spec(home / "spectio-runs", "snakemake", skip=("align",)))
    with pytest.raises(ValueError, match="beside a gate"):
        engine_args(make_spec(home / "spectio-runs", "snakemake", extra_args=["-U", "x"], **gate))


def test_the_gates_dry_runs_leave_no_event(home: Path) -> None:
    spec = make_spec(home / "spectio-runs", "snakemake", software=["conda"])
    args = dry_args(spec, "-n", "--rulegraph")
    assert "--logger" not in args and args[-2:] == ["-n", "--rulegraph"]
    assert args[args.index("--nocolor") - 1] != "--nocolor"
    assert len(args) == len(engine_args(spec)) + 1


GATED = (
    f"#!{BASH}\n"
    + """\
printf '%s ' "$@" >> calls.out; echo >> calls.out
case " $* " in
  *" --list-rules "*) echo qc;;
  *" --rulegraph "*) [ -n "$NO_GRAPH" ] && { echo "SyntaxError: no" >&2; exit 1; }
    printf '0[label = "all"\\n1[label = "qc"\\n2[label = "%s"\\n1 -> 2\\n2 -> 0\\n' "$SECOND";;
  *" -n --quiet "*) printf 'job count\\nqc  3\\nalign  2\\ntotal  5\\n';;
  *" --delete-temp-output -n "*) printf 'Would delete a\\nWould delete b\\n';;
  *" --delete-temp-output "*) :;;
  *) exit "${CODE:-0}";;
esac
"""
)


def _gated(home: Path, **kw: object) -> LaunchSpec:
    engine = home / "snakemake"
    engine.write_text(GATED)
    engine.chmod(0o755)
    env = {"SECOND": "align", **kw.pop("env", {})}  # type: ignore[dict-item]
    return make_spec(home / "spectio-runs", "snakemake", engine_cmd=str(engine), env=env, **kw)


def _calls(spec: LaunchSpec) -> list[str]:
    lines = (spec.launch_dir / "calls.out").read_text().splitlines()
    return [line for line in lines if "--list-rules" not in line]


def _own(spec: LaunchSpec, name: str) -> object:
    return json.loads((spec.launch_dir / ".spectio" / name).read_text())


@needs_proc
def test_a_snakemake_launch_stops_at_its_gate(home: Path, bridges: Path) -> None:
    spec = _gated(home, until=("qc",), skip=("align",))
    assert run_head(spec).returncode == 0
    graph, engine, dry = _calls(spec)
    assert "--rulegraph" in graph and "--logger" not in graph
    assert engine.rstrip().endswith("--until qc") and "--logger spectio" in engine
    assert "--until" not in dry  # what is left of the whole run, of which the gate's stages
    assert _own(spec, "gate-left.json") == {"launch": 1, "left": {"qc": 3}}


@needs_proc
@pytest.mark.parametrize(
    ("env", "globs", "said"),
    [
        ({"NO_GRAPH": "1"}, ("qc",), "SyntaxError"),
        ({}, ("align",), "need rules of a later stage: qc"),
        ({}, ("nope",), "no rule of the stages"),
    ],
)
def test_a_gate_that_cannot_stop_the_launch_ends_it(
    home: Path, bridges: Path, env: dict[str, str], globs: tuple[str, ...], said: str
) -> None:
    spec = _gated(home, until=globs, skip=("qc",) if globs != ("qc",) else ("align",), env=env)
    done = run_head(spec)
    assert done.returncode == 1 and said in done.stdout and "cannot stop at its gate" in done.stdout
    assert len(_calls(spec)) == 1  # the graph only: the engine never started


@needs_proc
@pytest.mark.parametrize(
    ("temp", "found"), [("keep", {"left": 2, "deleted": 0}), ("delete", {"left": 0, "deleted": 2})]
)
def test_the_last_launch_counts_or_removes_the_temp_files(
    home: Path, bridges: Path, temp: str, found: dict[str, int]
) -> None:
    spec = _gated(home, temp=temp)
    assert run_head(spec).returncode == 0
    assert _own(spec, "temp.json") == found
    deletes = [c for c in _calls(spec) if c.rstrip().endswith("--delete-temp-output")]
    assert len(deletes) == (temp == "delete")


@needs_proc
def test_a_failed_launch_keeps_its_code_and_counts_nothing(home: Path, bridges: Path) -> None:
    spec = _gated(home, until=("qc",), skip=("align",), env={"CODE": "7"})
    assert run_head(spec).returncode == 7
    assert not (spec.launch_dir / ".spectio" / "gate-left.json").exists()


@needs_proc
def test_the_temp_files_go_once_the_run_has_ended(home: Path, bridges: Path) -> None:
    spec = _gated(home, temp="keep")
    assert run_head(spec).returncode == 0
    head = (spec.launch_dir / ".spectio/head.exit").read_text()
    (spec.launch_dir / "calls.out").unlink()
    assert start_temp_removal(spec).wait(30) == 0
    assert _own(spec, "temp.json") == {"left": 0, "deleted": 2}
    assert [c.split()[-1] for c in _calls(spec)] == ["-n", "--delete-temp-output"]
    assert (spec.launch_dir / ".spectio/head.exit").read_text() == head
    assert not (spec.launch_dir / LOCK).exists()


@needs_proc
def test_a_removal_that_fails_changes_no_count(home: Path, bridges: Path) -> None:
    spec = _gated(home, temp="keep")
    assert run_head(spec).returncode == 0
    lock = spec.launch_dir / LOCK
    lock.write_text("run_of_another_head")
    assert start_temp_removal(spec).wait(30) == 75 and lock.exists()  # never another's lock
    lock.unlink()
    Path(spec.engine_cmd).write_text(f"#!{BASH}\necho 'no Snakefile' >&2; exit 1\n")
    assert start_temp_removal(spec).wait(30) == 1
    assert "no Snakefile" in (spec.launch_dir / ".spectio/temp-removal.out").read_text()
    assert _own(spec, "temp.json") == {"left": 2, "deleted": 0} and not lock.exists()


@needs_proc
def test_a_removal_never_takes_a_file_the_run_did_not_leave(home: Path, bridges: Path) -> None:
    """The pipeline was edited since: `c`, a result then, is a `temp()` file now."""
    spec = _gated(home, temp="keep")
    assert run_head(spec).returncode == 0
    engine = Path(spec.engine_cmd)
    engine.write_text(GATED.replace("Would delete b", "Would delete c"))
    (spec.launch_dir / "calls.out").unlink()
    assert start_temp_removal(spec).wait(30) == 1
    said = (spec.launch_dir / ".spectio/temp-removal.out").read_text()
    assert "the pipeline has changed" in said and said.rstrip().endswith("such as c")
    assert [c.split()[-1] for c in _calls(spec)] == ["-n"]  # listed, never deleted
    assert _own(spec, "temp.json") == {"left": 2, "deleted": 0}

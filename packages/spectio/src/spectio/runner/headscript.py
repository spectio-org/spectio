"""The head script, `<launch>/.spectio/head.sh` (P1 Task 9, Assumptions 13 and 17).

One script for both launchers: under `setsid bash` here, as the tmux pane's command in Task 10.
It writes `.spectio/head.pid` (PID, process group, start time, boot ID, host name), clears the
environment down to an allow-list, runs the engine through the user's login shell (`bash -l`),
copies the engine's output to `.spectio/head.out`, and ends with `.spectio/head.exit` (exit
code, epoch). Parameters reach the engine as a file, never as shell words; every value is
quoted with `shlex.quote` (Review Focus 1). Only `engine_cmd`, from `spectio.toml`, is shell.
"""

import contextlib
import hashlib
import itertools
import json
import os
import re
import shlex
import shutil
import stat
import sys
from pathlib import Path

from spectio.check import (
    SOFTWARE_ON,
    enables_software,
    literal_resources,
    mask,
    zero_thread_rules,
)
from spectio.config import NF_SPECTIO_VERSION, slurm_name
from spectio.environments import (
    APPTAINER_WORDS,
    CONSTRAINT,
    GRES,
    MAX_LAYER_TEXT,
    PROCESS_SELECTOR,
    PROFILE,
    RULE_NAME,
    ConfigLayer,
    LocalValues,
    SlurmValues,
    env_value,
)
from spectio.locations import check_params_file, check_pipeline_path
from spectio.loginshell import KEEP
from spectio.runner import retry
from spectio.runner.enginepkgs import check_packages
from spectio.runner.engines import SNAKEMAKE_LOGGER, bridge, nf_plugin_copy, unpack_nf_spectio
from spectio.runner.rundir import MAIN_SCRIPT, MAX_TARGETS, RUN_ID, private_dir, write_file
from spectio.runner.types import SHEET_FILE, ExtraFile, LaunchSpec
from spectio_sdk.targets import REGISTRY_NAME, RULE, VERSION, RunTarget

ENV_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
APPTAINER_SET = re.compile(r"\bapptainer\s*(?:\.\s*|\{[^{}]*?\b)enabled\s*=")
# Snakemake 9 refuses to run without --cores (local) or --jobs (remote executors): CR-P3T09-04,
# verified on 9.27.1 (docs/reviews/code/P3-t09.md). With no workflow profile and no such option in
# extra_args (on SLURM: no `--jobs` or `-j`), the head passes `--cores all` (as
# rna-seq-kallisto-sleuth's CI does, docs/research/corpus-and-ci-2026-10-26.md) or `--jobs
# SLURM_JOBS`: Spectio's own cap on the jobs in the queue at once, twice the synthetic profile's
# `jobs: 50` (tests/pipelines/synthetic/snakemake/profiles/slurm/config.yaml); whether sites'
# per-user limits (MaxSubmitJobs) want less is [to be validated].
SLURM_JOBS = 100
# The cores of local rules on a SLURM launch: else every core of the login node (Snakemake
# 9.27.1 `cli.py:586`; SEC-PRE-FU86-R1-02).
LOCAL_CORES = 2
# `--cores` beside `--jobs` on a SLURM launch without a profile: Snakemake leaves `workflow.cores`
# empty with `--jobs` alone, and MPUSP/snakemake-ms-proteomics v1.1.1 fails on it (T1 issue 26,
# cli §7.6 item 7). A SLURM environment has no CPUs-per-job cap of its own, so this is the default.
SLURM_CORES = 8
# `snakemake --list-rules` before the run (P1 Task 27): the rules the server groups into stages,
# with this launch's configuration, in `.spectio/rules.txt`. It never holds the run back: a
# listing that fails or takes more than LIST_RULES_S leaves no file, and one line on stderr
# (so in head.out) that carries snakemake's first error line (a line with `Error` or
# `Exception`, else its first non-blank line; control characters out, 200 characters at most),
# read from a temporary file of its stderr. `timeout` runs only an executable `engine_cmd`, not a
# shell function of the login profile: then the listing fails, and the server groups the rules
# it reads in the source.
# `timeout`, `mv` and `rm` are taken from the server's PATH: the login profile may set one
# without them.
LIST_RULES_S = 120
# `nextflow inspect -format json` before the run: it names the pipeline's images without
# running a task (CmdInspect.groovy, ContainersInspector.renderJson), for the pre-pull below;
# bounded, for a pipeline whose configuration takes long to read. 30 min: on a slow shared file
# system (login1, round 19) the inspections that ended took 336 to 894 s and 900 s cut others.
INSPECT_S = 1800
# `--foreground` keeps the listing in the head's process group, so a Cancel's signal reaches
# it; the cancel marker, written before the signal, is checked again after it, so the engine
# never starts once the run is cancelled (CR-P3T27-01).
_LIST_RULES = (
    "(umask 077; {timeout} --foreground {s} {command} > {tmp} 2> {err}) &&\n"
    "  {mv} -f {tmp} {rules} ||\n"
    "  {{ {rm} -f {tmp}\n"
    "    spectio_f=; spectio_w=\n"
    "    while IFS= read -r spectio_l; do\n"
    '      [ -z "${{spectio_l//[[:space:]]/}}" ] && continue\n'
    '      [ -z "$spectio_f" ] && spectio_f=$spectio_l\n'
    "      case $spectio_l in *Error*|*Exception*) spectio_w=$spectio_l; break;; esac\n"
    "    done < {err} 2>/dev/null\n"
    "    spectio_w=${{spectio_w:-$spectio_f}}; spectio_w=${{spectio_w//[^[:print:]]/ }}\n"
    '    echo "spectio: snakemake --list-rules failed: ${{spectio_w:0:200}}'
    ' (stages from the rule files)" >&2; }}\n'
    "{rm} -f {err}\n"
    "[ -e {cancel} ] && exit 143\n"
)
# The launch's extra engine packages (`engine_packages`, inbox #265): a Snakefile with no rule
# tells which Python the engine runs on, then `runner.enginepkgs` installs for it, before the
# first command that reads the pipeline's Snakefile.
_PROBE = "import sys\nwith open({out!r}, 'w') as out:\n    out.write(sys.executable)\n"
_ENGINE_PACKAGES = (
    "printf %s {text} > {probe} &&\n"
    "  {timeout} --foreground {s} {command} > /dev/null &&\n"
    "  {python} -m spectio.runner.enginepkgs {out} {cache} {pylib} {uv} {packages} || exit 1\n"
    "[ -e {cancel} ] && exit 143\n"
)
# The Snakemake conda environments, built where the network is: the jobs run their own `snakemake`
# with the same `--conda-prefix` (spawn_jobs.py:320-331, v9.27.2) and would otherwise build each
# environment on a compute node, which has no route to the channel (inbox #230, a). One bounded
# step before the engine, like the image pre-pull; a failure is logged and the engine starts anyway,
# and builds what is missing itself before it submits a job (`workflow.py:1328-1339`, v9.21.0).
# Snakemake builds with no lock, so at the cap `runner.capped` stops the pre-build's `conda` too:
# left running, it wrote into the prefix the engine was building again, and the jobs found the
# environment broken.
CONDA_PREBUILD_S = 3600
_CONDA_PREBUILD = (
    # tee through a process substitution, not a pipe: a conda child left by the time cap would
    # hold a pipe open and the engine would never start.
    "{python} -I -m spectio.runner.capped {s} {command} > >({tee} {log}) 2>&1\n"
    "spectio_rc=$?\n"
    "if [ $spectio_rc != 0 ]; then\n"
    '  spectio_why="exit $spectio_rc"; [ $spectio_rc = 124 ] && spectio_why="no end after {s} s"\n'
    "  spectio_said=$({python} -c {said} {log})\n"
    '  echo "spectio: snakemake --conda-create-envs-only failed (the engine builds what'
    ' is missing): $spectio_why: $spectio_said" >&2\n'
    "fi\n"
    "{rm} -f {log}\n"
    "[ -e {cancel} ] && exit 143\n"
)
# The last line of the pre-build's output, secrets masked, as for the image inspection.
_LAST_SAID = (
    "import pathlib, sys; from spectio.runner.prepull import last_said; "
    "print(last_said(pathlib.Path(sys.argv[1])))"
)
# A Resume (P1 Task 30, dev-env §15.3 req. 16) runs in the parent's launch directory: the engine
# starts only if `stat .` there gives the device and inode the runner checked, under umask 022.
_RESUME = (
    '[ "$({stat} -c %d:%i .)" = {dev}:{ino} ] ||\n'
    "  {{ echo 'spectio: the launch directory is not the one checked (req. 16)' >&2; exit 1; }}\n"
    "umask 022\n"
)
# The engine starts in a subshell, whose INT and TERM are not trapped, and which checks the
# cancel marker first: a Cancel writes it before its SIGTERM, so a SIGTERM that a trapping shell
# took before the engine started is never lost; one after the check reaches the subshell, or
# the engine it became (bash execs the last command). Without it the engine could still start
# after a Cancel and run until its SIGKILL (FU-P3-108a).
_ENGINE = "( [ -e {cancel} ] && exit 143; {command} )\n"
# conda's package cache (#378): on a BeeGFS client, conda's downloads into a shared directory read
# back empty, so each launch gets a private (0700) node-local one, removed when the head exits.
# Under /tmp, never $TMPDIR: a login profile may point TMPDIR at the shared scratch (seen on a
# cluster, 2026-11-25), where the downloads fail the same way.
CONDA_PKGS_BASE = "/tmp"  # noqa: S108 (mktemp -d: random name, mode 0700)
_CONDA_PKGS = (
    "spectio_pkgs=$({mktemp} -d {template}) || exit 1\n"
    'spectio_rm_pkgs() {{ {rm} -rf -- "$spectio_pkgs"; }}\n'
    "trap spectio_rm_pkgs EXIT\n"
    'export CONDA_PKGS_DIRS="$spectio_pkgs"\n'
)
# The SLURM jobs inherit the engine's variable, and several on one node would share one cache, in
# which conda's concurrent downloads of one package lose each other's `.partial` file. conda
# expands variables in this setting (24.7.1), so each job gets a directory of its own: the
# literal `$SLURM_JOB_ID` is exported, not its value.
_CONDA_PKGS_PER_JOB = """export CONDA_PKGS_DIRS="$spectio_pkgs"/'$SLURM_JOB_ID'\n"""
# An environment file that lists `defaults` makes conda read `repo.anaconda.com`, which a login node
# may not reach while `conda.anaconda.org` is open (round 12, rows 11, 35, 41, 43, 105, 109;
# inbox #232, a). The head points `default_channels` at conda-forge, so `defaults` resolves there
# for the pre-build and the jobs (both read the exported file). Tested on login1, 2026-12-20:
# `conda env create --dry-run` of WeavePop's agat.yaml fails without it and solves with it.
CONDARC_TEXT = "default_channels:\\n  - https://conda.anaconda.org/conda-forge\\n"
_CONDARC = "printf '%b' {text} > {path} || exit 1\nexport CONDARC={path}\n"
SESSION_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
LOCK = ".spectio-launch.lock"  # in the engine's directory, while a head of Spectio runs there
LOCKED = 75  # head.exit's code when another head holds the lock
# The names a run's extra config file is kept as in `.spectio/`, by engine (api §5.7).
KEPT_AS = {"nextflow": ("extra.config",), "snakemake": ("extra.yaml", "extra.json")}
SHA256 = re.compile(r"[0-9a-f]{64}")

# The outer script: {launch}, {inner} and {keep} are quoted by `render_head_script`. Both
# shells trap INT and TERM (a trap, not an ignored signal, which the engine would inherit), so
# that the engine gets Ctrl-C and SIGTERM while they wait for it, and head.exit is written only
# once it has ended. A `.spectio/cancel` there once head.pid is written stops the engine from
# ever starting (CR-P3T09-02). `tee` ignores both, so that the engine's last words still
# reach head.out. The engine runs only while this head holds `.spectio-launch.lock` in the
# engine's directory, created with O_EXCL (`set -C`) and holding the run ID, so that a second
# Spectio head never starts there (dev-env §15.3 req. 16); a lock left by a killed head is
# removed by the runner once that head is proven gone (`resume.clear_stale_lock`). A head that
# cannot write head.pid stops before all of this, so that no head.pid means no engine ran
# (`resume.head_gone`, SEC-P3T30-03).
# The head files are made under `umask 077`, so they are 0600 whatever the inherited umask
# (`read_small` refuses a group-writable file: CR-P3T09-01, SEC-P3T09-01); the engine gets the
# inherited umask back, and the login profile may change it.
# head.exit's epoch is bash's own `%(%s)T` (bash >= 4.2), not `$(date)`: a Cancel's SIGTERM to
# the group kills a child of the tail, which left an epoch-less head.exit that never parses, and
# a run that never ends (FU-P3-77).
# head.out starts with the environment's line (`banner`), before the login profile's output.
_HEAD = """#!/usr/bin/env bash
um=$(umask); umask 077
# Spectio head script: run {run_id}, launch {launch_n}. Written by Spectio at each launch.
cd -- {launch} || exit 1
trap : INT TERM
s=$(</proc/$$/stat); s=${{s##*) }}; read -r -a f <<< "$s"
{{ printf '%s %s %s %s %s\\n' "$$" "${{f[2]}}" "${{f[19]}}" \\
  "$(</proc/sys/kernel/random/boot_id)" "$HOSTNAME" > .spectio/head.pid.tmp &&
  mv -f .spectio/head.pid.tmp .spectio/head.pid; }} || exit 1  # no head.pid, no engine
keep=()
for v in {keep}; do [ -n "${{!v+x}}" ] && keep+=("$v=${{!v}}"); done
lock={lock}
if [ -e .spectio/cancel ]; then
  code=143  # cancelled before the engine ran
elif ! (set -C; printf '%s\\n' {run_id} > "$lock") 2>/dev/null; then
  if [ -e .spectio/cancel ]; then
    code=143  # a Cancel's SIGTERM ended the subshell that takes the lock
  else
    echo "spectio: $lock exists: another Spectio head runs there" > .spectio/head.out
    code={locked}
  fi
else
  {banner} > .spectio/head.out
  (umask "$um"; exec env -i "${{keep[@]}}" bash -l -c {inner} spectio-head) 2>&1 |
    (trap '' INT TERM; exec tee -a .spectio/head.out)
  code=${{PIPESTATUS[0]}}
  # A failed run can leave its SLURM jobs running (round 13); the single-head lock makes the
  # engine directory unique to this run, so only the user's jobs under it are cancelled.
  if [ "$code" != 0 ]; then
    while read -r job dir; do
      case "$dir" in
        {engine_dir}|{engine_dir}/*) {scancel} "$job" >/dev/null 2>&1 || :;;
      esac
    done < <({timeout} 60 squeue -h -u "$USER" -o '%i %Z' 2>/dev/null)
  fi
  {{ [ "$(< "$lock")" = {run_id} ]; }} 2>/dev/null && {rm} -f -- "$lock"
fi
printf '%s %(%s)T\\n' "$code" -1 > .spectio/head.exit.tmp
mv -f .spectio/head.exit.tmp .spectio/head.exit
exit "$code"
"""


def _spectio(spec: LaunchSpec) -> Path:
    return spec.launch_dir / ".spectio"


def _extra(spec: LaunchSpec) -> Path | None:
    """Where the run's extra config file is kept (api §5.7), its name and hash checked again."""
    kept = spec.config_file
    if kept is None:
        return None
    if kept.kept_as not in KEPT_AS[spec.engine] or not SHA256.fullmatch(kept.sha256):
        raise ValueError(f"the config file's name {kept.kept_as[:40]!r} or hash is not allowed")
    return _spectio(spec) / kept.kept_as


def _extra_bytes(kept: ExtraFile) -> bytes:
    """The bytes of the launch command, checked against their SHA-256 before they are kept."""
    if kept.text is None:
        raise ValueError("the config file's bytes are not in the launch command")
    data = kept.text.encode()
    if hashlib.sha256(data).hexdigest() != kept.sha256:
        raise ValueError("the config file's bytes do not match their SHA-256")
    return data


# The config layers, weakest first (api §5.14). A Nextflow launch gets each as one file of the
# one `-c` list, in this order (the later file wins, N1); a Snakemake launch gets each as one
# `--profile` directory, in the same order (profiles merge per top-level key, the later wins).
LAYER_IDS = ("0-spectio", "1-engine", "2-run-settings", "3-this-run")
_ORDER = {name: n for n, name in enumerate(LAYER_IDS)}


def _layers(spec: LaunchSpec) -> list[ConfigLayer]:
    """The run's config layers, checked again where they are used (a hand-built spec): each
    file is this engine's name for its id, no id twice, weakest first. A Snakemake launch has
    no `0-spectio` layer: its SLURM values, software and resources stay command-line flags."""
    found = list(spec.config_layers)
    names = [layer.id for layer in found]
    if len(set(names)) != len(names) or names != sorted(names, key=_ORDER.__getitem__):
        raise ValueError("the config layers are each id once, weakest first")
    for layer in found:
        if spec.engine == "nextflow":
            expected = f"{layer.id}.config"
        elif layer.id == "0-spectio":
            raise ValueError("a Snakemake launch has no 0-spectio layer")
        else:
            expected = f"profiles/{layer.id}/config.yaml"
        if layer.file != expected:
            raise ValueError(f"the {layer.id} layer's file is not {expected}")
    return found


def _layer_text(layer: ConfigLayer) -> str:
    """A layer's text, its SHA-256 checked; a path layer the server could not read is read
    here, on the runner side (api §5.14). Raises ValueError for a text that changed or a path
    that cannot be read."""
    if layer.text is not None:
        if hashlib.sha256(layer.text.encode()).hexdigest() != layer.sha:
            raise ValueError(f"the {layer.id} layer does not match its SHA-256")
        return layer.text
    if layer.path is None:
        raise ValueError(f"the {layer.id} layer has neither text nor a path")
    if not stat.S_ISREG(os.stat(layer.path).st_mode):
        raise ValueError(f"the {layer.id} layer's path is not a regular file")
    with open(layer.path, "rb") as f:
        data = f.read(MAX_LAYER_TEXT + 1)
    if len(data) > MAX_LAYER_TEXT:
        raise ValueError(f"the {layer.id} layer's file is larger than {MAX_LAYER_TEXT // 1024} KiB")
    return data.decode()


def _nextflow_configs(spec: LaunchSpec) -> list[Path]:
    """The `-c` files: the run's own extra file first, then the layers weakest first; Spectio's
    one generated file when the launch has no layers (today's behaviour, api §5.7)."""
    files = [p for p in (_extra(spec),) if p is not None]
    layers = _layers(spec)
    own = [layer.file for layer in layers] if layers else ["spectio.config"]
    if spec.skip:
        own.append(GATE_CONFIG)  # last, so that no layer turns a later stage back on (T12)
    return [*files, *(_spectio(spec) / name for name in own)]


def _scenario_profile(spec: LaunchSpec) -> str:
    """A test scenario's workflow profile (api §5.6, 2026-12-08), by its path in the pipeline,
    checked again."""
    return str(spec.location / check_pipeline_path(spec.workflow_profile or ""))


def _profile_args(spec: LaunchSpec) -> list[str]:
    """Each layer as one `--profile` directory, weakest first (api §5.14). The pipeline's own
    `profiles/default` is an implicit workflow profile that Snakemake reads after those and
    which would win: it is turned off and re-injected as the first `--profile`, so its values
    are the weakest (spike §1.7)."""
    layers = _layers(spec)
    if not layers:
        return []
    args: list[str] = []
    default = spec.location / "profiles" / "default"
    if spec.workflow_profile is not None:  # a test scenario's, in place of the default
        args += ["--workflow-profile", "none", "--profile", _scenario_profile(spec)]
    elif not spec.profiles and default.is_dir():  # a chosen profile is placed by the caller
        args += ["--workflow-profile", "none", "--profile", str(default)]
    for layer in layers:
        args += ["--profile", str(_spectio(spec) / "profiles" / layer.id)]
    return args


def status_command(accounting: bool | None) -> str | None:
    """The `--slurm-status-command` for what `site_accounting` found: `sacct` on a site with
    accounting, `squeue` on one without, and None when unknown, so the plugin's default stands."""
    if accounting is None:
        return None
    return "sacct" if accounting else "squeue"


def engine_args(spec: LaunchSpec) -> list[str]:
    """The engine's arguments after `engine_cmd`, each one word."""
    spectio = _spectio(spec)
    params = str(spectio / "params.json")
    profiles = spec.profiles
    for name in profiles:
        if not PROFILE.fullmatch(name):
            raise ValueError(f"profile name {name!r} is not allowed")
    if spec.engine == "snakemake" and len(profiles) > 1:
        raise ValueError("a Snakemake launch takes one profile")
    if spec.engine == "snakemake" and spec.process_overrides:
        raise ValueError("only a Nextflow launch takes process_overrides")
    if spec.skip and (spec.engine != "nextflow" or spec.target is not None):
        raise ValueError("only a whole Nextflow pipeline stops at a gate")
    target = spec.target
    if spec.engine == "nextflow":
        if any((spec.workdir, spec.params_file, spec.workflow_profile, spec.targets)):
            raise ValueError("only a Snakemake launch takes a pipeline's own test")
        if spec.set_resources:
            raise ValueError("only a Snakemake launch takes set_resources")
        script = spec.location
        if spec.main_script is not None and target is None:  # #351, checked again here
            if not MAIN_SCRIPT.fullmatch(spec.main_script):
                raise ValueError(f"main script {spec.main_script[:40]!r} is not allowed")
            # by its path: Nextflow 26.10.4 ignores `-main-script` for a local directory, and
            # reads the directory's nextflow.config for a script path (checked 2026-11-25)
            script = spec.location / spec.main_script
        args = ["run", str(script)] if target is None else _module_run(spec, target)
        args += ["-params-file", params]
        # The user's file first, Spectio's own last, so that its generic keys win (api §5.7);
        # the config layers follow weakest first, and the later file wins (N1, api §5.14).
        configs = [str(p) for p in _nextflow_configs(spec)]
        if len(configs) > 1 and "," in str(spectio):
            raise ValueError("a comma in the launch directory would split -c's list of files")
        args += ["-c", ",".join(configs), "-work-dir", str(spec.engine_work_dir)]
        if profiles:
            args += ["-profile", ",".join(profiles)]
        if spec.resume_of is not None:
            session = spec.resume_of.engine_session_id
            if session is not None and not SESSION_ID.fullmatch(session):
                raise ValueError(f"engine_session_id {session!r} is not a UUID (req. 16)")
            args += ["-resume", *([session] if session else [])]
    else:
        run = _run(spec)
        if "cpus" in run:  # refused by `POST /runs` too (api §5.7)
            raise ValueError("Snakemake takes CPUs from each rule's threads")
        if (run or spec.set_resources) and profiles:
            raise ValueError(f"the profile {profiles[0]} sets the resources")
        if profiles and spec.workflow_profile is not None:
            raise ValueError("a Snakemake launch takes one profile")
        # The software deploys, as a profile would ask it (inbox #161), without a profile only.
        # Right before `--logger`: the method flag takes one or more values, so an always-present
        # flag must follow it, never extra_args' first word (CR-03).
        software = [] if profiles else _software_args(spec)
        args = [*_snakemake_base(spec, target), *software, "--logger", "spectio"]
        if spec.resume_of is not None:  # `snakemake/cli.py:919-922`, v9.27.1
            args.append("--rerun-incomplete")
        if spec.slurm is not None:
            # The SLURM plugin deletes a job's log when the job succeeds; kept, every job has
            # its log while the run directory exists (architecture §13.7, `slurm.py:209-243`).
            args += ["--executor", "slurm", "--slurm-keep-successful-logs"]
            # The plugin 2.8.0 picks sacct as its status command whenever sacct is on PATH
            # (`_get_status_command_default`, `__init__.py:76-95`); on a site without slurmdbd
            # sacct exits 1, the executor drops its jobs and the run hangs (FU-P3-106b), so the
            # site's accounting decides — and a user's own flag in extra_args is never doubled.
            if (cmd := status_command(spec.slurm_accounting)) is not None and not any(
                arg == "--slurm-status-command" or arg.startswith("--slurm-status-command=")
                for arg in spec.extra_args
            ):
                args += ["--slurm-status-command", cmd]
        if profiles:
            # The profile owns resources and concurrency: `--default-resources` here would
            # replace its whole `default-resources` (CR-P3T09-06), so the environment's SLURM
            # values apply only to a launch without a profile.
            chosen = str(spec.location / "profiles" / profiles[0])
            if spec.config_layers:
                # A workflow profile is read after every `--profile` and would win over the
                # layers (S10): it goes first as a plain `--profile` instead (spike §1.7).
                args += ["--workflow-profile", "none", "--profile", chosen, *_profile_args(spec)]
            else:
                args += ["--workflow-profile", chosen]
        else:
            # A test scenario's own profile (api §5.6, 2026-12-08), in place of the pipeline's
            # `profiles/default`, as its CI passes it; with layers, `_profile_args` places it. It
            # owns neither the software nor the concurrency: its CI passes those beside it, and
            # so does Spectio, below.
            if spec.workflow_profile is not None and not _layers(spec):
                args += ["--workflow-profile", _scenario_profile(spec)]
            # The config layers, weakest first (api §5.14), before the resources and concurrency
            # below, which stay where they are (a profile owns those: CR-P3T09-06).
            args += _profile_args(spec)
            if spec.slurm is not None:
                resources = _slurm_resources(spec.slurm, run)
                if (time := _default_time(spec)) is not None:
                    resources.append(f"runtime={time}")
                if resources:
                    args += ["--default-resources", *resources]
            args += _set_resources(spec)
            if _retries(spec):
                args += ["--retries", "1"]
            if spec.slurm is not None:
                # `--cores` only caps threads there, so it does not stand in (inbox #250)
                if not any(_sets_jobs(arg) for arg in spec.extra_args):
                    args += ["--jobs", str(SLURM_JOBS)]
            elif not any(_sets_concurrency(arg) for arg in spec.extra_args):
                if _cap(spec.local, "cpus") is None:
                    args += ["--cores", "all"]
    args += spec.extra_args
    if spec.engine == "snakemake":
        # Last, after `extra_args` and a workflow profile, so that none lifts them (api §5.4,
        # SEC-P3FU86A-02, SEC-PRE-FU86-R1-02); a later `--cores` wins over an earlier `--jobs`
        # or a profile's `cores` (Snakemake 9.27.1 `cli.py:2103-2109`). A bare `--` would turn
        # them into targets (SEC-P3FU86A-R3-01).
        if "--" in spec.extra_args:
            raise ValueError("a bare -- in [engines] extra_args.snakemake is not allowed")
        if target is not None and any(_stops(arg) for arg in spec.extra_args):
            # A target never meets a stop flag: those belong to stage gates (api §5.10).
            raise ValueError("[engines] extra_args.snakemake holds a stop flag beside a target")
        if spec.slurm is not None:
            # `--cpus-per-task 0` is refused by sbatch: a rule that declares `threads: 0` runs
            # with 1 (inbox #224). Before `--cores`, which ends the flag's list of values; a rule
            # the user's own `--set-threads` names keeps their value.
            zero = [
                f"{rule}=1"
                for rule in zero_thread_rules(spec.location)
                if not any(arg.startswith(f"{rule}=") for arg in spec.extra_args)
            ]
            if zero:
                args += ["--set-threads", *zero]
            if not profiles and not any(_sets_concurrency(arg) for arg in spec.extra_args):
                args += ["--cores", str(SLURM_CORES)]
            args += ["--local-cores", str(LOCAL_CORES)]
        else:
            args += _local_caps(spec.local, _run(spec))
    return args


def _int(value: object, low: int, high: int) -> int:
    """`value` when it is an int in its bounds: checked again where it is used
    (SEC-PRE-FU86-R1-06)."""
    if type(value) is not int or not low <= value <= high:
        raise ValueError(f"{value!r} is not an integer from {low} to {high}")
    return value


MEM_MIB = (1, 4_194_304)
TIME_MIN = (1, 43_200)
_RUN_BOUNDS = {"cpus": (1, 256), "mem_mib": MEM_MIB, "time_min": TIME_MIN}


def _run(spec: LaunchSpec) -> dict[str, int]:
    """The run's `default_resources` that are set (api §5.7), each checked again here."""
    found = spec.default_resources
    if found is None:
        return {}
    values = {key: getattr(found, key) for key in _RUN_BOUNDS}
    return {k: _int(v, *_RUN_BOUNDS[k]) for k, v in values.items() if v is not None}


FLOOR_MEM_MIB = 1024  # a SLURM job asks for 1 GiB at least; its CPU floor, 1, is the bound


def _floor(spec: LaunchSpec, mib: int) -> int:
    """`mib` raised to the floor of a SLURM job (api §5.7); any other job keeps it."""
    return max(mib, FLOOR_MEM_MIB) if spec.slurm is not None else mib


def floor_notes(spec: LaunchSpec) -> list[str]:
    """What the floor raises in this launch, in words: the banner of head.out shows them."""
    if spec.slurm is None:
        return []
    asked = {"memory": _run(spec).get("mem_mib", spec.slurm.mem_mib)}
    for rule, values in sorted((spec.set_resources or {}).items()):
        asked[f"rule {rule} memory"] = values.mem_mib
    for selector, process in sorted((spec.process_overrides or {}).items()):
        asked[f"process {selector} memory"] = process.mem_mib
    return [
        f"{name} raised from {mib} to {FLOOR_MEM_MIB} MiB"
        for name, mib in asked.items()
        if mib is not None and mib < FLOOR_MEM_MIB
    ]


_OWN_RETRY = re.compile(r"^\s*['\"]?(set-resources|retries|restart-times)['\"]?\s*:", re.M)
_OWN_RETRY_ARGS = ("--set-resources", "--retries", "--restart-times", "-T")
# The first release whose `--set-resources` expressions see `wildcards` (v9.22.0
# `resources.py:809`); before it, the whole expression reaches the job as text (inbox #249)
_RETRY_FLOOR = (9, 22)


def _evaluates_retry(version: str | None) -> bool:
    found = re.match(r"(\d+)\.(\d+)", version or "")
    return found is not None and (int(found[1]), int(found[2])) >= _RETRY_FLOOR


def _retries(spec: LaunchSpec) -> bool:
    """Whether this launch retries an out-of-memory or timed-out job with more (api §5.7): a
    SLURM Snakemake launch with accounting on an engine that evaluates the expressions, unless a
    profile or `extra_args` already sets rule resources or retries, which a command-line flag
    would replace."""
    if spec.engine != "snakemake" or spec.slurm is None or spec.profiles:
        return False
    if spec.slurm_accounting is False or not _evaluates_retry(spec.engine_version):
        return False
    if any(arg.split("=", 1)[0] in _OWN_RETRY_ARGS for arg in spec.extra_args):
        return False
    return not any(_OWN_RETRY.search(text) for text in _smk_config_texts(spec))


def _smk_config_texts(spec: LaunchSpec) -> list[str]:
    """The layers and the pipeline's own profile files a Snakemake launch reads."""
    texts = [_layer_text(layer) for layer in _layers(spec)]
    dirs = [spec.location / "profiles/default", spec.location / "workflow/profiles/default"]
    if spec.workflow_profile is not None:
        dirs.append(Path(_scenario_profile(spec)))
    for directory in dirs:
        for path in sorted(directory.glob("config*.yaml")):
            texts.append(path.read_text(errors="replace"))
    return texts


# A config line that sets a process's time: `time =`, `process.time =`, not `max_time =`
_NF_OWN_TIME = re.compile(r"(?<!\w)time\s*=(?!=)")


def _default_time(spec: LaunchSpec) -> int | None:
    """`spec.default_time_min` where nothing else sets a time (api §5.4): not the launch, the
    compute or the profile, and not the pipeline, whose values ours would replace. A rule's
    `runtime` and a process's `time` directive win by the engine's own precedence."""
    if spec.default_time_min is None or spec.slurm is None:
        return None
    if spec.slurm.time_min is not None or "time_min" in _run(spec):
        return None
    if spec.engine == "nextflow":
        if spec.location == Path():  # the server's preview: the pipeline is not at hand
            return None
        configs = [spec.location / "nextflow.config", *sorted(spec.location.glob("conf/*.config"))]
        texts = [path.read_text(errors="replace") for path in configs if path.is_file()]
        if spec.config_file is not None:  # Spectio's file comes after it in `-c` and would win
            texts.append(spec.config_file.text or "")
        if any(_NF_OWN_TIME.search(text) for text in texts):
            return None
    else:
        texts = _smk_config_texts(spec)
        own = [text for text in texts if "default-resources" in text]
        # `--default-resources` replaces a profile's whole list: added only when it has no
        # `runtime`, and the launch sends that flag anyway
        if own and (
            any(re.search(r"\bruntime\b", text) for text in own)
            or not _slurm_resources(spec.slurm, _run(spec))
        ):
            return None
    return _int(spec.default_time_min, *TIME_MIN)


def _set_resources(spec: LaunchSpec) -> list[str]:
    """One `--set-resources` with a `rule:resource=value` per value set (api §5.7). It beats a
    value the rule declares itself, `mem` included (Snakemake 9.27.1, checked 2026-12-20). On a
    launch that retries, each known value is an expression of `attempt` (`runner/retry.py`):
    the user's, else the rule's literal, else the environment's or the run's default."""
    values: dict[tuple[str, str], int] = {}
    for rule, given in sorted((spec.set_resources or {}).items()):
        if not re.fullmatch(RULE_NAME, rule):
            raise ValueError(f"{rule!r} is not a rule name")
        for key, name, bounds in (
            ("mem_mib", "mem_mb", MEM_MIB),
            ("time_min", "runtime", TIME_MIN),
        ):
            if (value := getattr(given, key)) is not None:
                value = _int(value, *bounds)
                values[rule, name] = _floor(spec, value) if key == "mem_mib" else value
    retrying = _retries(spec)
    if retrying:
        run = _run(spec)
        mem = run.get("mem_mib", spec.slurm.mem_mib)
        defaults = (
            None if mem is None else _floor(spec, mem),
            run.get("time_min", spec.slurm.time_min or _default_time(spec)),
        )
        for rule, own in literal_resources(spec.location).items():
            if not re.fullmatch(RULE_NAME, rule):
                continue
            for name, value, default in zip(("mem_mb", "runtime"), own, defaults, strict=True):
                base = default if value is None else value
                if base is not None and base is not False:
                    values.setdefault((rule, name), base)
    entries = []
    for (rule, name), value in sorted(values.items()):
        if retrying:
            call = "mem" if name == "mem_mb" else "runtime"
            value = f"__import__('spectio_retry').{call}('{rule}',wildcards,attempt,{value})"
        entries.append(f"{rule}:{name}={value}")
    return ["--set-resources", *entries] if entries else []


def _cap(local: LocalValues | None, key: str) -> int | None:
    value = None if local is None else getattr(local, key)
    if value is None:
        return None
    return _int(value, *((1, 256) if key == "cpus" else MEM_MIB))


# The `--software-*` flags of a Snakemake launch without a workflow profile (inbox #161): a
# profile owns its software settings, as it owns its resources (CR-P3T09-06).
SOFTWARE_METHOD = "--software-deployment-method"
SOFTWARE_PREFIXES = {"conda": "--conda-prefix", "apptainer": "--apptainer-prefix"}
APPTAINER_ARGS = "--apptainer-args"
# The tools' own download caches under the software cache (inbox #161): directory, tool and
# the variable that points the tool at it. conda's package cache is not here: the head script
# makes it per launch on node-local storage instead (#378).
SOFTWARE_CACHES = {
    "apptainer-cache": ("apptainer", "APPTAINER_CACHEDIR"),
}


def _cache_dirs(spec: LaunchSpec) -> list[str]:
    """The software cache's directories a launch uses: each deployed tool's prefix and its own
    cache; none beside a workflow profile, which owns its software (CR-02)."""
    if spec.software_cache is None or spec.profiles:
        return []
    caches = [name for name, (tool, _) in SOFTWARE_CACHES.items() if tool in spec.software]
    return [*(t for t in SOFTWARE_PREFIXES if t in spec.software), *caches]


def _private_dir(path: Path) -> None:
    """`path` and its missing parents, each made here 0700 whatever the umask (SEC-362-04); a
    directory that exists keeps its mode, so a cache the user chose is never changed (CR-01)."""
    if path.is_dir():
        return
    _private_dir(path.parent)
    with contextlib.suppress(FileExistsError):  # another launch made it meanwhile
        os.mkdir(path, 0o700)
        os.chmod(path, 0o700)


def _sets_software(arg: str, flag: str) -> bool:
    """`arg` is the flag, with or without its value attached."""
    return arg == flag or arg.startswith(flag + "=")


def _software_args(spec: LaunchSpec) -> list[str]:
    """The software the environment's snapshot asks a Snakemake launch to deploy with (inbox
    #161): `--software-deployment-method` with each tool in the user's order, then each tool's
    prefix — Apptainer's images in the per-user image cache when there is one, the others
    under the software cache — so they are built once and found by every run, a resume's too;
    then the environment's Apptainer arguments. A flag the user already gives in extra_args is
    never doubled, as with `--slurm-status-command`; checked again here, as the SLURM names
    are (SEC-PRE-FU86-R1-06)."""
    values = spec.software
    if not values:
        return []
    if any(not isinstance(v, str) or v not in SOFTWARE_PREFIXES for v in values):
        raise ValueError("software is each tool named at most once: conda, apptainer")
    if len(set(values)) != len(values):
        raise ValueError(f"software names a tool twice: {values[:5]}")
    given = spec.extra_args
    args = []
    if not any(_sets_software(arg, SOFTWARE_METHOD) for arg in given):
        args += [SOFTWARE_METHOD, *values]
    for tool, prefix in SOFTWARE_PREFIXES.items():
        if tool in values and not any(_sets_software(arg, prefix) for arg in given):
            # Apptainer's images: the per-user image cache, not the shared software cache
            if tool == "apptainer" and spec.image_cache is not None:
                args += [prefix, str(spec.image_cache)]
            elif spec.software_cache is not None:
                args += [prefix, str(spec.software_cache / tool)]
    if spec.apptainer_args and not APPTAINER_WORDS.fullmatch(spec.apptainer_args):
        raise ValueError("the Apptainer arguments hold a character a shell would read")
    if spec.apptainer_args and not any(_sets_software(arg, APPTAINER_ARGS) for arg in given):
        # One word, `=`-joined: a value such as `--nv` would otherwise be read as a flag (CR-02)
        args.append(f"{APPTAINER_ARGS}={spec.apptainer_args}")
    return args


def _conda_prebuild_args(spec: LaunchSpec) -> list[str] | None:
    """The arguments of `snakemake --conda-create-envs-only` for a launch that deploys with conda
    (inbox #230): the rule listing's, plus the software flags the engine gets (`--use-conda` or
    a method list that names conda, in the user's extra_args or Spectio's own). None for any other
    launch; a workflow profile owns its software, which is not read here."""
    if spec.engine != "snakemake" or spec.profiles:
        return None
    software = _software_args(spec)
    both = [*software, *spec.extra_args]
    methods: list[str] = []  # the values of the last method flag: its `=` value, or the words
    for i, arg in enumerate(both):  # up to the next flag
        if _sets_software(arg, SOFTWARE_METHOD):
            methods = [arg.partition("=")[2]] if "=" in arg else []
            methods += itertools.takewhile(lambda w: not w.startswith("-"), both[i + 1 :])
    if "--use-conda" not in both and "conda" not in methods:
        return None
    args = [*_snakemake_base(spec), *software, *spec.extra_args]
    if not any(_sets_concurrency(arg) for arg in spec.extra_args):
        # The launch's own `--cores` (the same cases as above): a rule that uses a fraction of
        # the cores makes Snakemake stop with "total number of cores to be defined" without it
        # (round 12 rows 102 and 110).
        if spec.slurm is not None:
            cores = str(SLURM_CORES)
        else:
            cores = str(cpus) if (cpus := _cap(spec.local, "cpus")) is not None else "all"
        args += ["--cores", cores]
    return [*args, "--conda-create-envs-only"]


def _checked(key: str, value: str) -> str:
    """A `constraint` or `gres` checked again before it is written (#401), as the names are."""
    if not {"constraint": CONSTRAINT, "gres": GRES}[key].fullmatch(value):
        raise ValueError(f"{value[:40]!r} is not a SLURM {key}")
    return value


def _slurm_resources(slurm: SlurmValues, run: dict[str, int]) -> list[str]:
    """`--default-resources` values: partition, account, constraint and gres as Python string
    literals (the plugin reads `slurm_partition`, `slurm_account`, `constraint`, `gres`), since
    Snakemake evaluates each value after expanding `~` and `$` (9.27.1 `resources.py:801-825`)
    and a SLURM name holds no quote (SEC-PRE-FU86-01), checked again here; integers as such.
    The run's time and memory replace the environment's, in this one list (api §5.7)."""
    found = [
        f"slurm_{key}='{slurm_name(value)}'"
        for key, value in (("partition", slurm.partition), ("account", slurm.account))
        if value
    ]
    # The plugin quotes `constraint` (`submit_string.py` `safe_quote`) and checks `gres`
    # (`utils.py` `set_gres_string`, which refuses `-`, `,` and `=`), 2.8.0.
    found += [
        f"{key}='{_checked(key, value)}'"
        for key, value in (("constraint", slurm.constraint), ("gres", slurm.gres))
        if value
    ]
    if (time := run.get("time_min", slurm.time_min)) is not None:
        found.append(f"runtime={_int(time, *TIME_MIN)}")
    if (mem := run.get("mem_mib", slurm.mem_mib)) is not None:
        found.append(f"mem_mb={max(_int(mem, *MEM_MIB), FLOOR_MEM_MIB)}")  # the SLURM floor
    return found


def _local_caps(local: LocalValues | None, run: dict[str, int]) -> list[str]:
    """The caps of a `local` environment: one `--default-resources` list, bare (Snakemake's
    own, so a rule that declares no memory still counts some) or with the run's values (api
    §5.7), then `--resources mem_mb`, and `--cores`."""
    args = []
    mem = _cap(local, "mem_mib")
    own = [f"{n}={run[k]}" for k, n in (("mem_mib", "mem_mb"), ("time_min", "runtime")) if k in run]
    if mem is not None or own:
        args += ["--default-resources", *own]
    if mem is not None:
        args += ["--resources", f"mem_mb={mem}"]
    if (cpus := _cap(local, "cpus")) is not None:
        args += ["--cores", str(cpus)]
    return args


def _module_run(spec: LaunchSpec, target: RunTarget) -> list[str]:
    """`module run <name> -version <v>` for a registry module, always pinned (api §5.10, #161
    §D); `module run <dir>` for a local one, whose version is its `meta.yml`'s."""
    if target.kind != "module":
        raise ValueError(f"a Nextflow run cannot target a {target.kind}")
    if target.source != "registry":
        return ["module", "run", str(spec.location)]
    version = target.version
    if version is None or version == "latest" or not VERSION.fullmatch(version):
        raise ValueError("a registry module runs at a pinned version")
    if not REGISTRY_NAME.fullmatch(target.name) or str(spec.location) != target.name:
        raise ValueError(f"{target.name!r} is not a registry module name")
    return ["module", "run", target.name, "-version", version]


# Snakemake options that stop or limit a run; gates own them, a target never meets them.
STOP_FLAGS = ("--until", "--omit-from", "--allowed-rules", "--forcerun")
STOP_SHORT = "UOR"  # `-U`, `-O`, `-R`, also attached (`-Umerge`) or grouped (`-pU`, `-nRx`)
# Snakemake options that are prefixes of a stop flag: argparse takes an exact name first
EXACT = ("--force",)


def _stops(arg: str) -> bool:
    """A stop flag, or what argparse reads as one: a short form, or a long one's prefix."""
    if not arg.startswith("--"):  # a short cluster with U, O or R anywhere: refused whole
        return arg.startswith("-") and any(letter in STOP_SHORT for letter in arg[1:])
    name = arg.split("=", 1)[0]
    return len(name) > 2 and name not in EXACT and any(flag.startswith(name) for flag in STOP_FLAGS)


def _snakemake_base(spec: LaunchSpec, target: RunTarget | None = None) -> list[str]:
    if spec.main_script is not None:  # a Snakefile by its path in the pipeline, checked again
        snakefile = spec.location / check_pipeline_path(spec.main_script)
    else:
        snakefile = spec.location / "workflow" / "Snakefile"
        if not snakefile.is_file():
            snakefile = spec.location / "Snakefile"
    rule: list[str] = []
    if target is not None:
        if target.kind != "rule" or not RULE.fullmatch(target.name):
            raise ValueError(f"{target.name!r} is not a rule name")
        # A positional right after `--directory D`: after `--configfile`, which takes several
        # values, it would be read as a config file (spike module-run, finding 6).
        rule = [target.name]
    if spec.targets:  # a test scenario's files (api §5.6, 2026-12-08), placed as a rule is
        if target is not None:
            raise ValueError("a run targets a rule or files, not both")
        if len(spec.targets) > MAX_TARGETS:
            raise ValueError(f"at most {MAX_TARGETS} targets")
        # each a path inside the pipeline's rule: never `-`-led, so never read as an option
        rule = [check_pipeline_path(t) for t in spec.targets]
    # "Multiple files overwrite each other in the given order" (api §5.7): the pipeline's own
    # config file first, by its path in the pipeline, so that a Snakefile reading
    # `workflow.configfiles[0]`'s neighbours finds them (T1 issue 1); then the user's, then the
    # form's
    own = None if spec.params_file is None else spec.location / check_params_file(spec.params_file)
    found = (own, _extra(spec), _spectio(spec) / "params.json")
    files = [str(p) for p in found if p is not None]
    return [
        "--snakefile",
        str(snakefile),
        "--directory",
        str(_run_dir(spec)),
        *rule,
        "--configfile",
        *files,
    ]


def list_rules_args(spec: LaunchSpec) -> list[str]:
    """`--list-rules` with the launch's Snakefile, configuration and extra arguments."""
    return _snakemake_base(spec) + spec.extra_args + ["--list-rules"]


def _sets_jobs(arg: str) -> bool:
    """`--jobs` or `-j`, with or without its value attached."""
    return arg.split("=", 1)[0] == "--jobs" or arg.startswith("-j")


def _sets_concurrency(arg: str) -> bool:
    """`--cores`, `--jobs`, `-c` or `-j`, with or without its value attached."""
    return arg.split("=", 1)[0] in ("--cores", "--jobs") or arg[:2] in ("-c", "-j")


def engine_env(spec: LaunchSpec) -> dict[str, str]:
    """What the head script exports after the login profile, before the engine runs."""
    env = {
        "SPECTIO_RUN_ID": spec.run_id,
        "SPECTIO_LAUNCH_N": str(spec.launch_n),
        "SPECTIO_SPOOL_DIR": str(_spectio(spec) / "events"),
    }
    if spec.engine == "nextflow":
        env["NXF_PLUGINS_DEFAULT"] = f"nf-spectio@{NF_SPECTIO_VERSION}"  # never -plugins (#69)
        # Where `write_launch_files` unpacks nf-spectio, whatever NXF_HOME the login profile
        # sets: the engine never looks for it elsewhere, nor in the registry (SEC-P3T09-03).
        env["NXF_PLUGINS_DIR"] = str(nf_plugin_copy({**os.environ, **spec.env}).parent)
        env["NXF_ANSI_LOG"] = "false"
        # One engine log per run: `.nextflow.log` rolls at each start in the same directory
        # (architecture §13.7, `LoggerHelper.groovy:301-322`).
        env["NXF_LOG_FILE"] = str(_spectio(spec) / "nextflow.log")
        if spec.nxf_opts:
            env["NXF_OPTS"] = spec.nxf_opts
        # Off ([engines] nextflow_task_metrics = false): nf-spectio's enableMetrics() goes off,
        # the trace record loses %cpu and peak_rss (not realtime), and the task wrapper's
        # `command -v ps` no longer fails a container without procps (architecture §13.7).
        if not spec.task_metrics:
            env["SPECTIO_TASK_METRICS"] = "false"
        if spec.nxf_syntax_parser is not None:  # #368: re-checked, the spec may be hand-built
            if spec.nxf_syntax_parser not in ("v1", "v2"):
                raise ValueError(
                    f"NXF_SYNTAX_PARSER: {spec.nxf_syntax_parser!r} is not 'v1' or 'v2'"
                )
            env["NXF_SYNTAX_PARSER"] = spec.nxf_syntax_parser
        # The per-user Apptainer image cache: both names, whichever Nextflow reads; a value
        # in spec.env wins, applied after.
        if spec.image_cache is not None:
            for name in ("NXF_SINGULARITY_CACHEDIR", "NXF_APPTAINER_CACHEDIR"):
                if name not in spec.env:
                    env[name] = str(spec.image_cache)
    elif spec.software_cache is not None:
        # Apptainer's layers otherwise cache under ~/.apptainer/cache [to be validated]: kept
        # beside the environments instead (inbox #161). conda's package cache is the head
        # script's own, per launch (#378), never the software cache's.
        for name in _cache_dirs(spec):
            if name in SOFTWARE_CACHES:
                env[SOFTWARE_CACHES[name][1]] = str(spec.software_cache / name)
    env.update(spec.env)
    for key, value in spec.site_env.items():  # re-checked: the spec may be hand-built
        env[key] = env_value(key, value)
    for name in env:
        if not ENV_NAME.fullmatch(name):
            raise ValueError(f"{name!r} is not a variable name")
    return env


# The `inspect` options that name a launch's configuration; `-work-dir` and the extra
# arguments are dropped, `inspect` writes no task files.
INSPECT_FLAGS = ("-params-file", "-c", "-profile")


def _inspect_args(spec: LaunchSpec) -> list[str]:
    """The `nextflow inspect` arguments of a Nextflow launch: the run's own script beside the
    same params file, config files and profiles as the engine's, taken from `engine_args` so
    the two never drift apart."""
    args = engine_args(spec)
    found = [args[1]]  # `run <script>`: a module run never gets this far (see `_prepull`)
    at = 2
    while at < len(args):
        if args[at] in INSPECT_FLAGS:
            found += args[at : at + 2]
            at += 2
        else:
            at += 1
    return found


def _config_args(spec: LaunchSpec) -> list[str]:
    """The `nextflow config -flat` arguments: the profiles and the script, which is all `config`
    takes of a launch (no -c, no -params-file)."""
    args = _inspect_args(spec)
    at = args.index("-profile") if "-profile" in args else None
    return [*(args[at : at + 2] if at is not None else []), args[0]]


def _prepull(spec: LaunchSpec) -> bool:
    """Whether the head pre-pulls the pipeline's Apptainer images into the per-user image
    cache, one at a time before the engine starts: a Nextflow launch with an image cache,
    never a module run or a Resume, and only where Apptainer runs the processes — deployed as
    the environment's software, or asked for by a profile named `apptainer` or `singularity`."""
    return (
        spec.engine == "nextflow"
        and spec.image_cache is not None
        and spec.target is None
        and spec.resume_of is None
        and (
            "apptainer" in spec.software
            or any(name in ("apptainer", "singularity") for name in spec.profiles)
        )
    )


# The pull job of a SLURM launch (inbox #213, option C): four CPUs (12 images in 7 min against
# 10 min with one, login1, 2026-12-18), 8 GB, the environment's time limit capped at 8 h (Thomas,
# 2026-12-19: 4 h stopped viralrecon at 32 of 39 images; 60 images take 6-8 h); never
# the environment's constraint or gres (a GPU for a pull).
PULL_JOB_MIN = 480
PULL_JOB_CPUS = 4
PULL_JOB_MEM = "8G"


def _pull_job(spec: LaunchSpec) -> str:
    """The `--job` arguments of the pre-pull of a SLURM launch, which then runs as one job on a
    compute node (`prepull.pull_job`), its output in `.spectio/pull.out`: the run's account and
    partition, checked again here; empty on any other environment, the pull then on the head."""
    slurm = spec.slurm
    if slurm is None:
        return ""
    time_min = min(_int(slurm.time_min or PULL_JOB_MIN, *TIME_MIN), PULL_JOB_MIN)
    options = [f"--cpus-per-task={PULL_JOB_CPUS}", f"--mem={PULL_JOB_MEM}", f"--time={time_min}"]
    options += [
        f"--{key}={slurm_name(value)}"
        for key, value in (("account", slurm.account), ("partition", slurm.partition))
        if value
    ]
    out = str(_spectio(spec) / "pull.out")
    return " " + " ".join(
        map(shlex.quote, ["--job", out, f"spectio-pull-{spec.run_id}", *options, "--"])
    )


def _mark(own: str, step: str) -> str:
    """The head's current step, one code in `.spectio/head.step`: the runner sends it on its
    head report and the run page names it until the first task (api §5.16)."""
    return f"(umask 077; echo {step} > {shlex.quote(own + '/head.step')})\n"


def render_head_script(spec: LaunchSpec) -> str:
    # Both go into a comment line of head.sh (CR-P3T09-10, SEC-P3T09-07).
    if not RUN_ID.fullmatch(spec.run_id):
        raise ValueError(f"{spec.run_id!r} is not a run ID")
    if type(spec.launch_n) is not int or spec.launch_n < 1:
        raise ValueError(f"{spec.launch_n!r} is not a launch number")
    exports = " ".join(f"{k}={shlex.quote(v)}" for k, v in engine_env(spec).items())
    command = " ".join([spec.engine_cmd, *map(shlex.quote, engine_args(spec))])
    tools = {
        t: shlex.quote(shutil.which(t) or t)
        for t in ("timeout", "mv", "rm", "stat", "mktemp", "tee")
    }
    own = str(_spectio(spec))
    # #378: conda's package cache is the head's own, per launch — unless the environment's env
    # names one, which then wins.
    conda_pkgs = (
        spec.engine == "snakemake"
        and "CONDA_PKGS_DIRS" not in spec.env
        and "conda" in _cache_dirs(spec)
    )
    # #232: a CONDARC in the environment's env is the user's own and wins, as CONDA_PKGS_DIRS does.
    conda_rc = (
        spec.engine == "snakemake" and "CONDARC" not in spec.env and "conda" in _cache_dirs(spec)
    )
    inner = (
        f"trap : INT TERM\ncd -- {shlex.quote(str(spec.engine_dir))} || exit 1\nexport {exports}\n"
    )
    if spec.resume_of is not None:
        resume = spec.resume_of
        inner += _RESUME.format(stat=tools["stat"], dev=int(resume.device), ino=int(resume.inode))
    if spec.engine == "nextflow":  # `.command.log` never starts with the environment (req. 13)
        inner += "unset NXF_DEBUG\n"
        if _prepull(spec):  # the images are pulled one at a time before the engine starts
            inspect_json = shlex.quote(own + "/inspect.json")
            inspect_err = shlex.quote(own + "/inspect.err")
            config_flat = shlex.quote(own + "/config.flat")
            # nf-core turns on the report, timeline, trace and DAG, and `inspect` ran them: a
            # second, empty set in the run's results (T1 round 7). Off for the inspection only.
            inspect_config = shlex.quote(own + "/inspect.config")
            # The bridge's events of the inspection go to a directory the server does not read:
            # its onFlowComplete in `events/` would end the run as succeeded before the engine
            # ran (T1 round 5).
            inspect = " ".join(
                [
                    f"SPECTIO_SPOOL_DIR={shlex.quote(own + '/inspect-events')}",
                    tools["timeout"],
                    str(INSPECT_S),
                    spec.engine_cmd,
                    "inspect",
                    "-format",
                    "json",
                    *map(shlex.quote, _inspect_args(spec)),
                    "-c",
                    inspect_config,
                ]
            )
            # `inspect` leaves out the registry the engine puts before an image with none
            # (`biocontainers/x` is `quay.io/biocontainers/x` for nf-core): its setting is read
            # from the pipeline's own config, which `config` takes without -c or -params-file.
            flat = " ".join(
                [
                    tools["timeout"],
                    str(INSPECT_S),
                    spec.engine_cmd,
                    "config",
                    "-flat",
                    *map(shlex.quote, _config_args(spec)),
                ]
            )
            # Tried twice (a remote `includeConfig` fails on a passing network error, corpus
            # round 19). No file says the listing failed: prepull then pulls no image that has
            # no registry, which would come from docker.io.
            listing = f"{flat} > {config_flat} 2>> {inspect_err}"
            unlisted = shlex.quote(
                "spectio: `nextflow config -flat` failed twice: images with no registry are"
                " left to the engine"
            )
            inner += _mark(own, "config")
            inner += f"{listing} || {listing} || {{ rm -f {config_flat}; echo {unlisted}; }}\n"
            # A failed inspection is no run failure: prepull skips on the JSON it cannot read,
            # and the engine pulls the images as before; so does an image whose pull failed.
            inner += (
                "printf '%s\\n' 'report.enabled = false' 'timeline.enabled = false'"
                f" 'trace.enabled = false' 'dag.enabled = false' > {inspect_config}\n"
            )
            inner += _mark(own, "images")
            inner += f"{inspect} > {inspect_json} 2>> {inspect_err}\n"
            inner += _mark(own, "pull")
            inner += (
                f"{shlex.quote(sys.executable)} -m spectio.runner.prepull{_pull_job(spec)}"
                f" {inspect_json} {shlex.quote(str(spec.image_cache))} {config_flat} || exit $?\n"
            )
    if spec.engine == "snakemake":  # in front of the login profile's own (CR-P3T09-05)
        pylib = shlex.quote(str(_spectio(spec) / "pylib"))
        inner += f"export PYTHONPATH={pylib}${{PYTHONPATH:+:$PYTHONPATH}}\n"
        if conda_pkgs:  # a fresh private directory, node-local (#378)
            inner += _CONDA_PKGS.format(
                mktemp=tools["mktemp"],
                rm=tools["rm"],
                template=shlex.quote(f"{CONDA_PKGS_BASE}/spectio-conda.XXXXXX"),
            )
        if conda_rc:  # `defaults` resolves on conda-forge (#232)
            inner += _CONDARC.format(
                text=shlex.quote(CONDARC_TEXT), path=shlex.quote(own + "/condarc")
            )
        if spec.engine_packages:
            if spec.software_cache is None:
                raise ValueError("engine_packages needs the software cache")
            inner += _mark(own, "software")
            probe, out = own + "/python.smk", own + "/python.path"
            asking = [spec.engine_cmd, "--snakefile", probe, "--directory", own + "/probe"]
            inner += _ENGINE_PACKAGES.format(
                text=shlex.quote(_PROBE.format(out=out)),
                probe=shlex.quote(probe),
                timeout=tools["timeout"],
                s=LIST_RULES_S,
                command=" ".join([asking[0], *map(shlex.quote, asking[1:]), "--list-rules"]),
                python=shlex.quote(sys.executable),
                out=shlex.quote(out),
                cache=shlex.quote(str(spec.software_cache)),
                pylib=pylib,
                uv=shlex.quote(shutil.which("uv") or "uv"),
                packages=" ".join(map(shlex.quote, check_packages(spec.engine_packages))),
                cancel=shlex.quote(own + "/cancel"),
            )
        if spec.resume_of is not None and spec.resume_of.unlock:  # `cli.py:1226`, v9.27.1
            unlock = " ".join([spec.engine_cmd, *map(shlex.quote, _snakemake_base(spec))])
            inner += f"{unlock} --unlock || exit $?\n"
        listing = " ".join([spec.engine_cmd, *map(shlex.quote, list_rules_args(spec))])
        inner += _mark(own, "rules")
        inner += _LIST_RULES.format(
            s=LIST_RULES_S,
            command=listing,
            timeout=tools["timeout"],
            mv=tools["mv"],
            rm=tools["rm"],
            tmp=shlex.quote(own + "/rules.txt.tmp"),
            err=shlex.quote(own + "/rules.err.tmp"),
            rules=shlex.quote(own + "/rules.txt"),
            cancel=shlex.quote(own + "/cancel"),
        )
        if (prebuild := _conda_prebuild_args(spec)) is not None:  # inbox #230, option (a)
            inner += _mark(own, "software")
            inner += _CONDA_PREBUILD.format(
                s=CONDA_PREBUILD_S,
                command=" ".join([spec.engine_cmd, *map(shlex.quote, prebuild)]),
                tee=tools["tee"],
                rm=tools["rm"],
                log=shlex.quote(own + "/prebuild.log"),
                python=shlex.quote(sys.executable),
                said=shlex.quote(_LAST_SAID),
                cancel=shlex.quote(own + "/cancel"),
            )
        if conda_pkgs and spec.slurm is not None:  # for the engine and the jobs it submits
            inner += _CONDA_PKGS_PER_JOB
    inner += _mark(own, spec.engine)
    inner += _ENGINE.format(cancel=shlex.quote(own + "/cancel"), command=command)
    line = banner(spec)
    return _HEAD.format(
        engine_dir=shlex.quote(str(spec.engine_dir)),
        scancel=shlex.quote(shutil.which("scancel") or "scancel"),
        timeout=tools["timeout"],
        run_id=spec.run_id,
        launch_n=spec.launch_n,
        launch=shlex.quote(str(spec.launch_dir)),
        keep=" ".join(KEEP),
        inner=shlex.quote(inner),
        lock=shlex.quote(str(spec.engine_dir / LOCK)),
        locked=LOCKED,
        rm=tools["rm"],
        banner=":" if line is None else f"printf '%s\\n' {shlex.quote(line)}",
    )


def _groovy(value: str) -> str:
    """A single-quoted Groovy string, which interpolates nothing."""
    if any(ord(c) < 0x20 for c in value):
        raise ValueError(f"{value!r} holds a control character")
    return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'"


def _software_enabled(spec: LaunchSpec) -> bool:
    """Whether something else in this Nextflow launch already switches a software tool on: the
    pipeline's config, a chosen profile (`enables_software`), a config layer or the run's extra
    config file — or the last two set `apptainer.enabled` themselves, either way."""
    texts = [_layer_text(layer) for layer in _layers(spec) if layer.id != "0-spectio"]
    if spec.config_file is not None and spec.config_file.text is not None:
        texts.append(spec.config_file.text)
    return enables_software(spec.location, spec.profiles) or any(
        SOFTWARE_ON.search(masked) or APPTAINER_SET.search(masked) for masked in map(mask, texts)
    )


def _process_overrides(spec: LaunchSpec) -> list[str]:
    """One `withName:` block per selector of `process_overrides` (api §5.7), sorted, each value
    checked again here; the selector is a Groovy string, so nothing in it is code."""
    lines: list[str] = []
    for selector, values in sorted((spec.process_overrides or {}).items()):
        if not re.fullmatch(PROCESS_SELECTOR, selector):
            raise ValueError(f"{selector!r} is not a process selector")
        body = []
        if (cpus := values.cpus) is not None:
            body.append(f"    cpus = {_int(cpus, 1, 256)}")
        if (mem := values.mem_mib) is not None:
            body.append(f"    memory = '{_floor(spec, _int(mem, *MEM_MIB))} MB'")
        if (time := values.time_min) is not None:
            body.append(f"    time = '{_int(time, *TIME_MIN)}m'")
        if body:
            lines += ["process {", f"  withName: {_groovy(selector)} {{", *body, "  }", "}"]
    return lines


# The exit status Nextflow sees for a SLURM memory kill (137) or time limit (140, 143).
_NF_RETRY = "task.exitStatus in [137, 140, 143] ? 'retry' : 'terminate'"
_NF_OWN_RETRY = re.compile(r"\b(errorStrategy|maxRetries)\b")


def _nextflow_retries(spec: LaunchSpec) -> bool:
    """A SLURM launch gets one retry with twice the memory and time, unless a config file of the
    pipeline, or the user's own, already says what a failed task does (api §5.7)."""
    if spec.slurm is None:
        return False
    configs = [spec.location / "nextflow.config", *sorted(spec.location.glob("conf/*.config"))]
    extra = spec.config_file
    if extra is not None and _NF_OWN_RETRY.search(extra.text or ""):
        return False  # Spectio's file comes after it in `-c` and would win
    return not any(
        path.is_file() and _NF_OWN_RETRY.search(path.read_text(errors="replace"))
        for path in configs
    )


def _scaled(value: str, cap: int | None, unit: str) -> str:
    """A closure that grows `value` with `task.attempt`, up to the partition's `cap`."""
    grown = f"{value}.{unit} * task.attempt"
    return f"{{ {grown} }}" if cap is None else f"{{ [{grown}, {cap}.{unit}].min() }}"


def nextflow_config(spec: LaunchSpec, caps: tuple[int | None, int | None] = (None, None)) -> str:
    """`.spectio/spectio.config`: the environment's executor and values (api §5.4); never a
    `plugins` block, which would replace the pipeline's plugins (inbox #69). Generic `process`
    settings, so the pipeline's selectors still win. The run's `default_resources` replace the
    environment's time and memory, key by key (api §5.7)."""
    lines = ["// Written by Spectio for this launch."]
    run = _run(spec)
    slurm = spec.slurm
    if slurm is not None:
        lines.append("process.executor = 'slurm'")
        options: list[str] = []
        if slurm.partition:
            lines.append(f"process.queue = {_groovy(slurm_name(slurm.partition))}")
        if slurm.account:
            options.append("--account=" + slurm_name(slurm.account))  # SEC-PRE-FU86-01, again
        # #401: `clusterOptions` is Nextflow's way to `--constraint` and `--gres`, which become
        # `#SBATCH` header lines, one per word (no word holds a space)
        options += [
            f"--{key}={_checked(key, value)}"
            for key, value in (("constraint", slurm.constraint), ("gres", slurm.gres))
            if value
        ]
        if options:
            lines.append(f"process.clusterOptions = {_groovy(' '.join(options))}")
    else:
        lines.append("process.executor = 'local'")
    own = slurm or SlurmValues()
    if (cpus := run.get("cpus")) is not None:
        lines.append(f"process.cpus = {_int(cpus, 1, 256)}")
    if (mem := run.get("mem_mib", own.mem_mib)) is not None:
        mem = _int(mem, *MEM_MIB)
        mem = _floor(spec, mem)
    if (time := run.get("time_min", own.time_min or _default_time(spec))) is not None:
        time = _int(time, *TIME_MIN)
    retrying = (mem is not None or time is not None) and _nextflow_retries(spec)
    if mem is not None:
        value = _scaled(str(mem), caps[0], "MB") if retrying else f"'{mem} MB'"
        lines.append(f"process.memory = {value}")
    if time is not None:
        value = _scaled(str(time), caps[1], "m") if retrying else f"'{time}m'"
        lines.append(f"process.time = {value}")
    if retrying:
        lines.append(f"process.errorStrategy = {{ {_NF_RETRY} }}")
        lines.append("process.maxRetries = 1")
    # a pipeline with no `apptainer` profile still runs in Apptainer (cli §7.6 item 12)
    if "apptainer" in spec.software and not _software_enabled(spec):
        lines.append("apptainer.enabled = true")
    if spec.apptainer_args and "apptainer" in spec.software:  # T1 round 6: the job's TMPDIR
        if not APPTAINER_WORDS.fullmatch(spec.apptainer_args):
            raise ValueError("the Apptainer arguments hold a character a shell would read")
        lines.append(f"apptainer.runOptions = {_groovy(spec.apptainer_args)}")
    # T1 round 8: a launch with no profile (a module run) gets conda from Spectio too, as a
    # Snakemake launch does (inbox #161); with profiles, the profile owns it. Apptainer is the
    # rule above (`_software_enabled`).
    if not spec.profiles and "apptainer" not in spec.software and "conda" in spec.software:
        lines.append("conda.enabled = true")
    lines += _process_overrides(spec)
    if slurm is not None:
        return "\n".join(lines) + "\n"
    caps = []
    if (cpus := _cap(spec.local, "cpus")) is not None:
        caps.append(f"    cpus = {cpus}")
    if (mem := _cap(spec.local, "mem_mib")) is not None:
        caps.append(f"    memory = '{mem} MB'")
    if caps:  # scoped to the local executor
        lines += ["executor {", "  $local {", *caps, "  }", "}"]
    return "\n".join(lines) + "\n"


def banner(spec: LaunchSpec) -> str | None:
    """The first line of head.out: the environment and its values (SEC-PRE-FU86-R1-10), the
    run's default resources and its extra config file (api §5.7)."""
    parts = [] if spec.environment is None else [_environment_text(spec)]
    names = (("cpus", "cpus {}"), ("mem_mib", "memory {} MiB"), ("time_min", "time {} min"))
    run = _run(spec)
    if run:
        parts.append("run: " + ", ".join(text.format(run[k]) for k, text in names if k in run))
    parts += [f"floor: {note}" for note in floor_notes(spec)]
    if (kept := _extra(spec)) is not None and spec.config_file is not None:
        parts.append(f"config {kept.name} (sha256 {spec.config_file.sha256[:12]})")
    return "Spectio: " + "; ".join(parts) if parts else None


def _environment_text(spec: LaunchSpec) -> str:
    if spec.slurm is not None:
        values = [
            (k, getattr(spec.slurm, k)) for k in ("partition", "account", "constraint", "gres")
        ]
        named = [f"{k} {v}" for k, v in values if v]
        if spec.slurm.time_min is not None:
            named.append(f"time {spec.slurm.time_min} min")
        if spec.slurm.mem_mib is not None:
            named.append(f"memory {spec.slurm.mem_mib} MiB")
        kind = "SLURM"
    else:
        named = []
        if (cpus := _cap(spec.local, "cpus")) is not None:
            named.append(f"cpus {cpus}")
        if (mem := _cap(spec.local, "mem_mib")) is not None:
            named.append(f"memory {mem} MiB")
        kind = "local"
    values_text = f"{kind}: {', '.join(named)}" if named else kind
    return f"environment {spec.environment} ({values_text})"


# A file of the pipeline's `config/` bigger than this is not copied into the launch directory:
# the config files and tables of a pipeline are small; a 10 MiB one is data, not configuration.
MAX_CONFIG_FILE = 10 * 1024 * 1024
# The whole copy is bounded too (SEC-362-02): past these, the launch stops with a ValueError.
MAX_CONFIG_TOTAL = 100 * 1024 * 1024
MAX_CONFIG_ENTRIES = 10_000
# At most this many top-level entries of the pipeline directory are looked at (#367): past it,
# the linking stops, and the launch goes on — a repository with more is not Spectio's to walk.
MAX_ROOT_LINKS = 1000
# Top-level names never linked into the launch directory (#367): `config` is copied by
# `_copy_pipeline_config`; `.git` and `.snakemake` are the repository's and the engine's own;
# the rest are the conventional output directories, a link to which would have a rule write
# into the repository (a workdir's `resources/` gets its files linked one by one instead).
ROOT_LINK_SKIPPED = frozenset(
    {".git", ".snakemake", ".nextflow", "config", "results", "resources", "logs", "benchmarks"}
)


def _workdir_parts(spec: LaunchSpec) -> list[str]:
    """The names of the run's `workdir` in the pipeline (none without one). Raises ValueError."""
    if spec.workdir is None:
        return []
    try:
        return check_pipeline_path(spec.workdir).split("/")
    except ValueError as exc:
        raise ValueError(f"workdir: {exc}") from None


def _mirrored(spec: LaunchSpec) -> Path:
    """The pipeline directory the launch directory mirrors at its engine level: the root, or
    the run's `workdir` (`.test`: T1 issue 1), a directory reached through no symbolic link,
    so that nothing is linked from outside the pipeline. Raises ValueError."""
    parts = _workdir_parts(spec)
    path = spec.location
    for part in parts:
        path = path / part
        try:
            st = os.lstat(path)
        except OSError:
            st = None
        if st is None or not stat.S_ISDIR(st.st_mode):  # a link, a file, or nothing
            raise ValueError("workdir: not a directory of the pipeline reached through no link")
    return path


def _copy_pipeline_config(base: Path, dest: Path) -> None:
    """The pipeline directory's `config/` into the engine's launch directory (inbox #161,
    Snakedeploy-style), so that `configfile: "config/config.yaml"` and `config/samples.tsv`
    resolve as they do from the repository root: the engine runs in the launch directory
    (`--directory`, `_snakemake_base`). A launch directory that has one already keeps it — a
    Resume of a launch this feature made copies nothing. Only regular files and directories
    are copied: a `config` that is a symbolic link, and any link, FIFO or socket inside, are
    skipped, as is a file over MAX_CONFIG_FILE; past MAX_CONFIG_TOTAL bytes or
    MAX_CONFIG_ENTRIES entries the launch stops (SEC-362-02, -03). `base` is a directory of the
    pipeline (its root, or a level of the run's workdir: `_mirror_pipeline`), `dest` its
    counterpart in the launch directory."""
    source = base / "config"
    target = dest / "config"
    try:
        st = os.lstat(source)
    except OSError:
        return
    if not stat.S_ISDIR(st.st_mode) or os.path.lexists(target):
        return
    seen = {"bytes": 0, "entries": 0}

    def skip(directory: str, names: list[str]) -> list[str]:
        out = []
        for name in names:
            try:
                st = os.lstat(os.path.join(directory, name))
            except OSError:  # unreadable: copytree would fail on it too
                out.append(name)
                continue
            regular = stat.S_ISREG(st.st_mode)
            if not (regular or stat.S_ISDIR(st.st_mode)) or (
                regular and st.st_size > MAX_CONFIG_FILE
            ):
                out.append(name)
                continue
            seen["entries"] += 1
            seen["bytes"] += st.st_size if regular else 0
            if seen["entries"] > MAX_CONFIG_ENTRIES or seen["bytes"] > MAX_CONFIG_TOTAL:
                raise ValueError(
                    f"the pipeline's config/ is over {MAX_CONFIG_ENTRIES} entries or"
                    f" {MAX_CONFIG_TOTAL // (1024 * 1024)} MiB: copy what the launch needs"
                )
        return out

    try:
        shutil.copytree(source, target, ignore=skip)
    except BaseException as e:  # no partial config/ that a Resume would keep (CR-07)
        shutil.rmtree(target, ignore_errors=True)
        if isinstance(e, (OSError, shutil.Error)):
            raise ValueError(f"the pipeline's config/ could not be copied: {e}") from e
        raise


def _link_pipeline_root(
    base: Path, dest: Path, *, mirror_dirs: bool, descend: str | None = None
) -> None:
    """The pipeline directory's top-level files and directories as symbolic links in the
    engine's launch directory (issue #367), so a Snakefile that reads `open("VERSION")` or
    `workflow/data/x.bed.gz` runs as it does from the repository root: the engine runs in the
    launch directory (`--directory`, `_snakemake_base`). Only regular files and directories
    are linked: a symbolic link, FIFO or socket at the top is skipped, as are the names of
    `ROOT_LINK_SKIPPED` — a link to `results` or `logs` would have a rule write into the
    repository. A name the launch directory has already is kept (`os.path.lexists`: a
    dangling link counts), so a Resume keeps what it has, the parent's links included, which
    point at the parent's repository (SEC-367-03); past MAX_ROOT_LINKS entries, in the
    directory's own order, the linking stops, and does not fail. `base` is a directory of the
    pipeline (its root, or a level of the run's workdir: `_mirror_pipeline`), `dest` its
    counterpart in the launch directory; `descend` names the entry that is the next level of
    the workdir, left to `_mirror_pipeline` (a real directory, not a link). With `mirror_dirs`
    (the workdir itself), a directory of the mirror is a real directory of the launch
    directory holding a link to each file inside, recursively (T1 issue 8): `os.walk` from the
    launch directory lists a link to a directory but never enters it, so a pipeline that
    walks its workdir would find nothing."""
    budget = [MAX_ROOT_LINKS]
    try:
        entries = os.scandir(base)
    except OSError:
        return
    with entries:
        for n, entry in enumerate(entries, start=1):
            if n > MAX_ROOT_LINKS:
                return
            # Spectio's own names (`.spectio/`, the launch lock) are never the repository's
            # (SEC-367-02)
            if entry.name == descend:
                continue
            if entry.name in ROOT_LINK_SKIPPED or entry.name.startswith(".spectio"):
                if entry.name == "resources" and mirror_dirs:
                    _mirror_dir(entry.path, dest / "resources", budget)
                continue
            try:
                st = entry.stat(follow_symlinks=False)
            except OSError:  # gone between the listing and the stat: nothing to link
                continue
            if not (stat.S_ISREG(st.st_mode) or stat.S_ISDIR(st.st_mode)):
                continue
            target = dest / entry.name
            if os.path.lexists(target):
                continue
            if stat.S_ISDIR(st.st_mode) and mirror_dirs:  # T1 issue 8
                _mirror_dir(entry.path, target, budget)
                continue
            try:
                os.symlink(os.path.abspath(entry.path), target)
            except OSError:  # the launch goes on without the link: a rule that needs it fails
                continue


def _mirror_dir(source: str, target: Path, budget: list[int]) -> None:
    """One directory of a workdir's mirror as a real directory of the launch directory, holding
    a symbolic link to each regular file inside and a real directory for each directory inside,
    recursively (T1 issue 8). The directory is the launch's own, so a rule that writes there
    writes in the launch directory, never into the repository (a write through one of the links
    writes in the repository, as for a linked file of #367); a name it has already is kept. A
    symbolic link, FIFO or socket inside is skipped, and `budget[0]` entries at most are
    mirrored, the launch going on when it runs out (the counts of #367)."""
    try:
        os.mkdir(target, 0o700)
    except FileExistsError:  # a mirrored name of an earlier launch, kept as it is
        pass
    except OSError:  # an unwritable launch directory: the launch goes on without it
        return
    try:
        entries = os.scandir(source)
    except OSError:
        return
    with entries:
        for entry in entries:
            if budget[0] <= 0:
                return
            try:
                st = entry.stat(follow_symlinks=False)
            except OSError:
                continue
            if not (stat.S_ISREG(st.st_mode) or stat.S_ISDIR(st.st_mode)):
                continue
            budget[0] -= 1
            link = target / entry.name
            if os.path.lexists(link):
                continue
            if stat.S_ISDIR(st.st_mode):
                _mirror_dir(entry.path, link, budget)
                continue
            try:
                os.symlink(os.path.abspath(entry.path), link)
            except OSError:
                continue


def _mirror_pipeline(spec: LaunchSpec) -> None:
    """The pipeline in the engine's launch directory: its root (`config/` copied, the rest
    linked), or, with a `workdir`, the root and each level down to the workdir, with the same
    relative position as in the pipeline (a real directory per level, the engine starting in
    the last one: `_run_dir`), so that a path of the pipeline that goes up (`../scripts/x.sh`,
    `../input_files/samples.tsv`) reaches the root's entries as in the checkout (round 10).
    Everything linked is inside the pipeline root and reached through no link (`_mirrored`).
    Raises ValueError."""
    _mirrored(spec)  # the workdir is a real directory of the pipeline, through no link
    source, dest = spec.location, spec.engine_dir
    parts = _workdir_parts(spec)
    for part in parts:
        _copy_pipeline_config(source, dest)
        _link_pipeline_root(source, dest, mirror_dirs=False, descend=part)
        source, dest = source / part, dest / part
        try:
            os.mkdir(dest, 0o700)
        except FileExistsError:  # a level of an earlier launch: kept if it is a real directory
            if not stat.S_ISDIR(os.lstat(dest).st_mode):
                raise ValueError("workdir: not a real directory in the launch directory") from None
    _copy_pipeline_config(source, dest)  # the engine's config/ (inbox #161)
    _link_pipeline_root(source, dest, mirror_dirs=bool(parts))  # the top level (issue #367)


def _run_dir(spec: LaunchSpec) -> Path:
    """Where the Snakemake engine works (`--directory`): the launch directory, or the level of
    it that mirrors the run's workdir (`_mirror_pipeline`)."""
    return spec.engine_dir.joinpath(*_workdir_parts(spec))


def _layer_dir(fd: int, name: str) -> int:
    """`name` under `fd`: a fresh directory made 0700 whatever the umask, or an existing private
    one of this user, opened with O_NOFOLLOW. The caller closes it."""
    try:
        os.mkdir(name, 0o700, dir_fd=fd)
        made = True
    except FileExistsError:
        made = False
    found = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=fd)
    if made:
        os.fchmod(found, 0o700)
    st = os.fstat(found)
    if st.st_uid != os.geteuid() or st.st_mode & 0o077:
        os.close(found)
        raise PermissionError(f".spectio/{name}: not a private directory of this user")
    return found


GATE_CONFIG = "gate.config"
_GLOB = re.compile(r"\[!?[^\[\]]+\]|.", re.DOTALL)


def _selector(glob: str) -> str:
    """A stage's `match` glob (`fnmatchcase`) as the regular expression of a Nextflow
    `withName:` selector, which is matched against the whole process name."""
    out = []
    for part in _GLOB.findall(glob):
        if part == "*":
            out.append(".*")
        elif part == "?":
            out.append(".")
        elif len(part) > 1:  # `[abc]`, `[!abc]`
            body = part[1:-1].replace("\\", "\\\\")
            out.append(f"[^{body[1:]}]" if body.startswith("!") else f"[{body}]")
        else:
            out.append(part if part.isalnum() or part in "_:-" else "\\" + part)
    return "".join(out)


def gate_config(skip: tuple[str, ...]) -> str:
    """The config that stops a run at a gate (checking-scenarios §12.3): the processes of the
    later stages do not run. A process whose module reads no `task.ext.when` runs all the same;
    the server names it on the gate."""
    if any(not c.isprintable() for glob in skip for c in glob):
        raise ValueError("a stage's match holds a control character")
    selector = _groovy("|".join(_selector(glob) for glob in skip))
    return (
        "// Written by Spectio: this launch stops at a gate.\n"
        f"process {{\n  withName: {selector} {{\n    ext.when = false\n  }}\n}}\n"
    )


def _write_nextflow_layers(fd: int, spec: LaunchSpec) -> None:
    """`.spectio/spectio.config`, or each layer under its own name (api §5.14): `0-spectio` is
    generated here as today's file, the others keep the text (or path) of the run's snapshot."""
    layers = _layers(spec)
    caps = (None, None) if spec.slurm is None else retry.partition_caps(spec.slurm.partition)
    if spec.skip:
        write_file(fd, GATE_CONFIG, gate_config(spec.skip).encode())
    if not layers:
        write_file(fd, "spectio.config", nextflow_config(spec, caps).encode())
        return
    for layer in layers:
        text = nextflow_config(spec, caps) if layer.id == "0-spectio" else _layer_text(layer)
        write_file(fd, layer.file, text.encode())


def _write_snakemake_layers(fd: int, spec: LaunchSpec) -> None:
    """Each layer as `.spectio/profiles/<id>/config.yaml`, 0700 under `.spectio/` (api §5.14)."""
    layers = _layers(spec)
    if not layers:
        return
    profiles = _layer_dir(fd, "profiles")
    try:
        for layer in layers:
            inner = _layer_dir(profiles, layer.id)
            try:
                write_file(inner, "config.yaml", _layer_text(layer).encode())
            finally:
                os.close(inner)
    finally:
        os.close(profiles)


def write_launch_files(spec: LaunchSpec) -> Path:
    """Write `.spectio/{params.json, spectio.config or its layers, head.sh}` and deliver the
    bridge: unpack nf-spectio, or copy the Snakemake logger to `.spectio/pylib/`. Returns the
    head script. Raises BridgeMissing when the bridge is not there, ValueError on a bad spec.
    For Nextflow, `.nextflow/` is made 0700 in the engine's directory first, so that the umask
    the engine gets (the login profile's) never leaves it group-writable, which a Resume
    refuses (`resume.check_dirs`, CR-P3T30-02)."""
    script = render_head_script(spec).encode()
    params = json.dumps(spec.params, ensure_ascii=False).encode()
    extra = spec.config_file
    kept = None if extra is None else (extra.kept_as, _extra_bytes(extra))
    if spec.engine == "nextflow":
        with contextlib.suppress(FileExistsError):  # a symlink there is refused at Resume
            os.mkdir(spec.engine_dir / ".nextflow", 0o700)
        if spec.image_cache is not None:  # the per-user image cache, made 0700
            _private_dir(spec.image_cache)
    if spec.sheets:  # beside .spectio/, where the engine runs (next-wave T4)
        if any(not SHEET_FILE.fullmatch(name) for name, _ in spec.sheets):
            raise ValueError("a samplesheet's file name is not allowed")
        with private_dir(spec.launch_dir) as fd:
            for name, text in spec.sheets:
                write_file(fd, name, text.encode())
    with private_dir(spec.launch_dir, ".spectio") as fd:
        write_file(fd, "params.json", params)
        if kept is not None:  # the run's snapshot (api §5.7)
            write_file(fd, *kept)
        if spec.engine == "nextflow":
            _write_nextflow_layers(fd, spec)  # api §5.7, §5.14
            unpack_nf_spectio({**os.environ, **spec.env})
        else:
            _mirror_pipeline(spec)  # the root, or the workdir in its place (T1 issue 1)
            if spec.software_cache is not None:
                for name in _cache_dirs(spec):
                    _private_dir(spec.software_cache / name)
            # The per-user image cache: only when Apptainer is deployed and no profile owns
            # the software (CR-02)
            if spec.image_cache is not None and "apptainer" in spec.software and not spec.profiles:
                _private_dir(spec.image_cache)
            pylib = _spectio(spec) / "pylib"
            shutil.rmtree(pylib, ignore_errors=True)
            os.mkdir("pylib", 0o700, dir_fd=fd)
            shutil.copytree(bridge(SNAKEMAKE_LOGGER), pylib / SNAKEMAKE_LOGGER)
            if _retries(spec):  # the module `--set-resources` expressions call (api §5.7)
                shutil.copyfile(retry.__file__, pylib / "spectio_retry.py")
            _write_snakemake_layers(fd, spec)  # api §5.14
        write_file(fd, "head.sh", script)
    return _spectio(spec) / "head.sh"

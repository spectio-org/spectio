"""The Snakemake logger plugin writes the spool (P1 Task 7; architecture §13.1, §13.4; api §14.1).

Snakemake 9.27.1 runs with the plugin on PYTHONPATH, never installed; every line it writes must
pass `spectio_sdk.events` (the reader's models) unchanged. The fields P1 Tasks 28 and 29 read
(`log`, `threads`, `resources`, `benchmark`, `job_error.msg` and `aux.external_jobid`,
`snakemake.slurm_submitted`) each have a test; the SLURM ones run on the executor plugin's
documented text, since no cluster runs here (P1 Task 22 checks it live).
"""

import errno
import json
import logging
import os
import shutil
import stat
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest
import yaml
from snakemake_interface_logger_plugins.base import LogHandlerBase
from snakemake_interface_logger_plugins.common import LogEvent
from snakemake_interface_logger_plugins.settings import LogHandlerSettingsBase
from snakemake_interface_logger_plugins.tests import MockOutputSettings, TestLogHandlerBase

import snakemake_logger_plugin_spectio as plugin
from spectio_sdk.events import (
    DATA_MODELS,
    MAX_LINE_BYTES,
    MAX_MESSAGE_CHARS,
    SPOOL_FILE_NAME,
    SnakemakeJobError,
    SnakemakeJobInfo,
    SnakemakeSlurmSubmitted,
    SpoolEvent,
    parse_data,
)

from .conftest import (
    FILES,
    PLANTED,
    REPO,
    ROOT,
    RUN_ID,
    SYNTHETIC,
    SmkRun,
    snakemake,
    synthetic_happy,
    terminal,
)

FIXTURE = (
    REPO
    / "tests"
    / "fixtures"
    / "engine-events"
    / "logger-plugin"
    / "snakemake-9.27.1_files.spool.jsonl"
)
FIXTURE_RUN = "run_01K8T2F1XTVRES000000000000"  # the run of every engine-events fixture
# The SLURM executor plugin 2.8.0's submission text (`__init__.py:1224-1227`), as it formats it.
SUBMITTED = (
    "Job 7 has been submitted with SLURM jobid 8812477 "
    "(log: /scratch/launch/.snakemake/slurm_logs/rule_align/S1/8812477.log)."
)


def check_spool(run: SmkRun) -> list[Any]:
    """Every file named as §14.1 says, 0600 in a 0700 directory; every line under the cap and
    valid; `seq` from 1 with no gap. Returns the parsed data models."""
    assert stat.S_IMODE(os.lstat(run.spool).st_mode) == 0o700
    assert run.files(), run.proc.stderr[-2000:]
    parsed = []
    for f in run.files():
        assert SPOOL_FILE_NAME.fullmatch(f.name), f.name
        assert stat.S_IMODE(os.lstat(f).st_mode) == 0o600
        for line in f.read_bytes().splitlines():
            assert len(line) <= MAX_LINE_BYTES
            event = SpoolEvent.model_validate_json(line)
            assert (event.run, event.launch) == (RUN_ID, 1)
            assert event.producer == plugin.PRODUCER
            parsed.append((event, parse_data(event)))
    assert [e.seq for e, _ in parsed] == list(range(1, len(parsed) + 1))
    assert all(e.type in DATA_MODELS for e, _ in parsed)
    text = "".join(f.read_text() for f in run.files())
    assert PLANTED not in text  # nothing from the environment
    return [data for _, data in parsed]


def handler(monkeypatch: pytest.MonkeyPatch, spool: Path) -> plugin.LogHandler:
    monkeypatch.setenv("SPECTIO_RUN_ID", RUN_ID)
    monkeypatch.setenv("SPECTIO_LAUNCH_N", "1")
    monkeypatch.setenv("SPECTIO_SPOOL_DIR", str(spool))
    return plugin.LogHandler(MockOutputSettings(), plugin.LogHandlerSettings())


def record(event: LogEvent | None, msg: str = "", **extra: Any) -> logging.LogRecord:
    rec = logging.LogRecord("snakemake", logging.INFO, "x.py", 1, msg, None, None)
    if event is not None:
        rec.event = event
    for key, value in extra.items():
        setattr(rec, key, value)
    return rec


def spool_lines(spool: Path) -> list[dict[str, Any]]:
    return [
        json.loads(x) for f in sorted(spool.glob("*.jsonl")) for x in f.read_text().splitlines()
    ]


# --- The interface ---------------------------------------------------------------------------


class TestInterfaceSuite(TestLogHandlerBase):
    """`snakemake_interface_logger_plugins.tests` (2.1.0) against the plugin, driven."""

    __test__ = True

    @pytest.fixture(autouse=True)
    def _driven(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Any:
        (tmp_path / ".spectio").mkdir(mode=0o700)
        self.spool = tmp_path / ".spectio" / "events"
        monkeypatch.setenv("SPECTIO_RUN_ID", RUN_ID)
        monkeypatch.setenv("SPECTIO_LAUNCH_N", "1")
        monkeypatch.setenv("SPECTIO_SPOOL_DIR", str(self.spool))
        yield
        for line in spool_lines(self.spool):  # what the suite's records wrote is valid
            parse_data(SpoolEvent.model_validate(line))

    def get_log_handler_cls(self) -> type[LogHandlerBase]:
        return plugin.LogHandler

    def get_log_handler_settings(self) -> LogHandlerSettingsBase:
        return plugin.LogHandlerSettings()


def test_interface_suite() -> None:
    """The plan's name for the suite above; also the contract T2 found: the settings class name
    the registry reads, no file Snakemake would ask `baseFilename` of, and every record."""
    from snakemake_interface_logger_plugins.registry import LoggerPluginRegistry

    found = LoggerPluginRegistry().get_plugin("spectio")  # by module name, on sys.path
    assert found.log_handler is plugin.LogHandler
    assert found.settings_cls is plugin.LogHandlerSettings
    one = plugin.LogHandler(MockOutputSettings(), plugin.LogHandlerSettings())
    assert (one.writes_to_file, one.writes_to_stream, one.has_filter) == (False, False, True)
    assert one.needs_rulegraph and one.has_formatter


LOWEST_1X = """
import json, logging, sys
sys.path.insert(0, sys.argv[1])
from importlib.metadata import version
from snakemake_interface_logger_plugins.common import LogEvent
from snakemake_interface_logger_plugins.registry import LoggerPluginRegistry
assert version("snakemake-interface-logger-plugins") == "1.1.0"
plugin = LoggerPluginRegistry().get_plugin("spectio")
h = plugin.log_handler(object(), plugin.settings_cls())
assert isinstance(h, logging.Handler) and h.filters == []
for event in LogEvent:  # through Handler.handle, as the QueueListener calls it
    rec = logging.LogRecord("snakemake", logging.INFO, "x", 1, "m", None, None)
    rec.event = event
    rec.jobid = 1
    rec.rule_name = "r"
    h.handle(rec)
h.handle(logging.LogRecord("snakemake", logging.INFO, "x", 1, "no event", None, None))
h.close()
"""


def test_interface_lowest_1x(tmp_path: Path) -> None:
    """The lowest interface Snakemake 9.27.1 allows (>=1.1.0,<3) has no `tests` module (it came
    with 2.0.0), and its base class does not call `Handler.__init__`: the plugin loads through
    the registry, handles one record of every LogEvent and writes valid lines there too."""
    uv = shutil.which("uv")
    assert uv is not None, "uv is needed to build the 1.1.0 environment"
    (tmp_path / ".spectio").mkdir(mode=0o700)
    spool = tmp_path / ".spectio" / "events"
    env = {k: v for k, v in os.environ.items() if not k.startswith(("SPECTIO_", "VIRTUAL_ENV"))}
    env |= {"SPECTIO_RUN_ID": RUN_ID, "SPECTIO_LAUNCH_N": "1", "SPECTIO_SPOOL_DIR": str(spool)}
    cmd = [uv, "run", "--no-project", "--isolated", "--python", sys.executable]
    cmd += ["--with", "snakemake-interface-logger-plugins==1.1.0", "python", "-I", "-c"]
    proc = subprocess.run(
        [*cmd, LOWEST_1X, str(ROOT)], env=env, capture_output=True, text=True, timeout=300
    )
    assert proc.returncode == 0, proc.stderr[-3000:]
    lines = spool_lines(spool)
    assert len(lines) == len(LogEvent) + 2  # the untyped record, and `snakemake.config`
    for line in lines:
        parse_data(SpoolEvent.model_validate(line))


# --- Real runs -------------------------------------------------------------------------------


def test_happy_local_spool_validates(smk_run: SmkRun) -> None:
    assert smk_run.proc.returncode == 0, smk_run.proc.stderr[-3000:]
    parsed = check_spool(smk_run)
    types = [type(d).__name__ for d in parsed]
    for name in ("SnakemakeWorkflowStarted", "SnakemakeRunInfo", "SnakemakeRulegraph"):
        assert types.count(name) == 1, name
    infos = [d for d in parsed if isinstance(d, SnakemakeJobInfo)]
    finished = smk_run.of("snakemake.job_finished")
    assert infos and len(infos) == len(finished)
    assert {d.jobid for d in infos} == {d["job_id"] for d in finished}
    (started,) = smk_run.of("snakemake.workflow_started")
    assert started["snakemake_version"] == "9.27.1"
    assert started["snakefile_main"].endswith("synthetic/snakemake/workflow/Snakefile")
    progress = smk_run.of("snakemake.progress")
    assert progress[-1]["done"] == progress[-1]["total"]
    text = "".join(f.read_text() for f in smk_run.files())
    for never in ("SPECTIO_ATTEMPT", '"shellcmd":', '"cmd":', '"rule_msg":', "slurm_extra"):
        assert never not in text  # the jobs' commands and the denied keys are not sent


def test_logger_added_not_replacing(smk_run: SmkRun) -> None:
    """Snakemake's own log file and stderr are still written, in full."""
    (log,) = (smk_run.launch / ".snakemake" / "log").glob("*.snakemake.log")
    text = log.read_text()
    assert "Finished jobid" in text and "steps (100%) done" in text
    assert "steps (100%) done" in smk_run.proc.stderr


def test_unwritable_spool_never_fails_run(tmp_path: Path) -> None:
    """SPECTIO_SPOOL_DIR under a regular file (unwritable even for root): the run succeeds,
    nothing is written, and the plugin says why on stderr, once."""
    blocker = tmp_path / "not-a-directory"
    blocker.write_text("")
    run = synthetic_happy(tmp_path / "launch", spool=blocker / "events")
    assert run.proc.returncode == 0, run.proc.stderr[-3000:]
    assert (run.launch / "results").is_dir()
    assert run.proc.stderr.count("the spool directory is refused") == 1


def test_unwritable_spool_symlink_not_followed(tmp_path: Path) -> None:
    """`events` a symlink to another directory: refused, nothing written at the target; the
    reason goes to `.spectio/bridge.err`."""
    (tmp_path / ".spectio").mkdir(mode=0o700)
    target = tmp_path / "elsewhere"
    target.mkdir(mode=0o700)
    (tmp_path / ".spectio" / "events").symlink_to(target)
    run = snakemake(
        tmp_path / "launch", FILES, "--cores", "1", spool=tmp_path / ".spectio" / "events"
    )
    assert run.proc.returncode == 0, run.proc.stderr[-3000:]
    assert list(target.iterdir()) == []
    err = (tmp_path / ".spectio" / "bridge.err").read_text()
    assert err.count("the spool directory is refused") == 1
    assert stat.S_IMODE(os.lstat(tmp_path / ".spectio" / "bridge.err").st_mode) == 0o600


def test_full_spool_cut_back(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """ENOSPC mid-line: the file is cut back to its last full line, no exception reaches the
    caller, the same file takes the next line once the disk has room, and `seq` has no gap."""
    (tmp_path / ".spectio").mkdir(mode=0o700)
    spool = tmp_path / ".spectio" / "events"
    h = handler(monkeypatch, spool)
    h.handle(record(LogEvent.PROGRESS, done=1, total=3))
    real = os.write

    def full(fd: int, data: Any) -> int:
        if h.spool is None or fd != h.spool.fd:  # bridge.err
            return real(fd, data)
        real(fd, bytes(data[:10]))  # a partial line, then the disk is full
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(plugin.os, "write", full)
    h.handle(record(LogEvent.PROGRESS, done=2, total=3))
    monkeypatch.setattr(plugin.os, "write", real)
    h.handle(record(LogEvent.PROGRESS, done=3, total=3))
    h.close()
    assert len(list(spool.glob("*.jsonl"))) == 1  # the same file throughout
    lines = spool_lines(spool)
    assert [(e["seq"], e["data"]["done"]) for e in lines] == [(1, 1), (2, 3)]
    assert "No space left on device" in (tmp_path / ".spectio" / "bridge.err").read_text()


def test_other_writers_file_never_appended(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / ".spectio").mkdir(mode=0o700)
    spool = tmp_path / ".spectio" / "events"
    spool.mkdir(mode=0o700)
    theirs = spool / "snakemake-logger-spectio-1-0001.jsonl"
    theirs.write_text("")
    (spool / "snakemake-logger-spectio-1-0002.jsonl").symlink_to(tmp_path / "target")
    h = handler(monkeypatch, spool)
    h.handle(record(None, "hello"))
    h.close()
    assert theirs.read_text() == "" and not (tmp_path / "target").exists()
    assert (spool / "snakemake-logger-spectio-1-0003.jsonl").read_text().count("\n") == 1


def test_failed_create_keeps_the_index(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """CR-P3T7-01: a create that fails (EACCES, EDQUOT) does not use up an index; only
    an existing file does (as nf-spectio)."""
    (tmp_path / ".spectio").mkdir(mode=0o700)
    spool = tmp_path / ".spectio" / "events"
    h = handler(monkeypatch, spool)
    real = os.open
    failures = [2]

    def refused(path: Any, flags: int, *args: Any, **kwargs: Any) -> int:
        if str(path).endswith(".jsonl") and failures[0]:
            failures[0] -= 1
            raise PermissionError(errno.EACCES, "Permission denied")
        return real(path, flags, *args, **kwargs)

    monkeypatch.setattr(plugin.os, "open", refused)
    for n in range(3):
        h.handle(record(LogEvent.PROGRESS, done=n, total=3))
    h.close()
    assert [f.name for f in spool.glob("*.jsonl")] == ["snakemake-logger-spectio-1-0001.jsonl"]
    assert [e["data"]["done"] for e in spool_lines(spool)] == [2]


def test_rotates_before_the_cap(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / ".spectio").mkdir(mode=0o700)
    spool = tmp_path / ".spectio" / "events"
    monkeypatch.setattr(plugin, "ROTATE_BYTES", 600)
    h = handler(monkeypatch, spool)
    for n in range(6):
        h.handle(record(LogEvent.PROGRESS, done=n, total=6))
    h.close()
    files = sorted(spool.glob("*.jsonl"))
    assert len(files) > 1 and all(f.stat().st_size <= 600 for f in files)
    assert [e["seq"] for e in spool_lines(spool)] == list(range(1, 7))


@pytest.mark.parametrize(
    ("env", "said"),
    [
        ({"SPECTIO_RUN_ID": "run_x", "SPECTIO_LAUNCH_N": "1"}, "SPECTIO_RUN_ID"),
        ({"SPECTIO_RUN_ID": RUN_ID, "SPECTIO_LAUNCH_N": "01"}, "SPECTIO_LAUNCH_N"),
        ({"SPECTIO_RUN_ID": RUN_ID, "SPECTIO_LAUNCH_N": "1", "SPECTIO_SPOOL_DIR": "rel"}, "abs"),
    ],
)
def test_silent_when_misdriven(
    env: dict[str, str], said: str, monkeypatch: pytest.MonkeyPatch, capsys: Any, tmp_path: Path
) -> None:
    monkeypatch.chdir(tmp_path)
    for name in ("SPECTIO_RUN_ID", "SPECTIO_LAUNCH_N", "SPECTIO_SPOOL_DIR"):
        monkeypatch.delenv(name, raising=False)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    h = plugin.LogHandler(MockOutputSettings(), plugin.LogHandlerSettings())
    h.handle(record(None, "hello"))
    assert h.spool is None and list(tmp_path.iterdir()) == []
    assert said in capsys.readouterr().err


# --- The fields P1 Tasks 28 and 29 read --------------------------------------------------------


def test_job_info_threads_resources_benchmark(files_run: SmkRun) -> None:
    """Task 29: `threads`, `resources` (a Namedlist, sent as a map, without `slurm_extra`) and
    `benchmark`, from a real run."""
    check_spool(files_run)
    (info,) = [d for d in files_run.of("snakemake.job_info") if d["rule_name"] == "measured"]
    assert info["threads"] == 2
    assert info["benchmark"] == "benchmarks/measured.tsv"
    resources = info["resources"]
    assert (resources["mem_mb"], resources["runtime"], resources["_cores"]) == (100, 5, 2)
    assert "slurm_extra" not in resources
    assert SnakemakeJobInfo.model_validate(info).resources == resources


def test_job_info_custom_options(files_run: SmkRun) -> None:
    """Task 34: `custom_options` says whether `slurm_extra` was set; its text is never sent."""
    infos = {d["rule_name"]: d for d in files_run.of("snakemake.job_info")}
    assert infos["measured"]["custom_options"] is True  # slurm_extra="--export=ALL"
    assert infos["broken"]["custom_options"] is False
    text = "".join(f.read_text() for f in files_run.files())
    assert "--export" not in text


def test_job_info_log(files_run: SmkRun) -> None:
    """Task 28: the rule's logs on `job_info`, relative to the launch directory."""
    infos = {d["rule_name"]: d for d in files_run.of("snakemake.job_info")}
    assert infos["measured"]["log"] == ["logs/measured.log"]
    assert infos["broken"]["log"] == ["logs/broken.log"]


def test_job_error_log(files_run: SmkRun) -> None:
    """Task 28: `log` on `job_error`; a local job has no executor text (`msg`) nor `aux`."""
    assert files_run.proc.returncode == 1
    (error,) = files_run.of("snakemake.job_error")
    assert (error["rule_name"], error["log"]) == ("broken", ["logs/broken.log"])
    assert "msg" not in error and "aux" not in error


def test_job_error_msg_and_external_jobid(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Tasks 28 and 29: on a remote executor, the error text is the record's `rule_msg`
    (`remote.py:259-267` appends the cluster hint) and `aux` holds `external_jobid`. `msg` is
    cut at MAX_MESSAGE_CHARS, as the server cuts it; nothing else of `aux` is sent."""
    (tmp_path / ".spectio").mkdir(mode=0o700)
    spool = tmp_path / ".spectio" / "events"
    h = handler(monkeypatch, spool)
    text = "SLURM-job '8812477' failed, SLURM status is: 'OUT_OF_MEMORY'. " + "x" * 9000
    aux = {"external_jobid": "8812477", "slurm_logfile": "/x", "token": PLANTED}
    h.handle(
        record(
            LogEvent.JOB_ERROR,
            "Error in rule align, jobid: 7",
            jobid=7,
            rule_name="align",
            rule_msg=text,
            aux=aux,
            log=["a.log", "/l/8812477.log"],
            input=[],
            output=["o"],
            shellcmd="export T=1; run",
        )
    )
    h.close()
    (line,) = spool_lines(spool)
    assert line["data"]["aux"] == {"external_jobid": "8812477"}
    assert line["data"]["msg"] == text[:MAX_MESSAGE_CHARS]
    data = parse_data(SpoolEvent.model_validate(line))
    assert isinstance(data, SnakemakeJobError) and data.aux is not None
    assert (data.aux.external_jobid, data.log) == ("8812477", ["a.log", "/l/8812477.log"])
    assert "shellcmd" not in line["data"] and PLANTED not in json.dumps(line)


def test_job_info_reason_params_detail_cut(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """CR-P3T7-02: the "Params have changed" detail quotes param values (SEC-P3T1-08): the
    reason is cut after the marker at the source, as the server cuts it."""
    (tmp_path / ".spectio").mkdir(mode=0o700)
    spool = tmp_path / ".spectio" / "events"
    h = handler(monkeypatch, spool)
    reason = f"Params have changed since last execution: params.token: old -> {PLANTED}"
    h.handle(record(LogEvent.JOB_INFO, jobid=3, rule_name="align", reason=reason))
    h.close()
    (line,) = spool_lines(spool)
    assert line["data"]["reason"] == "Params have changed since last execution"
    assert PLANTED not in json.dumps(line)


def test_slurm_submitted_parsed(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Tasks 7 and 28: the submission text becomes `snakemake.slurm_submitted` after its own
    `snakemake.log`; its text is not sent. The format is snakemake-executor-plugin-slurm 2.8.0's
    (`__init__.py:1224-1227`) [to be validated] live on `slurm-mini` (P1 Task 22)."""
    (tmp_path / ".spectio").mkdir(mode=0o700)
    spool = tmp_path / ".spectio" / "events"
    h = handler(monkeypatch, spool)
    h.handle(record(None, SUBMITTED))
    h.handle(record(None, "Job 7 has been submitted with SLURM jobid 1 (log: x"))  # not closed
    h.handle(record(None, SUBMITTED + " trailing"))  # not the whole text
    h.close()
    lines = spool_lines(spool)
    assert [e["type"] for e in lines] == ["snakemake.log", "snakemake.slurm_submitted"] + [
        "snakemake.log"
    ] * 2
    data = parse_data(SpoolEvent.model_validate(lines[1]))
    assert data == SnakemakeSlurmSubmitted(
        jobid=7,
        external_jobid="8812477",
        log="/scratch/launch/.snakemake/slurm_logs/rule_align/S1/8812477.log",
    )
    assert "has been submitted" not in json.dumps(lines)


def texts_to_spool(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, *texts: str) -> list[Any]:
    """Each text as an untyped info record through a driven handler; the spool's lines."""
    (tmp_path / ".spectio").mkdir(mode=0o700)
    spool = tmp_path / ".spectio" / "events"
    h = handler(monkeypatch, spool)
    for text in texts:
        h.handle(record(None, text))
    h.close()
    lines = spool_lines(spool)
    for line in lines:
        parse_data(SpoolEvent.model_validate(line))
    assert not any(text in json.dumps(lines) for text in texts)  # the texts are never sent
    return lines


def typed(lines: list[Any]) -> list[tuple[str, Any]]:
    return [(e["type"], e["data"]) for e in lines if e["type"] != "snakemake.log"]


def test_smk_temp_removed(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Task 33: Snakemake 9.27.1's "Removing temporary output <path>." (`dag.py:1054-1056`)
    becomes `snakemake.temp_removed` after its own `snakemake.log`, once per path; the dry
    run's "Would remove temporary output <path>" (`dag.py:1048-1051`) stays a log."""
    lines = texts_to_spool(
        tmp_path,
        monkeypatch,
        "Removing temporary output a/b.txt.",
        "Removing temporary output a/b.txt.",  # Snakemake logs some removals twice (T2, row 19)
        "Would remove temporary output a/c.txt",
        "Removing temporary output out dir/with space.txt.",
    )
    assert [e["type"] for e in lines] == ["snakemake.log", "snakemake.temp_removed"] + [
        "snakemake.log"
    ] * 2 + ["snakemake.log", "snakemake.temp_removed"]
    assert typed(lines) == [
        ("snakemake.temp_removed", {"path": "a/b.txt"}),
        ("snakemake.temp_removed", {"path": "out dir/with space.txt"}),
    ]


def test_smk_protected(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Task 33: "Write-protecting output file <path>." (`dag.py:932-936`)."""
    lines = texts_to_spool(tmp_path, monkeypatch, "Write-protecting output file r.txt.")
    assert typed(lines) == [("snakemake.protected", {"path": "r.txt"})]


def test_smk_dag_updated(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Task 33: "Updating checkpoint dependencies." (`dag.py:2245`), each time it is logged."""
    text = "Updating checkpoint dependencies."
    lines = texts_to_spool(tmp_path, monkeypatch, text, text)
    assert typed(lines) == [("snakemake.dag_updated", {})] * 2


@pytest.mark.parametrize(
    "text",
    [
        "Removing temporary output a/b.txt",  # no period
        "Removing temp output a/b.txt.",
        "Removing temporary output .",
        "  Removing temporary output a/b.txt.",
        "Removing temporary output a/b.txt.\nmore",
        "Write-protecting output files r.txt.",
        "Write-protecting output file r.txt. done",
        "Updating checkpoint dependencies",
        "Updating checkpoint dependencies. Round 1",
        "DAG of jobs will be updated after completion.",
    ],
)
def test_smk_text_unknown(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, text: str) -> None:
    """Task 33: a reworded text is a `snakemake.log` with its level only."""
    lines = texts_to_spool(tmp_path, monkeypatch, text)
    assert [(e["type"], e["data"]) for e in lines] == [("snakemake.log", {"level": "INFO"})]


def test_smk_texts_only_untyped(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A typed record is never read as a text, whatever its message."""
    (tmp_path / ".spectio").mkdir(mode=0o700)
    spool = tmp_path / ".spectio" / "events"
    h = handler(monkeypatch, spool)
    h.handle(record(LogEvent.GROUP_INFO, "Updating checkpoint dependencies."))
    h.close()
    assert [e["type"] for e in spool_lines(spool)] == ["snakemake.log"]


def test_smk_dag_run(dag_run: SmkRun) -> None:
    """Task 33 Step 4: a real run of `tests/workflows/dag` (one checkpoint job with jobs behind
    it, two temp() outputs, one protected() output) gives one `dag_updated`, each temporary
    output removed once and the protected one, all also in a `job_info`'s outputs."""
    assert dag_run.proc.returncode == 0, dag_run.proc.stderr[-2000:]
    check_spool(dag_run)
    assert dag_run.of("snakemake.dag_updated") == [{}]
    removed = [d["path"] for d in dag_run.of("snakemake.temp_removed")]
    assert sorted(removed) == ["tmp/a.done", "tmp/b.done", "tmp/seed.txt"]
    assert dag_run.of("snakemake.protected") == [{"path": "out/summary.txt"}]
    outputs = {o for d in dag_run.of("snakemake.job_info") for o in d["output"]}
    assert {*removed, "out/summary.txt"} <= outputs


def test_smk_synthetic_temp_once(smk_run: SmkRun) -> None:
    """Task 33 Step 4: the synthetic pipeline, where Snakemake logs each removal of a
    `make_reads` output twice: one `temp_removed` per path; one `dag_updated` per `split`
    checkpoint job."""
    removed = [d["path"] for d in smk_run.of("snakemake.temp_removed")]
    assert removed and len(removed) == len(set(removed))
    assert all(p.startswith("results/work/reads/") for p in removed)
    splits = [d for d in smk_run.of("snakemake.job_info") if d["rule_name"] == "split"]
    assert len(smk_run.of("snakemake.dag_updated")) == len(splits)


# --- Bounds ----------------------------------------------------------------------------------


def test_bounded_values(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Strings, lists and maps are cut; a gather job too large for one line keeps its jobid
    without its file lists; "highest" priority and a NUL are never sent as such."""
    (tmp_path / ".spectio").mkdir(mode=0o700)
    spool = tmp_path / ".spectio" / "events"
    h = handler(monkeypatch, spool)
    many = [f"results/{'d' * 200}/{n}.txt" for n in range(2000)]
    h.handle(
        record(
            LogEvent.JOB_INFO,
            jobid=1,
            rule_name="gather",
            input=many,
            output=["o"],
            log=[],
            wildcards={"s": "a\x00b"},
            priority="highest",
            threads=1,
            reason="r" * 10000,
            resources={"k": {"d": {"e": list(range(9999))}}},
        )
    )
    h.handle(record(LogEvent.RULEGRAPH, rulegraph={"nodes": [{"rule": "r" * 4000}] * 2000}))
    h.close()
    (info,) = spool_lines(spool)  # the rulegraph line does not fit: dropped, said
    data = parse_data(SpoolEvent.model_validate(info))
    assert isinstance(data, SnakemakeJobInfo)
    assert (data.jobid, data.input, data.output, data.priority) == (1, [], [], None)
    assert data.wildcards == {"s": "a�b"} and len(data.reason or "") == 4096
    assert "line over" in (tmp_path / ".spectio" / "bridge.err").read_text()


def test_emit_never_raises(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    class Bad:
        def __str__(self) -> str:
            raise RuntimeError("boom")

    (tmp_path / ".spectio").mkdir(mode=0o700)
    h = handler(monkeypatch, tmp_path / ".spectio" / "events")
    h.emit(record(LogEvent.JOB_INFO, jobid=1, rule_name=Bad()))
    h.close()
    assert "boom" in (tmp_path / ".spectio" / "bridge.err").read_text()


# --- The recorded fixture the server's tests replay -----------------------------------------


def normalise(run: SmkRun) -> str:
    """The run's spool as the committed fixture holds it: the fixture run, `<launch>` and
    `<repo>` for the paths, and no host or user name."""
    out = []
    for line in run.lines():
        if line["type"] == "snakemake.workflow_started":
            line["data"] |= {"host": "<host>", "user": "<user>"}
        out.append(json.dumps(line, ensure_ascii=False))
    text = "\n".join(out) + "\n"
    return (
        text.replace(str(run.launch), "<launch>")
        .replace(str(REPO), "<repo>")
        .replace(RUN_ID, FIXTURE_RUN)
    )


def shape(text: str) -> list[tuple[str, list[str]]]:
    lines = [json.loads(x) for x in text.splitlines()]
    return [(e["type"], sorted(e["data"])) for e in lines if e["type"] != "snakemake.log"]


def test_recorded_fixture_current(files_run: SmkRun) -> None:
    """`tests/fixtures/engine-events/logger-plugin/snakemake-9.27.1_files.spool.jsonl` is this run's
    spool (the server's Task 28 and 29 tests replay it): same events, same keys. Rewrite it
    with SPECTIO_RECORD=1."""
    text = normalise(files_run)
    if os.environ.get("SPECTIO_RECORD") == "1":
        FIXTURE.write_text(text)
    assert shape(FIXTURE.read_text()) == shape(text)


# --- Runs started from a terminal (P1 Task 25; architecture §13.8, dev-env §15.3 req. 12) ------

POINTER_KEYS = {
    "run_id",
    "launch_dir",
    "engine",
    "engine_version",
    "bridge_version",
    "host",
    "pid",
    "pid_start_time",
    "boot_id",
}


@pytest.fixture
def tmp_home(tmp_path: Path) -> Path:
    """A home where Spectio is installed: `~/.spectio/` 0700, no `observed/` yet."""
    home = tmp_path / "home"
    (home / ".spectio").mkdir(mode=0o700, parents=True)
    home.chmod(0o700)
    return home


def pointers(home: Path) -> list[Path]:
    observed = home / ".spectio" / "observed"
    return sorted(observed.iterdir()) if observed.is_dir() else []


def test_terminal_run_writes_pointer_snakemake(tmp_home: Path, tmp_path: Path) -> None:
    """No SPECTIO_RUN_ID: a run ID, the spool `<run ID>-<producer>-0001.jsonl` in the launch
    directory, and `~/.spectio/observed/<run ID>.json`, 0600, in `observed/` made 0700."""
    run = terminal(tmp_path / "launch", tmp_home)
    assert run.proc.returncode == 0, run.proc.stderr[-3000:]
    [found] = pointers(tmp_home)
    data = json.loads(found.read_text())
    run_id = data["run_id"]
    assert found.name == f"{run_id}.json" and plugin._RUN_ID.fullmatch(run_id)
    assert stat.S_IMODE(found.stat().st_mode) == 0o600
    assert stat.S_IMODE((tmp_home / ".spectio" / "observed").stat().st_mode) == 0o700
    assert [f.name for f in run.files()] == [f"{run_id}-snakemake-logger-spectio-0001.jsonl"]
    assert stat.S_IMODE((run.launch / ".spectio").stat().st_mode) == 0o700
    lines = run.lines()
    assert lines and {(e["run"], e["launch"]) for e in lines} == {(run_id, 1)}
    for line in lines:
        parse_data(SpoolEvent.model_validate(line))
    assert data["launch_dir"] == str(run.launch) and data["engine"] == "snakemake"
    assert data["engine_version"] == "9.27.1" and data["bridge_version"] == plugin.VERSION


def test_pointer_keys_exact_snakemake(tmp_home: Path, tmp_path: Path) -> None:
    """Exactly the keys of architecture §13.8: no environment, arguments or parameters."""
    run = terminal(tmp_path / "launch", tmp_home, "--config", "secret_param=7f3a")
    assert run.proc.returncode == 0, run.proc.stderr[-3000:]
    [found] = pointers(tmp_home)
    text = found.read_text()
    assert set(json.loads(text)) == POINTER_KEYS
    assert PLANTED not in text and "7f3a" not in text


def test_no_spectio_home_run_unaffected_snakemake(tmp_path: Path) -> None:
    """No `~/.spectio/`: no pointer, and none made; the spool is written; exit 0."""
    home = tmp_path / "home"
    home.mkdir(mode=0o700)
    run = terminal(tmp_path / "launch", home)
    assert run.proc.returncode == 0, run.proc.stderr[-3000:]
    assert not (home / ".spectio").exists() and run.files()


def test_unwritable_home_run_unaffected_snakemake(tmp_home: Path, tmp_path: Path) -> None:
    """`observed/` that cannot be written (mode 0500; a file in its place, which even root
    cannot write into): exit 0, the spool written, the reason in `bridge.err`."""
    (tmp_home / ".spectio" / "observed").write_text("")
    run = terminal(tmp_path / "launch", tmp_home)
    assert run.proc.returncode == 0, run.proc.stderr[-3000:]
    assert run.files()
    assert "no pointer written" in (run.launch / ".spectio" / "bridge.err").read_text()
    os.unlink(tmp_home / ".spectio" / "observed")
    (tmp_home / ".spectio" / "observed").mkdir(mode=0o500)
    again = terminal(tmp_path / "launch2", tmp_home)
    assert again.proc.returncode == 0, again.proc.stderr[-3000:]


def test_driven_run_writes_no_pointer_snakemake(tmp_home: Path, tmp_path: Path) -> None:
    """SPECTIO_RUN_ID set (a run Spectio launched): no pointer, the driven file names."""
    launch = tmp_path / "launch"
    os.environ["HOME"], home = str(tmp_home), os.environ["HOME"]
    try:
        run = snakemake(launch, FILES, "--cores", "1")
    finally:
        os.environ["HOME"] = home
    assert run.proc.returncode == 0, run.proc.stderr[-3000:]
    assert pointers(tmp_home) == []
    assert all(SPOOL_FILE_NAME.fullmatch(f.name) for f in run.files()) and run.files()


@pytest.mark.parametrize("how", ["symlink", "other_owner", "mode_0777", "bridge_err_symlink"])
def test_bridge_refuses_foreign_spectio_dir_snakemake(
    tmp_home: Path, tmp_path: Path, how: str
) -> None:
    """`.spectio` a symlink, another user's or 0777, or `bridge.err` a symlink: nothing is
    written outside it, the targets are unchanged, and the run exits 0."""
    launch = tmp_path / "launch"
    launch.mkdir()
    target = tmp_path / "target"
    target.mkdir(mode=0o700)
    victim = tmp_path / "victim"
    victim.write_text("unchanged\n")
    if how == "symlink":
        (launch / ".spectio").symlink_to(target)
    elif how == "other_owner":
        if os.geteuid() != 0:
            pytest.skip("needs root to make another user's directory")
        (launch / ".spectio").mkdir(mode=0o700)
        os.chown(launch / ".spectio", 4242, 4242)
    elif how == "mode_0777":
        (launch / ".spectio").mkdir()
        (launch / ".spectio").chmod(0o777)
    else:  # the spool refused (events a file) makes the bridge say why in bridge.err
        (launch / ".spectio").mkdir(mode=0o700)
        (launch / ".spectio" / "events").write_text("")
        (launch / ".spectio" / "bridge.err").symlink_to(victim)
    run = terminal(launch, tmp_home)
    assert run.proc.returncode == 0, run.proc.stderr[-3000:]
    assert list(target.iterdir()) == [] and victim.read_text() == "unchanged\n"
    assert pointers(tmp_home) == []  # no spool, no pointer: nothing to show
    if how in ("other_owner", "mode_0777"):
        assert list((launch / ".spectio").iterdir()) == []
    assert "the spool directory is refused" in run.proc.stderr


@pytest.mark.parametrize("how", ["mode_0777", "symlink"])
def test_loose_spectio_home_no_pointer_snakemake(tmp_home: Path, tmp_path: Path, how: str) -> None:
    """`~/.spectio/` 0777 or a symlink: no pointer anywhere; the run and its spool go on."""
    if how == "mode_0777":
        (tmp_home / ".spectio").chmod(0o777)
        where = tmp_home / ".spectio"
    else:
        where = tmp_path / "real-spectio"
        (tmp_home / ".spectio").rename(where)
        (tmp_home / ".spectio").symlink_to(where)
    run = terminal(tmp_path / "launch", tmp_home)
    assert run.proc.returncode == 0, run.proc.stderr[-3000:]
    assert list(where.iterdir()) == [] and run.files()
    assert "no pointer written" in (run.launch / ".spectio" / "bridge.err").read_text()


# --- Run targets: one rule (api §5.10, architecture §13.8; #161) -----------------------------


@pytest.mark.parametrize(
    ("argv", "target"),
    [
        (["-s", "S", "--cores", "1"], None),
        (["-s", "S", "all"], None),
        (["-s", "S", "--directory", "d", "qc_report"], ("rule", "qc_report", "target", 0)),
        (["qc_report", "merge"], ("rule", "qc_report", "target", 1)),
        (["results/final_report.html"], ("file", "results/final_report.html", "target", 0)),
        (["--until", "qc_report", "--cores", "2"], ("rule", "qc_report", "until", 0)),
        (["--allowed-rules", "merge"], ("rule", "merge", "allowed_rules", 0)),
        (["--cores"], None),  # argparse would exit
    ],
)
def test_run_target_from_argv(argv: list[str], target: tuple[str, str, str, int] | None) -> None:
    found = plugin.run_target(argv)
    if target is None:
        assert found is None
    else:
        kind, name, flag, more = target
        assert found == {"kind": kind, "name": name, "flag": flag, "more": more}


def test_rule_target_run(tmp_path: Path) -> None:
    """The single-rule fixture (`tests/pipelines/synthetic/snakemake/targets.yaml`): the run
    reports its target, and only the jobs the rule needs run."""
    fixture = yaml.safe_load((SYNTHETIC / "snakemake" / "targets.yaml").read_text())["targets"][0]
    config = ["outdir=results", f"samples={SYNTHETIC / 'data' / 'samplesheet.csv'}"]
    smk = SYNTHETIC / "snakemake" / "workflow" / "Snakefile"
    # after `--cores N`: `--logger` and `--config` take several values and would swallow it
    run = snakemake(tmp_path / "launch", smk, "--cores", "2", fixture["rule"], "--config", *config)
    assert run.proc.returncode == 0, run.proc.stderr[-3000:]
    (started,) = run.of("snakemake.workflow_started")
    assert started["target"] == {
        "kind": "rule",
        "name": fixture["rule"],
        "flag": fixture["flag"],
        "more": 0,
    }
    (info,) = run.of("snakemake.run_info")
    assert {k: v for k, v in info["stats"].items() if k != "total"} == fixture["jobs"]


def test_the_resolved_config_is_sent_after_workflow_started(tmp_path: Path) -> None:
    launch = tmp_path / "launch"
    (launch / ".spectio").mkdir(parents=True, mode=0o700)
    (tmp_path / "defaults.yaml").write_text("genome: hg38\nref: {release: 1, species: human}\n")
    (launch / "user.yaml").write_text("threads_max: 4\n")
    (launch / ".spectio" / "params.json").write_text('{"ref": {"release": 114}}')
    (tmp_path / "Snakefile").write_text(
        f'configfile: "{tmp_path / "defaults.yaml"}"\n'
        "rule all:\n    output: 'done'\n    shell: 'touch {output}'\n"
    )

    run = snakemake(
        launch,
        tmp_path / "Snakefile",
        "--cores",
        "1",
        "--configfile",
        str(launch / "user.yaml"),
        str(launch / ".spectio" / "params.json"),
    )

    assert run.proc.returncode == 0, run.proc.stderr
    [data] = run.of("snakemake.config")
    assert data == {
        "values": {"genome": "hg38", "ref": {"release": 114, "species": "human"}, "threads_max": 4},
        "origins": {"threads_max": "config_file", "ref": "launch"},
    }


SECRETS = {
    "password": "a",
    "db": {"apiKey": "b", "API_KEY": "c", "apikey": "d", "private-key": {"pem": "e"}},
    "list": [{"awsSecretAccessKey": "f"}, {"credentials": ["g"]}, {"passwd": 1}],
    "HF_TOKEN": "h",
    "url": "postgresql://lab:pw@db.test:5432/x",
    "tokenizer": "bert",
    "max_tokens": 5,
    "access": "https://host.test/a:b@c",
}
MASKED = {
    "password": "***",
    "db": {"apiKey": "***", "API_KEY": "***", "apikey": "***", "private-key": "***"},
    "list": [{"awsSecretAccessKey": "***"}, {"credentials": "***"}, {"passwd": "***"}],
    "HF_TOKEN": "***",
    "url": "postgresql://***@db.test:5432/x",
    "tokenizer": "bert",
    "max_tokens": 5,
    "access": "https://host.test/a:b@c",
}


def test_secrets_are_masked_by_key_and_url_login() -> None:
    assert plugin._masked(SECRETS) == MASKED


def test_no_secret_reaches_the_spool(tmp_path: Path) -> None:
    (tmp_path / "Snakefile").write_text(
        "rule all:\n    output: 'done'\n    shell: 'touch {output}'\n"
    )
    (tmp_path / "c.yaml").write_text("db_password: hunter2-planted\nurl: s3://k:planted-pw@b/x\n")

    args = ("--cores", "1", "--configfile", str(tmp_path / "c.yaml"))
    run = snakemake(tmp_path / "launch", tmp_path / "Snakefile", *args)

    assert run.proc.returncode == 0, run.proc.stderr
    [data] = run.of("snakemake.config")
    assert data["values"] == {"db_password": "***", "url": "s3://***@b/x"}
    assert not any("planted" in f.read_text() for f in run.files())

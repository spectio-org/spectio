"""The local launcher, the run directory and the runner loop (P1 Task 9; schedulers §3.1.1;
dev-env §15.3 req. 10 and 11). Heads run a stub engine through the login shell."""

import json
import logging
import os
import shlex
import shutil
import socket
import stat
import subprocess
import time
from collections.abc import Callable, Iterator
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path

import pytest

from spectio.config import EngineOpts, Settings
from spectio.runner import loop as loop_mod
from spectio.runner.local import LocalLauncher, read_head_exit
from spectio.runner.loop import RunnerLoop, _read_tail, ended_failure, engine_output_tail
from spectio.runner.observed import ObservedRun
from spectio.runner.rundir import (
    RunManifest,
    make_run_dirs,
    read_run_manifest,
    write_run_manifest,
)
from spectio.runner.spool import SPOOL_REFUSED
from spectio.runner.types import Command, HeadReport, LaunchRef, LaunchSpec, SpoolBatch
from spectio.text import hide_snakemake_commands

RUN_A = "run_01K8T9HEAD0000000000000T0A"
RUN_B = "run_01K8T9HEAD0000000000000T0B"
NOW = datetime(2026, 10, 30, tzinfo=UTC)
SLEEP = shutil.which("sleep") or "/bin/sleep"
# The stub engine: answers the version check, then runs BODY in the launch directory.
STUB = """#!/bin/bash
case "$1" in -version) echo "      version 26.10.4 build 5960"; exit 0;; esac
BODY
"""


def stub_engine(where: Path, body: str) -> Path:
    where.mkdir(parents=True, exist_ok=True)
    path = where / "engine"
    path.write_text(STUB.replace("BODY", body))
    path.chmod(0o755)
    return path


def mode(path: Path) -> int:
    return stat.S_IMODE(os.lstat(path).st_mode)


def wait_for(pred: Callable[[], object], timeout: float = 20) -> None:
    deadline = time.monotonic() + timeout
    while not pred():
        if time.monotonic() > deadline:
            pytest.fail("timed out")
        time.sleep(0.05)


@pytest.fixture
def runs_root(home: Path, login: Callable[..., None], monkeypatch: pytest.MonkeyPatch) -> Path:
    """A runs root, a nf-spectio copy to unpack, and a login PATH with the usual tools."""
    root = home / "runs"
    root.mkdir(mode=0o700)
    bridges = home / "bridges" / "nf-spectio-0.0.1"
    bridges.mkdir(parents=True)
    monkeypatch.setenv("SPECTIO_BRIDGES_DIR", str(bridges.parent))
    monkeypatch.setenv("NXF_HOME", str(home / ".nextflow"))
    login(Path("/usr/bin"), Path("/bin"))
    return root


def spec_for(runs_root: Path, engine: Path, run_id: str = RUN_A) -> LaunchSpec:
    paths = make_run_dirs(runs_root, run_id)
    return LaunchSpec(
        run_id=run_id,
        launch_n=1,
        engine="nextflow",
        engine_cmd=shlex.quote(str(engine)),
        location=runs_root.parent / "pipeline",
        launch_dir=paths.launch_dir,
        work_dir=paths.work_dir,
    )


def ref_for(spec: LaunchSpec, native_id: str | None = None) -> LaunchRef:
    return LaunchRef(
        "lch_" + spec.run_id[4:], spec.run_id, 1, "nextflow", spec.launch_dir, native_id
    )


@pytest.fixture
def launcher() -> Iterator[LocalLauncher]:
    launcher = LocalLauncher()
    yield launcher
    for native_id in list(launcher._dirs):  # a test that fails leaves no head behind
        launcher.cancel(native_id, grace_s=0)
        launcher.poll([native_id])


def ended(launcher: LocalLauncher, native_id: str) -> HeadReport:
    found: list[HeadReport] = []

    def done() -> bool:
        found.append(launcher.poll([native_id])[native_id])
        return found[-1].ended

    wait_for(done)
    return found[-1]


def test_local_launch_exit_file(runs_root: Path, launcher: LocalLauncher) -> None:
    spec = spec_for(runs_root, stub_engine(runs_root.parent / "bin", "echo out; exit 3"))
    native_id = launcher.submit(spec)
    report = ended(launcher, native_id)
    assert report.exit_code == 3 and report.state == "exited" and report.failure is None
    assert report.node == socket.gethostname()
    spectio_dir = spec.launch_dir / ".spectio"
    code, epoch = (spectio_dir / "head.exit").read_text().split()
    assert code == "3" and abs(int(epoch) - time.time()) < 60
    assert "out" in (spectio_dir / "head.out").read_text()
    pid, pgid, start, *_ = (spectio_dir / "head.pid").read_text().split()
    assert pid == pgid  # setsid: the head leads its own group
    assert native_id == f"{pid}.{start}"  # unique per process, not a bare PID (SEC-P3T09-04)


@pytest.mark.usefixtures("term_in_tail")
def test_term_while_head_exit_is_written(runs_root: Path, launcher: LocalLauncher) -> None:
    # The group's SIGTERM in the head's tail leaves a head.exit that parses (FU-P3-77).
    spec = spec_for(runs_root, stub_engine(runs_root.parent / "bin", "exit 3"))
    native_id = launcher.submit(spec)
    wait_for((spec.launch_dir / ".spectio" / "head.exit").exists)
    assert read_head_exit(spec.launch_dir) == 3
    assert ended(launcher, native_id).exit_code == 3


def test_adopt_after_restart(runs_root: Path, launcher: LocalLauncher) -> None:
    body = "while [ ! -e release ]; do sleep 0.05; done; exit 0"
    spec = spec_for(runs_root, stub_engine(runs_root.parent / "bin", body))
    native_id = launcher.submit(spec)
    head_pid = spec.launch_dir / ".spectio" / "head.pid"
    wait_for(head_pid.exists)
    restarted = LocalLauncher()  # a new server: it knows nothing of the head
    report = restarted.adopt(ref_for(spec, native_id))
    assert report.state == "running" and not report.ended and report.native_id == native_id
    assert restarted.poll([native_id])[native_id].state == "running"
    (spec.launch_dir / "release").touch()
    assert ended(restarted, native_id).exit_code == 0


def test_adopt_head_gone_without_exit_file(runs_root: Path, launcher: LocalLauncher) -> None:
    spec = spec_for(runs_root, stub_engine(runs_root.parent / "bin", "exit 0"))
    ended(launcher, launcher.submit(spec))
    (spec.launch_dir / ".spectio" / "head.exit").unlink()  # as after a SIGKILL
    report = LocalLauncher().adopt(ref_for(spec))
    assert report.ended and report.exit_code is None and report.state == "unknown"


@pytest.mark.parametrize("umask", [0o002, 0o000])
def test_head_files_private_whatever_the_umask(runs_root: Path, umask: int) -> None:
    """CR-P3T09-01, SEC-P3T09-01: under a umask of 002 (user-private groups) or 000, the head
    files are 0600, so the launch, a cancel and an adopt still read them."""
    body = "trap 'exit 143' TERM; touch started; while :; do sleep 0.05; done"
    engine = stub_engine(runs_root.parent / "bin", body)
    old = os.umask(umask)
    launcher = LocalLauncher()
    try:
        spec = spec_for(runs_root, engine)
        native_id = launcher.submit(spec)
        wait_for((spec.launch_dir / "started").exists)
        assert launcher.poll([native_id])[native_id].state == "running"
        assert LocalLauncher().adopt(ref_for(spec, native_id)).state == "running"
        launcher.cancel(native_id, grace_s=30)
        report = ended(launcher, native_id)
        assert report.state == "exited" and report.exit_code == 143
        spectio_dir = spec.launch_dir / ".spectio"
        for name in ("head.pid", "head.exit", "head.out", "head.err"):
            assert mode(spectio_dir / name) == 0o600, name
    finally:
        os.umask(old)
        for native_id in list(launcher._dirs):
            launcher.cancel(native_id, grace_s=0)
            launcher.poll([native_id])


def test_run_manifest_written(runs_root: Path) -> None:
    manifest = RunManifest(
        run_id=RUN_A,
        name="synthetic-000T0A",
        workflow={"location": "/p/a b", "engine": "nextflow"},
        params={"x": "$(y)", "n": 2},
        profiles=["test"],
        created_at=NOW,
    )
    run_dir = runs_root / RUN_A
    write_run_manifest(run_dir, manifest)
    path = run_dir / ".spectio" / "run.json"
    assert mode(path) == 0o600 and mode(run_dir / ".spectio") == 0o700 and mode(run_dir) == 0o700
    assert read_run_manifest(run_dir) == manifest
    other = runs_root / RUN_B
    other.mkdir(mode=0o700)
    (other / ".spectio").mkdir(mode=0o700)
    (other / ".spectio" / "run.json").write_text(path.read_text())
    os.chmod(other / ".spectio" / "run.json", 0o600)
    with pytest.raises(ValueError, match="run ID"):
        read_run_manifest(other)  # the run ID must equal the directory name (req. 10)


def test_run_dirs_private_and_walked(runs_root: Path) -> None:
    paths = make_run_dirs(runs_root, RUN_A)
    for path in (
        paths.run_dir,
        paths.launch_dir,
        paths.work_dir,
        paths.launch_dir / ".spectio",
        paths.launch_dir / ".spectio" / "events",
    ):
        assert mode(path) == 0o700, path
    paths.run_dir.chmod(0o770)
    with pytest.raises(PermissionError, match="private"):
        make_run_dirs(runs_root, RUN_A)
    paths.run_dir.chmod(0o700)
    swapped = runs_root / RUN_B
    swapped.symlink_to(paths.run_dir)
    with pytest.raises(OSError):
        make_run_dirs(runs_root, RUN_B)  # never followed
    with pytest.raises(ValueError, match="run ID"):
        make_run_dirs(runs_root, "../x")
    runs_root.chmod(0o770)
    with pytest.raises(PermissionError, match="runs root"):
        make_run_dirs(runs_root, RUN_A)


def head_pid_line(pid: int, boot_id: str | None = None, start: str | None = None) -> str:
    fields = Path(f"/proc/{pid}/stat").read_text().rsplit(") ", 1)[1].split()
    boot = boot_id or Path("/proc/sys/kernel/random/boot_id").read_text().strip()
    return f"{pid} {fields[2]} {start or fields[19]} {boot} {socket.gethostname()}\n"


@pytest.mark.parametrize("wrong", ["boot_id", "start"])
def test_cancel_never_signals_other_boot_id(runs_root: Path, wrong: str) -> None:
    spec = spec_for(runs_root, runs_root.parent / "unused")
    sleeper = subprocess.Popen([SLEEP, "30"], start_new_session=True)
    try:
        line = head_pid_line(
            sleeper.pid,
            boot_id="00000000-0000-0000-0000-000000000000" if wrong == "boot_id" else None,
            start="1" if wrong == "start" else None,
        )
        pid_file = spec.launch_dir / ".spectio" / "head.pid"
        pid_file.write_text(line)
        pid_file.chmod(0o600)
        launcher = LocalLauncher()
        report = launcher.adopt(ref_for(spec))
        assert report.ended and report.exit_code is None  # not our head: gone, exit unknown
        assert report.native_id is not None
        launcher.cancel(report.native_id, grace_s=0)
        launcher.poll([report.native_id])
        time.sleep(0.2)
        assert sleeper.poll() is None  # never signalled
    finally:
        sleeper.kill()
        sleeper.wait()


def test_stale_kill_never_reaches_a_later_head(
    runs_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """SEC-P3T09-02: launch A is cancelled and exits; launch B's head gets the same PID (so the
    same native ID); the poll after A's grace leaves B alive. PID reuse is simulated: one
    process that ignores TERM plays both heads, told apart by their recorded start times."""
    spec_a = spec_for(runs_root, runs_root.parent / "unused", RUN_A)
    spec_b = spec_for(runs_root, runs_root.parent / "unused", RUN_B)
    script = "trap '' TERM; echo ready; exec sleep 30"
    head = subprocess.Popen(
        ["/bin/bash", "-c", script], stdout=subprocess.PIPE, start_new_session=True
    )
    assert head.stdout is not None and head.stdout.readline() == b"ready\n"
    starts = {"now": "111"}
    monkeypatch.setattr(
        "spectio.runner.local._process",
        lambda pid: (head.pid, starts["now"]) if pid == head.pid and starts["now"] else None,
    )
    try:
        for spec, start in ((spec_a, "111"), (spec_b, "222")):
            pid_file = spec.launch_dir / ".spectio" / "head.pid"
            pid_file.write_text(head_pid_line(head.pid, start=start))
            pid_file.chmod(0o600)
        launcher = LocalLauncher()
        id_a, id_b = f"{head.pid}.111", f"{head.pid}.222"
        assert launcher.adopt(ref_for(spec_a, id_a)).state == "running"
        launcher.cancel(id_a, grace_s=0)  # SIGTERM to A, SIGKILL due at the next poll
        starts["now"] = "222"  # A exits, and B starts with A's PID
        assert launcher.adopt(ref_for(spec_b, id_b)).state == "running"
        reports = launcher.poll([id_a, id_b])
        time.sleep(0.2)
        assert head.poll() is None  # B never got A's SIGKILL
        assert reports[id_b].state == "running"
    finally:
        head.kill()
        head.communicate()


def test_reused_pid_keeps_two_launches_apart(runs_root: Path) -> None:
    """SEC-P3T09-04, CR-P3T09-08: launch A's head has ended, its launch still active (the spool
    grace), and launch B's head has A's PID. A cancel of A signals nothing in B's group, and a
    poll reports A and B apart. PID reuse is simulated: A's head.pid names B's PID with an
    earlier start time, and A's head.exit is there."""
    spec_a = spec_for(runs_root, runs_root.parent / "unused", RUN_A)
    spec_b = spec_for(runs_root, runs_root.parent / "unused", RUN_B)
    head_b = subprocess.Popen([SLEEP, "30"], start_new_session=True)
    try:
        for spec, name, text in (
            (spec_a, "head.pid", head_pid_line(head_b.pid, start="1")),
            (spec_a, "head.exit", "0 1\n"),
            (spec_b, "head.pid", head_pid_line(head_b.pid)),
        ):
            path = spec.launch_dir / ".spectio" / name
            path.write_text(text)
            path.chmod(0o600)
        launcher = LocalLauncher()
        id_a = launcher.adopt(ref_for(spec_a)).native_id
        id_b = launcher.adopt(ref_for(spec_b)).native_id
        assert id_a and id_b and id_a != id_b
        launcher.cancel(id_a, grace_s=0)
        reports = launcher.poll([id_a, id_b])
        time.sleep(0.2)
        assert head_b.poll() is None  # never signalled
        assert (reports[id_a].state, reports[id_a].exit_code) == ("exited", 0)
        assert reports[id_b].state == "running" and not reports[id_b].ended
    finally:
        head_b.kill()
        head_b.wait()


def test_never_signals_a_group_the_head_does_not_lead(runs_root: Path) -> None:
    """SEC-P3T09-08: a local head leads its own group; a head.pid whose group is another's
    (head.sh started by hand in a shell's job) is never signalled, and reported unknown."""
    spec = spec_for(runs_root, runs_root.parent / "unused")
    leader = subprocess.Popen([SLEEP, "30"], process_group=0)
    member = subprocess.Popen([SLEEP, "30"], process_group=leader.pid)
    try:
        pid_file = spec.launch_dir / ".spectio" / "head.pid"
        pid_file.write_text(head_pid_line(member.pid))  # its group is the leader's
        pid_file.chmod(0o600)
        fields = pid_file.read_text().split()
        native_id = f"{fields[0]}.{fields[2]}"
        launcher = LocalLauncher()
        report = launcher.adopt(ref_for(spec, native_id))
        assert report.state == "unknown" and not report.ended
        launcher.cancel(native_id, grace_s=0)
        launcher.poll([native_id])
        time.sleep(0.2)
        assert leader.poll() is None and member.poll() is None
    finally:
        for proc in (member, leader):
            proc.kill()
            proc.wait()


def test_cancel_term_then_kill(runs_root: Path, launcher: LocalLauncher) -> None:
    body = "trap '' TERM; touch started; while :; do sleep 0.05; done"
    spec = spec_for(runs_root, stub_engine(runs_root.parent / "bin", body))
    native_id = launcher.submit(spec)
    wait_for((spec.launch_dir / "started").exists)
    launcher.cancel(native_id, grace_s=0)
    report = ended(launcher, native_id)  # TERM ignored by the engine: SIGKILL after the grace
    assert report.exit_code is None or report.exit_code != 0


def test_cancel_just_before_the_engine_starts(runs_root: Path, launcher: LocalLauncher) -> None:
    """FU-P3-108a: a Cancel (the marker, then SIGTERM to the group) that lands after the head's
    marker check, while a shell that traps TERM is about to start the engine, still stops it.
    The hook in front of the engine does what the loop's Cancel does, at that very point."""
    engine = stub_engine(runs_root.parent / "bin", "touch started; exit 0")
    spec = spec_for(runs_root, engine)
    hook = runs_root.parent / "bin" / "cancel-now"
    marker = shlex.quote(str(spec.launch_dir / ".spectio" / "cancel"))
    hook.write_text(f"#!/bin/bash\necho '{{}}' > {marker}\nkill -TERM 0\n")
    hook.chmod(0o755)
    native_id = launcher.submit(replace(spec, engine_cmd=f"{hook}; {spec.engine_cmd}"))
    report = ended(launcher, native_id)
    assert not (spec.launch_dir / "started").exists()
    assert report.exit_code == 143


# --- The runner loop ------------------------------------------------------------------------


class FakeSink:
    """The server side of `RunnerSink`, in memory."""

    def __init__(self) -> None:
        self.commands: list[Command] = []
        self.acks: list[tuple[str, bool, str | None]] = []
        self.launches: dict[str, LaunchRef] = {}
        self.cursors: dict[str, dict[str, int]] = {}
        self.batches: list[tuple[str, SpoolBatch]] = []
        self.reports: list[tuple[str, HeadReport]] = []

    def lease_commands(self) -> list[Command]:
        leased, self.commands = self.commands, []
        return leased

    def ack(self, command_id: str, ok: bool, detail: str | None) -> None:
        self.acks.append((command_id, ok, detail))

    def active_launches(self) -> list[LaunchRef]:
        return list(self.launches.values())

    def cursor(self, launch_id: str) -> dict[str, int]:
        return self.cursors.get(launch_id, {})

    def add_observed(self, run: ObservedRun) -> bool:
        return False

    def ingest(self, launch_id: str, batch: SpoolBatch) -> None:
        self.batches.append((launch_id, batch))
        self.cursors[launch_id] = batch.cursor

    def head_report(self, launch_id: str, report: HeadReport) -> None:
        self.reports.append((launch_id, report))
        if report.native_id:
            self.launches[launch_id] = replace(self.launches[launch_id], native_id=report.native_id)
        if report.ended:
            del self.launches[launch_id]  # the run ends: no longer active

    def last(self, launch_id: str) -> HeadReport:
        return [r for lid, r in self.reports if lid == launch_id][-1]

    def launch(self, runs_root: Path, run_id: str) -> LaunchRef:
        ref = LaunchRef("lch_" + run_id[4:], run_id, 1, "nextflow", runs_root / run_id / "launch")
        self.launches[ref.launch_id] = ref
        payload = {"location": str(runs_root.parent / "pipeline"), "profiles": [], "params": {}}
        self.commands.append(Command("cmd_" + run_id[4:], "launch", ref, payload))
        return ref


def make_loop(
    sink: FakeSink, runs_root: Path, engine: Path, launcher: LocalLauncher, end_grace_s: float = 0
) -> RunnerLoop:
    settings = Settings(
        runs_root=runs_root,
        executor="local",
        engines=EngineOpts(nextflow_cmd=shlex.quote(str(engine))),
    )
    return RunnerLoop(sink, launcher, settings, tick_s=0.05, end_grace_s=end_grace_s)


def run_until(loop: RunnerLoop, pred: Callable[[], object], timeout: float = 20) -> None:
    deadline = time.monotonic() + timeout
    while True:
        loop.tick()
        if pred():
            return
        if time.monotonic() > deadline:
            pytest.fail("timed out")
        time.sleep(0.05)


def spool_line(run_id: str, seq: int, hook: str) -> str:
    return json.dumps(
        {
            "v": 1,
            "id": f"evt-{seq}",
            "run": run_id,
            "launch": 1,
            "producer": "nf-spectio/0.0.1",
            "seq": seq,
            "time": "2026-10-30T00:00:00Z",
            "type": f"nextflow.{hook}",
            "data": {},
        }
    )


def test_loop_launches_reads_spool_and_ends(runs_root: Path, launcher: LocalLauncher) -> None:
    line = spool_line("RUN", 1, "onFlowCreate").replace('"RUN"', '"%s"')
    spool = '"$SPECTIO_SPOOL_DIR/nf-spectio-1-0001.jsonl"'
    # umask 077: the bridges create spool files 0600 whatever the umask, as this stub must
    body = f'umask 077; printf {shlex.quote(line + chr(10))} "$SPECTIO_RUN_ID" > {spool}; exit 0'
    engine = stub_engine(runs_root.parent / "bin", body)
    sink = FakeSink()
    loop = make_loop(sink, runs_root, engine, launcher)
    ref = sink.launch(runs_root, RUN_A)
    run_until(loop, lambda: ref.launch_id not in sink.launches)
    assert sink.acks == [("cmd_" + RUN_A[4:], True, None)]
    events = [e for lid, b in sink.batches if lid == ref.launch_id for e in b.events]
    assert [e.type for e in events] == ["nextflow.onFlowCreate"]
    first, last = sink.reports[0][1], sink.last(ref.launch_id)
    assert first.state == "starting" and first.native_id
    # Nextflow ended with no terminal engine event: the runner names the class (Assumption 15).
    assert last.ended and last.exit_code == 0
    assert last.failure is not None and last.failure.class_ == "engine_fault"
    loop.tick()  # the launch is no longer active: the launcher forgets it (CR-P3T09-07)
    assert not launcher._dirs and not launcher._procs and not launcher._warned


def test_a_nextflow_failure_carries_its_own_last_lines(
    runs_root: Path, launcher: LocalLauncher
) -> None:
    """A Nextflow head that ends with no end event (a config it cannot parse): the failure
    quotes the end of its output, escape sequences and control characters removed (#368)."""
    body = (
        "printf 'N E X T F L O W\\n\\033[31mError nextflow.config:333:1: Variable declarations"
        " cannot be mixed\\033[0m\\a\\n\\nERROR ~ Config parsing failed\\n'; exit 1"
    )
    engine = stub_engine(runs_root.parent / "bin", body)
    sink = FakeSink()
    loop = make_loop(sink, runs_root, engine, launcher)
    ref = sink.launch(runs_root, RUN_A)
    run_until(loop, lambda: ref.launch_id not in sink.launches)
    failure = sink.last(ref.launch_id).failure
    assert failure is not None and failure.class_ == "engine_fault"
    assert failure.message.startswith("Nextflow exited with code 1 and sent no end event.")
    assert "Error nextflow.config:333:1: Variable declarations cannot be mixed\n" in failure.message
    assert failure.message.endswith("ERROR ~ Config parsing failed")
    assert "\033" not in failure.message and "\a" not in failure.message


def test_a_snakemake_failure_carries_its_own_last_lines(
    runs_root: Path, launcher: LocalLauncher
) -> None:
    """A Snakemake head that exits non-zero before any job started (an Apptainer or config error
    at startup) carries the end of its output on its head report, as Nextflow does (#352, #368):
    the server quotes it when no `error` record came and no job started."""
    logger = runs_root.parent / "bridges" / "snakemake_logger_plugin_spectio"  # Task 7's place
    logger.mkdir()
    (logger / "__init__.py").write_text("")
    version = 'case "$1" in --version) echo 9.27.1; exit 0;; esac\n'
    body = (
        "printf 'Building DAG of jobs...\\n\\033[31mApptainerError: image"
        " /shared/containers/align.sif not found\\033[0m\\a\\n\\n'; exit 1"
    )
    engine = stub_engine(runs_root.parent / "bin", version + body)
    sink = FakeSink()
    settings = Settings(
        runs_root=runs_root,
        executor="local",
        engines=EngineOpts(snakemake_cmd=shlex.quote(str(engine))),
    )
    loop = RunnerLoop(sink, launcher, settings, tick_s=0.05, end_grace_s=0)
    ref = sink.launch(runs_root, RUN_A)
    sink.launches[ref.launch_id] = ref = replace(ref, engine="snakemake")
    sink.commands[-1] = replace(sink.commands[-1], launch=ref)
    run_until(loop, lambda: ref.launch_id not in sink.launches)
    failure = sink.last(ref.launch_id).failure
    assert failure is not None and failure.class_ == "engine_fault"
    assert failure.message.startswith("Snakemake exited with code 1 before any job started.")
    assert (
        "Building DAG of jobs...\nApptainerError: image /shared/containers/align.sif not found"
    ) in failure.message
    assert "\033" not in failure.message and "\a" not in failure.message


def test_ended_failure_of_a_snakemake_head() -> None:
    """A Snakemake head's exit code ends its launch (Assumption 16): a non-zero one carries the
    end of its output (#352), the first sentence alone when there is none, and 0 no failure."""
    head = HeadReport("exited", "4711.1", "login1", 1, True, None)
    tail = "ConfigError in line 22 of workflow/Snakefile: unknown key 'apptainer'"
    found = ended_failure("snakemake", head, tail)
    assert found.failure is not None and found.failure.class_ == "engine_fault"
    assert found.failure.message == (
        f"Snakemake exited with code 1 before any job started. Its last lines:\n{tail}"
    )
    bare = ended_failure("snakemake", replace(head, exit_code=2))
    assert bare.failure is not None
    assert bare.failure.message == "Snakemake exited with code 2 before any job started."
    done = ended_failure("snakemake", replace(head, exit_code=0), tail)
    assert done.failure is None


def test_ended_failure_of_a_killed_nextflow_head() -> None:
    """minikube, 2026-12-07: a Nextflow head killed by a signal is the engine's failure, named
    as such ("out of memory?" for SIGKILL), never a task's."""
    head = HeadReport("exited", "4711", "login1", 137, True, None)
    found = ended_failure("nextflow", head, "[a1/b2c3] QC_STATS (S09) | 3 of 9")
    assert found.failure is not None and found.failure.class_ == "engine_fault"
    assert found.failure.message.startswith(
        "Nextflow was killed (exit 137, signal 9): out of memory? Its last lines:\n"
    )
    term = ended_failure("nextflow", replace(head, exit_code=143))
    assert term.failure is not None
    assert term.failure.message == "Nextflow was killed (exit 143, signal 15)."
    plain = ended_failure("nextflow", replace(head, exit_code=1))
    assert plain.failure is not None
    assert plain.failure.message == "Nextflow exited with code 1 and sent no end event."


def test_snakemake_failure_carries_the_listing_error() -> None:
    """A `--list-rules` that failed names snakemake's own error in head.out; the run's failure
    message, which quotes the end of head.out, carries it with the engine's own error."""
    out = (
        "spectio: snakemake --list-rules failed: KeyError in file Snakefile, line 3:"
        " (stages from the rule files)\nKeyError in file Snakefile, line 3:\n  'samples'\n"
    )
    tail = engine_output_tail(out.encode(), "snakemake")
    head = HeadReport("exited", "4711", "login1", 1, True, None)
    failed = ended_failure("snakemake", head, tail).failure
    assert failed is not None
    assert "list-rules failed: KeyError in file Snakefile, line 3:" in failed.message


def test_engine_output_tail_is_bounded() -> None:
    text = ("x" * 300 + "\n") * 100
    tail = engine_output_tail(text.encode())
    assert tail is not None and len(tail) <= 2000 and len(tail.splitlines()) <= 15
    assert engine_output_tail(b"\n \n") is None


def test_engine_output_tail_keeps_the_error_line() -> None:
    """An OSC left open loses its introducer only (strip_escapes), so the lines after it stay; a
    line rewritten with `\\r` keeps its last state; an 8-bit CSI and a bidi override go."""
    data = "start\n\x1b]0;title\nline a\np 10%\rp 100%\n\u202eabc\x9b31m\nERROR ~ boom\n"
    assert engine_output_tail(data.encode()) == "start\n0;title\nline a\np 100%\nabc\nERROR ~ boom"


TASK_ERROR = """ERROR ~ Error executing process > 'FASTQC (1)'

Caused by:
  Process `FASTQC (1)` terminated with an error exit status (1)

Command executed:

  fastqc --token SECRET-TOKEN-123 sample.fq

Command exit status:
  1

Work dir:
  /work/ab/cdef
"""


def test_engine_output_tail_hides_the_task_command() -> None:
    """The script of a failed task, its values filled in, never reaches the message (SEC-NFERR-01);
    a window that starts inside the block, or a block with no end, hides it all the same."""
    tail = engine_output_tail(TASK_ERROR.encode())
    assert tail is not None and "SECRET-TOKEN-123" not in tail
    assert "Command executed: «hidden»\nCommand exit status:\n  1" in tail
    assert "ERROR ~ Error executing process > 'FASTQC (1)'" in tail
    inside = TASK_ERROR[TASK_ERROR.index("  fastqc") :]
    assert "SECRET" not in (engine_output_tail(inside.encode()) or "")
    no_end = TASK_ERROR[: TASK_ERROR.index("Command exit status:")]
    assert (engine_output_tail(no_end.encode()) or "").endswith("Command executed: «hidden»")
    template = TASK_ERROR.replace("Command executed:", "Command executed [templates/run.sh]:")
    two = TASK_ERROR + template.replace("SECRET-TOKEN-123", "SECOND-TOKEN")
    assert "TOKEN" not in (engine_output_tail(two.encode()) or "")
    cut = template[: template.index("Command exit status:")]
    assert "TOKEN" not in (engine_output_tail(cut.encode()) or "")
    odd = TASK_ERROR.replace("Command executed:", "Command executed [a[1].sh]:")
    assert "TOKEN" not in (
        engine_output_tail(odd[: odd.index("Command exit status:")].encode()) or ""
    )
    assert "TOKEN" not in (engine_output_tail((TASK_ERROR + inside).encode()) or "")


def smk_tail(text: str) -> str:
    return engine_output_tail(text.encode(), "snakemake") or ""


def test_snakemake_tail_hides_the_quoted_command() -> None:
    """A `CalledProcessError` quotes the job's shell text, `export` values included (SEC-SMKFAIL-01,
    #352): it never reaches the stored message."""
    text = (
        "RuleException:\nCalledProcessError in file /x/Snakefile, line 3:\n"
        "Command 'export TOKEN=s3cret; tool --in a' returned non-zero exit status 1.\n"
        '  File "/x/Snakefile", line 3, in __rule_map\n'
    )
    tail = smk_tail(text)
    assert "s3cret" not in tail and "tool --in" not in tail
    assert "Command «hidden» returned non-zero exit status 1." in tail
    assert "CalledProcessError in file /x/Snakefile, line 3:" in tail
    signal = smk_tail("Command 'export TOKEN=s3cret' died with <Signals.SIGKILL: 9>.\nnext")
    assert "s3cret" not in signal and "died with <Signals.SIGKILL: 9>." in signal


def test_snakemake_tail_hides_the_shell_block() -> None:
    """The `shell:` block of `Error in rule X:`, up to and including its terminator line, is one
    hidden line; the lines after it stay. A continuation at column 0 is inside the block."""
    text = (
        "Error in rule map:\n    message: Command failed\n    jobid: 3\n"
        "    shell:\n        export TOKEN=s3cret\n\nexport OTHER=s3cret2; tool --in a\n"
        "        (one of the commands exited with non-zero exit code; note that snakemake uses"
        " bash strict mode!)\n"
        "    (command exited with non-zero exit status)\n"
    )
    hidden = hide_snakemake_commands(text)
    assert (
        "s3cret" not in hidden and "tool --in" not in hidden and "one of the commands" not in hidden
    )
    assert hidden.endswith("    shell: «hidden»\n    (command exited with non-zero exit status)\n")
    assert "    jobid: 3" in hidden
    assert hide_snakemake_commands(hidden) == hidden  # hiding twice changes nothing
    assert hide_snakemake_commands("    shell:\n        tool --token s3cret\nlast") == (
        "    shell: «hidden»"  # no terminator: the rest of the text goes
    )
    assert hide_snakemake_commands("    shell: «hidden»\nlast") == "    shell: «hidden»\nlast"


@pytest.mark.parametrize(
    "began",
    [
        "rule align:\n    jobid: 1",
        "localrule all:",
        "Job 3: Aligning",
        "Error in rule x:\n  jobid: 2",
    ],
)
def test_snakemake_tail_is_dropped_once_a_job_began(began: str) -> None:
    """`-p` prints each job's raw command with no `shell:` header, so a head killed mid-run leaves
    commands in its last lines: once a job began, no tail is quoted (SEC-SMKFAIL-04)."""
    text = f"Building DAG of jobs...\n{began}\n\nexport TOKEN=s3cret; tool --in a\nKilled\n"
    assert engine_output_tail(text.encode(), "snakemake") is None
    assert engine_output_tail(text.encode()) is not None  # Nextflow's tail is untouched
    start = "Building DAG of jobs...\nApptainerError: image not found\n"
    assert engine_output_tail(start.encode(), "snakemake") == start.rstrip()


def test_snakemake_tail_is_dropped_when_the_output_is_longer_than_the_window() -> None:
    """What came before the window may hold a job's command (SEC-SMKFAIL-06)."""
    data = b"ApptainerError: image not found\n"
    assert engine_output_tail(data, "snakemake", truncated=True) is None
    assert engine_output_tail(data, "snakemake") == "ApptainerError: image not found"


def test_snakemake_tail_hides_a_window_cut_inside_a_command() -> None:
    """A window that starts in the quoted command, or a quote with no end, hides it all the same
    (fail closed)."""
    inside = "export TOKEN=s3cret\ntool --in a' returned non-zero exit status 2.\nlast line\n"
    tail = smk_tail(inside)
    assert "s3cret" not in tail and "tool --in" not in tail and tail.endswith("last line")
    open_quote = "before\nCommand 'export TOKEN=s3cret\ntool --in a\nERROR\n"
    tail = smk_tail(open_quote)
    assert tail == "before\nCommand: «hidden»"
    both = "Command 'export A=s1' returned non-zero exit status 1.\nCommand 'export B=s2\nrest"
    tail = smk_tail(both)
    assert "s1" not in tail and "s2" not in tail and "rest" not in tail


def test_the_nextflow_tail_is_left_alone_by_the_snakemake_hiding() -> None:
    tail = engine_output_tail(b"ERROR ~ boom\n    shell:\n        keep\n")
    assert tail is not None and "keep" in tail


def test_head_out_through_a_symlink_or_shared_is_not_read(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "real").write_text("ERROR ~ boom\n")
    (tmp_path / "head.out").symlink_to(tmp_path / "real")
    (tmp_path / "shared").write_text("ERROR ~ boom\n")
    (tmp_path / "shared").chmod(0o664)
    fd = os.open(tmp_path, os.O_RDONLY)
    try:
        with pytest.raises(OSError):
            _read_tail(fd, "head.out", 1024)
        with pytest.raises(PermissionError):
            _read_tail(fd, "shared", 1024)
        with pytest.raises(FileNotFoundError):
            _read_tail(fd, "missing", 1024)
        assert _read_tail(fd, "real", 5) == b"boom\n"
        os.mkfifo(tmp_path / "pipe")  # O_NONBLOCK: refused at once, never waited on
        with pytest.raises(PermissionError):
            _read_tail(fd, "pipe", 1024)
        monkeypatch.setattr(os, "geteuid", lambda: os.getuid() + 1)  # another user's file
        with pytest.raises(PermissionError):
            _read_tail(fd, "real", 5)
    finally:
        os.close(fd)


def test_cancel_and_launch_failure_markers(runs_root: Path, launcher: LocalLauncher) -> None:
    body = (
        "trap '[ -e .spectio/cancel ] && touch marker-seen; exit 143' TERM; "
        "touch started; while :; do sleep 0.05; done"
    )
    sink = FakeSink()
    loop = make_loop(sink, runs_root, stub_engine(runs_root.parent / "bin", body), launcher)
    ref = sink.launch(runs_root, RUN_A)
    launch_dir = ref.launch_dir
    run_until(loop, (launch_dir / "started").exists)
    sink.commands.append(Command("cmd_cancel", "cancel", sink.launches[ref.launch_id]))
    run_until(loop, lambda: ref.launch_id not in sink.launches)
    assert (launch_dir / ".spectio" / "cancel").is_file()
    assert (launch_dir / "marker-seen").exists()  # the marker was there before the signal
    assert sink.last(ref.launch_id).exit_code == 143
    assert ("cmd_cancel", True, None) in sink.acks
    # A missing engine: launch-failed.json, class engine_missing, and the run's failure.
    missing = make_loop(sink, runs_root, runs_root.parent / "no-such-engine", launcher)
    ref_b = sink.launch(runs_root, RUN_B)
    missing.tick()
    failed = json.loads((ref_b.launch_dir / ".spectio" / "launch-failed.json").read_text())
    assert failed["class"] == "engine_missing"
    assert mode(ref_b.launch_dir / ".spectio" / "launch-failed.json") == 0o600
    report = sink.last(ref_b.launch_id)
    assert report.ended and report.failure is not None
    assert report.failure.class_ == "engine_missing"
    assert sink.acks[-1][0] == "cmd_" + RUN_B[4:] and not sink.acks[-1][1]


def test_redelivered_launch_never_starts_twice(runs_root: Path, launcher: LocalLauncher) -> None:
    """schedulers §3.1.1: after a restart, a launch command delivered again adopts the head."""
    body = "echo x >> starts; while [ ! -e release ]; do sleep 0.05; done"
    engine = stub_engine(runs_root.parent / "bin", body)
    sink = FakeSink()
    ref = sink.launch(runs_root, RUN_A)
    command = sink.commands[0]
    run_until(make_loop(sink, runs_root, engine, launcher), (ref.launch_dir / "starts").exists)
    native_id = sink.last(ref.launch_id).native_id
    wait_for((ref.launch_dir / ".spectio" / "head.pid").exists)
    sink.commands.append(replace(command, launch=sink.launches[ref.launch_id]))
    restarted = LocalLauncher()
    make_loop(sink, runs_root, engine, restarted).tick()
    assert (ref.launch_dir / "starts").read_text() == "x\n"
    assert sink.last(ref.launch_id).state == "running"
    assert sink.last(ref.launch_id).native_id == native_id
    (ref.launch_dir / "release").touch()


def test_loop_refused_spool_never_stops_the_loop(runs_root: Path, launcher: LocalLauncher) -> None:
    """SEC-P3T3-09, CR-P3T04-05 and -11: a refused spool is counted once; the others go on."""
    sink = FakeSink()
    loop = make_loop(sink, runs_root, runs_root.parent / "unused", launcher)
    refs = []
    for run_id in (RUN_A, RUN_B):
        paths = make_run_dirs(runs_root, run_id)
        ref = LaunchRef("lch_" + run_id[4:], run_id, 1, "nextflow", paths.launch_dir, None)
        sink.launches[ref.launch_id] = ref
        refs.append(ref)
        spool = paths.launch_dir / ".spectio" / "events" / "nf-spectio-1-0001.jsonl"
        spool.write_text(spool_line(run_id, 1, "onFlowCreate") + "\n")
        spool.chmod(0o600)
    (refs[0].launch_dir / ".spectio" / "events").chmod(0o755)
    for _ in range(3):
        loop.tick()
    refused = [b for lid, b in sink.batches if lid == refs[0].launch_id]
    assert [b.drops for b in refused] == [{SPOOL_REFUSED: 1}]  # once, not once per tick
    read = [e for lid, b in sink.batches if lid == refs[1].launch_id for e in b.events]
    assert len(read) == 1
    (refs[0].launch_dir / ".spectio" / "events").chmod(0o700)
    loop.tick()
    events = [e for lid, b in sink.batches if lid == refs[0].launch_id for e in b.events]
    assert len(events) == 1  # read again once the directory is private


def test_loop_refuses_a_launch_dir_off_the_runs_root(
    runs_root: Path, launcher: LocalLauncher
) -> None:
    sink = FakeSink()
    loop = make_loop(sink, runs_root, runs_root.parent / "unused", launcher)
    elsewhere = runs_root.parent / "elsewhere"
    ref = LaunchRef("lch_x", RUN_A, 1, "nextflow", elsewhere, None)
    sink.launches[ref.launch_id] = ref
    loop.tick()
    assert [b.drops for _, b in sink.batches] == [{SPOOL_REFUSED: 1}]
    assert not elsewhere.exists()


def test_cancel_before_the_head_starts(runs_root: Path, launcher: LocalLauncher) -> None:
    """CR-P3T09-02: a cancel leased with the launch (no native ID yet) is acked, and the launch
    that follows starts no head and ends with none."""
    engine = stub_engine(runs_root.parent / "bin", "touch started; exit 0")
    sink = FakeSink()
    loop = make_loop(sink, runs_root, engine, launcher)
    ref = sink.launch(runs_root, RUN_A)
    sink.commands.insert(0, Command("cmd_cancel", "cancel", ref))  # the stale ref, before it
    loop.tick()
    assert ("cmd_cancel", True, None) in sink.acks
    assert ("cmd_" + RUN_A[4:], True, None) in sink.acks
    assert (ref.launch_dir / ".spectio" / "cancel").is_file()
    assert not (ref.launch_dir / ".spectio" / "head.sh").exists()
    report = sink.last(ref.launch_id)
    assert report.ended and report.native_id is None
    assert not launcher._dirs
    time.sleep(0.2)
    assert not (ref.launch_dir / "started").exists()


def test_cancel_before_the_head_starts_skips_the_spool_grace(
    runs_root: Path, launcher: LocalLauncher
) -> None:
    """CR-P3T09-03: with the default spool grace (60 s), a launch cancelled before its head
    starts still ends in one tick: no engine ran, so there is no spool to wait for."""
    engine = stub_engine(runs_root.parent / "bin", "exit 0")
    sink = FakeSink()
    loop = make_loop(sink, runs_root, engine, launcher, end_grace_s=60)
    ref = sink.launch(runs_root, RUN_A)
    sink.commands.insert(0, Command("cmd_cancel", "cancel", ref))
    loop.tick()
    assert ref.launch_id not in sink.launches
    report = sink.last(ref.launch_id)
    assert report.ended and report.failure is not None
    assert report.failure.class_ == "head_lost"


def test_cancel_with_a_stale_ref_after_the_launch(runs_root: Path, launcher: LocalLauncher) -> None:
    """CR-P3T09-02: a launch and then a cancel in one lease, the cancel's ref still without a
    native ID: the head just started is cancelled, and its engine never runs."""
    engine = stub_engine(runs_root.parent / "bin", "touch started; sleep 30")
    sink = FakeSink()
    loop = make_loop(sink, runs_root, engine, launcher)
    ref = sink.launch(runs_root, RUN_A)
    sink.commands.append(Command("cmd_cancel", "cancel", ref))
    run_until(loop, lambda: ref.launch_id not in sink.launches)
    assert ("cmd_cancel", True, None) in sink.acks
    assert sink.last(ref.launch_id).exit_code == 143
    assert not (ref.launch_dir / "started").exists()


class FastHead(LocalLauncher):
    """A launcher whose `submit` returns once the head has reached its engine, or ended: a head
    as fast as one on an idle host, against a loop slowed down by load."""

    def submit(self, spec: LaunchSpec) -> str:
        native_id = super().submit(spec)
        done = spec.launch_dir / ".spectio" / "head.exit"
        wait_for(lambda: (spec.launch_dir / "started").exists() or done.exists())
        return native_id


def test_cancel_in_the_lease_of_its_launch_beats_a_fast_head(runs_root: Path) -> None:
    """FU-P3-108a: the heads of a lease start once all of it is applied, so a cancel leased
    after its launch stops a head before its engine however fast the head is."""
    engine = stub_engine(runs_root.parent / "bin", "touch started; sleep 30")
    sink = FakeSink()
    launcher = FastHead()
    try:
        loop = make_loop(sink, runs_root, engine, launcher)
        ref = sink.launch(runs_root, RUN_A)
        sink.commands.append(Command("cmd_cancel", "cancel", ref))
        run_until(loop, lambda: ref.launch_id not in sink.launches)
        assert ("cmd_cancel", True, None) in sink.acks
        assert sink.last(ref.launch_id).exit_code == 143
        assert not (ref.launch_dir / "started").exists()
    finally:
        for native_id in list(launcher._dirs):
            launcher.cancel(native_id, grace_s=0)
            launcher.poll([native_id])


def test_cancelled_head_end_skips_the_spool_grace(runs_root: Path, launcher: LocalLauncher) -> None:
    """FU-P3-108a: with the default spool grace (60 s), a head that ends after a Cancel is
    reported at the next poll, after one last spool read: the run reads cancelled then, not a
    minute after head.exit with its head shown alive meanwhile."""
    line = spool_line("RUN", 1, "onFlowCreate").replace('"RUN"', '"%s"')
    spool = '"$SPECTIO_SPOOL_DIR/nf-spectio-1-0001.jsonl"'
    last = f'umask 077; printf {shlex.quote(line + chr(10))} "$SPECTIO_RUN_ID" > {spool}; exit 143'
    body = f"trap {shlex.quote(last)} TERM; touch started; while :; do sleep 0.05; done"
    engine = stub_engine(runs_root.parent / "bin", body)
    sink = FakeSink()
    loop = make_loop(sink, runs_root, engine, launcher, end_grace_s=60)
    ref = sink.launch(runs_root, RUN_A)
    run_until(loop, (ref.launch_dir / "started").exists)
    sink.commands.append(Command("cmd_cancel", "cancel", sink.launches[ref.launch_id]))
    run_until(loop, lambda: ref.launch_id not in sink.launches, timeout=10)
    assert ("cmd_cancel", True, None) in sink.acks
    assert sink.last(ref.launch_id).exit_code == 143
    events = [e for lid, b in sink.batches if lid == ref.launch_id for e in b.events]
    assert len(events) == 1  # written as the engine ended: read before the end is reported


def test_unreadable_head_logged_once(runs_root: Path, caplog: pytest.LogCaptureFixture) -> None:
    """SEC-P3T09-01: a refused head.pid is logged once per head, not at every poll."""
    spec = spec_for(runs_root, runs_root.parent / "unused")
    pid_file = spec.launch_dir / ".spectio" / "head.pid"
    pid_file.write_text(head_pid_line(os.getpid()))
    pid_file.chmod(0o620)
    launcher = LocalLauncher()
    launcher.adopt(ref_for(spec, "1"))
    for _ in range(3):
        assert launcher.poll(["1"])["1"].state == "unknown"
    assert len([r for r in caplog.records if "not read" in r.getMessage()]) == 1


def test_refused_adopt_logged_once(
    runs_root: Path, launcher: LocalLauncher, caplog: pytest.LogCaptureFixture
) -> None:
    """CR-P3T09-09: an active launch whose adopt is refused (its directory is not the run's) is
    logged once, not at every tick."""
    sink = FakeSink()
    loop = make_loop(sink, runs_root, runs_root.parent / "unused", launcher)
    ref = LaunchRef("lch_x", RUN_A, 1, "nextflow", runs_root.parent / "elsewhere", "1.1")
    sink.launches[ref.launch_id] = ref
    for _ in range(3):
        loop.tick()
    logged = [r.getMessage() for r in caplog.records if r.levelno >= logging.WARNING]
    assert len([m for m in logged if "spool" not in m]) == 1  # the spool's own: once too


def test_redelivered_launch_after_a_cancel_with_no_native_id(
    runs_root: Path, launcher: LocalLauncher
) -> None:
    """CR-P3T09-04 (r2): the server lost the native ID (it stopped between submit and the
    report); after a restart, a cancel with no native ID only writes the marker, and the launch
    delivered again adopts the running head and cancels it."""
    engine = stub_engine(runs_root.parent / "bin", "touch started; while :; do sleep 0.05; done")
    sink = FakeSink()
    ref = sink.launch(runs_root, RUN_A)
    command = sink.commands[0]
    run_until(make_loop(sink, runs_root, engine, launcher), (ref.launch_dir / "started").exists)
    sink.launches[ref.launch_id] = ref  # no native ID
    sink.commands = [Command("cmd_cancel", "cancel", ref), command]
    run_until(
        make_loop(sink, runs_root, engine, LocalLauncher()),
        lambda: ref.launch_id not in sink.launches,
    )
    assert ("cmd_cancel", True, None) in sink.acks
    assert sink.last(ref.launch_id).exit_code == 143


def test_snakemake_end_skips_the_spool_grace(runs_root: Path, launcher: LocalLauncher) -> None:
    """FU-P3-14 (CR-P3T09-04): with the default spool grace (60 s), a Snakemake head that exits
    with a code ends its launch at the poll that sees it, after one more read of its spool, so
    the events it wrote just before it exited are ingested first."""
    line = spool_line("RUN", 1, "x").replace('"RUN"', '"%s"')
    line = line.replace('"nf-spectio/0.0.1"', '"snakemake-logger-spectio/0.0.1"')
    line = line.replace('"nextflow.x"', '"snakemake.log"')
    spool = '"$SPECTIO_SPOOL_DIR/snakemake-logger-spectio-1-0001.jsonl"'
    body = f'umask 077; sleep 0.5; printf {shlex.quote(line + chr(10))} "$SPECTIO_RUN_ID" > {spool}'
    logger = runs_root.parent / "bridges" / "snakemake_logger_plugin_spectio"  # Task 7's place
    logger.mkdir()
    (logger / "__init__.py").write_text("")
    version = 'case "$1" in --version) echo 9.27.1; exit 0;; esac\n'
    engine = stub_engine(runs_root.parent / "bin", version + body + "; exit 0")
    sink = FakeSink()
    settings = Settings(
        runs_root=runs_root,
        executor="local",
        engines=EngineOpts(snakemake_cmd=shlex.quote(str(engine))),
    )
    loop = RunnerLoop(sink, launcher, settings, tick_s=0.05, end_grace_s=60)
    ref = sink.launch(runs_root, RUN_A)
    sink.launches[ref.launch_id] = ref = replace(ref, engine="snakemake")
    sink.commands[-1] = replace(sink.commands[-1], launch=ref)
    run_until(loop, lambda: ref.launch_id not in sink.launches, timeout=30)
    report = sink.last(ref.launch_id)
    assert (report.ended, report.exit_code, report.failure) == (True, 0, None), report
    assert [len(b.events) for _, b in sink.batches if b.events] == [1]  # read before the end


class LateEventLauncher(LocalLauncher):
    """Writes a Nextflow spool event as it first sees the head ended: an event (`onFlowError`)
    that came after the tick's spool read, and before its poll."""

    def poll(self, ids: list[str]) -> dict[str, HeadReport]:
        reports = super().poll(ids)
        for native_id, report in reports.items():
            spool = self._dirs[native_id] / ".spectio" / "events" / "nf-spectio-1-0001.jsonl"
            if report.ended and not spool.exists():
                fd = os.open(spool, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                os.write(fd, (spool_line(RUN_A, 1, "onFlowError") + "\n").encode())
                os.close(fd)
        return reports


@pytest.mark.parametrize("code", [0, 1])
def test_nextflow_end_after_its_end_event_skips_the_spool_grace(runs_root: Path, code: int) -> None:
    """With the default spool grace (60 s), a Nextflow head that exits after its engine's end
    event was ingested (`engine_ended`) is reported at the poll that sees it, with its exit code
    and no failure (G7), after one last read of its spool: an event can follow `onFlowComplete`
    (`onFlowError`), and is ingested before the end (CR-P3G7-07)."""
    engine = stub_engine(runs_root.parent / "bin", f"exit {code}")
    sink = FakeSink()
    loop = make_loop(sink, runs_root, engine, LateEventLauncher(), end_grace_s=60)
    ref = sink.launch(runs_root, RUN_A)
    sink.launches[ref.launch_id] = ref = replace(ref, engine_ended=True)
    sink.commands[-1] = replace(sink.commands[-1], launch=ref)
    run_until(loop, lambda: ref.launch_id not in sink.launches, timeout=10)
    report = sink.last(ref.launch_id)
    assert (report.ended, report.exit_code, report.failure) == (True, code, None), report
    events = [e.type for _, b in sink.batches for e in b.events]
    assert events == ["nextflow.onFlowError"]  # read before the end


@pytest.mark.parametrize("code", [0, 1])
def test_the_loop_carries_the_heads_last_lines_after_the_engines_end_event(
    runs_root: Path, code: int
) -> None:
    """A Nextflow head that ends after its engine's end event reports no failure (G7), but with
    a non-zero exit code it carries the end of its head's output: the run can have failed with
    no culprit task and no engine message, and the server quotes the tail then (T1, 2026-12-08,
    bacass). A head that exits 0 carries none."""
    paths = make_run_dirs(runs_root, RUN_A)
    out = paths.launch_dir / ".spectio" / "head.out"
    out.write_text("ERROR ~ Image pull failed\n")
    out.chmod(0o600)
    sink = FakeSink()
    loop = RunnerLoop(
        sink, EndedLauncher(code), Settings(runs_root=runs_root, executor="local"), tick_s=0.05
    )
    ref = LaunchRef(
        "lch_" + RUN_A[4:], RUN_A, 1, "nextflow", paths.launch_dir, "1.1", engine_ended=True
    )
    sink.launches[ref.launch_id] = ref
    loop.tick()
    report = sink.last(ref.launch_id)
    assert (report.ended, report.exit_code, report.failure) == (True, code, None), report
    assert report.output_tail == ("ERROR ~ Image pull failed" if code else None)


class EndedLauncher:
    """A launcher that adopts a head as running, then reports it ended with one exit code."""

    def __init__(self, code: int) -> None:
        self.code = code

    def submit(self, spec: LaunchSpec) -> str:
        return "1.1"

    def poll(self, ids: list[str]) -> dict[str, HeadReport]:
        return {i: HeadReport("exited", i, None, self.code, True, None) for i in ids}

    def cancel(self, native_id: str, grace_s: int = 60) -> None: ...

    def adopt(self, launch: LaunchRef) -> HeadReport:
        return HeadReport("running", launch.native_id, None, None, False, None)

    def forget(self, ids: object) -> None: ...


# --- Head files scoped by launch, and the Resume launch (P1 Task 30, CR-P3T09-11) -----------


def launch_n(sink: FakeSink, ref: LaunchRef, n: int) -> LaunchRef:
    """The run's launch `n`, its command in place of launch 1's."""
    later = replace(ref, launch_id=f"{ref.launch_id}_{n}", launch_n=n)
    del sink.launches[ref.launch_id]
    sink.launches[later.launch_id] = later
    sink.commands = [replace(c, launch=later, id=f"{c.id}_{n}") for c in sink.commands]
    return later


def first_launch_files(launch_dir: Path) -> None:
    """What launch 1 left: an ended head, its exit, a cancel and a failed launch."""
    spectio = launch_dir / ".spectio"
    for name, text in (
        ("head.pid", head_pid_line(os.getpid(), start="1")),
        ("head.exit", "143 1\n"),
        ("cancel", "{}"),
        ("launch-failed.json", '{"class": "engine_missing", "message": "launch 1"}'),
    ):
        (spectio / name).write_text(text)
        (spectio / name).chmod(0o600)


def test_new_launch_never_takes_the_first_launchs_files(
    runs_root: Path, launcher: LocalLauncher
) -> None:
    """CR-P3T09-11, SEC-P3T09-05, SEC-P3T09-R6-02: launch 2 of a run is neither adopted,
    cancelled nor failed by launch 1's head.pid, head.exit, cancel and launch-failed.json."""
    engine = stub_engine(runs_root.parent / "bin", "touch started; exit 0")
    sink = FakeSink()
    loop = make_loop(sink, runs_root, engine, launcher)
    ref = sink.launch(runs_root, RUN_A)
    make_run_dirs(runs_root, RUN_A)
    first_launch_files(ref.launch_dir)
    ref = launch_n(sink, ref, 2)
    run_until(loop, lambda: ref.launch_id not in sink.launches)
    assert (ref.launch_dir / "started").exists()
    assert sink.acks == [(f"cmd_{RUN_A[4:]}_2", True, None)]
    assert sink.last(ref.launch_id).exit_code == 0
    assert not (ref.launch_dir / ".spectio" / "launch-failed.json").exists()


def test_cancel_of_launch_2_before_it_starts_is_kept(
    runs_root: Path, launcher: LocalLauncher
) -> None:
    """Clearing launch 1's files never drops launch 2's own cancel, written before its start."""
    engine = stub_engine(runs_root.parent / "bin", "touch started; exit 0")
    sink = FakeSink()
    loop = make_loop(sink, runs_root, engine, launcher)
    ref = sink.launch(runs_root, RUN_A)
    make_run_dirs(runs_root, RUN_A)
    first_launch_files(ref.launch_dir)
    ref = launch_n(sink, ref, 2)
    sink.commands.insert(0, Command("cmd_cancel", "cancel", ref))
    loop.tick()
    report = sink.last(ref.launch_id)
    assert report.ended and report.native_id is None
    assert report.failure is not None and report.failure.class_ == "head_lost"
    time.sleep(0.2)
    assert not (ref.launch_dir / "started").exists()


def test_command_of_an_earlier_launch_refused(runs_root: Path, launcher: LocalLauncher) -> None:
    """Once launch 2 owns the head files, a launch 1 command delivered late touches nothing."""
    engine = stub_engine(runs_root.parent / "bin", "touch started; exit 0")
    sink = FakeSink()
    ref = sink.launch(runs_root, RUN_A)
    paths = make_run_dirs(runs_root, RUN_A)
    (paths.launch_dir / ".spectio" / "launch").write_text("2\n")
    make_loop(sink, runs_root, engine, launcher).tick()
    assert sink.acks[-1][1] is False and "launch 2" in str(sink.acks[-1][2])
    assert not (ref.launch_dir / "started").exists()
    assert not (ref.launch_dir / ".spectio" / "launch-failed.json").exists()


class Recorder:
    """A launcher that keeps the spec it was given and starts nothing."""

    def __init__(self) -> None:
        self.specs: list[LaunchSpec] = []

    def submit(self, spec: LaunchSpec) -> str:
        self.specs.append(spec)
        return "1.1"

    def poll(self, ids: list[str]) -> dict[str, HeadReport]:
        return {i: HeadReport("running", i, None, None, False, None) for i in ids}

    def cancel(self, native_id: str, grace_s: int = 60) -> None: ...

    def adopt(self, launch: LaunchRef) -> HeadReport:
        return HeadReport("running", launch.native_id, None, None, False, None)

    def forget(self, ids: object) -> None: ...


def resume_command(sink: FakeSink, runs_root: Path, engine: str = "nextflow") -> LaunchRef:
    """RUN_B resumes RUN_A, whose head ran and ended."""
    parent = make_run_dirs(runs_root, RUN_A)
    st = parent.launch_dir.stat()
    ref = sink.launch(runs_root, RUN_B)
    sink.launches[ref.launch_id] = ref = replace(ref, engine=engine)  # type: ignore[arg-type]
    resume = {
        "run_id": RUN_A,
        "parent_run_id": RUN_A,
        "engine_session_id": "5f1c8a43-7f62-4a5e-9d4f-0a1b2c3d4e5f",
        "device": st.st_dev,
        "inode": st.st_ino,
    }
    command = sink.commands[-1]
    sink.commands[-1] = replace(
        command, launch=ref, payload={**command.payload, "resume_of": resume}
    )
    return ref


def test_resume_launch_runs_in_the_parents_dirs(
    runs_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The runner checks again that the parent's head is gone (req. 16), clears a stale lock
    the parent left, and hands the launcher the parent's directories; Snakemake unlocks."""
    monkeypatch.setattr(loop_mod, "check_engine", lambda *a: None)
    for engine in ("nextflow", "snakemake"):
        sink, recorder = FakeSink(), Recorder()
        settings = Settings(
            runs_root=runs_root,
            executor="local",
            engines=EngineOpts(nextflow_cmd="nextflow-x", snakemake_cmd="snakemake-x"),
        )
        loop = RunnerLoop(sink, recorder, settings, tick_s=0.05)
        ref = resume_command(sink, runs_root, engine)
        parent = runs_root / RUN_A / "launch"
        (parent / ".spectio-launch.lock").write_text(RUN_A + "\n")  # the parent was killed
        loop.tick()
        assert sink.acks[-1][1] is True, sink.acks
        (spec,) = recorder.specs
        assert spec.launch_dir == ref.launch_dir  # its own .spectio/
        assert spec.resume_of is not None
        assert (spec.resume_of.launch_dir, spec.resume_of.work_dir) == (
            parent,
            runs_root / RUN_A / "work",
        )
        assert spec.resume_of.unlock is (engine == "snakemake")
        assert not (parent / ".spectio-launch.lock").exists()
        shutil.rmtree(runs_root / RUN_B)


def test_resume_launch_refused_while_a_process_runs_there(
    runs_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A Snakemake started by hand in the parent's launch directory: no launch, no unlock."""
    sink, recorder = FakeSink(), Recorder()
    monkeypatch.setattr(loop_mod, "check_engine", lambda *a: None)
    settings = Settings(runs_root=runs_root, executor="local")
    loop = RunnerLoop(sink, recorder, settings, tick_s=0.05)
    ref = resume_command(sink, runs_root, "snakemake")
    by_hand = subprocess.Popen([SLEEP, "30"], cwd=runs_root / RUN_A / "launch")
    try:
        loop.tick()
    finally:
        by_hand.kill()
        by_hand.wait()
    assert recorder.specs == []
    report = sink.last(ref.launch_id)
    assert report.failure is not None and report.failure.class_ == "launch_error"
    assert "runs in" in report.failure.message


def test_launch_on_a_nearly_full_disk_warns_once_and_starts(
    runs_root: Path,
    launcher: LocalLauncher,
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """FU-P3-74: a launch logs the `runs_disk` warning of `spectio doctor` once, and starts."""
    full = shutil._ntuple_diskusage(100 * 2**30, 97 * 2**30, 3 * 2**30)
    monkeypatch.setattr(shutil, "disk_usage", lambda path: full)
    body = "while [ ! -e release ]; do sleep 0.05; done"
    engine = stub_engine(runs_root.parent / "bin", body)
    sink = FakeSink()
    loop = make_loop(sink, runs_root, engine, launcher)
    ref = sink.launch(runs_root, RUN_A)
    command = sink.commands[0]
    loop.tick()
    sink.commands.append(command)  # delivered again: already started, no second warning
    loop.tick()
    assert sink.acks == [(command.id, True, None)] * 2
    assert sink.reports[0][1].state == "starting"
    warned = [r.getMessage() for r in caplog.records if r.levelno >= logging.WARNING]
    assert warned == [
        f"runs_disk {runs_root} is on a nearly full file system (3.0 GiB free, 97% used): point "
        "SPECTIO_RUNS_ROOT (runs_root in spectio.toml, spectio init --runs-root) at a larger "
        "scratch or group file system"
    ]
    (ref.launch_dir / "release").touch()


def test_rundir_manifest_keeps_the_main_script(runs_root: Path) -> None:
    """#351: a run's Nextflow entry script; a run.json written before it reads as None."""
    workflow = {"location": "/p/a", "engine": "nextflow", "main_script": "main_cellpose.nf"}
    manifest = RunManifest(
        run_id=RUN_A, name="a", workflow=workflow, params={}, profiles=[], created_at=NOW
    )
    write_run_manifest(runs_root / RUN_A, manifest)
    assert read_run_manifest(runs_root / RUN_A).workflow.main_script == "main_cellpose.nf"
    old = RunManifest.model_validate_json(
        manifest.model_dump_json(exclude={"workflow": {"main_script"}})
    )
    assert old.workflow.main_script is None
    # a Snakefile's path in the pipeline is one too (T1 issue 2); the engine's own rule is
    # checked by the route and the head script
    snakefile = {**workflow, "engine": "snakemake", "main_script": ".test/Snakefile_1"}
    assert RunManifest(**{**manifest.model_dump(), "workflow": snakefile}).workflow.main_script
    for bad in ("../x.nf", "/p/x.nf", "-x.nf", "x/../y", ".git/x"):
        with pytest.raises(ValueError):
            RunManifest(**{**manifest.model_dump(), "workflow": {**workflow, "main_script": bad}})


def test_loop_hands_the_main_script_to_the_launcher(
    runs_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#351: the launch command's `main_script` reaches the spec; a bad name is refused."""
    monkeypatch.setattr(loop_mod, "check_engine", lambda *a: None)
    engines = EngineOpts(nextflow_cmd="nextflow-x")
    settings = Settings(runs_root=runs_root, executor="local", engines=engines)
    for given, expected in (("main_cellpose.nf", "main_cellpose.nf"), (None, None)):
        sink, recorder = FakeSink(), Recorder()
        loop = RunnerLoop(sink, recorder, settings, tick_s=0.05)
        ref = sink.launch(runs_root, RUN_A)
        command = sink.commands[0]
        extra = {} if given is None else {"main_script": given}
        sink.commands = [replace(command, payload={**command.payload, **extra})]
        make_run_dirs(runs_root, RUN_A)
        loop.tick()
        (spec,) = recorder.specs
        assert (spec.run_id, spec.main_script) == (ref.run_id, expected)
        shutil.rmtree(runs_root / RUN_A)
    with pytest.raises(ValueError):
        loop_mod.LaunchPayload.model_validate({"location": "/p", "main_script": "../x.nf"})


def test_a_launch_outside_the_runners_allowed_locations_is_refused(
    runs_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """P4 §3: with `[runner] allowed_locations` set, a channel launch elsewhere fails with an
    error event; unset (a local server's runner), nothing is checked."""
    from spectio.config import RunnerOpts

    monkeypatch.setattr(loop_mod, "check_engine", lambda *a: None)
    engines = EngineOpts(nextflow_cmd="nextflow-x")
    inside = runs_root.parent / "pipeline"
    for allowed, ok in (
        ([str(runs_root.parent / "elsewhere"), "https://github.com/"], False),
        ([str(runs_root.parent)], True),
        (None, True),
    ):
        settings = Settings(
            runs_root=runs_root,
            executor="local",
            engines=engines,
            runner=RunnerOpts(allowed_locations=allowed),
        )
        sink, recorder = FakeSink(), Recorder()
        loop = RunnerLoop(sink, recorder, settings, tick_s=0.05)
        sink.launch(runs_root, RUN_A)
        make_run_dirs(runs_root, RUN_A)
        loop.tick()
        assert bool(recorder.specs) is ok, allowed
        if not ok:
            assert "allowed_locations" in str(sink.acks[-1][2] or sink.last("lch_a").failure)
        shutil.rmtree(runs_root / RUN_A)
    assert inside.name == "pipeline"
    assert loop_mod.location_allowed("https://github.com/x/y", ["https://github.com/"])
    assert not loop_mod.location_allowed("https://evil.example/x", ["https://github.com/"])
    (runs_root.parent / "link").symlink_to("/etc")
    assert not loop_mod.location_allowed(str(runs_root.parent / "link"), [str(runs_root.parent)])


def test_a_launch_payload_checks_profile_and_param_names() -> None:
    for bad in ({"profiles": ["-x"]}, {"profiles": ["a,b"]}, {"params": {"--x": 1}}):
        with pytest.raises(ValueError):
            loop_mod.LaunchPayload.model_validate({"location": "/p", **bad})
    loop_mod.LaunchPayload.model_validate(
        {"location": "/p", "profiles": ["test", "docker"], "params": {"input": "a.csv", "x.y": 1}}
    )


def test_snakemake_tail_hides_the_conda_create_command() -> None:
    """SEC-SMKFAIL-07: `Could not create conda environment …` quotes conda's command line."""
    from spectio.text import hide_snakemake_commands

    text = (
        "CreateCondaEnvironmentException:\n"
        "Could not create conda environment from /shared/envs/tools.yaml:\n"
        "Command:\n"
        "conda env create --file /shared/x.yaml -c https://user:s3cret@example.org/chan\n"
        "Output:\n"
        "ChecksumMismatchError: Conda detected a mismatch"
    )
    hidden = hide_snakemake_commands(text)
    assert "s3cret" not in hidden
    assert "Command: «hidden»" in hidden
    assert "Output:" in hidden and "ChecksumMismatchError" in hidden
    assert hide_snakemake_commands(hidden) == hidden
    # no Output: line: the rest of the text is hidden
    assert "s3cret" not in hide_snakemake_commands("Command:\nconda create -c https://u:s3cret@x")


@pytest.mark.parametrize(
    "pin, listed, ran",
    [
        ("9.16.1", '{"9.16.1" = "PINNED"}', "ran-pinned"),  # the compute's own command
        ("9.16.3", '{"9.16.3" = "PINNED"}', "this machine has 9.16.1"),  # it is another one
        ("9.16.0", "{}", "this machine has 9.27.2"),  # no command: only the installed one
    ],
)
def test_a_snakemake_engine_version_runs_the_computes_command(
    runs_root: Path,
    launcher: LocalLauncher,
    monkeypatch: pytest.MonkeyPatch,
    pin: str,
    listed: str,
    ran: str,
) -> None:
    logger = runs_root.parent / "bridges" / "snakemake_logger_plugin_spectio"
    logger.mkdir()
    (logger / "__init__.py").write_text("")

    def engine(where: str, version: str) -> Path:
        probe = f'case "$1" in --version) echo {version}; exit 0;; esac\n'
        return stub_engine(runs_root.parent / where, probe + "exit 1")

    installed = engine("bin", "9.27.2")
    pinned = engine("venv 916", "9.16.1")  # a path with a space is quoted
    config = runs_root.parent / "config"
    config.mkdir(mode=0o700)
    (config / "computes.toml").write_text(
        '[computes.smk]\nexecutor = "local"\n[computes.smk.engine_versions]\n'
        f'snakemake = ["{pin}"]\nsnakemake_cmds = {listed.replace("PINNED", str(pinned))}\n'
    )
    (config / "computes.toml").chmod(0o600)
    monkeypatch.setenv("SPECTIO_CONFIG", str(config / "spectio.toml"))
    sink = FakeSink()
    settings = Settings(
        runs_root=runs_root,
        executor="local",
        engines=EngineOpts(snakemake_cmd=shlex.quote(str(installed))),
    )
    loop = RunnerLoop(sink, launcher, settings, tick_s=0.05, end_grace_s=0)
    ref = sink.launch(runs_root, RUN_A)
    sink.launches[ref.launch_id] = ref = replace(ref, engine="snakemake")
    command = sink.commands[-1]
    environment = {"name": "smk", "executor": "local", "software": [], "compute": "smk"}
    payload = {**command.payload, "environment": environment, "engine_version": pin}
    sink.commands[-1] = replace(command, launch=ref, payload=payload)
    started: list[str] = []

    def submit(spec: LaunchSpec) -> str:  # the command chosen is the point: no head is run
        started.append(spec.engine_cmd)
        raise ValueError("ran-pinned")

    monkeypatch.setattr(launcher, "submit", submit)
    run_until(loop, lambda: ref.launch_id not in sink.launches)
    assert started == ([shlex.quote(str(pinned))] if ran == "ran-pinned" else [])
    failure = sink.last(ref.launch_id).failure
    assert failure is not None and ran in failure.message
    assert failure.class_ == ("launch_error" if ran == "ran-pinned" else "engine_version")


def test_a_temp_removal_is_answered_once_it_ended(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`delete_temp` (T12): in the background, never twice, its answer the script's own."""
    runs_root = tmp_path / "runs"
    runs_root.mkdir(mode=0o700)
    make_run_dirs(runs_root, RUN_A)
    launch_dir = runs_root / RUN_A / "launch"
    ref = LaunchRef("lch_1", RUN_A, 2, "snakemake", launch_dir, None)
    payload = {"location": "/lab/pipeline", "profiles": [], "params": {}}
    sink = FakeSink()
    loop = make_loop(sink, runs_root, tmp_path / "engine", LocalLauncher())
    started: list[subprocess.Popen[bytes]] = []

    def start(_spec: object) -> subprocess.Popen[bytes]:
        started.append(subprocess.Popen(["/bin/sh", "-c", "read x; exit 3"], stdin=-1))
        return started[-1]

    monkeypatch.setattr(loop_mod, "start_temp_removal", start)
    monkeypatch.setattr(loop_mod, "prove", lambda *_: (1, 2))
    monkeypatch.setattr(loop, "_spec", lambda *_: None)
    for _ in range(2):  # leased again while it runs
        sink.commands = [Command("cmd_1", "delete_temp", ref, payload)]
        loop.tick()
    assert len(started) == 1 and sink.acks == []
    started[0].communicate(b"\n")
    loop.tick()
    assert sink.acks == [("cmd_1", False, "exit code 3: see .spectio/temp-removal.out")]

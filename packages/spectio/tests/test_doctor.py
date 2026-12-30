"""`spectio doctor` (P1 Task 8, architecture §7.3 and §13.8, G6 of P2 §10.7): one
`ok|warn|fail <check> <detail>` line per check, exit 1 on any `fail`."""

import json
import os
import shutil
import socket
import sqlite3
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from spectio.cli import doctor as doctor_cli
from spectio.cli.doctor import run_doctor, uv_version
from spectio.config import NF_SPECTIO_VERSION, Settings, write_config
from spectio.runner.engines import NF_SPECTIO_DIR
from spectio.runner.rundir import runs_disk


def _dev(path: Path) -> str:
    st = os.stat(path)
    return f"{os.major(st.st_dev)}:{os.minor(st.st_dev)}"


def mountinfo(path: Path, fstype: str) -> Path:
    """A mountinfo table that puts `path` on a `fstype` mount."""
    table = path.parent / f"mountinfo-{fstype}"
    table.write_text(
        "1 0 254:254 / / rw - ext4 /dev/sda1 rw\n"
        f"2 1 {_dev(path)} / {path} rw shared:1 - {fstype} srv:/x rw\n"
    )
    return table


def doctor(
    capsys: pytest.CaptureFixture[str], settings: Settings, **kwargs: Any
) -> tuple[int, list[str]]:
    code = run_doctor(settings, **kwargs)
    return code, capsys.readouterr().out.splitlines()


def configured(home: Path, fakebin: Path | None = None, **values: Any) -> Settings:
    """Settings as `spectio init` leaves them, written to spectio.toml; the database directory
    exists, private."""
    db_dir = home.parent / "db"
    db_dir.mkdir(mode=0o700, exist_ok=True)
    engines = {}
    if fakebin:
        engines = {
            "nextflow_cmd": str(fakebin / "nextflow"),
            "snakemake_cmd": str(fakebin / "snakemake"),
        }
    values = {"db_dir": db_dir, "host": socket.gethostname(), "engines": engines, **values}
    settings = Settings(**values)
    (home / ".spectio").mkdir(mode=0o700, exist_ok=True)
    write_config(settings)
    return settings


def line(lines: list[str], check: str) -> str:
    (found,) = [x for x in lines if x.split()[1] == check]
    return found


def test_doctor_reports_engines(
    home: Path, tools: Callable[..., Path], capsys: pytest.CaptureFixture[str]
) -> None:
    fakebin = tools("nextflow", "java", "tmux", "sbatch")
    settings = configured(home, engines={"nextflow_cmd": str(fakebin / "nextflow")})
    code, lines = doctor(capsys, settings)
    assert code == 1
    assert line(lines, "nextflow") == f"ok nextflow 26.10.4 {fakebin / 'nextflow'}"
    assert line(lines, "snakemake") == "fail snakemake not found on PATH"
    assert line(lines, "java") == "ok java 21"
    assert line(lines, "tmux") == f"ok tmux {fakebin / 'tmux'}"
    assert line(lines, "sbatch") == f"ok sbatch {fakebin / 'sbatch'}"
    assert [x for x in lines if x.startswith("fail")] == ["fail snakemake not found on PATH"]


def test_doctor_engine_command_fails(
    home: Path, fakebin: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    settings = configured(home, fakebin, engines={"nextflow_cmd": "nextflow-gone"})
    _, lines = doctor(capsys, settings)
    assert line(lines, "nextflow").startswith("fail nextflow `nextflow-gone -version` ")


def test_doctor_java_missing_but_nextflow_ok(
    home: Path, tools: Callable[..., Path], capsys: pytest.CaptureFixture[str]
) -> None:
    """A site's Nextflow wrapper or module loads its own Java: with a working Nextflow, a java
    missing from the PATH is fine."""
    fakebin = tools("nextflow", "tmux", "sbatch")
    settings = configured(home, engines={"nextflow_cmd": str(fakebin / "nextflow")})
    _, lines = doctor(capsys, settings)
    assert line(lines, "nextflow") == f"ok nextflow 26.10.4 {fakebin / 'nextflow'}"
    assert line(lines, "java") == "ok java not on the login shell's PATH; Nextflow works without it"


@pytest.mark.parametrize(
    "engines", [{}, {"nextflow_cmd": "nextflow-gone"}], ids=["missing", "failed"]
)
def test_doctor_java_missing_and_nextflow_not_ok(
    home: Path, capsys: pytest.CaptureFixture[str], engines: dict[str, str]
) -> None:
    """Without a working Nextflow, a java missing from the PATH is a warning: Nextflow needs
    Java."""
    settings = configured(home, engines=engines)
    _, lines = doctor(capsys, settings)
    assert line(lines, "nextflow").startswith("fail nextflow")
    assert line(lines, "java") == "warn java not found on PATH: Nextflow needs Java"


def test_doctor_reports_fs_and_sqlite(
    home: Path, fakebin: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    settings = configured(home, fakebin, executor="local")
    db_dir = settings.db_dir
    assert db_dir
    code, lines = doctor(capsys, settings, mountinfo=mountinfo(db_dir, "ext4"))
    assert code == 0, lines
    assert line(lines, "sqlite") == f"ok sqlite {sqlite3.sqlite_version}"
    assert line(lines, "db_dir") == f"ok db_dir {db_dir} (ext4, 0700)"

    code, lines = doctor(capsys, settings, mountinfo=mountinfo(db_dir, "nfs4"))
    assert code == 1
    assert line(lines, "db_dir").startswith(f"fail db_dir {db_dir} is on a nfs4 file system")

    db_dir.chmod(0o750)
    code, lines = doctor(capsys, settings, mountinfo=mountinfo(db_dir, "ext4"))
    assert code == 1
    assert line(lines, "db_dir").startswith(f"fail db_dir {db_dir} must be a directory")

    db_dir.rmdir()
    code, lines = doctor(capsys, settings)
    assert code == 0, lines
    assert line(lines, "db_dir") == f"warn db_dir {db_dir} is missing: the next start rebuilds it"

    monkeypatch.setattr(sqlite3, "sqlite_version", "3.45.0")
    code, lines = doctor(capsys, settings)
    assert code == 1
    assert line(lines, "sqlite").startswith("fail sqlite SQLite 3.45.0 lacks the WAL-reset fix")


ONE_SHOT = f"NXF_PLUGINS_DEFAULT=nf-spectio@{NF_SPECTIO_VERSION} nextflow run"


@pytest.mark.parametrize(
    ("value", "nxf_config", "copy", "expected"),
    [
        (None, None, False, "ok"),
        ("false", None, True, "warn"),
        ("nf-schema@2.7.2", None, True, "warn"),
        ("nf-spectio@0.0.1", None, True, "warn"),  # the version before an upgrade
        ("nf-spectio", None, True, "warn"),
        (None, f"plugins {{\n  id 'nf-spectio@{NF_SPECTIO_VERSION}'\n}}\n", True, "warn"),
        (f"nf-schema@2.7.2,nf-spectio@{NF_SPECTIO_VERSION}", None, False, "fail"),
        (f"nf-schema@2.7.2,nf-spectio@{NF_SPECTIO_VERSION}", None, True, "ok"),
        (None, "plugins { id 'nf-schema@2.7.2' }\n", False, "ok"),
    ],
)
def test_doctor_nxf_plugins_default(
    home: Path,
    fakebin: Path,
    capsys: pytest.CaptureFixture[str],
    monkeypatch: pytest.MonkeyPatch,
    value: str | None,
    nxf_config: str | None,
    copy: bool,
    expected: str,
) -> None:
    nxf_home = home / ".nextflow"
    (nxf_home / "plugins").mkdir(parents=True)
    if value is not None:
        monkeypatch.setenv("NXF_PLUGINS_DEFAULT", value)
    if nxf_config is not None:
        (nxf_home / "config").write_text(nxf_config)
    (nxf_home / "plugins" / "nf-spectio-0.0.1").mkdir(mode=0o700)  # left by an older Spectio
    if copy:
        (nxf_home / "plugins" / NF_SPECTIO_DIR).mkdir(mode=0o700)  # as unpacked
    _, lines = doctor(capsys, configured(home, fakebin, executor="local"))
    found = line(lines, "nxf_plugins_default")
    assert found.split()[0] == expected, found
    if value is None and expected == "ok":
        assert ONE_SHOT in found  # the one-shot line for runs from a terminal
    if expected == "fail":
        assert str(nxf_home / "plugins" / NF_SPECTIO_DIR) in found


def test_doctor_local_skips_sbatch(
    home: Path, fakebin: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    code, lines = doctor(capsys, configured(home, fakebin, executor="local"))
    assert code == 0, lines
    assert not [x for x in lines if x.startswith("fail")]
    assert line(lines, "sbatch") == "ok sbatch not needed in local mode"

    code, lines = doctor(capsys, configured(home, fakebin, executor="slurm"))
    assert code == 1
    assert line(lines, "sbatch") == "fail sbatch not found on PATH"


def test_doctor_host_pin_and_config(
    home: Path, fakebin: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    settings = configured(home, fakebin, executor="local")
    _, lines = doctor(capsys, settings)
    assert line(lines, "host") == f"ok host {socket.gethostname()}"
    assert line(lines, "config").startswith("ok config ")
    _, lines = doctor(capsys, settings.model_copy(update={"host": "login-9"}))
    assert line(lines, "host") == (
        f"warn host this is {socket.gethostname()}; spectio init recorded login-9"
    )
    (home / ".spectio" / "spectio.toml").unlink()
    code, lines = doctor(capsys, settings)
    assert code == 1
    assert line(lines, "config").startswith("fail config ")


def test_doctor_default_db_dir(
    home: Path, fakebin: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    # db_dir unset (SEC-P3T08-01): doctor resolves the default without creating it
    settings = configured(home, fakebin, executor="local", db_dir=None)
    default = Path(os.environ["TMPDIR"]) / f"spectio-{os.getuid()}"
    code, lines = doctor(capsys, settings)
    assert code == 0, lines
    assert line(lines, "db_dir") == f"warn db_dir {default} is missing: the next start rebuilds it"
    assert not default.exists()
    default.mkdir(mode=0o755)  # squatted: the next start falls back to mkdtemp
    code, lines = doctor(capsys, settings)
    assert code == 0, lines
    assert line(lines, "db_dir").startswith(f"warn db_dir {default} is not a private directory")
    assert f"owner uid {os.getuid()}" in line(lines, "db_dir")
    default.chmod(0o700)
    code, lines = doctor(capsys, settings, mountinfo=mountinfo(default, "ext4"))
    assert line(lines, "db_dir") == f"ok db_dir {default} (ext4, 0700)"


def test_doctor_relative_plugins_dir(
    home: Path, fakebin: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    """SEC-P3T09-05: a relative NXF_HOME is a `fail`, not a crash."""
    monkeypatch.setenv("NXF_HOME", "nxf")
    code, lines = doctor(capsys, configured(home, fakebin, executor="local"))
    assert code == 1
    assert line(lines, "nxf_plugins_default").startswith("fail")


def test_doctor_refuses_an_untrusted_copy(
    home: Path, fakebin: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    """CR-P3T09-R5-02: doctor checks the copy as the launcher does: a group-writable copy is a
    `fail` with the launcher's message."""
    copy = home / ".nextflow" / "plugins" / NF_SPECTIO_DIR
    copy.mkdir(parents=True)
    copy.chmod(0o775)
    monkeypatch.setenv("NXF_PLUGINS_DEFAULT", f"nf-spectio@{NF_SPECTIO_VERSION}")
    code, lines = doctor(capsys, configured(home, fakebin, executor="local"))
    found = line(lines, "nxf_plugins_default")
    assert code == 1 and found.startswith("fail") and "only you can write" in found, found


@pytest.mark.parametrize(
    ("out", "version"),
    [
        ("uv 0.13.7\n", (0, 13, 7)),
        ("uv 0.13.7 (abc 2026-10-01)\n", (0, 13, 7)),
        ("uv 0.9.29 (Homebrew 2025-11-01)", (0, 9, 29)),
        ("uv 1.0.0-rc.1\n", (1, 0, 0)),
        ("warning: a profile line\nuv 0.13.10\n", (0, 13, 10)),
        ("uv-tool 0.13.7", None),
        ("uv version unknown", None),
        ("", None),
    ],
)
def test_uv_version(out: str, version: tuple[int, int, int] | None) -> None:
    assert uv_version(out) == version


def fake_uv(home: Path, login: Callable[..., None], script: str) -> Path:
    bindir = home.parent / "uvbin"
    bindir.mkdir(exist_ok=True)
    uv = bindir / "uv"
    uv.write_text(f"#!/bin/sh\n{script}\n")
    uv.chmod(0o755)
    login(bindir)
    return uv


@pytest.mark.parametrize(
    ("script", "expected"),
    [
        ("echo 'uv 0.13.7 (abc 2026-10-01)'", "ok uv 0.13.7 {uv}"),
        ("echo 'uv 0.14.0'", "ok uv 0.14.0 {uv}"),
        (
            "echo 'uv 0.9.29'",
            "warn uv 0.9.29 {uv} is older than 0.13.7: its Pythons may carry an SQLite that "
            "Spectio refuses; upgrade it (uv self update, or its installer)",
        ),
        ("echo garbage", "warn uv `{uv} --version` printed no version: garbage"),
        ("echo boom >&2; exit 3", "warn uv `{uv} --version` exited 3: boom"),
    ],
)
def test_doctor_reports_uv(
    home: Path,
    login: Callable[..., None],
    capsys: pytest.CaptureFixture[str],
    script: str,
    expected: str,
) -> None:
    settings = configured(home, executor="local")
    uv = fake_uv(home, login, script)
    _, lines = doctor(capsys, settings)
    assert line(lines, "uv") == expected.format(uv=uv)
    assert not [x for x in lines if x.startswith("fail uv")]


def test_doctor_without_uv(home: Path, capsys: pytest.CaptureFixture[str]) -> None:
    _, lines = doctor(capsys, configured(home, executor="local"))
    assert line(lines, "uv") == (
        "ok uv not found on the login shell's PATH: only installing Spectio needs it"
    )


GIB = 2**30
TIB = 2**40
KIB = 1024
FIX = (
    "point SPECTIO_RUNS_ROOT (runs_root in spectio.toml, spectio init --runs-root) at a larger "
    "scratch or group file system"
)


def fake_disk(
    monkeypatch: pytest.MonkeyPatch, used: int, free: int, seen: list[str] | None = None
) -> None:
    """`shutil.disk_usage` answers `used` and `free` bytes, and records the path it was asked."""

    def disk_usage(path: str | os.PathLike[str]) -> Any:
        if seen is not None:
            seen.append(os.fspath(path))
        return shutil._ntuple_diskusage(used + free, used, free)

    monkeypatch.setattr(shutil, "disk_usage", disk_usage)


@pytest.mark.parametrize(
    ("used", "free", "status", "text"),
    [
        (89 * GIB, 11 * GIB, "ok", "11.0 GiB free, 89% used"),  # just under both thresholds
        (90 * GIB, 10 * GIB, "warn", "10.0 GiB free, 90% used"),  # 90% used, under 1 TiB free
        (10 * GIB, 9 * GIB, "warn", "9.0 GiB free, 53% used"),  # under 10 GiB free
        (40 * GIB, 10 * GIB, "ok", "10.0 GiB free, 80% used"),  # exactly MIN_FREE is enough
        (100 * GIB, 900 * GIB, "ok", "900.0 GiB free, 10% used"),
        # the EMBL /home of the login-node audit (2026-11-08 §6), `df` in KiB: 97% as df shows
        (24486338560 * KIB, 1015029760 * KIB, "warn", "968.0 GiB free, 97% used"),
        # the EMBL /scratch of 2026-11-24: 93% used but 86 TiB free is fine, not nearly full
        (1142 * TIB, 86 * TIB, "ok", "88064.0 GiB free, 93% used"),
        # 90% used with less than 1 TiB free is nearly full; at exactly 1 TiB it is not
        (9500 * GIB, 500 * GIB, "warn", "500.0 GiB free, 95% used"),
        (15 * TIB, 1 * TIB, "ok", "1024.0 GiB free, 94% used"),
        # under 10 GiB free is nearly full whatever the percentage
        (5 * GIB, 5 * GIB, "warn", "5.0 GiB free, 50% used"),
    ],
)
def test_runs_disk_thresholds(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, used: int, free: int, status: str, text: str
) -> None:
    fake_disk(monkeypatch, used, free)
    found, detail = runs_disk(tmp_path)
    assert found == status
    if status == "ok":
        assert detail == f"{text} at {tmp_path}"
    else:
        assert detail == f"{tmp_path} is on a nearly full file system ({text}): {FIX}"


def test_runs_disk_measures_the_nearest_existing_parent(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: list[str] = []
    fake_disk(monkeypatch, 95 * GIB, 5 * GIB, seen)
    missing = tmp_path / "not" / "yet"
    status, detail = runs_disk(missing)
    assert seen == [str(tmp_path)] and not missing.exists()
    assert (status, detail) == (
        "warn",
        f"{missing} (not created yet, measured at {tmp_path}) is on a nearly full file system "
        f"(5.0 GiB free, 95% used): {FIX}",
    )


def test_runs_disk_unmeasurable(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def refused(path: str | os.PathLike[str]) -> Any:
        raise PermissionError(13, "Permission denied")

    monkeypatch.setattr(shutil, "disk_usage", refused)
    assert runs_disk(tmp_path) == (
        "warn",
        f"cannot measure the free space of {tmp_path}: [Errno 13] Permission denied",
    )


def test_runs_disk_unsearchable_parent(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # pathlib's is_dir() re-raises EACCES on Python 3.11 to 3.13 (SEC-P3FU74-01)
    def refused(self: Path) -> bool:
        raise PermissionError(13, "Permission denied")

    monkeypatch.setattr(Path, "is_dir", refused)
    missing = tmp_path / "locked" / "spectio-runs"
    assert runs_disk(missing) == (
        "warn",
        f"cannot measure the free space of {missing}: [Errno 13] Permission denied",
    )


def test_doctor_reports_runs_disk(
    home: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    """FU-P3-74: a `warn`, never a `fail`, when the runs directory is on a nearly full disk."""
    settings = configured(home, executor="local")
    runs = home / "spectio-runs"
    fake_disk(monkeypatch, 500 * GIB, 500 * GIB)
    _, lines = doctor(capsys, settings)
    assert line(lines, "runs_disk") == f"ok runs_disk 500.0 GiB free, 50% used at {home}"
    fake_disk(monkeypatch, 970 * GIB, 30 * GIB)
    _, lines = doctor(capsys, settings)
    assert line(lines, "runs_disk") == (
        f"warn runs_disk {runs} (not created yet, measured at {home}) is on a nearly full file "
        f"system (30.0 GiB free, 97% used): {FIX}"
    )


CHECKED = 1_794_128_400.0  # 2026-11-08T09:00:00Z
SINCE = CHECKED - 600  # the job was last seen ten minutes before the check


def write_stall(runs: Path, body: dict[str, Any]) -> None:
    """The stall file as the server's watch writes it (FU-P3-126, schedulers §3.9)."""
    file = runs / ".stalled.json"
    file.write_text(json.dumps(body))
    file.chmod(0o600)


def test_doctor_stalled_runs_none(home: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """FU-P3-126: no runs root yet, or no stall file, is no stalled run."""
    settings = configured(home, executor="local")
    assert line(doctor(capsys, settings)[1], "stalled_runs") == "ok stalled_runs none"
    (home / "spectio-runs").mkdir(mode=0o700)
    assert line(doctor(capsys, settings)[1], "stalled_runs") == "ok stalled_runs none"


def test_doctor_stalled_runs_warn(home: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """FU-P3-126: each stalled run, at most five, then how many more, and when checked."""
    settings = configured(home, executor="local")
    runs = home / "spectio-runs"
    runs.mkdir(mode=0o700)
    write_stall(
        runs, {"v": 1, "checked": CHECKED, "runs": {"run_x": {"tasks": 12, "since": SINCE}}}
    )
    assert line(doctor(capsys, settings)[1], "stalled_runs") == (
        "warn stalled_runs run_x: 12 tasks running, their SLURM jobs gone from squeue and "
        "sacct since 2026-11-08 08:50 UTC (checked 2026-11-08 09:00 UTC)"
    )
    write_stall(
        runs,
        {
            "v": 1,
            "checked": CHECKED,
            "runs": {f"run_{n}": {"tasks": 1, "since": SINCE} for n in range(7)},
        },
    )
    assert line(doctor(capsys, settings)[1], "stalled_runs") == (
        "warn stalled_runs "
        + "; ".join(
            f"run_{n}: 1 tasks running, their SLURM jobs gone from squeue and sacct "
            f"since 2026-11-08 08:50 UTC"
            for n in range(5)
        )
        + "; +2 more (checked 2026-11-08 09:00 UTC)"
    )


def test_doctor_stalled_runs_refused(home: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """FU-P3-126: a stall file that cannot be read or parsed is a warning, never a failure."""
    settings = configured(home, executor="local")
    runs = home / "spectio-runs"
    runs.mkdir(mode=0o700)
    write_stall(runs, {"v": 1, "checked": CHECKED, "runs": {"run_x": {"tasks": 1, "since": SINCE}}})
    (runs / ".stalled.json").chmod(0o622)  # others can write it: refused (req. 10)
    found = line(doctor(capsys, settings)[1], "stalled_runs")
    assert found.startswith("warn stalled_runs .stalled.json not read:")
    write_stall(runs, {"v": 2, "checked": CHECKED, "runs": {}})  # not a stall file of version 1
    assert line(doctor(capsys, settings)[1], "stalled_runs").startswith(
        "warn stalled_runs .stalled.json not read:"
    )
    for body in (  # out of range: a warning, not a traceback (SEC-P3FU126-STALL-01)
        {"v": 1, "checked": CHECKED, "runs": {"run_x": {"tasks": 1, "since": 1e20}}},
        {"v": 1, "checked": float("inf"), "runs": {}},
        {"v": 1, "checked": CHECKED, "runs": {"run_x": {"tasks": float("inf"), "since": SINCE}}},
    ):
        write_stall(runs, body)
        assert line(doctor(capsys, settings)[1], "stalled_runs").startswith(
            "warn stalled_runs .stalled.json not read:"
        )


@pytest.mark.parametrize(
    ("found", "expected"),
    [
        (True, "ok slurm_accounting on: Snakemake polls its SLURM jobs with sacct"),
        (False, "ok slurm_accounting off: Snakemake polls its SLURM jobs with squeue"),
        (
            None,
            "warn slurm_accounting unknown (the reason is logged as a warning): "
            "Snakemake keeps its SLURM plugin's default",
        ),
    ],
)
def test_doctor_slurm_accounting(
    home: Path,
    fakebin: Path,
    capsys: pytest.CaptureFixture[str],
    monkeypatch: pytest.MonkeyPatch,
    found: bool | None,
    expected: str,
) -> None:
    """FU-P3-106b (inbox #156 item 1): on a SLURM server one line says what Snakemake's SLURM
    plugin will poll its jobs with, once the site's accounting is known — or not."""
    monkeypatch.setattr(doctor_cli, "site_accounting", lambda *args: found)
    _, lines = doctor(capsys, configured(home, fakebin, executor="slurm"))
    assert line(lines, "slurm_accounting") == expected


def test_doctor_local_has_no_slurm_accounting_line(
    home: Path, fakebin: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A local server has no SLURM: no accounting line, and no `scontrol` is ever asked."""
    monkeypatch.setattr(
        doctor_cli, "site_accounting", lambda *args: pytest.fail("scontrol asked on a local server")
    )
    _, lines = doctor(capsys, configured(home, fakebin, executor="local"))
    assert not [x for x in lines if x.split()[1] == "slurm_accounting"]


def snakemake_with_plugin(home: Path, plugin: str | None) -> Path:
    """A snakemake that, like a module's bin/snakemake or a wrapper that loads one, runs a real
    Python: the one running these tests, in which no real plugin is installed. It finds the
    fake dist-info of `plugin` (None: no dist-info, so: not installed). Returns the script, as
    an absolute engines.snakemake_cmd."""
    root = home.parent / "snakemake-module"
    (root / "bin").mkdir(parents=True, exist_ok=True)
    libs = root / "lib"
    libs.mkdir(exist_ok=True)
    if plugin is not None:
        dist = libs / f"snakemake_executor_plugin_slurm-{plugin}.dist-info"
        dist.mkdir(exist_ok=True)
        (dist / "METADATA").write_text(
            f"Metadata-Version: 2.1\nName: snakemake-executor-plugin-slurm\nVersion: {plugin}\n"
        )
    smk = root / "bin" / "snakemake"
    smk.write_text(
        "#!/bin/sh\n"
        "echo 9.27.1\n"
        f'PYTHONPATH="{libs}${{PYTHONPATH:+:$PYTHONPATH}}" {sys.executable} -c pass\n'
    )
    smk.chmod(0o755)
    return smk


def test_doctor_slurm_plugin_new(home: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """On a SLURM server, one line with the version of Snakemake's SLURM plugin, written by the
    probe that the configured snakemake's own Python loads."""
    smk = snakemake_with_plugin(home, "2.8.0")
    settings = configured(home, executor="slurm", engines={"snakemake_cmd": str(smk)})
    _, lines = doctor(capsys, settings)
    assert line(lines, "snakemake") == f"ok snakemake 9.27.1 {smk}"
    assert line(lines, "snakemake_slurm_plugin") == "ok snakemake_slurm_plugin 2.8.0"


def test_doctor_slurm_plugin_older(home: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """The EMBL module snakemake/9.23.1 ships the plugin 2.6.1: one warn line that names what
    to install."""
    smk = snakemake_with_plugin(home, "2.6.1")
    settings = configured(home, executor="slurm", engines={"snakemake_cmd": str(smk)})
    _, lines = doctor(capsys, settings)
    assert line(lines, "snakemake_slurm_plugin") == (
        "warn snakemake_slurm_plugin 2.6.1: older than 2.8.0, which Spectio needs to see the "
        "jobs of a Snakemake SLURM run; install snakemake-executor-plugin-slurm>=2.8.0"
    )


def test_doctor_slurm_plugin_not_installed(home: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """A snakemake whose Python has no plugin: one warn line, never a fail, that names the need."""
    smk = snakemake_with_plugin(home, None)
    settings = configured(home, executor="slurm", engines={"snakemake_cmd": str(smk)})
    _, lines = doctor(capsys, settings)
    assert line(lines, "snakemake_slurm_plugin") == (
        "warn snakemake_slurm_plugin version unknown (not installed): Snakemake SLURM runs "
        "need snakemake-executor-plugin-slurm 2.8.0 or later"
    )


def test_doctor_slurm_plugin_wrapper_without_python(
    home: Path, tools: Callable[..., Path], capsys: pytest.CaptureFixture[str]
) -> None:
    """A wrapper that never runs Python loads no probe: the version is unknown, a warning,
    never a failure."""
    tools("snakemake")
    settings = configured(home, executor="slurm", engines={"snakemake_cmd": "snakemake"})
    _, lines = doctor(capsys, settings)
    assert line(lines, "snakemake") == "ok snakemake 9.27.1 snakemake"
    assert line(lines, "snakemake_slurm_plugin") == (
        "warn snakemake_slurm_plugin version unknown (Snakemake's Python did not load the "
        "probe): Snakemake SLURM runs need snakemake-executor-plugin-slurm 2.8.0 or later"
    )


def test_doctor_slurm_plugin_only_on_a_slurm_server(
    home: Path, fakebin: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """A local server has no plugin line, and a SLURM server whose Snakemake check failed has
    none either: the line needs a working Snakemake to ask."""
    code, lines = doctor(capsys, configured(home, fakebin, executor="local"))
    assert code == 0, lines
    assert not [x for x in lines if x.split()[1] == "snakemake_slurm_plugin"]
    settings = configured(home, executor="slurm", engines={"snakemake_cmd": "snakemake-gone"})
    _, lines = doctor(capsys, settings)
    assert line(lines, "snakemake").startswith("fail snakemake")
    assert not [x for x in lines if x.split()[1] == "snakemake_slurm_plugin"]


def test_req18_file_doctor_prints_path_state_default(
    home: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """FU-P3-86b: the environments file's path, state and default (SEC-PRE-FU86-R1-10); a file
    that cannot be used is a warning, never a failure: launches with a built-in still work."""
    settings = configured(home, executor="local")
    path = home / ".spectio" / "environments.toml"
    assert line(doctor(capsys, settings)[1], "environments") == (
        f"ok environments {path}: missing, default local"
    )
    path.write_text('default = "small"\n[environments.small]\nexecutor = "local"\n')
    path.chmod(0o600)
    assert line(doctor(capsys, settings)[1], "environments") == (
        f"ok environments {path}: ok, default small"
    )
    path.chmod(0o666)
    found = line(doctor(capsys, settings)[1], "environments")
    assert found.startswith(f"warn environments {path}: refused (") and "default local" in found


def test_req18_catalog_file_doctor_prints_path_state(
    home: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """FU-P3-87a (api §5.6): the catalog file's path and state; a bad value written by hand is
    `invalid`, a warning, never a crash, and its detail never quotes the value."""
    settings = configured(home, executor="local")
    path = home / ".spectio" / "catalog.toml"
    assert line(doctor(capsys, settings)[1], "catalog") == f"ok catalog {path}: missing"
    path.write_text('[pipelines.x]\nengine = "nextflow"\nlocation = "/srv/x"\n')
    path.chmod(0o600)
    assert line(doctor(capsys, settings)[1], "catalog") == f"ok catalog {path}: ok"
    path.write_text('[pipelines.x]\nengine = "nextflow"\nlocation = "http://h/SECRET"\n')
    found = line(doctor(capsys, settings)[1], "catalog")
    assert found.startswith(f"warn catalog {path}: invalid (") and "SECRET" not in found


def test_doctor_software_found_and_missing(
    home: Path, capsys: pytest.CaptureFixture[str], tools: Callable[..., Path]
) -> None:
    """inbox #161: the tools an environment deploys with are asked through the login shell, as
    the engine finds them; found, the line reports the version, missing, it is a warning that
    names the environment."""
    tools("conda")
    settings = configured(home, executor="local")
    lines = doctor(capsys, settings)[1]
    assert line(lines, "conda") == "ok conda 25.1.1: the software of local"
    assert line(lines, "apptainer").startswith(
        "warn apptainer not found on the login shell's PATH: local deploys with apptainer"
    )

    tools("conda", "apptainer")
    path = home / ".spectio" / "environments.toml"
    path.write_text(
        '[environments.hpc]\nexecutor = "local"\nsoftware = ["apptainer"]\n'
        '[environments.min]\nexecutor = "local"\nsoftware = []\n'
    )
    path.chmod(0o600)
    lines = doctor(capsys, settings)[1]
    assert line(lines, "conda") == "ok conda 25.1.1: the software of local"
    assert line(lines, "apptainer") == "ok apptainer 1.3.6: the software of local, hpc"


def test_doctor_software_cache_in_home_warns(
    home: Path, tmp_path: Path, capsys: pytest.CaptureFixture[str], tools: Callable[..., Path]
) -> None:
    """inbox #161: conda environments and Apptainer images fill a home quota quickly; a
    software cache inside the home directory is a warning that names the setting."""
    tools("conda", "apptainer")
    settings = configured(home, executor="local").model_copy(
        update={"runs_root": home / "spectio-runs", "software_cache": None}
    )
    found = line(doctor(capsys, settings)[1], "software_cache")
    assert found.startswith(f"warn software_cache {home / 'spectio-runs' / '.software-cache'}")
    assert "SPECTIO_SOFTWARE_CACHE" in found
    elsewhere = tmp_path / "scratch" / "cache"
    settings = settings.model_copy(update={"software_cache": elsewhere})
    assert line(doctor(capsys, settings)[1], "software_cache") == f"ok software_cache {elsewhere}"


def test_doctor_software_failing_command_warns(
    home: Path, capsys: pytest.CaptureFixture[str], tools: Callable[..., Path]
) -> None:
    """A `conda --version` that fails (a broken module, say) is a warning, not a fail, and its
    first line of output is in the detail."""
    fakes = tools("conda")
    conda = fakes / "conda"
    conda.write_text("#!/bin/sh\necho 'Traceback (module gone)' >&2\nexit 1\n")
    conda.chmod(0o755)
    settings = configured(home, executor="local")
    _, lines = doctor(capsys, settings)
    assert line(lines, "conda").startswith(
        "warn conda `conda --version` exited 1: Traceback (module gone): local deploys with conda"
    )


def _node_local(settings: Settings, **kwargs: Any) -> Settings:
    """`settings` with data_dir and runs_root on a shared-looking path that need not exist."""
    return settings.model_copy(
        update={
            "data_dir": Path("/shared/spectio/data"),
            "runs_root": Path("/shared/spectio/runs"),
            **kwargs,
        }
    )


@pytest.mark.parametrize(
    ("where", "under"),
    [
        ("/tmp/spectio-data", "/tmp"),  # noqa: S108 - names the check refuses
        ("/var/tmp/spectio-data", "/var/tmp"),  # noqa: S108 - names the check refuses
        ("/dev/shm/x", "/dev/shm"),  # noqa: S108 - names the check refuses
    ],
)
def test_doctor_warns_data_dir_in_a_node_local_directory(
    home: Path, capsys: pytest.CaptureFixture[str], where: str, under: str
) -> None:
    """#352: with SLURM as the site runner, a data_dir under /tmp, /var/tmp or /dev/shm is a
    warning that names it: the compute nodes will not see the pipeline cache."""
    settings = _node_local(configured(home, executor="slurm"), data_dir=Path(where))
    db_dir = settings.db_dir
    assert db_dir
    _, lines = doctor(capsys, settings, mountinfo=mountinfo(db_dir, "ext4"))
    assert line(lines, "data_dir") == (
        f"warn data_dir {where} is on a node-local file system (under {os.path.realpath(under)}):"
        " SLURM jobs on compute nodes will not see it; set data_dir on a shared file system"
    )
    assert not [x for x in lines if x.split()[1] == "runs_root"]


def test_doctor_warns_runs_root_on_tmpfs(home: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """The mount table decides too: a runs root on tmpfs (read from the table given)."""
    settings = _node_local(configured(home, executor="slurm"))
    db_dir = settings.db_dir
    assert db_dir
    table = home.parent / "mountinfo-tmpfs"
    table.write_text(
        "1 0 254:254 / / rw - ext4 /dev/sda1 rw\n"
        "2 1 999:999 / /shared/spectio rw shared:1 - tmpfs tmpfs rw\n"
    )
    _, lines = doctor(capsys, settings, mountinfo=table)
    assert line(lines, "runs_root") == (
        "warn runs_root /shared/spectio/runs is on a node-local file system (tmpfs):"
        " SLURM jobs on compute nodes will not see it; set runs_root on a shared file system"
    )
    assert line(lines, "data_dir").startswith("warn data_dir /shared/spectio/data ")


def test_doctor_shared_or_local_runner_has_no_node_local_warning(
    home: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    settings = _node_local(configured(home, executor="slurm"))
    db_dir = settings.db_dir
    assert db_dir
    _, lines = doctor(capsys, settings, mountinfo=mountinfo(db_dir, "ext4"))
    assert not [x for x in lines if x.split()[1] in ("data_dir", "runs_root")], lines
    local = _node_local(settings, executor="local", data_dir=Path("/tmp/spectio-data"))  # noqa: S108 - names the check refuses
    _, lines = doctor(capsys, local, mountinfo=mountinfo(db_dir, "ext4"))
    assert not [x for x in lines if "node-local" in x]


ROOT_EXT4 = b"1 0 8:1 / / rw - ext4 /dev/sda1 rw\n"


@pytest.mark.parametrize(
    ("table", "path", "expected"),
    [
        (ROOT_EXT4, "/tmp/x", "ext4"),  # noqa: S108 - /tmp that is not a tmpfs mount
        (
            ROOT_EXT4 + b"2 1 9:1 / /shared rw - nfs4 a rw\n3 1 9:2 / /shared rw - tmpfs b rw\n",
            "/shared/x",
            "tmpfs",
        ),
        (
            ROOT_EXT4 + b"2 1 9:1 / /shared/my\\040data rw - nfs4 a rw\n",
            "/shared/my data/x",
            "nfs4",
        ),
        (ROOT_EXT4 + b"2 1 9:1 / /shared rw -\n3 1 9:2\n", "/shared/x", "ext4"),  # truncated
        (ROOT_EXT4 + b"2 1 9:1 / /shared rw - nfs4 srv:/\xff rw\n", "/shared/x", "nfs4"),
    ],
    ids=["tmp-not-tmpfs", "overmount", "escaped-space", "truncated-line", "non-utf8"],
)
def test_fs_type_reads_a_mount_table_softly(
    tmp_path: Path, table: bytes, path: str, expected: str
) -> None:
    mounts = tmp_path / "mountinfo"
    mounts.write_bytes(table)
    assert doctor_cli._fs_type(Path(path), mounts) == expected
    assert doctor_cli._fs_type(Path(path), tmp_path / "missing") is None


def test_node_local_follows_a_symlink_to_shared_storage(
    home: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A data_dir that is a link out of a node-local directory to shared storage is fine; the
    same link's target inside it is not."""
    local = tmp_path / "local"
    local.mkdir()
    (tmp_path / "shared").mkdir()
    (local / "link").symlink_to(tmp_path / "shared")
    monkeypatch.setattr(doctor_cli, "_NODE_LOCAL_DIRS", (str(local.resolve()),))
    table = tmp_path / "mountinfo"
    table.write_bytes(ROOT_EXT4)
    settings = _node_local(configured(home, executor="slurm"), data_dir=local / "link")
    assert doctor_cli._node_local(settings, table) == []
    settings = settings.model_copy(update={"data_dir": local / "real"})
    (found,) = doctor_cli._node_local(settings, table)
    assert found[1] == "data_dir" and "node-local" in found[2]

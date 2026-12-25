"""Extra engine packages (inbox #265): installed beside the Snakemake engine, once per engine and
package set, and seen by the engine's Python only. No network: the wheels are built here."""

import shlex
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from spectio.runner.enginepkgs import check_packages
from spectio.runner.headscript import render_head_script, write_launch_files

from .test_headscript import (  # type: ignore[import-not-found]
    BASH,
    bridges,  # noqa: F401 - a fixture
    make_spec,
    stub_engine,
)

# A Snakemake-like engine run by this test's Python: a `python.smk` probe is executed; any other
# call records whether the extra package imports.
STUB = f"""#!{sys.executable}
import runpy, sys
args = sys.argv[1:]
if "--version" in args:
    print("9.27.1")
    sys.exit(0)
snakefile = args[args.index("--snakefile") + 1]
if snakefile.endswith("python.smk"):
    runpy.run_path(snakefile)
    sys.exit(0)
try:
    import spectio_extra
    found = spectio_extra.__file__
except ImportError:
    found = "missing"
with open("seen.out", "a") as out:
    out.write(("list " if "--list-rules" in args else "head ") + found + "\\n")
print("a_rule")
"""


def wheel(where: Path, name: str, version: str) -> None:
    where.mkdir(exist_ok=True)
    info = f"{name}-{version}.dist-info"
    with zipfile.ZipFile(where / f"{name}-{version}-py3-none-any.whl", "w") as z:
        z.writestr(f"{name}.py", "")
        meta = f"Metadata-Version: 2.1\nName: {name}\nVersion: {version}\n"
        z.writestr(f"{info}/METADATA", meta)
        z.writestr(
            f"{info}/WHEEL", "Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n"
        )
        z.writestr(f"{info}/RECORD", "")


def launch(tmp_path: Path, home: Path, name: str, *packages: str) -> tuple[Path, str]:
    """One launch's head, run; its launch directory and what it printed."""
    wheel(tmp_path / "wheels", "spectio_extra", "1.0")
    offline = {
        "PIP_NO_INDEX": "1",
        "PIP_FIND_LINKS": str(tmp_path / "wheels"),
        "UV_NO_INDEX": "1",
        "UV_FIND_LINKS": str(tmp_path / "wheels"),
    }
    engine = stub_engine(home / "bin", STUB)
    spec = make_spec(
        home / name,
        "snakemake",
        engine_cmd=shlex.quote(str(engine)),
        engine_packages=packages,
        software_cache=tmp_path / "cache",
        env=offline,
    )
    head = write_launch_files(spec)
    done = subprocess.run(
        [BASH, str(head)], capture_output=True, text=True, timeout=120, check=False
    )
    log = spec.launch_dir / ".spectio" / "head.out"
    said = done.stdout + done.stderr + (log.read_text() if log.exists() else "")
    return spec.launch_dir, said


def test_listing_and_head_see_the_package_and_a_second_run_reuses_it(
    home: Path,
    tmp_path: Path,
    bridges: Path,  # noqa: F811
) -> None:
    first, said = launch(tmp_path, home, "one", "spectio_extra==1.0")
    seen = (first / "seen.out").read_text().splitlines()
    cache = tmp_path / "cache" / "engine-packages"
    assert [line.split()[0] for line in seen] == ["list", "head"], said
    assert all(str(cache) in line for line in seen), said
    (installed,) = cache.iterdir()
    before = installed.stat().st_ino
    second, said = launch(tmp_path, home, "two", "spectio_extra==1.0")
    assert str(installed) in (second / "seen.out").read_text(), said
    assert [p.stat().st_ino for p in cache.iterdir()] == [before]


def test_another_python_does_not_see_the_package(
    home: Path,
    tmp_path: Path,
    bridges: Path,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A rule's own environment inherits `PYTHONPATH`, hence `sitecustomize`: it adds nothing."""
    run, _ = launch(tmp_path, home, "one", "spectio_extra==1.0")
    code = compile((run / ".spectio" / "pylib" / "sitecustomize.py").read_text(), "s", "exec")
    before = list(sys.path)
    monkeypatch.setattr(sys, "prefix", "/another/prefix")
    exec(code, {})  # noqa: S102 - the file this test's launch wrote
    assert sys.path == before


def test_a_failed_install_names_the_package_and_stops(
    home: Path,
    tmp_path: Path,
    bridges: Path,  # noqa: F811
) -> None:
    run, said = launch(tmp_path, home, "one", "spectio_extra==1.0", "no-such-pkg==2.0")
    assert "could not install no-such-pkg==2.0" in said
    assert not (run / "seen.out").exists()
    assert not list((tmp_path / "cache" / "engine-packages").iterdir())


@pytest.mark.parametrize(
    "bad",
    [
        "natsort",
        "natsort>=8",
        "natsort==8.*",
        "-r requirements.txt",
        "--index-url=https://example.org",
        "git+https://example.org/x.git",
        "https://example.org/x.whl",
        "./x==1.0",
        "x @ https://example.org/x.whl",
        "x==1.0+a.zip",
        "x==1.0.zip",
        "x==1.0 ; python_version>'3'",
        "x==1.0\n-e .",
    ],
)
def test_only_pinned_names(bad: str) -> None:
    with pytest.raises(ValueError, match="name==version"):
        check_packages([bad])


def test_pinned_names_are_sorted_and_single() -> None:
    assert check_packages(["xdg==6.0.0", "natsort[fast]==8.4.0", "xdg==6.0.0"]) == [
        "natsort[fast]==8.4.0",
        "xdg==6.0.0",
    ]
    with pytest.raises(ValueError, match="twice"):
        check_packages(["xdg==6.0.0", "XDG==5.0"])


def test_nextflow_and_no_packages_leave_the_head_alone(
    home: Path,
    bridges: Path,  # noqa: F811
) -> None:
    spec = make_spec(home / "runs", "snakemake")
    assert "enginepkgs" not in render_head_script(spec)

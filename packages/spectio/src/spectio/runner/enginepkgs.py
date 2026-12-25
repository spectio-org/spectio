"""Extra packages for a Snakemake engine (launch field `engine_packages`, inbox #265).

The head runs `python -m spectio.runner.enginepkgs PROBE CACHE PYLIB UV PACKAGE...` before the
engine: PROBE holds the path of the engine's Python. The packages are installed beside that
engine, not into it, in `CACHE/engine-packages/<key>`, one folder per engine Python and package
set that later runs reuse. `PYLIB/sitecustomize.py`, on the engine's `PYTHONPATH`, appends the
folder to `sys.path` for that Python's prefix only, so the engine's own packages win and a rule's
own environment sees nothing. Package names are untrusted input: `name==version` only.
"""

import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Sequence
from pathlib import Path

from spectio.runner.prepull import last_said

MAX_PACKAGES = 20
INSTALL_S = 1800
# No local version label and no other suffix: pip reads a word ending in an archive's extension
# as a file, and everything else (URL, path, option, marker) is refused by the full match.
PIN = re.compile(
    r"([A-Za-z0-9](?:[A-Za-z0-9._-]{0,62}[A-Za-z0-9])?)"
    r"(?:\[[A-Za-z0-9_-]+(?:,[A-Za-z0-9_-]+)*\])?"
    r"==(?:[0-9]+!)?[0-9]+(?:\.[0-9]+)*(?:(?:a|b|rc)[0-9]+)?(?:\.post[0-9]+)?(?:\.dev[0-9]+)?"
)
_SITE = "import site, sys\n\nif sys.prefix == {prefix!r}:\n    site.addsitedir({folder!r})\n"


def check_packages(found: Sequence[str]) -> list[str]:
    """The packages sorted, each once; ValueError with a plain message for anything else."""
    if len(found) > MAX_PACKAGES:
        raise ValueError(f"at most {MAX_PACKAGES} packages")
    names: dict[str, str] = {}
    for item in found:
        match = PIN.fullmatch(item) if len(item) <= 200 else None
        if match is None:
            raise ValueError(
                f"{item[:60]!r} is not name==version: URLs, paths, git and pip options are"
                " not accepted"
            )
        name = re.sub(r"[-_.]+", "-", match.group(1)).lower()  # PEP 503
        if names.setdefault(name, item) != item:
            raise ValueError(f"{name} is named twice")
    return sorted(names.values())


def _installer(python: str, uv: str) -> list[str]:
    """`pip install` of the engine's Python, else uv's for it (uv and pixi environments often
    have no pip)."""
    probe = [python, "-m", "pip", "--version"]
    has_pip = subprocess.run(probe, capture_output=True, check=False)  # noqa: S603 - argv
    if has_pip.returncode == 0:
        return [python, "-m", "pip", "install", "--disable-pip-version-check"]
    if shutil.which(uv):  # the server's, else one on the head's PATH
        return [uv, "pip", "install", "--python", python]
    raise RuntimeError("the engine's Python has no pip, and there is no uv")


def _install(command: list[str], folder: Path, packages: list[str], log: Path) -> bool:
    with log.open("w") as out:
        try:
            done = subprocess.run(  # noqa: S603 - argv, pinned names only
                [*command, "--target", str(folder), *packages],
                stdout=out,
                stderr=subprocess.STDOUT,
                timeout=INSTALL_S,
                check=False,
            )
        except subprocess.TimeoutExpired:
            out.write(f"\nno end after {INSTALL_S} s\n")
            return False
    return done.returncode == 0


def _failed(command: list[str], scratch: Path, packages: list[str], log: Path) -> str:
    """Which package failed: each installed alone, into a folder thrown away."""
    said = last_said(log)
    for n, package in enumerate(packages):
        if not _install(command, scratch / str(n), [package], log):
            return f"could not install {package}: {last_said(log)}"
    return f"could not install {', '.join(packages)} together: {said}"


def install(python: str, cache: Path, packages: list[str], uv: str) -> tuple[str, Path]:
    """The engine's `sys.prefix` and the folder with the packages, installed when missing."""
    asked = subprocess.run(  # noqa: S603 - argv, the engine's own Python
        [python, "-c", "import sys; print(sys.prefix); print(sys.version)"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.splitlines()
    key = hashlib.sha256(json.dumps([python, *asked, packages]).encode()).hexdigest()[:24]
    root = cache / "engine-packages"
    folder = root / key
    if not folder.is_dir():
        command = _installer(python, uv)
        root.mkdir(parents=True, exist_ok=True, mode=0o700)
        # beside the folder, renamed once complete: a folder that exists is a finished install
        with tempfile.TemporaryDirectory(prefix=".new-", dir=root) as scratch:
            new, log = Path(scratch) / "new", Path(scratch) / "install.log"
            if not _install(command, new, packages, log):
                raise RuntimeError(_failed(command, Path(scratch), packages, log))
            try:
                new.rename(folder)
            except OSError:
                if not folder.is_dir():  # else another launch installed the same set first
                    raise
    return asked[0], folder


def main(argv: list[str]) -> int:
    probe, cache, pylib, uv, *packages = argv
    try:
        python = Path(probe).read_text().strip()
        prefix, folder = install(python, Path(cache), check_packages(packages), uv)
        (Path(pylib) / "sitecustomize.py").write_text(
            _SITE.format(prefix=prefix, folder=str(folder))
        )
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"spectio: extra engine packages: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

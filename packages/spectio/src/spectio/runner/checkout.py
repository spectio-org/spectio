"""The runner's own fetch of a Git pipeline (central mode, api §5.2): the server sends the URL
and the commit it resolved, and the runner fetches that commit under the server's git rules
(`spectio.gitfetch`), on a machine that shares no file system with it.

One folder per URL and commit, `<runs_root>/.checkouts/<sha256 of the URL>/<commit>`, kept for
the next launch: few files on the runs' storage."""

import contextlib
import hashlib
import secrets
import shutil
import subprocess
from pathlib import Path

from spectio import gitfetch, locations
from spectio.runner.rundir import private_dir

# refused on every git call: a redirect would name a URL `allowed_locations` never saw
NO_REDIRECTS = ["-c", "http.followRedirects=false"]


def _run(
    argv: list[str], *, isolated: bool = True
) -> subprocess.CompletedProcess[str]:  # no user git config and no ssh agent, as the server
    return gitfetch.run_git(argv, gitfetch.git_env(isolated))


def _git(*args: str, isolated: bool = True) -> str:
    argv = ["git", *gitfetch.protocol_flags(locations.GIT_SCHEMES), *args]
    try:
        out = _run(argv, isolated=isolated)
    except OSError as exc:
        raise gitfetch.FetchError("location", f"git cannot run on this machine: {exc}") from None
    if out.returncode != 0:
        said = gitfetch.failure_class(out.returncode, out.stderr)
        raise gitfetch.FetchError("location", f"not fetched: {said}")
    return out.stdout


def checkout(runs_root: Path, url: str, commit: str) -> Path:
    """The checkout of `commit` of `url`, fetched once. ValueError says why it cannot be."""
    where = (".checkouts", hashlib.sha256(url.encode()).hexdigest()[:32])
    with private_dir(runs_root, *where, create=True):
        pass
    target = runs_root.joinpath(*where, commit)
    if target.is_dir():
        return target
    tmp = target.with_name(f".{commit}.{secrets.token_hex(6)}")
    try:
        gitfetch.fetch_commit(_git, tmp, url, commit, NO_REDIRECTS, isolated=True)
        if _git("-C", str(tmp), "rev-parse", "HEAD").strip() != commit:
            raise gitfetch.FetchError("location", "not fetched: the commit is not the one asked")
        gitfetch.submodules(tmp, _run, lambda _url: NO_REDIRECTS, isolated=True)
        with contextlib.suppress(OSError):  # fetched by another launch meanwhile: keep theirs
            tmp.rename(target)
        if not target.is_dir():
            raise OSError(f"{target} cannot be written")
    except gitfetch.FetchError as exc:
        raise ValueError(f"the runner could not fetch {url} at {commit}: {exc.message}") from None
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return target

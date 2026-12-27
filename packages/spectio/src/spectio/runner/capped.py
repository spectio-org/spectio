"""`python -m spectio.runner.capped <seconds> <command>...`: a time cap that leaves nothing
running (exit 124, as `timeout`).

`timeout --foreground` stops its command only, not that command's children (GNU coreutils
manual, "timeout invocation"), and without `--foreground` it leaves the head's process group,
which a Cancel signals. Here the command stays in that group, and at the cap every descendant
gets SIGTERM, then SIGKILL."""

import contextlib
import os
import shutil
import signal
import subprocess
import sys
import time

GRACE_S = 10.0  # between SIGTERM and SIGKILL


def _running(roots: set[int]) -> set[int]:
    """The processes of `roots`, and their descendants, that still run (zombies do not)."""
    ps = shutil.which("ps", path=os.defpath) or "ps"
    listing = subprocess.run(  # noqa: S603 (fixed arguments)
        [ps, "-A", "-o", "pid=,ppid=,stat="], capture_output=True, text=True, check=True
    ).stdout
    rows = [line.split() for line in listing.splitlines()]
    alive = {int(pid): int(parent) for pid, parent, state in rows if not state.startswith("Z")}
    found = roots & alive.keys()
    parents = roots | {os.getpid()}
    while new := {pid for pid, parent in alive.items() if parent in parents} - parents:
        parents |= new
        found |= new
    return found


def _stop() -> None:
    """Stops every descendant. A process seen once is followed after its parent has ended."""
    seen: set[int] = set()
    for sig in (signal.SIGTERM, signal.SIGKILL):
        seen = _running(seen)
        for pid in seen:
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.kill(pid, sig)
        end = time.monotonic() + GRACE_S
        while (seen := _running(seen)) and time.monotonic() < end:
            time.sleep(0.2)


def main(argv: list[str]) -> int:
    if signal.getsignal(signal.SIGINT) is signal.default_int_handler:
        signal.signal(signal.SIGINT, signal.SIG_DFL)  # a Cancel's Ctrl-C ends it quietly
    seconds, *command = argv
    try:
        child = subprocess.Popen(command)  # noqa: S603 (the head script's own command)
    except OSError as e:
        print(f"{command[0]}: {e.strerror}", file=sys.stderr)
        return 127
    try:
        code = child.wait(float(seconds))
    except subprocess.TimeoutExpired:
        _stop()
        return 124
    return code if code >= 0 else 128 - code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

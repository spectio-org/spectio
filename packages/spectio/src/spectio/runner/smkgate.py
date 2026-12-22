"""A Snakemake launch that stops at a gate, `python -m spectio.runner.smkgate` (T12).

The head script runs `snakemake` and this module reads what it printed (docs/research, spike of
2026-12-22): the engine's command is a shell command, so only the shell runs it.

- `targets`, before the engine: from `-n --rulegraph`, the rules `--until` names. They come from
  every stage up to the gate, not from the gated one alone, or the next launch would run again
  the jobs an earlier gate left out.
- `left`, after it: from a dry run, the jobs those stages still have to run. `--until` can leave
  out the jobs behind a checkpoint and still exit 0; the server names them on the gate.
- `temp`, after the last launch: how many `temp()` files are still there. One that a later launch
  did not read is never removed by Snakemake itself.

The files are in `<launch>/.spectio/`: `gate.json` (the globs, written by the server's side),
`gate-targets`, `gate-left.json` and `temp.json`.
"""

import json
import os
import re
import sys
from collections.abc import Iterable
from fnmatch import fnmatchcase
from pathlib import Path

from spectio.fsmodes import write_file

GATE = "gate.json"
TARGETS = "gate-targets"
LEFT = "gate-left.json"
TEMP = "temp.json"
TEMP_FILES = "temp-files.txt"  # those left when the run ended: a removal takes no other
MAX_NAMED = 10  # rules one message names
_NODE = re.compile(r'^\s*(\d+)\[label = "(\w+)', re.M)
_EDGE = re.compile(r"^\s*(\d+) -> (\d+)", re.M)
_JOBS = re.compile(r"^(\w+) +(\d+)$", re.M)
_NOTHING = "Nothing to be done"
_WOULD = re.compile(r"^Would delete (.+)$", re.M)
_RULE = re.compile(r"[A-Za-z_]\w*", re.ASCII)

Edges = set[tuple[str, str]]


class CannotStop(ValueError):
    """Why the launch cannot stop at its gate: a sentence for the run's failure."""


def read_graph(dot: str) -> tuple[set[str], Edges]:
    """The rules and the links (producer, consumer) of `--rulegraph`'s DOT text."""
    names = dict(_NODE.findall(dot))
    edges = {(names[a], names[b]) for a, b in _EDGE.findall(dot) if a in names and b in names}
    return set(names.values()), {(a, b) for a, b in edges if a != b}


def _before(rule: str, edges: Edges) -> set[str]:
    """Every rule that `rule` needs, however far."""
    found: set[str] = set()
    todo = [rule]
    while todo:
        here = todo.pop()
        for a, b in edges:
            if b == here and a not in found:
                found.add(a)
                todo.append(a)
    return found


def _named(rules: Iterable[str]) -> str:
    names = sorted(rules)
    return ", ".join(names[:MAX_NAMED]) + ("…" if len(names) > MAX_NAMED else "")


def _in(rules: Iterable[str], globs: Iterable[str]) -> set[str]:
    globs = list(globs)
    return {r for r in rules if any(fnmatchcase(r, glob) for glob in globs)}


def targets(rules: set[str], edges: Edges, until: list[str], skip: list[str]) -> list[str]:
    """The rules of the stages up to the gate that no other rule of them needs. A target that
    feeds another would stop the launch before it (`--until` leaves out all that follows a
    target), so the whole chain counts, through rules of no stage too."""
    here = _in(rules, until)
    if not here:
        raise CannotStop("no rule of the stages up to the gate is in this run's rule graph")
    needs = {r: _before(r, edges) for r in here}
    found = sorted(r for r in here if not any(r in needs[o] and o not in needs[r] for o in here))
    later = _in(set[str]().union(*(needs[r] for r in found)), skip)
    if later:
        raise CannotStop(
            f"the stages up to the gate need rules of a later stage: {_named(later)}. "
            "Move them to an earlier stage in spectio.yml"
        )
    if odd := [r for r in found if not _RULE.fullmatch(r)]:
        raise CannotStop(f"rule names not read: {_named(odd)}")
    return found


def left(text: str, until: list[str]) -> dict[str, int] | None:
    """The jobs a dry run's table still plans for the rules of `until`; None when the text holds
    neither a table nor the engine's word that nothing is to be done."""
    jobs = {rule: int(n) for rule, n in _JOBS.findall(text)}
    if not jobs:
        return {} if _NOTHING in text else None
    return {r: jobs[r] for r in sorted(_in(jobs.keys() - {"total"}, until))}


def _write(own: Path, name: str, data: object) -> None:
    fd = os.open(own, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        write_file(fd, name, (data if isinstance(data, str) else json.dumps(data)).encode())
    finally:
        os.close(fd)


def _read(path: str) -> str | None:
    """What a command printed; None for `-`, a command that failed."""
    return None if path == "-" else Path(path).read_text(errors="replace")


def main(argv: list[str]) -> int:
    """`targets <.spectio> <graph>`, `left <.spectio> <launch n> <dry run>` and
    `temp <.spectio> <listing> <deleted: 0 or 1>`, then `same <.spectio> <listing>` and
    `removed <.spectio>` around a removal asked for later. A file is `-` when its command
    failed. `targets` fails when a gate cannot be held, which stops the launch, and `same` when
    a removal would take another file; a count that fails is said."""
    mode, own = argv[1], Path(argv[2])
    if mode == "temp":
        text = _read(argv[3])
        found = None if text is None else _WOULD.findall(text)
        deleted = argv[4] == "1"
        if found is not None and not deleted:
            _write(own, TEMP_FILES, "".join(f"{name}\n" for name in found))
        n = None if found is None else len(found)
        _write(own, TEMP, {"left": 0 if deleted else n, "deleted": n if deleted else 0})
        return 0
    if mode in ("same", "removed"):  # a removal asked for later, on the run page
        known = (own / TEMP_FILES).read_text().splitlines()
        if mode == "removed":  # every file of the run's end, a first try cut short included
            _write(own, TEMP, {"left": 0, "deleted": len(known)})
            return 0
        others = sorted(set(_WOULD.findall(_read(argv[3]) or "")) - set(known))
        if others:
            print(
                f"spectio: nothing deleted: the pipeline has changed since the run ended, and "
                f"{len(others)} more file(s) would go, such as {others[0]}",
                file=sys.stderr,
            )
        return 1 if others else 0
    gate = json.loads((own / GATE).read_text())
    if mode == "left":
        text = _read(argv[4])
        found = None if text is None else left(text, gate["until"])
        _write(own, LEFT, {"launch": int(argv[3]), "left": found})
        return 0
    try:
        rules, edges = read_graph(_read(argv[3]) or "")
        _write(own, TARGETS, " ".join(targets(rules, edges, gate["until"], gate["skip"])))
    except CannotStop as exc:
        print(f"spectio: this run cannot stop at its gate: {exc}", file=sys.stderr, flush=True)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

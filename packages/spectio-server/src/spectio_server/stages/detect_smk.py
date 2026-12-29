"""Detected stages of a Snakemake run (ui-spec §5.1.1, Snakemake rules; from the stage-detection
spike's `detect_smk.py`): the rule files its main Snakefile includes, then, for the rules they do
not group, module and shared name prefixes, section comments and output folders.

The server reads these files as its own user, and for a run started from a terminal the main
Snakefile's path comes from the run's events, so it is untrusted input (dev-env §15.3 req. 12):
`read_confined` takes regular files only, under the main Snakefile's directory once every symlink
is resolved, at most `MAX_FILES` files of `MAX_FILE_BYTES` each. A FIFO or a device is refused
without blocking. A module's local `snakefile:` may sit beside the main Snakefile's directory,
never outside the pipeline's. A source that fails a check gives no detected stages, and a
warning.
"""

import errno
import logging
import os
import re
import stat
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from fnmatch import fnmatchcase
from pathlib import Path

from spectio_server.stages.assign import MAX_STAGES, OTHER_STEPS, Basis, StageDef

log = logging.getLogger(__name__)

MAX_FILES = 200
MAX_FILE_BYTES = 1048576
INCLUDE = re.compile(r"""^\s*include:\s*["']([^"']+)["']""")
# `include: os.path.join("rules", "a.smk")`, literals only.
JOINED = re.compile(
    r"""^\s*include:\s*os\.path\.join\(\s*((?:["'][^"']*["']\s*,\s*)*["'][^"']*["'])\s*\)"""
)
LITERAL = re.compile(r"""["']([^"'\n]*)["']""")
RULE = re.compile(r"^\s*(?:local)?(?:rule|checkpoint)\s+(\w+)\s*:")
CHECKPOINT = re.compile(r"^\s*checkpoint\s+(\w+)\s*:")  # P1 Task 34
USE_AS = re.compile(r"^\s*use rule\s+.*\bas\s+(\w+)(?![\w*{])")  # not a prefix `p_*`
MODULE = re.compile(r"^\s*module\s+(\w+)\s*:")
USE_ALL = re.compile(
    r"^\s*use rule\s+\*\s+from\s+(\w+)(?:\s+exclude\s[^:#]*?)?\s*(?:with\s*:)?\s*(?:#.*)?$"
)
PREFIXED = re.compile(r"^\s*use rule\s+.*\bfrom\s+\w+\s+as\s+(\w+)\*")
# A rule named in a loop: `rule:` then `name: f"plot_{kind}"` or `name: "plot_" + kind`.
TEMPLATE = re.compile(r"""(?:rule|checkpoint)\s*:\s*\n\s*name:\s*f?(["'])([^"'\n]*)\1([ \t]*\+)?""")
# Section comments: only a comment block ruled off (`# -----`, `##### Title #####`) is one.
SEPARATOR = re.compile(r"^#+\s*[-=*~_#]{4,}\s*#*$")
TITLED = re.compile(r"^(?:#{3,}|#+\s*[-=*]{3,})\s*([^-=*#].*?)\s*(?:#{3,}|[-=*]{3,}\s*#*)$")
# Titles, folders and name prefixes that say nothing about what the rules do.
GENERIC_TITLE = re.compile(
    r"(?i)^(?:(?:workflow |pipeline |all |the )?(?:target )?"
    r"(?:rules?|targets?|target definitions|helpers?(?: functions)?|functions?|global.*|"
    r"configuration|config|settings|setup rules|main|wildcards?|imports?|includes?|"
    r"libraries|parameters|variables|inputs?|outputs?)(?: rules?| section)?)$"
)
GENERIC_FOLDERS = frozenset(
    "results result output outputs out data logs log benchmark benchmarks tmp temp resources "
    "resource config reports report done flags checkpoints final processed interim workflow "
    "files rout test tests work".split()
)
GENERIC_PREFIXES = frozenset("custom utils util common helper helpers misc run get make do".split())
# `snakemake --list-rules` prints `name (docstring)` for a rule with a docstring.
LISTED = re.compile(r"([A-Za-z_]\w*)(?:\s+\(.*\))?")
MAIN = "main"
MAX_TARGETS = 5  # a main Snakefile with more rules than this holds more than the targets


class Unsafe(ValueError):
    """A source file failed the checks of dev-env §15.3 req. 12."""


def read_confined(root: Path, path: Path, cap: int = MAX_FILE_BYTES) -> str | None:
    """The text of `path`, a regular file under `root` (both resolved), or None when it does not
    exist. Raises Unsafe when it resolves outside `root`, is not a regular file (a FIFO or a
    device, opened without blocking) or is larger than `cap`."""
    real = Path(os.path.realpath(path))
    if not real.is_relative_to(root):
        raise Unsafe(f"{path} resolves outside {root}")
    try:
        fd = os.open(real, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_NOCTTY)
    except FileNotFoundError:
        return None
    except OSError as exc:
        if exc.errno == errno.ELOOP:  # swapped for a symlink since realpath
            raise Unsafe(f"{path} is a symlink") from exc
        raise Unsafe(f"{path}: {exc.strerror}") from exc
    with os.fdopen(fd, "rb") as f:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise Unsafe(f"{path} is not a regular file")
        data = f.read(cap + 1)
    if len(data) > cap:
        raise Unsafe(f"{path} is larger than {cap} bytes")
    return data.decode("utf-8", errors="replace")


def read_rules_txt(data: bytes) -> list[str]:
    """The rule names of `snakemake --list-rules`, in its order, with docstrings stripped."""
    found = []
    for line in data.decode("utf-8", errors="replace").splitlines():
        m = LISTED.fullmatch(line.strip())
        if m:
            found.append(m.group(1))
    return found


@dataclass
class _File:
    path: Path
    main: bool  # the main Snakefile, or the one a module of it gives all its rules from
    text: str = ""
    rules: list[str] = field(default_factory=list)
    checkpoints: list[str] = field(default_factory=list)
    prefixes: list[str] = field(default_factory=list)  # `use rule ... as <prefix>*`


def _walk(
    root: Path, top: Path, path: Path, seen: set[Path], files: list[_File], main: bool = False
) -> None:
    """Every file reached by `include:` with a literal path, in source order, depth first, and
    the local Snakefile of a module all of whose rules are used under their own names. `root`
    confines the includes, `top` (the pipeline's directory) a module's Snakefile."""
    real = Path(os.path.realpath(path))
    if real in seen:
        return
    text = read_confined(root, path)
    if text is None:
        return
    seen.add(real)
    if len(seen) > MAX_FILES:
        raise Unsafe(f"more than {MAX_FILES} rule files")
    entry = _File(real, main, text)
    files.append(entry)  # pre-order: a file comes before the files it includes
    modules: dict[str, str] = {}  # name -> its `snakefile:`
    module, wanted = "", False
    for line in text.splitlines():
        if wanted and (found := LITERAL.search(line)):
            modules[module], wanted = found.group(1), False
        if m := MODULE.match(line):
            module = m.group(1)
            entry.prefixes.append(f"{module}_")
        elif module and line.strip().startswith("snakefile:"):
            if found := LITERAL.search(line):
                modules[module] = found.group(1)
            else:
                wanted = line.strip() == "snakefile:"  # the literal on the next line
        elif m := INCLUDE.match(line):
            _walk(root, top, real.parent / m.group(1), seen, files)
        elif m := JOINED.match(line):
            _walk(root, top, real.parent.joinpath(*LITERAL.findall(m.group(1))), seen, files)
        elif m := USE_ALL.match(line):
            where = modules.get(m.group(1), "")
            if where and "://" not in where and not where.startswith("/"):
                _walk(top, top, real.parent / where, seen, files, main=True)
        elif m := PREFIXED.match(line):
            entry.prefixes.append(m.group(1))
        elif m := RULE.match(line) or USE_AS.match(line):
            entry.rules.append(m.group(1))
            if CHECKPOINT.match(line):
                entry.checkpoints.append(m.group(1))


def rule_files(main: Path, top: Path | None = None) -> list[_File]:
    """The main Snakefile and the rule files it includes; raises Unsafe. `top` is the pipeline's
    directory (the main Snakefile's when unknown)."""
    root = Path(os.path.realpath(main.parent))
    files: list[_File] = []
    _walk(root, root if top is None else Path(os.path.realpath(top)), main, set(), files, True)
    return files


# The order number a file, folder or title may start with: `01_trim`, `2. QC`.
NUMBERED = re.compile(r"^\s*\d+\s*[_.\-)\s]\s*(?=[A-Za-z])")


def humanise(stem: str) -> str:
    return NUMBERED.sub("", stem).replace("_", " ").replace("-", " ").strip().capitalize()


def _label(text: str) -> str:
    """A title or a folder as written when it has its own capitals (`FastQC`), else humanised."""
    text = NUMBERED.sub("", text).replace("_", " ").strip()
    return humanise(text) if text.islower() or text.isupper() else text[:1].upper() + text[1:]


@dataclass
class _Group:
    labels: list[str]
    rules: list[str]
    basis: Basis
    unlisted: list[str] = field(default_factory=list)
    fixed: bool = False  # "Final targets" and "Other steps": never merged


def _templated(f: _File, names: Iterable[str]) -> list[str]:
    """The names that a rule named in a loop of `f` could have."""
    found = []
    for _, text, plus in TEMPLATE.findall(f.text):
        glob = re.sub(r"\{[^}]*\}", "*", text) + ("*" if plus else "")
        if "*" in glob and len(glob.replace("*", "")) >= 4:
            found += [n for n in names if fnmatchcase(n, glob)]
    return found


def _file_groups(files: list[_File], listed: Callable[[str], bool]) -> list[_Group]:
    """One group per rule file that has rules, one per sub-directory of `rules/`, and the main
    Snakefile's own rules last, as "Final targets"."""
    rules_dirs = {f.path.parent / "rules" for f in files if f.main}
    seen: set[str] = set()
    groups: dict[str, _Group] = {}
    for f in files:
        own = [r for r in dict.fromkeys(f.rules) if r not in seen]
        rules = [r for r in own if listed(r)]
        if not rules:
            continue
        seen.update(own)
        if f.main:
            key, label = MAIN, "Final targets"
        elif f.path.parent not in rules_dirs and rules_dirs & set(f.path.parents):
            key, label = str(f.path.parent), f.path.parent.name  # one group per sub-directory
        else:
            key, label = str(f.path), re.sub(r"\.(snakefile|rules)$", "", f.path.stem)
        group = groups.setdefault(key, _Group([humanise(label)], [], "files", fixed=key == MAIN))
        group.rules += rules
        group.unlisted += [r for r in own if not listed(r)]
    main = groups.get(MAIN)
    if main is not None and len(main.rules) > MAX_TARGETS:  # the workflow itself is in it
        main.labels = ["Main workflow"]
    return sorted(groups.values(), key=lambda g: g.fixed)  # stable: "Final targets" last


def _prefix_groups(files: list[_File], rest: list[str]) -> list[_Group]:
    """The rules of `rest` named after a module or its prefix (`use rule ... as p_*`), then
    those that share a `name__` prefix; 2 rules at least in a group."""
    prefixes: list[tuple[str, tuple[str, ...], Basis]] = [
        (p.rstrip("_"), (p,), "module") for f in files for p in f.prefixes
    ]
    shared = dict.fromkeys(r.split("__")[0] for r in rest if "__" in r)
    prefixes += [
        (p, (f"{p}_",), "prefix") for p in shared if p and p.lower() not in GENERIC_PREFIXES
    ]
    groups, left = [], list(rest)
    for name, starts, basis in prefixes:
        rules = [r for r in left if r.startswith(starts)]
        if len(rules) >= 2:
            groups.append(_Group([humanise(name)], rules, basis))
            left = [r for r in left if r not in rules]
    return groups


def _title(comments: list[str]) -> str | None:
    """The title of a comment block that is ruled off; None for an ordinary comment, "" for a
    ruled-off one whose title says nothing (it still ends the section before it)."""
    title = None
    ruled = False
    for line in comments:
        if m := TITLED.match(line):
            title = m.group(1)
            break
        if SEPARATOR.match(line):
            ruled = True
        elif ruled and (text := line.strip("#-=*~_ ")):
            title = text
            break
    if title is None:
        return None
    title = title.strip("#-=*~_ .:")
    words = title.split()
    if not words or len(words) > 5 or len(title) > 40 or GENERIC_TITLE.match(title):
        return ""
    return "" if re.search(r"""[="'(){}\[\]/\\:,;]""", title) else title


def _sections(files: list[_File]) -> dict[str, str]:
    """Each rule's section: the title of the last ruled-off comment above it in its file."""
    found: dict[str, str] = {}
    for f in files:
        title, block = "", list[str]()
        for line in [*f.text.splitlines(), ""]:
            if line.lstrip().startswith("#") and len(line) - len(line.lstrip()) <= 4:
                block.append(line.strip())
                continue
            if block and (new := _title(block)) is not None:
                title = new
            block = []
            if title and (m := RULE.match(line)):
                found.setdefault(m.group(1), title)
    return found


def _folders(files: list[_File]) -> dict[str, str]:
    """Each rule's folder: the first one its first output, else its log, is written in that says
    something (no wildcard, not `results` and the like)."""
    found: dict[str, str] = {}
    for f in files:
        lines = f.text.splitlines()
        for start, line in enumerate(lines):
            m = RULE.match(line)
            if not m:
                continue
            depth = len(line) - len(line.lstrip())
            directive, values = "", dict[str, str]()
            for inner in lines[start + 1 :]:
                text = inner.strip()
                if not text or text.startswith("#"):
                    continue
                if len(inner) - len(inner.lstrip()) <= depth:
                    break
                if d := re.match(r"(\w+):(.*)", text):
                    directive, text = d.group(1), d.group(2)
                if directive in ("output", "log") and directive not in values:
                    literals = LITERAL.findall(text)
                    if literals:
                        values[directive] = "/".join(literals)
            for value in (values.get("output"), values.get("log")):
                parts = (value or "").split("/")[:-1]
                folder = next(
                    (
                        p
                        for p in parts
                        if re.fullmatch(r"[A-Za-z][\w-]+", p) and p.lower() not in GENERIC_FOLDERS
                    ),
                    None,
                )
                if folder:
                    found.setdefault(m.group(1), folder)
                    break
    return found


def _by(where: dict[str, str], rest: list[str], basis: Basis) -> list[_Group]:
    """`rest` grouped by `where`: at least 2 groups of 2 rules or more, holding half of `rest`
    or more; else none."""
    groups: dict[str, list[str]] = {}
    for r in rest:
        if r in where:
            groups.setdefault(where[r], []).append(r)
    found = [_Group([_label(k)], v, basis) for k, v in groups.items() if len(v) >= 2]
    if len(found) < 2 or sum(len(g.rules) for g in found) * 2 < len(rest):
        return []
    return found


def detect_snakemake(
    main_snakefile: Path,
    defined: Iterable[str] | None,
    cap: int = MAX_STAGES,
    top: Path | None = None,
) -> list[StageDef]:
    """The detected stages, at most `cap`, "Final targets" and "Other steps" last; none when the
    source fails a check, or when nothing groups the rules meaningfully. `defined` is the rules
    `snakemake --list-rules` printed with the run's configuration: the others (conditional
    includes this configuration leaves out) do not make a stage. `top` is the pipeline's
    directory (`rule_files`)."""
    try:
        files = rule_files(main_snakefile, top)
    except Unsafe as exc:
        log.warning("%s: no detected stages: %s", main_snakefile, exc)
        return []
    keep = set(defined or ()) or None
    for f in files:
        f.rules += _templated(f, sorted(keep or ()))

    def listed(rule: str) -> bool:
        return keep is None or rule in keep

    names = dict.fromkeys(r for f in files for r in f.rules if listed(r))
    names.update(dict.fromkeys(sorted(keep or ())))
    groups = _file_groups(files, listed)
    by_files = sum(not g.fixed for g in groups) >= 2
    if not by_files:
        groups = []
    taken = {r for g in groups for r in g.rules}
    rest = [r for r in names if r not in taken]
    more = _prefix_groups(files, rest)
    rest = [r for r in rest if not any(r in g.rules for g in more)]
    final = [g for g in groups if g.fixed]
    if not by_files:  # a short pipeline: what its one rule file says
        targets = [r for r in rest if r == "all" or r.endswith("_all")]
        rest = [r for r in rest if r not in targets]
        found = _by(_sections(files), rest, "headers") or _by(_folders(files), rest, "folders")
        more += found
        rest = [r for r in rest if not any(r in g.rules for g in found)]
        covered = sum(len(g.rules) for g in more)
        if covered < len(rest) or len(more) + bool(rest) < 2:
            return []
        if targets:
            final = [_Group(["Final targets"], targets, "other", fixed=True)]
    groups = [g for g in groups if not g.fixed] + more + final
    if rest:
        groups.append(_Group([OTHER_STEPS], rest, "other", fixed=True))
    while len(groups) > cap:
        pairs = [k for k in range(len(groups) - 1) if not (groups[k].fixed or groups[k + 1].fixed)]
        k = min(pairs, key=lambda k: len(groups[k].rules) + len(groups[k + 1].rules))
        b = groups.pop(k + 1)
        groups[k].labels += b.labels
        groups[k].rules += b.rules
        groups[k].unlisted += b.unlisted
    return [
        StageDef(
            f"detected:{n}",
            " + ".join(g.labels),
            "detected",
            None,
            tuple(g.rules),
            g.basis,
            tuple(g.unlisted),
        )
        for n, g in enumerate(groups, 1)
    ]

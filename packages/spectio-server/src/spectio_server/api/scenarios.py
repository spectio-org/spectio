"""A Snakemake pipeline's test scenarios, and the software it says it supports (api §5.6, note
of 2026-12-08).

snakemake-workflows pipelines test themselves in GitHub Actions: each
`snakemake/snakemake-github-action` step runs `snakemake --directory <directory> --snakefile
<snakefile> --show-failed-logs <args>` (action.yml of snakemake-github-action, commit 6fe563b,
read 2026-12-08). Each step that runs the workflow is one scenario: its directory, Snakefile,
`--configfile`, `--workflow-profile` and file targets. The `.test*/**/config*.y*ml` files no step
names are offered too, with directory `.test`.

This is a pure read: the YAML is composed (never constructed into Python objects beyond scalars)
by the inspect loader, with its alias, token and depth bounds; nothing of the repository runs.
Files are opened through `_open`'s walk, so a symbolic link on the way is never followed. Every
path a scenario names passes `locations.check_pipeline_path`, and the ones that must exist are
checked as a launch checks them; a scenario that breaks a rule is left out, never repaired.
"""

import itertools
import os
import re
import shlex
import stat
from pathlib import Path
from typing import Any

import yaml

from spectio import locations
from spectio_server.api.workflows import MAX_YAML, Unreadable, _Loader, _open, _read, load_yaml

MAX_SCENARIOS = 20
MAX_CI_FILES = 20  # `.github/workflows/*.y*ml` files read, by name
MAX_MATRIX = 64  # combinations of one job's matrix
MAX_SCAN_ENTRIES = 2000  # directory entries walked under the `.test*` directories
MAX_SCAN_DEPTH = 4  # levels below a `.test*` directory
MAX_NAME = 100
MAX_CATALOG_FILE = 64 * 1024
ACTION = "snakemake/snakemake-github-action"
CI_FILE = re.compile(r"[A-Za-z0-9_.-]+\.ya?ml")
SCANNED = re.compile(r"config[A-Za-z0-9_.-]*\.ya?ml")
MATRIX_REF = re.compile(r"\$\{\{\s*matrix\.([A-Za-z0-9_.-]+)\s*\}\}")
# The software `.snakemake-workflow-catalog.yml` may declare under
# `usage.software-stack-deployment` (snakemake-workflow-catalog,
# source/docs/about/adding_workflows.md, read 2026-12-08); `report` is not a software.
SOFTWARE = ("conda", "apptainer", "apptainer+conda")

# Snakemake flags that make a step something other than a run of the workflow
NOT_A_RUN = frozenset(
    "--lint --report --report-stylesheet -n --dry-run --dryrun --generate-unit-tests --dag "
    "--rulegraph --filegraph --d3dag --summary -S --detailed-summary -D --list-rules -l "
    "--list-target-rules --lt --containerize --delete-all-output --delete-temp-output --unlock "
    "--cleanup-metadata --cm --archive --touch -t --list-changes --lc --print-compilation "
    "--export-cwl --create-envs-only --conda-create-envs-only".split()
)
# Flags that take one or more values (Snakemake 9 `cli.py`); a later positional is a target
ONE_VALUE = frozenset(
    "--cores -c --jobs -j --local-cores --conda-cleanup-pkgs --conda-frontend --conda-prefix "
    "--apptainer-prefix --singularity-prefix --apptainer-args --singularity-args --profile "
    "--latency-wait -w --restart-times -T --retries --max-jobs-per-second --executor -e "
    "--rerun-triggers-default --keep-storage-local-copies-for --default-storage-provider "
    "--default-storage-prefix --scheduler --max-threads --seconds-between-status-checks "
    "--logger --target-jobs --max-inventory-time --wrapper-prefix --shadow-prefix "
    "--scheduler-greediness --precommand --conda-base-path --deployment-method-args "
    "--group-components "
    "--local-storage-prefix --remote-job-local-storage-prefix --storage-local-copies "
    "--batch --mode --runtime-source-cache-path --workflow-profile --directory -d "
    "--snakefile -s".split()
)
MANY_VALUES = frozenset(
    "--configfile --configfiles --config -C --resources --res --default-resources "
    "--default-res --set-threads --set-resources --set-scatter --set-resource-scopes "
    "--software-deployment-method --sdm --deployment --rerun-triggers --envvars "
    "--omit-from -O --until -U --allowed-rules --forcerun -R --groups --prioritize -P "
    "--exclude-rules --consider-ancestor --quiet -q".split()
)
# Flags known to take no value: a positional after one is a target
NO_VALUE = frozenset(
    "--use-conda --use-apptainer --use-singularity --use-envmodules --show-failed-logs "
    "--all-temp --keep-going -k --printshellcmds -p --verbose --notemp --nt --nolock "
    "--forceall -F --force -f --keep-incomplete --rerun-incomplete --ri --reason -r "
    "--debug-dag --ignore-incomplete --ii --keep-going --until-failure "
    "--conda-not-block-search-path-envvars --no-hooks --list-conda-envs --cleanup-shadow "
    "--keep-remote --nocolor --no-temp --no-shared-fs --skip-script-cleanup --keep-target-files "
    "--drop-metadata "
    "--strict-dag-evaluation --trust-io-cache --show-failed-logs".split()
)


def _scalar(node: yaml.Node | None) -> str | None:
    """A plain scalar's text; None for a mapping, a sequence or nothing."""
    return node.value if isinstance(node, yaml.ScalarNode) else None


def _get(node: yaml.Node | None, key: str) -> yaml.Node | None:
    if not isinstance(node, yaml.MappingNode):
        return None
    for k, v in node.value:
        if _scalar(k) == key:
            found: yaml.Node = v
            return found
    return None


def _plain(node: yaml.Node) -> Any:
    """A matrix value: a scalar's text, or a map of scalars; None otherwise."""
    if isinstance(node, yaml.ScalarNode):
        return node.value
    if isinstance(node, yaml.MappingNode):
        found = {_scalar(k): _scalar(v) for k, v in node.value}
        if None in found or None in found.values():
            return None
        return found
    return None


def _matrix(job: yaml.Node | None) -> list[dict[str, Any]] | None:
    """The combinations of a job's `strategy.matrix`, each `{key: value}`; `[{}]` without one;
    None when a value is not a plain list (an expression, `include`) or there are too many."""
    matrix = _get(_get(job, "strategy"), "matrix")
    if matrix is None:
        return [{}]
    if not isinstance(matrix, yaml.MappingNode):
        return None
    keys, lists = [], []
    for k, v in matrix.value:
        key = _scalar(k)
        if key in ("include", "exclude") or key is None or not isinstance(v, yaml.SequenceNode):
            return None
        values = [_plain(item) for item in v.value]
        if not values or any(x is None for x in values):
            return None
        keys.append(key)
        lists.append(values)
    combos = 1
    for values in lists:
        combos *= len(values)
    if combos > MAX_MATRIX:
        return None
    return [dict(zip(keys, combo, strict=True)) for combo in itertools.product(*lists)]


def _expand(text: str | None, combo: dict[str, Any]) -> str | None:
    """`text` with each `${{ matrix.a.b }}` replaced; None when another expression is left."""
    if text is None:
        return None

    def value(match: re.Match[str]) -> str:
        found: Any = combo
        for part in match.group(1).split("."):
            found = found.get(part) if isinstance(found, dict) else None
        if not isinstance(found, str):
            raise LookupError
        return found

    try:
        expanded = MATRIX_REF.sub(value, text)
    except LookupError:
        return None
    return None if "${{" in expanded else expanded


def _rel(value: str) -> str:
    """A path as the action's shell gives it, written plainly: no `./`, no trailing `/`."""
    while value.startswith("./"):
        value = value[2:]
    return value.rstrip("/") if value not in ("/", "") else value


def _parse_args(args: str) -> dict[str, Any] | None:
    """The scenario fields of a step's `args`: `--configfile`, `--workflow-profile`, an
    overriding `--directory` and `--snakefile`, and the file targets. None when the step does
    not run the workflow, or when a value cannot be told from a target."""
    try:
        words = shlex.split(args, comments=True)
    except ValueError:
        return None
    found: dict[str, Any] = {"configfiles": [], "targets": []}
    i = 0
    while i < len(words):
        word = words[i]
        i += 1
        if not word.startswith("-") or word == "-":
            found["targets"].append(word)
            continue
        if word == "--":
            found["targets"] += words[i:]
            break
        name, attached = word, None
        if word.startswith("--") and "=" in word:
            name, attached = word.split("=", 1)
        elif not word.startswith("--") and len(word) > 2:  # `-c8`, `-j10`: an attached value
            name, attached = word[:2], word[2:]
        if name in NOT_A_RUN:
            return None
        if name in MANY_VALUES:
            values = [attached] if attached is not None else []
            while i < len(words) and not words[i].startswith("-"):
                values.append(words[i])
                i += 1
            if name in ("--configfile", "--configfiles"):
                found["configfiles"] += values
            continue
        if name in ONE_VALUE:
            if attached is None:
                if i >= len(words):
                    return None
                attached = words[i]
                i += 1
            key = {"-d": "--directory", "-s": "--snakefile"}.get(name, name)
            if key in ("--workflow-profile", "--directory", "--snakefile"):
                found[key] = attached
            continue
        if name not in NO_VALUE and i < len(words) and not words[i].startswith("-"):
            return None  # an unknown flag before a positional: its value, or a target?
    return found


def _kind(directory: Path, rel: str) -> str | None:
    """ "file" or "directory" for a path of the pipeline reached through no link, else None."""
    try:
        fd = _open(directory, *rel.split("/"))
    except OSError:
        return None
    try:
        mode = os.fstat(fd).st_mode
    finally:
        os.close(fd)
    return "directory" if stat.S_ISDIR(mode) else "file" if stat.S_ISREG(mode) else None


def _folder(path: str) -> str:
    """The name of the directory holding `path`, or the path itself at the root."""
    parts = path.split("/")
    return parts[-2] if len(parts) > 1 else path


def _default_snakefile(directory: Path) -> str:
    """The Snakefile Spectio runs when none is given (`headscript._snakemake_base`)."""
    return "workflow/Snakefile" if _kind(directory, "workflow/Snakefile") == "file" else "Snakefile"


def _scenario(
    directory: Path,
    name: str,
    workdir: str,
    snakefile: str,
    configfiles: list[str],
    profile: str | None,
    targets: list[str],
    source: str,
) -> dict[str, Any] | None:
    """One scenario as inspect answers it, or None when a path breaks the launch's rules."""
    workdir, snakefile = _rel(workdir), _rel(snakefile)
    if len(configfiles) > 1:  # Spectio takes one pipeline config file (api §5.7)
        return None
    params_file = _rel(configfiles[0]) if configfiles else None
    profile = None if profile is None else _rel(profile)
    targets = [_rel(t) for t in targets]
    try:
        for value in (snakefile, *targets):
            locations.check_pipeline_path(value)
        if workdir != ".":
            locations.check_pipeline_path(workdir)
        if params_file is not None:
            locations.check_params_file(params_file)
        if profile is not None:
            locations.check_pipeline_path(profile)
    except ValueError:
        return None
    if len(targets) > 32:
        return None
    needs = [(snakefile, "file"), (params_file, "file"), (profile, "directory")]
    if workdir != ".":
        needs.append((workdir, "directory"))
    if any(rel is not None and _kind(directory, rel) != kind for rel, kind in needs):
        return None
    clean = "".join(c for c in name if c.isprintable()).strip()[:MAX_NAME]
    return {
        "name": clean or _folder(params_file) if params_file else clean or workdir,
        "workdir": None if workdir == "." else workdir,
        "main_script": None if snakefile == _default_snakefile(directory) else snakefile,
        "params_file": params_file,
        "workflow_profile": profile,
        "targets": targets,
        "source": source,
    }


def _ci_files(directory: Path) -> list[str]:
    try:
        fd = _open(directory, ".github", "workflows")
    except OSError:
        return []
    try:
        if not stat.S_ISDIR(os.fstat(fd).st_mode):
            return []
        with os.scandir(fd) as entries:
            names = [
                e.name
                for e in itertools.islice(entries, MAX_SCAN_ENTRIES)
                if CI_FILE.fullmatch(e.name) and e.is_file(follow_symlinks=False)
            ]
    finally:
        os.close(fd)
    return sorted(names)[:MAX_CI_FILES]


def _from_ci(directory: Path, file: str) -> list[dict[str, Any]]:
    """The scenarios of one `.github/workflows` file, in its order."""
    try:
        text = _read(directory, ".github", "workflows", file, cap=MAX_YAML)
        root = None if text is None else yaml.compose(text, Loader=_Loader)
    except (Unreadable, UnicodeDecodeError, RecursionError, ValueError, yaml.YAMLError):
        return []
    jobs = _get(root, "jobs")
    if not isinstance(jobs, yaml.MappingNode):
        return []
    found = []
    for job_key, job in jobs.value:
        steps = _get(job, "steps")
        combos = _matrix(job)
        if not isinstance(steps, yaml.SequenceNode) or combos is None:
            continue
        job_name = _scalar(_get(job, "name")) or _scalar(job_key) or ""
        for step in steps.value:
            uses = _scalar(_get(step, "uses")) or ""
            with_ = _get(step, "with")
            if uses.split("@", 1)[0] != ACTION or _scalar(_get(with_, "task")) not in (None, "run"):
                continue
            for combo in combos:
                one = _step(directory, file, job_name, step, with_, combo)
                if one is not None:
                    found.append(one)
    return found


def _step(
    directory: Path,
    file: str,
    job_name: str,
    step: yaml.Node,
    with_: yaml.Node | None,
    combo: dict[str, Any],
) -> dict[str, Any] | None:
    fields = {
        key: _expand(_scalar(_get(with_, key)), combo) for key in ("directory", "snakefile", "args")
    }
    # the action's defaults (action.yml): directory `.test`, snakefile `Snakefile`
    if any(fields[k] is None and _get(with_, k) is not None for k in fields):
        return None  # an expression other than the matrix's
    parsed = _parse_args(fields["args"] or "")
    if parsed is None:
        return None
    if combo:  # the matrix's job name names the case: "test ${{ matrix.case.name }}"
        name = _expand(job_name, combo)
        if name is None or name == job_name:
            name = ", ".join(str(v) for v in combo.values() if isinstance(v, str))
    else:
        name = _scalar(_get(step, "name")) or job_name
    line = step.start_mark.line + 1
    return _scenario(
        directory,
        name or "",
        parsed.get("--directory") or fields["directory"] or ".test",
        parsed.get("--snakefile") or fields["snakefile"] or "Snakefile",
        parsed["configfiles"],
        parsed.get("--workflow-profile"),
        parsed["targets"],
        f".github/workflows/{file}:{line}",
    )


def _scanned(directory: Path, named: set[str], profiles: set[str]) -> list[dict[str, Any]]:
    """The `config*.y*ml` files under the root's `.test*` directories that no CI step names,
    each a scenario in its `.test*` directory; a profile's own directory is skipped."""
    try:
        with os.scandir(directory) as entries:
            tops = sorted(
                e.name
                for e in itertools.islice(entries, MAX_SCAN_ENTRIES)
                if e.name.startswith(".test") and e.is_dir(follow_symlinks=False)
            )
    except OSError:
        return []
    found: list[dict[str, Any]] = []
    budget = MAX_SCAN_ENTRIES
    for top in tops:
        todo = [(top, 0)]
        while todo and budget > 0:
            rel, level = todo.pop(0)
            if rel in profiles or rel.rsplit("/", 1)[-1].startswith("profile"):
                continue
            try:
                fd = _open(directory, *rel.split("/"))
            except OSError:
                continue
            try:
                with os.scandir(fd) as entries:
                    listed = sorted(
                        (e.name, e.is_dir(follow_symlinks=False), e.is_file(follow_symlinks=False))
                        for e in itertools.islice(entries, budget)
                    )
            except OSError:
                listed = []
            finally:
                os.close(fd)
            budget -= len(listed)
            for name, is_dir, is_file in listed:
                path = f"{rel}/{name}"
                if is_dir and level < MAX_SCAN_DEPTH:
                    todo.append((path, level + 1))
                elif is_file and SCANNED.fullmatch(name) and path not in named:
                    snakefile = _default_snakefile(directory)
                    one = _scenario(directory, "", top, snakefile, [path], None, [], path)
                    if one is not None:
                        found.append(one)
    return found


def scenarios_of(directory: Path) -> list[dict[str, Any]]:
    """The pipeline's test scenarios (api §5.6, 2026-12-08): its CI steps', then its scanned
    config files', at most MAX_SCENARIOS, no two alike, each name once."""
    ci = [s for file in _ci_files(directory) for s in _from_ci(directory, file)]
    named = {s["params_file"] for s in ci if s["params_file"] is not None}
    profiles = {s["workflow_profile"] for s in ci if s["workflow_profile"] is not None}
    found: list[dict[str, Any]] = []
    seen: set[tuple[Any, ...]] = set()
    names: dict[str, int] = {}
    for one in [*ci, *_scanned(directory, named, profiles)]:
        keys = ("workdir", "main_script", "params_file", "workflow_profile")
        key = (*(one[k] for k in keys), tuple(one["targets"]))
        if key in seen:
            continue
        seen.add(key)
        count = names[one["name"]] = names.get(one["name"], 0) + 1
        if count > 1:
            one["name"] = f"{one['name']} ({count})"
        found.append(one)
        if len(found) >= MAX_SCENARIOS:
            break
    return found


def software_of(directory: Path) -> list[str] | None:
    """The software `.snakemake-workflow-catalog.yml` says the pipeline works with
    (`usage.software-stack-deployment`, each `true`), in SOFTWARE's order; None without the
    file or the key, or when it cannot be read."""
    try:
        text = _read(directory, ".snakemake-workflow-catalog.yml", cap=MAX_CATALOG_FILE)
        value = None if text is None else load_yaml(text)
    except (Unreadable, UnicodeDecodeError, RecursionError, ValueError, TypeError, yaml.YAMLError):
        return None
    usage = value.get("usage") if isinstance(value, dict) else None
    stack = usage.get("software-stack-deployment") if isinstance(usage, dict) else None
    if not isinstance(stack, dict):
        return None
    return [name for name in SOFTWARE if stack.get(name) is True]

"""Introspect the installed Snakemake stack and write a JSON fact sheet.

Run (from the repo root):
  uv run --no-project --with snakemake --with snakemake-executor-plugin-slurm \
    --with snakemake-storage-plugin-s3 --with snakemake-storage-plugin-http \
    --with snakemake-storage-plugin-zenodo --with snakemake-storage-plugin-fs \
    python spikes/engine-stack/introspect_smk.py [out.json]

Sections of the sheet:
  versions       installed versions of every snakemake* distribution
  requires       Requires-Dist of snakemake and of each plugin (importlib.metadata)
  cli            every option of snakemake's own parser, plugin options included
  plugins        each plugin's settings dataclass fields (PluginBase.get_settings_info)
  slurm_resources  every job resource name the SLURM plugin reads, with file:line (ast scan)
"""

from __future__ import annotations

import argparse
import ast
import dataclasses
import importlib.metadata as md
import json
import sys
from pathlib import Path

from snakemake import cli
from snakemake_interface_executor_plugins.registry import ExecutorPluginRegistry
from snakemake_interface_storage_plugins.registry import StoragePluginRegistry


def jsonable(v):
    if v is None or isinstance(v, (bool, int, float, str)):
        return v
    if isinstance(v, (list, tuple, set, frozenset)):
        return [jsonable(x) for x in v]
    if isinstance(v, dict):
        return {str(k): jsonable(x) for k, x in v.items()}
    if isinstance(v, type):
        return v.__name__
    if dataclasses.is_dataclass(v):
        return repr(v)
    return repr(v)


def versions() -> dict:
    out = {}
    for d in md.distributions():
        name = d.metadata["Name"]
        if name and "snakemake" in name.lower():
            out[name] = d.version
    return dict(sorted(out.items()))


def requires() -> dict:
    out = {}
    for name in versions():
        reqs = md.requires(name) or []
        # keep only snakemake* requirements, plus python and the pins that matter
        out[name] = {
            "python": md.metadata(name).get("Requires-Python"),
            "snakemake_family": sorted(r for r in reqs if "snakemake" in r.lower()),
        }
    return out


def cli_options() -> list[dict]:
    parser = cli.get_argument_parser()
    group_of = {}
    for g in parser._action_groups:
        for a in g._group_actions:
            group_of[id(a)] = g.title
    rows = []
    for a in parser._actions:
        if not a.option_strings:
            continue
        rows.append(
            {
                "flags": a.option_strings,
                "profile_key": next(
                    (o.lstrip("-") for o in a.option_strings if o.startswith("--")),
                    a.option_strings[0].lstrip("-"),
                ),
                "dest": a.dest,
                "group": group_of.get(id(a)),
                "action": type(a).__name__,
                "nargs": a.nargs,
                "type": getattr(a.type, "__name__", repr(a.type)) if a.type else None,
                "default": None
                if a.default is argparse.SUPPRESS or a.default is dataclasses.MISSING
                else jsonable(a.default),  # plugin options: real default is in `plugins`
                "choices": jsonable(list(a.choices)) if a.choices else None,
                "env_var": getattr(a, "env_var", None),
                "required": bool(a.required),
                "help": (a.help or "")[:200],
            }
        )
    return rows


def plugin_settings() -> dict:
    out = {"executor": {}, "storage": {}}
    for kind, reg in (("executor", ExecutorPluginRegistry()), ("storage", StoragePluginRegistry())):
        for name, plugin in sorted(reg.plugins.items()):
            info = plugin.get_settings_info()
            if plugin.settings_cls is not None:
                ftypes = {f.name: str(f.type) for f in dataclasses.fields(plugin.settings_cls)}
                for row in info:
                    row["field_type"] = ftypes[row["name"]]
            out[kind][name] = {
                "cli_prefix": plugin.cli_prefix,
                "settings_class": plugin.settings_cls.__name__ if plugin.settings_cls else None,
                "settings": jsonable(info),
            }
            if kind == "storage":
                out[kind][name]["query_validity_cls"] = getattr(
                    getattr(plugin, "storage_provider", None), "__name__", None
                )
    return out


class ResourceScan(ast.NodeVisitor):
    """Find <expr>.resources.get("x"), <expr>.resources.x, getattr(<expr>.resources, "x")."""

    def __init__(self, path: Path, root: Path):
        self.rel = str(path.relative_to(root))
        self.hits: list[tuple[str, str, int]] = []

    @staticmethod
    def _is_resources(node) -> bool:
        return isinstance(node, ast.Attribute) and node.attr == "resources"

    def visit_Call(self, node: ast.Call):
        f = node.func
        if (
            isinstance(f, ast.Attribute)
            and f.attr == "get"
            and self._is_resources(f.value)
            and node.args
            and isinstance(node.args[0], ast.Constant)
            and isinstance(node.args[0].value, str)
        ):
            self.hits.append((node.args[0].value, self.rel, node.lineno))
        if (
            isinstance(f, ast.Name)
            and f.id == "getattr"
            and len(node.args) >= 2
            and self._is_resources(node.args[0])
            and isinstance(node.args[1], ast.Constant)
        ):
            self.hits.append((node.args[1].value, self.rel, node.lineno))
        self.generic_visit(node)

    def visit_Attribute(self, node: ast.Attribute):
        if self._is_resources(node.value):
            self.hits.append((node.attr, self.rel, node.lineno))
        self.generic_visit(node)


def slurm_resources() -> dict:
    import snakemake_executor_plugin_slurm as s
    import snakemake_executor_plugin_slurm_jobstep as j

    by_name: dict[str, list[str]] = {}
    for mod in (s, j):
        root = Path(mod.__file__).parent
        for py in sorted(root.rglob("*.py")):
            sc = ResourceScan(py, root.parent)
            sc.visit(ast.parse(py.read_text()))
            for name, rel, line in sc.hits:
                if name in {"get", "items", "keys"}:
                    continue
                by_name.setdefault(name, []).append(f"{rel}:{line}")
    return {k: sorted(set(v)) for k, v in sorted(by_name.items())}


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "spikes/engine-stack/smk-stack.json")
    sheet = {
        "python": sys.version.split()[0],
        "versions": versions(),
        "requires": requires(),
        "cli": cli_options(),
        "plugins": plugin_settings(),
        "slurm_resources": slurm_resources(),
    }
    out.write_text(json.dumps(sheet, indent=1, sort_keys=False) + "\n")
    print(f"wrote {out}: {len(sheet['cli'])} cli options, "
          f"{sum(len(v['settings']) for k in sheet['plugins'].values() for v in k.values())} plugin settings, "
          f"{len(sheet['slurm_resources'])} slurm resource names")


if __name__ == "__main__":
    main()

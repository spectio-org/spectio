#!/usr/bin/env python3
"""Aggregated `spectio check` report over the corpus and a catalog list (G4, cli §7).

    python3 tools/corpus/check_report.py [--catalog FILE] [--cache DIR] [--limit N] [--out FILE]

Entries come from `tests/pipelines/real/corpus.yaml` (`nfcore`, `snakemake_catalog`) and from an
optional catalog file: one `owner/repo[@rev] [path/to/entry]` per line (`--main-script` of
`spectio check`), `#` for comments (nf-core pipelines, the
Snakemake workflow catalog; the lists themselves are fetched by the caller). Each entry is cloned
shallow into the cache directory once and read in place by `spectio.check.check`, which launches
nothing. The report is a Markdown page: counts per verdict, the reasons behind `overlay` and
`unsupported`, and the share that is ready with no overlay.
"""

import argparse
import collections
import datetime
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[2]
CORPUS = ROOT / "tests/pipelines/real/corpus.yaml"
OUT = ROOT / "docs/progress/check-report.md"
VERDICTS = ("ready", "overlay", "unsupported")

Entry = dict[str, Any]
Checker = Callable[[Entry, Path], dict[str, Any]]


def corpus_entries(path: Path = CORPUS) -> list[Entry]:
    data = yaml.safe_load(path.read_text())
    out = [
        {"location": f"nf-core/{p['name']}", "rev": str(p["version"]), "source": "corpus"}
        for p in data.get("nfcore", [])
    ]
    out += [
        {"location": p["repo"], "rev": str(p["tag"]), "source": "corpus"}
        for p in data.get("snakemake_catalog", [])
    ]
    return out


def catalog_entries(path: Path) -> list[Entry]:
    out = []
    for line in path.read_text().splitlines():
        line = line.split("#", 1)[0].strip()
        if line:
            fields = line.split()  # `owner/repo[@rev] [path/to/entry]` (cli §7.1)
            location, _, rev = fields[0].partition("@")
            entry = {"location": location, "rev": rev or None, "source": "catalog"}
            if len(fields) > 1:
                entry["main_script"] = fields[1]
            out.append(entry)
    return out


def merge(*lists: list[Entry]) -> list[Entry]:
    """The entries in order, the first one winning for a `(location, rev)` seen twice; a later
    duplicate still supplies its entry script when the first has none."""
    seen: dict[tuple[str, str | None], Entry] = {}
    out = []
    for entry in (e for entries in lists for e in entries):
        key = (entry["location"], entry["rev"])
        if key in seen:
            if not seen[key].get("main_script") and entry.get("main_script"):
                seen[key]["main_script"] = entry["main_script"]
            continue
        seen[key] = entry
        out.append(entry)
    return out


def check_entry(entry: Entry, cache: Path) -> dict[str, Any]:
    """The `spectio check` report of one entry, cloned into `cache` on first use. A failure to
    fetch gives `{"verdict": "error", "error": …}`, so one bad entry does not stop the run."""
    from spectio.check import check, fetch  # imported here: the tests inject a checker instead

    slug = f"{entry['location']}@{entry['rev'] or 'default'}".replace("/", "__")
    dest = cache / slug
    root = dest / "pipeline"
    try:
        if not root.is_dir():
            dest.mkdir(parents=True, exist_ok=True)
            fetch(entry["location"], entry["rev"], dest)
        return check(root, main_script=entry.get("main_script"))
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        return {"verdict": "error", "error": str(getattr(exc, "stderr", None) or exc).strip()[:200]}


def run(entries: list[Entry], cache: Path, checker: Checker = check_entry) -> list[dict[str, Any]]:
    return [{**e, "report": checker(e, cache)} for e in entries]


def _cell(text: str) -> str:
    return text.replace("|", "\\|").replace("\n", " ")


def render(results: list[dict[str, Any]], today: str) -> str:
    verdict = [r["report"]["verdict"] for r in results]
    count = collections.Counter(verdict)
    checked = len(results) - count["error"]
    share = (
        f"{100 * count['ready'] / checked:.0f} % ({count['ready']} of {checked})"
        if checked
        else "n/a"
    )
    out = [
        "# `spectio check` over the corpus and the catalogs",
        "",
        f"Generated {today} by `tools/corpus/check_report.py` ([cli §7](../specs/cli-and-shared-libraries.md#7-spectio-check-a-static-capability-report-t11-2026-12-15)). "
        "Text patterns, not an engine parse: a `ready` verdict is a static reading, not a run.",
        "",
        f"**Ready with no overlay: {share}.**",
        "",
        "| Verdict | Pipelines |",
        "|---|---|",
        *(f"| {v} | {count[v]} |" for v in VERDICTS),
        *([f"| not fetched | {count['error']} |"] if count["error"] else []),
        "",
    ]
    for key, title in (("overlay", "Overlay needed"), ("unsupported", "Unsupported")):
        reasons: dict[str, list[str]] = collections.defaultdict(list)
        for r in results:
            rep = r["report"]
            for item in rep.get(key, []):
                text = item if isinstance(item, str) else f"{item['what']} ({item['why']})"
                reasons[text].append(r["location"])
        if reasons:
            out += [f"## {title}, by reason", "", "| Reason | Count | Pipelines |", "|---|---|---|"]
            for text, who in sorted(reasons.items(), key=lambda kv: (-len(kv[1]), kv[0])):
                out.append(f"| {_cell(text)} | {len(who)} | {_cell(', '.join(sorted(who)))} |")
            top, who = max(reasons.items(), key=lambda kv: (len(kv[1]), kv[0]))
            out += ["", f"Most common: {_cell(top)}, {len(who)} of {len(results)} pipelines.", ""]
    out += [
        "## Per pipeline",
        "",
        "| Pipeline | Rev | Source | Engine | Verdict |",
        "|---|---|---|---|---|",
    ]
    for r in results:
        rep = r["report"]
        engine = rep.get("engine") or "-"
        v = rep["verdict"] if rep["verdict"] != "error" else f"not fetched: {rep['error']}"
        out.append(
            f"| {r['location']} | {r['rev'] or '-'} | {r['source']} | {engine} | {_cell(v)} |"
        )
    return "\n".join(out) + "\n"


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--corpus", type=Path, default=CORPUS)
    p.add_argument("--catalog", type=Path, help="owner/repo[@rev] per line")
    p.add_argument("--cache", type=Path, default=Path("/tmp/spectio-check-report-cache"))
    p.add_argument("--limit", type=int, help="check the first N entries only")
    p.add_argument("--out", type=Path, default=OUT)
    args = p.parse_args(argv)
    lists = [corpus_entries(args.corpus)]
    if args.catalog:
        lists.append(catalog_entries(args.catalog))
    entries = merge(*lists)[: args.limit]
    args.cache.mkdir(parents=True, exist_ok=True)
    results = run(entries, args.cache)
    today = datetime.date.today().isoformat()
    args.out.write_text(render(results, today))
    print(f"{args.out}: {len(results)} pipelines", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())

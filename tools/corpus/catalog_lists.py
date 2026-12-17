#!/usr/bin/env python3
"""Catalog files for `check_report.py --catalog` (G4): one `owner/repo@rev` per line.

    python3 tools/corpus/catalog_lists.py nfcore --out nfcore.txt
    python3 tools/corpus/catalog_lists.py snakemake --out snakemake.txt [--top 60]   # --top 0: every one

- nf-core: https://nf-co.re/pipelines.json, `remote_workflows[].releases[]`. Archived pipelines and
  pipelines with no release other than `dev` are left out; the rev is the newest release by date.
- Snakemake: https://raw.githubusercontent.com/snakemake/snakemake-workflow-catalog/main/data.json
  (the file behind the catalog site), a list of workflows. Kept: `standardized` ones with a
  `latest_release`, the `--top` most starred (the catalog lists thousands of repos, most unreleased);
  `--top 0` keeps every one of them.
"""

import argparse
import json
import sys
import urllib.request
from pathlib import Path

NFCORE_URL = "https://nf-co.re/pipelines.json"
SNAKEMAKE_URL = "https://raw.githubusercontent.com/snakemake/snakemake-workflow-catalog/main/data.json"


def nfcore_lines(data: dict) -> list[str]:
    out = []
    for w in data["remote_workflows"]:
        releases = [r for r in w["releases"] if r["tag_name"] != "dev"]
        if w["archived"] or not releases:
            continue
        newest = max(releases, key=lambda r: r["published_at"])
        out.append(f"{w['full_name']}@{newest['tag_name']}")
    return sorted(out)


def snakemake_lines(data: list[dict], top: int = 60) -> list[str]:
    kept = [w for w in data if w["standardized"] and w["latest_release"]]
    kept.sort(key=lambda w: (-int(w["stargazers_count"]), w["full_name"]))
    return [f"{w['full_name']}@{w['latest_release']}" for w in (kept[:top] if top else kept)]


def _get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "curl/8"})  # nf-co.re answers 403 to the default agent
    with urllib.request.urlopen(req, timeout=120) as resp:  # noqa: S310 (fixed https URLs)
        return resp.read()


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("catalog", choices=("nfcore", "snakemake"))
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--top", type=int, default=60, help="snakemake: how many most-starred workflows to keep; 0 keeps every standardized, released one")
    args = p.parse_args(argv)
    if args.catalog == "nfcore":
        lines = nfcore_lines(json.loads(_get(NFCORE_URL)))
    else:
        lines = snakemake_lines(json.loads(_get(SNAKEMAKE_URL)), args.top)
    args.out.write_text("\n".join(lines) + "\n")
    print(f"{args.out}: {len(lines)} pipelines", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())

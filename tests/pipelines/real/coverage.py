#!/usr/bin/env python3
"""What the run page of each green pipeline can show, from a copy of the server's database.

  python3 tests/pipelines/real/coverage.py <db> [--names greens.json] [--json]

For the latest succeeded run of each green whole pipeline (`greens.py`, or `--names`: the JSON of
`greens.py --names`), per engine: how many have each item, and the pipelines that miss it. The
database is opened read-only and never written; give it a copy, not a live server's file.
"""

import argparse
import json
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from greens import greens  # noqa: E402

ENGINES = ("nextflow", "snakemake")
_RUNS = """
SELECT r.id, w.engine, w.location, v."commit", r.engine_version, r.results_dir
FROM runs r
JOIN workflow_versions v ON v.id = r.workflow_version_id
JOIN workflows w ON w.id = v.workflow_id
WHERE r.state = 'succeeded' AND r.deleted_at IS NULL AND (r.target IS NULL OR r.target = 'null')
ORDER BY r.created_at, r.id
"""
_STAGES = "SELECT 1 FROM run_stages WHERE run_id = ?"
_TASKS = "SELECT 1 FROM tasks WHERE run_id = ?"
_OUTSIDE = "SELECT 1 FROM tasks WHERE run_id = ? AND stage_id IS NULL"
_RESOURCES = """
SELECT 1 FROM attempts a JOIN tasks t ON t.id = a.task_id
WHERE t.run_id = ? AND a.resources IS NOT NULL AND a.resources NOT IN ('null', '{}')
"""
_INPUTS = "SELECT content FROM run_inputs WHERE run_id = ? AND kind = ? ORDER BY version DESC"


def _key(location: str) -> str:
    """`owner/repository` of a workflow's location, lower case."""
    path = location.rstrip("/").removesuffix(".git")
    return "/".join(path.split("/")[-2:]).lower()


def _any(conn: sqlite3.Connection, query: str, run_id: str) -> bool:
    return conn.execute(query + " LIMIT 1", (run_id,)).fetchone() is not None


def _content(conn: sqlite3.Connection, run_id: str, kind: str) -> dict:
    found = conn.execute(_INPUTS + " LIMIT 1", (run_id, kind)).fetchone()
    value = json.loads(found[0]) if found and found[0] else None
    return value if isinstance(value, dict) else {}


def _items(conn: sqlite3.Connection, run: tuple) -> dict[str, bool]:
    run_id, _, _, commit, version, results = run
    tasks = _any(conn, _TASKS, run_id)
    stages = _any(conn, _STAGES, run_id)
    used = _content(conn, run_id, "params") or _content(conn, run_id, "params_resolved").get(
        "values"
    )
    return {
        "tasks": tasks,
        "stages": stages,
        "all tasks in a stage": tasks and stages and not _any(conn, _OUTSIDE, run_id),
        "parameters used": bool(used),
        "commit": bool(commit),
        "engine version": bool(version),
        "resources": _any(conn, _RESOURCES, run_id),
        "results": bool(results),
    }


def coverage(db: Path, names: dict[str, list[str]]) -> dict[str, dict]:
    """Per engine: `pipelines` (green, with a succeeded run here), `no run` (names without one),
    and for each item how many have it and the names that miss it."""
    conn = sqlite3.connect(f"{db.resolve().as_uri()}?mode=ro", uri=True)
    try:
        latest: dict[str, dict[str, tuple]] = {e: {} for e in ENGINES}
        for run in conn.execute(_RUNS):
            if run[1] in latest:
                latest[run[1]][_key(run[2])] = run
        found: dict[str, dict] = {}
        for engine in ENGINES:
            runs: dict[str, tuple[str, tuple]] = {}  # by run ID: two names may mean one
            no_run = []
            # a name with no owner (an old history row) is matched on the repository
            for name in sorted(names.get(engine, []), key=lambda n: "/" not in n):
                want = name.lower()
                hits = [
                    r
                    for k, r in latest[engine].items()
                    if k == want or ("/" not in want and k.split("/")[-1] == want)
                ]
                if not hits:
                    no_run.append(name)
                    continue
                run = max(hits, key=lambda r: r[0])
                runs.setdefault(run[0], (name, run))
            rows = [(name, _items(conn, run)) for name, run in runs.values()]
            items = list(rows[0][1]) if rows else []
            found[engine] = {
                "pipelines": len(rows),
                "no run": sorted(no_run),
                "items": {
                    i: {
                        "have": sum(have[i] for _, have in rows),
                        "missing": sorted(n for n, have in rows if not have[i]),
                    }
                    for i in items
                },
            }
        return found
    finally:
        conn.close()


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("db", type=Path)
    parser.add_argument("--names", type=Path, help="the JSON of `greens.py --names`")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    names = json.loads(args.names.read_text()) if args.names else greens()
    found = coverage(args.db, names)
    if args.json:
        print(json.dumps(found, indent=1))
        return
    for engine, one in found.items():
        print(f"{engine}: {one['pipelines']} pipelines")
        if one["no run"]:
            print(f"  no succeeded run here: {', '.join(one['no run'])}")
        for item, count in one["items"].items():
            print(f"  {item}: {count['have']}/{one['pipelines']}")
            if count["missing"]:
                print(f"    missing: {', '.join(count['missing'])}")


if __name__ == "__main__":
    main()

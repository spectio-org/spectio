#!/usr/bin/env python3
"""What the run page of each green pipeline can show, from a copy of the server's database.

  python3 tests/pipelines/real/coverage.py <db> [--names greens.json] [--since before.json] [--json]
  uv run -q --locked python tests/pipelines/real/coverage.py <db> --api

For the latest succeeded run of each green whole pipeline (`greens.py`, or `--names`: the JSON of
`greens.py --names`), per engine: how many have each item, and the pipelines that miss it. With
`--api` the graph, the provenance (the RO-Crate) and the causes are asked of the server's own
routes, on a throw-away copy of the database, with no port and no run folder; a run is
`complete` when it has every item of `SHOWN`, and each hole is listed with its cause (`--since`,
the `greens.py --names` of an earlier round: only the new greens' holes). The database is opened
read-only and never written; give it a copy, not a live server's file.

`parameters used` is the configuration the engine used (Nextflow sends none yet: only the values
set at launch, counted apart). `meaningful grouping` leaves out the one stage "All steps".
"""

import argparse
import json
import sqlite3
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from greens import greens  # noqa: E402

ENGINES = ("nextflow", "snakemake")
# what a green must show (Thomas, 2026-12-29); `graph` and `provenance` need `--api`
SHOWN = (
    "all tasks in a stage",
    "meaningful grouping",
    "parameters used",
    "commit",
    "graph",
    "results",
    "provenance",
)
# the `not_recorded` item of the run page that says why an item is missing
CAUSE_OF = {
    "stages": "stages",
    "all tasks in a stage": "stages",
    "meaningful grouping": "stages",
    "parameters used": "parameters",
    "commit": "commit",
    "graph": "graph",
    "results": "results",
}
_FILE = (".bed", ".csv", ".fa", ".fasta", ".fastq", ".gff", ".gtf", ".gz", ".json", ".tab",
         ".tsv", ".txt", ".xlsx", ".yaml", ".yml")
_RUNS = """
SELECT r.id, w.engine, w.location, v."commit", r.engine_version, r.results_dir
FROM runs r
JOIN workflow_versions v ON v.id = r.workflow_version_id
JOIN workflows w ON w.id = v.workflow_id
WHERE r.state = 'succeeded' AND r.deleted_at IS NULL AND (r.target IS NULL OR r.target = 'null')
ORDER BY r.created_at, r.id
"""
_STAGES = "SELECT 1 FROM run_stages WHERE run_id = ?"
_GROUPED = "SELECT 1 FROM run_stages WHERE run_id = ? AND name != 'All steps'"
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
    return {
        "tasks": tasks,
        "stages": stages,
        "all tasks in a stage": tasks and stages and not _any(conn, _OUTSIDE, run_id),
        "meaningful grouping": _any(conn, _GROUPED, run_id),
        "parameters used": bool(_content(conn, run_id, "params_resolved").get("values")),
        "launch parameters": bool(_content(conn, run_id, "params")),
        "commit": bool(commit),
        "engine version": bool(version),
        "resources": _any(conn, _RESOURCES, run_id),
        "results": bool(results),
    }


def _names_a_file(value: object) -> bool:
    if isinstance(value, str):
        text = value.lower()
        if text.startswith(("{", "[")):
            try:
                return _names_a_file(json.loads(value))
            except ValueError:
                return False
        return "://" in text or text.endswith(_FILE)
    if isinstance(value, dict):
        return any(map(_names_a_file, value.values()))
    return isinstance(value, list) and any(map(_names_a_file, value))


def _crate_holes(response) -> list[str]:  # type: ignore[no-untyped-def]
    """Why the RO-Crate is not the run's provenance: none when it is well formed and names the
    code (location and commit), the parameters and an input file among them."""
    if response.status_code != 200:
        return [f"HTTP {response.status_code}"]
    nodes = {n["@id"]: n for n in response.json()["@graph"]}
    if len(nodes) != len(response.json()["@graph"]):
        return ["two entities with one @id"]
    action = next((n for n in nodes.values() if n.get("@type") == "CreateAction"), None)
    if action is None or action.get("instrument", {}).get("@id") not in nodes:
        return ["no run or no code"]
    refs = action.get("object", [])
    if any(r["@id"] not in nodes for r in refs):
        return ["a parameter not defined"]
    holes = []
    if "identifier" not in nodes[action["instrument"]["@id"]]:
        holes.append("no commit")
    if not refs:
        holes.append("no parameters")
    elif not any(_names_a_file(nodes[r["@id"]].get("value")) for r in refs):
        holes.append("no input file named")
    return holes


class _Api:
    """The server's routes over a copy of the database: no port, no run folder."""

    def __init__(self, db: Path, folder: Path) -> None:
        from fastapi.testclient import TestClient

        from spectio.config import Settings
        from spectio_server import app as app_mod
        from spectio_server.auth.middleware import cookie_name
        from spectio_server.store.db import DB_FILE, open_db
        from spectio_server.store.writer import Writer

        folder = folder.resolve()
        source = sqlite3.connect(f"{db.resolve().as_uri()}?mode=ro", uri=True)
        for name in ("db", "data", "runs"):
            (folder / name).mkdir(mode=0o700)
        copy = sqlite3.connect(folder / "db" / DB_FILE)
        source.backup(copy)
        source.close()
        copy.close()
        (folder / "db" / DB_FILE).chmod(0o600)
        engine, _ = open_db(folder / "db")
        self.engine, self.writer = engine, Writer(engine)
        settings = Settings(
            data_dir=folder / "data",
            db_dir=folder / "db",
            runs_root=folder / "runs",
            port=8484,
            executor="local",
            server={"features": ["graph_view"]},
        )
        shared, app_mod.shared_host = app_mod.shared_host, lambda: None  # nothing listens
        try:
            app = app_mod.create_app(settings, self.writer, web_dir=folder / "no-web")
        finally:
            app_mod.shared_host = shared
        origin = f"http://127.0.0.1:{settings.port}"
        self.client = TestClient(app, base_url=origin, headers={"Origin": origin})
        self.client.cookies.set(cookie_name(origin[7:]), app.state.sessions.create())

    def close(self) -> None:
        self.writer.close()
        self.engine.dispose()

    def add(self, run_id: str, have: dict[str, bool]) -> dict[str, str]:
        """Add `graph` and `provenance` to `have`; the cause of each item missing."""
        base = f"/api/v1/runs/{run_id}"
        detail = self.client.get(base)
        detail.raise_for_status()
        said = {g["item"]: g["reason"] for g in detail.json()["not_recorded"]}
        graph = self.client.get(f"{base}/graph")
        found = graph.json() if graph.status_code == 200 else {}
        nodes, edges = found.get("nodes") or [], found.get("edges") or []
        have["graph"] = (
            found.get("producer") not in (None, "stages-only")
            and bool(nodes)
            and (bool(edges) or len(nodes) == 1)
        )
        crate = _crate_holes(self.client.get(f"{base}/ro-crate"))
        have["provenance"] = not crate
        causes = {i: said[c] for i, c in CAUSE_OF.items() if not have[i] and c in said}
        if not have["graph"] and "graph" not in causes:
            status = graph.status_code
            causes["graph"] = f"HTTP {status}" if status != 200 else "no edge between its steps"
        if crate:
            causes["provenance"] = ", ".join(crate)
        return causes


def coverage(db: Path, names: dict[str, list[str]], api: bool = False) -> dict[str, dict]:
    """Per engine: `pipelines` (green, with a succeeded run here), `no run` (names without one),
    and for each item how many have it and the names that miss it. With `api`, also `complete`
    (the names with everything in `SHOWN`) and `holes` (name to item to cause)."""
    conn = sqlite3.connect(f"{db.resolve().as_uri()}?mode=ro", uri=True)
    folder = tempfile.TemporaryDirectory() if api else None
    server = None
    try:
        server = _Api(db, Path(folder.name)) if folder else None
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
            rows = []
            holes: dict[str, dict[str, str]] = {}
            for name, run in runs.values():
                have = _items(conn, run)
                if server is not None:
                    causes = server.add(run[0], have)
                    missing = {i: causes.get(i, "no cause recorded") for i in SHOWN if not have[i]}
                    if missing:
                        holes[name] = missing
                rows.append((name, have))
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
            if server is not None:
                found[engine]["complete"] = sorted(n for n, _ in rows if n not in holes)
                found[engine]["holes"] = dict(sorted(holes.items()))
        return found
    finally:
        conn.close()
        if server is not None:
            server.close()
        if folder is not None:
            folder.cleanup()


def report(found: dict[str, dict], since: dict[str, list[str]] | None = None) -> None:
    """Print `found`; of its holes, only those of the greens not in `since`."""
    for engine, one in found.items():
        print(f"{engine}: {one['pipelines']} pipelines")
        if one["no run"]:
            print(f"  no succeeded run here: {', '.join(one['no run'])}")
        for item, count in one["items"].items():
            print(f"  {item}: {count['have']}/{one['pipelines']}")
            if count["missing"] and "holes" not in one:
                print(f"    missing: {', '.join(count['missing'])}")
        if "holes" not in one:
            continue
        print(f"  complete: {len(one['complete'])}/{one['pipelines']}")
        old = set((since or {}).get(engine, []))
        for name, missing in one["holes"].items():
            if name not in old:
                said = "; ".join(f"{item} ({cause})" for item, cause in missing.items())
                print(f"    {name}: {said}")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("db", type=Path)
    parser.add_argument("--names", type=Path, help="the JSON of `greens.py --names`")
    parser.add_argument("--since", type=Path, help="list only the holes of greens not in it")
    parser.add_argument("--api", action="store_true", help="also ask the server's routes")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    names = json.loads(args.names.read_text()) if args.names else greens()
    found = coverage(args.db, names, args.api)
    if args.json:
        print(json.dumps(found, indent=1))
        return
    report(found, json.loads(args.since.read_text()) if args.since else None)


if __name__ == "__main__":
    main()

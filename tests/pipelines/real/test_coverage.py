"""Tests for coverage.py, on a small database."""

import json
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from coverage import coverage  # noqa: E402

SCHEMA = """
CREATE TABLE workflows (id, engine, location);
CREATE TABLE workflow_versions (id, workflow_id, "commit");
CREATE TABLE runs (id, workflow_version_id, state, deleted_at, target, engine_version,
                   results_dir, created_at);
CREATE TABLE run_stages (run_id, name);
CREATE TABLE tasks (id, run_id, stage_id);
CREATE TABLE attempts (task_id, resources);
CREATE TABLE run_inputs (run_id, kind, version, content);
"""


def database(path: Path) -> Path:
    conn = sqlite3.connect(path)
    conn.executescript(SCHEMA)

    def run(n: str, repo: str, at: int, stage: str | None, used: str, state: str = "succeeded"):
        conn.execute("INSERT INTO workflows VALUES (?, 'snakemake', ?)", (n, f"https://h/{repo}.git"))
        conn.execute("INSERT INTO workflow_versions VALUES (?, ?, ?)", (n, n, "abc" if stage else None))
        conn.execute(
            "INSERT INTO runs VALUES (?, ?, ?, NULL, 'null', '9', '/r', ?)", (n, n, state, at)
        )
        conn.execute("INSERT INTO run_stages VALUES (?, ?)", (n, "All steps" if n == "b" else "QC"))
        conn.execute("INSERT INTO tasks VALUES (?, ?, ?)", (n, n, stage))
        conn.execute("INSERT INTO attempts VALUES (?, ?)", (n, '{"cpus": 1}'))
        conn.execute("INSERT INTO run_inputs VALUES (?, 'params', 1, '{}')", (n,))
        conn.execute("INSERT INTO run_inputs VALUES (?, 'params_resolved', 1, ?)", (n, used))

    run("old", "Lab/A", 1, None, "{}")
    run("new", "Lab/A", 2, "s1", json.dumps({"values": {"genome": "x"}}))
    run("bad", "Lab/A", 3, None, "{}", state="failed")
    run("b", "lab/b", 1, None, json.dumps({"omitted": "too_large"}))
    conn.commit()
    conn.close()
    return path


def test_the_latest_succeeded_run_of_each_green_pipeline(tmp_path: Path) -> None:
    names = {"nextflow": [], "snakemake": ["lab/a", "a", "lab/b", "lab/none"]}

    found = coverage(database(tmp_path / "db"), names)["snakemake"]

    assert found["pipelines"] == 2  # `a` is `lab/a`
    assert found["no run"] == ["lab/none"]
    assert found["items"]["parameters used"] == {"have": 1, "missing": ["lab/b"]}
    assert found["items"]["all tasks in a stage"] == {"have": 1, "missing": ["lab/b"]}
    assert found["items"]["meaningful grouping"] == {"have": 1, "missing": ["lab/b"]}
    assert found["items"]["commit"]["have"] == 1
    assert found["items"]["resources"]["have"] == 2

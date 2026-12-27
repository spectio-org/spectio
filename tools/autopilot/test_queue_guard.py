"""One malformed queue.d file must not stop the run (lot T17-QUEUE-GUARD, inbox #274).

Run: uv run --with pyyaml --with pytest python -m pytest tools/autopilot/test_queue_guard.py"""
import os
import pathlib
import subprocess
import sys

import pytest
import yaml

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from test_ready import lot, mk  # noqa: E402,F401 (mk is a fixture)

LOTCHECK = pathlib.Path(__file__).with_name("lotcheck.sh")
# The fault of 2026-12-27: an unquoted ": " inside exit_check.
FAULT = """lots:
- id: NEXT
  status: proposed
  brief: lots/next.md
  exit_check: grep -q 'tests: passed' handoff.md
"""


def admitted(id, **kw):
    return {**lot(id, **kw), "status": "admitted"}


def bad_file(repo, text, name="BAD.yaml"):
    (repo.root / ".autopilot/queue.d" / name).write_text(text)


@pytest.mark.parametrize("text", [
    FAULT,
    "- id: X\n",                    # top level is a list
    "lots: {id: X}\n",              # lots is a mapping
    "lots: [X]\n",                  # a lot is a string
    "lots:\n  - track: T1\n",       # a lot without an id
    "when: 2026-13-45\n",           # a date that does not exist
])
def test_a_bad_queue_d_file_is_skipped_and_named(mk, text):
    repo = mk()
    repo.queue([admitted("GOOD")])
    bad_file(repo, text)
    p = repo.run("--auto")
    assert p.returncode == 0, p.stderr
    assert "next ready: GOOD" in p.stdout and "skipped_queue_files=1" in p.stdout.splitlines()[0]
    assert len(p.stderr.strip().splitlines()) == 1 and "BAD.yaml" in p.stderr
    assert repo.run("--lot", "GOOD", "--json").returncode == 0
    assert repo.run("--mark", "GOOD", "--status", "running").returncode == 0
    assert repo.state()["GOOD"]["status"] == "running"


def test_no_skip_count_when_nothing_is_skipped(mk):
    repo = mk()
    repo.queue([admitted("GOOD")])
    p = repo.run("--auto")
    assert "skipped" not in p.stdout and p.stderr == ""


@pytest.mark.parametrize("path", [".autopilot/queue.yaml", "docs/playbooks/pipeline.yaml"])
def test_a_bad_queue_yaml_or_pipeline_still_fails(mk, path):
    repo = mk()
    (repo.root / path).write_text(FAULT)
    assert repo.run("--auto").returncode not in (0, 3)


def lotcheck(tmp_path, text):
    """The successors lines of lotcheck.sh for lot A1, whose queue file holds `text`."""
    wt = tmp_path / "wt"
    (wt / ".autopilot/queue.d").mkdir(parents=True)
    (wt / ".autopilot/queue.d/A1.yaml").write_text(text)
    p = subprocess.run(["bash", str(LOTCHECK), "A1", str(wt), "/dev/null"], capture_output=True, text=True,
                       env={"PATH": os.environ["PATH"], "HOME": str(pathlib.Path.home()),
                            "AUTOPILOT_READY": "true", "SPECTIO_BRIEFS": str(tmp_path / "briefs")})
    return [ln for ln in p.stdout.splitlines() if ln.startswith("FAIL successors:")]


def successor(**kw):
    return yaml.safe_dump({"lots": [{"id": "NEXT", "status": "proposed", "track": "T1", "brief": "lots/next.md",
                                     "exit_check": "true", **kw}]})


@pytest.mark.parametrize("text,reason", [
    (FAULT, "does not parse"),
    (successor(needs=["cluster", "G4-ENV-PREFIX-JOBS"]), "G4-ENV-PREFIX-JOBS"),
    (successor(needs="cluster"), "needs"),
    (successor(status="admitted"), "status"),
    (successor(brief=""), "brief"),
    (successor(exit_check=None), "exit_check"),
    ("lots:\n  - status: proposed\n", "id"),
])
def test_lotcheck_fails_a_faulty_successor(tmp_path, text, reason):
    lines = lotcheck(tmp_path, text)
    assert len(lines) == 1 and reason in lines[0], lines


@pytest.mark.parametrize("text", [successor(needs=["cluster", "box", "k8s", "vpn", "thomas"]), successor(), "lots: []\n"])
def test_lotcheck_passes_a_valid_or_empty_file(tmp_path, text):
    assert lotcheck(tmp_path, text) == []


def test_a_lot_without_a_track_is_refused(mk, tmp_path):
    bare = {k: v for k, v in admitted("BARE").items() if k != "track"}
    for track in ({}, {"track": " "}, {"track": 3}):
        lines = lotcheck(tmp_path / str(len(str(track))), yaml.safe_dump(
            {"lots": [{**bare, **track, "status": "proposed"}]}))
        assert len(lines) == 1 and "BARE: no track" in lines[0], lines
    repo = mk()
    repo.queue([admitted("GOOD")])
    bad_file(repo, yaml.safe_dump({"lots": [bare]}))
    p = repo.run("--auto", "--dry-run")
    assert p.returncode == 0, p.stderr
    assert "GOOD" in p.stdout and "skipped_queue_files=1" in p.stdout.splitlines()[0]
    assert "BAD.yaml: BARE: no track" in p.stderr

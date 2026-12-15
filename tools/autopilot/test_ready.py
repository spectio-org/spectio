"""Tests for ready.py. Run: uv run --with pyyaml --with pytest python -m pytest tools/autopilot/test_ready.py"""
import json
import os
import pathlib
import socket
import subprocess
import sys

import pytest
import yaml

SCRIPT = pathlib.Path(__file__).with_name("ready.py")
HOST = socket.gethostname()


def lot(id, track="T1", **kw):
    return {"id": id, "kind": "lot", "track": track, "goal": "G1", "brief": f"lots/{id}.md", "route": "sonnet",
            "exit_check": "true", **kw}


class Repo:
    """A mini repository: pipeline.yaml with one legacy W5 step and the given W6 lots, state, inbox, queue files."""

    def __init__(self, tmp_path, lots=(), state=None, inbox="", w6=True):
        self.root = tmp_path / "repo"
        self.locks = tmp_path / "locks"
        for d in ("docs/playbooks", "docs/reviews", ".autopilot/queue.d"):
            (self.root / d).mkdir(parents=True)
        waves = [{"id": "W5", "steps": [{"id": "S1", "kind": "review", "writes": ["docs/specs/*.md"]}]}]
        if w6:
            waves.append({"id": "W6", "depends_on": ["W5"], "steps": list(lots)})
        (self.root / "docs/playbooks/pipeline.yaml").write_text(
            yaml.safe_dump({"version": 1, "defaults": {"retries": 2, "max_parallel": 4}, "waves": waves}))
        steps = {"S1": {"wave": "W5", "status": "pending", "attempts": 0}, **(state or {})}
        (self.root / ".autopilot/state.json").write_text(json.dumps({"steps": steps}))
        self.inbox(inbox)
        self.env = {**os.environ, "AUTOPILOT_ROOT": str(self.root), "AUTOPILOT_LOCKS": str(self.locks),
                    "AUTOPILOT_TODAY": "2026-12-15", "AUTOPILOT_VPN": "up", "AUTOPILOT_K8S": "up",
                    "SPECTIO_BRIEFS": str(tmp_path / "briefs")}
        self.tmp = tmp_path

    def inbox(self, text):
        (self.root / "docs/reviews/inbox.md").write_text(text)

    def queue(self, lots, name="queue.yaml"):
        f = self.root / ".autopilot" / name
        f.write_text(yaml.safe_dump({"lots": lots}))

    def run(self, *args, **env):
        p = subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True, cwd=self.tmp,
                           env={**self.env, **env})
        return p

    def auto(self, *args, **env):
        p = self.run("--auto", "--json", *args, **env)
        return p.returncode, json.loads(p.stdout)

    def blocked(self, **env):
        _, out = self.auto("--slots", "9", **env)
        return {b["id"]: b["reasons"] for b in out["blocked"]}

    def ids(self, key="batch", *args, **env):
        return [x["id"] for x in self.auto(*args, **env)[1][key]]

    def state(self):
        return json.loads((self.root / ".autopilot/state.json").read_text())["steps"]


@pytest.fixture
def mk(tmp_path):
    return lambda *lots, **kw: Repo(tmp_path, lots, **kw)


# --- gates ---------------------------------------------------------------------------------------

@pytest.mark.parametrize("inbox,open_", [
    ("cluster_ok: 2026-12-10 → 2026-12-20\n", True),
    ("cluster_ok: 2026-12-10 -> 2026-12-20\n", True),
    ("- cluster_ok: 2026-12-15 → 2026-12-15\n", True),        # a one-day span, in a list item
    ("cluster_ok: 2026-12-16 → 2027-01-12\n", False),         # starts tomorrow
    ("cluster_ok: 2026-11-01 → 2026-12-14\n", False),         # ended yesterday
    ("nothing here\n", False),
    ("see the cluster_ok: 2026-12-10 → 2026-12-20 line\n", False),  # prose, not an inbox line
])
def test_cluster_gate_span(mk, inbox, open_):
    r = mk(lot("C", needs=["cluster"]), inbox=inbox)
    if open_:
        assert r.ids() == ["C"]
    else:
        assert r.blocked()["C"] == ["cluster: no cluster_ok span covers 2026-12-15"]


def test_cluster_gate_needs_vpn(mk):
    r = mk(lot("C", needs=["cluster"]), inbox="cluster_ok: 2026-12-10 → 2026-12-20\n")
    assert r.blocked(AUTOPILOT_VPN="down")["C"] == ["vpn: down"]


def test_box_gate(mk):
    r = mk(lot("B", needs=["box"]))
    assert r.ids() == ["B"]
    r.locks.mkdir()
    (r.locks / "box").write_text("busy")
    assert "box: busy" in r.blocked()["B"][0]
    (r.locks / "box").unlink()
    assert r.blocked(AUTOPILOT_VPN="down")["B"] == ["vpn: down"]


@pytest.mark.parametrize("need,var", [("k8s", "AUTOPILOT_K8S"), ("vpn", "AUTOPILOT_VPN")])
def test_env_probes(mk, need, var):
    r = mk(lot("L", needs=[need]))
    assert r.ids() == ["L"]
    assert r.blocked(**{var: "down"})["L"] == [f"{'k8s: cluster unreachable' if need == 'k8s' else 'vpn: down'}"]


def test_thomas_gate(mk):
    r = mk(lot("BUILD", needs=["thomas"], depends_on=["BOARD"]), state={"BOARD": {"status": "done"}})
    assert "thomas" in r.blocked()["BUILD"][0]
    r.inbox("board chosen: SOMETHING-ELSE\n")
    assert "BUILD" in r.blocked()
    r.inbox("- board chosen: BOARD\n")       # the board lot it depends on
    assert r.ids() == ["BUILD"]
    r.inbox("board chosen: BUILD\n")         # or the lot itself
    assert r.ids() == ["BUILD"]


def test_manual_track_and_paused_track(mk):
    r = mk(lot("A", "T3"), lot("B", "T4"))
    r.inbox("manual: T3\n")
    assert r.blocked() == {"A": ["track T3: manual"]}
    r.inbox("")
    r.locks.mkdir()
    (r.locks / "paused-T4").write_text("")
    out = r.auto("--slots", "9")[1]
    assert out["paused_tracks"] == ["T4"]
    assert {b["id"]: b["reasons"] for b in out["blocked"]} == {"B": ["track T4: paused"]}


def test_branch_lock_live_vs_stale(mk):
    r = mk(lot("A", branch="lot/A"), lot("B", "T2"))
    r.locks.mkdir()
    live = r.locks / "branch-lot__A"
    live.write_text(f"{os.getpid()} {HOST} 2026-12-15T10:00:00Z")
    assert r.blocked()["A"] == [f"branch lot/A: locked by pid {os.getpid()}"]
    dead = subprocess.Popen([sys.executable, "-c", "pass"])
    dead.wait()
    live.write_text(f"{dead.pid} {HOST} 2026-12-15T10:00:00Z")
    assert r.ids("ready", "--slots", "9") == ["A", "B"]
    live.write_text(f"{os.getpid()} some-other-host 2026-12-15T10:00:00Z")   # cannot tell: live
    assert "A" in r.blocked()


def test_default_branch(mk):
    r = mk(lot("G7-PAGES"))
    assert r.auto()[1]["batch"][0]["branch"] == "lot/G7-PAGES"


# --- lot status, deps, queue ---------------------------------------------------------------------

def test_no_exit_check_is_never_ready(mk):
    r = mk({**lot("A"), "exit_check": ""}, {k: v for k, v in lot("B", "T2").items() if k != "exit_check"})
    assert r.blocked() == {"A": ["no exit_check"], "B": ["no exit_check"]}
    assert r.auto()[0] == 3


def test_deps(mk):
    r = mk(lot("A"), lot("B", "T2", depends_on=["A"]), lot("C", "T3", depends_on=["A", "B"]))
    assert r.ids("ready") == ["A"]
    assert r.blocked()["B"] == ["depends_on A: pending"]
    st = json.loads((r.root / ".autopilot/state.json").read_text())
    st["steps"]["A"] = {"status": "done"}
    (r.root / ".autopilot/state.json").write_text(json.dumps(st))
    assert r.ids("ready") == ["B"]
    assert r.blocked()["C"] == ["depends_on B: pending"]


def test_retries_and_attempts(mk):
    r = mk(lot("A"), lot("B", "T2"), lot("C", "T3"), lot("D", "T4"), lot("E", "T5"),
           state={"A": {"status": "failed", "attempts": 1}, "B": {"status": "failed", "attempts": 2},
                  "C": {"status": "blocked", "attempts": 0}, "D": {"status": "done"},
                  "E": {"status": "running"}})
    assert r.ids("ready") == ["A"]
    assert r.blocked() == {"B": ["failed 2 times (retries=2)"], "C": ["status: blocked"]}
    line = r.auto()[1]["status_line"]
    assert "ready=1 blocked=2 done=1 running=1" in line and line.startswith("AUTOPILOT v2")


def test_queue_proposed_vs_admitted(mk):
    r = mk(lot("P1"))
    r.queue([{**lot("Q1", "T2"), "status": "proposed", "proposed_by": "P1"},
             {**lot("Q2", "T3"), "status": "admitted", "proposed_by": "P1"},
             {**lot("Q3", "T4"), "status": "rejected", "proposed_by": "P1"}])
    r.queue([{**lot("Q4", "T5"), "status": "admitted", "proposed_by": "Q2"}], name="queue.d/Q2.yaml")
    code, out = r.auto("--slots", "9")
    assert [l["id"] for l in out["ready"]] == ["P1", "Q2", "Q4"]          # pipeline first, then queue order
    assert [l["source"] for l in out["ready"]] == ["pipeline", "queue", "queue"]
    assert out["blocked"] == []                                           # proposed and rejected are not listed
    p = r.run("--lot", "Q1", "--json")
    assert p.returncode == 3 and json.loads(p.stdout)["reasons"] == ["queue: proposed"]


def test_missing_queue_files_and_empty_ones(mk):
    r = mk(lot("A"))
    (r.root / ".autopilot/queue.d").rmdir()
    assert r.ids() == ["A"]
    (r.root / ".autopilot/queue.yaml").write_text("")
    assert r.ids() == ["A"]


def test_model_mapping(mk):
    r = mk(lot("A", route="opus"), lot("B", "T2", route="refract-box"), lot("C", "T3", route="sonnet"))
    assert [(l["id"], l["model"]) for l in r.auto("--slots", "9")[1]["ready"]] == [
        ("A", "opus"), ("B", "sonnet"), ("C", "sonnet")]


# --- batch ---------------------------------------------------------------------------------------

def test_slots_distinct_tracks_and_disjoint_writes(mk):
    r = mk(lot("A", "T1", writes=["docs/plans/*.md"]),
           lot("B", "T1", writes=["docs/other/x.md"]),            # same track as A
           lot("C", "T2", writes=["docs/plans/ui-pages.md"]),     # overlaps A
           lot("D", "T3", writes=["docs/plans/**"]),              # overlaps A
           lot("E", "T4", writes=["src/a.py"]),
           lot("F", "T5", writes=["src/a.py.bak"]),               # literal prefix of E: overlap by contract
           lot("G", "T6", writes=["tests/**"]))
    assert r.ids() == ["A", "E"]                                  # default 2 slots
    assert r.ids("batch", "--slots", "9") == ["A", "E", "G"]
    assert r.ids("batch", "--slots", "1") == ["A"]
    assert r.ids("ready", "--slots", "1") == ["A", "B", "C", "D", "E", "F", "G"]
    assert r.ids("batch", "--only", "C,G") == ["C", "G"]


def test_exit_codes_for_batch(mk):
    r = mk(lot("A", needs=["thomas"]))
    assert r.auto()[0] == 3
    r.inbox("board chosen: A\n")
    assert r.auto()[0] == 0


# --- CLI: --dry-run, --lot, --mark ---------------------------------------------------------------

def test_dry_run_table(mk):
    r = mk(lot("OK", "T1"), lot("WAIT", "T2", needs=["cluster"]))
    p = r.run("--auto", "--dry-run")
    lines = p.stdout.splitlines()
    assert p.returncode == 0 and lines[0].startswith("AUTOPILOT v2")
    assert lines[1].split()[:6] == ["id", "track", "goal", "model", "needs", "gates"]
    assert lines[2].split() == ["OK", "T1", "G1", "sonnet", "-", "open"]
    assert lines[3].startswith("WAIT") and "cluster: no cluster_ok span covers 2026-12-15" in lines[3]


def test_lot_exit_codes(mk):
    r = mk(lot("OK"), lot("WAIT", "T2", needs=["thomas"]))
    p = r.run("--lot", "OK", "--json")
    out = json.loads(p.stdout)
    assert p.returncode == 0 and out["ready"] is True and out["reasons"] == [] and out["lot"]["model"] == "sonnet"
    assert out["brief_path"] == str(r.tmp / "briefs/lots/OK.md")
    assert out["handoff_path"] == str(r.tmp / "briefs/handoffs/handoff-OK.md")
    p = r.run("--lot", "WAIT", "--json")
    assert p.returncode == 3 and json.loads(p.stdout)["ready"] is False and json.loads(p.stdout)["reasons"]
    assert r.run("--lot", "NOPE", "--json").returncode == 2


def test_mark_transitions(mk):
    r = mk(lot("A"))
    r.queue([{**lot("Q", "T2"), "status": "admitted", "proposed_by": "A"}])
    p = r.run("--mark", "A", "--status", "running", "--note", "go")
    entry = json.loads(p.stdout)["A"]
    assert p.returncode == 0 and entry["wave"] == "W6" and entry["status"] == "running"
    assert entry["started_at"] and entry["attempts"] == 0 and entry["notes"] == "go"
    r.run("--mark", "A", "--status", "failed", "--note", "exit_check")
    r.run("--mark", "A", "--status", "failed", "--note", "again")
    assert r.state()["A"]["attempts"] == 2 and r.state()["A"]["notes"] == "again"
    assert "A" in r.blocked()                                     # retries exhausted
    r.run("--mark", "A", "--status", "done", "--note", "ok")
    assert r.state()["A"]["finished_at"] and r.state()["A"]["status"] == "done"
    assert r.state()["S1"]["status"] == "pending"                 # other entries untouched
    q = json.loads(r.run("--mark", "Q", "--status", "done").stdout)["Q"]
    assert q["wave"] == "queue" and r.run("--mark", "NOPE", "--status", "done").returncode == 2


def test_mark_creates_state_file(mk):
    r = mk(lot("A"))
    (r.root / ".autopilot/state.json").unlink()
    assert r.run("--mark", "A", "--status", "done").returncode == 0
    assert r.state()["A"]["status"] == "done"


# --- legacy mode ---------------------------------------------------------------------------------

def test_legacy_output_without_w6(mk):
    r = mk(w6=False)
    p = r.run()
    assert p.returncode == 0
    assert p.stdout == ("AUTOPILOT  wave=W5  done=0/1  running=0  failed=0  blocked=0  waiting_human=0\n"
                        "next ready: S1\n")


def test_legacy_ignores_lots_and_tolerates_missing_state(mk):
    r = mk(lot("A"), lot("B", "T2"))                              # W6 lots have no state entries
    p = r.run()
    assert p.returncode == 0 and "next ready: S1" in p.stdout and "A" not in p.stdout.replace("AUTOPILOT", "")
    assert json.loads(r.run("--json").stdout)["batch"][0]["id"] == "S1"
    # a pipeline of lots only: the legacy tick has nothing to do
    st = json.loads((r.root / ".autopilot/state.json").read_text())
    st["steps"]["S1"]["status"] = "done"
    (r.root / ".autopilot/state.json").write_text(json.dumps(st))
    p = r.run()
    assert p.returncode == 3 and p.stdout.splitlines()[1] == "next ready: none"

#!/usr/bin/env python3
"""Compute the autopilot's next batch from docs/playbooks/pipeline.yaml and .autopilot/state.json.

Usage:
  python3 tools/autopilot/ready.py [--until STEP_OR_WAVE] [--only ID,ID] [--max-parallel N] [--json]

Prints the AUTOPILOT status line and the ready batch. Exit code 0 when something is ready,
3 when nothing is ready (done, waiting on a human, or blocked). Deterministic, so the
orchestrator never has to work out dependencies by reasoning.

Autopilot v2 (docs/research/autopilot-v2-2026-12-15.md, contract briefs/t17-interfaces.md) adds lots
(`kind: lot` pipeline steps and admitted `.autopilot/queue*.yaml` entries), selected by gates:
  ready.py --auto [--json | --dry-run] [--slots N] [--only ID,ID]
  ready.py --lot ID --json          exit 0 ready, 3 not ready, 2 unknown
  ready.py --mark ID --status S [--note TEXT]
  ready.py --check-queue FILE       exit 1 and one reason line when a lot's successor file is faulty
Env overrides: AUTOPILOT_ROOT, AUTOPILOT_LOCKS, AUTOPILOT_TODAY, AUTOPILOT_K8S=up|down,
AUTOPILOT_VPN=up|down, SPECTIO_BRIEFS. Without --auto/--lot/--mark the legacy behaviour is unchanged
and `kind: lot` steps are ignored.
"""
from __future__ import annotations

import argparse
import datetime
import functools
import json
import os
import pathlib
import re
import socket
import subprocess
import sys
import threading

import yaml

ROOT = pathlib.Path(os.environ.get("AUTOPILOT_ROOT") or pathlib.Path(__file__).resolve().parents[2])
SINGLE_WRITER = {"apply", "triage"}


def load_pipeline():
    return yaml.safe_load((ROOT / "docs/playbooks/pipeline.yaml").read_text())


def load():
    pipeline = load_pipeline()
    state = json.loads((ROOT / ".autopilot/state.json").read_text())
    return pipeline, state


def legacy_steps(wave):
    return [s for s in wave["steps"] if s["kind"] != "lot"]


def ordered_steps(pipeline):
    for wave in pipeline["waves"]:
        for step in legacy_steps(wave):
            yield wave, step


def budget_suffix() -> str:
    budget_file = pathlib.Path(".autopilot/budget.json")
    if not budget_file.exists():
        return ""
    sys.path.insert(0, str(pathlib.Path(__file__).parent))
    import budget  # governor status, see tools/autopilot/budget.py
    return "  " + budget.status_line(budget.load(budget.BUDGET, None))


def legacy(args) -> int:
    pipeline, state = load()
    st = state["steps"]
    defaults = pipeline.get("defaults", {})
    retries = defaults.get("retries", 2)
    max_parallel = args.max_parallel or defaults.get("max_parallel", 6)
    only = set(args.only.split(",")) if args.only else None

    waves = {w["id"]: w for w in pipeline["waves"]}
    wave_done = {wid: all(st[s["id"]]["status"] in ("done", "skipped") for s in legacy_steps(w)) for wid, w in waves.items()}

    # Scope for --until: everything up to and including the named step or wave.
    in_scope = set()
    for wave, step in ordered_steps(pipeline):
        in_scope.add(step["id"])
        if args.until in (step["id"], wave["id"]) and args.until == step["id"]:
            break
        if args.until == wave["id"] and step is legacy_steps(wave)[-1]:
            break

    ready, gates = [], []
    for wave, step in ordered_steps(pipeline):
        sid = step["id"]
        s = st[sid]
        if only and sid not in only:
            continue
        if args.until and sid not in in_scope:
            continue
        status_ok = s["status"] == "pending" or (s["status"] == "failed" and s["attempts"] < retries)
        if not status_ok:
            continue
        if not all(wave_done.get(w, False) for w in wave.get("depends_on", [])):
            continue
        if not all(st[d]["status"] in ("done", "skipped") for d in step.get("depends_on", [])):
            continue
        if step["kind"] == "human_gate":
            gates.append(sid)
            continue
        ready.append({"id": sid, "wave": wave["id"], "kind": step["kind"], "worktree": bool(step.get("worktree")),
                      "prompt_ref": step.get("prompt_ref"), "rounds": step.get("rounds"), "writes": step.get("writes", [])})

    # Build the batch: at most one single-writer step, and never alongside other spec writers.
    batch, writer_taken = [], False
    for r in ready:
        if len(batch) >= max_parallel:
            break
        if r["kind"] in SINGLE_WRITER:
            if writer_taken or batch:
                continue
            batch.append(r)
            writer_taken = True
            break
        if writer_taken:
            break
        batch.append(r)

    counts = {k: 0 for k in ("done", "running", "failed", "blocked", "waiting_human", "pending", "skipped")}
    for s in st.values():
        counts[s["status"]] = counts.get(s["status"], 0) + 1
    total = len(st)
    current = next((w["id"] for w in pipeline["waves"] if not wave_done[w["id"]]), "complete")
    waiting = [k for k, v in st.items() if v["status"] == "waiting_human"] + gates
    line = (f"AUTOPILOT  wave={current}  done={counts['done']}/{total}  running={counts['running']}  "
            f"failed={counts['failed']}  blocked={counts['blocked']}  waiting_human={len(set(waiting))}")
    nxt = ", ".join(b["id"] for b in batch) or "none"
    line += budget_suffix()

    if args.json:
        print(json.dumps({"status_line": line, "batch": batch, "human_gates_reached": gates,
                          "waiting_human": sorted(set(waiting))}, indent=2))
    else:
        print(line)
        print(f"next ready: {nxt}" + (f"        human gate reached: {', '.join(gates)}" if gates else ""))
    return 0 if batch else 3


# --- autopilot v2: lots, gates, batch -------------------------------------------------------------

MODELS = {"opus": "opus", "sonnet": "sonnet", "refract-box": "sonnet"}  # refract-box: the skill dispatches
STATUSES = ("pending", "running", "done", "failed", "blocked", "waiting_human", "skipped")
DONE = ("done", "skipped")
NEEDS = ("cluster", "box", "k8s", "vpn", "thomas")  # what need_reasons knows
LINE = r"(?m)^[\s>*`\-]*"  # an inbox line, possibly a list item or quoted


def main_checkout() -> pathlib.Path:
    """The main checkout, the same from every worktree; ROOT when ROOT is not a git repository."""
    try:
        out = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--path-format=absolute", "--git-common-dir"],
                             capture_output=True, text=True, timeout=5)
        if out.returncode == 0:
            return pathlib.Path(out.stdout.strip()).parent
    except (OSError, subprocess.SubprocessError):
        pass
    return ROOT


def read_inbox(main: pathlib.Path) -> str:
    files = {ROOT / "docs/reviews/inbox.md", main / "docs/reviews/inbox.md"}
    return "\n".join(f.read_text() for f in sorted(files) if f.is_file())


# Gates: pure functions of their inputs.

def cluster_span_open(inbox: str, today: str) -> bool:
    spans = re.findall(LINE + r"cluster_ok:\s*(\d{4}-\d{2}-\d{2})\s*(?:→|->)\s*(\d{4}-\d{2}-\d{2})", inbox)
    return any(a <= today <= b for a, b in spans)


def board_chosen(inbox: str) -> set[str]:
    return set(re.findall(LINE + r"board chosen:\s*(\S+)", inbox))


def manual_tracks(inbox: str) -> set[str]:
    return set(re.findall(LINE + r"manual:\s*(T\d+)", inbox))


def pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        pass
    return True


def branch_lock_pid(locks: pathlib.Path, branch: str, host: str, alive=pid_alive):
    """The pid holding the branch lock, or None when there is no lock or it is stale (pid dead on this host).
    A lock from another host, or one that cannot be read, counts as live (pid 0)."""
    f = locks / ("branch-" + branch.replace("/", "__"))
    if not f.is_file():
        return None
    parts = f.read_text().split()
    if len(parts) < 2 or not parts[0].isdigit() or parts[1] != host:
        return 0
    return int(parts[0]) if alive(int(parts[0])) else None


@functools.cache
def probe_vpn() -> bool:
    forced = os.environ.get("AUTOPILOT_VPN")
    if forced:
        return forced == "up"
    ok = []

    def look():
        try:
            socket.gethostbyname("refract.embl.de")
            ok.append(True)
        except OSError:
            pass
    t = threading.Thread(target=look, daemon=True)
    t.start()
    t.join(3)
    return bool(ok)


@functools.cache
def probe_k8s() -> bool:
    forced = os.environ.get("AUTOPILOT_K8S")
    if forced:
        return forced == "up"
    try:
        return subprocess.run(["kubectl", "--context", "k8s", "version", "--request-timeout=5s"],
                              capture_output=True, timeout=15).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


class Ctx:
    """What the gates read: inbox text, today, locks directory, environment probes (injectable)."""

    def __init__(self, inbox, today, locks, vpn=probe_vpn, k8s=probe_k8s, alive=pid_alive, host=None):
        self.inbox, self.today, self.locks = inbox, today, pathlib.Path(locks)
        self.vpn, self.k8s, self.alive = vpn, k8s, alive
        self.host = host or socket.gethostname()
        self.manual = manual_tracks(inbox)
        self.chosen = board_chosen(inbox)


def need_reasons(need: str, lot: dict, ctx: Ctx) -> list[str]:
    if need == "cluster":
        out = [] if cluster_span_open(ctx.inbox, ctx.today) else [f"cluster: no cluster_ok span covers {ctx.today}"]
        return out + need_reasons("vpn", lot, ctx)
    if need == "box":
        out = [f"box: busy ({ctx.locks / 'box'})"] if (ctx.locks / "box").exists() else []
        return out + need_reasons("vpn", lot, ctx)
    if need == "k8s":
        return [] if ctx.k8s() else ["k8s: cluster unreachable"]
    if need == "vpn":
        return [] if ctx.vpn() else ["vpn: down"]
    if need == "thomas":
        wanted = {lot["id"], *lot["depends_on"]}
        return [] if wanted & ctx.chosen else [f"thomas: no 'board chosen: {lot['id']}' line in the inbox"]
    return [f"unknown need {need!r}"]


def lot_reasons(lot: dict, entry: dict, steps: dict, retries: int, ctx: Ctx) -> list[str]:
    """Why the lot is not ready; an empty list means ready."""
    status, attempts = entry.get("status", "pending"), entry.get("attempts", 0)
    reasons = []
    if lot["source"] == "queue" and lot.get("status") != "admitted":
        return [f"queue: {lot.get('status', 'proposed')}"]
    if status == "failed" and attempts >= retries:
        reasons.append(f"failed {attempts} times (retries={retries})")
    elif status not in ("pending", "failed"):
        reasons.append(f"status: {status}")
    if not lot.get("exit_check"):
        reasons.append("no exit_check")
    reasons += [f"depends_on {d}: {steps.get(d, {}).get('status', 'pending')}"
                for d in lot["depends_on"] if steps.get(d, {}).get("status", "pending") not in DONE]
    if lot["track"] in ctx.manual:
        reasons.append(f"track {lot['track']}: manual")
    if (ctx.locks / f"paused-{lot['track']}").exists():
        reasons.append(f"track {lot['track']}: paused")
    pid = branch_lock_pid(ctx.locks, lot["branch"], ctx.host, ctx.alive)
    if pid is not None:
        reasons.append(f"branch {lot['branch']}: locked" + (f" by pid {pid}" if pid else ""))
    for need in lot["needs"]:
        for r in need_reasons(need, lot, ctx):
            if r not in reasons:
                reasons.append(r)
    return reasons


def lot_fields(raw: dict, source: str, wave: str) -> dict:
    return {**raw, "kind": "lot", "needs": raw.get("needs") or [], "writes": raw.get("writes") or [],
            "depends_on": raw.get("depends_on") or [], "verify": bool(raw.get("verify", False)),
            "branch": raw.get("branch") or f"lot/{raw['id']}", "route": raw.get("route", "sonnet"),
            "model": MODELS.get(raw.get("route", "sonnet"), "sonnet"), "source": source, "wave": wave}


def queue_lots(f: pathlib.Path) -> list[dict]:
    """The lots of one queue file; ValueError with a one-line reason when the file is malformed."""
    try:
        data = yaml.safe_load(f.read_text())
    except (yaml.YAMLError, ValueError) as e:
        mark = getattr(e, "problem_mark", None)
        raise ValueError("does not parse" + (f" (line {mark.line + 1})" if mark else "")) from None
    if data is None:
        return []
    lots = (data.get("lots") or []) if isinstance(data, dict) else None
    if not isinstance(lots, list) or not all(isinstance(l, dict) and isinstance(l.get("id"), str) for l in lots):
        raise ValueError("lots is not a list of mappings with an id")
    if f.parent.name == "queue.d":  # queue.yaml keeps a rejected lot that has none
        for lot in lots:
            require(lot, "track")
    return lots


def require(lot: dict, key: str) -> None:
    if not isinstance(lot.get(key), str) or not lot[key].strip():
        raise ValueError(f"{lot['id']}: no {key}")


def check_queue(f: pathlib.Path) -> int:
    """What lotcheck.sh asks of a lot's own successor file, before the merge."""
    try:
        for lot in queue_lots(f):
            needs = lot.get("needs") or []
            if lot.get("status") != "proposed":
                raise ValueError(f"{lot['id']}: status is not 'proposed'")
            for key in ("track", "brief", "exit_check"):
                require(lot, key)
            if not isinstance(needs, list) or not all(n in NEEDS for n in needs):
                raise ValueError(f"{lot['id']}: needs {needs!r} is not a list of {', '.join(NEEDS)}")
    except ValueError as e:
        print(f"{f.name}: {e}")
        return 1
    return 0


def load_lots(pipeline: dict, skipped: list | None = None) -> list[dict]:
    """Pipeline order, then queue order; the first definition of an id wins.
    A malformed queue.d file is named on stderr, added to `skipped` and left out."""
    lots = {}
    for wave in pipeline["waves"]:
        for step in wave["steps"]:
            if step["kind"] == "lot":
                lots.setdefault(step["id"], lot_fields(step, "pipeline", wave["id"]))
    main_queue = ROOT / ".autopilot/queue.yaml"
    for f in [main_queue, *sorted((ROOT / ".autopilot/queue.d").glob("*.yaml"))]:
        if not f.is_file():
            continue
        try:
            found = queue_lots(f)
        except ValueError as e:
            if f == main_queue:
                raise
            print(f"skipped queue file {f.relative_to(ROOT)}: {e}", file=sys.stderr)
            if skipped is not None:
                skipped.append(f)
            continue
        for raw in found:
            lots.setdefault(raw["id"], lot_fields(raw, "queue", "queue"))
    return list(lots.values())


def literal_prefix(pattern: str) -> str:
    return re.split(r"[*?\[]", pattern, maxsplit=1)[0]


def writes_overlap(a: list[str], b: list[str]) -> bool:
    return any(literal_prefix(x).startswith(literal_prefix(y)) or literal_prefix(y).startswith(literal_prefix(x))
               for x in a for y in b)


def pick_batch(ready: list[dict], slots: int) -> list[dict]:
    batch = []
    for lot in ready:
        if len(batch) >= slots:
            break
        if any(lot["track"] == b["track"] or writes_overlap(lot["writes"], b["writes"]) for b in batch):
            continue
        batch.append(lot)
    return batch


def make_ctx(main: pathlib.Path) -> Ctx:
    return Ctx(read_inbox(main), os.environ.get("AUTOPILOT_TODAY") or datetime.date.today().isoformat(),
               os.environ.get("AUTOPILOT_LOCKS") or main / ".autopilot/locks")


def load_state() -> dict:
    f = ROOT / ".autopilot/state.json"
    return json.loads(f.read_text()) if f.is_file() else {"steps": {}}


def auto(args) -> int:
    pipeline = load_pipeline()
    steps = load_state()["steps"]
    retries = pipeline.get("defaults", {}).get("retries", 2)
    ctx = make_ctx(main_checkout())
    only = set(args.only.split(",")) if args.only else None
    skipped = []
    lots = [l for l in load_lots(pipeline, skipped) if not only or l["id"] in only]

    ready, blocked, counts = [], [], {"done": 0, "running": 0}
    for lot in lots:
        if lot["source"] == "queue" and lot.get("status") != "admitted":
            continue
        status = steps.get(lot["id"], {}).get("status", "pending")
        if status in DONE:
            counts["done"] += 1
            continue
        reasons = lot_reasons(lot, steps.get(lot["id"], {}), steps, retries, ctx)
        if status == "running":
            counts["running"] += 1
        elif reasons:
            blocked.append({"id": lot["id"], "reasons": reasons, "lot": lot})
        else:
            ready.append(lot)
    batch = pick_batch(ready, args.slots)
    paused = sorted({p.name[len("paused-"):] for p in ctx.locks.glob("paused-*")} if ctx.locks.is_dir() else [])

    line = (f"AUTOPILOT v2  lots: ready={len(ready)} blocked={len(blocked)} done={counts['done']} "
            f"running={counts['running']}" + (f" skipped_queue_files={len(skipped)}" if skipped else "")
            + budget_suffix())
    if args.json:
        print(json.dumps({"status_line": line, "batch": batch, "ready": ready,
                          "blocked": [{"id": b["id"], "reasons": b["reasons"]} for b in blocked],
                          "paused_tracks": paused}, indent=2))
    elif args.dry_run:
        print(line)
        rows = [("id", "track", "goal", "model", "needs", "gates")]
        rows += [(l["id"], l["track"], l.get("goal", "-"), l["model"], ",".join(l["needs"]) or "-", "open") for l in ready]
        rows += [(b["id"], b["lot"]["track"], b["lot"].get("goal", "-"), b["lot"]["model"],
                  ",".join(b["lot"]["needs"]) or "-", "; ".join(b["reasons"])) for b in blocked]
        widths = [max(len(r[i]) for r in rows) for i in range(5)]
        for r in rows:
            print("  ".join(c.ljust(w) for c, w in zip(r, widths)) + "  " + r[5])
    else:
        print(line)
        print("next ready: " + (", ".join(l["id"] for l in batch) or "none"))
    return 0 if batch else 3


def show_lot(lot_id: str) -> int:
    pipeline = load_pipeline()
    lot = next((l for l in load_lots(pipeline) if l["id"] == lot_id), None)
    if lot is None:
        print(f"unknown lot {lot_id}", file=sys.stderr)
        return 2
    steps = load_state()["steps"]
    main = main_checkout()
    briefs = pathlib.Path(os.environ.get("SPECTIO_BRIEFS") or main.parent / "briefs")
    reasons = lot_reasons(lot, steps.get(lot_id, {}), steps, pipeline.get("defaults", {}).get("retries", 2), make_ctx(main))
    print(json.dumps({"lot": lot, "ready": not reasons, "reasons": reasons,
                      "brief_path": str(briefs / lot.get("brief", "")),
                      "handoff_path": str(briefs / "handoffs" / f"handoff-{lot_id}.md")}, indent=2))
    return 0 if not reasons else 3


def mark(lot_id: str, status: str, note: str) -> int:
    pipeline = load_pipeline()
    lot = next((l for l in load_lots(pipeline) if l["id"] == lot_id), None)
    f = ROOT / ".autopilot/state.json"
    state = load_state()
    entry = state["steps"].get(lot_id)
    if entry is None:
        if lot is None:
            print(f"unknown lot {lot_id}", file=sys.stderr)
            return 2
        entry = state["steps"][lot_id] = {"wave": lot["wave"], "status": "pending", "attempts": 0,
                                          "started_at": None, "finished_at": None, "outputs": [], "notes": ""}
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    entry["status"], entry["notes"] = status, note
    if status == "running":
        entry["started_at"] = now
    elif status == "done":
        entry["finished_at"] = now
    elif status == "failed":
        entry["attempts"] = entry.get("attempts", 0) + 1
    state["updated_at"] = now
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2) + "\n")
    tmp.replace(f)
    print(json.dumps({lot_id: entry}, indent=2))
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--until")
    ap.add_argument("--only")
    ap.add_argument("--max-parallel", type=int)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--auto", action="store_true", help="v2: select lots")
    ap.add_argument("--dry-run", action="store_true", help="with --auto: print a table")
    ap.add_argument("--slots", type=int, default=2, help="with --auto: lots per batch")
    ap.add_argument("--lot", metavar="ID", help="v2: gate check of one lot")
    ap.add_argument("--mark", metavar="ID", help="v2: record a lot's status")
    ap.add_argument("--status", choices=STATUSES)
    ap.add_argument("--note", default="")
    ap.add_argument("--check-queue", metavar="FILE", type=pathlib.Path, help="v2: validate a successor file")
    args = ap.parse_args()
    if args.check_queue:
        return check_queue(args.check_queue)
    if args.mark:
        if not args.status:
            ap.error("--mark needs --status")
        return mark(args.mark, args.status, args.note)
    if args.lot:
        return show_lot(args.lot)
    if args.auto:
        return auto(args)
    return legacy(args)


if __name__ == "__main__":
    sys.exit(main())

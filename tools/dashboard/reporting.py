#!/usr/bin/env python3
"""Reporting page: autopilot lots (done, failed, blocked) and corpus runs (succeeded, failed).

  python3 tools/dashboard/reporting.py [--out DIR] [--json]

Reads, from the repository root (the driver worktree):
  .autopilot/journal.md        one line per lot attempt and steer (the driver writes it)
  .autopilot/state.json        the current status of every lot
  .autopilot/queue.yaml, queue.d/*.yaml, docs/playbooks/pipeline.yaml   goal and track per lot
  docs/progress/T1-corpus.md   the corpus matrices; the newest copy among HEAD and origin/docs/corpus-* is used
  docs/progress/T11-any-pipeline.md   the `spectio check` verdict counts (G4)
Writes DIR/index.html (default: .autopilot/runs/reporting, git-ignored) from reporting.html with the data inlined.
Publish it as a private claude.ai artifact (docs/playbooks/autopilot.md §16 item 11).
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
JOURNAL = re.compile(r"^- (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) lot (\S+) \(([^)]*)\): ([^,;]+)(?:, cost \$([0-9.]+))?(?:; (.*))?$")


def git(*a: str) -> str:
    return subprocess.run(["git", *a], capture_output=True, text=True).stdout.strip()


def tidy(s: str) -> str:
    """No home paths in the page."""
    return re.sub(r"/(?:Users|home)/[^/\s]+", "~", s or "")[:240]


def route_of(label: str) -> str:
    if label.startswith("refract→"):
        return "sonnet"  # planned for Refract, ran on Sonnet
    return label if label in ("opus", "sonnet", "refract") else "other"


def briefs() -> Path:
    if os.environ.get("SPECTIO_BRIEFS"):
        return Path(os.environ["SPECTIO_BRIEFS"])
    common = git("rev-parse", "--path-format=absolute", "--git-common-dir")
    return Path(common).parent.parent / "briefs"


def goal_names() -> dict:
    """G1 -> "Autonomy", from the newest goals file's table (private briefs folder)."""
    files = sorted(briefs().glob("goals-*.md"))
    names = {}
    if files:
        for m in re.finditer(r"^\| (G\d+) \| ([^|]+)\|", files[-1].read_text(), re.M):
            names[m.group(1)] = re.sub(r"\s*\(.*?\)|\*", "", m.group(2)).strip()
    return names


def summary(lid: str) -> str:
    """The handoff's first line in plain words: no lot id, no commit-type prefix, no markdown."""
    f = briefs() / "handoffs" / f"handoff-{lid}.md"
    try:
        line = next((l for l in f.read_text().splitlines() if l.strip()), "")
    except OSError:
        return ""
    line = re.sub(r"^#+\s*", "", line)
    line = re.sub(r"^(?:[\w./-]+(?:\([^)]*\))?!?:\s+)+", "", line)
    line = re.sub(r"[`*]", "", line).strip()
    return tidy(line[:1].upper() + line[1:])[:150]


def lot_meta() -> dict:
    meta: dict = {}
    pipe = yaml.safe_load(open("docs/playbooks/pipeline.yaml"))
    for w in pipe.get("waves", []):
        for s in w.get("steps", []):
            if s.get("kind") == "lot":
                meta[s["id"]] = {"goal": s.get("goal"), "track": s.get("track")}
    for f in [".autopilot/queue.yaml", *sorted(glob.glob(".autopilot/queue.d/*.yaml"))]:
        try:
            d = yaml.safe_load(open(f)) or {}
        except (OSError, yaml.YAMLError):
            continue
        for lot in d.get("lots") or []:
            if isinstance(lot, dict) and lot.get("id"):
                meta.setdefault(lot["id"], {"goal": lot.get("goal"), "track": lot.get("track")})
    return meta


def lots() -> dict:
    meta = lot_meta()
    attempts, steers = [], {"n": 0, "usd": 0.0}
    for line in open(".autopilot/journal.md", encoding="utf-8"):
        m = JOURNAL.match(line.rstrip())
        if not m:
            continue
        day, hm, lid, label, what, usd, note = m.groups()
        usd = float(usd or 0)
        if lid == "steer" or label == "opus" and what.startswith("steer"):
            steers["n"] += 1; steers["usd"] += usd
            continue
        what = what.strip()
        if what not in ("done", "failed"):
            continue  # "track T11 paused" lines
        g = meta.get(lid, {})
        attempts.append({"day": day, "at": f"{day} {hm}", "id": lid, "route": route_of(label), "label": label,
                         "result": what, "usd": round(usd, 3), "goal": g.get("goal") or "?",
                         "track": g.get("track") or "?", "note": tidy(note), "what": summary(lid)})
    state = json.load(open(".autopilot/state.json"))["steps"]
    status = {k: v.get("status") for k, v in state.items() if v.get("wave") in ("queue", "W6")}
    blocked = [{"id": k, "goal": meta.get(k, {}).get("goal") or "?", "note": tidy(state[k].get("notes", "")), "what": summary(k)}
               for k, s in status.items() if s == "blocked"]
    # a blocked lot whose follow-up (same id + "-…", e.g. -LAND) is done blocks nothing any more
    done_ids = [k for k, v in status.items() if v == "done"]
    for b in blocked:
        base = re.sub(r"(-LAND\d*)+$", "", b["id"])
        b["replaced"] = any(d.startswith(b["id"] + "-") or re.sub(r"(-LAND\d*)+$", "", d) == base for d in done_ids)
    first: dict = {}
    for a in attempts:
        first.setdefault(a["id"], a["result"])
    return {"attempts": attempts, "steers": {"n": steers["n"], "usd": round(steers["usd"], 2)},
            "first_try": {"done": sum(1 for r in first.values() if r == "done"), "lots": len(first)},
            "status": {s: sum(1 for x in status.values() if x == s) for s in sorted(set(status.values()))},
            "blocked": blocked}


def corpus_source() -> tuple[str, str]:
    """The newest T1-corpus.md among HEAD and the origin/docs/corpus-* branches: (ref, text)."""
    path = "docs/progress/T1-corpus.md"
    refs = ["HEAD"] + git("for-each-ref", "--format=%(refname:short)", "refs/remotes/origin/docs/corpus-*").split()
    best = ("", "", "")
    for ref in refs:
        when = git("log", "-1", "--format=%cI", ref, "--", path)
        if when and when > best[0]:
            best = (when, ref, git("show", f"{ref}:{path}"))
    return best[1], best[2]


def corpus() -> dict:
    ref, text = corpus_source()
    rows, rnd, heading, header = [], "", "", None
    for line in text.splitlines():
        h = re.match(r"^##\s+(.+)", line)
        if h and not line.startswith("###"):
            t = heading = h.group(1)
            m = re.search(r"[Rr]ound (\d+)", t)
            rnd = f"round {m.group(1)}" if m else ("round 1" if t.startswith("The matrix") or not rnd else rnd)
            header = None
            continue
        if line.startswith("### The matrix") and not rnd:
            rnd = "round 1"
        cells = [c.strip() for c in line.strip().strip("|").split("|")] if line.startswith("|") else None
        if not cells:
            header = None
            continue
        if cells[0] == "#" and any(c.lower() == "result" for c in cells):
            header = [c.lower() for c in cells]
            continue
        if header is None or not cells[0].isdigit() or len(cells) < len(header):
            continue
        col = dict(zip(header, cells))
        pipe = next((v for k, v in col.items() if k.startswith("pipeline")), "")
        # the name decides first (nf-core/* is Nextflow), then the table's column, then the section heading
        engine = ("Nextflow" if re.match(r"`?nf-core/", pipe) else
                  "Snakemake" if re.search(r"snakemake-workflows|mosaicatcher", pipe, re.I) else
                  col.get("engine") or ("Snakemake" if "Snakemake" in heading else "Nextflow"))
        res = re.sub(r"[`*]", "", col.get("result", "")).strip().lower()
        result = "succeeded" if res.startswith(("succeeded", "completed", "green", "pass")) else \
                 "failed" if res.startswith(("failed", "error", "red", "refused")) else \
                 "cancelled" if res.startswith("cancel") else "other"
        cls = next((v for k, v in col.items() if "class" in k), "")
        clean = tidy(re.sub(r"`", "", pipe))
        nm = re.match(r"(\S+)(?:\s+v?(\d[\w.+-]*))?,?\s*(.*)", clean)
        name, version, extra = (nm.group(1), nm.group(2) or "", nm.group(3)) if nm else (clean, "", "")
        if re.match(r"the same\b", clean, re.I) and rows:
            name, version, engine = rows[-1]["name"], rows[-1]["version"], rows[-1]["engine"]  # a rerun of the row above
        elif not re.search(r"[-/_]", name) or len(name) < 4:
            continue  # a note row, not a pipeline
        rows.append({"round": rnd or "round 1", "engine": engine.split()[0], "pipeline": clean[:90],
                     "name": name.rstrip(","), "version": version, "extra": extra[:60],
                     "result": result, "raw": tidy(res)[:40], "cls": tidy(re.sub(r"[`*]", "", cls))[:140]})
    return {"ref": ref, "rows": rows}


def track_names() -> dict:
    """T11 -> "Any pipeline", from the Progress page names docs/progress/T<n>-<name>.md."""
    out = {}
    for f in Path("docs/progress").glob("T*-*.md"):
        m = re.match(r"(T\d+)-(.+)", f.stem)
        if m:
            name = m.group(2).replace("-", " ")
            out[m.group(1)] = name[:1].upper() + name[1:]
    return out


def logos() -> dict:
    """Engine marks and the Spectio mark, embedded so the page needs no request."""
    import base64
    d = Path("web/src/assets")
    out = {}
    for k, f in (("Nextflow", "logos/logo-nextflow.png"), ("Snakemake", "logos/logo-snakemake.png"), ("spectio", "favicon.svg")):
        p = d / f
        if p.exists():
            mime = "image/svg+xml" if f.endswith(".svg") else "image/png"
            out[k] = f"data:{mime};base64," + base64.b64encode(p.read_bytes()).decode()
    return out


def check_verdicts() -> dict:
    p = Path("docs/progress/T11-any-pipeline.md")
    out: dict = {}
    if p.exists():
        for m in re.finditer(r"^\| (ready|overlay|unsupported) \| (\d+) \|", p.read_text(), re.M):
            out[m.group(1)] = int(m.group(2))
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", default=".autopilot/runs/reporting", help="output folder")
    ap.add_argument("--json", action="store_true", help="print the data instead of writing the page")
    a = ap.parse_args()
    root = git("rev-parse", "--show-toplevel")
    if root:
        os.chdir(root)
    data = {"generated": datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d %H:%M"),
            "head": git("rev-parse", "--short", "HEAD"), "lots": lots(), "corpus": corpus(), "check": check_verdicts(), "goals": goal_names(),
            "tracks": track_names(), "logos": logos()}
    if a.json:
        print(json.dumps(data, ensure_ascii=False, indent=1))
        return 0
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    blob = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    html = (HERE / "reporting.html").read_text().replace("/*DATA*/null", blob)
    (out / "index.html").write_text(html, encoding="utf-8")
    print(out / "index.html")
    return 0


if __name__ == "__main__":
    sys.exit(main())

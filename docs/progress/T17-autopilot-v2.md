# T17 · Autopilot v2: a queue, a fresh session per lot, and a direction review

!!! info "2026-12-15 · `feat/autopilot-v2` · built, one watched lot; the unattended loop is not started"

Since 2026-11-26 Thomas has been the loop: each session ended with a "next prompt" that he pasted into the next one. T17 replaces that with data and a shell driver, steered by the four-week goals (G1–G7, [decision log 2026-12-15](../decisions/log.md)). Rules: [autopilot §16](../playbooks/autopilot.md#16-autopilot-v2-queue-driver-steering-thomas-2026-12-15). Design: `docs/research/autopilot-v2-2026-12-15.md`.

## What changed

- **Queue.** Wave `W6` of `pipeline.yaml` holds the planned lots (`kind: lot`). Lots propose their successors in `.autopilot/queue.d/<lot>.yaml`, and the direction review admits them.
- **Gates.** `ready.py --auto` opens a lot only when its needs are met:
  - the `cluster_ok` span covers today (inbox #168);
  - the box is free, the k8s context answers, and the VPN is up;
  - Thomas has chosen the board;
  - no manual session owns the track (inbox #169), and its branch is not locked.
- **Driver.** `run.sh --auto` runs each lot in its own worktree, as a fresh `claude -p "/autopilot --lot <id>"`. The shell checks the lot (`lotcheck.sh`), squash-merges it, and runs `steer` every four lots.
- **Agents.** `steering-reviewer` reads artifacts only and measures only the goals. `verify` compares a lot's diff with the spec sections its brief cites.
- **Workflows.** `p3-lean` and `p3-batch` are saved workflows in `.claude/workflows/`, allowed for `claude -p`.

## Evidence

- **Tests.**
  - `pytest tools/autopilot`: 39 passed (`ready.py` gates, queue, locks, `--lot`, `--mark`, legacy output unchanged; budget).
  - `bash tools/autopilot/test_run.sh`: 64 passed (STOP, dry run, lotcheck cases, end-to-end merge with a stub `claude`, retries, blocked, interrupt, branch override).
- **Dry runs.**
  - `ready.py --auto --dry-run` lists G7, G2, CI, T11 and G5 as open.
  - G3 is held by `manual: T1` and the cluster span (from 2026-12-16), G6 by k8s, and G4 by its dependency on T11.
  - `run.sh --auto --dry-run` prints each lot's `claude -p` line with its model, budget and turn cap.
- **Steer replay, 2026-12-08 → 15** (Opus, $1.59, 34 turns). [The review](../reviews/steering-2026-12-15-replay.md) names T1 rounds 1–8 with their PRs and commits, and the T16 sessions (lot 0, teacher sessions 1–7, wave-2 sessions 1–3, the overfitting test).
- **One real lot, watched** (G7-PAGES, Sonnet).
  - The first try did the work ($0.58), but the shell failed it on the successor check: the lot wrote flow-style YAML, and the check only read block style. The check now parses YAML, with a test.
  - The second try passed every check ($0.18), was squash-merged, and its state was set to done.
  - The final steer ($0.88) wrote [steering-2026-12-15](../reviews/steering-2026-12-15.md) and admitted one of the three proposed board lots.
- **Found by the runs and fixed.**
  - A terminal title escape before the first JSON line made a good lot read as a crash.
  - Sessions ended with the context-update offer, which is a question.
  - The driver's worktree had no usage reading.
  - The lot linked to a file outside the docs tree, which only the full docs gate saw. lotcheck now runs a strict docs build when a lot changes `docs/`. `-q` hid mkdocs' warnings, so it is not used.

## Next

- A supervised night: `run.sh --auto --weekly 15`; the review is read the next day.
- Then unattended runs at `--weekly 30`.

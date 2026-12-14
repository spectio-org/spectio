# spike/skill-distill

Throwaway experiment (T16, `docs/playbooks/next-wave.md`). Findings: `docs/research/skill-distill-refract-2026-12-14.md`.

- `upstream/` is a clone of <https://github.com/sybil-solutions/skill-distill> at commit `4c3b307096aea36ecd6cffddf52d1b415cf63d68` (MIT). It is git-ignored: re-clone it and check out that commit.
- `runs/` holds the private run material (session logs, local paths). Git-ignored, never published.
- Student settings come from `~/.claude/refract.json` (outside the repository). Neither the key nor the host appears here.
- `skills/` holds the student skills of the teacher session (§7 of the note): `progress-section` (lot A, v2) and `nfcore-capability-row` (lot B).
- `checks/` holds the prompts, acceptance lists and checks. `a_checks.sh` and `b_checks.sh` expect `CHECKS_DIR` to point to this folder, and `b_checks.sh` expects the start commit; `stats.py RUN` prints the per-trial turns, time and tokens.

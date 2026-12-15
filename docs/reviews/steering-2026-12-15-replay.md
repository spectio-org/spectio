# Steering review 2026-12-15, replay (2026-12-08 → 2026-12-15)

**Replay.** This is a test of the steering review on a past period, run with `/autopilot --steer --since 2026-12-08 --until 2026-12-15`. It changes nothing: the queue, the inbox, the decision log and the briefs are untouched, so every queue decision and new lot below is a proposal only. The goals period (`goals-2026-12-16-to-2027-01-12.md`) starts 2026-12-16, so each measure is where the goal stood on the evening of 2026-12-15. This is the first steering review, so there is no "last review" column to compare with.

**Summary**
1. G3 (corpus) is the only goal with real progress. Nextflow went from 4 to **17 pipelines with a green run** over corpus rounds 1–7. Snakemake is stuck at **3**. Round 8 (70 entries, the first single-module runs) started 2026-12-15 08:09. Rounds 7–8 sit on `docs/corpus-r7`, which is not merged.
2. G2 (interop, **due 2026-12-22**) has had no work since 2026-12-07 and has the shortest deadline. It should get the first lot slot.
3. G1 (autonomy) is not ready to start: `ready.py` v2 and its tests are green (39 passed), but `run.sh` has no `--auto`, `--lot` or `STOP` handling. No lot in the queue builds it. A new lot is proposed: G1-DRIVER.
4. G4, G5, G6 and G7 have no measure yet, as the goals file expects. G6 has the most groundwork (two instances, a tested restore, the T9 design).
5. The period had no spend records (`costs.jsonl` ends 2026-11-09; `budget.py status`: `budget=none`), so cost per lot and the Refract share cannot be measured yet.

## Goals

| Goal | Measure now (2026-12-15) | Last review | Verdict | Evidence (one line) |
|---|---|---|---|---|
| G1 Autonomy | 0 h unattended on v2; 0 lots run by v2; Refract share not recorded; precondition partly met: `test_ready.py` + `test_budget.py` 39 passed, `run.sh` has no v2 modes or `STOP`, no test for either | — | not started | `24ceaadc` (T17, on `feat/autopilot-v2`, not yet on integration); `tools/autopilot/run.sh` |
| G2 Interop (by 12-22) | no `docs/research/interop-*.md`; 0 spikes; inputs exist: Open OnDemand look (`ff7e37c7`, 12-02) and T11 ideas (`65b7a079`, 12-07, #464) | — | not started | `ls docs/research` has no interop note |
| G3 Corpus | Nextflow **17** pipelines with a green run (0 single modules, 0 off-catalog); Snakemake **3** (rna-seq-star-deseq2, star-arriba-fusion-calling, MosaiCatcher). Round 7 per run: NF 18/26 green, SMK 1/8. Target 30 + 30 at ≥ 80 % green. Check-vs-run agreement: not measurable (no `check` yet). Failure class: set by hand (`collect_runs.py RUN=class`); no classifier or dedup; pre-pull still on the login node | — | on course (Nextflow); Snakemake is the largest gap inside it | `docs/corpus-r7:docs/progress/T1-corpus.md` §Round 7, "Greens" |
| G4 Any pipeline | no `spectio check` command (the CLI has `init`, `doctor`, `serve`, `login`, `logout`, `open`); 0 % of the catalogs given a verdict; the round 7 zero-intrusion column: 18 of 21 Nextflow rows need no change, sarek and nanoseq would need an overlay | — | not started | `packages/spectio/src/spectio/cli/main.py`; round 7 "Compatibility, per pipeline" |
| G5 API + LabID + depictio | no demo script, no LabID boot, no depictio template; nothing in the period | — | not started | `git log --since=2026-12-08` has no LabID commit |
| G6 Central UI + access | no smoke script, 0 pilots, T9 roles not built. Groundwork: dev-internal and prod-internal (#503), restore pod tested (#506), 7 daily backups (#500), T9 design note and board (#493), T9 decision 2026-12-09 | — | not started (groundwork present) | `e7f537e3` (#506) |
| G7 UI redesign | no list of `ui-spec` pages against the canon; canon and `ui-designer` exist (#491); one board built in the period (Proposal-Catalog-L → #489); inbox #163 (redesign direction) still open | — | not started | `2834f71f`, `f64d1bd3` |

## Tracks and rounds seen in the period

**T1, corpus (login1).** Eight rounds, in order:
- **Round 1**, run 2026-12-08 from `feat/corpus-j`, merged as #482 (`b2932d5c`). 10 Nextflow runs of 7 pipelines (5 green on 4 pipelines), 7 Snakemake runs (none green), 6 issue drafts.
- **Round 2**, 2026-12-08, #486 (`885eab45`). Snakemake with the pipeline's own test launch (`workflow.workdir`, `params_file`, `main_script`); issue drafts 7–11; the wrapper's Python on `PATH` was round 1's Snakemake "engine" failure.
- **Round 3**, 2026-12-08 evening, #487 (`e5f0aba5`). MosaiCatcher on login1, partial: stopped at Thomas's request, no result.
- **Round 4**, 2026-12-09, #496 (`483588dc`). MosaiCatcher **succeeded** (227/227 jobs, 1 h 58); 3 corpus reruns, none green; issues 13–15.
- **Round 5**, 2026-12-10, #497 (per-user image cache, sequential pre-pull), #498 (pre-pull on a real login node), #499 (results, issues 16–19). smrnaseq newly green; 170 images, 62 GB cached.
- **Round 6**, 2026-12-10 evening, #501 (`a8789d42`). hic and funcscan green; rna-seq-star-deseq2 green in Apptainer; NF pipelines 5 → 7; sarek and ampliseq stopped in their pre-pull; issues 20–24.
- **Round 7**, 2026-12-14 21:51 → 2026-12-15 08:01, branch `docs/corpus-r7` (**not merged**): `416401ee` … `8118442a`. 34 runs, 19 succeeded, up to 6 at once on two SLURM accounts; five Spectio fixes (issues 25, 27–30: shared pull slots `8785f75c`, pull once per image `cf89fa93`, unpullable image left to the engine `3fcc3e15`, shallow submodules `e7d0922f`, inspect without reports `d1aef7ec`); `queue_report.py` and the timeline figure; NF pipelines 7 → **17**; inbox #167 (four runs still pre-pulling after the night, `1453d082`).
- **Round 8**, launched 2026-12-15 08:09 on `docs/corpus-r7`, still running: `tests/pipelines/real/r8/plan.yaml`, 70 entries in wave 8 (day, 30) and wave 9 (night, 40), 35 whole pipelines and 35 single targets (27 Nextflow modules, 8 Snakemake rule targets). Fixes so far: module names with a sub-path (`b9cb42b2`), software enabled for a profile-less module run (`2e81f7e5`). A `manual: T1` line in the inbox (#169) keeps the loop off T1.

**T16, skill distillation to Refract** (branches `spike/skill-distill` and `spike/skill-distill-w2b`, **not merged**; one merged PR, #513).
- **Lot 0**, 2026-12-14 (`7dd95bab`; inbox #185 `b3b06bbc`): startup audit, autocompact, Refract models, distillation dry run. Merged part: headless ticks compact at 200k tokens (#513, `2557d788`).
- **Teacher sessions 1–7**, 2026-12-14:
  - session 1, lots A (Progress section) and B (nf-core capability row) (`c17dce1f`);
  - session 2, skill A v3 and the Snakemake capability row (`7b032c39`);
  - session 3, skill A v4.1 (GLM 3/3 at 17 turns) and the student sandbox (`095c957c`);
  - session 4, B-smk v3 3/3 in the box and lot C (code) 6/6 (`9bd71741`);
  - session 5, A3 3/3 at 20 turns and C v3 3/3 at 40 (`e84d3275`);
  - session 6, A3 on a second step and C v4 (`926c562c`);
  - session 7, lot C against Sonnet (`43f29601`), then v6 skills with a fixed read plan, 11/11 pass (`3609dc23`).
  - The routing decision of 2026-12-14 (`031c854f`): C and A3 go to GLM; fact-checking and milestone reviews stay on Sonnet.
- **Night run readout**, 2026-12-15 (`51103c78`, `302126c1`): the v6 skills hold in the box; host dispatch refuses the batched reads; Thomas chose the box path.
- **Wave 2, session 1**, lots 3 and 4 (`857736bf` server-api-slice v8, `89a99dff` corpus-compat-row, `88ebb236` and `7675a1d4` §7.9).
- **Wave 2, session 2**, lots 5 and 1 on `-w2b` (`7b8fabcd`: review-record v3 6/6, run-triage v4 12/13).
- **Wave 2, session 3**, lot 2, web-state-fix (`0ca000f2`). `net.sh` was made safe to share (`cfa9a516`), and `-w2b` was merged into `spike/skill-distill` (`b6b2cd50`).
- **Overfitting test, sessions A and B**, 2026-12-15 16:26–16:32: frozen test sets committed before any trial (A on `-w2b`: `b1d76f6b`, `ba37583d`; B: `8b6442b7`). No trial result yet. A `manual: T16` line (#169) keeps the loop off it.

**Other tracks.**
- **T4, catalog:** #489 on 2026-12-08 (registries, presets, engine version, Resume with changes).
- **Launch:**
  - inputs follow-ups and test scenarios: #485, #488;
  - robust launch, part 1: #494;
  - `POST /runs` answers 202 `preparing`: #495.
- **T5, deploy:**
  - Git fetch guard and backups: #500;
  - decisions: #502;
  - prod-internal beside dev-internal: #503;
  - fixes: #505, #506;
  - site details moved out of the repository: #507;
  - trusted proxies: #508.
- **T9, access:** design note and board, #493; decision 2026-12-09.
- **Process:**
  - #490, #491 and #492 (Sonnet agents, milestone-only reviews, usage rules);
  - plan to mid-January, #512;
  - goals and decisions, #517.
- **T17, autopilot v2:**
  - research note on `docs/autopilot-v2`, not merged (`85543c6c`, `b8747f66`);
  - the v2 queue and agents, `24ceaadc`.
- **T11/T14 interop:** nothing in the period.

## Budget

- **Per lot and per goal:** not measurable. No lot ran under v2, `.autopilot/runs/` does not exist, and `.autopilot/costs.jsonl` has no entry after 2026-11-09. The period's work ran as manual sessions (T1 rounds, T16 sessions, T5 deploy), which are not recorded. **G1 cannot be measured until the driver writes one cost line per lot.** G1-DRIVER below includes that.
- **Refract share:** not measurable. T16 ran its trials on Refract GLM by design, but no lot-level record exists.
- **Split asked for week 1 (2026-12-16 → 12-22)**, by gap, with a floor of 5 % per goal and G1 + G2 ≥ 50 %:

| G1 | G2 | G3 | G4 | G5 | G6 | G7 |
|---|---|---|---|---|---|---|
| 25 % | 30 % | 15 % | 10 % | 5 % | 10 % | 5 % |

- **Why this split:**
  - G2 has the nearest deadline and nothing done.
  - G1 needs the driver before anything can be measured.
  - G3 is mostly carried by the manual T1 session (round 8), so it gets less loop budget.
  - G4 needs `check` before its report can exist.

## Queue decisions (proposed; replay, not applied)

The queue on 2026-12-15 (`ready.py --auto --dry-run`): 6 ready lots (G7-PAGES, G2-INTEROP, CI-MILESTONE, T11-CHECK, G5-DEMO, G6-SMOKE) and 3 blocked lots (G4-CHECKREPORT waits for T11-CHECK; G3-PREPULL is blocked by `manual: T1` and by no `cluster_ok` span covering 12-15; G3-CLASSIFY is blocked by `manual: T1`).

- **Admission count.** The rule allows as many admissions as lots done since the last review, which is 0 here. No goal is blocked, so the rule admits nothing. On a first review this would stall the loop. The proposal is an inbox entry: at the first review, admit up to `max_parallel` (2) lots. *Not written: replay.*
- **Admit 1: G2-INTEROP.** It is G2's only lot, and 2026-12-22 is 7 days away. Reorder it first.
  - Its exit check only proves the note exists with a go / no-go row. The goal also asks for one spike per ecosystem, so the lot must list the spike successors in its handoff.
- **Admit 2: G1-DRIVER** (new, below) instead of CI-MILESTONE.
  - CI-MILESTONE is labelled G1, but it does not move G1's measure (72 h unattended, the Refract share, first-try passes). It applies a cross-cutting decision. **Reorder** it after G1-DRIVER, still in week 1, because the red baseline makes every milestone check fail.
- **Keep queued, in this order:** T11-CHECK (G4: no report can exist without `check`), G6-SMOKE (it needs VPN and k8s), G7-PAGES, G5-DEMO.
  - G7-PAGES is cheap (Sonnet) and gives G7 its measure.
  - G5-DEMO is Opus and the most open-ended. A mock-first scope keeps it within its `max_usd`.
- **G3-PREPULL and G3-CLASSIFY:** leave blocked while `manual: T1` holds. Round 8 is running by hand, and the span opens 2026-12-16.
  - When the T1 session merges `docs/corpus-r7`, delete the `manual: T1` line (#169). G3-PREPULL then comes first: it is G3's stated precondition, and round 7 showed pre-pulls of up to 7 h on the login node (viralrecon, scrnaseq).
- **Merge and reject:** none.

## New lots (proposed; replay, not written to the queue)

1. **G1-DRIVER**: unattended driver, precondition of G1.
   - track T17; goal G1; route claude (Sonnet, medium); needs: none.
   - **Do:**
     - add `run.sh --auto` (loop: `ready.py --auto`, `--lot` in the lot's worktree, squash-merge after the exit check, `--steer` every 4 lots);
     - honour a `STOP` file and the branch locks;
     - write one `.autopilot/runs/<date>.jsonl` line per lot (id, goal, route, usd, first-try pass);
     - add a shell test with a fake `claude`.
   - **exit_check:** `bash tools/autopilot/test_run.sh && uv run --no-project --with pyyaml --with pytest python -m pytest -q tools/autopilot`.
   - max_usd 8; max_turns 60.
   - Moves G1 from "precondition unmet" to "measurable".
2. **G3-SMK-GAP**: Snakemake green-rate gap.
   - track T1; goal G3; route refract-box (the `corpus-compat-row` and `run-triage` skills, if the T16 overfitting test holds; otherwise claude, Sonnet); needs: cluster (from 2026-12-16), after `manual: T1` is lifted.
   - **Do:** for each Snakemake failure of rounds 7–8 whose class is Spectio (ms-proteomics `--cores` draft, chipseq launch fix not deployed), fix it or close it. Then rerun those rows plus 5 new Snakemake catalog workflows.
   - **exit_check:** `collect_runs.py --json` over the rerun IDs shows ≥ 6 Snakemake pipelines with a green run (from 3).
   - max_usd 6; max_turns 50.
   - Snakemake is the largest gap inside G3 (3 of 30).

Six lots in the queue already cover G2, G4, G5, G6 and G7, so no other lot is proposed.

## Rules the replay touched

- **Drift rule:** this is the first review, so no track is `paused`.
- **Possible inbox entries** (not written, replay):
  - the first-review admission rule above;
  - G2's exit check, which does not cover "one throwaway spike per ecosystem".

STEER: 1 on course, 0 drifting, 0 stuck; admitted 0 (2 proposed), new 0 (2 proposed)

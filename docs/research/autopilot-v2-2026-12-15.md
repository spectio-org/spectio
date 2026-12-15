# Autopilot v2: a queue that refills itself, fresh context per lot, and a direction review (2026-12-15)

Analysis only. Nothing is built or changed by this note. It is the input of the T17 build session ([brief](#8-the-build-session-t17)).

## 1. Where things stand

- **The autopilot stopped on 2026-11-24.** `.autopilot/state.json`: 40 steps `done`, `P3` `running`. The journal's last entry is "0.0.1-rc1 campaign" (2026-11-24).
- **Since 2026-11-26, the [next-wave](../playbooks/next-wave.md) tracks (T1–T16) run by hand.**
  - Thomas pastes a prompt, and the session reads a brief in `../briefs/`.
  - It ends with a handoff and a "next prompt", which Thomas pastes into the following session.
  - Thomas is the loop. 25 briefs were written this way between 2026-11-29 and 2026-12-15.
- **Throughput.** Commits on `autopilot/integration` per day:
  - 23–68 a day from 2026-11-30 to 2026-12-08, while the tracks still merged often;
  - 2–10 a day from 2026-12-09 to 2026-12-14, while the work stayed on long branches (`docs/corpus-r7`, `spike/skill-distill`) that are not merged yet.
- **Why it left the autopilot.** Three reasons:
  - the tracks were never written into `pipeline.yaml`;
  - each track needs local resources (login1 with the OK of the day, the Refract box, minikube) that a cloud tick does not have;
  - dev mode ([autopilot §15](../playbooks/autopilot.md#15-dev-mode-features-first-gates-at-the-milestone-thomas-2026-11-26)) changed the gates faster than the skill.
- **A conflict seen today.** Two sessions committed on `docs/corpus-r7` in the same checkout, one of them a round-8 session nobody had planned with the other. A loop must give every lot its own worktree and a lock on its branch.

## 2. What Claude Code offers (read 2026-12-15)

Sources: <https://code.claude.com/docs/en/goal.md>, `scheduled-tasks.md`, `workflows.md`, `routines.md`, `hooks.md`, `headless.md`, `cli-reference.md`, `tools-reference.md`, `claude-code-on-the-web.md`. Installed: Claude Code 2.1.346.

| Mechanism | What it is | Fresh context? | Where it runs | Fit for us |
|---|---|---|---|---|
| `/goal <condition>` | A prompt-based Stop hook: after each turn, a small fast model (Haiku alias) judges the condition from the conversation only, with no tools. No turn cap: the cap goes in the condition. Works in `claude -p "/goal …"`. | **No**: one session, compacted | Mac or `-p` | For a watched run. Its judge sees the conversation only, so it cannot be the direction review. |
| `/loop` (no interval) + `ScheduleWakeup` | The same session re-fires itself after 60–3600 s. It ends when an iteration schedules nothing. Only model-invocable skills fire. | No | session, `-p` waits for wake-ups | Waiting on outside work inside a lot (CI, a corpus run), not chaining lots |
| `CronCreate` | Session-scoped cron, fires only while the session is open and idle | No | the open session | Little use |
| `/schedule` routines (`RemoteTrigger`) | Cloud task; **each run is a new session** on a fresh clone, auto mode, pushes to `claude/` branches; at least 1 h between runs; research preview | **Yes** | Anthropic cloud: no local files, no Mac memory, no Docker box, no login1 | Repository-only lots (specs, docs, web code and its tests) |
| `claude -p` in a shell loop (`tools/autopilot/run.sh`) | One process per tick; `--model`, `--max-budget-usd`, `--max-turns`, `--permission-mode auto --permission-prompts none`; `CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000` | **Yes** | the Mac | **The driver**: local resources, a model per lot, a budget per lot |
| Workflows (`Workflow` tool, `.claude/workflows/*.js`) | Deterministic fan-out of agents (`agent`, `parallel`, `pipeline`), a model per agent, resume from a run id. In `-p` they work, but the opt-in keyword does not trigger there: a saved workflow needs an allow rule `Workflow(<name>)` | each agent fresh | inside a tick | Fan-out inside a lot: P3 batches, distillation trials, corpus triage |
| Stop / SubagentStop hooks | `{"decision":"block","reason":…}` makes Claude continue with the reason as its instruction; at most 8 continuations in a row (`CLAUDE_CODE_STOP_HOOK_BLOCK_CAP`) | no | session | A cheap end-of-lot gate ("handoff and successor written?"), not the direction review |
| `Monitor` | A background script's output lines come back as events: no polling. At most 10 min in `-p` | n/a | session | Waits inside a lot |

**Not documented:**
- `send_later` / self check-ins. [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30) item 4 relies on them, so item 4 is **[to be validated]** and should not carry v2.
- Whether `/goal` and `/loop` can start in a cloud session.

## 3. The design

Three layers. The model decides inside a lot. The shell decides between lots. A separate reviewer decides on the direction.

### 3.1 The queue (data)

- **`pipeline.yaml` gets a wave `W6: next-wave tracks`.** It lists the planned lots of the calendar. Each lot has:
  - `track` (T1–T17) and `brief` (a path in `docs/briefs/`, moved into the repository so that cloud ticks can read them; infra details stay out, as now);
  - `route`: `opus` | `sonnet` | `refract-box`;
  - `where`: `mac` | `cloud`;
  - `needs`: a list of `cluster`, `box`, `k8s`, `thomas`;
  - `exit_check` (a shell command), `max_usd` and `max_turns`.
- **Lots that a lot proposes go in `.autopilot/queue.yaml`.** This is the self-prompting: each lot ends by writing its successors there, with their brief, as `proposed`.
  - `pipeline.yaml` statuses are never edited, as now.
  - `ready.py` reads both files. A `proposed` lot becomes `pending` only when the direction review admits it (§3.3).
  - So the "next prompt" of today's handoffs becomes data that the loop reads.

### 3.2 The driver (`run.sh`, the Mac)

For each tick:

1. `ready.py --json` picks the next lot whose `needs` are met:
   - `cluster` only with a line `cluster_ok: <today>` from Thomas in the inbox;
   - `box` only when no `.autopilot/locks/box` exists;
   - `k8s` only when the context answers.
2. `budget.py check`, as now: 89 % of the window or 90 % of the week stops new lots.
3. Create the lot's worktree (`git worktree add ../wt-<lot> -b <lot-branch>`) and take the branch lock.
4. Run one tick:

   ```
   claude -p "/autopilot --lot <id>" --model <route> \
     --permission-mode auto --permission-prompts none \
     --max-budget-usd <max_usd> --max-turns <max_turns>
   ```

   The tick gets a fresh context. Inside it, a workflow or subagents do the fan-out, and `/loop` or `Monitor` do the outside waits.
5. **The shell verifies, not the model:**
   - the `exit_check` runs;
   - the handoff file exists (40 lines or fewer);
   - the successors are written (zero is allowed, with a reason).

   A lot that fails twice goes to `blocked` plus an inbox entry. Two ticks without a finished lot stop the run, as now.
6. **Every K = 4 lots, or once a day:** a `steer` tick (§3.3).

- **Cloud:** a daily routine runs the same skill with `--where cloud`. It takes only the `cloud` lots, and its branches come back as PRs.
- **Watched runs:** `/goal` stays available for a run that Thomas follows: `/goal Run /autopilot --lot tick after tick until ready.py says nothing is ready; stop after 40 turns`.

### 3.3 The direction review (`steer`)

A tick of its own. Opus, effort high, fresh context.

- **It never reads a lot's transcript, only the artifacts:**
  - the journal since the last review, and the decision log;
  - the inbox and the handoffs;
  - `git log` and the diffs' `--stat`;
  - the metrics (§4).
- **Its fixed anchor** is the four release criteria of [next-wave §1](../playbooks/next-wave.md#1-release-criteria) and the calendar. The question it answers: "did the last lots move a criterion, at a cost in line with the budget, and is the queue the shortest way to the next one?"
- **It writes** `docs/reviews/steering-<date>.md`:
  - per track: on course, drifting or stuck, with one line of evidence;
  - the proposed lots it admits, merges or rejects, with the reason;
  - the queue reordered;
  - the lots to cut.
- **It may:**
  - admit, reorder or drop `pending` and `proposed` lots;
  - add lots;
  - write inbox entries.

  Every change goes to the decision log, marked *assumed: steering*, and Thomas's answer reverts it ([triage policy](../playbooks/triage-policy.md)).
- **It may not:**
  - human gates or `GO`;
  - the items reserved for Thomas;
  - global files (`~/.claude`, `~/.local/bin`): a diff in the inbox only;
  - the cluster;
  - merges to `main`.
- **Drift rule.** Two reviews in a row that mark a track "drifting" pause it, with an inbox entry. A lot whose successor repeats its own goal (the same exit check, nothing new) is rejected as a loop.
- **The evening report** ([next-wave §4](../playbooks/next-wave.md#4-how-the-wave-runs)) opens with the review's summary in five lines.

### 3.4 A cheap gate at the end of each lot (optional)

A `Stop` hook in the tick's settings checks that `docs/briefs/handoff-<lot>.md` exists and that `.autopilot/queue.yaml` carries an entry from this lot. If not, it blocks once, with the reason "write the handoff and the successor lots before stopping".

- `stop_hook_active` keeps it from looping, and the cap of 8 continuations holds.
- Whether Stop hooks run in `-p` is not stated in the docs **[to be validated]**. `/goal`, itself a Stop hook, runs in `-p`.

## 4. Metrics the review reads

Each comes from a script, not from a model:

| Criterion | Metric | Source |
|---|---|---|
| Corpus green | Green pipelines per engine (Nextflow 17, Snakemake 3 after round 7), runs per class | `collect_runs.py`, the matrices of `T1-corpus.md` |
| Central UI live | dev-internal answers, OIDC sign-in | the T5 smoke script |
| MosaiCatcher | last end-to-end result | `T2` Progress |
| UI redesign | pages done out of the pages in `ui-spec` | board list |
| Cost | points per lot, share sent to Refract, lots per day | `budget.py`, `.autopilot/runs/*.jsonl` |
| Distillation | lot types routed to Refract, passes | the T16 table |

## 5. Routing a lot to a model

| `route` | When | Today's evidence |
|---|---|---|
| `refract-box` | A distilled lot type: `server-api-slice`, `progress-section`, the capability row, and the T16 wave-2 types once they pass | T16 §7.8: 12/12 in the box, under the 1.5 × Sonnet target |
| `sonnet` | Mechanical lots: extensions of a skill, docs, small fixes, matrix rows | dev mode §15.5 |
| `opus` | Specs, a new skill type, triage judgement, design (`ui-designer`), the cluster, the `steer` tick | CLAUDE.md, "Agents" |

## 6. Risks

- **Drift that reinforces itself.** The loop decides, logs, then builds on its own decisions. The guard: `steer` reads only artifacts and judges against fixed criteria, and Thomas reads five lines each evening.
- **The queue grows faster than it empties.** Every lot proposes successors. The guard: `steer` admits at most as many lots as were done since the last review, unless a release criterion is blocked.
- **Shared checkouts.** Every lot gets a worktree and a branch lock. The driver refuses a lot whose branch is locked.
- **Box and cluster contention.** Lock files, and `cluster_ok` per day.
- **Docs that promise what the tool does not do.** `send_later` (§2) and the skill's "§4b unattended" item that relies on it.
- **Cloud without the Mac.** Cloud lots must carry everything they need in the repository: briefs, checks, and no memory-only rules. This also bears on the startup cuts (the brief `startup-cuts-a-discuter.md`): rules must not move from CLAUDE.md into the memory.

## 7. What changes, file by file (for T17)

| File | Change |
|---|---|
| `docs/playbooks/pipeline.yaml` | wave W6, step schema with `track`, `brief`, `route`, `where`, `needs`, `max_usd`, `max_turns` |
| `.autopilot/queue.yaml` (new) | proposed and admitted lots |
| `tools/autopilot/ready.py` | reads both files, `needs` gates (cluster_ok, locks, k8s), `--where`, `--lot` |
| `tools/autopilot/run.sh` | worktree and branch lock per lot, `--model` from `route`, `--max-turns`, verification by shell, `steer` every K lots |
| `.claude/skills/autopilot/SKILL.md` | `--lot <id>` mode (one lot from its brief, then the handoff and successors), `--steer` mode; §4b without `send_later` |
| `.claude/agents/steering-reviewer.md` (new) | the direction review: inputs, rights, output format |
| `.claude/workflows/` | `p3-lean`, `p3-batch` moved here as saved workflows; `Workflow(p3-lean)` and `Workflow(p3-batch)` allow rules for `-p` |
| `docs/playbooks/autopilot.md` | new §16 "v2: queue, driver, steering"; §10.4 marked [to be validated] |
| `docs/briefs/` (new) | briefs and handoffs move into the repository (without site details) |
| tests | `tools/autopilot/test_ready.py`: gates, `proposed` vs `pending`, locks; a dry run of `steer` on the last 7 days |

## 8. The build session (T17)

One Opus session, in its own worktree, from `autopilot/integration`. Done when:

- `ready.py --dry-run` lists the right next lots with their model and their gates;
- `run.sh --dry-run` prints the `claude -p` lines it would run;
- a `steer` run on 2026-12-08 to 2026-12-15 writes a review that names the rounds of T1 and T16 correctly.

Then a watched start (`run.sh --weekly 15`, one evening, Thomas reads the review the next morning) before the first unattended run (§9), for example `run.sh --auto --weekly 30` with an optional `--deadline`.

## 9. Autonomous mode: any length of run, no stop and no question (Thomas, 2026-12-15)

Thomas, 2026-12-15: the loop must run on its own for as long as it is given, a night, a day or a weekend, without stopping and without asking. It validates itself against the specs and the roadmap, and uses fresh sessions to save usage. Night is one case, not the goal. This section makes §3 meet that goal.

### 9.1 Every cause of a stop today, and what removes it

| What stops a run today | In autonomous mode |
|---|---|
| A session asks a question (`AskUserQuestion`, or a question in the text) | Ticks run with `--disallowedTools AskUserQuestion`. The skill's `--lot` mode states the [standing rule](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30): inbox entry, recommendation applied, marked *assumed*. A tick whose last message ends with a question is counted as a failed lot (shell check: last line). |
| A human gate, a reserved item or `waiting_human` | **Never stops the run.** The lot is parked and the driver takes the next ready lot from another track. |
| "Nothing ready" | `steer` refills the queue from the roadmap: the calendar weeks of [next-wave](../playbooks/next-wave.md), the tracks' exit criteria, the open `[to be validated]` items, the issues drafted in `docs/reviews/`, and the successors that lots proposed. Only an empty roadmap ends the run. |
| "Two ticks without a finished lot" | Switch track, not stop: the stalled track is paused for the rest of the run with an inbox entry, and the loop goes on with the others. The run stops only if **every** track stalls. |
| The five-hour window | Sleep until the reset (`budget.py` already returns `wait`), then go on. Only the weekly cap (`--weekly N`) and an optional `--deadline` end the run; with neither, it runs until the roadmap or the week's share is used up. |
| A crash, a rate limit, a network error, Refract down | Retry with backoff (1, 5, 15 min), then mark the lot `failed` (its attempts are kept) and take another. A lot stopped by a usage limit goes back to `pending` (skill §3.7). |
| Auto mode refuses an action in `-p` (the turn keeps going; with `denyInsteadOfPrompting` it ends after 20 denials) | The handoff lists the refusals. If the lot needs the refused action, it is parked with an inbox entry, and the permissions are never widened by the loop. |
| The cluster needs Thomas's OK of the day | A line in the inbox, `cluster_ok: 2026-12-15 → 2026-12-16 (≤3 runs, /scratch)`, opens `needs: cluster` lots for that span. Without it they wait, and the loop does other lots. |
| CI on integration PRs | No wait, as in dev mode §15.6. The driver merges its integration PRs itself (squash) after the lot's own checks. `main` is promoted only on green checks, at a milestone. |
| The Mac sleeps, the VPN drops, the terminal closes | The driver runs under `caffeinate -i` inside `tmux` (or a `launchd` job). At each tick it checks the VPN (DNS of `refract.embl.de`, login1) and skips the lots that need what is missing. |
| Thomas works at the same time (a day run) | The loop never uses the shared checkout, only its own worktrees. A track Thomas is working on carries `manual: T11` in the inbox (or a lock file his session takes), and the loop skips it. A branch already locked by another session is never touched. This is the conflict seen on `docs/corpus-r7` (§1). |
| The session's own context fills up | It cannot: every lot is a new `claude -p`. The driver is a shell, and `steer` is a fresh tick. |

### 9.2 Validation by itself, from the specs and the roadmap

No human checks a lot during the run. Three levels, from the cheapest:

1. **Deterministic, every lot (the shell).** The lot's `exit_check`, the focused tests it names, `tools/docs/check.py` when it touched docs, and its handoff and successors. A lot without an `exit_check` cannot be admitted: `steer` must write one when it admits the lot.
2. **Against its spec, lots that change a contract or a screen.** A `verify` tick: Sonnet, fresh, read-only. It gets the lot's diff and **only** the spec sections the brief cites. It answers `conforms` / `deviates` (with the spec line) / `spec-gap`:
   - `deviates` sends the lot back once with the finding;
   - `spec-gap` becomes an inbox entry and a successor lot that writes the spec.

   This is not the per-PR code review that dev mode removed. It checks the lot against the spec, it is cheap, and it reads no transcript. It runs on at most one lot in three, starting with the lots that changed an API or a screen.
3. **Against the roadmap, every K lots and at the end of the run (`steer`).** Does the run move a release criterion? The metrics of §4 decide, not the lots' own reports. "Done means it works in the deployed app" (§15.7): a lot that adds a feature names its check in the deployed app (the minikube smoke script, or the login1 server when `cluster_ok`), and `steer` runs it once per run per feature.

### 9.3 One run, step by step (a night here; a day or a weekend has the same shape)

```
evening   Thomas (optional): inbox answers, cluster_ok, --weekly cap
22:00     run.sh --auto --weekly 30 [--deadline 08:00]   (caffeinate, tmux)
          steer #1: reads the roadmap, admits the run's lots, orders them
loop      ready lot → worktree + lock → claude -p --model <route> (fresh) → shell checks
          → verify (1 lot in 3) → squash-merge to integration → next
          every 4 lots: steer (fresh): course, refill, reorder, pause drifting tracks
          5-hour window full: sleep until the reset; Refract or VPN down: other lots
08:00     steer #final: steering-<date>.md + the five-line summary + evening report screenshots
morning   Thomas reads 5 lines and the inbox; his answers revert what they contradict
```

### 9.4 Usage

- **Fresh context per lot.** A tick starts at about 13.5k tokens of startup (§1 of the T16 note `skill-distill-refract-2026-12-14.md`, PR #515), reads its brief and its files, and ends. Nothing accumulates across lots. `CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000` covers the long lots.
- **The model per lot (§5).** Distilled lot types go to the Refract box. These cost no Claude quota: the T16 night run spent 10.75M tokens, all on Refract.
- **`steer` and `verify`.** These are the only overhead. Every 4 lots, plus 1 in 3, both read artifacts only, never transcripts.
- **Measured, not guessed.** `budget.py ingest-stream` already records each tick. The final `steer` reports points per lot and per track, and the share sent to Refract.

## 10. Decisions (Thomas, 2026-12-15) and what is still missing

### 10.1 Decisions

| Topic | Decision | Effect on the design |
|---|---|---|
| Taste and product decisions | **The recommendation is applied, except for UI.** Product and technical choices follow the standing rule: inbox entry, applied at once, reverted if Thomas disagrees. A UI layout or a canon question is drawn as a `ui-designer` board, then the lot waits for Thomas's choice (`needs: thomas`), and the loop goes on with other lots. | `steer` never picks a board option. A UI build lot depends on a "board chosen" line in the inbox. |
| Where it runs | **The Mac only, with the briefs kept outside the repository** (`../briefs/`, private). | No cloud routine for now. Briefs can keep site details. `where` is dropped from the schema until a cloud queue is wanted. |
| Infrastructure | **minikube freely; k8s dev-internal: deploying is allowed** (the integration image, non-prod values, then the smoke test). **login1 is a production HPC shared by hundreds of users: use it intelligently.** Restarting the login1 server is not among the autonomous rights. | §10.2 gives the login1 policy. Production stays forbidden by the auto-mode rules. |
| Pace and reports | **Two lots at once** (disjoint files), `--weekly 30` by default. **A push notification** when `steer` marks a drift or a stalled track, plus `docs/reviews/steering-<date>.md`. **Stop** with `touch .autopilot/STOP`. | The driver runs at most 2 lot slots, resolves the usual docs conflicts with `resolve_docs.py`, and checks for `STOP` before each tick. |

### 10.2 login1: a policy for a shared production cluster (proposed)

The driver's gate `needs: cluster` opens a lot only when all of these hold. Each one is a shell check, not a judgement:

- **The load of the login node.** `uptime` on login1 (load per core) must be below a threshold. The threshold is set from the round 7 samples, which `queue_report.py` already reads **[to be validated]**. While the load is high, the lot waits and the loop does other work.
- **Our footprint.**
  - At most 3 Spectio runs, and at most 2 pre-pull slots: the issue 27 fix, already built.
  - Nothing heavy runs on the login node itself. Today the image pre-pull (`apptainer pull`, `mksquashfs`) runs there, and it took hours in round 7. A successor lot should move the pre-pull into a SLURM job **[a T1 issue to draft]**.
- **Only our own jobs.** No `scancel` or `scontrol` on any job but ours. `/scratch/tweber` only. Both rules already hold.
- **Time of day.** Large corpus batches start in the evening and at weekends. During working hours, only small runs (one pipeline, `test` profile).
- **A dated span still opens it.** A `cluster_ok: <from> → <to>` line in the inbox. It stays as the switch that turns the policy on for a period. Whether "use it intelligently" replaces the per-day OK of `CLAUDE.md` is Thomas's to confirm (inbox). Until he does, the per-day OK holds.

### 10.3 What is still missing (built or decided in T17 and later)

1. **Goals instead of a roadmap** (Thomas, 2026-12-15). The roadmap changes too often to be written as data.
   - The loop steers by **4 to 6 goals that stay fixed for 4 weeks**, a period with heavy, dedicated usage.
   - Each goal has a measurable "done", a script that measures it, a weight in the budget, and what is out of its scope.
   - Only Thomas changes the goals. Tracks and lots change freely.
   - The goals are defined with Thomas in a back-and-forth session (brief `brief-goals-4-weeks.md`).
   - `steer` measures only these goals, and may split the budget among them according to their gap.
2. **Lots generated from the gap to a goal.** This replaces "lots generated from the specs". When the queue is empty, `steer` takes the goal furthest from done, reads its measure, and writes the next lot, with an `exit_check` that moves that measure.
   - The specs do not create work. They define what "right" means, and `verify` checks the lot against them.
   - Example 1: G1 measures Snakemake at 3/10. The lot: run 2 snakemake-workflows not tried yet and triage them. Its check: 2 new rows in the matrix, each one green or classified.
   - Example 2: the spec of `spectio check` defines exit code 1 as "overlay needed", and no test covers it. The lot: the test, then the code. `verify` compares the diff with that section.
3. **The "works in the deployed app" check per feature.** A smoke script on minikube or dev-internal.
4. **Milestone detection.** When a milestone is reached, the reviews of dev mode run once: `code-reviewer`, `security-reviewer`, `code-simplifier`, `doc-reviewer`.
5. **A reliable usage reading in headless runs.** `budget.py` reads the status line of an interactive session **[to be validated for `claude -p`]**.
6. **The red CI baseline.** `e2e`, `web`, `product` and `osv-scanner` failed on PR #514. Promotion to `main` needs green checks, so it never happens while this baseline stays red. This calls for a lot of its own.
7. **The inbox's growth.** Every assumed decision adds an entry. `steer` writes a daily summary, and entries closed for more than 7 days are archived.
8. **Tests of the driver itself** (`ready.py`, `run.sh`, locks, `STOP`) before the first unattended run.

## 11. Existing infrastructure and patterns to reuse (searched 2026-12-15)

Thomas asked whether a skill or a ready-made setup already does this. None does all of it: local resources, a model per lot, a direction review against a roadmap. But the patterns exist, and most of the driver is already in the repository.

| Source | What it is | What we take | What we leave |
|---|---|---|---|
| **Our own autopilot** (`.claude/skills/autopilot`, `tools/autopilot/run.sh`, `ready.py`, `budget.py`, `lean/p3-*.js`, the dashboard) | One headless tick per process, a budget per tick, deterministic readiness, journal, inbox | **The base of v2**: about 80 % of the driver exists | the gaps listed in §7 and §10.3 |
| **Anthropic, [effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)** | An initializer agent writes the environment, a feature list and a progress file. Each later session reads the progress file and git, advances one feature, and leaves artifacts for the next. | the feature list as the guard against "declared done too early", which is our release-criteria metrics; the progress file plus git as the memory between fresh sessions, which is our handoff and journal | its one-project, one-agent scope |
| **Anthropic, [harness design for long-running apps](https://www.anthropic.com/engineering/harness-design-long-running-apps)** | A planner, a generator and an evaluator. The evaluator tests the running app against criteria. Context resets with structured handoffs. Models overrate their own work, and a separate, skeptical evaluator was easier to tune than a self-critical generator. | the case for a **separate** `verify` and `steer` that read artifacts and the running app, never the generator's own report; the few-shot calibration of the evaluator, done from our past review records | the sprint construct, which later secondary coverage says was dropped **[to be validated]** |
| **Ralph loop** ([official plugin](https://claude.com/plugins/ralph-loop); [write-up](https://paddo.dev/blog/ralph-wiggum-autonomous-loops/)) | A Stop hook blocks the exit and feeds the same prompt back until a "completion promise" or a maximum number of iterations | the completion promise as the shell's stop test, and the maximum iterations | the loop itself: **one context**, the same prompt every time, no queue and no model per lot. The "fresh context per iteration" variant of Ralph is what `run.sh` already does. |
| **Apache [spec-loop](https://magpie.apache.org/docs/tools/spec-loop/readme)** | A spec-driven build loop in the Ralph style: a fresh agent context against a fixed prompt, several headless CLIs, Claude by default | to read before T17: closest to our driver **[to be validated]** | |
| **Spec-driven frameworks** ([Spec Kit](https://github.com/github/spec-kit), BMAD, OpenSpec; [comparison](https://dev.to/willtorber/spec-kit-vs-bmad-vs-openspec-choosing-an-sdd-framework-in-2026-d3j)) | spec, then plan, then tasks, then implement, with human gates between the steps | their **spec → tasks** template, for gap 2 of §10.3 (lots generated from the specs) | the frameworks themselves: our specs, decision log and review rounds already cover them, and adopting one would duplicate `docs/specs/` |
| **Vendored superpowers** (`writing-plans`, `subagent-driven-development`, `executing-plans`) | a plan as a task list, then one subagent per task with a review | already used for P3 | |
| **Claude Code itself** (§2) | `claude -p`, workflows, Stop hooks, `Monitor`, routines | everything in §3 | `/goal` and `/loop` as chaining between lots (one context) |

**Consequence for T17.** T17 does not adopt a framework. It extends our autopilot with:

- **the queue** and the handoff, in the style of the progress file;
- **`verify` and `steer` as separate evaluators**, calibrated on past review records;
- **a spec → tasks step** borrowed from Spec Kit's template, for the lots generated from the specs;
- **Ralph's completion promise** as the shell's stop test.

Read the two Anthropic posts and spec-loop at the start of T17. The details above come in part from secondary coverage **[to be validated]**.

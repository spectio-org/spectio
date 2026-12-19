# Autopilot — running the whole pipeline without driving each step

Status: v0.1 · 2026-10-26.

The steps in [`next-phase.md`](next-phase.md) are not a to-do list for a person. They are the nodes of a pipeline ([`pipeline.yaml`](pipeline.yaml)) that the `/autopilot` skill runs:
- in parallel where it can;
- verifying each step;
- triaging findings by a written policy ([`triage-policy.md`](triage-policy.md));
- committing as it goes.

Thomas is needed in two places only:
- **the inbox** ([`docs/reviews/inbox.md`](../reviews/inbox.md)), answered whenever convenient: work continues meanwhile on reversible assumptions;
- **the `GO` gate** before product code.

![One autopilot tick: ready batch, parallel workers, exit check, doc writer, doc reviewer, strict build, PR, checks, auto-merge; with the budget governor and the inbox](../assets/diagrams/autopilot-loop_light.png#only-light)
![One autopilot tick](../assets/diagrams/autopilot-loop_dark.png#only-dark)

## 1. Why small steps, if nobody runs them by hand

| Reason | Effect |
|---|---|
| Each step has one question and one owner agent | focused context, better findings, less hallucination |
| Each step has an output file and an exit check | the orchestrator can verify instead of trusting a summary |
| Steps declare their dependencies | independent steps run in parallel (wave W1 runs 8 at once) |
| State is in git (`.autopilot/state.json`) | any session can resume: local, cloud, a routine, the headless runner |
| Writers are serialised, builds use worktrees | parallel agents never edit the same files |

The 31 steps collapse into **5 waves**:

| Wave | What runs | Human? |
|---|---|---|
| W1 | 7 review rounds + the cloud-environment spike, all in parallel | no |
| W2 | triage → apply → journeys and API-contract reviews → triage → apply | inbox only |
| W3 | bootstrap / doctor, CI, dev previews, fixture workflows, engine capture, sind, kind + Kueue, scenarios, Playwright | inbox only |
| W4 | synthesis (MVP cut), walking-skeleton plan, **GO** | **yes** |
| W5 | milestone plans, then implementation by subagent-driven development | inbox only |

## 2. The mechanisms underneath

| Layer | Claude Code feature | Role |
|---|---|---|
| One tick | the `/autopilot` skill | read state, run ready steps, verify, triage, commit, print a status line |
| Fan-out inside a step | subagents in parallel; dynamic workflows for large or cross-checked rounds | many reviewers or builders per step, with their results kept out of the orchestrator's context ([workflows](https://code.claude.com/docs/en/workflows.md)) |
| Tick after tick | `/goal` with a completion condition, checked by a separate model after every turn | keeps going without prompts; stops at the condition, or when no progress is made ([goal](https://code.claude.com/docs/en/goal.md)) |
| No per-tool prompts | auto permission mode | a classifier reviews actions ([headless](https://code.claude.com/docs/en/headless.md)) |
| Unattended, machine off | a cloud session, or a routine | keeps running after the laptop closes; a routine can restart a tick nightly ([cloud](https://code.claude.com/docs/en/claude-code-on-the-web.md), [routines](https://code.claude.com/docs/en/routines.md)) |
| Scripted | `claude -p` with stream-json and `--max-budget-usd` | `tools/autopilot/run.sh`, for a VM or CI |
| Dashboard | a private claude.ai artifact with a `db` collection | at the start of a tick, answers typed on the page are copied into `docs/reviews/inbox.md` (skill §0, step 3); at the end, the page is rebuilt and republished (skill §5). Interactive and cloud ticks only, not `run.sh`. Build, permissions and data exposure: `tools/dashboard/README.md` |

## 3. How to run it

**A. Interactive, on your machine, watching.**

```text
/goal Run /autopilot tick after tick until the latest AUTOPILOT status line shows nothing ready and every remaining step is done, waiting_human or blocked. Stop after 60 turns.
```

Use auto mode (Shift+Tab until "auto"), or answer prompts as they come. `/goal` (no argument) shows progress, and `/goal clear` stops.

**B. In the cloud, laptop closed.**
1. Push the repository and install the Claude GitHub App on it.
2. Open claude.ai/code, pick the repository and the "Spectio" cloud environment (see `docs/specs/dev-environment-and-testing.md` §2), and choose auto mode.
3. Paste the same `/goal` line.
4. Check it from your phone. Answers go in `docs/reviews/inbox.md`, in a commit, by telling the session, or on the dashboard (below).

**Answering on the dashboard.** In the dashboard's Decisions view, the owner can answer an open, assumed or partial entry: accept the recommendation, or type an answer. The page applies nothing. The next interactive or cloud tick copies the answer into the entry as `Answer (Thomas, <time>, dashboard)`, and the entry stays open. Until you confirm it in a session message or a commit, the answer counts as an assumed default: the autopilot may go ahead with it only when it picks one of the entry's own options. "Withdraw" on the page works only until the tick has copied the answer; after that, tell the session. An answer typed there only chooses among the entry's options. A human gate (`GO`), a merge, a permission or configuration change, or an edit to `CLAUDE.md`, a skill or a `pipeline.yaml` status still needs a session message or a commit (skill §0, step 3).

**C. Headless, on any machine with Claude Code signed in (a laptop, or a codespace).**

```bash
tools/autopilot/run.sh --weekly 30                # at most 30 points of the weekly window
tools/autopilot/run.sh --until-exhausted          # the rest of the 5-hour window, stop when it resets
tools/autopilot/run.sh --until W3 --tick-usd 15   # no plan budget: a USD cap per tick only
```

Each tick is a separate `claude -p "/autopilot …"`; the shell loop checks the budget before every tick (§6).

**D. Nightly continuation (routine).** Create a routine at claude.ai/code/routines, or with `/schedule` in the CLI:
- repository `weber8thomas/spectio`;
- the Spectio environment;
- schedule: daily at 02:07.

The routine's prompt:

```text
Run /autopilot repeatedly (at most 10 ticks) on branch autopilot/integration, then
update the PR to main with the journal. Read docs/reviews/inbox.md first and apply any
answers. Stop early when nothing is ready.
```

**Steering in between:**
- `/autopilot --dry-run` shows what would run next;
- `/autopilot --only R5` runs one step;
- `/autopilot --until W2` stops after a wave;
- setting a `blocked` step back to `pending` in `state.json` retries it.

## 4. Permissions to add yourself

Agents may not change their own permission rules, so add these yourself. You can put them in `.claude/settings.local.json` for your machine only, or commit them to `.claude/settings.json` for every session, including cloud ones. A complete file, merged with the current settings, is in `tools/autopilot/claude-settings.json` (`cp tools/autopilot/claude-settings.json .claude/settings.json`). It does not deny `git push origin main`, since Claude may merge into `main` for now (inbox #3). The pieces:

```json
{
  "permissions": {
    "allow": [
      "Workflow",
      "Bash(git fetch *)", "Bash(git switch *)", "Bash(git checkout *)",
      "Bash(git merge *)", "Bash(git rebase *)", "Bash(git add *)", "Bash(git commit *)",
      "Bash(git push origin autopilot/*)",
      "Bash(bash dev/doctor.sh *)", "Bash(node tools/canvas/render.js *)",
      "Bash(uvx --with mkdocs-material mkdocs build *)"
    ],
    "deny": [
      "Bash(git push --force *)", "Bash(git push -f *)", "Bash(git push origin main *)",
      "Bash(git branch -D *)"
    ]
  }
}
```

For the budget governor (§6), also add the status-line tap and the limit hook:

```json
{
  "statusLine": {"type": "command", "command": "python3 tools/autopilot/statusline.py", "refreshInterval": 60},
  "hooks": {
    "StopFailure": [{"matcher": "rate_limit", "hooks": [{"type": "command", "command": "python3 tools/autopilot/budget.py limit-hit --reason rate_limit"}]}]
  }
}
```

`Workflow` lets dynamic workflows start without a prompt in `-p` and in scheduled runs ([workflows: approve the plan](https://code.claude.com/docs/en/workflows.md)).

**Context compaction.** Thresholds are in tokens ([model config](https://code.claude.com/docs/en/model-config), [subagents](https://code.claude.com/docs/en/sub-agents)):
- the orchestrator and every agent without its own value compact at **400k** (`autoCompactWindow` in `.claude/settings.json`). Its state lives in git, so a compaction loses only reasoning;
- the reviewers that read whole specs or many sources (`spec-reviewer`, `fact-checker`, `constraints-hunter`, `security-reviewer`, `depictio-liaison`) get **600k** (`autoCompactWindow` in their frontmatter), so their evidence is not summarised away mid-round;
- the reviewers that read one diff or a few pages (`doc-reviewer`, and `code-reviewer` and `code-simplifier` once added) get **200k**.

Do not set `CLAUDE_CODE_AUTO_COMPACT_WINDOW` for autopilot runs: it overrides the agents' own values. Two points are **[to be validated]**: the frontmatter field needs Claude Code v2.1.296 or later, and a value above the model's context window should mean compaction at that window.

Protect `main` with a GitHub branch rule that requires a PR and a review. The autopilot only pushes `autopilot/*` branches and opens PRs.

## 5. Budget and safety

- **Cost.** Each tick fans out several agents; W1 alone starts about 15 to 25 agents. Bound a run with `--max-budget-usd` (headless), a turn clause in the `/goal` condition, or `--until <wave>`. Dynamic workflows show a "Large workflow" warning above 25 agents. Start with `--until W1` to see the real cost of one wave.
- **Reversibility.** Every change is a commit on `autopilot/integration`, and every triage decision is in the review file and the journal. Assumptions are labelled in the specs.
- **No silent weakening.** The orchestrator may not edit exit checks or statuses in `pipeline.yaml`, and it merges into `main` only through the promotion PR, once every check passed (allowed by Thomas for now, inbox #3).
- **Failures.** A step that fails twice becomes `blocked`, with an inbox entry. Two ticks without progress make `/goal` judge the condition impossible, and the run stops.

## 6. Budget governor: a share of the weekly window, or until the quota runs out

Spectio is a side project, so the autopilot spends only what Thomas gives it. How it was built and tested: [F7](../progress/W0/F7.md). The budget is set when a run starts, at any time of the week:

| You say | Command | What happens |
|---|---|---|
| "use 30 % of my week" | `run.sh --weekly 30`, or `/autopilot --budget 30%w` | at most 30 percentage points of the weekly window, counted from now; if the 5-hour window fills first, the loop waits for its reset and continues |
| "use 40 % of this 5-hour window" | `run.sh --five-hour 40` | the same, on the 5-hour window |
| "eat the rest of my quota" (Wednesday 11:00, window resets 15:00) | `run.sh --until-exhausted` | runs until the 5-hour window is used up, and stops when it resets at 15:00 at the latest |
| "the rest of my week, but stop at 18:00" | `run.sh --until-exhausted --window seven_day --deadline 18:00` | runs until the weekly window is used up or 18:00 |

**Where the numbers come from** (sources: `docs/research/budget-and-telemetry-2026-10-26.md` §A1):
- Claude Code exposes plan usage only to the **status line**: `rate_limits.five_hour` and `seven_day`, each with `used_percentage` and `resets_at`, for Pro and Max subscribers, after the first answer of a session.
- `tools/autopilot/statusline.py` writes them to `.autopilot/usage.json` (the readings are account-wide, so other use of the plan during the run counts too).
- No environment variable, CLI command, hook input or OpenTelemetry metric reports the remaining quota.
- Headless ticks (`claude -p`) have no status line. The governor then estimates: the last live reading plus the USD reported by each tick (`total_cost_usd`) times a percent-per-USD ratio. The ratio is calibrated from live readings (median of the last 20 samples), or given with `--pct-per-usd`.
- With no reading at all, say where you are: `--now 42`, read from `/usage`.
- Not to be confused: `.autopilot/usage.json` holds these rate-limit readings and is gitignored; `.autopilot/usage/` holds each session's committed token counts for the dashboard (`tools/dashboard/README.md`).

**The rules** (`tools/autopilot/budget.py`, tested in `test_budget.py`):
1. **Points, not levels.** The budget counts points consumed since the start, summed over readings, so a weekly reset during the run does not reset the budget.
2. **A batch is sized to fit.** Before each tick, `budget.py check --kinds <kinds of the ready batch>` estimates each step from the median cost of past steps of the same kind, and returns how many fit under the remaining budget minus a margin. The margin is the larger of 2 points and the largest step estimate. The tick runs with `--max-parallel` set to that number.
3. **Wait, or stop.**
   - When the 5-hour window is full but the weekly budget is not, the loop sleeps until `resets_at` + 2 min.
   - It stops when the budget is used, the deadline passes, a plan limit is hit, nothing is ready, or two ticks finish no step.
4. **Limits are detected, throttles are not counted.** The `StopFailure` hook with matcher `rate_limit`, or a stream `api_retry` with error `rate_limit` after the last retry, writes `.autopilot/limit-hit.json`. A capacity throttle ("not your usage limit") is retried and does not count.
5. **A step stopped by a limit does not use up a retry.** It is set back to `pending` with the note `limit`.
6. **Visible.** The AUTOPILOT status line ends with `budget=12.4/30pt 7d (live, window 52%)`.

**Interactive runs (`/goal` or `/loop`).**
- The tick runs `budget.py check` itself before dispatching (skill §1).
- Auto-continue at the usage limit covers only waits under 24 hours, and at most two of them. It never covers the weekly limit, and it does not apply to Remote Control.
- The weekly budget is therefore always enforced by the governor, not by waiting.

**[to be validated]**
- whether the status line runs in cloud sessions;
- the exact payload of `claude -p` when the plan limit is hit, including any `rate_limit_event` message. `budget.py ingest-stream` reads it when present.

## 7. Docs in the loop

*Note 2026-11-04:* P3 tasks are documented once per batch ([§11](#11-batches-of-p3-tasks-thomas-2026-11-04)).

Every step leaves its pages (`docs/specs/documentation-system.md` §3). The pages so far are under [Progress](../progress/index.md); the foundations wave W0 is [F1](../progress/W0/F1.md) to [F7](../progress/W0/F7.md).

**During the step:**
- `doc-writer` keeps the step's Progress page (`docs/progress/<wave>/<step>.md`) up to date;
- `diagram-artist` and `media-capture` produce the figures and media the step kind requires.

**After the exit check:**
- the tick runs the docs gate (`documentation-system.md` §3.3);
- `doc-reviewer` scores the pages with a fresh context.

**Outcome:**
- `changes` sends the step back to `doc-writer`, at most twice, then the step is `blocked`;
- `approve` lets the step reach `done`, and its PR body is generated from the Progress page;
- the tick appends the `doc-reviewer` verdict line, with its score out of 14, to `.autopilot/journal.md`, and the Progress page records `review_score` and `review_ref` ([documentation-system §3.3](../specs/documentation-system.md#33-the-docs-gate-run-by-autopilot-after-every-step-and-by-ci-on-every-pr) item 6). *(assumed — pending Thomas, inbox #30)*

## 8. Pull requests and auto-merge

**One PR per step**, from `autopilot/<step-id>` into `autopilot/integration`, and a running promotion PR `autopilot/integration → main`.

**When a PR merges by itself** (`documentation-system.md` §8): bodies carry the docs, figures and media, and GitHub's native auto-merge merges them once:
- the required checks pass;
- the `doc-reviewer` review approves.

**Where auto-merge applies.**
- PRs into `autopilot/integration` always auto-merge.
- The promotion PR to `main` is merged by the autopilot (merge commit) once every check passed and doc-reviewer approved: Thomas allowed it for now (inbox #3, 2026-10-26). Without that permission, it auto-merges only when the repository variable `AUTOMERGE_MAIN=true`.

**Never auto-merged:** `human_gate` steps, the release PR, and changes to workflows, settings, auth code or `pipeline.yaml`.

**One-time setup, done by Thomas.** Agents cannot change repository settings:

```bash
gh repo edit weber8thomas/spectio --enable-auto-merge --delete-branch-on-merge
for b in main autopilot/integration; do
  gh api -X PUT "repos/weber8thomas/spectio/branches/$b/protection" --input - <<'JSON'
{"required_status_checks": {"strict": true, "contexts": ["ci-ok", "docs-gate", "pr-body"]},
 "enforce_admins": false,
 "required_pull_request_reviews": {"required_approving_review_count": 1, "require_code_owner_reviews": true},
 "restrictions": null, "allow_force_pushes": false, "allow_deletions": false}
JSON
done
gh variable set AUTOMERGE_MAIN --body false   # set to true to let CI merge into main
```

**Required checks and code owners** (D4, decided by Thomas in inbox #26, 2026-10-27).
- **Three required checks:** `ci-ok`, `docs-gate` and `pr-body`. `ci-ok` is the aggregate job of `ci.yml` and stands for the security checks and the pipeline matrix ([`dev-environment-and-testing.md` §11](../specs/dev-environment-and-testing.md#11-ci-workflows)). The pipeline legs are no longer listed: they run only when their paths changed, and a required check that never reports blocks the PR for ever.
- **`require_code_owner_reviews`** makes `.github/CODEOWNERS` binding. A PR that touches workflows, `.claude/`, `pipeline.yaml`, the autopilot, the scanners' exception files or auth code needs Thomas's approval. Without it, a PR could switch off its own security gate, for example by editing `tools/ci/security.sh`.
- **Open point.** GitHub does not let an author approve their own PR. If the autopilot opens PRs under Thomas's account, those PRs can merge only through an admin bypass, which `"enforce_admins": false` keeps possible. A separate identity for the autopilot would allow `"enforce_admins": true` **[to be validated: which identity the autopilot pushes with]**.

## 9. Code review in the loop

*Note 2026-11-04:* for P3 tasks, the security review runs on sensitive paths only, the fix loop has one round, and the simplifier runs once per batch ([§11](#11-batches-of-p3-tasks-thomas-2026-11-04)).

*Note 2026-10-29 (inbox #52 (b), [log](../decisions/log.md#2026-10-29-go-for-the-whole-p1-plan-with-five-changes)):* tooling and test-only changes need tests and one review; product code and security boundaries keep the full `review-code` below. `CLAUDE.md` still states the stricter rule until Thomas edits it.

Every step that changes code, a `build` step or a spike whose code a later step reuses, goes through the `review-code` (`.claude/skills/review-code/SKILL.md`) skill. It runs after the exit check and before the docs (§7).

1. **`code-reviewer`** reads only the step's prompt, the owning spec, the diff `base..HEAD` and the worker's report. It checks requirement fit, correctness, tests, and the Karpathy guidelines: simplicity first, surgical changes. It returns `approve`, `changes` or `block`. In parallel, **`security-reviewer`** reviews the same diff for every step, whatever it touches (Thomas, 2026-10-27); a step is done only when both approve, and security blockers and majors are always fixed.
2. **Fix loop.** On `changes`, the worker that built the step fixes the blockers and majors in its worktree. After two rounds the step is `blocked`, with an inbox entry, unless a security blocker or major is still open: then the rounds go on until it is fixed (inbox #75).
3. **`code-simplifier`** then shrinks the step's own diff without changing behaviour, re-running the step's tests. A failed simplification is reverted and never blocks the step.

The step's `base` commit is recorded in `state.json` when it starts. Findings go to `docs/reviews/code/<step>.md` (prefix `CR-`), and the `CODE` report line goes into the Progress page. In W5, subagent-driven-development already reviews each task. The task reviewer gets the Karpathy guidelines as global constraints, and `review-code` runs once on the whole branch before it is finished (P3 in [`next-phase.md`](next-phase.md)).

## 10. Unattended mode (Thomas, 2026-10-30)

Thomas, in the session of 2026-10-30: the autopilot should depend only on its own recommendations, run quietly in the session, and keep writing specs, docs and figures in the background. [Decision log](../decisions/log.md#2026-10-30-unattended-mode-standing-rule-quiet-session-one-workflow-per-p3-task).

1. **Standing rule: recommendations are applied.** Every question the autopilot would ask goes to `docs/reviews/inbox.md` with options and a recommendation, and the recommendation is applied at once, marked *(assumed — standing rule, inbox #n)*. Nothing is asked in the session. Thomas reviews the inbox when he wants and his answer reverts what it contradicts (`triage-policy.md`). Only these still stop and wait: the human gates of `pipeline.yaml` (`GO`), irreversible actions, money, legal effect, and commitments of other people (`triage-policy.md`, "Reserved for Thomas"). The "Never" list of the goal is unchanged.
2. **Quiet session.** In the session the autopilot writes only:
   - one line when a step or task merges (PR, squash sha);
   - a blocker, with what it needs;
   - at the end of a run, the two status lines of `ready.py` and what waits on Thomas.

   Progress, findings and fixes go to the journal, the Progress pages and the review records, as before. A reminder that the session has been silent is answered in one line.
3. **One workflow per P3 task.** *(Since 2026-11-04, per task and per batch: [§11](#11-batches-of-p3-tasks-thomas-2026-11-04).)* Each P3 task runs as the saved workflow `.claude/workflows/p3-task.js`: build in its own worktree (test-driven), `code-reviewer` and `security-reviewer` in parallel with the fix rounds of §9, defects among the minors fixed after approval and re-reviewed once, `code-simplifier`, then `doc-writer` and `diagram-artist` in parallel and `doc-reviewer` with up to two revisions. The orchestrator then pushes, opens the PR, merges when CI is green, promotes to `main`, records cost and state, and starts the next task while the budget check answers `go`.
4. **Chaining without a `/goal`.** **[to be validated]**: `send_later` and self check-ins are not documented in Claude Code (read 2026-12-15); v2 chains lots from the shell instead ([§16](#16-autopilot-v2-queue-driver-steering-thomas-2026-12-15)). A cloud session cannot type `/goal` for itself. The orchestrator keeps the run going with self check-ins (`send_later`): one to re-check CI on an open PR, one to start the next tick when a tick ends with work ready and budget left. It stops when the budget check answers `stop`, nothing is ready, or a human gate is reached, and says so once.

## 11. Batches of P3 tasks (Thomas, 2026-11-04)

*Note 2026-11-10:* task size, review (defect minors no longer get a fix round of their own), docs, workflows (`tools/autopilot/lean/`) and promotion changed in [§14](#14-feature-sized-tasks-fewer-gates-per-credit-thomas-2026-11-10).

Thomas, in the session of 2026-11-04: review and document in larger batches, so that small tasks do not each pay the full docs and review loop. [Decision log](../decisions/log.md#2026-11-04-p3-tasks-run-in-batches-docs-figure-doc-review-simplify-and-promotion-once-per-batch). It changes §7, §9 and §10 item 3 for P3 tasks; other step kinds are unchanged.

1. **Per task, `p3-task` workflow.**
   - Build in its own worktree, test-driven.
   - `code-reviewer` on every task.
   - `security-reviewer` only when the diff touches a sensitive path (below), or when the task is a security task (the dev-env §15.3 tasks run with `security: 'always'`).
   - **One fix round** for blockers and majors; more only while a security blocker or major is open (inbox #75). Defects among the minors are still fixed after approval; other minors go to the batch's follow-up list.
   - Short docs (`documentation-system.md` §3.5).
   - Since 2026-11-09 the per-task loop is lean: [§13](#13-a-shorter-build-cycle-thomas-2026-11-09) items 7 and 8.
   - The orchestrator pushes, opens the PR with the `no-figure` label, and squash-merges it into `autopilot/integration` when CI is green. There is no promotion to `main` per task.
2. **Sensitive paths.** The list is owned by `SENSITIVE` in `.claude/workflows/p3-lean.js` (the older `p3-task.js` and `p3-batch.js` were removed on 2026-12-09 for the lean scripts, which moved from `tools/autopilot/lean/` to `.claude/workflows/` on 2026-12-15 so that `claude -p` runs them as saved workflows, [§16](#16-autopilot-v2-queue-driver-steering-thomas-2026-12-15)). It covers:
   - the HTTP surface, file access and spool input;
   - run directories and stage config;
   - the runner and the web views of untrusted content;
   - engine bridges, CI and dependencies;
   - names like auth or token.

   The paths come from the worker and from `code-reviewer`'s own `git diff --name-only`. A sensitive path found in any round starts the security review on the whole task.
3. **A batch** is 3 to 5 merged tasks, or fewer when a milestone ends. Then the orchestrator runs `p3-batch` (now `.claude/workflows/p3-batch.js`) on the batch's range of `autopilot/integration`:
   - one `code-simplifier` pass on the batch diff; a change over 20 lines is re-reviewed by both reviewers, and reverted if they find a blocker or major;
   - the full Progress page, media and one figure;
   - `doc-reviewer` with up to two revisions.

   Its PR is merged like a task PR. Then **one promotion PR to `main`** per batch.
4. **Models.** `doc-writer`, `doc-reviewer` and `code-simplifier` run on sonnet. The build worker, `code-reviewer`, `security-reviewer` and `diagram-artist` keep their models.
5. **Cost by kind.** The orchestrator records each `p3-task` run as `--kind build-task` and each `p3-batch` run as `--kind docs` (`tools/autopilot/budget.py record-cost`). The 39 earlier `build` records are the old full flow, so the new kinds keep the comparison clean. Until three samples of a new kind exist, `budget.py` uses its default prior.

## 12. Screenshots of each round for Thomas (Thomas, 2026-11-08)

Thomas, in the session of 2026-11-08: "Je veux des screenshots des améliorations à chaque round" ([inbox #124](../reviews/inbox.md#124-decided-screenshots-of-each-rounds-improvements), [decision log](../decisions/log.md#2026-11-08-screenshots-of-each-round-for-thomas-inbox-124-thomas)).

1. **When.** After each P3 task or batch merges, or when a step stops on a question, the orchestrator sends Thomas screenshots of what it changed, in the session (`SendUserFile`), with a one-line caption each.
2. **What.** A screen change: the real UI, rendered with `tools/media/shots.py` or Playwright from the built wheel, desktop and, when the change touches it, phone. A CLI, test or CI change: a terminal capture of the real command output (the `RESULT` lines, the test summary). Before and after when there is a before.
3. **Where.** Scratchpad PNGs are enough for the session. Shots that a Progress page or guide keeps go through `docs/assets/media.yaml` in the batch docs (§11), as before.
4. **Hygiene.** Demo data only: no real hostnames, users, tokens or paths (documentation-system rules for media).

## 13. A shorter build cycle (Thomas, 2026-11-09)

*Note 2026-11-10:* items 3 and 4 (re-review and docs per task), 5 (300-line cap), 6 and 7 (2 tasks in flight) are replaced by [§14](#14-feature-sized-tasks-fewer-gates-per-credit-thomas-2026-11-10).

Thomas, 2026-11-09: "Réduis encore le cycle développement niveau ci et testing, bcp trop long". Measured on FU-P3-86a: CI takes about 4.5 minutes; the agent loop (build, two reviews, two fix rounds, re-reviews, docs) took about 75 minutes. The loop is what is cut. It changes §11 for P3 tasks.

1. **Tests by scope.** The worker runs the tests of the files it touched and the test files the task names, then ruff and mypy on the touched packages. The full suite runs in CI only. Reviewers run only the step's test files.
2. **Coupled tasks build together.** Tasks of one plan that touch the same module and are reviewed against the same spec section run as one `p3-task` (example: FU-P3-86b, -86c and -86d), so they pay one review loop.
3. **Re-review only what was raised.** After a fix round, only the reviewer that raised a blocker or major re-reviews, and only on the fix diff.
4. **Docs per task without an agent.** The orchestrator writes the task's review record, Progress lines and PR body from the reviewers' reports; `doc-writer` runs once per batch.
5. **Target (Thomas, 2026-11-09, later the same day):** "je veux du 10 15 min si possible et 30min grand max" for one task, from start to merge. So a task is sized to fit: one module and at most about 300 changed lines; a larger plan item is split before it starts. One review pass per task: `code-reviewer`, plus `security-reviewer` in parallel only on sensitive paths. One fix round, checked by the tests and by the reviewer that raised the item only when it was a blocker. A task over 30 minutes is stopped at its next step and split.
6. **CI.** A path filter that skips the engine and e2e jobs on docs-only PRs would cut CI further. It changes `.github/workflows/`, so it is prepared as its own PR and waits for Thomas.
7. **The lean per-task workflow (Thomas, 2026-11-09: "Optimise simplifie et réduits pour limiter couts").** It replaces the per-task part of §11 item 1 and items 3 and 5 above where they differ:
   - **Tests in scope only:** the tests of the touched files and of the task; the full suite runs in CI. A board-only task runs no test: it is rendered and looked at.
   - **One review pass** (`code-reviewer`, plus `security-reviewer` on sensitive paths) that must report every blocker and major at once.
   - **One fix round** covering the majors and the defect minors.
   - **A verify-only check** of those IDs on the fix diff, at low effort. It raises no new findings: anything new it sees is a minor for the batch's follow-up list.
   - **Short docs at low effort:** the review record, a short Progress section and the PR body.
   - **At most 2 tasks in flight**, to cut Progress and inbox merge conflicts and CI reruns.
8. **Fix with the simplest rule (lesson of FU-P3-106a).** Fix a defect minor with the simplest rule that removes it. When a fix round opens new majors on the same mechanism, replace that mechanism with the simplest rule instead of iterating on it. In FU-P3-106a, a batch-halving heuristic added while fixing round-1 minors opened new majors in rounds 2 to 4; round 5 removed it for "only an over-cap batch is split" ([P3-fu106a record](../reviews/code/P3-fu106a.md)).

## 14. Feature-sized tasks, fewer gates per credit (Thomas, 2026-11-10)

Thomas, 2026-11-10: more features per session and per week, within the credits he gives each run; less test, CI and docs time; no pause between waves. An outside audit of the journal, `costs.jsonl` and git history ([decision log](../decisions/log.md#2026-11-10-feature-sized-tasks-and-fewer-gates-per-credit-thomas)) found that each feature was cut into many PRs that each pay the same fixed loop, and that more than half the commits were bookkeeping. This section replaces §11 and §13 where they differ.

1. **A task is a feature slice.** One user-visible change, end to end: its spec decision, the boards of a new screen, the server and the web code it needs. About 800 changed lines at most, tests included; split only above that, or when the parts touch unrelated modules. No standalone spec or board PR before the code unless Thomas asks for a pre-review or the design is security-sensitive (§11 item 2 paths). This replaces the 300-line cap of §13 item 5.
2. **Up to 4 tasks in flight**, on disjoint modules (replaces §13 item 7, "at most 2"). Two tasks that touch the same module run one after the other.
3. **Review per task.** One `code-reviewer` pass; `security-reviewer` only on sensitive paths (unchanged). A fix round runs only for blockers and majors; defect minors ride along in it, otherwise they join the batch's follow-up list. The verify-only check runs after a blocker or any security finding, so security blockers and majors stay fixed and verified (inbox #75); tests and CI check the rest.
4. **Docs per task:** the review record (with the task's assumptions) and the PR body. No Progress section and no local site build: CI's `docs-gate` builds the site on every PR ([documentation-system §3.5](../specs/documentation-system.md#35-docs-per-batch-of-p3-tasks-thomas-2026-11-04)).
5. **Per batch:** one `code-simplifier` pass (re-reviewed above 20 changed lines, as before) and the Progress sections. **Per milestone end** (`p3-batch` with `milestone: true`): the figure and `doc-reviewer`.
6. **Promotion to `main` once per session run** (at its end) or at a milestone end, not per batch.
7. **Bookkeeping once per batch.** Journal, `state.json` and cost records are committed once per batch and at the end of the run, not per PR. The session line per merge (§10 item 2) stays.
8. **Questions.** An inbox entry only for a question with no safe default or a reserved item (`triage-policy.md`). Assumptions go to the task's review record and, when they decide behaviour, to the decision log.
9. **Follow-ups.** A minor is folded into the next task that touches the same module; it gets no FU id of its own. The open follow-up list is reviewed once per milestone.
10. **Waves chain.** The run does not pause at a wave boundary: it goes on to the next ready steps while the budget check answers `go`. The human gates of `pipeline.yaml` still stop it.
11. **CI by path.** `ci.yml` skips `unit`, `product`, `web` and `e2e-local` on a PR that changes only `docs/`, `design/`, `.autopilot/`, `mkdocs.yml` or top-level Markdown files; `security`, `docs-gate` and `pr-body` run on every PR, and pushes to `main` run everything but the nightly corpus (this delivers §13 item 6).

## 15. Dev mode: features first, gates at the milestone (Thomas, 2026-11-26)

Thomas, 2026-11-26: too many validation steps; review and simplify agents run too often, and features move too slowly. Until Thomas ends it, this section replaces §11, §13 and §14 where they differ ([decision log](../decisions/log.md#2026-11-26-dev-mode-features-first-gates-at-the-milestone-thomas)).

1. **No review per PR.** One `code-reviewer` pass per milestone, on the milestone's diff. Per PR, only a `security-reviewer` pass when the diff touches a sensitive path (sessions and auth, secrets, commands sent to a scheduler or a shell, user-supplied file paths); its blockers and majors are fixed in the PR, with no second pass. Minors are not fixed in the PR.
2. **`code-simplifier` once per milestone**, never per PR or batch.
3. **Short docs.** The PR body keeps its four headings with a line or two each. A spec changes only when a contract changes. `doc-reviewer` runs only for the promotion to `main`.
4. **Bigger lots.** One PR per feature, small fixes grouped into one PR. Each lot goes to an agent dedicated to its area (server, web, infra) so that code stays consistent.
5. **Builders.** Sonnet agents for the web and short lots; Refract only for well-framed server lots, handed to Sonnet after one timeout.
6. **Tests at the milestone.** A builder writes tests for the new behaviour and runs only those files. Full suites (pytest, vitest, Playwright, the SLURM e2e) run at the milestone. Integration PRs never wait for CI; the promotion to `main` still needs green checks.
7. **Done means it works.** A feature is done when it runs in the deployed app (minikube, or the login node) and its result is shown: a screenshot or the command output.
8. **Leaner still** (Thomas, 2026-11-26, later the same day). There is no reviewer at all on an ordinary feature PR. The security pass stays for the sensitive paths of item 1. A builder writes the code and the tests for its new behaviour, checks the feature quickly on minikube or locally, and stops there: it does not polish, re-run broad suites or write long reports. Docs are only the PR body and a dated spec line when a contract changes. End-to-end runs with real pipelines come when a feature is complete, not per PR.
9. **Agent efficiency.** Each brief is short and self-contained, names the files to start from and has one "done when" command. Lots are feature-sized with disjoint files, so that 3 or 4 run in parallel. A lot that stalls or times out once is taken over, not retried as is. The orchestrator reads diffs and command tails, never whole transcripts.
10. **CI at milestones only** (Thomas, 2026-12-15). Full CI and the broad checks run at the end of a milestone, not on every lot or PR. A milestone is a goal of the four-week goals reached; at each one, `code-reviewer`, `security-reviewer`, `code-simplifier` and `doc-reviewer` run once, and `main` is promoted. The workflow triggers are cut down, and the red baseline (`e2e`, `web`, `product`, `osv-scanner`) fixed, by a lot of its own (W6 `CI-MILESTONE`). [Decision log](../decisions/log.md#2026-12-15-four-week-goals-five-release-criteria-cluster-span-ci-at-milestones-thomas).

## 16. Autopilot v2: queue, driver, steering (Thomas, 2026-12-15)

Design and its reasons: `docs/research/autopilot-v2-2026-12-15.md` (§3, §9 and §10). The direction comes from the four-week goals ([decision log 2026-12-15](../decisions/log.md#2026-12-15-four-week-goals-five-release-criteria-cluster-span-ci-at-milestones-thomas)). The model decides inside a lot, the shell decides between lots, and a separate review decides on the direction.

1. **The queue.**
   - The planned lots are wave `W6` of `pipeline.yaml`, as `kind: lot` steps with `track`, `goal`, `brief`, `route` (`opus` | `sonnet` | `refract-box`), `needs` (`cluster`, `box`, `k8s`, `thomas`, `vpn`), `exit_check`, `max_usd`, `max_turns`, `writes` and an optional `branch`.
   - Lots proposed by lots go to `.autopilot/queue.d/<lot>.yaml` as `proposed`; the direction review admits them.
   - A lot with no `exit_check` is never ready. Statuses live in `state.json` and only the driver writes them.
2. **Briefs stay private.** A `brief` is a path under the briefs folder beside the repository (`SPECTIO_BRIEFS`, else `<main checkout>/../briefs`), and so are the handoffs (`handoffs/handoff-<lot>.md`). Nothing site-specific enters the repository.
3. **Gates** (`ready.py --auto`, each a shell-level fact, not a judgement):
   - `cluster`: a `cluster_ok: <from> → <to>` line in the inbox covers today;
   - `box`: no `.autopilot/locks/box`;
   - `k8s`: the context answers;
   - `vpn`: the Refract host resolves;
   - `thomas`: a `board chosen: <lot>` line exists;
   - a `manual: <track>` line, or a track paused by the driver, skips the track;
   - a branch held by a live lock is skipped.
4. **The driver** (`tools/autopilot/run.sh --auto`, the Mac, under `caffeinate`):
   - each lot runs in its own worktree (`../wt/<lot>`), as a fresh `claude -p "/autopilot --lot <id>"` with the lot's model, `--max-budget-usd` and `--max-turns`, with `AskUserQuestion` disabled and permission prompts answered "no";
   - at most two lots at once, on different tracks with disjoint `writes`;
   - the shell then checks the `exit_check`, a handoff of 40 lines or fewer, the successors (a `.autopilot/queue.d/<lot>.yaml` file, even `lots: []`, or a handoff line `successors: none…`, any case, with an optional leading `- ` or `**`), and that the last line is not a question (`tools/autopilot/lotcheck.sh`);
   - a passing lot is squash-merged into the integration branch;
   - a lot that fails twice is `blocked`, with an inbox entry; a track that fails twice is paused for the run;
   - the five-hour window is slept through; `touch .autopilot/STOP` ends the run.
5. **Verify.** On one lot in three among those with `verify: true` (an API or a screen changed), `/autopilot --verify <lot>` (Sonnet, read-only) compares the diff with the spec sections the brief cites: `conforms`, `deviates` (the lot fails, with the finding) or `spec-gap` (inbox entry + successor).
6. **Steer.** Every four lots and at the end of a run, `/autopilot --steer` (Opus, fresh, `.claude/agents/steering-reviewer.md`):
   - it reads artifacts only and measures only the goals;
   - G1 has a script: `python3 tools/autopilot/goal_g1.py [--since D --until D] [--json]` gives the first-try share, the Refract share, the lots done per 24 h window and the lot cost per model (steer and verify left out) from the journal;
   - it admits, reorders or rejects lots, and writes new ones from the largest gap;
   - it writes `docs/reviews/steering-<date>.md`;
   - a "drifting" or "stuck" verdict sends a notification.
7. **Saved workflows.** `p3-lean` and `p3-batch` are in `.claude/workflows/`. `tools/autopilot/claude-settings.json` allows them (`Workflow(p3-lean)`, `Workflow(p3-batch)`), and the driver passes that file with `--settings`.
8. **Commands.**
   - `python3 tools/autopilot/ready.py --auto --dry-run`: the next lots, their model and their gates.
   - `tools/autopilot/run.sh --auto --dry-run`: the `claude -p` lines it would run.
   - A watched run: `tools/autopilot/run.sh --auto --weekly 15 --max-ticks 1 --only <lot>`.
   - A night: `tmux new -d -s autopilot 'tools/autopilot/run.sh --auto --weekly 30 --deadline 08:00'`.
9. **After run 1** (2026-12-15: 7 lots done, then the run ended at 20:25 with every track paused).
   - A lot that continues a branch reuses the worktree that already holds it.
   - "Nothing ready" no longer ends the run: the driver steers, waits 30 min, and steers again every fourth idle tick. It ends after 16 idle ticks (`AUTOPILOT_IDLE_S`, `AUTOPILOT_IDLE_MAX`).
   - A track paused by the driver comes back after 2 h (`AUTOPILOT_PAUSE_MIN`).
   - lotcheck keeps a failed check's whole output in the main checkout's `.autopilot/runs/<ts>-<lot>.check.log` and ends its one-line `FAIL exit_check` with the path.
   - The driver also pushes after each `steer` and at the end of a run.
   - `steer` writes focused exit checks (never a whole suite), continues a failed lot on its own branch, and routes a lot whose type has a distilled skill to `refract-box`.
   - A `refract-box` lot runs as `/autopilot --lot <id> --route refract-box` when the VPN probe says up (the lot then dispatches through `refract-dispatch`), else as a plain Sonnet lot. The journal line names the route used: `(sonnet)`, `(refract)` (only when the run log holds a `refract-agent` call) or `(refract→sonnet: vpn down)`.
10. **After run 2** (2026-12-16).
   - lotcheck fails a lot whose handoff first line starts with `<lot> blocked` (G5-LABID-LOCAL was merged as done while it declared itself blocked).
   - `run.sh --auto --allow-over-90` tells `steer` that Thomas allows admission above 90 % of the week for this run; without it, `steer` follows the CLAUDE.md 90 % rule (it refused every admission from 12:27 to 14:00 on run 2, [inbox #200](../reviews/inbox.md)). The budget loop still stops the run at its limit.
   - The driver removes a lot's clean worktree once it is merged or blocked (its branch stays; `AUTOPILOT_KEEP_WT=1` keeps it): run 2 left 16 worktrees, about 6 GB.
   - lotcheck stops an `exit_check` after `AUTOPILOT_CHECK_TIMEOUT` seconds (default 1800): on 2026-12-17 a check that re-ran `minikube start` hung for 8.5 h and froze the run.
   - Local disk as little as possible (Thomas, 2026-12-17): pipelines, images and engine caches go to remote hosts; a lot that must run locally cleans up and reports its disk use; an `exit_check` never boots a cluster (autopilot skill §6 item 4b, `steering-reviewer.md`).
   - `budget.py` ignores a usage reading whose reset time is past (stale statusline data) instead of reading it as 0 %: on 2026-12-17 one zeroed the week (driver 11 %, account 42 %). A real reset arrives as a fresh reading with a later reset time.
   - When nothing is ready and nothing changed since the last steer (no commit other than steer ticks, no inbox change, no new handoff) and no track is paused by the driver, the run ends instead of calling another steer ([inbox #212](../reviews/inbox.md), option a). A Thomas answer starts the next run.
11. **Reporting page** (Thomas, 2026-12-18). `tools/dashboard/reporting.py` builds one self-contained page from the journal, `state.json`, the queue files, the T1 corpus matrices (the newest copy among the integration branch and `origin/docs/corpus-*`) and the `spectio check` verdict counts: lots done and failed per day, goal and route, the blocked lots, the recent attempts, corpus runs per round and engine, the latest result per pipeline, and the G4 verdicts. The driver rebuilds it in the shell after every round of lots and at the end of a run, into `.autopilot/runs/reporting/index.html`, which reloads itself every 5 minutes in a browser (Thomas, 2026-12-19: more often than each steer; no model call). The private claude.ai artifact (slug in `$BRIEFS/reporting-artifact.txt`, outside the public repository) is updated only from an interactive session: a headless `claude -p` has no artifacts tools (tried 2026-12-19).

12. **Regression alert** (2026-12-19, G3). `tools/autopilot/regressions.py` reads `classify.py --append` output and turns each `REGRESSION <engine>/<pipeline>` line into a `proposed` lot `.autopilot/queue.d/REGRESS-<slug>.yaml` (priority high, `needs: [cluster]`; the brief is written under the briefs folder, and its `exit_check` wants a fresh `Regression verdict <key>: … on <date>` line in `docs/progress/T1-corpus.md`) and sends one macOS notification naming the pipelines queued. An existing lot file is left alone. Usage: `python3 tests/pipelines/real/classify.py rows.json --append | python3 tools/autopilot/regressions.py` (`--dry-run` writes and sends nothing). Steering admits `REGRESS-*` lots before any other.

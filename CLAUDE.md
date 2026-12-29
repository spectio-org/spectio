# Spectio — instructions for Claude Code

## What this repository is

- **Status.** Spectio is in its **design phase**. The repository holds specifications, a decision log, research notes and UI design sources, plus development tooling (`tools/`) and the test pipeline corpus (`tests/`). There is no product code yet. The planned code layout is in `docs/specs/architecture-plugins-and-packaging.md` §6.
- **The product.** Spectio launches, monitors and steers Nextflow and Snakemake runs, later CWL and WDL. It has QC gates, a headless API, runners on HPC and Kubernetes, and integrates with depictio.
- **Where to look.** `docs/map.md` maps every spec and says which one owns which topic.

## Current phase: review before implementation

Do not start writing product code unless the task explicitly says so. The work is driven by `docs/playbooks/next-phase.md`: review rounds, spikes and planning, and, from wave W3, build steps for the development layer (dev scripts, CI, test clusters), not product code.
- **Review findings** go to `docs/reviews/<round>.md`, in the format of `docs/reviews/README.md`. Specs are not edited during a review round.
- **Accepted findings** are applied in a separate step (`/apply-findings`): spec changes, plus a dated entry in `docs/decisions/log.md`.
- **Spikes** (throwaway experiments) run in a git worktree on branch `spike/<name>`, with their files under `spikes/<name>/`. Each one ends with a dated note in `docs/research/`.

## Autopilot

`/autopilot` runs the next ready steps of `docs/playbooks/pipeline.yaml` and stores progress in `.autopilot/state.json`:
- it verifies each step's exit check;
- it triages findings with `docs/playbooks/triage-policy.md`;
- it commits to `autopilot/integration` and appends to `.autopilot/journal.md`.

Budget: `/autopilot --budget 30%w` (a share of the weekly window) or `--budget until-exhausted`; headless, `tools/autopilot/run.sh --weekly 30`. See `docs/playbooks/autopilot.md` §6. To run the whole pipeline, drive it with `/goal` (see `docs/playbooks/autopilot.md`). Questions for Thomas go to `docs/reviews/inbox.md`; in unattended mode (Thomas, 2026-10-30, `docs/playbooks/autopilot.md` §10) the recommendation is applied at once and nothing is asked in the session, except the reserved items of `triage-policy.md`. For now Claude may merge the promotion PR into `main` once its checks pass (Thomas, inbox #3, 2026-10-26). Never force-push, delete branches, or edit statuses in `pipeline.yaml`.

## Rules

- **Language.** English for every file in the repository. Replies to Thomas may be in French.
- **External facts.** Every fact about another tool (Nextflow, Snakemake, SLURM, Kubernetes, depictio, LabID…) needs a source: a link, or file:line in a dated audit. Mark anything unverified **[to be validated]**. Never present memory as verified.
- **One owner per topic.** Change the spec that owns a topic and link to it from elsewhere. Do not duplicate content.
- **Stable sections.** Keep section numbers stable. Add a new number rather than renumbering.
- **Diagrams.** Mermaid diagrams must render: check them with `npx -y @mermaid-js/mermaid-cli@11 -i file.mmd -o out.svg`.
- **Docs build.** It must pass: `uvx --with mkdocs-material mkdocs build --strict`.
- **Dev mode (Thomas, 2026-11-26).** `docs/playbooks/autopilot.md` §15 overrides the two rules below where they differ: no code review per PR (a security pass on sensitive paths only), review, simplify, full tests and doc review once per milestone, never wait for CI on integration PRs, and a feature is done when it works in the deployed app. Since 2026-12-15 full CI and checks run only at milestones (a milestone is a goal reached); lots run focused tests, and `main` is promoted at milestones.
- **Docs are part of done.** Every step and PR leaves its docs (`write-docs` skill): a Progress page, the owning spec, figures and media. It is then checked by `python3 tools/docs/check.py` and approved by `doc-reviewer`. Rules: `docs/specs/documentation-system.md`. P3 tasks are feature slices run in batches of 3 to 5: each task leaves its review record, the owning spec and its PR body; the Progress sections come once per batch; the figure, the full Progress page and `doc-reviewer` once per milestone (`documentation-system.md` §3.5, `autopilot.md` §14).
- **UI boards.** Render them with `node tools/canvas/render.js design/ui-canvas/<Board>.dc.html 1440 1180 /tmp/out.png`, then look at the PNG before claiming a UI change works. Board conventions: `main > *{flex-shrink:0}`, no `sc-for` inside `<svg>` (draw charts in HTML), shared components through `dc-import` (`AppSidebar`, `AppTopbar`, `AdminNav`, `MobileTopbar`, `MobileTabbar`). Keyboard: every control is reachable by keyboard: native `<input>` or `<button>` (tabs as `<button role="tab">`, switches as `<button role="switch" aria-checked>`), never a `<span>` with a role; per-row labels name the row; nothing is hover-only (`title=` is not a label); sheets are `aria-modal` with focus returned to the opener (ui-spec §4.11, R7 UX-219).
- **Coding behaviour.** Follow the `karpathy-guidelines` skill: think before coding, simplicity first, surgical changes, goal-driven execution with explicit verification. **Reviews run at milestones only** (Thomas, 2026-12-09; `autopilot.md` §15): the `review-code` skill (code-reviewer and security-reviewer, then code-simplifier) and `doc-reviewer` run once per milestone, never per task or per batch. The lean scripts gate them on `milestone: true`, and a local hook refuses reviewer agents whose description does not say "milestone". Between milestones: focused tests and a check in the deployed app.
- **UI work.** Read `design/ui-canon.md` first (the look, patterns and checklist Thomas decided). A new or reworked layout starts with `ui-designer`: a comparison board with options, Thomas picks one, the build follows it, and `ux-reviewer` checks the built screen once against the canon.
- **Engineering workflow.** Use the vendored superpowers skills: `brainstorming`, `writing-plans`, `subagent-driven-development`, `test-driven-development`, `systematic-debugging`, `verification-before-completion`, `requesting-code-review`, `using-git-worktrees`.

## Usage and cost (Thomas, 2026-12-09)

These rules hold in every session, without being repeated. The hook and the settings in `.claude/settings.local.json` enforce part of them.
- **Sessions.**
  - One session per lot or per half-day; `/clear` when the subject changes.
  - Before stopping, offer « mets à jour le contexte de Spectio ».
  - Stop at 100 % of the 5-hour window. Above 90 % of the week: targeted tests only, no new lot, ask first.
- **Agents.**
  - At most 2 at a time.
  - Token-heavy mechanical lots go to `refract-dispatch`. Claude subagents run on Sonnet; Opus only for `ui-designer` and `ux-reviewer`.
  - Effort `medium` for mechanical lots, `high` for design and judgement.
  - Stop an agent once it has reported, including the background work it leaves (port-forwards, monitors).
- **Reviews** only at milestones (see Rules).
- **Briefs.**
  - Short: goal, constraints, checks, report format.
  - Point to specs, files and the UI canon instead of copying them.
  - Kept in `../briefs/` when a lot is queued.
- **Context.**
  - Re-read at most 1 or 2 screenshots per lot.
  - Never poll: wait for notifications. One until-loop in the background with a timeout is fine when a stop must be confirmed.
  - Local load (Thomas, 2026-12-28): one autopilot lot at a time (`--slots 1`); never start colima, docker or kind without asking; at most one local Spectio server and one vite over all sessions, stopped when done; one focused test run at a time, vitest with at most 2 workers. Heavy work goes to the cluster or CI.
  - Keep command output short (`tail`, `grep`).
- **Cluster (login1)** (Thomas, 2026-12-15). Open only inside a dated `cluster_ok: <from> → <to>` span in `docs/reviews/inbox.md` (now 2026-12-16 → 2027-01-12); outside a span, Thomas's OK on the day. Before each lot, shell checks: login-node load below the threshold, at most 5 Spectio runs and 3 pre-pulls (Thomas, 2026-12-19; was 3 and 2), `/scratch/tweber` only. Heavy batches at night and at weekends. Never touch his own jobs.
- **`/scratch` files** (Thomas, 2026-12-25). The cluster mails anyone with more than 15 million files on `/scratch`, or 79 TB, every day until it is fixed; above 90 million files or 75 % full for everyone, it deletes what was not accessed for 3 months, without warning ([policy](https://wiki.embl.de/cluster/Env), read 2026-12-25). The number of files is the limit we meet.
  - Before a corpus round, count them: `tools/corpus/scratch_inventory.py`, in a SLURM job, never on a login node. At 13 million, start no new run and clean first (Thomas, 2026-12-27: clean when the count comes near 15 million; it was 10).
  - After a round, once its results are in the repository, list what can go: the `work/` of its ended runs, and the conda environments and packages no open lot needs. Keep each run's `launch/` (logs, `.spectio/`), which later lots read, the image cache, and every run an open lot names.
  - Until 2027-01-12 (Thomas, 2026-12-27, inbox #277) that cleaning is automatic, with `tools/corpus/scratch_clean.py` only: a run without `--apply` first, then with it. Anything the tool does not list still needs Thomas's OK.
  - Delete only what Spectio made, by its full path, after Thomas's OK on the list, in a SLURM job. Never a wildcard on `/scratch/tweber`, never his own data.
- **Decisions.** Ask with `AskUserQuestion`, giving concrete examples. When Thomas says « à discuter », write the options up and start nothing.

## Agents in `.claude/agents/`

| Agent | Use it for |
|---|---|
| `spec-reviewer` | contradictions, gaps and unclear contracts across specs |
| `fact-checker` | verifying external claims against primary sources |
| `constraints-hunter` | implementation risks, scale limits, operational constraints, things that will break |
| `security-reviewer` | threat model, authz, secrets, multi-tenancy, supply chain; the diff of every build step |
| `ui-designer` | comparison boards for a new or reworked screen (options, depictio reference, states, phone), following `design/ui-canon.md` |
| `ux-reviewer` | one check of a board or built screen against the UI canon and the UI spec: states, accessibility, consistency, phone |
| `depictio-liaison` | compatibility claims against the real depictio and LabID code |
| `test-architect` | test strategy, fixtures, scenario matrix, local SLURM and Kubernetes clusters |
| `infra-engineer` | dev environments, CI, dev previews (Cloudflare Pages, Codespaces), containers, sind / kind |
| `doc-writer` | Progress pages, guides, PR bodies, changelog drafts, written from the step's real outputs |
| `diagram-artist` | hand-drawn figures with `tools/diagrams/sketch.py` (pictograms, not boxes) |
| `media-capture` | screenshots, generated casts, browser videos, combined terminal and browser captures (`tools/media`) |
| `doc-reviewer` | independent docs review with a fresh context: rubric score and approve / changes / block |
| `code-reviewer` | independent review of a build step's diff: requirement fit, correctness, tests, Karpathy simplicity and surgical changes; approve / changes / block |
| `code-simplifier` | behaviour-preserving simplification of the step's own diff after an approved review, tests re-run |

Reviewers are read-only and report findings. They never edit specs. Two exceptions: `ux-reviewer` edits a board only when asked to fix it, and `code-simplifier` edits code, only on the step's branch; the `review-code` skill chains it after `code-reviewer` and `security-reviewer`. `ui-designer` writes boards, never product code.

## Skills in `.claude/skills/`

The vendored ones are listed in `.claude/skills/THIRD_PARTY.md`. `review-round`, `apply-findings`, `verify-claims` and `spike` set `disable-model-invocation: true`: they run only as slash commands and are absent from Claude's own skill list. The `claude-config` workflow checks the frontmatter of every agent and skill on every PR (`docs/specs/dev-environment-and-testing.md` §11).

## Useful commands

```bash
uvx --with mkdocs-material mkdocs serve              # docs site
node tools/canvas/render.js design/ui-canvas/RunDetail.dc.html 1440 1180 /tmp/run.png
grep -rn "to be validated" docs/specs                # open verification items
python3 tools/claude/check_frontmatter.py            # agent and skill frontmatter
```

# T3 · UI redesign: every ui-spec page on the canon

!!! info "2026-12-17 · `lot/G7-PROGRESS` · boards A/B drawn for Runs, Performance, Target; picks open"

This is [next-wave T3](../playbooks/next-wave.md): the UI redesign of every screen page of [ui-spec §4](../specs/ui-spec.md), run against the rules of `design/ui-canon.md`. The direction is the [UI redesign proposal of 2026-12-01](../research/ui-redesign-proposal-2026-12-01.md); under the canon's §5 process, each new layout starts as a comparison board and Thomas picks an option before anything is built.

## What changed

- **Three board lots, done.** `G7-BOARD-RUNS` (commit 6457aaf0), `G7-BOARD-PERFORMANCE` (69bec3ac) and `G7-BOARD-TARGET` (defca6e9) drew comparison boards A and B for ui-spec §4.3 Runs, §4.12 Performance and §4.15 Target, each with A recommended, and parked the pick as inbox #180, #194 and #195.
- **Boards follow the canon.** `design/ui-canon.md` §5: a board is a `design/ui-canvas/Proposal-<Page>-<Letter>.dc.html`, listed in `Proposal-Index`, rendered at 1440 wide, with a decision strip (question, one-line differences, recommendation, build cost), panels side by side (Current, the depictio reference, the options), a states row and phone panel for the recommended option only, and the §6 checklist before handover.
- **Nothing picked, nothing built.** All three picks are open — a UI board choice is never assumed — and the build lots `G7-BUILD-RUNS`, `G7-BUILD-PERFORMANCE` and `G7-BUILD-TARGET` wait on Thomas (`needs: thomas`).
- **Proposal, no code.** The 2026-12-01 proposal is itself a document, not a build: the chrome is already depictio's (commit b4ec4b65, #447), what falls short is structure and content, and five moves carry most of the value; most of them need no server work (phases 0 to 2), while description, versions, success rate, presets, collections and permissions need new server objects.
- **#197 is outside T3.** It is a `spectio check` verdict (conda covering a pipeline's rules), not a UI pick, and is not in the table.

## Evidence

One row per §4.x page of ui-spec §4; a page with no board yet is "unknown", not guessed.

| ui-spec §4 page | Board | Chosen | Built |
| --- | --- | --- | --- |
| 4.1 Landing page (public site) | unknown | unknown | unknown |
| 4.2 Overview | unknown | unknown | unknown |
| 4.3 Runs — table and rows | Proposal-Runs-A/B | open (#180) | no — `G7-BUILD-RUNS` waits on Thomas |
| 4.4 Run detail | unknown | unknown | unknown |
| 4.5 Review | unknown | unknown | unknown |
| 4.6 Launch and relaunch | unknown | unknown | unknown |
| 4.7 Workflows catalog and workflow detail | unknown | unknown | unknown |
| 4.8 Environments | unknown | unknown | unknown |
| 4.9 Administration (formerly Settings) | unknown | unknown | unknown |
| 4.10 User profile | unknown | unknown | unknown |
| 4.11 Phone and tablet | unknown | unknown | unknown |
| 4.12 Performance (0.0.2) | Proposal-Performance-A/B | open (#194) | no — `G7-BUILD-PERFORMANCE` waits on Thomas |
| 4.13 Tables in AG Grid | unknown | unknown | unknown |
| 4.14 Workflow graph (0.0.2, flag `graph_view`) | unknown | unknown | unknown |
| 4.15 Runs that target one module or one rule (0.0.2) | Proposal-Target-A/B | open (#195) | no — `G7-BUILD-TARGET` waits on Thomas |

- **Runs (#180).** A is a restyle of `web/src/runs/RunsPage.tsx` cut like depictio's Projects page, about half a web lot, no new API; B is three sections (Needs you, Running and queued, Finished), about 1½ web lots plus a server lot. Recommendation (a): the canon names depictio's Projects page as the model for lists.
- **Performance (#194).** A is one card stack in the spec's order with the Runs-list filter row, no spec edit, about 2 web lots on top of the server routes of api §5.5; B is depictio dashboard tiles, needs a §4.12 edit and about 2½ web lots. Recommendation (a). The boards found api §5.5 gaps (no `pipeline_order` or `sources` in the summary groups, no `run_id` on `min_task`/`max_task`, no `sort=mem_eff|cpu_eff`, no facet counts); check that #194 is still unique when it merges (#176 collided before).
- **Target (#195).** A is a named group of kit Tags after depictio's Template cell, no spec edit, about a third of a web lot (a restyle of the built screen); B moves version, source and checksum into Facts and needs a §4.15 edit, cheaper to build. Recommendation (a). Check that #195 is still unique when it merges.

## Next

- Thomas picks an option for #180 (Runs), #194 (Performance) and #195 (Target); all three are open, A recommended in each.
- The build lots `G7-BUILD-RUNS`, `G7-BUILD-PERFORMANCE` and `G7-BUILD-TARGET` start once their pick lands; the build follows the chosen panel exactly and `ux-reviewer` checks it once against `design/ui-canon.md`.
- Every other §4.x page (4.1, 4.2, 4.4–4.11, 4.13, 4.14) is "unknown" here: the sources of this page do not say whether a board, a pick or a build exists. Other `Proposal-*` boards exist in `design/ui-canvas`, but their state is not read for this page; a later pass fills the rows.

# QC gates in Spectio: inventory and a MosaiCatcher proposal (2026-11-29)

Wave T2 asks for "an inventory of what exists (spec, code, UI) and a proposal. Nothing is built in this wave" ([next wave playbook](../playbooks/next-wave.md#t2-mosaicatcher-as-the-reference-case)). This page is that inventory.

## 1. Spec

[`checking-scenarios.md`](../specs/checking-scenarios.md) owns the gate model:

- A gate is a review at the end of a stage, declared in `spectio.yml` and linked with `stages[].gate` ([§7](../specs/checking-scenarios.md#7-the-generic-model-in-spectioyml), [§12.2](../specs/checking-scenarios.md#122-gate--stage-link)).
- Checks are one vocabulary, with severity `block`, `warn` or `info` ([§4](../specs/checking-scenarios.md#4-checks-one-vocabulary)); decisions are `approve`, `apply`, `go_back`, `stop` ([§5](../specs/checking-scenarios.md#5-decisions-one-set-of-verbs)).
- Five review views; every gate opens on Summary ([§8](../specs/checking-scenarios.md#8-five-review-views)).
- Watched stages and live checks run during the run, file by file, without a gate ([§11](../specs/checking-scenarios.md#11-watched-stages-and-live-checks)).
- `decide.auto_approve: when_checks_pass` records `approve` with `actor_kind = service`; without it the gate waits for a person ([§12.4](../specs/checking-scenarios.md#124-policy-block)).
- A lab overlay holds `workflow` and `stages[]` only; `gates` is refused in 0.0.1 ([§12.7](../specs/checking-scenarios.md#127-overlays)).

Other specs:

- [`api-and-data-model.md`](../specs/api-and-data-model.md): gate endpoints ([§5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1)), the `gates`, `check_results` and `decisions` tables ([§7](../specs/api-and-data-model.md#7-database-schema)), run and gate state machines, `running → awaiting_review` ([§7.1](../specs/api-and-data-model.md#71-run-and-gate-state-machines)).
- [`ui-spec.md`](../specs/ui-spec.md) §4.5 Review is the screen spec ([link](../specs/ui-spec.md#45-review)).
- [`synthesis.md`](../specs/synthesis.md) §5 is the engine-side mechanism: neither engine pauses natively, so a gate is a clean stop after a stage, then a relaunch with the cache ([link](../specs/synthesis.md#5-qc-gates-and-stage-by-stage-execution)).
- Gates are cut from 0.0.1, in every form, including live checks and the review queue ([mvp §3, Deferred](../specs/mvp-0.0.1.md#3-deferred)).

## 2. Code

Nothing opens or decides a gate today. What exists points at them:

- `packages/spectio-server/src/spectio_server/store/schema.py:385` — the `run_stages` table has no `gate_id`; "no gates in 0.0.1".
- `packages/spectio-server/src/spectio_server/api/relaunch.py:84` — the relaunch body carries a `gates` field (`inherit` / `none`).
- `packages/spectio-server/src/spectio_server/api/models.py:835` — graph node kind `gate`, also in `openapi/0.0.1.json`; 0.0.1 sends none.
- `packages/spectio-server/src/spectio_server/api/notifications.py` — the notification kind `gate_waiting` is defined for `awaiting_review`; 0.0.1 never sets it.
- `packages/spectio/src/spectio/runner/headscript.py:436` — Snakemake stop flags (`--until`, `--forcerun`, …) are reserved for stage gates; a target run never meets them.
- `packages/spectio-server/src/spectio_server/api/provenance.py` — reads `<sample>/config/provenance/` (`manifest.json`, `invocations.jsonl`), MosaiCatcher's format (T2a, read-only).
- `packages/spectio-sdk/src/spectio_sdk/stages.py:4` — overlays are display only: no `gate`, `watch` or `important`.

## 3. UI

- Boards are drawn, none built: `Review`, `ReviewQueue`, `ReviewCells` (cell selection: distributions, thresholds, keep list), `RunLiveChecks`, `ReviewDashboard`, `ReviewReport`, `WorkflowOverlay`, `LaunchReview`, `DepictioDecisions` and the per-domain Review boards, all in `design/ui-canvas/`.
- The full boards stay as the reference for later versions; the 0.0.1 lite boards have no review ([mvp §2](../specs/mvp-0.0.1.md#2-features-and-where-they-are-specified)).
- In the built web app the graph renders a `gate` node kind, "kept for the stage gates of a later version" (`web/src/runs/graph/types.ts:9`); no page decides anything.

## 4. Gaps

- No gate rows, endpoints, check evaluation, live checks or watch exist.
- No decision recording, change sets, signals or review queue.
- A lab overlay cannot declare a gate, so a lab cannot add one.
- The graph never sends gate nodes; no view opens at a stage boundary.
- The provenance API is read-only and sample-level; no check reads it.

## 5. Proposal for MosaiCatcher

The lab overlay already declares seven stages, `setup` to `report`, none gated ([mosaicatcher.spectio.yml](../../tests/pipelines/real/stages/overlays/mosaicatcher.spectio.yml)). Candidate gates, to discuss before anything is built:

| Gate | After stage | Input | Decision rule | Decider |
|---|---|---|---|---|
| Cell selection | `ashleys` (Cell QC) / `counts` | the per-cell table the pipeline selects cells with (`cells.tsv` **[to be validated]**) | exclude cells below the predicted-quality thresholds; the keep list feeds the downstream rules | human on a ReviewCells-style board; an agent proposes thresholds |
| Per-sample QC report | `counts` | the sample's QC report (a MultiQC report **[to be validated: that MosaiCatcher runs MultiQC]**) | every `block` check passes; `warn` never blocks | rule: `auto_approve: when_checks_pass` |
| SV call counts | `sv` | the per-sample SV VCF, found through the outputs of `<sample>/config/provenance/manifest.json` | call count within a per-sample range; outliers flagged for review | rule; an agent proposes the range |
| Provenance complete | `report` | `<sample>/config/provenance/manifest.json` (already read by the provenance API) | every expected output role present, with size > 0 | rule, auto-approve |

Notes:

- EVAs cell selection is MosaiCatcher draft PR #135 (strict by default, its code not yet published); `cells.tsv` and the MultiQC report are still to do in its data contract #144 (MosaiCatcher context note, 2026-11-29). Until they land, only the provenance gate can be tried.
- A gate on Snakemake stops the run with `--until` on the stage's targets ([checking-scenarios §12.3](../specs/checking-scenarios.md#123-stage-boundaries)); a checkpoint inside a gated stage makes its gates unavailable.
- All four gates reuse the spec's model as is; none needs a schema change.

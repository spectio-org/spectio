# T12 · First gate slice: stop after a stage, decide, continue

**Goal.** On one local Nextflow run, a gate declared in `spectio.yml` stops the run after its stage, is evaluated, is listed by the API, and is approved or rejected there. Then the Review page (layout A) reads it.

Decisions: [decision log, 2026-12-22](../decisions/log.md). Contracts: [api §7.1](../specs/api-and-data-model.md#71-run-and-gate-state-machines), [checking-scenarios §12](../specs/checking-scenarios.md#12-spectioyml-reference).

## Scope

- **In:** Nextflow, local runs, the server's own runner; the check source `table:<glob>#<key column>:<value column>`, which also reads MultiQC's general statistics; `min`, `max`, `severity: block|warn`; the decisions `approve` and `stop`.
- **Out, refused with a reason:** gates on Snakemake, on a module target and on a user's remote runner. A declared gate is never ignored in silence: the launch fails and says why.
- **Later:** change sets, item decisions, proposals, signals, quorum, timeouts, other check sources, Snakemake `--until`.

## Design

1. **Declaration** (`spectio_sdk/stages.py`). `stages[].gate` names an entry of `gates`: `{title, checks: [{id, from, min?, max?, severity}]}`. An unknown gate, or one that no stage names, is refused.
2. **Plan, frozen at launch.** The preparation reads the overlay or the pipeline's own file and stores `runs.gate_plan`: for each gate, its stage, its checks and the globs of the later stages. An edit of the file during the run changes nothing.
3. **Stop.** `launches.until_stage` names the stage a launch stops after. The payload carries `skip`, the later stages' globs, and the runner adds `withName: … { ext.when = false }` to the Nextflow config. This is the only change in `runner/**`.
4. **Evaluation** (`spectio_server/gates.py`). A sweep takes each run whose last launch succeeded with an `until_stage`, whose head has exited and which has no gate row for that launch. It reads the tables in the file pool, then writes the gate and its check results in one transaction. The sweep reads only the store, so a restart loses nothing.
5. **Outcome.**
    - Every `block` check passes, with at least one check: decision `approve` by `service`, and the run goes on.
    - Otherwise, and for a gate with no check or an unreadable table: `awaiting_review`.
    - A process of a later stage that ran anyway (no `when:` in its module) is named on the gate.
6. **Continue.** A new launch of the same run (`n + 1`) in the same directories with `-resume` and the session ID, stopping at the next gate if there is one. A gate after the last stage ends the run `succeeded`.
7. **Stop decision.** The reason is mandatory. Part-way, the run ends `cancelled`; after the last stage it stays `succeeded`. The verdict `rejected` is shown in both cases.
8. **Cancel and Resume.** A cancel at a gate ends the run at once and supersedes the gate. A Resume child inherits the plan and its parent's `until_stage`, so it cannot pass a gate that was not approved.

## API

`GET /gates?state=&run=` · `GET /gates/{id}` (ETag) · `GET /gates/{id}/checks` · `POST /gates/{id}/decisions` with `{action: approve|stop, justification?}` and `If-Match` (`428` absent, `412` stale, `403` for a reader, `404` when the run is not visible, `422` for `apply` and `go_back`).

Lists use `visible_runs`; a decision uses `can(write)`, so the owner alone decides.

## Tasks

Each one starts with its failing test.

1. SDK: declaration and refusals.
2. Migration 0026: `gates`, `check_results`, `decisions`, `runs.gate_plan`, `launches.until_stage`.
3. Runner: `skip` in the payload and in the Nextflow config.
4. Preparation: the frozen plan, the refusals, `skip` in the first launch.
5. Projector: a gated launch that succeeds leaves the run `running`; the new transitions.
6. Evaluation, sweep, continue.
7. Routes, authorization, OpenAPI.
8. Cancel, Resume, notifications.
9. Proof on Linux with a real Nextflow and the synthetic pipeline: approve, reject, all green, last stage.
10. Web: queue, gate page, states, phone; then specs and the Progress page.

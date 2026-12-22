# T12 · Gates: stop after a stage, decide, continue

!!! info "2026-12-22 · `feat/gates` into `autopilot/integration` · first slice, Nextflow and local runs"

A pipeline can declare a gate in its `spectio.yml`. The run stops after that stage, Spectio reads the declared checks, and the run either goes on by itself or waits for its owner. Decisions: [log, 2026-12-22](../decisions/log.md). Plan: `docs/plans/T12-gates-first-slice.md`.

## Try it

Copy `tests/pipelines/synthetic/spectio.gates.yml` over the `spectio.yml` of a copy of the synthetic Nextflow pipeline, then launch it. It declares two gates:

```yaml
stages:
  - {id: qc, name: Quality control, match: [...], gate: qc-review}
gates:
  qc-review:
    title: "Is the read quality good enough to quantify?"
    checks:
      - {id: reads, from: "table:<glob>#<key column>:<value column>", min: 100, severity: block}
```

The run stops after Quality control because sample `S03` has 40 reads. Open **Review**, then the gate, and choose **Approve and continue** or **Stop run**.

## What changed

- **Stop and continue.** The launch switches off the later stages (`ext.when = false`); the next launch of the same run uses `-resume`, so finished tasks come from the cache.
- **All checks pass.** The run goes on, and the approval is recorded by `service`.
- **Unreadable check, or none declared.** The gate waits for a person.
- **Stop.** A reason is required. Part-way the run ends `cancelled`; after the last stage it stays `succeeded` with the verdict "rejected".
- **Who decides.** The run's owner alone. Other readers see the gate without the buttons.
- **Rebuilt index (2026-12-22).** `<run>/.spectio/gates.json` keeps the plan, the launches, the check results and the decisions. A rebuild puts them back, and the run goes on from its gate. When the file cannot be read, the run is `failed` and cannot be resumed, so it passes no gate.
- **API.** Four routes under `/gates`: [API spec §5](../specs/api-and-data-model.md). Migration `0026_gates.py`.
- **Review page.** Layout A: the queue, the gate page and its phone layout, a notice on the run page, and links from Home and the bell.

## Evidence

Real Nextflow 26.04.6 runs through the HTTP API, in a Linux container:

| Case | Result |
|---|---|
| Two gates, both approved | `succeeded`; the last launch took 83 of 86 tasks from the cache |
| Stopped at the first gate | `cancelled`, verdict rejected, reason shown |
| Server restarted at a gate | state and gate kept |
| Resumed after a stop | 25 tasks cached, stops at the same gate |
| Cancelled at a gate | `cancelled`, gate `superseded` |
| Database deleted at gate 1, at gate 2 and after the end | each time the same state, gates and decisions; both gates approved after a rebuild; `succeeded`, 83 of 86 tasks from the cache |
| First gate all green | approved by `service`, continues to the second gate |

The first gate was also approved by clicking in the app, and the run went on.

## Limits

- Nextflow and the server's own runner only. A gate on Snakemake, a module target or a user's own runner fails the launch with the reason.
- A process whose module has no `when:` cannot be held back; the gate names it.
- One check source, `table:`. No item decisions, change sets, signals, timeouts or agent proposals.
- After a rebuild of the index, a run approved less than two seconds before the database was lost may ask again.
- A pipeline whose results directory comes from its schema's default has no known results after a rebuild: its next gate waits for a person.
- Not run on a cluster or on dev-internal.

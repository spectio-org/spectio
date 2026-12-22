# T12 · Gates: stop after a stage, decide, continue

!!! info "2026-12-22 · `feat/gates` into `autopilot/integration` · first slice, Nextflow and local runs; then Snakemake, `feat/gates-snakemake`"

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

On Snakemake, copy `tests/pipelines/synthetic/spectio.gates-snakemake.yml` over `snakemake/spectio.yml` in the same copy.

## What changed

- **Stop and continue.** The launch switches off the later stages (`ext.when = false`); the next launch of the same run uses `-resume`, so finished tasks come from the cache.
- **Snakemake.** Each launch computes its `--until` targets from the rule graph, then a dry run says which jobs of the stages are left ([§12.3](../specs/checking-scenarios.md#123-stage-boundaries)). A stage that needs a rule of a later stage fails the launch, with the names.
- **Temporary files (Snakemake).** A `temp()` file that no later launch read stays on disk. The run page says how many, and its **Delete temporary files** button removes them after a confirmation ([`:delete-temp`](../specs/api-and-data-model.md)). `delete_temp: true` in `spectio.yml` does it without asking, once the run has ended well.
- **All checks pass.** The run goes on, and the approval is recorded by `service`.
- **Unreadable check, or none declared.** The gate waits for a person.
- **Stop.** A reason is required. Part-way the run ends `cancelled`; after the last stage it stays `succeeded` with the verdict "rejected".
- **Who decides.** The run's owner alone. Other readers see the gate without the buttons.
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
| First gate all green | approved by `service`, continues to the second gate |

Real Snakemake runs, the same way, on 9.27.1 and 9.16.1 unless a version is given:

| Case | Result |
|---|---|
| Two gates, both approved | `succeeded`; 88 jobs, each run once; 12 `temp()` files left, and said |
| `delete_temp: true` (9.27.1) | the same, with the 12 files removed |
| Jobs behind a checkpoint | the gate names `hidden (3)`; approved, the run ends well, 9 jobs in all |
| Stages out of order (9.16.1) | `failed` before any job, with `make_reads, qc_stats` named |
| First gate all green (9.16.1) | approved by `service`, stops at the second gate |
| Stopped, resumed, then cancelled at the gate (9.27.1) | `cancelled`; the new run stops at the same gate; gate `superseded` |
| **Delete temporary files**, clicked in the app (9.27.1) | the 12 files gone, the page says so by itself; still `succeeded` |
| No gate (9.16.1) | `succeeded`, 88 jobs |
| Server restarted at the first gate, then both gates approved by clicking (9.27.1) | gate kept; `succeeded`; the run page says 12 files are left |

The first Nextflow gate was also approved by clicking in the app, and the run went on.

## Limits

- The server's own runner only. A gate on a module or rule target, or on a user's own runner, fails the launch with the reason.
- On Snakemake, `onsuccess:` runs at each stop, so an e-mail sent there leaves at the gate.
- On Snakemake, the environment's command must be a program, not a shell function: the rule graph is read under `timeout`.
- Snakemake was run with the local executor only.
- A removal asked for on the run page uses the pipeline as it is now. It stops when that would delete a file not listed at the run's end.
- On Nextflow, a process whose module has no `when:` cannot be held back; the gate names it.
- One check source, `table:`. No item decisions, change sets, signals, timeouts or agent proposals.
- Rebuilding the index loses the gate plans.
- Not run on a cluster or on dev-internal.

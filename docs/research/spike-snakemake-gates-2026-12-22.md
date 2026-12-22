# Spike: gates on Snakemake (2026-12-22)

**Question.** Can Spectio stop a Snakemake run after a stage and let it go on later, with no cooperation from the pipeline, as [T12](../progress/T12-gates.md) does on Nextflow? [Checking-scenarios §12.3](../specs/checking-scenarios.md#123-stage-boundaries) proposes `--until`.

**Answer.** Yes, with `--until` and three rules that §12.3 does not have yet:

1. the targets come from **every** stage up to the gate, not from the gated stage alone;
2. after the stop, a **dry run** says what the stage still has to run, because `--until` can leave jobs out and still exit 0;
3. a stage that needs a rule of a later stage is refused at launch.

`--omit-from` looks like the twin of Nextflow's `ext.when = false`, but it does not work behind a checkpoint.

## Setup

- macOS, local executor, Snakemake 9.27.1 and 9.16.1. The second pass gave the same outcomes on both.
- The synthetic pipeline (`tests/pipelines/synthetic/snakemake`): 12 samples, `temp()` reads, a checkpoint (`split`) inside the align stage.
- `spikes/snakemake-gates/checkpoint_inside.smk`: a checkpoint whose files are read directly by the next stage.
- Commands: `python3 spikes/snakemake-gates/run.py <snakemake> <empty dir>` (stop flags compared), then `loop.py` with the same arguments (targets computed from the graph).

## What each way of stopping does

| Stop | Result |
|---|---|
| `--until` the last rule of the gated stage alone | The align gate skips the qc stage. Going on recomputes 12 `make_reads` and 3 `split`. |
| `--until` the last rules of every stage so far | Two gates in a row, then the end: each job runs once, 88 in all, as in a run with no gate. |
| `--omit-from` every later rule | Right for the qc gate. At the align gate it runs 1 of 12 `split` and no `align`, and exits 0. |
| `--until` a rule known only after a checkpoint | Runs nothing, and exits 0. |

The first two rows confirm [spike T1](spike-t1-fixture-workflows-2026-10-27.md#findings-and-fixes) and [inbox #48](../reviews/inbox.md), option (a).

## Computing the targets

`snakemake -n --rulegraph` prints the rules and their links, with no job run. The targets of a gate are the rules of the stages up to it that no other rule of those stages consumes. On the synthetic pipeline this gives `qc_report`, then `align_done qc_report`, with nothing written by hand.

- **A rule with no stage** (here `make_reads` and `split`) runs when a target needs it. Nothing to do.
- **Stages out of order** show in the graph: a target needs a rule of a later stage. The spike refuses it, with the names.
- **Rules behind a checkpoint** (`align`) are absent from the first graph. This is harmless when a known rule of the same stage gathers them (`align_done`).

## The case that does not work

In `checkpoint_inside.smk`, the files made after the checkpoint (`hidden`) are read by the next stage only. The gate stops with `hidden` not run. A second launch with `--until hidden` runs nothing either, although the rule is then in the graph. The cause was not looked for.

The dry run after the stop does see it: 3 jobs of `hidden` left in the stage. Approving the gate then runs them, and the run ends well. So the gate can be opened with a line that names them, as it does on Nextflow for a process with no `when:`.

## Side effects

- **`temp()` files.** Those that a later stage needs are kept at the stop, which is right, and nothing is recomputed. But the 12 read files are never removed: the last launch did not use them. `snakemake --delete-temp-output` at the end removes them, and leaves nothing to rerun.
- **`onsuccess`.** The handler runs at each stop, not only at the end: twice for one gate. A pipeline that sends an e-mail or cleans up there will do it at the gate.
- **Time.** About 1.3 s for the graph and 1 s for the dry run here. A large pipeline takes longer to build its graph **[to be validated]**.

## Recommendation

Build it with `--until`, in this shape:

1. **At launch:** read the rule graph, compute the targets of each gate, refuse stages that are out of order.
2. **Stop:** `--until <targets>`. The targets are recomputed before each launch, since a checkpoint may have added rules.
3. **After the stop:** a dry run. Jobs left in the stage are named on the gate, which then waits for a person even when its checks pass.
4. **Go on:** the same command with the next targets, or none after the last gate.

This replaces the sentence of §12.3 that makes gates unavailable as soon as a gated stage holds a checkpoint: the align stage of the synthetic pipeline has one and works.

## To decide before building

1. **Jobs left behind a checkpoint.** (a) open the gate and name them (recommended); (b) refuse gates on such a stage, which is only known once the stage has run.
2. **`temp()` files at the end.** (a) leave them and say so on the run page (recommended for a first slice: Spectio deletes nothing by itself); (b) run `--delete-temp-output` after the last launch.
3. **`onsuccess` at a gate.** (a) accept it and document it (recommended); (b) refuse gates on a pipeline that declares the handler.

## Not tested

- SLURM and Kubernetes executors, software environments, a real pipeline.
- `--rerun-triggers` when the user changes a parameter between two launches: a gate has no such action yet.
- Snakemake below 9.16.1.

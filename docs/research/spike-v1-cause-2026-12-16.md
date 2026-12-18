# Spike: why do bacass 2.7.0, funcscan 4.0.0 and hic 3.0.0 need `NXF_SYNTAX_PARSER=v1`? (2026-12-16)

Lot T11-V1-CAUSE (goal G4), follow-up of [spike-nextflow-lint-2026-12-16.md](spike-nextflow-lint-2026-12-16.md) (no static check finds these three; [cli §7.6](../specs/cli-and-shared-libraries.md#76-the-zero-intrusion-audit) item 4).

**Cause:** runtime. The strict parser is not the cause: it was not reproduced. The three pipelines load and start tasks on the strict parser on login1, so no file that `check` could read explains the need; the value comes from the catalog entry.

## Method

- login1, 2026-12-16 01:28 to 01:37 CET. Load average 27 to 47 on 128 CPUs at launch (no threshold is written down; 3 runs at once, within the limit), `/scratch/tweber` only, no Spectio run and no job of Thomas's touched (his `spectio serve` in tmux was left alone).
- Nextflow 26.10.4 (the dist of `/scratch/tweber/spectio-checks`), own `NXF_HOME` and `NXF_ASSETS` under `/scratch/tweber/t11-v1-cause`, pipelines fetched by `nextflow run nf-core/<name> -r <tag>`; nothing pulled on the laptop.
- Per pipeline, twice: default parser (the log says `Using config parser v2` and `Using script parser v2`), then `NXF_SYNTAX_PARSER=v1`. Three runs in parallel each time. Script: `spikes/v1-cause/run.sh`.
- Deviation from the brief: `-profile test -stub-run`, no container engine, 300 s timeout. A real run would pull 25 to 36 images per pipeline under a load above 30 (1 h 20 min for the pre-pull of three, [T1 corpus](../progress/T1-corpus.md)), too much for this lot. Stub tasks still fail on missing tools (no container), the same way in both modes, which is why the table shows task failures. What the run does prove is that the parse and compile phase, where the parser acts, passed.

## Results

| Pipeline | Parser | Config and script load | Tasks submitted | First failure | Reason |
|---|---|---|---|---|---|
| bacass 2.7.0 | strict (v2) | ok | 6 | `mapping values are not allowed here` in `subworkflows/nf-core/utils_nfcore_pipeline/main.nf:82` | versions YAML read from a task whose output was `fastp: command not found` (no container) |
| bacass 2.7.0 | v1 | ok | 6 | same | same |
| funcscan 4.0.0 | strict (v2) | ok | 9 | `PYRODIGAL_GBK (sample_2)` exit 1 | `versions.yml: cannot overwrite existing file` after a missing tool |
| funcscan 4.0.0 | v1 | ok | 8 | `AMP_DATABASE_DOWNLOAD` exit 1 | no network tool or no container; a different task failed first, a race between parallel stub tasks |
| hic 3.0.0 | strict (v2) | ok | 9 | `HICPRO_MAPPING:TRIM_READS (SRR4292758)` exit 1 | `ModuleNotFoundError: ahocorasick` (no container); run ended by the timeout, exit 124 |
| hic 3.0.0 | v1 | ok | 9 | same | same; exit 124 |

No syntax, parse or include error in either mode: none of `Unexpected input`, `Invalid include source`, `Statements cannot be mixed with script declarations` (the messages seen for chipseq, viralrecon and methylseq in the lint spike) appears in the six logs.

## Reading

1. **Strict parser: no failure on any of the three**, config and scripts. The `test` profile resolves, the workflow compiles and tasks are submitted. Either the need for v1 is gone with Nextflow 26.10.4 and these tags, or it came from something else.
2. **Not static.** A static rule would need a file whose content separates these three from the pipelines that run strict; the strict parser accepts them, so there is none to read. The lint spike's blind spot is therefore not a lint weakness: there was nothing to find.
3. **Where the entry in the login1 wrapper came from.** `nextflow.sh` of the T1 server lists nine pipelines for v1 (`spectio-t1/nextflow.sh`). Its note says "site setting, for nf-core pipelines older than Nextflow 26's strict parser" ([T1 corpus](../progress/T1-corpus.md), line 176). bacass, funcscan and hic were added when the corpus was prepared, and the T1 runs of those three failed on image pulls and PROKKA, never on parsing (T1 corpus rows 6 to 8, 30, 31, 46). They look like a precaution, **[to be validated: the original reason is not recorded; a run with containers, past the pull, on the strict parser has not been done here]**.
4. **What stays unproven.** A parser failure that appears only in a task's own script evaluated late (a closure inside a process run after submission) would show in a full run. Six stub runs submitted 6 to 9 tasks each, which covers the main workflow graph but not every branch.

## What to do

- `check` does not infer `NXF_SYNTAX_PARSER` from the pipeline files; the catalog entry (or the launch) sets it, as cli §7.6 item 4 says. Nothing to add to the spec.
- The wrapper's list can drop bacass, funcscan and hic on this evidence, but only after one container run each on the strict parser passes the pull stage; keep them until then. This is a login1 setting, not a Spectio change.
- Successor proposed: none. The next step is a catalog-side one that needs Thomas's decision on the wrapper list.

## Sources

- Logs: `/scratch/tweber/t11-v1-cause/{strict,v1}/<pipeline>/{nf.log,stdout.txt,exit.txt}` on login1 (work and output directories deleted after the run).
- `/scratch/tweber/spectio-t1/nextflow.sh` on login1, read 2026-12-16 (the v1 list).
- Repro: `spikes/v1-cause/run.sh strict` then `run.sh v1` on login1.

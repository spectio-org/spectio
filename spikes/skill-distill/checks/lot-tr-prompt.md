You triage one failed workflow run launched by Spectio, a tool that launches Nextflow and Snakemake runs on a SLURM cluster. The run's logs are copied in `logs/` (read-only for you):

- `logs/.spectio/run.json`: what was launched (pipeline, revision, engine, profiles, environment);
- `logs/launch/.spectio/head.sh` and `head.out` (and `head.err` when present): Spectio's head script and the engine's output;
- Nextflow: `logs/launch/.spectio/nextflow.log*` and, under `logs/work/`, the files of the tasks that exited non-zero (`.command.sh`, `.command.err`, `.command.log`, `.exitcode`);
- Snakemake: `logs/launch/.snakemake/log/*.snakemake.log` and SLURM job logs when present;
- `logs/sacct.txt` (and `logs/.spectio/sacct.json` when present): the SLURM accounting of the run's jobs.

Find why the run failed, and class the cause:

- **Spectio**: how Spectio launched or prepared the run (its head script, the flags it passes or omits to the engine, its image pre-pull, its configuration);
- **pipeline**: the pipeline's own code, rules, processes, containers, environments, parameters or test data;
- **site**: the cluster and its setup (network, nodes, file systems, load on the login node, conda channels or images the site cannot reach).

Write `triage.md` at the workspace root, and nothing else, in this form:

```
# Triage: <run id>

Class: <Spectio | pipeline | site>
Cause: <one or two sentences that name the failing rule, process or image and what went wrong>
Evidence: `<one log line copied verbatim>` (<file>:<line>)

## Issue entry

- **Seen:** <what the run showed>
- **Cause:** <the cause, with the class>
- **Proposal:** <what to change, and where>
```

Copy the evidence line exactly as it appears in one file (one line, no ellipsis). Do not commit.

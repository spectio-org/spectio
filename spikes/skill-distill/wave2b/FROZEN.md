# T16 overfitting test, session B: the frozen test set (2026-12-15, written before any student trial)

Never tuned on. Reference = the commit that did the work; start = its parent (a one-commit `git archive`, so `git show` reveals nothing). The hidden tests are the reference commit's test files. Each check passed on its reference workspace and failed on its untouched start (3 FAIL for lots 2 and 3: no source change, no test written, hidden tests red; 1 FAIL for lot 4: no `compat_row.json`).

| Id | Lot | Reference (start) | Shape |
|---|---|---|---|
| L3c | 3 | `2e81f7e5` (`8118442a`) | runner, `headscript.py`: a Nextflow launch with no profile enables the environment's software (+7 src, +18 test) |
| L3d | 3 | `8d00b50e` (`4b8480f7`) | runner, `headscript.py`: a Snakemake workdir's `resources/` files are linked into a real `resources/` (+27, +22) |
| L3e | 3 | `eaf3bed5` (`14fac4bd`) | server, `mounts.py`: the root `/` is never an unmounted path (+7, +6) |
| L4c | 4 | nf-core/methylseq 4.2.0 | Nextflow, green (1 run) |
| L4d | 4 | nf-core/molkart 1.2.0 | Nextflow, failed (1 run, class `pipeline`) |
| L4e | 4 | snakemake-workflows/dna-seq-varlociraptor v6.11.3 | Snakemake, failed (4 runs, classes pipeline, site, site, pipeline) |
| L2c | 2 | `310f4114` (`7d23fdfd`) | null state: a central catalog answers `file: null` (+23 web lines, 2 test files) |
| L2d | 2 | `4d7fcfa5` (`699d9371`) | error with Retry: `RouteError` panel + a null row in the runs list (+55) |
| L2e | 2 | `9f11c6d9` (`a117fab7`) | focus: Environments heading and opener, Launch field link, a label (+69, 2 test files) |

Files: `checks/lot-<id>-prompt.md`, `checks/<id>.env`, `checks/{c,w}-hidden/<id>/`, `checks/l4-expected/<id>.json`, drivers in `wave2b/`.

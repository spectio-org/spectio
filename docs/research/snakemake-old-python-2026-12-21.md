# The `NoneType | type` failures of old rule environments (2026-12-21)

Lot G3-SMK-OLD-PYTHON. No Spectio code, no cluster, no clone: sources read with `gh api`, and a stub run on macOS arm64 with PyPI installs of Snakemake.

## 1. Result

**The code at fault is Snakemake's, not the pipelines'.** A `script:` or `wrapper:` job runs under the rule environment's Python when that is 3.7 or later, with the engine's own `site-packages` appended to `sys.path` ([`script/__init__.py`](https://github.com/snakemake/snakemake/blob/v9.27.2/src/snakemake/script/__init__.py), `execute_script`; `MIN_PY_VERSION = (3, 7)` in `common/__init__.py:28`). When the script reads `snakemake.params`, `Params` is built (`iocontainers.py:132`), which imports `snakemake.io`. That module has `algorithm: None | str | Callable` without `from __future__ import annotations` ([`io/__init__.py:679`](https://github.com/snakemake/snakemake/blob/v9.27.2/src/snakemake/io/__init__.py#L679)), which Python 3.9 and older cannot evaluate.

The line is absent at tags v9.16.1, v9.17.0 and v9.17.3, present at v9.18.0, v9.27.2 (line 679) and `main` (line 740). Upstream has the same report, still open: [snakemake#4287](https://github.com/snakemake/snakemake/issues/4287).

## 2. The three rows

| Row | Rule and code that reads `params` | Python of the rule environment | Whose code | Evidence |
|---|---|---|---|---|
| 109 gatk-variant-calling v2.1.1 | `get_vep_cache`, wrapper `0.74.0/bio/vep/cache` (`wrapper.py:9`); `environment.yaml` pins `ensembl-vep =101` only | not pinned; 3.7 according to #4287 **[to be validated]** | Snakemake | same text in the corpus run and in the stub; #4287 uses this very rule |
| 132 chipseq `1345df8` | `cutadapt_se`, wrapper `0.64.0/bio/cutadapt/se` (`wrapper.py:16`); `environment.yaml` pins `cutadapt ==2.10` only | not pinned **[to be validated]** | Snakemake | same text in the corpus run and in the stub |
| 17 unsupervised_analysis v4.0.1 | `pca` and the other `script:` rules of `dimred.smk`; `pca.py:28` | 3.9 (`envs/umap_leiden.yaml`) | Snakemake **[to be validated]** | T1-corpus writes `for /`, not `for \|`; the run's log was not read |

Rows 109 and 132 were filed with class `pipeline` in [T1-corpus](../progress/T1-corpus.md). That is wrong for this error.

## 3. Stub

One rule with a `script:` that calls `shell("echo {snakemake.params} …")`. The old interpreter comes from `uv venv`, and reaches the engine through `--sdm env-modules` with a shell function named `module` that puts it first on `PATH`. That is the same branch of `execute_script` as `--sdm conda`; conda itself was **not** run.

| Engine (its Python) | Rule Python 3.7 | 3.8 | 3.9 |
|---|---|---|---|
| 9.27.2 (3.13) | not run | `TypeError` | `TypeError` |
| 9.27.2 (3.14) | `TypeError` | not run with `params` | not run with `params` |
| 9.21.0, 9.19.0, 9.18.2 (3.13) | not run | `TypeError` | not run |
| 9.16.1 (3.13) | passes | passes | passes |
| 9.16.1 (3.14) | fails: `ValueError: unsupported pickle protocol: 5` | passes | passes |

The error text under 9.27.2:

```
  File ".../snakemake/iocontainers.py", line 514, in params
  File ".../snakemake/iocontainers.py", line 132, in __init__
  File ".../snakemake/io/__init__.py", line 679, in _IOFile
TypeError: unsupported operand type(s) for |: 'NoneType' and 'type'
```

The 3.7 interpreter was an x86_64 build. The last row matters: an engine that itself runs on Python 3.14 cannot serve a 3.7 rule environment with 9.16.1.

## Recommendation

Pin Snakemake **9.16.1** for these rows (`engine_version`, [API §5.14](../specs/api-and-data-model.md)). Run that engine on **Python 3.13 or older**. Which Python the corpus server's `smk-9.16.1` environment uses is **[to be validated]** before launch; if it is 3.14, build a 3.13 one for this purpose. No pipeline repository changes.

- **chipseq: launch** on 9.16.1. Its `min_version` is 6.4.0. Round 13 counted 6 failed tasks and only `cutadapt_se` is documented, so a later rule may still fail.
- **epigen/unsupervised_analysis: launch** on 9.16.1. Its `min_version` is 8.20.1.
- **dna-seq-gatk-variant-calling: skip.** 9.16.1 should clear `get_vep_cache` (`min_version` 5.18.0), but the round 13 pre-build also failed on the `gatk/variantfiltration` wrapper environment, whose cause was not read.

Round 15: 2 of 3 rows worth a re-run

A first stub that never read `params` passed under 3.8 and 3.9 on 9.27.2: the failure needs that access.

Not covered: 9.17.x was read, not run, and the stub used local execution, not the SLURM job step.

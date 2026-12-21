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

## 4. Round 15 engine versions

Lot G3-R15-ENGINE-PICK, read with `gh api` only at each pinned version: nothing cloned, run or solved. A candidate gets 9.16.1 when the failure is likely or cannot be excluded and `min_version` allows it.

Two readings used below. A rule environment with no `python` executable runs its script or wrapper on the engine's own Python ([`execute_script`, `_is_python_env`](https://github.com/snakemake/snakemake/blob/v9.27.2/src/snakemake/script/__init__.py#L549)). For a wrapper with a `linux-64.pin.txt`, the Python given is the pin file's; that the engine installs from it is **[to be validated]**.

| Candidate or earlier row | Engine or verdict | Reason |
|---|---|---|
| snakemake-workflow-template | 9.27.2 | validate_genome script env pins python=3.12; wrappers fastqc v7.6.0 and multiqc v8.1.1 pin files give Python 3.13 and 3.14. |
| snakemake_savont | 9.27.2 | No script: or wrapper: rule in the workflow. |
| snakemake_usearch | 9.27.2 | No script: or wrapper: rule in the workflow. |
| nanopore_16Samp | 9.27.2 | The only script is R (abund_table.R); no wrapper. |
| univec-removal | 9.16.1 | Wrappers v1.0.0 bio/bwa index and mem read params; no python pin or pin file, old tool pins (samtools 1.12, picard 2.25), solved Python [to be validated]; min_version 6.15. Their envs also list the defaults channel. |
| snakemake-rnaseq-de | 9.27.2 | The two scripts that read params (counts_matrix.py, check_chrom_names.py) run in envs that pin python=3.11.11. |
| amplicon_sequencing_simulator | 9.27.2 | No script: or wrapper: rule in the workflow. |
| fair_genome_indexer | 9.27.2 | Script envs have pin files with Python 3.12 or 3.13; wrapper v7.0.0 pin files have Python 3.10+ or none (engine Python then runs the wrapper); min_version 8.13.0. |
| module_geo_boundaries | 9.27.2 | min_version 9.19 rules out 9.16.1; module.linux-64.pin.txt has Python 3.12.13. |
| pooledpremiumpcrpipeline2 | 9.27.2 | Scripts read params in the ab1writer and demux envs; python unpinned and no old tool pin, so a recent one is expected [to be validated]. |
| conservative-fold-change | 9.16.1 | gseapy.yaml pins python 3.7, gsea.py reads params and the test config activates it; no min_version found. Engine must run on Python 3.13 or older. |
| PROseq_etal | 9.16.1 | ChIP config reaches wrappers v2.x that read params; no pin files, python unpinned beside old tool pins, solved version [to be validated]; min_version 6.4.1. |
| create-ecdna-testing-data | 9.16.1 | Wrappers minimap2/aligner v5.5.2 and nanosim/simulator v5.5.2 read params and their pin files have Python 3.8.19; min_version 8.24.1. |
| dna-seq-mtb v1.15.0 (R9 row 5) | skip | The module dna-seq-varlociraptor v6.12.1 sets `min_version("9.25.2")`, so 9.16.1 is not allowed. No `script:` was found on `process_revel_scores`; `fastqc` is wrapper v2.10.0, whose code was not read **[to be validated]** |
| snakemake-ont-bacterial-variants v1.1.1 (R8 row 56) | skip | `multiqc` is a `shell:` rule: it does not go through the faulty code |
| niekwit/smallRNA-seq v0.7.0 (R9 row 29) | re-run on 9.16.1 | `te_small.py` reads `params`; `te_small.yaml` pins only `tesmall=2.1.0`, whose [recipe](https://github.com/bioconda/bioconda-recipes/blob/master/recipes/tesmall/meta.yaml) asks `python >=3.9`. An old Python is unlikely but not excluded; run log not read, no `min_version` above 8.25.5 |

The `univec-removal`, `PROseq_etal` and `smallRNA-seq` picks are precautions: the solved Python was not read.

Engine pick: 4 of 13 candidates on 9.16.1, 1 of 3 earlier rows worth a re-run

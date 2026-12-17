# Snakemake pipelines that read `overlay` for rules without `conda:` or `wrapper:` (2026-12-17)

Audit for goal G4 (ready with no overlay: 75 %, 234 of 311, [check report](../progress/check-report.md)). **Status: measured, nothing changed.** No code and no spec is edited; inbox #197 (assumed (a): conda-covered pipelines count as ready) is untouched.

## 1. Question

56 Snakemake pipelines read `overlay` because "a rule runs without `conda:` or `wrapper:`" and no image is named. How many fail only because of rules that need no software beyond Snakemake itself?

## 2. Method

- **Pipelines.** The 56 names of the first row of "Overlay needed" in the check report, each cloned shallow at the revision of the report's per-pipeline table (`spectio.check.fetch`) into a scratch folder, removed at the end. Network: GitHub clones only.
- **Rules.** The traversal of `spectio.check._conda_gap` (`Snakefile`, `workflow/rules/*.smk`, static `include:`), with its masking of comments and strings (`PY_NOISE`) and its rule reader (`RULE`, `_rule_keys`), but listing **every** rule that has an action (`shell`, `script`, `notebook`, `run`, `cwl`, `template_engine`) and none of `conda:`, `wrapper:`, `container:`, not only the first. The classifier is a throwaway script, not committed.
- **Classes.**
  - **R**: the only action is a `run:` block.
  - **L**: a `shell:` whose commands are all in `cp mv ln mkdir touch cat echo gzip awk sed`, plus `rm rmdir true date`. `localrules:` alone is not enough: a local rule can still call `samtools`.
  - **T**: a `shell:` with another command, or a `notebook:`.
  - **U**: anything else: `script:` (needs the script's libraries, unknown), `template_engine:`, `run:` plus another action, a shell command that is a `{placeholder}` or that the text reader could not split.
- **Checked by hand.** The six pipelines that end up ready (§3): every R and L rule read, and `filter_top_scgs_tes` of `Single_Copy_Gene_Selector`, which the reader called U, set to L (`awk | sort`, `cp`). The other 50 rest on the text reader alone; a rule it counts as L or R wrongly would only matter for pipelines with no T or U rule, and those are the six plus seven others (§3).
- A pipeline counts as ready only if it also has no other gap: a `module`, a computed include, or no rule with `conda:`/`wrapper:` at all (`_conda_gap` would then still answer "no rule declares `conda:` or `wrapper:`").

## 3. Result

Rules in the 56 pipelines with an action and no environment: R 95, L 93, T 469, U 222.

- 34 pipelines have at least one T rule: a real tool without `conda:`, so they need an image whatever is exempted.
- 9 have no T but at least one U rule.
- 13 have only R and L rules. Of those, 6 have no other gap; 7 keep another gap (the six `epigen/*` workflows have a computed include; `bulldo-gs/museum-image-register` has no `conda:` rule at all).

Would be ready if R and L rules need no image: 6 of 56
Would be ready if only R rules need no image: 3 of 56

Which: R and L: MPUSP/snakemake-ont-bacterial-variants, MathiasEskildsen/ONT-AmpSeq, SarahSaadain/Single_Copy_Gene_Selector, ausswal/PromEvo, nikostr/read-mapping, vembrane/vembrane-benchmark. R only: MathiasEskildsen/ONT-AmpSeq, ausswal/PromEvo, vembrane/vembrane-benchmark.

### 3.1 `run:` and `shell` are not "no software"

The Snakefile is read by Snakemake's own Python. Snakemake 9.27.1 requires `jinja2`, `pyyaml` and `requests` and **not** `pandas` or `numpy` ([PyPI metadata](https://pypi.org/pypi/snakemake/9.27.1/json), read 2026-12-17). Four of the six ready pipelines import `pandas` (one also `numpy`) in `common.smk` or a rule file, and `merge_abund_tax_blast` and `aggregate_benchmarks` call it from their `run:` block. They need an environment for the engine itself. Without a third-party import in any rule file, two stay ready:

Would be ready if R and L rules need no image and no rule file imports a third-party module: 2 of 56 (SarahSaadain/Single_Copy_Gene_Selector, ausswal/PromEvo)
Would be ready if only R rules need no image and no rule file imports a third-party module: 1 of 56 (ausswal/PromEvo)

Effect on G4, over 311 pipelines: 234 + 6 = 240 (**77.2 %**) for the loose count, 234 + 2 = 236 (**75.9 %**) for the strict one, against 75.2 % now.

The same limit applies to the 234 pipelines read as ready today: a Snakefile that imports `pandas` runs in the engine's Python, which `conda:` on a rule does not provide. The check does not read top-level imports **[to be validated: how many of the 234 are affected]**.

## 4. Recommendation

Do not exempt `run:` or `shell` rules in `_conda_gap` on their own: the gain is at most 6 pipelines (+1.9 points) and, counting what the Snakefile imports, 2. If an exemption is wanted, it needs the import test of §3.1, because the loose rule would mark pipelines ready that cannot start. The inbox entry the brief asks for at 10 or more is therefore not written; the finding that matters is §3.1, proposed as a successor lot (an audit of top-level imports across the whole Snakemake catalog).

## 5. Per pipeline

R, L, T, U are rule counts. "Other gap" is a gap that stays after exempting R and L rules.

| Pipeline | R | L | T | U | Other gap | Third-party imports in rule files (ready candidates only) |
|---|---|---|---|---|---|---|
| 3d-omics/hg_genotype | 0 | 0 | 0 | 1 | module | - |
| BesenbacherLab/bbq_pipeline | 0 | 1 | 0 | 5 | - | - |
| CVUA-RRW/FooDMe | 0 | 0 | 5 | 0 | computed include | - |
| FeelLiao/rna-seq-std | 0 | 0 | 3 | 0 | - | - |
| GArcho44/snvs-annotation-pipeline | 0 | 1 | 1 | 1 | - | - |
| GuttmanLab/chipdip-pipeline | 1 | 1 | 1 | 0 | - | - |
| MPUSP/snakemake-ont-bacterial-variants | 0 | 1 | 0 | 0 | - | pandas/numpy…: pandas |
| MathiasEskildsen/ONT-AmpSeq | 2 | 0 | 0 | 0 | - | pandas/numpy…: pandas |
| Ovewh/ACP-haugvaldstad-et-al-2025 | 1 | 0 | 44 | 0 | - | - |
| Ovewh/Climaso | 2 | 0 | 40 | 6 | - | - |
| SarahSaadain/Single_Copy_Gene_Selector | 1 | 3 | 0 | 0 | - | stdlib only |
| SarahSaadain/pastForward | 0 | 1 | 1 | 0 | - | - |
| andyngh/noHiC-Snakemake | 0 | 0 | 45 | 1 | no conda/wrapper rule, module | - |
| ausswal/PromEvo | 1 | 0 | 0 | 0 | - | stdlib only |
| baerlachlan/smk-rnaseq-counts | 0 | 4 | 4 | 0 | - | - |
| baerlachlan/smk-rnaseq-gatk-variants | 0 | 0 | 9 | 0 | - | - |
| bheimbu/annoSnake | 1 | 14 | 8 | 5 | - | - |
| bulldo-gs/museum-image-register | 1 | 0 | 0 | 0 | no conda/wrapper rule | - |
| cecivale/snakemake-phylo-beast2 | 0 | 1 | 3 | 9 | module | - |
| davelunt/NemaTree | 0 | 0 | 9 | 5 | no conda/wrapper rule | - |
| dlaehnemann/create-quant-seq-testing-dataset | 0 | 0 | 1 | 0 | - | - |
| emmaewade/pangenome-workflow | 0 | 0 | 6 | 0 | no conda/wrapper rule | - |
| epigen/atacseq_pipeline | 5 | 2 | 0 | 1 | computed include | - |
| epigen/dea_limma | 1 | 2 | 0 | 1 | computed include | - |
| epigen/dea_seurat | 1 | 2 | 0 | 0 | computed include | - |
| epigen/fetch_ngs | 1 | 0 | 0 | 1 | computed include | - |
| epigen/genome_tracks | 3 | 2 | 0 | 0 | computed include | - |
| epigen/mixscape_seurat | 1 | 1 | 0 | 0 | computed include | - |
| epigen/rnaseq_pipeline | 2 | 1 | 0 | 0 | computed include | - |
| epigen/scrnaseq_processing_seurat | 1 | 2 | 0 | 0 | computed include | - |
| epigen/spilterlize_integrate | 1 | 1 | 0 | 0 | computed include | - |
| franciscozorrilla/metaGEM | 0 | 2 | 34 | 1 | - | - |
| gynecoloji/snakemake_debug | 0 | 0 | 21 | 3 | no conda/wrapper rule | - |
| johnne/map_metaT | 0 | 1 | 0 | 4 | - | - |
| magwenelab/WeavePop | 0 | 0 | 2 | 4 | - | - |
| merfre/Adaptive_Sequencing_Analysis_Workflow | 0 | 0 | 41 | 12 | no conda/wrapper rule | - |
| merfre/Hull_Microbiome_Cluster_Workflow | 0 | 0 | 11 | 0 | no conda/wrapper rule | - |
| merfre/MMCAW | 0 | 0 | 1 | 0 | computed include | - |
| moiexpositoalonsolab/grenepipe | 4 | 3 | 2 | 4 | - | - |
| monagrland/MB_Pipeline | 0 | 3 | 2 | 4 | - | - |
| ncherric/Iliad | 0 | 34 | 114 | 57 | - | - |
| nikostr/read-mapping | 0 | 1 | 0 | 0 | - | pandas/numpy…: numpy, pandas |
| nismod/open-gira | 57 | 0 | 41 | 47 | no conda/wrapper rule | - |
| orthanq/orthanq-hla-quantification | 0 | 1 | 3 | 0 | - | - |
| richardstoeckl/QCforSeqCode | 0 | 1 | 1 | 0 | - | - |
| richardstoeckl/basecallNanopore | 1 | 1 | 2 | 15 | no conda/wrapper rule | - |
| richardstoeckl/prokanota | 0 | 0 | 2 | 0 | computed include | - |
| rnsherpa/TLand-predict | 0 | 0 | 1 | 0 | - | - |
| simonmoulds/uk-decadal-flood-prediction | 0 | 0 | 0 | 7 | - | - |
| siplab-gt/control-of-latent-dynamics | 2 | 1 | 2 | 24 | - | - |
| snakemake-workflows/cyrcular-calling | 0 | 0 | 0 | 1 | - | - |
| snakemake-workflows/dna-seq-short-read-circle-map | 0 | 0 | 0 | 1 | - | - |
| sneuensc/mapache | 4 | 5 | 1 | 0 | - | - |
| varlociraptor/varlociraptor-methylation-evaluation | 0 | 0 | 7 | 0 | - | - |
| vembrane/vembrane-benchmark | 1 | 0 | 0 | 0 | - | pandas/numpy…: pandas |
| westerdijk-wm/snakemake-mlsa-ani | 0 | 0 | 1 | 2 | computed include | - |

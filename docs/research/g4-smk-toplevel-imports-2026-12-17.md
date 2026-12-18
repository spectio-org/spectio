# Snakemake pipelines that import a third-party module at the top of a rule file (2026-12-17)

Audit for goal G4 (ready with no overlay: 75 %, 234 of 311, [check report](../progress/check-report.md)). **Status: measured, nothing changed.** No code and no spec is edited. It answers the open item of [g4-smk-condaless-rules-2026-12-17.md](g4-smk-condaless-rules-2026-12-17.md) §3.1.

## 1. Question

A Snakefile or rule file is Python run by Snakemake itself. A rule's `conda:` environment does not provide the modules that file imports. Snakemake 9.27.1 requires `jinja2`, `pyyaml`, `requests` and 26 other packages, and not `pandas` or `numpy` ([PyPI metadata](https://pypi.org/pypi/snakemake/9.27.1/json), read 2026-12-17). `spectio check` does not read these imports. How many of the Snakemake pipelines it reads as `ready` are affected?

## 2. Method

- **Pipelines.** The 130 rows of the check report's per-pipeline table with engine `snakemake` and verdict `ready` (129 distinct names: `snakemake-workflows/dna-seq-varlociraptor` appears twice, at two revisions). 43 were read from the check report's clone cache, 87 cloned shallow at the report's revision (`spectio.check.fetch`) into a scratch folder and deleted one by one. Network: GitHub clones only. Every clone succeeded. Disk: `df -g /` showed 124 GB free before and after.
- **Files.** The traversal of `spectio.check._conda_gap`: `Snakefile` or `workflow/Snakefile`, `workflow/rules/**/*.smk`, and the files they reach through a static `include:`.
- **Imports.** After the check's masking of comments and strings (`PY_NOISE`), each `import x` and `from x import y` line. **Top level** means column 0; an import indented in a rule body or function is counted apart (§3). A module is dropped when it is:
  - in `sys.stdlib_module_names` or `__future__`;
  - a direct requirement of Snakemake 9.27.1 (as import names: `conda_inject`, `configargparse`, `connection_pool`, `docutils`, `dpath`, `git`, `humanfriendly`, `immutables`, `jinja2`, `jsonschema`, `nbformat`, `packaging`, `platformdirs`, `psutil`, `pulp`, `yaml`, `referencing`, `requests`, `smart_open`, `sqlmodel`, `tabulate`, `tenacity`, `throttler`, `wrapt`, `yte`) or `snakemake*`;
  - a relative import, or a name of a `.py` file or folder in the pipeline's own tree.
- **Image.** A column-0 `container:` or `containerized:` in the Snakefile (the check's own `global_container` test). A `container:` inside a rule is not counted: it supplies that rule's job, not the Snakefile's Python.
- The classifier is a throwaway script, not committed. Imports in `script:` files and in `run:` blocks are not read, except that an indented import in a rule file is counted apart.

## 3. Result

- 88 of the 130 rows (87 distinct names) import at least one third-party module at the top level of a rule file. Modules: pandas 86, numpy 10, and one each of cyvcf2, magic, peds, peppy, snakebids, upath. Pandas alone: 74; pandas and numpy only: 84.
- 52 of the 130 name a global `container:`/`containerized:`; 41 of those 88 do.
- 1 more (PathoGenOmics-Lab/VIPERA) imports pandas only in an indented line of `workflow/rules/vaf.smk` and has a global container; it is not in the counts.

Ready Snakemake pipelines that import a third-party module with no image: 47 of 130

Ready Snakemake pipelines that import a third-party module, image or not: 88 of 130

Why the second count is the honest one: a global `container:` image runs the jobs, and Snakemake still parses the Snakefile in its own process, so the image cannot supply `pandas` at parse time **[to be validated: Snakemake's container docs say what runs in the image; this reading rests on the parse happening in the engine process]**. The 41 with an image are therefore not safe either. The first count is the one the lot asked for, a lower bound.

### 3.1 Effect on G4

G4 is 234 of 311 now (75.2 %). If the pipelines that import a third-party module read `overlay` (a Python package for the engine is an overlay, the same way a container image is):

| If these become `overlay` | Ready | Share of 311 |
|---|---|---|
| none (now) | 234 | 75.2 % |
| the 47 with no image | 187 | 60.1 % |
| all 88 | 146 | 46.9 % |

Only `pandas` and `numpy` are common: 84 of 88 need nothing else. If the engine environment Spectio builds carries `pandas` and `numpy`, 84 of the 88 are covered and G4 stays at 75.2 % with 4 pipelines (NCI-CGR/TriosCompass_v2, TRON-Bioinformatics/neorasp, rabiafidan/pure-faf, khanlab/SPIMprep) to overlay: 230 of 311, 74.0 %. What the engine environment carries today is not recorded in a spec **[to be validated]**; `cli-and-shared-libraries.md` only mentions `pandas` as weight in an image.

## 4. Recommendation

The 75 % is an upper bound: the check says `ready` for pipelines whose Snakefile cannot be parsed in a bare Snakemake. Add an import test to `check.py` that lists the third-party modules and reports them as a capability ("the engine environment needs: pandas"), and let the engine environment (not a per-pipeline overlay) supply `pandas` and `numpy`; that keeps G4 at 74.0 % without hiding the limit. The inbox entry #210 carries the choice.

## 5. Per pipeline

Pipelines with a third-party import at the top level of a rule file (88 rows). "Image" is a global `container:` or `containerized:`.

| Pipeline | Third-party modules | Image |
|---|---|---|
| Bioinflows-Bioversity-CIAT/tm-shift_designer | pandas | no |
| DSiB-G2/G2-CovPipeline | pandas | no |
| DavideBrex/SpikeFlow | numpy, pandas | yes |
| IHGGM-Aachen/CNVand | pandas | no |
| IKIM-Essen/RiboSnake | pandas | yes |
| IKIM-Essen/uncovar | numpy, pandas | yes |
| MPUSP/snakemake-assembly-postprocessing | pandas | yes |
| MPUSP/snakemake-bacterial-riboseq | pandas | yes |
| MPUSP/snakemake-bacterial-rnaseq-processing | pandas | yes |
| MPUSP/snakemake-ms-proteomics | pandas | no |
| MPUSP/snakemake-ont-basecalling | pandas | yes |
| MPUSP/snakemake-simple-mapping | pandas | yes |
| NCI-CGR/TriosCompass_v2 | peds, peppy | no |
| SiYangming/isoseq.smk | pandas | no |
| SiYangming/nanoseq.smk | pandas | no |
| SiYangming/riboseq.smk | pandas | no |
| TLenfers/multispecies_mitochondrial_variant_analysis | pandas | no |
| TRON-Bioinformatics/neorasp | magic, pandas | no |
| TRON-Bioinformatics/oblx | pandas | no |
| akcorut/kGWASflow | pandas | yes |
| boulardlab/3t-seq | pandas | yes |
| cbib/SpaceBlocks | pandas | no |
| dbespiatykh/RDscan | pandas | no |
| dbespiatykh/TBvar | pandas | no |
| deleopemipo001-yachty/snakemake-rnaseq-de | pandas | no |
| dlaehnemann/create-ecdna-testing-data | numpy, pandas | no |
| epigen/enrichment_analysis | pandas | yes |
| epigen/unsupervised_analysis | pandas | yes |
| fischuu/Snakebite-Holoruminant-MetaG | pandas | no |
| friendsofstrandseq/ashleys-qc-pipeline | pandas | no |
| friendsofstrandseq/mosaicatcher-pipeline | pandas | yes |
| gynecoloji/snakemake_ATACseq | pandas | no |
| gynecoloji/snakemake_ATACseq_spikein | pandas | no |
| gynecoloji/snakemake_ChIPseq | pandas | no |
| gynecoloji/snakemake_RNAseq | pandas | no |
| gynecoloji/snakemake_scstseq | pandas | no |
| hzi-bifo/snakemake-workflow-univec-removal | pandas | no |
| khanlab/SPIMprep | pandas, snakebids, upath | yes |
| kircherlab/MPRAsnakeflow | pandas | yes |
| loganylchen/NanoRNAMod | pandas | no |
| lparsons/pf15-smallrna-rseto | pandas | no |
| massiddamt/rna_vc_docker | pandas | no |
| niekwit/atac-seq | pandas | yes |
| niekwit/chip-seq | pandas | yes |
| niekwit/crispr-screens | numpy, pandas | yes |
| niekwit/cut_and_run | pandas | yes |
| niekwit/damid-seq | numpy, pandas | yes |
| niekwit/eCLIP | pandas | yes |
| niekwit/gps-orfeome | pandas | yes |
| niekwit/methyl-seq | pandas | yes |
| niekwit/rna-seq-salmon-deseq2 | pandas | yes |
| niekwit/rna-seq-star-deseq2 | pandas | yes |
| niekwit/rna-seq-star-rmats | pandas | yes |
| niekwit/rna-seq-star-tetranscripts | pandas | yes |
| niekwit/smallRNA-seq | pandas | yes |
| nikostr/dna-seq-deepvariant-glnexus-variant-calling | numpy, pandas | no |
| odcambc/dumpling | numpy, pandas | yes |
| plycrsk/rna-seq-star-deseq2 | pandas | yes |
| r1cheu/gnnotator | pandas | no |
| rabiafidan/pure-faf | cyvcf2, pandas | no |
| schlesnerlab/multiconDEnrich | numpy, pandas | yes |
| scholl-lab/sm-calling | pandas | no |
| snakemake-workflows/cellranger-count | pandas | no |
| snakemake-workflows/cellranger-multi | pandas | no |
| snakemake-workflows/chipseq | pandas | yes |
| snakemake-workflows/dna-seq-gatk-variant-calling | pandas | no |
| snakemake-workflows/dna-seq-varlociraptor | pandas | yes |
| snakemake-workflows/dna-seq-varlociraptor | pandas | yes |
| snakemake-workflows/microsatellite-instability-detection-with-msisensor-pro | pandas | no |
| snakemake-workflows/rna-longseq-de-isoform | pandas | no |
| snakemake-workflows/rna-seq-kallisto-sleuth | pandas | yes |
| snakemake-workflows/rna-seq-star-deseq2 | pandas | yes |
| snakemake-workflows/rna-seq-xengsort | pandas | no |
| snakemake-workflows/single-cell-rna-seq | pandas | no |
| snakemake-workflows/snakemake-workflow-template | pandas | no |
| snakemake-workflows/species-quantification | pandas | yes |
| snakemake-workflows/star-arriba-fusion-calling | pandas | no |
| solida-core/dima | pandas | no |
| tahiri-lab/aPhyloGeo-pipeline | numpy, pandas | yes |
| tdayris/fair_genome_indexer | pandas | no |
| thomasbtf/sars-cov-2-wbe | pandas | yes |
| tucca-cellag/tucca-rna-seq | pandas | yes |
| xin-huang/selscape | numpy | no |
| ylab-hi/ScanNeo2 | pandas | no |
| zavolanlab/mirflowz | pandas | no |
| zavolanlab/zarp | pandas | no |
| zifornd/arrays | pandas | yes |
| zjnolen/PopGLen | pandas | no |

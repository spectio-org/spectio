# `spectio check` over the corpus and the catalogs

Generated 2026-12-15 by `tools/corpus/check_report.py` ([cli §7](../specs/cli-and-shared-libraries.md#7-spectio-check-a-static-capability-report-t11-2026-12-15)). Text patterns, not an engine parse: a `ready` verdict is a static reading, not a run.

**Ready with no overlay: 73 % (131 of 179).**

| Verdict | Pipelines |
|---|---|
| ready | 131 |
| overlay | 47 |
| unsupported | 1 |

## Overlay needed, by reason

| Reason | Count | Pipelines |
|---|---|---|
| a container image (no rule and no top-level `container:` names an image) | 34 | GArcho44/snvs-annotation-pipeline, GooglingTheCancerGenome/sv-callers, GooglingTheCancerGenome/sv-gen, GuttmanLab/chipdip-pipeline, LiaOb21/colora, MPUSP/snakemake-ms-proteomics, MPUSP/snakemake-ont-bacterial-variants, MathiasEskildsen/ONT-AmpSeq, SarahSaadain/pastForward, StergachisLab/IsoSeq_smk, TMs-code/phagefactor, daspacio9/pooledpremiumpcrpipeline2, dbespiatykh/RDscan, epigen/atacseq_pipeline, epigen/dea_limma, epigen/dea_seurat, epigen/fetch_ngs, epigen/genome_tracks, epigen/mixscape_seurat, epigen/rnaseq_pipeline, epigen/scrnaseq_processing_seurat, epigen/spilterlize_integrate, franciscozorrilla/metaGEM, moiexpositoalonsolab/grenepipe, ncbench/ncbench-workflow, ncherric/Iliad, nismod/open-gira, snakemake-workflows/cyrcular-calling, snakemake-workflows/dna-seq-benchmark, snakemake-workflows/dna-seq-gatk-variant-calling, snakemake-workflows/single-cell-rna-seq, snakemake-workflows/snakemake-workflow-template, sneuensc/mapache, ylab-hi/ScanNeo2 |
| apptainer.enabled = true (the pipeline has no 'apptainer' profile ('singularity' is there)) | 13 | nf-core/bactmap, nf-core/cageseq, nf-core/clipseq, nf-core/diaproteomics, nf-core/dualrnaseq, nf-core/eager, nf-core/hicar, nf-core/imcyto, nf-core/kmermaid, nf-core/mnaseseq, nf-core/nanoseq, nf-core/proteogenomicsdb, nf-core/slamseq |

Most common: a container image (no rule and no top-level `container:` names an image), 34 of 179 pipelines.

## Unsupported, by reason

| Reason | Count | Pipelines |
|---|---|---|
| neither a Nextflow nor a Snakemake pipeline | 1 | nf-core/sangerseq |

Most common: neither a Nextflow nor a Snakemake pipeline, 1 of 179 pipelines.

## Per pipeline

| Pipeline | Rev | Source | Engine | Verdict |
|---|---|---|---|---|
| nf-core/demo | 1.2.0 | corpus | nextflow | ready |
| nf-core/rnaseq | 3.27.0 | corpus | nextflow | ready |
| nf-core/viralrecon | 3.0.0 | corpus | nextflow | ready |
| nf-core/methylseq | 4.2.0 | corpus | nextflow | ready |
| nf-core/molkart | 1.2.0 | corpus | nextflow | ready |
| nf-core/fetchngs | 1.13.0 | corpus | nextflow | ready |
| nf-core/sarek | 3.10.0 | corpus | nextflow | ready |
| nf-core/scrnaseq | 4.2.0 | corpus | nextflow | ready |
| nf-core/mhcquant | 3.3.0 | corpus | nextflow | ready |
| nf-core/differentialabundance | 2.0.0 | corpus | nextflow | ready |
| nf-core/mag | 5.5.0 | corpus | nextflow | ready |
| nf-core/ampliseq | 3.0.0 | corpus | nextflow | ready |
| nf-core/taxprofiler | 2.0.1 | corpus | nextflow | ready |
| nf-core/mcmicro | 2.0.0 | corpus | nextflow | ready |
| snakemake-workflows/rna-seq-star-deseq2 | v3.1.2 | corpus | snakemake | ready |
| snakemake-workflows/dna-seq-gatk-variant-calling | v2.1.1 | corpus | snakemake | overlay |
| snakemake-workflows/rna-seq-kallisto-sleuth | v4.1.1 | corpus | snakemake | ready |
| snakemake-workflows/dna-seq-varlociraptor | v6.11.3 | corpus | snakemake | ready |
| snakemake-workflows/single-cell-rna-seq | v1.1.0 | corpus | snakemake | overlay |
| snakemake-workflows/chipseq | 1345df8a53e59772486dcd9a6dde4437a97ae6ed | corpus | snakemake | ready |
| snakemake-workflows/cyrcular-calling | v2.1.1 | corpus | snakemake | overlay |
| MathiasEskildsen/ONT-AmpSeq | v1.1.2 | corpus | snakemake | overlay |
| MPUSP/snakemake-ms-proteomics | v1.1.1 | corpus | snakemake | overlay |
| nf-core/abotyper | 1.0.0 | catalog | nextflow | ready |
| nf-core/airrflow | 5.1.2 | catalog | nextflow | ready |
| nf-core/ampliseq | 3.2.0 | catalog | nextflow | ready |
| nf-core/atacseq | 2.1.2 | catalog | nextflow | ready |
| nf-core/bacass | 2.7.0 | catalog | nextflow | ready |
| nf-core/bacmodel | 1.0.1 | catalog | nextflow | ready |
| nf-core/bactmap | 1.0.0 | catalog | nextflow | overlay |
| nf-core/bamtofastq | 2.2.1 | catalog | nextflow | ready |
| nf-core/cageseq | 1.0.2 | catalog | nextflow | overlay |
| nf-core/callingcards | 1.0.0 | catalog | nextflow | ready |
| nf-core/chipseq | 2.1.0 | catalog | nextflow | ready |
| nf-core/circdna | 1.1.0 | catalog | nextflow | ready |
| nf-core/clipseq | 1.0.0 | catalog | nextflow | overlay |
| nf-core/coproid | 2.0.1 | catalog | nextflow | ready |
| nf-core/createpanelrefs | 1.1.0 | catalog | nextflow | ready |
| nf-core/createtaxdb | 3.2.0 | catalog | nextflow | ready |
| nf-core/crisprseq | 2.3.0 | catalog | nextflow | ready |
| nf-core/cutandrun | 3.2.2 | catalog | nextflow | ready |
| nf-core/datasync | 1.0.2 | catalog | nextflow | ready |
| nf-core/deepmutscan | 1.0.0 | catalog | nextflow | ready |
| nf-core/demultiplex | 1.8.0 | catalog | nextflow | ready |
| nf-core/denovotranscript | 1.2.1 | catalog | nextflow | ready |
| nf-core/detaxizer | 1.4.0 | catalog | nextflow | ready |
| nf-core/diaproteomics | 1.2.4 | catalog | nextflow | overlay |
| nf-core/drop | 1.0.0 | catalog | nextflow | ready |
| nf-core/drugresponseeval | 1.4.0 | catalog | nextflow | ready |
| nf-core/dualrnaseq | 1.0.0 | catalog | nextflow | overlay |
| nf-core/eager | 2.5.3 | catalog | nextflow | overlay |
| nf-core/epitopeprediction | 3.2.0 | catalog | nextflow | ready |
| nf-core/fastqrepair | 1.1.1 | catalog | nextflow | ready |
| nf-core/fastquorum | 2.0.0 | catalog | nextflow | ready |
| nf-core/fetchngs | 2.0.0 | catalog | nextflow | ready |
| nf-core/funcprofiler | 1.0.0 | catalog | nextflow | ready |
| nf-core/funcscan | 4.0.0 | catalog | nextflow | ready |
| nf-core/genomeassembler | 2.0.1 | catalog | nextflow | ready |
| nf-core/genomeqc | 1.0.1 | catalog | nextflow | ready |
| nf-core/hadge | 1.0.0 | catalog | nextflow | ready |
| nf-core/hgtseq | 1.1.0 | catalog | nextflow | ready |
| nf-core/hic | 3.0.0 | catalog | nextflow | ready |
| nf-core/hicar | 1.0.0 | catalog | nextflow | overlay |
| nf-core/hlatyping | 2.2.0 | catalog | nextflow | ready |
| nf-core/imcyto | 1.0.0 | catalog | nextflow | overlay |
| nf-core/isoseq | 3.0.1 | catalog | nextflow | ready |
| nf-core/kmermaid | 0.1.0-alpha | catalog | nextflow | overlay |
| nf-core/longraredisease | 1.0.0 | catalog | nextflow | ready |
| nf-core/lsmquant | 1.0.3 | catalog | nextflow | ready |
| nf-core/magmap | 1.3.1 | catalog | nextflow | ready |
| nf-core/marsseq | 1.0.3 | catalog | nextflow | ready |
| nf-core/metaboigniter | 2.1.0 | catalog | nextflow | ready |
| nf-core/metapep | 1.0.0 | catalog | nextflow | ready |
| nf-core/metatdenovo | 2.1.0 | catalog | nextflow | ready |
| nf-core/methylong | 2.0.0 | catalog | nextflow | ready |
| nf-core/methylseq | 5.0.0 | catalog | nextflow | ready |
| nf-core/mnaseseq | 1.0.0 | catalog | nextflow | overlay |
| nf-core/multiplesequencealign | 1.1.1 | catalog | nextflow | ready |
| nf-core/nanoseq | 3.1.0 | catalog | nextflow | overlay |
| nf-core/nanostring | 2.1.0 | catalog | nextflow | ready |
| nf-core/nascent | 2.3.0 | catalog | nextflow | ready |
| nf-core/oncoanalyser | 3.0.1 | catalog | nextflow | ready |
| nf-core/pacvar | 1.2.0 | catalog | nextflow | ready |
| nf-core/pairgenomealign | 3.0.5 | catalog | nextflow | ready |
| nf-core/pangenome | 1.1.3 | catalog | nextflow | ready |
| nf-core/pathogensurveillance | 1.1.0 | catalog | nextflow | ready |
| nf-core/phaseimpute | 1.1.0 | catalog | nextflow | ready |
| nf-core/phyloplace | 2.5.0 | catalog | nextflow | ready |
| nf-core/pixelator | 7.1.0 | catalog | nextflow | ready |
| nf-core/plasmodiumdrugres | 1.0.0 | catalog | nextflow | ready |
| nf-core/proteinannotator | 1.2.0 | catalog | nextflow | ready |
| nf-core/proteinfamilies | 2.6.0 | catalog | nextflow | ready |
| nf-core/proteinfold | 2.0.0 | catalog | nextflow | ready |
| nf-core/proteogenomicsdb | 1.0.0 | catalog | nextflow | overlay |
| nf-core/provenancereport | 1.0.1 | catalog | nextflow | ready |
| nf-core/rangeland | 1.0.0 | catalog | nextflow | ready |
| nf-core/raredisease | 4.0.0 | catalog | nextflow | ready |
| nf-core/readsimulator | 1.0.1 | catalog | nextflow | ready |
| nf-core/references | 0.1 | catalog | nextflow | ready |
| nf-core/reportho | 1.1.0 | catalog | nextflow | ready |
| nf-core/ribomsqc | 1.1.0 | catalog | nextflow | ready |
| nf-core/riboseq | 2.0.0 | catalog | nextflow | ready |
| nf-core/rnadnavar | 1.0.0 | catalog | nextflow | ready |
| nf-core/rnafusion | 4.2.1 | catalog | nextflow | ready |
| nf-core/rnaseq | 3.28.0 | catalog | nextflow | ready |
| nf-core/rnasplice | 2.1.0 | catalog | nextflow | ready |
| nf-core/rnastructurome | 1.1.0 | catalog | nextflow | ready |
| nf-core/rnavar | 1.3.0 | catalog | nextflow | ready |
| nf-core/sangerseq | v3 | catalog | - | unsupported |
| nf-core/sarek | 3.12.0 | catalog | nextflow | ready |
| nf-core/scnanoseq | 1.3.0 | catalog | nextflow | ready |
| nf-core/seqinspector | 1.1.2 | catalog | nextflow | ready |
| nf-core/seqsubmit | 1.0.0 | catalog | nextflow | ready |
| nf-core/slamseq | 1.0.0 | catalog | nextflow | overlay |
| nf-core/smrnaseq | 3.0.0 | catalog | nextflow | ready |
| nf-core/sopa | 1.0.2 | catalog | nextflow | ready |
| nf-core/spatialaxe | 1.0.1 | catalog | nextflow | ready |
| nf-core/stableexpression | 1.1.0 | catalog | nextflow | ready |
| nf-core/taxmarker | 1.1.0 | catalog | nextflow | ready |
| nf-core/tumourevo | 1.0.0 | catalog | nextflow | ready |
| nf-core/variantbenchmarking | 1.6.1 | catalog | nextflow | ready |
| nf-core/variantprioritization | 1.0.0 | catalog | nextflow | ready |
| nf-core/viralintegration | 0.1.1 | catalog | nextflow | ready |
| nf-core/viralmetagenome | 1.2.0 | catalog | nextflow | ready |
| franciscozorrilla/metaGEM | v1.0.5 | catalog | snakemake | overlay |
| cbg-ethz/V-pipe | v3.0.0.pre1 | catalog | snakemake | ready |
| snakemake-workflows/snakemake-workflow-template | v1.3.0 | catalog | snakemake | overlay |
| moiexpositoalonsolab/grenepipe | v0.15.0 | catalog | snakemake | overlay |
| epigen/atacseq_pipeline | v2.1.0 | catalog | snakemake | overlay |
| snakemake-workflows/dna-seq-varlociraptor | v6.13.1 | catalog | snakemake | ready |
| GooglingTheCancerGenome/sv-callers | v1.2.2 | catalog | snakemake | overlay |
| epigen/enrichment_analysis | v3.0.1 | catalog | snakemake | ready |
| epigen/unsupervised_analysis | v4.0.1 | catalog | snakemake | ready |
| epigen/dea_limma | v2.2.1 | catalog | snakemake | overlay |
| epigen/scrnaseq_processing_seurat | v3.0.9 | catalog | snakemake | overlay |
| epigen/mixscape_seurat | v2.0.3 | catalog | snakemake | overlay |
| epigen/spilterlize_integrate | v3.0.7 | catalog | snakemake | overlay |
| sneuensc/mapache | v0.3.0 | catalog | snakemake | overlay |
| zavolanlab/zarp | v1.0.0 | catalog | snakemake | ready |
| LiaOb21/colora | Colora_v1.2.0 | catalog | snakemake | overlay |
| nismod/open-gira | v0.4.2 | catalog | snakemake | overlay |
| zjnolen/PopGLen | v0.4.4 | catalog | snakemake | ready |
| akcorut/kGWASflow | v1.3.0 | catalog | snakemake | ready |
| friendsofstrandseq/mosaicatcher-pipeline | v2.5.6 | catalog | snakemake | ready |
| epigen/dea_seurat | v2.0.3 | catalog | snakemake | overlay |
| epigen/genome_tracks | v2.0.5 | catalog | snakemake | overlay |
| ncherric/Iliad | v1.0.0 | catalog | snakemake | overlay |
| IKIM-Essen/uncovar | v1.1.1 | catalog | snakemake | ready |
| ylab-hi/ScanNeo2 | v0.8.1 | catalog | snakemake | overlay |
| tucca-cellag/tucca-rna-seq | v1.0.1 | catalog | snakemake | ready |
| kircherlab/MPRAsnakeflow | v0.7.2 | catalog | snakemake | ready |
| DavideBrex/SpikeFlow | v1.3.2 | catalog | snakemake | ready |
| ncbench/ncbench-workflow | v1.4.0 | catalog | snakemake | overlay |
| snakemake-workflows/dna-seq-benchmark | v1.17.0 | catalog | snakemake | overlay |
| IKIM-Essen/RiboSnake | v0.11.0 | catalog | snakemake | ready |
| SchlossLab/mikropml-snakemake-workflow | v1.3.0 | catalog | snakemake | ready |
| epigen/rnaseq_pipeline | v1.2.2 | catalog | snakemake | overlay |
| StergachisLab/IsoSeq_smk | v0.1.1 | catalog | snakemake | overlay |
| epigen/fetch_ngs | v1.0.5 | catalog | snakemake | overlay |
| TRON-Bioinformatics/oblx | v2.1.0 | catalog | snakemake | ready |
| fischuu/Snakebite-Holoruminant-MetaG | 0.6.1 | catalog | snakemake | ready |
| niekwit/crispr-screens | v1.4.0 | catalog | snakemake | ready |
| MPUSP/snakemake-crispr-guides | v1.7.2 | catalog | snakemake | ready |
| PathoGenOmics-Lab/VIPERA | v1.3.1 | catalog | snakemake | ready |
| boulardlab/3t-seq | v2.0.0 | catalog | snakemake | ready |
| odcambc/dumpling | v0.9.0 | catalog | snakemake | ready |
| GArcho44/snvs-annotation-pipeline | v0.0.3 | catalog | snakemake | overlay |
| MPUSP/snakemake-ont-bacterial-variants | v1.1.1 | catalog | snakemake | overlay |
| NCI-CGR/TriosCompass_v2 | 1.1.0 | catalog | snakemake | ready |
| SarahSaadain/pastForward | v2.2.0 | catalog | snakemake | overlay |
| TMs-code/phagefactor | v1.3.1 | catalog | snakemake | overlay |
| daspacio9/pooledpremiumpcrpipeline2 | v4.0.2 | catalog | snakemake | overlay |
| dbespiatykh/RDscan | v1.0.5 | catalog | snakemake | overlay |
| khanlab/SPIMprep | spimprep-core-v0.1.0 | catalog | snakemake | ready |
| niekwit/cut_and_run | v0.7.0 | catalog | snakemake | ready |
| niekwit/rna-seq-salmon-deseq2 | v0.9.0 | catalog | snakemake | ready |
| zavolanlab/mirflowz | v0.10.0 | catalog | snakemake | ready |
| GooglingTheCancerGenome/sv-gen | v1.1.0 | catalog | snakemake | overlay |
| GuttmanLab/chipdip-pipeline | v3.0.0 | catalog | snakemake | overlay |

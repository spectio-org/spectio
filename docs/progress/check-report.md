# `spectio check` over the corpus and the catalogs

Generated 2026-12-22 by `tools/corpus/check_report.py` ([cli §7](../specs/cli-and-shared-libraries.md#7-spectio-check-a-static-capability-report-t11-2026-12-15)). Text patterns, not an engine parse: a `ready` verdict is a static reading, not a run.

**Ready with no overlay: 70 % (217 of 311).**

Since 2026-12-19 the share moved from 219 to 217 of 311: a rule file that replaces Snakemake's `Resources` class is now `unsupported` (G3-CHECK-RESOURCES-SHADOW). Seven `niekwit` pipelines moved there, two from `ready` (`methyl-seq`, `chip-seq`) and five from `overlay`; no other verdict changed. The catalog rows and revisions are those of the 2026-12-19 page.

| Verdict | Pipelines |
|---|---|
| ready | 217 |
| overlay | 76 |
| unsupported | 18 |

## Overlay needed, by reason

| Reason | Count | Pipelines |
|---|---|---|
| a container image (no rule and no top-level `container:` names an image, and conda does not cover it: a rule that runs without `conda:` or `wrapper:`) | 56 | 3d-omics/hg_genotype, BesenbacherLab/bbq_pipeline, CVUA-RRW/FooDMe, FeelLiao/rna-seq-std, GArcho44/snvs-annotation-pipeline, GuttmanLab/chipdip-pipeline, MPUSP/snakemake-ont-bacterial-variants, MathiasEskildsen/ONT-AmpSeq, Ovewh/ACP-haugvaldstad-et-al-2025, Ovewh/Climaso, SarahSaadain/Single_Copy_Gene_Selector, SarahSaadain/pastForward, andyngh/noHiC-Snakemake, ausswal/PromEvo, baerlachlan/smk-rnaseq-counts, baerlachlan/smk-rnaseq-gatk-variants, bheimbu/annoSnake, bulldo-gs/museum-image-register, cecivale/snakemake-phylo-beast2, davelunt/NemaTree, dlaehnemann/create-quant-seq-testing-dataset, emmaewade/pangenome-workflow, epigen/atacseq_pipeline, epigen/dea_limma, epigen/dea_seurat, epigen/fetch_ngs, epigen/genome_tracks, epigen/mixscape_seurat, epigen/rnaseq_pipeline, epigen/scrnaseq_processing_seurat, epigen/spilterlize_integrate, franciscozorrilla/metaGEM, gynecoloji/snakemake_debug, johnne/map_metaT, magwenelab/WeavePop, merfre/Adaptive_Sequencing_Analysis_Workflow, merfre/Hull_Microbiome_Cluster_Workflow, merfre/MMCAW, moiexpositoalonsolab/grenepipe, monagrland/MB_Pipeline, ncherric/Iliad, nikostr/read-mapping, nismod/open-gira, orthanq/orthanq-hla-quantification, richardstoeckl/QCforSeqCode, richardstoeckl/basecallNanopore, richardstoeckl/prokanota, rnsherpa/TLand-predict, simonmoulds/uk-decadal-flood-prediction, siplab-gt/control-of-latent-dynamics, snakemake-workflows/cyrcular-calling, snakemake-workflows/dna-seq-short-read-circle-map, sneuensc/mapache, varlociraptor/varlociraptor-methylation-evaluation, vembrane/vembrane-benchmark, westerdijk-wm/snakemake-mlsa-ani |
| a Python module for the engine (a rule file imports it at the top level, and neither `conda:` nor an image supplies the engine's own Python) | 18 | NCI-CGR/TriosCompass_v2, Ovewh/ACP-haugvaldstad-et-al-2025, Ovewh/Climaso, SarahSaadain/Single_Copy_Gene_Selector, SarahSaadain/pastForward, TRON-Bioinformatics/neorasp, boulardlab/3t-seq, khanlab/SPIMprep, moiexpositoalonsolab/grenepipe, niekwit/crispr-screens, niekwit/damid-seq, niekwit/rna-seq-salmon-deseq2, niekwit/rna-seq-star-deseq2, niekwit/rna-seq-star-rmats, niekwit/rna-seq-star-tetranscripts, niekwit/smallRNA-seq, nismod/open-gira, rabiafidan/pure-faf |
| a container image (no rule and no top-level `container:` names an image, and conda does not cover it: a `module`) | 8 | b-brankovics/smkwf-STRAf-typing, ncbench/ncbench-workflow, snakemake-workflows/dna-seq-mtb, tdayris/fair_bowtie2_mapping, tdayris/fair_fastqc_multiqc, tdayris/fair_gatk_mutect2, tdayris/fair_macs2_calling, tdayris/fair_rnaseq_salmon_quant |
| a container image (no rule and no top-level `container:` names an image, and conda does not cover it: a computed include) | 2 | Crollo95/survhive-workflow, modelblocks-org/module_demand_electricity |
| a rule with `threads: 0` (rule fastp_pipe declares threads: 0; Spectio sets it to 1 on SLURM) | 2 | snakemake-workflows/dna-seq-varlociraptor, snakemake-workflows/dna-seq-varlociraptor |
| a rule with `threads: 0` (rule merge_trimmed_fastqs declares threads: 0; Spectio sets it to 1 on SLURM) | 2 | snakemake-workflows/dna-seq-varlociraptor, snakemake-workflows/dna-seq-varlociraptor |
| a rule with `threads: 0` (rule cutadapt_pipe declares threads: 0; Spectio sets it to 1 on SLURM) | 1 | plycrsk/rna-seq-star-deseq2 |

Most common: a container image (no rule and no top-level `container:` names an image, and conda does not cover it: a rule that runs without `conda:` or `wrapper:`), 56 of 311 pipelines.

## Unsupported, by reason

| Reason | Count | Pipelines |
|---|---|---|
| the pipeline is written in DSL1, which Nextflow 22.12 and later cannot run (https://docs.seqera.io/nextflow/migrations/dsl1) | 10 | nf-core/cageseq, nf-core/clipseq, nf-core/diaproteomics, nf-core/dualrnaseq, nf-core/eager, nf-core/imcyto, nf-core/kmermaid, nf-core/mnaseseq, nf-core/proteogenomicsdb, nf-core/slamseq |
| workflow/scripts/general_functions.smk replaces Snakemake's `Resources` class, which the engine runs only up to 9.16.1 | 3 | niekwit/rna-seq-salmon-deseq2, niekwit/rna-seq-star-deseq2, niekwit/rna-seq-star-tetranscripts |
| workflow/Snakefile replaces Snakemake's `Resources` class, which the engine runs only up to 9.16.1 | 2 | niekwit/chip-seq, niekwit/damid-seq |
| workflow/rules/common.smk replaces Snakemake's `Resources` class, which the engine runs only up to 9.16.1 | 2 | niekwit/methyl-seq, niekwit/rna-seq-star-rmats |
| neither a Nextflow nor a Snakemake pipeline | 1 | nf-core/sangerseq |

Most common: the pipeline is written in DSL1, which Nextflow 22.12 and later cannot run (https://docs.seqera.io/nextflow/migrations/dsl1), 10 of 311 pipelines.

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
| snakemake-workflows/dna-seq-gatk-variant-calling | v2.1.1 | corpus | snakemake | ready |
| snakemake-workflows/rna-seq-kallisto-sleuth | v4.1.1 | corpus | snakemake | ready |
| snakemake-workflows/dna-seq-varlociraptor | v6.11.3 | corpus | snakemake | overlay |
| snakemake-workflows/single-cell-rna-seq | v1.1.0 | corpus | snakemake | ready |
| snakemake-workflows/chipseq | 1345df8a53e59772486dcd9a6dde4437a97ae6ed | corpus | snakemake | ready |
| snakemake-workflows/cyrcular-calling | v2.1.1 | corpus | snakemake | overlay |
| MathiasEskildsen/ONT-AmpSeq | v1.1.2 | corpus | snakemake | overlay |
| MPUSP/snakemake-ms-proteomics | v1.1.1 | corpus | snakemake | ready |
| nf-core/abotyper | 1.0.0 | catalog | nextflow | ready |
| nf-core/airrflow | 5.1.2 | catalog | nextflow | ready |
| nf-core/ampliseq | 3.2.0 | catalog | nextflow | ready |
| nf-core/atacseq | 2.1.2 | catalog | nextflow | ready |
| nf-core/bacass | 2.7.0 | catalog | nextflow | ready |
| nf-core/bacmodel | 1.0.1 | catalog | nextflow | ready |
| nf-core/bactmap | 1.0.0 | catalog | nextflow | ready |
| nf-core/bamtofastq | 2.2.1 | catalog | nextflow | ready |
| nf-core/cageseq | 1.0.2 | catalog | nextflow | unsupported |
| nf-core/callingcards | 1.0.0 | catalog | nextflow | ready |
| nf-core/chipseq | 2.1.0 | catalog | nextflow | ready |
| nf-core/circdna | 1.1.0 | catalog | nextflow | ready |
| nf-core/clipseq | 1.0.0 | catalog | nextflow | unsupported |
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
| nf-core/diaproteomics | 1.2.4 | catalog | nextflow | unsupported |
| nf-core/drop | 1.0.0 | catalog | nextflow | ready |
| nf-core/drugresponseeval | 1.4.0 | catalog | nextflow | ready |
| nf-core/dualrnaseq | 1.0.0 | catalog | nextflow | unsupported |
| nf-core/eager | 2.5.3 | catalog | nextflow | unsupported |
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
| nf-core/hicar | 1.0.0 | catalog | nextflow | ready |
| nf-core/hlatyping | 2.2.0 | catalog | nextflow | ready |
| nf-core/imcyto | 1.0.0 | catalog | nextflow | unsupported |
| nf-core/isoseq | 3.0.1 | catalog | nextflow | ready |
| nf-core/kmermaid | 0.1.0-alpha | catalog | nextflow | unsupported |
| nf-core/longraredisease | 1.0.0 | catalog | nextflow | ready |
| nf-core/lsmquant | 1.0.3 | catalog | nextflow | ready |
| nf-core/magmap | 1.4.0 | catalog | nextflow | ready |
| nf-core/marsseq | 1.0.3 | catalog | nextflow | ready |
| nf-core/metaboigniter | 2.1.0 | catalog | nextflow | ready |
| nf-core/metapep | 1.0.0 | catalog | nextflow | ready |
| nf-core/metatdenovo | 2.1.0 | catalog | nextflow | ready |
| nf-core/methylong | 2.0.0 | catalog | nextflow | ready |
| nf-core/methylseq | 5.0.0 | catalog | nextflow | ready |
| nf-core/mnaseseq | 1.0.0 | catalog | nextflow | unsupported |
| nf-core/multiplesequencealign | 1.1.1 | catalog | nextflow | ready |
| nf-core/nanoseq | 3.1.0 | catalog | nextflow | ready |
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
| nf-core/proteinfamilies | 3.0.0 | catalog | nextflow | ready |
| nf-core/proteinfold | 2.0.0 | catalog | nextflow | ready |
| nf-core/proteogenomicsdb | 1.0.0 | catalog | nextflow | unsupported |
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
| nf-core/slamseq | 1.0.0 | catalog | nextflow | unsupported |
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
| snakemake-workflows/snakemake-workflow-template | v1.3.0 | catalog | snakemake | ready |
| moiexpositoalonsolab/grenepipe | v0.15.0 | catalog | snakemake | overlay |
| epigen/atacseq_pipeline | v2.1.0 | catalog | snakemake | overlay |
| snakemake-workflows/dna-seq-varlociraptor | v6.13.1 | catalog | snakemake | overlay |
| GooglingTheCancerGenome/sv-callers | v1.2.2 | catalog | snakemake | ready |
| epigen/enrichment_analysis | v3.0.1 | catalog | snakemake | ready |
| epigen/unsupervised_analysis | v4.0.1 | catalog | snakemake | ready |
| epigen/dea_limma | v2.2.1 | catalog | snakemake | overlay |
| epigen/scrnaseq_processing_seurat | v3.0.9 | catalog | snakemake | overlay |
| epigen/mixscape_seurat | v2.0.3 | catalog | snakemake | overlay |
| epigen/spilterlize_integrate | v3.0.7 | catalog | snakemake | overlay |
| sneuensc/mapache | v0.3.0 | catalog | snakemake | overlay |
| zavolanlab/zarp | v1.0.0 | catalog | snakemake | ready |
| LiaOb21/colora | Colora_v1.2.0 | catalog | snakemake | ready |
| nismod/open-gira | v0.4.2 | catalog | snakemake | overlay |
| zjnolen/PopGLen | v0.4.4 | catalog | snakemake | ready |
| akcorut/kGWASflow | v1.3.0 | catalog | snakemake | ready |
| friendsofstrandseq/mosaicatcher-pipeline | v2.5.6 | catalog | snakemake | ready |
| epigen/dea_seurat | v2.0.3 | catalog | snakemake | overlay |
| epigen/genome_tracks | v2.0.5 | catalog | snakemake | overlay |
| ncherric/Iliad | v1.0.0 | catalog | snakemake | overlay |
| IKIM-Essen/uncovar | v1.1.1 | catalog | snakemake | ready |
| ylab-hi/ScanNeo2 | v0.8.1 | catalog | snakemake | ready |
| tucca-cellag/tucca-rna-seq | v1.0.1 | catalog | snakemake | ready |
| kircherlab/MPRAsnakeflow | v0.7.2 | catalog | snakemake | ready |
| DavideBrex/SpikeFlow | v1.3.2 | catalog | snakemake | ready |
| ncbench/ncbench-workflow | v1.4.0 | catalog | snakemake | overlay |
| snakemake-workflows/dna-seq-benchmark | v1.17.0 | catalog | snakemake | ready |
| IKIM-Essen/RiboSnake | v0.11.0 | catalog | snakemake | ready |
| SchlossLab/mikropml-snakemake-workflow | v1.3.0 | catalog | snakemake | ready |
| epigen/rnaseq_pipeline | v1.2.2 | catalog | snakemake | overlay |
| StergachisLab/IsoSeq_smk | v0.1.1 | catalog | snakemake | ready |
| epigen/fetch_ngs | v1.0.5 | catalog | snakemake | overlay |
| TRON-Bioinformatics/oblx | v2.1.0 | catalog | snakemake | ready |
| fischuu/Snakebite-Holoruminant-MetaG | 0.6.1 | catalog | snakemake | ready |
| niekwit/crispr-screens | v1.4.0 | catalog | snakemake | overlay |
| MPUSP/snakemake-crispr-guides | v1.7.2 | catalog | snakemake | ready |
| PathoGenOmics-Lab/VIPERA | v1.3.1 | catalog | snakemake | ready |
| boulardlab/3t-seq | v2.0.0 | catalog | snakemake | overlay |
| odcambc/dumpling | v0.9.0 | catalog | snakemake | ready |
| GArcho44/snvs-annotation-pipeline | v0.0.3 | catalog | snakemake | overlay |
| MPUSP/snakemake-ont-bacterial-variants | v1.1.1 | catalog | snakemake | overlay |
| NCI-CGR/TriosCompass_v2 | 1.1.0 | catalog | snakemake | overlay |
| SarahSaadain/pastForward | v2.2.0 | catalog | snakemake | overlay |
| TMs-code/phagefactor | v1.3.1 | catalog | snakemake | ready |
| daspacio9/pooledpremiumpcrpipeline2 | v4.0.2 | catalog | snakemake | ready |
| dbespiatykh/RDscan | v1.0.5 | catalog | snakemake | ready |
| khanlab/SPIMprep | spimprep-core-v0.1.0 | catalog | snakemake | overlay |
| niekwit/cut_and_run | v0.7.0 | catalog | snakemake | ready |
| niekwit/rna-seq-salmon-deseq2 | v0.9.0 | catalog | snakemake | unsupported |
| zavolanlab/mirflowz | v0.10.0 | catalog | snakemake | ready |
| GooglingTheCancerGenome/sv-gen | v1.1.0 | catalog | snakemake | ready |
| GuttmanLab/chipdip-pipeline | v3.0.0 | catalog | snakemake | overlay |
| IHGGM-Aachen/CNVand | 0.4 | catalog | snakemake | ready |
| MPUSP/snakemake-bacterial-riboseq | v1.6.0 | catalog | snakemake | ready |
| MPUSP/snakemake-ont-basecalling | v1.6.0 | catalog | snakemake | ready |
| cbib/SpaceBlocks | v0.5.1 | catalog | snakemake | ready |
| magwenelab/WeavePop | v1.0.0 | catalog | snakemake | overlay |
| modelblocks-org/module_geo_boundaries | v1.0.2 | catalog | snakemake | ready |
| niekwit/damid-seq | v0.7.0 | catalog | snakemake | unsupported |
| niekwit/rna-seq-star-tetranscripts | v0.9.0 | catalog | snakemake | unsupported |
| snakemake-workflows/rna-longseq-de-isoform | v2.6.0 | catalog | snakemake | ready |
| CVUA-RRW/FooDMe | 1.7.2 | catalog | snakemake | overlay |
| bheimbu/annoSnake | v2.0.2 | catalog | snakemake | overlay |
| friendsofstrandseq/ashleys-qc-pipeline | 2.2.5 | catalog | snakemake | ready |
| niekwit/smallRNA-seq | v0.7.0 | catalog | snakemake | overlay |
| snakemake-workflows/dna-seq-mtb | v1.15.0 | catalog | snakemake | overlay |
| tahiri-lab/aPhyloGeo-pipeline | v1.0 | catalog | snakemake | ready |
| FeelLiao/rna-seq-std | v2.0.1 | catalog | snakemake | overlay |
| MPUSP/snakemake-bacterial-rnaseq-processing | v2.1.0 | catalog | snakemake | ready |
| ausswal/PromEvo | v0.1.7 | catalog | snakemake | overlay |
| modelblocks-org/module_area_potentials | v2.0.0 | catalog | snakemake | ready |
| niekwit/atac-seq | v0.4.0 | catalog | snakemake | ready |
| niekwit/methyl-seq | v0.6.0 | catalog | snakemake | unsupported |
| niekwit/rna-seq-star-deseq2 | v0.7.0 | catalog | snakemake | unsupported |
| richardstoeckl/QCforSeqCode | v1.1.0 | catalog | snakemake | overlay |
| ChaissonLab/SegDupAnnotation2 | v1.3.3 | catalog | snakemake | ready |
| Crollo95/survhive-workflow | v1.0.0 | catalog | snakemake | overlay |
| FilippoGas/GeneProgramsProfiler | v1.1.0 | catalog | snakemake | ready |
| MPUSP/snakemake-assembly-postprocessing | v1.5.0 | catalog | snakemake | ready |
| TRON-Bioinformatics/neorasp | v0.6.0 | catalog | snakemake | overlay |
| andyngh/noHiC-Snakemake | v1.1.1 | catalog | snakemake | overlay |
| gynecoloji/snakemake_ATACseq_spikein | v1.4.6 | catalog | snakemake | ready |
| modelblocks-org/module_powerplants | v0.1.2 | catalog | snakemake | ready |
| niekwit/chip-seq | v0.5.0 | catalog | snakemake | unsupported |
| richardstoeckl/basecallNanopore | v2.0.0 | catalog | snakemake | overlay |
| siplab-gt/control-of-latent-dynamics | biorxiv-v1 | catalog | snakemake | overlay |
| snakemake-workflows/microsatellite-instability-detection-with-msisensor-pro | v1.1.3 | catalog | snakemake | ready |
| snakemake-workflows/species-quantification | v1.0.0 | catalog | snakemake | ready |
| 3d-omics/hg_genotype | v1.4.0 | catalog | snakemake | overlay |
| IMS-Bio2Core-Facility/GTExSnake | v1.2.0 | catalog | snakemake | ready |
| IMS-Bio2Core-Facility/polya_liftover | v2.0.1 | catalog | snakemake | ready |
| IMS-Bio2Core-Facility/single_snake_sequencing | v0.1.2 | catalog | snakemake | ready |
| KasperSkytte/snakemake_savont | v2.1.1 | catalog | snakemake | ready |
| LiaOb21/FSP_assembly_benchmarking | v_3.0.0 | catalog | snakemake | ready |
| MPUSP/snakemake-simple-mapping | v1.8.3 | catalog | snakemake | ready |
| TLenfers/multispecies_mitochondrial_variant_analysis | v1.0.1 | catalog | snakemake | ready |
| baerlachlan/smk-rnaseq-counts | v1.3.9 | catalog | snakemake | overlay |
| fcaretti/SNPs_from_RNA | v1.0.0 | catalog | snakemake | ready |
| gynecoloji/snakemake_ATACseq | v1.2.2 | catalog | snakemake | ready |
| gynecoloji/snakemake_ChIPseq | v0.2.0 | catalog | snakemake | ready |
| gynecoloji/snakemake_CutandRunseq | v0.2.1 | catalog | snakemake | ready |
| gynecoloji/snakemake_RNAseq | v1.6.1 | catalog | snakemake | ready |
| gynecoloji/snakemake_debug | v0.2.3 | catalog | snakemake | overlay |
| loganylchen/NanoRNAMod | v0.1.7 | catalog | snakemake | ready |
| mariaelf97/amplicon_sequencing_simulator | v1.1.0 | catalog | snakemake | ready |
| merfre/Adaptive_Sequencing_Analysis_Workflow | v.1.1.0 | catalog | snakemake | overlay |
| monagrland/MB_Pipeline | v3.0.4 | catalog | snakemake | overlay |
| nikostr/dna-seq-deepvariant-glnexus-variant-calling | v0.3.1 | catalog | snakemake | ready |
| schlesnerlab/multiconDEnrich | v0.2.0 | catalog | snakemake | ready |
| solida-core/dima | v2.0.2 | catalog | snakemake | ready |
| tdayris/fair_gatk_mutect2 | 1.5.4 | catalog | snakemake | overlay |
| varlociraptor/varlociraptor-methylation-evaluation | v1.0.3 | catalog | snakemake | overlay |
| vembrane/vembrane-benchmark | v1.1.0 | catalog | snakemake | overlay |
| westerdijk-wm/snakemake-mlsa-ani | v1.0.0 | catalog | snakemake | overlay |
| xin-huang/selscape | v1.0.0 | catalog | snakemake | ready |
| BesenbacherLab/bbq_pipeline | v1.0.0 | catalog | snakemake | overlay |
| Bioinflows-Bioversity-CIAT/tm-shift_designer | v0.2.0 | catalog | snakemake | ready |
| DSiB-G2/G2-CovPipeline | v1.0 | catalog | snakemake | ready |
| KasperSkytte/snakemake_usearch | v1.2.1 | catalog | snakemake | ready |
| Ovewh/ACP-haugvaldstad-et-al-2025 | haugvaldstad-et-al-final-release | catalog | snakemake | overlay |
| Ovewh/Climaso | piClim-2xdust-v1.1.0 | catalog | snakemake | overlay |
| SarahSaadain/Single_Copy_Gene_Selector | v1.2.0 | catalog | snakemake | overlay |
| SiYangming/isoseq.smk | v1.0.0 | catalog | snakemake | ready |
| SiYangming/nanoseq.smk | v1.0.0 | catalog | snakemake | ready |
| SiYangming/riboseq.smk | v1.0.0 | catalog | snakemake | ready |
| b-brankovics/smkwf-STRAf-typing | v1.0.0 | catalog | snakemake | overlay |
| baerlachlan/smk-rnaseq-gatk-variants | v1.0.3 | catalog | snakemake | overlay |
| bulldo-gs/museum-image-register | 2026-12-02-specimen-review | catalog | snakemake | overlay |
| cecivale/snakemake-phylo-beast2 | v0.1 | catalog | snakemake | overlay |
| cmc-aau/nanopore_16Samp | v2.0.7 | catalog | snakemake | ready |
| crs4/fair-crcc-get-data | v1.0.0 | catalog | snakemake | ready |
| davelunt/NemaTree | v1.0 | catalog | snakemake | overlay |
| dbespiatykh/TBvar | v1.1.5 | catalog | snakemake | ready |
| deleopemipo001-yachty/snakemake-rnaseq-de | v1.0.0 | catalog | snakemake | ready |
| dlaehnemann/create-ecdna-testing-data | v1.0.0 | catalog | snakemake | ready |
| dlaehnemann/create-quant-seq-testing-dataset | v1.0.0 | catalog | snakemake | overlay |
| dlaehnemann/rna-seq-conservative-fold-change-without-replicates | v1.5.1 | catalog | snakemake | ready |
| emmaewade/pangenome-workflow | v1.0.3 | catalog | snakemake | overlay |
| gynecoloji/snakemake_scstseq | v0.3.0 | catalog | snakemake | ready |
| hzi-bifo/snakemake-workflow-univec-removal | v1.0.0 | catalog | snakemake | ready |
| isaacvock/PROseq_etal | v1.0.0 | catalog | snakemake | ready |
| johnne/map_metaT | v0.1 | catalog | snakemake | overlay |
| loucerac/bps-workflow | v0.1.2 | catalog | snakemake | ready |
| lparsons/pf15-smallrna-rseto | v1.0.0 | catalog | snakemake | ready |
| markschl/uvsnake | v0.1.1 | catalog | snakemake | ready |
| massiddamt/rna_vc_docker | v1.0.3 | catalog | snakemake | ready |
| merfre/Hull_Microbiome_Cluster_Workflow | v1.2 | catalog | snakemake | overlay |
| merfre/MMCAW | v1.1.0 | catalog | snakemake | overlay |
| modelblocks-org/module_co2stop_cdr | v0.1.5 | catalog | snakemake | ready |
| modelblocks-org/module_demand_electricity | v0.2.0 | catalog | snakemake | overlay |
| modelblocks-org/module_euro_building_heat | v0.1.0 | catalog | snakemake | ready |
| modelblocks-org/module_euro_gas_grid | v0.2.0 | catalog | snakemake | ready |
| modelblocks-org/module_hydropower | v0.3.0 | catalog | snakemake | ready |
| niekwit/eCLIP | v0.2.0 | catalog | snakemake | ready |
| niekwit/gps-orfeome | 0.6.3 | catalog | snakemake | ready |
| niekwit/rna-seq-star-rmats | v0.1.0 | catalog | snakemake | unsupported |
| nikostr/read-mapping | v0.6 | catalog | snakemake | overlay |
| orthanq/orthanq-hla-quantification | v1.1.2 | catalog | snakemake | overlay |
| plycrsk/rna-seq-star-deseq2 | v1.2.1 | catalog | snakemake | overlay |
| r1cheu/gnnotator | v0.1.0 | catalog | snakemake | ready |
| rabiafidan/pure-faf | deepsomatic | catalog | snakemake | overlay |
| richardstoeckl/prokanota | 1.2.0 | catalog | snakemake | overlay |
| rnsherpa/TLand-predict | 1.0.0 | catalog | snakemake | overlay |
| scholl-lab/sm-calling | v1.5.3 | catalog | snakemake | ready |
| seankmartin/atn-sub-lfp-workflow | 23.02.01 | catalog | snakemake | ready |
| shahcompbio/bambu-smk | v0.0.3-beta | catalog | snakemake | ready |
| shahcompbio/proteomegenerator-smk | v0.0.1-beta | catalog | snakemake | ready |
| shahcompbio/transdecoder-smk | v0.0.2-beta | catalog | snakemake | ready |
| simonmoulds/uk-decadal-flood-prediction | v1.0.0 | catalog | snakemake | overlay |
| snakemake-workflows/calculate-codon-usage | v1.0.0 | catalog | snakemake | ready |
| snakemake-workflows/cellranger-count | v1.0.1 | catalog | snakemake | ready |
| snakemake-workflows/cellranger-multi | v2.1.0 | catalog | snakemake | ready |
| snakemake-workflows/dna-seq-short-read-circle-map | v1.3.0 | catalog | snakemake | overlay |
| snakemake-workflows/effect-size-estimation | v1.2.1 | catalog | snakemake | ready |
| snakemake-workflows/rna-seq-xengsort | v1.2.0 | catalog | snakemake | ready |
| snakemake-workflows/star-arriba-fusion-calling | v1.0.2 | catalog | snakemake | ready |
| solida-core/musta | v1.2.2 | catalog | snakemake | ready |
| tdayris/fair_bowtie2_mapping | 4.4.1 | catalog | snakemake | overlay |
| tdayris/fair_fastqc_multiqc | 2.5.1 | catalog | snakemake | overlay |
| tdayris/fair_genome_indexer | 3.10.0 | catalog | snakemake | ready |
| tdayris/fair_macs2_calling | 3.2.2 | catalog | snakemake | overlay |
| tdayris/fair_rnaseq_salmon_quant | 1.3.1 | catalog | snakemake | overlay |
| thomasbtf/sars-cov-2-wbe | v0.1.0 | catalog | snakemake | ready |
| zifornd/arrays | 1.0.0 | catalog | snakemake | ready |

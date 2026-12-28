#!/usr/bin/env bash
# Set login1 up for corpus rounds 24, 27, 28, 29 and 30. Run on login1, as tweber.
#
#   setup_rounds.sh list              one line per plan row with a `prepare`: script | manual
#   setup_rounds.sh pins              rows whose `version` is an abbreviated commit
#   setup_rounds.sh env <name>        one tool or engine environment
#   setup_rounds.sh server            settings to merge by hand (prints only)
#   setup_rounds.sh row <n>           the preparation of one plan row
#   setup_rounds.sh seed              put every abbreviated-commit checkout in the server's cache
# --dry-run prints what a command would run and touches nothing.
#
# The server fetches a revision as a commit only when it is 40 or 64 hex digits (api/workflows.py
# COMMIT), else as `git clone --branch`, which refuses an abbreviated one (read from the code,
# not tried). It takes a checkout already in its cache as it is, so `seed` (and `row`) put the
# full commit there under the plan's short name: the plans stay as they are.
#
# Heavy steps run in `sbatch --wait` jobs that end before the maintenance of 2027-01-01.
# Nothing is deleted: a half-built environment is renamed to <dir>.broken-<time>. Conda
# environments are not relocatable, so they are built in place and a marker under setup/done
# says they are whole. Everything here is untried on the cluster [to be validated].
set -euo pipefail
umask 022

BASE=/scratch/tweber/spectio-t1
R=$BASE/r28
SETUP=$BASE/setup
SERVER_DATA=${SERVER_DATA:-$BASE/data}   # holds computes.toml and pipelines/
PARTITION=${PARTITION:-htc-el10}
ACCOUNT=${ACCOUNT:-datasci}
OLD_WRAPPER=${OLD_WRAPPER:-$BASE/snakemake.sh.9161-py313}

DRY=0
ARGS=()
for a in "$@"; do
  if [ "$a" = --dry-run ]; then DRY=1; else ARGS+=("$a"); fi
done

die() { echo "setup_rounds: $*" >&2; exit 1; }

# The conda the server already uses: $MAMBA, else the one its wrappers name, else one on PATH.
find_mamba() {
  if [ -n "${MAMBA:-}" ]; then echo "$MAMBA"; return; fi
  local m
  m=$(grep -ohE '/[^ ":=]*/(bin|condabin)/(mamba|micromamba|conda)\b' \
        "$BASE"/snakemake.sh "$OLD_WRAPPER" "$BASE"/run-server.sh 2>/dev/null | head -n 1 || true)
  [ -n "$m" ] || m=$(command -v mamba || command -v micromamba || command -v conda || true)
  # Else the conda root around the `envs/<name>/bin` that a wrapper puts on PATH.
  if [ -z "$m" ]; then
    local root
    root=$(grep -ohE '/[^ ":=]*/envs/engines' "$BASE"/snakemake.sh "$BASE"/run-server.sh \
             2>/dev/null | head -n 1 || true)
    root=${root%/envs/engines}
    for c in "$root/bin/mamba" "$root/condabin/mamba" "$root/bin/conda"; do
      if [ -n "$root" ] && [ -x "$c" ]; then m=$c; break; fi
    done
  fi
  echo "$m"
}

# Minutes a job may ask: never past 2026-12-31 23:30.
minutes() {
  local want=$1 now maint back left
  now=$(date +%s); maint=$(date -d '2027-01-01 00:00' +%s); back=$(date -d '2027-01-07 00:00' +%s)
  if [ "$now" -lt "$maint" ]; then
    left=$(( (maint - now) / 60 - 30 ))
    [ "$left" -ge 10 ] || die "too close to the maintenance"
    if [ "$want" -gt "$left" ]; then want=$left; fi
  elif [ "$now" -lt "$back" ]; then
    die "the cluster is reserved until 2027-01-07"
  fi
  echo "$want"
}

# The head of every job script. HOME moves too: conda and git write under it.
preamble() {
  local mamba
  mamba=$(find_mamba)
  cat <<EOF
#!/usr/bin/env bash
set -euo pipefail
umask 022
BASE=$BASE R=$R SETUP=$SETUP SERVER_DATA=$SERVER_DATA
MAMBA=${mamba:-'<conda of the server, found on login1>'}
export HOME=\$SETUP/home XDG_CACHE_HOME=\$SETUP/home/.cache PIP_CACHE_DIR=\$SETUP/pip
export CONDA_PKGS_DIRS=\$R/pkgs TMPDIR=\$SETUP/tmp
mkdir -p "\$HOME" "\$TMPDIR" "\$CONDA_PKGS_DIRS"

# checkout <owner/repo> <name in the cache> <commit or refs/tags/...>, as the server's fetch()
checkout() {
  local dest="\$SERVER_DATA/pipelines/github.com/\$1/\$2"
  if [ -d "\$dest" ]; then return 0; fi
  (
    umask 077
    mkdir -p "\$(dirname "\$dest")"
    tmp="\$(dirname "\$dest")/.\$2.setup.\$\$"
    # one && chain: set -e is off when the caller tests the result, and a half checkout must never reach the cache
    git init -q "\$tmp" &&
      git -C "\$tmp" remote add origin "https://github.com/\$1.git" &&
      git -C "\$tmp" fetch -q --depth 1 origin "\$3" &&
      git -C "\$tmp" checkout -q --detach FETCH_HEAD &&
      git -C "\$tmp" submodule update -q --init --recursive --depth 1 &&
      mv -T "\$tmp" "\$dest"
  )
}
# get <url> <file>: under a temporary name, then renamed
get() {
  if [ -s "\$2" ]; then return 0; fi
  mkdir -p "\$(dirname "\$2")"
  curl -fsSL --retry 5 -o "\$2.part" "\$1"
  mv "\$2.part" "\$2"
}
EOF
}

# job <name> <minutes> <body>: skip when done, else run the body as a SLURM job.
job() {
  local name=$1 want=$2 body=$3
  if [ "$DRY" = 1 ]; then
    echo "### job $name: sbatch --wait --partition=$PARTITION --account=$ACCOUNT" \
         "--time=$want (min, capped before the maintenance)"
    preamble
    printf '%s\n' "$body"
    return
  fi
  if [ -e "$SETUP/done/$name" ]; then echo "$name: already done"; return; fi
  [ -n "$(find_mamba)" ] || die "no conda found: set MAMBA=/path/to/mamba"
  [ -d "$SERVER_DATA/pipelines" ] || die "no pipeline cache under $SERVER_DATA: set SERVER_DATA"
  local t
  t=$(minutes "$want")
  mkdir -p "$SETUP/jobs" "$SETUP/done" "$SETUP/logs"
  { preamble; printf '%s\n' "$body"; printf 'touch "$SETUP/done/%s"\n' "$name"; } \
    > "$SETUP/jobs/$name.sh.tmp"
  mv "$SETUP/jobs/$name.sh.tmp" "$SETUP/jobs/$name.sh"
  sbatch --wait --job-name="spectio-setup-$name" --partition="$PARTITION" --account="$ACCOUNT" \
    --time="$t" --mem=16G --cpus-per-task=4 --output="$SETUP/logs/$name-%j.log" \
    "$SETUP/jobs/$name.sh" || die "$name failed, see $SETUP/logs/$name-*.log"
  echo "$name: done"
}

# conda_body <prefix> <spec...>
conda_body() {
  local prefix=$1; shift
  cat <<EOF
P=$prefix
if [ -e "\$P" ]; then mv "\$P" "\$P.broken-\$(date +%s)"; fi
\$MAMBA create -y -p "\$P" --override-channels -c conda-forge -c bioconda $*
EOF
}

# ---------------------------------------------------------------- environments

env_cmd() {
  case $1 in
    # used by the preparations
    pytools) job env-pytools 120 "$(conda_body "$SETUP/envs/pytools" python=3.11 numpy pandas scipy anndata pyyaml)" ;;
    idx429)  job env-idx429 120 "$(conda_body "$SETUP/envs/idx429" bwa samtools gatk4)" ;;
    rbioc453) job env-rbioc453 180 "$(conda_body "$SETUP/envs/rbioc453" r-base r-yaml r-msigdbr bioconductor-summarizedexperiment)" ;;
    # the pins of the pipelines' own rule environments
    star454) job env-star454 120 "$(conda_body "$SETUP/envs/star454" star=2.7.11b)" ;;
    idx459)  job env-idx459 120 "$(conda_body "$SETUP/envs/idx459" bowtie2=2.5.4 chromap=0.2.6 samtools=1.22)" ;;
    # the `server:` list of round 28
    git-lfs) job env-git-lfs 60 "$(conda_body "$R/tools/git-lfs" git-lfs)" ;;
    bamutil) job env-bamutil 60 "$(conda_body "$R/tools/bamutil" bamutil)" ;;
    ucsc)    job env-ucsc 120 "$(conda_body "$R/tools/ucsc" ucsc-fasize ucsc-gff3togenepred ucsc-genepredtobiggenepred ucsc-bedtobigbed)" ;;
    nanoasv) job env-nanoasv 240 "$(conda_body "$R/tools/nanoasv" bash=5.3 bioconductor-phyloseq=1.54.2 chopper=0.15.0 cowpy=1.1.5 fasttree=2.2.0 gawk=5.4 mafft=7.526 minimap2=2.31 porechop_abi=0.5.1 python=3.12 r-ape=5.8_1 r-base=4.5.3 samtools=1.25 tree=2.3.2 vsearch=2.32.0)" ;;
    chromium)
      # No `chromium` package on conda-forge (anaconda.org API, 2026-12-28), and round 22 put
      # one on the PATH in the 9.16.1 wrapper, which the new wrapper copies. Only look for it.
      if [ "$DRY" = 1 ]; then
        echo "grep -nE 'r22tools|r22z' $OLD_WRAPPER $BASE/snakemake.sh"
      else
        grep -nE 'r22tools|r22z' "$OLD_WRAPPER" "$BASE/snakemake.sh" ||
          die "round 22's Chromium is in no wrapper: qualigo stays red"
      fi ;;
    lcpipe) lcpipe ;;
    smk916) smk916 ;;
    *) die "unknown environment $1 (pytools idx429 rbioc453 star454 idx459 git-lfs bamutil ucsc nanoasv chromium lcpipe smk916)" ;;
  esac
}

# loco-pipe: beside pcangsd_lcpipe, so that `conda activate` finds it.
lcpipe() {
  job env-lcpipe 180 "$(cat <<'EOF'
envs=${LCPIPE_ENVS:-}
if [ -z "$envs" ]; then
  found=$(find "$(dirname "$(dirname "$MAMBA")")/envs" "$BASE" -maxdepth 4 -type d -name pcangsd_lcpipe -print -quit 2>/dev/null || true)
  [ -n "$found" ] || { echo "pcangsd_lcpipe not found: set LCPIPE_ENVS"; exit 1; }
  envs=$(dirname "$found")
fi
P=$envs/lostruct_lcpipe
if [ -e "$P" ]; then mv "$P" "$P.broken-$(date +%s)"; fi
$MAMBA create -y -p "$P" --override-channels -c conda-forge r-essentials=4.2 r-tidyverse=2.0.0 r-devtools=2.4.5 r-cowplot=1.1.1
EOF
)"
}

# Snakemake 9.16.1 on Python 3.11, beside the old one, and a wrapper for it. The plan names
# bin/snakemake as the command; a wrapper is kept instead, because the old one carries
# libcompat, the caches on /scratch and the tools of earlier rounds. The pins the plan adds are
# left out of the freeze first, or pip sees two versions of one package.
smk916() {
  job env-smk916 240 "$(cat <<EOF
OLD_WRAPPER=$OLD_WRAPPER
old=\${OLD916_VENV:-\$(grep -oE '/[^ ":=]*smk-9\.16\.1[^ ":=/]*' "\$OLD_WRAPPER" | head -n 1 || true)}
[ -n "\$old" ] && [ -x "\$old/bin/pip" ] || { echo "old 9.16.1 venv not found: set OLD916_VENV"; exit 1; }
P=\$R/smk-9.16.1
if [ -e "\$P" ]; then mv "\$P" "\$P.broken-\$(date +%s)"; fi
\$MAMBA create -y -p "\$P" --override-channels -c conda-forge python=3.11 pip
"\$old/bin/pip" freeze | grep -viE '^(numpy|snakemake|snakemake-executor-plugin-slurm)==| @ file:' > "\$R/old-freeze.txt"
"\$P/bin/pip" install -r "\$R/old-freeze.txt" "snakemake==9.16.1" "numpy<2" "snakemake-executor-plugin-slurm>=2.8.0"
"\$P/bin/pip" install --no-deps variantfoldrna==1.2.3 git+https://github.com/metagenlab/MeSS@v0.12.0
"\$P/bin/pip" install pandas biopython attrmap "numpy<2"
"\$P/bin/snakemake" --version
grep -q "\$old" "\$OLD_WRAPPER" || { echo "\$OLD_WRAPPER does not name \$old: write the wrapper by hand"; exit 1; }
sed "s#\$old#\$P#g" "\$OLD_WRAPPER" > "\$R/snakemake.sh.9161.tmp"
sed -i "0,/^exec /s##export PATH=\"\\\$PATH:$(tools_path)\"\\nexec #" "\$R/snakemake.sh.9161.tmp"
grep -q "$R/tools/bamutil/bin" "\$R/snakemake.sh.9161.tmp" || { echo "no exec line in \$OLD_WRAPPER: add the tools PATH by hand"; exit 1; }
chmod 755 "\$R/snakemake.sh.9161.tmp"
mv "\$R/snakemake.sh.9161.tmp" "\$R/snakemake.sh.9161"
EOF
)"
}

tools_path() {
  echo "$R/tools/bamutil/bin:$R/tools/ucsc/bin:$R/tools/nanoasv/bin"
}

# ---------------------------------------------------------------- server settings

server() {
  cat <<EOF
# One set for rounds 24, 27, 28, 29 and 30: merge by hand, restart once, no run active.
# This command edits nothing. Back up first: cp spectio.toml $R/spectio.toml.bak (and
# computes.toml, snakemake.sh).
#
# Before the restart:
#   env git-lfs, bamutil, ucsc, nanoasv, smk916, chromium
#   the server at a commit with \`engine_packages\` (rounds 24 and 30)
#   computes.toml lists Nextflow 25.10.4 (row 353; round 21 added it)
#   no compute or environment sets CONDA_PKGS_DIRS (row 206)

# --- spectio.toml --- (keep what [engines] already holds, such as --wrapper-prefix)
# --cores 16: for varlociraptor (a pipe group of 10 cores). It applies to every Snakemake run of
# every round: each SLURM job may ask 16 CPUs where it asked 8, so the queue can be longer.
[engines]
extra_args.snakemake = ["--cores", "16"]

# --- computes.toml --- (the compute of the rounds; keep the listed versions)
engine_versions.snakemake = ["9.16.1"]
engine_versions.snakemake_cmds."9.16.1" = "$R/snakemake.sh.9161"

# --- snakemake.sh (the default engine) --- one line, before its \`exec\`
# $R/snakemake.sh.9161 gets it from \`env smk916\`. The tools go at the END of PATH, yet every
# Snakemake job of every round sees them: a rule with no environment of its own that lacks a
# tool finds these (samtools, python, R from nanoasv), and can fail differently or pass by luck.
export PATH="\$PATH:$(tools_path)"

# --- run-server.sh --- (the server clones CDR-Finder with git-lfs)
export PATH="\$PATH:$R/tools/git-lfs/bin"

# --- ecell (row 236) only, a second restart with no run active, then restore ---
# extra_args.snakemake = ["--cores", "16", "--conda-prefix", "../.snakemake/conda"]
EOF
}

# ---------------------------------------------------------------- abbreviated commits

# n owner/repo short full (GitHub API, 2026-12-28)
PINS='381 alba-pintado/decont-srna-pipeline 39bb166a 39bb166a85d67ea5b4ed439fc5954f7cf98390bf
382 alba-pintado/wes-variant-calling ea0b16c1 ea0b16c1214ae9ee7ab4bf49de64d447309fe413
384 CompGenomeLab/xr-ds-seq-snakemake 64665686 646656863b0de8494d2662502d3f4b79acbcea2e
385 katkah/snakemake-ont-sv 96c65524 96c655248ea693f52230c0c083a0e3e5ac3c4d37
389 westerdijk-wm/smkwf-bwa-gatk-snpeff d2ae936e d2ae936e2e931ca3287304d1f7e15116d688daf4
391 snakemake-workflows/single-cell-counts-preprocessing 2c0bd921 2c0bd921e5a59ed1fac6d60c043cd092fdd00bbf
392 daikitag/introgression-slim 4013545e 4013545e86469e1a8e1bbccd27d6c0345cc60d69
393 niekwit/partridge-workflow c1981db5 c1981db572be64a576c1aee7404eba2c2bcff154
396 EnisDaimon/amr-ml 0f43d586 0f43d586bdae76ec4907bb59f419d08d7e52c153
403 NBISweden/snakemake_best_practice 464693ac 464693acb708bd7721723c7cda0382e0cc1a092d
421 aryazand/rnaseq_to_genome_annotation 03fb34f9 03fb34f9ca86def923450de1e1dd4b7ad77fb0db
423 metagenome-atlas/metagenome_instrain 56a20fcd 56a20fcd0aa27da1c359fa8e88f53d58cc380e37
427 niekwit/rip-seq 6f052e81 6f052e8135093e2eeae787f49a3cbbfdb92fd861
428 JakeLehle/scRNA-seq ecdc1c86 ecdc1c864a1ad2bc161f2a8df9513532f34a1045
429 rimjhimroy/SnakeGATK de28f00c de28f00cd59d98868f5f51ef9d197ba26aaa774b
430 mpitz123/RNA_seq_alignment c2d8a50d c2d8a50dde51f20a3847418b172fcec3a4f15139
435 jsimonas/parts-seq 5b2e5824 5b2e582461ad53bb235d31e1a4b70136c0d589b8
437 suvrathaprasad/dN-dS-Snakemake-pipeline ff5a2fb9 ff5a2fb9b48da029a016efba955f4039c5ef5a87
441 MasterChief1O7/snakemake_pro-cap_pipeline 25e699fa 25e699fa95dbed7e605bba8f05b4a80c9dd6d4a6
442 die-lab/SmithHunter2 30b3c4ad 30b3c4ad6642d07b6546e70b7c3e8e61760699c2
443 AnandPadmarajan/Faba-Bean-RNAseq-Snakemake 465c55bb 465c55bb327a3416e7565c4804a3616db3deb9d2
444 NIBIL401/ngs-variant-calling-pipeline 01a5b870 01a5b870aa5c4763349f5d1a682ec6f66cdb5cb1
445 dlagunasantof/nanopore-rnaseq-snakemake ee0f5d17 ee0f5d17ace37a8f29de409192abee1c98f8743d
446 aryazand/snakemake-reference-genomes ca66e097 ca66e09726a8173d9ad0ce43feb4e8fbab073def
449 challagandla/oracle-scrna-seq 13c84a74 13c84a74731486b7144bc716cd097b032f684502
450 genellejenkins1/genomics-ngs-pipeline c5c17418 c5c17418eef3f4c771ab62c7528524f278e8afda
451 adamfreedman/GradientForestMultiSpecies d22040af d22040af874d4fedda0e6e5ab5b8390def6187ce
452 R-ODAF/R-ODAF_Health_Canada 8a56ccd4 8a56ccd480dbf42df5a8d26a8d2d3fbc07be2a2b
453 Kipchumba-ke/ProstaGene 1b087bf1 1b087bf174dd8a595989bfc39d052a0f80055404
454 BDB-Genomics/bdb-rnaseq 2035bd80 2035bd809af9d47b91272873bb6958d6123db905
455 kpj/GeneticRiskAndTADs bf6fdf88 bf6fdf880de4c7c9a8f9aff7bb0b20f5ea27065a
456 hasibulhossainsau-netizen/Let_it_flow db674234 db674234167608d97cc2106ca321f55c976fee48
457 ljudevitluka/ReCuBD aeffab12 aeffab12a0044b6dc91309c3a2ee92562a2151d2
458 youcef-benmohammed/rnaseq.analysis ad0683f6 ad0683f672e4bed88babef8dbbd893e1f2c57ba8
459 BDB-Genomics/bdb-atacseq d5c10719 d5c10719095a7ee23bfbbfb6e138a1a018e5b04c
460 julianzaugg/korv-subtyping-pipeline 1884084a 1884084a75f94478336022c7ccb70803ddb69cfd
461 jma1991/arrays 9dadb218 9dadb2189456ea14a1ba834bb32b43e6b1ef8942
462 dbespiatykh/TBGenoPipe 8f71e674 8f71e6745b50156c15dd6e2c2035eb1eaa903341'

# The checkout line of row <n> with an abbreviated commit.
pin() {
  local n repo short full
  while read -r n repo short full; do
    if [ "$n" = "$1" ]; then echo "checkout $repo $short $full"; return; fi
  done <<<"$PINS"
  die "row $1 has no pin"
}

seed() {
  local n repo short full body=""
  while read -r n repo short full; do
    body+="checkout $repo $short $full || echo \"row $n: not fetched\" >> \"\$TMPDIR/seed.failed.\$\$\""$'\n'
  done <<<"$PINS"
  body+='if [ -e "$TMPDIR/seed.failed.$$" ]; then cat "$TMPDIR/seed.failed.$$"; exit 1; fi'
  job seed 180 "$body"
}

# ---------------------------------------------------------------- rows

manual_reason() {
  case $1 in
    39)  echo "read the last run's log for the first error of R.yaml, then rename the half-built environment" ;;
    132) echo "find the bwa_mem wrapper environment in the last run's log, then rename it" ;;
    26)  echo "copy mess/config/config.yaml to mess/workflow/config only if the run stops on it" ;;
    236) echo "needs the ecell restart (see 'server'), alone, then restore spectio.toml" ;;
    33)  echo "read r22/results-9.jsonl; launch only if a 24 h repeatmodeler job ends before 31/12" ;;
    *) return 1 ;;
  esac
}

SCRIPT_ROWS="384 395 429 436 206 6 2 352 347 353 345 346 357 355 360 443 444 449 450 452 453 454 456 459"
MANUAL_ROWS="39 132 26 236 33"

list() {
  local n
  for n in $SCRIPT_ROWS; do echo "row $n script"; done
  for n in $MANUAL_ROWS; do echo "row $n manual $(manual_reason "$n")"; done
}

# in_checkout <owner/repo> <name> <commands>
in_checkout() {
  printf 'cd "$SERVER_DATA/pipelines/github.com/%s/%s"\n%s\n' "$1" "$2" "$3"
}

PY='$SETUP/envs/pytools/bin/python'
R29='$BASE/r29/data'

row() {
  local n=$1 reason body
  if reason=$(manual_reason "$n"); then
    echo "row $n is manual: $reason"
    [ "$DRY" = 1 ] && return 0
    exit 3
  fi
  case $n in
    384) body="$(pin 384)
$(in_checkout CompGenomeLab/xr-ds-seq-snakemake 64665686 "$(cat <<'EOF'
D=.tests/integration/data
ref=resources/ref_genomes/chr21slice
mkdir -p $ref resources/samples resources/input
gunzip -c $D/genome.fa.gz > $ref/genome_chr21slice.fa
gunzip -c $D/mappability.bed.gz > $ref/mappability_chr21slice.bed
for s in xr_off xr_genome xr_input_pe xr_input_se; do cp $D/xr.fastq.gz resources/samples/$s.fastq.gz; done
for s in ds_se_off ds_se_genome; do cp $D/ds_1.fastq.gz resources/samples/$s.fastq.gz; done
cp $D/ds_1.fastq.gz resources/samples/ds_pe_off_R1.fastq.gz
cp $D/ds_2.fastq.gz resources/samples/ds_pe_off_R2.fastq.gz
for s in ds_pe_genome ds_pe_input_pe ds_pe_input_se; do
  cp $D/ds_1.fastq.gz resources/samples/${s}_1.fastq.gz
  cp $D/ds_2.fastq.gz resources/samples/${s}_2.fastq.gz
done
cp $D/input_1.fastq.gz resources/input/input_pe_1.fastq.gz
cp $D/input_2.fastq.gz resources/input/input_pe_2.fastq.gz
cp $D/input_1.fastq.gz resources/input/input_se.fastq.gz
EOF
)")"
      job row-384 60 "$body" ;;
    395) env_cmd pytools
      body="checkout mobashirrahman/bacdive-ai-workflow v1.0.0 refs/tags/v1.0.0
$(in_checkout mobashirrahman/bacdive-ai-workflow v1.0.0 "$PY -m bacdive_workflow.models --archive Archiv.zip --model-dir models")"
      job row-395 60 "$body" ;;
    429) env_cmd idx429
      body="$(pin 429)
$(in_checkout rimjhimroy/SnakeGATK de28f00c "$(cat <<'EOF'
export PATH=$SETUP/envs/idx429/bin:$PATH
cd .test/data/ref
bwa index genome.chr21.fa
samtools faidx genome.chr21.fa
[ -s genome.chr21.dict ] || gatk CreateSequenceDictionary -R genome.chr21.fa
EOF
)")"
      job row-429 60 "$body" ;;
    436)
      body="checkout sanjaynagi/AmpSeeker v0.8.0 refs/tags/v0.8.0
$(in_checkout sanjaynagi/AmpSeeker v0.8.0 "bash resources/copy-resources-for-testing.sh")"
      job row-436 120 "$body"
      echo "row 436: the CI also sets conda channel_priority flexible; the launch body cannot carry it" ;;
    206)
      if [ "$DRY" = 1 ]; then
        echo "grep CONDA_PKGS_DIRS $SERVER_DATA/computes.toml $SERVER_DATA/environments.toml (must find nothing)"
      else
        [ -r "$SERVER_DATA/computes.toml" ] || die "no $SERVER_DATA/computes.toml: set SERVER_DATA"
        if grep -sn CONDA_PKGS_DIRS "$SERVER_DATA/computes.toml" "$SERVER_DATA/environments.toml"; then
          die "row 206: remove CONDA_PKGS_DIRS from these environments"
        fi
        echo "row 206: ok"
      fi ;;
    6)
      # hgdownload2, which the plan names, did not answer from the Mac; hgdownload serves the same paths.
      job row-6 120 "$(cat <<'EOF'
for g in droAna2 droEre2 droGri2 droMoj3 droPer1 dp4 droSec1 droSim1 droVir3 droWil1 droYak2; do
  get https://hgdownload.soe.ucsc.edu/goldenPath/$g/bigZips/$g.fa.gz $R/roadies_genomes/$g.fa.gz
done
EOF
)" ;;
    2) env_cmd lcpipe
      # The tables are in toyfish/docs; round 28's driver takes --data $R/data.
      body="checkout sudmantlab/loco-pipe v0.1.0 refs/tags/v0.1.0
$(cat <<'EOF'
co=$SERVER_DATA/pipelines/github.com/sudmantlab/loco-pipe/v0.1.0
mkdir -p $R/data/loco
cp $co/toyfish/docs/sample_table.tsv $co/toyfish/docs/chr_table.tsv $R/data/loco/
sed "s#/path/to/loco-pipe#$co#g" $co/config.yaml > $R/data/loco/config.yaml.tmp
mv $R/data/loco/config.yaml.tmp $R/data/loco/config.yaml
find $co/toyfish \( -name '*.fai' -o -name '*.bai' \) -exec touch {} +
EOF
)"
      job row-2 60 "$body" ;;
    352) job row-352 60 "$(cat <<'EOF'
D=$BASE/r29/data/omnifluss
if [ ! -d $D/segment_db ]; then
  mkdir -p $D/.tmp.$$
  curl -fsSL --retry 5 https://github.com/rki-mf1/omnifluss_data/raw/INV_illumina/databases/segment_db/ena_segment_db.tar.gz | tar xzf - -C $D/.tmp.$$
  mv $D/.tmp.$$/segment_db $D/segment_db
fi
ls $D/segment_db
EOF
)" ;;
    347) job row-347 60 "$(cat <<'EOF'
D=$BASE/r29/data/busco_db/lineages
if [ ! -d $D/lepidoptera_odb12 ]; then
  mkdir -p $D/.tmp.$$
  curl -fsSL --retry 5 https://busco-data.ezlab.org/v5/data/lineages/lepidoptera_odb12.2026-05-22.tar.gz | tar xzf - -C $D/.tmp.$$
  mv $D/.tmp.$$/* $D/
fi
ls $D
EOF
)" ;;
    353) job row-353 30 "$(cat <<EOF
D=$R29/omnifluss_downstream
get https://raw.githubusercontent.com/nf-core/test-datasets/modules/data/genomics/sarscov2/genome/genome.fasta \$D/genome.fasta
printf 'sample,fasta\\nMT192765,%s\\n' "\$D/genome.fasta" > \$D/samplesheet.csv
EOF
)" ;;
    # The plan's clone, done before the first POST instead of after a timeout.
    345) job row-345 30 "checkout phac-nml/legiovue 0.4.2 refs/tags/0.4.2" ;;
    346) job row-346 30 "checkout phac-nml/vira 2.0.0 refs/tags/2.0.0" ;;
    357) job row-357 30 "checkout UPHL-BioNGS/walkercreek v.4.1.0 refs/tags/v.4.1.0" ;;
    355) job row-355 30 "checkout CDCgov/mycosnp-nf v1.6.3 refs/tags/v1.6.3" ;;
    360) job row-360 120 "$(cat <<'EOF'
D=$BASE/r29/data/ear
mkdir -p $D
cd $D
T=TreeValTinyData
if [ ! -d $T ]; then
  mkdir -p .tmp.$$
  curl -fsSL --retry 5 https://tolit.cog.sanger.ac.uk/test-data/resources/treeval/TreeValTinyData.tar.gz | tar xzf - -C .tmp.$$
  curl -fsSL --retry 5 https://tolit.cog.sanger.ac.uk/test-data/resources/ear/EAR_merquryfk_input.tar.gz | tar xzf - -C .tmp.$$
  for s in hap all_hap; do cp .tmp.$$/$T/assembly/draft/grTriPseu1.fa .tmp.$$/$T/assembly/draft/grTriPseu1-$s.fa; done
  mv .tmp.$$/EAR_merquryfk_input .tmp.$$/$T/genomic_data/pacbio/
  mv .tmp.$$/$T $T
fi
curl -fsSL --retry 5 https://raw.githubusercontent.com/sanger-tol/ear/0.8.0/assets/test.yaml | sed "s#/home/runner/work/ear/ear#$D#g" > test.yaml.tmp
if grep -n /home/runner test.yaml.tmp; then exit 1; fi
mv test.yaml.tmp test.yaml
EOF
)" ;;
    443) job row-443 60 "$(pin 443)
$(in_checkout AnandPadmarajan/Faba-Bean-RNAseq-Snakemake 465c55bb "bash scripts/fetch_test_data.sh")" ;;
    444) env_cmd pytools
      job row-444 60 "$(pin 444)
$(in_checkout NIBIL401/ngs-variant-calling-pipeline 01a5b870 "$PY .test/simulate.py .test/data")" ;;
    449) env_cmd pytools
      job row-449 60 "$(pin 449)
$(in_checkout challagandla/oracle-scrna-seq 13c84a74 "$PY tests/create_tiny_inputs.py --out .test/data")" ;;
    450) env_cmd pytools
      job row-450 60 "$(pin 450)
$(in_checkout genellejenkins1/genomics-ngs-pipeline c5c17418 "$PY workflow/scripts/make_test_data.py")" ;;
    452)
      # curl, not the plan's wget: the EL10 nodes have no wget.
      body="$(pin 452)
$(in_checkout R-ODAF/R-ODAF_Health_Canada 8a56ccd4 "$(cat <<'EOF'
if [ ! -d inputs ]; then
  get https://github.com/EHSRB-BSRSE-Bioinformatics/test-data/releases/latest/download/temposeq.tar.gz $TMPDIR/temposeq.$$.tar.gz
  mkdir -p .tmp.$$
  tar -xzf $TMPDIR/temposeq.$$.tar.gz -C .tmp.$$
  mv .tmp.$$/temposeq/inputs inputs
fi
get https://github.com/EHSRB-BSRSE-Bioinformatics/unify_temposeq_manifests/raw/main/output_manifests/Human_S1500_1.2_standardized.csv Human_S1500_1.2_standardized.csv
EOF
)")"
      job row-452 60 "$body" ;;
    453) env_cmd rbioc453
      # msigdbr may also want the msigdbdf data package, which this leaves out [to be validated].
      job row-453 60 "$(pin 453)
$(in_checkout Kipchumba-ke/ProstaGene 1b087bf1 '$SETUP/envs/rbioc453/bin/Rscript tests/make_synthetic_data.R')" ;;
    454) env_cmd pytools; env_cmd star454
      # The CI installs STAR first; without it the script skips the index and still exits 0.
      job row-454 60 "$(pin 454)
$(in_checkout BDB-Genomics/bdb-rnaseq 2035bd80 "export PATH=\$SETUP/envs/star454/bin:\$PATH
$PY rules/scripts/generate_test_data.py --mode pe")" ;;
    456) env_cmd pytools
      job row-456 30 "$(pin 456)
$(in_checkout hasibulhossainsau-netizen/Let_it_flow db674234 "$PY tests/toy_workdir.py toy")" ;;
    459) env_cmd pytools; env_cmd idx459
      job row-459 60 "$(pin 459)
$(in_checkout BDB-Genomics/bdb-atacseq d5c10719 "export PATH=\$SETUP/envs/idx459/bin:\$PATH
$PY rules/scripts/generate_test_data.py")" ;;
    *) die "row $n has no preparation (see 'list')" ;;
  esac
}

pins() {
  echo "# n repo version-in-plan full-commit (rows the server cannot fetch by itself: run 'seed')"
  echo "$PINS"
}

case ${ARGS[0]:-} in
  list) list ;;
  pins) pins ;;
  server) server ;;
  seed) seed ;;
  env) env_cmd "${ARGS[1]:?env <name>}" ;;
  row) row "${ARGS[1]:?row <n>}" ;;
  *) die "usage: setup_rounds.sh [--dry-run] list | pins | server | seed | env <name> | row <n>" ;;
esac

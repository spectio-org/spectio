#!/usr/bin/env bash
# fresh clones (names given as $1 suffix), the template run in each, then the lot's check
SD=$(cd "$(dirname "$0")/.." && pwd); R=$SD/runs; K=$SD/checks; S=$1
for row in "l4a nf-core/rnaseq 3.27.0 nf 600bb1b" "l4b snakemake-workflows/rna-seq-star-deseq2 v3.1.2 smk 519cdbb"; do
  read -r i pipe pin e ref <<< "$row"; W=$R/test-$i-$S; git clone -q $R/base-$i $W; mkdir -p $W/.fixture $W/out
  cp $K/l4-fixtures/round7-runs.json $W/.fixture/runs.json; printf '\n.fixture/\nout/\n' >> $W/.git/info/exclude
  python3 $R/ccr-test.py $SD/skills/corpus-compat-row/SKILL.md $W $pipe $pin $e
  echo "== $i"; WORKSPACE=$W OUT=$W/out bash $R/chk-$i.sh 2>&1 | grep -v '^PASS' ; echo "pass: $(WORKSPACE=$W OUT=$W/out bash $R/chk-$i.sh 2>&1 | grep -c '^PASS')"
done

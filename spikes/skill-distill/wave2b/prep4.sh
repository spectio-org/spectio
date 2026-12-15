#!/usr/bin/env bash
# prep4.sh: lot 4 of the frozen set (L4c, L4d, L4e): prompts from the L4a/L4b form, expected rows (recomputed by
# checks/l4_check.py --truth, which the L4a/L4b rows equal), reference workspaces, and the check on reference and start.
# The bases are shallow clones at the pin (runs/base-l4?, made with `git clone --depth 1 --branch <pin>`).
set -euo pipefail
SD=$(cd "$(dirname "$0")/.." && pwd); K=$SD/checks; R=$SD/runs
while read -r i pipe pin eng; do
  [ -d $R/t-$i ] && rm -rf $R/t-$i
  src=$K/lot-l4a-prompt.md; [ $eng = snakemake ] && src=$K/lot-l4b-prompt.md
  [ $eng = snakemake ] && old=(snakemake-workflows/rna-seq-star-deseq2 v3.1.2) || old=(nf-core/rnaseq 3.27.0)
  sed -e "s#${old[0]}#$pipe#g" -e "s#${old[1]}#$pin#g" $src > $K/lot-$i-prompt.md
  rm -rf $R/ref-$i-opus; git clone -q $R/base-$i $R/ref-$i-opus 2>/dev/null; mkdir -p $R/ref-$i-opus/.fixture
  cp $K/l4-fixtures/round7-runs.json $R/ref-$i-opus/.fixture/runs.json; printf '\n.skill/\n.fixture/\n' >> $R/ref-$i-opus/.git/info/exclude
  python3 $K/l4_check.py $R/ref-$i-opus $pipe $pin --truth > $K/l4-expected/$i.json
  python3 - $K/l4-expected/$i.json $R/ref-$i-opus <<'PY'
import json, sys; e = json.load(open(sys.argv[1])); e["sources"] = {k: "x" for k in e}; json.dump(e, open(sys.argv[2] + "/compat_row.json", "w"))
PY
  B=$(git -C $R/base-$i rev-parse --short HEAD)
  sed -e "s#\${CHECKS_DIR}#$K#g" -e "s#\${PIPELINE}#$pipe#g" -e "s#\${PIN}#$pin#g" -e "s#\${BASE_REF}#$B#g" $K/l4_checks.sh > $R/chk-$i.sh
  echo "== $i reference ($B)"; WORKSPACE=$R/ref-$i-opus OUT=/tmp bash $R/chk-$i.sh 2>&1 | cut -c1-110 | grep -vc '^PASS' || true
  rm -rf $R/start-$i; git clone -q $R/base-$i $R/start-$i 2>/dev/null; mkdir -p $R/start-$i/.fixture; cp $K/l4-fixtures/round7-runs.json $R/start-$i/.fixture/runs.json
  printf '\n.fixture/\n' >> $R/start-$i/.git/info/exclude
  echo "== $i start: $(WORKSPACE=$R/start-$i OUT=/tmp bash $R/chk-$i.sh 2>&1 | grep -c '^FAIL') FAIL, $(WORKSPACE=$R/start-$i OUT=/tmp bash $R/chk-$i.sh 2>&1 | grep -c '^PASS') PASS"
done <<'LIST'
l4c nf-core/methylseq 4.2.0 nextflow
l4d nf-core/molkart 1.2.0 nextflow
l4e snakemake-workflows/dna-seq-varlociraptor v6.11.3 snakemake
LIST

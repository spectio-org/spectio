#!/usr/bin/env bash
# l4prep.sh: reference workspaces and check scripts for lot 4, and the proof that the expected rows equal the recomputed ones.
SD=$(cd "$(dirname "$0")/.." && pwd); K=$SD/checks; R=$SD/runs
while read -r i pipe pin ref; do
  rm -rf $R/ref-$i-opus; git clone -q $R/base-$i $R/ref-$i-opus; mkdir -p $R/ref-$i-opus/.fixture
  cp $K/l4-fixtures/round7-runs.json $R/ref-$i-opus/.fixture/runs.json
  printf '\n.skill/\n.fixture/\n' >> $R/ref-$i-opus/.git/info/exclude
  python3 $K/l4_check.py $R/ref-$i-opus $pipe $pin --truth > $R/truth-$i.json
  python3 - $K/l4-expected/$i.json $R/truth-$i.json $R/ref-$i-opus <<'PY'
import json, sys
e = json.load(open(sys.argv[1])); t = json.load(open(sys.argv[2])); print("expected == recomputed:", e == t)
if e != t: print({k: (e.get(k), t.get(k)) for k in set(e) | set(t) if e.get(k) != t.get(k)})
e["sources"] = {k: "x" for k in e}; json.dump(e, open(sys.argv[3] + "/compat_row.json", "w"))
PY
  sed -e "s#\${CHECKS_DIR}#$K#g" -e "s#\${PIPELINE}#$pipe#g" -e "s#\${PIN}#$pin#g" -e "s#\${BASE_REF}#$ref#g" $K/l4_checks.sh > $R/chk-$i.sh
  echo "== $i reference"; WORKSPACE=$R/ref-$i-opus OUT=$R/ref-$i-opus bash $R/chk-$i.sh 2>&1 | cut -c1-110
done <<'LIST'
l4a nf-core/rnaseq 3.27.0 600bb1b
l4b snakemake-workflows/rna-seq-star-deseq2 v3.1.2 519cdbb
LIST

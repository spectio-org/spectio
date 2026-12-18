#!/usr/bin/env bash
# Spike T11-LINT: shallow-clone 11 nf-core pipelines under /tmp/nflint, run `nextflow lint` and `nextflow config`.
set -u
mkdir -p /tmp/nflint && cd /tmp/nflint
for p in chipseq:2.1.0 smrnaseq:2.4.1 hic:3.0.0 funcscan:4.0.0 viralrecon:3.0.0 methylseq:4.2.0 bacass:2.7.0 \
         rnaseq:3.27.0 fetchngs:1.13.0 ampliseq:3.0.0 demo:1.2.0; do
  n=${p%%:*}; v=${p##*:}
  [ -d "$n" ] || git clone -q --depth 1 --branch "$v" "https://github.com/nf-core/$n" "$n"
  s=$(date +%s.%N)
  (cd "$n" && nextflow lint -o concise . > "../$n.out" 2>&1); rc=$?
  t=$(echo "$(date +%s.%N)-$s" | bc)
  c=$(cd "$n" && nextflow config . -profile test,docker >/dev/null 2>&1; echo $?)
  c1=$(cd "$n" && NXF_SYNTAX_PARSER=v1 nextflow config . -profile test,docker >/dev/null 2>&1; echo $?)
  echo "$n lint_rc=$rc lint_s=$t config_rc=$c config_v1_rc=$c1 $(grep -E 'files had [0-9]+ errors' "$n.out")"
done
# clean up: rm -rf /tmp/nflint

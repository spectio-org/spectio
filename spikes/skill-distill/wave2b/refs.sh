#!/usr/bin/env bash
# refs.sh <instance> [runs=3]: Sonnet references for one frozen instance, run in parallel in fresh clones (runs/ref-<i>-q<k>-sonnet).
# Needs runs/ref-sonnet.sh (= wave2/ref-sonnet.sh). Lot 2: WEB=1 (host npm ci); lot 4: FIXTURE (the round-7 runs).
SD=$(cd "$(dirname "$0")/.." && pwd); R=$SD/runs; I=$1; N=${2:-3}; K=$SD/checks
B=$(git -C $R/base-$I rev-parse --short HEAD)
case $I in l4*) C=$R/chk-$I.sh; export FIXTURE=$K/l4-fixtures/round7-runs.json;; *) C=$R/chk-$I/checks.sh;; esac
case $I in l2*) export WEB=1;; esac
for k in $(seq 1 $N); do bash $R/ref-sonnet.sh $I-q$k base-$I $B $K/lot-$I-prompt.md $C > $R/ref-$I-q$k-sonnet.log 2>&1 & done; wait
for k in $(seq 1 $N); do echo "$I-q$k: $(tail -1 $R/ref-$I-q$k-sonnet.log)  checks_rc=$(cat $R/ref-$I-q$k-sonnet/checks_rc 2>/dev/null)"; done

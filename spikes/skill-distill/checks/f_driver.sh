#!/usr/bin/env bash
# Frozen overfitting test: run every batch of runs/f-plan.txt in order, with the skill (sk) and without (ns), 3 trials each.
# One batch at a time (3 student containers at most). Stops before a batch when budget.py reports >= 89 %.
set -uo pipefail
SD=$(cd "$(dirname "$0")/.." && pwd); export GOLD=frozen.json
BUD=/Users/tweber/Gits/workspaces/spectio-workspace/spectio/tools/autopilot/budget.py
bash $SD/sandbox/net.sh up
while read lot i rid; do for arm in sk ns; do
  R=$SD/runs/f-$lot-$i-$arm
  [ -d $R/iters ] && { echo "skip $R (done)"; continue; }
  line=$(python3 $BUD status | head -1); pct=$(echo "$line" | grep -o 'window [0-9]*' | grep -o '[0-9]*')
  echo "[$(date +%H:%M)] before $lot $i $arm: $line"
  [ "${pct:-100}" -ge 89 ] && { echo "STOP: budget at ${pct}%"; exit 3; }
  if [ $arm = ns ]; then export DISTILL=$SD/checks/distill_noskill.py; else unset DISTILL; fi
  [ $lot = tr ] && CHK=$SD/checks/tr_checks.sh || CHK=$SD/checks/rr_checks.sh
  bash $SD/checks/batch.sh $R $CHK $i 3 2>&1 | tail -1
  if [ $lot = rr ]; then  # keep the record and the evidence, drop the 170 MB clones
    for t in $R/iters/*/t*; do s=$(python3 -c "import json;print(json.load(open('$SD/checks/rr-gold/frozen.json'))['$i']['step'])")
      mkdir -p $t/evidence; cp $t/workspace/docs/reviews/code/$s.md $t/evidence/record.md 2>/dev/null; rm -rf $t/workspace; done
  fi
done; done < $SD/runs/f-plan.txt
echo "[$(date +%H:%M)] ALL BATCHES DONE"

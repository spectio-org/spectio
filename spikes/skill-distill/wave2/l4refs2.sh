#!/usr/bin/env bash
# three Sonnet references per lot-4 instance on the revised prompt (keyword rule for overlay and zero_intrusion); names ref-l4?-q?
R=$(cd "$(dirname "$0")" && pwd); K=$R/../checks; export FIXTURE=$K/l4-fixtures/round7-runs.json
for k in 1 2 3; do
  bash $R/ref-sonnet.sh l4a-q$k base-l4a 600bb1b $K/lot-l4a-prompt.md $R/chk-l4a.sh > $R/ref-l4a-q$k-sonnet.log 2>&1 &
  bash $R/ref-sonnet.sh l4b-q$k base-l4b 519cdbb $K/lot-l4b-prompt.md $R/chk-l4b.sh > $R/ref-l4b-q$k-sonnet.log 2>&1 &
  wait
done

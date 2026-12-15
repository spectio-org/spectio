#!/usr/bin/env bash
# drive.sh <instance>...: for each instance, one batch of 3 trials with the skill, then one without (runs/<i>-sk, <i>-no),
# one batch at a time (at most 3 student containers). Before each batch: budget.py status; at 89 % of the 5-hour window or
# 90 % of the week no new batch starts. Results go to runs/b-results.log.
SD=$(cd "$(dirname "$0")/.." && pwd); R=$SD/runs; K=$SD/checks; B=/Users/tweber/Gits/workspaces/spectio-workspace/spectio/tools/autopilot
for I in "$@"; do for ARM in ${ARMS:-sk no}; do
  bash $SD/sandbox/net.sh up | tail -1   # idempotent; another session's `down` may have run between two of my batches
  U=$(python3 -c "import json;u=json.load(open('$B/../../.autopilot/usage.json'));print(u['five_hour']['used_percentage'],u['seven_day']['used_percentage'])" 2>/dev/null || echo "")
  [ -z "$U" ] && U="0 $(python3 $B/budget.py status | sed -n 's/.*window \([0-9]*\)%.*/\1/p')"   # file being rewritten: the week only, from budget.py; 5 h unknown (0)
  read -r H5 D7 <<< "$U"; echo "$(date +%H:%M) budget before $I-$ARM: 5h $H5 %, week $D7 % ($(python3 $B/budget.py status))" >> $R/b-results.log
  if [ "${H5%.*}" -ge 89 ] || [ "${D7%.*}" -ge 90 ]; then echo "BUDGET STOP before $I-$ARM" >> $R/b-results.log; exit 3; fi
  [ -d $R/$I-$ARM/iters ] || bash $SD/wave2b/init.sh $I $ARM > /dev/null
  case $I in l4*) C=$R/chk-$I.sh;; *) C=$R/chk-$I/checks.sh;; esac
  echo "$(date +%H:%M) $(bash $K/batch.sh $R/$I-$ARM $C $I 3 2>&1 | tail -1)" >> $R/b-results.log
done; done
echo "$(date +%H:%M) DONE $*" >> $R/b-results.log

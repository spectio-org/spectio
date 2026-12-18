#!/usr/bin/env bash
# One distill batch in the box: trial -k K on one run, wait, then the lot's check on every trial and stats.
# usage: [DISTILL=<distill.py>] batch.sh <run-dir> <check-script> <instance> [k=3]. Assumes student-net is up (shared; never brought down here).
set -uo pipefail
SD=$(cd "$(dirname "$0")/.." && pwd); D=${DISTILL:-$SD/upstream/skills/skill-distill/scripts/distill.py}   # DISTILL=checks/distill_noskill.py: the no-skill arm
RUN=$1 CHK=$2 INST=$3 K=${4:-3}
docker network inspect student-net >/dev/null 2>&1 || { echo "student-net is down"; exit 2; }
python3 $D trial -k $K $RUN >/dev/null || exit 2
IT=$(ls -d $RUN/iters/* | sort | tail -1)
python3 $D wait --timeout 1500 $RUN >/dev/null 2>&1
for t in $IT/t*; do mkdir -p $t/evidence
  WORKSPACE=$t/workspace OUT=$t/evidence CHECKS_DIR=$SD/checks INSTANCE=$INST bash $CHK > $t/evidence/checks.log 2>&1; done
tmux kill-session -t distill-$(basename $RUN) 2>/dev/null
python3 $SD/checks/stats.py $RUN $(basename $IT) | tail -1

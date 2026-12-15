#!/usr/bin/env bash
# init-l3.sh <run name> <instance l3a|l3b> <base_ref> <skill dir>: a distill run for lot 3 in the box (adapter claude-box, spectio-student-py)
R=$(cd "$(dirname "$0")" && pwd); D=$R/../upstream/skills/skill-distill/scripts/distill.py
N=$1; I=$2; REF=$3; S=$4; REFWS=${5:-}
python3 $D init $R/$N --prompt $R/../checks/lot-$I-prompt.md --student claude-box:zai-org/GLM-5.3 --base $R/base-$I@$REF \
  --name server-api-slice --timeout-min 25 --student-args "--bare --max-budget-usd 20" \
  --env ANTHROPIC_SMALL_FAST_MODEL=zai-org/GLM-5.3 --env STUDENT_IMAGE=spectio-student-py:2.1.346 \
  ${REFWS:+--reference-workspace $REFWS} | tail -1
bash $R/mkchecks.sh $I $REF $R/$N/checks.sh
rm -rf $R/$N/skill; cp -R $S $R/$N/skill

#!/usr/bin/env bash
# init-l4.sh <run name> <instance l4a|l4b> <base_ref> <pipeline> <pin> <skill dir>: a distill run for lot 4 in the box (spectio-student, no network needed)
R=$(cd "$(dirname "$0")" && pwd); K=$R/../checks; D=$R/../upstream/skills/skill-distill/scripts/distill.py
N=$1; I=$2; REF=$3; PIPE=$4; PIN=$5; S=$6
python3 $D init $R/$N --prompt $K/lot-$I-prompt.md --student claude-box:zai-org/GLM-5.3 --base $R/base-$I@$REF \
  --name corpus-compat-row --timeout-min 15 --student-args "--bare --max-budget-usd 20" \
  --env ANTHROPIC_SMALL_FAST_MODEL=zai-org/GLM-5.3 --env STUDENT_IMAGE=spectio-student:2.1.346 \
  --setup "mkdir -p .fixture && cp $K/l4-fixtures/round7-runs.json .fixture/runs.json && printf '\n.fixture/\n' >> .git/info/exclude" | tail -1
sed -e "s#\${CHECKS_DIR}#$K#g" -e "s#\${PIPELINE}#$PIPE#g" -e "s#\${PIN}#$PIN#g" -e "s#\${BASE_REF}#$REF#g" $K/l4_checks.sh > $R/$N/checks.sh
rm -rf $R/$N/skill; cp -R $S $R/$N/skill

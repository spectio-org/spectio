#!/usr/bin/env bash
# Frozen overfitting test: init one distill run per instance and arm. usage: f_init.sh <lot tr|rr> <instance> <sk|ns> [run-id for tr]
# sk = with the skill (.skill/ in the workspace); ns = no skill (run with checks/distill_noskill.py: no .skill/, no pointer).
set -euo pipefail
SD=$(cd "$(dirname "$0")/.." && pwd); WT=$(cd "$SD/../.." && pwd); D=$SD/upstream/skills/skill-distill/scripts/distill.py
LOT=$1 I=$2 ARM=$3; R=$SD/runs/f-$LOT-$I-$ARM
if [ $LOT = tr ]; then NAME=run-triage; PROMPT=$SD/checks/lot-tr-prompt.md; BASE=empty; SETUP="bash $SD/checks/tr_setup.sh $4"; T=15
else NAME=review-record; PROMPT=$SD/checks/lot-rr-$I-prompt.md; BASE=$SD/runs/base-rr-$I; SETUP=""; T=20; fi
rm -rf "$R"
python3 $D init "$R" --prompt "$PROMPT" --student claude-box:zai-org/GLM-5.3 --student-args "--bare --max-budget-usd 20" \
  --env ANTHROPIC_SMALL_FAST_MODEL=zai-org/GLM-5.3 --base "$BASE" ${SETUP:+--setup "$SETUP"} --name $NAME --timeout-min $T >/dev/null
if [ $ARM = sk ]; then cp "$WT/.claude/skills/$NAME/SKILL.md" "$R/skill/SKILL.md"; else echo "No skill for this task." > "$R/skill/SKILL.md"; fi
echo "$R"

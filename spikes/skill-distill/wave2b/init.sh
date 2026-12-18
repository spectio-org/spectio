#!/usr/bin/env bash
# init.sh <instance> <sk|no>: a distill run for one frozen instance, in the box (adapter claude-box).
#   sk: the skill of the lot, as tested (skills/<name>: server-api-slice v8, corpus-compat-row v4, web-state-fix v4).
#   no: the same run, but skill/SKILL.md says only "No skill for this task." (name no-skill). distill.py `trial` always copies
#       skill/ to <workspace>/.skill/<name>/ and appends SKILL_POINTER to the prompt ("A skill for this task is at
#       `.skill/<name>/SKILL.md`... Read all of it"), so the without-skill student reads that one line first (one turn).
set -euo pipefail
SD=$(cd "$(dirname "$0")/.." && pwd); R=$SD/runs; K=$SD/checks; D=$SD/upstream/skills/skill-distill/scripts/distill.py
I=$1; ARM=$2; N=$I-$ARM; B=$(git -C $R/base-$I rev-parse --short HEAD)
case $I in
  l3*) SK=server-api-slice; IMG=spectio-student-py:2.1.346; T=25; SETUP="" ;;
  l4*) SK=corpus-compat-row; IMG=spectio-student:2.1.346; T=15
       SETUP="mkdir -p .fixture && cp $K/l4-fixtures/round7-runs.json .fixture/runs.json && printf '\n.fixture/\n' >> .git/info/exclude" ;;
  l2*) SK=web-state-fix; IMG=$(awk -F= '/^IMG=/{print $2}' $K/$I.env); T=25
       SETUP="ln -s /opt/web/node_modules web/node_modules && echo web/node_modules >> .git/info/exclude" ;;
esac
NAME=$SK; [ $ARM = no ] && NAME=no-skill
rm -rf $R/$N
python3 $D init $R/$N --prompt $K/lot-$I-prompt.md --student claude-box:zai-org/GLM-5.3 --base $R/base-$I@$B --name $NAME \
  --timeout-min $T --student-args "--bare --max-budget-usd 20" --env ANTHROPIC_SMALL_FAST_MODEL=zai-org/GLM-5.3 --env STUDENT_IMAGE=$IMG \
  ${SETUP:+--setup "$SETUP"} | tail -1
rm -rf $R/$N/skill; mkdir -p $R/$N/skill
if [ $ARM = sk ]; then cp -R $SD/skills/$SK/. $R/$N/skill/; else printf 'No skill for this task.\n' > $R/$N/skill/SKILL.md; fi

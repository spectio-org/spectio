#!/usr/bin/env bash
# ref-sonnet.sh <name> <base dir name> <base_ref> <prompt file> <checks script>
# A Sonnet reference for one instance: fresh clone of the start, the prompt as is, no skill. `claude --bare` cannot sign in
# without an API key, so its effects are set by hand: no settings (hooks), no skills or slash commands, no MCP, no CLAUDE.md, no memory.
# The workspace's own venv (uv sync, from the uv cache) puts pytest on PATH as in the box. Checks run afterwards on the host.
set -uo pipefail
R=$(cd "$(dirname "$0")" && pwd); N=$1; B=$2; REF=$3; P=$4; C=$5
O=$R/ref-$N-sonnet; rm -rf $O; mkdir -p $O/trace
git clone -q $R/$B $O/workspace && git -C $O/workspace checkout -q $REF
if [ -n "${FIXTURE:-}" ]; then mkdir -p $O/workspace/.fixture && cp "$FIXTURE" $O/workspace/.fixture/runs.json; printf '\n.fixture/\n' >> $O/workspace/.git/info/exclude; fi
if [ -f $O/workspace/uv.lock ]; then (cd $O/workspace && /opt/homebrew/bin/uv sync -q --all-packages --all-groups > $O/uv-sync.log 2>&1); fi
cd $O/workspace
# WEB=1 (lot 2): host node_modules for the session; the check runs in the box, so it gets the image's link afterwards.
if [ -n "${WEB:-}" ]; then (cd web && npm ci --prefer-offline --no-audit --no-fund --ignore-scripts > $O/npm-ci.log 2>&1); fi
start=$(date +%s)
env PATH="$O/workspace/.venv/bin:$PATH" CLAUDE_CODE_DISABLE_CLAUDE_MDS=1 CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 \
  claude -p "$(cat $P)" --model sonnet --setting-sources "" --disable-slash-commands --strict-mcp-config \
    --permission-mode bypassPermissions --output-format stream-json --verbose --max-budget-usd 5 > $O/trace/session.jsonl 2> $O/trace/stderr.txt
echo $? > $O/exit_code; echo $(( $(date +%s) - start )) > $O/secs
if [ -n "${WEB:-}" ]; then rm -rf web/node_modules && ln -s /opt/web/node_modules web/node_modules && echo web/node_modules >> .git/info/exclude; fi
mkdir -p $O/evidence; WORKSPACE=$O/workspace OUT=$O/evidence bash $C > $O/evidence/checks.log 2>&1; echo $? > $O/checks_rc
python3 - $O <<'PY'
import json,sys
o=None
for l in open(sys.argv[1]+"/trace/session.jsonl"):
    try:j=json.loads(l)
    except Exception: continue
    if j.get("type")=="result": o=j
u=(o or {}).get("usage",{}); tin=sum(u.get(k) or 0 for k in("input_tokens","cache_read_input_tokens","cache_creation_input_tokens"))
print("turns",(o or {}).get("num_turns"),"secs",open(sys.argv[1]+"/secs").read().strip(),"tin",tin,"tout",u.get("output_tokens"),"usd",(o or {}).get("total_cost_usd"))
PY

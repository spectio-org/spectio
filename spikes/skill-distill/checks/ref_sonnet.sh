#!/usr/bin/env bash
# Sonnet reference for one lot instance: fresh workspace, the students' prompt, headless, turn count from stream-json.
# usage: ref_sonnet.sh <out-dir> <prompt> <setup-cmd | clone:<base-repo>> <check-script> <instance>   (setup runs in an empty git workspace)
set -uo pipefail
O=$1 P=$(cd "$(dirname "$2")" && pwd)/$(basename "$2") SETUP=$3 CHK=$4 INST=$5
rm -rf "$O"; mkdir -p "$O/evidence"
if [[ $SETUP == clone:* ]]; then git clone -q "${SETUP#clone:}" "$O/ws" && cd "$O/ws" || exit 2   # a repository base
else mkdir -p "$O/ws"; cd "$O/ws" && git init -q && git -c user.name=r -c user.email=r@l commit -q --allow-empty -m start
  bash -c "$SETUP" || { echo "setup failed" > "$O/error"; exit 2; }; fi
claude -p --model sonnet --setting-sources project --strict-mcp-config --max-budget-usd 3 \
  --allowedTools "Bash Read Write Edit Glob Grep" --output-format stream-json --verbose "$(cat "$P")" < /dev/null > "$O/session.jsonl" 2> "$O/stderr.log"
WORKSPACE="$O/ws" OUT="$O/evidence" CHECKS_DIR="$(dirname "$CHK")" INSTANCE="$INST" bash "$CHK" > "$O/evidence/checks.log" 2>&1
python3 - "$O" <<'PY'
import json, sys; from pathlib import Path
o = Path(sys.argv[1]); r = {}
for l in (o / "session.jsonl").read_text().splitlines():
    try: j = json.loads(l)
    except Exception: continue
    if j.get("type") == "result": r = j
u = r.get("usage", {}); tin = sum(u.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"))
ck = (o / "evidence/checks.log").read_text()
print(f"{o.name}: turns {r.get('num_turns')} secs {round((r.get('duration_ms') or 0)/1000)} in {tin} out {u.get('output_tokens')} usd {r.get('total_cost_usd')} checks {'PASS' if 'FAIL' not in ck else 'FAIL: ' + '; '.join(l for l in ck.splitlines() if l.startswith('FAIL'))}")
PY

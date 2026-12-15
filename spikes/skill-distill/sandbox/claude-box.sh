#!/usr/bin/env bash
# skill-distill adapter: Claude Code inside the student sandbox (spikes/skill-distill/sandbox).
# Same contract as adapters/claude.sh: WORKSPACE, PROMPT_FILE, TRACE_DIR, MODEL, STUDENT_ARGS.
# The container sees only the workspace (rw) and the settings file (ro); its only route out is the egress proxy (Refract).
# The Refract key goes from the keychain to the container's environment by name, never on a command line or in a file.
set -uo pipefail
BOX=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
docker network inspect student-net >/dev/null 2>&1 || { echo "student-net is down: run $BOX/net.sh up" >&2; exit 2; }
REFRACT_KEY=$(security find-generic-password -a "$USER" -s refract-embl -w) || exit 2
export REFRACT_KEY
docker run --rm -i --network student-net --read-only --tmpfs /home/student:uid=1000,gid=1000 --tmpfs /tmp:exec \
  --cap-drop ALL --security-opt no-new-privileges --pids-limit 512 --memory 4g --cpus 4 \
  -e REFRACT_KEY -e HTTPS_PROXY=http://egress:3128 -e NO_PROXY= \
  ${ANTHROPIC_SMALL_FAST_MODEL:+-e ANTHROPIC_SMALL_FAST_MODEL="$ANTHROPIC_SMALL_FAST_MODEL"} \
  -v "$WORKSPACE:/work" -v "$BOX/student-settings.json:/etc/student-settings.json:ro" -w /work \
  "${STUDENT_IMAGE:-spectio-student:2.1.346}" \
  claude -p --dangerously-skip-permissions --output-format stream-json --verbose ${MODEL:+--model "$MODEL"} \
    ${STUDENT_ARGS:-} --settings /etc/student-settings.json "$(cat "$PROMPT_FILE")" \
  | tee "$TRACE_DIR/session.jsonl" \
  | python3 -c 'import sys,json
for l in sys.stdin:
    try: o=json.loads(l)
    except Exception: continue
    for b in (o.get("message") or {}).get("content") or []:
        if isinstance(b,dict) and b.get("type")=="text": print("agent:",b["text"][:400],flush=True)
        elif isinstance(b,dict) and b.get("type")=="tool_use": print("tool:",b.get("name"),json.dumps(b.get("input"))[:200],flush=True)'
exit ${PIPESTATUS[0]}

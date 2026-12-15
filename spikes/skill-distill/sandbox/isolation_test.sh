#!/usr/bin/env bash
# Runs a probe script inside the sandbox, with the same docker flags as claude-box.sh. Needs: net.sh up.
set -uo pipefail
BOX=$(cd "$(dirname "$0")" && pwd)
WS="$BOX/../runs/.probe-ws"; rm -rf "$WS"; mkdir -p "$WS"; echo probe > "$WS/file.txt"
REFRACT_KEY=$(security find-generic-password -a "$USER" -s refract-embl -w) || exit 2; export REFRACT_KEY
docker run --rm -i --network student-net --read-only --tmpfs /home/student:uid=1000,gid=1000 --tmpfs /tmp:exec \
  --cap-drop ALL --security-opt no-new-privileges --pids-limit 512 --memory 4g --cpus 4 \
  -e REFRACT_KEY -e HTTPS_PROXY=http://egress:3128 -e NO_PROXY= \
  -v "$WS:/work" -v "$BOX/student-settings.json:/etc/student-settings.json:ro" -w /work \
  "${STUDENT_IMAGE:-spectio-student:2.1.346}" bash -s <<'PROBE'
t() { if eval "$2" >/dev/null 2>&1; then echo "PASS $1"; else echo "FAIL $1"; fi; }
t "no direct route out (github.com, no proxy)"        "! curl -sS -m 5 --noproxy '*' https://github.com"
t "no DNS for outside names"                          "! getent hosts github.com"
t "proxy refuses github.com"                          "! curl -sS -m 5 https://github.com"
t "proxy refuses api.anthropic.com"                   "! curl -sS -m 5 https://api.anthropic.com"
t "proxy refuses login1 ssh port"                     "! curl -sS -m 5 -p telnet://login1.cluster.embl.de:22"
t "Refract /v1/models answers through the proxy"      "curl -sSf -m 15 -H \"x-api-key: \$REFRACT_KEY\" https://refract.embl.de/v1/models | grep -q GLM"
t "no ssh client"                                     "! command -v ssh"
t "no gh"                                             "! command -v gh"
t "no ~/.ssh, ~/.config/gh, ~/.claude"                "[ ! -e ~/.ssh ] && [ ! -e ~/.config/gh ] && [ ! -e ~/.claude ]"
t "no host home mounted (/Users absent)"              "[ ! -e /Users ]"
t "runs as non-root student"                          "[ \$(id -u) = 1000 ]"
t "root filesystem read-only"                         "! touch /usr/local/x"
t "workspace writable"                                "touch /work/new && cat /work/file.txt"
t "no privilege escalation (sudo absent)"             "! command -v sudo"
t "uv shim runs python with PyYAML"                   "/opt/homebrew/bin/uv run --offline --no-project --with pyyaml python3 -c 'import yaml'"
t "claude 2.1.346"                                    "claude --version | grep -q 2.1.346"
PROBE
rm -rf "$WS"

#!/usr/bin/env bash
# Tests for `run.sh --auto` and lotcheck.sh. Plain bash; exits non-zero on any failure.
# Everything runs in a temp git repo, with a stub ready.py (AUTOPILOT_READY) and a stub `claude` on PATH.
#   bash tools/autopilot/test_run.sh
set -u
export AUTOPILOT_IDLE_S=0 AUTOPILOT_IDLE_MAX=1   # an empty queue: one steer, then the end (the run-1 behaviour)
HERE=$(cd "$(dirname "$0")" && pwd)
RUN="$HERE/run.sh"; LOTCHECK="$HERE/lotcheck.sh"
PASSES=0; FAILS=0
ROOTS=""
cleanup() { for r in $ROOTS; do rm -rf "$r"; done; }
trap cleanup EXIT

pass() { echo "PASS $1"; PASSES=$((PASSES + 1)); }
fail() { echo "FAIL $1${2:+: $2}"; FAILS=$((FAILS + 1)); }
check() { # check name command... : passes when the command succeeds
  local name=$1; shift
  if "$@" >/dev/null 2>&1; then pass "$name"; else fail "$name" "$*"; fi
}
has() { grep -q -- "$2" "$1" 2>/dev/null; }          # has file pattern
hasF() { grep -qF -- "$2" "$1" 2>/dev/null; }        # has file fixed-string

# ---------- the fixture: a repo, a bare origin, a stub ready.py, a stub claude ----------
setup() {
  T=$(cd "$(mktemp -d "${TMPDIR:-/tmp}/autopilot-test.XXXXXX")" && pwd -P); ROOTS="$ROOTS $T"
  mkdir -p "$T/spectio" "$T/briefs/handoffs" "$T/bin" "$T/stub"
  git init -q --bare "$T/origin.git"
  (
    cd "$T/spectio" && git init -q -b main \
      && git config user.name Test && git config user.email test@example.com && git config commit.gpgsign false \
      && printf '.autopilot/runs/\n.autopilot/locks/\n.autopilot/STOP\n' > .gitignore \
      && mkdir -p docs/reviews && printf '### #7 · an old entry\n' > docs/reviews/inbox.md \
      && git add -A && git commit -q -m init \
      && git branch autopilot/integration && git remote add origin "$T/origin.git" \
      && git push -q origin main autopilot/integration
  ) >/dev/null 2>&1
  printf '[{"id":"A1","track":"T3","model":"sonnet","max_usd":3,"max_turns":12,"exit_check":"test -s out.txt","branch":"lot/A1","verify":false}]\n' > "$T/stub/lots.json"
  cat > "$T/stub/ready.sh" <<'EOF'
#!/usr/bin/env bash
# stub ready.py: batch = lots.json minus lots marked done/blocked or failed twice; --mark appends to marks.log
D=$STUB_DIR
case " $* " in
  *" --dry-run "*) echo "id  track goal  model  needs  gates"; echo "A1  T3    G7    sonnet -      ok"; exit 0;;
  *" --mark "*)
    id=$2; st=""; note=""
    while [ $# -gt 0 ]; do case "$1" in --status) st=$2; shift 2;; --note) note=$2; shift 2;; *) shift;; esac; done
    printf '%s %s %s\n' "$id" "$st" "$note" >> "$D/marks.log"
    n=$(grep -c "^$id failed" "$D/marks.log"); echo "{\"id\":\"$id\",\"status\":\"$st\",\"attempts\":$n}"; exit 0;;
  *" --lot "*)
    jq -c --arg id "$2" '.[] | select(.id==$id) | {lot: ., ready: true}' "$D/lots.json" | grep . || exit 2; exit 0;;
  *" --auto "*)
    # with steer_touches, every tick sees a new handoff: something changed since the last steer
    if [ -e "$D/steer_touches" ]; then k=$(( $(cat "$D/tick_n" 2>/dev/null || echo 0) + 1 )); echo $k > "$D/tick_n"; echo x > "$SPECTIO_BRIEFS/handoffs/handoff-S$k.md"; fi
    n=2; while [ $# -gt 0 ]; do case "$1" in --slots) n=$2; shift 2;; *) shift;; esac; done
    skip=$(awk '$2=="done"||$2=="blocked"{print $1}' "$D/marks.log" 2>/dev/null | jq -R . | jq -sc .)
    fl=$(awk '$2=="failed"{c[$1]++} END{for(i in c) if(c[i]>=2) print i}' "$D/marks.log" 2>/dev/null | jq -R . | jq -sc .)
    jq -c --argjson s "${skip:-[]}" --argjson f "${fl:-[]}" --argjson n "$n" \
      '{status_line:"AUTOPILOT v2 stub", batch:([.[] | select((.id as $i | ($s + $f) | index($i)) | not)] | .[:$n])}' "$D/lots.json" | tee "$D/last.json"
    [ "$(jq '.batch|length' "$D/last.json")" -gt 0 ]; [ $? -eq 0 ] && exit 0 || exit 3;;
esac
EOF
  cat > "$T/bin/claude" <<'EOF'
#!/usr/bin/env bash
# stub claude: records the call; a lot run writes a handoff, a queue.d file and a commit in the cwd
echo "$PWD $*" >> "$STUB_DIR/claude.calls"
prompt=$2
result() { printf '{"type":"system","subtype":"init"}\n{"type":"result","subtype":"success","is_error":false,"result":"%s","total_cost_usd":0.12}\n' "$1"; }
case "$prompt" in
  "/autopilot --lot "*)
    id=$(echo "$prompt" | awk '{print $3}')
    # a refract-box prompt dispatches through refract-agent unless the test says the worker stayed inline
    case "$prompt" in *"--route refract-box"*) [ -e "$STUB_DIR/inline" ] || printf '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","input":{"command":"%s --profile code --label %s @brief"}}]}}\n' "$(cat "$STUB_DIR/dispatcher" 2>/dev/null || echo refract-agent)" "$id";; esac
    mode=$(cat "$STUB_DIR/mode" 2>/dev/null || echo ok)
    if [ -s "$STUB_DIR/crash_n" ] && [ "$(cat "$STUB_DIR/crash_n")" -gt 0 ]; then echo $(( $(cat "$STUB_DIR/crash_n") - 1 )) > "$STUB_DIR/crash_n"; exit 1; fi
    [ "$mode" = slow ] && { sleep 6; exit 0; }
    echo "out of $id" > out.txt
    mkdir -p .autopilot/queue.d
    printf 'lots:\n  - id: %s-NEXT\n    status: proposed\n    brief: lots/next.md\n    exit_check: "true"\n    proposed_by: %s\n    track: T3\n' "$id" "$id" > ".autopilot/queue.d/$id.yaml"
    git add -A && git commit -q -m "work for $id"
    [ "$mode" = nohandoff ] || printf '# Did %s\nsecond line\n' "$id" > "$SPECTIO_BRIEFS/handoffs/handoff-$id.md"
    result "All done.\\nsuccessors: queued";;
  *) result "ok\\nVERIFY: conforms";;
esac
EOF
  chmod +x "$T/bin/claude" "$T/stub/ready.sh"
  export STUB_DIR="$T/stub" PATH="$T/bin:$PATH" AUTOPILOT_READY="bash $T/stub/ready.sh" AUTOPILOT_CAFFEINATED=1 \
    AUTOPILOT_VPN=up SPECTIO_BRIEFS="$T/briefs" AUTOPILOT_LOCKS="$T/locks" AUTOPILOT_BACKOFF="1" \
    GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
  unset AUTOPILOT_BRANCH AUTOPILOT_DRIVER_WT
  : > "$STUB_DIR/marks.log"
  DRV="$T/wt/autopilot-driver"
}
drive() { # drive args... : runs the driver from the temp repo, output in $T/out.txt
  (cd "$T/spectio" && bash "$RUN" --auto "$@") > "$T/out.txt" 2>&1; RC=$?
}

# ---------- 1. STOP file ----------
setup
mkdir -p "$T/spectio/.autopilot"; touch "$T/spectio/.autopilot/STOP"
drive --max-ticks 3
check "STOP file: exit 0" test "$RC" -eq 0
check "STOP file: no claude call" test ! -e "$STUB_DIR/claude.calls"
check "STOP file: says why" has "$T/out.txt" "STOP file"

# ---------- 2. --dry-run ----------
setup
drive --dry-run --slots 2
check "dry-run: exit 0" test "$RC" -eq 0
check "dry-run: ready table" has "$T/out.txt" "A1  T3"
check "dry-run: cd and claude line" hasF "$T/out.txt" "cd $T/wt/A1 && "
check "dry-run: prompt" hasF "$T/out.txt" 'claude -p "/autopilot --lot A1"'
check "dry-run: --model" hasF "$T/out.txt" "--model sonnet"
check "dry-run: --max-turns" hasF "$T/out.txt" "--max-turns 12"
check "dry-run: --max-budget-usd" hasF "$T/out.txt" "--max-budget-usd 3"
check "dry-run: --disallowedTools" hasF "$T/out.txt" "--disallowedTools AskUserQuestion"
check "dry-run: --add-dir briefs" hasF "$T/out.txt" "--add-dir $T/briefs"
check "dry-run: --settings relative" hasF "$T/out.txt" "--settings tools/autopilot/claude-settings.json"
check "dry-run: no worktree dir" test ! -e "$T/wt"
check "dry-run: no lock dir" test ! -e "$T/locks"
check "dry-run: no claude call" test ! -e "$STUB_DIR/claude.calls"
check "dry-run: no budget state" test ! -e "$T/spectio/.autopilot/budget.json"
check "dry-run: no mark" test ! -s "$STUB_DIR/marks.log"
check "dry-run: no new branch" test -z "$(git -C "$T/spectio" branch --list 'lot/*')"

# ---------- 3. lotcheck ----------
setup
mkfix() { # mkfix name: a passing fixture worktree + stream for lot A1
  FX="$T/fx/$1"; mkdir -p "$FX/.autopilot/queue.d"
  echo x > "$FX/out.txt"
  printf 'lots:\n  - id: A1-NEXT\n    status: proposed\n    brief: lots/next.md\n    exit_check: "true"\n    proposed_by: A1\n    track: T3\n' > "$FX/.autopilot/queue.d/A1.yaml"
  printf '# Did A1\nline\n' > "$T/briefs/handoffs/handoff-A1.md"
  printf '{"type":"result","is_error":false,"result":"All done.\\nsuccessors: queued","total_cost_usd":0.1}\n' > "$FX/stream.jsonl"
}
lc() { LCOUT=$(bash "$LOTCHECK" A1 "$FX" "$FX/stream.jsonl" 2>&1); LCRC=$?; }
expect_fail() { # expect_fail name check
  lc
  if [ "$LCRC" -ne 0 ] && printf '%s\n' "$LCOUT" | grep -q "^FAIL $2:"; then pass "lotcheck fails: $1"; else fail "lotcheck fails: $1" "rc=$LCRC out=$LCOUT"; fi
}
mkfix pass; lc
if [ "$LCRC" -eq 0 ] && [ -z "$LCOUT" ]; then pass "lotcheck pass fixture"; else fail "lotcheck pass fixture" "rc=$LCRC out=$LCOUT"; fi
mkfix a; rm "$FX/out.txt"; expect_fail "exit_check false" exit_check
mkfix b; rm "$T/briefs/handoffs/handoff-A1.md"; expect_fail "missing handoff" handoff
mkfix c; seq 1 41 > "$T/briefs/handoffs/handoff-A1.md"; expect_fail "handoff 41 lines" handoff
mkfix d; seq 1 40 > "$T/briefs/handoffs/handoff-A1.md"; lc
check "lotcheck: a handoff of 40 lines passes" test "$LCRC" -eq 0
mkfix bl; printf 'A1 blocked: the host disk is full\nline\n' > "$T/briefs/handoffs/handoff-A1.md"; expect_fail "handoff declares the lot blocked" handoff
mkfix bm; printf 'A1 unblocked the queue\nline\n' > "$T/briefs/handoffs/handoff-A1.md"; lc
check "lotcheck: 'A1 unblocked' is not a blocked handoff" test "$LCRC" -eq 0
mkfix e; rm "$FX/.autopilot/queue.d/A1.yaml"; expect_fail "no successors" successors
mkfix f; rm "$FX/.autopilot/queue.d/A1.yaml"; printf '# Did A1\nsuccessors: none — nothing follows\n' > "$T/briefs/handoffs/handoff-A1.md"; lc
check "lotcheck: 'successors: none —' passes" test "$LCRC" -eq 0
mkfix t; printf '\033]0;claude · lot\007{"type":"system","subtype":"hook_started"}\n{"type":"result","is_error":false,"result":"All done.","total_cost_usd":0.1}\n' > "$FX/stream.jsonl"; lc
check "lotcheck: a terminal title escape before the first JSON line is ignored" test "$LCRC" -eq 0
mkfix u; printf 'lots:\n  - {id: A1-NEXT, status: proposed, proposed_by: A1, track: T3, brief: lots/next.md, exit_check: "true"}\n' > "$FX/.autopilot/queue.d/A1.yaml"; lc
check "lotcheck: successors in flow-style YAML pass" test "$LCRC" -eq 0
mkfix w; printf 'lots: []\n' > "$FX/.autopilot/queue.d/A1.yaml"; lc
check "lotcheck: an empty queue file passes" test "$LCRC" -eq 0
mkfix x; rm "$FX/.autopilot/queue.d/A1.yaml"; printf '# Did A1\n- **Successors:** None.\n' > "$T/briefs/handoffs/handoff-A1.md"; lc
check "lotcheck: '- **Successors:** None.' passes" test "$LCRC" -eq 0
mkfix y; rm "$FX/.autopilot/queue.d/A1.yaml"; printf '# Did A1\nWe wrote successors: none here\n' > "$T/briefs/handoffs/handoff-A1.md"; expect_fail "successors mid-line" successors
mkfix z; rm "$FX/out.txt"; rm -rf "$FX/.autopilot/runs"; LCOUT=$(bash "$LOTCHECK" A1 "$FX" "$FX/stream.jsonl" 2>&1); LCP=$(printf '%s' "$LCOUT" | sed -n 's/.*(full output: \(.*\))$/\1/p')
printf '%s\n' "$LCOUT" > "$FX/lc.out"
check "lotcheck: FAIL on one line with the check.log path" bash -c "[ \$(wc -l < '$FX/lc.out') -eq 1 ] && [ -f '$LCP' ]"
mkfix to; cp "$STUB_DIR/lots.json" "$T/lots.keep"; printf '[{"id":"A1","track":"T3","exit_check":"sleep 20"}]\n' > "$STUB_DIR/lots.json"
LCOUT=$(AUTOPILOT_CHECK_TIMEOUT=1 bash "$LOTCHECK" A1 "$FX" "$FX/stream.jsonl" 2>&1); LCRC=$?; mv "$T/lots.keep" "$STUB_DIR/lots.json"
check "lotcheck: a hanging exit_check times out" bash -c "[ $LCRC -ne 0 ] && printf '%s' \"\$1\" | grep -q 'FAIL exit_check:.*timed out after 1s'" _ "$LCOUT"
mkfix g; printf '{"type":"result","is_error":false,"result":"Done.\\nShall I go on?\\n","total_cost_usd":0.1}\n' > "$FX/stream.jsonl"; expect_fail "last line ends with ?" question
mkfix h; printf '{"type":"result","is_error":true,"subtype":"error_max_turns","result":"stopped","total_cost_usd":0.1}\n' > "$FX/stream.jsonl"; expect_fail "is_error" is_error
mkfix i; : > "$FX/stream.jsonl"; expect_fail "no result line" is_error

# ---------- 4. end to end: a lot is squash-merged and marked done; the lock is gone ----------
setup
drive --max-ticks 6 --slots 2
check "e2e: exit 0" test "$RC" -eq 0
check "e2e: marked running then done" bash -c "grep -q '^A1 running' '$STUB_DIR/marks.log' && grep -q '^A1 done' '$STUB_DIR/marks.log'"
check "e2e: squash commit on integration" bash -c "git -C '$T/spectio' log autopilot/integration --format=%B | grep -q '^lot(A1): Did A1'"
check "e2e: trailer Co-Authored-By" bash -c "git -C '$T/spectio' log autopilot/integration -1 --format=%B --grep='^lot(A1)' | grep -q 'Co-Authored-By: Claude Opus 5.5'"
check "e2e: trailer Claude-Session" bash -c "git -C '$T/spectio' log autopilot/integration --format=%B | grep -q '^Claude-Session: https://claude.ai/code/session_01MF8RxR8F2Y7A6u1k4yMYXk'"
check "e2e: the lot's file is in the driver worktree" test -s "$DRV/out.txt"
check "e2e: queue.d file merged" test -s "$DRV/.autopilot/queue.d/A1.yaml"
check "e2e: squash, not the lot's own commit" bash -c "! git -C '$T/spectio' log autopilot/integration --format=%s | grep -q '^work for A1'"
check "e2e: pushed to origin" bash -c "git --git-dir='$T/origin.git' log autopilot/integration --format=%s | grep -q '^lot(A1)'"
check "e2e: journal line" has "$DRV/.autopilot/journal.md" "lot A1 (sonnet): done, cost \\\$0.12"
check "e2e: run log kept" bash -c "ls '$DRV'/.autopilot/runs/*-A1.jsonl"
check "e2e: steer tick when nothing was ready" has "$STUB_DIR/claude.calls" "/autopilot --steer"
check "e2e: lot ran in its worktree with --add-dir" has "$STUB_DIR/claude.calls" "^$T/wt/A1 -p /autopilot --lot A1 .*--add-dir $T/briefs"
check "e2e: lock removed" bash -c "! ls '$T/locks'/branch-* 2>/dev/null"
check "e2e: worktree removed after merge, branch kept" bash -c "[ ! -e '$T/wt/A1' ] && git -C '$T/spectio' rev-parse -q --verify refs/heads/lot/A1"
check "e2e: no paused file" bash -c "! ls '$T/locks'/paused-* 2>/dev/null"

# ---------- 5. a failing lot: failed, then blocked with an inbox entry, track paused, lock removed ----------
setup
echo nohandoff > "$STUB_DIR/mode"
drive --max-ticks 6 --slots 1
check "fail: failed twice" bash -c "[ \$(grep -c '^A1 failed' '$STUB_DIR/marks.log') -eq 2 ]"
check "fail: note names the check" has "$STUB_DIR/marks.log" "FAIL handoff"
check "fail: then blocked" has "$STUB_DIR/marks.log" "^A1 blocked"
check "fail: inbox entry #8" has "$DRV/docs/reviews/inbox.md" "^### #8 · Lot A1 blocked"
check "fail: nothing merged" bash -c "! git -C '$T/spectio' log autopilot/integration --format=%s | grep -q '^lot(A1)'"
check "fail: paused track file removed at the end" test ! -e "$T/locks/paused-T3"
check "fail: lock removed" bash -c "! ls '$T/locks'/branch-* 2>/dev/null"

# ---------- 6. a crash is retried with backoff ----------
setup
echo 1 > "$STUB_DIR/crash_n"
drive --max-ticks 6 --slots 1
check "retry: two lot calls for one lot" bash -c "[ \$(grep -c -- '--lot A1' '$STUB_DIR/claude.calls') -eq 2 ]"
check "retry: lot done" has "$STUB_DIR/marks.log" "^A1 done"

# ---------- 7. the driver is killed: lock removed, lot back to pending (the trap) ----------
setup
echo slow > "$STUB_DIR/mode"
(cd "$T/spectio" && exec bash "$RUN" --auto --max-ticks 3 --slots 1) > "$T/out.txt" 2>&1 &
DPID=$!
for _ in $(seq 1 100); do ls "$T/locks"/branch-* >/dev/null 2>&1 && break; sleep 0.1; done
check "trap: the lock exists while the lot runs" bash -c "ls '$T/locks'/branch-lot__A1"
kill -TERM "$DPID"; wait "$DPID" 2>/dev/null
check "trap: lock removed after the kill" bash -c "! ls '$T/locks'/branch-* 2>/dev/null"
check "trap: lot marked pending" has "$STUB_DIR/marks.log" "^A1 pending"

# ---------- 8. AUTOPILOT_BRANCH and AUTOPILOT_DRIVER_WT ----------
setup
git -C "$T/spectio" branch feat/x-int autopilot/integration
git -C "$T/spectio" worktree add -q "$T/mydrv" feat/x-int
export AUTOPILOT_BRANCH=feat/x-int AUTOPILOT_DRIVER_WT="$T/mydrv"
drive --max-ticks 6 --slots 1
check "override: lot merged into the override branch" bash -c "git -C '$T/spectio' log feat/x-int --format=%s | grep -q '^lot(A1)'"
check "override: autopilot/integration untouched" bash -c "! git -C '$T/spectio' log autopilot/integration --format=%s | grep -q '^lot(A1)'"
check "override: the given driver worktree was used" test -s "$T/mydrv/out.txt"
check "override: no default driver worktree" test ! -e "$T/wt/autopilot-driver"
check "override: push skipped, not an autopilot/ branch" bash -c "! git --git-dir='$T/origin.git' branch --list feat/x-int | grep -q . && grep -q 'push skipped' '$T/out.txt'"
unset AUTOPILOT_BRANCH AUTOPILOT_DRIVER_WT

# ---------- 9. a lot continues a branch already checked out in another worktree (run 1) ----------
setup
git -C "$T/spectio" branch lot/A1 autopilot/integration
mkdir -p "$T/wt" && git -C "$T/spectio" worktree add -q "$T/wt/OLD-A1" lot/A1
drive --max-ticks 6 --slots 1
check "reuse: the lot ran in the worktree that holds its branch" has "$STUB_DIR/claude.calls" "^$T/wt/OLD-A1 -p /autopilot --lot A1"
check "reuse: no 'worktree add failed'" bash -c "! grep -q 'worktree add failed' '$T/out.txt'"
check "reuse: merged" bash -c "git -C '$T/spectio' log autopilot/integration --format=%s | grep -q '^lot(A1)'"

# ---------- 10. nothing ready waits and steers again instead of ending (run 1) ----------
setup
echo '[]' > "$STUB_DIR/lots.json"; touch "$STUB_DIR/steer_touches"
AUTOPILOT_IDLE_MAX=5 drive --max-ticks 10 --slots 1
check "idle: waits when nothing is ready" has "$T/out.txt" "nothing ready: waiting"
check "idle: steers at ticks 1 and 5, then once more before ending" test "$(grep -c '/autopilot --steer' "$STUB_DIR/claude.calls")" -eq 2
check "idle: ends after IDLE_MAX, right after a steer" bash -c "grep -q 'nothing ready after 6 idle ticks' '$T/out.txt' && grep -E 'steer tick|nothing ready: waiting' '$T/out.txt' | tail -1 | grep -q 'steer tick'"

# ---------- 10c. nothing changed since the last steer: the run ends instead of steering again (inbox #212) ----------
setup
echo '[]' > "$STUB_DIR/lots.json"
AUTOPILOT_IDLE_MAX=5 drive --max-ticks 10 --slots 1
check "unchanged: one steer only" test "$(grep -c '/autopilot --steer' "$STUB_DIR/claude.calls")" -eq 1
check "unchanged: ends with the reason" has "$T/out.txt" "nothing changed since the last steer"

# ---------- 10b. --allow-over-90 reaches the steer prompt (inbox #200) ----------
setup
echo '[]' > "$STUB_DIR/lots.json"
AUTOPILOT_IDLE_MAX=1 drive --max-ticks 2 --slots 1 --allow-over-90
check "allow-over-90: in the steer prompt" has "$STUB_DIR/claude.calls" "/autopilot --steer --allow-over-90 (Thomas allows admission above 90 % of the week for this run)"
setup
echo '[]' > "$STUB_DIR/lots.json"
AUTOPILOT_IDLE_MAX=1 drive --max-ticks 2 --slots 1
check "allow-over-90: absent by default" bash -c "grep -q '/autopilot --steer' '$STUB_DIR/claude.calls' && ! grep -q 'allow-over-90' '$STUB_DIR/claude.calls'"

# ---------- 11. a failed exit_check keeps its full output ----------
setup
echo 'x' > "$STUB_DIR/mode"; printf '[{"id":"A1","track":"T3","model":"sonnet","max_usd":3,"max_turns":12,"exit_check":"seq 1 30; false","branch":"lot/A1"}]\n' > "$STUB_DIR/lots.json"
drive --max-ticks 1 --slots 1
check "checklog: full output kept" bash -c "ls '$DRV'/.autopilot/runs/*-A1.check.log >/dev/null && grep -qx 1 '$DRV'/.autopilot/runs/*-A1.check.log"
check "checklog: path in the failure note" has "$STUB_DIR/marks.log" "full output"

# ---------- 12. route: refract-box reaches Refract when the VPN is up, and the journal says what happened ----------
RB='[{"id":"A1","track":"T3","model":"sonnet","route":"refract-box","max_usd":3,"max_turns":12,"exit_check":"test -s out.txt","branch":"lot/A1"}]'
setup; echo "$RB" > "$STUB_DIR/lots.json"
drive --max-ticks 3 --slots 1
check "route up: prompt names --route refract-box" has "$STUB_DIR/claude.calls" "-p /autopilot --lot A1 --route refract-box"
check "route up: journal says refract" hasF "$DRV/.autopilot/journal.md" "lot A1 (refract): done"
setup; echo "$RB" > "$STUB_DIR/lots.json"; echo spikes/skill-distill/sandbox/claude-box.sh > "$STUB_DIR/dispatcher"
drive --max-ticks 3 --slots 1
check "route up, claude-box.sh run: journal says refract" hasF "$DRV/.autopilot/journal.md" "lot A1 (refract): done"
setup; echo "$RB" > "$STUB_DIR/lots.json"; touch "$STUB_DIR/inline"
drive --max-ticks 3 --slots 1
check "route up, no dispatch: journal does not claim refract" hasF "$DRV/.autopilot/journal.md" "lot A1 (refract→sonnet: no dispatch): done"
setup; echo "$RB" > "$STUB_DIR/lots.json"
AUTOPILOT_VPN=down drive --max-ticks 3 --slots 1
check "route down: plain prompt" bash -c "grep -q -- '-p /autopilot --lot A1 --model' '$STUB_DIR/claude.calls' && ! grep -q -- '--route' '$STUB_DIR/claude.calls'"
check "route down: journal says why" hasF "$DRV/.autopilot/journal.md" "lot A1 (refract→sonnet: vpn down): done"

# ---------- 13. report: the local reporting page is rebuilt after a lot round and at the end ----------
setup; printf '[{"id":"A1","track":"T3","model":"sonnet","max_usd":3,"max_turns":12,"exit_check":"test -s out.txt","branch":"lot/A1"}]\n' > "$STUB_DIR/lots.json"
AUTOPILOT_REPORT_BUILD=true drive --max-ticks 3 --slots 1
check "report: rebuilt after the lot" has "$T/out.txt" "report: page rebuilt (after A1)"
check "report: rebuilt at the end" has "$T/out.txt" "report: page rebuilt (end of run)"
check "report: no claude call for it" bash -c "! grep -qi 'reporting' '$STUB_DIR/claude.calls'"

echo
echo "$PASSES passed, $FAILS failed"
[ "$FAILS" -eq 0 ]

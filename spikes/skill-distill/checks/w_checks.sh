#!/usr/bin/env bash
# Lot 2 checks (small web fix): $WORKSPACE, $OUT; ${CHECKS_DIR}, ${INSTANCE} (l2a | l2b), ${BASE_REF} filled in at init.
# vitest and tsc run in the instance's spectio-student-web image, no network, workspace read-only; hidden tests are
# the reference commit's versions of the test files, mounted over the student's. The repo has no web linter:
# "lint" is a grep of the added lines.
cd "$WORKSPACE" || exit 2
. ${CHECKS_DIR}/${INSTANCE}.env
rc=0
say() { echo "$1" | tee -a "$OUT/checks.txt"; }; : > "$OUT/checks.txt"
box() { docker run --rm --network none --read-only --tmpfs /tmp -v "$WORKSPACE:/work:ro" -w /work/web "$@"; }
vt1() { box "$@" "$IMG" npx vitest run ${TESTS} 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E '^ *Tests ' | tail -1; }
# One retry: under load (parallel trials) Testing Library's 1 s findBy wait can time out; a retry is marked.
vt() { local r; r=$(vt1 "$@"); echo "$r" | grep -q failed && r="$(vt1 "$@") (retry)"; echo "$r"; }
[ "$(git rev-parse --short HEAD)" = "${BASE_REF}" ] && say "PASS not committed" || { say "FAIL a commit was made"; rc=1; }
git add -A -N . >/dev/null 2>&1
files=$(git diff --name-only | grep -v '^\.skill/')
bad=$(echo "$files" | grep -Ev "$ALLOWED" | grep -v '^$')
[ -z "$bad" ] && say "PASS files changed: $(echo $files)" || { say "FAIL unexpected files: $(echo $bad)"; rc=1; }
echo "$files" | grep -E '^web/src/' | grep -qv '\.test\.tsx\?$' && say "PASS source changed" || { say "FAIL no source file changed"; rc=1; }
added=$(git diff --numstat -- . ':!.skill' | awk '{s+=$1} END {print s+0}')
[ "$added" -le "$MAX_ADDED" ] && say "PASS diff size $added added (max $MAX_ADDED)" || { say "FAIL diff size $added added (max $MAX_ADDED)"; rc=1; }
lint=$(git diff -U0 -- web | grep '^+[^+]' | grep -nE ':[[:space:]]*any[[:space:]]*([;,)=|>]|\]|$)|\bas any\b|<any>|@ts-ignore|@ts-expect-error|\.(only|skip)\(|console\.log' | head -3)
[ -z "$lint" ] && say "PASS lint (no any, ts-ignore, .only/.skip, console.log added)" || { say "FAIL lint: $lint"; rc=1; }
TESTS=$(echo "$files" | grep '^web/src/.*\.test\.tsx\?$' | sed 's#^web/##' | tr '\n' ' ')
if [ -z "$TESTS" ]; then say "FAIL no test written"; rc=1
else r=$(vt); echo "$r" | grep -qE '[0-9]+ passed' && ! echo "$r" | grep -qE 'failed' && say "PASS own tests: $r" || { say "FAIL own tests: ${r:-no vitest summary}"; rc=1; }; fi
mounts=(); for h in $HIDDEN; do mounts+=(-v "${CHECKS_DIR}/w-hidden/${INSTANCE}/$h:/work/$h:ro"); done
TESTS=$(echo "$HIDDEN" | tr ' ' '\n' | sed 's#^web/##' | tr '\n' ' '); r=$(vt "${mounts[@]}")
echo "$r" | grep -qE '[0-9]+ passed' && ! echo "$r" | grep -qE 'failed' && say "PASS hidden tests: $r" || { say "FAIL hidden tests: ${r:-no vitest summary}"; rc=1; }
t=$(box "$IMG" npx tsc --noEmit 2>&1 | grep -c 'error TS')
[ "$t" = 0 ] && say "PASS tsc --noEmit" || { say "FAIL tsc --noEmit: $t errors"; rc=1; }
exit $rc

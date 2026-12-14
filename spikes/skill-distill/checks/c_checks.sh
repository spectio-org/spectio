#!/usr/bin/env bash
# Lot C checks: $WORKSPACE, $OUT; ${CHECKS_DIR}, ${INSTANCE} (c1 | c2), ${BASE_REF} filled in at init.
# Tests run in spectio-student-py with no network and the workspace read-only; hidden tests are the reference
# commit's versions of the test files, mounted over the student's.
cd "$WORKSPACE" || exit 2
. ${CHECKS_DIR}/${INSTANCE}.env
IMG=spectio-student-py:2.1.346; rc=0
say() { echo "$1" | tee -a "$OUT/checks.txt"; }; : > "$OUT/checks.txt"
box() { docker run --rm --network none -e PYTHONDONTWRITEBYTECODE=1 -v "$WORKSPACE:/work:ro" "$@" "$IMG" \
          pytest -q -p no:cacheprovider -x ${TESTS} 2>&1 | tail -1; }
[ "$(git rev-parse --short HEAD)" = "${BASE_REF}" ] && say "PASS not committed" || { say "FAIL a commit was made"; rc=1; }
git add -A -N . >/dev/null 2>&1
files=$(git diff --name-only | grep -v '^\.skill/')
bad=$(echo "$files" | grep -Ev "$ALLOWED" | grep -v '^$')
[ -z "$bad" ] && say "PASS files changed: $(echo $files)" || { say "FAIL unexpected files: $(echo $bad)"; rc=1; }
echo "$files" | grep -q '/src/' && say "PASS source changed" || { say "FAIL no source file changed"; rc=1; }
added=$(git diff --numstat -- . ':!.skill' | awk '{s+=$1} END {print s+0}')
[ "$added" -le "$MAX_ADDED" ] && say "PASS diff size $added added (max $MAX_ADDED)" || { say "FAIL diff size $added added (max $MAX_ADDED)"; rc=1; }
TESTS=$(echo "$files" | grep '/tests/.*test_.*\.py$' | tr '\n' ' ')
if [ -z "$TESTS" ]; then say "FAIL no test written"; rc=1
else r=$(box); echo "$r" | grep -qE '[0-9]+ passed' && ! echo "$r" | grep -qE 'failed|error' && say "PASS own tests: $r" || { say "FAIL own tests: $r"; rc=1; }; fi
mounts=(); for h in $HIDDEN; do mounts+=(-v "${CHECKS_DIR}/c-hidden/${INSTANCE}/$h:/work/$h:ro"); done
TESTS="$HIDDEN"; r=$(box "${mounts[@]}")
echo "$r" | grep -qE '[0-9]+ passed' && ! echo "$r" | grep -qE 'failed|error' && say "PASS hidden tests: $r" || { say "FAIL hidden tests: $r"; rc=1; }
exit $rc

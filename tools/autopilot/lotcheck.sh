#!/usr/bin/env bash
# Shell checks at the end of one lot: the shell verifies, not the model (autopilot-v2 §3.2, §9.1).
#
#   tools/autopilot/lotcheck.sh <lot-id> <worktree> <stream.jsonl>
#
# Exit 0 = pass. Each failure prints one line "FAIL <check>: <detail>" and the exit code is 1.
#   exit_check   the lot's exit_check (from `ready.py --lot ID --json`) exits 0 in the worktree within
#                AUTOPILOT_CHECK_TIMEOUT seconds (default 1800)
#   handoff      $BRIEFS/handoffs/handoff-<lot>.md exists, has 1 to 40 lines, and its first line does not
#                start with "<lot> blocked" (the lot declared itself blocked: G5-LABID-LOCAL, 2026-12-16)
#   successors   <worktree>/.autopilot/queue.d/<lot>.yaml exists (even `lots: []`: the lot decided it has
#                no successor), or the handoff has a line "successors: none…" (any case, optional leading
#                "- " and "**", e.g. "**Successors:** none.")
#                An existing queue file must also pass `ready.py --check-queue`: it parses, each lot has id,
#                status: proposed, brief, exit_check, and needs holds only names ready.py knows
#   question     the last non-empty line of the final result text does not end with "?"
#   is_error     the stream has a result line and it is not is_error
#   docs         when the lot changed docs/ or mkdocs*.yml: `mkdocs build --strict -f mkdocs.dev.yml` passes
#                (autopilot-v2 §9.2; base branch $AUTOPILOT_BRANCH, default autopilot/integration)
# A failed exit_check keeps its whole output in LOTCHECK_OUT (default <main checkout>/.autopilot/runs/<ts>-<lot>.check.log);
# the FAIL line stays one line and ends with "(full output: <path>)".
# Environment: AUTOPILOT_READY (command that replaces `python3 tools/autopilot/ready.py`),
# SPECTIO_BRIEFS (briefs directory, default $MAIN/../briefs).
set -u
[ $# -eq 3 ] || { echo "usage: lotcheck.sh <lot-id> <worktree> <stream.jsonl>" >&2; exit 2; }
id=$1; wt=$2; stream=$3
HERE=$(cd "$(dirname "$0")" && pwd)
READY=${AUTOPILOT_READY:-uv run -q --with pyyaml python3 $HERE/ready.py}
if [ -n "${SPECTIO_BRIEFS:-}" ]; then
  BRIEFS=$SPECTIO_BRIEFS
else
  common=$(git -C "$wt" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || common=""
  BRIEFS="$(dirname "${common:-$wt/.git}")/../briefs"
fi
fail=0
f() { printf 'FAIL %s: %s\n' "$1" "$2"; fail=1; }

# 1. exit_check, run with bash -c in the worktree (read even when the lot is not "ready")
# shellcheck disable=SC2086  # READY is a command line, split on purpose
lot_json=$($READY --lot "$id" --json 2>/dev/null)
ec=$(printf '%s' "$lot_json" | jq -r '.lot.exit_check // empty' 2>/dev/null)
if [ -z "$ec" ]; then
  f exit_check "no exit_check found for lot $id"
else
  # A check that hangs (minikube start on a dead Docker, 2026-12-17: 8.5 h) must not freeze the run.
  out=$(cd "$wt" && timeout -k 30 "${AUTOPILOT_CHECK_TIMEOUT:-1800}" bash -c "$ec" 2>&1); rc=$?
  [ $rc -eq 124 ] && out="$out
timed out after ${AUTOPILOT_CHECK_TIMEOUT:-1800}s"
  # The driver keeps the whole output for the next lot and steer (LOTCHECK_OUT); the FAIL line keeps the tail.
  logf=${LOTCHECK_OUT:-}
  if [ -z "$logf" ] && [ $rc -ne 0 ]; then
    common=$(git -C "$wt" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || common=""
    logf="$(dirname "${common:-$wt/.git}")/.autopilot/runs/$(date -u +%Y%m%dT%H%M%SZ)-$id.check.log"
  fi
  [ -n "$logf" ] && { mkdir -p "$(dirname "$logf")"; printf '%s\n' "$out" > "$logf"; }
  if [ $rc -ne 0 ]; then
    tailtxt=$(printf '%s' "$out" | grep -v '^[[:space:]]*$' | tail -n 3 | tr '\n' ' ' | cut -c1-300)
    f exit_check "'$ec' exited $rc${tailtxt:+: $tailtxt} (full output: $logf)"
  fi
fi

# 2. handoff
handoff="$BRIEFS/handoffs/handoff-$id.md"
if [ ! -f "$handoff" ]; then
  f handoff "missing $handoff"
else
  n=$(awk 'END{print NR}' "$handoff")
  if [ "$n" -lt 1 ] || [ "$n" -gt 40 ]; then f handoff "$n lines, expected 1 to 40"; fi
  first=$(head -n 1 "$handoff")
  case "$first" in "$id blocked"*) f handoff "the handoff declares the lot blocked: $(printf '%s' "$first" | cut -c1-160)";; esac
fi

# 3. successors
qfile="$wt/.autopilot/queue.d/$id.yaml"
# An existing queue file is the decision, even with `lots: []`; else a "successors: none" line in the handoff.
if [ -f "$qfile" ]; then
  # A faulty file must fail here, before the merge (inbox #274).
  why=$(uv run -q --with pyyaml python3 "$HERE/ready.py" --check-queue "$qfile" 2>&1) ||
    f successors "$(printf '%s' "$why" | tail -n 1 | cut -c1-300)"
elif [ -f "$handoff" ] && grep -Eqi '^[-*[:space:]]*successors:\**[[:space:]]*none' "$handoff"; then
  :
else
  f successors "no .autopilot/queue.d/$id.yaml and no 'successors: none' line in the handoff"
fi

# 6. docs: a strict build when the lot touched the docs tree
base=${AUTOPILOT_BRANCH:-autopilot/integration}
if git -C "$wt" diff --name-only "$base...HEAD" 2>/dev/null | grep -Eq '^(docs/|mkdocs[^/]*\.yml$)'; then
  site=$(mktemp -d)
  # Like tools/docs/check.py: a WARNING line fails too (this config can exit 0 with one).
  out=$(cd "$wt" && NO_MKDOCS_2_WARNING=1 uvx -q --with mkdocs-material mkdocs build --strict -f mkdocs.dev.yml -d "$site" 2>&1); rc=$?
  if [ $rc -ne 0 ] || printf '%s\n' "$out" | grep -q 'WARNING -'; then
    f docs "mkdocs build --strict failed: $(printf '%s' "$out" | grep -E 'WARNING -|ERROR -' | head -2 | tr '\n' ' ' | cut -c1-300)"
  fi
  rm -rf "$site"
fi

# 4 and 5. the stream's final result
res=$(sed -E 's/^[^{]*//' "$stream" | jq -cR 'fromjson? // empty' 2>/dev/null | jq -c -s 'map(select(.type=="result")) | last // empty' 2>/dev/null)
if [ -z "$res" ]; then
  f is_error "no result line in $stream"
else
  if [ "$(printf '%s' "$res" | jq -r '.is_error // false')" = "true" ]; then
    f is_error "result is an error: $(printf '%s' "$res" | jq -r '(.subtype // "") + " " + ((.result // "") | tostring)' | tr '\n' ' ' | cut -c1-200)"
  fi
  last=$(printf '%s' "$res" | jq -r '.result // ""' | awk 'NF{l=$0} END{print l}' | sed -E 's/[[:space:]]+$//')
  case "$last" in
    *\?) f question "the last line of the result ends with a question: $(printf '%s' "$last" | cut -c1-160)";;
  esac
fi

exit $fail

#!/usr/bin/env bash
# Autopilot v2 driver: `run.sh --auto`. Sourced by run.sh (bash 3.2 compatible: no associative arrays, no `wait -n`).
# Design: docs/research/autopilot-v2-2026-12-15.md §3.2 and §9.1. Contract: briefs/t17-interfaces.md.
#
# Test and tuning hooks: AUTOPILOT_READY (command replacing `python3 <tools>/ready.py`), AUTOPILOT_BUDGET (same for
# budget.py), AUTOPILOT_VPN=up|down (skips the probe), AUTOPILOT_CAFFEINATED (skip the caffeinate re-exec),
# AUTOPILOT_BACKOFF (retry delays in seconds, default "60 300 900"), AUTOPILOT_LOCKS, SPECTIO_BRIEFS,
# AUTOPILOT_BRANCH (integration branch, default autopilot/integration), AUTOPILOT_DRIVER_WT (driver worktree,
# default $MAIN/../wt/autopilot-driver; used as-is when it exists).

TRAILERS="Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MF8RxR8F2Y7A6u1k4yMYXk"

a_log() { printf '%s %s\n' "$(date +%H:%M:%S)" "$*"; }

# ---------- cleanup ----------
LOCK_TAKEN=""; PAUSED_TAKEN=""; IN_FLIGHT=""
a_cleanup() {
  trap - EXIT
  local p
  for p in $(jobs -p 2>/dev/null); do kill "$p" 2>/dev/null; done
  for p in $IN_FLIGHT; do
    # shellcheck disable=SC2086
    (cd "$DRV" 2>/dev/null && $READY --mark "$p" --status pending --note "interrupted: the driver stopped" >/dev/null 2>&1)
  done
  for p in $LOCK_TAKEN $PAUSED_TAKEN; do rm -f "$p"; done
}

list_del() { # list_del VAR item
  local out="" x
  for x in ${!1}; do [ "$x" = "$2" ] || out="$out $x"; done
  eval "$1=\"\${out# }\""
}

# ---------- git helpers (all in the driver worktree) ----------
g() { git -C "$DRV" "$@"; }

commit_sweep() { # commit_sweep "message": stage the state and review paths, commit when something changed
  local paths="" d
  for d in .autopilot docs/reviews docs/decisions; do [ -e "$DRV/$d" ] && paths="$paths $d"; done
  # shellcheck disable=SC2086
  g add -A -- $paths >/dev/null 2>&1 || true
  if ! g diff --cached --quiet 2>/dev/null; then
    printf '%s\n\n%s\n' "$1" "$TRAILERS" | g commit -q -F - >/dev/null 2>&1 || a_log "commit failed: $1"
  fi
}

push_integration() {
  case "$BR" in
    autopilot/*) g push origin "$BR" >/dev/null 2>&1 || a_log "push failed (not fatal)";;
    *) a_log "push skipped: $BR is not an autopilot/ branch";;
  esac
}

# ---------- budget, state ----------
ready_json() {
  # shellcheck disable=SC2086
  (cd "$READY_CWD" && $READY --auto --json --slots "$SLOTS" ${ONLY:+--only "$ONLY"} 2>/dev/null) || true
}

mark() { # mark id status [note]: prints the new entry (json)
  # shellcheck disable=SC2086
  (cd "$DRV" && $READY --mark "$1" --status "$2" ${3:+--note "$3"} 2>/dev/null) || true
}

journal() { # journal id model result cost note
  mkdir -p "$DRV/.autopilot"
  printf -- '- %s lot %s (%s): %s, cost $%s%s\n' "$(date '+%Y-%m-%d %H:%M')" "$1" "$2" "$3" "$4" "${5:+; $5}" >> "$DRV/.autopilot/journal.md"
}

vpn_probe() {
  if [ -n "${AUTOPILOT_VPN_FIXED:-}" ]; then export AUTOPILOT_VPN=$AUTOPILOT_VPN_FIXED; return; fi
  if host -W 3 refract.embl.de >/dev/null 2>&1 || dscacheutil -q host -a name refract.embl.de 2>/dev/null | grep -q ip_address; then
    export AUTOPILOT_VPN=up
  else
    export AUTOPILOT_VPN=down
  fi
}

# Stream files can carry terminal noise (a title escape before the first JSON object): keep JSON objects only.
json_lines() { sed -E 's/^[^{]*//' "$@" | jq -cR 'fromjson? // empty' 2>/dev/null; }

# ---------- claude command lines ----------
# One place builds the flags; the dry run prints the same line the run executes.
HEADLESS_NOTE="Headless autopilot tick started by tools/autopilot/run.sh: nobody reads this session. Ask nothing and offer nothing (no context-update offer). Your final line must be the LOT, STEER or VERIFY line your mode defines."
claude_common() { # claude_common: sets CL_COMMON
  CL_COMMON=(--settings tools/autopilot/claude-settings.json --add-dir "$BRIEFS"
    --disallowedTools AskUserQuestion --permission-mode auto --permission-prompts none
    --append-system-prompt "$HEADLESS_NOTE")
}

# A refract-box lot reaches Refract only when the prompt says so (the skill's --lot mode, item 2) and the VPN is up.
lot_prompt() { # lot_prompt id route -> the prompt text
  if [ "$2" = refract-box ] && [ "${AUTOPILOT_VPN:-}" = up ]; then echo "/autopilot --lot $1 --route refract-box"; else echo "/autopilot --lot $1"; fi
}

lot_line() { # lot_line id model usd turns [route] -> the command as text
  claude_common
  printf 'claude -p "%s" --model %s %s --max-budget-usd %s --max-turns %s --output-format stream-json --verbose' \
    "$(lot_prompt "$1" "${5:-}")" "$2" "${CL_COMMON[*]}" "$3" "$4"
}

dispatched() { # dispatched log... : a refract-agent command was run in the stream
  json_lines "$@" | jq -es '[.[] | .. | objects | select(.type=="tool_use") | (.input.command // "")] | any(test("refract-agent|claude-box\\.sh"))' 2>/dev/null | grep -q true
}

route_label() { # route_label route model planned-up attempts-file -> (sonnet) | (refract) | (refract→sonnet: why)
  local route=$1 model=$2 up=$3 att=$4
  if [ "$route" != refract-box ]; then echo "$model"
  elif [ "$up" != up ]; then echo "refract→sonnet: vpn down"
  elif [ -s "$att" ] && dispatched $(cat "$att"); then echo refract
  else echo "refract→sonnet: no dispatch"; fi
}

stream_state() { # stream_state log -> ok | crash (no result line, or an API-level error)
  jq -rs 'map(select(.type=="result")) | last
          | if . == null then "crash"
            elif (.is_error == true and ((.api_error_status // null) != null
                  or ((.result // "") | tostring | test("API Error|rate.?limit|overloaded|usage limit|ECONN|network"; "i")))) then "crash"
            else "ok" end' < <(json_lines "$1") 2>/dev/null || echo crash
}

run_claude() { # run_claude cwd log kind step -- claude args...  (streams through budget ingest, tee to log)
  local cwd=$1 log=$2 kind=$3 step=$4; shift 5
  # shellcheck disable=SC2086
  (cd "$cwd" && CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 claude "$@" 2>>"$log.err" \
    | $BUDGET ingest-stream --kind "$kind" --step "$step" | tee "$log" >/dev/null) || true
}

lot_bg() { # lot_bg id wt model usd turns ts route: runs in a background subshell, retries a crash with backoff
  local id=$1 wt=$2 model=$3 usd=$4 turns=$5 ts=$6 route=${7:-} attempt=0 log delay
  claude_common
  while :; do
    log="$RUNS/$ts-$id.jsonl"; [ $attempt -gt 0 ] && log="$RUNS/$ts-$id-r$attempt.jsonl"
    echo "$log" >> "$RUNS/$ts-$id.attempts"
    run_claude "$wt" "$log" lot "$id" -- -p "$(lot_prompt "$id" "$route")" --model "$model" "${CL_COMMON[@]}" \
      --max-budget-usd "$usd" --max-turns "$turns" --output-format stream-json --verbose
    [ "$(stream_state "$log")" = ok ] && break
    delay=$(echo "$BACKOFF" | awk -v n=$((attempt + 1)) '{print $n}')
    [ -n "$delay" ] || break
    echo "lot $id: crash or rate limit, retry $((attempt + 1)) in ${delay}s" >> "$RUNS/$ts-$id.err"
    sleep "$delay"
    attempt=$((attempt + 1))
  done
}

# ---------- steer ----------
a_steer() { # a_steer reason
  a_log "steer tick ($1)"
  claude_common
  local ts log marker newest
  ts=$(date -u +%Y%m%dT%H%M%SZ); log="$RUNS/$ts-steer.jsonl"; marker="$RUNS/.steer-marker"; touch "$marker"
  local prompt="/autopilot --steer"
  [ "${ALLOW_OVER_90:-0}" = 1 ] && prompt="$prompt --allow-over-90 (Thomas allows admission above 90 % of the week for this run)"
  run_claude "$DRV" "$log" steer steer -- -p "$prompt" --model opus "${CL_COMMON[@]}" \
    --max-budget-usd 8 --max-turns 60 --output-format stream-json --verbose
  journal steer opus "steer ($1)" "$(json_lines "$log" | jq -rs 'map(select(.type=="result")|.total_cost_usd // 0)|add // 0' 2>/dev/null || echo 0)"
  commit_sweep "autopilot: steer tick ($1)"
  push_integration
  # shellcheck disable=SC2012
  newest=$(ls -t "$DRV"/docs/reviews/steering-*.md 2>/dev/null | head -1)
  if [ -n "$newest" ] && [ "$newest" -nt "$marker" ] && grep -Eqi 'drifting|stuck' "$newest"; then
    osascript -e "display notification \"A track is drifting or stuck: see $(basename "$newest")\" with title \"Spectio autopilot\"" >/dev/null 2>&1 || true
  fi
  DONE_SINCE_STEER=0
  STEER_FP=$(state_fp)
}

state_fp() { # what a new steer could act on: the last non-steer commit, the inbox, the newest handoff (inbox #212)
  {
    g log -1 --format=%H --invert-grep --grep='steer tick' --grep='^docs(steering)' "$BR"
    cksum < "$DRV/docs/reviews/inbox.md" 2>/dev/null
    cksum < "$MAIN/docs/reviews/inbox.md" 2>/dev/null
    # shellcheck disable=SC2012
    ls -t "$BRIEFS/handoffs" 2>/dev/null | head -1
  } | tr '\n' ' '
}

# ---------- one lot: set up, then finish ----------
lot_field() { jq -r "$2" "$TICKDIR/$1.json"; }
wt_for_branch() { # wt_for_branch branch -> path of the worktree that has it checked out, if any
  g worktree list --porcelain | awk -v b="branch refs/heads/$1" '/^worktree /{p=substr($0,10)} $0==b{print p; exit}'
}

setup_lot() { # setup_lot id -> 0 when launched in background
  local id=$1 branch wt track model usd turns route
  route=$(lot_field "$id" '.route // ""'); echo "$route ${AUTOPILOT_VPN:-}" > "$TICKDIR/$id.route"
  branch=$(lot_field "$id" '.branch // ("lot/" + .id)'); wt="$WT_ROOT/$id"
  track=$(lot_field "$id" '.track // "?"'); model=$(lot_field "$id" '.model // "sonnet"')
  usd=$(lot_field "$id" '.max_usd // 3'); turns=$(lot_field "$id" '.max_turns // 30')
  mkdir -p "$LOCKS" "$WT_ROOT"
  # A lot that continues another lot's branch reuses the worktree that already holds it (run 1: "worktree add failed").
  local held; held=$(wt_for_branch "$branch"); [ -n "$held" ] && wt=$held
  echo "$wt" > "$TICKDIR/$id.wt"
  if [ -d "$wt" ]; then
    [ "$(git -C "$wt" rev-parse --abbrev-ref HEAD 2>/dev/null)" = "$branch" ] \
      || { a_log "lot $id: worktree $wt is not on $branch"; mark "$id" failed "worktree $wt is not on $branch" >/dev/null; return 1; }
  elif g rev-parse --verify -q "refs/heads/$branch" >/dev/null; then
    g worktree add "$wt" "$branch" >/dev/null 2>&1 || { a_log "lot $id: worktree add failed"; mark "$id" failed "worktree add failed" >/dev/null; return 1; }
  else
    g worktree add -b "$branch" "$wt" "$BR" >/dev/null 2>&1 || { a_log "lot $id: worktree add failed"; mark "$id" failed "worktree add failed" >/dev/null; return 1; }
  fi
  local lock="$LOCKS/branch-${branch//\//__}"
  printf '%s %s %s\n' "$$" "$(hostname)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$lock"
  LOCK_TAKEN="$LOCK_TAKEN $lock"; echo "$lock" > "$TICKDIR/$id.lock"
  mark "$id" running >/dev/null; IN_FLIGHT="$IN_FLIGHT $id"
  a_log "lot $id ($track, $model): $(lot_line "$id" "$model" "$usd" "$turns" "$route" | cut -c1-80)..."
  lot_bg "$id" "$wt" "$model" "$usd" "$turns" "$TS" "$route" 2>>"$RUNS/$TS-$id.err" &
  PIDS="$PIDS $!"
  return 0
}

merge_lot() { # merge_lot id branch handoff -> 0 merged, 1 failed (message in MERGE_MSG)
  local id=$1 branch=$2 handoff=$3 files subject
  MERGE_MSG=""
  commit_sweep "autopilot: state before merging $id"
  if ! g merge --squash "$branch" >/dev/null 2>&1; then
    files=$(g diff --name-only --diff-filter=U)
    local all_md=1 x
    for x in $files; do case "$x" in *.md) :;; *) all_md=0;; esac; done
    if [ -n "$files" ] && [ $all_md = 1 ]; then
      local paths=""
      for x in $files; do paths="$paths $DRV/$x"; done
      # shellcheck disable=SC2086
      if python3 "$HERE/lean/resolve_docs.py" $paths >/dev/null 2>&1 && g add -- $files >/dev/null 2>&1; then
        a_log "lot $id: markdown conflicts resolved ($files)"
      else
        g reset --merge >/dev/null 2>&1; MERGE_MSG="merge conflict in $files (resolve_docs failed)"; return 1
      fi
    else
      g reset --merge >/dev/null 2>&1; MERGE_MSG="merge conflict in ${files:-unknown files}"; return 1
    fi
  fi
  subject=$(awk 'NF{print; exit}' "$handoff" 2>/dev/null | sed -E 's/^#+[[:space:]]*//')
  printf 'lot(%s): %s\n\n%s\n' "$id" "${subject:-done}" "$TRAILERS" | g commit -q --allow-empty --cleanup=whitespace -F - >/dev/null 2>&1 \
    || { g reset --merge >/dev/null 2>&1; MERGE_MSG="commit failed"; return 1; }
  return 0
}

inbox_blocked() { # inbox_blocked id notes
  local inbox="$DRV/docs/reviews/inbox.md" n
  mkdir -p "$DRV/docs/reviews"; touch "$inbox"
  n=$(grep -ho '^### #[0-9]*' "$inbox" "$MAIN/docs/reviews/inbox.md" 2>/dev/null | tr -d '#' | awk '{print $1}' | sort -n | tail -1)
  n=$(( ${n:-0} + 1 ))
  {
    printf '\n### #%s · Lot %s blocked after two failed attempts (autopilot driver, %s)\n\n' "$n" "$1" "$(date +%Y-%m-%d)"
    printf -- '- **What:** the lot failed its shell checks twice: %s\n' "$2"
    printf -- '- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.\n'
    printf -- '- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.\n'
  } >> "$inbox"
}

# a_report: rebuild the local reporting page after each lot round and at the end of a run (Thomas,
# 2026-12-19: more often than each steer). It reloads itself every 5 min in the browser:
# open .autopilot/runs/reporting/index.html. The claude.ai artifact cannot be updated from here: a
# headless `claude -p` has no artifact tools (tried 2026-12-19); an interactive session updates it.
# AUTOPILOT_REPORT=0 turns it off.
a_report() { # a_report reason
  [ "${AUTOPILOT_REPORT:-1}" = 1 ] || return 0
  # shellcheck disable=SC2086
  if (cd "$DRV" && SPECTIO_BRIEFS="$BRIEFS" ${AUTOPILOT_REPORT_BUILD:-uv run -q --no-project --with pyyaml python3 tools/dashboard/reporting.py --refresh 300 --out} "$DRV/.autopilot/runs/reporting" >/dev/null 2>&1); then
    a_log "report: page rebuilt ($1)"
  else a_log "report: build failed (not fatal)"; fi
}

drop_wt() { # drop_wt wt: remove a finished lot's clean worktree to save disk; its branch stays (Thomas, 2026-12-16)
  local wt=$1
  [ "${AUTOPILOT_KEEP_WT:-0}" = 1 ] && return 0
  case "$wt" in "$WT_ROOT"/*) :;; *) return 0;; esac
  [ "$wt" = "$DRV" ] && return 0
  [ -z "$(git -C "$wt" status --porcelain 2>/dev/null)" ] && g worktree remove "$wt" >/dev/null 2>&1 || true
}

finish_lot() { # finish_lot id
  local id=$1 branch wt model track verify stream handoff fails rc cost note attempts
  branch=$(lot_field "$id" '.branch // ("lot/" + .id)'); wt=$(cat "$TICKDIR/$id.wt" 2>/dev/null || echo "$WT_ROOT/$id")
  model=$(lot_field "$id" '.model // "sonnet"'); track=$(lot_field "$id" '.track // "?"')
  verify=$(lot_field "$id" '.verify // false')
  stream=$(tail -n 1 "$RUNS/$TS-$id.attempts" 2>/dev/null)
  handoff="$BRIEFS/handoffs/handoff-$id.md"
  cost=$(xargs cat < "$RUNS/$TS-$id.attempts" 2>/dev/null | json_lines | jq -rs 'map(select(.type=="result")|.total_cost_usd // 0)|add // 0' 2>/dev/null || echo 0)
  : "${cost:=0}"
  local route vpn
  read -r route vpn < "$TICKDIR/$id.route" 2>/dev/null
  model=$(route_label "$route" "$model" "$vpn" "$RUNS/$TS-$id.attempts")
  if [ -n "$(git -C "$wt" status --porcelain 2>/dev/null)" ]; then
    git -C "$wt" add -A >/dev/null 2>&1
    printf 'lot(%s): leftover changes the lot did not commit\n\n%s\n' "$id" "$TRAILERS" | git -C "$wt" commit -q -F - >/dev/null 2>&1 || true
  fi
  local checklog="$RUNS/$TS-$id.check.log"
  fails=$(LOTCHECK_OUT="$checklog" "$HERE/lotcheck.sh" "$id" "$wt" "${stream:-/dev/null}" 2>&1); rc=$?

  if [ $rc -eq 0 ] && [ "$verify" = true ]; then
    VERIFY_COUNT=$((VERIFY_COUNT + 1))
    if [ $((VERIFY_COUNT % 3)) -eq 0 ]; then
      local vlog="$RUNS/$TS-$id-verify.jsonl" vtext vlast
      claude_common
      run_claude "$wt" "$vlog" verify "$id" -- -p "/autopilot --verify $id" --model sonnet "${CL_COMMON[@]}" \
        --max-budget-usd 2 --max-turns 25 --output-format stream-json --verbose
      vtext=$(json_lines "$vlog" | jq -rs 'map(select(.type=="result")) | last | .result // ""' 2>/dev/null)
      vlast=$(printf '%s\n' "$vtext" | awk '/VERIFY:/{l=$0} END{print l}')
      case "$vlast" in
        *VERIFY:*deviates*) fails="FAIL verify: deviates: $(printf '%s' "$vtext" | tr '\n' ' ' | cut -c1-300)"; rc=1;;
        *VERIFY:*spec-gap*) a_log "lot $id: verify says spec-gap (inbox entry written by the skill), merging anyway";;
      esac
    fi
  fi

  if [ $rc -eq 0 ] && merge_lot "$id" "$branch" "$handoff"; then
    mark "$id" "done" >/dev/null
    journal "$id" "$model" "done" "$cost"
    commit_sweep "autopilot: lot $id done"
    push_integration
    DONE_SINCE_STEER=$((DONE_SINCE_STEER + 1)); LOTS_DONE=$((LOTS_DONE + 1))
    a_log "lot $id: done (\$$cost)"
    drop_wt "$wt"
  else
    [ $rc -eq 0 ] && fails="FAIL merge: $MERGE_MSG"
    note=$(printf '%s' "$fails" | tr '\n' '|' | cut -c1-500)
    attempts=$(mark "$id" failed "$note" | jq -r '.attempts // .entry.attempts // empty' 2>/dev/null)
    RUN_FAILS=$((RUN_FAILS + 1))
    attempts=${attempts:-$RUN_FAILS}
    a_log "lot $id: FAILED (attempt $attempts): $note"
    journal "$id" "$model" failed "$cost" "$note"
    if [ "$attempts" -ge 2 ] 2>/dev/null; then
      mark "$id" blocked "$note" >/dev/null
      inbox_blocked "$id" "$note"
      drop_wt "$wt"
    fi
    FAILED_TRACKS="$FAILED_TRACKS $track"
    local nfail=0 t
    for t in $FAILED_TRACKS; do [ "$t" = "$track" ] && nfail=$((nfail + 1)); done
    if [ $nfail -ge 2 ] && [ ! -e "$LOCKS/paused-$track" ]; then
      echo "paused by the driver after two failed lots in this run, $(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$LOCKS/paused-$track"
      PAUSED_TAKEN="$PAUSED_TAKEN $LOCKS/paused-$track"
      journal "$id" "$model" "track $track paused" "0" "two failed lots in this run"
      a_log "track $track paused for the rest of the run"
    fi
    commit_sweep "autopilot: lot $id failed"
  fi
  local lock; lock=$(cat "$TICKDIR/$id.lock" 2>/dev/null)
  [ -n "$lock" ] && { rm -f "$lock"; list_del LOCK_TAKEN "$lock"; }
  list_del IN_FLIGHT "$id"
}

expire_pauses() { # a track paused by this run comes back after PAUSE_MIN minutes (run 1 ended with every track paused)
  local f track rest t
  for f in $PAUSED_TAKEN; do
    [ -n "$(find "$f" -mmin +"$PAUSE_MIN" 2>/dev/null)" ] || continue
    rm -f "$f"; list_del PAUSED_TAKEN "$f"; track=${f##*/paused-}; rest=""
    for t in $FAILED_TRACKS; do [ "$t" = "$track" ] || rest="$rest $t"; done
    FAILED_TRACKS=$rest
    a_log "track $track resumed after $PAUSE_MIN min"
  done
}

# ---------- main ----------
auto_main() {
  HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
  set +e
  local BUDGET_ARGS=() HAVE_BUDGET=0 DRY=0
  MAX_TICKS=${AUTOPILOT_MAX_TICKS:-40}; SLOTS=2; ONLY=""; STEER_EVERY=4; ALLOW_OVER_90=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --auto) shift;;
      --max-ticks) MAX_TICKS=$2; shift 2;;
      --slots) SLOTS=$2; shift 2;;
      --only) ONLY=$2; shift 2;;
      --steer-every) STEER_EVERY=$2; shift 2;;
      --allow-over-90) ALLOW_OVER_90=1; shift;;
      --dry-run) DRY=1; shift;;
      --weekly|--five-hour|--window|--deadline|--now|--pct-per-usd|--margin) BUDGET_ARGS+=("$1" "$2"); HAVE_BUDGET=1; shift 2;;
      --until-exhausted|--no-stop-at-reset) BUDGET_ARGS+=("$1"); HAVE_BUDGET=1; shift;;
      -h|--help) sed -n 2,40p "$HERE/run.sh"; return 0;;
      *) echo "unknown option $1" >&2; return 2;;
    esac
  done
  if [ -z "${AUTOPILOT_CAFFEINATED:-}" ] && [ $DRY = 0 ] && command -v caffeinate >/dev/null 2>&1; then
    export AUTOPILOT_CAFFEINATED=1
    exec caffeinate -i bash "$HERE/run.sh" --auto "${ORIG_ARGS[@]}"
  fi

  local common
  common=$(git rev-parse --path-format=absolute --git-common-dir) || return 2
  MAIN=$(dirname "$common")
  BRIEFS=${SPECTIO_BRIEFS:-$MAIN/../briefs}
  LOCKS=${AUTOPILOT_LOCKS:-$MAIN/.autopilot/locks}
  WT_ROOT="$(cd "$MAIN/.." && pwd -P)/wt"
  BR=${AUTOPILOT_BRANCH:-autopilot/integration}
  DRV=${AUTOPILOT_DRIVER_WT:-$WT_ROOT/autopilot-driver}
  READY=${AUTOPILOT_READY:-uv run -q --with pyyaml python3 $HERE/ready.py}
  BUDGET=${AUTOPILOT_BUDGET:-python3 $HERE/budget.py}
  BACKOFF=${AUTOPILOT_BACKOFF:-"60 300 900"}
  AUTOPILOT_VPN_FIXED=${AUTOPILOT_VPN:-}
  READY_CWD=$DRV

  if [ $DRY = 1 ]; then
    [ -d "$DRV" ] || READY_CWD=$MAIN
    export AUTOPILOT_ROOT=${AUTOPILOT_ROOT:-$READY_CWD}
    vpn_probe
    # shellcheck disable=SC2086
    (cd "$READY_CWD" && $READY --auto --dry-run ${ONLY:+--only "$ONLY"} --slots "$SLOTS") || true
    echo
    echo "batch (slots=$SLOTS):"
    local json lot id
    json=$(ready_json)
    printf '%s' "$json" | jq -c '.batch[]?' 2>/dev/null | while IFS= read -r lot; do
      id=$(printf '%s' "$lot" | jq -r .id)
      echo "cd $WT_ROOT/$id && CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 $(lot_line "$id" \
        "$(printf '%s' "$lot" | jq -r '.model // "sonnet"')" "$(printf '%s' "$lot" | jq -r '.max_usd // 3')" \
        "$(printf '%s' "$lot" | jq -r '.max_turns // 30')" "$(printf '%s' "$lot" | jq -r '.route // ""')")"
    done
    return 0
  fi

  # the driver worktree, on autopilot/integration
  if [ ! -d "$DRV" ]; then
    mkdir -p "$(dirname "$DRV")"
    git -C "$MAIN" worktree add "$DRV" "$BR" >/dev/null 2>&1 \
      || { echo "cannot create the driver worktree $DRV on $BR" >&2; return 2; }
  fi
  g pull --ff-only origin "$BR" >/dev/null 2>&1 || true
  export AUTOPILOT_ROOT=$DRV SPECTIO_AUTOPILOT_ROOT=$DRV AUTOPILOT_LOCKS=$LOCKS SPECTIO_BRIEFS=$BRIEFS
  RUNS=$DRV/.autopilot/runs; mkdir -p "$RUNS" "$LOCKS"
  trap a_cleanup EXIT
  trap 'exit 130' INT TERM HUP
  # shellcheck disable=SC2086
  # One usage reading for every checkout: the interactive status line writes it in the main checkout,
  # and ingest-stream updates it from the ticks' streams (headless reading: autopilot §16, [to be validated]).
  if [ "$DRV" != "$MAIN" ] && [ ! -e "$DRV/.autopilot/usage.json" ]; then
    mkdir -p "$MAIN/.autopilot" && ln -s "$MAIN/.autopilot/usage.json" "$DRV/.autopilot/usage.json"
  fi
  if [ $HAVE_BUDGET = 1 ]; then (cd "$DRV" && $BUDGET start "${BUDGET_ARGS[@]}"); else (cd "$DRV" && $BUDGET off >/dev/null); fi

  DONE_SINCE_STEER=0; LOTS_DONE=0; VERIFY_COUNT=0; RUN_FAILS=0; FAILED_TRACKS=""
  local tick=0 idle=0 idle_steered=0 reason="max ticks" steer_final=1
  PAUSE_MIN=${AUTOPILOT_PAUSE_MIN:-120}; IDLE_S=${AUTOPILOT_IDLE_S:-1800}; IDLE_MAX=${AUTOPILOT_IDLE_MAX:-16}
  TICKDIR=$(mktemp -d "${TMPDIR:-/tmp}/autopilot-tick.XXXXXX")
  while [ $tick -lt "$MAX_TICKS" ]; do
    tick=$((tick + 1))
    if [ -e "$MAIN/.autopilot/STOP" ] || [ -e ".autopilot/STOP" ] || [ -e "$DRV/.autopilot/STOP" ]; then
      reason="STOP file"; steer_final=0; break
    fi
    expire_pauses
    local kinds="" decision rc fits
    for _ in $(seq 1 "$SLOTS"); do kinds="${kinds:+$kinds,}lot"; done
    decision=$(cd "$DRV" && $BUDGET check --kinds "$kinds"); rc=$?
    a_log "tick $tick  $decision"
    if [ $rc -eq 4 ]; then
      local until_ts secs
      until_ts=$(printf '%s' "$decision" | jq -r '.wait_until')
      secs=$(( ${until_ts%.*} - $(date +%s) ))
      a_log "waiting $((secs / 60)) min for the five-hour window to reset"
      sleep "$(( secs > 0 ? secs : 60 ))"
      continue
    elif [ $rc -ne 0 ]; then
      reason="budget: $(printf '%s' "$decision" | jq -r '.reason // "stop"')"; steer_final=0; break
    fi
    fits=$(printf '%s' "$decision" | jq -r '.fits // 1')

    vpn_probe
    local json n
    json=$(ready_json)
    n=$(printf '%s' "$json" | jq -r '.batch | length' 2>/dev/null || echo 0)
    a_log "$(printf '%s' "$json" | jq -r '.status_line // "no status"' 2>/dev/null)"
    if [ "${n:-0}" -eq 0 ]; then
      # Nothing ready is not the end (autopilot-v2 §9.1): steer, then wait for pauses to expire, steer again every 4th idle tick.
      idle=$((idle + 1))
      # The run never ends on a wait: the last idle tick is always a steer (run 2 ended at 07:41 after a wait).
      if [ "$idle" -gt "$IDLE_MAX" ] && [ "$idle_steered" = 1 ]; then reason="nothing ready after $idle idle ticks"; break; fi
      if [ $((idle % 4)) -eq 1 ] || [ "$idle" -ge "$IDLE_MAX" ]; then
        # Inbox #212 (a): a steer that would see exactly what the last one saw admits nothing; end the run instead.
        # A track paused by the driver reopens on its own, so the run waits for it.
        if [ -n "${STEER_FP:-}" ] && [ "$(state_fp)" = "$STEER_FP" ] && ! ls "$LOCKS"/paused-* >/dev/null 2>&1; then
          reason="nothing changed since the last steer (no commit, inbox answer or handoff)"; steer_final=0; break
        fi
        a_steer "nothing ready"; idle_steered=1
      else a_log "nothing ready: waiting $((IDLE_S / 60)) min"; sleep "$IDLE_S"; idle_steered=0; fi
      continue
    fi
    idle=0

    # launch the batch (at most what the budget says fits), then wait for all of it
    PIDS=""; TS=$(date -u +%Y%m%dT%H%M%SZ); local ids="" launched="" id
    ids=$(printf '%s' "$json" | jq -r --argjson f "$fits" '.batch[:$f][].id')
    for id in $ids; do
      if [ -e "$MAIN/.autopilot/STOP" ] || [ -e ".autopilot/STOP" ]; then break; fi
      printf '%s' "$json" | jq -c --arg id "$id" '.batch[] | select(.id == $id)' > "$TICKDIR/$id.json"
      setup_lot "$id" && launched="$launched $id"
    done
    local p
    for p in $PIDS; do wait "$p" || true; done
    for id in $launched; do finish_lot "$id"; done
    [ -n "$launched" ] && a_report "after$launched"
    if [ "$DONE_SINCE_STEER" -ge "$STEER_EVERY" ]; then a_steer "every $STEER_EVERY lots"; fi
  done
  if [ "$steer_final" = 1 ] && [ "$DONE_SINCE_STEER" -gt 0 ]; then a_steer "end of run"; fi
  push_integration
  a_report "end of run"
  a_log "end of run: $reason; $LOTS_DONE lot(s) done, $RUN_FAILS failed attempt(s)"
  rm -rf "$TICKDIR"
  return 0
}

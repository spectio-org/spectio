#!/usr/bin/env bash
# Smoke test of the dev-internal instance for goal G6: two EMBL users each see only their own runs,
# the newest database backup is there, and one check per T9 role (tutor, support, IT).
#
#   bash dev/smoke/dev-internal.sh --dry-run     # print the steps; touches nothing, needs nothing
#   SMOKE_URL=https://… SMOKE_COOKIE_ADMIN=… SMOKE_COOKIE_A=… SMOKE_COOKIE_B=… \
#     bash dev/smoke/dev-internal.sh
#
# Sessions, never passwords. Spectio has no personal tokens yet (docs/research/interop-2026-12-15.md §6)
# and signs a person in only through OIDC or a link, so each of the sessions below is the cookie of a
# real sign-in, passed as `name=value` (the name is `spectio_session_<port of the Host>`, auth §2.1) and read
# from the environment only. The two ordinary users are two EMBL accounts the admin invited
# (`POST /admin/users`) for this test; the admin session comes from `spectio login --print-link`.
#   SMOKE_URL           base URL of dev-internal, no trailing slash
#   SMOKE_COOKIE_ADMIN  an instance admin     SMOKE_COOKIE_A, SMOKE_COOKIE_B  two ordinary users
#   SMOKE_COOKIE_TUTOR, SMOKE_COOKIE_SUPPORT, SMOKE_COOKIE_IT   optional, one per T9 role
#   SMOKE_WORKFLOW      what the smoke runs launch (default: the synthetic pipeline, as dev/demo)
#   SMOKE_KUBE_CONTEXT  the kubectl context of dev-internal (default: the current one)
# A T9 role session must already hold the access T9 gives it to A's run (the grant is not designed yet, so
# these three steps SKIP until the product reports the role; the tutor's is a group role).
# Scope: only the namespace below; the only writes are the two smoke runs, cancelled at the end.
# Exit 0 when nothing failed (SKIP is not a failure), 1 otherwise, 2 on a usage error.
set -uo pipefail

NS=datasci-spectio-dev-internal
dry=0
case ${1:-} in
  --dry-run) dry=1 ;;
  '') ;;
  *) echo "usage: dev-internal.sh [--dry-run]" >&2; exit 2 ;;
esac
workflow=${SMOKE_WORKFLOW:-tests/pipelines/synthetic/nextflow}
fail=0
tmp=$(mktemp -d)
runs=()  # "cookie-variable run-id", cancelled by the exit trap
trap cleanup EXIT

pass() { echo "PASS $1 — $2"; }
failed() { echo "FAIL $1 — $2"; fail=1; }
skip() { echo "SKIP $1 — $2"; }
kc() { kubectl ${SMOKE_KUBE_CONTEXT:+--context "$SMOKE_KUBE_CONTEXT"} -n "$NS" "$@"; }
# api COOKIE-VARIABLE METHOD PATH [JSON]: the status in $code, the answer in $tmp/out
api() {
  local args=(-s -o "$tmp/out" -w '%{http_code}' -X "$2" -H "Origin: $SMOKE_URL" -H "Cookie: ${!1}")
  [ -n "${4:-}" ] && args+=(-H 'Content-Type: application/json' --data "$4")
  code=$(curl "${args[@]}" "$SMOKE_URL/api/v1$3") || code=000
}
# field KEY: a dotted field of $tmp/out, empty when absent
field() {
  python3 -c 'import json,sys
d = json.load(open(sys.argv[1]))
for k in sys.argv[2].split("."):
    d = d.get(k) if isinstance(d, dict) else None
print("" if d is None else d)' "$tmp/out" "$1" 2>/dev/null
}
# shellcheck disable=SC2329  # runs from the EXIT trap
cleanup() {
  local pair var id
  for pair in ${runs[@]+"${runs[@]}"}; do
    read -r var id <<<"$pair"
    api "$var" POST "/runs/$id:cancel" >/dev/null 2>&1 || true
  done
  rm -rf "$tmp"
}
have() { [ -n "${!1:-}" ]; }

steps=(
  "preflight|namespace is $NS, kubectl answers, deploy/spectio is ready"
  "identities|admin is an admin; A and B are two different ordinary users (GET /me)"
  "launch|A and B each launch one smoke run (POST /runs)"
  "isolation|each user reads their own run, gets 404 on the other's and does not list it; the admin gets 404 too"
  "admin-closed|an ordinary user gets 403 on /admin/users, /admin/groups and /admin/audit"
  "backup|the backup sidecar's volume holds a copy, the newest one under 8 days old"
  "role-tutor|a group tutor (group role, T9 decision 2026-12-09) reads a group member's run (200), cannot cancel it (403), gets 404 on a run outside the group"
  "role-support|a support person reads A's run and its logs (200), cannot cancel it (403), is refused /admin/users (403)"
  "role-it|an IT admin reads /admin/audit and /admin/users (200), cannot cancel A's run (403)"
)
if [ $dry = 1 ]; then
  echo "dev-internal smoke, namespace $NS, workflow $workflow (dry run: nothing is called)"
  n=0
  for s in "${steps[@]}"; do n=$((n + 1)); echo "step $n  ${s%%|*} — ${s#*|}"; done
  echo "role-tutor runs only when SMOKE_COOKIE_TUTOR is set and GET /me reports a group where the session's role is tutor; else SKIP (GET /me lists groups without roles)"
  echo "role-support and role-it run only when SMOKE_COOKIE_<ROLE> is set and GET /me reports that role; else SKIP (undecided, inbox #205)"
  exit 0
fi

for v in SMOKE_URL SMOKE_COOKIE_ADMIN SMOKE_COOKIE_A SMOKE_COOKIE_B; do
  have "$v" || { echo "dev-internal.sh: $v is not set (see the header, or --dry-run)" >&2; exit 2; }
done

step_preflight() {
  local ctx_ns
  ctx_ns=$(kc get ns "$NS" -o name 2>&1) || { failed preflight "kubectl cannot read $NS: $ctx_ns"; return 1; }
  kc rollout status deploy/spectio --timeout=60s >/dev/null 2>&1 ||
    { failed preflight "deploy/spectio is not ready in $NS"; return 1; }
  pass preflight "$NS, deploy/spectio ready"
}

# who VAR: the role and id of a session, from GET /me
who() { api "$1" GET /me; [ "$code" = 200 ] || return 1; echo "$(field principal.role) $(field principal.id)"; }

step_identities() {
  local ra rb ida idb radm
  read -r radm _ < <(who SMOKE_COOKIE_ADMIN) || radm=
  read -r ra ida < <(who SMOKE_COOKIE_A) || ra=
  read -r rb idb < <(who SMOKE_COOKIE_B) || rb=
  if [ "$radm" = admin ] && [ "$ra" = user ] && [ "$rb" = user ] && [ -n "$ida" ] && [ "$ida" != "$idb" ]; then
    pass identities "admin, and two ordinary users ($ida, $idb)"
  else
    failed identities "roles admin=$radm A=$ra B=$rb, ids A=${ida:-?} B=${idb:-?}"
    return 1
  fi
}

step_launch() {
  local v
  for v in A B; do
    api "SMOKE_COOKIE_$v" POST /runs "{\"workflow\":{\"location\":\"$workflow\",\"engine\":\"nextflow\"}}"
    if [ "$code" = 201 ]; then
      runs+=("SMOKE_COOKIE_$v $(field id)")
      [ $v = A ] && run_a=$(field id) || run_b=$(field id)
    else
      failed launch "$v: POST /runs answered $code"
      return 1
    fi
  done
  pass launch "run A $run_a, run B $run_b"
}

step_isolation() {
  local bad=0 pair user own other
  check() {  # check COOKIE-VARIABLE PATH EXPECTED-CODE LABEL
    api "$1" GET "$2"
    [ "$code" = "$3" ] || { failed isolation "$4: GET $2 answered $code, wanted $3"; bad=1; }
  }
  check SMOKE_COOKIE_A "/runs/$run_a" 200 "A reads own run"
  check SMOKE_COOKIE_B "/runs/$run_b" 200 "B reads own run"
  check SMOKE_COOKIE_B "/runs/$run_a" 404 "B on A's run"
  check SMOKE_COOKIE_A "/runs/$run_b" 404 "A on B's run"
  check SMOKE_COOKIE_ADMIN "/runs/$run_a" 404 "admin on A's run (no role exception)"
  for pair in "A $run_a $run_b" "B $run_b $run_a"; do
    read -r user own other <<<"$pair"
    api "SMOKE_COOKIE_$user" GET "/runs?limit=200"
    if ! grep -q "$own" "$tmp/out" || grep -q "$other" "$tmp/out"; then
      failed isolation "$user's list must hold $own and not $other"; bad=1
    fi
  done
  [ $bad = 0 ] && pass isolation "own run 200, the other's 404, lists disjoint, admin 404"
}

step_admin_closed() {
  local bad=0 v p
  for v in A B; do
    for p in /admin/users /admin/groups /admin/audit; do
      api "SMOKE_COOKIE_$v" GET "$p"
      [ "$code" = 403 ] || { failed admin-closed "$v: GET $p answered $code, wanted 403"; bad=1; }
    done
  done
  [ $bad = 0 ] && pass admin-closed "A and B get 403 on /admin/users, /groups, /audit"
}

step_backup() {
  local newest age_days
  newest=$(kc exec deploy/spectio -c backup -- sh -c 'ls -1t /backups | head -n 1' 2>&1) || newest=
  [ -n "$newest" ] || { failed backup "nothing listed in /backups of the backup sidecar"; return 1; }
  # shellcheck disable=SC2016  # the script is for the container's shell
  age_days=$(kc exec deploy/spectio -c backup -- sh -c 'f=$(ls -1t /backups | head -n 1); echo $(( ( $(date +%s) - $(stat -c %Y "/backups/$f") ) / 86400 ))' 2>/dev/null) || age_days=
  case $age_days in
    '' | *[!0-9]*) failed backup "could not read the age of $newest" ;;
    *) if [ "$age_days" -lt 8 ]; then pass backup "newest copy $newest, $age_days day(s) old"
       else failed backup "newest copy $newest is $age_days days old, wanted under 8"; fi ;;
  esac
}

# T9 is design only (docs/research/access-levels-2026-12-09.md, docs/research/roles-t9-2026-12-17.md): the
# product has the instance roles admin and user. The tutor is a GROUP role (decision log, 2026-12-09), so its
# step looks for a group in GET /me where the session's role is tutor. Support and IT are undecided (inbox
# #205): their steps keep reading `principal.role` and SKIP until the product reports it. The expected
# answers below are the T9 design's, [assumed] until the spec fixes them.
role_session() {  # role_session NAME: 0 when the session exists and /me reports NAME
  local name=$1 var
  var=SMOKE_COOKIE_$(echo "$name" | tr '[:lower:]' '[:upper:]')
  have "$var" || { skip "role-$name" "no $var given"; return 1; }
  [ "$(who "$var" | cut -d' ' -f1)" = "$name" ] ||
    { skip "role-$name" "GET /me does not report the role '$name' (T9 not built; inbox #205)"; return 1; }
  return 0
}
# tutor_group VAR: the id of a group of /me whose `role` for this session is tutor; empty when none.
# GET /me today lists groups as {id, name} only (api/models.py MeGroup): no group role, so none is found.
tutor_group() {
  api "$1" GET /me; [ "$code" = 200 ] || return 1
  python3 -c 'import json,sys
for g in json.load(open(sys.argv[1])).get("principal", {}).get("groups", []):
    if g.get("role") == "tutor":
        print(g["id"]); break' "$tmp/out" 2>/dev/null
}
expect() {  # expect LABEL VAR METHOD PATH WANTED-CODE
  api "$2" "$3" "$4"
  [ "$code" = "$5" ] || { failed "$1" "$3 $4 answered $code, wanted $5"; roleok=0; }
}
step_roles() {
  local roleok tgroup
  # Tutor: a group role. The session's group must hold A's run (shared to it); B's run is outside it.
  if ! have SMOKE_COOKIE_TUTOR; then
    skip role-tutor "no SMOKE_COOKIE_TUTOR given"
  elif tgroup=$(tutor_group SMOKE_COOKIE_TUTOR) && [ -z "$tgroup" ]; then
    skip role-tutor "GET /me does not report group roles (principal.groups[] has id and name only): no group where the role is tutor"
  elif [ -n "$tgroup" ]; then
    roleok=1
    expect role-tutor SMOKE_COOKIE_TUTOR GET "/runs/$run_a" 200
    expect role-tutor SMOKE_COOKIE_TUTOR POST "/runs/$run_a:cancel" 403
    expect role-tutor SMOKE_COOKIE_TUTOR GET "/runs/$run_b" 404
    [ $roleok = 1 ] && pass role-tutor "group $tgroup: reads a member's run, cannot cancel it, 404 outside the group"
  else
    failed role-tutor "GET /me answered $code for the tutor session"
  fi
  if role_session support; then
    roleok=1
    expect role-support SMOKE_COOKIE_SUPPORT GET "/runs/$run_a" 200
    expect role-support SMOKE_COOKIE_SUPPORT GET "/runs/$run_a/logs" 200
    expect role-support SMOKE_COOKIE_SUPPORT POST "/runs/$run_a:cancel" 403
    expect role-support SMOKE_COOKIE_SUPPORT GET /admin/users 403
    [ $roleok = 1 ] && pass role-support "reads run and logs, cannot cancel, no /admin/users"
  fi
  if role_session it; then
    roleok=1
    expect role-it SMOKE_COOKIE_IT GET /admin/audit 200
    expect role-it SMOKE_COOKIE_IT GET /admin/users 200
    expect role-it SMOKE_COOKIE_IT POST "/runs/$run_a:cancel" 403
    [ $roleok = 1 ] && pass role-it "reads the audit log and users, cannot cancel a user's run"
  fi
}

step_preflight || exit 1
step_identities && step_launch && { step_isolation; step_admin_closed; step_roles; }
step_backup
[ $fail = 0 ] && echo "SMOKE dev-internal: PASS" || echo "SMOKE dev-internal: FAIL"
exit $fail

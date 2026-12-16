#!/usr/bin/env bash
# The G5 demo flow, LabID → Spectio → depictio, one function per step and one PASS/FAIL line per step:
#
#   bash dev/demo/g5-flow.sh --mock
#   bash dev/demo/g5-flow.sh --mock --labid-local
#   SPECTIO_URL=http://127.0.0.1:18080 SPECTIO_TOKEN=... bash dev/demo/g5-flow.sh
#
# --mock      LabID, Spectio and depictio are the stubs of dev/demo/stubs.py (first cut, no cluster needed).
# --labid-local  LabID is a real LabID-Server in docker compose (dev/demo/labid-local.sh), not the stub: the flow boots
#             it when it does not answer and stops it again when it booted it. Dataset and WorkflowRun go through
#             POST /api/v2/data_management/datasetcollections/register, read back from GET /api/v2/workflows/workflowruns/.
#             Needs docker, and about 4.3 GB for the (amd64) image on the first run.
# SPECTIO_URL a real Spectio (minikube through `kubectl port-forward`, dev/minikube/README.md) with an end-user
#             token in SPECTIO_TOKEN; LabID and depictio stay stubbed. Needs the personal-token slice in the
#             product (docs/research/interop-2026-12-15.md §6), which does not exist yet.
# Environment: G5_WORKFLOW (the workflow the run launches), G5_TEMPLATE (the depictio template),
#              G5_POLL_MAX (polls before giving up, 30), G5_POLL_S (seconds between polls, 0 with --mock, else 5).
# Exit 0 when every step passed, 1 otherwise, 2 on a usage error (an unknown flag included).
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mock=0 labid_local=0
for arg in "$@"; do
  case $arg in
    --mock) mock=1 ;;
    --labid-local) labid_local=1 ;;
    *) echo "usage: g5-flow.sh [--mock] [--labid-local]" >&2; exit 2 ;;
  esac
done
[ $mock = 1 ] || { [ -n "${SPECTIO_URL:-}" ] && [ -n "${SPECTIO_TOKEN:-}" ] ||
  { echo "g5-flow.sh: --mock, or SPECTIO_URL and SPECTIO_TOKEN" >&2; exit 2; }; }
workflow=${G5_WORKFLOW:-tests/pipelines/synthetic/nextflow}
template=${G5_TEMPLATE:-spectio-demo-run}
poll_max=${G5_POLL_MAX:-30}
poll_s=${G5_POLL_S:-$([ $mock = 1 ] && echo 0 || echo 5)}
fail=0
tmp=$(mktemp -d)
labid_started=0
cleanup() {
  [ -n "${stubs:-}" ] && kill "$stubs" 2>/dev/null && wait "$stubs" 2>/dev/null
  [ $labid_started = 1 ] && bash "$here/labid-local.sh" down >/dev/null 2>&1
  rm -rf "$tmp"
}
trap cleanup EXIT

pass() { echo "PASS $1 — $2"; }
failed() { echo "FAIL $1 — $2"; fail=1; }
# jget FILE KEY: a top-level string of a JSON file, empty when absent
jget() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2], ""))' "$1" "$2" 2>/dev/null; }
# http METHOD URL [BODY] [TOKEN]: the body lands in $tmp/out, the status is printed
http() {
  local args=(-s -o "$tmp/out" -w '%{http_code}' -X "$1" "$2" -H 'Content-Type: application/json')
  [ -n "${3:-}" ] && args+=(--data "$3")
  [ -n "${4:-}" ] && args+=(-H "Authorization: Bearer $4")
  curl "${args[@]}" || true  # prints 000 when nothing answers
}

# shellcheck disable=SC2154  # labid, spectio and depictio come from the ports file
step_start_services() {
  python3 "$here/stubs.py" "$tmp/ports" & stubs=$!
  for _ in $(seq 50); do [ -s "$tmp/ports" ] && break; sleep 0.1; done
  [ -s "$tmp/ports" ] || { failed services "the stubs did not start"; return 1; }
  # shellcheck disable=SC1091
  . "$tmp/ports"  # labid=, spectio=, depictio=
  LABID_URL=http://127.0.0.1:$labid DEPICTIO_URL=http://127.0.0.1:$depictio
  local labid_what="LabID stub"
  if [ $labid_local = 1 ]; then
    labid_what="LabID (real, docker compose)"
    LABID_URL=http://127.0.0.1:${LABID_PORT:-18000}
    if ! curl -sf "$LABID_URL/api/v2/version/" >/dev/null; then
      labid_started=1  # the trap stops it, also when the boot fails half-way
      bash "$here/labid-local.sh" up >"$tmp/labid-up.log" 2>&1 ||
        { failed services "LabID did not boot (log tail: $(tail -n 2 "$tmp/labid-up.log" | tr '\n' ' '))"; return 1; }
    fi
    labid_token=$(bash "$here/labid-local.sh" token) && [ -n "$labid_token" ] ||
      { failed services "no LabID token"; return 1; }
  fi
  if [ $mock = 1 ]; then
    SPECTIO_URL=http://127.0.0.1:$spectio SPECTIO_TOKEN=demo-user-token
    pass services "$labid_what, Spectio and depictio stubs up"
  else
    pass services "$labid_what and depictio stubs up, Spectio at $SPECTIO_URL"
  fi
}

# --- the real LabID (LabID-Server, pinned by labid-local.sh) ---
# labid_register BODY: POST the registration payload (the one route of data and WorkflowRun), the answer is in $tmp/out
labid_register() { http POST "$LABID_URL/api/v2/data_management/datasetcollections/register/" "$1" "$labid_token"; }
# labid_id ROUTE [NAME]: the id of the first (or the NAME-d) object of a LabID list route
labid_id() {
  http GET "$LABID_URL/api/v2/$1" '' "$labid_token" >/dev/null
  python3 - "$tmp/out" "${2:-}" <<'EOF'
import json, sys
for r in json.load(open(sys.argv[1]))["results"]:
    n = r["name"]["value"]
    n = n["name"] if isinstance(n, dict) else n
    if not sys.argv[2] or n == sys.argv[2]:
        print(r["id"]["value"])
        break
EOF
}
# labid_payload DIR NAME STUDY FILE… [--workflowversion ID]: the registration payload for FILEs under DIR (a path on the
# LabID volume); with a workflow version, the files are the OUTPUT of an imported RO-Crate WorkflowRun
labid_payload() {
  python3 - "$@" <<'EOF'
import json, sys
d, name, study, *files = sys.argv[1:]
wv = files.pop(files.index("--workflowversion") + 1) if "--workflowversion" in files else None
files = [f for f in files if f != "--workflowversion"]
ds = {"name": name, "owner": "admin", "owned_by": "SYSTEM_GROUP", "collection": "c1", "new": True,
      "studies": [study], "datafiles": [{"uri": f"{d}/{f}"} for f in files]}
body = {"input_dir": d, "owned_by": "SYSTEM_GROUP", "collections": [{"id": "c1", "name": name, "new": True}],
        "datasets": [ds]}
if wv:
    ds["data_type"] = "OUTPUT"
    body["workflowrun"] = {"name": name, "new": True, "workflowversion": wv, "status": "SUCCESS",
                           "is_imported_rocrate": True}
print(json.dumps(body))
EOF
}

step_register_data_labid() {
  local code dir=/tmp/Data/Other/g5-inputs-$$ name=g5-demo-sample-$$ study
  mkdir "$tmp/inputs" && : >"$tmp/inputs/reads_1.fq.gz" && : >"$tmp/inputs/reads_2.fq.gz"
  bash "$here/labid-local.sh" put "$tmp/inputs" "$dir" >/dev/null 2>&1 ||
    { failed register-data "could not copy the reads into LabID"; return; }
  study=$(labid_id core/studies/ g5-demo-study)
  code=$(labid_register "$(labid_payload "$dir" "$name" "$study" reads_1.fq.gz reads_2.fq.gz)")
  dataset=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["datasets"][0]["id"])' "$tmp/out" 2>/dev/null)
  { [ "$code" = 200 ] || [ "$code" = 201 ]; } && [ -n "$dataset" ] && pass register-data "LabID dataset $dataset (real LabID)" ||
    failed register-data "LabID answered HTTP $code: $(head -c 200 "$tmp/out")"
}

step_register_data() {
  [ $labid_local = 1 ] && { step_register_data_labid; return; }
  local code
  code=$(http POST "$LABID_URL/api/datasets" '{"name":"g5-demo-sample","files":["reads_1.fq.gz","reads_2.fq.gz"]}')
  dataset=$(jget "$tmp/out" id)
  [ "$code" = 201 ] && [ -n "$dataset" ] && pass register-data "LabID dataset $dataset" ||
    failed register-data "LabID answered HTTP $code"
}

step_token_scope_refused() {
  # A token without runs:launch must not launch: the end-user token is scoped (auth §3).
  [ $mock = 1 ] || { echo "SKIP token-scope — against a real Spectio (no read-only token given)"; return; }
  local code
  code=$(http POST "$SPECTIO_URL/api/v1/runs" '{"workflow":"x","inputs":["x"]}' demo-read-only)
  [ "$code" = 403 ] && pass token-scope "a runs:read-only token is refused (403)" ||
    failed token-scope "a runs:read-only token got HTTP $code, expected 403"
}

step_launch() {
  local code
  code=$(http POST "$SPECTIO_URL/api/v1/runs" \
    "{\"workflow\":\"$workflow\",\"inputs\":[\"labid://$dataset/reads_1.fq.gz\",\"labid://$dataset/reads_2.fq.gz\"]}" \
    "$SPECTIO_TOKEN")
  run=$(jget "$tmp/out" id)
  [ "$code" = 201 ] && [ -n "$run" ] && pass launch "run $run, end-user token" ||
    failed launch "POST /api/v1/runs answered HTTP $code"
}

step_poll() {
  local code state="" i
  for i in $(seq "$poll_max"); do
    code=$(http GET "$SPECTIO_URL/api/v1/runs/$run" '' "$SPECTIO_TOKEN")
    state=$(jget "$tmp/out" state)
    case $state in succeeded | failed | cancelled) break ;; esac
    sleep "$poll_s"
  done
  [ "$code" = 200 ] && [ "$state" = succeeded ] && pass poll "run $run succeeded after $i polls" ||
    failed poll "run $run is '$state' (HTTP $code) after $i polls"
}

step_crate() {
  local code
  code=$(http GET "$SPECTIO_URL/api/v1/runs/$run/ro-crate" '' "$SPECTIO_TOKEN")
  cp "$tmp/out" "$tmp/crate.json"
  if [ "$code" = 200 ] && python3 - "$tmp/crate.json" <<'EOF'
import json, sys
g = json.load(open(sys.argv[1]))["@graph"]
root = next(e for e in g if e["@id"] == "./")
profiles = {c["@id"] for c in root["conformsTo"]}
assert "https://w3id.org/ro/wfrun/process/0.5" in profiles, profiles
assert any(e["@type"] == "CreateAction" for e in g)
EOF
  then pass ro-crate "Workflow Run RO-Crate (WRROC 0.5 process profile, one CreateAction)"
  else failed ro-crate "GET /runs/$run/ro-crate answered HTTP $code or is not a Workflow Run Crate"; fi
}

step_register_workflowrun_labid() {
  local code dir=/tmp/Data/Other/g5-crate-$$ name=spectio-run-$run study wv listed
  mkdir "$tmp/crate" && cp "$tmp/crate.json" "$tmp/crate/ro-crate-metadata.json"
  bash "$here/labid-local.sh" put "$tmp/crate" "$dir" >/dev/null 2>&1 ||
    { failed workflowrun "could not copy the crate into LabID"; return; }
  study=$(labid_id core/studies/ g5-demo-study)
  wv=$(labid_id workflows/workflowversions/)
  code=$(labid_register "$(labid_payload "$dir" "$name" "$study" ro-crate-metadata.json --workflowversion "$wv")")
  workflowrun=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["workflowrun"]["id"])' "$tmp/out" 2>/dev/null)
  { [ "$code" = 200 ] || [ "$code" = 201 ]; } && [ -n "$workflowrun" ] ||
    { failed workflowrun "LabID answered HTTP $code: $(head -c 200 "$tmp/out")"; return; }
  listed=$(labid_id workflows/workflowruns/ "$name")
  [ "$listed" = "$workflowrun" ] && pass workflowrun "LabID WorkflowRun $workflowrun, listed by GET /workflows/workflowruns/" ||
    failed workflowrun "WorkflowRun $workflowrun is not listed by GET /workflows/workflowruns/"
}

step_register_workflowrun() {
  [ $labid_local = 1 ] && { step_register_workflowrun_labid; return; }
  local code crate
  crate=$(cat "$tmp/crate.json")
  code=$(http POST "$LABID_URL/api/workflowruns" \
    "{\"dataset\":\"$dataset\",\"spectio_run\":\"$SPECTIO_URL/runs/$run\",\"ro_crate\":$crate}")
  workflowrun=$(jget "$tmp/out" id)
  [ "$code" = 201 ] && [ -n "$workflowrun" ] && pass workflowrun "LabID WorkflowRun $workflowrun" ||
    failed workflowrun "LabID answered HTTP $code"
}

step_send_to_depictio() {
  local code url
  code=$(http POST "$DEPICTIO_URL/api/v1/dashboards/from-template" \
    "{\"template\":\"$template\",\"ro_crate_url\":\"$SPECTIO_URL/api/v1/runs/$run/ro-crate\",\"labid_workflowrun\":\"$workflowrun\"}")
  url=$(jget "$tmp/out" url)
  [ "$code" = 201 ] && [ -n "$url" ] && pass send-to-depictio "dashboard $url from template $template" ||
    failed send-to-depictio "depictio answered HTTP $code"
}

# Each step needs the one before it: stop at the first failure.
for step in start_services register_data token_scope_refused launch poll crate register_workflowrun send_to_depictio; do
  "step_$step" || true
  [ $fail = 0 ] || break
done
[ $fail = 0 ] && echo "RESULT g5-flow pass" || echo "RESULT g5-flow fail"
exit "$fail"

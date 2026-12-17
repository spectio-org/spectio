#!/usr/bin/env bash
# The G5 demo flow, LabID → Spectio → depictio, one function per step and one PASS/FAIL line per step:
#
#   bash dev/demo/g5-flow.sh --mock
#   bash dev/demo/g5-flow.sh --mock --labid-local
#   bash dev/demo/g5-flow.sh --mock --depictio-local
#   SPECTIO_URL=http://127.0.0.1:18080 SPECTIO_TOKEN=... bash dev/demo/g5-flow.sh
#
# --mock      LabID, Spectio and depictio are the stubs of dev/demo/stubs.py (first cut, no cluster needed).
# --labid-local  LabID is a real LabID-Server in docker compose (dev/demo/labid-local.sh), not the stub: the flow boots
#             it when it does not answer and stops it again when it booted it. Dataset and WorkflowRun go through
#             POST /api/v2/data_management/datasetcollections/register, read back from GET /api/v2/workflows/workflowruns/.
#             Needs docker, and about 4.3 GB for the (amd64) image on the first run.
# --depictio-local  depictio is a real depictio (dev/demo/depictio-local.sh, docker compose, single-user mode), not the
#             stub: the flow boots it when it does not answer and stops it again when it booted it (G5_DEPICTIO_KEEP=1 leaves
#             it up to open the dashboard). The run's output folder (qc/, multiqc/, quant/ of the synthetic pipeline) is
#             mounted into depictio, and POST /depictio/api/v1/projects/from_run creates a project and a dashboard from the
#             template dev/demo/depictio/template/spectio/synthetic/1.0.0 (docs: dev/demo/README.md). With --mock the output
#             folder is written by dev/demo/depictio/synth-results.py (the mock Spectio runs no engine). Needs docker, and
#             about 1.5 GB of images on the first run.
# SPECTIO_URL a real Spectio (minikube through `kubectl port-forward`: dev/demo/g5-minikube.sh sets it all up) with a
#             personal access token (`spt_`, runs:read + runs:launch) in SPECTIO_TOKEN, and optionally a runs:read-only
#             one in SPECTIO_READ_TOKEN for the token-scope step; LabID and depictio stay stubbed. G5_WORKFLOW is then a
#             path inside the server pod, launched with G5_ENGINE (nextflow) and the profiles of G5_PROFILES ("test local").
#             The product has no RO-Crate route yet: the crate is built from GET /runs/{id} by dev/demo/crate-from-run.py.
# Environment: G5_WORKFLOW (the workflow the run launches), G5_TEMPLATE (the depictio template, stub only: the real
#              one is spectio/synthetic/1.0.0), G5_DEPICTIO_RESULTS, G5_DEPICTIO_PORT, G5_DEPICTIO_KEEP (see above),
#              G5_POLL_MAX (polls before giving up, 30), G5_POLL_S (seconds between polls, 0 with --mock, else 5).
# Exit 0 when every step passed, 1 otherwise, 2 on a usage error (an unknown flag included).
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mock=0 labid_local=0 depictio_local=0
for arg in "$@"; do
  case $arg in
    --mock) mock=1 ;;
    --labid-local) labid_local=1 ;;
    --depictio-local) depictio_local=1 ;;
    *) echo "usage: g5-flow.sh [--mock] [--labid-local] [--depictio-local]" >&2; exit 2 ;;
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
labid_started=0 depictio_started=0
cleanup() {
  [ -n "${stubs:-}" ] && kill "$stubs" 2>/dev/null && wait "$stubs" 2>/dev/null
  [ $labid_started = 1 ] && bash "$here/labid-local.sh" down >/dev/null 2>&1
  [ $depictio_started = 1 ] && [ "${G5_DEPICTIO_KEEP:-0}" != 1 ] && bash "$here/depictio-local.sh" down >/dev/null 2>&1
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

# --- the real depictio (public images, dev/demo/depictio/compose.yml) ---
# The run's output folder is mounted read-only into depictio, so it is filled before the boot. A folder that is not empty
# and was not made by this flow is never emptied: it may be someone's data.
start_depictio_local() {
  export G5_DEPICTIO_RESULTS=${G5_DEPICTIO_RESULTS:-$here/depictio/.results}
  export G5_DEPICTIO_PORT=${G5_DEPICTIO_PORT:-15080} G5_DEPICTIO_API_PORT=${G5_DEPICTIO_API_PORT:-18058}
  DEPICTIO_VIEWER=http://127.0.0.1:$G5_DEPICTIO_PORT
  DEPICTIO_URL=$DEPICTIO_VIEWER/depictio/api/v1
  mkdir -p "$G5_DEPICTIO_RESULTS"
  if [ -n "$(ls -A "$G5_DEPICTIO_RESULTS")" ]; then
    [ -f "$G5_DEPICTIO_RESULTS/.g5-results" ] ||
      { failed services "$G5_DEPICTIO_RESULTS is not empty and was not made by this flow: not touched"; return 1; }
    find "$G5_DEPICTIO_RESULTS" -mindepth 1 -delete
  fi
  : >"$G5_DEPICTIO_RESULTS/.g5-results"
  python3 "$here/depictio/synth-results.py" "$G5_DEPICTIO_RESULTS" ||
    { failed services "could not write the run's output folder"; return 1; }
  if ! curl -sf "http://127.0.0.1:$G5_DEPICTIO_API_PORT/health" >/dev/null; then
    depictio_started=1  # the trap stops it, also when the boot fails half-way
    bash "$here/depictio-local.sh" up >"$tmp/depictio-up.log" 2>&1 ||
      { failed services "depictio did not boot (log tail: $(tail -n 2 "$tmp/depictio-up.log" | tr '\n' ' '))"; return 1; }
  fi
}

# shellcheck disable=SC2154  # labid, spectio and depictio come from the ports file
step_start_services() {
  python3 "$here/stubs.py" "$tmp/ports" & stubs=$!
  for _ in $(seq 50); do [ -s "$tmp/ports" ] && break; sleep 0.1; done
  [ -s "$tmp/ports" ] || { failed services "the stubs did not start"; return 1; }
  # shellcheck disable=SC1091
  . "$tmp/ports"  # labid=, spectio=, depictio=
  LABID_URL=http://127.0.0.1:$labid DEPICTIO_URL=http://127.0.0.1:$depictio
  local labid_what="LabID stub" depictio_what="depictio stub"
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
  if [ $depictio_local = 1 ]; then
    start_depictio_local || return 1
    depictio_what="depictio (real, docker compose)"
  fi
  if [ $mock = 1 ]; then
    SPECTIO_URL=http://127.0.0.1:$spectio SPECTIO_TOKEN=demo-user-token
    pass services "$labid_what, Spectio stub and $depictio_what up"
  else
    pass services "$labid_what and $depictio_what up, Spectio at $SPECTIO_URL"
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
  local code read_token=demo-read-only
  if [ $mock = 0 ]; then
    read_token=${SPECTIO_READ_TOKEN:-}
    [ -n "$read_token" ] || { echo "SKIP token-scope — against a real Spectio (no SPECTIO_READ_TOKEN given)"; return; }
  fi
  code=$(http POST "$SPECTIO_URL/api/v1/runs" '{"workflow":{"location":"x","engine":"nextflow"}}' "$read_token")
  [ "$code" = 403 ] && pass token-scope "a runs:read-only token is refused (403)" ||
    failed token-scope "a runs:read-only token got HTTP $code, expected 403"
}

# The real launch body (LaunchIn of runs_write.py) has no inputs field: the LabID dataset is named in the run name.
step_launch_real() {
  local code body
  body=$(python3 -c 'import json,sys; print(json.dumps({"workflow": {"location": sys.argv[1], "engine": sys.argv[2]},
    "name": sys.argv[3], "profiles": sys.argv[4].split()}))' "$workflow" "${G5_ENGINE:-nextflow}" "g5 labid:$dataset" \
    "${G5_PROFILES:-test local}")
  code=$(http POST "$SPECTIO_URL/api/v1/runs" "$body" "$SPECTIO_TOKEN")
  run=$(jget "$tmp/out" id)
  [ "$code" = 202 ] && [ -n "$run" ] && pass launch "run $run, personal access token (real Spectio)" ||
    failed launch "POST /api/v1/runs answered HTTP $code: $(head -c 300 "$tmp/out")"
}

step_launch() {
  [ $mock = 1 ] || { step_launch_real; return; }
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

check_crate() {  # $tmp/crate.json is a Workflow Run Crate: WRROC 0.5 process profile, one CreateAction
  python3 - "$tmp/crate.json" <<'EOF'
import json, sys
g = json.load(open(sys.argv[1]))["@graph"]
root = next(e for e in g if e["@id"] == "./")
profiles = {c["@id"] for c in root["conformsTo"]}
assert "https://w3id.org/ro/wfrun/process/0.5" in profiles, profiles
assert any(e["@type"] == "CreateAction" for e in g)
EOF
}

step_crate_real() {  # the run detail through the real API, the crate built from it here (no product route yet)
  local code
  code=$(http GET "$SPECTIO_URL/api/v1/runs/$run" '' "$SPECTIO_TOKEN")
  [ "$code" = 200 ] && python3 "$here/crate-from-run.py" "$tmp/out" "labid://$dataset/reads_1.fq.gz" \
    "labid://$dataset/reads_2.fq.gz" >"$tmp/crate.json" && check_crate &&
    pass ro-crate "Workflow Run RO-Crate built from GET /runs/$run (WRROC 0.5 process profile; no product route yet)" ||
    failed ro-crate "GET /runs/$run answered HTTP $code, or the crate built from it is not a Workflow Run Crate"
}

step_crate() {
  [ $mock = 1 ] || { step_crate_real; return; }
  local code
  code=$(http GET "$SPECTIO_URL/api/v1/runs/$run/ro-crate" '' "$SPECTIO_TOKEN")
  cp "$tmp/out" "$tmp/crate.json"
  if [ "$code" = 200 ] && check_crate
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

# The real hand-off: POST /depictio/api/v1/projects/from_run (depictio: projects_endpoints/routes.py create_project_from_run,
# body FromRunRequest in from_run.py) names a template and the run's output folder; depictio creates the project, imports the
# template's dashboard and hands the ingestion to its Celery worker, polled on GET /projects/refresh_manifest/{run_id}.
# GET /dashboards/get/{id} is the dashboard document the viewer opens at /dashboard/{id}.
# dget FILE EXPR: a Python expression over the depictio answer FILE (parsed as `d`; the answer may hold raw newlines)
dget() { python3 -c 'import json,sys; d=json.loads(open(sys.argv[1]).read(), strict=False); print(eval(sys.argv[2]))' "$1" "$2" 2>/dev/null; }
step_send_to_depictio_local() {
  local template=spectio/synthetic/1.0.0 code body project run_id id i status
  body=$(python3 -c 'import json,sys; print(json.dumps({"data_root": "/g5-results", "template_id": sys.argv[1], "project_name": sys.argv[2],
    "description": sys.argv[3]}))' "$template" "spectio-run-$run-$$" "Spectio run $SPECTIO_URL/api/v1/runs/$run, LabID WorkflowRun $workflowrun")
  code=$(http POST "$DEPICTIO_URL/projects/from_run" "$body")
  project=$(dget "$tmp/out" 'd.get("project_id") or ""') run_id=$(dget "$tmp/out" 'd.get("run_id") or ""')
  id=$(dget "$tmp/out" '(d["dashboards"][0]["dashboard_id"] if d.get("dashboards") and d["dashboards"][0]["success"] else "")')
  [ "$code" = 200 ] && [ -n "$project" ] && [ -n "$run_id" ] && [ -n "$id" ] ||
    { failed send-to-depictio "POST /projects/from_run answered HTTP $code: $(head -c 300 "$tmp/out")"; return; }
  for i in $(seq 60); do  # the ingestion runs on a worker: done when every collection is "ingested"
    code=$(http GET "$DEPICTIO_URL/projects/refresh_manifest/$run_id")
    status=$(dget "$tmp/out" '",".join(sorted({r["status"] for r in d["refreshed"]})) if d.get("success") else "running"')
    [ "$status" = ingested ] && break
    sleep 2
  done
  [ "$status" = ingested ] ||
    { failed send-to-depictio "the ingestion of project $project ended as '$status' (HTTP $code) after $i polls"; return; }
  code=$(http GET "$DEPICTIO_URL/dashboards/get/$id")
  [ "$code" = 200 ] && [ "$(dget "$tmp/out" 'd.get("title")')" = "Spectio synthetic run" ] &&
    pass send-to-depictio "dashboard $DEPICTIO_VIEWER/dashboard/$id from template $template, $(dget "$tmp/out" 'len(d.get("stored_metadata") or [])') components, data ingested" ||
    failed send-to-depictio "GET /dashboards/get/$id answered HTTP $code"
}

step_send_to_depictio() {
  [ $depictio_local = 1 ] && { step_send_to_depictio_local; return; }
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

#!/usr/bin/env bash
# Restore drill for a Kubernetes dev instance of Spectio: note a run that exists before the backup,
# back the database up (`spectio admin backup` in the backup sidecar), scale the Deployment to zero,
# restore that backup in a one-off pod built from the live Deployment, scale up, check the run back.
#   bash dev/smoke/dev-internal-restore.sh [--dry-run]      # the default: the steps printed, nothing called
#   bash dev/smoke/dev-internal-restore.sh --yes --namespace NS --context CTX [--run-id ID]
# The namespace and context come only from the arguments or RESTORE_NAMESPACE / RESTORE_KUBE_CONTEXT,
# never from this file (the repository is public). A real run needs --yes and both; an unknown or
# missing argument, or a namespace or context holding "prod" in any letter case, exits 2. A real run
# logs to restore-drill-<UTC stamp>.log in the current directory or $RESTORE_LOG_DIR. CAUTION: a
# restore puts the database back to the moment of the backup (writes between the backup and the
# scale-down are lost) and clears the sessions: all users sign in again, and revocations made after
# the backup (users disabled, runner credentials revoked) must be applied again. No database file is
# deleted or overwritten here: the one a restore replaces is kept, as spectio.db.before-restore.
# Exit 0 on PASS, 1 on FAIL, 2 on a usage error.
set -uo pipefail

usage() { echo "usage: dev-internal-restore.sh [--dry-run] | --yes --namespace NS --context CTX [--run-id ID] (or RESTORE_NAMESPACE, RESTORE_KUBE_CONTEXT)" >&2; exit 2; }
dry=1 ns= ctx= run_id=
while [ $# -gt 0 ]; do
  case $1 in
    --dry-run) dry=1 ;;
    --yes) dry=0 ;;
    --namespace) [ $# -ge 2 ] || usage; ns=$2; shift ;;
    --context) [ $# -ge 2 ] || usage; ctx=$2; shift ;;
    --run-id) [ $# -ge 2 ] || usage; run_id=$2; shift ;;
    *) usage ;;
  esac
  shift
done
ns=${ns:-${RESTORE_NAMESPACE:-}}
ctx=${ctx:-${RESTORE_KUBE_CONTEXT:-}}
for v in "$ns" "$ctx"; do
  case $v in *[Pp][Rr][Oo][Dd]*) echo "dev-internal-restore.sh: refusing a namespace or context that holds 'prod': $v" >&2; exit 2 ;; esac
done
id_re='^run_[0-9A-HJKMNP-TV-Z]{26}$'  # run_ and a ULID, Crockford base32 (ids.py)
[ -z "$run_id" ] || printf '%s' "$run_id" | grep -Eq "$id_re" ||
  { echo "dev-internal-restore.sh: not a run id: $run_id" >&2; exit 2; }
steps=(
  "preflight|deploy/spectio is rolled out at 1 replica, and no pod spectio-restore exists"
  "note-run|a run that exists before the backup is noted (--run-id checked, else the newest run)"
  "backup|spectio admin backup --to /backups in the backup sidecar, the file name checked"
  "manifest|the restore pod is built from the live Deployment (this file holds no image or registry)"
  "scale-down|deploy/spectio to 0 replicas, the server pods waited gone"
  "restore|the pod applied, its phase polled to Succeeded or Failed, its log printed, the pod deleted"
  "scale-up|back to 1 replica, rollout, /health/ready in the spectio container, the noted run back"
)
if [ $dry = 1 ]; then
  echo "dev-internal restore drill (dry run: nothing is called, no file is written)"
  n=0
  for s in "${steps[@]}"; do n=$((n + 1)); echo "step $n  ${s%%|*} — ${s#*|}"; done
  echo "a real run needs --yes --namespace NS --context CTX; a restore clears the sessions (all users sign in again)"
  exit 0
fi
[ -n "$ns" ] && [ -n "$ctx" ] || { echo "dev-internal-restore.sh: a real run needs --namespace and --context (or RESTORE_NAMESPACE, RESTORE_KUBE_CONTEXT)" >&2; exit 2; }
# every line of a real run goes to the terminal and to a dated log, without losing the exit status
log_dir=${RESTORE_LOG_DIR:-.}
[ -d "$log_dir" ] && [ -w "$log_dir" ] || { echo "dev-internal-restore.sh: not a writable directory: $log_dir" >&2; exit 2; }
log="$log_dir/restore-drill-$(date -u +%Y%m%dT%H%M%SZ).log"
tmp=$(mktemp -d) || { echo "dev-internal-restore.sh: mktemp failed" >&2; exit 1; }
mkfifo "$tmp/log"
# the logger outlives a hang-up or a kill of the group: the cleanup's messages (and it) need a reader
(trap '' INT TERM HUP; exec tee -a "$log" < "$tmp/log") &
tee_pid=$!
exec > "$tmp/log" 2>&1
scaled=0 scaled_up=0 scale_failed=0 pod_applied=0 pod_phase= file= note=
pass() { echo "PASS $1 — $2"; }
die() { echo "FAIL $1 — $2"; exit 1; }
kc() { kubectl --context "$ctx" -n "$ns" "$@"; }
# on any non-zero exit or interrupt: undo what was asked for, and say what state the database is in
cleanup() {
  local st=$? i
  if [ "$st" -ne 0 ] && [ "$scaled" = 1 ]; then
    echo "-- cleanup: the drill failed or was interrupted; delete the restore pod, wait for it to be gone"
    for i in $(seq 1 12); do
      kc delete pod spectio-restore --ignore-not-found >/dev/null 2>&1
      kc get pod spectio-restore >/dev/null 2>&1 || break
      sleep 5
    done
    if [ "$scaled_up" = 0 ]; then
      echo "-- scale deploy/spectio back to 1 replica"
      kc scale deploy/spectio --replicas=1 >/dev/null 2>&1 && scaled_up=1 || scale_failed=1
    fi
    if [ "$scale_failed" = 1 ]; then
      echo "-- the scale-up failed or is not finished; run it by hand:"
      echo "   kubectl --context '$ctx' -n '$ns' scale deploy/spectio --replicas=1"
      echo "   kubectl --context '$ctx' -n '$ns' rollout status deploy/spectio --timeout=240s"
    fi
    if [ "$pod_applied" = 0 ]; then
      echo "-- the database is unchanged: the restore pod was never applied"
    elif [ "$pod_phase" = Succeeded ]; then
      echo "-- the database was restored from $file; the previous database is kept as spectio.db.before-restore in the database directory"
    else
      echo "-- the database state is unknown: check for spectio.db.before-restore next to spectio.db"
      [ "$pod_phase" = Failed ] && echo "   the restore pod failed; its log was printed above"
    fi
  fi
  rm -rf "$tmp"
  exec 1>&- 2>&-
  wait "$tee_pid" 2>/dev/null
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

echo "-- step 1  preflight (namespace $ns, context $ctx, log $log)"
kc rollout status deploy/spectio --timeout=60s >/dev/null 2>&1 || die preflight "deploy/spectio is not rolled out"
rep=$(kc get deploy spectio -o jsonpath='{.spec.replicas}' 2>/dev/null) || rep=
[ "$rep" = 1 ] || die preflight "deploy/spectio runs ${rep:-?} replica(s), wanted 1"
kc get pod spectio-restore >/dev/null 2>&1 && die preflight "a pod spectio-restore already exists; delete it first"
pass preflight "deploy/spectio rolled out at 1 replica, no spectio-restore pod"

echo "-- step 2  note-run"
# the id is argv to python, never pasted into the code; SPECTIO_DB_DIR is read inside the pod
py_runs='import os, sqlite3, sys
db = os.path.join(os.environ["SPECTIO_DB_DIR"], "spectio.db")
conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=30)
sql = "SELECT id FROM runs WHERE id = ?" if len(sys.argv) > 1 else "SELECT id FROM runs ORDER BY created_at DESC, id DESC LIMIT 1"
row = conn.execute(sql, sys.argv[1:2]).fetchone()
print(row[0] if row else "")'
if [ -n "$run_id" ]; then set -- "$run_id"; miss="no run $run_id in the database"
else set --; miss="no run in the database at all: nothing to check the restore against"; fi
note=$(kc exec deploy/spectio -c spectio -- /opt/spectio/bin/python -c "$py_runs" "$@") || die note-run "kubectl exec into the spectio container failed"
[ -n "$note" ] || die note-run "$miss"
printf '%s' "$note" | grep -Eq "$id_re" || die note-run "the database answered something else than a run id: $note"
pass note-run "run $note noted (it exists before the backup)"

echo "-- step 3  backup"
out=$(kc exec deploy/spectio -c backup -- spectio admin backup --to /backups) || die backup "spectio admin backup failed in the backup sidecar"
echo "$out"
file=$(basename "$(printf '%s\n' "$out" | sed -n 's/^backup \([^ ]*\) revision.*/\1/p')")  # as tests/k8s/restore.sh
[ -n "$file" ] || die backup "no backup file name in the answer"
printf '%s\n' "$file" | grep -Eq '^spectio-[0-9]{8}T[0-9]{6}Z\.db$' || die backup "not a backup file name: $file"
pass backup "$file"

echo "-- step 4  manifest (from the live Deployment, before the scale-down)"
# built from the live Deployment, so this file holds no image or registry; the file name is argv
py_pod='import json, sys
spec = json.load(sys.stdin)["spec"]["template"]["spec"]
by = {c["name"]: c for c in spec["containers"]}
backup, server = by["backup"], by["spectio"]
env = list(server.get("env", []))  # the restore needs the server settings too, no duplicate names
names = {e["name"] for e in env}
env += [e for e in backup.get("env", []) if e["name"] not in names]
env_from, seen = [], set()
for f in server.get("envFrom", []) + backup.get("envFrom", []):
    key = f.get("configMapRef", {}).get("name"), f.get("secretRef", {}).get("name")
    if key not in seen:
        seen.add(key); env_from.append(f)
container = {"name": "restore", "env": env, "envFrom": env_from,
             "command": ["/usr/bin/tini", "--", "spectio", "admin", "restore", "/backups/" + sys.argv[1]]}
for k in ("image", "imagePullPolicy", "resources", "securityContext", "volumeMounts"):
    if k in backup: container[k] = backup[k]
pod = {"apiVersion": "v1", "kind": "Pod",
       "metadata": {"name": "spectio-restore", "labels": {"app.kubernetes.io/name": "spectio-restore"}},
       "spec": {"restartPolicy": "Never", "containers": [container]}}
for k in ("securityContext", "imagePullSecrets", "serviceAccountName", "automountServiceAccountToken",
          "enableServiceLinks", "nodeSelector", "tolerations", "affinity", "volumes"):
    if k in spec: pod["spec"][k] = spec[k]
json.dump(pod, sys.stdout, indent=2); print()'
manifest="$tmp/restore-pod.json"
kc get deploy spectio -o json | python3 -c "$py_pod" "$file" > "$manifest" ||
  die manifest "could not build the restore pod from the live Deployment"
pass manifest "spectio-restore built (image and mounts from the live Deployment)"

echo "-- step 5  scale-down"
scaled=1  # before the command: an interrupted scale-down is scaled back by the trap
kc scale deploy/spectio --replicas=0 >/dev/null || die scale-down "kubectl scale to 0 failed"
kc wait --for=delete pod -l app.kubernetes.io/name=spectio --timeout=120s >/dev/null ||
  die scale-down "the server pods are not gone after 120 s"
pass scale-down "deploy/spectio at 0 replicas, the server pods are gone"

echo "-- step 6  restore"
pod_applied=1  # before the command, like scaled
kc apply -f "$manifest" >/dev/null || die restore "kubectl apply of the restore pod failed"
for i in $(seq 1 90); do  # at most 15 min
  pod_phase=$(kc get pod spectio-restore -o jsonpath='{.status.phase}' 2>/dev/null) || pod_phase=
  case "$pod_phase" in Succeeded | Failed) break ;; esac
  sleep 10
done
echo "-- the restore pod's log:"
kc logs pod/spectio-restore || true
[ "$pod_phase" = Succeeded ] || die restore "the restore pod ended ${pod_phase:-without Succeeded or Failed within 15 min}"
kc delete pod spectio-restore >/dev/null || die restore "could not delete the restore pod"
for i in $(seq 1 30); do kc get pod spectio-restore >/dev/null 2>&1 || break; sleep 2; done
pass restore "restored from $file"

echo "-- step 7  scale-up"
kc scale deploy/spectio --replicas=1 >/dev/null || { scale_failed=1; die scale-up "kubectl scale to 1 failed"; }
scaled_up=1
kc rollout status deploy/spectio --timeout=240s >/dev/null || { scale_failed=1; die scale-up "the rollout did not finish within 240 s"; }
# the readiness probe's own check, run by hand
kc exec deploy/spectio -c spectio -- /opt/spectio/bin/python -c "import sys, http.client as h; c = h.HTTPConnection('127.0.0.1', 8080, timeout=10); c.request('GET', '/health/ready'); sys.exit(0 if c.getresponse().status == 200 else 1)" ||
  die scale-up "/health/ready did not answer 200 in the spectio container"
back=$(kc exec deploy/spectio -c spectio -- /opt/spectio/bin/python -c "$py_runs" "$note") || die scale-up "kubectl exec into the spectio container failed"
[ "$back" = "$note" ] || die scale-up "the noted run $note is not in the restored database"
pass scale-up "deploy/spectio rolled out, /health/ready 200, run $note back"
echo "PASS restore drill — $file restored into namespace $ns (context $ctx), run $note is back"
echo "  all sessions were cleared: every user signs in again; revocations made after the backup must be applied again"
exit 0

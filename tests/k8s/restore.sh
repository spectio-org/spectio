#!/usr/bin/env bash
# Backup and restore of the central Spectio on minikube (docs/plans/P4-multi-user.md §6): two users,
# a group, a share, a catalog entry and audit rows; back up (`spectio admin backup` in the backup
# sidecar); delete a user, the group, the share and the run; scale the Deployment to zero, restore in
# a one-off pod; scale up; the users, the run, the share, the catalog entry and the audit rows are
# back, and the session cookies issued before the backup are refused (a restore clears the sessions,
# so that a session revoked since the backup cannot come back): the users sign in again.
#
#   kubectl --context spectio apply -k deploy/k8s/overlays/minikube-central   # after certs.sh
#   bash tests/k8s/restore.sh
set -euo pipefail
# shellcheck source=tests/k8s/lib.sh
. "$(dirname "$0")/lib.sh"
REPO=$(cd "$LIB_DIR/../.." && pwd)

# whatever happens, leave the server running and no restore pod behind
trap 'kc delete pod spectio-restore --ignore-not-found >/dev/null 2>&1; kc scale deploy/spectio --replicas=1 >/dev/null 2>&1; cleanup' EXIT

forward
seed
make_pipeline
suffix=$(date +%s)

say "-- state to protect"
run=$(launch_run "$WORK/alice")
api "$WORK/thomas" POST /admin/groups "{\"name\": \"lab-$suffix\", \"members\": [\"$ALICE_ID\", \"$BOB_ID\"]}"; expect "group" 201
group=$(json id)
api "$WORK/alice" PUT "/runs/$run/shares/$group"; expect "share" 200
api "$WORK/thomas" POST /catalog "{\"name\": \"wf-$suffix\", \"engine\": \"nextflow\", \"location\": \"/var/lib/spectio/wf\"}"; expect "catalog entry" 201
api "$WORK/thomas" POST "/catalog/wf-$suffix:publish"; expect "published entry" 201
api "$WORK/bob" GET "/runs/$run"; expect "bob reads the shared run" 200
# the audit rows of the share, of the group and of the sign-ins (one page each: limit 100)
audit_rows() {
  local n=0 action
  for action in run.shared group.created; do
    api "$WORK/thomas" GET "/admin/audit?action=$action&limit=100"
    [ "$CODE" = 200 ] || fail "GET /admin/audit answered $CODE: $BODY"
    n=$((n + $(printf '%s' "$BODY" | python3 -c 'import json,sys; print(len(json.load(sys.stdin)["items"]))')))
  done
  echo "$n"
}
audit_before=$(audit_rows)
[ "$audit_before" -ge 2 ] || fail "no audit rows for the share and the group ($audit_before)"
say "audit rows (run.shared, group.created) before the backup: $audit_before"

# the sidecar makes its first copy a minute after the start and keeps one a day: let it come first
for _ in $(seq 1 60); do
  kc exec deploy/spectio -c backup -- sh -c 'ls /backups/spectio-*.json' >/dev/null 2>&1 && break
  sleep 3
done
say "-- backup (the sidecar's command, once by hand)"
out=$(kc exec deploy/spectio -c backup -- spectio admin backup --to /backups)
say "$out"
file=$(basename "$(printf '%s\n' "$out" | sed -n 's/^backup \([^ ]*\) revision.*/\1/p')")
[ -n "$file" ] || fail "no backup file in the answer"
# the name goes into a sed expression and a pod command: nothing else than a backup's name
printf '%s\n' "$file" | grep -Eq '^spectio-[0-9]{8}T[0-9]{6}Z\.db$' || fail "not a backup file name: $file"
kc exec deploy/spectio -c backup -- ls /backups >/dev/null

say "-- damage: delete the run, the group and its share, bob and the audit log"
# the run must have ended for the API to delete it; no runner exists, so end it directly
kc exec deploy/spectio -c spectio -- /opt/spectio/bin/python -c "
import sqlite3
c = sqlite3.connect('/var/lib/spectio/db/spectio.db', timeout=30)
c.execute(\"UPDATE runs SET state='failed', state_changed_at=datetime('now'), ended_at=datetime('now') WHERE id='$run'\")
c.commit()
"
api "$WORK/alice" POST /runs:delete "{\"ids\": [\"$run\"], \"directories\": false}"; expect "alice deletes the run" 200
api "$WORK/thomas" DELETE "/admin/groups/$group"; expect "the group is deleted (its share with it)" 204
kc exec deploy/spectio -c spectio -- /opt/spectio/bin/python -c "
import sqlite3
c = sqlite3.connect('/var/lib/spectio/db/spectio.db', timeout=30)
for sql in (
    'DELETE FROM sessions WHERE principal_id = \"$BOB_ID\"', 'DELETE FROM identities WHERE principal_id = \"$BOB_ID\"',
    'DELETE FROM users WHERE principal_id = \"$BOB_ID\"', 'DELETE FROM audit_log',
):
    c.execute(sql)
c.commit()
"
api "$WORK/alice" GET "/runs/$run"; expect "the run is gone" 404
api "$WORK/bob" GET /me; [ "$CODE" != 200 ] || fail "bob still signs in after his deletion"
say "ok   bob is gone ($CODE)"

say "-- scale to zero, restore in a one-off pod"
kc scale deploy/spectio --replicas=0 >/dev/null
kc wait --for=delete pod -l app.kubernetes.io/name=spectio --timeout=120s >/dev/null
kc delete pod spectio-restore --ignore-not-found >/dev/null
sed "s/@BACKUP_FILE@/$file/" "$REPO/deploy/k8s/restore-pod.yaml" | kc apply -f - >/dev/null
for _ in $(seq 1 60); do
  phase=$(kc get pod spectio-restore -o jsonpath='{.status.phase}')
  [ "$phase" = Succeeded ] || [ "$phase" = Failed ] && break
  sleep 2
done
kc logs pod/spectio-restore | tail -3 >&2
[ "$phase" = Succeeded ] || fail "the restore pod ended $phase"
kc delete pod spectio-restore >/dev/null

say "-- scale up"
kc scale deploy/spectio --replicas=1 >/dev/null
kc rollout status deploy/spectio --timeout=240s >/dev/null
# wait until the server answers, with any code (000 and 502 to 504: not yet)
for _ in $(seq 1 60); do
  api "$WORK/alice" GET /me
  case "$CODE" in 000 | 502 | 503 | 504) sleep 2 ;; *) break ;; esac
done

say "-- sessions are cleared, the users sign in again"
expect "alice's cookie from before the backup is refused" 401
api "$WORK/bob" GET /me; expect "bob's cookie from before the backup is refused" 401
for who in alice bob thomas; do sign_in "$who" "$WORK/$who" || fail "$who cannot sign in after the restore"; done
api "$WORK/alice" GET /me; expect "alice signs in again" 200

say "-- what must be back"
api "$WORK/alice" GET "/runs/$run"; expect "the run is back" 200
api "$WORK/bob" GET "/runs/$run"; expect "the share is back: bob reads the run" 200
api "$WORK/alice" GET "/runs/$run/shares"; expect "the share list" 200
case "$BODY" in *"$group"*) ;; *) fail "the share row is missing" ;; esac
api "$WORK/thomas" GET /admin/groups; expect "the groups" 200
case "$BODY" in *"lab-$suffix"*) ;; *) fail "the group is missing" ;; esac
api "$WORK/thomas" GET /admin/users; expect "the users" 200
case "$BODY" in *bob@spectio.test*) ;; *) fail "bob is missing" ;; esac
api "$WORK/bob" GET /catalog; expect "the catalog" 200
case "$BODY" in *"wf-$suffix"*) ;; *) fail "the catalog entry is missing" ;; esac
audit_after=$(audit_rows)
[ "$audit_after" -ge "$audit_before" ] || fail "audit rows: $audit_after after, $audit_before before"
say "ok   audit rows: $audit_before before the backup, $audit_after now"

echo "PASS restore: backup $file; users, group, share, run, catalog entry and $audit_after audit rows back after a restore; sessions cleared, users sign in again"

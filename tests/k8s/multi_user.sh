#!/usr/bin/env bash
# The automatable cases of docs/plans/P4-multi-user.md §5 (see multi_user.md) against the central
# Spectio on minikube: sign-in through Dex as thomas (admin), alice and bob; a run is private to
# its owner, sharing it with a group makes it readable (not cancellable) to a member, and an
# ordinary user gets 403 on /admin/*, on publishing to the catalog, and a forged runner credential
# is refused.
#
#   kubectl --context spectio apply -k deploy/k8s/overlays/minikube-central   # after certs.sh
#   bash tests/k8s/multi_user.sh
set -euo pipefail
# shellcheck source=tests/k8s/lib.sh
. "$(dirname "$0")/lib.sh"

forward
seed
make_pipeline
suffix=$(date +%s)

say "-- a private run"
run=$(launch_run "$WORK/alice")
api "$WORK/alice" GET "/runs/$run"; expect "alice reads her own run" 200
api "$WORK/bob" GET "/runs/$run"; expect "bob cannot read alice's private run (404, not 403)" 404
api "$WORK/bob" GET "/runs/$run/shares"; expect "bob cannot list its shares either" 404
api "$WORK/bob" GET "/runs?limit=200"; expect "bob lists his runs" 200
case "$BODY" in *"$run"*) fail "bob's list shows alice's private run" ;; esac
say "ok   bob's run list does not show it"
api "$WORK/thomas" GET "/runs/$run"; expect "the admin reads every run" 200
api "$WORK/thomas" POST "/runs/$run:cancel"; expect "the admin cannot cancel it" 403

say "-- sharing with a group"
api "$WORK/thomas" POST /admin/groups "{\"name\": \"lab-$suffix\", \"members\": [\"$ALICE_ID\", \"$BOB_ID\"]}"
expect "the admin creates a group with alice and bob" 201
group=$(json id)
api "$WORK/alice" PUT "/runs/$run/shares/$group"; expect "alice shares the run with the group" 200
api "$WORK/bob" GET "/runs/$run"; expect "bob, a group member, reads it" 200
api "$WORK/bob" GET "/runs?limit=200"; expect "bob lists runs" 200
case "$BODY" in *"$run"*) say "ok   the run is in bob's list" ;; *) fail "the shared run is not in bob's list" ;; esac
api "$WORK/bob" POST "/runs/$run:cancel"; expect "bob cannot cancel it (visible, not his: 403)" 403
api "$WORK/bob" PUT "/runs/$run/shares/$group"; expect "bob cannot share it further" 403
api "$WORK/alice" DELETE "/runs/$run/shares/$group"; expect "alice unshares" 204
api "$WORK/bob" GET "/runs/$run"; expect "bob lost it again" 404

say "-- an ordinary user and /admin"
for who in alice bob; do
  for path in /admin/users /admin/groups /admin/audit; do
    api "$WORK/$who" GET "$path"; expect "$who: GET $path" 403
  done
  api "$WORK/$who" POST /admin/users '{"email": "mallory@spectio.test"}'; expect "$who: POST /admin/users" 403
done
api "$WORK/thomas" GET /admin/audit; expect "the admin reads the audit log" 200
case "$BODY" in *run.shared*) say "ok   the audit log has the share" ;; *) fail "no run.shared row in the audit log" ;; esac

say "-- the shared catalog"
api "$WORK/thomas" POST /catalog "{\"name\": \"wf-$suffix\", \"engine\": \"nextflow\", \"location\": \"/var/lib/spectio/wf\"}"
expect "the admin saves an entry" 201
api "$WORK/alice" POST "/catalog/wf-$suffix:publish"; expect "alice cannot publish" 403
api "$WORK/thomas" POST "/catalog/wf-$suffix:publish"; expect "the admin publishes it" 201
for who in alice bob; do
  api "$WORK/$who" GET /catalog; expect "$who reads the catalog" 200
  case "$BODY" in *"wf-$suffix"*) say "ok   $who sees wf-$suffix" ;; *) fail "$who does not see the published entry" ;; esac
done

say "-- a forged runner credential"
CODE=$(curl_ "$WORK/none" --output /dev/null --write-out '%{http_code}' --header "Authorization: Bearer forged-$suffix" "$SPECTIO/api/v1/runner/poll")
[ "$CODE" = 401 ] || fail "a forged runner credential answered $CODE, wanted 401"
say "ok   forged credential on /runner/poll (401)"
CODE=$(curl_ "$WORK/none" --output /dev/null --write-out '%{http_code}' --header "Origin: $SPECTIO" \
  --header "Content-Type: application/json" --data '{"token": "forged"}' "$SPECTIO/api/v1/runner/connect")
[ "$CODE" = 401 ] || fail "a forged registration token answered $CODE, wanted 401"
say "ok   forged registration token on /runner/connect (401)"

echo "PASS multi_user: private run (404, the admin reads it and cannot cancel it), shared run readable and not cancellable, /admin 403, catalog publish, forged runner refused"

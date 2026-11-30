#!/usr/bin/env bash
# Sign a Dex static user in to the central Spectio on minikube through the real OIDC flow and
# check `GET /api/v1/me` shows her principal (docs/plans/P4-multi-user.md §5; T5 Lots 2 and 6).
#
#   kubectl --context spectio apply -k deploy/k8s/overlays/minikube-central   # after certs.sh
#   bash tests/k8s/dex_login.sh [user]            # default: alice
#
# The cluster is reached by port-forward (tests/k8s/lib.sh), no /etc/hosts edit. The user is
# invited first by thomas, the admin of SPECTIO_ADMIN_EMAILS, as an admin would.
set -euo pipefail
# shellcheck source=tests/k8s/lib.sh
. "$(dirname "$0")/lib.sh"

USER_NAME=${1:-alice}
forward
seed
case "$USER_NAME" in thomas | alice | bob) ;; *) fail "unknown Dex user $USER_NAME" ;; esac
api "$WORK/$USER_NAME" GET /me
[ "$CODE" = 200 ] || fail "GET /me answered $CODE: $BODY"
say "$BODY"
email=$(json principal.email); role=$(json principal.role); id=$(json principal.id)
[ "$email" = "$USER_NAME@spectio.test" ] || fail "/me shows $email"
want=user; [ "$USER_NAME" != thomas ] || want=admin
[ "$role" = "$want" ] || fail "$USER_NAME has role $role, not $want"
# a second, uninvited-looking request without a cookie is refused: the session is what let her in
api "$WORK/none" GET /me
[ "$CODE" = 401 ] || [ "$CODE" = 403 ] || fail "GET /me without a session answered $CODE"
echo "PASS dex_login: $USER_NAME signed in through Dex; /me shows $email, role $role, principal $id"

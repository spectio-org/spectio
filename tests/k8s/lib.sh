# Shared by dex_login.sh, restore.sh and multi_user.sh: the central Spectio of
# deploy/k8s/overlays/minikube-central on the minikube profile `spectio` (P4 plan §5, §6).
# Source it; it uses only the `spectio` kube context and the namespace spectio-central.
#
# The cluster is reached by port-forward, no /etc/hosts edit: the ingress controller at
# 127.0.0.1:8443 and Dex at 127.0.0.1:5556, and curl maps the names with --resolve, trusting the
# throwaway CA of certs.sh.

CTX=spectio
NS=spectio-central
LIB_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
CA_CERT=${CA_CERT:-$LIB_DIR/../../deploy/k8s/overlays/minikube-central/.certs/ca.pem}
SPECTIO=${SPECTIO_URL:-https://spectio.test:8443}
DEX_PASSWORD=${DEX_PASSWORD:-password}
PF_PIDS=()
WORK=$(mktemp -d)

kc() { kubectl --context "$CTX" -n "$NS" "$@"; }
say() { printf '%s\n' "$*" >&2; }
fail() { say "FAIL: $*"; exit 1; }

cleanup() {
  local pid
  for pid in ${PF_PIDS[@]+"${PF_PIDS[@]}"}; do kill "$pid" 2>/dev/null || true; done
  rm -rf "$WORK"
}
trap cleanup EXIT

# 127.0.0.1:$1 answers TCP?
listening() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

# Port-forward the ingress controller (8443) and Dex (5556), unless something already listens.
forward() {
  [ -f "$CA_CERT" ] || fail "no CA at $CA_CERT: run deploy/k8s/overlays/minikube-central/certs.sh"
  kc get deploy/spectio >/dev/null 2>&1 || fail "no deployment in $NS: kubectl --context $CTX apply -k deploy/k8s/overlays/minikube-central"
  kc rollout status deploy/spectio --timeout=240s >/dev/null || fail "spectio is not ready in $NS"
  kc rollout status deploy/dex --timeout=120s >/dev/null || fail "dex is not ready in $NS"
  if ! listening 8443; then
    kubectl --context "$CTX" -n ingress-nginx port-forward svc/ingress-nginx-controller 8443:443 >/dev/null 2>&1 &
    PF_PIDS+=($!)
  fi
  if ! listening 5556; then
    kc port-forward svc/dex 5556:5556 >/dev/null 2>&1 &
    PF_PIDS+=($!)
  fi
  local i
  for i in $(seq 1 30); do listening 8443 && listening 5556 && return 0; sleep 1; done
  fail "the port-forwards to 8443 and 5556 did not come up"
}

# curl_ JAR args...: the cookie jar JAR, names mapped to the forwards, the CA trusted.
curl_() {
  local jar=$1; shift
  curl --silent --show-error --cacert "$CA_CERT" --cookie "$jar" --cookie-jar "$jar" \
    --resolve spectio.test:8443:127.0.0.1 --resolve dex.spectio.test:5556:127.0.0.1 "$@"
}

# api JAR METHOD PATH [JSON]: sets CODE (HTTP status) and BODY (the answer) for $SPECTIO/api/v1PATH.
api() {
  local jar=$1 method=$2 path=$3 body=${4:-}
  local args=(--request "$method" --header "Origin: $SPECTIO" --output "$WORK/body" --write-out '%{http_code}')
  [ -z "$body" ] || args+=(--header "Content-Type: application/json" --data "$body")
  CODE=$(curl_ "$jar" "${args[@]}" "$SPECTIO/api/v1$path")
  BODY=$(cat "$WORK/body")
}

# json FIELD-PATH: read one field of $BODY, e.g. json principal.id
json() { printf '%s' "$BODY" | python3 -c 'import json,sys; d=json.load(sys.stdin)
for k in sys.argv[1].split("."): d = d[int(k)] if isinstance(d, list) else d[k]
print(d)' "$1"; }

# location JAR URL: the Location header of an answer, not followed.
location() {
  local jar=$1; shift
  curl_ "$jar" --output /dev/null --dump-header - "$@" | tr -d '\r' | sed -n 's/^[Ll]ocation: //p'
}
absolute() {  # a Location relative to a base URL: scheme://host[:port] + path
  case "$1" in
    http*) echo "$1" ;;
    /*) echo "$(echo "$2" | sed -E 's#^(https?://[^/]+).*#\1#')$1" ;;
    *) echo "$2/$1" ;;
  esac
}

# sign_in USER JAR: the real OIDC flow through Dex, as a browser does it, ending with the session
# cookie of USER in JAR. Spectio sends the browser to Dex, Dex shows its login form, the password
# goes to the form's own URL, Dex redirects to the callback, and Spectio's /auth/link carries a
# ticket in the fragment that auth/link.js exchanges for the cookie.
sign_in() {
  local user=$1 jar=$2 url next i
  url="$SPECTIO/api/v1/auth/oidc/dex/login"
  for i in $(seq 1 10); do
    next=$(location "$jar" "$url"); [ -n "$next" ] || break
    url=$(absolute "$next" "$url")
    case "$url" in
      */auth/link*) break ;;
      */callback\?*) next=$(location "$jar" "$url"); url=$(absolute "$next" "$url"); break ;;
    esac
  done
  if [[ "$url" != */auth/link* ]]; then  # Dex's login form
    next=$(curl_ "$jar" --output /dev/null --dump-header - --data-urlencode "login=${user}@spectio.test" \
      --data-urlencode "password=$DEX_PASSWORD" "$url" | tr -d '\r' | sed -n 's/^[Ll]ocation: //p')
    [ -n "$next" ] || { say "Dex refused the password of $user"; return 1; }
    url=$(absolute "$next" "$url")
    for i in $(seq 1 5); do  # /approval, then the callback, then /auth/link
      case "$url" in */auth/link*) break ;; esac
      next=$(location "$jar" "$url")
      [ -n "$next" ] || { say "sign-in stopped at $url"; return 1; }
      url=$(absolute "$next" "$url")
    done
  fi
  case "$url" in
    *"/auth/link?error="*) say "Spectio refused the sign-in of $user: ${url##*error=}"; return 1 ;;
    */auth/link#*) ;;
    *) say "no ticket in the redirect: $url"; return 1 ;;
  esac
  local ticket=${url##*#}; ticket=${ticket%%&*}
  api "$jar" POST /auth/magic-links:exchange "{\"ticket\": \"$ticket\"}"
  case $CODE in 2??) ;; *) say "ticket exchange answered $CODE: $BODY"; return 1 ;; esac
}

# seed: thomas (the admin by SPECTIO_ADMIN_EMAILS) signs in and invites alice and bob, who then sign
# in; leaves the cookie jars $WORK/thomas, $WORK/alice, $WORK/bob and the principal IDs in
# THOMAS_ID, ALICE_ID, BOB_ID. Idempotent.
seed() {
  local who
  sign_in thomas "$WORK/thomas" || fail "thomas cannot sign in"
  api "$WORK/thomas" GET /me; [ "$CODE" = 200 ] || fail "thomas: GET /me answered $CODE"
  THOMAS_ID=$(json principal.id)
  for who in alice bob; do
    api "$WORK/thomas" POST /admin/users "{\"email\": \"$who@spectio.test\"}"
    [ "$CODE" = 201 ] || [ "$CODE" = 409 ] || fail "inviting $who answered $CODE: $BODY"
    sign_in "$who" "$WORK/$who" || fail "$who cannot sign in"
  done
  api "$WORK/alice" GET /me; ALICE_ID=$(json principal.id)
  api "$WORK/bob" GET /me; BOB_ID=$(json principal.id)
}

# expect WHAT WANTED_CODE: the last api call answered WANTED_CODE, or fail naming WHAT.
expect() { [ "$CODE" = "$2" ] || fail "$1: answered $CODE, wanted $2: $(printf '%s' "$BODY" | cut -c1-200)"; say "ok   $1 ($CODE)"; }

# A pipeline directory on the data volume, for runs that are queued and never leased (no runner).
make_pipeline() {
  kc exec deploy/spectio -c spectio -- sh -c \
    'mkdir -p /var/lib/spectio/wf && echo "workflow { println(1) }" > /var/lib/spectio/wf/main.nf'
}
# launch_run JAR: queue a run of that pipeline for the signed-in user; prints its ID.
launch_run() {
  api "$1" POST /runs '{"workflow":{"location":"/var/lib/spectio/wf","engine":"nextflow"}}'
  [ "$CODE" = 201 ] || fail "launching a run answered $CODE: $BODY"
  json id
}

#!/usr/bin/env bash
# Sign a Dex static user in to Spectio on minikube through the real OIDC flow and print their
# `GET /api/v1/me` (docs/plans/P4-multi-user.md §5; T5 Lot 2).
#
#   tests/k8s/dex_login.sh [user]            # default: alice
#
# Needs deploy/minikube/dex.yaml applied, Spectio running in central mode at https://spectio.test,
# the two hosts in /etc/hosts, and the mkcert CA (CA_CERT, default: mkcert's rootCA.pem). The
# user must be invited (an admin created the row with the email) or be in SPECTIO_ADMIN_EMAILS.
# Written, not yet run against a cluster **[to be validated on minikube]**.
set -euo pipefail

USER_NAME="${1:-alice}"
PASSWORD="${DEX_PASSWORD:-password}"
SPECTIO="${SPECTIO_URL:-https://spectio.test}"
CA_CERT="${CA_CERT:-$(mkcert -CAROOT 2>/dev/null || echo "$HOME/.local/share/mkcert")/rootCA.pem}"
JAR="$(mktemp)"
trap 'rm -f "$JAR"' EXIT
curl_() { curl --silent --show-error --cacert "$CA_CERT" --cookie "$JAR" --cookie-jar "$JAR" "$@"; }

# GET a URL without following redirects; print the Location header, if any.
location() {
  curl_ --output /dev/null --dump-header - "$@" | tr -d '\r' | sed -n 's/^[Ll]ocation: //p'
}
absolute() {  # a Location relative to a base URL: scheme://host + path
  case "$1" in
    http*) echo "$1" ;;
    /*) echo "$(echo "$2" | sed -E 's#^(https?://[^/]+).*#\1#')$1" ;;
    *) echo "$2/$1" ;;
  esac
}

# 1. Spectio sends the browser to Dex; 2. Dex shows its login form (possibly after a connector
# redirect); 3. the password goes to the form's own URL; 4. Dex redirects back to the callback.
url="$SPECTIO/api/v1/auth/oidc/dex/login"
for _ in $(seq 1 10); do
  next="$(location "$url")"
  [ -n "$next" ] || break
  url="$(absolute "$next" "$url")"
  case "$url" in
    */auth/link*) break ;;
    */callback\?*) # the provider's redirect arrives cross-site; curl sends no Sec-Fetch-Site
      next="$(location "$url")"
      url="$(absolute "$next" "$url")"
      break ;;
  esac
done
if [[ "$url" != */auth/link* ]]; then
  # `url` is Dex's login form: post the static user's password to it
  next="$(curl_ --output /dev/null --dump-header - --data-urlencode "login=${USER_NAME}@spectio.test" \
    --data-urlencode "password=$PASSWORD" "$url" | tr -d '\r' | sed -n 's/^[Ll]ocation: //p')"
  url="$(absolute "$next" "$url")"
  for _ in $(seq 1 5); do  # /approval, then the callback, then Spectio's /auth/link
    case "$url" in */auth/link*) break ;; esac
    next="$(location "$url")"
    [ -n "$next" ] || { echo "sign-in stopped at $url" >&2; exit 1; }
    url="$(absolute "$next" "$url")"
  done
fi
case "$url" in
  *"/auth/link?error="*) echo "Spectio refused the sign-in: ${url##*error=}" >&2; exit 1 ;;
  */auth/link#*) ;;
  *) echo "no ticket in the redirect: $url" >&2; exit 1 ;;
esac

# 5. what auth/link.js does: the ticket of the fragment, exchanged for the session cookie
ticket="${url##*#}"; ticket="${ticket%%&*}"
curl_ --fail --output /dev/null --header "Origin: $SPECTIO" --header "Content-Type: application/json" \
  --data "{\"ticket\": \"$ticket\"}" "$SPECTIO/api/v1/auth/magic-links:exchange"
curl_ --fail "$SPECTIO/api/v1/me"
echo

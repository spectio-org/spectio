#!/usr/bin/env bash
# A throwaway CA and the TLS secrets of the minikube-central overlay (development only; nothing
# is committed: the files go to ./.certs, git-ignored, the secrets to the cluster).
#
#   bash deploy/k8s/overlays/minikube-central/certs.sh        # context spectio, namespace spectio-central
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ctx=${KUBE_CONTEXT:-spectio}
[ "$ctx" = spectio ] || [ "${FORCE:-}" = 1 ] || { echo "certs.sh: only the spectio context (FORCE=1 overrides)" >&2; exit 2; }
ns=spectio-central
d=$here/.certs
mkdir -p "$d"
if [ ! -f "$d/ca.pem" ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=spectio-dev-ca" \
    -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" \
    -addext "subjectKeyIdentifier=hash" -keyout "$d/ca-key.pem" -out "$d/ca.pem" 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -subj "/CN=spectio.test" -keyout "$d/tls-key.pem" -out "$d/tls.csr" 2>/dev/null
  printf 'subjectAltName=DNS:spectio.test,DNS:dex.spectio.test\nbasicConstraints=CA:FALSE\nauthorityKeyIdentifier=keyid\nsubjectKeyIdentifier=hash\nextendedKeyUsage=serverAuth\n' >"$d/ext.cnf"
  openssl x509 -req -in "$d/tls.csr" -CA "$d/ca.pem" -CAkey "$d/ca-key.pem" -CAcreateserial -days 30 \
    -extfile "$d/ext.cnf" -out "$d/tls.pem" 2>/dev/null
  chmod 600 "$d"/*-key.pem
fi
kubectl --context "$ctx" get ns "$ns" >/dev/null 2>&1 || kubectl --context "$ctx" apply -f "$here/namespace.yaml"
for s in spectio-tls dex-tls; do
  kubectl --context "$ctx" -n "$ns" create secret tls "$s" --cert="$d/tls.pem" --key="$d/tls-key.pem" \
    --dry-run=client -o yaml | kubectl --context "$ctx" apply -f -
done
kubectl --context "$ctx" -n "$ns" create secret generic spectio-ca --from-file=ca.pem="$d/ca.pem" \
  --dry-run=client -o yaml | kubectl --context "$ctx" apply -f -
echo "certs.sh: secrets spectio-tls, dex-tls, spectio-ca in $ns; CA at $d/ca.pem"

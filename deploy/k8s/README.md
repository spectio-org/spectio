# Central Spectio on Kubernetes

Kustomize: `base/` is the server (one replica on SQLite, strategy `Recreate`, non-root, read-only
root file system, a block-storage PVC for the database, a second PVC and a sidecar for the daily
`spectio admin backup`, a Service and an Ingress). Overlays:

| Overlay | For |
|---|---|
| `overlays/minikube-central` | local proof with Dex (`dex.yaml`), `certs.sh` makes a throwaway CA and the TLS secrets; checks in `tests/k8s/` |
| `overlays/dev-internal` | `datasci-spectio-dev-internal`, no OIDC yet, image `ghcr.io/spectio-org/spectio:dev` (built by `.github/workflows/image.yml`); see below |

`restore-pod.yaml` is the one-off pod `tests/k8s/restore.sh` uses; see the plan, §6.
No secret is committed: `certs.sh` creates the secrets in the cluster only.

## dev-internal

- Deploy: `kubectl --context k8s apply -k deploy/k8s/overlays/dev-internal` (the namespace and its quota exist; `kubectl kustomize` checks it client-side). The pod pulls `:dev` on every start; roll out again with `kubectl --context k8s -n datasci-spectio-dev-internal rollout restart deploy/spectio`.
- Admin link, valid for Thomas only (the server key is on the pod's volume): `kubectl --context k8s -n datasci-spectio-dev-internal exec deploy/spectio -c spectio -- spectio login --print-link`. Open it with the ingress address and `Host: spectio.spectio.invalid` (no DNS yet); `SPECTIO_BOOTSTRAP_LINK=off` once OIDC works.
- To validate with IT: the storage class (default left; the store refuses NFS) and fsGroup support on it; the ingress controller's namespace label in `networkpolicy.yaml`; whether the ghcr.io package is pullable (public, else a pull secret).
- Also with IT: a DNS name and a certificate (the ingress default one is used), then the OIDC client; `SPECTIO_TRUSTED_PROXIES` is empty, so `X-Forwarded-Proto` is not trusted until the ingress range is known.
- Quota fit: requests 0.55 CPU / 1088Mi, limits 2.25 CPU / 4.5Gi, 7Gi in two PVCs, one pod.

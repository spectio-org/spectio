# Central Spectio on Kubernetes

Kustomize: `base/` is the server (one replica on SQLite, strategy `Recreate`, non-root, read-only
root file system, a block-storage PVC for the database, a second PVC and a sidecar for the daily
`spectio admin backup`, a Service and an Ingress). Overlays:

| Overlay | For |
|---|---|
| `overlays/minikube-central` | local proof with Dex (`dex.yaml`), `certs.sh` makes a throwaway CA and the TLS secrets; checks in `tests/k8s/` |
| `overlays/dev-internal` | `datasci-spectio-dev-internal` (lot 6, not written yet: storage class, host and OIDC secrets **[to be validated with IT]**) |

`restore-pod.yaml` is the one-off pod `tests/k8s/restore.sh` uses; see the plan, §6.
No secret is committed: `certs.sh` creates the secrets in the cluster only.

# Central Spectio on Kubernetes

Kustomize: `base/` is the server (one replica on SQLite, strategy `Recreate`, non-root, read-only
root file system, a block-storage PVC for the database, a second PVC and a sidecar for the daily
`spectio admin backup`, a Service and an Ingress). Overlays:

| Overlay | For |
|---|---|
| `overlays/minikube-central` | local proof with Dex (`dex.yaml`), `certs.sh` makes a throwaway CA and the TLS secrets; checks in `tests/k8s/` |
| `overlays/dev-internal` | `datasci-spectio-dev-internal` at `dev.spectio.embl.de`, image `ghcr.io/spectio-org/spectio:dev` (built by `.github/workflows/image.yml`); see below |
| `overlays/prod-internal` | `datasci-spectio-dev-prod` at `spectio.embl.de`: dev-internal with a pinned `sha-` image; see below |

`restore-pod.yaml` is the one-off pod `tests/k8s/restore.sh` uses; see the plan, §6.
No secret is committed: `certs.sh` creates the secrets in the cluster only.

## dev-internal

- Deploy: `kubectl --context k8s apply -k deploy/k8s/overlays/dev-internal` (the namespace and its quota exist; `kubectl kustomize` checks it client-side). The pod pulls `:dev` on every start; roll out again with `kubectl --context k8s -n datasci-spectio-dev-internal rollout restart deploy/spectio`.
- Admin link, valid for Thomas only (the server key is on the pod's volume): `kubectl --context k8s -n datasci-spectio-dev-internal exec deploy/spectio -c spectio -- spectio login --print-link`. Until IT's DNS exists, map the host to the ingress address in `/etc/hosts` (`10.11.6.98 dev.spectio.embl.de spectio.embl.de`); `SPECTIO_BOOTSTRAP_LINK=off` once OIDC works.
- To validate with IT: the storage class (default left; the store refuses NFS) and fsGroup support on it; the ingress controller's namespace label in `networkpolicy.yaml`; whether the ghcr.io package is pullable (public, else a pull secret).
- Also with IT: a DNS name and a certificate (the ingress default one is used), then the OIDC client; `SPECTIO_TRUSTED_PROXIES` is empty, so `X-Forwarded-Proto` is not trusted until the ingress range is known.
- Quota fit: requests 0.55 CPU / 1088Mi, limits 2.25 CPU / 4.5Gi, 7Gi in two PVCs, one pod.

## prod-internal

- The same server as dev-internal, in `datasci-spectio-dev-prod`. Upgrade it by changing `newTag: sha-<commit>` in its kustomization to an image that ran on dev, then `kubectl --context k8s apply -k deploy/k8s/overlays/prod-internal`.
- The two instances share the tenant quota (4 CPU / 8Gi limits, 10Gi storage, tenant-wide). Each has limits of 1.75 CPU / 3.5Gi and 5Gi of PVCs (data 2Gi, backups 3Gi), so a third instance does not fit.
- The tenant forces `imagePullPolicy: Always` (capsule), so the image is pinned by its tag, not by the pull policy.

## EMBL SSO (both instances)

IT gives one client per instance (redirect `https://<host>/api/v1/auth/oidc/embl/callback`) and the issuer. Then, per namespace:

1. Thomas creates the secret, never in the repository:
   `kubectl --context k8s -n <ns> create secret generic spectio-oidc --from-literal=SPECTIO_OIDC_EMBL_CLIENT_SECRET=...`
   The Deployment already reads it (`envFrom`, `optional`).
2. In the overlay's `config.env`, uncomment `SPECTIO_OIDC_PROVIDERS` with the issuer and client id, and `SPECTIO_ADMIN_EMAILS`.
3. Apply, sign in with EMBL, then set `SPECTIO_BOOTSTRAP_LINK=off` and apply again.

## On the EMBL tenant (both instances)

- The database volume is `basic-csi-iscsi` (block): `basic-csi` is NFS, which the store refuses. Backups stay on `basic-csi`.
- A non-root init container `make-own` creates the volume's `own` directory (0700), mounted as `/var/lib/spectio` (`subPath`): under fsGroup the volume root is 2775, which the database's StrictModes check refuses.
- TLS: `harica-issuer` and the secret `spectio-tls` (certificates issued).
- Restore: `overlays/dev-internal/restore-pod.yaml` (tested on dev on 2026-12-10).

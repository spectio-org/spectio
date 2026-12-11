# Central Spectio on Kubernetes

Kustomize: `base/` is the server (one replica on SQLite, strategy `Recreate`, non-root, read-only
root file system, a block-storage PVC for the database, a second PVC and a sidecar for the daily
`spectio admin backup`, a Service and an Ingress). Overlays:

| Overlay | For |
|---|---|
| `overlays/minikube-central` | local proof with Dex (`dex.yaml`), `certs.sh` makes a throwaway CA and the TLS secrets; checks in `tests/k8s/` |

`restore-pod.yaml` is the one-off pod `tests/k8s/restore.sh` uses; see the plan, §6.
No secret is committed: `certs.sh` creates the secrets in the cluster only.

## A site's own overlays

A site keeps its overlays outside this repository, next to it, and builds on `base/`: namespace, ingress host and
class, storage class, image tag, OIDC provider. Images: `ghcr.io/spectio-org/spectio:dev` (from `autopilot/integration`)
and `:sha-<7 characters>` (`.github/workflows/image.yml`); pin a `sha-` tag for production.

What a site usually has to adapt (each was needed on the first real cluster):

- **Database volume on block storage.** The store refuses a network file system (NFS) for SQLite. Use a block
  (iSCSI, local, cloud disk) storage class for `spectio-data`; backups can stay on NFS.
- **No root init container.** Where pods may not run as root, replace the base's `own-volumes` with fsGroup, and
  mount the data volume through a 0700 subdirectory (`subPath`), made by a non-root init container: a group-writable
  volume root fails the database's StrictModes check. Same for the runs directory (a 0700 subdirectory).
- **Image pull policy.** Some clusters force `Always`; pin the image by its `sha-` tag.
- **Trusted proxies.** Set `SPECTIO_TRUSTED_PROXIES` to the ingress controller's address range. Without it the
  server takes every request for `http`, refuses the browser's `https` Origin on the sign-in exchange, and SSO loops
  back to the provider.
- **Sign-in.** `SPECTIO_OIDC_PROVIDERS` in the overlay's config, the client secret in a Secret read with `envFrom`
  (never in the repository), then `SPECTIO_BOOTSTRAP_LINK=off`.

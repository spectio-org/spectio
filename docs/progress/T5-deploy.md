# T5 · Spectio deployed on the tenant: dev and prod

!!! info "2026-12-10 · branch `feat/t5-deploy` from `autopilot/integration` at `133086bc` · overlay `deploy/k8s/overlays/dev-internal` (PR #435) · status: dev and prod running 2026-12-10, EMBL SSO pending IT"

This is [next-wave T5](../playbooks/next-wave.md): the central server, multi-user, in the namespace `datasci-spectio-dev-internal`, safe enough for two or three colleagues before OIDC.

## What changed

- **Git fetch guard (SSRF).** A central server no longer fetches a Git location that resolves to an internal address. The addresses checked are pinned for git, redirects are refused, `ssh://` and submodules are checked too, and an admin allow-list lets an internal Git server through. The rules are in [api §5, Imports are untrusted input](../specs/api-and-data-model.md#imports-are-untrusted-input).
- **7 daily backups.** The backup sidecar of the base (`spectio admin backup`, once a day) now reads its retention from the environment. The overlay keeps the last 7 days.
- **Sign-in.** Unchanged. The admin bootstrap link already signs in the first admin only, once, within its time limit (`tests/security/test_oidc.py`, `test_req2_secrets.py`).

## Evidence

- `kubectl kustomize deploy/k8s/overlays/dev-internal` renders 7 objects: ConfigMap, Deployment (server and backup sidecar), Service, Ingress, NetworkPolicy and two PVCs.
- `kubectl diff` against the namespace, read-only: the namespace is empty, so all 7 are created.
- Tests: `test_git_guard.py` (27 tests), `test_backup.py`, and the workflow, revision, launch, OIDC and central tests: 400 passed. The 19 failures of `test_relaunch.py` and `test_serve.py` fail the same on `autopilot/integration` on macOS (known sandbox failures).
- Security pass on the guard (milestone, scoped): two submodule bypasses (a relative URL climbing past the host, a newline forging a URL) and the proxy and git-config gap, all fixed with a test each.

## Restore test

The steps are those of `deploy/k8s/restore-pod.yaml` (scale to 0, the restore pod with one backup file, scale back to 1), run once after the first backup. The result is recorded below after the apply.

## Deployment, 2026-12-10

- `kubectl apply -k deploy/k8s/overlays/dev-internal` (Thomas's OK): the 7 objects were created. The two PVCs are bound (`basic-csi`). The Ingress has the address `10.11.6.98`.
- The pod is in `ImagePullBackOff`: `ghcr.io/spectio-org/spectio:dev` was private ("failed to authorize"). Thomas makes the package public, and the kubelet's next retry starts the pod.

## Two instances, 2026-12-10 evening

- **prod-internal** (`datasci-spectio-dev-prod`, `spectio.embl.de`, image `sha-27787b5c`) is applied beside **dev-internal** (`dev.spectio.embl.de`).
- To fit the tenant-wide quota, dev's backup PVC was recreated at 3Gi (it was empty: the pod had never started) and its limits were lowered.
- Capsule refused `imagePullPolicy: IfNotPresent`, so prod pins its image by tag only.
- Both Deployments read the secret `spectio-oidc` as optional, so EMBL SSO needs only the secret and `SPECTIO_OIDC_PROVIDERS` (`deploy/k8s/README.md`, "EMBL SSO").

## Running, 2026-12-10 night

- Once the image was public, three tenant constraints showed up, and each was fixed in the overlay:
  - the data volume moved to `basic-csi-iscsi`, because the store refuses NFS;
  - the data volume and the runs directory are mounted through a `0700` subdirectory, because fsGroup makes the volume roots group-writable and the store's StrictModes check refuses them;
  - prod pins `sha-27787b5` (seven characters).
- Both instances answer `200` through the ingress. Their `harica-issuer` certificates are issued.
- Dev: one backup (`spectio-20261210T213349Z.db`, revision 0022), then restored with `overlays/dev-internal/restore-pod.yaml`. The server started again on the restored database.

## Next

- Thomas signs in with his bootstrap link on each instance.
- EMBL SSO once IT answers: one client per instance, `dev.spectio.embl.de` and `spectio.embl.de`, TLS by `harica-issuer` ([decision log](../decisions/log.md)).

# T5 · Spectio deployed in `datasci-spectio-dev-internal`

!!! info "2026-12-10 · branch `feat/t5-deploy` from `autopilot/integration` at `133086bc` · overlay `deploy/k8s/overlays/dev-internal` (PR #435) · status: built, apply pending Thomas's OK"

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

## Next

- `kubectl apply` after Thomas's OK, then one backup run, the restore test, and Thomas signs in with his link.
- The ingress host is the placeholder `spectio.spectio.invalid` until IT gives a DNS name ([IT request](../playbooks/next-wave.md)).

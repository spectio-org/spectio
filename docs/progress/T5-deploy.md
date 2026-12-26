# T5 · Spectio deployed on Kubernetes: a test and a production instance

!!! info "2026-12-10 · `autopilot/integration` · two instances running, site sign-in pending"

This is [next-wave T5](../playbooks/next-wave.md): the central server, multi-user, on a site Kubernetes cluster, safe enough for two or three colleagues. The site's own overlays live outside this public repository (Thomas, 2026-12-11); the generic notes are in `deploy/k8s/README.md`.

## What changed

- **Git fetch guard (SSRF).** A central server no longer fetches a Git location that resolves to an internal address. The addresses it checks are pinned for git. Redirects are refused, `ssh://` and submodules are checked too, and an admin allow-list lets an internal Git server through. Rules: [api §5, Imports are untrusted input](../specs/api-and-data-model.md#imports-are-untrusted-input).
- **Backups.** The backup sidecar reads its retention from the environment; the site keeps 7 daily copies.
- **Two instances.** A test instance follows `:dev`; a production instance pins a `sha-` image.
- **Sign-in.** Until site SSO is set up, sign-in is the admin bootstrap link (first admin only, single use, short-lived). The client secret will be read from a Secret (`envFrom`, optional).

## What the first real cluster required

- The database on a block storage class: the store refuses NFS for SQLite.
- The data and runs volumes mounted through 0700 subdirectories, made by a non-root init container, because the volume roots were group-writable.
- Images pinned by their `sha-<7 characters>` tag, since the cluster forces `imagePullPolicy: Always`.

## Evidence

- Both instances answer `200` through the site ingress, with their TLS certificates issued.
- On the test instance, one backup was made and then restored with the tenant's restore pod; the server started on the restored database.
- Tests: `test_git_guard.py` (27), `test_backup.py`, and the workflow, launch, OIDC and central tests (400 passed). A scoped security pass found two submodule bypasses and the proxy gap; all were fixed, each with a test.

## 2026-12-26 · Launch from the central server to your own runner

The [pilot-path note](../research/pilot-path-2026-12-25.md) walked an invited user, without the admin role and with a session minted by the script, up to a finished run. On one Mac the rehearsal stopped at the run; on a Linux login node with real SLURM, and again with the runner installed from Git ([connect a runner](../usage/connect-a-runner.md)), a small Git pipeline ran to the end.

- **What a user can now do.** Connect a runner from the Account page, launch a Git pipeline on SLURM, and read the run's log, task files and results list through the runner ([api §5](../specs/api-and-data-model.md); the note's runs checked the log, not task files or results). A central server offers the computes of the user's runner.
- **Evidence, copied from the note.** `Rehearsal: 8/10 steps, engine nextflow, run failed` (on the Mac). `Real SLURM: run succeeded, 4 jobs`. `Git install: run succeeded, 4 jobs`.
- **Not shown yet.** Real sign-in, the site's entry point, the web pages, Snakemake, a heavy pipeline. A launch is slow on that login node: each Nextflow call took minutes and the small run well over 15 minutes from launch to end; the cause was not isolated **[to be validated]**.

## Next

- Site SSO: one OIDC client per instance, requested from IT.
- Thomas signs in with his link on each instance.

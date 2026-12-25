# Pilot path: from first sign-in to a finished run (2026-12-25)

**Question.** What does an ordinary user (no admin role) of the central server need between the first site sign-in and a finished small run?

**Method.** Read the code and the deploy manifests of the branch of 2026-12-25. Nothing was run: no sign-in, no runner, no cluster. **[to be validated]** marks what only a real attempt can show.

**Result.** Sign-in and invitation are there. **A launch from the central server to a user's own runner cannot finish as built.**

## The steps

| # | The user does | Must exist before (who provides) | When missing, the user sees | Source |
|---|---|---|---|---|
| 1 | Opens the server's address | the site's network reach to the ingress (site) **[to be validated]** | no page | `deploy/k8s/README.md` |
| 2 | Signs in with site SSO | an OIDC client and its secret (site IT, administrator) | no SSO button, or an error from the provider **[to be validated]** | `deploy/k8s/README.md`, "Sign-in" |
| 3 | First account | an invitation with the same, verified email (administrator, Administration → Users) | `registration_disabled`, or `email_unverified` | `auth/provision.py:141`, `:178`; `web/src/admin/CreateUserModal.tsx:35` |
| 4 | Installs `spectio` on the cluster | a published package (project) | PyPI holds a `0.0.0` name placeholder only | `tools/release/pypi-placeholders/spectio/pyproject.toml:3`; [PyPI file list](https://pypi.org/simple/spectio/), read 2026-12-25 |
| 5 | Gets a registration token | a button that calls `POST /runners:register-token` (project) | no such button: `web/src` calls only the runner list and revoke | `runner_routes.py:225`, `:241`; `web/src/api.ts:1766` |
| 6 | Runs `spectio runner connect` and leaves it running (tmux) | engines and Java on the login node, and a runs root with room (user; the default is `~/spectio-runs`) | with no runner, Compute answers `409 no-runner-connected` | `cli/runner.py`; `config.py:248`; `authz.py:257` |
| 7 | Picks pipeline and compute | a compute the server offers | only `local`: the server was set up with `spectio init --local`, so SLURM is "not usable on this server" | `deploy/k8s/base/deployment.yaml:44`; `api/computes.py:106` |
| 8 | Launches a Git pipeline | a checkout the runner can read (project) | the run fails: "outside this runner's allowed_locations" **[to be validated]** | `api/runs_write.py:859`; `runner/loop.py:474`; `config.py:150` |
| 8b | Launches a pipeline folder on the cluster | a server that can read that folder | `422`, "is not a directory this account can read" | `api/runs_write.py:473`; `api/workflows.py:187` |
| 9 | Watches the run, reads logs and results | the runner stays connected | `503 runner-offline` on files | `runner_routes.py`; [api §5](../specs/api-and-data-model.md) |

`config.py` and `cli/` are under `packages/spectio/src/spectio/`, `runner/loop.py` too; the other server files are under `packages/spectio-server/src/spectio_server/`.

No group is needed to launch: a run is its owner's (`authz.py`, `can`).

## Why step 8 fails

The server fetches a Git location into its own data directory and sends that path to the runner (`runs_write.py:859`). The runner is on another machine. The path is not under its allowed locations (its home and two Git URL prefixes), and does not exist there. The runner has no fetch of its own. The tests of the channel share one file system, so they do not see this (`packages/spectio-server/tests/security/test_runner_binding.py:81`). Runs of a registry module or rule skip the path check (`loop.py:474`); whether they finish is **[to be validated]**.

## Blockers

Pilot blockers: 4

1. **A central launch gets a server path, or refuses a cluster path.** Fix: the runner fetches the Git revision itself (the payload carries URL and commit), and a cluster path is checked by the runner, not the server. Size: M to L, one or two lots.
2. **No way to install the runner.** Fix: publish a pre-release, or document an install from Git, `spectio` with `spectio-sdk` (**[to be validated]** on a clean account, Snakemake logger included). Size: S.
3. **No "Connect a runner" in the screens.** Fix: a card on Profile that calls `POST /runners:register-token` and shows the command once. Size: S.
4. **No SLURM from the central server.** Tasks of a `local` run execute where the runner is, a login node, with no cap. Fix: in central mode the computes follow the runner's own set-up (the [P4 plan](../plans/P4-multi-user.md) says they are read through the channel; the code reads the server's files). Size: M. Until then, only a tiny test pipeline is acceptable.

## Not blockers, to check before inviting

- The instance the pilots use runs a build that has these fixes, and its OIDC secret is set **[to be validated]**.
- The catalog is empty until an administrator publishes an entry.
- One real sign-in by a second, non-admin account.

## Fallback

A user can run their own `spectio serve --detach` on a login node ([sign-in](../usage/sign-in.md), [keeping the server running](../usage/keep-the-server-running.md)): SLURM and local paths work by design, with a link instead of SSO. It still needs blocker 2 fixed, with the web screens in the package, and it has not run on a real login node.

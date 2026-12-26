# Pilot path: from first sign-in to a finished run (2026-12-25)

**Question.** What does an ordinary user (no admin role) of the central server need between the first site sign-in and a finished small run?

**Method.** Read the code and the deploy manifests of the branch of 2026-12-25; that reading ran nothing. The [rehearsal](#rehearsal) of 2026-12-26 then ran part of the path on one Mac: no real SSO, no cluster. **[to be validated]** marks what only a real attempt can show.

**Result.** Sign-in and invitation are there. The first reading found that a launch from the central server to a user's own runner could not finish. The fetch, the install guide, the card and the computes have since been fixed. The [rehearsal](#rehearsal) below ran the path once: the launch now reaches the runner, but the run did not succeed on macOS, and the run page cannot show its log.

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

The table is the first reading, before the fixes of 2026-12-25 listed under Blockers.

## Blockers

Pilot blockers: 1

1. **The run page cannot show a central run's log (open).** `GET /runs/{id}/logs`, which the page calls (`web/src/api.ts`, `logUrl`), reads the server's own runs root (`api/logs.py`, `run_log`). The rehearsal got `410 log-cleaned` for a failed run and `404` for a queued one, while the same log was served by `/runs/{id}/runner-file`. Whether task logs and results pages fail the same way is **[to be validated]**.

Fixed since the first reading:

- The runner fetches the Git revision itself (seen in the rehearsal: Nextflow started from the runner's checkout).
- The runner installs from Git ([connect a runner](../usage/connect-a-runner.md)); the Account page has "Connect a runner".
- A central server offers the computes of the user's runner. Tested with a stand-in runner, not on SLURM.
- A first launch on a fresh account failed because `~/spectio-runs` did not exist; `runner connect` now makes it.

## Rehearsal

2026-12-26, one Mac, `dev/smoke/pilot-rehearsal.py`: a central server on 127.0.0.1, an invited user without the admin role, `spectio runner connect` as a separate process with an empty home, `nextflow-io/hello` at `master` on `local`.

Rehearsal: 8/10 steps, engine nextflow, run failed

| Step | Result |
|---|---|
| Server starts; admin invites; user signed in (role `user`); registration token | passed |
| Runner connects from an empty home; compute `local` offered; Git launch accepted | passed |
| Run succeeds | **failed**: still `queued` after 240 s |
| Log read through the runner | passed (the log of a failed Nextflow, not of a successful run) |
| Log read as the run page reads it | **failed** (blocker 1) |

Why the run failed, from the run's own files:

- **The runner needs Linux.** The head script and the PID check read `/proc` (`runner/headscript.py`, `runner/local.py`). On macOS `head.pid` is unreadable, so the server never learns that the head started or ended. `runner connect` now warns.
- Nextflow did start and then failed: `apptainer: command not found`, and `nf-spectio` refused its event spool ("no secure directory stream on this file system"). Both were seen on macOS only.
- A runner needs the engine plugins in its install. A wheel built from Git carries them only if Java and Nextflow are there at install time (`packages/spectio/hatch_build.py`). The rehearsal builds them itself, because its checkout is an editable install.

The rehearsal does not show: real SSO (the sessions were minted in the server's process), the ingress, SLURM, an install from Git, or a successful run.

## Not blockers, to check before inviting

- One run that succeeds with a runner on Linux.
- The instance the pilots use runs a build that has these fixes, and its OIDC secret is set **[to be validated]**.
- The catalog is empty until an administrator publishes an entry.
- One real sign-in by a second, non-admin account.

## Fallback

A user can run their own `spectio serve --detach` on a login node ([sign-in](../usage/sign-in.md), [keeping the server running](../usage/keep-the-server-running.md)): SLURM and local paths work by design, with a link instead of SSO. It still needs the web screens in the package, and it has not run on a real login node.

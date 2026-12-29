# Pilot path: from first sign-in to a finished run (2026-12-25)

**Question.** What does an ordinary user (no admin role) of the central server need between the first site sign-in and a finished small run?

**Method.** Read the code and the deploy manifests of the branch of 2026-12-25; that reading ran nothing. The [rehearsal](#rehearsal) of 2026-12-26 then ran part of the path on one Mac: no real SSO, no cluster. **[to be validated]** marks what only a real attempt can show.

**Result.** Sign-in and invitation are there. The first reading found that a launch from the central server to a user's own runner could not finish. The fetch, the install guide, the card, the computes and the run page's log have since been fixed. The [rehearsal](#rehearsal) on macOS did not succeed; on a Linux login node with [real SLURM](#real-slurm), a small run launched from a central server did.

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

Pilot blockers: 0

None is open on the path as far as it was run. What was not run is listed below, under "Not blockers".

Fixed since the first reading:

- The runner fetches the Git revision itself (seen in the rehearsal: Nextflow started from the runner's checkout).
- The runner installs from Git ([connect a runner](../usage/connect-a-runner.md)); the Account page has "Connect a runner".
- A central server offers the computes of the user's runner; `slurm` was used on [real SLURM](#real-slurm).
- A first launch on a fresh account failed because `~/spectio-runs` did not exist; `runner connect` now makes it.
- The run page showed no log for a central run; `GET /runs/{id}/logs` now reads through the runner (seen on real SLURM).
- On a slow login node every launch failed with `engine_missing`: `nextflow -version` passed the 30 s limit. `runner connect` now allows 180 s ([real SLURM](#real-slurm)).

## Rehearsal

2026-12-26, one Mac, `dev/smoke/pilot-rehearsal.py`: a central server on 127.0.0.1, an invited user without the admin role, `spectio runner connect` as a separate process with an empty home, `nextflow-io/hello` at `master` on `local`.

Rehearsal: 8/10 steps, engine nextflow, run failed

| Step | Result |
|---|---|
| Server starts; admin invites; user signed in (role `user`); registration token | passed |
| Runner connects from an empty home; compute `local` offered; Git launch accepted | passed |
| Run succeeds | **failed**: still `queued` after 240 s |
| Log read through the runner | passed (the log of a failed Nextflow, not of a successful run) |
| Log read as the run page reads it | **failed** (since fixed) |

Why the run failed, from the run's own files:

- **The runner needs Linux.** The head script and the PID check read `/proc` (`runner/headscript.py`, `runner/local.py`). On macOS `head.pid` is unreadable, so the server never learns that the head started or ended. `runner connect` now warns.
- Nextflow did start and then failed: `apptainer: command not found`, and `nf-spectio` refused its event spool ("no secure directory stream on this file system"). Both were seen on macOS only.
- A runner needs the engine plugins in its install. A wheel built from Git carries them only if Java and Nextflow are there at install time (`packages/spectio/hatch_build.py`). The rehearsal builds them itself, because its checkout is an editable install.

The rehearsal does not show: real SSO (the sessions were minted in the server's process), the ingress, SLURM, an install from Git, or a successful run.

## Real SLURM

2026-12-26, a cluster login node, `dev/smoke/pilot-rehearsal.py --compute slurm --keep`: the same path, with Spectio installed from a copy of this branch in its own venv on the shared file system, the server on 127.0.0.1, and `nextflow-io/hello` at `master`. The tasks ran as SLURM jobs on the default partition; the head ran in tmux on the login node.

Real SLURM: run succeeded, 4 jobs

All 10 steps of the script passed (`Rehearsal: 10/10 steps, engine nextflow, run succeeded`), and the log held the pipeline's greeting. `sacct` showed the four jobs of an earlier successful launch of the same day as `COMPLETED`.

It took several launches. What failed before, and why:

| Outcome | Cause | Now |
|---|---|---|
| Script stopped at once | the venv lacked `httpx2`, a development dependency of the repository | installed by hand; a pilot does not run the script |
| 7/10, run failed (`engine_missing`) | `nextflow -version` passed the 30 s limit. Measured then: about 100 s; `java -version` alone 9 s | `runner connect` sets `SPECTIO_LOGIN_SHELL_TIMEOUT=180` unless the user set it |
| 9/10, run still `running` after 900 s | the script's own wait was too short; it cancelled the run before any task | the script waits 2400 s on SLURM |
| 8/10, run succeeded, `0 jobs` | the script counted jobs from a field that the task list does not have | it counts the tasks with SLURM data |

Seen and not fixed:

- **A launch is slow here.** Each Nextflow call of the head (configuration, inspection, the run) took minutes, and `hello` needed well over 15 minutes from launch to end. The cause (the shared file system, the load of the login node, or both) was not isolated **[to be validated]**.
- The runner logged `spool of run_… refused; read again once it is private` once in each launch that got past the engine check. The same folder read without fault afterwards, and the run's state still reached the server. The cause was not looked for.

Not shown: real SSO, the ingress, an install from Git (the script built the engine plugins itself; since done, [Git install](#git-install)), the web screens, a heavy pipeline, Snakemake (since run, [Snakemake](#snakemake)).

## Git install

2026-12-26, the same cluster login node. The two-package install of [connect a runner](../usage/connect-a-runner.md) §1, from `autopilot/integration`, in its own venv on the shared file system, with Java and Nextflow on `PATH`. Then `dev/smoke/pilot-rehearsal.py --compute slurm --keep --runner-spectio <venv>/bin/spectio`: the runner was that install's `spectio`, and the script built no engine plugin. The server and the script ran from a second venv holding the branch copy.

Git install: run succeeded, 4 jobs

The installed package carried `spectio/_bridges/` (`nf-spectio-0.0.1` and the Snakemake logger). All 10 steps passed, at the first launch.

What differed from a pilot's own setup: Python 3.13 and Java from a test folder (the account's `python3` was 3.9.18, too old for the install); Nextflow 26.10.4 as the standalone distribution, linked as `nextflow`; `HOME`, the pip cache and temporary files redirected into one folder. An install with the ordinary Nextflow launcher was not tried **[to be validated]**.

Where the time went, on this one day. Times come from the install log, the run's own files and `sacct`:

| Stage | Start | End | Took |
|---|---|---|---|
| Install: `python3 -m venv` | 04:47:50 | 04:51:31 | 3 min 41 s |
| Install: `pip install` of both packages | 04:51:31 | 05:10:22 | 18 min 51 s |
| Server start, runner connect, engine check, checkout (not separated) | 05:16:02 | 05:19:18 | 3 min 16 s |
| Head: `nextflow config` | 05:19:22 | 05:23:11 | 3 min 49 s |
| Head: `nextflow inspect` | 05:23:12 | 05:27:30 | 4 min 18 s |
| Image pre-pull job (29 s queued, 6 s run) | 05:27:36 | 05:28:11 | 35 s |
| Head: `nextflow run`, up to the first job submitted | 05:28:11 | 05:32:46 | 4 min 35 s |
| Four SLURM jobs (about 10 s queued, 1 to 3 s each) | 05:32:46 | 05:32:59 | 13 s |
| Head: `nextflow run` ends | 05:32:59 | 05:33:09 | 10 s |

From the run's first file to the end of Nextflow: 13 min 51 s, of which the jobs took 13 s. In each of the three Nextflow calls, about 1 min 40 s to 2 min passed before Nextflow wrote its first log line, and loading its plugins took about another 1 min 40 s to 2 min. Why the file system or node is that slow was not isolated **[to be validated]**.

The runner logged `spool of run_… refused; read again once it is private` once again; the run's state still reached the server.

## Snakemake

2026-12-26, the same login node. [`snakemake-workflows/snakemake-workflow-template`](https://github.com/snakemake-workflows/snakemake-workflow-template) at `v1.3.0`, launched from the central server with `dev/smoke/pilot-rehearsal.py --compute slurm --keep --engine snakemake --workdir .test --params-file .test/config/config.yaml`. The runner was the [Git install](#git-install)'s `spectio`; Snakemake 9.27.2 with the SLURM executor plugin 2.8.0 and `conda` were on the runner's `PATH`. `SPECTIO_SOFTWARE_CACHE` pointed to conda environments that the test corpus had built, so neither launch built one.

Snakemake central run: run succeeded, 9 jobs

That is the second launch, with a time limit of 60 minutes per job (`--time-min 60`): all 10 steps passed, in 33 minutes from start to end. The first, with no limit set, failed (`Snakemake central run: run failed, 8 jobs`, 9 of 10 steps).

| What failed | Why | Now |
|---|---|---|
| First launch: the four `fastqc` jobs ran out of time, and so did their retries | the built-in `slurm` compute sets no time limit, so each job got the site's default (5 minutes here); in the second launch each of these jobs took about 8 minutes | a limit set at launch avoids it; since then the built-in compute gives a default ([Default time](#default-time)) |

Also seen:

- Every job was slow to start working: the shortest took 2 min 19 s, for a pipeline on a few thousand simulated reads. The environments sit on the shared file system; how much of the time is their activation was not measured **[to be validated]**.
- The runner warned that no `sacct` path was recorded (`spectio init` does that, and a runner machine does not run it), and logged `spool of run_… refused` once, as before. Neither stopped a run.
- A launch from the web page was not tried; its Launch page has a time field **[to be validated]**.

## Default time

2026-12-28, the same login node. The [Git install](#git-install) of `autopilot/integration` (commit `22fe0215`) in a new folder, then the launch of [Snakemake](#snakemake) with no `--time-min`. The runner was that install; the server ran the sources of the same commit. The conda environments were the corpus's.

Default time: nothing set at launch: succeeded. Job limit in `sacct`: `02:00:00` (120 minutes), on all 9 jobs.

All 10 steps passed, in about 8 minutes from launch to end. No job took more than 1 min 7 s this time, so this run would also have fit the site's 5 minutes: what shows the default is the limit in `sacct`, not the success. Why the `fastqc` jobs took about 8 minutes on 2026-12-26 was not looked for **[to be validated]**.

## Launch start-up

2026-12-26, the same login node (one-minute load 16 to 23 on 128 cores). Each call ran alone, twice, one change at a time, on the pipeline checkout and `nf-spectio` of [the Git install](#git-install), with its Java and Nextflow 26.10.4 standalone distribution on the shared file system. `HOME` and temporary files were on the shared file system in every row. "Config" is `nextflow config -flat`.

| Call | Change | First | Second | Against config as is (mean 218 s) |
|---|---|---|---|---|
| `java -version` | none | 9 s | 8 s | |
| `nextflow -version` | none | 115 s | 98 s | |
| config | none (the second call is the warm one) | 226 s | 209 s | |
| config | `NXF_HOME` on the node's local disk | 209 s | 219 s | no change |
| config | Nextflow distribution copied to the local disk | 187 s | 194 s | 13 % less |
| config | `NXF_OFFLINE=true` | 134 s | 141 s | 37 % less |

Launch start-up: not isolated (no change halves it), config 218 s -> 218 s

What the logs of the config calls show (rows "none" and `NXF_OFFLINE`):

- About 1 min 30 s to 1 min 45 s pass before Nextflow's first log line, with or without `NXF_OFFLINE`. `nextflow -version` takes about as long. Which part of the JVM's or Nextflow's start this is was not isolated **[to be validated]**.
- As is, about 80 s then pass before Nextflow logs its online plugin repository. With `NXF_OFFLINE=true` that wait is gone and a local repository is logged instead. Whether the time is network or class loading was not isolated **[to be validated]**.
- A warm second call does not help much.

No code changed and no launch was made. `NXF_OFFLINE` is not set by Spectio: it does not halve the call, and it is not safe for every site. Nextflow documents that it stops the automatic download and update of remote projects and the version check ([environment variables, v26.10.4](https://github.com/nextflow-io/nextflow/blob/v26.10.4/docs/reference/env-vars.mdx)); in our log it also used a local plugin repository only, so a pipeline whose plugins are not already on disk would likely fail **[to be validated]**. Only `config` was timed with it, not `inspect` or `run`.

## Web pages

2026-12-26, one Mac, `dev/smoke/pilot-web.py`: the rehearsal's central server with the built `web/dist`, an invited user's session cookie in a headless Chromium, and the real `runner connect` started from the command that the Account page shows. A step passes on what the page shows. On macOS the run stays queued ([rehearsal](#rehearsal)), so the pages are judged, not the run.

Web path: 13/14 steps, 1 open

| Step | Result | Cause |
|---|---|---|
| Home as a plain user | passed | |
| Account gives the connect command | passed | |
| The runner is listed online | passed, after a fix | no page listed a plain user's runners; the Account card now does |
| Launch takes the Git URL of `nextflow-io/hello` | passed | the revision is required and typed by hand (`master`) |
| The compute is offered | passed | both computes of the runner are shown |
| The launch is accepted; the run page opens | passed | |
| Log tab; task tab | passed | "This log is not written yet"; "No task matches these filters" |
| Runner stopped: Home says it is offline | **open** | once a run exists, Home shows it as "Cancelling" and says nothing about the runner (inbox #271) |
| Runner stopped: Account, the log tab and the results tab say so | passed | |
| Runner stopped: Launch says so | passed, after a fix | it said "Profiles could not be read" without the server's reason; it now shows it |

Home's "Get started" card, shown before any run, hid the same reason and now gives it (web test; not part of the walk).

Not shown: real SSO, the ingress, a successful run, task rows. The walk also saw the built-in `slurm` compute offered as ready, and selected by default, on a runner machine without SLURM; what a launch there says was not tried **[to be validated]**.

## Not blockers, to check before inviting

- One launch from the web page on the pilots' instance (the [web walk](#web-pages) was on a Mac).
- The instance the pilots use runs a build that has these fixes, and its OIDC secret is set **[to be validated]**.
- The catalog is empty until an administrator publishes an entry.
- One real sign-in by a second, non-admin account.

## Fallback

A user can run their own `spectio serve --detach` on a login node ([sign-in](../usage/sign-in.md), [keeping the server running](../usage/keep-the-server-running.md)): SLURM and local paths work by design, with a link instead of SSO. It still needs the web screens in the package, and it has not run on a real login node.

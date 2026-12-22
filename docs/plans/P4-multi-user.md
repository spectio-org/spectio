# P4 · Multi-user Spectio on Kubernetes (T5, #355)

> **For agentic workers:** this plan implements [next-wave T5](../playbooks/next-wave.md#t5-multi-user-on-kubernetes-355). It builds in dev mode ([autopilot §15](../playbooks/autopilot.md#15-dev-mode-features-first-gates-at-the-milestone-thomas-2026-11-26)): a security pass on the lots marked **S**, review and full tests once at the end. The 0.0.1 server that each user runs on the login node keeps working unchanged ([decision log](../decisions/log.md#2026-11-24-a-central-ui-for-every-user-one-runner-per-user-on-the-login-node-thomas-inbox-162)).

*Written 2026-11-29. Rules decided by Thomas on 2026-11-29 ([decision log](../decisions/log.md#2026-11-29-next-wave-kickoff-t2-t3-and-t5-first-multi-user-rules-thomas)):*

- *catalog: every user has personal entries; admins publish to the shared catalog;*
- *runs: private by default, visible to the user's groups once shared;*
- *groups: assigned by an admin, seeded from the cluster's UNIX groups.*

## 0. What exists, what changes

| Today (0.0.1) | In the central server |
|---|---|
| One principal, the Unix user the server runs as: `bootstrap.py:100-125` creates it with a `personal` group and a `default` project; `api/me.py` answers it | Many users, each a `principals` row (`store/schema.py:147`), signed in through OIDC |
| A session is a cookie that proves "someone opened the link" (`auth/middleware.py:52-63`); the `sessions` table (`0017_sessions.py`) has no principal | A session names its principal; the middleware puts it on `request.state` |
| Host allow-list is loopback only (`auth/host.py:17,35-37`), Origin must be `http://<Host>` (`auth/writes.py`, `api/browser.py`) | Hosts and the `https` origin come from configuration, only in central mode |
| The server reads the file system itself (`files/pool`), runs `sacct`, spools events | The pod mounts nothing: a runner on the login node, under the user's account, answers over outgoing HTTPS ([spike](../research/runner-channel-spike-2026-11-25.md) §2: about 60 ms a command, about 20 MB/s a range) |
| Catalog is `catalog.toml` in the user's config (`api/catalog.py`) | A table with an owner; no owner means shared |
| No route checks who asks | One `can(principal, action, resource)` ([api §6, Enforcement](../specs/api-and-data-model.md#6-identity-tenancy-and-permissions)) |

**Mode switch.** One setting, `SPECTIO_AUTH_MODE`: `single` (default, 0.0.1 behaviour, every test of the suite stays green) or `local` with OIDC on and `password_login_disabled` ([auth §1](../specs/authentication-and-access.md#1-instance-modes-spectio_auth_mode)). In `single` mode `can()` returns true for the one principal, so the checks cost nothing and change nothing there. Postgres is not wired (the store opens SQLite only; `runs_read.py:356` is its only trace), so the central server is **one replica on SQLite** and Postgres stays for later.

## 1. Data model: migration `0019_multi_user`

Next after `0018_workflow_version_source`. SQLite recreates tables for added foreign keys: follow the batch-mode and `PRAGMA foreign_key_check` rule of `0015_run_target`. Tables follow [api §7](../specs/api-and-data-model.md#7-database-schema); only what T5 needs is built.

| Change | Columns | Notes |
|---|---|---|
| `users` (new) | `principal_id` PK/FK, `email` unique, `instance_role` (`admin`, `user`), `disabled_at` | Spec table `users`; email lower-cased. In `single` mode the existing user gets a row, `instance_role = admin` |
| `identities` (new) | `principal_id`, `issuer`, `subject`; unique (`issuer`, `subject`) | The link between a person and an OIDC login. Never matched on email after the first link |
| `groups` (new) | `name` unique, `source` (`admin`, `unix`) | Flat, no `parent_id` yet |
| `group_members` (new) | `group_id`, `principal_id`, `role` (`member`, `admin`); unique pair | Only an instance admin edits it |
| `sessions` (alter) | `principal_id` FK, nullable | Null only for a row older than the migration; such a session is refused in central mode |
| `runs` (alter) | `owner_principal_id` FK, backfilled to the run's `created_by` | Owner of the run: the only one who launches, cancels, resumes, deletes, shares |
| `run_shares` (new) | `run_id`, `group_id`, `shared_by`, `created_at`; unique pair | A run with no row is private. Sharing grants read (state, logs, results, graph) to every member |
| `catalog_entries` (new) | `owner_principal_id` (null = shared), `name`, `body` (JSON, the fields of `spectio.catalog.Entry`), `published_by`, `published_at`; unique (`owner_principal_id`, `name`) | Used only in central mode; local mode keeps `catalog.toml` |
| `runner_credentials` (new) | `runner_id` FK, `digest` (SHA-256), `kind` (`registration`, `runner`), `expires_at`, `revoked_at`, `last_used_at` | Stored hashed, like sessions. A registration token lives 15 minutes and burns once |
| `runners` (alter) | `owner_principal_id` FK to the user, `unix_groups` JSON, `host` | `principal_id` (kind `runner`) stays: it is the actor in events |
| `audit_log` (new) | `principal_id`, `action`, `object_type`, `object_id`, `diff` JSON, `ip`, `created_at` | Append-only: no update or delete route, a test that greps for any, never pruned, in the backup ([admin §3.4](../specs/admin-and-operations.md)). The diff is redacted as for secrets |

**Per-run event history.** It already exists: `events` carries `actor_principal_id` and `actor_kind` (`store/schema.py:365-383`), and `api/cancel.py:48` writes a state move with an actor. T5 adds user actions that move no state as `events` rows of source `api`: `run.launched`, `run.cancelled`, `run.resumed`, `run.shared`, `run.unshared`, `run.deleted`. How such a row takes its `seq` beside the projector's (`projector/runs.py:148`) **[to be validated in lot 1 by reading the projector]**. Instance-level actions (sign-in, admin changes, catalog publication, runner registration) go to `audit_log`; a share change goes to both.

**Seeding groups from UNIX groups.** A runner reports `id -Gn` of its account when it registers (`runners.unix_groups`). An admin button, "Add to these groups", creates the missing groups (`source = unix`) and the memberships. Nothing is added without an admin: EMBL OIDC exposes one group only, so depictio's `_sync_groups` (`sso_sync.py:238`) is **not** reused.

## 2. Authentication

| Mode | Who | How |
|---|---|---|
| Local token link (unchanged) | The user on the login node, `single` mode | `GET /auth/link` then `POST /auth/magic-links:exchange` (`auth/routes.py:54-106`); principal is the one local user |
| Central, OIDC | Every user | Authorization code, PKCE S256, nonce; callback verifies the `id_token`, resolves the user, and **hands off a ticket through the existing exchange**, so the cookie code and its tests are shared |
| Central, admin bootstrap link | Thomas, before EMBL OIDC exists | `kubectl exec deploy/spectio -- spectio login --print-link` calls `POST /auth/links` with the server key (`auth/routes.py:109-120`). The key is on the pod's volume (`<db_dir>/server.key`) and nowhere else, so only someone with `exec` rights can mint a link. The ticket carries a principal and is accepted only for an `admin`; it is switched off by `SPECTIO_BOOTSTRAP_LINK=off` once OIDC works |

**Reuse from depictio** (`/Users/tweber/Gits/workspaces/depictio-workspace/depictio`, `depictio/api/v1/endpoints/auth_endpoints/`). It is async and Mongo-backed (Beanie), Spectio's writer is synchronous SQLAlchemy: **port, do not import**. Licence compatibility **[to be validated]**.

| What | Where in depictio | In Spectio |
|---|---|---|
| PKCE pair, `S256` | `oidc.py:94` | copy |
| Same-origin return path (no open redirect) | `oidc.py:100-116` | copy, with its tests |
| Callback URL from configuration, never from the request | `oidc.py:119-124` | copy |
| Discovery with issuer check, one-hour cache | `oidc.py:180` | port |
| Key set cache that refetches on an unknown `kid`, at most once per interval | `oidc.py:224-290` | port |
| Asymmetric algorithms only, `alg: none` never | `oidc.py:55-66`, `oidc.py:395` | copy the list and the check |
| Authorization URL; code exchange | `oidc.py:302`, `oidc.py:335` | port |
| `userinfo` with `sub` equal to the token's | `oidc.py:476` | port, off by default |
| `state`, nonce, verifier stored with a TTL | `models/oauth_state.py:18-47` | a table `oidc_logins`, rows deleted when read, swept at start (no Mongo TTL index) |
| Login and callback routes; ticket in the URL fragment, `state` consumed first | `oidc_routes.py:78-178` | port; the fragment ticket is what `auth/link.js` already reads |
| `email_verified` required before an account is matched | `sso_sync.py:113`, `sso_sync.py:124` | port |
| Group sync from a claim | `sso_sync.py:238` | **not reused** (see §1) |

**Rules of the callback.** The account is found by (`issuer`, `subject`). The first login of an identity matches a user **invited by email** (an admin creates the user; unknown emails are refused, `registration_disabled`), and only with `email_verified`. `SPECTIO_ADMIN_EMAILS` names who is `admin` at first sign-in, so Thomas's OIDC login takes over the bootstrap admin. Every sign-in, refusal and sign-out writes `audit_log`.

**Central-mode hardening (in lot 2).** `SPECTIO_ALLOWED_HOSTS` replaces `host.LOOPBACK`; the public origin is `https://<host>`, trusted from `X-Forwarded-Proto` only when the request comes from the ingress's address range **[to be validated on the cluster]**; the cookie gets `Secure`, the name stays derived from the port (`auth/middleware.py:33-40`). `GET /api/v1/auth/config` tells the sign-in page which methods exist (never a secret).

## 3. Runner binding

1. In Profile, a user clicks "Connect a runner": `POST /api/v1/runners:register-token` returns a one-time token, shown once with the command to paste.
2. On the login node: `SPECTIO_RUNNER_TOKEN=… spectio runner connect https://<server>` (the token comes from that variable or a hidden prompt, never from argv) posts the token with its version, host and UNIX groups. The server burns it, creates the `runners` row (`owner_principal_id` = the user, a `runner` principal) and answers a **runner credential**, written `0600` to the runner's config. The credential is rotated at every connect and revocable by the user or an admin.
3. The runner long-polls `GET /runner/poll` and answers `POST /runner/reply/<id>`; it never receives a connection ([architecture §7.6](../specs/architecture-plugins-and-packaging.md), commands to runners over outbound HTTPS). The runner routes sit outside the session middleware (`middleware.EXEMPT` pattern) and check the credential instead.
4. **A runner sees and writes only its owner's runs.** Commands are rows of `runner_commands` with `runner_id`; a poll returns only its own; a reply or event upload for a command or run of another owner is refused and audited. Events flow up (`POST /runner/events`) into the same sink that reads the spool today (`sink.py`), with the actor set to the runner principal.
5. **Reads go to the owner's runner.** Logs, results and files of a run, including one shared with a group, are served by the owner's runner, confined to the run's roots (`O_NOFOLLOW`, no `..`, regular files, 8 MiB a read: the spike's `runner.py`, branch `spike/runner-channel`). If it is offline the route answers `503 runner-offline`, a problem type that already exists (`api/environments.py:34`). A share grants no path outside the run.
6. Environments, execution profiles and the catalog's profile names (#408) are read from the runner's own account through the same channel, since their routes already go through the file pool (`api/environments.py`, `api/computes.py`); the server stores no cluster credential **[assumption to confirm, see open questions]**.
7. **The runner trusts the server only inside an allowlist.** `[runner] allowed_locations` in the runner's `spectio.toml` (path prefixes and URL prefixes; `runner connect` writes the home directory, `https://github.com/` and `https://git.embl.de/` when unset) bounds what a channel launch may run; one outside it is refused with a failure event. Residual risk: a compromised central server can launch any pipeline inside the allowlist as the user.

## 4. Authorization, per route family

`can()` lives in `spectio_server/authz.py`. A request resolves to a principal in the middleware; list queries add a `visible_runs(principal)` condition (owner, or a `run_shares` row for one of the principal's groups); a run the caller cannot see answers **404**, so existence is not leaked; a visible run the caller may not change answers 403.

| Family (files under `api/`) | Rule |
|---|---|
| `runs_read`, `results`, `logs`, `graph`, `stream`, `taskfiles`, `extras` (reads), `workdir` | Owner or member of a group the run is shared with |
| `runs_write`, `runs_manage`, `cancel`, `relaunch`, `resume`, `extras` (writes) | Owner only; each writes a run event with the actor |
| Sharing (`PUT /runs/{id}/shares`) | Owner; only groups the owner belongs to |
| `workflows`, `catalog` | Read: own entries plus shared. Write own: the owner. Write shared: instance admin (publish copies an entry into `owner = null`) |
| `environments`, `computes`, `cluster` | The caller's own runner only; 409 with no runner connected |
| `notifications`, `me` | The caller's own |
| `admin/users`, `admin/groups`, `admin/audit`, `admin/runners` (new) | Instance admin only |
| Runner routes (`/runner/*`) | Runner credential, scoped as in §3 |
| Health probes, `/auth/*` | Exempt as today (`middleware.EXEMPT`, `health.PATHS`) |

An instance admin did **not** read other users' private runs in this plan; since 2026-12-22 an admin reads every run and writes only their own ([api §6](../specs/api-and-data-model.md#enforcement)). The write checks of `auth/writes.py` and the Origin check stay in front of all of it. Security-sensitive: `authz.py`, `auth/`, the runner routes, `bootstrap.py`, the migration.

## 5. Minikube and Dex (local proof)

- One cluster: `minikube start`, the ingress add-on, namespace `spectio-dev`. Hosts `spectio.test` and `dex.spectio.test` point at `minikube ip` in `/etc/hosts`; one self-signed CA (mkcert) signs both, and is mounted into the Spectio pod (`SSL_CERT_FILE`) so the server verifies Dex's certificate.
- Dex from its Helm chart `dexidp/dex` **[chart values to be validated]**, with the password database and three static users: `thomas` (admin by `SPECTIO_ADMIN_EMAILS`), `alice` and `bob`. One static client `spectio` with the redirect URI `https://spectio.test/api/v1/auth/oidc/dex/callback` and PKCE. Static passwords return `email` and `email_verified` and no groups: the same shape as EMBL's, which is what the plan must work with **[EMBL's claims to be validated with IT]**.
- Two runners, `alice` and `bob`, are two processes on the workstation with two home directories and two fixture run trees; alice's runner is told nothing of bob's.
- The scenario file `tests/k8s/multi_user.md` lists the cases lot 6 automates: alice's run is invisible to bob (404); shared to a group, bob sees it and reads its log through alice's runner; alice's runner offline gives 503 and bob sees no stale data; bob cannot cancel it; the admin publishes a catalog entry and both launch it; a forged runner credential is refused.

## 6. Deployment to `datasci-spectio-dev-internal`

- **Manifests** (`deploy/k8s/`, kustomize, base plus `minikube` and `dev-internal` overlays): a Deployment with `replicas: 1` and strategy `Recreate` (SQLite takes one writer), non-root, read-only root file system and dropped capabilities as in the spike's `k8s.yaml`; a Service; an Ingress on the internal class; a PVC for `/data` on a **block** storage class (the store refuses NFS and other network file systems: `store/db.py:36-44`); a Secret for the OIDC client secret. Which storage class the namespace offers **[to be validated with IT]**.
- **Sign-in at first deploy.** OIDC is not yet connected: Thomas signs in with the admin bootstrap link (§2). The pilot users are invited once OIDC works.
- **Network.** The login node reaches the internal ingress by outgoing HTTPS; the certificate is self-signed for now, so the runner takes a pinned CA file (`--ca-file`) and never disables verification. A DNS name and a certificate **[to be validated with EMBL IT]**.
- **Backup.** A second container in the same pod runs once a day `spectio admin backup` (the Python `sqlite3` backup API on the live database, then `PRAGMA integrity_check`, the check being the SQLite-version rule of `store/db.py`), writes `spectio-<date>.db` plus the Alembic revision and a SHA-256 to a second PVC, and keeps 14 dailies and 8 weeklies. A sidecar, not a CronJob, because a ReadWriteOnce volume cannot be shared with another pod on another node. The audit log is in the file. A copy outside the cluster (object storage) **[to be validated with IT]**.
- **Restore, tested.** `spectio admin restore <file>` checks the checksum, the integrity and that the revision is not newer than the code, then replaces the database while the Deployment is scaled to zero. The test (`tests/k8s/restore.sh` on minikube): create two users, a share and a catalog entry; back up; delete a user and a run; scale to zero, restore; scale up; assert the users, the share and the audit rows are back and that a session cookie issued before the backup still works or is refused cleanly. It runs in CI nightly and by hand at the first deployment, with the date recorded on the Progress page.

## 7. Lots

Each lot is one agent's feature slice, merged to `autopilot/integration`. **S** marks a lot that gets the security pass.

| # | Lot | Depends on | S |
|---|---|---|---|
| 1 | Identity, ownership and `can()` | none | S |
| 2 | OIDC, admin bootstrap link, central mode, Dex on minikube | 1 | S |
| 3 | Runner binding and channel | 1 | S |
| 4 | Groups, run sharing, personal and shared catalog | 1 | |
| 5 | Audit log, run event history, admin pages | 1, 4 | |
| 6 | Deployment, backup, restore and the multi-user scenario | 2, 3 | S (manifests) |

Lots 2, 3 and 4 run in parallel after lot 1; lot 6 starts its manifests with lot 2.

### Lot 1 · Identity, ownership and `can()`

- **Files:** `migrations/versions/0019_multi_user.py`, `store/schema.py`, `bootstrap.py` (user row, `instance_role`, owner backfill), `auth/secrets.py` (`Sessions.create(principal_id)`), `auth/routes.py` (exchange passes the ticket's principal), `auth/middleware.py` (`request.state.principal`), `authz.py` (new), every route file of §4 for its check, `api/me.py`, `tests/api/test_authz_matrix.py`.
- **Done when:** `uv run pytest packages/spectio-server/tests/api/test_authz_matrix.py packages/spectio-server/tests/test_sessions.py packages/spectio-server/tests/test_store.py -q` passes. The matrix runs every route of §4 for owner, group member, other user and admin; the two existing files prove `single` mode did not move.

### Lot 2 · OIDC, bootstrap link, central mode, Dex

- **Files:** `auth/oidc.py`, `auth/oidc_routes.py`, `auth/provision.py` (ported as in §2), a migration step for `oidc_logins`, `auth/host.py` and `api/browser.py` (configured hosts and origin), `serve.py` (settings), `deploy/k8s/overlays/minikube-central/dex.yaml`, `tests/security/test_oidc.py` with a fake provider.
- **Done when:** `uv run pytest packages/spectio-server/tests/security/test_oidc.py -q` passes (wrong `nonce`, `aud`, `iss`, `alg: none`, `HS256`, replayed `state`, unverified email, uninvited email, open-redirect `next`), and `tests/k8s/dex_login.sh` signs `alice` in against Dex on minikube and prints her `GET /me`.

### Lot 3 · Runner binding and channel

- **Files:** `runner_routes.py` (register-token, poll, reply, events), `auth/runner_credentials.py`, `spectio/runner/channel.py` and the `spectio runner connect` command in `spectio/cli/`, a channel-backed `files` pool for central mode, `sink.py` (events from the channel), `tests/security/test_runner_binding.py`.
- **Done when:** `uv run pytest packages/spectio-server/tests/security/test_runner_binding.py -q` passes: alice's credential polls only alice's commands; a reply, event or file read aimed at bob's run is refused; a revoked or reused registration token fails; `..` and a symlink are refused; an offline runner gives `503 runner-offline`.

### Lot 4 · Groups, run sharing, personal and shared catalog

- **Files:** `api/admin_groups.py`, `api/run_shares.py`, `api/catalog.py` (a `CatalogStore` with the file and the table backends), `spectio/catalog.py` (no change to `Entry`), web: `web/src/profile/` (runner token), `web/src/runs/` (share control, "shared with" chip), `web/src/catalog/` (personal and shared sections, "Publish" for admins), `tests/api/test_catalog_scopes.py`.
- **Done when:** `uv run pytest packages/spectio-server/tests/api/test_catalog_scopes.py packages/spectio-server/tests/api/test_run_shares.py -q` passes, and `cd web && npm run test -- catalog runs/share` passes (use the web build rules in the memory note `web-build-sandbox-configloader`).

### Lot 5 · Audit log, run event history, admin pages

- **Files:** `audit.py` (one `record()` used by lots 1 to 4), `api/admin_audit.py`, `api/run_history.py` (`GET /runs/{id}/history`, the `events` of source `api` with actors), web: `web/src/admin/` (Users, Groups, Audit, Runners) and a History tab on the run page, `tests/api/test_audit.py`.
- **Done when:** `uv run pytest packages/spectio-server/tests/api/test_audit.py -q` passes (each action of §1 writes one row; no update or delete path exists; the diff holds no secret from a canary) and `node tools/canvas/render.js` of the admin board is looked at as the UI rules ask.

### Lot 6 · Deployment, backup, restore, scenario

- **Files:** `deploy/k8s/` (base, overlays), `spectio/cli` or `spectio_server/backup.py` (`admin backup`, `admin restore`), `tests/k8s/multi_user.md`, `tests/k8s/multi_user.sh`, `tests/k8s/restore.sh`, `docs/progress/` page for the step.
- **Done when:** `bash tests/k8s/restore.sh` passes on minikube, and `bash tests/k8s/multi_user.sh` passes the §5 cases there. The first deployment to `datasci-spectio-dev-internal` is done with the same overlay, a backup runs once by hand and `restore.sh` is run against it.

## 8. Open questions for Thomas

1. **Can an admin read private runs?** Yes, every run, read only (Thomas, 2026-12-22, inbox #205). The plan had said no.
2. **Where do profiles live?** Plan: on the user's account, read through the runner (§3, point 6). The alternative, profiles stored in the server's database, makes the server hold cluster details.
3. **Mode name.** The plan reuses `local` plus OIDC (auth §1). A new `central` name would be clearer in a Helm values file.
4. **Invite-only.** Pilot users are created by an admin by email. EMBL OIDC may need open registration limited to a domain later.
5. **Shared-run actions.** Group members only read. "Relaunch my own copy of a shared run" is not in T5.
6. **IT requests** (each marked [to be validated]): block storage class, DNS name, certificate, EMBL OIDC claims, backup destination outside the cluster.

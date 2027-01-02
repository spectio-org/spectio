# Inbox — questions for Thomas

The autopilot adds entries here; answer inline with `Answer: <option>` (and a sentence if useful). Entries marked **assumed** already proceed with the recommended option; your answer overrides it on the next tick.

<!-- autopilot: append entries below this line -->

### #1 · Virgil font licence (blocks publishing the hand-drawn figures' font)

- **Context:** `tools/diagrams/FONT-LICENSE.md`. The file copied from depictio says "Copyright (c) Jason Smith … All rights reserved", while Excalidraw's page says OFL-1.1, and also MIT.
- **Options:**
  - (a) check `github.com/excalidraw/virgil` yourself and, if it is OFL, commit the font with `OFL.txt`;
  - (b) switch to Excalifont;
  - (c) keep the font local only (`SPECTIO_VIRGIL_TTF`), so CI renders SVG only and PNGs are rendered locally.
- **Recommendation:** (a), with (c) until then. **Assumed:** (c), so the font is not committed.
- **Answer (Thomas, 2026-10-26):** Virgil is set aside for now. Read as (c): the font stays local and is not committed, and figures are rendered locally. *Handled.*
- **Note (2026-10-29):** the figures now use Excalifont (option (b), Thomas's choice of font), still local only ([decision log](../decisions/log.md#2026-10-29-the-hand-drawn-figures-switch-from-virgil-to-excalifont)).

### #2 · Install telemetry: opt-in (current) or opt-out like depictio?

- **Context:** `telemetry-and-analytics.md` §0.4.
- **Options:**
  - (a) opt-in with a prompt at `spectio init` and at the first admin sign-in (current);
  - (b) opt-out like depictio, with a notice and the payload preview.
- **Recommendation:** (a) for institutional installs. **Assumed:** (a).
- **Answer (Thomas, 2026-10-26):** (b) opt-out, like depictio. Applied in `telemetry-and-analytics.md` §0.4 and §2.3. *Handled.*

### #3 · Let CI merge into `main`?

- **Context:** `documentation-system.md` §8, `autopilot.md` §8. PRs into `autopilot/integration` auto-merge after the checks and the doc review. Merging into `main` needs `AUTOMERGE_MAIN=true`, and branch protection set up with the `gh` commands in `autopilot.md` §8.
- **Options:**
  - (a) keep human merges into `main` for now;
  - (b) set the variable now.
- **Recommendation:** (a) until W1 has run once; then (b). **Assumed:** (a).
- **Answer (Thomas, 2026-10-26):** Claude may merge into `main` for now. The autopilot merges the promotion PR (merge commit) once every check passed and doc-reviewer approved. Applied in `CLAUDE.md`, the autopilot skill and `autopilot.md` §5 and §8. *Handled.*

### #4 · Permissions, status line and hook for unattended runs

- **What to add:** the JSON in `autopilot.md` §4, which covers the permission rules, the budget status line and the `StopFailure` hook. Agents cannot add it themselves.
- **Answer with:** `done` when added.
- **Status (2026-10-26):** a ready file is in `tools/autopilot/claude-settings.json` (the current `.claude/settings.json` plus the rules of `autopilot.md` §4; `git push origin main` is not denied, per #3). An agent may not write `.claude/settings.json` itself (refused as self-modification). Copy it with `cp tools/autopilot/claude-settings.json .claude/settings.json` and commit.
- **Answer (Thomas, 2026-10-26):** the file was copied to `.claude/settings.json` on `main` (`7dd8488`), at Thomas's request. The permissions themselves are to be discussed again. *Open.*
- **Answer (Thomas, 2026-10-29T12:50:30.531Z, dashboard):** what still needs to be done ? *Open (needs Thomas's confirmation in a session or commit).*

### #5 · Clean git history before the repository is shared

- **Context.**
  - The remote has a single branch, `claude/foundations-2026-10-26`, which is also its default. Nobody else has cloned it.
  - Its history holds, in commit `b2687d8`, screenshots and a video that show the owner's name, initials, `/scratch/tw/…` and "EMBL SLURM".
  - It also holds a 3.3 MB GIF committed in `0e5b97a` and removed later.
  - The design boards themselves (`design/ui-canvas`, current tree) still show those names. Media are now rendered with fixture names.
- **Done (additive, nothing deleted).** A new branch `main` with one clean commit holding the current tree was pushed. The old history is kept as the local branch `archive/history-2026-10-26` and on the remote branch above.
- **Your part.** In GitHub settings, make `main` the default branch. Then delete the old branch (`git push origin --delete claude/foundations-2026-10-26`), or tell the autopilot to do it.
- **Optional.** Also replace the real names in the boards with fixtures before going public.
- **Answer (Thomas, 2026-10-27, dashboard):** "make `main` the default branch, done?" Yes: the remote's default branch is `main` (checked with `git ls-remote --symref origin HEAD`). The old remote branch `claude/foundations-2026-10-26` still exists; it is deleted only on Thomas's explicit go (the history stays as the local `archive/history-2026-10-26`). *Open (branch deletion).*

### #6 · Nextflow ingestion: keep the Tower protocol, or only Spectio's own plugin?

- **Context.** `docs/research/adoption-and-positioning-2026-10-26.md` §2 and `synthesis.md` §1 and §2bis. Accepting Nextflow's built-in Tower protocol gives zero-install monitoring, as nf-shard does, but the protocol is undocumented and positions Spectio closer to Seqera.
- **Options:**
  - (a) keep both, with the Tower route labelled unofficial and best effort;
  - (b) `nf-spectio` only.
- **Recommendation:** (a) for the alpha, revisited before the public beta. **Assumed:** (a).
- **Answer (Thomas, 2026-10-26):** to discuss, choosing the best balance of sustainability, features, access to information and ease of connection. Proposal sent in the session: `nf-spectio` as the main route, set up once by `spectio login`; the Tower protocol kept as a best-effort fallback for monitoring only. *Open.*
- **Answer (Thomas, 2026-10-26, later):** (b) `nf-spectio` only, for Nextflow and from the MVP on. The Tower protocol is not implemented. The reason is coexistence rather than replacement: a run can report to Seqera Platform and to Spectio at the same time, so users can move between the two. See [decision 0001](../decisions/0001-nextflow-through-nf-spectio.md). *Handled.*

### #7 · Licence and the date the repository goes public

- **Context.** JOSS needs more than six months of public history, and an OSI licence (adoption note §4).
- **Options:**
  - (a) MIT, public at the start of the private alpha (0.2);
  - (b) MIT, public at the beta.
- **Recommendation:** (a). **Assumed:** none. This needs your decision before the repository becomes public.
- **Answer (Thomas, 2026-10-26):** MIT. The date the repository goes public is not set; it depends on progress. *Licence handled; date open.*

### #8 · Do not set branch protection yet (R8b blockers)

- **Context:** `docs/reviews/R8b-depictio-tooling.md`, findings DEP-T-001 and DEP-T-002.
  - The required checks listed in `autopilot.md` §8 include path-filtered workflows, so docs-only PRs would wait forever.
  - release-please with the default token can trigger neither the release builds nor the checks on its own PR.
- **Recommendation:** run the `gh` protection commands of `autopilot.md` §8 only after APPLY1 has added:
  - a single `ci-ok` check;
  - a GitHub App token for release-please and the other bot PRs.
- **Your part, meanwhile:** create a GitHub App for the repository (contents and pull requests: write), and store its ID and key as environment secrets.
- **Assumed:** protection is not set.
- **Answer (Thomas, 2026-10-27, dashboard):** asked what to do concretely. Steps sent in the session: create the GitHub App (Contents and Pull requests: read and write, Issues: read and write for the release-please labels **[to be validated]**, webhook off), install it on this repository only, generate a private key, store the App ID and the key as environment secrets, as this entry and dev-env §12 say (the `release` environment name and the secret names are D4's proposal); D4 wires it with `actions/create-github-app-token` **[inputs to be validated from its README]**. *Open (waiting for the App).*

### #9 · GitHub organisation for packages and images (DEP-T-026)

- **Context:** the names `spectio`, `spectio-server`, `spectio-sdk`, `spectio-cli` and `@spectio/client` were free on PyPI and npm on 2026-10-26. Trusted publishers and GHCR packages are bound to the owner and the repository.
- **Options:**
  - (a) a `spectio` organisation;
  - (b) one organisation shared with depictio;
  - (c) stay under `weber8thomas` until 0.1.0.
- **Recommendation:** (a) or (b), decided before 0.1.0, with the names reserved then. **Assumed:** (c).
- **Answer (Thomas, 2026-10-26):** (c) for now; to be moved later. *Handled.*
- **Update (Thomas, 2026-10-29):** (a). The repository moved to the `spectio-org` organization (`spectio` was taken) before the first PyPI upload, so the trusted publishers and the `0.0.0` packages use it ([decision log](../decisions/log.md#2026-10-29-the-repository-moves-to-the-spectio-org-organization)). *Decided.*

### #10 · Create the Cloudflare account and the two secrets (dev previews)

- **Context:** `dev-environment-and-testing.md` §7.1. Without these secrets, `previews.yml` builds but does not deploy.
- **Your part (about 10 minutes):**
  1. Create a free account at dash.cloudflare.com.
  2. Go to *My Profile → API Tokens → Create token → Custom* and give the token the permission *Account · Cloudflare Pages · Edit*, on your account only.
  3. Copy the *Account ID* shown on the dashboard.
  4. In GitHub, go to *Settings → Environments → New environment* `previews`, and add the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
  5. Optional: in *Zero Trust → Access*, restrict `*.spectio.pages.dev` previews to your email.
- **Answer with:** `done`. Step D5 then checks everything end to end.
- **Answer (Thomas, 2026-10-26):** done, the secrets are set in the repository. *Handled.*

## TRIAGE1 (2026-10-27)

**Step page:** [TRIAGE1](../progress/W2/TRIAGE1.md)

- **Triaged:** 320 findings from R1, R2, R4, R5, R7, R8, R8b, R9, R11 and R12. 163 accepted, 4 rejected, 153 sent here.
- **Assumed:** 88 of the 153 already proceed on the recommended option, marked `assumed — pending Thomas`. The other 65 wait for your answer.
- **How to answer:** the 153 are grouped by decision into #11 to #30. #11 to #27 hold the reserved questions: #11 to #26 block parts of APPLY1 and come first; #27 only holds messages to other teams and blocks nothing. #28 to #30 only list assumptions to confirm. One `Answer:` line per entry is enough; name a finding ID to make an exception.

APPLY1 applies the accepted and assumed findings of R1 to R11 and leaves the sections named under **Blocked** untouched until you answer. R12 findings are outside APPLY1's rounds, so they block a later apply step, not APPLY1.

### #11 · Ingest credential for observed runs, and are observed runs in 0.1?

- **Covers:** [SR-001](../reviews/R1-consistency.md#sr-001-blocker-the-engine-server-ingest-contract-is-undefined) (blocker), [SEC-108](../reviews/R5-security.md#sec-108-major-ingest-credentials-for-observed-runs-are-undefined-and-tokens-may-land-on-command-lines-in-configs-and-in-captured-run-metadata).
- **Context:** api §14 (the engine → server ingest contract: envelope, run handshake, driven-run variables, batching, logs) cannot be written until we know how a run started in a terminal gets a credential. SEC-108 proposes a dedicated ingest token: scope `ingest:write`, one project, may only create observed runs and post their events, 30 days, rotatable, a 0600 file written by `spectio login`, never on a command line.
- **Options:**
  - (a) api §14 as proposed; observed runs use the SEC-108 ingest token, written once by `spectio login` / `engine … --install`;
  - (b) api §14 as proposed; observed runs only through a wrapper (`spectio run nextflow …`) that gets a per-run token;
  - (c) driven runs only in 0.1; observed runs from the alpha.
- **Recommendation:** (a), with the scope registered once in auth §3 (see #13).
- **Assumed:** none.
- **Blocked:** APPLY1 for api §14 and the auth §3 ingest-token row; nf-spectio and the Snakemake logger credential handling (spike T2 envelope); the walking skeleton. Related assumptions that already proceed: [SR-006](../reviews/R1-consistency.md#sr-006-major-the-cli-command-tree-lacks-commands-that-other-specs-cite) (no wrapper, setup by `spectio login`, see #28) and [CH-002](../reviews/R4-constraints.md#ch-002-major-no-compatibility-window-for-the-ingest-and-runner-protocols-across-bridge-runner-and-server-versions) (separate ingest version, see #28).
- **Note:** Not needed for 0.0.1 (single user, local engines; Thomas 2026-10-27); stays open for later versions.
- **Note (2026-10-27, cut revised):** 0.0.1 now runs on SLURM from a per-user server on the login node ([log](../decisions/log.md#2026-10-27-001-revised-on-the-cluster-no-gates-a-token-link)), not with local engines. Still not needed for 0.0.1: observed runs are out of it, and the plugins only write to the spool.
- **Answer (Thomas, 2026-10-27, dashboard):** (a), as recommended. Not needed for 0.0.1; applied to api §14 and auth §3 in the next apply pass (see the [decision log](../decisions/log.md#2026-10-27-inbox-answers-5-to-37-dashboard), "Applied later"). *Decided.*
- **Note 2026-10-28:** 0.0.1 now monitors runs started from a terminal ([log](../decisions/log.md#2026-10-28-001-also-monitors-runs-started-from-a-terminal-bridges-published-in-the-engines-catalogues)), but still needs no ingest token: the server reads their spool from the launch directory, found through a pointer file ([architecture §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal)). The token stays for runs whose spool the server cannot read.

### #12 · Runner ↔ server transport and runner credential lifetime

- **Covers:** [SR-002](../reviews/R1-consistency.md#sr-002-blocker-runner-server-protocol-no-owner-two-transports-two-credential-lifetimes) (blocker), [SEC-106](../reviews/R5-security.md#sec-106-major-the-runner-credential-has-no-route-allow-list-and-it-can-forge-the-check-values-that-drive-auto-approval), [CH-032](../reviews/R4-constraints.md#ch-032-minor-runner-channel-in-practice-proxies-idle-timeouts-the-jvm-and-internal-cas), [CH-007](../reviews/R4-constraints.md#ch-007-major-runner-commands-have-no-table-three-transports-and-no-idempotent-launch), [UX-124](../reviews/R12-ui-scenarios.md#ux-124-minor-connecting-and-checking-a-runner) (R12).
- **Context:** two transports and two credential lifetimes coexist; architecture §7.7 becomes the owner either way.
  - SR-002: one primary transport, and does the runner credential rotate or live until revoked?
  - SEC-106: runner credential rotated every 24 h (registration until revoked), stored 0600 or in a keyring, accepted only on `/runners/{id}/*`, events bound to the environment and assigned runner, a gate policy may disable auto-approval from runner values, only owning-group admins mint registration tokens.
  - CH-032 (assumed): HTTPS long poll of at most 55 s, proxy variables and a CA bundle read by bridges and runner, checked by `spectio doctor`.
  - CH-007 (assumed): a `runner_commands` table with leases, written in the decision's transaction; idempotent launch through the head-job name `spectio-<run>-<launch>`.
  - UX-124 (R12): EnvConnect shows a 15 min single-use registration token and a 24 h rotation that no spec sets; also a `runner.self_check` event and module loading.
- **Options:**
  - (a) HTTPS long poll (as admin §3.2 and the 2026-10-25 log say), chunked upload for files, WebSocket route removed; SEC-106 in full, with the UX-124 values (15 min registration, 24 h rotation with overlap);
  - (b) as (a), but the runner credential lives until revoked (SEC-106 allow-list and run binding only);
  - (c) runner-initiated WebSocket over 443 with long-poll fallback.
- **Recommendation:** (a). Checking EMBL proxies needs EMBL IT and waits until access exists.
- **Assumed:** CH-032 and CH-007 proceed on their option A; the credential lifetime and who mints registration tokens are not assumed.
- **Blocked:** APPLY1 for architecture §7.7 and the auth §3 runner row; every launch, cancel, file view and stop file; the walking skeleton. UX-124 blocks the EnvConnect values (later apply).
- **Note:** Not needed for 0.0.1 (single user, local engines; Thomas 2026-10-27); stays open for later versions.
- **Note (2026-10-27, cut revised):** 0.0.1 now runs on SLURM from a per-user server on the login node ([log](../decisions/log.md#2026-10-27-001-revised-on-the-cluster-no-gates-a-token-link)), not with local engines. Still not needed for 0.0.1: the runner is built into the server process; a shared server with remote runners stays later.
- **Answer (Thomas, 2026-10-27, dashboard):** asked for the pros and cons of (a), (b) and (c), and why (a). (a): outbound HTTPS long poll passes the cluster proxies, and a stolen runner credential expires within 24 h; the cost is rotation logic. (b): simpler, no rotation, but a leaked credential stays valid until someone revokes it. (c): commands arrive instantly with fewer requests, but HPC proxies often cut long-lived connections ([CH-032](../reviews/R4-constraints.md#ch-032-minor-runner-channel-in-practice-proxies-idle-timeouts-the-jvm-and-internal-cas)), so a long-poll fallback is needed anyway and there are two transports to maintain. (a) is recommended for robustness behind proxies at little cost. Not needed for 0.0.1 (the runner is built into the server). *Open.*

### #13 · Token registry, authorisation matrix and which column authorises reads

- **Covers:** [SR-024](../reviews/R1-consistency.md#sr-024-major-tokens-are-specified-twice-differently), [SEC-104](../reviews/R5-security.md#sec-104-major-no-endpoint-action-scope-role-matrix-so-every-endpoint-has-a-principal-and-a-can-cannot-be-checked), [SEC-128](../reviews/R5-security.md#sec-128-minor-revocation-latency-deactivation-and-abuse-limits-on-ingest-and-sse), [SEC-122](../reviews/R5-security.md#sec-122-major-gate-decisions-through-embed-tokens-are-attributed-to-the-hosts-service-account-which-bypasses-human-policies), [CH-030](../reviews/R4-constraints.md#ch-030-major-moving-a-run-between-projects-rewrites-millions-of-rows-and-contradicts-the-append-only-log), [UX-201](../reviews/R7-ui.md#ux-201-major-role-dependent-states-are-not-drawn-and-the-api-does-not-say-which-actions-are-allowed), [SEC-112](../reviews/R5-security.md#sec-112-major-sse-the-event-log-and-search-have-no-stated-tenancy-filter-revocation-behaviour-or-rule-for-events-with-no-project), [UX-111](../reviews/R12-ui-scenarios.md#ux-111-minor-where-each-gate-comes-from-and-lab-wide-figures) (R12).
- **Context:**
  - SR-024: auth §3 owns token kinds, formats, lifetimes and one scope registry. JWT access plus rotated refresh, opaque `spk_` for personal and service tokens?
  - SEC-104: an endpoint → action → scope → role matrix in api §6; effective rights = role ∩ token scopes ∩ project restriction ∩ gate policy; new tokens restricted to one project unless "all my projects" is ticked.
  - SEC-128: revocation checked per request (cache ≤ 30 s), per-run-token ingest limit with 429, SSE connections capped per principal. The `/version` part conflicts with the 2026-10-26 decision (git_sha in the footer).
  - SEC-122: `decide` embed tokens carry an `act` claim naming the end user, signed by the host's service account, 5 min TTL, unknown users refused; postMessage with explicit `targetOrigin` and `event.origin` checks. This commits LabID and other host apps to sign `act`.
  - CH-030: `project_id` authorises only root objects (runs, workflows, environments, webhooks); child tables resolve through `run_id`; moving a run is a chunked 202 Operation.
  - UX-201: the UI hides what a role can never do and disables with a reason what a grant would allow; the API returns `allowed_actions` computed from the SEC-104 matrix.
  - SEC-112 (assumed): every event carries `project_id` or `environment_id`, a per-event fan-out filter, streams end within 30 s of revocation.
  - UX-111 (assumed, R12): `can_decide` replaced by UX-201's `allowed_actions` once answered.
- **Options:**
  - (a) all recommendations: SR-024 (a), SEC-104 A, SEC-128 B (keep `/version` public), SEC-122 A, CH-030 A, UX-201 (a);
  - (b) as (a), but tokens stay unrestricted by default (SEC-104 B);
  - (c) one opaque `spk_` format for every token (SR-024 b), the rest as (a).
- **Recommendation:** (a). The SEC-122 postMessage origin checks apply whatever the answer.
- **Assumed:** SEC-112 A and UX-111 A proceed; the rest is not assumed.
- **Blocked:** APPLY1 for auth §3 (token catalogue, scope list, revocation), api §6 (matrix, role rows), api §4 limits, api §9 embeds and the LabID integration contract, api §5 `allowed_actions`, api §5/§7/§8 tenancy and run move; the role-variant boards of R7; spike sec-authz-matrix exit criteria.
- **Answer (Thomas, 2026-10-27, dashboard):** (a), but kept lightweight for single-user mode and the MVP: 0.0.1 keeps only the token link of dev-env §15.3; the token registry, matrix and scopes apply from the first multi-user version. Spec edits in the next apply pass (see the [decision log](../decisions/log.md#2026-10-27-inbox-answers-5-to-37-dashboard), "Applied later"). *Decided.*

### #14 · Which Unix identity a launch runs as, and who may move a run to another runner

- **Covers:** [SR-014](../reviews/R1-consistency.md#sr-014-major-which-unix-account-runs-a-launch-on-a-group-owned-environment-is-undefined), [SEC-101](../reviews/R5-security.md#sec-101-blocker-a-runners-unix-account-is-not-tied-to-the-principals-who-launch-on-it) (blocker), [UX-206](../reviews/R7-ui.md#ux-206-major-review-queue-scopes-bulk-actions-and-move-to-another-runner-have-no-endpoint), [SEC-103](../reviews/R5-security.md#sec-103-major-group-credentials-reach-runners-and-jobs-where-any-pipeline-or-scheduler-user-can-read-them).
- **Context:** on a group-owned environment, the runner's Unix (or Kubernetes) account is not tied to the people who launch on it.
  - SR-014: `execution_identity: per_user` only, or `per_user` and `shared` (a service account with explicit delegation)?
  - SEC-101: an environment records `run_as`; a launch needs a grant plus a link or a revocable delegation from that user; a runner moves only between runners with the same `run_as`.
  - UX-206: gate assignment (assignee, `snoozed_until`, `deciders[]`, advisory only) and who may `:reassign` a queued run (owner and editors, same `run_as` only).
  - SEC-103 (assumed): per-run credentials as 0600 files, `--export=NONE` for head jobs, neutral job names, `PrivateData=jobs` recommended to sites.
- **Options:**
  - (a) one runner per user by default (SEC-101 A); a service-node runner submitting per user through slurmrestd with per-user JWTs where it exists (SEC-101 B); a declared `shared` account only with listed delegation; UX-206 (a);
  - (b) `per_user` only (SR-014 a), no shared accounts; UX-206 (a);
  - (c) as (a), but drop assign, snooze and "Move to another runner" from the boards for 0.1 (UX-206 c).
- **Recommendation:** (a), never an undeclared shared account. The EMBL acceptable-use policy and slurmrestd availability are **[to be validated at EMBL]** and need EMBL IT.
- **Assumed:** SEC-103 A proceeds; the identity model is not assumed.
- **Blocked:** APPLY1 for api §6, schedulers §6, the environments/runners schema and the gate assignment fields (api §5/§7, checking); spike sec-slurm-identity; runner protocol design and P1 planning.
- **Note:** Not needed for 0.0.1 (single user, local engines; Thomas 2026-10-27); stays open for later versions.
- **Note (2026-10-27, cut revised):** 0.0.1 now runs on SLURM from a per-user server on the login node ([log](../decisions/log.md#2026-10-27-001-revised-on-the-cluster-no-gates-a-token-link)), not with local engines. Still not needed for 0.0.1: every launch runs as the Unix account that started `spectio serve`.
- **Answer (Thomas, 2026-10-27, dashboard):** "skip k8s for now; focus on local and SLURM launch". No option was named. The autopilot reads it as (a) restricted to local and SLURM (per-user runner, slurmrestd where it exists, declared shared accounts only with delegation), with the Kubernetes identity model deferred; this reading needs Thomas's confirmation, and the SEC-103 text stays *assumed* until then. *Open (reading to confirm).*

### #15 · `single` mode on shared login nodes

- **Covers:** [SR-031](../reviews/R1-consistency.md#sr-031-major-single-user-mode-trusts-loopback-but-loopback-is-shared-on-a-login-node), [SEC-102](../reviews/R5-security.md#sec-102-blocker-single-mode-trusts-loopback-but-loopback-is-shared-by-every-user-of-a-login-node) (blocker).
- **Context:** `single` mode trusts tokenless 127.0.0.1, which every user of a login node shares. Both reviews ask whether that deployment is supported, and how.
- **Options:**
  - (a) supported, hardened: tokenless only on a 0700 Unix socket with SO_PEERCRED, or a 0600 local token; TCP loopback needs a cookie from a one-time URL; Host allow-list and CSRF on every write;
  - (b) `single` mode only on laptops and service nodes;
  - (c) (a), and also refuse to start tokenless when other users are logged in.
- **Recommendation:** (a): never trust the network peer, and keep the no-setup HPC story. Validate in spike sec-single-mode.
- **Assumed:** none.
- **Blocked:** APPLY1 for auth §1/§6 and api §1/§6; spike sec-single-mode; the walking-skeleton auth design.
- **Note:** Not needed for 0.0.1 (single user, local engines; Thomas 2026-10-27); stays open for later versions.
- **Note (2026-10-27, cut revised):** the 0.0.1 part is answered ([log](../decisions/log.md#2026-10-27-001-revised-on-the-cluster-no-gates-a-token-link)): 0.0.1 now runs on the login node, so tokenless loopback is not accepted. The server binds to 127.0.0.1 only, the user opens it through an SSH tunnel, and every request needs the token set as a cookie from a one-time link ([dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts)). The rest stays open for later versions: a Unix socket with SO_PEERCRED, refusing to start when other users are logged in, `single` mode on a shared server.
- **Answer (Thomas, 2026-10-27, dashboard):** "too complex, re-explain". Re-explained in the session: the 0.0.1 part is already settled by the token link; three points stay open for later: a Unix socket that only the owner can open, refusing to start when other users are logged in, and `single` mode on a shared server. *Open.*
- **Note (2026-10-28, Thomas):** how the user reaches the server in 0.0.1 is decided ([log](../decisions/log.md#2026-10-28-001-head-in-tmux-on-the-login-node-ssh-config-and-spectio-open)): an SSH config entry with `LocalForward`, with nothing to install, and `spectio-open <host> [--node <login node>]`, a small laptop tool, side by side ([dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), Access). The token link and the security requirements are unchanged; the later-version part of this item stays open.
- **Note (2026-10-29, Thomas):** the laptop tool is now `spectio open`, a command of the `spectio` package, no longer the separate package `spectio-open` ([log](../decisions/log.md#2026-10-29-the-laptop-command-becomes-spectio-open-in-the-spectio-package)); the security requirements are unchanged.

### #16 · What ships in 0.1 (MVP cut)

- **Covers:** [SR-007](../reviews/R1-consistency.md#sr-007-major-phase-labels-do-not-map-to-release-stages-and-the-phase-tables-contradict-each-other), [SR-018](../reviews/R1-consistency.md#sr-018-major-pause-immediate-stop-or-after-the-current-stage), [SR-023](../reviews/R1-consistency.md#sr-023-major-gate-checks-depend-on-the-depictio-catalogue-but-01-has-no-depictio), [DL-104](../reviews/R8-depictio.md#dl-104-major-the-catalogue-as-a-gate-check-source-multiqc-outputs-have-no-columns-and-half-of-the-recipes-cannot-run-standalone), [CH-004](../reviews/R4-constraints.md#ch-004-major-no-scale-model-and-no-performance-budgets-in-any-spec), [UX-227](../reviews/R7-ui.md#ux-227-minor-boards-show-features-outside-the-mvp-without-marking-them), [UX-115](../reviews/R12-ui-scenarios.md#ux-115-minor-outputs-retention-and-the-depictio-hand-off) (R12).
- **Context:** one owner for "what ships in which stage" (new dev-env §15), then the scope questions that depend on it:
  - SR-007: local + SLURM in 0.1; Kubernetes launcher, Postgres, Compose and OIDC in the alpha; Helm in the beta; depictio sink after 0.1; Kafka unscheduled.
  - SR-018: both `:pause` (after a stage) and `:stop` (immediate, keep the cache)? Needed in 0.1?
  - SR-023 and DL-104: 0.1 gate checks bind only to Spectio's own bindings and `multiqc.parquet`; catalogue recipes wait for a public `depictio recipe run` that resolves `dc_ref` (61 MultiQC outputs have no columns; 186 of 339 recipes have `dc_ref` sources). This narrows the 2026-10-26 "one catalogue, two renderers" decision.
  - CH-004: are "100 000 tasks in one run" and "50 concurrent runs" targets for the 0.2 alpha or for 1.0?
  - UX-227 and UX-115: no manual "Send to depictio" in 0.1; a phase chip on boards for 1b features; RunOutputs directory listing and per-run retention now, report sandbox rules decided with #23.
- **Options:**
  - (a) all recommendations: SR-007 (a), SR-018 (a), SR-023 (a) + DL-104 (a), CH-004 A (targets for 1.0, measured by spike S1 in the alpha), UX-227 (a), UX-115 A;
  - (b) as (a), but the Kubernetes launcher is already in 0.1 (SR-007 b);
  - (c) as (a), but pause and stop are both left out of 0.1 (SR-018 c).
- **Recommendation:** (a). The old phase tables are marked historical with a link to dev-env §15. OIDC phasing is asked in #20 (UX-202).
- **Assumed:** none.
- **Blocked:** APPLY1 for dev-env §15, api §5 run verbs and state machine, api §13.6 rule 1, checking §7, reuse §0, api §15 (scale), the stage tags of SR-010, SR-035, SR-042 and SR-043; P1 walking-skeleton cut and P2 milestones; the MVP RunScheduler variant.
- **Answer (Thomas, 2026-10-27):** the reviewers' 0.1 cut is too heavy. The first version is **0.0.1**, a basic local MVP: one user with no sign-in and no roles; the engines run on the same machine as Spectio (local executor), with no SLURM, no Kubernetes and no remote runner; in it: launch a run from the UI, monitor it (state, tasks, stages), relaunch it with changed parameters, track parameters across runs, a simple QC check and gate on one stage, Snakemake (logger plugin) and Nextflow (`nf-spectio`). Out of it: multi-user, auth, roles, OIDC/SAML, share links, SLURM and Kubernetes launchers, scheduler monitoring, Postgres, Compose, Helm, the depictio hand-off, WES, MCP, embedded elements, LabID. The single owner of version contents is now [dev-env §15](../specs/dev-environment-and-testing.md#15-what-ships-in-which-version); summary page [MVP 0.0.1](../specs/mvp-0.0.1.md); log entry [2026-10-27](../decisions/log.md#2026-10-27-first-version-is-001-a-basic-local-mvp). What later versions contain stays open, with no assumption: SR-007's stage split, SR-018 (pause and stop), SR-023 + DL-104, CH-004, UX-227 and UX-115 still wait for an answer. *Partly handled.*
- **Note (2026-10-27, cut revised again):** Thomas revised the 0.0.1 cut later the same day ([log](../decisions/log.md#2026-10-27-001-revised-on-the-cluster-no-gates-a-token-link)): runs go to SLURM (head through `sbatch`) from a per-user server on the login node, opened with a token link through an SSH tunnel; no QC checks and no gates in 0.0.1. [dev-env §15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) is updated; the open scope questions above are unchanged.

### #17 · Features after 0.1: WES, TRS, Seqera API, Galaxy, batches, chaining

- **Covers:** [SR-010](../reviews/R1-consistency.md#sr-010-major-the-wes-facade-has-four-release-dates-and-is-under-specified), [FC-044](../reviews/R9-landscape.md#fc-044-minor-the-wes-facade-does-not-say-which-dialect-it-speaks), [FC-046](../reviews/R9-landscape.md#fc-046-minor-synthesis-3-standards-and-existing-projects-is-out-of-date-galaxy-is-more-than-a-minimal-wes), [FC-048](../reviews/R9-landscape.md#fc-048-minor-trs-be-a-client-before-being-a-server), [FC-051](../reviews/R9-landscape.md#fc-051-minor-partial-compatibility-with-the-seqera-api-contradicts-decision-0001), [UX-120](../reviews/R12-ui-scenarios.md#ux-120-major-batch-launches-and-spectios-own-queue) (R12), [UX-121](../reviews/R12-ui-scenarios.md#ux-121-minor-scheduled-start-notifications-pre-flight) (R12), [UX-122](../reviews/R12-ui-scenarios.md#ux-122-major-chaining-runs) (R12), [DEP-T-028](../reviews/R8b-depictio-tooling.md#dep-t-028-minor-a-try-spectio-codespace-for-design-partners), [UX-210](../reviews/R7-ui.md#ux-210-major-the-notification-bell-and-notify-me-when-it-is-back-have-no-endpoint-and-no-board).
- **Context:** each item adds, drops or schedules a feature.
  - SR-010: the GA4GH WES facade ships in the public beta (0.5–0.9), before it, or when a design partner needs it? FC-044 (assumed): strict WES 1.1.0, Sapporo 2.x a non-goal.
  - FC-048: a TRS client (register from a WorkflowHub or Dockstore TRS URL) next to RO-Crate import, under the #25 outbound policy; the TRS server stays later.
  - FC-051: mark synthesis §7bis item 6 (partial Seqera API compatibility) "not planned (decision 0001)", with a new dated log entry.
  - FC-046: refresh synthesis §3 (assumed); the Galaxy `spectio.engine` adapter under roadmap ideas is not assumed.
  - UX-120, UX-122: batch launches with a Spectio-side queue, and run chaining (fetchngs → rnaseq), both after 0.1. UX-121: no `start_at` for now.
  - DEP-T-028: a "try Spectio" Codespaces image for design partners (costs Codespaces quota).
  - UX-210 (assumed): in-app notifications now; Web Push decided after spike S-R7-3.
- **Options:**
  - (a) all recommendations: WES in the public beta, TRS client later, Seqera API not planned, no Galaxy adapter, batches and chaining after 0.1, no `start_at`, Try Codespace at the public beta, Web Push after S-R7-3;
  - (b) as (a), plus the Galaxy adapter under roadmap ideas (FC-046 B);
  - (c) as (a), but keep the Seqera API item "to be studied after a legal check" (FC-051 B).
- **Recommendation:** (a).
- **Assumed:** FC-044 A, the FC-046 table refresh and UX-210 (a) proceed.
- **Blocked:** APPLY1 for api §0/§1/§5/§10 labels (WES, TRS), synthesis §7bis item 6 and its log entry, the roadmap ideas, dev-env §14 private-alpha list, the WES item on the landing page (DOC-001); the LaunchBatch, LaunchChain and LaunchReview boards (later apply).
- **Answer (Thomas, 2026-10-27, dashboard):** to rediscuss later, separately. Nothing changes; the assumed parts stay assumed. *Deferred.*

### #18 · Who can read a project: visibility values and share links

- **Covers:** [SR-029](../reviews/R1-consistency.md#sr-029-major-project-visibility-has-three-values-in-the-model-and-two-in-the-ui), [SEC-121](../reviews/R5-security.md#sec-121-major-instance-visibility-means-everyone-so-on-a-public-or-demo-instance-internal-projects-are-readable-by-anonymous-guests), [DL-112](../reviews/R8-depictio.md#dl-112-minor-instance-is_public-over-exposes-data-on-public-mode-depictio-or-when-embedding-is-on), [SEC-117](../reviews/R5-security.md#sec-117-major-share-links-contradict-the-guest-grant-and-gate-policy-rules-and-work-as-forwardable-bearer-invitations), [UX-204](../reviews/R7-ui.md#ux-204-major-no-share-link-landing-no-create-link-tab-and-no-endpoint-to-list-or-revoke-links), [SR-019](../reviews/R1-consistency.md#sr-019-major-principal-kinds-guests-plugin-and-bridge-principals-are-outside-the-enum).
- **Context:**
  - SR-029 proposes two values like depictio (`private` / `instance`, default viewer grant to the owning group); SEC-121 proposes three (`private` / `instance` for signed-in users / `public` for guests and anonymous, gated by `allow_public_projects`, depictio `is_public` → `public`).
  - DL-112: mirroring `instance` to depictio's `is_public` exposes projects to anonymous users in public, single-user or embed mode; mirror only in standard mode with embedding off, otherwise grant viewer to an instance-wide group.
  - SEC-117 and UX-204: share links contradict the guest rules. Proposal: a separate `link` principal kind; owner and editor create viewer links, only owners create reviewer links (email, one gate, single use, one-time code); a link guest decides only the gates the link names. Check against the 2026-10-26 staging decision (reviewer links bound to one project, role and expiry).
  - SR-019 (assumed): `guest` principal kind with `expires_at` and `share_link_id`; SEC-117 may rename it `link`.
- **Options:**
  - (a) three values (SEC-121 A), DL-112 (a), SEC-117 A / UX-204 (a), the principal kind reconciled with SR-019;
  - (b) two values with `instance` hidden from guests (SEC-121 B), the rest as (a);
  - (c) two values, `instance` readable by guests (current), editors keep minting any link (UX-204 b).
- **Recommendation:** (a).
- **Assumed:** SR-019 (a) proceeds; the kind may be renamed by your answer.
- **Blocked:** APPLY1 for api §6/§12/§13.2 visibility and mapping, auth §2/§2.1 share links, the `principals.kind` enum, the sharing UI (ShareDialog, ShareLanding), the share-link endpoints and the staging reviewer flow (dev-env §13).
- **Answer (Thomas, 2026-10-27, dashboard):** too complex for the MVP. Visibility values and share links wait for a later version; the assumed SR-019 part stays assumed. *Deferred.*

### #19 · Project roles and who may decide a gate (people and agents)

- **Covers:** [SR-025](../reviews/R1-consistency.md#sr-025-major-launcher-and-reviewer-rungs-on-a-ladder-or-capability-flags), [SR-033](../reviews/R1-consistency.md#sr-033-major-on_fail-open_gate-creates-a-gate-with-no-items-policy-or-deciders), [SEC-114](../reviews/R5-security.md#sec-114-major-spectioyml-from-a-workflow-repository-can-widen-gate-policy-add-code-and-add-editable-paths-with-each-new-version), [UX-217](../reviews/R7-ui.md#ux-217-major-workflow-visibility-per-group-is-drawn-but-the-data-model-has-no-workflow-grants), [SEC-111](../reviews/R5-security.md#sec-111-major-agent-decisions-on-gates-are-not-bounded-or-reversible-and-they-record-a-self-reported-identity), [UX-106](../reviews/R12-ui-scenarios.md#ux-106-major-the-meaning-of-flag-undecided-items-and-reviewer-added-flags) (R12), [UX-126](../reviews/R12-ui-scenarios.md#ux-126-major-quotas-limits-and-who-may-launch-where) (R12).
- **Context:**
  - SR-025: base role viewer / editor / owner plus `launch` and `review` capabilities, or a five-step ladder?
  - SR-033: a gate opened by `on_fail: open_gate` is decided by project reviewers and above, `agents: none`, unless the overlay's run-level `decide` says otherwise.
  - SEC-114: policy keys in a repository `spectio.yml` stay inert until a project editor approves them per workflow version; strictest of instance, project, overlay and author wins.
  - UX-217: the workflow catalogue is per project (no `workflow_grants`) for the MVP.
  - SEC-111: agent approvals take effect after a 15 min hold with notification, at most 10 % excluded items, per-agent rate limits, no bulk-decide for agents, `claimed_model`, MCP tokens with `aud=<instance>/mcp`.
  - UX-106 (R12): anyone allowed to decide may Flag an item below a `block` threshold, with a recorded reason; Apply stays disabled until each block-failing item is decided.
  - UX-126 (R12): per-agent environment grants and partition allow-lists now; Spectio quotas after 0.1.
- **Options:**
  - (a) all recommendations: capabilities (SR-025 a), SR-033 (a), SEC-114 A, per-project catalogue, SEC-111 A, UX-106 A, UX-126 A;
  - (b) as (a), with your own SEC-111 hold time and exclusion cap;
  - (c) as (a), but a five-step role ladder (SR-025 b) and Flag below `block` needs an override permission (UX-106 B).
- **Recommendation:** (a).
- **Assumed:** none.
- **Blocked:** APPLY1 for `project_grants`, CLI `project share`, bioplatform-models Role, checking §5 decisions, checking §7 and §11.3, api §6 agent rules, the MCP tool catalogue, admin §1 Content → Workflows; the Review sticky bar and EnvAccess board (later apply).
- **Answer (Thomas, 2026-10-27, dashboard):** (a), as recommended, for the versions that bring roles and gates. Spec edits in the next apply pass (see the [decision log](../decisions/log.md#2026-10-27-inbox-answers-5-to-37-dashboard), "Applied later"). *Decided.*

### #20 · Admin rights, sign-in administration and new users

- **Covers:** [SR-020](../reviews/R1-consistency.md#sr-020-major-the-system-admin-flag-protected-groups-and-pi-fields-are-missing-from-the-schema), [SR-021](../reviews/R1-consistency.md#sr-021-major-launcher-instances-and-environments-are-two-models-of-the-same-cluster), [SEC-127](../reviews/R5-security.md#sec-127-minor-admins-can-sign-in-as-any-user-without-that-being-recorded-and-sensitive-admin-actions-have-no-step-up), [UX-202](../reviews/R7-ui.md#ux-202-major-administration-settings-sign-in-active-sessions-and-sign-out-have-no-board-and-no-endpoint), [UX-240](../reviews/R7-ui.md#ux-240-minor-creating-a-user-shows-a-plaintext-password-instead-of-offering-a-sign-in-link).
- **Context:**
  - SR-020: `users.is_admin` is the only source of admin rights; the `admin` group is mirrored for depictio; single-user mode sets `is_admin` and creates the protected groups.
  - SR-021: an Environment is the launcher's instance; scoped plugin instances are added by their owner or a group admin.
  - SEC-127: admin-minted sign-in links only in demo mode or when enabled, sessions carry `act=<admin>`; step-up re-authentication (≤ 5 min) for backups, restore, keys and admin tokens; hash-chained audit rows.
  - UX-202: logout endpoint, session list and revoke, "sign out everywhere", sign-in method tests, an AdminSignIn board. Is OIDC in 0.1? (Profile says "phase 2", auth §0 has no phasing.)
  - UX-240: new users get a single-use sign-in link that forces a new password by default, not a plaintext initial password.
- **Options:**
  - (a) all recommendations: SR-020 (a), SR-021 (a), SEC-127 A, UX-202 (a) with OIDC in 0.1, UX-240 (a);
  - (b) as (a), but OIDC moves to phase 2 with a phase column in auth §0 (UX-202 b), matching SR-007's cut in #16;
  - (c) as (a), but keep admin sign-in links unrestricted and only record `act=<admin>` (SEC-127 B).
- **Recommendation:** (b). R7 recommended (a), but SR-007's recommended cut in #16 puts OIDC in the alpha; (b) keeps the two answers consistent. Pick (a) if you put OIDC in 0.1 in #16.
- **Assumed:** none.
- **Blocked:** APPLY1 for the users/groups schema, environments and plugin-instance API, auth §0/§2, admin §3.4 audit log, the logout and session endpoints (api §5, admin §5); the AdminSignIn, Profile and SettingsUsers boards.
- **Answer (Thomas, 2026-10-27, dashboard):** (b), as recommended: OIDC in a later phase, with a phase column in auth §0. Spec edits in the next apply pass (see the [decision log](../decisions/log.md#2026-10-27-inbox-answers-5-to-37-dashboard), "Applied later"). *Decided.*

### #21 · How Spectio trusts depictio identities

- **Covers:** [SEC-120](../reviews/R5-security.md#sec-120-major-depictio-jwt-trust-accepts-tokens-spectio-cannot-audience-check-or-revoke-and-maps-depictio-admin-to-spectio-admin), [DL-102](../reviews/R8-depictio.md#dl-102-major-trusting-depictio-jwts-no-iss-aud-or-email-claims-revocation-lives-only-in-depictios-database-and-there-is-no-browser-hand-over), [DEP-T-015](../reviews/R8b-depictio-tooling.md#dep-t-015-major-how-spectio-gets-depictios-jwt-public-key-on-kubernetes-is-undefined), [SEC-113](../reviews/R5-security.md#sec-113-major-identities-are-linked-by-email-across-idps-and-group-sync-is-not-namespaced-or-kept-away-from-protected-groups).
- **Context:**
  - SEC-120, DL-102, DEP-T-015: accept depictio tokens only at an exchange endpoint, verified online through `GET /auth/me` (cache ≤ 60 s, field whitelist), never with the public key alone and never by mounting depictio's keys volume on Kubernetes; do not mirror depictio's `is_admin` unless `depictio.trust_admin=true`. Before SSO, "one login for both" then exists only in the CLI (`--with-depictio`).
  - SEC-113: link identities only by (provider, subject); email linking only for `trusted_email` providers (depictio never); synced groups namespaced per provider; `admin` and `users` never synced. This changes the depictio "same email, one login" parity.
- **Options:**
  - (a) introspection-only trust, no admin mirroring by default, SEC-113 A; asking depictio for `aud`, JWKS and token exchange is decided in #27;
  - (b) keep public-key verification with a revocation check, and design a browser hand-over (DL-102 b);
  - (c) keep email linking for depictio co-hosting but namespace groups (SEC-113 B), the rest as (a).
- **Recommendation:** (a).
- **Assumed:** none.
- **Blocked:** APPLY1 for auth §1/§2 (depictio trust, linking, group sync), api §13.1/§13.2, auth §6 test row, cli §2 `--with-depictio`, architecture §7.5 Helm co-hosting (phase 2); spike depictio-introspection.
- **Answer (Thomas, 2026-10-27, dashboard):** (a), as recommended. Spec edits in the next apply pass (see the [decision log](../decisions/log.md#2026-10-27-inbox-answers-5-to-37-dashboard), "Applied later"). *Decided.*

### #22 · depictio hand-off: credentials and storage

- **Covers:** [FC-003](../reviews/R2-open-validations.md#fc-003-major-depictio-cli-ingest-user-needs-depictios-instance-provisioning-key-not-a-short-lived-credential), [DL-101](../reviews/R8-depictio.md#dl-101-blocker-runner-side-depictio-cli-ingest-needs-two-instance-wide-secrets-that-131-forbids-on-runners) (blocker), [DEP-T-014](../reviews/R8b-depictio-tooling.md#dep-t-014-major-sharing-depictios-seaweedfs-needs-per-bucket-identities-that-depictios-compose-does-not-configure), [DL-105](../reviews/R8-depictio.md#dl-105-major-run_tag-spectio-run-id-cannot-be-set-and-attach-run-does-not-give-one-complete-run-per-spectio-run), [DL-115](../reviews/R8-depictio.md#dl-115-minor-same-seaweedfs-image-and-version-ties-spectios-storage-patches-to-depictios-bump-cadence), [DEP-T-017](../reviews/R8b-depictio-tooling.md#dep-t-017-major-depictio-is-not-pinned-anywhere-in-spectios-toolchain-or-ci).
- **Context:** runner-side `depictio-cli ingest` needs depictio's instance provisioning key and its S3 write secret, which api §13.1 forbids on runners. The hand-off is post-0.1.
  - FC-003 and DL-101: the server holds the provisioning key and passes only a per-user token (`DEPICTIO_CLI_TOKEN`), never `--user` or `--provisioning-key`; the S3 route follows spike depictio-handoff, an ingest relay next to depictio as fallback. DL-101 replaces FC-003's proposal and drops to major.
  - DEP-T-014 (assumed): Spectio's own bucket `spectio` with a bucket-scoped identity **[to be validated: weed mini identities]**, otherwise its own SeaweedFS; never depictio's root keys.
  - DL-105, DL-115, DEP-T-017 (assumed): one depictio project per Spectio run for QC dashboards; Spectio keeps its own SeaweedFS pin with depictio's as the floor (amends the 2026-10-25 log); `DEPICTIO_VERSION` pinned in `dev/versions.env`.
- **Options:**
  - (a) DL-101 (a) replacing FC-003, severity major, the depictio request handled in #27;
  - (b) an ingest relay host next to depictio from the start (DL-101 b);
  - (c) wait for depictio to accept ingestion without client S3 credentials (DL-101 c).
- **Recommendation:** (a).
- **Assumed:** DEP-T-014 (a) without the request to depictio, DL-105 (a), DL-115 (a), DEP-T-017 (a).
- **Blocked:** APPLY1 for api §13.3 step 1 and cli §2 hand-off text, the scope of spike depictio-handoff. Not 0.1.
- **Answer (Thomas, 2026-10-27, dashboard):** (a), as recommended. Spec edits in the next apply pass (see the [decision log](../decisions/log.md#2026-10-27-inbox-answers-5-to-37-dashboard), "Applied later"). *Decided.*

### #23 · Co-hosting with depictio and browser hardening

- **Covers:** [SEC-109](../reviews/R5-security.md#sec-109-major-co-hosting-on-one-origin-merges-depictios-and-spectios-trust-the-reports-separate-origin-is-undefined), [DL-103](../reviews/R8-depictio.md#dl-103-major-a-depictio-dashboard-can-be-embedded-only-from-the-same-origin-a-filter-message-protocol-already-exists-in-another-shape), [SEC-126](../reviews/R5-security.md#sec-126-minor-browser-hardening-defaults-are-not-written-down).
- **Context:** path co-hosting on one domain merges the two trust domains. SEC-109 proposes separate hosts (`spectio.<site>`, `depictio.<site>`) with IdP SSO, a mandatory user-content origin for reports, no shared Redis without per-app ACL users, and explicit trusted proxies. DL-103 (assumed): a depictio dashboard can only be framed from the same origin, so the gate-time Dashboard tab exists only when co-hosted on depictio's origin and is a deep link otherwise. SEC-126 (assumed): CSP baseline, Trusted Types, sanitised Markdown, no analytics on admin and gate pages; `__Host-` cookies wait for this answer.
- **Options:**
  - (a) separate hosts by default (SEC-109 A);
  - (b) path co-hosting kept, documented as one trust domain, CSP and Trusted Types required in both apps;
  - (c) (a) by default, (b) as a documented opt-in.
- **Recommendation:** (c). It affects the depictio team (shared cookie, SSO, shared Redis).
- **Assumed:** DL-103 (a) and SEC-126 A proceed; the co-hosting default is not assumed.
- **Blocked:** APPLY1 for api §13.4, architecture §8 Redis sharing, the report sandbox origin, the SEC-126 `__Host-` cookie, DEP-T-013; the RunOutputs sandbox rules (UX-115).
- **Answer (Thomas, 2026-10-27, dashboard):** (c), as recommended: separate hosts by default, path co-hosting as a documented opt-in. Spec edits in the next apply pass (see the [decision log](../decisions/log.md#2026-10-27-inbox-answers-5-to-37-dashboard), "Applied later"). *Decided.*

### #24 · Backup and restore under live runs

- **Covers:** [SR-030](../reviews/R1-consistency.md#sr-030-major-a-restore-rewinds-the-database-under-runs-still-executing-token-handling-is-contradictory), [SEC-119](../reviews/R5-security.md#sec-119-major-backups-put-signing-and-secret-store-keys-in-an-archive-whose-encryption-is-optional-and-restore-accepts-uploaded-archives), [CH-021](../reviews/R4-constraints.md#ch-021-major-restore-failure-modes-while-runs-and-engines-are-still-live), [CH-022](../reviews/R4-constraints.md#ch-022-major-logical-json-lines-backups-do-not-scale-need-one-snapshot-and-have-no-rpo-or-rto), [SR-050](../reviews/R1-consistency.md#sr-050-minor-the-backup-and-restore-contract-differs-between-the-cli-and-admin-specs).
- **Context:**
  - SR-030: keep `tokens`, `sessions` and `runners` on restore and revoke orphans; runs launched after the backup are adopted as "orphaned after restore" (or cancelled by default?).
  - SEC-119: keys and sealed secrets always encrypted to an off-instance age recipient; remote backups without a recipient refused; signed manifests; foreign archives need explicit key trust; fresh re-auth for download and restore. This reverses the 2026-10-25 "optional encryption" decision.
  - CH-021, CH-022, SR-050 (assumed): restore into a new database then switch atomically, 503 on ingest during restore, runner inventory after; native backups by default (JSON Lines for migration and export only, departs from the 2026-10-25 decision); Ed25519 manifest signature, no partial restore by table.
- **Options:**
  - (a) SR-030 (a) and SEC-119 A;
  - (b) SR-030 (b) (cancel unknown runs by default) and SEC-119 A;
  - (c) SR-030 (a) and SEC-119 B (encryption optional for local destinations).
- **Recommendation:** (a).
- **Assumed:** CH-021 A, CH-022 A, SR-050 (a) proceed.
- **Blocked:** APPLY1 for the admin §4.3 restore wizard and encryption rules, cli §2 backup example, ingest 409 behaviour.
- **Answer (Thomas, 2026-10-27, dashboard):** (a), as recommended. Spec edits in the next apply pass (see the [decision log](../decisions/log.md#2026-10-27-inbox-answers-5-to-37-dashboard), "Applied later"). *Decided.*

### #25 · Trust boundaries: plugins, outbound calls, event bridges, runner policy, restricted data

- **Covers:** [SEC-124](../reviews/R5-security.md#sec-124-major-plugins-run-in-process-with-full-trust-plugins-never-touch-the-database-is-a-convention-not-a-boundary), [SEC-118](../reviews/R5-security.md#sec-118-major-outbound-http-from-webhooks-plugins-wes-and-imports-has-no-ssrf-policy), [SEC-116](../reviews/R5-security.md#sec-116-major-event-bridges-hand-authentication-to-broker-acls-share-one-principal-across-all-devices-and-send-every-project-to-one-topic), [SEC-115](../reviews/R5-security.md#sec-115-major-a-server-compromise-is-code-execution-on-every-runners-unix-account-runners-hold-no-local-policy), [SEC-105](../reviews/R5-security.md#sec-105-major-runner-file-access-is-not-confined-event-paths-globs-and-symlinks-can-make-the-runner-read-any-file-of-its-unix-user), [SEC-110](../reviews/R5-security.md#sec-110-major-ro-crate-project-and-workflow-imports-are-unvalidated-paths-for-code-paths-and-forged-history), [UX-117](../reviews/R12-ui-scenarios.md#ux-117-major-listing-files-through-the-runner) (R12), [UX-123](../reviews/R12-ui-scenarios.md#ux-123-minor-overlays-versions-and-the-catalogue) (R12), [UX-129](../reviews/R12-ui-scenarios.md#ux-129-major-gates-on-clinical-data) (R12).
- **Context:** security posture defaults, one per finding.
  - SEC-124: installed server plugins are as trusted as admins (reword architecture §10 risk 2, which contradicts the 2026-10-25 "no DB session so tenancy stays enforced"); refuse `SPECTIO_EXTRA_PLUGINS` in production unless allowed; pin distribution, version and wheel hash.
  - SEC-118: one egress policy for server-side HTTP; loopback, link-local, RFC 1918 and ULA denied unless allow-listed (LabID pre-filled at install).
  - SEC-116: event bridges signals-only inbound by default, per-device credentials, ±5 min replay window, outbound opt-in per project, per-project Kafka topics.
  - SEC-115: runners enforce a local `runner.toml` (sources, roots, `script:` bindings off by default, resource caps, TLS pinning).
  - UX-123 (R12): scope of a Git credential and whether the server or a runner clones, sent to the security review (SEC-103).
  - UX-129 (R12): a "restricted data" project policy (pseudonyms only, downloads off, per-view audit, agents off).
  - SEC-105, SEC-110, UX-117 (assumed): runner reads confined to per-run roots; imports treated as untrusted; `list_dir` confined to storage roots.
- **Options:**
  - (a) all recommendations: SEC-124 A, SEC-118 A with a pre-filled allow-list, SEC-116 A, SEC-115 A, UX-123 A, UX-129 A;
  - (b) as (a), but private ranges allowed by default on `local` and `single` instances (SEC-118 B);
  - (c) as (a), but `runner.toml` optional and everything allowed when absent (SEC-115 B).
- **Recommendation:** (a).
- **Assumed:** SEC-105 A, SEC-110 A, UX-117 A proceed.
- **Blocked:** APPLY1 for architecture §3, §3.4 (`ctx.http`), §7.6 and §10, admin §2.3, schedulers §6 and jobcomp/kafka handling, checking §7 `script:` binding, the webhook and WES facade specs; the Workflow boards and ReviewTrio (later apply).
- **Answer (Thomas, 2026-10-27, dashboard):** (a), as recommended. Spec edits in the next apply pass (see the [decision log](../decisions/log.md#2026-10-27-inbox-answers-5-to-37-dashboard), "Applied later"). *Decided.*

### #26 · Licences, repository governance and CI costs

- **Covers:** [FC-028](../reviews/R2-open-validations.md#fc-028-minor-megatest-outputs-come-from-full-size-public-data-not-from-nf-coretest-datasets) and [FC-037](../reviews/R2-open-validations.md#fc-037-minor-table-corrections-with-no-finding-of-their-own-batch) item 6, [CH-034](../reviews/R4-constraints.md#ch-034-minor-licences-of-server-dependencies-scheduler-integrations-and-copied-code-are-not-tracked), [DEP-T-002](../reviews/R8b-depictio-tooling.md#dep-t-002-blocker-release-please-with-github_token-cannot-trigger-release-builds-or-run-checks-on-its-own-pr), [DEP-T-008](../reviews/R8b-depictio-tooling.md#dep-t-008-major-never-auto-merged-paths-are-a-convention-not-an-enforced-rule), [DEP-T-018](../reviews/R8b-depictio-tooling.md#dep-t-018-major-no-python-or-osarchitecture-matrix-for-the-base-install-and-the-runner), [DEP-T-029](../reviews/R8b-depictio-tooling.md#dep-t-029-minor-metrics-is-a-line-not-a-contract), [DEP-T-001](../reviews/R8b-depictio-tooling.md#dep-t-001-blocker-path-filtered-workflows-used-as-required-checks-block-every-pr-they-skip), [DEP-T-005](../reviews/R8b-depictio-tooling.md#dep-t-005-major-supply-chain-evidence-sbom-provenance-signatures-scanning-is-deferred-to-phase-3), [UX-219](../reviews/R7-ui.md#ux-219-major-custom-switches-checkboxes-tabs-radios-and-sliders-cannot-be-reached-by-keyboard).
- **Context:**
  - FC-028 / FC-037: megatest outputs come from full-size public data (SRA under s3://ngi-igenomes, AWS iGenomes), not from nf-core/test-datasets (MIT); IDR idr0033, idr0062, idr0066 and idr0076 are CC BY 4.0, idr0001, idr0054 and idr0073 still to be validated.
  - CH-034: licence allow-list scan, `THIRD_PARTY_NOTICES` in wheel and image, psycopg (LGPL) as an optional extra or asyncpg, never bundle Redis 8, never link pyslurm (GPL), record depictio's licence for copied code.
  - DEP-T-002: release PRs never auto-merged (Thomas merges, publishing is irreversible) or 0.x auto-merge once `AUTOMERGE_MAIN=true`? The GitHub App token part is assumed; release-please stays off until the App exists (#8).
  - DEP-T-008: `.github/CODEOWNERS` with required code-owner review on `main` and `autopilot/integration` for `.github/**`, `.claude/**`, `pipeline.yaml`, auth and secrets code. Whether a bot approval counts when the same identity opens the PR is **[to be validated]**.
  - DEP-T-018: macOS-arm64 in CI costs 10× minutes on a private repository **[to be validated]**; Linux grid assumed.
  - DEP-T-029: who may scrape `/metrics` (scrape token by default, separate unauthenticated port opt-in)?
  - DEP-T-001, DEP-T-005, UX-219 (assumed): one `ci-ok` required check; SBOM, provenance and signing from the first image; keyboard rules added to the board conventions in CLAUDE.md.
- **Options:**
  - (a) all recommendations: licence statements as corrected with per-source terms **[to be validated]**; CH-034 A; release PRs never auto-merged; CODEOWNERS on both branches; macOS later; scrape token;
  - (b) as (a), plus no megatest-derived media until each source's terms are checked (FC-028 B), and asyncpg instead of psycopg (CH-034 B);
  - (c) as (a), but 0.x release PRs auto-merge (DEP-T-002 b) and CODEOWNERS on `main` only (DEP-T-008 b).
- **Recommendation:** (a).
- **Assumed:** DEP-T-001 (a), DEP-T-002 docs part, DEP-T-005 (a), DEP-T-018 Linux part, DEP-T-029 docs part, UX-219 (a). The CLAUDE.md edit for UX-219 is only made once you confirm.
- **Blocked:** APPLY1 for dev-env §10.3/§10.4, architecture §7.4, schedulers §5, depictio-ecosystem-reuse §1, the release-PR rule in autopilot.md §8 and documentation-system §8, the branch-protection payload (#8), admin §3.5 metrics access; RELEASE_PLEASE_ENABLED and 0.1.0; spike 8 licence scan.
- **Answer (Thomas, 2026-10-27, dashboard):** (a), as recommended. The UX-219 keyboard rule is added to the board conventions in `CLAUDE.md`; the other spec edits in the next apply pass (see the [decision log](../decisions/log.md#2026-10-27-inbox-answers-5-to-37-dashboard), "Applied later"). *Decided.*

### #27 · Messages to other teams (nothing is sent without you)

- **Covers:** [DL-113](../reviews/R8-depictio.md#dl-113-minor-get-authme-returns-the-full-user-model-password-hash-included-inference-not-executed), [FC-042](../reviews/R9-landscape.md#fc-042-major-the-snakemake-monitoring-landscape-has-moved-logger-plugins-an-active-panoptes-and-flowo), [SR-036](../reviews/R1-consistency.md#sr-036-major-the-checks_as-preset-shape-requested-from-depictio-does-not-match-spectios-check-syntax), [SEC-107](../reviews/R5-security.md#sec-107-major-secrets-can-reach-parameters-logs-the-task-ledger-audit-diffs-and-ro-crate-exports).
- **Context:** the doc changes are assumed; only the outreach waits.
  - To depictio, privately: `GET /auth/me` probably returns the password hash (DL-113, an inference not yet executed). Then the request list (18 items), as one tracking issue or one per request; it includes the `checks_as` shape (SR-036), run-scoped short-lived tokens (FC-003), an identities file for SeaweedFS (DEP-T-014), `aud` / JWKS / token exchange (SEC-120, DL-102, DEP-T-015) and framing headers (DL-103).
  - To the FlowO maintainers (logger-event conventions) and an upstream Snakemake docs PR for the stale `--wms-monitor` page (FC-042).
  - Registering the `spk_` prefix with GitHub secret scanning (SEC-107 B) **[partner programme terms to be validated]**.
- **Options:**
  - (a) confirm DL-113 in spike depictio-introspection first, then report privately and file one tracking issue; FlowO, Snakemake and GitHub outreach at the public beta;
  - (b) report DL-113 now, and file one issue per request;
  - (c) no outreach before the public beta.
- **Recommendation:** (a).
- **Assumed:** the doc parts of DL-113 (api §13.1 whitelist), FC-042 (synthesis §2 and the comparison page), SR-036 (keys in checking §4/§7) and SEC-107 (one redaction function in admin §3.4).
- **Blocked:** only the messages themselves; no spec section waits.
- **Answer (Thomas, 2026-10-27, dashboard):** (a), as recommended: confirm DL-113 in spike depictio-introspection first, then report privately; other outreach at the public beta. Nothing is sent without Thomas. *Decided.*

### #28 · Assumed: engine bridges, runner and scheduler

- **Covers:** [SR-003](../reviews/R1-consistency.md#sr-003-blocker-check-providers-run-on-the-server-in-three-specs-on-the-runner-in-three-others), [SR-006](../reviews/R1-consistency.md#sr-006-major-the-cli-command-tree-lacks-commands-that-other-specs-cite), [SR-008](../reviews/R1-consistency.md#sr-008-major-how-spectio-drives-snakemake-python-api-worker-or-command-line-head-job), [SR-017](../reviews/R1-consistency.md#sr-017-major-engine-bridge-behaviour-when-the-server-is-unreachable-tower-era-text-and-no-testable-bound), [SR-022](../reviews/R1-consistency.md#sr-022-major-no-compatibility-window-between-cli-runners-engine-bridges-plugins-and-server), [SR-035](../reviews/R1-consistency.md#sr-035-major-push-transport-needs-an-inbound-kafka-consumer-the-architecture-does-not-have), [SR-047](../reviews/R1-consistency.md#sr-047-minor-fixture-workflows-and-step-numbers-in-dev-env-disagree-with-the-playbook-and-with-101), [SR-048](../reviews/R1-consistency.md#sr-048-minor-untestable-thresholds-head-silent-and-the-10000-file-watch-limit), [FC-001](../reviews/R2-open-validations.md#fc-001-major-snakemake-drains-on-sigterm-sigint-and-a-plain-scancel-lose-running-work), [FC-038](../reviews/R9-landscape.md#fc-038-major-a-snakemake-ro-crate-exporter-exists-the-synthesis-says-none-was-found), [FC-040](../reviews/R9-landscape.md#fc-040-major-spectio-cannot-pin-snakemake-a-supported-version-range-and-a-contract-test-are-needed), [FC-052](../reviews/R9-landscape.md#fc-052-minor-prefect-makes-the-same-choice-hides-that-prefect-keeps-one-migration-tree-per-dialect), [CH-001](../reviews/R4-constraints.md#ch-001-blocker-the-recommended-head-job-puts-the-engine-and-its-event-bridge-on-a-compute-node-where-outbound-network-is-often-blocked), [CH-002](../reviews/R4-constraints.md#ch-002-major-no-compatibility-window-for-the-ingest-and-runner-protocols-across-bridge-runner-and-server-versions), [CH-003](../reviews/R4-constraints.md#ch-003-major-continue-or-relaunch-can-start-while-the-previous-head-is-still-finishing), [CH-005](../reviews/R4-constraints.md#ch-005-major-no-traffic-budget-for-the-engine-bridges-batching-back-pressure-and-spool-limits), [CH-006](../reviews/R4-constraints.md#ch-006-major-nf-spectio-failure-semantics-are-unspecified-and-a-break-in-the-beta-interface-would-be-silent), [CH-008](../reviews/R4-constraints.md#ch-008-major-sse-fan-out-no-coalescing-a-6-connection-limit-per-browser-the-full-task-stream-to-every-tab), [CH-009](../reviews/R4-constraints.md#ch-009-major-snakemake-the-logger-interface-keeps-moving-only-snakemake-9-works-and-snakemakeapi-cannot-run-from-the-runners-environment), [CH-011](../reviews/R4-constraints.md#ch-011-major-the-event-log-grows-without-bound-and-raw-nextflow-trace-records-carry-script-and-env), [CH-012](../reviews/R4-constraints.md#ch-012-major-projection-in-the-ingest-transaction-in-one-process-and-one-event-loop-stalls-the-ui-and-sse-during-bursts), [CH-016](../reviews/R4-constraints.md#ch-016-major-stopping-at-a-gate-through-extwhen-is-proven-only-on-synthetic-pipelines), [CH-025](../reviews/R4-constraints.md#ch-025-major-apptainer-the-usual-hpc-container-runtime-is-untested-the-whole-matrix-uses-docker), [CH-027](../reviews/R4-constraints.md#ch-027-major-squeue-and-sacct-json-are-heavy-and-their-schema-changes-with-each-slurm-version-on-the-cli-path-too).
- **Context:** all reversible and docs-only, so they proceed. The ones that revise a logged decision are marked †.
  - Process model: check binding on the runner, verdict on the server (SR-003); Snakemake as a CLI head job in a per-workflow environment, Snakemake ≥ 9.0, logger interface 1.x and 2.x (SR-008, CH-009, FC-040) †"no Python subprocess"; SIGTERM drain and `scancel --signal=TERM --full` (FC-001); setup by `spectio login`, no wrapper (SR-006).
  - Bridges: spool in the launch directory forwarded by the runner, prep on the login node, `NXF_OFFLINE=true` (CH-001); hooks ≤ 50 ms, buffer ≥ 24 h / 200 MB, never fail a run (SR-017), with CH-005's batching aligned to that cap; Nextflow ≥ 25.04 floor and enqueue-only hooks (CH-006); separate ingest version (CH-002); 60 s heartbeat, head silent after 5 min (SR-048).
  - Server: append-and-ack ingest with one projector (CH-012) †synthesis §4; raw payloads archived after terminal (CH-011) †synthesis §2ter; coalesced SSE deltas (CH-008); launches table and runner mutex for Continue (CH-003).
  - Scheduler and tests: text-format `squeue` poll, pinned JSON parser for details (CH-027) †2026-10-25 log; Kafka as a runner observer transport (SR-035); Apptainer in the nightly matrix (CH-025); gate stop on nf-core in T1/T2 (CH-016); synthetic pipelines as fixtures (SR-047); CLI and runners match the server minor before 1.0 (SR-022); RO-Crate plugin as optional input (FC-038); one Alembic tree (FC-052).
- **Options:**
  - (a) confirm all;
  - (b) confirm all except the IDs you name;
  - (c) revisit the bridge numbers after T2 measurements (SR-017 b, CH-005 C).
- **Recommendation:** (a). The EMBL egress probe (CH-001 round question 4) needs EMBL IT and is not assumed.
- **Assumed:** each finding's recommended option, as listed.
- **Blocked:** nothing; a different answer reverts the assumed spec text.
- **Note (2026-10-28, Thomas):** in 0.0.1 the engine head runs in tmux on the login node, not as a head job ([log](../decisions/log.md#2026-10-28-001-head-in-tmux-on-the-login-node-ssh-config-and-spectio-open)). The head-job assumptions above (Snakemake as a CLI head job, prep on the login node, `NXF_OFFLINE=true`, `scancel --signal=TERM --full`) now concern only the later SLURM head launcher ([schedulers §3.1](../specs/schedulers-and-monitoring.md)).

### #29 · Assumed: data model, API vocabulary and spec owners

- **Covers:** [SR-004](../reviews/R1-consistency.md#sr-004-blocker-spectioyml-has-four-shapes-and-no-owner-of-its-schema), [SR-005](../reviews/R1-consistency.md#sr-005-blocker-tasks-names-two-different-tables-id-spaces-and-endpoint-families), [SR-012](../reviews/R1-consistency.md#sr-012-major-gate-decisions-five-verb-sets-two-resource-names-stale-mcp-tools-and-scopes), [SR-013](../reviews/R1-consistency.md#sr-013-major-endpoint-catalogues-duplicated-between-api-5-and-admin-5-three-public-config-endpoints), [SR-015](../reviews/R1-consistency.md#sr-015-major-background-task-ledger-and-schedules-two-schemas-two-locking-designs-no-jobs-object), [SR-016](../reviews/R1-consistency.md#sr-016-major-run-and-gate-states-five-vocabularies-no-enum-a-2-of-11-wes-mapping), [SR-026](../reviews/R1-consistency.md#sr-026-major-webhooks-are-both-a-project-table-and-a-notifier-plugin-instance), [SR-032](../reviews/R1-consistency.md#sr-032-major-built-in-plugins-are-separate-distributions-yet-one-uv-tool-install-spectio-is-said-to-be-enough), [SR-034](../reviews/R1-consistency.md#sr-034-major-schedulers-8-defines-tables-events-and-endpoints-the-api-spec-does-not-have), [SR-041](../reviews/R1-consistency.md#sr-041-minor-run-and-review-screens-are-specified-outside-ui-spec-two-cross-references-are-broken), [SR-042](../reviews/R1-consistency.md#sr-042-minor-the-built-in-ai-assistant-has-ui-and-a-runner-command-but-no-api-data-model-or-cli-entry), [SR-046](../reviews/R1-consistency.md#sr-046-minor-pipeline-identifier-and-workflow-version-key-vs-no-column), [SR-052](../reviews/R1-consistency.md#sr-052-minor-check-result-vocabulary-state-vs-verdict-and-how-severity-maps-to-them), [SR-053](../reviews/R1-consistency.md#sr-053-minor-ui-spec-contradicts-the-logged-shell-and-list-decisions-without-a-new-log-entry), [FC-025](../reviews/R2-open-validations.md#fc-025-minor-mantine-7-is-two-majors-behind-and-the-import-map-makes-the-major-part-of-the-plugin-contract).
- **Context:** all reversible and docs-only.
  - Schema: checking §12 owns `spectio.yml`, `stages[].gate` (SR-004); engine tasks keep `tasks`, the ledger becomes `background_tasks` (SR-005); admin §3.1 owns ledger columns, schedule locking by unique insert (SR-015); webhooks as a project table (SR-026); scheduler contracts move to api (SR-034); `<org>/<name>/<version>` identifiers (SR-046); check outcome and severity stored apart, event `spectio.check.evaluated` (SR-052).
  - Vocabulary: `approve | apply | go_back | stop`, `gates:decide` (SR-012); run and gate enums of api §7.1 (SR-016); `/api/v1/admin/*` for system admins only (SR-013).
  - Packaging and UI: built-ins as modules of one wheel, `spectio[server]` (SR-032); Mantine 7 aligned with depictio (FC-025); assistant endpoints specified, stage per #16 (SR-042); run and review tabs in ui-spec (SR-041); a log entry ratifying the full-width top bar (SR-053) †revises the logged shell.
- **Options:**
  - (a) confirm all;
  - (b) confirm all except the IDs you name.
- **Recommendation:** (a).
- **Assumed:** each finding's recommended option, as listed.
- **Blocked:** nothing; a different answer reverts the assumed spec text.
- **Note, 2026-10-29:** Mantine 7 stays, for depictio's Paper look, rewritten in Spectio rather than shared for now ([log](../decisions/log.md#2026-10-29-go-for-the-whole-p1-plan-with-five-changes), ui-spec §7).

### #30 · Assumed: UI boards, review screens and the documentation system

- **Covers:** [UX-207](../reviews/R7-ui.md#ux-207-major-headline-counts-breakdowns-and-the-activity-feed-cannot-be-served-by-the-list-api), [UX-209](../reviews/R7-ui.md#ux-209-major-envstorage-cannot-be-fed-no-api-or-table-for-locations-lifecycle-rules-or-work-directory-actions), [UX-216](../reviews/R7-ui.md#ux-216-major-the-launch-flow-is-drawn-two-ways-launch-has-no-project-picker-and-boards-disagree-on-gates), [UX-226](../reviews/R7-ui.md#ux-226-minor-branding-lets-admins-recolour-status-colours-with-no-rule-linking-them-to-run-states), [UX-234](../reviews/R7-ui.md#ux-234-minor-phone-pinned-bars-content-shows-through-chips-are-clipped-next-stays-enabled-with-an-open-issue), [UX-105](../reviews/R12-ui-scenarios.md#ux-105-major-sub-items-and-a-sixth-view-items-sub-regions) (R12), [UX-108](../reviews/R12-ui-scenarios.md#ux-108-major-decisions-that-the-pipeline-cannot-read) (R12), [UX-109](../reviews/R12-ui-scenarios.md#ux-109-major-which-stages-a-parameter-change-reruns-and-at-what-cost) (R12), [UX-110](../reviews/R12-ui-scenarios.md#ux-110-major-gates-that-wait-for-a-signal) (R12), [UX-112](../reviews/R12-ui-scenarios.md#ux-112-minor-adding-a-gate-at-launch) (R12), [UX-113](../reviews/R12-ui-scenarios.md#ux-113-major-relaunch-with-resource-changes-and-a-dry-run-estimate) (R12), [UX-125](../reviews/R12-ui-scenarios.md#ux-125-minor-software-inventory-and-pre-pulled-images) (R12), [UX-128](../reviews/R12-ui-scenarios.md#ux-128-major-thumbnails-crops-and-the-viewer-contract) (R12), [DOC-001](../reviews/R11-docs.md#doc-001-major-two-owners-describe-two-different-public-landing-pages), [DOC-003](../reviews/R11-docs.md#doc-003-major-review-approve-is-self-declared-and-leaves-no-record), [DOC-004](../reviews/R11-docs.md#doc-004-major-w0-progress-pages-cite-commits-outside-the-branch-history), [DOC-005](../reviews/R11-docs.md#doc-005-major-dark-theme-shows-light-only-screens-on-the-landing), [DOC-007](../reviews/R11-docs.md#doc-007-minor-documentation-systemmd-specifies-tools-and-settings-that-do-not-exist).
- **Context:** all reversible and docs-only.
  - R7 boards: summary endpoints and Load more instead of numbered pages (UX-207); EnvStorage endpoints and `workdir_usage` (UX-209); Launch as one page with a progress stepper (UX-216); brand status colours for alerts only (UX-226); Next disabled with its reason on MLaunch (UX-234).
  - R12 review screens: a sixth "matrix" view with `children` (UX-105); filter artifacts targeting a declared parameter (UX-108); "Apply and rerun from stage N" with an estimated cost (UX-109); a signal-gate contract (UX-110); per-run gates when the overlay allows (UX-112); relaunch overrides and `dry_run` (UX-113); a read-only software inventory (UX-125); an OME-Zarr viewer contract (UX-128).
  - Docs: documentation-system §2 owns the landing, Landing.dc.html kept as a post-0.1 draft (DOC-001; its WES item follows #17); verdicts recorded as `review_score` with 15 pages grandfathered (DOC-003); W0 pages note the squash into 9185808 without linking the old branch (DOC-004, independent of #5); dark-mode screenshots dimmed by CSS for now (DOC-005); documentation-system §1/§3 aligned to the real tools (DOC-007).
- **Options:**
  - (a) confirm all;
  - (b) confirm all except the IDs you name.
- **Recommendation:** (a).
- **Assumed:** each finding's recommended option, as listed.
- **Blocked:** nothing; a different answer reverts the assumed spec text and boards.

### #31 · Autopilot budget: a fresh reading before APPLY1

- **Context.**
  - The run was started with `/autopilot --until W2 --budget 15%w --now 50`.
  - In this cloud session the status line does not feed `.autopilot/usage.json`, so the governor cannot measure use: it stays on the manual reading (50 %, "manual-stale"), counts 0 points and always answers `go` (journal, tick 1). This settles the [to be validated] item in `autopilot.md` §6: the status line does not run in cloud sessions.
  - W1 and TRIAGE1 used about 8.5 M subagent tokens, which cannot be converted into weekly-window points here.
  - APPLY1 is the heaviest step so far: it edits specs from 163 accepted and 88 assumed findings.
- **Options:**
  - (a) read `/usage` and restart with the new reading: `/autopilot --until W2 --budget 15%w --now <pct>`;
  - (b) give a five-hour budget instead (`--budget 40%5h --now <pct>`), so a limit hit pauses rather than stops;
  - (c) stop the autopilot here and run APPLY1 interactively.
- **Recommendation:** (a), after answering at least #16 (MVP cut), #11 and #12. Those carry blockers that APPLY1 must otherwise leave untouched.
- **Assumed:** none. The autopilot stopped before APPLY1 (journal, tick 2).
- **Blocked:** APPLY1, then R3, R6, TRIAGE2 and APPLY2.
- **Reading (Thomas, 2026-10-27):** 57 %, so 7 of the 15 points are spent; the autopilot continues APPLY1 with an 8-point budget.

## TRIAGE2 (2026-10-27)

**Step page:** [TRIAGE2](../progress/W2/TRIAGE2.md)

- **Triaged:** 61 findings from [R3](R3-journeys.md) (journeys, 27) and [R6](R6-contract.md) (API contract, 34). 21 accepted, 0 rejected, 40 sent here.
- **Assumed:** 33 of the 40 already proceed on the recommended option, marked `assumed — pending Thomas`. The other 7 wait for your answer: SR-054, SR-056, SR-057, SR-058, SR-067 (R3), SR-080 and SR-091 (R6).
- **How to answer:** #32 to #37 hold one question each, in the order of the R3 and R6 "Questions for Thomas" sections. #34, #36 and #37 are reserved (scope, auth, security posture), so nothing is assumed there. #38, #39 and #40 only list assumptions to confirm. One `Answer:` line per entry is enough.

APPLY2 applies the accepted and assumed findings of R3 and R6 and leaves the sections named under **Blocked** untouched until you answer.

### #32 · Relaunch at a failed gate, Resume after a failure, and the 0.0.1 gate verbs

- **Covers:** [SR-062](../reviews/R3-journeys.md#sr-062-blocker-relaunch-with-changed-parameters-from-a-failed-gate-is-two-incompatible-flows-and-neither-is-drawn), [CH-042](../reviews/R3-journeys.md#ch-042-blocker-run-state-machine-failed-is-terminal-yet-resumable-and-launch-outcomes-are-mapped-onto-the-run-state), [SR-063](../reviews/R3-journeys.md#sr-063-major-the-post-runsidrelaunch-contract-is-undefined), [UX-243](../reviews/R3-journeys.md#ux-243-major-relaunch-with-changed-parameters-has-no-parameter-editor-and-no-snakemake-variant), [SR-081](../reviews/R6-contract.md#sr-081-major-run-actions-and-relaunch-source-states-responses-the-dialogs-three-meanings-of-resume-lineage-and-a-fourth-mode-vocabulary), [SR-085](../reviews/R6-contract.md#sr-085-major-the-001-gate-no-run-filter-untyped-check-values-without-thresholds-unclear-if-match-no-response-body-label-only-actor-kinds-verbs-still-split), [UX-280](../reviews/R6-contract.md#ux-280-major-relaunch-overrides-are-parameters-only-the-dialogs-main-example-is-a-process-resource-override-extra-config), [UX-281](../reviews/R6-contract.md#ux-281-major-the-relaunch-preview-reused-to-run-per-stage-estimate-suggested-mode-suggestions-pre-flight-has-no-operation), [UX-282](../reviews/R6-contract.md#ux-282-major-lineage-and-compare-entries-lack-name-from-stage-actor-failure-summary-and-old-new-values), [UX-284](../reviews/R6-contract.md#ux-284-major-reviewreports-action-bar-maps-to-apply-change-set-outside-001-the-001-gate-actions-are-not-drawn)
- **Context:** R3 question 1 and R6 question 4. "Relaunch with changed parameters" from a gate is drawn as two incompatible flows, `failed` is both terminal and "resumable", `:relaunch` has no contract, and ReviewReport's action bar needs change sets that 0.0.1 does not have.
- **Options:**
  - (A) the same run continues: gate `apply` or `go_back` carries a parameter change set, and `failed` → `queued` is allowed, with a lattice per launch;
  - (B) a new child run: at a gate, "Relaunch…" records `stop` (reason `relaunched`) and calls `POST /runs/{id}:relaunch`; after a failure, Resume creates a child run that reuses the parent's launch directory; the parent stays terminal. The 0.0.1 gate verbs are `approve` and `stop`; `apply` and `go_back` return 422 `not-in-this-version`;
  - (C) B for failures, A for gates.
- **Recommendation:** (B). It keeps the run lattice intact, it is what journey 2's "compare the two runs" needs, and it reuses one verb.
- **Assumed:** (B), for all ten findings. The relaunch preview is the `dry_run` of the relaunch body, as already assumed for UX-113 in #30.
- **Blocked:** nothing; a different answer reverts the assumed text in api §5, §7, §7.1, synthesis §5ter and ui-spec §4.4–§4.6.
- **Note (2026-10-27, cut revised):** gates are no longer in 0.0.1 ([log](../decisions/log.md#2026-10-27-001-revised-on-the-cluster-no-gates-a-token-link)), so the 0.0.1 gate verbs (`approve`, `stop`) are moot for 0.0.1; all gate verbs are now "later (open)". The relaunch part still applies to 0.0.1: every relaunch, Resume after a failure included, is a new child run, and the parent stays terminal.
- **Answer (Thomas, 2026-10-27, dashboard):** "B, but to be discussed": Thomas is not sure that Nextflow or Snakemake create a new run when the same one resumes; to be checked. Spike T1 now records what each engine does on `-resume` and on a rerun in the same directory; the B text in the specs stays *assumed* until that check and the discussion. *Open (B leaning, T1 check).*

### #33 · When every check passes, does the gate wait for a person?

- **Replaced (Thomas, 2026-12-22):** (b) for the first gate slice: the run continues by itself and the automatic approval is recorded ([log](../decisions/log.md)).

- **Covers:** [SR-059](../reviews/R3-journeys.md#sr-059-major-when-every-check-passes-does-the-planned-stop-open-a-gate-or-continue-automatically)
- **Context:** R3 question 2. checking §4 and §12.4 do not say whether a planned stop with all checks passing opens a gate.
- **Options:**
  - (a) the gate always waits for a person;
  - (b) Spectio continues by itself;
  - (c) a gate row is always created, and `decide.auto_approve: when_checks_pass` in the manifest turns on automatic approval, recorded as a decision by `service`.
- **Recommendation:** (c), with "wait for a person" as the 0.0.1 default, because journey 1 needs a gate to approve.
- **Assumed:** (c).
- **Blocked:** nothing.
- **Note (2026-10-27, cut revised):** gates and QC checks are no longer in 0.0.1 ([log](../decisions/log.md#2026-10-27-001-revised-on-the-cluster-no-gates-a-token-link)), so the "wait for a person" 0.0.1 default is moot; the question stays open for the version that brings gates.
- **Answer (Thomas, 2026-10-27, dashboard):** (c), as recommended, for the version that brings gates. *Decided.*

### #34 · 0.0.1 scope: how nf-core/rnaseq gets its stages and gate, workflow registration, MultiQC in the install

- **Covers:** [SR-057](../reviews/R3-journeys.md#sr-057-blocker-nf-corernaseq-cannot-be-registered-get-a-stage-and-get-a-gate-in-001-through-any-specified-path), [SR-056](../reviews/R3-journeys.md#sr-056-major-registering-a-workflow-is-outside-the-001-cut-and-its-contract-is-undefined), [SR-058](../reviews/R3-journeys.md#sr-058-blocker-at-gate-time-after-stage-1-multiqc-bindings-find-no-multiqc-data-and-001-installs-no-multiqc)
- **Context:** R3 questions 3 and 4. Reserved: they add or drop 0.0.1 features ([`dev-environment-and-testing.md`](../specs/dev-environment-and-testing.md) §15.1). Today no specified path lets journey 1 register rnaseq, give it a stage and a gate, and evaluate a `multiqc:` binding after stage 1 with the documented `spectio[server]` install.
- **Options:**
  - (a) 0.0.1 ships one built-in rnaseq overlay, and the user may pass a `spectio.yml` at launch (`--gates FILE`, inline in `POST /runs`); YAML only, shown read-only in the UI; the install becomes `spectio[server,checks]`, and a missing value gets verdict `error`;
  - (b) the overlay editor UI and a workflow import form in 0.0.1;
  - (c) gates only from a `spectio.yml` in the workflow repository; MultiQC stays optional and missing values show `n/a`.
- **Recommendation:** (a).
- **Assumed:** none (reserved).
- **Blocked:** checking §12.7 (overlays), api §5 `POST /workflows` and the inline `gates` value of SR-087, architecture §7.3 extras, the install line in `mvp-0.0.1.md`.
- **Note (2026-10-27, cut revised):** gates and QC checks are no longer in 0.0.1 ([log](../decisions/log.md#2026-10-27-001-revised-on-the-cluster-no-gates-a-token-link)), so the overlay, the `--gates FILE` and the MultiQC install questions (SR-057, SR-058) no longer block 0.0.1. How a workflow is registered for launch from the UI (SR-056) still applies to 0.0.1.
- **Answer (Thomas, 2026-10-27, dashboard):** no gating in the MVP or 0.0.1, as in the revised cut. SR-056 (how a workflow is registered for launch from the UI) still applies to 0.0.1 and stays open. *Handled for gates; SR-056 open.*
- **Note, 2026-10-29:** SR-056 is decided for P1: engine buttons pre-selected from the pipeline's files, a path or a Git repository and revision, no catalogue ([log](../decisions/log.md#2026-10-29-go-for-the-whole-p1-plan-with-five-changes), P1 Assumption 2).

### #35 · Engines and the in-process runner on a laptop

- **Covers:** [SR-055](../reviews/R3-journeys.md#sr-055-blocker-no-local-environment-runner-record-or-in-process-runner-interface-in-001), [CH-041](../reviews/R3-journeys.md#ch-041-blocker-in-process-runner-the-engine-heads-fate-on-server-stop-re-adoption-and-exit-code-are-unspecified), [SR-067](../reviews/R3-journeys.md#sr-067-major-engine-prerequisites-on-a-laptop-who-provides-java-and-nextflow-the-snakemake-environment-and-the-bridges)
- **Context:** R3 question 5 and 6 (b). 0.0.1 has no local environment record, no runner interface for the in-process case, and no rule for engine heads when `spectio serve` stops. Who installs Java, Nextflow and Snakemake, and how nf-spectio is delivered, are unstated.
- **Options:**
  - (a) one built-in local environment and runner record is the default `environment_id`; heads keep running detached when the server stops and are re-adopted at the next start; the user installs the engines (`spectio doctor` reports them); nf-spectio ships as a jar in the spectio wheel **[to be validated]**;
  - (b) as (a), but heads are stopped with the server;
  - (c) as (a), but nf-spectio comes from the Nextflow plugin registry.
- **Recommendation:** (a). A restart or upgrade should not fail a multi-hour run, and a pinned plugin works offline.
- **Assumed:** the local environment and runner record (SR-055) and detached heads (CH-041). Not assumed: who installs the engines and how nf-spectio ships (SR-067), because they change the 0.0.1 install and what Spectio publishes.
- **Blocked:** architecture §7.3 "0.0.1 prerequisites" (SR-067).
- **Note (2026-10-27, cut revised):** 0.0.1 heads are SLURM jobs submitted from the login node, adopted after a server restart by the head-job name match ([log](../decisions/log.md#2026-10-27-001-revised-on-the-cluster-no-gates-a-token-link)). The detached local heads of SR-055 and CH-041 now concern only the local executor, kept for tests and development. SR-067 (who installs the engines and how nf-spectio ships) still applies, now on a login node.
- **Answer (Thomas, 2026-10-27, dashboard):** (a), as recommended: the user installs the engines and `spectio doctor` reports them; nf-spectio ships as a jar in the wheel **[to be validated]**. Applied in architecture §7.3. *Decided.*
- **Note (2026-10-28, Thomas):** 0.0.1 heads are no longer SLURM jobs: each runs in its own detached tmux session on the login node, through the detached-head wrapper of this item, and is adopted after a server restart by its tmux session name and the PID check ([log](../decisions/log.md#2026-10-28-001-head-in-tmux-on-the-login-node-ssh-config-and-spectio-open); [schedulers §3.1.1](../specs/schedulers-and-monitoring.md), tmux launcher). This supersedes the 2026-10-27 note above.

### #36 · The ingest contract for 0.0.1 (split inbox #11?)

- **Covers:** [SR-054](../reviews/R3-journeys.md#sr-054-blocker-001-needs-the-ingest-contract-but-the-log-parks-it-as-not-needed-for-001), [SR-080](../reviews/R6-contract.md#sr-080-major-ingest-14-the-wire-items-the-draft-had-to-invent-beyond-sr-054s-subset)
- **Context:** R3 question 6 (a). api §14 is cited but does not exist; the log parks it as "not needed for 0.0.1", yet both bridges must report driven runs to a local server. R6 SR-080 lists the wire items the draft had to invent (batch envelope, acknowledgement, heartbeat, engine event vocabulary). Same root as SR-001 (#11), which holds the ingest credential and is reserved (auth).
- **Options:**
  - (a) split #11: write the driven-run part of api §14 for 0.0.1 (envelope, run ID and launch number variables, ack, version header, no credential on loopback); only the observed-run credential stays deferred;
  - (b) keep #11 whole and write all of §14 once it is answered;
  - (c) no §14 in 0.0.1: the bridges call the public API.
- **Recommendation:** (a).
- **Assumed:** none (auth is reserved).
- **Blocked:** api §14 and the bridge-facing parts of architecture §13.
- **Note (2026-10-27, cut revised):** in 0.0.1 the plugins write only to the spool in the run directory, and the built-in runner reads it; nothing posts over the network ([dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts)). The 0.0.1 part of the contract is therefore the spool's event format and its size caps; the question itself stays open.
- **Answer (Thomas, 2026-10-27, dashboard):** (a), as recommended: #11 is split. api §14 owns the ingest contract; its driven-run part, which for 0.0.1 is the spool event format and its size caps that dev-env §15.3 links to, is written in the next apply pass (see the [decision log](../decisions/log.md#2026-10-27-inbox-answers-5-to-37-dashboard), "Applied later"). *Decided.*

### #37 · Browser protection for the token-less loopback API

- **Covers:** [SR-091](../reviews/R6-contract.md#sr-091-major-token-less-loopback-the-browser-threat-dns-rebinding-csrf-was-parked-with-the-login-node-question-but-it-applies-to-every-001-laptop)
- **Context:** R6 question 1. Reserved (security posture). In 0.0.1 the API trusts loopback with no token, so any web page can reach it through DNS rebinding or CSRF and launch runs. #15 covers shared login nodes only.
- **Options:**
  - (a) a host allow-list, an Origin check on writes and JSON-only writes, now;
  - (b) wait for #15;
  - (c) a local token even in 0.0.1.
- **Recommendation:** (a). It costs little and keeps the "no setup" story.
- **Assumed:** none (reserved).
- **Blocked:** api §6 (single-user mode) and auth-and-roles for 0.0.1.
- **Note (2026-10-27, cut revised):** answered for 0.0.1 by the token link ([dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts)): no request is accepted without the token, the cookie is `SameSite=Strict`, and a `Host` allow-list refuses DNS rebinding. Whether to add an Origin check on writes and JSON-only writes (option a) stays open.
- **Answer (Thomas, 2026-10-27, dashboard):** (a), as recommended: an Origin check and JSON-only bodies on every write, on top of the token link. Applied in dev-env §15.3. *Decided.*

### #38 · Assumed: engine events and the progress denominator

- **Covers:** [SR-084](../reviews/R6-contract.md#sr-084-major-events-and-sse-frames-outside-the-complete-catalogue-no-sequence-for-sse-only-frames-no-data-schemas), [SR-088](../reviews/R6-contract.md#sr-088-major-run-resource-name-tags-task-counts-and-the-tasks-denominator-have-no-fields), [UX-272](../reviews/R6-contract.md#ux-272-major-task-progress-denominators-1248-tasks-68-tasks-task-quarters-have-no-source)
- **Context:** R6 questions 2 and 3; reversible and docs-only.
  - Events: one `events` log; engine-native types under `spectio.engine.*`, internal (never delivered to webhooks), with a `seq`; heartbeats kept out of the log (SR-084).
  - Progress: "% tasks" only when the engine gives a total (expected for Snakemake **[to be validated]**), otherwise "N done · M running" (SR-088, UX-272).
- **Options:**
  - (a) confirm both;
  - (b) a separate ingest log, with only published types in `events`;
  - (c) estimate the task total from the previous run.
- **Recommendation:** (a).
- **Assumed:** (a).
- **Blocked:** nothing.

### #39 · Assumed: the reads that 0.0.1 boards need

- **Covers:** [UX-274](../reviews/R6-contract.md#ux-274-major-runs-list-free-text-tag-date-and-multi-state-filters-totals-previous-and-needs-attention-are-not-in-listruns), [UX-275](../reviews/R6-contract.md#ux-275-major-app-chrome-on-every-001-board-has-no-operation-runner-and-server-status-review-badge-search-bell), [UX-278](../reviews/R6-contract.md#ux-278-major-no-manifest-read-the-gate-list-before-launch-stage-sources-and-names-overlay-versions-and-gate-names-cannot-be-shown), [UX-279](../reviews/R6-contract.md#ux-279-major-copy-to-a-new-launch-cannot-rebuild-a-runcreate-samplesheet-profile-and-gates-are-not-readable-from-a-run), [UX-285](../reviews/R6-contract.md#ux-285-major-gate-check-results-cannot-be-pivoted-into-the-item-table-or-the-per-check-cards-without-reading-every-row), [UX-286](../reviews/R6-contract.md#ux-286-major-tabs-and-row-actions-that-001-boards-show-have-no-draft-operation-outputs-reports-software-environment-evidence-report), [UX-291](../reviews/R6-contract.md#ux-291-minor-runscompare-outcome-and-cpu-hours-rows-need-per-run-check-and-accounting-data-that-001-does-not-have)
- **Context:** R6 question 5; reversible and docs-only. api §5 lists `GET /runs:summary`, `/gates:summary`, `/version`, a manifest read, `/runs/{id}/samplesheets`, `/gates/{id}/items` and artefacts, but the R6 draft cut them, although 0.0.1 boards use them. Nothing here adds a feature to the §15.1 cut: they are reads behind screens that are already in it.
- **Options:**
  - (a) widen the 0.0.1 contract to all of them;
  - (b) keep the reads a 0.0.1 board needs (`runs:summary`, `/version`, `gates:summary`, a read-only manifest, `/runs/{id}/samplesheets`, `/gates/{id}/items`, evidence artefacts), and hide the rest on the boards (search, Software, Environment, Batch, Adopt, RunsCompare Outcome and CPU-hours);
  - (c) keep the draft's cut and hide everything they feed.
- **Recommendation:** (b).
- **Assumed:** (b).
- **Blocked:** nothing.
- **Note (2026-10-27, cut revised):** gates are no longer in 0.0.1 ([log](../decisions/log.md#2026-10-27-001-revised-on-the-cluster-no-gates-a-token-link)), so `gates:summary`, `/gates/{id}/items`, the manifest read and the evidence artefacts are no longer 0.0.1 reads; the run reads (`runs:summary`, `/version`, `/runs/{id}/samplesheets`) still are.

### #40 · Assumed: fixes that are right but not local

- **Covers:** [SR-061](../reviews/R3-journeys.md#sr-061-major-failures-before-the-engine-starts-have-no-state-transition-reason-or-screen), [CH-047](../reviews/R3-journeys.md#ch-047-major-why-did-it-fail-no-run-level-failure-cause-no-pointer-to-the-failing-task-and-no-local-failure-classes), [CH-043](../reviews/R3-journeys.md#ch-043-major-resume-inputs-are-not-stored-launch-directory-engine-session-id-engine-version-snakemake-unlock-and-rerun-flags), [CH-046](../reviews/R3-journeys.md#ch-046-major-a-head-that-ends-with-no-terminal-event-leaves-the-run-and-its-tasks-running-forever-on-the-local-launcher), [CH-048](../reviews/R3-journeys.md#ch-048-major-task-and-run-logs-on-the-local-executor-sources-unspecified-tasks-and-logs-tabs-never-drawn), [CH-050](../reviews/R3-journeys.md#ch-050-major-task-identity-across-launches-of-one-run-cached-tasks-reported-by-nextflow-and-silent-in-snakemake), [SR-065](../reviews/R3-journeys.md#sr-065-major-the-snakemake-launch-form-and-parameter-delivery-are-not-specified-for-001), [UX-250](../reviews/R3-journeys.md#ux-250-major-runscompare-cannot-be-reached-from-a-001-run-screen-and-draws-data-a-local-run-does-not-have), [CH-051](../reviews/R3-journeys.md#ch-051-minor-boot-recovery-has-no-defined-order-and-no-catching-up-signal-in-the-ui), [SR-082](../reviews/R6-contract.md#sr-082-major-stages-have-no-api-contract-no-resource-no-state-enum-no-single-identifier)
- **Context:** the doc review of TRIAGE2 asked how policy condition 3 was checked ("the proposal changes at most two sections of the owning spec, plus links elsewhere"). A re-check found ten first-pass accepts whose proposal also writes content, not only links, into other specs or boards:
  - SR-061, CH-047, CH-046, CH-048 and UX-250 add UI frames or boards, or local failure rules in `schedulers-and-monitoring.md`;
  - CH-043, CH-050, SR-065 and CH-051 change `synthesis.md` §5ter.5 or architecture §7.2 / §13.2 as well as the owner;
  - SR-082 adds the stage resource to api §7 and §5, the glob rules to `checking-scenarios.md` §12.3, and a CLI flag.

  Each proposal is confirmed, reverses no logged decision, and stays inside the 0.0.1 features (monitor, relaunch, parameters, one gate). Only its size takes it out of the accept rule.
- **Options:**
  - (a) apply each proposal as written in APPLY2;
  - (b) apply only the owner's part in APPLY2, and turn the rest (boards, other specs) into follow-up findings for a later round.
- **Recommendation:** (a). The other-spec parts are what makes each fix usable: a failure cause with no screen, or a stage resource with no matcher rule, would leave the gap open.
- **Assumed:** (a).
- **Blocked:** nothing.


## D3 (2026-10-27)

### #41 · Codespaces: install with `dev/bootstrap.sh`

- **Covers:** [dev-env §7.2](../specs/dev-environment-and-testing.md#72-the-full-stack-on-demand-in-github-codespaces-from-d3), [D3](../progress/W3/D3.md)
- **Context:** D5's `.devcontainer/setup.sh` installs uv, Snakemake, Nextflow and Playwright with its own commands (`curl … | sh`, `uv tool install`, `pip install`). It now reads the versions from `dev/versions.env`, but none of its downloads is hash-checked, and its Snakemake has no lock. `dev/bootstrap.sh` does the same installs, checked.
- **Options:**
  - (a) `setup.sh` calls `bash dev/bootstrap.sh` and keeps only the mkdocs install; the dev-container image and its features get pins in `versions.env` at the same time (D5 asked for them; D3 pinned only the tools);
  - (b) keep `setup.sh` as it is.
- **Recommendation:** (a), in a small follow-up step that also opens a codespace to check it. One install path is the §1 rule.
- **Assumed:** none. Nothing changes until you answer.
- **Blocked:** nothing.
- **Answer (Thomas, 2026-10-27 18:23 UTC, dashboard; confirmed in session):** (a), as recommended: `setup.sh` calls `bash dev/bootstrap.sh` and keeps only the mkdocs install, with the dev-container image and features pinned in `versions.env`, in a small follow-up step that opens a codespace to check it. *Decided.*

### #42 · Align the synthetic matrix and the required check names with Nextflow 26.10.4

- **Covers:** [CR-01](code/D3.md#cr-01-minor-the-11-nextflow-version-and-the-required-check-names-disagree-with-the-new-pin)
- **Context:** `dev/versions.env` pins Nextflow 26.10.4, the 26.10 patch release current on 2026-10-27. The `pipelines-synthetic.yml` matrix (dev-env §11) and the required status check names in [`autopilot.md`](../playbooks/autopilot.md) still say 26.10.3. Renaming a required check needs the branch protection updated at the same time, or PRs wait for a check that never reports.
- **Options:**
  - (a) move the matrix to 26.10.4 and rename the required check in the same change;
  - (b) keep 26.10.3 in the matrix until the next minor release.
- **Recommendation:** (a), done by the step that next edits `pipelines-synthetic.yml`, with you updating the branch protection.
- **Assumed:** none.
- **Blocked:** nothing.
- **Answer (Thomas, 2026-10-27 18:23 UTC, dashboard; confirmed in session):** (a), as recommended: the step that next edits `pipelines-synthetic.yml` moves the matrix to 26.10.4 and renames the required check, and Thomas updates the branch protection in the same change. *Decided.*
- **Update (T1, 2026-10-27):** matrix moved to 26.10.4 in `pipelines-synthetic.yml`. No branch-protection change is needed: of the pipeline checks, only the aggregate `ci-ok` is required; the required checks are `ci-ok`, `docs-gate` and `pr-body` ([`autopilot.md` §8](../playbooks/autopilot.md#8-pull-requests-and-auto-merge)).

### #43 · Set up the cloud environment from dev-env §2

- **Covers:** [dev-env §2, cloud environment settings](../specs/dev-environment-and-testing.md#2-where-agents-work)
- **Context:** only you can edit the Claude Code cloud environment. §2 now lists what to enter: the Custom network list (D2's list plus `nodejs.org` and `get.helm.sh`), two environment variables (no secrets) and the setup script `bash dev/bootstrap.sh --ci || true`.
- **Options:**
  - (a) apply §2 as written;
  - (b) apply it without the wildcard hosts (`*.quay.io`, `*.pkg.dev`, `*.prefix.dev`) until the D2 re-probe narrows them (SEC-D3-04);
  - (c) keep the default Trusted network for now. Bootstrap then fails on Node and helm, and the setup script still exits 0.
- **Recommendation:** (b). Bootstrap and the doctor need none of the wildcard hosts; the container pulls that would are not run in cloud sessions yet.
- **Assumed:** none.
- **Blocked:** a cached setup in cloud sessions. Until then each session runs `bash dev/bootstrap.sh --ci` itself (about 25 s cold).
- **Answer (Thomas, 2026-10-27 18:23 UTC, dashboard; confirmed in session):** (b), as recommended: the §2 network list without the wildcard hosts (`*.quay.io`, `*.pkg.dev`, `*.prefix.dev`) until the D2 re-probe narrows them. The environment currently has Full network; switching it to Custom with that list is Thomas's change in the environment settings. *Decided.*
- **Update (2026-10-27, tick 8):** the environment now has Full network, the two variables and the setup script, and they reach the session (`BASH_DEFAULT_TIMEOUT_MS=600000` is set). But the script ran in `/home/user`, the clone's parent, so `[ -f dev/bootstrap.sh ]` was false and bootstrap was skipped; `dev/doctor.sh` failed on Python until `bash dev/bootstrap.sh --ci` was run by hand (19 s, then doctor: all layers passed, 2 skipped). **To do:** replace the setup script with the new one in [dev-env §2](../specs/dev-environment-and-testing.md#2-where-agents-work), which starts with `cd /home/user/spectio`. *Open.*

### #44 · Assumed: Linux x86_64 only, and Node 24 ahead of the system Node

- **Covers:** [dev-env §1](../specs/dev-environment-and-testing.md#1-toolchain-pinned-in-devversionsenv), [D3](../progress/W3/D3.md)
- **Context:**
  - The checksums in `versions.env` are for linux/amd64, so bootstrap refuses any other platform. A laptop on macOS or arm64 would need a second set of checksums.
  - Bootstrap links Node 24.22.1 into `~/.local/bin`, which comes first on `PATH`, so in a cloud session it shadows the image's Node 22. Node 24 entered Maintenance LTS on 2026-10-20 and Node 26 becomes Active LTS on 2026-10-28 ([`schedule.json`](https://github.com/nodejs/Release/blob/main/schedule.json), read 2026-10-27); §1 asks for 24 LTS, which stays supported until 2028-04-30.
- **Options:**
  - (a) keep Linux x86_64 and Node 24 for now; add a platform when someone needs it; move to Node 26 with the first UI build;
  - (b) add macOS arm64 checksums now;
  - (c) move to Node 26 now.
- **Recommendation:** (a).
- **Assumed:** (a).
- **Blocked:** nothing.

## T7 (2026-10-27)

### #45 · Assumed: rna-seq-star-deseq2 and viralrecon stay in the PR tier

- **Covers:** [dev environment §10.2](../specs/dev-environment-and-testing.md#102-real-pipelines-testspipelinesrealcorpusyaml), [T7](../progress/W3/T7.md), [corpus note §2](../research/corpus-ci-2026-10-27.md)
- **Context:**
  - `pipelines-real` gates `ci-ok` again, on PRs that touch the corpus.
  - rna-seq-star-deseq2 is the only Snakemake entry in the PR tier that really runs. It failed 2 of its 4 runs on 2026-10-27, both on external errors: a biomaRt timeout on the Ensembl archive, and a conda-forge 502.
  - viralrecon (about 40 min) sets the PR tier's wall time.
- **Options:**
  - (a) keep both in `pr`. A red job from an entry tagged `network:` that failed on an external error is re-run once before anyone investigates, as §10.2 now says.
  - (b) move rna-seq-star-deseq2 to `nightly`. The PR tier then covers Snakemake only through the ms-proteomics dry run.
  - (c) also move viralrecon to `nightly`, which cuts the PR tier to about 20 min.
- **Recommendation:** (a). The PR tier is the only place where a real Snakemake run gates a merge, and the re-run rule costs one click.
- **Assumed:** (a).
- **Answer (Thomas, 2026-10-27, session):** a light PR tier, beyond (c): only nf-core/demo and the ms-proteomics dry run stay in `pr`; rnaseq, viralrecon, methylseq, molkart and rna-seq-star-deseq2 move to `nightly`. The private runners are small, and a heavy PR tier breaks on them for reasons outside the PR (rnaseq lost a Docker pull to a registry reset in run 40578574693). Applied in T7: `corpus.yaml`, [dev environment §10.2](../specs/dev-environment-and-testing.md#102-real-pipelines-testspipelinesrealcorpusyaml). *Decided.*
- **Blocked:** nothing.

### #46 · Follow-up: pin the corpus by commit and replace the Snakemake composite action

- **Covers:** [corpus note, follow-ups](../research/corpus-ci-2026-10-27.md), `docs/reviews/code/T7.md` (SEC-T7-01, SEC-T7-04)
- **Context:**
  - Every corpus entry except chipseq is cloned by a release tag, and an upstream maintainer can move a tag. Since T7, that code runs inside the required check whenever a PR touches the corpus, on a runner that holds the private repo's read token.
  - `snakemake/snakemake-github-action` is pinned by SHA, but it runs `conda-incubator/setup-miniconda@v3` and Miniforge `latest` unpinned.
  - Both risks predate T7, and both are rated low likelihood.
- **Options:**
  - (a) add a step that does both: a `sha` next to each `tag` or `version`, bumped together by Renovate, and explicit pinned conda setup steps plus `run_corpus.py --engine snakemake` in place of the composite action;
  - (b) pin by commit only;
  - (c) leave it as is.
- **Recommendation:** (a), as a small W3 step after T7.
- **Assumed:** none. Nothing changes until you answer.
- **Blocked:** nothing.
- **Update (TRIAGE3, 2026-10-28):**
  - **Also covers:** [SPK-T4-15](spikes.md#spk-t4-15-sec-t4-05-minor-supply-chain-nf-k8s-by-version-kueue-image-by-tag-full-bootstrap-in-the-job) (SEC-T4-05), code part:
    - the Kueue controller image by digest;
    - `nf-k8s` installed by bootstrap with a sha256;
    - `bootstrap.sh --only` in `pipelines-k8s.yml`.
  - The spec rule (dev-env §1) is accepted in TRIAGE3. The code waits for the same follow-up step as (a) of #46.
- **Answer (Thomas, 2026-10-29T12:50:59.176Z, dashboard):** accept the recommendation. *Open (needs Thomas's confirmation in a session or commit).*

## T1 (2026-10-27)

### #47 · Assumed: the rnaseq and sarek gate stop-and-resume check moves to the nightly corpus

- **Covers:** [dev environment §3](../specs/dev-environment-and-testing.md#3-fixture-workflows-see-101), [CH-016](../reviews/R4-constraints.md#ch-016-major-stopping-at-a-gate-through-extwhen-is-proven-only-on-synthetic-pipelines) ([#28](#28-assumed-engine-bridges-runner-and-scheduler)), [T1 note](../research/spike-t1-fixture-workflows-2026-10-27.md#nf-corernaseq-and-nf-coresarek-not-run)
- **Context:**
  - The T1 prompt asks for the gate stop-and-resume check on the nf-core/rnaseq and nf-core/sarek test profiles. T1 did not run it.
  - Docker works in the session. The blocker is cost: rnaseq used about 23 GB of disk and 18–23 min per full run on CI, against 26 GB free in the session ([corpus note](../research/corpus-ci-2026-10-27.md)).
  - `run_corpus.py` cannot stop at a gate or resume yet.
  - Both pipelines already run nightly in `pipelines-real.yml`.
- **Options:**
  - (a) a per-entry `gate` key in `run_corpus.py`, used by the nightly rnaseq and sarek entries. It writes a generated `ext.when = false` config for the processes after alignment, then runs `-resume` without it, and records the cached-task count and the exit code of each run. The cost is about one full run each, and no new job is needed;
  - (b) run it by hand once, in a session.
- **Recommendation:** (a).
- **Owner:** a follow-up of T7 and T3 (the corpus runner and the nightly tier), not a new pipeline step.
- **Assumed:** (a) *(assumed — pending Thomas)*. Dev environment §3 marks the check as pending.
- **Blocked:** nothing. CH-016 stays open until the first nightly run of (a).

### #48 · Gate targets must include every earlier stage's last targets (`--until` runs only the target's own dependencies)

- **Covers:** [checking-scenarios §12.3](../specs/checking-scenarios.md#123-stage-boundaries), `ui-spec.md:264`, `synthesis.md:29`, [T1 note, finding 1](../research/spike-t1-fixture-workflows-2026-10-27.md#findings-and-fixes)
- **Context:**
  - Snakemake's `--until` "Runs the pipeline until it reaches the specified rules or files. Only runs jobs that are dependencies of the specified rule or files, does not run sibling DAGs" ([`cli.py` L892–L902 at v9.27.1](https://github.com/snakemake/snakemake/blob/v9.27.1/src/snakemake/cli.py#L892-L902)).
  - In T1, the synthetic pipeline stopped with `--until align_done` never ran its qc stage. The rerun then rebuilt 12 `temp()` read files.
  - The harness now stops with `--until qc_report align_done`.
  - §12.3 says "`--until` the last rules of the stage", and `ui-spec.md:264` and `synthesis.md:29` say the same: only the stage that ends at the gate.
- **Options:**
  - (a) change §12.3: a gate after stage N passes `--until` with the last targets of every stage up to N; ui-spec and synthesis link to it;
  - (b) keep the rule and require stages to form one chain, so that each stage depends on the one before it.
- **Recommendation:** (a), applied to §12.3 through `/apply-findings`; ui-spec and synthesis then link to §12.3 instead of restating it.
- **Assumed:** none. §12.3 is unchanged until then.
- **Blocked:** nothing.
- **Answer (Thomas, 2026-10-29T12:53:08.948Z, dashboard):** accept the recommendation. *Open (needs Thomas's confirmation in a session or commit).*

## D6 (2026-10-27)

### #49 · Virgil licence: the excalidraw/virgil font file contradicts its repository's licence (revisits #1)

- **Covers:** [#1](#1-virgil-font-licence-blocks-publishing-the-hand-drawn-figures-font), `tools/diagrams/FONT-LICENSE.md`, [D6 Progress page](../progress/W3/D6.md)
- **Context:**
  - `excalidraw/virgil` `LICENSE.md` declares OFL-1.1: "Copyright (c) 2021 - Present, Ellinor Rapp, with Reserved Font Name Virgil." (read 2026-10-27).
  - The same repository's `Virgil.woff2` (fetched through `cdn.jsdelivr.net/gh/excalidraw/virgil@main`, 2026-10-27) carries other metadata in its name table: "Virgil 3 YOFF", "Copyright (c) 2011 by Your Own Font Foundry. All rights reserved.", "Freeware for personal use! For commercial license please go to https://www.yourownfont.com/ …".
  - The local copy taken from depictio is a third build ("Virgil GS", Jason Smith 2002, "All rights reserved").
  - The repository is public now. No font file is committed; `mkdocs.yml` excludes `fonts/*.ttf` so a local copy never reaches the site. `docs/fonts/OFL.txt` is committed, scoped to the release as `excalidraw/virgil` declares it. PNGs are still rendered locally, so byte-identical PNG rendering in CI stays blocked.
- **Options:**
  - (a) ask Excalidraw (issue on `excalidraw/virgil`) which licence covers `Virgil.woff2`, and commit it only on a clear OFL answer;
  - (b) switch to a font whose file and licence agree (Excalifont, or an OFL handwriting font from Google Fonts) **[to be validated]**, re-render every figure, then commit it with its licence;
  - (c) keep (c) of #1: font local only, SVGs checked in CI, PNGs rendered locally.
- **Recommendation:** (b), since it unblocks CI rendering without waiting on a third party; (c) until then. Nothing is sent to Excalidraw without Thomas.
- **Assumed:** (c), unchanged from #1.
- **Blocked:** byte-identical PNG rendering in CI (a deferred part of D6).
- **Answer (Thomas, 2026-10-29T12:53:45.870Z, dashboard):** accept the recommendation. *Open (needs Thomas's confirmation in a session or commit).*

### #50 · D6 was built in a minimal version: the rest needs a follow-up step

- **Covers:** [D6 Progress page](../progress/W3/D6.md), [documentation system §1, §3.3, §7, §8](../specs/documentation-system.md)
- **Context:**
  - On Thomas's request (budget, tick 9), D6 did only: the build check now fails when `hooks/progress.py` output is missing; the docs-gate unit tests run in CI; the Virgil licence record (#49); and its review fixes.
  - Deferred: mike versioning on the Cloudflare previews (`dev` from `main`, `X.Y` on release, `latest` / `stable`, `/versions` page); the Zensical evaluation; `hooks/shared_images.py` (not due: no mike version, `docs/assets` about 11 MB < 50 MB); byte-identical PNGs in CI (#49); the F4 and F6 figures.
  - Two spec gaps seen on the way, not fixed: documentation system §3.3 item 3 names a `--allow-fallback-font` flag that `sketch.py` does not have (it falls back to a system font silently); §2 item 6 says the landing strip shows each wave's `public_title`, but `hooks/progress.py` renders `title`.
- **Options:**
  - (a) Thomas adds a step `D6b` to `pipeline.yaml` (after D6, before W4) with the deferred parts and the two gaps;
  - (b) fold the deferred parts into the release work (mike only matters once there is a release) and the two gaps into the next `/apply-findings`.
- **Recommendation:** (b): nothing deferred blocks W3 or W4; mike and `shared_images.py` are due at the first versioned docs.
- **Assumed:** none. The autopilot does not edit `pipeline.yaml`.
- **Blocked:** nothing.
- **Answer (Thomas, 2026-10-29T12:54:20.758Z, dashboard):** accept the recommendation. *Open (needs Thomas's confirmation in a session or commit).*

## T3 / T4 (2026-10-28)

### #51 · T3 and T4 cannot run in a Claude Code cloud session: where do they run?

- **Covers:** `T3` and `T4` in [next-phase.md](../playbooks/next-phase.md#t3-mini-slurm-with-sind), [dev environment §4](../specs/dev-environment-and-testing.md#4-local-clusters), [spike D2](../research/spike-cloud-env-2026-10-26.md#result)
- **Context:**
  - The two next ready steps are T3 (sind profiles `slurm-mini`, `slurm-site`, `slurm-rest`, failure modes, `NODE_FAIL`, fixtures) and T4 (kind, Kueue, Job and Workload fixtures).
  - sind and kind need cgroup v2. Cloud sessions boot with a hybrid cgroup v1 layout that a session cannot change (spike D2). Dev environment §4.2 already says it: Kubernetes and SLURM scenarios run in CI and on the user's machine only. On 2026-10-28 this session still showed the v1 controllers under `/sys/fs/cgroup` (`blkio`, `cpu`, `cpuacct`, `cpuset`, …). Connecting a computer through Remote Control is not available to this session.
  - `dev-env.yml` already brings a sind cluster up on an `ubuntu-24.04` runner (cgroup v2) and runs `sbatch --wait` (`dev/doctor.sh`). A CI-driven T3 would extend it, iterating by push. The GitHub tools available here read job logs but cannot download artifacts. Fixtures would therefore have to come back through the logs, or through a write token, which is a new permission.
  - SEC-T1-06 (the harness deleted and reused the predictable shared workdir `/tmp/spectio-scenarios`) is fixed since 2026-10-28 ([review record](code/SEC-T1-06.md)), so this prerequisite of T3 is met.
- **Options:**
  - (a) Thomas runs `/autopilot --only T3` (then T4) in Claude Code on his own machine (Docker on cgroup v2), and the autopilot integrates as usual;
  - (b) CI-driven T3/T4 from a cloud session: the worker writes the profiles and a `workflow_dispatch` job on `autopilot/T3`, and iterates through pushes. The fixtures come back printed in the job log (size-limited) or as an artifact that Thomas downloads. Slower and costlier: each loop is a CI run of several minutes;
  - (c) Thomas enables Remote Control on a machine that has Docker on cgroup v2, and a cloud session attaches to that folder.
- **Recommendation:** (a) for T3 and T4. They are experiments with many short loops (create a cluster, inject a failure, read `squeue`/`sacct`), and a local Docker keeps each loop in seconds. (b) only if no local machine is available.
- **Update (2026-10-28, 09:50):** spike `t4-ci` ran T4's whole scope on GitHub-hosted runners in 2 push iterations: kind and Kueue, the synthetic pipeline with `-profile k8s` on Nextflow 26.10.4 and 25.10.9 (65/65 tasks each), a real `OOMKilled`, Workloads waiting for quota, both §4 ServiceAccounts. One loop takes 4–5 minutes. The fixtures came back from the job log, and this session could also download full logs and an artifact, contrary to the context above ([note on branch `spike/t4-ci`](https://github.com/weber8thomas/spectio/blob/spike/t4-ci/docs/research/spike-t4-ci-2026-10-28.md)). Spike `t3-ci` (sind `slurm-site`) is still running.
- **Assumed:** (b), CI-driven, *assumed — pending Thomas, inbox #51*. Thomas cannot answer before 14:00 and asked the autopilot to go on and keep only critical decisions for later (session, 2026-10-28 09:45). (b) is reversible: the profiles and fixtures are the same on his machine, only the place where the loop runs changes. T4 starts CI-driven; T3 starts once spike `t3-ci` shows sind works on a runner.
- **Blocked:** nothing while (b) holds.
- **Answer (Thomas, 2026-10-29T12:55:10.850Z, dashboard):** accept the recommendation. *Open (needs Thomas's confirmation in a session or commit).*

## Direction (2026-10-28)

### #52 · Code first: start the walking skeleton before T5, T6, R10 and P1? (critical, not assumed)

- **Covers:** [`pipeline.yaml`](../playbooks/pipeline.yaml) W3 to W5, the rule "do not start writing product code" in `CLAUDE.md`, [proposal](../plans/walking-skeleton-proposal.md).
- **Context:**
  - Thomas, 2026-10-28: "J'ai l'impression que l'on surcomplexifie la totalité du projet" and "À quoi servent l'ensemble de ces étapes alors que l'on n'a pas commencé à coder ?".
  - On 2026-10-28 the repository held 85,000 words of specs, 154,000 words of reviews, 51 inbox entries, 14 agents, 24 skills, 11 workflows, 54 tool scripts, and no product code.
  - What is already worth having for code: T1 (synthetic pipelines that fail on demand), T2 (engine events captured from Nextflow and Snakemake), D3 (pinned engines), T7 (real pipelines in CI).
  - T5 (scenario runner), T6 (Playwright), R10 (synthesis), P1 (plan) and GO all come before the first line of product code. They prepare tests for an API and a UI that do not exist yet.
  - The review process is the same for a three-line test-harness fix as for product code (SEC-T1-06: five review rounds for a 15-line helper).
- **Options:**
  - (a) keep the pipeline as it is;
  - (b) code first: after T3 and T4, Thomas reorders `pipeline.yaml` so the walking skeleton ([proposal](../plans/walking-skeleton-proposal.md)) starts next. T5 and T6 move after it, and R10, P1 and GO shrink to that one-page proposal and Thomas's go. The full review circuit is kept for product code and real security boundaries; tooling and test changes get tests plus one review;
  - (c) as (b), and also stop T3 and T4 now.
- **Recommendation:** (b). T3 and T4 are cheap now that they run in CI, and their findings (RBAC in schedulers §4, the `nf-k8s` plugin) are needed by the first runners.
- **Assumed:** none. It changes the plan and a `CLAUDE.md` rule, which are Thomas's. The autopilot does not edit `pipeline.yaml` and writes no product code until he answers.
- **Blocked:** nothing yet; T3 and T4 go on.
- **Note, 2026-10-28 13:35 UTC:** Thomas asked to run T6 and to go on with what can move; the pipeline continues in its order (T6, then R10 and P1) under the narrowed 0.0.1 ([log](../decisions/log.md#2026-10-28-001-narrowed-launch-and-monitor-an-ultra-simple-ui)). #52 stays open.
- **Answer (Thomas, 2026-10-29):** "52 option b, ne sur complique pas". Option (b): `review-code` for product code and security boundaries, tests and one review for tooling ([log](../decisions/log.md#2026-10-29-go-for-the-whole-p1-plan-with-five-changes)). *Handled.*


## TRIAGE3 (2026-10-28)

From the [spikes round](spikes.md): the differences that T2, T3, T4 and T7 measured. Step page: [TRIAGE3](../progress/W3/TRIAGE3.md).

### #53 · Kubernetes Roles for the runner and the Nextflow heads

- **Covers:** [SPK-T4-01](spikes.md#spk-t4-01-major-nextflow-2610-head-role-not-sufficient-and-broader-than-needed), [SPK-T4-02](spikes.md#spk-t4-02-major-nextflow-2510-head-role-lacks-podsstatus-get), [SPK-T4-03](spikes.md#spk-t4-03-major-the-runner-role-cannot-read-kueue-workloads), [SPK-T4-04](spikes.md#spk-t4-04-minor-runner-role-visibility-needs-only-get-minimality-is-not-measured)
- **Context:** the §4 engine-head Roles break every run. 26.10 is refused `pods/status get` and `pods delete`; 25.10 is refused `pods/status get`. The runner Role forbids the Workloads that §4 tells it to watch. T4 measured replacement Roles (`tests/k8s/rbac.yaml`): 0 refusals, and every head grant used. Kubernetes is not in 0.0.1 ([log](../decisions/log.md#2026-10-27-001-revised-on-the-cluster-no-gates-a-token-link)). Reserved: permission defaults.
- **Options:**
  - (a) §4 takes the measured Roles of `tests/k8s/rbac.yaml`:
    - 26.10 head: `jobs` create, delete; `jobs/status` get; `pods` list, delete; `pods/status` get;
    - 25.10 head: `pods` create, delete; `pods/status` get;
    - runner: the §4 rules plus `workloads.kueue.x-k8s.io` get, list, watch when Kueue is installed, and the visibility rule with `get` only;
    - a new Nextflow call shows up as a 403 in `pipelines-k8s.yml`, which fails on any refusal;
  - (b) as (a), but each head Role keeps §4's read grants (`get`, `list`, `watch`, `pods/log`) as headroom for code paths T4 did not hit (`fetchNodeName`, `kuberun`);
  - (c) leave §4 as it is until the runner code exists.
- **Recommendation:** (a): least privilege, measured, and CI catches the next missing call.
- **Assumed:** none (reserved).
- **Blocked:** schedulers §4 RBAC text. Nothing in 0.0.1. The fact part of SPK-T4-02 (drop "[to be validated on k8s-mini]" for `pods: create`) can be applied now.
- **Answer (Thomas, 2026-10-29T12:56:15.003Z, dashboard):** accept the recommendation. *Open (needs Thomas's confirmation in a session or commit).*

### #54 · Kubernetes work namespace: task-pod tokens and a shared namespace

- **Covers:** [SPK-T4-12](spikes.md#spk-t4-12-sec-t4-02-major-task-pods-get-the-namespaces-default-serviceaccount-token) (SEC-T4-02), [SPK-T4-14](spikes.md#spk-t4-14-sec-t4-03-major-a-shared-work-namespace-lets-any-job-run-as-any-serviceaccount-there) (SEC-T4-03); related: [#14](#14-which-unix-identity-a-launch-runs-as-and-who-may-move-a-run-to-another-runner) (Kubernetes identity model, deferred)
- **Context:**
  - Task pods mounted the `default` token in every spike run. T4 turned it off for the test cluster only.
  - In one shared `spectio-work` namespace, whoever can create Jobs or Pods can run as any ServiceAccount there, mount a hostPath and delete another run's pods.
  - architecture §7.5 says only "in a work namespace". Reserved: security posture defaults.
- **Options:**
  - (a) one work namespace per user, labelled `pod-security.kubernetes.io/enforce=restricted` (which forbids hostPath), with `automountServiceAccountToken: false` on its `default` ServiceAccount, and a ValidatingAdmissionPolicy that allows only the head ServiceAccount on head Jobs **[to be validated]**;
  - (b) one namespace per run, with the same three controls; more objects, cleaned per run;
  - (c) a shared namespace with the token off and PodSecurity `restricted` only.
- **Recommendation:** (a). It matches "one runner per user" of #14 (a). Turning the task token off costs nothing and could be written now.
- **Assumed:** none (reserved).
- **Blocked:** architecture §7.5 runner sub-chart; schedulers §4. Nothing in 0.0.1.
- **Answer (Thomas, 2026-10-29T12:56:47.149Z, dashboard):** K8S to be discussed later *Open (needs Thomas's confirmation in a session or commit).*

### #55 · What engine events may carry: task `script` and `env`, user, host and command line

- **Covers:** [SPK-T2-11](spikes.md#spk-t2-11-major-task-script-and-env-in-engine-events), [SPK-T2-23](spikes.md#spk-t2-23-major-engine-events-carry-user-host-home-directory-and-command-line)
- **Context:**
  - The Tower client sends every task's `script` and `env` in every `progress` record.
  - Snakemake `WORKFLOW_STARTED` carries `host`, `user`, `cmd` and `cwd`. Tower `begin` carries `userName`, `homeDir`, `commandLine` and `configText`.
  - architecture §13.5 leaves "`script` and `env` at most once per task, or never" open *(assumed — pending Thomas, inbox #28)*.
  - The admin §3.4 redaction covers secrets, not personal identifiers.
  - In 0.0.1 these events land in SQLite on a shared login node. Reserved: security posture defaults.
- **Options:**
  - (a) `nf-spectio` never sends `script` or `env`; the runner reads `.command.sh` on demand inside the run's roots. Identity fields are kept on the run for display only (`user`, `host`), and `homeDir`, `commandLine`, `configText` and `env` are never stored. All of it passes the §3.4 redaction;
  - (b) `script` once per task, on its terminal event, after redaction; `env` never; identity fields as in (a);
  - (c) send and store everything, redacted server-side.
- **Recommendation:** (a). The UI can still show the command (read on demand), and nothing that may hold a secret leaves the cluster by default.
- **Assumed:** none (reserved).
- **Blocked:** architecture §13.5 wording; the payload rules of api §14 (inbox #36 apply pass).
- **Answer (Thomas, 2026-10-29T12:57:57.029Z, dashboard):** why not like tower ? what justify not sending script and env ? *Open (needs Thomas's confirmation in a session or commit).*

### #56 · Assumed: the state of a task still open when the run ends

- **Covers:** [SPK-T2-09](spikes.md#spk-t2-09-major-tasks-left-open-when-the-run-ends)
- **Context:**
  - After a fatal error, Nextflow leaves tasks with `onTaskPending` and nothing after (FINAL_REPORT, 26.10.4), and ends a running one `ABORTED` (25.10.9).
  - api §7.2 has no terminal state for them, so they would stay `pending` or `running` forever. Reversible and docs-only.
- **Options:**
  - (a) a terminal attempt state `aborted` in §7.2 (Nextflow `ABORTED`, and every attempt still open when the launch ends), with an "Aborted" label in ui-spec §3.1; a task with no attempt stays `not_scheduled`;
  - (b) map them to `failed` with a new `failure_class` `aborted`;
  - (c) leave them open; the UI derives "stopped" from the run's terminal state.
- **Recommendation:** (a). The failed-task counts stay true (one tool error, not five failures), and the lattice keeps one terminal state per attempt.
- **Assumed:** (a) *(assumed — pending Thomas)*.
- **Blocked:** nothing.

### #57 · Assumed: `pipelines-k8s.yml` and `pipelines-slurm.yml` join `ci.yml`, as inbox #26 decided

- **Covers:** [SPK-T4-09](spikes.md#spk-t4-09-minor-pipelines-k8syml-is-standalone-while-required-checks-says-ciyml-calls-it), and the Required-checks part of [SPK-T3-13](spikes.md#spk-t3-13-minor-the-pipelines-slurmyml-row)
- **Context:**
  - dev-env §11 "Required checks" (*decided — Thomas, 2026-10-27, inbox #26*) says `ci.yml` calls every pipeline workflow, `pipelines-k8s.yml` and `pipelines-slurm.yml` included.
  - T4 and T3 built both standalone, outside `ci-ok`, and each asked whether it should join. `pipelines-k8s.yml` takes 3 to 4 minutes, and kind adds a flake risk. The longest `pipelines-slurm.yml` job takes about 16 minutes.
- **Options:**
  - (a) keep the #26 rule: both get `on: workflow_call`, and `ci.yml` calls each one when its own paths change, so it gates `ci-ok`:
    - `pipelines-k8s.yml`: `dev/k8s/`, `tests/k8s/`, `dev/versions.env`, `tests/pipelines/synthetic/nextflow/`;
    - `pipelines-slurm.yml`: `dev/slurm/`, `tests/slurm/`, `dev/versions.env`; changes to the synthetic pipelines alone are covered by its nightly run;
    - a red kind or sind job is re-run once before anyone investigates, as for `network:` entries in §10.2;
  - (b) keep both standalone and amend the paragraph (this reverses #26 for these workflows);
  - (c) `ci.yml` calls them, but they stay out of `ci-ok`'s `needs`, as `pipelines-real` was between D4 and T7.
- **Recommendation:** (a): RBAC and Slurm-classification regressions are cheap to catch there, and only PRs that touch those paths pay the time.
- **Assumed:** (a) *(assumed — pending Thomas)*. The two §11 rows say "standalone until it is converted to `workflow_call`", and the step that next edits each workflow converts it.
- **Blocked:** nothing.

### #58 · Assumed: who watches the nightly runs

- **Covers:** [SPK-T7-01](spikes.md#spk-t7-01-minor-nobody-watches-the-nightly-runs)
- **Context:** the nightly tier now holds the heavy corpus entries (#45). The nightly on `main` failed on 2026-10-28 (run 40649538349: rna-seq-star-deseq2, taxprofiler), and nothing recorded it. Reversible and docs-only for (b).
- **Options:**
  - (a) each nightly workflow opens or updates one GitHub issue when a scheduled run fails (needs `issues: write` on that job);
  - (b) at each tick, the autopilot reads the last scheduled run of each pipeline workflow (`gh run list --event schedule`) and reports a red one in the journal and the step report, with the failed jobs; a failure seen twice in a row becomes an inbox line;
  - (c) rely on GitHub's own notification for scheduled workflows **[to be validated: who receives it]**.
- **Recommendation:** (b): no new permission, and it uses the loop that already runs.
- **Assumed:** (b) *(assumed — pending Thomas)*, written in `autopilot.md`. The autopilot skill text follows once Thomas confirms, since `.claude/` is his to change.
- **Blocked:** nothing.

### #59 · slurmrestd: which token the runner holds, and which user it names

- **Covers:** [SPK-T3-15](spikes.md#spk-t3-15-major-x-slurm-user-name-with-a-users-own-token-no-clean-refusal); related: [#14](#14-which-unix-identity-a-launch-runs-as-and-who-may-move-a-run-to-another-runner) (which identity a launch runs as)
- **Context:**
  - schedulers §3.3 says the slurmrestd transport "lets a runner live off the login node", with JWT auth, but not whose token the runner holds.
  - On `slurm-rest` (Slurm 26.05.5), a user's token sent with `X-SLURM-USER-NAME: root` gets 200 on `ping` and 511 on cancelling root's job, which stays pending (runs 40679302148, 40680736055). The header does not let a user act as root, but a 2xx proves nothing about identity, and the meaning of 511 is **[to be validated]**.
  - 0.0.1 uses the CLI transport only (dev-env §15.3). Reserved: auth modes and security posture defaults.
- **Options:**
  - (a) per-user tokens only: the runner holds a JWT made for the run's user (`scontrol token` as that user, short lifespan, renewed on the login node), names only that user in `X-SLURM-USER-NAME` (or omits the header), and never holds a `SlurmUser` or root token. A successful call is never taken as proof of identity: the runner compares the `user_name` of the jobs it reads with the run's user;
  - (b) one service token per site with impersonation through `X-SLURM-USER-NAME` for each call. This needs the site to trust the runner with every user's identity **[to be validated: slurmrestd impersonation rules]**;
  - (c) keep slurmrestd out until #14 is decided; CLI transport only.
- **Recommendation:** (a). It keeps "runs as the user" from the CLI transport, and a stolen runner token is worth one user's jobs for a short time.
- **Assumed:** none (reserved).
- **Blocked:** schedulers §3.3 slurmrestd row. Nothing in 0.0.1.
- **Answer (Thomas, 2026-10-29T12:58:21.973Z, dashboard):** accept the recommendation. *Open (needs Thomas's confirmation in a session or commit).*

### #60 · Assumed: who builds the deferred SLURM coverage

- **Covers:** [SPK-T3-18](spikes.md#spk-t3-18-minor-slurm-versions-2511-is-described-as-if-built-and-no-step-owns-the-deferred-slurm-coverage); related: SPK-T3-12, SPK-T3-17, and T3's open question 2.
- **Context:** T3 built `slurm-mini`, `slurm-site` and `slurm-rest` as its prompt asked. The following are in the specs but not built: `slurm-versions` (25.11), partition `gpu` with fake GRES, preemption, the `slurm-mini` signal drain, and head `OUT_OF_MEMORY` / head walltime scenarios. The signal drain and the head scenarios need a head job driven by runner code. No pipeline step owns any of them. Reversible and docs-only for (a).
- **Options:**
  - (a) mark every one "Planned, not built yet" in dev-env §3 and §4.1 now. Each is built by the first build step that needs it:
    - the signal drain and the head scenarios, with the runner's head-job code;
    - `slurm-versions`, `gpu` and preemption, with the first product code that reads SLURM JSON (the CLI collector);
    - that step's prompt names them;
  - (b) a dedicated build step after T5 that builds them all, added to `pipeline.yaml` by Thomas;
  - (c) drop `slurm-versions` and `gpu` from §4.1 until a site asks for them.
- **Recommendation:** (a): each piece is built when there is code to test against it, and the rows stop claiming coverage today.
- **Assumed:** (a) *(assumed — pending Thomas)*: the rows are marked planned. Naming them in later step prompts waits for Thomas, since `pipeline.yaml` and the prompts are his to change.
- **Blocked:** nothing.

## MVP scope (2026-10-28)

### #61 · Assumed: relaunch and parameter history leave 0.0.1

- **Covers:** [dev-env §15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) Relaunch and Parameter history rows, [`mvp-0.0.1.md`](../specs/mvp-0.0.1.md) §2–§3, [decision log](../decisions/log.md#2026-10-28-001-narrowed-launch-and-monitor-an-ultra-simple-ui), inbox #32.
- **Context:** Thomas, 2026-10-28: "UI ultra simple ; launch & monitoring de wf ; pas de gating ; pas de visu". The 0.0.1 cut of 2026-10-27 also had relaunch with changed parameters (a child run) and the parameter history across runs (Parameters and Lineage tabs, RunsCompare).
- **Options:**
  - (a) both leave 0.0.1 for "later (open)"; the run detail shows its own run's parameters;
  - (b) keep a plain Relaunch button (same parameters, a new run), drop the changed-parameter dialog and the history;
  - (c) keep both, as on 2026-10-27.
- **Recommendation:** (a): the smallest UI, and both can come back without rework because the data model keeps `run_inputs`.
- **Assumed:** (a) *(assumed — pending Thomas)*.
- **Blocked:** nothing; P1 plans without them.
- **Note (2026-10-28):** Thomas asked for Resume and Copy to a new launch in 0.0.1 ("les 5 dans 0.0.1", [decision log](../decisions/log.md#2026-10-28-001-shows-each-jobs-files-and-gains-resume-failure-summary-results-copy-and-resources)). (a) still holds for the relaunch dialog with changed parameters, rerun from a stage and the parameter history.

### #62 · Assumed: 0.0.1 can cancel a run

- **Covers:** [R10 §5](R10-synthesis.md#5-go-no-go) D4; [dev-env §15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) (no Cancel row) and [§15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) requirement 7 (names `:cancel`).
- **Context:** R10 found a gap no review finding names: §15.3 protects a `:cancel` route, but §15.1 does not say whether 0.0.1 cancels runs. A user who launches a run with the wrong parameters needs to stop it, and the head job holds SLURM resources.
- **Options:**
  - (a) one Cancel action in the run detail: `scancel` of the head job, which lets the engine stop its tasks (the drain rule of [schedulers §2](../specs/schedulers-and-monitoring.md));
  - (b) no cancel in 0.0.1; the user runs `scancel` by hand.
- **Recommendation:** (a): one button and one route, and the security requirement already exists.
- **Assumed:** (a) *(assumed — pending Thomas)*; P1 plans it. The §15.1 row is added when Thomas confirms.
- **Blocked:** nothing.

### #63 · Assumed: the repository-wide semgrep scan skips `tests/`

- **Covers:** SEC-T6-05 ([T6 code review](code/T6.md), PR #45); the SAST row of [dev-env §11](../specs/dev-environment-and-testing.md#11-ci-workflows).
- **Context:** semgrep's default ignore list applies when the repository has no root `.semgrepignore`, and it skips test directories, so `tests/` (the e2e harness of T6, the scenario runner tests of T5) is never scanned.
- **Options:**
  - (a) add a root `.semgrepignore` that keeps the defaults except `tests/`, in the next build step that touches CI;
  - (b) leave tests unscanned: they hold no product code.
- **Recommendation:** (a): the test harnesses run shell commands and Docker on CI runners.
- **Assumed:** (a) *(assumed — pending Thomas)*; done by the next step that touches `security.yml`.
- **Blocked:** nothing.

## Cluster access (2026-10-28)

### #64 · EMBL login nodes: is there a persistent node-local disk for SQLite?

- **Covers:** [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (Prerequisites at EMBL); [architecture §7.2, §7.3](../specs/architecture-plugins-and-packaging.md) (the server refuses a database on a network file system); [log 2026-10-28](../decisions/log.md#2026-10-28-001-head-in-tmux-on-the-login-node-ssh-config-and-spectio-open).
- **Context:** the spec puts the data directory, with SQLite, on node-local disk of the login node, because SQLite locking is not safe on a network file system. At EMBL every login node shares the same home, software and storage (Thomas, 2026-10-28), so a node-local disk that persists and is not purged may not exist there.
- **Options:**
  - (a) a node-local path exists on the EMBL login nodes (for example a local `/scratch` or `/tmp` that is not purged): the data directory goes there, and `spectio init` asks for it;
  - (b) no such disk: the data directory goes on the shared home, with a single writer process and SQLite's rollback journal instead of WAL **[to be validated]**, and the server checks at start that no other server uses it;
  - (c) no such disk: ask EMBL IT for a small persistent local directory per user;
  - (d) *(added 2026-10-28)* the database is an index that can be lost: it goes in a node-local temporary directory of the server's login node (`<node-local tmp>/spectio-<uid>/`, 0700), and the server rebuilds it at boot from the run directories on the shared file system when it is missing. The server key and `serve.lock` go there too; the shared home keeps only the configuration and the state file, no secret (security review of APPLY4, SEC-133).
- **Note 2026-10-28 (Thomas):** at EMBL everything is shared across the login nodes, except some temporary directories. So (a) has no persistent disk, and (b) puts SQLite on a network file system.
- **Recommendation:** (d): it needs no persistent local disk and no SQLite file on a network file system, and losing the temporary directory costs only the open sessions and the drop counters: cancels and launch failures are kept as markers in the run directory, and a run never launched ends `failed` (doc review of APPLY4).
- **Assumed:** (d) *(assumed — pending Thomas)*; [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (Where data lives), [architecture §7.2](../specs/architecture-plugins-and-packaging.md) (dated note), P1 Assumption 21, [log 2026-10-28](../decisions/log.md#2026-10-28-001-live-refresh-over-sse-sqlite-as-a-rebuildable-index). Still to confirm: which temporary directory is node-local on the EMBL login nodes, and how often it is purged **[to be validated]**; whether `/tmp` is polyinstantiated per user there (`pam_namespace`), and the age rules of `systemd-tmpfiles` for it **[to be validated]**.
- **Note 2026-10-28 (SEC-141):** also to check on EMBL storage: whether inherited NFSv4 ACLs widen the 0700 and 0600 modes that Spectio and the bridges set **[to be validated]** ([dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 12).
- **Blocked:** nothing in CI; the real-cluster checks of P1 Tasks 8 and 24 confirm the temporary directory.
- **Note 2026-10-29 (Thomas):** he does not know which directory is node-local on the login nodes; an agent tests it later on a real EMBL login node, with whether BeeGFS locks are safe for SQLite **[to be validated]** ([log](../decisions/log.md#2026-10-29-go-for-the-whole-p1-plan-with-five-changes)). (d) stays assumed.
- **Answer (Thomas, 2026-10-29T13:00:16.436Z, dashboard):** Runners will have their sqllite independtly of the server at the end ? For the MVP I guess we can start simple and keep the sqlite in the home folder of people (backed up drives ; tier1) *Open (needs Thomas's confirmation in a session or commit).*


## Runs started from a terminal (2026-10-28)

### #65 · Assumed: no Cancel for runs started from a terminal in 0.0.1

- **Covers:** [dev-env §15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) (terminal row); [architecture §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal) (Monitor only); [api §5.1](../specs/api-and-data-model.md) (dated note: `:cancel` returns `422 not-in-this-version`); [log 2026-10-28](../decisions/log.md#2026-10-28-001-also-monitors-runs-started-from-a-terminal-bridges-published-in-the-engines-catalogues).
- **Context:** Spectio did not start these heads: there is no tmux session of its own, and the head may run on another login node or under `screen`.
- **Options:**
  - (a) monitor only; the user stops the run where they started it;
  - (b) Cancel when the head runs on the server's login node, by the pointer's PID and the PID check of schedulers §3.1.1.
- **Recommendation:** (a): no signal to a process Spectio did not start, and one fewer security case.
- **Assumed:** (a) *(assumed — pending Thomas)*.
- **Blocked:** nothing.

### #66 · Claim the four package names, and confirm how the bridges are released

- **Covers:** [dev-env §12](../specs/dev-environment-and-testing.md#12-versioning-and-releases) (Publishing, the owner of release mechanics); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 12 (Names and pins, SEC-145); [architecture §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal); [P1](../plans/P1-walking-skeleton.md) Tasks 25 and 26.
- **Context:** on 2026-10-28, `nf-spectio` is not in the Nextflow plugin registry, and `snakemake-logger-plugin-spectio`, `spectio` and `spectio-open` are not on PyPI (each returns 404), while the repository is public. Anyone could claim them first. Claude never publishes and cannot claim them.
- **Current default (not a new option):** dev-env §12, with inbox #9 (c): CI release jobs under `weber8thomas`, PyPI trusted publishing with one environment per project, and `nf-spectio` released by its own job with the registry API key.
- **Your part:** claim the plugin ID `nf-spectio` in the registry and the three PyPI names, and say whether the §12 default holds for the bridges.
- **Assumed:** none. Task 26 stops at the dry run.
- **Blocked:** the merge of the terminal-runs guide of P1 Task 25 (until then it installs the copies bundled in the wheel), and the first real release of the bridges. The rest of P1 is not blocked.
- **Status 2026-10-29:** the procedure is checked and written down in [Claim the package names](../developer/claim-package-names.md): claim `nf-spectio` on the registry (an approved claim should hold it with no release; inferred from the docs, refusal of a second claimant not stated), then for each PyPI name add a pending publisher and run `pypi-publish.yml` at once, since a pending publisher alone holds nothing ([verification](verification-2026-10-29-names.md), FC-314 to FC-317). Two choices are yours: the provider string typed in the registry claim, and the placeholder version (`0.0.0` proposed). Also open: the Snakemake catalogue reads `docs/intro.md` at the root of this repository, where `docs/` is the MkDocs site, so the logger's catalogue page needs a home (verification, open point 9). *Still open until the four names are held.*
- **Status 2026-10-29, later:** Thomas claimed `nf-spectio` on the registry, provider `spectio-org` as advised (to confirm), description "Bridge between Nextflow and Spectio: reports run, process and task events to Spectio so runs can be monitored, gated and steered from one place. Adds itself next to a pipeline's own plugins, without replacing them."; the claim waits for an admin. The three PyPI pending publishers exist with owner `spectio-org`, and `pypi-publish.yml` is on `main` since PR #58 (`3025f03`); the names are held once Thomas has run it for each project.
- **Status 2026-10-29, later still:** `spectio-open` is dropped (Thomas: "oui go pour ceci"; the laptop command is `spectio open`, [log](../decisions/log.md#2026-10-29-the-laptop-command-becomes-spectio-open-in-the-spectio-package)); three names remain, so "the three PyPI names" in Your part now means two: `spectio` and `snakemake-logger-plugin-spectio`. `spectio` is published (`0.0.0`, run 40890545225). The `snakemake-logger-plugin-spectio` run failed with `invalid-publisher`: the claims GitHub sent were right, so its pending publisher on pypi.org does not match (owner `spectio-org`, repository `spectio`, workflow `pypi-publish.yml`, environment `pypi-snakemake-logger-plugin-spectio`); Thomas checks it and runs the workflow again. `nf-spectio` waits for the registry admins.
- **Answer (Thomas, 2026-10-29):** the three names are held. The registry admins approved the `nf-spectio` claim. `snakemake-logger-plugin-spectio` `0.0.0` is published (run 40902016093), with `Repository: https://github.com/spectio-org/spectio`; the Snakemake catalogue lists it from its next daily rebuild ([log](../decisions/log.md#2026-10-29-the-snakemake-catalogue-reads-docsintromd-from-this-repository)). The claim's provider is `spectio-org` (Thomas: "Oui spectio-org"), so `nf-spectio`'s Gradle build sets `nextflowPlugin.provider = 'spectio-org'`. The §12 default holds for the bridges (Thomas: "ok pour 2"). *Handled.*

### #67 · Assumed: the engine setup is documented, not automated, in 0.0.1

- **Covers:** [architecture §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal) (Enabling it); [ui-spec §6](../specs/ui-spec.md) (`spectio login` as the one-time engine setup).
- **Context:** the user adds `-plugins nf-spectio@<ver>` or a `plugins` block to `~/.nextflow/config`, and installs the logger plugin and adds `--logger spectio` for Snakemake.
- **Options:**
  - (a) a guide page only, with the lines to copy;
  - (b) a `spectio init --engines` step that writes the Nextflow `plugins` block and prints the Snakemake line.
- **Recommendation:** (a) for 0.0.1: nothing writes the user's engine config, and the guide is short.
- **Assumed:** (a) *(assumed — pending Thomas)*.
- **Blocked:** nothing.

## Stages (2026-10-28)

### #68 · Assumed: the example pipelines, and detected stages named after the code

- **Covers:** [ui-spec §5.1.1](../specs/ui-spec.md) (detected stages); [dev-env §15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) (Stages row); [api §7](../specs/api-and-data-model.md) (`run_stages`); [P1](../plans/P1-walking-skeleton.md) Assumption 6 and Task 27; [log 2026-10-28](../decisions/log.md#2026-10-28-001-shows-stages-declared-or-detected-and-the-processes-or-rules-list).
- **Context:** you asked for two or three nf-core pipelines and mosaicatcher-pipeline. The [spike](../research/spike-stage-detection-2026-10-28.md) used nf-core/rnaseq 3.27.0, sarek 3.11.0 and methylseq 4.2.0, and mosaicatcher-pipeline v2.5.1. Detected names are technical ("Fastq qc trim filter setstrandedness"), and the cap of 8 merges neighbours ("Align star + Quantify bam salmon"). The four example lab overlays give readable names ("Read QC and trimming", "Alignment").
- **Options:**
  - (a) these four pipelines; detected stages keep the subworkflow or file names, humanised; readable names come from lab overlays, shipped as example files that a lab copies and edits;
  - (b) as (a), plus a small built-in dictionary of nf-core subworkflow prefixes (`ALIGN_`, `QUANTIFY_`, `PREPARE_GENOME`) for shorter detected names;
  - (c) as (a), and Spectio applies the four example overlays by itself to those pipelines, so they show readable names with no setup.
- **Recommendation:** (a). (b) is guesswork for each pipeline, and (c) makes Spectio keep overlays in step with each pipeline release.
- **Assumed:** (a) *(assumed — pending Thomas)*.
- **Blocked:** nothing.

### #69 · `nf-spectio` is enabled in a way that breaks nf-core runs or drops the bridge

- **Covers:** [architecture §13](../specs/architecture-plugins-and-packaging.md) (0.0.1 prerequisites: `-plugins nf-spectio@<ver>`) and [§13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal) (Enabling it: `-plugins` or `~/.nextflow/config`); [dev-env §15.1](../specs/dev-environment-and-testing.md#151-capabilities-by-version) (terminal row); [`mvp-0.0.1.md`](../specs/mvp-0.0.1.md) §2; [P1](../plans/P1-walking-skeleton.md) Task 9 (head script, `test_head_script_nextflow_args`) and the Task 25 guide; inbox #67.
- **Context:** found by the [stage-detection spike](../research/spike-stage-detection-2026-10-28.md#side-finding-enabling-nf-spectio-next-to-an-nf-core-pipeline) on nf-core/rnaseq 3.27.0 with Nextflow 26.10.4:
  - `-plugins nf-spectio@<ver>` replaces the pipeline's own plugin list, so its pinned `nf-schema` is replaced by the newest registry version that suits the running Nextflow: on 26.10.4 that is 3.0.0 and the run fails; on 25.10.9 it is 2.7.3 and the run drifts silently from the pin (FC-311);
  - a `-c` file with a `plugins` block fails the same way;
  - a `plugins` block in `$NXF_HOME/config` is overridden by the pipeline's own, when the pipeline declares one (all three nf-core pipelines do): the run succeeds without the bridge, and nothing warns;
  - `NXF_PLUGINS_DEFAULT=nf-spectio@<ver>` adds the bridge next to the pipeline's plugins, and the run works. Two caveats (FC-312): the list form is undocumented (the docs describe a boolean; the list is in a code comment), and a list replaces the plugins Nextflow would infer from the executor and work directory (`nf-amazon`, `nf-google`, `nf-azure`, `nf-k8s`: on 25.10.9 a `k8s` executor fails with `Unknown executor name: k8s`). Neither matters on SLURM with a POSIX work directory.
  - The synthetic pipelines declare no plugin, so the CI tests planned in P1 would not show the problem.
- **Options:**
  - (a) `NXF_PLUGINS_DEFAULT=nf-spectio@<ver>` everywhere: the head script sets it, appending the plugins that the executor or work directory needs (`nf-k8s` on 25.10.x, `nf-amazon`, `nf-google` or `nf-azure` for `s3://`, `gs://`, `az://`), `spectio doctor` checks it, and the terminal guide tells users to export it in their shell profile. It relies on an undocumented interface **[to be validated]**; Spectio would ask Nextflow upstream to document the list form;
  - (b) keep `-plugins`, and have the runner add the pipeline's own plugins to the list, read from its configuration (needs the configuration parsed before launch);
  - (c) keep `-plugins` for the synthetic pipelines only, and document that nf-core runs need (a).
- **Recommendation:** (a): one way for launched and terminal runs, no configuration parsing, and checked on a real nf-core pipeline, with the caveat that its list form is undocumented. `spectio doctor` could warn when a `plugins` block in `$NXF_HOME/config` names `nf-spectio`.
- **Assumed:** none: the specs still say `-plugins`, and this changes how the bridge is enabled.
- **Blocked:** P1 Task 9 for real nf-core pipelines, and the Nextflow part of the Task 25 guide. The synthetic tests are not blocked.
- **Answer (Thomas, 2026-10-29, session):** "Ok pour ta recommandation pour la question 2", the recommendation after the [attach verification](verification-2026-10-29-nextflow-attach.md) (FC-318 to FC-321): (a), narrowed. `nf-spectio` is enabled only by `NXF_PLUGINS_DEFAULT=nf-spectio@<ver>` set per run in the environment, never through `-plugins`, `-c`, a config file or a profile. Runs Spectio launches: the head script exports it, adding `nf-k8s` only on Nextflow 25.10.x with the `k8s` executor (object-store work directories start their plugin lazily). Runs started from a terminal: the one-shot prefix `NXF_PLUGINS_DEFAULT=nf-spectio@<ver> nextflow run …` is the documented way, a shell-profile `export` is opt-in, and `spectio doctor` checks it. Seqera Platform: a Head job variable of the compute environment, or an `export` in the pre-run script; `nf-tower` is still added. Weblog is not used. 0.0.1 needs no registry release: Spectio places the pinned plugin in `$NXF_PLUGINS_DIR`. The risk (the code's merge contradicts the Nextflow docs) is covered by the `nextflow-edge.yml` check and an upstream issue, drafted in the verification. Applied the same day ([decision log](../decisions/log.md#2026-10-29-nf-spectio-is-enabled-with-nxf_plugins_default-set-per-run)). *Decided.*
- **Assumed from the decision** (spec review of the apply, SR-422, SR-423, SR-426) *(assumed from the decision — pending Thomas)*: the shell-profile export is opt-in, offered by `spectio login` with default no, and written as one marked block to `~/.bashrc` or `~/.zshrc`; Spectio itself deposits the wheel's jar in `$NXF_PLUGINS_DIR/nf-spectio-<ver>/` (`spectio init`); `spectio doctor` fails loudly when the variable names a version whose directory is missing ([architecture §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal)). Overrule any of the three here.

### #70 · Assumed: what the job file viewer shows, and Spectio calling `sacct`

- **Covers:** [architecture §13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine); [api §5](../specs/api-and-data-model.md) and §5.1 (notes 2026-10-28); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 13 to 16; [ui-spec §4.4](../specs/ui-spec.md#44-run-detail) (note 2026-10-28, run tools); [P1](../plans/P1-walking-skeleton.md) Tasks 28 to 32, Assumption 3.
- **Context:** Thomas, 2026-10-28, asked for each job's stdout, stderr, log, script "and others", through the work directory, and for five tools ([decision log](../decisions/log.md#2026-10-28-001-shows-each-jobs-files-and-gains-resume-failure-summary-results-copy-and-resources)). Four choices followed that change what users see or what runs on the cluster:
  - Nextflow's `.command.run` exports the task environment's values inline; the viewer could hide it, show it, or show it with the values hidden;
  - Snakemake keeps no job script on disk; its job command is `shellcmd` in the logger's `job_info`, which P1 Assumption 3 does not store, as it may hold secrets;
  - the Snakemake SLURM plugin deletes the SLURM log of every job that succeeds unless `--slurm-keep-successful-logs` is passed;
  - the SLURM state and reason of a failed Nextflow job, and the measured resources of Snakemake jobs, need `sacct`, which loads the cluster's accounting database.
- **Options and what was assumed:**
  - `.command.run`: (a) shown with every `export` value replaced by `«hidden»`; (b) shown as it is; (c) not shown. **Assumed:** (a), so the `#SBATCH` header stays readable;
  - Snakemake job command: (a) not stored, the drawer shows the rule logs and the SLURM log only; (b) store `shellcmd` and show it as the job's script. **Assumed:** (a);
  - SLURM logs: (a) runs Spectio launches keep every job's SLURM log; (b) the plugin's default. **Assumed:** (a); the logs live in the run directory;
  - `sacct`: (a) one limiter for the whole server (one call in flight, at most one call a minute, at most 100 job IDs per call), Nextflow failures fetched when first opened and batched like Snakemake resources, never during an index rebuild, with `[slurm] accounting = false` to turn it off (dev-env §15.3 req. 15, revised by SEC-153); (b) only for failed jobs; (c) never. **Assumed:** (a), **[to be validated]** with the EMBL cluster admins.
- **Recommendation:** the assumed options.
- **Blocked:** nothing; P1 plans with them.

### #71 · Deny agent sessions the commands that start or approve a publish

- **Covers:** [Claim the package names](../developer/claim-package-names.md) §2.2 and §4; `.github/workflows/pypi-publish.yml`; `.claude/settings.json` (permissions, CODEOWNERS); [autopilot §4](../playbooks/autopilot.md) (permissions).
- **Context:** the name-claim review (SEC-1, [record](code/NAMES.md)) found that the only guard on a PyPI publish is the `pypi-*` environments' required reviewer. An agent session holding a token of the reviewer's account with `actions:write`, or the right to approve deployments, could start the workflow and approve its own run. `.claude/settings.json` denies force-push and branch deletion today, not these commands. Claude does not change its own permissions.
- **Options:**
  - (a) add deny rules for `gh workflow run *`, `gh api *pending_deployments*`, `gh api */dispatches*` and `gh run rerun *` to `.claude/settings.json` (and `tools/autopilot/claude-settings.json`). Cost: the autopilot can no longer re-run a failed CI job with `gh run rerun` or start a workflow by hand; a person does it;
  - (b) no deny rules; rely on the environments' required reviewer, admin bypass off, and no agent token with `actions:write`. Cost: one misconfigured token is enough to publish;
  - (c) (a) for the publish-related calls only (`pending_deployments`, `dispatches`, and `gh workflow run pypi-publish*`), keeping `gh run rerun`. Cost: rules that match command text can be sidestepped by other spellings.
- **Recommendation:** (a): the autopilot rarely needs these commands, and a publish should always start from a person.
- **Blocked:** nothing; the first run of `pypi-publish.yml` should wait for this answer.
- **Update (Thomas, 2026-10-29):** no required reviewer on the `pypi-*` environments ("pas grave si on publie, on fera des patchs"). Option (b) no longer applies: without the reviewer, starting the workflow on `main` is enough to publish, so the choice is between (a) or (c) and no rule at all.
- **Answer (Thomas, 2026-10-29):** first (a) ("accept recommendation ; deny", then "non recommendation était a"); then, on reading that the GitHub MCP tool would be denied whole, re-runs of CI included: no rule today ("je veux rester en mode autopilot et autonomie max"; "part la dessus ; pas besoin de blocage auj"). Claude still never starts the publish workflow on its own. To revisit before the first release with real code ([log](../decisions/log.md#2026-10-29-agent-sessions-may-start-workflows-including-a-pypi-publish-for-now)). *Handled.*

## P2 (2026-10-29)

### #72 · Assumed: the Paper shell in 0.0.1 leaves out search, notifications and the avatar

- **Covers:** [P2 §10.1 G1 and §10.5 G4](../plans/P2-execution.md#101-g1-paper-chrome-on-the-shared-lite-board-components); [ui-spec §7](../specs/ui-spec.md#7-consistency-with-depictio-reuse-plan); [P1](../plans/P1-walking-skeleton.md) Assumption 24.
- **Context:** the GO (2026-10-29, change 5) makes depictio's Paper chrome Spectio's look. Paper's top bar has search (⌘K), notifications and a user avatar. 0.0.1 has no users and no search, so these would be empty controls.
- **Options and what was assumed:** (a) leave the three out of the 0.0.1 shell, keeping the floating top bar, breadcrumbs, theme toggle, foldable sidebar and phone tab bar; (b) show them disabled, as placeholders. **Assumed:** (a).
- **Recommendation:** (a): controls that do nothing are noise and break the keyboard rules (every control must act).
- **Blocked:** nothing; G1 and G4 proceed with (a).
- **Answer (Thomas, 2026-10-30, session):** (b) show search, notifications and the avatar as disabled placeholders. This reverses the assumed (a), which P2 shipped: follow-up FU-P3-02 adds them to the shell as native `<button disabled>` controls with their names, so they stay readable but never take focus or act. *Handled.*

### #73 · Assumed: `spectio init --local` refuses to run off Linux

- **Covers:** [P2 §10.7 G6](../plans/P2-execution.md#107-g6-local-mode-init-doctor-and-start-text); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (Local mode); [P1](../plans/P1-walking-skeleton.md) Assumption 23.
- **Context:** the GO (2026-10-29, change 4) says local mode starts with Linux ("Démarre avec linux"). On macOS, `init --local` could either stop or go on with a warning.
- **Options and what was assumed:** (a) refuse with exit 2 and "Local mode needs Linux in 0.0.1"; (b) warn and go on, untested. **Assumed:** (a); it is easy to relax later, while (b) would ship an untested path.
- **Recommendation:** (a).
- **Blocked:** nothing; G6 proceeds with (a).
- **Answer (Thomas, 2026-10-30, session):** (a) confirmed. *Handled.*

### #74 · Assumed: the budget counts 1 point of the weekly window per 10 USD of API-equivalent tokens

- **Covers:** [autopilot §6](../playbooks/autopilot.md) (budget governor); `tools/autopilot/budget.py`; `.autopilot/budget.json`.
- **Context:** this cloud session has no status line, so the governor has only the manual reading (28 % at the start of tick 14, stop at 40 %) and would answer `go` forever. P3 is 32 tasks, far more than the 12 points.
- **Options and what was assumed:** (a) estimate: each tick prices its tokens (from `tools/dashboard/usage.py`) at the Opus 4.x list prices (5 / 25 USD per million input / output, 6.25 cache write, 0.50 cache read) and records it with `record-cost`, at a prior of 0.1 point per USD (`--pct-per-usd 0.1`) **[to be validated]**; (b) stop and wait for a reading after every step. **Assumed:** (a), with the ratio kept on the safe side.
- **Recommendation:** read `/usage` when you wake up and write the percentage here; the next tick calibrates the ratio (`budget.py start --now <pct>`).
- **Blocked:** nothing.
- **Answer (Thomas, 2026-10-30, session):** `/usage` reads 31 %; the stop stays at 40 %. Ticks 14 and 15 recorded 98.3 USD for 3 points (28 % to 31 %), so the ratio is recalibrated to 0.031 point per USD (`budget.py start --weekly 9 --now 31 --pct-per-usd 0.031`). The prior of 0.1 overestimated about threefold. *Handled.*

### #75 · P3 Task 2 store: spec changes owed, and four review rounds

- **Covers:** [P3-M1 Task 2](../progress/W5/P3-M1.md#differences-from-the-plans-interface-cr-p3t2-08); [code review record](code/P3-t02.md); [P1 Task 2](../plans/P1-walking-skeleton.md#task-2-sqlite-store-and-its-discipline); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts); [architecture §7.2](../specs/architecture-plugins-and-packaging.md#72-infrastructure-per-deployment).
- **Context:** the review of the SQLite store decided rules in code that no spec states yet:
  - the parent walk (owner root or the user; not writable by group or others unless sticky);
  - the canonical path, resolved once;
  - the device and inode pins, re-checked on every connection;
  - the `$TMPDIR` base rule;
  - `autofs` refused, and fail closed on Linux when mountinfo is unreadable or unmatched;
  - the plan's interface: `mountinfo=` replaces `mounts=`, plus the preconditions of `open_db`.

  Extending the refused file system list (SEC-P3T2-04) is also owed; the list lives only in P1 Task 2 today. The review ran four rounds where `review-code` allows two before the step is `blocked`, so that two security majors (SEC-P3T2-09, SEC-P3T2-13) were fixed in the step.
- **Options and what was assumed:**
  - (a) the next `/apply-findings` pass writes these rules into dev-env §15.3 and architecture §7.2 (which takes the refused list), and updates P1 Task 2's interface. Rounds past two stay allowed while a security major is open, and the skill says so.
  - (b) the same spec changes, but keep the two-round limit strict: block the step and ask.

  **Assumed:** (a) for the spec changes. For the rounds, nothing changes until Thomas decides; the skill text is not edited.
- **Recommendation:** (a).
- **Blocked:** nothing; Task 2 merges with the rules in code and tests.
- **Answer (Thomas, 2026-10-30, session):** (a). The spec changes go to the next `/apply-findings`; `review-code` now allows rounds past two while a security blocker or major is open. The spec changes stay owed. *Partly handled.*

### #76 · Assumed: the spool reader's bounds and private directories

- **Covers:** [api §14.1](../specs/api-and-data-model.md#141-driven-runs-001); [P3-M1 Task 3](../progress/W5/P3-M1.md); [code review record](code/P3-t03.md); [P1 Task 9](../plans/P1-walking-skeleton.md#task-9-head-script-local-launcher-and-the-runner-loop).
- **Context:** the review of the spool reader (P3 Task 3) set bounds that no earlier decision fixes:
  - per read: 2 MiB of bytes and 5000 lines;
  - per launch: 1024 spool files, 16 384 directory entries looked at, 64 bad names remembered;
  - per event: 4096 values and depth 32 in `data`. A Snakemake event over this, such as the rule graph of a very large workflow or a gather rule with thousands of inputs, is dropped as `too_complex` **[to be validated against real large workflows]**.

  It also requires `.spectio` and `.spectio/events` to be private directories of the user (0700). Otherwise every read raises `PermissionError`, so the bridges and P1 Task 9 must create them so (follow-up).

  Process: the review ran a third round, on the minor fixes made after both reviewers approved. That is outside the two-round rule; the #75 exception covers only an open security blocker or major.
- **Options and what was assumed:**
  - (a) keep these bounds and the 0700 rule, and raise a bound when a real workflow hits it;
  - (b) larger bounds now (for example 8 MiB per read: on `35fb19e` the worker's worst-case test input, lines at the node cap, peaked at 177 MiB traced by `tracemalloc` with an 8 MiB budget, against 45 MiB at 2 MiB, as reported in its round-1 hand-back; the security reviewer's own probe on `bd206f6` peaked at 11.1 MiB, [record](code/P3-t03.md)).

  **Assumed:** (a). For the rounds: a review of minor fixes after approval counts as allowed, and is said in the record.
- **Recommendation:** (a). For the rounds, either allow one review of post-approval fixes in `review-code`, or have the orchestrator check minor fixes after approval without a review.
- **Blocked:** nothing.

### #77 · Assumed: an untagged Nextflow task is keyed by its task name

- **Covers:** [synthesis §2ter](../specs/synthesis.md#2ter-advanced-scenarios-what-each-engine-exposes-code-read-on-23102026); [api §7](../specs/api-and-data-model.md) `tasks`; [P1 Task 4](../plans/P1-walking-skeleton.md); review finding CR-P3T04-02.
- **Context:** synthesis §2ter keys a Nextflow task by process + tag **[to be validated]**. With no tag, every instance of one process (common for per-sample processes in user pipelines) collapses into one task, and their attempts collide on (task, launch, attempt 1): the second instance's events are dropped and `task_counts` undercounts. The T2 fixtures have one untagged instance per process, so they do not show it.
- **Options and what was assumed:**
  - (a) key an untagged task on process + Nextflow's task `name` (`PROC (n)`), stored in a new nullable `tasks.name` column (migration `0002`). That `name` stays the same across retries, and across a resume for the cross-launch task row of api §7, is **[to be validated]**; the index `n` may not be stable on resume.
  - (b) key on the task `hash` (stable across resume for a cached task, but it changes when the inputs change, and a retry keeps it **[to be validated]**).
  - (c) keep process + tag and accept the collapse.

  **Assumed:** (a) in P3 Task 4. The next `/apply-findings` pass records the key in synthesis §2ter and adds `tasks.name` to api §7. *(2026-10-30: P3 Task 4's docs wrote both instead, since P1's Process says the owning spec changes in the same PR.)*
- **Recommendation:** (a), checked against a resume of an untagged pipeline in the next engine spike.
- **Applied (2026-10-30, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a), in [synthesis §2ter](../specs/synthesis.md#2ter-advanced-scenarios-what-each-engine-exposes-code-read-on-23102026) and [api §7](../specs/api-and-data-model.md#7-database-schema) `tasks`, still marked assumed. The resume check stays open.
- **Blocked:** nothing.

### #78 · Assumed: the projector's rules, and a fifth review round

- **Covers:** [api §7](../specs/api-and-data-model.md#7-database-schema) (`runs.failure`, `launches`, `summary`), [§7.2](../specs/api-and-data-model.md#72-task-and-attempt-states), [§14.1](../specs/api-and-data-model.md#141-driven-runs-001); [P1 Task 4](../plans/P1-walking-skeleton.md#task-4-projector-run-state-and-nextflow-mapping); [P3-M1 Task 4](../progress/W5/P3-M1.md#task-4-projector-run-state-and-nextflow-mapping); [code review record](code/P3-t04.md).
- **Context:** the projector (P3 Task 4) decided five rules that no spec or earlier decision fixed. Its review also ran five rounds.
  1. **The culprit.** api §7 names "the attempt whose `errorAction` is `TERMINATE`", but not which one when there are several. The code blames the launch's first in `seq` order and keeps it in a new `launches.culprit_attempt_id`; with none, the class is `engine_fault`.
  2. **Classes of other failures.** A `FAILED` attempt with `TERMINATE` gets `tool_error`; with `RETRY` or `IGNORE` it gets no class until the classification of schedulers §3.5 (P1 Tasks 28–29).
  3. **`launches.head_state`.** The launcher's values are `starting`, `running`, `exited` and `unknown`; the engine's own end (`succeeded`, `failed`) is kept against a later head report (CR-P3T04-01).
  4. **`summary.tasks.total`.** `tasks_expected` when set, else the sum of `task_counts`; no `tasks_total` column. P1 Task 4's Interfaces line still names `tasks_total` and `counts` (CR-P3T04-07 (r1), CR-P3T04-06 (r3)), and Task 18 builds `summary` from them.
  5. **An event whose projection raises** is rolled back with its log row, logged with its traceback, and counted `projection_error`; the cursor moves past it (SEC-P3T04-02 (r2)). A database `OperationalError` instead rolls back the whole batch.

  Process: two fix rounds, approval in round 3, then one post-approval minor fix (`08ee6fb`) that regressed (round 4, a major), fixed (`0ce1726`) and reviewed again (round 5). `review-code` step 4 says "one more review" after approval; the `p3-task` workflow (`85a5a84`) allows a regression to be fixed and re-reviewed, up to three times.
- **Options and what was assumed:**
  - (a) keep the five rules as built, marked assumed in the specs; the P1 Task 4 Interfaces line changes in the next `/apply-findings` pass; `review-code` step 4 gets the workflow's wording;
  - (b) for rule 5, keep the event row and roll back only its projection. This breaks `projected_seq == last_seq` (P1 Assumption 11) and needs a marker for an event logged but not projected;
  - (c) for rule 1, blame the last `TERMINATE` failure, or list them all in `runs.failure`.

  **Assumed:** (a). For rule 5, the spool line is not lost: in 0.0.1 the database is an index rebuilt from the spool files (P1 Task 11), so the event stays in its source.
- **Recommendation:** (a).
- **Applied (2026-10-30, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a): rules 1 to 5 are in the specs above, marked assumed. Owed to the next `/apply-findings`: P1 Task 4's Interfaces line, and the wording of `review-code` step 4.
- **Blocked:** nothing. Task 18 should read api §7 `summary`, not the plan's names, until the plan changes.

### #79 · Assumed: run start and end times come from the engine, not from the ingest clock

- **Covers:** [api §7](../specs/api-and-data-model.md#7-database-schema) (`runs.started_at`, `runs.ended_at`), §8.2; P1 Tasks 4, 11 and 18. Found by the spike `first-look` (branch `spike/first-look`, `docs/research/2026-10-30-first-look-spike.md`).
- **Context:** the projector stamps `runs.started_at` and `ended_at` with the server clock, once per batch (`packages/spectio-server/src/spectio_server/projector/runs.py`). A run read in one batch shows a duration of 0 s although its events span minutes; a server restart or the boot rebuild (P1 Task 11) collapses durations the same way. No spec says which clock fills these columns.
- **Options:**
  - (a) the engine's event time (`onFlowBegin` / `onFlowComplete` `instant`, Snakemake record time), with the ingest time kept separately for staleness;
  - (b) the ingest clock, as built, and durations from the event log at read time;
  - (c) the head report's times (P1 Task 9).
- **Recommendation:** (a): it survives a rebuild and matches what the engine reports.
- **Assumed:** (a), applied in the next code change that touches the projector (follow-up FU-P3-04, for Task 5 or Task 18 at the latest), under the standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30).
- **Applied (2026-10-30, P3 Task 5, `2fb85fa`, `5b59f37`):** (a). `runs.started_at` and `ended_at` take the producer's `time`; only launch 1's begin sets `started_at` (CR-P3T05-02 (r2)). Written into [api §7](../specs/api-and-data-model.md#7-database-schema) `runs`, with the limits found in review: the time is bounded only to 1970–9999, and a head-report end mixes clocks ([#81](#81-assumed-the-snakemake-mapping-and-four-review-rounds) rule 5). FU-P3-04 is done.
- **Blocked:** nothing.

### #80 · Assumed: a visible slice earlier in the P1 order

- **Covers:** [P1 plan](../plans/P1-walking-skeleton.md) task order; [P2 §0](../plans/P2-execution.md).
- **Context:** on 2026-10-30 Thomas asked to see and check a working prototype as soon as possible. In the plan's order the first real screens come with Tasks 19–20, after the six "served safely" tasks 11–16.
- **Options:**
  - (a) after M1 (Tasks 5–7), build Tasks 8–9, then 11, 17, 18, 19 and 20 in a local-only mode (bind 127.0.0.1, no token link), then Tasks 12–16 before any release or any non-loopback bind; no task is dropped;
  - (b) keep the plan's order, and keep the throwaway `spike/first-look` demo for showing progress;
  - (c) (a), and also Task 10 (tmux) before the UI.
- **Recommendation:** (a): the screens come about six tasks earlier, and the security tasks still gate every release. It changes the order only, not the scope or the security posture of what ships.
- **Assumed:** (a), pending Thomas. Until it is applied in the plan, Tasks 5–7 run as planned (they come first in both orders).
- **Blocked:** nothing.

### #81 · Assumed: the Snakemake mapping, and four review rounds

- **Covers:** [api §7](../specs/api-and-data-model.md#7-database-schema) (`runs`, `launches.culprit_attempt_id`, `snakemake_jobs`), [§7.1](../specs/api-and-data-model.md#71-run-and-gate-state-machines), [§7.2](../specs/api-and-data-model.md#72-task-and-attempt-states), [§14.1](../specs/api-and-data-model.md#141-driven-runs-001); [P1](../plans/P1-walking-skeleton.md) Assumptions 15 and 16, Tasks 7, 9 and 10; [P3-M1 Task 5](../progress/W5/P3-M1.md#task-5-snakemake-mapping); [code review record](code/P3-t05.md).
- **Context:** the Snakemake mapping (P3 Task 5) decided rules that P1 Assumption 16 states otherwise, or that no spec fixed. Its review ran four rounds.
  1. **The attempt opens on `job_info`.** Snakemake 9.27.1 logs `job_started` before `job_info`, so `job_info` opens a `running` attempt (n + 1 after a failed one) and `job_started` is logged only. Assumption 16 says `job_started` gives `running` and opens n + 1.
  2. **Exit 0 succeeds.** Assumption 16 adds "and no `error` record arrived"; the T2 checkpoint capture has 2 `error` records for retried jobs and must succeed.
  3. **The culprit is the launch's last failed job,** replaced at each `job_error`, and `tool_error` only when its task's last attempt is still `failed`. api §7 says the first `TERMINATE` failure, set once; Snakemake has no `errorAction`. Known gap (CR-P3T05-02 (r1)): under `--keep-going`, job A fails for good, then job B fails and its retry succeeds; the culprit is B, whose task succeeded, so the class is `engine_fault` although A failed.
  4. **The head report.** A known Snakemake exit code wins over a `head_lost` or `engine_fault` failure; the runner must ingest the last spool batch before it applies the head report, or the last attempts end `aborted` in a `succeeded` run (CR-P3T05-06 (r2)). Assumption 15 does not apply to Snakemake.
  5. **Engine time** (#79, applied): unbounded except 1970–9999; anything that writes the spool can backdate a run or pin it first under `sort=-ended_at` (SEC-P3T05-02 (r2), SEC-P3T05-04 (r3)). `head_exit` and `_failure` read the run's events, not the launch's (`events` has no launch column), which matters once a run has a second launch (CR-P3T05-05 (r2), SEC-P3T05-03 (r2), CR-P3T05-06 (r3)).
  6. **`slurm_extra`** is dropped by a field validator of `snakemake.job_info` `resources`, not by the at-any-depth deny-list (CR-P3T05-03 (r1), CR-P3T05-07 (r3)). Folding it into the deny-list would also drop it at any depth and in every event: a wider rule, not a simplification.
  7. **Error texts** (SEC-P3T1-08, rest). Only the `Command '…'` form is hidden. Snakemake 9.27.1's `print_exception` ([`exceptions.py:172-186`](https://github.com/snakemake/snakemake/blob/v9.27.1/src/snakemake/exceptions.py#L172-L186)) logs the exception text: `format_error` puts `str(ex)` in it, and a `SyntaxError`'s source line ([`exceptions.py:20-26`](https://github.com/snakemake/snakemake/blob/v9.27.1/src/snakemake/exceptions.py#L20-L26)); any other exception gives its full traceback ([`exceptions.py:153`](https://github.com/snakemake/snakemake/blob/v9.27.1/src/snakemake/exceptions.py#L153)). All of it reaches `runs.failure.message`, up to 4096 characters (SEC-P3T05-02 (r3); read 2026-10-30 at tag `v9.27.1`, `f79d9eb`). The `job_info.reason` cut matches the English label of 9.27.1 only ([`jobs.py:1968-1970`](https://github.com/snakemake/snakemake/blob/v9.27.1/src/snakemake/jobs.py#L1968-L1970); SEC-P3T05-03 (r3)).

  Process: three fix rounds (`ff79703`, `5b59f37`, `0f9fcf9`) before both approved in round 4. The third answered a code-reviewer major about the docs, with no security major open; `review-code` step 4 and `.claude/workflows/p3-task.js` allow two fix rounds in that case, then block.
- **Options and what was assumed:**
  - (a) keep rules 1 to 6 as built, marked assumed in the specs, with P1 Assumptions 15 and 16 annotated; for rule 7, store only the first line of a `snakemake.error` `msg` (the exception name) when it is not the hidden `Command` form, and leave the full text in the spool file;
  - (b) as (a), but for rule 7 keep the deny-pattern and add patterns for the forms found;
  - (c) for rule 3, keep the first failed job whose task stays `failed` (closer to Nextflow's rule; needs a second pass at the head exit).
- **Recommendation:** (a): rules 1 to 6 match what Snakemake 9.27.1 sends and are tested; for rule 7 a deny-pattern cannot list every exception text, and the run page shows the field.
- **Applied (2026-10-30, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a) for rules 1 to 6, in the specs above. Rule 7's first-line cut is a code change: follow-up FU-P3-05, in the next change of `spectio_sdk.events` (P1 Task 7, the Snakemake logger plugin, at the latest). Also open: rule 3's gap, rule 5's bounds and launch scope (before a run can have a second launch), and a test that fails when a newer pinned Snakemake changes the `Params have changed` label.
- **Blocked:** nothing. P1 Tasks 9 and 10 must follow rule 4.

### #82 · Assumed: what nf-spectio sends, how it fails, and its Nextflow range

- **Covers:** [api §14.1](../specs/api-and-data-model.md#141-driven-runs-001) (`nextflow.onFlowComplete`, the writer), [api §7](../specs/api-and-data-model.md#7-database-schema) (`runs.failure`), [architecture §13.3](../specs/architecture-plugins-and-packaging.md#133-failure-semantics-and-heartbeat), [§13.4](../specs/architecture-plugins-and-packaging.md#134-supported-engine-versions); [P1 Task 6](../plans/P1-walking-skeleton.md#task-6-nf-spectio-writes-the-spool); [P3-M1 Task 6](../progress/W5/P3-M1.md#task-6-nf-spectio-writes-the-spool); [code review record](code/P3-t06.md).
- **Context:** `nf-spectio` (P3 Task 6) decided four rules that no spec fixed, or that a spec states otherwise. Its review approved in round 3, with these left as minors.
  1. **`errorMessage`.** When a task failed (`session.fault.task` is set), Nextflow fills `errorMessage` with that task's stderr, or its stdout ([`WorkflowMetadata.groovy:386-395`](https://github.com/nextflow-io/nextflow/blob/v26.10.4/modules/nextflow/src/main/groovy/nextflow/script/WorkflowMetadata.groovy#L386-L395), tag `v26.10.4`, `807ef3a`, read 2026-10-30; the same code at `v25.10.9` and `v25.04.8`). The bridge sends null then. Otherwise it sends Nextflow's own error, `session.error.message` (`:397-400`), cut at 4096 characters and not filtered: a workflow's `error()` text, a compile error, a validation message, which may quote parameter values or source lines **[to be validated]** (CR-P3T06-07 (r1), SEC-P3T06-05 (r2)). The redaction keys on one condition read from Nextflow's source, and fails open if a later Nextflow puts task output there another way (SEC-P3T06-01 (r1)).
  2. **A failed write does not rotate.** The writer truncates the file back to its last full line, logs the error, and keeps the file; it opens a new one only when the file is gone or the next line passes `ROTATE_BYTES`. This keeps a quota or a full disk from burning one file per event (CR-P3T06-01 (r1)). The cost: under a per-file limit (EFBIG: `ulimit -f`, a file system's maximum file size), every event after the limit is lost for the rest of the launch (CR-P3T06-05 (r2)).
  3. **Bounded memory and a bounded exit.** The queue holds 100 000 items, counted, not sized: about 0.5 GB of head heap at worst (an estimate, not measured; SEC-P3T06-04 (r2)). At JVM shutdown the hook waits 5 s to queue its stop and 10 s for the writer, then gives up with one stderr line; events still queued are lost and not counted (CR-P3T06-06 (r3)). A FIFO swapped in for `bridge.err` by a process of the same user, between its check and its open, can still hang the hook (SEC-P3T06-03 (r3)).
  4. **The Nextflow range.** `Plugin-Requires: >=25.04.0`, the floor P1 Task 6 asks for, with no upper bound. [architecture §13.4](../specs/architecture-plugins-and-packaging.md#134-supported-engine-versions) says the range equals the versions tested in CI, and CI runs 26.10.4 and 25.10.9 only; 25.04.8 was checked by hand (CR-P3T06-05 (r1), SEC-P3T06-01 (r1)). An upper bound would abort every launch on a newer Nextflow (`BasePlugin.groovy:52-53`, cited in §13.4).
- **Options and what was assumed:**
  - (a) keep the four rules as built, marked assumed in the specs. Rule 1: in 0.0.1 each user runs their own server, so a run's error text is shown only to the user who started the run ([dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), "One server per user"); revisit before a shared server. Rule 4: add Nextflow 25.04.8 to the `pipelines-synthetic.yml` matrix, so the floor is tested, and let the weekly `edge` job of §13.4 run the redaction test on newer releases;
  - (b) rule 1: send only the first line of Nextflow's own error, or never send `errorMessage` and leave the message empty;
  - (c) rule 4: set the range to the versions tested, `>=25.10.0,<=26.10.4`, and raise it with each pin;
  - (d) rule 3: bound the queue by an estimate of bytes (for example 64 MiB) instead of a count; bound the shutdown hook as a whole, `finish()` included.
- **Recommendation:** (a), with (d) in the change that makes the writes fd-relative (P1 Task 25). Rule 1's text is the user's own pipeline's message, in a server only they can open; rule 4's upper bound would turn every Nextflow upgrade into a failed launch.
- **Applied (2026-10-30, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a) in the specs above. The 25.04.8 matrix leg is a CI change, not made yet: follow-up FU-P3-11. Until it lands, §13.4's "equal to the versions tested in CI" does not hold for the floor.
- **Blocked:** nothing.

### #83 · Assumed: where `spectio.toml` lives, the first principal, and the 0700 rule of `spectio init`

- **Covers:** [architecture §7.3](../specs/architecture-plugins-and-packaging.md#73-python-bundle) (configuration layers, `spectio doctor`); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (Where data lives, req. 5); [api §7](../specs/api-and-data-model.md#7-database-schema) (`created_by`); [P1](../plans/P1-walking-skeleton.md) Assumptions 18 and 21, [Task 8](../plans/P1-walking-skeleton.md#task-8-spectio-init-and-spectio-doctor); [P3-M2 Task 8](../progress/W5/P3-M2.md#task-8-spectio-init-and-spectio-doctor); [code review record](code/P3-t08.md).
- **Context:** `spectio init` and `spectio doctor` (P3 Task 8) decided four rules that the specs state otherwise, or that no spec fixed. Its review approved in round 3, with these left as minors.
  1. **Where `spectio.toml` lives.** The code reads and writes `$SPECTIO_CONFIG`, else `~/.spectio/spectio.toml`, the data directory of dev-env §15.3 and P1 Assumption 21. Architecture §7.3 lists `$SPECTIO_CONFIG`, then `~/.config/spectio/`, then `/etc/spectio/`; the code reads neither of the last two. `--data-dir` does not move the file: `spectio init --data-dir /x` creates `~/.spectio` and `/x`, and records `data_dir = "/x"` in `~/.spectio/spectio.toml` (CR-P3T08-05 (r1)).
  2. **The first principal is the Unix user.** `init` creates one `user` principal, named from the password database for the uid, whose `created_by` is itself; no `system` principal exists. `store/schema.py:70-73` says `created_by` is nullable so that the first principal, `system`, can exist, and that rows Spectio writes itself name `system`; P1 Assumption 18 says one principal, the Unix user (CR-P3T08-02 (r1)).
  3. **The default database directory is never recorded.** `init` writes `db_dir` only when `--db-dir` (or `SPECTIO_DB_DIR`) gives it; the default `$TMPDIR/spectio-<uid>` is resolved again at each start, so the `mkdtemp` fallback of §15.3 still applies after a purge. P1 Task 8's `test_init_defaults_unattended` says the file records it (SEC-P3T08-01 (r1)). Which `mkdtemp` directory a start used is not recorded yet: the state file of P1 Task 11 (SEC-P3T08-07 (r2)).
  4. **0700, strictly, on two directories.** `init` refuses an existing data directory, and the directory that holds `spectio.toml`, unless it is a real directory (not a symlink) of this uid with no group or other bit; it never changes a mode. Req. 5 asks this of the data directory only. With `$SPECTIO_CONFIG` outside the data directory, a 0755 `~/.config/spectio`, or a 0755 home with `SPECTIO_CONFIG=~/spectio.toml`, is refused, and the message says `chmod 700 <path>`, which is wrong when the owner is the problem (CR-P3T08-04 (r3), SEC-P3T08-08 (r3)).
- **Options and what was assumed:**
  - (a) keep the four rules as built, marked assumed in the specs: architecture §7.3 gets a dated 0.0.1 note for rule 1, dev-env §15.3 a dated note for rules 3 and 4; rule 2 holds until follow-up FU-P3-03 adds the `system` principal;
  - (b) rule 1: read architecture §7.3's list (`$SPECTIO_CONFIG`, `~/.config/spectio/`, `/etc/spectio/`), and keep `~/.spectio/` for the state file and `observed/` only;
  - (c) rule 1: `<data_dir>/spectio.toml`, so `--data-dir` moves the file (then `spectio` needs `--data-dir` or `SPECTIO_DATA_DIR` on every command to find it);
  - (d) rule 2: `init` creates the `system` principal first and makes it the creator of the user principal and of the other rows, as the schema says;
  - (e) rule 4: the strict rule on the data directory only; a config directory outside it keeps the runs root's rule (this user's, not writable by group or others, no symlink).
- **Recommendation:** (a), with (d) in FU-P3-03, the next change of the store. Rule 1 matches dev-env §15.3, where the bridges look for `~/.spectio/` whatever the data directory, and one fixed place is what `spectio open` needs to run `init` unattended; architecture §7.3's list is for the packaged server, later. Rule 4 is the safer side: `spectio.toml` holds the engine commands that `doctor` and the head script run (SEC-P3T08-03), and only a custom `$SPECTIO_CONFIG` meets it.
- **Applied (2026-10-30, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a) in the specs above. The wording of rule 4's refusal (no `chmod` hint when the owner is wrong) is follow-up FU-P3-12.
- **Blocked:** nothing.

### #84 · Assumed: the private nf-spectio copy and the Snakemake concurrency of P3 Task 9

- **Covers:** [architecture §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal) (The plugin copy) and [§13.4](../specs/architecture-plugins-and-packaging.md#134-supported-engine-versions) (the logger on `PYTHONPATH`); [schedulers §3.1.1](../specs/schedulers-and-monitoring.md#311-local-launcher-detach-adopt-exit) (Detach, PID and exit files); [api §7](../specs/api-and-data-model.md#7-database-schema) (`launches.head_native_id`); [P1 Task 9](../plans/P1-walking-skeleton.md#task-9-head-script-local-launcher-and-the-runner-loop); [P3-M2 Task 9](../progress/W5/P3-M2.md#task-9-head-script-local-launcher-and-the-runner-loop); [code review record](code/P3-t09.md).
- **Context:** the head script, the local launcher and the runner loop (P3 Task 9) decided six rules. One changes what a spec states; four fill gaps no spec fixed; one is a spec rule that is not built. Its review approved in round 6.
  1. **The private nf-spectio copy.** Architecture §13.8 says an existing copy of the same version "is kept". Every Nextflow head loads it, so the code keeps it only when it is a real directory (not a symlink) of this user that group and others cannot write; otherwise `spectio init` warns, the launch fails with `launch_error`, and `spectio doctor` fails. A new copy is made private and renamed into place, in a plugins directory created 0700 when new; a relative `NXF_PLUGINS_DIR` or `NXF_HOME` is refused; the head exports `NXF_PLUGINS_DIR` after the login profile (SEC-P3T09-03 (r3), SEC-P3T09-06 (r4), CR-P3T09-R5-01).
  2. **Snakemake's concurrency.** Snakemake 9 refuses to run without `--cores` (local) or `--jobs` (other executors), checked by the reviewer on 9.27.1 (CR-P3T09-04 (r4)). With no workflow profile and none of `--cores`, `--jobs`, `-c`, `-j` in `engines.extra_args.snakemake`, the head passes `--cores all` on the local executor and `--jobs 100` on SLURM. 100 is Spectio's own cap (`SLURM_JOBS` in `headscript.py`), twice the synthetic profile's `jobs: 50`; whether sites' per-user limits (`MaxSubmitJobs`) want less is **[to be validated]**.
  3. **The local native ID.** `<pid>.<start time in clock ticks>`, not a bare PID, so a head that reuses an ended head's PID is never taken for it (SEC-P3T09-04 (r4)). No spec names the format; Task 10 chooses the tmux one (SEC-P3T09-R5-03).
  4. **The `PYTHONPATH` order.** `.spectio/pylib` first, then the login profile's own `PYTHONPATH`, which was lost before (CR-P3T09-05 (r4)). Architecture §13.4 says only "on `PYTHONPATH`".
  5. **`--default-resources` only without a profile.** `[slurm] partition` and `account` from `spectio.toml` reach Snakemake as `--default-resources` only when the launch has no workflow profile: on the command line it would replace the profile's whole `default-resources` (CR-P3T09-06 (r4)). With a profile, the profile must name them.
  6. **No `systemd-run --user --scope`.** Schedulers §3.1.1 (decided, inbox #35) starts local heads outside the server's cgroup with it where available; the launcher does not, and P1 Task 9 does not ask for it. Under a systemd unit with `KillMode=control-group`, a stop of `spectio serve` would kill the heads. Found by `doc-writer`, not by the reviewers.
- **Options and what was assumed:**
  - (a) keep rules 1 to 5 as built: rule 1 in a dated note of architecture §13.8, rules 2 to 5 written into the specs and P1 Task 9 at the next `/apply-findings` pass; rule 6 owned by P1 Task 11 (`spectio serve`), which decides how the server is started;
  - (b) rule 2: no default; a Snakemake launch without a profile or `--cores` / `--jobs` in `extra_args` fails with `launch_error` and a message that names the missing option;
  - (c) rule 2: a lower SLURM cap (for example 50, the synthetic profile's) until a site limit is known;
  - (d) rule 5: merge `[slurm]` into the profile's `default-resources` by reading its YAML (`config.yaml` or versioned files, list or mapping form);
  - (e) rule 6: a dated note in schedulers §3.1.1 that 0.0.1 leaves `systemd-run` out, and the start guide tells users not to run `spectio serve` under a systemd unit.
- **Recommendation:** (a). Rule 1 is the safer side: the copy runs code in every Nextflow run of the user. Rule 2 lets a plain launch run, as rna-seq-kallisto-sleuth's CI does with `--cores all` ([corpus note](../research/corpus-and-ci-2026-10-26.md)), and the user can override it in `extra_args` or a profile. Rules 3 to 5 fix review majors and change no spec statement. For rule 6, Task 11 is where the server's process tree is decided.
- **Applied (2026-10-30, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a). Rule 1 in [architecture §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal) ([decision log](../decisions/log.md#2026-10-30-the-nf-spectio-copy-must-be-private-written-into-architecture-138-p3-task-9-inbox-84)); rules 2 to 5 listed for `/apply-findings` on [P3-M2](../progress/W5/P3-M2.md#findings-and-open-questions), Task 9's open point 3; rule 6 in Task 9's open point 4, owner P1 Task 11.
- **Blocked:** nothing.

### #85 · Assumed: `spectio serve` in the local-only order, and what P3 Task 11 leaves to Tasks 10 and 12

- **Covers:** [P1 Task 11](../plans/P1-walking-skeleton.md#task-11-spectio-serve-bind-153-req-1-and-boot), Assumptions 9, 10 and 21; [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (req. 1, Where data lives, Server restart); [schedulers §3.1.1](../specs/schedulers-and-monitoring.md#311-local-launcher-detach-adopt-exit) (`systemd-run`); inbox [#80](#80-assumed-a-visible-slice-earlier-in-the-p1-order) (a) and [#84](#84-assumed-the-private-nf-spectio-copy-and-the-snakemake-concurrency-of-p3-task-9) rule 6.
- **Context:** Task 11 runs before Tasks 10 (tmux) and 12–16 (token link, sessions, server key), in the order of #80 (a). It decided these rules:
  1. **The runner uses the local launcher only.** On a SLURM environment `spectio serve` starts, rebuilds the index and serves, but does not start the runner loop; the log and the start text say the tmux launcher (P1 Task 10) is needed.
  2. **No `--detach`.** It is the tmux session `spectio-server`, so it is owned by Task 10.
  3. **No token link and no server key.** The start text prints `http://127.0.0.1:<port>/`, with the tunnel line on a SLURM environment, and a line saying sign-in comes with Task 12. The app serves one plain page with no data, and no OpenAPI docs; the server key is left to Task 12, which is its only user.
  4. **The bind address.** `[server] host` (or `SPECTIO_SERVER_HOST`) exists only so that another value is refused by name: anything but `127.0.0.1` exits 2 with "0.0.1 binds to 127.0.0.1 only"; `localhost` and `::` too. `spectio init` never writes `[server]`. uvicorn's proxy headers are off.
  5. **No rebuild completion mark.** Every boot adds the run directories the index lacks, each run with its launch in one transaction, so an interrupted rebuild is finished by the next boot. P1 Task 11 asks for a mark in the last transaction; it would add a table for no behaviour.
  6. **What a run directory becomes.** `launch-failed.json`: `failed` with its class. No `head.pid`: `cancelled` under a cancel marker, else `failed` `head_lost`. Otherwise `queued` (`cancelling` under a marker) with the local native ID read from `head.pid`; the runner adopts the head and replays the spool from offset 0. The parameters are stored as `run_inputs` kind `params`; the profiles are not stored. A run whose location is already a workflow of the other engine is skipped and counted (one `workflows` row per location, api §7). Caps: 1000 runs and 64 MiB of manifests per boot.
  7. **`systemd-run --user --scope` is not built** (#84 rule 6). Heads start with `setsid` only. 0.0.1 local mode runs `spectio serve` in a terminal, not under a systemd unit, and a login node often has no user manager for `systemd-run --user` to reach **[to be validated]**.
  8. **The state file** is `<data dir>/server.json` (`~/.spectio/` by default). One that names this node is replaced, since the lock was free; one that names another node is refused unless `--force`; it is removed at a clean stop only if it is still this server's.
- **Options and what was assumed:**
  - (a) keep rules 1 to 8 as built: dated notes in dev-env §15.3 (rules 3, 5, 8) and schedulers §3.1.1 (rule 7, option (e) of #84); Tasks 10 and 12 take `--detach`, the tmux runner and the server key;
  - (b) rule 1: refuse to start on a SLURM environment until Task 10;
  - (c) rule 5: add the completion mark of P1 Task 11 (a one-row table, a migration);
  - (d) rule 7: wrap the local head in `systemd-run --user --scope` where `systemctl --user` answers, else `setsid`.
- **Recommendation:** (a). Rule 1 keeps the index and the start text usable on a login node while nothing launches there; rule 5 is equivalent and smaller; rule 7 has no 0.0.1 case, since the server is not started under systemd. Before any data route (Tasks 17–18) is served on a shared login node, Task 12 must be merged: until then another user on the node can reach the loopback port.
- **Assumed (2026-10-30, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a), pending Thomas. Rules 3, 5, 6 and 8 in dated notes of [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), rule 7 in [schedulers §3.1.1](../specs/schedulers-and-monitoring.md#311-local-launcher-detach-adopt-exit) ([decision log](../decisions/log.md#2026-10-30-spectio-serve-in-the-local-only-order-written-into-dev-env-153-and-schedulers-311-p3-task-11-inbox-85)). One part of rule 6 differs from the spec: a run that never had a head gets class `head_lost`, not the spec's `launch_error`; the spec is kept and the code follows at follow-up FU-P3-15 ([P3-M3](../progress/W5/P3-M3.md#findings-and-open-questions), open point 2).
- **Blocked:** nothing.
- **Done (2026-11-08):** `spectio serve --detach`, which rule 2 gave to Task 10, is built as FU-P3-44: [inbox #118](#118-assumed-spectio-serve-detach-as-built-p3-fu-p3-44).

### #86 · Assumed: the 0.0.1 launch API, served in local mode only before sign-in

- **Covers:** [P1 Task 17](../plans/P1-walking-skeleton.md#task-17-launch-api), Assumption 2; [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) (note 2026-10-30) and [Imports are untrusted input](../specs/api-and-data-model.md#imports-are-untrusted-input); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 2 to 4 and 7; inbox [#80](#80-assumed-a-visible-slice-earlier-in-the-p1-order) (a) and [#85](#85-assumed-spectio-serve-in-the-local-only-order-and-what-p3-task-11-leaves-to-tasks-10-and-12); review records [P3-G2](code/P3-G2.md) (UX-G2-04, UX-G2-14), [P3-t09](code/P3-t09.md) (SEC-P3T09-R5-05, CR-P3T09-R5-03) and [P3-M3](../progress/W5/P3-M3.md#findings-and-open-questions) (SEC-P3T11-01 (r3), SEC-P3T11-07).
- **Context:** Task 17 runs in the local-only order of #80 (a), before Tasks 12 to 16 (token link, session, CSRF, Host allow-list). #85 says Task 12 must be merged before any data route is served on a shared login node: with no sign-in, every Unix user of the machine can reach `127.0.0.1:<port>`, inspect pipelines and launch runs under the server's account. Task 17 decided these rules:
  1. **The API is mounted only in local mode.** `create_app` includes the `/api/v1` routers only when the server's environment is of kind `local` (`spectio init --local`). On a SLURM environment every `/api/v1` path answers `404` with "The API is served in local mode only … until sign-in is built: P1 Tasks 12 to 16", and the start text says so. This narrows #85's rule (Task 12 before any data route on a shared login node), and overrides it for kind `local` only; #85's rule still holds for every other kind. **Residual risk:** kind `local` is a configuration value, not a property of the host: `spectio init --local` (which refuses only non-Linux) or `SPECTIO_EXECUTOR=local` sets it on a login node too. So, in local mode as well, the routers stay unmounted (the same 404, with the reason, and a start-text line) when the machine looks like a cluster node or a shared one: `SLURM_CONF` set, `/etc/slurm/slurm.conf` present, `sinfo` on `PATH`, or a process in `/proc` of another uid ≥ 1000 that has a user account (not 65534) (`spectio_server.app.shared_host`, SEC-P3T17-06). This check is best effort (a `/proc` mounted with `hidepid` hides other users' processes; a shared machine with no SLURM and no one else logged in passes it); only it, and then Task 12, keep the API off a shared machine. It is also a **snapshot taken once, at start**: a user who logs in after `spectio serve` has started finds the API on `127.0.0.1:<port>` with no sign-in, and can `POST /runs` with a local path from `curl`, which sends any `Origin` it likes; the threshold is a fixed uid 1000, not the host's `UID_MIN` (SEC-P3T17-07 (r4)). Local mode is meant for one person's machine. **Browser threat** ([#37](#37-browser-protection-for-the-token-less-loopback-api), [SR-091](R6-contract.md#sr-091-major-token-less-loopback-the-browser-threat-dns-rebinding-csrf-was-parked-with-the-login-node-question-but-it-applies-to-every-001-laptop); review records CR-P3T17-01, SEC-P3T17-01, SEC-P3T17-02): any web page the user opens could reach the API through DNS rebinding, or start a clone with a cross-site `GET` of inspect. So [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 4 (Host allow-list: `127.0.0.1`, `localhost`, `[::1]`, any port, else 400) and req. 7 (a write needs `Origin` equal to `http://<Host>`, else 403, and a body of type `application/json`, else 415) are enforced on every request now, by `spectio_server.api.browser`, before any route. Until the `SameSite=Strict` session of req. 3, the same check refuses with 403 any request with `Sec-Fetch-Site: cross-site` or `same-site`, or an `Origin` or `Referer` other than the loopback origin, so another site cannot start a fetch. This cross-site stand-in fails open for a `GET`: a browser that sends no `Sec-Fetch-Site`, a page with `referrerpolicy="no-referrer"`, or an `https` page (whose `Referer` to an `http` target is dropped) can still start a clone (SEC-P3T17-07 (r2)); writes are not affected, since they need `Origin`. Tasks 14 and 16 take `api/browser.py` over into their plan files (`auth/host.py`, `auth/writes.py`), so the checks keep one copy (CR-P3T17-06 (r2)). Only req. 2 and 3 (the session) wait for Tasks 12 to 16. **Follow-up:** a clone has no size cap yet (SEC-P3T17-02); one revision is one clone kept under `<data dir>/pipelines`.
  2. **No home-made sign-in.** The routes carry no auth of their own; the tests' `authed_client` is a plain `TestClient`, named so that Task 16 makes it sign in.
  3. **Errors** are `errors: [{field, message}]` with a dotted `field` (P1 Task 17), not the `{pointer, code, detail}` of api §4.1.
  4. **Git locations.** An `owner/repo` name (GitHub), or an `https://` or `ssh://` URL; no scp form (`git@host:path`), no credentials (an `ssh` user is allowed), no `%`, query or fragment, path parts that start with a letter, a digit or `_` (so `.` and `..` are refused); a revision is required for Git, and matches `[A-Za-z0-9_][A-Za-z0-9._/-]*` without `..`. A clone of a branch is kept: a branch that moved is not fetched again in 0.0.1. Inspect (a `GET`) fetches, as Load needs it to; a cross-site `GET` is refused (rule 1). Git runs with `GIT_TERMINAL_PROMPT=0`, `ssh -o BatchMode=yes` unless `GIT_SSH_COMMAND` is set, no terminal and a 300 s timeout; whether that keeps ssh from asking on the EMBL login nodes is **[to be validated]** (UX-G2-11). The rebuild applies the same location and revision rule to a Git run (SEC-P3T11-01 (r3)), except that a Git manifest with no revision is still accepted (CR-P3T17-05 (r1), FU-P3-15), and writes no runner command (SEC-P3T11-07, now tested).
  5. **Parameters.** Checked against `nextflow_schema.json` or `config.schema.yaml`, in the JSON Schema draft its `$schema` names, draft 7 when there is none; a schema inferred from `config/config.yaml` is not enforced. A schema that cannot be used is a `422` on `params`. Schema and config files are capped at 1 MiB; YAML aliases are refused; no `$ref` of a schema is retrieved, neither a file nor a URL (SEC-P3T17-04), and `nextflow.config` is tokenized in linear time (SEC-P3T17-03).
  6. **One engine per location.** A location already launched with the other engine is a `422` on `workflow.engine` (one `workflows` row per location, api §7; its engine is that of all its runs).
  7. **Snakemake.** Inspect and launch accept Snakemake pipelines; the runner fails such a launch `launch_error` until the logger plugin (P1 Task 7) is built.
  8. **Engine versions** come from `check_engine` through the login shell on each inspect, both engines (UX-G2-04), with no cache.
  9. **The run's `Location`** (`/api/v1/runs/{id}`) is served by Task 18.
  10. **The runner's side:** a launch stays in `active_launches` until its head is reported ended, also when its run has already ended (CR-P3T09-R5-03).
- **Options:**
  - (a) keep rules 1 to 10 until Tasks 12 to 16, then serve the API on every environment kind behind the session;
  - (b) rule 1: also refuse to serve the API in local mode while another uid has a session on the machine;
  - (c) rule 4: fetch a branch again at each launch (a moving branch), keyed by its commit;
  - (d) rule 1: repeat the shared-host check while the server runs (each tick of the runner loop), unmount the API when it turns true, and take the uid threshold from `UID_MIN` in `/etc/login.defs` ([login.defs(5)](https://man7.org/linux/man-pages/man5/login.defs.5.html)) (SEC-P3T17-07 (r4)).
- **Recommendation:** (a). It keeps the slice of #80 usable on one person's machine. Kind `local` can be configured on a login node; only the shared-host check of rule 1 (SEC-P3T17-06), and Task 12 once built, keep the API from being served there before sign-in. (b) is now partly built as that check (another user's process is one of its signals); it stays a best-effort check that Task 12 makes moot; (c) is a later feature (a revision pinned by commit is reproducible); (d) narrows the window of rule 1 but stays best effort, so it is worth its code only if Thomas keeps the session-less local API.
- **Reserved (security posture, [triage-policy](../playbooks/triage-policy.md#reserved-for-thomas-always-to-the-inbox)):** whether a local-mode API with no session may be served before Tasks 12 to 16 at all, given the residual risk of rule 1 (other Unix users of the machine). Not assumed: Thomas decides; rule 1 stays as built meanwhile.
- **Assumed (2026-10-30, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a) for rules 2 to 10, pending Thomas. Rule 3 and the endpoints are in the [api §5 note of 2026-10-30](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1). **Still open from #85:** Task 12 must be merged before the API is served on any environment that is not of kind `local`.
- **Blocked:** nothing.

### #87 · Assumed: the 0.0.1 read API, logs, cancel and stream, in the local-only order

- **Covers:** [P1 Task 18](../plans/P1-walking-skeleton.md#task-18-read-api-logs-and-cancel); [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) (note 2026-10-28), §5.1 (`:cancel`), §7 (`summary`, `run_stages`), §8.3 and §8.5 (the stream); [architecture §13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine); inbox [#80](#80-assumed-a-visible-slice-earlier-in-the-p1-order) (a) and [#86](#86-assumed-the-001-launch-api-served-in-local-mode-only-before-sign-in); follow-ups FU-P3-14, FU-P3-17 and FU-P3-19 ([P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions)).
- **Context:** Task 18 runs before sign-in (Tasks 12 to 16), as Task 17 did. It took these rules:
  1. **Same gate as Task 17.** The new routes are mounted only when `create_app`'s one `no_api` decision allows it (#86 rule 1), and every request passes `spectio_server.api.browser` (Host allow-list, cross-site refusal, write checks of dev-env §15.3 req. 4 and 7). `:cancel` is a write: it needs the loopback `Origin`.
  2. **The session tests.** `test_version_behind_session` and `test_stream_needs_session` keep their names and assert what holds today: on a machine that looks shared the route answers `404` with the `no_api` reason; a foreign `Host` is `400` and a cross-site request `403`. Each carries a `TODO(P1 Task 16)` that turns it into the plan's `401` test. `authed_client` stays the plain `TestClient` of Task 17.
  3. **`summary` follows api §7,** not the plan's names: `summary: {tasks: {done, total, failed, cached}, last_failure}`, with `total` = `tasks_expected` when set, else the sum of `task_counts` (no `tasks_total` column, #78); `done` counts `succeeded`, `cached` and `stored`. The run also carries `task_counts` (api §7 `runs`). Fields of api §7 that need stages or gates (`stages_total`, `open_gate`, …) wait for Tasks 27 and later.
  4. **`workflow.version`.** nf-spectio's start event carries no manifest version (the `onFlowCreate` allow-list is `nextflow`, `resume`, `workDir`, `runName`, `sessionId`: `spectio_sdk/events.py`), so the version is the one inspect read at launch (`manifest.version` of `nextflow.config`), kept in a new column `workflow_versions.version` (migration 0004; not in api §7). It is `null` for Snakemake (Task 7, the logger, is not built) and for a rebuilt run. `workflow.engine_version` is `runs.engine_version`, pinned from the start event (api §7), not `check_engine`'s value at launch, which the store does not keep.
  5. **`run_stages` and `tasks.stage_id`** are created now (migration 0004), without `gate_id` (no gates in 0.0.1), so `/stages` and `/processes` have their shape; Task 27 fills them.
  6. **`head`** is `null` until the launch has a native ID; `session` is that ID (the local launcher's), `node` the server's node, and `alive` means "not reported ended" (the runner's last report, not checked on each request).
  7. **The stream.** In-process: the writer thread hands each commit's changed runs and tasks to the stream, which only records them; one pump on the event loop sends one `spectio.run.delta` per changed run per second. Each client has a queue of 64 frames; a client that falls behind is dropped (its `EventSource` reconnects). At most 32 clients (`429 rate-limited`). No `id:` line and no `Last-Event-ID` replay in 0.0.1; `counts` is per process, as api §8.5 says.
  8. **Cancel** moves `queued` or `running` to `cancelling` and queues a `cancel` command (`.spectio/cancel` before any signal, Task 9); `paused` and `awaiting_review` do not occur in 0.0.1. A `cli-observed` run answers `422 not-in-this-version` (api §5.1 note of 2026-10-28).
  9. **Logs** are read through descriptors: the launch directory derived from the run ID must be private, and each part below it is opened with `O_NOFOLLOW`, so any symlink is `404 log-not-found`; this walk stands in for the plan's real-path check. The Snakemake engine log is the newest regular `.snakemake/log/*.log`.
  10. **New problem slugs** outside the api §4.1 catalogue: `413 request-too-large` (a write body over 1 MiB) and `411 length-required` (a chunked write), FU-P3-17.
  11. **IDs are monotonic** within the process (ULID monotonic mode), so the tasks of one transaction sort by ID in first-seen order.
  12. **Framework refusals** (added 2026-10-30 by the fix round, SEC-P3T18-04 (r1), recorded here for CR-P3T18-03 (r2)): a body that cannot be parsed is `422 validation-failed` on `body`, an unknown path `404 not-found`, and any other status with no api §4.1 slug, such as `405`, `type: about:blank` with the status phrase as title ([RFC 9457 §4.2.1](https://www.rfc-editor.org/rfc/rfc9457#section-4.2.1)), its headers kept. No new slug is invented for `405`.
  13. **Who cancelled** (added 2026-10-30, SEC-P3T18-01 (r1)): the `state_changed` event of `:cancel` has `source: api`, `actor_kind: person` and the first row of `principals`, the one principal of 0.0.1; the `cancel` command's `created_by` is the same. Task 16 replaces it with the session's principal.
- **Options:**
  - (a) keep rules 1 to 13; Task 16 turns the two tests into `401` tests; api §7 gains `workflow_versions.version` at the next `/apply-findings`;
  - (b) rule 4: send `workflow.manifest.version` from nf-spectio's `onFlowCreate` and read it from the start event, as P1 says (a bridge change, Task 6's code);
  - (c) rule 7: replay logged events after `Last-Event-ID` now.
- **Recommendation:** (a). (b) is the plan's source but changes the bridge and its allow-list for a value the launch already has; (c) needs `id:` frames over the event log, which the screens of Task 20 do not use (they refetch on reconnect).
- **Assumed (2026-10-30, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30) and inbox #80):** (a), pending Thomas. The reserved question of #86 (serving a session-less API at all) is unchanged and still Thomas's. The rules are written into the api notes of 2026-10-30 in [§4.1](../specs/api-and-data-model.md#41-wire-conventions) (rules 10, 12), [§5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) (Task 18) and [§8.3](../specs/api-and-data-model.md#83-live-streams-sse) (rule 7); §7 waits for `/apply-findings`.
- **Blocked:** nothing.

### #88 · Assumed: the 0.0.1 screens and launch form, in the local-only order

- **Covers:** [P1 Task 19](../plans/P1-walking-skeleton.md#task-19-ui-shell-and-launch-form); [P2 §10.6 G5](../plans/P2-execution.md#106-g5-tests-for-the-engine-buttons-and-the-git-source) (UI tests); [ui-spec §4.6](../specs/ui-spec.md#46-launch-and-relaunch) and §4.11; [architecture §6](../specs/architecture-plugins-and-packaging.md#6-code-layout); inbox [#80](#80-assumed-a-visible-slice-earlier-in-the-p1-order) (a), [#86](#86-assumed-the-001-launch-api-served-in-local-mode-only-before-sign-in) and [#87](#87-assumed-the-001-read-api-logs-cancel-and-stream-in-the-local-only-order); review record [P3-G2](code/P3-G2.md) (UX-G2-07, -08, -17); follow-up FU-P3-21 ([P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions)).
- **Context:** Task 19 runs before sign-in (Tasks 12 to 16), as Tasks 17 and 18 did. The plan serves `web/dist` at `/` "behind the session", which does not exist yet. It took these rules:
  1. **Same gate as the API.** `create_app` serves the screens only when its one `no_api` decision mounts the API (#86 rule 1); otherwise `/` keeps Task 11's plain page and gives the `no_api` reason. No home-made sign-in: `TODO(P1 Task 16)` in `app.py` moves the screens behind the session (`static.py` carries `TODO(P1 Task 21)` only; corrected by the docs commit, CR-P3T19-04). The browser checks of `spectio_server.api.browser` apply to every path, screens included.
  2. **Static files** (`spectio_server/static.py`): only `/`, `/runs`, `/launch` and `/runs/{run_id}` answer `index.html` (no other fallback); only `/assets/<name>` answers a file, one plain name with a known web type (`.js`, `.css`, `.svg`, `.png`, `.woff2`), opened with `O_NOFOLLOW` at each step and `O_NONBLOCK`, regular files only. `index.html` is `Cache-Control: no-cache`; assets are `public, max-age=31536000, immutable` (Vite hashes their names). Every answer has `X-Content-Type-Options: nosniff` and a CSP of `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`. **Styles allow `'unsafe-inline'`**: Mantine 7 writes its CSS variables in a `<style>` element and sets `style` attributes; no inline script is allowed.
  3. **A missing `web/dist`:** `/` says how to build it (`npm --prefix web ci && npm --prefix web run build`); the API is served as before. Until Task 21 ships the screens in the wheel, the server looks for `web/dist` beside the repository's `packages/` (`TODO(P1 Task 21)`).
  4. **Client and FU-P3-21.** `web/src/api.ts` is hand-written for the three routes Task 19 uses (`workflows:inspect`, `POST /runs`, `GET /version`), so the server's response models and a stable `info.version` are not needed here. FU-P3-21 moves on whole, owner P1 Task 20 (the next client of the read API). The OpenAPI snapshot loses the plain `/` page, now outside the schema.
  5. **Stack.** React 18.3.1, Mantine 7.17.8, TanStack Router 1.170.46 only (no TanStack Query until a screen needs a cache), Vite 7.3.7, Vitest 4.1.12, TypeScript 5.9.3, every version exact in `web/package.json`, `web/package-lock.json` committed. Vite 8 and Vitest 5 were a few days old; `@testing-library/jest-dom` 6.10.0 is deprecated upstream, so 6.9.1. npm 10 (Node 22) fails to resolve this tree; the lock was written with the pinned Node 24.22.1 (npm 11.19.1). CI job `web` in `ci.yml` (feeds `ci-ok`): `npm ci --ignore-scripts`, `npm test`, `npm run build`.
  6. **The form.** One Launch button, at the foot of the aside (on the phone, a bar pinned above the tab bar), not a second one in the page head as on the boards (UX-227: 0.0.1 shows less). It stays focusable when it cannot launch (`aria-disabled`, its reason beside it and in `aria-describedby`). Revision is shown only once the Pipeline field reads as a repository (UX-G2-08). Editing Pipeline or Revision aborts the inspect in flight and forgets the loaded pipeline. Profile is one choice. A parameter is sent only when set (a checkbox when it differs from its default); key/value rows send strings. A 422 field `params.<key>` with no field of that name, or any other unknown field, shows beside Launch.
  7. **Media.** `tools/media/shots.py` gains live shots (`live.js`, Playwright) taken from a running `spectio serve`; the page text gets the same hygiene check as the boards, without rewriting. The pipeline is copied to a path free of the forbidden terms of `fixtures.yaml`.
  8. **Left to others:** the tablet rail and the Paper shell, light and dark (G4); Home, the runs list and the run detail (Task 20; the routes show "This screen comes with P1 Task 20.").
- **Options:**
  - (a) keep rules 1 to 8 until Tasks 12 to 16, then serve the screens behind the session;
  - (b) rule 2: a CSP without `'unsafe-inline'` styles, by a nonce on Mantine's `<style>` element written into `index.html` per request (no inline `style` attributes, which Mantine's layout props use);
  - (c) rule 4: build FU-P3-21 now and generate `api.ts` from the snapshot.
- **Recommendation:** (a). (b) costs a templated `index.html` and a rewrite of every layout prop for a risk (style injection) that needs an HTML injection first, which React's escaping blocks; (c) is worth it once Task 20 adds the read routes.
- **Assumed (2026-10-30, standing rule, inbox #80):** (a), pending Thomas. The reserved question of #86 (serving a session-less API, and now the screens, at all) is unchanged and still Thomas's. Rules 1 to 3 are written into [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 17 and rule 6 into the [ui-spec §4.6 note of 2026-10-30](../specs/ui-spec.md#46-launch-and-relaunch); rule 5's stack is P1 Task 19's interface, for the next `/apply-findings`. Open from the review: follow-up FU-P3-22 ([P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions)).
- **Blocked:** nothing.

### #89 · Assumed: the Paper shell in `web/` (G4)

- **Covers:** [P2 §10.5 G4](../plans/P2-execution.md#105-g4-the-paper-shell-in-web); [ui-spec §7](../specs/ui-spec.md#7-consistency-with-depictio-reuse-plan) and [§4.11](../specs/ui-spec.md#411-phone-and-tablet); inbox [#88](#88-assumed-the-001-screens-and-launch-form-in-the-local-only-order) rule 8.
- **Context:** G4 rewrites Task 19's thin shell as the Paper shell in `web/src/shell/`, after the G1 boards. It took these rules:
  1. **Tokens.** `theme.ts` holds the scales and role tokens of `design/tokens/spectio-tokens.css` and emits them as `--sp-*` variables through Mantine's `cssVariablesResolver`, light and dark. A few roles are not in the tokens file and were added: `surface-bar`, `ok-*` and `down-*` (the succeeded and failed state colours, for server status), the section tints (light from the boards; dark as 14–16 % of the section colour), and `shadow`.
  2. **Scheme.** The default is `auto` (the system's scheme) until the reader presses the theme switch; the choice is kept in `localStorage` (`spectio-color-scheme`) by Mantine's manager, which wraps each access in try/catch. No inline script sets the scheme before the first paint (the CSP forbids it), so a dark choice can show light for one frame.
  3. **Theme toggle.** A native `<button role="switch" aria-checked>` named "Dark theme", as on the G1 boards.
  4. **Layout by `matchMedia`, not CSS alone.** Phone (< 768 px) renders the tab bar and no sidebar; tablet (768–1199 px) starts with the sidebar folded to the rail; the reader's own fold then wins until reload.
  5. **Fonts.** Inter and Outfit are named but not shipped: the CSP allows fonts from this origin only, and no font package was added; browsers without them fall back to `system-ui`.
  6. **Carried for Task 20:** `.sp-table [data-wide]` hides a column below 1100 px (UX-G3a-05: mark Started with it); `.sp-page-title` and `.sp-page-sub` wrap instead of an ellipsis (UX-G3a-06: the phone run title and state line). The phone top bar's title row and back chevron come with Task 20's run detail.
  7. **The server's node, desktop and tablet** *(added by the docs commit, CR-P3G4-04 r1)*. Task 19's top bar showed "server on <node>"; the Paper top bar does not, as on `LiteTopbar` (G1). The node is in the sidebar foot only. On the folded tablet rail that text is for screen readers only, so a sighted reader at 768–1199 px unfolds the sidebar to see it.
- **Options:** (a) keep rules 1 to 7; (b) self-host Inter and Outfit now (`@fontsource`, two pinned packages); (c) default to light instead of `auto`.
- **Recommendation:** (a). (b) is worth doing with Task 21's packaging; (c) ignores the reader's system setting.
- **Assumed (2026-10-30, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a), pending Thomas. Rules 1 to 5 and 7 are written into the [ui-spec §7 note of 2026-10-30](../specs/ui-spec.md#7-consistency-with-depictio-reuse-plan) by the docs commit. Open from the review: [P3-M4 · G4](../progress/W5/P3-M4.md#findings-and-open-questions).
- **Blocked:** nothing.

### #90 · Assumed: the 0.0.1 runs screens, Cancel and the Playwright smoke, in the local-only order

- **Covers:** [P1 Task 20](../plans/P1-walking-skeleton.md#task-20-runs-list-run-detail-cancel-and-the-playwright-smoke); [P2 §0](../plans/P2-execution.md); [ui-spec §3.1](../specs/ui-spec.md) words, §4.11 and §11 empty states; inbox [#80](#80-assumed-a-visible-slice-earlier-in-the-p1-order) (a), [#87](#87-assumed-the-001-read-api-logs-cancel-and-stream-in-the-local-only-order), [#88](#88-assumed-the-001-screens-and-launch-form-in-the-local-only-order) and [#89](#89-assumed-the-paper-shell-in-web-g4); follow-ups FU-P3-21, FU-P3-22 and FU-P3-23 ([P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions)).
- **Context:** Task 20 runs before sign-in (Tasks 12 to 16), as Tasks 17 to 19 did. Its smoke opens a token link, reuses it, and asks for data without the cookie; none of that exists yet. It took these rules:
  1. **Session tests wait.** In `tests/e2e/skeleton.spec.ts`, `a reused link shows the expired message` and `a request without the cookie shows the 401 page, not data` keep their names as `test.fixme` with `TODO(P1 Task 16)`. In their place the smoke checks what holds today: a foreign `Host` gets `400` and no data, and `/`, `/runs`, `/runs/{id}` and `/launch` carry the CSP, `Referrer-Policy: no-referrer` and `Cross-Origin-Opener-Policy: same-origin`. The SSE test runs without a cookie (and checks that none is sent).
  2. **The way in.** The launch test opens `/runs` directly (no link exchange) and its empty list is a route mock, because the desktop and phone projects share one server. `tests/e2e/serve-local.sh` runs `spectio init --local` in a fresh 0700 temporary directory and `spectio serve`, prints the address and that there is no sign-in link yet, builds `web/dist` when missing (`npm ci --ignore-scripts`), takes `--port`, and on Ctrl-C stops the server, then the heads still running under its runs root (`SIGTERM` to each head's process group, named only from a strictly parsed `head.pid`), and removes the directory only when no head is left (SEC-P3T20-01, SEC-P3T20-02; corrected by the docs commit).
  3. **Snakemake cancel waits for P1 Task 7.** Its logger plugin is not built, so a Snakemake run reports nothing; `cancel a running Snakemake run → Cancelled` is `test.fixme` with `TODO(P1 Task 7)`, and `cancel a running Nextflow run → Cancelled` stands in.
  4. **Engine tests and CI.** The tests that launch, cancel or follow a run are skipped unless `SPECTIO_E2E_ENGINES=1` (Nextflow on the server's PATH). CI job `e2e-local` in `ci.yml` runs them with `nf-core/setup-nextflow` at `NEXTFLOW_VERSION`; it is **not** in `ci-ok`'s needs until it has proven reliable on CI.
  5. **Live status.** One `EventSource` per browser tab (not per browser, as P1 Assumption 7 and the ui-spec §7 data line say: no `SharedWorker` yet; corrected by the docs commit); "live, updated N s ago" and "Reconnecting…" sit in each page's subtitle, not in the shell's sidebar foot, so the shell keeps one status (server reachable) and no live region announces every second. A frame refetches the list or the open run (at most once a second); the detail stops listening once the run is terminal.
  6. **Home's "Your pipelines"** lists the distinct locations of the last 50 runs as text; launching from one with the form prefilled waits for relaunch (ui-spec §4.6).
  7. **Crumbs and not-found.** The run crumb is the run's name from the API, "Run" before it loads, never URL text; any path the router does not know, `/runs/%E0` included, shows not-found inside the shell (this replaces G4's "shown as typed" crumb, R2 SEC-P3G4-02).
  8. **FU-P3-21, the minimum:** typed response models on every read route and on `:cancel`, `info.version` pinned to `API_VERSION = "0.0.1"`, a task cursor of one ID; `web/src/api.ts` stays hand-written, with a test that checks its sample objects against the snapshot's schemas. Generating the client from the snapshot moves on, owner P1 Task 21.
  9. **FU-P3-22:** the not-built text says `--ignore-scripts` (SEC-P3T19-02); the four screens and the assets answer `HEAD`; `shots.py` gains `app-home`, `app-runs`, `app-run-detail` and `app-run-detail-phone` (`live.js` now expands `$VARS` in the route too). SEC-P3T19-01 (finding `web/dist` with no owner check) moves to P1 Task 21. **FU-P3-23:** the jsdom `scrollTo` warning is stubbed in `web/src/test-setup.ts`.
- **Options:** (a) keep rules 1 to 9 until Tasks 7 and 12 to 16, then turn the three fixme tests on; (b) add `e2e-local` to `ci-ok` now; (c) put the live status in the shell, once.
- **Recommendation:** (a). (b) makes every PR wait on a Nextflow run whose CI timing is unmeasured; (c) needs a quiet status design first (ui-spec §4.11).
- **Assumed (2026-10-31, standing rule, inbox #80):** (a), pending Thomas. The reserved question of #86 (serving a session-less API and screens at all) is unchanged and still Thomas's. Rules 1 to 4 are written into [dev-env §6.1](../specs/dev-environment-and-testing.md#61-end-to-end-tests-testse2e) and [§11](../specs/dev-environment-and-testing.md#11-ci-workflows); rules 5 to 7 into the ui-spec notes of 2026-10-31 in [§4.2](../specs/ui-spec.md#42-overview), [§4.3](../specs/ui-spec.md#43-runs-table-and-rows) and [§4.4](../specs/ui-spec.md#44-run-detail); rule 8 into the [api §5 note of Task 18](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1); rule 9 into [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 17. Open from the review: follow-up FU-P3-24 ([P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions)).
- **Blocked:** nothing.

### #91 · Assumed: which mark a pipeline shows (no nf-core mark yet), and where the logos come from

- **Covers:** [UX-PAR-01](ui-parity-0.0.1.md#ux-par-01-major-no-engine-or-pipeline-mark-on-any-screen) and the audit's final table ("engine mark now; nf-core mark once a rule or field exists"); [ui-spec §4.3](../specs/ui-spec.md#43-runs-table-and-rows) UX-323; step P3-parA.
- **Context:** the Lite boards show the nf-core mark on nf-core pipelines and the Nextflow or Snakemake mark otherwise. The API has no field that says a pipeline is an nf-core one; the only hint is a `manifest.name` that starts with `nf-core/`, which any pipeline can declare. Step P3-parA took this rule:
  1. **No nf-core mark.** *(Superseded on 2026-10-31 by Thomas's answer (b) below; kept as the record of step P3-parA.)* Every screen shows the engine's mark (`web/src/shell/EngineMark.tsx`): Nextflow runs show the Nextflow mark, Snakemake runs the Snakemake mark, an unknown engine none. The name `nf-core/…` is never read to pick a mark.
  2. **The files.** `web/src/assets/logos/logo-nextflow.png` and `logo-snakemake.png` are byte copies of `docs/assets/logos/` (sha256 `11e4b3b9…` and `7c94acb8…`); the nf-core file is not copied into `web/`.
  3. **Provenance [to be validated].** The `tool-logos` entry of `docs/assets/media.yaml:112-119` says only "copied from the projects' official assets (Nextflow, nf-core, Snakemake, depictio)": no upstream URL or commit, no checksum, and no licence line per file. Which upstream file each PNG is, and under which terms the screens (not only the docs) may ship it, is unverified.
- **Options:** (a) keep rule 1 until the API carries a pipeline's origin (a field set by the server from the location or a registry, not by the manifest), then show the nf-core mark; (b) show the nf-core mark now when `manifest.name` starts with `nf-core/`; (c) drop the marks from the screens until the provenance is recorded.
- **Recommendation:** (a). (b) lets any pipeline claim a community's mark; (c) loses the board's main cue for a gap that is a record to complete, not a defect in the screens.
- **Question for Thomas:** may the screens show the nf-core mark, and on what signal (a manifest name, a known repository, a lab registry)? And can the logos' upstream source and terms be recorded in `media.yaml` (URL, commit, checksum) before the screens ship them in a release?
- **Assumed (2026-10-31, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a), pending Thomas. *Superseded for the mark by the answer below; the provenance part still holds.* The provenance stays [to be validated] until recorded. Rule 1 is written into the [ui-spec §4.3 note "UI parity A"](../specs/ui-spec.md#43-runs-table-and-rows) by the docs commit. Open from the review: CR-P3PARA-03, the Pipeline fact has no mark ([P3-M4](../progress/W5/P3-M4.md#findings-and-open-questions), follow-up FU-P3-25).
- **Blocked:** nothing.
- **Answer (Thomas, 2026-10-31):** (b), "je veux les logos, important". A pipeline whose manifest name, as the API serves it (`workflow.name`, inspect `name`), starts with `nf-core/` shows the nf-core mark; any other shows its engine's mark (Nextflow, Snakemake), and an unknown engine none. The engine's own places (the Engine fact, the Launch engine buttons) keep the engine's mark. The name stays a claim any fork or local copy can make: the mark is a visual cue, not proof of where a pipeline comes from, and it gates no permission (SEC-P3PARC-02, [review record](code/P3-parC.md)); a later multi-user version that wants proof needs the server-set origin of option (a). Applied in step P3-parC: `web/src/shell/EngineMark.tsx` (`markFor`, `PipelineMark`), on the runs list, Home, the run header tile, the Pipeline fact and the Launch Loaded card. `web/src/assets/logos/logo-nf-core.png` is a byte copy of `docs/assets/logos/logo-nf-core.png` (sha256 `4a3f0130bdc7a8c2c1fc2f6d8e5c88f4deab9e4aeedd18341f95fc6d5e74a176`; the two others: Nextflow `11e4b3b9e9cea025667086e0c909cdc97f9390bca5dfcab1ded8033503aad03a`, Snakemake `7c94acb894625abaeed053a53cf078aac5d28ca3cb6095c396a96043be45832c`). *Handled for the rule.*
- **Still open (separate item):** the provenance of the three files stays **[to be validated]**: `docs/assets/media.yaml` has no upstream URL, commit or checksum per logo, and no licence line saying the screens may ship them. It is to be recorded before a release ships the marks; it does not block the rule above. Written into the [ui-spec §4.3 note "UI parity C"](../specs/ui-spec.md#43-runs-table-and-rows) by the P3-parC docs commit.

### #93 · Assumed: the 0.0.1 stages as built (P3 Task 27)

- **Covers:** [P1 Task 27](../plans/P1-walking-skeleton.md#task-27-stages-declared-or-detected-above-the-processes-or-rules-list) and Assumption 6; [ui-spec §5.1.1](../specs/ui-spec.md#511-detected-stages), [checking-scenarios §12.7](../specs/checking-scenarios.md#127-overlays), [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) and [§7](../specs/api-and-data-model.md#7-database-schema); inbox [#68](#68-assumed-the-example-pipelines-and-detected-stages-named-after-the-code) (naming of detected stages, unchanged); the [review record](code/P3-t27.md).
- **Context:** the specs describe where stages come from, but not some things the code had to choose: the overlay key on Nextflow when `nf-spectio` sends no manifest, which directory a Git run is read from, the Snakemake order, the new API fields and table, and what happens when two overlays match. Step P3-t27 took these rules:
  1. **One freeze, one source.** A run's stages freeze once, at its first `onFlowBegin` or `workflow_started`, from the first source that applies: one matching lab overlay, else the workflow's own `spectio.yml`, else detection. A source that fails gives no stages, never a failed ingest.
  2. **The overlay key.** Nextflow: Spectio's workflow name (the `manifest.name` read at launch, else the directory's or repository's name) and `workflow_versions.version` (CR-P3T27-08). Snakemake: the pipeline directory's name, the repository's name for a Git copy.
  3. **The pipeline directory.** The launch command's `location` (a Git workflow's fetched copy); with no launch command, the local location, or the Git copy under `<data dir>/pipelines/` when it exists (CR-P3T27-03 r2, CR-P3T27-04 r3).
  4. **Snakemake order.** Include order, the main Snakefile's rules last; not the topological order of the start rule graph (CR-P3T27-07).
  5. **The listing.** `timeout --foreground 120` around `snakemake --list-rules`, stderr dropped, never blocking the run; a Cancel during it exits 143 before the engine.
  6. **API and store.** `summary.stage_mode` and `RunDetail.stages_note`; table `run_processes` (migration `0005`); the event `spectio.stages.frozen` (CR-P3T27-06 r2).
  7. **Two overlays match.** None applies, `stages_note` says so, and the workflow's own `spectio.yml` is not read either: the run gets detected stages (CR-P3T27-03 r1).
- **Options for rule 7:** (a) keep it: a conflict among the lab's overlays shows the neutral detected stages and the note; (b) apply the workflow's own `spectio.yml` when the overlays conflict, since §12.7 merges overlays over the author's file.
- **Recommendation:** (b), at the next change of `stages/freeze.py` (follow-up FU-P3-30). The author's file is a source the lab did not dispute, and (b) is a local change in `_declared`. (a) stays until then: it shows a note, loses no data and is easy to undo.
- **Assumed (2026-10-31, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 to 6 as built; rule 7 as built until FU-P3-30 applies (b). Rules 1 to 3 and 7 are written into the [checking-scenarios §12.7 note](../specs/checking-scenarios.md#127-overlays) of 2026-10-31, rules 4 and 5 into the [ui-spec §5.1.1 note](../specs/ui-spec.md#511-detected-stages), rule 6 into [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) and [§7](../specs/api-and-data-model.md#7-database-schema). P1 Task 27's interface is not edited: its differences are listed on [P3-M7](../progress/W5/P3-M7.md#differences-from-the-plans-interface-task-27).
- **Blocked:** nothing.

### #94 · Assumed: each job's files as built (P3 Task 28)

- **Covers:** [P1 Task 28](../plans/P1-walking-skeleton.md#task-28-each-jobs-files-and-the-work-directory); [architecture §13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine), [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) (note of 2026-10-28, Job files) and [§14.1](../specs/api-and-data-model.md#141-driven-runs-001), [dev-env §15.3 req. 13](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts), [checking-scenarios §11.1](../specs/checking-scenarios.md#111-how-files-reach-a-check); SEC-P3T27-03.
- **Context:** the specs say what is served and how it is checked, but not some things the code had to choose. Step P3-t28 took these rules:
  1. **Attempt `n`.** The attempt with that number in the task's latest launch that has one.
  2. **Range.** `Content-Range` counts the file's bytes while the body has escape sequences removed; for `.command.run`, the first 1 MiB is hidden whole and the range counts the hidden text. A range past the end is `422`.
  3. **The file pools.** Two, apart from the writer: the routes' pool of 4 threads and 16 waiting jobs, 5 s for a job file, a listing or a run log, then `503 runner-offline`; and the stage freeze's own pool of 2 threads and no waiting job, 10 s for its sources, then no stages with a note (SEC-P3T27-03, SEC-P3T28-06). A full pool refuses at once. A freeze that stalls holds the single writer thread for those 10 s, and its run keeps no stages: the freeze is not tried again. On the job file routes, `EIO` and `ESTALE` are `503 runner-offline` and any other file system error `404 log-not-found`, with a fixed text. *(Rule revised 2026-10-31 by the docs commit, CR-P3T28-04 r4: it described one pool.)*
  4. **Paths from events.** Kept only below a root of the run, by their text against the configured runs root (no `realpath`); others are counted `path_outside_run`, a bad job ID `bad_native_id`. Every directory of the walk must be the user's.
  5. **Snakemake's SLURM job.** A new spool type, `snakemake.slurm_submitted` (`jobid`, `external_jobid`, `log`), and `job_error.aux.external_jobid`; the logger plugin's side waits for P1 Task 7 (follow-up FU-P3-31).
  6. **The listing.** Also carries `task_id`, `attempt` and `native_id`; `mtime` is ISO 8601.
  7. **No link for a job file.** A Nextflow job file or a Snakemake log is never read through a symlink, not even one into the run's work directory (`422 file-not-allowed`; the listing says "Not served"). Only P1 Task 31's published results follow the link of checking-scenarios §11.1 (CR-P3T28-02 r2, CR-P3T28-03 r3).
  8. **Scheduler directives.** `.command.run` keeps its `#SBATCH`, `#PBS`, `#$` and `#BSUB` lines as they are, as P1 Task 28 planned (`test_req13_command_run_redacted`), so a value in `#SBATCH --export=ALL,TOKEN=…` (from `clusterOptions`) is served (SEC-P3T28-03 r3).
- **Options for rule 8:** (a) keep every directive line as it is (as built); (b) keep the directive and its flags, and hide the value of each `NAME=value` item of `--export=`, `-v` and `-env`.
- **Recommendation for rule 8:** (b), with the other redaction gaps of follow-up FU-P3-31: the line stays readable and the hiding fails closed, as req. 13 asks.
- **Options for rule 4:** (a) keep the text test: no link is followed to decide, but a site whose runs root is reached through a symlink may see Nextflow report the resolved path, and its work directories are then not stored; (b) compare against both the configured path and its `realpath`, taken once at start.
- **Recommendation:** (a) until `slurm-mini` (P1 Task 22) and the EMBL check show what Nextflow reports; then (b) if needed, a local change in `files.taskfiles.task_work_rel`.
- **Assumed (2026-10-31, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 to 7 as built, written into the notes of 2026-10-31 in api §5, §7 and §14.1, architecture §13.7 and dev-env §15.3 req. 13; rule 8 as built until FU-P3-31 applies (b). P1 Task 28's interface is not edited: its differences are listed on [P3-M8](../progress/W5/P3-M8.md#differences-from-the-plans-interface-task-28).
- **Blocked:** nothing.

### #95 · Assumed: the failure summary and resources as built (P3 Task 29)

- **Covers:** [P1 Task 29](../plans/P1-walking-skeleton.md#task-29-failure-summary-and-resources-per-job); [architecture §13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine), [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) (Run, Resources), [§7](../specs/api-and-data-model.md#7-database-schema) and [§14.1](../specs/api-and-data-model.md#141-driven-runs-001), [dev-env §15.3 req. 15](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts).
- **Context:** the specs say what the failure summary and the resources show, and how `sacct` is called, but not some things the code had to choose. Step P3-t29 took these rules:
  1. **The Snakemake message.** `job_error` gains `msg` (cut at 4096 characters), read by the projector and never written to the event log; its SLURM state and reason go to `attempts.scheduler` (migration `0007`).
  2. **Benchmarks at view time.** The rule's `benchmark:` file is read when the tasks page is served, in the file pool, not by the projector at job end, so the single writer never waits on the file system.
  3. **The `sacct` cache.** In the server's memory and `.spectio/sacct.json`, not in the database; a failed call is not repeated by the same process; Snakemake failures queue nothing, their usage comes from the cache when the resources asked for it. Only a row in an ended state is kept; a job `sacct` does not know yet, or not as ended, is asked again on the next view, at most 3 calls, then kept as `null` and shown `unavailable` (CR-P3T29-01 r1, CR-P3T29-03 r2).
  4. **New fields.** `scheduler.accounting` (`available`, `pending`, `unavailable`) and `attempt_n` on task items (it gives the Job files routes their `n`, CR-P3T28-05 r1).
  5. **Order and message.** Failures in the order their last attempts were created; `message` only on the culprit's attempt.
  6. **Units.** Snakemake `mem_mb` read as MiB, `runtime` as minutes **[to be validated]**.
  7. **`log_tail`.** Snakemake falls back from the SLURM job log to the rule's first log; `null` when the read does not answer within 5 s.
  8. **The job's own row** (added by the docs commit, SEC-P3T29-01 r1 and r2, SEC-P3T29-04 r3). `sacct` is called with `--user=<the server's uid>` and asked for `WorkDir`; a row is kept only when its `WorkDir`, after `normpath`, is the directory the job was launched from (Nextflow: the attempt's work directory; Snakemake: the launch directory). Any other row counts as no row, so after 3 calls the job reads `unavailable`. The comparison is on the text: if the runs root sits under a symlink and SLURM records the resolved path, a genuine row never matches (CR-P3T29-06 r3).
- **Options for rule 2:** (a) read at view time (as built); (b) read by the projector at job end, as P1 Task 29 planned, through a pool with a short timeout.
- **Recommendation for rule 2:** (a): the writer never touches a run's files, as req. 13 asks, and a benchmark written late is still found.
- **Options for rule 8:** (a) compare the text after `normpath`, failing closed to "unavailable" (as built); (b) as (a), and also accept the expected directory's `realpath`, resolved in the file pool when the job is queued; (c) no `WorkDir` check, `--user` only.
- **Recommendation for rule 8:** (a) until `slurm-mini` (P1 Task 22) shows what `WorkDir` holds, then (b) if a symlinked runs root gives no match. (c) would show another job's state for a local PID of the same user. In every option a mismatch is logged (FU-P3-32).
- **Assumed (2026-11-01, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 to 8 as built, written into the notes of 2026-11-01 in api §5, §7 and §14.1, architecture §13.7 and dev-env §15.3 req. 15 (rule 8: the note "the job's own row"). The logger plugin's side (`msg`, `threads`, `resources`, `benchmark`) waits for P1 Task 7 and the cluster check for P1 Task 22 (follow-up FU-P3-32).
- **Blocked:** nothing.

### #96 · Assumed: the run tools screens as built, and what waits for Tasks 30 and 31 (P3 Task 32)

- **Covers:** [P1 Task 32](../plans/P1-walking-skeleton.md#task-32-the-screens-job-files-failure-summary-results-resume-copy-and-resources); [ui-spec §4.4](../specs/ui-spec.md#44-run-detail) (the 0.0.1 run tools note of 2026-10-28) and [§4.6](../specs/ui-spec.md#46-launch-and-relaunch); [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1); `todo.md`'s two Launch items (Thomas, 2026-10-31, "avec 32").
- **Context:** step P3-t32 built the screens whose API exists, on the routes of P1 Tasks 28 and 29, plus the two Launch items. It took these rules:
  1. **Scope.** Built: the job files in the task sheet, the failure cards in "Why it failed", the resources columns and line, and the Launch checks. Not built: Resume, Copy to a new launch, the Copy menu's Command item, and results and reports (P1 Tasks 30 and 31). Their four Playwright tests are `test.fixme`. Also not built: the Tasks table's SLURM job and Exit columns and the Retried filter, since task items carry no job ID and no exit code.
  2. **One sheet.** The Files drawer is the task view of the UI parity D sheet (`DetailSheet.tsx`), not a separate `TaskFilesDrawer.tsx` as P1 planned. An Attempt select lists attempts 1 to `attempt_n`.
  3. **Two labels** (CR-P3T32-05 r1). An array task's job log reads ".command.log · missing", with the server's note, because the listing has no array state. A file of 1 MiB or less offers "Download", not "Download last 1 MiB".
  4. **The Name fact** (CR-P3T32-06 r1). The task view no longer lists Name; the sheet's title names the task.
  5. **Launch checks.** The schema's type, enum, `minimum`, `maximum` and `pattern` are checked in the browser. Number fields stay checked text inputs with a numeric keypad, not `type="number"`. "(required)" or "(optional)" is part of each label. A `pattern` runs unbounded on every render (SEC-P3T32-01).
  6. **`failures[].work_dir`.** A new field: the directory the same attempt's listing shows, for the card's Copy button.
- **Options for rule 3:** (a) as built; (b) the listing gains an array state, so the label can say "none for array tasks".
- **Recommendation for rule 3:** (a). The panel already says why, in the server's words, and (b) is an API change for one label.
- **Options for rule 4:** (a) as built, no Name fact; (b) restore Name, as the UI parity D note lists it.
- **Recommendation for rule 4:** (b), in FU-P3-33. Nothing asked for the removal, and it keeps the parity D note true.
- **Options for rule 5, the pattern:** (a) as built, run on every render; (b) run the pattern only when Launch is pressed; (c) run it in a Web Worker and give up after 100 ms, leaving that value to the server's check; (d) no pattern check in the browser.
- **Recommendation for rule 5:** (c), in FU-P3-33. The tab never freezes, and the user still gets the error for the patterns that answer in time. (b) still freezes the tab when Launch is pressed. (d) drops part of Thomas's request. The 100 ms bound is assumed **[to be validated]** against the patterns of the nf-core schemas.
- **Assumed (2026-11-01, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 to 6 as built, written into the notes of 2026-11-01 in ui-spec §4.4 and §4.6 and api §5. Rule 4 is (a) and rule 5 is (a) until FU-P3-33 applies the recommendations. P1 Task 32's interface is not edited: its differences are listed on [P3-M8](../progress/W5/P3-M8.md#differences-from-the-plans-interface-task-32).
- **Blocked:** nothing.

### #97 · Assumed: what the Snakemake logger plugin sends, how it fails, and its interface range (P3 Task 7)

- **Covers:** [P1 Task 7](../plans/P1-walking-skeleton.md#task-7-snakemake-logger-plugin-writes-the-spool); [api §14.1](../specs/api-and-data-model.md#141-driven-runs-001) ("The Snakemake writer", the `job_info` and `slurm_submitted` rows), [architecture §4](../specs/architecture-plugins-and-packaging.md#4-versioning-tests-scaffold-catalogue) and [§13.3](../specs/architecture-plugins-and-packaging.md#133-failure-semantics-and-heartbeat), [dev-env §1 and §11](../specs/dev-environment-and-testing.md#11-ci-workflows). Review record: [`P3-t7.md`](code/P3-t7.md).
- **Context:** step P3-t7 built `snakemake-logger-plugin-spectio`, the Snakemake bridge that writes the spool. The specs did not fix some things the code had to choose, and its interface range differs from architecture §4. It took these rules:
  1. **Range.** It declares `snakemake-interface-logger-plugins>=1.1.0,<3`, the range Snakemake 9.27.1 requires, not §4's `>=1.2,<3`. Its tests run the interface suite on 2.1.0 and load the plugin on 1.1.0. Only Snakemake 9.27.1 runs it.
  2. **What it sends.** Each event's builder reads only its allow-listed keys. `slurm_extra` and the `Params have changed` detail of `reason` are removed before the line is written (CR-P3T7-02). Strings are cut at 4096 characters, lists and maps at 512 items, and values deeper than 8 levels become text; these are new numbers. A line over 64 KiB is retried for `job_info` and `job_error` with `input` and `output` emptied, then dropped. An event without a required key is sent as `snakemake.log`.
  3. **Its files.** `events` must be a 0700 directory of the user, opened with no symlink, or nothing of the launch is written. Each file is an exclusive create at 0600. A failed create keeps its index (CR-P3T7-01), and a failed write is cut back. `bridge.err`, at most 100 lines, is checked as a regular file, but not for its owner or mode (SEC-P3T7-01).
  4. **`snakemake.slurm_submitted`** is read from the text of any record that has no event. Workflow code that logs the same text can forge a SLURM job ID and log path (SEC-P3T7-02). The projector drops a log path outside the launch directory and checks the job ID's form, but it keeps a forged ID that is well formed.
  5. **No bound of its own.** Writes run on Snakemake's `QueueListener` thread (an unbounded queue), and Snakemake waits for that thread at exit. A stalled shared file system therefore holds Snakemake's exit for as long as a write blocks (SEC-P3T7-04).
- **Options for rule 3, `bridge.err`:** (a) as built; (b) open it relative to the `.spectio` descriptor with `O_NOFOLLOW`, and write only when `fstat` shows a file of the user with no group or other bits and one link; otherwise use stderr, as for `events`.
- **Recommendation for rule 3:** (b), in FU-P3-34. It applies the check `events` already gets, in a few lines. In a driven run's 0700 run directory (req. 5), (a) is safe until then.
- **Options for rule 4:** (a) as built; (b) take the text only from the SLURM executor plugin's logger; whether the record carries the logger's name through Snakemake's queue is **[to be validated]**; (c) do not send `slurm_submitted`, and use only `job_error.aux.external_jobid`, which loses the SLURM ID and log of jobs that succeed.
- **Recommendation for rule 4:** (a) for 0.0.1, where the workflow's author and the server's user are the same person, so a forged ID only misleads that user's own run view. Revisit with (b) before any code cancels or queries a job by `native_id`.
- **Options for rule 5:** (a) as built; (b) a bounded queue in the plugin with one writer thread, and a time bound at `close` after which queued events are dropped and counted, as `nf-spectio` does.
- **Recommendation for rule 5:** (b), in FU-P3-34, before runs on a cluster's shared file system (P1 Task 22, `slurm-mini`). A stalled file system usually stalls the workflow's own outputs too, so (a) is acceptable for local runs until then.
- **Assumed (2026-11-01, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 to 5 as built, written into api §14.1 ("The Snakemake writer", two rows), a note of 2026-11-01 in architecture §4 and one in §13.3, and dev-env §1 and §11. Rules 3 and 5 stay (a), and rule 4 stays (a), until FU-P3-34 or a later task applies the recommendations. P1 Task 7's interface is not edited: its differences are listed on [P3-M1](../progress/W5/P3-M1.md#differences-from-the-plans-interface-task-7).
- **Blocked:** nothing.

### #98 · Assumed: the next P3 order after P3-parD (Tasks 30, 31, 32 part two, then 12 to 16)

- **Covers:** [P1 Tasks 30, 31 and 32](../plans/P1-walking-skeleton.md#task-30-resume-copy-to-a-new-launch-and-the-copy-actions) and the security tasks of [dev-env §15.3](../specs/dev-environment-and-testing.md) (P1 Tasks 12 to 16, P3-M3).
- **Context:** Thomas's order of 2026-10-31 (P3-parD, Tasks 27, 28, 29, 32, 7) is built; PRs #111 and #122 wait for his merge. Task 32 part two waits for Tasks 30 and 31 (inbox #96).
- **Options:** (a) Task 30 (it also closes CR-P3T09-11: `head.pid`, `head.exit`, `.spectio/cancel` and `launch-failed.json` scoped by `launch_n`), Task 31 (it closes SEC-P3T28-05 and FU-P3-31), Task 32 part two, then Tasks 12 → 13 → 14 → 15 → 16 before anything else; (b) the security tasks first; (c) wait for Thomas.
- **Recommendation:** (a). It finishes the run tools 0.0.1 shows, and the security tasks come before any shared deployment.
- **Assumed (2026-11-04, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a). Each task runs as the `p3-task` workflow; a PR that changes `.github/workflows/` waits for Thomas. Next follow-up number: FU-P3-35.
- **Blocked:** nothing.

### #99 · Assumed: Resume and Copy to a new launch as built (P3 Task 30)

- **Covers:** [P1 Task 30](../plans/P1-walking-skeleton.md#task-30-resume-copy-to-a-new-launch-and-the-copy-actions); [dev-env §15.3 req. 16](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts); [api §5 and §5.1](../specs/api-and-data-model.md#51-run-actions) (the notes of 2026-10-28); [api §7](../specs/api-and-data-model.md#7-database-schema); [architecture §13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine); CR-P3T09-11. Each rule is written into the as-built notes of 2026-11-04 in those sections; the review is [`code/P3-t30.md`](code/P3-t30.md).
- **Context:** step P3-t30 built Resume (`POST /runs/{id}:relaunch` with `{mode: "resume"}`), Copy to a new launch (`GET /runs/{id}:launch-template`) and the run detail's `command`, `parent_run_id`, `resumed_as` and `actions.resume`. It took these rules:
  1. **`.nextflow/` made 0700 by Spectio** (CR-P3T30-02 r1). The engine of a first launch runs under the inherited umask, which the login profile may change. Under umask 002 (the login default of distributions with user-private groups, RHEL among them **[to be validated]**), Nextflow's own `.nextflow/` came out 0775, so every Resume of that run was refused with `launch_dir_refused`. `write_launch_files` now makes `.nextflow/` 0700 in the engine's directory before a Nextflow head runs.
  2. **A Resume is a child run.** It has its own run directory and `.spectio/` (manifest, head script, head files, spool, Nextflow log), and its engine runs in the lineage root's launch and work directories (`runs.lineage_id`, the first run). A Resume of a Resume uses the root's, not its parent's. Every file the engine writes is read there: event paths, job files, failure tails, benchmarks, the `sacct` directory and the Snakemake engine log (CR-P3T30-01 r1).
  3. **The `.spectio/launch` owner file** (CR-P3T09-11). It holds the number of the launch that owns `head.pid`, `head.exit`, `cancel` and `launch-failed.json`; a newer launch removes an older one's files first, and a late command of an older launch is refused. It is read on the launch and cancel paths only: adoption, `prove` and the index rebuild do not read it (SEC-P3T30-07 r3). Dormant in 0.0.1: every run has launch 1 only, and a Resume is a new run.
  4. **The launch lock.** `.spectio-launch.lock` in the engine's directory, created with Bash `set -C` and holding the run ID. A head that finds it writes exit code 75 and runs no engine. A lock left by a killed head is removed by the runner after `prove` found its holder gone. `set -C` refuses only an existing regular file (SEC-P3T30-03 r1, hardening).
  5. **Each Snakemake run reads its own engine log** (CR-P3T30-03 r2, CR-P3T30-05 r3): the newest `.snakemake/log/*.log` last written between the run's creation and its head's exit, else its end, with 0.1 s of slack on both bounds; a terminal run with neither time has none (`404 log-not-found`). Known limit: a job the child reruns writes its per-job log at the same path, so the parent's failure tails then show the child's log.
  6. **What proves the directory free.** The parent's head is gone when it never wrote `head.pid` (the head now stops when it cannot write it, SEC-P3T30-03 r3), or wrote it on this host and boot and its PID is gone; the lock's holder the same way; and no process of this host has its working directory in the launch directory. Snakemake's `--unlock` runs on that proof. Another login node's processes are not seen (SEC-P3T30-04 r3).
  7. **What `code_loading` lists.** `workflow.location` when it is local; `params.custom_config_base`; and the two-word forms `-c FILE`, `-config FILE` (Nextflow) and `--configfile FILE`, `--configfiles FILE` (Snakemake) from `[engines] extra_args`. Not listed: the `--opt=value` form, later values of a multi-value option, Snakemake `--profile` and `--workflow-profile`, and files inside a listed directory (SEC-P3T30-05 and -06 r3). `writable_by_others` walks the path one part at a time, links included; a relative value is never checked.
  8. **What `command` shows.** `{argv, text}` built from the run's `launch` command and today's settings, so an `engine_cmd` or `extra_args` changed since is shown changed; `text` is `shlex.join(argv)`, with no working directory (CR-P3T30-05 r1); `engine_cmd` and `extra_args` are shown verbatim, credentials included (SEC-P3T30-05 r1). `null` for a `cli-observed` run and for a run with no `launch` command.
  9. **Which code a Resume runs.** The parent's location and revision are resolved again, so a branch or a moving tag gives its current commit (SEC-P3T30-07 r1).
  10. **Deferred, by the brief.** Step 4 on `slurm-mini` waits for P1 Task 22; the CSRF token of req. 7 waits for the session (P1 Task 16; the Origin check runs); the screens are P1 Task 32 part two. The Snakemake side is tested through the head script with a stub engine and through events written by the store's writer, with no real Snakemake run.
  11. **Profiles of a rebuilt run** (CR-P3T30-04 r2). A run with no `launch` command (rebuilt from its run directories) takes its profiles from `.spectio/run.json`. Resume is refused with `409 profiles_unknown` when that file cannot be read; `actions.resume` does not know this reason, and `:launch-template` then gives `profiles: []` (CR-P3T30-07 r3).
- **Options for rule 1:** (a) as built: Spectio makes `.nextflow/` 0700, and the req. 16 check stays as written; (b) inside the private launch directory (0700, req. 10), check only the owner and the type of `nextflow.config` and `.nextflow/`, not the group-write bit.
- **Recommendation for rule 1:** (a). Req. 16 stays as written, and the check still refuses a group-writable `nextflow.config`, which Spectio never writes. It relies on Nextflow keeping a `.nextflow/` that already exists rather than changing its mode **[to be validated]** against Nextflow's sources. A run launched before this change, with a 0775 `.nextflow/`, is still refused; none exists outside tests.
- **Options for rule 6, `--unlock`:** (a) as built: this host's `/proc`; (b) never `--unlock`: a Resume of a Snakemake run that left its lock asks the user to unlock by hand; (c) `--unlock` only when the head recorded the host and no Snakemake lock is newer than the parent head's exit.
- **Recommendation for rule 6:** (a) while 0.0.1 is local only (one user, `127.0.0.1`), then (c) in FU-P3-35 before any shared deployment. (b) makes every Resume after a cancel a manual step. Whether a stopped Snakemake always leaves its lock is still **[to be validated]** in spike T1 ([api §5.1](../specs/api-and-data-model.md#51-run-actions) note of 2026-10-28).
- **Options for rules 7 and 8:** (a) as built; (b) parse the engine options with the engines' own forms (`=` and several values, Snakemake profiles), walk a local location to a bounded depth, add `command.cwd`, and hide the values of known secret options and of `VAR=value` words in `engine_cmd`.
- **Recommendation for rules 7 and 8:** (b), in FU-P3-35, before the 0.0.1 release (P1 Task 21). Copy to a new launch exists to warn about code from elsewhere, and a copied command must not carry a secret to the clipboard.
- **Options for rule 9:** (a) as built: resolve again; (b) record the commit the parent ran and resume that commit.
- **Recommendation for rule 9:** (b), in FU-P3-35. A Resume should rerun the code that failed, with its cache; for a local location there is no commit, and (a) stays.
- **Assumed (2026-11-04, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 to 11 as built; rule 1 is (a), tested by `test_req16_nextflow_dir_private_under_umask_002`. Rules 6 to 9 stay (a) until FU-P3-35 applies the recommendations. P1 Task 30's interface is not edited: its differences are listed on [P3-M8](../progress/W5/P3-M8.md#differences-from-the-plans-interface-task-30). Next follow-up number: FU-P3-36.
- **Blocked:** nothing.

### #100 · Assumed: results and reports as built (P3 Task 31)

- **Covers:** [P1 Task 31](../plans/P1-walking-skeleton.md#task-31-results-and-reports); [dev-env §15.3 req. 13 and 14](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts); [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) (the note of 2026-10-28, Results); [ui-spec §4.4](../specs/ui-spec.md#44-run-detail) (LiteReportViewer); SEC-P3T28-05 and FU-P3-31, given to this task by [#98](#98-assumed-the-next-p3-order-after-p3-pard-tasks-30-31-32-part-two-then-12-to-16). Each rule is written into the as-built notes of 2026-11-04 in those sections; the review is [`code/P3-t31.md`](code/P3-t31.md).
- **Context:** step P3-t31 built `GET /runs/{id}/results`, `GET /runs/{id}/results/raw/{path}`, the run's `results_dir`, `GET /runs/{id}/logs?follow=true`, and the web report viewer `/runs/{id}/report`. It also hid the values of scheduler directives in `.command.run` (inbox #94 rule 8, option b). Seven review rounds; the last two fixed regressions of the directive hiding. It took these rules:
  1. **The results directory at launch.** Snakemake: the launch directory. Nextflow: `params.outdir`, else the schema's default, resolved against the launch directory and stored as text. Refused (stored `null`, results answer `404`): an `outdir` that holds the runs root or `$HOME`, lies in the runs root outside the launch directory, has a `..` part, an engine directory part, a dot part outside or below the launch directory, or a name rule 6 refuses; an absolute `outdir` also refuses a `.` part (CR-P3T31-09 r4: there is no reason for the difference). Nothing tells the user at launch (CR-P3T31-09 r3). A Resume child takes its parent's; a rebuilt run without `outdir` gets `null` (CR-P3T31-04 r2).
  2. **Whole files up to 1 GiB.** The raw route sends a whole file with its `Content-Length`, in reads of 1 MiB at most, each in the routes' file pool (4 threads, 16 waiting) with its 5 s wait; above 1 GiB, `413 file-too-large`. Req. 13 says "every read is a byte-capped tail (… 1 MiB at most …)", which fits job files, not a results download (SEC-P3T31-11 r2). Downloads are not limited in number, so large ones can fill the pool and the other file routes then answer `503` (SEC-P3T31-06 r1). Each chunk opens the file again by name, so a file replaced during a download is served spliced (CR-P3T31-08 r2).
  3. **Checked again when served, by inode.** A results directory outside the launch directory is opened by its path, must be the user's, and is refused when it is the runs root, `$HOME` or a folder above either, lies below the runs root, has a dot part on the kernel's path for it, or lies in `~/.nextflow`. A Nextflow home moved with `NXF_HOME` is not covered (SEC-P3T31-06 r3) **[to be validated]**. A server whose `$HOME` does not exist answers `404` for every such directory (CR-P3T31-07 r2).
  4. **Engine directories hidden.** `.spectio`, `.snakemake` and `.nextflow`, compared without case, are never listed, searched or served. When the results root is the launch directory (`outdir: '.'`), `.nextflow.log*` and `.spectio-launch.lock` are listed and served (SEC-P3T31-05 r3).
  5. **Published links.** A last-component link is followed only into a task directory of the run's work directory, `<2 hex>/<30 hex>/…`, never to a dot part (closes SEC-P3T28-05 r3). The link's own owner is not checked on the raw route, while the listing and the search hide another owner's link (SEC-P3T31-08 r2).
  6. **Names served.** Valid UTF-8, no C0, DEL or C1 control, no format or bidi character that `strip_escapes` removes. Others are hidden from listings and the search, still counted toward the caps, and refused by the raw route. Other format characters (U+00AD, the tag characters U+E0000–E007F, the variation selectors) are kept (SEC-P3T31-12 r2).
  7. **Listings.** One folder, the first 1000 entries read, hidden ones counted, folders first then by name.
  8. **The report search.** `.html` and `.htm`, breadth first to depth 4, 10,000 entries or 5 s; sorted after the search, MultiQC first, then by path, 50 kept. While the run is active, every listing searches again, sub-folders included (SEC-P3T31-09 r4). Once it has ended, its reports are kept in memory for at most 1000 runs, with no lock on eviction (CR-P3T31-09 r2), until the server restarts.
  9. **Headers.** `.html` and `.htm` with the sandbox CSP of req. 14; every other file, and any file with `?download=true`, an attachment with the CSP `sandbox; default-src 'none'`. A report opened at top level shows without the viewer's banner, still sandboxed (SEC-P3T31-07 r1).
  10. **The viewer.** `/runs/{id}/report?path=`. Every screen allows `frame-src 'self'` (CR-P3T31-02 r1). `path` is not checked, so `..` reaches another same-origin URL ending `.html` under this run's banner (SEC-P3T31-10 r4); the frame stays sandboxed. The "never asks you to paste a link" sentence is on the viewer only: the token link page is P1 Tasks 12 to 16.
  11. **Log follow streams.** `?follow=true`: the last 64 KiB, then each line appended, polled once a second, until the run ends; at most 4 open on the server (one session until sessions exist), a fifth `429 rate-limited`. At the end, at most 1 MiB more is sent (CR-P3T31-06 r1). The run log route now answers a gone launch directory with `410 log-cleaned`, while its docstring and the api §5 note of 2026-10-30 say `404` (CR-P3T31-10 r2).
  12. **Scheduler directives in `.command.run`** (inbox #94 rule 8, option b). In a `#SBATCH`, `#PBS`, `#$` or `#BSUB` line at column 0, the value of each `NAME=value` item of `--export`, `-v` and `-env` is hidden, attached or not; an option starts after any whitespace, a value ends at an ASCII space or tab, and a value with a quote or a backslash hides the rest of the line. An option inside the value before it is skipped, so a line is read in linear time (SEC-P3T31-11 r6). Still shown: an indented directive, `#MSUB` and `#flux:` lines, a list after a space (`--export= TOKEN=v`, `--export=A=1, TOKEN=v`), an item with no `=` after a value (`--export=TOKEN=a,s3cret`), `--comment=NAME=v`, and Grid Engine `-ac` and `-sc`. How each scheduler reads these forms is **[to be validated]**.
  13. **Other `.command.run` hiding.** Every word with an `=` outside `$(…)`, `${…}` and backquotes has its value hidden, wherever it stands; an escaped `\=` counts (CR-P3T31-05 r2); the word after `<<<` is data and is hidden (SEC-P3T31-08 r4). Not hidden: an `=` from ANSI-C quoting, `export T$'\x3d'v` (SEC-P3T31-07 r3), and the text after a here-document inside `$(…)` or backquotes, which puts the lexer out of step without failing closed (SEC-P3T31-06 r2). A Snakemake attempt keeps at most 32 log paths, SLURM log included (CR-P3T31-10 r1).
  14. **MultiQC renders only in part under the sandbox** (SEC-P3T31-09 r1). MultiQC 1.35 draws its sections and tables, then reads `localStorage`, which throws in an opaque origin: its "Loading report.." note stays and its toolbox does not start. The viewer's "Report blank?" line points to Download. Seen with the custom-content fixture in `tests/fixtures/results/`; the nf-core/rnaseq megatest report waits for P1 Task 22.
- **Options for rule 2:** (a) as built: whole files up to 1 GiB, req. 13 amended to say a results download is not a tail; (b) cap a results file at 1 MiB like a job file, and send larger ones only through Download from the runner (later); (c) as (a), plus a cap of 2 downloads at once and a pool of their own.
- **Recommendation for rule 2:** (c), in FU-P3-36. A MultiQC report is often over 1 MiB (the fixture is 2.1 MB unpacked), so (b) would break the viewer; a pool of their own keeps job-file reads answering.
- **Options for rule 14:** (a) as built: the sandbox stays, Download is the fallback; (b) add `allow-same-origin` for MultiQC; (c) serve reports from a separate origin, where `allow-same-origin` cannot reach the API.
- **Recommendation for rule 14:** (a) for 0.0.1. (b) lets a report call the API with the user's session, which req. 14 forbids. (c) needs a second host name and is a deployment change, after 0.0.1.
- **Options for rules 12 and 13:** (a) as built; (b) hide the whole of every directive line after its first option, and every line after a here-document inside `$(…)`.
- **Recommendation for rules 12 and 13:** (b), in FU-P3-36, before any shared deployment. It fails closed at the cost of showing less of the directive lines, and Nextflow's own `#SBATCH --export` form is already covered for 0.0.1 on SLURM.
- **Assumed (2026-11-04, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 to 14 as built; rules 2, 12, 13 and 14 stay (a) until FU-P3-36 applies the recommendations. P1 Task 31's interface is not edited: its differences are listed on [P3-M8](../progress/W5/P3-M8.md#differences-from-the-plans-interface-task-31). This PR changes `.github/workflows/ci.yml` (the e2e job also runs `report.spec.ts`), so by [#98](#98-assumed-the-next-p3-order-after-p3-pard-tasks-30-31-32-part-two-then-12-to-16) it waits for Thomas's merge. Next follow-up number: FU-P3-37.
- **Blocked:** nothing.

### #101 · Assumed: the CI line of Task 31 goes in its own PR

- **Covers:** the e2e job of `.github/workflows/ci.yml` (one line: also run `report.spec.ts`); [inbox #98](#98-assumed-the-next-p3-order-after-p3-pard-tasks-30-31-32-part-two-then-12-to-16).
- **Context:** the P3-t31 build changed that line. By #98, any PR that touches `.github/workflows/` waits for Thomas, so Task 31 and Task 32 part two, which builds on it, would have waited too.
- **Options:** (a) split: the Task 31 PR keeps `report.spec.ts` and drops the CI line; a one-line PR adds it and waits for Thomas; (b) the whole Task 31 PR waits for Thomas.
- **Recommendation:** (a). The test still runs locally in the gate. Until the one-line PR merges, CI does not run it.
- **Assumed (2026-11-04, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a).
- **Blocked:** the one-line CI PR, until Thomas merges it.

### #102 · Assumed: the report viewer stops MultiQC's scripts, and the UI and the shots say so

- **Covers:** the report viewer of P1 Task 31 ([inbox #100](#100-assumed-results-and-reports-as-built-p3-task-31) rule 14); the Results section's note (`web/src/runs/ResultsSection.tsx`); the `app-report-viewer` and `app-report-viewer-phone` shots (`tools/media/shots.py`); [P3-M8](../progress/W5/P3-M8.md#figures-and-media). Review finding CR-P3T32B-02 (P3-t32b, round 2).
- **Context:** the shots of P1 Task 32 part two show the MultiQC 1.35 fixture with its "Loading report.." banner still up, and their captions and the Results section ("their scripts run, but they cannot reach Spectio") read as if the report worked. It does not finish loading. Evidence (reviewer, 2026-11-04): the gunzipped fixture served with the exact `REPORT_CSP` of `packages/spectio-server/src/spectio_server/api/results.py` and loaded in an iframe with `sandbox="allow-scripts allow-downloads"` (headless Chromium, Playwright) threw `SecurityError: Failed to read the 'localStorage' property from 'Window': The document is sandboxed and lacks the 'allow-same-origin' flag`, then `ReferenceError: bootstrap is not defined`; "Loading report" was still in the frame body after 4 s. This is the cause #100 rule 14 already gives; the step had not carried it into its captions and UI text.
- **Options:** (a) as #100 rule 14 (a): keep the sandbox and accept that MultiQC's interactive parts (plots, toolbox) do not run; say so in the UI and the docs; Download is the fallback; (b) serve reports from a separate origin, with `allow-same-origin` there (#100 rule 14 (c)): a second host name, a deployment change.
- **Recommendation:** (a) for 0.0.1, (b) after it, as #100 rule 14 recommends. That the fixture has no plot, so "plots do not run" is read from the thrown errors, not seen, is **[to be validated]** with the nf-core/rnaseq megatest report (P1 Task 22).
- **Assumed (2026-11-04, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a). The Results section now says "MultiQC's scripts stop there: its tables show, its plots and toolbox do not. Download a report to see all of it."; the two shot captions say the scripts stop on `localStorage` and "Loading report.." stays. The shots themselves are kept: they show the viewer as it is.
- **Note (2026-11-04, fix round 3 of P3-t32b):** the note's MultiQC sentences now show only when a MultiQC report is listed (CR-P3T32B-04), and the last one reads "To see all of a report you trust, use Download in the viewer: the report then runs outside Spectio's sandbox." (SEC-P3T32B-04). The viewer's "Report blank?" line is unchanged: it sits under the "Untrusted report" banner. The `app-run-results` shots were retaken with this wording (CR-P3T32B-03).
- **Blocked:** nothing.

### #103 · Assumed: a third fix round for P3-t32b

- **Covers:** step P3-t32b (P1 Task 32 part two); `review-code` step 4 (two fix rounds, then `blocked`).
- **Context:** after two fix rounds, `code-reviewer` still asked for changes. The one open major is CR-P3T32B-03: the `app-run-results` and `app-run-results-phone` shots predate the fix to the Results section's note, so they show the old wording. The minors CR-P3T32B-04 and SEC-P3T32B-02 and -04 are defects in this step's own code. Security approved both rounds. Fix round 1 started `spectio serve` as the demo account `alice` and set the node name to `login1` for the live shots, as the P3-M8 screenshot method says. It put the node name back to `vm` and stopped the server; nothing left the container.
- **Options:** (a) one more fix round on the open findings, then the usual post-approval and docs steps; (b) leave the step `blocked` until Thomas looks.
- **Recommendation:** (a). The major is mechanical: retake four shots and look at them. Option (a) can be undone: the PR is reviewed like any other.
- **Assumed (2026-11-04, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a), once. A fourth round is not assumed: if round 3 does not approve, the step stays `blocked`.
- **Blocked:** nothing while (a) holds.

### #104 · Assumed: the run tools screens as built, part two (P3 Task 32 part two)

- **Covers:** [P1 Task 32](../plans/P1-walking-skeleton.md#task-32-the-screens-job-files-failure-summary-results-resume-copy-and-resources) part two; [ui-spec §4.4](../specs/ui-spec.md#44-run-detail) (the 0.0.1 run tools note: Header actions, Resume, Results and reports, Copy to a new launch); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 14, 16 and 17. Each rule is written into the as-built notes of 2026-11-04, part two, in those sections; the review is [`code/P3-t32b.md`](code/P3-t32b.md).
- **Context:** step P3-t32b built the screens on the API of P1 Tasks 30 and 31: Resume and its dialog, Copy to a new launch, Copy's Command item, the lineage facts, the Summary's Results and reports, the results browser and the client's check of a result path. Five review rounds; a third fix round was assumed by [#103](#103-assumed-a-third-fix-round-for-p3-t32b). It took these rules:
  1. **Resume's words.** As the ui-spec note says, with a word for each of the eight reasons. `running` reads "The run's head is still running. Resume when it has ended.", not the run tools note's "The run is still running.", which cannot occur on an ended run.
  2. **Copy to a new launch reloads the pipeline.** The form's fields come from today's schema, not the run's. A key no field takes is listed and not sent; only the first profile is kept.
  3. **Results and reports.** "written at the end of the run" and "No MultiQC report: the run failed before it" show only for an `nf-core/` pipeline. A run with no `results_dir` gets the sentence for a refused or missing `outdir` (closes CR-P3T31-09 r3).
  4. **The results browser** prints only the folder the server answered for (SEC-P3T32B-01 r2).
  5. **The banner after another pipeline is loaded** (CR-P3T32B-02 and SEC-P3T32B-01 r1, open). Options: (a) as built, the banner and the `outdir` warning stay; (b) clear them when the Pipeline or Revision field changes or another pipeline loads.
  6. **"Writable by others"** (SEC-P3T32B-02 r1, SEC-P3T32B-03 r2, open). Options: (a) as built, a plain suffix on the banner's list item; (b) a warning in the style of the `outdir` note, "Warning: <field> is writable by others: another user can change the code this run loads.", on the banner item and under the field, and repeated beside Launch and in the phone's pinned bar.
  7. **The engine hint on a copied form** reads "Guessed from …" (CR-P3T32B-04 r1, open). No option to choose: it should name the run the engine came from.
  8. **The boards** LiteRunDetail, MLiteRunDetail and LiteReportViewer still say reports' scripts run (CR-P3T32B-05 r3, open). Options: (a) leave the boards as they are and let the ui-spec note win; (b) update the boards' wording to the screen's.
  9. **Which `path` the client asks for.** The C0, DEL and C1 controls and the server's `FORMAT_CHARS`, one constant on each side, compared by a pytest (SEC-P3T32B-05 r4). U+00AD, U+180E and the tag characters pass on both sides (SEC-P3T32B-06 r5), as in [#100](#100-assumed-results-and-reports-as-built-p3-task-31) rule 6.
  10. **The shots' text check** does not read the report's frame (SEC-P3T32B-01 r3, open). Options: (a) as built, the frame is checked by hand; (b) `page_text.js` also dumps the text of every frame, through Playwright's frame list.
- **Recommendation:** rules 1 to 4, 7 and 9 as built (rule 7 fixed in FU-P3-37). (b) for rules 5, 6, 8 and 10, in FU-P3-37, before the 0.0.1 release (P1 Task 21). Rule 6 (b) is what req. 16 asks for. The 0.0.1 server serves one user on their own machine, so the risk until then is low, but a shared deployment must not ship with (a).
- **Assumed (2026-11-04, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 to 10 as built; rules 5, 6, 8 and 10 stay (a) until FU-P3-37 applies (b). P1 Task 32's interface is not edited: its differences are listed on [P3-M8](../progress/W5/P3-M8.md#differences-from-the-plans-interface-task-32-part-two). Next follow-up number: FU-P3-38.
- **Blocked:** nothing.

### #105 · Assumed: the token link as built (P3 Task 12)

- **Covers:** [P1 Task 12](../plans/P1-walking-skeleton.md#task-12-token-link-secrets-and-sessions-153-req-2) and Assumptions 8 and 9; [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) "Access", req. 2, 8 and 9; [api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), note 2026-11-06.
- **Context:** step P3-t12 built the server key, the ticket and session stores, the bootstrap page, the exchange, `auth/links`, the session middleware and `spectio login --print-link`. Choices the plan left open:
  1. **The cookie** is `spectio_session`, `HttpOnly`, `SameSite=Strict`, `Path=/`, until P1 Task 13 adds the Host port to its name.
  2. **The sign-in routes are mounted on every server**, a SLURM environment or a shared machine included; the rest of the API stays local-only until P1 Task 16 (inbox #86). A first link is printed at every start.
  3. **The `--json` line** is `spectio-ticket-v1 {"ticket": "<43 chars>"}`: one line, the sentinel, a space, the JSON (Assumption 9 says one line).
  4. **No proxy.** `spectio login --print-link` ignores `http_proxy` and the like, so the server key never leaves the loopback.
  5. **"Spectio never asks you to paste a link."** is on the bootstrap page and in the start text (req. 14). `spectio login --print-link` prints the link alone, so that it can be piped.
  6. **Live captures** (`tools/media/live.js`, `SPECTIO_URL`) now meet the 401 of a signed-out browser: they need to open a link first (follow-up FU-P3-38).
  7. **The signed-out test client** is the module-local `anon` fixture of `test_req2_secrets.py`. The plan (M3 intro) has Task 12's conftest provide `client` with no session; `client` stays the shared-host client with the API unmounted, and `authed_client` the signed-in one. Found by `code-reviewer` (CR-P3T12-03 (r1)).
- **Recommendation:** rules 1 to 5 and 7 as built; FU-P3-38 before the next live capture.
- **Assumed (2026-11-06, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 to 7 as built. Next follow-up number: FU-P3-40.
- **Blocked:** nothing.

### #106 · Assumed: the session cookie as built (P3 Task 13)

- **Covers:** [P1 Task 13](../plans/P1-walking-skeleton.md#task-13-session-cookie-153-req-3); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 3, note 2026-11-06.
- **Context:** step P3-t13 named the session cookie after the `Host` port, as Jupyter names its login cookie. Choices the plan left open:
  1. **The name** is `spectio_session_<port>`, the port being the ASCII digits after the last colon of `Host`. A cookie of another port is not read. `HttpOnly`, `SameSite=Strict`, `Path=/`, no `Domain`, as before.
  2. **A `Host` with no port** (or with something other than ASCII digits after its last colon) gives `spectio_session_80`, https included. A browser leaves a default port out of `Host`, so the server cannot tell http:80 from https:443. Options: (a) as built; the two share a name, which matters only behind a reverse proxy that 0.0.1 does not ship; (b) name 443 apart by the scheme, which the server learns only from a trusted proxy header; uvicorn's proxy headers are off in 0.0.1 (req. 1) (CR-P3T13-02 r2).
  3. **Two readings of `Host`.** `api/browser.py::_name` (req. 4) takes the text before the first colon and checks no port; `cookie_name` takes the text after the last colon. Odd values such as `localhost:1:2` pass the allow-list and get a cookie name no browser would ask for. Nothing is exploitable (SEC-P3T13-01 r1). Options: (a) as built until Task 14; (b) Task 14's `auth/host.py` parses `Host` once, for the allow-list and the cookie name (FU-P3-40).
- **Recommendation:** rules 1 and 2 as built (a); (b) for rule 3, in FU-P3-40 with P1 Task 14.
- **Assumed (2026-11-06, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 and 2 as built; rule 3 stays (a) until Task 14. Next follow-up number: FU-P3-41.
- **Update (2026-11-06, P3 Task 14):** rule 3 was built as (b): `auth/host.py` parses `Host` once, for the allow-list and the cookie name ([inbox #107](#107-assumed-the-host-allow-list-as-built-p3-task-14)).
- **Blocked:** nothing.

### #107 · Assumed: the Host allow-list as built (P3 Task 14)

- **Covers:** [P1 Task 14](../plans/P1-walking-skeleton.md#task-14-host-allow-list-153-req-4); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 4, note 2026-11-06; closes rule 3 of [inbox #106](#106-assumed-the-session-cookie-as-built-p3-task-13) and SEC-P3T13-01.
- **Context:** step P3-t14 moved the Host check out of `api/browser.py` into `auth/host.py`, which parses `Host` once. Choices the plan left open:
  1. **The refusal code** stays `400` with `/problems/host-not-allowed`. The plan allows 421 or 400; the note of 2026-10-30 already says 400. Options: (a) 400 as built; (b) 421 Misdirected Request.
  2. **The order.** The allow-list runs first, before `api.browser` and the session check, and on the four session-exempt routes. `api.browser` still runs before the session check; Task 16's plan text puts the write check after it, and that move is left to Task 16.
  3. **Port syntax.** Up to five ASCII digits, at most 65535; an empty port counts as no port. A port is taken as written, so `127.0.0.1:08080` is accepted and gives the cookie `spectio_session_08080`, a second spelling of the port in the cookie name (SEC-P3T14-02). A browser normalises the port before it sends it, so it never sends this. Options: (a) as built; (b) refuse a leading zero and port 0 in `parse`, one line.
  4. **Scope.** The middleware is `@app.middleware("http")`, which Starlette passes any other scope through. No WebSocket route exists; a future one needs its own Host check (SEC-P3T14-01). Option: (a) as built, with a test that fails when a WebSocket route is added without one, in FU-P3-41.
- **Recommendation:** rules 1 and 2 as built; (b) for rule 3, in FU-P3-41; (a) for rule 4, with its test.
- **Assumed (2026-11-06, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 and 2 as built; rule 3 stays (a) until FU-P3-41; rule 4 (a). Next follow-up number: FU-P3-42.
- **Blocked:** nothing.

### #108 · Assumed: the file modes as built (P3 Task 15)

- **Covers:** [P1 Task 15](../plans/P1-walking-skeleton.md#task-15-file-modes-153-req-5); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 5, note 2026-11-06.
- **Context:** step P3-t15 added `spectio.fsmodes` and the `spectio.toml` check. Choices the plan left open:
  1. **A loose data directory.** The plan says `secure_dir` "tightens it" and its test comment says "0755 -> 0700, with a warning". [Inbox #83](#83-assumed-where-spectiotoml-lives-the-first-principal-and-the-0700-rule-of-spectio-init) rule 1 and the Task 8 note say refuse and change nothing. Options: (a) refuse, naming the owner and the mode, as built; (b) `chmod 700` it and warn. The plan text is stale (CR-P3T15-03).
  2. **The state file lock.** The first `server.json` is written whole under a temporary name and linked into place with `link(2)`, which fails if the name exists. Req. 5 asks for a temporary name and a rename, and `O_EXCL` on the final name cannot give both. Whether hard links work on the EMBL shared home is **[to be validated]**; if not, `spectio serve` stops with the OS error at the state file (CR-P3T15-04, SEC-P3T15-03). Options: (a) as built; (b) `O_EXCL` on a lock name next to the state file, then the rename.
  3. **`spectio.toml`.** It is refused unless it is a regular file of the user that group and others cannot write, under a directory (and a symlink target's directory) owned by the user or root and not writable by group or others. Only the file and one directory are checked, not every parent, and the check is by name (CR-P3T15-01, SEC-P3T15-01). Options: (a) as built; (b) open the file once, `fstat` the descriptor and parse that descriptor, with the parents walked as `checked_db_dir` does.
  4. **A state file that names this node** is still replaced without a PID check (CR-P3T11-03). A liveness test would refuse a start whenever a PID is reused, after a reboot for example. Options: (a) as built, in FU-P3-42; (b) compare the process start time or command line with the record, which needs a new field in `server.json`.
  5. **Directories made by the plugin unpack.** `unpack_nf_spectio` creates the missing parents of `$NXF_PLUGINS_DIR` with the default mode (0777 under umask 000, 0775 under 002), and Nextflow loads plugins from them (CR-P3T15-05, SEC-P3T15-05). Pre-existing. Options: (a) leave, in FU-P3-42; (b) create each parent 0700, or refuse a plugins directory that others can write.
- **Recommendation:** (a) for rules 1 and 2; (b) for rule 3, in FU-P3-42; (b) for rule 4 only after Thomas picks the field; (b) for rule 5, in FU-P3-42.
- **Assumed (2026-11-06, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 and 2 as built (a); rules 3, 4 and 5 stay (a) until FU-P3-42. Next follow-up number: FU-P3-43.
- **Blocked:** nothing.

### #109 · Assumed: writes need Origin and JSON, as built (P3 Task 16)

- **Covers:** [P1 Task 16](../plans/P1-walking-skeleton.md#task-16-writes-need-origin-and-json-153-req-7); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 7, note 2026-11-06; inbox [#87](#87-assumed-the-001-read-api-logs-cancel-and-stream-in-the-local-only-order) rule 13, [#99](#99-assumed-resume-and-copy-to-a-new-launch-as-built-p3-task-30) rule 10 and [#107](#107-assumed-the-host-allow-list-as-built-p3-task-14) rule 2.
- **Context:** step P3-t16 moved the write checks into `auth/writes.py`. Choices the plan left open:
  1. **The order.** Host allow-list, cross-site check (`api.browser`), session, write checks. So a signed-out write gets `401`; it gets `403` only when it also carries a foreign `Origin` or `Sec-Fetch-Site` (CR-P3T16-02). The plan text said the write check "runs after the host and session checks". Options: (a) as built; (b) move the cross-site check after the session too, which makes every signed-out request `401` but lets a signed-out cross-site `GET` reach the session check first.
  2. **The "token" of req. 7 is the session cookie.** There is no separate CSRF token in 0.0.1. The plan's `test_req16_relaunch_origin_csrf` says "no CSRF token → 403"; it was built as "no session cookie → 401" (CR-P3T16-05, SEC-P3T16-01). [`authentication-and-access.md`](../specs/authentication-and-access.md) still names a CSRF token on writes for the later modes. Not exploitable today: an exact `Origin`, JSON-only bodies, no CORS and a `SameSite=Strict` `HttpOnly` cookie together block cross-site form posts. Options: (a) as built, the contract reworded; (b) add a per-session CSRF header now.
  3. **The 403 slug** for a write without the right `Origin` stays `cross-site`, as in the note of 2026-10-30. Options: (a) as built; (b) a slug of its own, such as `origin-required`.
  4. **One check, two places.** The foreign-`Origin` branch of `auth.writes` repeats the test of `api.browser` and never runs (CR-P3T16-01, SEC-P3T16-02). Options: (a) keep both until FU-P3-43; (b) delete the branch, and let `api.browser` own the foreign `Origin`; (c) keep it and test it with `api.browser` removed from the app.
  5. **The API stays unmounted on SLURM and shared hosts.** `NO_API` still says "until sign-in is complete: P1 Tasks 13 to 16", which is now false (CR-P3T16-04, SEC-P3T16-03). Mounting the API there changes the security posture of [#86](#86-assumed-the-001-launch-api-served-in-local-mode-only-before-sign-in) rule 1 and [#85](#85-assumed-spectio-serve-in-the-local-only-order-and-what-p3-task-11-leaves-to-tasks-10-and-12). Options: (a) keep it unmounted and reword the text; (b) mount it where the session and the checks of req. 2 to 7 hold.
  6. **Sign-in leftovers** stay open as FU-P3-43: the first principal in `cancel.py:47` (sessions carry no principal in 0.0.1, so #87 rule 13 cannot be met), the two `test.fixme` tests in `tests/e2e/skeleton.spec.ts`, the `TODO(P1 Task 16)` in `test_web.py`, the stale text of `app.py`, `serve.py` and `tests/api/conftest.py`, the overlap of `test_req4_req7_browser.py` with `test_req7_writes.py` (FU-P3-41), and the `http`-only scope of the middleware (SEC-P3T16-04).
- **Recommendation:** (a) for rules 1, 2 and 3; (a) for rule 4, then (b) in FU-P3-43; (a) for rule 5; rule 6 as FU-P3-43.
- **Assumed (2026-11-06, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 to 4 as built (a); rule 6 as FU-P3-43. Next follow-up number: FU-P3-44.
- **Blocked:** rule 5 is a security-posture default, reserved for Thomas ([triage-policy](../playbooks/triage-policy.md#reserved-for-thomas-always-to-the-inbox)). Nothing changes meanwhile: the API stays unmounted on SLURM and shared hosts, which is the safe side.
- **Answered (Thomas, 2026-11-07):** rule 5 (a). The API stays unmounted on SLURM and shared hosts, and the `NO_API` text is reworded so that it no longer names Tasks 13 to 16 (in the next build task). Option (b) is reconsidered after the by-hand check on a real login node (W6).
- **Done (P3-t25, 2026-11-07):** rule 5 (a). The API stays unmounted on SLURM and shared hosts; `NO_API` in `packages/spectio-server/src/spectio_server/app.py` now says the API is served only in local mode (`spectio init --local`), on a machine only the user uses, because on a shared host other users could reach its port. It names no task, and the SLURM start text of `serve.py` now shows the same `NO_API` (CR-P3T25-04).
- **Decided (Thomas, 2026-11-08, in the session):** rule 5 is revisited after the [audit of a real login node](../research/2026-11-08-embl-login-node-audit.md): "même avec MVP & 0.0.1 on devrait avoir système simple de verrouillage d'emblée". On SLURM and shared hosts, the API and the screens are served **only behind a Unix socket in a `0700` directory, never on a TCP port**; the session stays as a second barrier. Until that is built they stay unmounted, as today. Evidence: one network namespace on the node, so `127.0.0.1` is not a per-user boundary; an SSH tunnel to a Unix socket works there; unmounted, a signed-in cluster user gets a short text and no screens. Before release: a second-account test, and `spectio serve` on a socket. Building it is a task of its own.
- **Done (P3-fu72, 2026-11-08, FU-P3-72, on `autopilot/P3-fu72`):** on a SLURM environment, and in local mode on a host `shared_host()` calls shared, `spectio serve` listens only on `spectio.sock` in its `0700` database directory and serves the API and the screens there; on TCP `create_app` still never mounts them on such a host. It refuses a directory that is not `0700` and the user's, a socket path over 107 bytes, and a socket a server answers on; it replaces a stale one. `server.json` records the socket; `spectio login --print-link`, `serve --detach` and `spectio open` use it; the start text gives `ssh -N -L 127.0.0.1:<port>:<socket> <user>@<node>`. Owner: [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 1, note 2026-11-08; [decision log](../decisions/log.md#2026-11-08-on-slurm-and-shared-hosts-the-api-is-served-only-on-a-unix-socket-inbox-109-rule-5-thomas). Still **[to be validated]**, in Thomas's local session on login1: a second account refused at `connect`, `spectio serve` itself on a socket there, survival after a full logout. Left open: FU-P3-75 ([Progress](../progress/W5/P3-M5.md#fu-p3-72-spectio-serve-on-a-unix-socket)).

### #110 · Assumed: the tmux launcher as built (P3 Task 10)

- **Covers:** [P1 Task 10](../plans/P1-walking-skeleton.md#task-10-tmux-launcher-on-the-login-node); [schedulers §3.1.1](../specs/schedulers-and-monitoring.md#311-local-launcher-detach-adopt-exit) tmux launcher, note 2026-11-07; [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 11, note 2026-11-07; inbox [#85](#85-assumed-spectio-serve-in-the-local-only-order-and-what-p3-task-11-leaves-to-tasks-10-and-12) rule 2.
- **Context:** step P3-t10 built `TmuxLauncher`. Choices the plan left open, or that depart from it:
  1. **A start tmux did not confirm is killed.** If `new-session` times out (10 s) or exits 0 with output that is not a pane, `submit` runs a best-effort `kill-session -t =spectio-<run_id>` and fails the run with `launch_error`. A non-zero exit kills nothing. It assumes that a session found under the run's name after a timeout is the one just started, because a duplicate fails fast. A slow server breaks that: an older launch's session of the same run could be killed, with no PID, start-time or boot check (SEC-P3T10-01 (r2)). Options: (a) as built; (b) kill only a session whose pane PID is not in any `head.pid` and whose start time is after the call began; (c) record the pane ID first with `new-session -P` on a separate call.
  2. **The kill can fail with the server that did not answer.** It is then logged, the run ends failed, and a late session may still start an engine that nothing watches. The lock and the duplicate-session refusal stop a second head (SEC-P3T10-02 (r2)). Options: (a) as built; (b) at the next boot, list `spectio-*` sessions and adopt or kill each one that no launch row names.
  3. **tmux version.** The code never runs `tmux -V`. The tests ran on tmux 3.4. How older tmux (2.x) treats several arguments, and when `=` exact matching arrived, is **[to be validated]** against the tmux CHANGES file; the version on the EMBL login nodes is unknown (CR-P3T10-02 (r1), SEC-P3T10-03 (r2)). Options: (a) as built, with a `tmux -V` line in `spectio doctor` once the floor is known, in FU-P3-45; (b) refuse a tmux below a floor now (the floor is not known).
  4. **`spectio serve --detach` is not built.** [Inbox #85](#85-assumed-spectio-serve-in-the-local-only-order-and-what-p3-task-11-leaves-to-tasks-10-and-12) rule 2 gave it to Task 10. It needs the `spectio-server` session and the rule that the link prints in the calling terminal, never in the pane (req. 11). Options: (a) FU-P3-44, a task of its own; (b) build it in Task 10's PR.
  5. **Open minors of the review, FU-P3-45.** Native ID forms after a rebuild (SEC-P3T10-02 (r1)); a head with an unreachable pane after a restart is never signalled (CR-P3T10-05 (r1)); `-c` expanded as a format by tmux (SEC-P3T10-01 (r1)); the start text prints `tmux attach -t spectio-<run ID>` without `=` (CR-P3T10-03 (r2)); the stale text in `web/src/runs/RunsPage.tsx:32` (CR-P3T10-04 (r2)); test fixes (CR-P3T10-03, -04 and -07 (r1), CR-P3T10-05 and -06 (r2)).
- **Recommendation:** (a) for rules 1 to 3; rule 2 (b) and rule 1 (b) in FU-P3-45; (a) for rule 4, as FU-P3-44; rule 5 as FU-P3-45.
- **Assumed (2026-11-07, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 to 3 as built (a); rule 4 (a), FU-P3-44; rule 5 as FU-P3-45. Next follow-up number: FU-P3-46.
- **Blocked:** nothing.
- **Done (2026-11-08):** rule 4, FU-P3-44: [inbox #118](#118-assumed-spectio-serve-detach-as-built-p3-fu-p3-44).

### #111 · Assumed: one wheel with the UI and both bridges, as built (P3 Task 21)

- **Covers:** [P1 Task 21](../plans/P1-walking-skeleton.md#task-21-one-wheel-with-the-ui-and-both-bridges); [architecture §7.3](../specs/architecture-plugins-and-packaging.md#73-python-bundle); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 17, note 2026-11-07; the `product` job of `.github/workflows/ci.yml`; PR #122 (Task 7).
- **Status:** waits for Thomas. The merge order below is the decision; nothing merges on its own.
- **Context:** step P3-t21 built the two hatch hooks and `tests/packaging/test_wheel.sh`. Choices the plan left open, or that depart from it:
  1. **Merge order.** The wheel test needs Task 7's Snakemake logger, which is on PR #122 (CR-P3T21-01 (r3), a blocker of the review). On this branch the test cannot pass; on a scratch copy with the logger from `origin/autopilot/P3-t7` it printed `RESULT wheel pass`. Options: (a) merge #122 first, then this PR, then the CI wiring PR; (b) rebase this branch on `autopilot/P3-t7` and stack the PR on #122 (the same wait, and the PR then carries Task 7's diff).
  2. **The CI wiring is a separate PR.** The plan puts the `product` job change in this task, but a PR that touches `.github/workflows/` waits for Thomas ([#98](#98-assumed-the-next-p3-order-after-p3-pard-tasks-30-31-32-part-two-then-12-to-16), [#101](#101-assumed-the-ci-line-of-task-31-goes-in-its-own-pr)). The change is a diff kept outside the commits (`ci-product-job.diff`). Options: (a) split, as built: this PR has no `.github/` change; (b) the whole PR waits for Thomas. Until the wiring merges, CI does not run the wheel test.
  3. **A wheel built straight from a checkout goes without the bridges and screens, with a warning.** It keeps CI's fresh-environment import check green; an sdist without them fails. `uv build --all-packages` goes through the strict sdist (CR-P3T21-01 (r1)). Options: (a) as built, strict in FU-P3-46 once #122 and the wiring land; (b) strict now, with an explicit opt-out in the import check.
  4. **Build backend.** `uv_build` is replaced by `hatchling==1.32.4`, whose own dependencies are not pinned or hashed, and the pin is not yet in `dev/versions.env` (SEC-P3T21-05 (r1), CR-P3T21-04 (r2)). Options: (a) as built, a hashed build-constraints file and the pin's source in FU-P3-47; (b) both before this PR merges.
  5. **Open minors, FU-P3-46 and FU-P3-47.** FU-P3-46: the strict direct-wheel build, the wheel test re-run on `autopilot/integration`, the release job's Nextflow checksum (SEC-P3T21-06 (r1)). FU-P3-47: lock-pinned dependencies in `test_wheel.sh` (CR-P3T21-02 (r1)); the wording "jar" in architecture §7.3 (CR-P3T21-03 (r1)), for the batch docs; symlinks in the bundled folders and the hooks' trust in `parents[1]` (SEC-P3T21-02 and -03 (r1)); the glob that matches `/` (CR-P3T21-03 (r2)); the umask-dependent test (CR-P3T21-03 (r3)); the screens directory renamed after start (SEC-P3T21-04 (r3)).
- **Recommendation:** (a) for rules 1 to 3; (a) for rule 4 with the constraints file in FU-P3-47; rule 5 as FU-P3-46 and FU-P3-47.
- **Assumed:** nothing is merged on assumption: the order of rule 1 is Thomas's call. As built, rules 2 to 5 follow the recommendation. Next follow-up number: FU-P3-48.
- **Blocked:** merge #122 first, then this PR, then the CI wiring PR. This PR must not merge before #122.
- **Answered (Thomas, 2026-11-07):** rule 1 (a), in the order #122, #141, #142; rules 2 to 5 as recommended. #122 merged on 2026-11-07.

### #112 · Assumed: `spectio open` as built (P3 Task 24)

- **Covers:** [P1 Task 24](../plans/P1-walking-skeleton.md#task-24-laptop-access-the-ssh-config-entry-and-spectio-open); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) Access and req. 8, notes 2026-11-07; [cli §2](../specs/cli-and-shared-libraries.md#2-the-spectio-command-tree) `open` row; inbox [#110](#110-assumed-the-tmux-launcher-as-built-p3-task-10) rule 4 (`serve --detach`, FU-P3-44).
- **Context:** step P3-t24 built `spectio open`. Choices the plan left open, or that depart from it:
  1. **A `server.json` is taken as a live server.** The Access text reconnects "if it names a live server" and starts one "if no server runs". The code never checks the PID (CR-P3T24-02 (r1)). A stale file, after a crash or a reboot of the node, makes `spectio open` exit 3 ("spectio login: no server answers") and start nothing. The error then names the file as a possible cause and says how to clear it, only when the file came from the probe, the login ran on the node the file names, and ssh itself did not fail (CR-P3T24-03 (r2)). Options: (a) as built; the check comes with `serve --detach` (FU-P3-44) and the `--force` rule of P1 Assumption 9, in FU-P3-48; (b) check the PID with `kill -0` over ssh on the node the file names, now: it proves only that some process has that PID, since the file holds no start time or boot ID; (c) have `serve --detach` replace a stale file itself after its own check on that node.
  2. **The first start cannot work against the real CLI yet.** `spectio open` runs `spectio serve --detach` on a cluster with no server; `--detach` is not built (FU-P3-44), so that path is tested against a fake `spectio` only, and the manual check of Step 4 on an EMBL login node cannot pass for a first start. A cluster with a running server (started by hand) can be opened. Options: (a) leave it; the manual check waits for FU-P3-44; (b) build `--detach` before the manual check, as a task of its own.
  3. **Ctrl-C always exits 0.** In the tunnel block `KeyboardInterrupt` is swallowed even before the link is printed, so an aborted wait for a second factor exits 0, not a failure (CR-P3T24-03 (r1)); Ctrl-C during the probe or the start exits 1 through click ("Aborted!"). The plan's contract lists 0, 2 and 3 only. Options: (a) as built; (b) exit 3 for an interrupt before the link is printed, 0 after.
  4. **A POSIX-family login shell is assumed.** The remote scripts use `{ ...; }`, `[ -d ] ||` and `2>/dev/null` and run under `"$SHELL" -lc`, so a user whose login shell is tcsh or csh gets a syntax error with no hint (CR-P3T24-05 (r2)). The login shell on the EMBL nodes is **[to be validated]** (needs a person on a node). Options: (a) as built, the guide says so; (b) a `shell` key in `clusters.toml` for the shell that runs the script, if the EMBL check shows a csh user.
  5. **Open minors, FU-P3-48.** The liveness check of rule 1; Ctrl-C (rule 3); every exit 127 reported as "not installed", also after the probe passed (CR-P3T24-04 (r1), CR-P3T24-05 (r3)); ssh reads the laptop's stdin (CR-P3T24-05 (r1)); a local listener passes `_wait_up` while ssh has not bound the port (CR-P3T24-08 (r1)); tests for the `node` of `clusters.toml` on a first start, for exit 255 on the login call, and for the hard-coded `0.0.1` (CR-P3T24-06 (r1), CR-P3T24-04 (r3)); the guide `docs/guides/open-from-your-laptop.md` and its nav entry, in the batch docs PR.
  6. **No security review ran.** The plan ([P2 §5](../plans/P2-execution.md#5-m5-on-the-cluster) item 4) calls Task 24 a security boundary, but `cli/open.py` and `open_remote.py` are not in `SENSITIVE` of `.claude/workflows/p3-task.js`, so `security=skipped` ([review record](code/P3-t24.md)). Options: (a) run `security-reviewer` on `autopilot/P3-t24` before the PR merges, and add the two files to `SENSITIVE`; (b) accept the skip and review the whole `spectio open` surface once, with the guide, in the batch.
- **Recommendation:** (a) for rules 1, 2 and 3; (a) for rule 4 until the EMBL check, then (b) if it shows a csh user; rule 5 as FU-P3-48; (a) for rule 6.
- **Assumed (2026-11-07, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** rules 1 to 4 as built (a); rule 5 as FU-P3-48. Next follow-up number: FU-P3-49. The numbers #112 and FU-P3-48 follow P3-t21's #111 and FU-P3-46 and -47, which are on `autopilot/P3-t21` and not yet in `autopilot/integration`; renumber at the merge if the order changes.
- **Blocked:** rule 6 is a security-process choice and is not assumed: the safe side is to run the review (a). Nothing else is blocked.
- **Done (2026-11-07):** rule 6 (a). `security-reviewer` ran on the final diff and approved it, with 0 blockers, 0 majors and 5 minors, all in FU-P3-48 (the review record, section "Security review"). `cli/open.py` and `open_remote.py` are added to `SENSITIVE` in `.claude/workflows/p3-task.js`.
- **Done (2026-11-08):** rule 2. `spectio serve --detach` is built (FU-P3-44), and the first start passes `--no-link` and asks for the ticket again while the server boots: [inbox #118](#118-assumed-spectio-serve-detach-as-built-p3-fu-p3-44). The check on an EMBL login node (P1 Task 24 Step 4) is still not done.

### #113 · Assumed: how a Snakemake run started from a terminal ends (P3 Task 25)

- **Covers:** [P1 Task 25](../plans/P1-walking-skeleton.md#task-25-pointer-file-in-both-bridges-the-server-finds-and-shows-the-run); [architecture §13.8](../specs/architecture-plugins-and-packaging.md#138-runs-started-from-a-terminal) "Its end" and "Discovery", notes 2026-11-07; [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 12, note 2026-11-07; [api §14.1](../specs/api-and-data-model.md#141-driven-runs-001) "Files"; [P1 Assumption 16](../plans/P1-walking-skeleton.md) (a Snakemake launch ends on its head's exit code); CR-P3T25-01 (r1), CR-P3T25-07 (r1), CR-P3T25-06 (r2), SEC-P3T25-01 (r1) ([review record](code/P3-t25.md)).
- **Context:** step P3-t25 built runs started from a terminal. Choices the review left open:
  1. **A Snakemake terminal run has no end signal.** §13.8 "Its end" says the engine's terminal event ends the run. Snakemake writes none (`projector/snakemake.py`, Assumption 16), and Spectio did not start the head, so it has no exit code either. As first built, a run that succeeded ended `failed` (`head_lost`) when its head ran on the server's host and boot, and stayed `running` for ever on another host or boot (CR-P3T25-01 (r1), blocker). Options: (a) when the PID check sees the head gone, end the run from what its spool shows: `succeeded` when the last `progress` record has done == total, no task is `failed` and no `error` record came after that progress (a retried job logs one before it succeeds); otherwise `failed` with `engine_fault`, its message saying the end is assumed (`snakemake.spool_end`, called from `apply_head_report`); (b) have the Snakemake bridge write a terminal event of its own in terminal mode, once what Snakemake 9 logs at its end, and whether a logger plugin sees it, is checked **[to be validated]**; (c) both: (a) now, (b) later. Only (b) ends a run whose head is on another host or boot (FU-P3-50 (i)).
  2. **The workflow of a terminal run is its launch directory, one engine per location.** The pointer does not name the pipeline, so `insert_observed_run` uses the launch directory as the workflow location (source `local`), and a location has one engine. A Snakemake terminal run in a directory that already holds a Nextflow run, or the reverse, raises `EngineConflict`; the server logs "pointer … skipped" and the run is never shown (CR-P3T25-07 (r1)). Options: (a) as built, written in the spec (architecture §13.8, Discovery, note 2026-11-07); (b) key the workflow by launch directory and engine, for example with a source value of its own for `cli-observed` runs, and test two engines in one directory.
  3. **A Snakemake terminal run with no progress record ends `failed`.** An up-to-date rerun ("Nothing to be done"), `--dry-run`, `--list` and `--lint` started with the logger probably write a pointer and no `progress` record, so they end `failed` with `engine_fault`, the message saying "it holds no progress record" (CR-P3T25-06 (r2)). Whether Snakemake 9 logs a progress record in those cases is **[to be validated]**. Options: (a) as built, written in the spec; (b) a dry-run mark from the bridge, or rule (1b), so that such a run is skipped or ends `succeeded`.
  4. **Open minors and leftovers, FU-P3-50.** The list is in the [review record](code/P3-t25.md#for-the-progress-page): the other-host Snakemake end and the no-progress cases; the Playwright smoke terminal run (P1 Task 25 Step 4: the mark, no Cancel; `run_local.sh --terminal` already starts one) and `test_guide_pins_bridge_versions` with the guide; the fd check of the launch directory (SEC-P3T25-02 (r1)); control characters in `launch_dir` (SEC-P3T25-03 (r1), SEC-P3T25-05 (r2)); `end_pointer` unbounded on the runner thread (SEC-P3T25-04 (r2)); four or more stuck launch directories, and the scan with no slot of its own (SEC-P3T25-03 (r2)); the Snakemake launch directory under `-d` (CR-P3T25-08 (r1)); the Nextflow owner check by `user.name` (CR-P3T25-09 (r1), SEC-P3T25-05 (r1)); the mtime skip and a scan that fails half-way (CR-P3T25-03 (r1), CR-P3T25-04 (r1)); the stale text of `docs/usage/sign-in.md:57` and `docs/progress/W5/P3-M3.md` (lines 292 and 774), which still quote the old `NO_API` text.
  - **Fixed in the step, recorded here so the reader does not look for a question:** the realpath check of a pointer's launch directory ran inside the writer's transaction with no timeout, so a stale NFS mount, or a FUSE mount a group member put in place of a path component, could stop every ingest, API write and command (SEC-P3T25-01 (r1), major). It is now lexical on the writer and in the scan; the runner checks it resolved before each read; the runner's scan, each terminal run's read and the boot's pointer pass run in a file pool of their own with `READ_TIMEOUT_S`; a launch directory with a read in flight is not read again (CR-P3T25-03 (r2), major).
- **Recommendation:** (c) for rule 1: (a) now, (b) when a check of Snakemake 9 shows a usable end record; (a) for rule 2, then (b) in FU-P3-50; (a) for rule 3, then (b) with rule 1; rule 4 as FU-P3-50.
- **Assumed (2026-11-07, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** the recommendation is applied. Rule 1 (a) is built, (b) waits for the check; rule 2 (a) as built; rule 3 (a) as built; rule 4 as FU-P3-50. Next follow-up number: FU-P3-51. The numbers #113 and FU-P3-50 follow #112 and FU-P3-49; renumber at the merge if another branch took them.

### #114 · Assumed: the bridges' dry-run release as built (P3 Task 26)

- **Covers:** [P1 Task 26](../plans/P1-walking-skeleton.md#task-26-release-packages-of-both-bridges-dry-run-only); [dev-env §12](../specs/dev-environment-and-testing.md#12-versioning-and-releases) Publishing, note 2026-11-07; [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 12 (Release); inbox [#66](#66-claim-the-four-package-names-and-confirm-how-the-bridges-are-released); CR-P3T26-02 (r2), CR-P3T26-03 (r2), SEC-P3T26-01 (r1), SEC-P3T26-02 (r2) and DW-P3T26-01 ([review record](code/P3-t26.md)).
- **Context:** step P3-t26 built the two release packages and a dry-run test. Choices the plan left open, or that depart from it:
  1. **The Gradle pins are trust on first use.** The plan asks for the wrapper's `distributionSha256Sum`. The step also adds `gradle/verification-metadata.xml`, the sha256 of 145 components, generated in one session through a TLS-intercepting proxy, with signatures not verified. The hashes of the wrapper, of `nextflow-plugin-gradle` and of `nextflow-25.04.0.jar` match upstream; 28 of 95 jars match Maven Central's `.sha256`; the rest have none to compare with. Options: (a) keep it as built, and say what it proves (the review record, "Trust in the pinned dependencies"); (b) before the release, regenerate the file from a clean network and compare, or check it against upstream hashes; (c) turn on signature verification, with the keys of every dependency.
  2. **The package is not ready for a real release, and the dry run cannot say so.** The registry claim's provider is `spectio-org` (inbox #66, answer), the build and the manifest say `spectio` (DW-P3T26-01); `nf-spectio` has no README, which a registry release requires (CR-P3T26-03 (r2)). Both are in dev-env §12 and `docs/developer/claim-package-names.md`. Options: (a) leave both to the release step and list them in FU-P3-51; (b) change the provider in `build.gradle`, `build.sh` and the test, and write the README, as the next P3 step.
  3. **The catalogue page describes 0.0.1 before 0.0.1 exists.** The Snakemake catalogue reads `docs/intro.md` at the root of this repository ([log](../decisions/log.md#2026-10-29-the-snakemake-catalogue-reads-docsintromd-from-this-repository)). Once the step is on `main`, the page describes 0.0.1 while PyPI offers 0.0.0 until Thomas runs `pypi-publish.yml` for 0.0.1; the catalogue rebuilds daily (CR-P3T26-02 (r2)). Options: (a) as built; the gap lasts until the release; (b) hold `docs/intro.md` back and add it in the release commit; (c) the page names both versions until the release.
  4. **Hardening left for the release, FU-P3-51.** The guard for a key inside `GRADLE_OPTS` or `JAVA_TOOL_OPTIONS`; the Nextflow load check run offline; `gradle.properties` in `.gitignore`; hashes for `twine` and `uv_build`; the `build.gradle` comments; the test's file mode. The list is in the [review record](code/P3-t26.md#for-the-progress-page).
- **Recommendation:** (a) for rule 1, then (b) before the release; (b) for rule 2 (the provider is decided, so the change is mechanical); (a) for rule 3; rule 4 as FU-P3-51.
- **Assumed (2026-11-07, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** the recommendation is applied: rule 1 (a) as built; rule 2 (b) is a next step and is not in this diff, so FU-P3-51 lists it first; rule 3 (a) as built; rule 4 as FU-P3-51. Next follow-up number: FU-P3-52. The numbers #114 and FU-P3-51 follow #113 and FU-P3-50 of P3-t25, which are on `autopilot/P3-t25`; renumber at the merge if the order changes.
- **Blocked:** the real release of the bridges (inbox #66, P1 Task 21) waits for rule 2 and for the names.

### #115 · Assumed: DAG updates, temporary outputs and the SLURM request, as built (P3 Task 33)

- **Covers:** [P1 Task 33](../plans/P1-walking-skeleton.md#task-33-bridges-send-dag-updates-temporary-outputs-and-the-slurm-request); [api §14.1](../specs/api-and-data-model.md#141-driven-runs-001) (notes 2026-11-07, planned and as built); [architecture §13.7](../specs/architecture-plugins-and-packaging.md#137-log-sources-per-engine) (note 2026-11-07); CR-P3T33-01, CR-P3T33-03, SEC-P3T33-01, SEC-P3T33-03 and SEC-P3T33-04 ([review record](code/P3-t33.md)).
- **Context:** step P3-t33 built the allow-lists, the three Snakemake texts and the Nextflow keys. Choices the plan left open, or that depart from it:
  1. **`clusterOptionsSet` sees the configuration only.** api §14.1 says "true when any process sets `clusterOptions`". `nf-spectio` walks `process` and its selectors at `onFlowCreate`; a directive written inside a process in the script is not there yet, so the flag is false although `sbatch` gets the option (CR-P3T33-01, SEC-P3T33-02). Options: (a) as built, written in api §14.1 (done), and the UI never reads a false flag as "no custom options"; (b) also read the process's own directive at `onProcessCreate`, if the process object shows it **[to be validated]**, and set the flag there; (c) say "not known" instead of false when the script defines processes.
  2. **Snakemake sends no flag for `slurm_extra`.** The bridge drops the key and so does the server (SEC-P3T1-11), but api §5 and Task 34's `test_slurm_request_smk` need "`custom_options` true, no text". Options: (a) the plugin sends a flag only (for example `slurm_extra_set` beside the resources), and Task 34 adds the plugin to its file list; (b) `custom_options` is known for Nextflow only, and Task 34's test and api §5 say so; (c) loosen the drop in the server: refused, it would send the text.
  3. **The dedup set is bounded in paths, not bytes.** `MAX_TEMP_PATHS` = 65536 paths of up to 4096 characters is about 256 MiB in the user's Snakemake head, held only to suppress duplicate lines (CR-P3T33-03, SEC-P3T33-04). Options: (a) as built; (b) a byte bound, for example 8 MiB of path text (assumed number, not measured), and past it every removal is sent; (c) no dedup in the plugin: the server's unique key `(run_id, path, kind)` (Task 34) already keeps one row.
  4. **The path is checked by the server, in Task 34.** The plugin sends the path as Snakemake wrote it. A text forged through `logger.info(...)` in a Snakefile can mislabel an output (SEC-P3T33-03). Task 34 keeps a path only if it is one of the run's `job_info` outputs, byte for byte, after bounding it and refusing control characters. A pipe or other flagged output has an annotation in `job_info` and none in the removal text **[to be validated]**.
  5. **The test workflow is in the plugin's tests.** The plan puts the fixtures under `tests/pipelines/`. Step 4 uses `engine-bridges/snakemake-logger-plugin-spectio/tests/workflows/dag/Snakefile` (a checkpoint, two `temp()` outputs, one `protected()` output) and the synthetic pipeline's existing `temp()` output and checkpoint. Adding `protected()` to the synthetic pipeline could break its reruns and golden tests.
- **Recommendation:** (a) for rule 1 now, then (b) in FU-P3-52 if the check shows the object exposes it; (a) for rule 2, built in Task 34 with the plugin in its file list; (b) for rule 3, in FU-P3-52; rule 4 as built in Task 34; (a) for rule 5.
- **Assumed (2026-11-07, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** the recommendation is applied. Rules 1 and 5 (a) as built; rule 2 (a) is Task 34's, so FU-P3-52 lists it first; rule 3 (b) and the rest of the open findings are FU-P3-52; rule 4 is Task 34's. Next follow-up number: FU-P3-53. The numbers #115 and FU-P3-52 follow #114 and FU-P3-51 of P3-t26, which are on `autopilot/P3-t26`; renumber at the merge if the order changes.
- **Blocked:** nothing; the live check on `slurm-mini` waits for P1 Task 22.

### #116 · Assumed: process states, outputs, SLURM request and efficiency, as built (P3 Task 34)

- **Covers:** [P1 Task 34](../plans/P1-walking-skeleton.md#task-34-server-process-and-rule-states-outputs-slurm-request-and-efficiency); [api §5 and §7](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1) (notes 2026-11-07, planned and as built); [schedulers §3.6](../specs/schedulers-and-monitoring.md#36-efficiency-per-job-and-per-process-or-rule) (note as built); [dev-env §15.3 req. 15](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) (note as built); [ui-spec §5.2](../specs/ui-spec.md#52-checkpoints-conditional-execution-and-temporary-outputs); inbox #115 rules 2 and 4.
- **Context:** step P3-t34 built the server side of M9. Choices the plan left open, or that depart from it:
  1. **Migration `0010`, not `0009`,** which `0009_terminal_head` (P3 Task 25) took. Written in api §7.
  2. **Efficiency is computed on read, not stored** in `attempts.efficiency`. Options: (a) as built: one source of truth (`resources`, the benchmark file, `sacct.json`), nothing to migrate when a formula changes; (b) store it when `sacct` answers, so a list of thousands of jobs is not recomputed on each view.
  3. **`run_output_events` also records `output`** (one row per output path of the run's `job_info`), so the check of #115 rule 4 is an indexed lookup on the unique key. A removal or protection text for any other path is counted as `output_unknown`, not kept.
  4. **Process status rules the plan left open:** a Snakemake rule with planned jobs and no task is `pending`, or `stopped` on an ended run; before `run_info` every rule without a task is `pending`, and `up_to_date` once the run succeeded with no `run_info` (nothing to be done); a Nextflow process with all its tasks ended but no `onProcessTerminate` stays `running` while the run is under way; `lower_bound` is the run's (any open checkpoint), on each process of a Snakemake run.
  5. **Efficiency fields beyond api §5:** `peak_rss_bytes`, and the reason `cached` for a cached or stored task. An `unavailable` job keeps the engine's values. `efficiency.jobs` is `{done, total}`.
  6. **`custom_options`:** Snakemake's from a new `job_info.custom_options` flag of the logger plugin (#115 rule 2 (a)); Nextflow's true when `clusterOptionsSet` is true, else null, never false (#115 rule 1).
  7. **A local run never calls `sacct`,** read from the run's environment kind; `test_resources_smk` now sets its environment to `slurm`.
  8. **Nextflow `accelerator` is read as `gres` `gpu:<n>`** **[to be validated]** on `slurm-mini`.
  9. **Benchmark reads (review rounds 1 to 4).** Choices the plan left open, made so a By process view on a large run cannot take the file pool: an ended attempt's benchmark is read once and kept in the server's memory by attempt ID (at most 200,000, then emptied); the pool thread keeps each batch of 100 as it reads it, so a view that timed out still fills the cache; one sweep per run reads at a time; a view reads at most 500; a late sweep checks the cache again after it takes the claim. Open question: a file that could not be read, `NotFound` included, is kept as unread until the server restarts. Options: (a) as built, which never brings back a per-view cost for a job that wrote no benchmark; (b) read a `NotFound` again after a delay, since a shared file system may show a file late (NFS negative lookup caching **[to be validated]**). On SLURM `sacct` takes precedence, so (a) costs only runs with accounting off and the time before `sacct` answers.
  10. **`sacct` step rows and repeated job lines (round 4).** A step row (`<id>.batch`, `<id>.<n>`) counts only after its job's line, and two job lines for one ID give no row. This relies on `sacct` printing steps after their job and, without `--duplicates`, one job line per ID, both **[to be validated]** on `slurm-mini`. Open question: `sacct` also shows records left in the RESIZING state by default ([`sacct(1)`, `--duplicates`](https://slurm.schedmd.com/sacct.html), read 2026-11-07), so a resized job gets no row and, after 3 tries, reads `not_found`, with its failure state and reason lost. Options: (a) as built, where missing data is safer than wrong data; (b) pass the expected WorkDir into `parse_sacct` and keep the one instance that matches, an API change across packages that also narrows a forged line.
  11. **A rule with no job after a DAG update reads `pending`, not `not_needed`** (ui-spec §5.2), while the run is under way and the progress total exceeds the tasks known. Spectio cannot tell which rule the jobs still to come belong to, so on a checkpointed run every rule without a job, `unused` included, reads Pending for most of the run. Written in the api §5 note.
- **Recommendation:** (a) for rule 2; (a) for rule 9 now, then (b) in FU-P3-53 if the check shows files appear late; (b) for rule 10 in FU-P3-53, since it keeps a legitimate resized job; rule 11 as built.
- **Assumed (2026-11-07, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** the recommendation is applied. Open items go to FU-P3-53: the `slurm-mini` check of Step 4 (a Snakemake job and a Nextflow job each reach `available`, the order of step rows, the one-line-per-ID assumption and the step-row WorkDir question), the `accelerator` mapping, rule 2 (b) if lists grow slow, rule 9 (b), rule 10 (b), and the findings the review record marks open ([P3-t34](code/P3-t34.md#findings)). Next follow-up number: FU-P3-54.
- **Blocked:** nothing; the live check on `slurm-mini` waits for P1 Task 22.
- **Decided (Thomas, 2026-11-08): (b)** for rule 10, "Go, with a pre-review to be sure of what you do". The design was reviewed by `security-reviewer` and `constraints-hunter` before any code, and built in FU-P3-53 ([pre-review and review record](code/P3-fu53.md#pre-review), [decision log](../decisions/log.md#2026-11-08-sacct-rows-bound-to-the-runs-workdir-inbox-116-rule-10-b-thomas)). The choices it left open are #119.

### #117 · Assumed: process states, outputs, SLURM request and efficiency on the screens, as built (P3 Task 35)

- **Covers:** [P1 Task 35](../plans/P1-walking-skeleton.md#task-35-screens-states-checkpoints-outputs-slurm-and-efficiency); [ui-spec §4.4](../specs/ui-spec.md#44-run-detail) (note 2026-11-07) and [§5.2](../specs/ui-spec.md#52-checkpoints-conditional-execution-and-temporary-outputs); the boards updated by its Step 0 commit.
- **Context:** step P3-t35 built the screens on Task 34's fields. Choices the plan left open, or that depart from it:
  1. **"DAG updated after checkpoint <rule>: <old> → <new> jobs" is not shown as worded.** The API serves `dag_updates` (a count) only, not the old and new totals nor the checkpoint's name. The Summary says "DAG updated after a checkpoint: the job count includes the new jobs." Options: (a) as built; (b) the server keeps each update's rule and the totals around it, and the screen writes the spec's line.
  2. **The hatched bar is on the process and rule rows, not in the run header,** which has no progress bar in 0.0.1; the header reads "242 / at least 347 jobs" (also in the runs list and on home).
  3. **The waste line is written only for a process whose highest memory efficiency is under 25 %,** so its count is every measured job. A process with only some jobs under 25 % gets no line: the per-process count is not served. Options: (a) as built; (b) the server adds the count under 25 % to `efficiency`.
  4. **Reason words** for `efficiency.reason`, which the spec lists only in part: `local` "local run", `accounting_off` "sacct not found or accounting off", `not_found` "not in SLURM accounting", `no_job_id` "no SLURM job ID", `cached` "reused from an earlier run, no job ran".
  5. **A process whose jobs asked for different values shows one "vary" mark in a Requests column, not "varies" on a value,** because the API has one `requested.varies` flag for CPUs, memory and time (CR-P3T35-05). Options: (a) as built; (b) the server serves `varies: {cpus, mem_bytes, time_limit_s}` and each cell carries its own mark.
- **Recommendation:** (a) for rules 1, 3 and 5 now, then (b) of rules 1 and 3 in FU-P3-54 and (b) of rule 5 in FU-P3-55; rules 2 and 4 as built.
- **Assumed (2026-11-08, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** the recommendation is applied. FU-P3-54: rule 1 (b), rule 3 (b), the `slurm-mini` check of P1 Task 35 (a Snakemake run with a checkpoint and a `temp()` output), and the findings the review record marks open ([P3-t35](code/P3-t35.md#findings)). FU-P3-55: rule 5 (b). Next follow-up number: FU-P3-56.
- **Blocked:** nothing; the live check on `slurm-mini` waits for P1 Task 22. FU-P3-56 is taken by batch P3-B04 ([follow-ups](../progress/W5/P3-M9.md#follow-ups-of-batch-p3-b04)); the next number is FU-P3-57.

### #118 · Assumed: `spectio serve --detach` as built (P3 FU-P3-44)

- **Covers:** FU-P3-44 ([inbox #85](#85-assumed-spectio-serve-in-the-local-only-order-and-what-p3-task-11-leaves-to-tasks-10-and-12) rule 2, [#110](#110-assumed-the-tmux-launcher-as-built-p3-task-10) rule 4, [#112](#112-assumed-spectio-open-as-built-p3-task-24) rule 2); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 11 and the Access notes; [cli §2](../specs/cli-and-shared-libraries.md#2-the-spectio-command-tree) `serve` row. The design and its pre-review: [review record](code/P3-fu44.md#pre-review).
- **Context:** step P3-fu44 built `--detach` from the pre-reviewed design (Step A). Choices the specs left open, or that depart from the design:
  1. **Exit 3** for "started, no link in time"; the session is left running. The design's open question 1; both reviewers agreed. Options: (a) as built; (b) exit 0 with a warning.
  2. **What reaches the pane:** `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `TMPDIR`, `PATH`, `LD_LIBRARY_PATH`, `TMUX_TMPDIR`, `SPECTIO_CONFIG` and the `SPECTIO_*` names of `config._ENV`, as `NAME=value` words of `/usr/bin/env -i`: visible in `ps`, so configuration only. `SPECTIO_BRIDGES_DIR` (a development override, P1 Task 6) is not among them. An argv word that ends in `;` is refused, since tmux cuts the command there.
  3. **`--pane` mints no ticket;** the pane says where to get a link. **`--no-link`** (hidden) is what `spectio open` passes, so no link lands in the ssh output it captures; `--detach` still asks the server for a link to know it is ready, and drops it.
  4. **`--wait SECONDS`**, default 120, is a flag, not a `spectio.toml` setting.
  5. **The parent never writes or removes server.json;** a stale one is replaced by the child, under its lock.
  6. **The start text printed here has no shared-machine line** in local mode: whether the API is served is decided once, in the server (CR-P3T17-04); the pane shows it. Options: (a) as built; (b) the server records the decision in server.json and `--detach` prints it (FU-P3-59).
  7. **What the fix round decided** (review rounds 1 and 2, [review record](code/P3-fu44.md#findings)). A `list-panes` output that does not parse, or lists no pane, exits 2 and kills nothing; a session whose panes have all ended is removed with `kill-pane` on each dead pane ID, never `kill-session`. `--wait` is limited to 0 to 3600 s and must be finite (the 3600 is **assumed**, there is no source for it). `--wait` and `--no-link` without `--detach` exit 2, except the default `--wait` value. A relative `SPECTIO_CONFIG` is forwarded as an absolute path. Ten minors stay open as FU-P3-64: pane IDs repeat after a tmux server restart (SEC-P3FU44-05), values in the tmux server's `/proc/<pid>/cmdline` (SEC-P3FU44-01), symlinks under `abspath`, the "no server running" window, the attach hint on a second call, tests for the freshness check, the no-ticket check and the real `kill-pane`, private names of other modules, a flaky launcher test. Options for the 3600: (a) as built; (b) another limit, or none with a check on `nan` only.
- **Recommendation:** (a) for rules 1 to 7; rule 6 (b) as FU-P3-59.
- **Assumed (2026-11-08, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** the recommendation is applied. FU-P3-57: a challenge-response in place of sending the server key, one link request per match (SEC-PRE-09). FU-P3-58: `spectio doctor` lines for logind (Linger, KillUserProcesses, CON-PRE-06, **[to be validated]** at EMBL) and the tmux version (CON-PRE-07). FU-P3-59: rule 6 (b). `destroy-unattached` for run heads (CON-PRE-05) joins FU-P3-45; calling `--detach` on the target node from `spectio open` (CON-PRE-12) joins FU-P3-48. Rule 7 (a); the open findings of the review are FU-P3-64 (FU-P3-60 to -63 are taken by step P3-fu53; renumber at the merge if the order changes). Next follow-up number: FU-P3-65.
- **Blocked:** nothing. Not done: the check on an EMBL login node, and any run on SLURM; the tests ran with tmux 3.4 here only.

### #119 · Assumed: `sacct` rows bound to the run's WorkDir, as built (FU-P3-53)

- **Covers:** [#116](#116-assumed-process-states-outputs-slurm-request-and-efficiency-as-built-p3-task-34) rule 10 (b), decided 2026-11-08; [dev-env §15.3 req. 15](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) and [schedulers §3.6](../specs/schedulers-and-monitoring.md#36-efficiency-per-job-and-per-process-or-rule) (notes 2026-11-08); the [pre-review](code/P3-fu53.md#pre-review).
- **Context:** step P3-fu53 built the pre-reviewed design. Choices it left open:
  1. **The run's launch time is `min(runs.created_at, runs.started_at)`,** so a run started from a terminal, whose row is created after its first jobs, keeps them. `SUBMIT_SKEW_S` is 300 s.
  2. **`TZ=UTC` in the call's environment,** not in the design, so `Submit` is read in one zone whatever the server's or the cluster's. Whether `sacct` honours it is **[to be validated]** on `slurm-mini`.
  3. **A resized job also loses `max_rss_bytes`,** not only `total_cpu_s`: the failure card then shows no used memory. Options: (a) as built, since the peak before the resize is under the RESIZING record; (b) keep the final record's own peak for the failure card only.
  4. **A job with no directory reads `not_found`** on the Tasks list. The API has no closer reason. Options: (a) as built; (b) a new reason `no_work_dir`.
  5. **Two runs that expect one job ID in one directory share the earlier launch** for the `Submit` check. `run_paths` gives each run its own directories, so this needs a hand-made layout.
  6. **Directories are resolved in the file pool, 100 at a time, one resolve per run in flight;** each result is kept as it is computed, so a view that times out still leaves its work and the jobs past the batch are queued by later views. Only SLURM job IDs are resolved.
  7. **`realpath` follows symlinks in a task directory** that the pipeline's own uid controls (SEC-P3FU53-03 r1, r2): a link to another run's task directory widens the expected set, and a link to a dead mount ties a file-pool worker. Options: (a) as built, low impact because the planter already runs as the server's uid; (b) resolve per component with `O_NOFOLLOW` as the rest of §15.3 does, and refuse a link below the run's work directory.
- **Recommendation:** as built for rules 1, 2, 5 and 6; (a) for rules 3, 4 and 7.
- **Assumed (2026-11-08, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** the recommendation is applied. FU-P3-60: the `slurm-mini` cases (a resized job, a requeued job, a runs root behind a symlink, a newline in a WorkDir, a 16-character delimiter, `TZ=UTC` on `Submit`). FU-P3-61: rules 3 (b) and 4 (b) if Thomas wants them. FU-P3-62: rule 7 (b) and the other open findings of the [review record](code/P3-fu53.md#findings). Next follow-up number: FU-P3-63.
- **Blocked:** nothing; the `slurm-mini` cases wait for P1 Task 22.
- **Checked on native 23.11 (2026-11-08, FU-P3-66):** the multi-character `--delimiter` (rule 2's item among the **[to be validated]** items; 18 characters in the hand check, 10 in the worker's) and `TZ` honoured for `Submit` held on a one-node Slurm 23.11.4 with accounting (`dev/slurm/native.sh`, [review record](code/P3-fu66.md)). Both stay **[to be validated]** on the `slurm-mini` versions (25.11, 26.05); the other items (a resized job, a requeued job, a runs root behind a symlink, a newline in a WorkDir) were not run.

### #120 · Question: `dev/slurm/native.sh`, native Slurm in cloud sessions (FU-P3-66)

- **Covers:** FU-P3-66; the local check of 2026-11-08 08:30 in `.autopilot/journal.md` (native Slurm 23.11 with slurmdbd in the container, used to check FU-P3-53); [dev-env](../specs/dev-environment-and-testing.md) §2 (SLURM runs in sind) and the sind row of its tools table (sind needs Docker on cgroup v2, sind `README.md:40` at v0.15.0).
- **Context:** cloud sessions run on cgroup v1, so sind does not start there and `slurm-mini` cannot run in a session. The FU-P3-53 check was done by hand with the distro's Slurm 23.11 packages and slurmdbd on MariaDB inside the container. A script `dev/slurm/native.sh` (`up`, `down`, `status`) would make that check repeatable. It installs system packages and writes `/etc/slurm`, so it is a development-layer change that needs your go-ahead. Guards it would have: it refuses to run as non-root; it refuses a `slurm.conf` it did not write (a marker line); the DB password is made per install, kept in a root-only file (mode 600), never printed, never on a command line, never committed; MariaDB is bound to 127.0.0.1; installs are apt only (no `curl | sh`); `down` stops the daemons and never deletes `/etc/slurm` or data. Tests: the guards, in CI without root; `sacct` parsing against the real 23.11 output where the script has run.
- **Options:**
  - (a) build `native.sh` as above, as a P3 task (step P3-fu66), with a security review of its diff; it does not replace sind or `slurm-mini`;
  - (b) do not build it; keep `slurm-mini` checks for CI (P1 Task 22, see #121);
  - (c) build it, but only as a spike under `spikes/native-slurm/`, not in `dev/`.
- **Recommendation:** (a).
- **Decided (Thomas, 2026-11-08, in the session's question dialog, after "Je ne vois pas les questions" was answered by showing it):** (a), "Script native.sh". The 09:00 journal correction was written by a reviewer that could not see the dialog; the answer is real. Step P3-fu66 runs now.

### #121 · Question: P1 Task 22 (`slurm-mini` end to end) in CI

- **Covers:** [P1 Task 22](../plans/P1-walking-skeleton.md#task-22-end-to-end-on-slurm-mini-launch-and-monitor-both-engines); [P2](../plans/P2-execution.md) ("only their runs go to CI"; M5 stays open until the `e2e` job is green); the `slurm-mini` cases waiting in #116, #119 (FU-P3-60).
- **Context:** Task 22 runs both engines on `slurm-mini` in `pipelines-slurm.yml`, job `e2e`, on a CI runner with cgroup v2 where sind works. Enabling it changes a GitHub workflow, which the autopilot does not merge on its own.
- **Options:**
  - (a) build Task 22 after #120 is settled, open its PR, and leave the merge to you (workflow change);
  - (b) build it now, independent of #120, same PR rule;
  - (c) wait.
- **Recommendation:** (a).
- **Decided (Thomas, 2026-11-08, same dialog):** (a), "Task 22 en CI": built after P3-fu66; its PR changes `.github/workflows/pipelines-slurm.yml`, so Thomas merges it.
- **Closed (2026-11-23):** Thomas allowed the merge for the 0.0.1-rc1 session; Task 22 merged as #164 (f28d3106) and Task 23 as #313 (4124268d), both with the `e2e` job green. *Handled.*

### #122 · Decided: refresh the public demo PR #111, then Thomas merges it

- **Covers:** PR #111 (P3-demo, `autopilot/P3-demo-pub`); FU-P3-29.
- **Decided (Thomas, 2026-11-08, same dialog):** "Rafraîchir puis merger": `autopilot/integration` is merged into the branch and the recording is taken again, so the demo shows the current UI; Thomas merges it (it publishes demo data and changes `previews.yml`).
- **Deferred (Thomas, 2026-11-23):** PR #111 waits until after 0.0.1-rc1 (262 commits behind); it stays open.

### #123 · Question: P1 Task 22 needs the API on SLURM, which #109 rule 5 (a) keeps unmounted

- **Covers:** [P1 Task 22](../plans/P1-walking-skeleton.md#task-22-end-to-end-on-slurm-mini-launch-and-monitor-both-engines) step 4 (the `e2e` job green); review finding CR-P3T22-01 (blocker); [#109](#109-assumed-writes-need-origin-and-json-as-built-p3-task-16) rule 5, answered (a) on 2026-11-07; [#121](#121-question-p1-task-22-slurm-mini-end-to-end-in-ci) (Thomas merges the workflow change); [P2](../plans/P2-execution.md) (M5 stays open until the `e2e` job is green).
- **Context:** step P3-t22 (branch `autopilot/P3-t22`) adds `tests/slurm/e2e.sh` and `tests/slurm/e2e_client.py`, which sign in and launch with `POST /api/v1/runs`, and the `e2e` job of `.github/workflows/pipelines-slurm.yml`. On SLURM and shared hosts the server does not mount `/api/v1` (`NO_API`, `packages/spectio-server/src/spectio_server/app.py:94-101`), by your answer to #109 rule 5. So `POST /api/v1/runs` answers `404` and the job cannot pass. Its trigger paths now include `packages/**`, `web/**` and `engine-bridges/**`, so once merged it would be red on every product push. The cause is the posture decision, not the test code.
- **Options:**
  - (a) mount the API when `executor=slurm`, where the session and the checks of [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 2 to 7 hold; this changes the posture of #109 rule 5, #86 rule 1 and #85, and the change to `app.py` gets its own task, review (security review included) and unit tests;
  - (b) keep it unmounted and leave M5 open: Task 22's PR stays unmerged (or merges with the `e2e` job off) until the by-hand check on a real login node (W6) reopens #109 rule 5 (b);
  - (c) a launch path without the HTTP API for the test (a CLI launch on the login node, which 0.0.1 does not have yet), with the monitor checks read from the run directory; Task 22's step 4 and its plan text change accordingly.
- **Local evidence (code-reviewer, round 2, [review record](code/P3-t22.md#code-reviewer) CR-P3T22-03; not re-run by `doc-writer`):** the harness works once the API is mounted. `/var/tmp/spectio-e2e` holds two native-Slurm runs launched through the API (origin `ui`, `executor = "slurm"`): `run_01M6XEF9KTCRREAE1V8DYYAWFY` (Nextflow, 65 succeeded) and `run_01M6XEKK816K8JBK7C4X33D90H` (Snakemake, 67 succeeded). Both are `succeeded`, `head.exit` is 0, `spool_drops` is empty and the totals equal the goldens. The installed `app.py` equals the source now, but its mtime is the second the Snakemake run ended, so the API was mounted by a temporary patch to the installed wheel and the patch was reverted. Nothing in the repository mounts it.
- **Scope of option (a) (security-reviewer, SEC-P3T22-07):** it is more than one line in `no_api_reason`. `shared_host()` is true on every SLURM login node (`slurm.conf`, `sinfo`), so serving the API there drops both guards on exactly the multi-user host they exist for ([#86](#86-assumed-the-001-launch-api-served-in-local-mode-only-before-sign-in) rule 1). You said in #109 that rule 5 (b) is reconsidered only after the by-hand check on a real login node (W6).
- **Recommendation:** (b). It is the side that already holds, it keeps your answer to #109 rule 5 until the W6 check, and the evidence above shows the harness is ready for the day the API is mounted. Merge Task 22's PR only with the `e2e` entry off, or after the API decision; the workflow change is yours to merge either way ([#121](#121-question-p1-task-22-slurm-mini-end-to-end-in-ci)). This is a security-posture default, reserved for you ([triage-policy](../playbooks/triage-policy.md#reserved-for-thomas-always-to-the-inbox)): the recommendation is **not assumed**, and nothing changes in the product.
- **Assumed (2026-11-08, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** only what is not reserved. FU-P3-68: the open minors and simplify findings of the [review record](code/P3-t22.md#findings) (`RESULT` line on every failure, the leftover head session, the `tmux` install for one profile only, the `native` mode run as root in the run user's directories, a teardown). Next follow-up number: FU-P3-69.
- **Blocked:** step P3-t22 stays `waiting_human`. Its PR is not opened for promotion and not merged until you answer. If you pick (a), the change to `app.py` is built, reviewed and unit-tested in the task that owns it, then Task 22 is re-run.
- **Decided (Thomas, 2026-11-08, in the session's question dialog): (b).** `/api/v1` stays unmounted on SLURM and shared hosts; #109 rule 5 (a), #86 rule 1 and #85 are unchanged, and nothing changes in the product. The API on SLURM is reconsidered after the by-hand check on a real login node (W6). Task 22's harness is kept ready; its PR #164 waits for Thomas, who either keeps it open or merges it with the `e2e` entry off (his call: the agent does not switch a test off to get green). Step P3-t22 stays `waiting_human`; M5 stays open. CR-P3T22-01 stays open until the API decision of W6.
- **Overtaken (2026-11-18, PR #164 refreshed):** Thomas's answer of 2026-11-08 to [#109](#109-assumed-writes-need-origin-and-json-as-built-p3-task-16) rule 5 (a Unix socket, built as FU-P3-72, PR #169) mounts `/api/v1` on SLURM and shared hosts, behind `spectio.sock` in the `0700` database directory and never on a TCP port. So the `404` that blocked Task 22 is gone with no change to the posture. The client of `tests/slurm/e2e.sh` now speaks HTTP over that socket (FU-P3-75, its `tests/slurm` part). Checked in the session against a real `spectio serve` with `executor = "slurm"`: nothing on the TCP port, the sign-in exchange `204` and `GET /api/v1/runs` `200` over the socket, `401` without the cookie. Left: the `e2e` job's first green run in CI (Step 4); PR #164 still changes a workflow, so Thomas merges it ([#121](#121-question-p1-task-22-slurm-mini-end-to-end-in-ci), and his instruction of 2026-11-18). Nothing is asked.

### #124 · Decided: screenshots of each round's improvements

- **Decided (Thomas, 2026-11-08, in the session):** "Je veux des screenshots des améliorations à chaque round". After each P3 task or batch, or a step stopped on a question, the orchestrator sends him screenshots of what changed ([autopilot §12](../playbooks/autopilot.md#12-screenshots-of-each-round-for-thomas-thomas-2026-11-08)). Same message: "Continue et sois autonome" (the standing rule of autopilot §10 applies; reserved items still go to him).

### #125 · Question: login1 checks for "the run's launch directory is gone" (FU-P3-81)

- **Covers:** step P3-fu81 (`autopilot/P3-fu81`); its review findings CR-P3FU81-01 and CR-P3FU81-02 (round 1); `packages/spectio-server/src/spectio_server/files/taskfiles.py` (`run_root`); `packages/spectio-server/src/spectio_server/rebuild.py` (`rebuild_index`).
- **Context:** on login1 the Logs tab of a Nextflow run (its engine log, `launch/.nextflow.log`) was answered `410 log-cleaned`, "the run's launch directory is gone", while the file exists at the path the UI shows. Step P3-fu81 now answers `409 run-dir-unreachable`, naming the directory tried, when the runs root is not there or the run was recorded under another runs root, on the Logs route and on both job-file routes. **The exact symptom was not reproduced.** The cause the step first named (the index in the database directory outlives a change of `runs_root`, and `rebuild_index` only adds rows) does not explain it: with a stale index, the path built from the current runs root would not exist, but you say it does. The login1 cause stays **[to be validated]**.
- **Checks asked (on login1, as the account that runs `spectio serve`):**
  1. the full problem body the browser received (DevTools, Network: the URL and its `detail`), and whether the run is a Resume (for job files and Snakemake logs, the lineage root names the directory read; a Nextflow engine log is read from the run's own ID);
  2. the runs root in effect for the serve (`spectio doctor`, or the config file and `SPECTIO_RUNS_ROOT`), and `realpath` of it;
  3. `ls -ld <runs root> <runs root>/<run ID> <runs root>/<run ID>/launch` (owner and mode: the server opens them private, without following links);
  4. `sqlite3 <db dir>/spectio.db "select id, lineage_id, launch_dir, work_dir from runs where id = '<run ID>'"`;
  5. `hostname` and the same `ls -ld`, run on the host and in the environment (container or namespace) of the `spectio serve` process, not only in a login1 shell: `/scratch` is often node-local, and a serve on another host shows exactly this symptom;
  6. after this step's PR is in: whether the same view now answers 409 or still 410, with its `detail`.
- **Recommendation:** run the checks; the answer decides whether a further fix is needed.
- **Assumed (2026-11-08, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** the 409 answer is built; nothing else is changed until the checks come back. FU-P3-84: a stale index after a change of `runs_root` (`rebuild_index` only adds rows): list, or mark at boot, the rows whose `launch_dir` is not under the current runs root, so they are not shown as runs of this root. Next follow-up number: FU-P3-85 (FU-P3-82 is taken by another branch; renumber at the merge if the order changes).

### #126 · Assumed: where a rule that is in no rule graph is listed (FU-P3-90)

- **Covers:** step P3-fu90 (`autopilot/P3-fu90`); finding [DW-P3B08-01](code/P3-B08.md#findings); [ui-spec §4.4](../specs/ui-spec.md#44-run-detail), note 2026-11-08 (By process order), amended the same day; the [review record](code/P3-fu90.md).
- **Context:** a rule that joins the DAG after a checkpoint (the demo run's `align`, which runs after `split`) is in no rule graph, because Snakemake 9.27.1 logs one graph per invocation and none after a later checkpoint re-evaluation. It has no link, so it cannot be placed by the graph. It was listed first, before the rules it reads from.
- **Options:**
  - (a) after every rule that is in a graph, in the list's order (built): on the demo run `align` comes after `all`, the target rule;
  - (b) right after its checkpoint, found from the `is_checkpoint` item or from the output prefix it shares with a graph rule: closer to the true order, but a guess that the graph does not confirm;
  - (c) place nothing: keep it first (the old behaviour, wrong).
- **Recommendation:** (a) now; (b) once a later Snakemake logs the graph after the re-evaluation, which would make the rule appear in a graph and be placed by its links. **Assumed:** (a).
- **Why a question:** the order is correct for every rule that is in a graph; for the rule in none, (a) never lists it before the rules it reads from, but it also lists it after the rules that read it (`merge`, `all` on the demo run), and a reader may expect it next to `split`.

### #127 · Assumed: file explorer and preview (FU-P3-85)

- **Covers:** Thomas's login1 item 1 ([decision log](../decisions/log.md#2026-11-08-file-explorer-and-preview-in-001-fu-p3-85-assumed)); [ui-spec §4.4.1](../specs/ui-spec.md#441-file-explorer-and-preview); [api §5.3](../specs/api-and-data-model.md#53-run-files-explorer-and-preview); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 13 and req. 14, notes 2026-11-08; the [pre-review record](code/P3-fu85-spec.md), with the independent round R1.
- **Context:** the design is written and was revised after the independent pre-review R1 (`security-reviewer` changes 0/2/9, `ux-reviewer` changes 0/5/15). Nothing is built. In unattended mode each recommendation below is what FU-P3-85a to -85e build; an answer here changes the plan before the task it names.
- **Open choices, each with the recommendation (assumed):**
  1. **Where a preview opens.** (a) a page of its own, `/runs/<id>/results/file?path=` (same on the phone, in the URL, no new focus trap); (b) a pane beside the list on a wide screen. **(a)**, which R1 agreed with; (b) Later.
  2. **Tree or one folder.** (a) one folder under the path bar, as today; (b) a folder tree. **(a)**: the server lists one folder at a time with a 1,000-entry cap, and a tree does not fit the phone. The folder tree of the RunOutputs board stays the 1.0 direction; the rows, kind badges and actions of FU-P3-85d are built so they can be reused there.
  3. **Roots.** (a) results plus a Nextflow attempt's work directory, dot names hidden, staged copies and same-run links served like outputs (FU-P3-85e, req. 13 note of 2026-11-08); (b) results only; (c) also the launch directory. **(a)**: the work directory is where a task's outputs are before they are published; FU-P3-85e is the last task and the first to cut if the batch runs long. (c) Later.
  4. **SVG.** (a) through `<img>` only, served as an image only to a request with `Sec-Fetch-Dest: image` (with `Vary`), the CSP `sandbox` and `nosniff`, 5 MiB at most; (b) not shown, Download only. **(a)**: a browser runs no script in an SVG loaded as an image, and a navigation to the URL still gets an attachment (Playwright on three engines).
  5. **PDF.** (a) Download only; (b) the browser's viewer in a sandboxed frame; (c) pdf.js with scripting off. **(a)** in 0.0.1: (b) depends on each browser's PDF viewer under `sandbox` **[to be validated]**; (c) adds a large dependency. (c) Later.
  6. **HTML.** (a) the report viewer, unchanged, from results; "HTML (not opened)" and Download from a work directory. **(a)**.
  7. **Text caps.** (a) whole file up to 64 KiB; otherwise Start / End, Load more by 64 KiB up to 1 MiB, at most 20,000 lines rendered, line numbers only from the start, wrap off on a desktop and on on the phone. **(a)**; a virtualised viewer Later.
  8. **Table caps.** (a) CSV and TSV from the first 1 MiB, 500 rows and 50 columns shown, cells cut at 1,000 characters, first row a header (a toggle); (b) higher caps with a virtual list. **(a)**: 25,000 cells render without a virtual list.
  9. **Image caps.** (a) PNG, JPEG, GIF and WebP up to 20 MiB and 50 megapixels, SVG up to 5 MiB, raster bytes checked against their signature. **(a)**.
  10. **Compressed files** (`.fastq.gz`, `.vcf.gz`). (a) Download only in 0.0.1; (b) the first 64 KiB decompressed. **(a)**: (b) needs a cap on decompressed bytes and a review of its own. (b) Later.
  11. **JSON formatting.** (a) `JSON.parse` and `JSON.stringify`, with the line "Formatted view: large numbers and repeated keys may differ" and Show as text; (b) a formatter that keeps every token as written. **(a)**; (b) Later.
- **Build plan** (one P3 batch, each task one PR, TDD, server before UI; boards before a screen's code):
  - **FU-P3-85a · server, results reads.** The `stat` and `text` routes of results, on one reader shared with the Job files read (tail, one `Range`, 1 MiB, the UTF-8 seam, an empty file `200`, `415`); `strip_escapes` keeps the text after an unterminated OSC; `Cross-Origin-Resource-Policy` in the shared headers and the CSP `sandbox` on the Job files read; `test_req13_results_text_*`, `test_req7_*` and session tests; OpenAPI snapshot. Security review: yes.
  - **FU-P3-85b · server, image mode and raw hardening.** `?as=image` in the order of api §5.3's table (`Vary`, extension list, 20 MiB and 5 MiB, the signature and 50-megapixel check on the first chunk, sent as the first part of the body); the raw route's `(st_dev, st_ino)` check on every chunk; one `test_req14_image_*` per row, a 60000 × 60000 PNG, a file replaced between chunks. Security review: yes.
  - **FU-P3-85c · UI, preview page.** Boards LiteFilePreview, MLiteFilePreview and LiteFilePreviewStates first (rendered and looked at); then `/runs/<id>/results/file` (added to `static.ROUTES`): `stat` first, kinds, `LogViewer` props (`start`, `levels`, `gutterFrom`, `wrap`), Start / End and Load more, the 20,000-line cap, JSON with the depth pre-scan and 2 MiB cap, the CSV and TSV table, the image, PDF and binary states, every state of §4.4.1; Vitest (1 MiB of newlines, JSON 10,000 deep, a CSV with an unclosed quote, a big integer and a repeated key, joining chunks, names with `?`, `#`, `%` and `%2F`); Playwright on Chromium, Firefox and WebKit: an SVG in `<img>` runs and fetches nothing, a navigation to it downloads.
  - **FU-P3-85d · UI, explorer.** Board LiteResults redone as the RunOutputs-style card, MLiteResults made, LiteReportViewer's back link; kind badges, a file opening its preview, the Download icon button, sort with `aria-sort`, `&sort=`, `&q=` and `&focus=` in the URL, the filter and its empty state, the 1,000-entry text, phone rows; `runSearch` keeps `&task=` and `&attempt=`; the Snakemake Outputs tab's Preview through `stat`; Vitest and the Playwright smoke on the results browser.
  - **FU-P3-85e · server then UI, work directory.** The four `workdir` routes (listing, `stat`, `text`, `raw`; dot parts refused, staged inputs as the req. 13 note says, `410` and `409` as the Job files routes) with `test_req13_workdir_*`; then Browse work directory or "The work directory was removed" in the task sheet, the two `workdir` pages (in `static.ROUTES`) on the components of -85c and -85d, back to the sheet; boards LiteWorkdir, LiteTaskFiles and MLiteTaskFilesSheet. Security review: yes.
  - After the batch: `p3-batch` (simplify, Progress page, one figure, doc review); the guide [States, outputs and efficiency](../usage/states-outputs-efficiency.md) gains a "Files and previews" section.
- **Assumed (2026-11-08, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** every recommendation above.
- **Built differently (2026-11-09):** FU-P3-85e heads the work directory's card with the counts, not the task and the attempt: [#132](#132-assumed-the-work-directory-card-heading-keeps-the-counts-fu-p3-85e).

### #128 · Assumed: how much an escape sequence in a previewed file may hide (FU-P3-85a)

- **Covers:** step P3-fu85a (`autopilot/P3-fu85a`); finding [SEC-P3FU85A-02](code/P3-fu85a.md#findings); [api §5.3](../specs/api-and-data-model.md#53-run-files-explorer-and-preview), Shared changes (`strip_escapes`); the [review record](code/P3-fu85a.md).
- **Context:** `strip_escapes` removes an OSC (`ESC ]` or `0x9d`, up to a BEL, ST or `ESC \`) whole when its terminator comes within 4096 characters; otherwise only its introducer goes. The body may hold newlines, so a file can hide up to 4 KiB of whole lines from the preview (`strip_escapes('a\x1b]0;t\nsecret\nmore\x07b') == 'ab'`). The raw route and Download still give the file as it is. Before this step an OSC with no terminator hid the rest of the text, so the hidden span is smaller than it was.
- **Options:**
  - (a) keep 4096 characters, newlines included (built, as api §5.3 says);
  - (b) the OSC body stops at a newline, so a line is never hidden whole; a real OSC (a title, a hyperlink) has none **[to be validated]**;
  - (c) show a visible mark where a sequence was removed.
- **Recommendation:** (a) for 0.0.1, because the spec is built and tested; (b) in FU-P3-93 if Thomas wants the preview to be a faithful view of lines. **Assumed:** (a).
- **Why a question:** the choice is between hiding nothing a reader can see in the file's lines and keeping the one rule that also serves run logs and Job files, where a terminal program may print a long title.

### #129 · Assumed: the image size check (GIF first frame, zero sizes) and the file identity (FU-P3-85b)

- **Covers:** step P3-fu85b (`autopilot/P3-fu85b`); findings [SEC-P3FU85B-01, -02 and -03](code/P3-fu85b.md#findings); [api §5.3](../specs/api-and-data-model.md#53-run-files-explorer-and-preview), table step 7 and "Shared changes"; the [review record](code/P3-fu85b.md).
- **Context:** the image check reads the size a header declares in the first chunk. Three gaps, all matching the spec as written: (1) a GIF declaring a 1 x 1 screen and a first frame of 60000 x 60000 passes, and some decoders grow the canvas to the frame **[to be validated]**; (2) a width or height of 0 passes (`0 * n` is under 50 megapixels), and a JPEG with height 0 gets its height from a later DNL marker; (3) the file identity `(st_dev, st_ino)` is compared on a fresh open per chunk, so a delete-and-recreate that reuses the inode, or a rewrite in place, is not seen. The worst case of (1) and (2) is the tab of the user who opens the run's own output running out of memory. For (3) the checked header bytes are sent from memory, so only a GIF's later frames and the body after the header can change.
- **Options:**
  - (a) keep the check as the spec says and built (advisory; the safety against sniffing is `nosniff` and the CSP `sandbox`);
  - (b) in FU-P3-93: refuse a size of 0 for PNG, JPEG, WebP and a GIF screen; for a GIF also read the first image descriptor when it is in the chunk and refuse if its offset plus size is over the cap;
  - (c) in FU-P3-93: make the identity stronger, with `st_size` and `st_mtime_ns` added to it, or one descriptor held open for the whole response (a descriptor per streaming response in the file pool, which has a limit **[to be validated]**).
- **Recommendation:** (a) for 0.0.1, because the spec is built and tested; (b) is cheap and is the first to take into FU-P3-93; (c) with `st_size` and `st_mtime_ns` only if Thomas wants a stricter abort, since a descriptor per response costs pool slots. **Assumed:** (a).
- **Why a question:** the choice is between a preview check that stays a short, header-only rule and one that models each decoder's rules for a size the header does not give.

### #130 · Assumed: the file preview as built, open caps and phone gaps (FU-P3-85c)

- **Covers:** step P3-fu85c (`autopilot/P3-fu85c`); the open findings of its [review record](code/P3-fu85c.md#findings); [ui-spec §4.4.1](../specs/ui-spec.md#441-file-explorer-and-preview), note of 2026-11-09.
- **Context:** the preview is built and approved after four rounds. What stays open is minor: the 2 MiB cap on formatted JSON is checked after `JSON.stringify` (1 MiB of JSON, 63 levels deep, becomes about 68 million characters in 285 ms on the reviewers' host, so a phone tab can stall); search matches have no cap; the phone breadcrumb is not shortened; Reload does not read an image again; the `h1` takes no focus after a refusal; Firefox and WebKit were not run for the SVG check, which [api §5.3](../specs/api-and-data-model.md#53-run-files-explorer-and-preview) asks for.
- **Options:**
  - (a) ship 0.0.1 as built and take every item in FU-P3-94 after it;
  - (b) take the JSON cap and the search-match cap into FU-P3-94 before 0.0.1, since they are the only items that spend CPU or memory on a hostile file, and leave the rest for later;
  - (c) also add Firefox and WebKit to the preview spec in CI before 0.0.1.
- **Recommendation:** (b). The two caps are cheap (estimate the formatted size before building it, or lower the input size for the formatter; stop the search at a fixed number of matches) and the DOM and CPU budget is a stated rule of §4.4.1. (c) when the CI minutes allow, since the SVG check is the one that needs a real browser engine. **Assumed:** (b), by the standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30); until FU-P3-94 is built the preview stays as built.
- **Why a question:** the choice is between releasing a preview that can stall a tab on a hostile 1 MiB results file and holding 0.0.1 for a cap.

### #131 · Assumed: the status line of a lost task sheet follows the engine's words (FU-P3-85d)

- **Covers:** step P3-fu85d (`autopilot/P3-fu85d`); finding [CR-P3FU85D-r2-02](code/P3-fu85d.md#findings); [ui-spec §4.4](../specs/ui-spec.md#44-run-detail), "The engine's words" (UX-PAR-20), and §4.4.1, "Back to the task sheet".
- **Context:** when the task sheet cannot be reopened from `&task=&attempt=`, the page shows "This job's sheet could not be reopened." The line is built with "job's" for every engine, and its test runs on a Nextflow run. A Nextflow run reads "task" everywhere else on the screen.
- **Options:**
  - (a) keep "job's" for every engine, as built;
  - (b) the line takes the engine's word (`words(run.workflow.engine)`): "task's" on Nextflow, "job's" on Snakemake, with the test on both engines;
  - (c) a neutral line with no noun: "The sheet could not be reopened."
- **Recommendation:** (b), in FU-P3-97 or with FU-P3-96, which touches the same lines. It is the rule of the screen, and it costs one call and one test. **Assumed:** (b); until then the line is built as (a).
- **Why a question:** the choice is between one word that is wrong on one engine and a rule the rest of the screen already follows.

### #132 · Assumed: the work-directory card heading keeps the counts (FU-P3-85e)

- **Covers:** step P3-fu85e (`autopilot/P3-fu85e`); finding [CR-P3FU85E-02](code/P3-fu85e.md#findings); [ui-spec §4.4.1](../specs/ui-spec.md#441-file-explorer-and-preview), Layout and the note of 2026-11-09; board `LiteWorkdir`; part of the plan of [#127](#127-assumed-file-explorer-and-preview-fu-p3-85).
- **Context:** the spec says the work directory "uses the same card, headed 'Work directory · <task name> · attempt <n>'". The page's `h1` already reads that. The build and the board head the card "Work directory · n folders, m files", as the results card does.
- **Options:**
  - (a) keep the counts in the card heading, and read the spec's sentence as the `h1` (built);
  - (b) head the card with the task and the attempt, as the spec says, and drop the counts from the work directory;
  - (c) head the card with both, "Work directory · <task name> · attempt <n> · n folders, m files".
- **Recommendation:** (a). The counts say how much is listed, which the `h1` does not; (b) repeats the `h1` one line below it; (c) makes a long line. **Assumed:** (a); the ui-spec note says so.
- **Why a question:** the choice is between the spec's words and a card that matches the results card.

### #133 · Assumed: environments, local, SLURM, define a new one (FU-P3-86)

- **Covers:** Thomas's login1 item 2 ([decision log](../decisions/log.md#2026-11-09-environments-in-001-fu-p3-86-assumed)); [api §5.4](../specs/api-and-data-model.md#54-environments-001); [ui-spec §4.8.1](../specs/ui-spec.md#481-environments-in-001); [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 18 and §15.1 (one row); the [pre-review record](code/P3-fu86-spec.md), with the independent round R1.
- **Context:** today the executor is one value per server, set by `spectio init` (`--local` or SLURM), with one `[slurm]` partition and account; the Launch form says "there is nothing to choose in 0.0.1", and a run's facts show the server's executor, not the run's. The design adds named environments with typed defaults, chosen at Launch; it was revised after the independent pre-review R1 (`security-reviewer` changes 0/2/10, `ux-reviewer` changes 0/7/16). Nothing is built. In unattended mode each recommendation below is what FU-P3-86a to -86g build; an answer here changes the plan before the task it names.
- **Open choices, each with the recommendation (assumed):**
  1. **Where definitions live.** (a) `~/.spectio/environments.toml` in the shared home, read at every request with owner and mode checks and no symbolic link, through the file pool, written whole by the server (comments not kept), never overwritten when it is unsafe or has a mistake; no lock file, the NFS window an accepted risk (SEC-PRE-FU86-R1-04); (b) the database only; (c) inside `spectio.toml`. **(a)**: the database is a node-local index that a purge or another login node rebuilds from the run directories, so (b) would lose every definition; (c) would make the server rewrite the file that holds the engine commands.
  2. **Built-ins.** (a) `local` always, and `slurm` on a server set up with SLURM, both read only and from `spectio.toml`, with Duplicate to make an editable copy; (b) editable built-ins stored in the new file. **(a)**: one source for the `spectio init` values; (b) gives two places for the same partition.
  3. **Fields in 0.0.1.** (a) the executor, a label, one default profile per engine, SLURM partition, account, time and memory per job, local CPU and memory caps, every value a name of a closed character set or an integer; (b) also `qos`, GPUs, CPUs per task, a partition list, a free `clusterOptions`, environment variables, modules, an engine configuration file. **(a)**; from (b), named fields from an allow-list Later, free text never (req. 18). One profile per engine because Launch's Profile is one choice (UX-PRE-FU86-R1-01).
  4. **Local tasks on a SLURM server** (they run on the login node). (a) offered, capped by default at 2 CPUs and 8 GiB and labelled "the login node: keep them small" (login1 caps a user at 8 cores, and the EMBL wiki discourages computation there, [audit §7](../research/2026-11-08-embl-login-node-audit.md#7-login-node-policy)); (b) not offered on a SLURM server; (c) offered with no cap. **(a)**: you asked for local and SLURM; the caps keep a test run from asking for the user's whole slice; Snakemake gets `--cores` last, so `extra_args` or a profile cannot lift them (SEC-PRE-FU86-R1-02).
  5. **Runs root.** (a) one per server, as today; (b) one per environment, or a scratch work root. **(a)**: the rebuild, req. 10's owner checks and the file confinement read one root; (b) Later.
  6. **Key in the launch body.** (a) `environment` by name, with the values snapshotted into the run's manifest; (b) an `env_` ID as in api §5.2. **(a)**: the file holds the definitions and a rebuilt index gives new IDs; `environment_id` stays the 1.0 field.
  7. **The default.** (a) the server's built-in until the user presses Make default (stored in the file); (b) the last one used in this browser. **(a)**: the same default on every device and in the API.
  8. **Defining one from Launch.** (a) New environment opens the form in a dialog and selects the new one on Save; edit, delete and default on an Environments page in the sidebar; no `?env=` and no Manage link at Launch in 0.0.1 (UX-PRE-FU86-R1-20); (b) the page only, so Launch loses its form. **(a)**.
  9. **A changed or deleted environment.** (a) a run keeps the values it ran with, on its own row, and every per-run decision reads them (SEC-PRE-FU86-R1-01); Resume uses its parent's, with the launch rules applied again (SEC-PRE-FU86-R1-03); Copy to a new launch preselects the name with its current values; (b) Resume uses the current values. **(a)**: what ran is recorded and a resume does not change its jobs' requests behind the user's back.
  10. **Checking values against SLURM.** (a) not in 0.0.1: a wrong partition or account fails at the engine's first `sbatch` and the failure summary shows it; (b) a Check button and pickers from `sinfo` and `sacctmgr`. **(a)**: (b) adds controller load and a review of its own; Later.
- **Build plan** (one P3 batch, each task one PR, TDD, server before UI; boards before a screen's code; revised after R1, which moved the per-run snapshot first and split the launch from the routes):
  - **FU-P3-86a · server, the run's own environment.** `spectio.environments`: the strict model and validators shared by the routes, the runner and the rebuild, and the built-ins from `Settings` (labels, the `local` caps on a SLURM server, `usable: false` with its reason); a migration adds `runs.environment`, written at launch (the built-in of the server's kind until -86c) and at rebuild from the manifest (`not_recorded` without one); `failure.py` (`on_slurm`, the `sacct` call and its reason, `Accounting`) and `resume.py` (the copied command) read it, never `settings.executor` or an `environments` row; `ensure_tenancy` updates the built-in row by name; `environment` on `GET /runs/{id}` and `GET /runs`; `SlurmOpts.partition` and `account` gain the pattern; Snakemake values as Python string literals (SEC-PRE-FU86-01) and `--local-cores 2` on every SLURM launch. `test_req18_snapshot_*`, the `local`-to-`slurm` rename test. Security review: yes.
  - **FU-P3-86b · server, the environments file.** The one path function; the reads (`O_DIRECTORY|O_NOFOLLOW` directory, `openat` with `O_NOFOLLOW|O_NONBLOCK`, `fstat` checks, the 64 KiB + 1 read, the file pool and its timeout, the cache by identity) and the five states, `RecursionError` as `invalid`; the write (process lock, identity with SHA-256, render and parse back, `write_file` on the directory's descriptor, rename, never over an unusable file, a log line); per-item ETags; `spectio doctor` prints the path, state and default. `test_req18_file_*`. Security review: yes.
  - **FU-P3-86c · server, launch with an environment.** `environment` in `LaunchIn` and `POST /runs:validate`; the snapshot in `RunManifest`, the payload and `runs.environment`; the runner validates the payload strictly and builds `LaunchSpec` from it; `headscript.py` maps the fields as api §5.4's table says (`executor.$local`, `--cores <cpus>` last, after `extra_args` and a profile, a bare `--default-resources` then `--resources mem_mb`), with the type checks at the point of use; the head output's first line names the environment; Resume's rules; `environment` in the launch template. Security review: yes.
  - **FU-P3-86d · server, the routes.** `GET /environments`, `GET`, `POST`, `PUT` and `DELETE /environments/{name}` (`If-Match`, `*` refused), `:make-default`, in `create_app`'s conditional set; the four new problem slugs; `test_req18_routes_*`, `test_req18_routes_absent_on_tcp_slurm`, session, cross-site and `Origin` tests per route (req. 7); OpenAPI snapshot. Security review: yes.
  - **FU-P3-86e · UI, boards.** LiteEnvironments, LiteEnvironmentEdit, LiteEnvironmentsStates, MLiteEnvironments (four tabs at 360 and 320 px), MLiteEnvironmentEdit, LiteLaunchNewEnvironment; LiteLaunch and MLiteLaunch gain the Environment row (`local` selected on a SLURM server, the file `invalid`), LiteLaunchSnakemake with a profile chosen, LiteRunDetail and LiteStatesRun the Environment fact; each rendered and looked at; `ux-reviewer` on the boards.
  - **FU-P3-86f · UI, the Environments pages.** `NAV` gains Environments (sidebar and tab bar, the label rules of ui-spec §4.8.1) and its section colour; `/environments`, `/environments/new` and `/environments/<name>` in `static.ROUTES`; one form component (shared with -86g's dialog), the delete dialog and the focus after Delete and Make default, every state of ui-spec §4.8.1; Vitest (the field rules, hours and minutes to `time_min`, GiB to `mem_mib`, `412`) and the Playwright keyboard path (create, edit, make default, delete).
  - **FU-P3-86g · UI, Launch and run detail.** The Environment row (one, radios, a `<select>` over six) and its states, New environment in a dialog, the lines that follow the choice (no Executor row, the Tasks row, the Snakemake profile line), the profile prefill, Copy's environment and banner, Resume's lines; the run's Environment fact and the Executor row from the run (`RunHeader.tsx`); Vitest and the Playwright launch smoke on a defined environment.
  - After the batch: `p3-batch` (simplify, Progress page, one figure, doc review); a guide `docs/usage/environments.md` (choose, define, what each field becomes for each engine).
- **Assumed (2026-11-09, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** every recommendation above.
- **Recorded in FU-P3-86a (2026-11-09, CR-P3FU86A-01):** a run from before FU-P3-86 is `not_recorded` with every field null, whether the migration backfilled its row or a rebuild read its manifest, so it reads as not SLURM: its failure summary does not ask `sacct`. Keeping its old executor would hold only until a rebuild, since no manifest records it.
- **Recorded in FU-P3-86a, round 2 (2026-11-09, [review record](code/P3-fu86a.md#round-2-fix)):**
  - *Supersedes the "not SLURM" reading above (CR-P3FU86A-02, SEC-P3FU86A-01).* A `not_recorded` run is read as the built-in of the server's kind, the Resume rule of [api §5.4](../specs/api-and-data-model.md): on a SLURM server its failure summary asks `sacct` and its copied command is the SLURM one. A `not_readable` run has no copied command (`command: null`), its jobs are never asked of `sacct` and their reason is `not_found`, never `local`.
  - *A bad `[slurm]` value stops `serve`* (CR-P3FU86A-03): `SlurmOpts` checks partition and account, so `Settings()` raises and the server does not start until `spectio init` writes a valid value. The built-in `slurm` shown `usable: false` is reached only by a hand-built Settings.
  - *One `environments` row per built-in kind* (CR-P3FU86A-05): a 0.0.1 database re-initialised from local to SLURM holds a `local` and a `slurm` row, and the runs created before keep referencing the oldest through `runs.environment_id`; no decision reads that row (api §5.4).
- **Open after FU-P3-86a, round 3 (2026-11-09, [review record](code/P3-fu86a.md#findings)):**
  - *For FU-P3-86c* (SEC-P3FU86A-R3-01, -R3-02): a bare `--` in a Snakemake `extra_args` turns the trailing `--local-cores 2` into a target, so -86c decides how a bare `--` in `extra_args` is refused or kept before the cap; `runner/loop.py:284` (Resume) still builds the SLURM values from `settings`, where it must read the run's snapshot, and a `not_readable` parent needs the `422` on `environment` that api §5.4 gives Resume.
  - *For the batch `code-simplifier`* (CR-P3FU86A-R3-02, CR-P3FU86A-06): a test-readability simplification and one more simplify item of round 1.
  - *Closed in the docs:* the `not_readable` to `not_found` mapping (CR-P3FU86A-R3-01) is in api §5.4, note "Built 2026-11-09, FU-P3-86a".

### #134 · Decided and assumed: tables in AG Grid; TIFF, OME-TIFF and OME-Zarr viewers (FU-P3-101, FU-P3-102)

- **Thomas, 2026-11-09 (decided):** "Il faut utiliser ag grid pour display les tables", and add OME-Zarr and OME-TIFF to the list of viewers, with TIFF among the image formats.
- **Today:** the file preview shows CSV and TSV in a plain HTML table (500 rows, 50 columns, [ui-spec §4.4.1](../specs/ui-spec.md)); the image viewer takes PNG, JPEG, GIF, WebP and SVG ([api §5.3](../specs/api-and-data-model.md), image table row 4); HTML reports open in the sandboxed report viewer; OME-Zarr is listed for the evidence viewer plugin ([architecture §2](../specs/architecture-plugins-and-packaging.md), Viv and Vizarr in [synthesis](../specs/synthesis.md)).
- **FU-P3-101 · AG Grid for every table (0.0.1, joins FU-P3-88).** AG Grid Community for the preview's table and the app's data tables (runs list, tasks, results explorer) where sort, filter and virtual scrolling help. Licence MIT for Community **[to be validated]**; keyboard and screen-reader support against ui-spec §4.11 **[to be validated]**; bundle size measured before adoption. A spec note in ui-spec first, as for FU-P3-85.
- **FU-P3-102 · TIFF, OME-TIFF and OME-Zarr viewers (recommended: after 0.0.1).** Browsers do not render TIFF in `<img>` except Safari **[to be validated]**, so TIFF needs a decoder (geotiff.js) or a server-side thumbnail; OME-TIFF and OME-Zarr need a WebGL viewer (Viv, or Vizarr in an iframe), tiles read through the run's file routes, one active viewer at a time, a thumbnail on phone (synthesis). Recommended after 0.0.1 because it adds a WebGL dependency, a tile route and its security review; the recognised kinds (`.tif`, `.tiff`, `.ome.tif`, `.ome.tiff`, `.ome.zarr`) are named in the explorer now, with Download.
- **Assumed (2026-11-09, [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** FU-P3-101 in 0.0.1 with FU-P3-88.
- **Decided (Thomas, 2026-11-09, later the same day):** "Mets les viewer mtn": FU-P3-102 joins 0.0.1 and starts now, with a spec note and its security pre-review first, as for FU-P3-85.
- **Design:** [#135](#135-assumed-tiff-ome-tiff-and-ome-zarr-viewers-in-001-fu-p3-102).

### #135 · Assumed: TIFF, OME-TIFF and OME-Zarr viewers in 0.0.1 (FU-P3-102)

- **Covers:** Thomas, 2026-11-09, "Mets les viewer mtn": FU-P3-102 is in 0.0.1 and starts now ([#134](#134-decided-and-assumed-tables-in-ag-grid-tiff-ome-tiff-and-ome-zarr-viewers-fu-p3-101-fu-p3-102)); [decision log](../decisions/log.md#2026-11-09-tiff-ome-tiff-and-ome-zarr-viewers-in-001-fu-p3-102-assumed); [api §5.3.1](../specs/api-and-data-model.md#531-imaging-viewers-fu-p3-102); [ui-spec §4.4.1](../specs/ui-spec.md#441-file-explorer-and-preview), note of 2026-11-09, imaging; [dev-env §15.3](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts) req. 19; the [pre-review record](code/P3-fu102-spec.md), with the independent round R1.
- **Context:** the preview names TIFF, OME-TIFF and OME-Zarr and offers Download only. The design reads them in the browser through the raw routes that exist, with two new values of `as` and a bounded `Range`; no new route, no listener, no remote URL. It was revised after the independent pre-review R1 (`security-reviewer` changes 0/2/7, `ux-reviewer` changes 0/4/11). Nothing is built. In unattended mode each recommendation below is what FU-P3-102a to -102g build; an answer here changes the plan before the task it names.
- **Open choices, each with the recommendation (assumed):**
  1. **The viewer.** (a) Viv 0.23.0 as a library in the page, for OME-TIFF and OME-Zarr, given files the page opened itself; (b) Vizarr in an `<iframe>` (`?source=`); (c) a server-side thumbnail only. **(a)**: Vizarr is an application, not an npm library, and a frame that reads the API with the session undoes req. 14; (c) needs an image stack on the server and shows no channels. Vizarr and Neuroglancer as "Open in" links Later.
  2. **A plain TIFF.** (a) geotiff.js to a 2D canvas, no WebGL, the image caps (50 megapixels); (b) Viv for every TIFF. **(a)**: most `.tif` outputs are one plane (plots, gels), and the same flat view serves the phone and a browser without WebGL 2. A `.tif` with OME-XML is offered the viewer.
  3. **The CSP.** (a) add `'wasm-unsafe-eval'` to `script-src` and `worker-src 'self'`, no `blob:` anywhere, for every screen (one CSP), recorded as an accepted risk; (b) no WebAssembly: refuse `blosc`, `lz4` and `zstd` Zarr stores; (c) also `blob:` workers, to use geotiff's default pool. **(a)**: Blosc is common in microscopy Zarr, `'wasm-unsafe-eval'` allows no JavaScript `eval`, and our own worker file avoids `blob:`. TIFF needs no WebAssembly: LZW uses geotiff's JavaScript decoder, capped (R1). Reserved to you: any need for `'unsafe-eval'` or `blob:`, or a supported browser without `'wasm-unsafe-eval'` (req. 19 stop rule).
  4. **The data path.** (a) the raw routes with `as=tiff` and `as=zarr`, one closed `Range` of at most 8 MiB (open-ended refused), the 1 GiB cap lifted for TIFF ranges, a Zarr key of at most 16 MiB, 3 imaging read slots per server, and the request budget in the page (3 in flight, 2,000 requests, 256 MiB per view) through the page's own geotiff client and Zarr store; (b) a tile route that decodes on the server. **(a)**: the confined walk stays the only reader; (b) moves the decoding risk to the server.
  5. **OME-Zarr in a work directory and behind links.** (a) the dot rule kept and middle-part links not followed: Zarr v3 reads from a work directory, Zarr v2 only from results, and a v2 store published as a link cannot be opened in 0.0.1 (a final state with Copy path); (b) an exception for the four v2 metadata names below a `.ome.zarr` part with `as=zarr`. **(a)**: the dot rule keeps `.command.env` out of the work-directory routes; (b) needs its own review. This is the choice most likely to bite: Nextflow publishes by link by default **[to be validated]**, and NGFF 0.4 stores are Zarr v2.
  6. **Channel controls.** (a) minimal: a switch per channel, contrast ranges on the rows that are on, 6 on at once, a filter above 12 channels, fixed colours, Z and T sliders, zoom buttons and keys, the view in the URL; (b) also colour pickers, look-up tables, 3D. **(a)** in 0.0.1; (b) Later.
  7. **Phone.** (a) the first plane of the largest level at most 2,048 px a side, in the flat view, with "Open on a larger screen" and Copy link; (b) Download only. **(a)**.
  8. **Decode caps** (req. 19): 50 megapixels a flat plane, 4,096 px tiles, 8 MiB stored and 64 MiB decoded per tile or chunk, 10,000 planes and IFDs with loop detection, 8-, 16- and 32-bit samples (no 64-bit float), a compression and codec allow-list, every decoder's output capped at its declared size, 10 s per decode, one file per OME-TIFF view. **(a)** these; raised only with a measured case (FU-P3-102e measures the 2,000-read budget on an mcmicro-size image).
  9. **Versions.** (a) `geotiff` 2.1.3 and `zarrita` 0.5.4, the ranges Viv 0.23.0 takes, with deck.gl 9.4.1 and luma.gl 9.4.2, exact pins; (b) `geotiff` 3.0.5, the latest, with an override for Viv. **(a)**: one copy of each in the bundle, and Viv is tested on 2.x. deck.gl 9.4.1 is 12 days old on 2026-11-09; 9.4.0 (2026-09-05) is the fallback if the build finds a regression.
- **Build plan** (one P3 batch, each task one PR of one module and at most about 300 changed lines, so it fits the 10 to 15 minute cycle, 30 at most, of [autopilot §13](../playbooks/autopilot.md#13-a-shorter-build-cycle-thomas-2026-11-09) item 5; TDD, server first, boards before a screen's code). Seven tasks after R1: the server work and the viewer work each grew past one task.
  - **FU-P3-102a · server, the imaging reads.** `api/results.py` `raw_response` and `files/results.py`: `as=tiff` and `as=zarr` in the order of api §5.3.1's table (names, the Zarr key grammar without `.zmetadata`, `Sec-Fetch-Dest: empty`, the 16 MiB key cap, one closed `Range` of at most 8 MiB + 1 byte, the 1 GiB cap lifted for TIFF ranges, `206` and `Content-Range`); `open_raw` told how many bytes to read first (4 for `as=tiff`, none for a Zarr range) and the range read from its own start, with the identity check per chunk; middle-part links refused below a `.ome.zarr`; one `test_req14_imaging_*` per row, the read-amplification test, the 2 GiB sparse file, the work-directory dot rule; OpenAPI snapshot. Security review: yes.
  - **FU-P3-102b · server, the slots, the script refusal and the CSP.** The 3-slot semaphore for imaging reads (`503` at once); step 0 on every raw route (no `script`, `worker`, `sharedworker`, `serviceworker`) and no `Service-Worker-Allowed`; `static.py` `CSP` gains `'wasm-unsafe-eval'` and `worker-src 'self'`; the header test (no `'unsafe-eval'`, no `blob:`); session and cross-site tests on both `as` values. Security review: yes.
  - **FU-P3-102c · UI, boards.** LiteImageViewer (three channels, 40 channels with the filter, RGB, TIFF with OME-XML, the status lines), LiteImageViewerStates (every state of ui-spec §4.4.1's imaging note), MLiteImageViewer (360 and 320 px), the three rows in LiteResults and the OME-Zarr folder page's Open as an image; rendered and looked at; `ux-reviewer` on the boards.
  - **FU-P3-102d · UI, the TIFF reader and the flat view.** `web/src/runs/imaging/`: `geotiff` 2.1.3 pinned; the kinds in `preview.ts` and the `*.ome.zarr` exception to the folder redirect of `FilePreview.tsx`; the page's geotiff client (pinned URL, request and byte budget, bounded block cache), the IFD walk with its caps and loop set, the one-file OME-XML check; the decoder worker of our own (the pool's messages, an error answer, the 10 s end), the compression allow-list, the capped Deflate and LZW decoders; the flat view (grey, RGB, the percentile stretch, page 1 of n), Actual size, the phone's first plane and Open on a larger screen; the states; Vitest with the crafted TIFF fixtures of req. 19. Security review: yes (a new parser of untrusted bytes).
  - **FU-P3-102e · UI, the OME-TIFF viewer.** `@hms-dbmi/viv`, deck.gl and luma.gl pinned as req. 19; the lazy chunk; the opened images handed to Viv (the entry point **[to be validated]**); one viewer at a time and its WebGL context released; Z and T, zoom keys, buttons and the key line, the black backdrop, the WebGL-missing fall-back, the status line (budget, tile errors, Reload keeping the view); the 2,000-read measure on an mcmicro-size fixture; `npm ls --all`, licences, install scripts, third-party notices, `npm audit --omit=dev`, the prototype fixtures, the chunk's size; Playwright on three engines with the `securitypolicyviolation` listener. Security review: yes (dependencies).
  - **FU-P3-102f · UI, the channel panel and the view in the URL.** The channel list ("n of m on", the switches, contrast ranges on the rows that are on, the domain, step and clamp, Reset, the filter above 12 channels, its own scroll region, the 7th-channel line), the RGB case, `&viewer=`, `&z=`, `&t=`, `&ch=` with a history replace; Vitest on the controls and their names, the 40-channel case.
  - **FU-P3-102g · UI, the OME-Zarr viewer.** The page's Zarr store (`get`, `getRange`, the key grammar, the suffix range through `stat`, `404` as absent, the request log and budget) given to `loadOmeZarrFromStore`; the metadata caps (every metadata key 1 MiB and the depth pre-scan), the codec allow-list and the Blosc size check; the flat view through zarrita alone (phone, no WebGL); the folder row opening the preview, Browse folder, the not-OME, plate, labels, work-directory v2 and both link states; Vitest with the crafted Zarr fixtures, Playwright on three engines. Security review: yes.
  - After the batch: `p3-batch` (simplify, Progress page, one figure, doc review); the guide [States, outputs and efficiency](../usage/states-outputs-efficiency.md) gains "Images and OME files" in its files section.
- **Assumed (2026-11-09, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** every recommendation above.

### #136 · Assumed: the environments file, launches while it is unreachable, and what a 409 says (FU-P3-86b to -86d)

- **Covers:** step P3-fu86bcd (`autopilot/P3-fu86bcd`); findings [CR-P3FU86BCD-04 and -05](code/P3-fu86bcd.md#findings) (round 1); [api §5.4](../specs/api-and-data-model.md#54-environments-001), the note "Built 2026-11-09, FU-P3-86b to -86d"; [ui-spec §4.8.1](../specs/ui-spec.md#481-environments-in-001); part of the plan of [#133](#133-assumed-environments-local-slurm-define-a-new-one-fu-p3-86).
- **Context:** the file, the launch with `environment` and the six routes are built. Two behaviours differ from, or were not settled by, the text of api §5.4.
- **Open choices, each with the recommendation (assumed):**
  1. **A launch with no `environment` while the file is `unreachable`** (ESTALE, EIO, or the pool's timeout). (a) it runs on the server's built-in, as it does while the file is `refused` or `invalid` (built); (b) `503 runner-offline`, since the user's default may be a file environment on another account or partition that the server cannot read; (c) (a), with a notice in the `201` answer. **(a)**: the spec says launches with a built-in work in every state, and the run's facts and the first line of `head.out` name the environment it used; (b) stops every launch of a user who never made an environment, for a file they have not got; (c) is a field the screens do not read yet.
  2. **What `409 environments-file-changed` means.** (a) the file changed between the start of a write and its rename, a window of a few milliseconds (built); a stale list is caught per item (`412` on `PUT` and `DELETE`, `409 environment-exists` on `POST`); (b) the write also carries the identity of the list the client read, so any hand edit since that read is a 409, as api §5.4 says ("the read the client edited from") and as ui-spec §4.8.1 words it ("The file changed on disk since this page read it"). **(a)**: per-item ETags already stop two tabs; (b) adds a header or a body field to six routes for a hand edit during a form, and the screens (FU-P3-86e to -86g) can add it then.
- **Why a question:** (1) chooses between a launch that runs and a user's unseen default; (2) chooses between the text of the spec and a smaller API.

### #137 · Assumed: environments boards, first part: what is deferred and what an unusable card shows (FU-P3-86e)

- **Covers:** step P3-fu86e (`autopilot/P3-fu86e`); findings [CR-P3FU86E-04 and -05](code/P3-fu86e.md#findings) and [SEC-P3FU86E-01 and -02](code/P3-fu86e.md#findings) (round 2); [ui-spec §4.8.1](../specs/ui-spec.md#481-environments-in-001), the Boards line and the unusable line; part of the plan of [#133](#133-assumed-environments-local-slurm-define-a-new-one-fu-p3-86).
- **Context:** the worker drew three new boards, changed three, and left seven for a second part, FU-P3-86e2. The seven hold states that carry the security messaging of api §5.4 (the `refused` file, the delete dialog, 412 and 409 with Reload). Separately, the unusable built-in `slurm` card prints the rejected `spectio.toml` value, which no spec line decided.
- **Open choices, each with the recommendation (assumed):**
  1. **When the seven boards are drawn.** (a) FU-P3-86e2 comes before FU-P3-86f and -86g, so no screen is built without its board (the rule of the board conventions); (b) the screens of -86f start from the first part and FU-P3-86e2 runs beside them; (c) skip the boards and draw the states in the code. **(a)**: the states in question are the ones that say "Spectio will not change it" and ask for Reload, which are the costly ones to get wrong in code; (b) is faster but the code would be the design; (c) has no review of the board kind.
  2. **What an unusable built-in card shows of the rejected value.** (a) the field name only, in the server's `unusable_reason` ("partition in spectio.toml is not a valid name: run spectio init"), and a summary with no value from the file (what the built code returns); (b) the value too, cut to a length and with control and format characters stripped, so the user sees what to fix; (c) the value, as drawn. **(a)**: the user can read `spectio.toml`, the reason names the field and the command, and (b) and (c) let a hand-edited file put bidi or format characters or a long string into a page; the built server already returns (a), so the board changes, not the API.
  3. **Where the phone cards link until `MLiteEnvironmentEdit` exists.** (a) to the desktop form, as drawn, with the follow-up named in the spec; (b) to nothing (cards not links) on the boards until the phone form is drawn. **(a)**: the board is a design source, FU-P3-86e2 draws the target and relinks.
- **Why a question:** (1) orders the screens against their boards; (2) chooses between showing a file's bytes and sending the user to the file; (3) chooses between a link that leads to the wrong size of form and a card that cannot be opened.
- **Assumed (2026-11-09, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a) in each choice.

### #138 · Assumed: step 0 refuses four destinations, slot order, and refused names (FU-P3-102b)

- **Covers:** step P3-fu102b (`autopilot/P3-fu102b`); findings [SEC-P3FU102B-03, -R2-02 and -R3-02](code/P3-fu102b.md#findings) (the worklets), [CR-P3FU102B-R2-02](code/P3-fu102b.md#findings) (the slot order) and [SEC-P3FU102B-R3-04](code/P3-fu102b.md#findings) (refused names); [api §5.3.1](../specs/api-and-data-model.md#531-imaging-viewers-fu-p3-102), the note "Built 2026-11-09, FU-P3-102b"; part of the plan of [#135](#135-assumed-tiff-ome-tiff-and-ome-zarr-viewers-in-001-fu-p3-102).
- **Context:** steps 0 and 9 are built as the table of api §5.3.1 and its Caps line say. Three points the text did not settle, or settled twice. None blocks the next task.
- **Open choices, each with the recommendation (assumed):**
  1. **Which `Sec-Fetch-Dest` values step 0 refuses.** (a) the four the table names, `script`, `worker`, `sharedworker`, `serviceworker` (built); `audioworklet`, `paintworklet` and `json` are stopped by the MIME types (`application/octet-stream`, an image type, `text/html`, `text/plain`) and `nosniff`; (b) also those three, so the refusal does not depend on the MIME check. The reviewers raised it in all three rounds, as defence in depth, not a hole. The list of script-like destinations is the reviewers' reading of the Fetch standard, **[to be validated]**. **(a)**: it is what the spec and its tests say; (b) is a one-line change in `SCRIPT_DESTS` and a test per value, if you want the second layer.
  2. **Where the read slot sits in the order of the table.** (a) before the pool, so before steps 1, 7, 8 and 10 (built): while all three slots are busy, a read that would be `404`, `413` or `422` is `503`; (b) after step 8, as the table is numbered, so those three answers stay exact but a bad request needs a pool job (the step-1 checks run in the pool) and can queue on a stalled mount. **(a)**: the slot exists to keep reads off the pool, and the Caps line says "taken before the pool" (SEC-PRE-FU102-R1-03).
  3. **A name that steps 4 and 5 will refuse.** (a) it takes a slot and a 4-byte pool read first, then `422` (built; `_imaging_name` runs after `open_raw`); (b) check the name before the slot, since the checks are pure functions of the path. A request is cheap, but on a stalled mount a refused request holds a slot until its pool job returns. **(a)** for now, with (b) as the follow-up of the server: it moves a check, not behaviour a client can see, except under load.
- **Why a question:** (1) is a security hardening the spec left out; (2) is a contradiction in the spec that the code resolved one way; (3) changes which requests can use up the scarce slots.
- **Assumed (2026-11-09, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (1a), (2a), (3a).

### #139 · Assumed: Performance, per run and across runs (FU-P3-105)

- **Covers:** Thomas, 2026-11-09: a part like Nextflow's performance reports, plotly graphs across the jobs of one step to see efficiency, Nextflow's stats, SLURM job efficiency for Snakemake through the plugin's options, a dedicated part with stats for one run and across runs, filtered on time, date and partition; [decision log](../decisions/log.md#2026-11-09-performance-per-run-and-across-runs-fu-p3-105); [schedulers §3.7](../specs/schedulers-and-monitoring.md#37-performance-measures-per-attempt); [api §5.5](../specs/api-and-data-model.md#55-performance-002) and the §5.4 and §7 notes of 2026-11-09; [ui-spec §4.12](../specs/ui-spec.md#412-performance-002); the [pre-review record](code/P3-fu105-spec.md), revised after its independent round [R1](code/P3-fu105-spec.md#r1-independent) and the SLURM polling audit of 2026-11-09.
- **Context:** schedulers §3.6 already computes CPU and memory efficiency per job and per process (P3 Task 34) and stays the owner of the formulas. This design adds what is kept per attempt (run time, wait, peak virtual memory, I/O, partition), one table for it, three routes for one run and across runs, and two screens. Rule written into §3.7 (Thomas, 2026-11-09: do not overload SLURM, no extra polling): SLURM values come from one `sacct` sweep per run at its end through the existing limiter (job IDs, `--user`, a bounded `-S`/`-E` window); with `[slurm] accounting = false` they are absent; the across-runs page reads Spectio's database only. Nothing is built.
- **Decided (Thomas, 2026-11-09):** FU-P3-105 is in **0.0.2**, not 0.0.1.
- **Open choices, each with the recommendation (assumed):**
  1. **Release.** Decided above: 0.0.2.
  2. **The chart library.** (a) plotly.js, the `plotly.js-cartesian-dist-min` partial bundle (box, scatter, bar, histogram among its traces), MIT, pinned at 4.1.2 (2026-10-05; 4.2.0 of 2026-10-29 is under two weeks old), about 1.5 MB minified and 500 kB gzipped, a lazy chunk on desktop only; (b) a custom plotly bundle of box, scatter and bar only, built from the source (smaller, a build step to keep); (c) charts drawn in HTML and SVG by Spectio (no dependency, no hover). **(a)**, as Thomas asked for plotly. Evidence, read in the npm tarballs on 2026-11-09 ([record](code/P3-fu105-spec.md)): no `eval(`, no `new Function`, no `blob:` string; the one `Function(...)` constructor is the `function-bind` fallback, used only where `Function.prototype.bind` is missing, which no supported browser lacks; `URL.createObjectURL` is used only by image export and download, which the screens turn off (mode bar off). Plotly adds `<style>` rules, which `style-src 'unsafe-inline'` already allows. The evidence is that tarball audit, re-checked on 4.1.2 by `security-reviewer` in R1 (integrity `sha512-3UkyAT7/U8f3sOLavLnUjA6mqFmnqEe246GZhxT0J3TT9oZ0mh6SgwsL1yo/3/4xfmRSDFdGOxe+EsvT2XiE0g==`, no dependency, no install script), not the dist README. That the bundle runs with no CSP report is **[to be validated]** in the FU-P3-105g Playwright test with the `securitypolicyviolation` listener. **Stop rule (reserved to you):** any change to a CSP directive stops the build and asks; the fallback is (c).
  3. **Where values are stored.** (a) a table `attempt_metrics`, typed columns, the run's identity and `project_id` copied in, five indexes, filled for old runs from what is stored; (b) columns on `attempts`; (c) computed on read from `attempts.resources` and `sacct.json`. **(a)**: the across-runs filters need indexes, and (c) would read `sacct.json` of every run in the range.
  4. **Where the Snakemake SLURM efficiency comes from.** No longer a choice (Thomas, 2026-11-09, SLURM budget): Spectio's own end-of-run `sacct` sweep only; the plugin's `--slurm-efficiency-report` is never passed, and refused in `extra_args`, since it makes one more `sacct --name` with no `-S`, drops the `batch` and `extern` rows and runs only on a clean shutdown. The `efficiency_report` environment field is dropped.
  5. **Retention of per-task metrics.** (a) a row per ended attempt, kept as long as its run, deleted with it; (b) per-process aggregates only after N days. **(a)**: about 200 bytes a row; revisit when a server passes 1,000,000 rows.
  6. **Caps.** (a) per run, at most 2,000 points per process and 20,000 per answer (statistics over every attempt); across runs, at most 366 days, 500 groups and 1,000,000 rows scanned, else `422 range-too-wide`; (b) no cap on scanned rows. **(a)**.
  7. **Which attempts count.** (a) each task's last attempt by default, `attempts=all` on request, as §3.6's aggregate; (b) every attempt by default. **(a)**: retries for memory would otherwise pull the medians down.
  8. **Phone.** (a) no plotly on the phone, HTML range bars and cards; (b) plotly on the phone too. **(a)**: a 500 kB chunk for a 360 px screen.
  9. **Where the page sits.** (a) a top-level sidebar item after Runs, and a tab in Run detail after Tasks; (b) a section of Runs. **(a)**: Thomas asked for a dedicated part.
- **Build plan** (0.0.2, one P3 batch; each task one PR of one module, at most about 300 changed lines, about 15 minutes, 30 at most, [autopilot §13](../playbooks/autopilot.md#13-a-shorter-build-cycle-thomas-2026-11-09) item 5; TDD, server first, boards before a screen's code):
  - **FU-P3-105a · server, the table and the Nextflow values.** The migration (`attempt_metrics` with `project_id`, the five indexes, the fill from the database only), the run-move update, rows deleted with the run, the background `sacct.json` fill (per-run marker, strict reader, file pool); the Nextflow projector keeps the §3.7 trace keys and writes the row at `onTaskComplete`; the ingest checks; tests: a FIFO `sacct.json` does not delay boot, a symlinked one fills nothing, a rebuild gives the same rows with no `sacct` call.
  - **FU-P3-105b · server, the Snakemake values.** The benchmark read as a file-pool task off the writer (a blocked file delays no event), `max_vms`, `io_in`, `io_out` through `_number`; local and SLURM; units and nulls tested.
  - **FU-P3-105c · server, the end-of-run sweep.** `Start` in `sacct.FORMAT`; one sweep per run through `SacctLimiter` (IDs in batches of 100, `--user`, `-S` launch − 5 min, `-E` end + 5 min), one follow-up 10 min later for missing IDs; none with `accounting = false`; `--slurm-efficiency-report*` refused in `extra_args`; a test that a run costs one sweep and at most one follow-up, and no call while active. Security review: yes.
  - **FU-P3-105d · server, `GET /runs/{id}/performance`.** Who may read, statistics on read with `min_task`/`max_task`, the quartile method, the caps and `stride`, `pending_accounting`, `jobs`, the waste lines, the cache of ended runs; OpenAPI snapshot.
  - **FU-P3-105e · server, the across-runs routes.** `/performance:summary`, `/performance/attempts`, `/performance/facets`; who may read, input maps and caps, the time budget, `429` limits, `range-too-wide`, `tz=`, `totals`, paging; `test_perf_tenancy_*`, the 1.2-million-row and concurrency tests; a query-plan test that each filter uses an index on SQLite. Security review: yes.
  - **FU-P3-105f · UI, boards.** The board list of ui-spec §4.12; rendered and looked at; `ux-reviewer`.
  - **FU-P3-105g · UI, plotly and the Performance tab.** The pinned bundle (integrity, `npm ci --ignore-scripts`) as a lazy chunk, the frozen config, the escape helper, the CSV prefix; the box chart, controls, Chart | Table, the AG Grid table, the waste lines, refresh; By process retired; Playwright with the CSP listener and the markup test; AG Grid's CSV `blob:` check. Security review: yes (a dependency).
  - **FU-P3-105h · UI, the Performance page, filters and table.** The filters and controls in the URL, the facets, the paged table, the states.
  - **FU-P3-105i · UI, the Performance page charts and the phone.** The three charts and their tables, the phone cards, sheets and trend list, the lite More key and sheet.
  - After the batch: `p3-batch` (simplify, Progress page, one figure, doc review); the guide [States, outputs and efficiency](../usage/states-outputs-efficiency.md) gains a Performance section.
- **[to be validated]:** a tagged-release copy of Nextflow's `ReportSummary.groovy` and `ReportTemplate.js` line numbers; the benchmark's `io_in`, `io_out` and `max_vms` units; `MaxDiskRead`/`MaxDiskWrite` without the I/O accounting plugin; the quartile method against Nextflow's report; the row size on SQLite; plotly under the CSP in three browsers; the 5 s query budget; whether AG Grid's CSV download uses a `blob:` URL; that a terminal run gets no sweep; the general SLURM query budget, a separate step.
- **Assumed (2026-11-09, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** choices 2, 3 and 5 to 9, each (a); choice 4 decided by the SLURM budget.

### #141 · Assumed: environments boards, second part: Duplicate while the file is not ok, and the four boards left (FU-P3-86e2)

- **Covers:** step P3-fu86e2 (`autopilot/P3-fu86e2`); finding [CR-P3FU86E2-02](code/P3-fu86e2.md#findings); [ui-spec §4.8.1](../specs/ui-spec.md#481-environments-in-001), the file's state line and the Boards line; part of the plan of [#133](#133-assumed-environments-local-slurm-define-a-new-one-fu-p3-86) and a follow-up of [#137](#137-assumed-environments-boards-first-part-what-is-deferred-and-what-an-unusable-card-shows-fu-p3-86e), choice 1.
- **Context:** the worker drew three of the seven deferred boards. In the `refused` panel Duplicate is enabled while New environment waits; Duplicate opens the same create form, so the user fills it and Save gets `409 environments-file-unusable`. The spec listed only New environment, Edit, Delete and Make default as waiting. Four boards are still to draw: `MLiteLaunch`, `LiteLaunchSnakemake`, `LiteRunDetail` and `LiteStatesRun`.
- **Open choices, each with the recommendation (assumed):**
  1. **Duplicate while the file is not `ok` or `missing`.** (a) it waits like New environment, `aria-disabled` with the same reason; (b) it stays enabled and the form's Save shows the file's state; (c) it opens the form read only. **(a)**: one rule, "anything that would write waits", and the user is not sent to a form that cannot save; (b) is the dead end the reviewer found; (c) is a new state to draw and test.
  2. **When the four boards are drawn.** (a) a further board task, before FU-P3-86f and -86g, as #137 chose for the seven; (b) beside the screens of -86f; (c) skipped. **(a)**: `LiteRunDetail` and `LiteStatesRun` carry the Environment fact and `MLiteLaunch` the phone Environment row, which -86f and -86g build; the rule of the board conventions is no screen without its board.
- **Why a question:** (1) chooses between a consistent rule and a smaller list of waiting actions; (2) orders the screens against their boards for a second time.
- **Assumed (2026-11-09, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a) in each choice. The spec says so for choice 1; the Duplicate button in the `refused` panel is changed by the next board task.

### #140 · Assumed: imaging viewer boards, first part: what is deferred and the colour of an off channel (FU-P3-102c)

- **Covers:** step P3-fu102c (`autopilot/P3-fu102c`); findings [CR-P3FU102C-02](code/P3-fu102c.md#findings) (round 1) and the deferred boards; [ui-spec §4.4.1](../specs/ui-spec.md#441-file-explorer-and-preview), the Channels bullet and the Boards line; part of the plan of [#135](#135-assumed-tiff-ome-tiff-and-ome-zarr-viewers-in-001-fu-p3-102).
- **Context:** the worker drew two boards, `LiteImageViewer` (four variants) and `MLiteImageViewer`, and left `LiteImageViewerStates`, the three `LiteResults` rows and the OME-Zarr folder page's Open as an image for a second part, FU-P3-102c2. Separately, the first draft of the 40-channel variant showed each off channel as "<colour> when on", with the colour taken from the channel index mod 6; channels 1 and 7 are then both Blue, and switching on channel 7 while channel 1 is on draws two channels in one colour. No spec line said what an off channel shows.
- **Open choices, each with the recommendation (assumed):**
  1. **When the second part is drawn.** (a) FU-P3-102c2 comes before any code that draws a state or one of the three rows (the states of FU-P3-102d, the folder row of -102g); the TIFF reader of FU-P3-102d1, which draws nothing, goes on; (b) FU-P3-102d and -102g start from the text of ui-spec §4.4.1 and FU-P3-102c2 runs beside them; (c) skip the boards and draw the states in the code. **(a)**: the states carry the cap reasons and the link cases of req. 19, which are the costly ones to get wrong in code; (b) is faster but the code would be the design; (c) has no review of the board kind.
  2. **What an off channel shows.** (a) "Off" with a grey swatch and no colour; when switched on it takes the metadata's colour, else the first palette colour no channel that is on already uses; (b) the colour it would take, as first drawn ("Blue when on"), from the channel index mod 6; (c) a fixed colour per index kept while off, clashes accepted. **(a)**: two channels that are on never share a colour, and the label promises nothing the screen cannot keep; (b) and (c) can show the same colour on two channels. FU-P3-102f builds the rule.
- **Why a question:** (1) orders the screens against their boards; (2) decides what the channel panel promises before the user switches a channel on.

### #142 · Assumed: what "first-seen order" means for a Snakemake rule (FU-P3-107)

- **Covers:** step P3-fu107 (`autopilot/P3-fu107`); [ui-spec §4.4](../specs/ui-spec.md) ("rules in first-seen order", the note of 2026-11-08 and its FU-P3-90 amendment); [api §5](../specs/api-and-data-model.md) (`/processes` "follow first-seen order, the order of the task IDs", and `pipeline_order`); follow-up of [#126](#126-assumed-where-a-rule-that-is-in-no-rule-graph-is-listed-fu-p3-90).
- **Context:** login1 retest 2026-11-09 (main f31a3a6): the Summary table headed "Rule, first-seen order" was alphabetical, because the freeze took the rules in the order of `rules.txt`, which `snakemake --list-rules` sorts by name (snakemake/workflow.py:734-740, 9.27.1 installed); and Pipeline order put `align` last, after `all`, because a rule in no rule graph went after every graph rule even once its jobs had run right after `split`.
- **Open choices, each with the recommendation (assumed):**
  1. **The list's order for Snakemake.** (a) the rules by their first job, then the rules with no job yet in the rule files' order (built); (b) always the rule files' order. **(a)**: api §5 defines first-seen as the order of the task IDs; (b) is what ui-spec §4.4 calls the tie order of Pipeline order, which stays the rule files' order for rules with no job.
  2. **A rule in no rule graph.** (a) once it has a job, it takes part in the topological order with no links, so its first job places it (built); before its first job it still comes after every graph rule, as #126 chose; (b) always last. **(a)**: the jobs show where it ran; the FU-P3-90 test keeps its expectation, since its `align` has no job.
- **Why a question:** the spec says "first-seen" in two places with two readings (first job, rule files at the freeze); the api §5 and ui-spec §4.4 notes on `pipeline_order` need the amendment of choice 2.
- **Assumed (2026-11-09, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a) in each choice.

### #143 · Assumed: environments boards, last part: the Environment fact on Run detail (FU-P3-86e4)

- **Covers:** step P3-fu86e4 (`autopilot/P3-fu86e4`); [ui-spec §4.8.1](../specs/ui-spec.md#481-environments-in-001), Run detail and the Boards line; [api §5.4](../specs/api-and-data-model.md#54-environments-001), "A run keeps what it ran with"; finding [CR-P3FU86E3-R2-03](code/P3-fu86e3.md#findings); the last part of the plan of [#133](#133-assumed-environments-local-slurm-define-a-new-one-fu-p3-86), after [#141](#141-assumed-environments-boards-second-part-duplicate-while-the-file-is-not-ok-and-the-four-boards-left-fu-p3-86e2), choice 2.
- **Context:** the boards draw the run's Environment fact and its states. §4.8.1 says what the fact reads in the recorded, `not_recorded` and `not_readable` cases and for a terminal run, but not what the summary line says for a Snakemake run with a workflow profile, nor where the facts say where the head and the tasks ran.
- **Open choices, each with the recommendation (assumed):**
  1. **The summary line of a Snakemake run launched with a profile.** (a) the words of the Launch form's Tasks row, "resources and partition from the profile slurm (this environment's are not passed)"; (b) the environment's partition and account, as for any run; (c) both. **(a)**: the environment's SLURM values were not passed (api §5.4), so showing them would say the run used them; the words are already the spec's.
  2. **Where the head and the tasks ran.** (a) the existing Login node and Executor facts, beside Environment, read "login1 · runs the engine head" and "SLURM · runs the tasks" (the Executor from the snapshot); (b) two new facts, Engine head and Tasks, as at Launch; (c) one line under the Environment fact. **(a)**: no new fact and no duplicate; the Executor row already reads the snapshot (§4.8.1).
  3. **A terminal run's Executor row.** (a) "not recorded", as §4.8.1 says for a run with no snapshot; (b) the server's executor; (c) no row. **(a)**: the spec's rule, and never `GET /version`. LiteRunObserved still reads SLURM; its next board change aligns it.
- **Why a question:** (1) and (3) choose words the screen will show; (2) chooses between the facts list as it is and a list that matches Launch.
- **Assumed (2026-11-09, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a) in each choice. The boards draw it: LiteRunDetail and LiteStatesRun.

### #144 · Assumed: the SLURM query budget (FU-P3-106a)

- **Covers:** step P3-fu106a (`autopilot/P3-fu106a`); the constraints audit of 2026-11-09, findings CON-SLURM-POLL-01 to -12; [schedulers §3.8](../specs/schedulers-and-monitoring.md#38-slurm-query-budget) (new, numbered 3.8 because FU-P3-105 adds §3.7 and inbox #139; this entry is #142, as #140 and #141 were taken meanwhile).
- **Context:** Thomas (2026-11-09): do not saturate or over-poll SLURM; the engines already poll often. Today Spectio's only SLURM call is `sacct`. FU-P3-106a builds the `sacct` part of the budget: on a live run only a failure when opened and a job whose SLURM facts are opened are asked; every other ended job waits for one sweep when the run ends, plus one follow-up 10 min later; a failed call is put back with a back-off of 60 s doubled up to 600 s; a job is given up 24 h after it ended; `null` only when slurmdbd answered without the job; timeout 30 s; a call over 5 s is back-pressure; every call carries `-S` and `-E now`.
- **Questions for the EMBL SLURM admins** (to send; the answers set the numbers of §3.8):
  1. The `rl_*` values of `SlurmctldParameters` (`rl_bucket_size`, `rl_refill_rate`, `rl_refill_period`, `rl_table_size`): `rl_enable` is on ([login-node audit](../research/2026-11-08-embl-login-node-audit.md), line 67).
  2. `MinJobAge`: how long an ended job stays visible to `squeue` before only `sacct` knows it.
  3. `MaxQueryTimeRange` in `slurmdbd.conf`: the longest `-S`…`-E` window a `sacct` call may ask.
  4. How many `squeue` and `sacct` calls per user per minute are acceptable from a service such as Spectio, on top of the engines'.
- **Open choices, each with the recommendation (assumed):**
  1. **Live efficiency.** (a) the engine's own measure while the run is live, `sacct` at its end (built); (b) `sacct` for every ended job as it ends (the former rule: one call a minute while jobs end). **(a)**: Nextflow's trace already measures each job; the source is shown.
  2. **When the sweep runs.** (a) on the first Tasks or By process view after the run ended (built): no view, no call; (b) when the projector sees the run end, with no view. **(a)** for now; (b) needs the accounting reachable from the writer and is FU-P3-106b if wanted.
  3. **The 24 h give-up's clock.** (a) the run's end when known, else the time the job was queued (built: attempts carry no end time); (b) each attempt's own end, which needs a column. **(a)**.
- **Follow-up FU-P3-106b:** CON-SLURM-POLL-09 to -12 (the engine budget Spectio generates, `slurmrestd`, counting Spectio's own calls in the log and on the Health page, a budget per user and site) and the spikes S1 to S5 of §3.8.
- **Assumed (2026-11-09, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (1a), (2a), (3a).

### #145 · Assumed: the Launch aside's summary and "Before Launch" list come after FU-P3-86g (FU-P3-86h)

- **Covers:** step P3-fu86g (`autopilot/P3-fu86g`); finding CR-P3FU86G-02 of its code review; [ui-spec §4.6](../specs/ui-spec.md#46-launch-and-relaunch), the layout note of 2026-11-09 (FU-P3-86e3); boards LiteLaunch, LiteLaunchSnakemake and MLiteLaunch; the plan of [#133](#133-assumed-environments-local-slurm-define-a-new-one-fu-p3-86).
- **Context:** FU-P3-86g builds what #133 gives it: the Environment row and its states, the New environment dialog, the lines that follow the choice, and "Where it runs" moved to the main column. The aside of the §4.6 layout note is not built: it has no summary (pipeline and profile, engine, environment, engine head, tasks, run directory) and no "Before Launch" list (every missing reason, each linking its field, or "Nothing is missing" with any warning), and Launch is still described by the first reason only (`launch-reason`), not by that list. The aside today is the params preview, then Launch with its reason (`web/src/launch/LaunchPage.tsx`, the `launch-aside` stack).
- **Open choice, with the recommendation (assumed):** (a) a follow-up task, **FU-P3-86h · UI, the Launch aside**: the summary, "Before Launch" as a list of every reason (`role="status"`, each reason a link to its field, the outdir warning), the preview folded by default, Launch in the aside and in the page head described by the list, and the phone order (the summary after Parameters); Vitest for the list, its links and the description; (b) build it inside FU-P3-86g. **(a)**: the reasons become a list, which changes `reason()` and both Launch buttons, a change of its own beyond the environment work of FU-P3-86g; until then the 0.0.1 form keeps one reason beside Launch, as the UI parity C note says.
- **Why a question:** the boards are the design source, and this split leaves the built aside behind them for one task.
- **Assumed (2026-11-09, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a).

- **Done (P3-fu86h, 2026-11-09, FU-P3-86h, on `autopilot/P3-fu86h`):** (a) is built. The aside has the summary and "Before Launch", the list of every reason, each a link to its field, with the outdir warning as a line that does not block; the preview is folded by default; both Launch buttons are described by the list; on the phone the summary comes after Parameters. Owner: [ui-spec §4.6](../specs/ui-spec.md#46-launch-and-relaunch), the aside note of 2026-11-09. [Progress](../progress/W5/P3-M9.md#fu-p3-86h-the-launch-aside-summary-and-before-launch).

### #146 · Assumed: Thomas's UI feedback of 2026-11-09 (FU-P3-109 to FU-P3-113)

- **Covers:** Thomas's own try of the UI on main (2026-11-09); [ui-spec](../specs/ui-spec.md) §4.6 (Launch), §4.8.1 (Environments) and the run detail; FU-P3-86h, FU-P3-88, FU-P3-89.
- **Context and placement, each with the recommendation (assumed):**
  1. **Defects, FU-P3-109 · UI fixes (0.0.1, next after FU-P3-86h):** Previous / Next do not follow the URL; "Try a test pipeline" stays on Loading for a long time; on Home, "Your pipelines" lets the path and the container run past the right edge of the page. Each one gets a reproducing test first.
  2. **Launch, into FU-P3-86h and its fix round:** Launch sits in the aside and in the page head with an icon; "Where it runs" is a row of the main column that can be changed, not a fixed side block. What 86h does not cover goes to FU-P3-109.
  3. **"Scenario", into FU-P3-109:** it names the synthetic test pipelines of [dev-env §10.1](../specs/dev-environment-and-testing.md#101-synthetic-scenario-pipelines-testspipelinessynthetic), a developer word. The Try card says "Test pipeline" and one line says what it is.
  4. **Run detail, into FU-P3-88 (UI and UX pass):** the engine log's "last lines" opens the full log with a clear way back; the checkpoint badge becomes a lighter mark in the list and in the drawer; the drawer says what a checkpoint does (what a resume skips); an HTML file opens in the report viewer, not as raw text, when the viewer can show it.
  5. **Resources, FU-P3-110 · spec first (0.0.1 for the first part):** 0.0.1 adds, beside the time limit, default resources (CPUs, memory, time) and one extra config file per run (Nextflow `-c`, Snakemake `--configfile` or a profile **[to be validated]**), shown in the summary and kept with the run; per-process or per-rule editing in the form is 0.0.2. Security review on the file path.
  6. **Environments, FU-P3-111 (0.0.1):** icons per kind, a cards view and a table view, and every environment editable: a built-in opens as "Duplicate to edit" (built-ins stay read-only, the copy is a file environment).
  7. **Profile, FU-P3-112 (0.0.1):** a Profile page in single-user mode too (who the server runs as, the session, the config paths, the theme).
  8. **Search, FU-P3-89:** already 0.0.1; unchanged.
  9. **Notifications, FU-P3-113 (0.0.1):** the bell is on screen, so it works: an in-app list fed by the event stream (run finished, failed, gate waiting), unread count, no e-mail.
10. **login1 retest c (main 9819372b, 2026-11-09):** environments, rule order (FU-P3-107) and the sacct budget (FU-P3-106a: 0 calls during the run, 1 call at the first view) pass. The missing Environment fact on Run detail and the server-wide Executor are built by FU-P3-86g (#211, on integration, not yet on main). Into FU-P3-108: Measured stays 0 on a finished run until a reload after `sacct.json` lands; the focus stays on the body when New or Edit opens. Into FU-P3-110: the form says that a rule declaring its own resources keeps them. Into FU-P3-104: the preview's Search button at 360 px gets the style of Wrap lines. A partition the cluster does not know is not checked by Environments (no extra SLURM call, rule of 2026-11-09); the launch error names it.
11. **login1 retest d (main 74b4c939, 2026-11-09):** Run detail's Environment fact and the run's own Executor, the Launch aside (1440 and 360 px, phone order Where it runs, Parameters, Summary as the spec says), the URL history of tabs and log sources, Home without overflow, and "Test pipeline" pass; Try a test pipeline answers its first click in 163 ms, about 85 s after the server starts. Measured on a finished run no longer reproduces (closed). Into FU-P3-108: a "Before Launch" link to a field in a folded group reopens the group but leaves the focus on the link (CR-P3FU86H-01 fixed only the open case); after a local cancel, `head.exit` is written about 1 min before the run reads cancelled and Run detail shows "Head: Alive" meanwhile (look at it with the flaky `test_cancel_with_a_stale_ref_after_the_launch`). Still open, already placed: the focus on New and Edit (FU-P3-108), the preview's Search at 360 px (FU-P3-104).
12. **login1 retest e (main 5f3bdd25, 2026-11-10):** served on the Unix socket only, with default polling. Results:
    - **Catalog:** the card was added through the form. `inspect` with a `params_file` returned 200 in 118 ms with its 3 values; `writable_by_others` is true on a 664 file, as it should be. An absolute params path is refused.
    - **OME-TIFF viewer (3 channels, uint16) and flat RGB TIFF:** they pass at 1440 and 360 px with 0 CSP violations and 0 console errors. The phone falls back to the flat view.
    - **Cancel from the keyboard:** the focus goes to the h1, and the run reaches cancelled with Head Exited in 6 s or less.
    - **sacct refusal (FU-P3-106b):** the refusal was simulated in the shim, because EMBL sets `MaxQueryTimeRange=UNLIMITED`. Result: 1 call, 1 warning, 0 retries.
    - **Not on main then:** the catalog's Launch picker (FU-P3-87e).
    - **Into FU-P3-108:** Launch did not respond to the Chrome extension's pointer clicks: no request was sent and no run started. A DOM `.click()` launched exactly one run. The Catalog form's Save button did respond to the same kind of click. Launch needs a check by mouse and by keyboard. Extension navigations and the sign-in link get 403 cross-site; this is the extension only, and in-page navigation works.
13. **Thomas's recap of 2026-11-10, after retest e on main 5f3bdd25:** "still not implemented in this try for some points, like the checkpoint badge". Where each point stands:
    - **Built, but not on main yet (on integration, in the B13 promotion):**
      - FU-P3-88a: the engine log's "last lines" open the full log with a way back; the checkpoint mark is lighter in the list and in the drawer; the drawer says what a checkpoint does and what a resume skips; HTML files open in the report viewer.
      - FU-P3-111: environments with icons per kind, cards and table views, and a built-in opens as "Duplicate to edit".
      - FU-P3-110: the resources spec, with default resources plus one extra config file per run. Per-rule values are 0.0.2.
    - **Already on main** (FU-P3-86h, FU-P3-109): Previous / Next follow the URL; Launch sits in the head with an icon; "Where it runs" can be changed in the main column; "Test pipeline" replaces "Scenario"; Home no longer overflows; "Try a test pipeline" answers in 163 ms once the server is up, but about 85 s after a cold start. **If Thomas still sees one of these on a later main, it is reopened in FU-P3-108.**
    - **Next in the wave:**
      - FU-P3-112: the profile page, also in single-user mode (built, PR next).
      - FU-P3-110a and later: the resources build.
      - FU-P3-89: search.
      - FU-P3-113: notifications.
    - **Checkpoint, assumed:** the lighter mark of FU-P3-88a is the first answer to "something else, it weighs the UI down". If it still weighs the UI down on main, FU-P3-108 replaces the mark with an icon in the stage column only, and the drawer line stays.
    - **New, FU-P3-115 · Runs table actions (0.0.1):**
      - a checkbox column on the runs list (AG Grid row selection, keyboard reachable);
      - Delete for the selected finished runs: a confirmation sheet that lists them; the run directory is never touched unless the user ticks "also delete the run directories";
      - Pin a run, pinned runs first;
      - sort by column.
      - Spec first, in ui-spec §4.3 and api §5. The server needs a delete endpoint with a security review.
- **Order:** FU-P3-86h, FU-P3-109, then FU-P3-102c2 and the imaging tasks, then FU-P3-87, FU-P3-88 (with 101, 104), FU-P3-110 spec, 111, 112, 89, 113.
- **Why a question:** it sets what 0.0.1 holds; Thomas can move any item.
- **Assumed (2026-11-09, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** every recommendation above.

### #147 · Assumed: minimal pipeline catalog in 0.0.1 (FU-P3-87)

- **Covers:** Thomas's login1 item 3 ([decision log](../decisions/log.md#2026-11-10-minimal-pipeline-catalog-in-001-fu-p3-87-assumed)); [api §5.6](../specs/api-and-data-model.md#56-pipeline-catalog-001) and §4.1 (three problem slugs); [ui-spec §4.7.1](../specs/ui-spec.md#471-pipeline-catalog-in-001) and a pointer in §4.6; [MVP 0.0.1](../specs/mvp-0.0.1.md) (one row); the [pre-review record](code/P3-fu87-spec.md), with the independent round R1.
- **Context:** today Launch takes a typed path, an `owner/repo` name or an `https://` or `ssh://` URL with a revision (the server fetches a repository once per revision, `workflows.py:106-167`), plus "Try a test pipeline" from the server's recent runs; the user can save nothing. The design adds a per-user file of named entries, a picker above the Pipeline field, a Manage catalog dialog and a Catalog page, on the pattern of environments ([api §5.4](../specs/api-and-data-model.md#54-environments-001)). It was revised after the independent pre-review R1 (`security-reviewer` changes 0/2/5, `ux-reviewer` changes 0/4/8, every finding applied). Nothing is built. In unattended mode each recommendation below is what FU-P3-87a to -87e build; an answer here changes the plan before the task it names.
- **Open choices, each with the recommendation (assumed):**
  1. **Where entries live.** (a) `catalog.toml` next to `environments.toml`, read and written by the same code with the same five states and checks; (b) the database; (c) in `environments.toml`. **(a)**: the database is a rebuildable index (§5.4); (c) mixes two lists that change for different reasons. The name avoids `pipelines`, the fetch cache directory.
  2. **Fields.** (a) name, label, engine, location, revision (required for Git), one default profile, one params file inside the pipeline; (b) also a description, tags, a version list, a schema copy. **(a)**: what Launch needs to fill its form; (b) is §4.7, Later.
  3. **The params file.** (a) a JSON or YAML file inside the pipeline directory, read by inspect with its `O_NOFOLLOW` walk, at most 256 KiB, whose values prefill the form and go out as `params`, treated as an import: every value the form does not place is listed before Launch, and values that load code are flagged with `code_loading` (SEC-PRE-FU87-01); (b) any absolute path, passed to the engine as `-params-file`; (c) none in 0.0.1. **(a)**: nothing reaches the engine unseen and the engine gets no new file; (b) adds a path that loads configuration (req. 16). (c) remains the fallback if the listing proves too costly in FU-P3-87e.
  4. **Network.** (a) no call on Save: the server checks only how the fields are written, and Launch's inspect fetches a repository as today; (b) `git ls-remote` on Save to check the revision. **(a)**: no new network call or timeout from a login node; a wrong revision shows at Launch with today's error, and the picker keeps the entry with "edit it in Manage catalog".
  5. **The picker.** (a) a native `<select>` "From your catalog" above Try a test pipeline and the Pipeline field; choosing only fills the form, and the existing Load button starts the inspect (UX-PRE-FU87-02), so the arrow keys fetch nothing; (b) choosing loads at once; (c) buttons as Try a test pipeline. **(a)**: one control of any length, native keyboard, and no fetch per option.
  6. **Profile precedence.** (a) the entry's profile, then the environment's (§4.8.1), each only when the pipeline has it and Profile is untouched, the entry's kept when the Environment changes; Copy to a new launch keeps the run's; (b) the environment's first. **(a)**: the entry is the more specific choice.
  7. **Managing the catalog from Launch.** (a) Manage catalog opens a dialog on Launch with the list, Add, Edit and Delete, so the form is never left (UX-PRE-FU87-01, as §4.8.1 kept the user on Launch); a `/catalog` page with the same list for Home's "Your catalog" link, headed "Launch › Catalog" with Back to Launch; no `NAV` item, so the phone keeps four tabs; (b) a link that leaves Launch, the form kept in `sessionStorage`; (c) a fifth `NAV` item. **(a)**: nothing to restore and nothing lost; (c) overflows the tab bar at 320 px.
  8. **Saving from Launch.** (a) Save to catalog in the Loaded card opens the form in a dialog, prefilled, with a unique name; a pipeline loaded from an entry shows "In your catalog as …" with Edit instead; (b) the Catalog page only. **(a)**: "add pipelines to Launch" from where the pipeline was just loaded.
  9. **Routes.** (a) `/api/v1/catalog`, keyed by name, `If-Match` on `PUT` and `DELETE`; (b) the 1.0 `/workflows` with IDs. **(a)**: `/workflows` stays the 1.0 catalogue; a name survives an index rebuild.
  10. **The run.** (a) records the location and revision it ran, not the entry's name; (b) also the name. **(a)**: editing or deleting an entry then changes no run; (b) Later.
  11. **Where the checks live** (SEC-PRE-FU87-02). (a) the location, revision and part checks move into a core module, `spectio.locations`, raising `ValueError`, and the entry model into `spectio.catalog`; the server wraps the errors in `Invalid`; (b) the core imports them from `spectio_server.api.workflows`. **(a)**: the core never imports the server, and a bad value in the file is `invalid`, never a `500` or a crash of `spectio doctor`.
- **Build plan** (one P3 batch, each task one PR of at most about 300 changed lines, TDD, server before UI, boards before a screen's code; revised after R1):
  - **FU-P3-87a · server, the checks and the catalog file.** `spectio.locations` (the checks moved from `workflows.py`, which wraps them in `Invalid`, its tests unchanged); generalise `spectio.envfile` to a file name and its caps (no copy of the reads, states, identity, lock and rename); `spectio.catalog`, the strict entry model; `catalog.toml` and its path function; `spectio doctor` prints its path and state. `test_req18_catalog_file_*`, `test_req18_catalog_file_bad_value_invalid`, and the §5.4 file tests run for both files. Security review: yes.
  - **FU-P3-87b · server, the routes and inspect.** `GET /catalog`, `GET`, `POST`, `PUT` and `DELETE /catalog/{name}` in `create_app`'s conditional set (`PUT` name check, `If-Match: *` refused); the three slugs; inspect's `params_file` (checked before `resolve`, its own read and `try`, 256 KiB, depth 32, `values` with every key, `code_loading`); session, cross-site and `Origin` tests per route, a `POST` and a bad `params_file` that run no `git`, the read-failure tests of api §5.6, `test_req18_catalog_params_hidden_key_listed`, `test_req18_catalog_params_code_loading_flagged`; OpenAPI snapshot. Security review: yes.
  - **FU-P3-87c · UI, boards.** LiteCatalog (the list, empty), LiteCatalogEntry (page and dialog), LiteCatalogStates (loading, list error, `refused`, `invalid`, `unreachable`, `404`, `412`, the delete dialog), MLiteCatalog at 360 and 320 px; on LiteLaunch and MLiteLaunch the picker (an entry chosen with its lines, empty, an entry whose pipeline is gone) and the Manage catalog dialog; each rendered and looked at; `ux-reviewer` on the boards.
  - **FU-P3-87d · UI, the list, the form and the Catalog page.** One list component and one entry form component (shared by the page, the Manage dialog and Save to catalog); `/catalog`, `/catalog/new`, `/catalog/<name>` in `static.ROUTES`, "Launch › Catalog" and Launch marked in the sidebar, Home's "Your catalog" link; the delete dialog, every state of ui-spec §4.7.1 and the focus rules of §4.8.1; Vitest and a Playwright keyboard path (add, edit, delete).
  - **FU-P3-87e · UI, Launch.** The picker and its states, fill on choose and Load to inspect, the engine as the user's choice, the profile and params prefill with the listing of unplaced values and the `code_loading` warnings, the reset rules, Manage catalog and Save to catalog in dialogs, Try leaving out saved locations; Vitest and the Playwright launch smoke from an entry.
  - After the batch: `p3-batch` (simplify, Progress page, one figure, doc review); a section "Save a pipeline" in a usage guide.
- **Assumed (2026-11-10, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** every recommendation above.

### #148 · Assumed: the viewer's audit gate met with overrides, and the viewer test on Firefox and WebKit not run yet (FU-P3-102e)

- **Covers:** step P3-fu102e (`autopilot/P3-fu102e`); findings CR-P3FU102E-01, SEC-P3FU102E-01 and SEC-P3FU102E-05 of its code review; [dev-env §15.3 req. 19](../specs/dev-environment-and-testing.md), the notes "Built 2026-11-10, FU-P3-102e" under Prototype pollution and Tests.
- **Context:** req. 19 makes `npm audit --omit=dev` with no high or critical advisory a gate of FU-P3-102e. With Viv 0.23.0 and deck.gl 9.4.1 it reported 17 advisories (3 moderate, 14 high) from three packages: `zod` 3.25.76 under `@vivjs/loaders` (GHSA-mrhx-c7xc-m3w5, no 3.x fix; bundled, it runs Viv's OME-XML schema), `image-size` 0.7.4 under `@deck.gl/geo-layers` › `@luma.gl/gltf` › `@loaders.gl/textures` › `texture-compressor` (GHSA-w3rx-r6r6-pgpr), and `fflate` 0.7.4 under `@loaders.gl/3d-tiles` › `@loaders.gl/compression` (GHSA-px8p-9vwx-vf98). Neither `image-size` nor `fflate` is in `web/dist/assets`: `texture-compressor` is a command-line tool, and `@loaders.gl/compression` declares `fflate` without importing it.
- **Open choices, each with the recommendation (assumed):**
  1. **The audit gate.** (a) `overrides` in `web/package.json`: `zod` 4.6.7 for `@vivjs/loaders`, `fflate` 0.8.3 for `@loaders.gl/compression`, `image-size` 2.0.3 for `texture-compressor`; (b) accept the risk with a dated waiver. **(a)**: `npm audit --omit=dev` then says `found 0 vulnerabilities` (2026-11-10); Viv imports `zod` as `import * as z`, and its schema (`z.object`, `z.coerce.number`, `z.preprocess`, `transform`) still parses OME-XML under zod 4: the `__proto__` OME-XML test and the viewer's Vitest pass. The `image-size` override changes a major version under a command-line tool the page never runs. Each override is dropped when Viv or loaders.gl takes a fixed version.
  2. **Firefox and WebKit.** (a) `viewer.spec.ts` is a test of the `firefox` and `webkit` projects too, and fails on any `URL.createObjectURL` call; the runs on those engines wait until a session or a CI job has their browsers and a seeded server (CI installs Chromium only, and `.github/` is not changed by this step); (b) hold the viewer until they have run. **(a)**: in those engines a `blob:` worker would be refused (fail closed); only a gap in their `'wasm-unsafe-eval'` support would show there, and the viewer then falls back to the flat view on a WebGL error. The stop rule of req. 19 (inbox #135) still applies when they run.
- **Why a question:** req. 19 states the audit as a literal gate and the three engines as the CSP check; Thomas can ask for the waiver instead, or for the Firefox and WebKit runs before the merge.
- **Assumed (2026-11-10, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (1a), (2a).

### #149 · Assumed: the other TIFF states on screen (FU-P3-114)

- **Covers:** [FU-P3-114](../progress/W5/P3-M9.md#follow-ups-of-batch-p3-b12), found by `doc-writer` in batch P3-B12 ([DW-P3B12-01](code/P3-B12.md#findings), closed for one state); [ui-spec §4.4.1](../specs/ui-spec.md#441-file-explorer-and-preview), [guide](../usage/browse-and-preview-files.md#not-shown).
- **Context:** the TIFF flat view has two shots, of one 16-bit grayscale file on a seeded server (`tools/media/tiff_demo.py`). Its other states are checked by Vitest in jsdom, which draws no pixels, so they are not seen: too large, unsupported, not a TIFF, stopped, 8-bit, RGB, multi-page, OME-TIFF.
- **Plan (minor, not blocking):** extend `tiff_demo.py` with one file per state and take the shots with `shots.py`, light and dark, desktop and phone for the "too large" case. No question for Thomas; it is listed here so a later P3 batch picks it up.
- **Assumed (2026-11-10, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** the plan above.

### #150 · Assumed: OME-Zarr with Blosc, LZ4 and zstd, and the OME-Zarr flat view, after FU-P3-102g (FU-P3-102h)

- **Covers:** step P3-fu102g (`autopilot/P3-fu102g`, [code review](code/P3-fu102g.md)); finding CR-P3FU102G-02 (deferrals not recorded), SEC-P3FU102G-01 and CR-P3FU102G-01 (Blosc and LZ4 need `'unsafe-eval'`); [ui-spec §4.4.1](../specs/ui-spec.md#441-file-explorer-and-preview) (the flat view of an OME-Zarr, the two link states, the Not supported state); [dev-env §15.3 req. 19](../specs/dev-environment-and-testing.md) (Malicious Zarr allow-list, What the libraries need, Tests); [inbox #135](#135-assumed-tiff-ome-tiff-and-ome-zarr-viewers-in-001-fu-p3-102), build plan FU-P3-102g.
- **Context:**
  1. **Blosc, LZ4 and zstd cannot decode under the CSP.** zarrita 0.5.4 decodes them through numcodecs 0.3.2. Its embind glue builds each invoker as source text and runs it through `Function` (`numcodecs` `dist/blosc.js:193` and `dist/lz4.js:192`: `var b = Function; … b.apply(c, a)`; the invoker is built at `dist/blosc.js:486-506`; `dist/zstd.js` has the same helper, read by the reviewers, not run). `'wasm-unsafe-eval'` covers the WebAssembly compile, not `Function`. Under `script-src 'self' 'wasm-unsafe-eval'` the call throws an `EvalError` and the browser reports a CSP violation. The worker (the step's first build) stopped there, correctly, and left the CSP alone; the reviewers confirmed it (CR-P3FU102G-01, SEC-P3FU102G-01). The fix round refuses Blosc and LZ4 in `checkArray` with "Spectio cannot decode blosc compression." and no eval attempt; zstd was refused from the start (its decoded size is unknown before decode). Only zlib, gzip and uncompressed chunks decode. The CSP is unchanged.
  2. **Deferred from FU-P3-102g to FU-P3-102h**, each named by the spec text that promised it in 102g (now changed to say 102h): (i) the phone and no-WebGL flat view of an OME-Zarr, read with zarrita alone (ui-spec §4.4.1, the flat view; today `FilePreview.tsx` shows a note instead); (ii) the two published-as-link states (ui-spec §4.4.1, "Where it can be read": Zarr v3 "published as a link", Zarr v2 the final state with Copy path; today a store behind links ends in the generic problem state); (iii) zstd on the v2 allow-list of req. 19 (Malicious Zarr). The work-directory Zarr v2 state is built in 102g. Related and also not built: Zarr v3 (`zarr.json`) ends in "Spectio cannot open Zarr v3 yet."; whether FU-P3-102h takes it is **[to be validated]**.
- **Open choices, each with the recommendation (assumed):**
  1. **Blosc and LZ4.** (a) our own pure-JavaScript decoders, registered in zarrita's codec registry in place of numcodecs: Blosc with memcpyed blocks, the `blosclz` and `lz4` inner codecs and shuffle, and a plain LZ4 decoder; the output is written into a buffer of exactly the nbytes already checked in `checkChunk`, and any write past it is refused; the numcodecs chunks (`blosc`, `lz4`, `zstd`, `chunk-*`) leave the bundle and the wheel globs; (b) an `'unsafe-eval'` exception in the CSP; (c) leave them unsupported. **(a)**: nothing runs through `Function`, the cap is ours, and the viewer reads the stores most pipelines write. **(b) is reserved to Thomas and is not applied**: it applies to every screen and undoes the intent of req. 17 and the stop rule of req. 19. (c) is today's state and the fallback if (a) proves too costly in FU-P3-102h.
  2. **zstd.** The same three options; a pure-JavaScript decoder (which one, its licence, and its output bound) is **[to be validated]** in FU-P3-102h before any code. Until then zstd stays refused.
  3. **FU-P3-102h's scope.** (a) the Blosc and LZ4 decoders (with a lying-header fixture), zstd if a decoder passes, the flat view of an OME-Zarr through zarrita alone, the two link states, one extra e2e level in Blosc; (b) split it. **(a)**, as one P3 task of at most about 300 changed lines per part; the order follows the size of the work.
- **Why a question:** option 2 of choice 1 is Thomas's alone; the CSP stays as it is until he answers. Everything else is the recommendation applied.
- **Assumed (2026-11-10, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30) and [triage-policy](../playbooks/triage-policy.md)):** (1a), (2) as written, (3a); the `'unsafe-eval'` exception is not applied and stays reserved to Thomas.
- **Status (2026-11-11, FU-P3-102h part 1, `autopilot/P3-fu102h`):** (1a) and (2) built, the CSP unchanged. `web/src/runs/imaging/codecs.ts` decodes Blosc 1 (blosclz, lz4, lz4hc, zlib, zstd; byte and bit shuffle; stored blocks), numcodecs' LZ4 and zstd, in the decoder workers, each held to the level's size read before decode; zstd through [`fzstd`](https://www.npmjs.com/package/fzstd) 0.1.1 (MIT, pure JavaScript, no `Function` and no WebAssembly), one frame that gives its size, a window of at most 64 MiB. fzstd 0.1.1 can loop on a crafted Huffman table (`esm/index.mjs`, `rhu`, the FSE weights loop, found by fuzzing at this build); such a chunk ends at the worker's 10 s limit as "Some tiles could not be read.". The numcodecs chunks still ship in the bundle, unused. Also SEC-P3FU102G-03 and -04. Still open for FU-P3-102h: the flat view of an OME-Zarr, the two link states, a Blosc level in the e2e seed.
- **Status (2026-11-11, FU-P3-102i, `autopilot/P3-fu102i`, [code review](code/P3-fu102i.md)):** the flat view of an OME-Zarr (on a phone and without WebGL 2, read with zarrita alone through the same checked store, budget and decoder workers; the largest level of at most 50 megapixels, assumed) and the two link states, split by place, not by Zarr version, as the page cannot read below a link (assumed; [ui-spec §4.4.1](../specs/ui-spec.md#441-file-explorer-and-preview), "Where it can be read"). A plane of more than 2,000 chunks is Too large (SEC-P3FU102I-01). The CSP is unchanged. Still open: a Blosc level in the e2e seed. *Line added by FU-P3-122 (CR-P3FU102I-01).*

### #151 · Assumed: run resources and an extra config file (FU-P3-110)

- **Covers:** [inbox #146](#146-assumed-thomass-ui-feedback-of-2026-11-09-fu-p3-109-to-fu-p3-113) items 5 and 10 (Thomas, 2026-11-09); [api §5.7](../specs/api-and-data-model.md#57-run-resources-and-an-extra-config-file-001) and a pointer in §5.2; [ui-spec §4.6](../specs/ui-spec.md#46-launch-and-relaunch), note of 2026-11-10 (FU-P3-110); [dev-env §15.3 req. 20](../specs/dev-environment-and-testing.md#153-001-on-a-cluster-architecture-and-safety-without-accounts); [MVP 0.0.1](../specs/mvp-0.0.1.md) (one row); [decision log](../decisions/log.md#2026-11-10-run-resources-and-an-extra-config-file-fu-p3-110-assumed).
- **Context:** today a run's resources come from the pipeline and from its environment (a `slurm` environment's time and memory per job, a `local` one's caps), and no launch field names a file. Thomas asks, spec first, for default CPUs, memory and time per run beside the environment's time limit, and one extra config file per run, both shown in the summary and kept with the run, with a security review on the file path; per-process or per-rule editing is 0.0.2. Nothing is built. Engine facts were read in Snakemake 9.27.1, `snakemake-executor-plugin-slurm` 2.8.0, its jobstep plugin 0.6.1 and YTE 1.9.4 (wheels from PyPI, 2026-11-10), and in the Nextflow docs (read 2026-11-10); the Nextflow ones not stated there are **[to be validated]** in FU-P3-110b.
- **Open choices, each with the recommendation (assumed):**
  1. **The Snakemake extra file.** (a) a `--configfile` (workflow config, JSON or YAML), given before `.spectio/params.json` so the form's values win; (b) a profile file (`--profile <file>`, which Snakemake 9.27.1 accepts, `cli.py:462-493`), which can set resources per rule; (c) none for Snakemake in 0.0.1. **(a)**: what "extra config" means for Snakemake, and data; (b) also sets `executor`, `jobs`, `cores` and resources that Snakemake evaluates as Python, competes with the `--workflow-profile` of Launch's Profile, and belongs with 0.0.2's per-rule work. The form says the Snakemake file sets config, not resources.
  2. **Snakemake CPUs.** (a) no CPUs input for Snakemake, which takes CPUs from each rule's threads; (b) `--default-resources cpus_per_task=<n>`. **(a)**: on SLURM, `cpus_per_task` set by default would replace the threads of every rule that declares threads but not `cpus_per_task` (jobstep 0.6.1 `__init__.py:281-296`), against "a rule declaring its own resources keeps them"; threads per rule (`--set-threads`) are 0.0.2.
  3. **Allowed roots for the file.** (a) the user's home (from the password database, not `$HOME`, accepted as written and resolved) and the pipeline's directory, the root and every directory after it the user's or root's, the file the user's, none group- or other-writable, refused otherwise; (b) also group-shared directories, with a warning; (c) any readable path, flagged as Copy to a new launch does. **(a)**: the file is code that runs unseen, so only the user can have put it there; a lab's shared config is copied into the home first. (b) is Later.
  4. **A Snakemake file that asks for YTE.** (a) refused (`__use_yte__` at the top level), so the Snakemake file stays data; (b) accepted with a warning. **(a)**: YTE evaluates Python in the head (`common/configfile.py:16-25`, YTE `__init__.py:53-58`); a pipeline that needs it can still read its own files.
  5. **Order of the Nextflow files.** (a) `-c .spectio/extra.config,.spectio/spectio.config`, Spectio's last, so the environment's executor and the form's defaults win over the same generic keys of the user's file, its selectors and other scopes still applying; (b) the user's file last. **(a)**: one rule for "the form's defaults are the run's defaults"; that the later file of the list wins is **[to be validated]** on Nextflow 25.10 and 26.10 by a fixture of FU-P3-110b, and if it does not, the order is swapped to keep the same effect.
  6. **A profile and `default_resources` on Snakemake.** (a) `422` "The profile slurm sets the resources", and the form hides the inputs; (b) pass them, replacing the profile's whole `default-resources`. **(a)**: (b) would silently drop the profile's other defaults (`cli.py:462-493`).
  7. **Snapshot.** (a) the bytes read at launch are kept as `.spectio/extra.*` (0600) with their SHA-256 in the manifest, the engine gets only that copy, Resume reuses it, Copy to a new launch reads the original path again; `includeConfig` targets are not kept, and the screens say so; (b) pass the user's path. **(a)**: reproducible, and no swap after the check.
- **Build plan** (one P3 batch after FU-P3-87, server first, TDD, security review on a and b): **FU-P3-110a** server, the fields, the path check (`spectio.locations.check_config_file`), the read and the manifest; **FU-P3-110b** runner, what the engines get, the snapshot, Resume, `GET /runs/{id}/config-file`, the order fixtures; **FU-P3-110c** boards (LiteLaunch, LiteLaunchSnakemake, MLiteLaunch, LiteRunDetail), `ux-reviewer`; **FU-P3-110d** the form, summary, Before Launch, Copy and Resume lines and Run detail facts. Details in [api §5.7](../specs/api-and-data-model.md#57-run-resources-and-an-extra-config-file-001), Build plan.
- **Not in 0.0.1:** per-process or per-rule CPUs, memory and time in the form (0.0.2, Thomas); Snakemake threads per rule and profile files; GPUs, `qos`, disk, `clusterOptions`; several extra files; checks against SLURM's partition limits.
- **Why a question:** it fixes what the engines get from a launch and which files Spectio reads for it; Thomas can change any choice before the task it names.
- **Assumed (2026-11-10, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** every recommendation above.

### #152 · Assumed: 0.0.2 work on its own branch, and pipeline version detection (2026-11-11)

- **Covers:** Thomas, 2026-11-11: plan 10 to 20 steps until 14h; "comment est géré actuellement le versioning ? si qql un veut utiliser un nf module ou un wf ? comment mettre à jour ? changer chose ? avoir détection de ce coté la", then the dedicated modules session (#161, PR #255); [decision log](../decisions/log.md#2026-11-11-002-work-on-its-own-branch-and-pipeline-version-detection-assumed).
- **Context.** 0.0.1 is not released yet (release-please manifest `0.0.0`), and FU-P3-105 is decided for 0.0.2 ([#139](#139-assumed-performance-per-run-and-across-runs-fu-p3-105)). A pipeline location is fetched once per revision into `<data dir>/pipelines/<parts…>/<revision>` (`packages/spectio-server/src/spectio_server/api/workflows.py:177-194`, read 2026-11-11): a branch revision is never fetched again, and nothing tells the user a newer tag exists or that the branch moved. The catalog of 0.0.1 is minimal ([#147](#147-assumed-minimal-pipeline-catalog-in-001-fu-p3-87)). The #161 session's api §5.9 (PR #255, not merged) pins a module's registry version and keeps its checksum, with no newer-version detection either.
- **Open choices, each with the recommendation (assumed):**
  1. **Where 0.0.2 is built before 0.0.1 is out.** (a) a branch `autopilot/next-0.0.2` from integration, PRs of FU-P3-105 based on it, merged into integration after the 0.0.1 release; (b) behind a feature flag on integration; (c) wait. **(a)**: 0.0.1's promotion stays free of 0.0.2 code, and #262 (105a) merged cleanly there.
  2. **What a run records about its pipeline's version.** (a) the resolved commit SHA of every Git revision, kept in the run manifest and shown in Run detail beside the revision asked for; (b) the revision as typed only. **(a)**: a branch name says nothing a month later.
  3. **Detecting a newer version.** (a) on Load in Launch, one `git ls-remote --tags --heads` (argv, timeout, the same allowed hosts as the fetch) to say "A newer tag exists: x.y.z" or "The branch moved since it was fetched", with a Fetch again action for a branch; (b) also the latest nf-core release from `pipelines.json`; (c) none. **(a)**, then (b) with the 1.0 workflows catalogue (Versions tab). Whether `ls-remote` is allowed through the sites' proxies is **[to be validated]**.
  4. **Modules (#161).** (a) the same detection for a registry module (latest published version against the pinned one), in that session's scope; (b) nothing in 0.0.2. **(a)**, sent as a note to the #161 session; that session decides its own build.
- **Build plan:** 2 and 3a as one P3 task each in 0.0.2 (server then UI), after FU-P3-105; spec first in api §5.3 and ui-spec §4.6.
- **Assumed (2026-11-11, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (1a), (2a), (3a), (4a).

### #153 · Assumed: UI design system and the notifications panel (2026-11-11)

- **Covers:** Thomas, 2026-11-11, in French, translated: "There is real UI work to redo. Many inconsistencies, bad placements of icons, buttons, etc. For example the notification bar/column is not modern at all. I don't know which framework you use, but I really want everything coherent and consistent. For now it is not." Original: «Il y a un vrai travail au niveau de la UI à reprendre, je trouve. Beaucoup d'incohérences, de mauvais placements au niveau des icônes, des boutons, etc. Et par exemple, la barre de notification, la colonne de notification n'est pas du tout moderne. Je ne sais pas quel framework tu utilises, mais je veux vraiment que tout soit cohérent et consistant comme dans des Pixios. Pour le moment, ça ne l'est pas.» ("Pixios" is as transcribed; read as "pixel-level" until Thomas names a reference app.) [ui-spec §12](../specs/ui-spec.md#12-design-system-2026-11-11); [api §5.9](../specs/api-and-data-model.md#59-notifications-001), amendment of 2026-11-11; the [UI audit record](ui-audit-2026-11-11.md) (UX-DS-01 to -44); [decision log](../decisions/log.md#2026-11-11-ui-design-system-and-the-notifications-panel-assumed).
- **Context.** The framework is Mantine 7.17.8 (`web/package.json`), with an own line-icon set in `web/src/icons.tsx`. An audit of the built app (102 screenshots, desktop, phone and dark) found the cause: the tokens cover colour only, so every CSS file picks its own spacing, radius, type and icon sizes (17 font sizes, 20 radii, icons in 10 sizes and 5 strokes); buttons have no size or placement rule; danger uses Mantine's default red below AA; seven link classes; the focus ring stops at Mantine's portals; page heads and empty states differ by screen. The notifications panel is a dimming modal of plain text rows, and every item shows the server's adoption time. 44 findings, 20 major, none blocking.
- **Open choices, each with the recommendation (assumed):**
  1. **Where it lands.** (a) on `autopilot/integration`, in 0.0.1; (b) in 0.0.2, on `autopilot/next-0.0.2` ([#152](#152-assumed-002-work-on-its-own-branch-and-pipeline-version-detection-2026-11-11)). **(a)**: the screens are 0.0.1's, and Thomas wants them coherent before it is released.
  2. **Framework.** (a) keep Mantine 7 and theme it fully (spacing, radius, type, `components` defaults, two colours from the state tokens); (b) move to another component library. **(a)**: the inconsistencies come from missing tokens, not from Mantine; a change of library would redo every screen for no gain in coherence.
  3. **Icons.** (a) keep the own line set in `icons.tsx` with one size and stroke API and a test that rejects inline paths; (b) adopt `@tabler/icons-react`, Mantine's usual pairing, which brings many more glyphs and a dependency. **(a)**, unless a glyph the screens need is missing; then that glyph is drawn into the set, or (b) is asked again.
  4. **Notifications, per-item read.** (a) Later: the panel keeps Mark all as read, All / Unread and the day groups are computed in the browser, opening a row does not mark it; (b) now, with `ids` in `POST /me/notifications:mark-read` and a per-item read table. **(a)**: the API has only the `up_to` watermark, and 0.0.1 is single-user. The two server changes the panel needs now are small: `engine` on each item, and `at` set to the run's end time for an adopted run (api §5.9 amendment).
  5. **Catalog and Profile in the navigation.** (a) Catalog ("Pipelines") becomes a sidebar item after Launch; Profile stays on the avatar (§2); the phone keeps its four tabs, with Catalog reached from Launch and search; (b) also a fifth phone tab or a More sheet. **(a)**: a fifth tab does not fit at 320 px (§4.8.1 note), and More is the full product's (§4.11). The §2 note is written with build task 4.
- **Build plan.** The audit's 20 tasks, each one module of at most about 300 changed lines, as P3 batches ([autopilot §11](../playbooks/autopilot.md#11-batches-of-p3-tasks-thomas-2026-11-04)); `ux-reviewer` on each batch's screens, and the boards that §12 changes redrawn with the batch that changes them:
    - **Batch 1, foundations:** 1 `theme.ts` (scales, `failed` and `review` colours, `components` defaults) and the global focus rule; 2 `icons.tsx` (one API, the shell paths moved in, the lint test); 3 shared primitives (`PageHead` v2 with actions and overflow menu, `Toolbar`, `CardHead`, `EmptyState`, `ErrorPanel`); 4 TopBar and Sidebar (icon sizes, accent bell badge, Catalog in the sidebar).
    - **Batch 2, overlays:** 5 notifications, in two parts: 5a server (`engine`, `at`), 5b the Popover and Drawer panel; 6 search as a panel anchored under its field; 18 dialogs (Delete, Resume) on the footer rule.
    - **Batch 3, runs:** 7 Home (section-head links, date formatter, pipelines list); 8 Runs (toolbar, truncation, pin column, phone pills, bulk bar); 9 RunHeader (one primary and an overflow menu, the phone action sheet, Facts folded off Summary); 10 run tabs (Tasks toolbar, By process sort, Mantine `Select`).
    - **Batch 4, inside a run:** 11 the log toolbar; 12 DetailSheet and TaskFiles (Tabs in accent, two columns on the phone); 17 Results, file preview and report viewer on `PageHead`.
    - **Batch 5, forms and pages:** 13 Launch (one Launch, the aside card, links, card and heading scale); 14 Environments and its form; 15 Catalog; 16 Profile.
    - **Batch 6, sweep and proof:** 19 the CSS sweep, raw px to tokens, one file per part (`runs.css` in two or three parts); 20 the visual-regression shot set of [ui-spec §12.15](../specs/ui-spec.md#1215-verification) and the CSS lint test. The spec part of task 20 is this step.
- **Why a question:** it sets the look of every 0.0.1 screen and adds six batches before the 0.0.1 release; Thomas can change any choice before the batch it names.
- **Assumed (2026-11-11, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (1a), (2a), (3a), (4a), (5a).

### #154 · Assumed: one §12.7 card head for every fold card, Launch included (FU-P3-123, 2026-11-11)

- **Covers:** CR-P3UI13-01 (review of P3-ui13, UI-13): the Launch cards (Pipeline, Where it runs, Parameters, the params preview) keep `FoldSection`'s head, so they lack the §12.7 head ([ui-spec §12.7](../specs/ui-spec.md#127-card)): 44 px, an h3 title, a meta line, and the chevron as its own `ActionIcon`. `launch.css` only sets their titles to 16/600.
- **Context.** `CardHead` (`web/src/shell/CardHead.tsx`, UI-03) is the §12.7 head, but no page renders it yet: Home, Run detail, Results and Launch all fold through `FoldSection` (`web/src/shell/FoldSection.tsx`), whose head is one `<h2><button>` with the tile, title, summary and status inside it, and which remembers open state per screen. CR-P3UI03-03 left open which head the cards migrate to. Moving Launch alone would make it the one page whose cards differ from the others'.
- **Open choices, each with the recommendation (assumed):**
  1. (a) one follow-up, FU-P3-123, that gives `FoldSection` the §12.7 head (or makes it render `CardHead`) for every fold card at once, keeping the section ids, `reveal` and the remembered state, and moves the tests to the title-named chevron; (b) Launch alone now, the other pages later. **(a)**: one change keeps every page's cards alike and settles CR-P3UI03-03.
- **Build plan:** FU-P3-123 as one P3 task in batch 6 (the CSS sweep, task 19), before the visual-regression shots of task 20.
- **Assumed (2026-11-11, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (1a).

### #155 · Assumed: findings of the login1 check of the design-system UI (FU-P3-124, FU-P3-125, 2026-11-11)

- **Covers:** a manual check of PR #298 (`autopilot/docs-public` @ 08f759fc) on login1 by the local Spectio session, 2026-11-11. The server listened on the Unix socket only. Two SLURM runs used the test profile: `run_01M75XPP0VHN14CXHBWA6YC5W4` succeeded (65/65), and `run_01M75XPP5GRWQJGZZ4519XQZH7` failed on purpose (ALIGN S03, SLURM job 64604614, exit 1). Runs list, Run detail, Resume, By process, Snakemake rules, task sheet, Work directory, Results, Launch and Environments all work in light and dark, with 0 CSP errors.
- **Findings:**
  1. On a failed run the screen requests `/logs?source=head-err`, which returns 404 `log-not-found` because the head writes only `head.out`. The console shows an error, and the "Head errors · last lines" card says "Not written yet." on a run that has ended.
  2. Launch has two sections named "Resources": the run-defaults group, and the pipeline schema's own group under Parameters.
  3. The efficiency sheet shows "Waiting for SLURM accounting" for about 1 min after the run ends, until the first `sacct` call lands. This is transient and expected.
  4. Old Snakemake runs show Environment and Executor as "not recorded", because they were recorded before those fields existed. This is expected.
  5. The params.json preview is dark (#0F1020) in the light theme on the desktop boards (`Launch.dc.html:136`, `LiteLaunch.dc.html:313`), but white on the phone board (`MLiteLaunch.dc.html:233`).
- **Open choices, each with the recommendation (assumed):**
  1. (a) FU-P3-124: when the head has no `head.err`, the UI neither requests it nor shows the card on an ended run; the API's 404 stays as it is.
  2. (a) FU-P3-125: rename the run-defaults group to "Run resources" and leave the schema's own titles untouched.
  3. Keep the desktop dark preview. The phone board is aligned on it during the CSS sweep (UI-19).
- **Build plan:** FU-P3-124 and FU-P3-125 as P3 tasks in the next batch, before the 0.0.1 cut.
- **Retaken screenshots:** the seven run-view shots taken on login1 are on Thomas's machine. They contain real `/scratch` paths, so they must be sanitised with `fixtures.yaml` before any use in the docs.
- **Assumed (2026-11-11, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (1a), (2a), (3).

### #156 · Assumed: a SLURM site without accounting, and a run whose jobs left the queue (Task 22, 2026-11-18)

- **Covers:** the debugging of the Snakemake e2e case on slurm-mini (PR #164, Task 22, 2026-11-18). The run stayed `running` with 12 tasks running for 967 s while `squeue` was empty, and the case timed out.
- **Cause.** slurm-mini runs without `slurmdbd`, so `sacct` exits 1 ("Slurm accounting storage is disabled"). The Snakemake SLURM plugin 2.8.0 picks `sacct` as its status command whenever `sacct` is on `PATH` (`_get_status_command_default`, [`__init__.py` v2.8.0](https://github.com/snakemake/snakemake-executor-plugin-slurm/blob/v2.8.0/snakemake_executor_plugin_slurm/__init__.py), lines 76–95 as read on 2026-11-18). After the failed queries it drops the jobs from tracking and the head waits with no message. With `--slurm-status-command squeue` the case passes (Nextflow 124 s, Snakemake 225 s, PR #164 at `31a4880`). The harness now passes that flag; the product does not.
- **Findings:**
  1. On a SLURM site without accounting, every Snakemake run Spectio launches would hang the same way. [schedulers-and-monitoring §3](../specs/schedulers-and-monitoring.md) plans to generate `--slurm-status-command sacct` (FU-P3-106b), which would make it certain.
  2. Spectio did not notice the stall: it showed 12 tasks `running` while none of the run's jobs had been in `squeue` for more than 15 minutes.
- **Open choices, each with the recommendation (assumed):**
  1. (a) detect accounting once per site (`scontrol show config`, `AccountingStorageType`) and generate `--slurm-status-command squeue` where it is off, `sacct` where it is on; (b) refuse to launch Snakemake on such a site with a clear message; (c) do nothing. **(a)**, in FU-P3-106b, where the generated engine options are built; (b) is the fallback if `squeue` status proves unreliable. When: after 0.0.1, unless Thomas names a pilot site without `slurmdbd`.
  2. (a) a stall check: a task Spectio holds as `running` whose SLURM job is in neither `squeue` nor `sacct` for longer than a grace period gets a warning on the run and in `spectio doctor`; (b) later. **(a)**, as a new follow-up FU-P3-126, after 0.0.1.
- **Why a question:** both change what a 0.0.1 user sees on a site without accounting; Thomas decides whether one of them is a pre-0.0.1 item.
- **Assumed (2026-11-18, standing rule of [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (1a) after 0.0.1, (2a) after 0.0.1.
- **Decided (Thomas, 2026-11-23):** (1a) is in 0.0.1-rc1, not after 0.0.1. Built in FU-P3-106b, accounting part ([schedulers-and-monitoring §3.8](../specs/schedulers-and-monitoring.md#38-slurm-query-budget), status command); item 1 is closed.
- **Decided (Thomas, 2026-11-23):** item 2 is closed: (2a) moves into 0.0.1-rc1 and is built as FU-P3-126, step P3-fu126-stall ([schedulers §3.9](../specs/schedulers-and-monitoring.md#39-jobs-gone-from-the-queue-the-stall-check), [decision log](../decisions/log.md#2026-11-23-stall-check-for-slurm-jobs-gone-from-the-queue-in-001-rc1-fu-p3-126-inbox-156-thomas)).

### #157 · Your part: repository and PyPI settings before the 0.0.1-rc1 publish (2026-11-23)

- **Covers:** the release-publish PR (the real `pypi-publish.yml`); reviews SEC-REL-01, SEC-REL-04 and CR-REL-02 of 2026-11-23; [dev-env §12](../specs/dev-environment-and-testing.md#12-versioning-and-releases); [claim-package-names.md](../developer/claim-package-names.md).
- **Why you:** these are repository settings, PyPI account actions and a publish, reserved by [triage-policy](../playbooks/triage-policy.md) (publishing, infrastructure). The workflow now publishes on `release: published`, so the job's ref is the tag `vX.Y.Z`, not `main`. What the security review read on 2026-11-23 (`gh api`, read-only): `pypi-spectio` and `pypi-snakemake-logger-plugin-spectio` allow every ref and let admins bypass; `pypi-spectio-sdk`, `pypi-spectio-server` and `release` do not exist; no ruleset; `main` requires a PR but no status check, and admins are not enforced. On PyPI, `spectio-sdk` and `spectio-server` are not held (404).
- **To do, in this order:**
  1. **Claim `spectio-sdk` and `spectio-server` now** with pending publishers (workflow `pypi-publish.yml`, environments `pypi-spectio-sdk` and `pypi-spectio-server`). A pending publisher holds nothing until it is used: the first rc1 publish creates the projects, so keep the gap short.
  2. **Four environments** `pypi-spectio-sdk`, `pypi-spectio`, `pypi-spectio-server`, `pypi-snakemake-logger-plugin-spectio`: deployment "Selected branches and tags" with the single tag rule `v*`, admin bypass unticked. Optional: a required reviewer (yourself) for real releases.
  3. **A tag ruleset** on `refs/tags/v*` blocking creation, update and deletion, with the release App as the only bypass actor (§12 "Bot token").
  4. **`main` protection:** add the CI checks as required and enforce for admins. Without it, "the commit is on main" proves nothing.
  5. **The `release` environment and the App** (§12 "Bot token"), then `RELEASE_PLEASE_ENABLED=true`.
  6. **Merge the release-publish PR** (it changes `.github/workflows/`), then the release-please PR for `0.0.1-rc1` once the RC campaign is all PASS (`docs/reviews/RC1-acceptance.md`).
- **Not blocked meanwhile:** the RC campaign, the promotion to `main` and the `Release-As` commit go on; only the publish waits on items 1 to 5.




### #158 · Your part: the PRs and checks left for 0.0.1-rc1 (2026-11-24)

- **Covers:** the RC plan of 2026-11-23, steps 4 to 6; [RC1 acceptance](RC1-acceptance.md); [roadmap, 0.0.1-rc1](../roadmap/index.md#001-rc1-the-release-candidate).
- **Why you:** each item changes `.github/workflows/`, publishes, or needs your own laptop and browser, all reserved by [triage-policy](../playbooks/triage-policy.md).
- **To do:**
  1. **PR #314** (`ci.yml`): CI's `e2e-local` job runs every spec in `tests/e2e`, on desktop and phone, with Snakemake. Its last run passed 107 tests, with 0 failures (run 45284629061).
  2. **PR #324, then PR #332.** #324 is the real `pypi-publish.yml`. #332 sets the version `0.0.1rc1` in the four packages and is stacked on #324: after #324 is merged, retarget #332 to `autopilot/integration`. Without #332 the wheels would still say `0.0.1`.
  3. **`cancel-pending` in the matrix of `pipelines-slurm.yml`.** The case exists in `tests/slurm/e2e.sh` (PR #331) and passed locally. CI runs it only once it is in the job matrix.
  4. **login1 checks of [RC1 acceptance §17](RC1-acceptance.md#17-login1-checklist) that need your laptop:** item 2 with `spectio open` and your own browser, plus items 9 and 10. Everything else in §17 was run over ssh on 2026-11-23 and 24.
  5. **The release-please PR for `0.0.1-rc1`:** merge it once the matrix has no FAIL. Before the later `Release-As: 0.0.1` commit, remove `"prerelease": true` from `release-please-config.json`, or 0.0.1 is marked as a pre-release too (dev-env §15.2).
- **Not blocked meanwhile:** the promotion to `main` and the `Release-As: 0.0.1-rc1` commit.

### #159 · Assumed: Snakemake SLURM runs need executor plugin 2.8.0; Spectio reports the floor and does not enforce it (2026-11-24)

- **Covers:** the Snakemake run on EMBL login1 that finished with 2 of 67 jobs seen, and 12 `output_unknown` spool drops. The bisect over Snakemake 9.23.1 to 9.27.1 and the SLURM plugin's source are in [architecture §13.4](../specs/architecture-plugins-and-packaging.md#134-supported-engine-versions), the bullet on `snakemake-executor-plugin-slurm`.
- **Cause.** The EMBL module `snakemake/9.23.1-foss-2025b` ships `snakemake-executor-plugin-slurm` 2.6.1. Versions before 2.8.0 never log `job_info`, so the bridge has no job to report. With Snakemake 9.27.1 and plugin 2.8.0, the same run matched its golden counts.
- **Open choices:**
  - (a) `spectio doctor` reports the plugin's version, with a `warn` under 2.8.0, and the install guide says how to install a recent Snakemake;
  - (b) also refuse a Snakemake SLURM launch under 2.8.0;
  - (c) ask the EMBL cluster team to update the module.

  **Recommendation: (a), plus (c) from you.** (b) needs the plugin version at launch time, and the module can change under a running server.
- **Install recipe checked:** on login1 on 2026-11-24, `uv tool install snakemake==9.27.1 --with snakemake-executor-plugin-slurm==2.8.0` (uv 0.9.29, in a private temporary tool directory) installed Snakemake 9.27.1 with plugin 2.8.0.
- **Assumed (2026-11-24, [autopilot §10](../playbooks/autopilot.md#10-unattended-mode-thomas-2026-10-30)):** (a), built in PR #337. Item (c) is yours: ask for a module with Snakemake 9.26 or later and the SLURM plugin 2.8.0 or later.
- **Also found:** Snakemake 9.25.2 and earlier log each failed job's `job_error` twice when the run ends. Whether the projector counts it twice is **[to be validated]**. It is kept as a follow-up: de-duplicate `job_error` per job in the logger plugin, as `temp_removed` already is.

### #160 · Question: a workflow's parameters, and registering a workflow, through the API (Thomas, 2026-11-24)

- **Asked by Thomas (2026-11-24):** can a script easily export the list of parameters of a given workflow through the API? Can a script register a workflow through the API?
- **What exists in 0.0.1** ([api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1), the note of 2026-10-30 and FU-P3-87):
  1. **Parameters.** `GET /api/v1/workflows:inspect?location=&revision=` (`spectio_server/api/workflows.py:673`) reads a pipeline without running it and returns its parameter `schema`: `nextflow_schema.json` for Nextflow, `config.schema.yaml` for Snakemake, or `inferred`. It also returns `schema_source`, the profiles and the versions. With `params_file=` it also returns the values of a params file. `GET /api/v1/runs/{id}` returns the parameters a run was launched with.
  2. **Registering.** `POST /api/v1/catalog` (`spectio_server/api/catalog.py:95`) saves an entry `{name, label, engine, location, revision, profile, params_file}` in the user's catalog. `PUT` and `DELETE` work with `If-Match`. Saving fetches nothing: a wrong location shows only when Launch inspects it. There is no `POST /workflows` in 0.0.1.
- **What is missing for "easily, from a script":**
  - **A token.** Every route needs the session cookie of the single-use sign-in link. Tokens for scripts are on the roadmap under "Later" ("Webhooks and tokens for robots"). Whether a script can use `spectio login --print-link` and exchange the link for a cookie is **[to be validated]**.
  - **By catalog name.** Inspect takes a location and a revision, not a catalog entry. A script reads `GET /catalog/{name}` first, then calls inspect.
  - **A flat list.** Inspect returns the JSON Schema as it is (groups, `definitions`, `allOf`). Nothing returns "name, type, default, required" per parameter, nor a ready-to-fill params file.
- **Open choices, with the recommendation:**
  1. (a) document the two calls above as they are, with an example in the API guide; (b) also add `GET /catalog/{name}:params` (or `?catalog=` on inspect) that returns a flat list and a template params file with the defaults; (c) both, after 0.0.1. **Recommendation: (a) now, a docs-only change, then (b) in 0.0.2 with the tokens.** A flat list is easy to derive from the schema the launch form already walks.
  2. Registering by script needs a token first. **Recommendation:** bring "tokens for scripts" forward from "Later" into 0.0.2, with the scopes `catalog:write` and `runs:read`, and nothing that launches, until the authorization design covers it ([authentication-and-access](../specs/authentication-and-access.md)).
- **Why a question:** it changes the 0.0.2 scope and the authentication design, which are Thomas's decisions (triage-policy, scope).
- **Not assumed:** it is a scope question asked by Thomas, so it waits for his answer. Nothing was built.
- **Thomas (2026-12-09):** (a) now: document today's routes (inspect, catalog) with an example in the API guide; the register and params routes, with user-scoped tokens, come in 0.0.2 with T6 ([decision log 2026-12-09](../decisions/log.md)).
- **State:** answered.

### #161 · Decided: what blocks sharing 0.0.1, from Thomas's own test on the EMBL login node (Thomas, 2026-11-24)

- **Thomas, after trying 0.0.1-rc1 on the login node through the SSH tunnel (2026-11-24):** "pas encore partageable en l'état" (not shareable as it is). These items come first:
  1. **Manage catalog.** The screen is not good enough and cannot stay as it is. It needs a new design, starting from the boards `design/ui-canvas/LiteCatalog.dc.html` and `LiteCatalogEntry.dc.html`.
  2. **Alignment between Home and Launch.** The two screens do not line up the same way. Make the page grid, margins and headers match.
  3. **"Where it runs" badges.** Their structure has to be reworked.
  4. **A menu in "Where it runs".**
  5. **Validation with more pipelines,** beyond the synthetic scenarios:
     - from nf-core;
     - from the Snakemake Workflow Catalog;
     - from WorkflowHub;
     - Nextflow modules run directly. Runs that target one module are planned for 0.0.2, behind a flag ([roadmap](../roadmap/index.md#after-001)).
- **Recommendation (not assumed: Thomas sets the order):**
  - UI items 1 to 4: one ux-reviewer pass on the three screens against [ui-spec](../specs/ui-spec.md); the boards are fixed first, then the code.
  - Item 5: a pipeline matrix in [RC1-acceptance](RC1-acceptance.md), a few pipelines per source, each launched on the login node. Every pipeline that fails gets its own follow-up.
- **State:** open. 0.0.1 is not announced while these are open.
- **Found while validating with real pipelines on the login node (2026-11-24):**
  1. **Values a pipeline sets were refused as missing.** nf-core `test` profile (`input`), Snakemake `config/config.yaml`. *Decided (Thomas, 2026-11-24): fix it for Nextflow, Snakemake and modules*, [api §5.12](../specs/api-and-data-model.md#512-effective-parameters-sources-prefill-and-validation-001).
  2. **Snakemake runs in the run's directory, not the pipeline's root.** A relative path of the repository (`.test/config/samples.tsv`) is not found.
  3. **A WorkflowHub URL is cloned as Git** and fails. WorkflowHub needs its own resolver, to the entry's source repository or its RO-Crate.
  4. **The pipeline cache must be on a file system the compute nodes see.** With `data_dir` on the login node's `/tmp`, Apptainer and the Snakemake SLURM jobs failed on the compute node. `spectio doctor` does not check it.
  5. **The failure summary was empty** (`engine_fault`, no message) while `head.out` named the Apptainer error.
  6. **A `data_dir/pipelines` symlink gives a bare 500** (`NotADirectoryError`) instead of a clear refusal.
  7. **No software deployment for Snakemake** (`--software-deployment-method conda` or `apptainer`) outside a profile, while the catalog's workflows use `conda:` and `wrapper:`.
  8. **A server restart signs every browser out**; running runs were adopted again.
  9. **Works:** a script signs in with `spectio login --print-link` and `POST /api/v1/auth/magic-links:exchange` (the open point of #160).
- **Decided (Thomas, 2026-11-24):** findings 2 and 7 are fixed before 0.0.1 is shared. Software deployment is "impératif": a Snakemake run must be able to use conda and Apptainer. The approach (assumed — pending Thomas's review of the PR):
  - each environment carries `software` (`conda`, `apptainer`, both by default) and optional Apptainer arguments, passed as `--software-deployment-method`, with conda and Apptainer caches under `data_dir`, shared by every run; a chosen workflow profile keeps its own settings;
  - the pipeline's `config/` directory is copied into the launch directory, as Snakedeploy lays out a deployed workflow **[to be validated]**, so `configfile:` and the config's relative paths resolve as from the repository's root;
  - `spectio doctor` reports `conda --version` and `apptainer --version` for the environments that use them.
- **Thomas's UI feedback on the login node (2026-11-24, second pass):**
  10. **Runs list:** the State cell was far too long (the whole failure message). One line per state, a more visual status filter with light icons.
  11. **The notification count** was dark on the accent colour and not readable.
  12. **The top bar** did not draw the brand logo: the word was set in another font.
  13. **A failed run** said the same long message four times. It must be much simpler when the user arrives: the failure once, short, with its actions.
- **Found while reading three demonstrator pipelines (2026-11-24):** a Strand-seq Snakemake pipeline with a watcher that launches a run for each new sequencing run, an nf-core fork, and an imaging Nextflow repository.
  14. **`configfile:` through a variable** (`NAME = "config/config.yaml"` then `configfile: NAME`) is not read as a literal; the defaults are then incomplete.
  15. **A pipeline's own parameter description** (a YAML with `desc`, `type`, `required`, `default`, `category` per key) is not JSON Schema; Spectio infers a flat form of every config key instead.
  16. **Workflow profiles outside `profiles/`** (for example `workflow/snakemake_profiles/<version>/<site>`) are not offered.
  17. **Several entry scripts in one Nextflow repository** (`main_<name>.nf`, no `main.nf`): a catalog entry cannot name its entry script.
  18. **A private GitLab reached over SSH** as the pipeline's source.
  19. **A watcher as an API client:** it keeps detecting and preparing the data, and launches through `POST /runs` with the sequencing run's ID as its `Idempotency-Key`, so its runs show in Spectio. It needs a token for a script rather than a sign-in link (#160).

### #162 · Decided: a central UI for every user, one runner per user on the login node, beside the per-user server (Thomas, 2026-11-24)

- **Thomas (2026-11-24):** one central, hosted UI for all users, so that nobody deploys the server; sign-in through OIDC later, reusing depictio's code. Jobs are not launched on Kubernetes for now. In every case each user has their own runner on the login node.
- **Thomas (2026-11-24, same day):** both deployments must work in Spectio: the server each user runs on the login node (0.0.1), and the central UI with a runner per user.
- **What exists:** the shared server, remote runners that pull their commands over outgoing HTTPS ([admin-and-operations §3.2](../specs/admin-and-operations.md)), the Helm chart ([architecture §7.5](../specs/architecture-plugins-and-packaging.md)), background tasks in SQL ([architecture §7.6](../specs/architecture-plugins-and-packaging.md)) and the sign-in methods ([authentication-and-access §2](../specs/authentication-and-access.md)) are specified as "later (open)" in [dev-environment-and-testing §15.1](../specs/dev-environment-and-testing.md). The data model is already multi-user ready.
- **Open:** how a user's runner proves who it is and is paired to their account (#12–#14); how the central server reaches files that only the login node sees (logs, results, previews: through the runner); Postgres; what 0.0.1's token link becomes.
- **Recommendation:** after 0.0.1 is shared, one planning step: a spec review focused on "central server, runner per user", then a spike with the server on a local Kubernetes cluster and one runner on the login node.
- **State:** decided direction; the planning step is not scheduled yet.

### #163 · To choose: the UI redesign direction and the wordmark (T3, 2026-11-29)

- **What:** three directions for Run detail, each running and finished: A · Ops console (`design/ui-canvas/Redesign-A.dc.html`) (dense, icon rail, KPI strip, SLURM queue panel, log docked), B · Calm document (`design/ui-canvas/Redesign-B.dc.html`) (one column, status in sentences, stepper, slim log bar), C · Timeline and inspector (`design/ui-canvas/Redesign-C.dc.html`) (execution timeline with queue waits and ETA, side inspector, log follows the selection). Three wordmarks (`design/ui-canvas/Wordmarks.dc.html`): W1 wide caps, W2 soft lowercase, W3 spectrum bar.
- **Recommendation:** A as the base (density, everything on one screen), with C's timeline as a Run detail tab; W1, closest to depictio.
- **Open:** wordmark font licences [to be validated]; the board data is illustrative.
- **Thomas (2026-11-30):** accepted the recommendation: direction A as the base, C's timeline as a Run detail tab, wordmark W1.
- **State:** decided; the rollout (T3c) starts with Run detail.

### #164 · To review: multi-user defaults taken overnight (T5, 2026-11-29)

- **What:** the six defaults of the [decision log entry of 2026-11-29](../decisions/log.md) (admins do not read private runs, invite-only, read-only shares, token out of argv, runner allowlist, one SQLite replica).
- **Open:** reuse `single` mode plus OIDC or keep the new `central` mode name (built as `central`); porting depictio's OIDC code (MIT, same author) into Spectio [licence to be validated].
- **Next, needing Thomas:** the deployment to `datasci-spectio-dev-internal` with a link only Thomas can use, then the IT request (OIDC client, DNS name, certificate).
- **Thomas (2026-11-30):** accepted the six defaults; the deployment waits for his cluster access (the `k8s` context does not answer unattended).
- **Thomas (2026-12-09):** the multi-user mode keeps the name `central` ([decision log 2026-12-09](../decisions/log.md)). The licence of depictio's OIDC code stays to be validated.
- **State:** decided.

### #165 · Snakemake on SLURM: which `--cores` should Spectio pass? (T11 corpus round 7, 2026-12-14)

- **What:** MPUSP/snakemake-ms-proteomics v1.1.1 failed in 61 s: "Workflow requires a total number of cores to be defined" (`protein_search.smk:35`, threads as a share of `workflow.cores`). On a SLURM environment Spectio passes `--jobs 100` and no `--cores`; with a remote executor Snakemake 9.27.1 then leaves `cores` unset (`snakemake/cli.py:2103-2108` sets it from `--jobs` only for a local executor). [T1 issue 26](t1-issues-2026-12-08.md).
- **Options:**
  - (a) pass `--cores N` beside `--jobs` on SLURM, with N the environment's CPUs-per-job cap when set, else 8 (a rule's `threads` then becomes the job's CPUs);
  - (b) a per-launch `cores` field (api §5.7 `default_resources` style), no default;
  - (c) leave it: such pipelines need a workflow profile.
- **Recommendation:** (a), with (b) later if a site asks. **Assumed:** (a) is drafted only (issue 26), not built tonight.

### #166 · A failed pre-pull image no longer fails the run (T11 corpus round 7, 2026-12-14, applied)

- **What:** nf-core/rnaseq failed in its pre-pull on `clara-parabricks` (a GPU image the `test` profile never runs). The pre-pull now reports a failed image and goes on; the engine pulls it if a task needs it ([T1 issue 28](t1-issues-2026-12-08.md), api §5.4 note of 2026-12-14).
- **Options:** (a) as applied: go on, report; (b) back to "a failed pull fails the run".
- **Recommendation:** (a): the engine's own behaviour, and the failure, if any, then names the task. **Assumed:** (a), built on `docs/corpus-r7` and installed on the login1 server. *Merged with the pull job 2026-12-19 (G3-R7-LAND): the pull job's tests had assumed (b); they now assume (a) for an image that cannot be pulled, and a job that exits non-zero still fails the run.*

### #167 · Four round-7 runs still pre-pulling after the night (T11 corpus round 7, 2026-12-15)

- **What:** at 07:25 on 2026-12-15, after the night's cluster OK, nf-core/viralrecon, scrnaseq, mhcquant and mag (rows 87, 90, 93, 97 of [round 7](../progress/T1-corpus.md)) were still in their heads on login1, pulling images through the two pull slots. None had a SLURM job yet. Every image they pull stays in `/scratch/tweber/.spectio/images` for later rounds.
- **Options:** (a) let them finish, collect them and add their rows to the PR; (b) cancel them through Spectio's API and resume them in a later round, from the cache.
- **Recommendation:** (a) until 09:30, then (b) for any run still pre-pulling, so that nothing loads login1 during the day without Thomas's OK. **Assumed:** (a), waited for until 09:30; the PR states the outcome.

### #168 · Decided: login1 span for the four-week goals (Thomas, 2026-12-15)

- **What:** the span that opens `needs: cluster` lots for autopilot v2 ([decision log 2026-12-15](../decisions/log.md)).
- cluster_ok: 2026-12-16 → 2027-01-12 (≤10 runs until 2027-01-04, then ≤5 again, Thomas 2026-12-27; ≤5 runs, ≤3 pre-pulls since 2026-12-19, Thomas; was ≤3 and ≤2; /scratch/tweber only)
- **State:** decided.

### #169 · Assumed: tracks the loop leaves alone while a manual session owns them (T17, 2026-12-15)

- **What:** autopilot v2 skips a track that has a `manual:` line here. Two sessions are running by hand: T1 corpus round 8 on `docs/corpus-r7` (shared checkout) and T16 distillation wave 2 on `spike/skill-distill` (the box).
- **Recommendation:** delete a line when its session has merged; the G3 lots (track T1) start then.
- **State:** assumed (T17), pending Thomas.
- **Update (Thomas, 2026-12-15):** `manual: T16` lifted: T16 is merged (PR #515, closing §7.14 of the [note](../research/skill-distill-refract-2026-12-14.md)), and `.autopilot/locks/box` is removed. Six lot types have a skill routed to the box (`refract-dispatch` §4b); each session takes its own lease (`net.sh up|down <name>`). Inbox #177 (a) applies: the next review routes the mechanical lots to `refract-box`.


### #170 · Board choices that were built but never recorded (steering, 2026-12-15)

- **What:** the G7 page list (`docs/plans/ui-pages.md`, lot G7-PAGES) found four boards built into the app with no recorded choice: Home-H, Run-I, LaunchInputs-K and Catalog-L. Only the six choices in `Proposal-Index.dc.html` (2026-12-01) are written down. G7 counts a page as "on the canon" only from a chosen board, so these four pages cannot count yet.
- **Options:** (a) write one `board chosen:` line per board you accept, so the four pages count; (b) leave them unrecorded and send the pages back to a board lot.
- **Recommendation:** (a) for the boards you still agree with. A board choice is yours; steering does not assume it.
- **State:** open (reserved: UI board choice).

### #171 · A board-design lot does not wait for a board choice (steering, 2026-12-15)

- **What:** the three successors of G7-PAGES (G7-BOARD-PERFORMANCE, -TARGET, -RUNS) carried `needs: [thomas]`. In `ready.py` that need means "wait for a `board chosen:` line", which only a UI *build* lot needs (goals G7). A lot that *draws* the comparison board could never start.
- **Recommendation:** board-design lots carry no `thomas` need; the build lot that follows carries it. Applied to G7-BOARD-RUNS, the one lot admitted. The two others stay proposed with their need until a later review admits them.
- **State:** assumed: steering.

### #172 · Assumed: quarantined jobs of the red baseline, to fix before the first milestone tag (CI-MILESTONE, 2026-12-15)

- **What:** the red baseline of PR #514 is fixed except two jobs, now `continue-on-error` in `ci.yml` with a reason on each step:
  1. **mypy strict over `tests/`** (47 errors in 20 files: `attr-defined` on monkeypatched modules, missing annotations). The source (`mypy packages --exclude /tests/`) is clean and gating.
  2. **8 web test files** (15 tests: `phone`, `CatalogPage`, `ComputePage`, `LaunchCatalog`, `LaunchProfile`, `ConfigLayers`, `TaskFiles`, `GraphPanel`), stale after the Launchpad, Compute and Launch screens changed (nav labels, `Use <entry>` buttons, TaskFiles columns); some also hit the 5 s timeout.
- **Not observed:** `pytest` over the workspace (`product` stopped at ruff on #514) and the `e2e-local` smoke (red on #514, outside `ci-ok`). The first milestone run reads them; fix what it shows before the tag counts.
- **Issue draft:** "Rewrite the stale web tests and type the tests/ directory" — lists the two groups above; done when both `continue-on-error` lines are gone.
- **Recommendation:** one lot (track T17 or the owner of the Launchpad) before the first `milestone-*` tag, so a milestone run is green without exceptions.
- **State:** assumed (CI-MILESTONE), pending Thomas.

### #173 · Lot T11-CHECK blocked after two failed attempts (autopilot driver, 2026-12-15)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'uv run --locked pytest -q packages/spectio/tests -k check && uvx --with mkdocs-material mkdocs build --strict -q' exited 1: 12 failed, 45 passed, 924 deselected in 5.09s
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.

### #176 · T11 paused by a false failure; inbox numbers collide with the T11-CHECK branch (steering, 2026-12-15)

- **What:** T11-CHECK's work is done on `feat/t11-check` (`spectio check` prototype, cli §7, `test_check.py` 9 passed). Its exit check failed twice because `pytest -k check` also selects `test_observed.py`, which reads `/proc/self/stat` and fails on macOS, not the lot's code. The driver then paused T11, which also holds G4-CHECKREPORT (it depends on T11-CHECK, a pipeline step whose status steering may not change). The branch also writes inbox #173–#175, while `autopilot/integration` already has a #173 (the driver's block notice).
- **Options:** (a) remove the pause file `.autopilot/locks/paused-T11` in the main checkout so the admitted T11-CHECK-LAND lands the branch with a narrowed exit check (`test_check.py` only), and narrow T11-CHECK's exit check in `pipeline.yaml` and mark it done so G4-CHECKREPORT can start; (b) leave T11 paused until a manual session.
- **Recommendation:** (a). Steering added T11-CHECK-LAND (admitted, it renumbers the branch's inbox entries); the pause and the `pipeline.yaml` change are yours.
- **State:** assumed: steering (the lot is admitted; it waits on the pause).
- **Update (steering, 2026-12-15 22:25):** T11-CHECK-LAND failed only its successors line; T11-CHECK-LAND2 replaces it. G4-CHECKREPORT still depends on the pipeline step T11-CHECK, which steering may not mark done: once T11-CHECK-LAND2 merges, set T11-CHECK to done (or narrow its exit check to `test_check.py`) so G4-CHECKREPORT can start. Still yours.

### #177 · G1's Refract share is 0 of 7 lots while the box is locked (steering, 2026-12-15)

- **What:** G1 asks for ≥ 40 % of lots on Refract over the period. The box is locked while the T16 overfitting measurement runs (decision log, 2026-12-15, first v2 run), so no lot can take `route: refract-box`.
- **Options:** (a) keep the lock until T16 reports, then route the mechanical lots (CI-QUARANTINE-like test rewrites, G3-CLASSIFY, T11-WIRE) to `refract-box`; (b) unlock now for one lot.
- **Recommendation:** (a). The share cannot be measured before T16 ends; the next review routes the first mechanical lot to Refract once `manual: T16` is lifted.
- **State:** assumed: steering.

### #178 · Lot CI-QUARANTINE blocked after two failed attempts (autopilot driver, 2026-12-15)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'uv run --locked mypy packages && (cd web && npx vitest run) && ! grep -q QUARANTINE .github/workflows/ci.yml' exited 1:    Duration  115.32s (transform 19.21s, setup 17.80s, import 125.46s, tests 720.54s, environment 58.60s)
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Handled (steering, 2026-12-15 20:10):** option (a), as the landing lot CI-QUARANTINE-LAND on `lot/CI-QUARANTINE` with `vitest --maxWorkers=3`. *Assumed: steering.*

### #179 · Lot G2-SPIKE-OOD blocked after two failed attempts (autopilot driver, 2026-12-15)

- **What:** the lot failed its shell checks twice: FAIL docs: mkdocs build --strict failed: WARNING -  Doc file 'research/spike-ood-batch-connect-2026-12-15.md' contains a link '../../spikes/ood-batch-connect/rnode.png', but the target '../spikes/ood-batch-connect/rnode.png' is not found among documentation files. WARNING -  Doc file 'research/spike-ood-batch-connect-2026-12-15.md' contain
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Handled (steering, 2026-12-15 20:10):** option (a), as the landing lot G2-SPIKE-OOD-LAND on `lot/G2-SPIKE-OOD`, which fixes the two image links. *Assumed: steering.*

### #180 · Runs list (ui-spec §4.3): pick option A or B (lot G7-BOARD-RUNS, 2026-12-15)

- **What:** two comparison boards for the Runs list: `design/ui-canvas/Proposal-Runs-A.dc.html` (one table cut like depictio's Projects page: pill search, state filter with counts, star column, Progress and Where columns, phone cards) and `design/ui-canvas/Proposal-Runs-B.dc.html` (three sections: Needs you, Running and queued, Finished). Both are listed in `Proposal-Index.dc.html`, not marked Chosen.
- **Options:** (a) A, a restyle of `web/src/runs/RunsPage.tsx`, about half a web lot, no new API; (b) B, about 1½ web lots plus a server lot (a "needs you" filter on `GET /runs`, `stall` on list items, per-section counts).
- **Side questions:** should Pin become a star? Should the Scope filter (pipelines or single steps) move into the column filters, and into the Filters sheet on the phone? The no-permission wording is [to be validated].
- **Recommendation:** (a). The canon names depictio's Projects page as the model for lists, #161 asked for a simpler list, and Home H already shows what needs attention.
- **State:** decided (Thomas, 2026-12-27): layout A, one table, as drawn: Pin is a star, and the Scope filter sits behind the Filters icon. Built by the UI redesign session on `feat/ui-redesign`, one PR per page; steering does not admit the queued lot.
- board chosen: G7-BUILD-RUNS (layout A)

### #181 · Driver: a landing lot cannot reuse a branch that is checked out in another worktree (steer, 2026-12-15)

- **What:** steer 20:10 admitted G2-SPIKE-OOD-LAND and CI-QUARANTINE-LAND with `branch: lot/<original>`. `tools/autopilot/auto.sh` `setup_lot` runs `git worktree add wt/<new id> <branch>`, which git refuses while the original lot's worktree still holds that branch. Both lots were marked failed twice ("worktree add failed") without starting.
- **Options:** (a) briefs for landing lots never set `branch:`; the lot starts from `autopilot/integration` and runs `git merge --no-ff <original branch>` first (applied); (b) also teach `setup_lot` to reuse the worktree that already holds the branch, in a small T17 lot; (c) remove the stale worktree of a blocked lot when a landing lot is admitted (deletes local state: not done by steer).
- **Recommendation:** (a) now, (b) when a T17 lot is next admitted.
- **State:** assumed: steering, (a) applied: G2-SPIKE-OOD-LAND2 and CI-QUARANTINE-LAND2 replace the two rejected lots; T11-CHECK-LAND lost its `branch:` the same way.

### #182 · Lot G2-SPIKE-OOD-LAND2 blocked after two failed attempts (autopilot driver, 2026-12-15)

- **What:** the lot failed its shell checks twice: FAIL successors: no lot with proposed_by: G2-SPIKE-OOD-LAND2 in .autopilot/queue.d/G2-SPIKE-OOD-LAND2.yaml and no 'successors: none —' line in the handoff
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Handled (steering, 2026-12-15 20:30):** option (a). The work is done on `lot/G2-SPIKE-OOD-LAND2`; only the handoff's `successors: none —` line was missing, because the steer's brief was ambiguous. G2-SPIKE-OOD-LAND3 merges that branch and writes the exact line. *Assumed: steering.*

### #183 · Lot CI-QUARANTINE-LAND2 blocked after two failed attempts (autopilot driver, 2026-12-15)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'uv run --locked mypy packages && (cd web && npx vitest run --maxWorkers=3) && ! grep -q QUARANTINE .github/workflows/ci.yml' exited 1:    Duration  182.06s (transform 6.45s, setup 9.99s, import 58.25s, tests 426.13s, environment 37.77s)
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Handled (steering, 2026-12-15 20:30):** option (a), changed. The same vitest check has now failed three times in the driver under load (15–80), while passing in the workers at load 12. CI-QUARANTINE-LAND3 finds the load-sensitive tests and gives them their own timeouts (no retry, no skip), with `--maxWorkers=2`. *Assumed: steering.*

### #184 · Driver: the exit_check failure tail loses the failing test names (steer, 2026-12-15)

- **What:** `tools/autopilot/lotcheck.sh` keeps the last line of a failed exit check. For vitest that is the `Duration` line, so #178 and #183 say nothing about which tests failed, and each retry is blind. The steer cannot change code.
- **Options:** (a) a small T17 lot: on failure, keep the lines that match `FAIL|×|Error` (at most 5) before the last line; (b) keep the whole check output in `.autopilot/runs/<ts>-<id>.check.log` and point to it in the journal; (c) leave it.
- **Recommendation:** (b), which also serves pytest and mkdocs. Bundle it with option (b) of #181 in one T17 lot after CI-QUARANTINE-LAND3.
- **State:** assumed: steering, queued as a proposal only (no lot admitted: none were done in the period).

### #185 · To decide: T16 lot 0 proposals and the student sandbox (2026-12-14)

- **What:** [findings](../research/skill-distill-refract-2026-12-14.md). Startup context about 13.5k tokens; cuts C1–C7 (about 4k at most); autocompact proposal (Sonnet 200000, Opus 250000, env in `tools/autopilot/run.sh`); Refract serves GLM-5.3, DeepSeek-V4.1-Flash-1017 and Qwen4-35B-A3B-FP8; skill-distill's Claude Code adapter works with `refract.json`.
- **Recommendation:** apply C1, C2, C4 and C7 (no risk); C3 and C5 after reading the diff; the autocompact values as proposed. Run students in a container or restricted user; no login1 access for trials; first teacher lot is local (Progress section).
- **Open:** real context window of each Refract model and a rate for cost **[to be validated]**; whether to ask the admins for a larger DeepSeek or GLM.
- **State:** open; nothing applied.

### #186 · Lot T11-CHECK-LAND blocked after two failed attempts (autopilot driver, 2026-12-15)

- **What:** the lot failed its shell checks twice: FAIL successors: no lot with proposed_by: T11-CHECK-LAND in .autopilot/queue.d/T11-CHECK-LAND.yaml and no 'successors: none —' line in the handoff
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Handled (steering, 2026-12-15 22:25):** option (a). The work is done on `lot/T11-CHECK-LAND`; the handoff wrote "successors: none new." mid-line. T11-CHECK-LAND2 merges that branch, renumbers its three inbox entries after the highest number here (they collide with #186 and #187), and writes the exact line. T17-DRIVER-FIX makes the successors check tolerant. *Assumed: steering.*

### #187 · Assumed: the G2 interop verdicts I1–I9 (G2-CLOSE, 2026-12-15)

- **What:** [interop §10](../research/interop-2026-12-15.md#10-spike-results-2026-12-15) gives the final go / no-go per integration after the three spikes. Go: I1 (token not in a tool parameter), I2, I4 (read only), I5, I6 (four conditions), I6c, I7 (poll first), I8 (reference only). No-go: I3, I6b, I9 (kept as a use case).
- **Options:** (a) accept all; (b) accept, but also queue a build lot for I6 (base path and trailing-slash redirect in the web UI); (c) change a verdict.
- **Recommendation:** (a) now; I6's conditions go to G2-OOD-SPEC, then a build lot once Thomas wants OOD sites.
- **State:** assumed, pending Thomas. No spec was edited by this lot; G2-PAT-SPEC and G2-OOD-SPEC apply the spec lines.

### #188 · Assumed: `spectio check` exit codes 20 and 21 (T11-CHECK, 2026-12-15)

- **What:** `spectio check` needs one exit code per verdict ([cli §7.3](../specs/cli-and-shared-libraries.md#73-verdict-and-exit-codes)).
- **Options:** (a) `ready` 0, `overlay` 20, `unsupported` 21, apart from the codes of cli §2 (1 failure, 2 usage, 4 not found, 10 gate); (b) 0 / 1 / 1 with the verdict only in the JSON; (c) reuse 10 and 11.
- **Recommendation:** (a): a script tells a verdict from a failure without parsing JSON, and 10 stays the gate's.
- **State:** assumed (T11-CHECK), pending Thomas.

### #189 · Assumed: the server runs `check` at inspect and at catalog registration, as advice only (T11-CHECK, 2026-12-15)

- **What:** the CLI ↔ API relation of `spectio check` ([cli §7.5](../specs/cli-and-shared-libraries.md#75-the-cli-and-the-api)).
- **Options:** (a) `GET /workflows:inspect` adds a `check` field and the catalog keeps the report with each entry; the verdict never refuses a launch; (b) the same, and `unsupported` refuses a catalog entry; (c) CLI only.
- **Recommendation:** (a). The reader is one library function on the checkout the server already makes; a refusal would block pipelines the static rules misjudge (round 7: the sized-memory rule matches three pipelines, one failed).
- **State:** assumed (T11-CHECK), pending Thomas. Not built: the prototype is the library and `python -m spectio.check`.

### #190 · Assumed: the Nextflow syntax parser per pipeline, decided by `check --lint` (T11-CHECK, 2026-12-15)

- **What:** login1's `nextflow.sh` sets `NXF_SYNTAX_PARSER=v1` for a hard-coded list of pipelines (T1 issue 22). Statically, `check` finds a v2 pipeline (a typed `params` block) but cannot tell which ones need v1: the "manifest older than 25.10" heuristic misses bacass 2.7.0, funcscan 4.0.0 and hic 3.0.0 ([cli §7.6](../specs/cli-and-shared-libraries.md#76-the-zero-intrusion-audit), item 4).
- **Options:** (a) `check --lint` runs the site's `nextflow lint` once (an engine call, no run) and the catalog entry keeps `nxf_syntax_parser`; (b) the head retries once with v1 when the first compile fails; (c) keep the site wrapper's list.
- **Recommendation:** (a), with (b) as the fallback for a pipeline outside the catalog. A spike first: `nextflow lint` on the 7 v1 pipelines of round 7 **[to be validated]**.
- **State:** assumed (T11-CHECK), pending Thomas. Successor lot T11-LINT proposed.

### #191 · Lot T11-WIRE blocked after two failed attempts (autopilot driver, 2026-12-15)

- **What:** the lot failed its shell checks twice: FAIL docs: mkdocs build --strict failed: WARNING -  Doc file 'specs/api-and-data-model.md' contains a link 'cli-and-shared-libraries.md#74-json-contract---json-schema-1', but the doc 'specs/cli-and-shared-libraries.md' does not contain an anchor '#74-json-contract---json-schema-1'. |(full output: .autopilot/runs/20261215T220223Z-T11-WIRE.check.log)
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Handled (steer, 2026-12-16 01:25):** (a) done. T11-WIRE-FIX fixed the anchor on `lot/T11-WIRE` and landed it (936c5ade); T11-WIRE is set to `rejected` (landed) in the queue.

### #192 · The Mac's disk is full: every lot fails until space is freed (steer, 2026-12-15)

- **What:** `df /` shows 141 MiB free (100 %). Lot G5-LABID-LOCAL stopped on ENOSPC after pulling the LabID image (amd64, 4.27 GB) and cloning LabID-Server to `/tmp/g5-labid` (handoff-G5-LABID-LOCAL). Any further lot, Docker build or `uv` cache write will fail the same way.
- **Options:** (a) Thomas frees space: `docker builder prune` (about 10 GB of build cache, per the handoff), `rm -rf /tmp/g5-labid`, and drop the LabID image if G5 can wait; (b) move Docker's disk image to another volume; (c) leave it as is and run no lots.
- **Recommendation:** (a). Deleting caches and images is Thomas's call, so steering deletes nothing. **Assumed: steering:** no lot is admitted until `df -g /` shows at least 15 GB free; G5-LABID-LOCAL-RESUME stays `proposed` and checks the disk first.
- **Update (steer, 2026-12-16 01:25):** `df -g /` shows 8 GB free. T11-WIRE-FIX and T11-CORES ran and passed at that level. **Assumed: steering:** the 15 GB floor applies to lots that pull images, build containers or boot LabID (G5); a light lot (no pull, no build, clones under `/tmp` deleted at the end) may run with at least 5 GB free. Freeing space (option a) is still Thomas's call.

### #193 · A blocked lot was recorded as done because its exit check ignored an unknown flag (steer, 2026-12-15)

- **What:** G5-LABID-LOCAL's handoff says "blocked", but the journal says `done` (23:13). Its exit check `bash dev/demo/g5-flow.sh --mock --labid-local` passed because `g5-flow.sh` ignores a flag it does not know, so the old stub flow ran (`.autopilot/runs/20261215T220850Z-G5-LABID-LOCAL.check.log`: `RESULT g5-flow pass`). This inflates G1's first-try count and hides G5's real state.
- **Options:** (a) the driver records a lot as `blocked` when its handoff's first line or its `LOT` line says blocked, whatever the exit check says; (b) every exit check that tests a new flag first greps for it (done by steering for G5-LABID-LOCAL-RESUME and G5-DEPICTIO-TEMPLATE); (c) both.
- **Recommendation:** (c). **Assumed: steering:** (b) is applied in the queue now; (a) is a driver change, written as a T17 lot once the T17 pause ends.

### #194 · Performance (ui-spec §4.12): pick option A or B (lot G7-BOARD-PERFORMANCE, 2026-12-16)

- **What:** two comparison boards for the run's Performance tab and the Performance page: `design/ui-canvas/Proposal-Performance-A.dc.html` (one card stack in the spec's order: one control bar for metric, Used | % of request and Count, then the waste lines, full-width chart cards with Chart | Table, and the AG Grid table; the page's filters sit in one wrapping row like the Runs list; it draws 12 states and three phone screens) and `design/ui-canvas/Proposal-Performance-B.dc.html` (depictio dashboard tiles: each chart has its own metric tabs and a Controls rail, the waste lines sit in the rail, the page's filters are in a right Filters panel; no states or phone drawn).
- **Options:** (a) A: no spec edit, about 2 web lots on top of the server routes of api §5.5; (b) B: needs a ui-spec §4.12 edit (controls per tile, filters as a side panel) and about 2½ web lots.
- **Side questions:** teal `#12808A` as `--sp-section-performance`? A Performance item in ProposalSidebar? The boards found what api §5.5 does not serve yet: no `pipeline_order` and no `sources` in the summary groups, no `run_id` on `min_task`/`max_task`, no `sort=mem_eff|cpu_eff` on `GET /runs/{id}/tasks`, and no counts on the facets.
- **Recommendation:** (a). §4.12 puts one metric in the URL for the whole view, so one bar above every card is honest, while tabs on each tile suggest the charts can differ. A also gives the box plot the full width that long Nextflow names need, and it reuses the Runs list filter row and the Run C tabs.
- **State:** decided (Thomas, 2026-12-27): layout A, one card stack. It needs the server routes of api §5.5 first. Built by the UI redesign session on `feat/ui-redesign`, one PR per page; steering does not admit the queued lot.
- board chosen: G7-BUILD-PERFORMANCE (layout A)

### #195 · Runs that target one module or one rule (ui-spec §4.15): pick option A or B (lot G7-BOARD-TARGET, 2026-12-16)

- **What:** two comparison boards: `design/ui-canvas/Proposal-Target-A.dc.html` (under the run name, a named group of kit Tags: kind in the scope colour, name, version, checksum with an icon Copy, after depictio's Template cell; the Snakemake steps chain stays in the Rules card; Current redrawn from `web/src/runs/target.tsx`, depictio reference, 9 states, 2 phone screens) and `Proposal-Target-B.dc.html` (no target row: version, source and checksum move to Facts, the rules table tags the target and folds the rules not needed into one row, no chain).
- **Options:** (a) A: no spec edit, about a third of a web lot (a restyle of the built screen); (b) B: needs a ui-spec §4.15 edit (Run header and Snakemake target run), cheaper to build.
- **Side questions:** a sky tone on the kit Tag for the rule/file scope colour (today local in `runs.css`)? §4.15 still says the Runs table shows a Scope badge while the build shows plain text "Single step" (#161): update the spec line to the build? A 24 px left gutter so a wrapped chain's arrow stays inside the card?
- **Recommendation:** (a). It keeps the design agreed on 2026-11-11 with no spec edit and fixes the built screen's canon misses (a second badge style, a text Copy button, the kind in capitals). B pushes a changed checksum one card lower and drops the chain that Launch's dry-run preview draws.
- **State:** decided (Thomas, 2026-12-27): layout A, kit tags with the chain kept. The Runs list follows board Runs A (#180), so it has no Scope column. Built by the UI redesign session on `feat/ui-redesign`, one PR per page; steering does not admit the queued lot.
- board chosen: G7-BUILD-TARGET (layout A)

### #196 · Docker's image store returns I/O errors: the Refract box and every container lot are down (steer, 2026-12-16)

- **What:** on 2026-12-16 09:10, `docker images` and `docker image inspect spectio-student:2.1.346` (and `spectio-student-py:2.1.346`) fail with `blob sha256:… input/output error` under `/var/lib/containerd/io.containerd.content.v1.content/blobs`. The daemon answers (`docker info` is fine), but stored blobs cannot be read, most likely damage from the full disk of #192. Free disk is 11 GB (`df -g /`).
- **Effect:** no `refract-box` lot can run (the six distilled skills need those images), so G1's Refract share stays at 0; the G5 lots (compose stacks) cannot run either.
- **Options:** (a) Thomas resets Docker Desktop's data (Troubleshoot → Clean / Purge data), frees disk to ≥ 15 GB, then rebuilds or re-pulls the student images (`spikes/skill-distill/sandbox/`); (b) only `docker system prune` the broken images, keeping the rest; (c) leave it, and route only Docker-free lots until the end of week 1.
- **Recommendation:** (a): the store is damaged below the image level, so a prune may not clear it. Steering does not delete data, so nothing is done here.
- **State:** open (deleting Docker data is Thomas's call). *Assumed: steering:* until then, steering admits only Docker-free lots (option c), and route `refract-box` is not used.
- **Update (steer, 2026-12-16 22:27):** the store now reads clean: `docker info` answers with 0 images, `docker images` no longer fails, `docker run hello-world` works, and 16 GB are free. This looks like option (a), done outside the repository; steering does not mark the entry answered. The student images (`spikes/skill-distill/sandbox/`) are not rebuilt, so `refract-box` stays unused. *Assumed: steering:* the container lot G5-LABID-LOCAL-RESUME is admitted. Thomas: rebuild the student images, or confirm here that a lot may (about 2 GB of disk).
- **Update (steer, 2026-12-16 23:20):** free disk is now 166 GB, so the disk reason for asking is gone. *Assumed: steering:* lot T16-STUDENT-IMAGES rebuilds `spectio-student` and `spectio-student-py` with the scripts in `spikes/skill-distill/sandbox/` (it deletes nothing). Thomas: revert by rejecting the lot in `.autopilot/queue.yaml`.
- **Update (T16-STUDENT-IMAGES, 2026-12-16):** the images are rebuilt with `spikes/skill-distill/sandbox/build.sh` and `build-py.sh` (no script change; the PyYAML dist-info had to be fetched into the uv cache first). `spectio-student:2.1.346`: 422 MB, digest `sha256:b4e2983a66b36a66a84e227af370a9f3368bdc06fce9e024a444457b266d7759`. `spectio-student-py:2.1.346`: 547 MB, digest `sha256:aa21e880b77305aa7726c66bfde74878290813998b1a05dfa15b480b28111811`. `isolation_test.sh` was not run (needs the Refract key and the VPN). Container lots can run again.

### #197 · `spectio check` answers `ready` for a Snakemake pipeline with no image when conda covers its rules (G4-CHECK-CONDA, 2026-12-16)

- **What:** 34 of 179 pipelines read `overlay` for "a container image". Under the default environment (conda and Apptainer, inbox #161), a launch without a profile deploys each rule's `conda:` or `wrapper:` environment, so an image is not needed when those cover every rule that runs something. 13 of the 34 are like that.
- **Effect:** under `--software apptainer` (the default) these 13 now read `ready` with a note that conda is used: 144 of 179 ready (was 131). `singularity` and `docker` are unchanged. A machine without conda, or an environment that lists Apptainer only, would fail at launch although the check said `ready`.
- **Options:** (a) `ready` with the note; (b) keep `overlay` and only add the note; (c) a fourth verdict or a launch value that names conda.
- **Also conservative:** a `run:` or `template_engine:` rule with no environment keeps `overlay` (one pipeline each), although an image would probably not reach them **[to be validated]**.
- **Recommendation:** (a).
- **State:** open. *Assumed:* (a), applied in cli §7.2 and `check.py`.

### #198 · Spectio writes `apptainer.enabled = true` for a Nextflow launch under Apptainer (G4-NF-APPTAINER, 2026-12-16)

- **What:** 13 pipelines of the corpus have no `apptainer` profile. The head script's own config now writes `apptainer.enabled = true` when the environment's software lists Apptainer and nothing else (pipeline config, chosen profile, config layer, extra file) switches a software tool on. `check` reports it as a launch value.
- **Effect:** ready with no overlay goes from 144 to 157 of 179. This also changes pipelines that have an `apptainer` profile the user did not choose: their tasks now run in containers, as the environment says. Nothing was run on real pipelines. 10 of the 13 are DSL1, which current Nextflow cannot run, and `check` does not detect it: without them 147 of 179.
- **Options:** (a) keep it; (b) write it only when the pipeline has no `apptainer` profile; (c) keep `overlay` and let the user add the line.
- **Recommendation:** (a), and detect DSL1 in `check` next (successor G4-NF-DSL1).
- **State:** open. *Assumed:* (a), applied in `headscript.py`, `check.py` and cli §7.6 item 12.

### #199 · Exit checks that run all of `test_headscript.py` fail on Thomas's Mac (G4-NF-APPTAINER, 2026-12-16)

- **What:** four tests fail on macOS with and without this lot: `test_resume_head_script_nf`, both `test_resume_head_script_smk` cases (they need `/proc`) and `test_cancel_during_the_listing` (needs bash 4.2; `/bin/bash` is 3.2). Under bash 5.3 (`pixi exec`) only the three `/proc` tests fail.
- **Effect:** `lotcheck.sh` fails any lot whose exit check runs the whole file, G4-NF-APPTAINER included, whatever its code does.
- **Options:** (a) `skipif` on these four when `/proc` or bash ≥ 4.2 is missing; Linux CI still runs them; (b) exit checks on macOS deselect them by name; (c) run lot checks on Linux (not possible while #196 is open).
- **Recommendation:** (a).
- **State:** assumed. *assumed: steering (a) applied by G4-NF-APPTAINER-LAND* (2026-12-16): `skipif` on these four cases only, no assertion changed; pending Thomas.

### #198 · Lot G4-NF-APPTAINER blocked after two failed attempts (autopilot driver, 2026-12-16)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'uv run --locked pytest -q packages/spectio/tests/test_headscript.py packages/spectio/tests/test_check.py && grep -q 'apptainer.enabled' packages/spectio/src/spectio/runner/headscript.py' exited 1: FAILED packages/spectio/tests/test_headscript.py::test_resume_head_script_smk[False] FAILED packages/spectio/tests/test_headscript.py::test_resume_head_script_smk[True] 4 failed, 207 passed, 1 skipped, 3 deselected in 18.75s  (full output: /Users/tweber/Gits/workspaces/spectio-workspa
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Steering (2026-12-16 12:00):** (a) applied, *assumed: steering*. The lot's work is kept on `lot/G4-NF-APPTAINER`; G4-NF-APPTAINER-LAND continues on that branch and guards the 4 macOS-only tests with `skipif` (recommendation (a) of #199 on that branch). Linux CI still runs them.

### #200 · Steer rule "admit up to 6 when nothing is ready" against the 90 % week rule (steering, 2026-12-16)

- **What:** 05058b14 lets steer admit up to 6 light lots when nothing is ready. The repository's `CLAUDE.md` (usage and cost) says: above 90 % of the week, targeted tests only, no new lot, ask first. At 12:30 the window is at 90 % and resets at 14:00.
- **Options:** (a) `CLAUDE.md` wins, and steer proposes lots without admitting them until the reset; (b) the steer rule wins, and light lots are admitted at any week level; (c) admit only lots under $2 above 90 %.
- **Recommendation:** (a). The cost rule is yours and is global. The gap lasts until the reset at most.
- **State:** assumed. *assumed: steering (a)*: G4-ZERO-INTRUSION-CLOSE was left `proposed`.
- **Note (steering, 2026-12-16 15:45):** the driver run of 15:45 carries `--allow-over-90` (Thomas), so admission above 90 % is allowed for that run; G4-ZERO-INTRUSION-CLOSE was admitted. (a) still holds for runs without the flag.

### #201 · Lot G4-ZERO-INTRUSION-CLOSE blocked after two failed attempts (autopilot driver, 2026-12-16)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'awk '/^### 7.6/{f=1;next} f&&/^##/{exit} f' docs/specs/cli-and-shared-libraries.md | grep -E '^\| [0-9]+ ' | grep -vE '\*\*(keep|done|open)' | wc -l | grep -qx ' *0' && python3 tools/docs/check.py' exited 1:   File "/Users/tweber/Gits/workspaces/spectio-workspace/wt/G4-ZERO-INTRUSION-CLOSE/tools/docs/check.py", line 25, in <module>     import yaml ModuleNotFoundError: No module named 'yaml'  (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autopilot-driver/.auto
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.

### #202 · PAT slice: points §3.2 leaves open (lot G5-PAT-SLICE, 2026-12-17)

- **What:** the first server slice of personal access tokens took five decisions that §3.2 does not state; the spike has no equivalent for the first four.
  1. A token reaches the runs API only: `GET/HEAD` of `/api/v1/runs…` needs `runs:read`, `POST /api/v1/runs` needs `runs:launch`; every other route, `:cancel` and `/tokens` included, answers 403 `forbidden` whatever the scopes.
  2. A bearer request carries no Origin (no browser holds a token, no CORS header is sent), so `auth.writes` skips the Origin check for it; a bearer replaces the cookie and never falls back to it.
  3. `POST /tokens` takes `{name, scopes, expires_in_days}`; `expires_in_days` is 1 to 365, default 90.
  4. Token creation and revocation write `audit_log` (`token.created`, `token.revoked`); revoking twice is a 204.
  5. A disabled owner's token answers 401 `invalid_token`.
- **Options:** (a) keep these; (b) widen the token's reach (cancel, results) once a lot needs it; (c) require an Origin of bearer writes.
- **Recommendation:** (a) now, (b) when a lot needs it; (c) adds nothing, a browser cannot send the header cross-site without a preflight, which is never granted.
- **State:** assumed: (a). Spec lines come with the successor G5-PAT-SPEC-SYNC.

### #203 · The driver does not count box runs as Refract (steer, 2026-12-16)

- **What:** T2-PROGRESS-G5 ran on the Refract box (GLM-5.3 via `spikes/skill-distill/sandbox/claude-box.sh`), but the journal says `refract→sonnet: no dispatch`. `dispatched()` in `tools/autopilot/auto.sh` only tests for `refract-agent` in the stream's commands.
- **Effect:** G1's Refract share reads 0 when it is 1; steering keeps marking G1 drifting on a wrong measure.
- **Options:** (a) widen the test to `test("refract-agent|claude-box\\.sh")`; (b) have the box script write a marker file the driver reads; (c) leave it and count by hand in each review.
- **Recommendation:** (a), one line. `auto.sh` has uncommitted edits in the driver worktree (`drop_wt`), so steering writes no lot on it; the proposed diff is: `any(test("refract-agent"))` → `any(test("refract-agent|claude-box\\.sh"))`.
- **State:** done. Option (a) landed in lot T17-REFRACT-COUNT (2026-12-17): `dispatched()` also matches `claude-box.sh`.
- **State:** applied by lot T17-REFRACT-COUNT (2597c488): `dispatched()` counts `claude-box.sh` runs; journal lines before it keep their old label.


### #204 · Lot G5-SPECTIO-MINIKUBE blocked after two failed attempts (autopilot driver, 2026-12-17)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'bash dev/demo/g5-minikube.sh | grep -q 'RESULT g5-flow pass'' exited 1: g5-minikube.sh: up.sh failed:   - Using image registry.k8s.io/ingress-nginx/controller:v1.11.3   - Using image registry.k8s.io/ingress-nginx/kube-webhook-certgen:v1.4.4 * Verifying ingress addon... * Enabled addons: storage-provisioner, default-storageclass, ingress /Users/tweber/Gits/workspaces/spe (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autopilot-driver/.autopilot/runs/20261216T22
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Update (steer, 2026-12-17 09:30):** (a) applied as a new lot on the same branch: G5-MINIKUBE-LAND checks the scripts, the mock flow and a recorded result file, never a cluster boot. *assumed: steering*

### #205 · T9 roles: pick an option (steer lot G6-ROLES-NOTE, 2026-12-17)

- **Covers:** goal G6; [roles-t9-2026-12-17.md](../research/roles-t9-2026-12-17.md) (options, role × action matrix); [access-levels-2026-12-09.md](../research/access-levels-2026-12-09.md); [decision log 2026-12-09](../decisions/log.md#2026-12-09-t9-access-levels-a-group-tutor-first-simple-thomas).
- **Context:** the tutor is decided (a group role, read only). Support, what IT sees, and a tutor duplicating a run are open, and `dev/smoke/dev-internal.sh` expects `/me` to report `tutor`, `support` and `it` as the instance role, which the decision contradicts. A build lot needs a model first.
- **Options:**
  - Support: (1) a tutor in several groups; (2) a group that holds the tutor role over other groups; (3) a third instance role `support`.
  - IT: (I1) metadata list only; (I2) I1 plus break-glass with a reason, an hour and an owner notice; (I3) an admin reads everything.
  - Duplicate as the tutor's own run: (a) from the launch template only, after the tutor read ships; (b) not now.
- **Recommendation:** support (2) when a core facility joins in this wave, else (1); IT I1 now, I2 later; duplicate (a) as its own lot; the smoke script reads group roles from `/me`.
- **State:** decided (Thomas, 2026-12-22); IT built the same day (api §6, Enforcement). Support: (1), a tutor in each group. IT: (I3), an instance admin reads everything, with no reason and no owner notice. Duplicating a run as a tutor was not asked again and stays open.

### #206 · Lot T9-PROGRESS-G6 blocked after two failed attempts (autopilot driver, 2026-12-17)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'test -f docs/progress/T9-access-levels.md && grep -q T9-access-levels mkdocs.yml && uv run -q --no-project --with pyyaml python3 tools/docs/check.py' exited 1 (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autopilot-driver/.autopilot/runs/20261217T100938Z-T9-PROGRESS-G6.check.log)
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Answer (assumed: steering, 2026-12-17 11:15):** (a). The steer's exit check named `mkdocs.yml`; Progress pages are in `mkdocs.dev.yml`. T9-PROGRESS-G6 rejected, T9-PROGRESS-G6-LAND admitted on `lot/T9-PROGRESS-G6` with the corrected check ([steering 11:15](steering-2026-12-17-1115.md)). Handled.

### #207 · Lot G4-SMK-OVERLAY-REASON blocked after two failed attempts (autopilot driver, 2026-12-17)

- **What:** the lot failed its shell checks twice: FAIL handoff: missing /Users/tweber/Gits/workspaces/spectio-workspace/spectio/../briefs/handoffs/handoff-G4-SMK-OVERLAY-REASON.md|FAIL successors: no .autopilot/queue.d/G4-SMK-OVERLAY-REASON.yaml and no 'successors: none' line in the handoff
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.

### #208 · Check capability list (ui-spec §4.7 / §4.6, G4): pick option A or B (lot G4-BOARD-CAPABILITIES, 2026-12-17)

- **Covers:** goal G4 ("the `check` verdict in the UI as a capability list, no global tier"); board `design/ui-canvas/Proposal-CheckCapabilities.dc.html`; data from `GET /workflows:inspect` (cli §7.5), shapes from `packages/spectio/src/spectio/check.py`.
- **Options:**
  - (A) catalog workflow detail (ui-spec §4.7): a collapsible SectionCard "Can it run here?" with the engine's capability list and the three lists (set at launch, needs an overlay, cannot run here), each `{what, why}`; Launch links to it. ~1 build lot.
  - (B) Launch form, step 1 (ui-spec §4.6): the lists join the "Before Launch" list once a pipeline is picked; capabilities behind "See the detail". ~1.5 build lots.
- **Recommendation:** A. The report belongs to a pipeline version, not to a launch; B's blockers can later feed Before Launch with no new layout. States and phone are drawn for A.
- **State:** decided (Thomas, 2026-12-27): layout A, the card "Can it run here?" on the pipeline's page. Built by the UI redesign session on `feat/ui-redesign`, one PR per page; steering does not admit the queued lot.
- board chosen: G4-BUILD-CAPABILITIES (layout A)

### #208 · Lot G4-BOARD-CAPABILITIES blocked after two failed attempts (autopilot driver, 2026-12-17)

- **What:** the lot failed its shell checks twice: FAIL docs: mkdocs build --strict failed: WARNING -  Doc file 'reviews/inbox.md' contains a link '../../design/ui-canvas/Proposal-CheckCapabilities.dc.html', but the target '../design/ui-canvas/Proposal-CheckCapabilities.dc.html' is not found among documentation files. 
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.

### #209 · Lot G4-SMK-CONDALESS-AUDIT blocked after two failed attempts (autopilot driver, 2026-12-17)

- **What:** the lot failed its shell checks twice: FAIL handoff: missing /Users/tweber/Gits/workspaces/spectio-workspace/spectio/../briefs/handoffs/handoff-G4-SMK-CONDALESS-AUDIT.md|FAIL is_error: result is an error: error_max_turns  
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.

### #210 · `spectio check` does not read the imports of a Snakefile: 88 of 130 ready Snakemake pipelines import a third-party module (lot G4-SMK-TOPLEVEL-IMPORTS, 2026-12-17)

- **Covers:** goal G4; [audit](../research/g4-smk-toplevel-imports-2026-12-17.md); follows #197 (assumed (a): conda-covered pipelines count as ready).
- **What:** the engine parses the Snakefile in its own Python, which a rule's `conda:` does not provide. 47 of 130 ready Snakemake pipelines import a third-party module with no image, 88 of 130 image or not (86 import `pandas`, 10 `numpy`). Counted as overlay, G4 falls from 75.2 % to 60.1 % (47) or 46.9 % (88). If the engine environment carries `pandas` and `numpy`, 84 of the 88 are covered (G4 74.0 %).
- **Options:**
  - (a) add an import test to `check.py` (reads the top-level imports of the files `_conda_gap` already walks) and report the modules as "the engine environment needs: …"; `pandas` and `numpy` come with the engine environment, the rest read `overlay`;
  - (b) document the limit in cli §7 and the check report, change no code;
  - (c) keep, do nothing.
- **Recommendation:** (a): the 75 % is otherwise an upper bound, and the fix is one regex over files already read. **Assumed:** (a) as the direction only because this lot changes no code; a build lot is not queued until Thomas or the steer admits it.
- **Built (lot G4-SMK-IMPORT-TEST, 2026-12-17), assumed (a):** the import test is in `check.py` ([note](../research/g4-smk-import-test-2026-12-17.md)); G4 is 74.0 % (230 of 311). *Open (needs Thomas's confirmation in a session or commit).*

### #211 · 56 Snakemake pipelines need an image only because a rule runs with no environment: keep `overlay`? (steering 2026-12-17 19:55, from the G4-SMK-RUN-IMPORTS handoff)

- **Covers:** goal G4; [condaless audit](../research/g4-smk-condaless-rules-2026-12-17.md); [check report](../progress/check-report.md).
- **What:** the largest overlay row (56 of 78) is "a rule that runs without `conda:` or `wrapper:`" and no image is named. The audit finds only 2 to 6 of the 56 would be ready if rules that need nothing beyond Snakemake were exempt; the rest call real tools (469 rules).
- **Options:** (a) keep `overlay`: the verdict stays honest, the guide tells the user to add a `container:` image; (b) a launch default image for rules with no environment (a product decision, and the image would have to carry the tools); (c) exempt rules that call only shell built-ins (gains 2 to 6).
- **Recommendation:** (a). G4 asks that the ready share is *measured*, not that it reaches a number; (b) hides a real gap behind a default.
- **State:** open. *Assumed: steering* (a); no lot queued on it. The guide refresh (lot G4-GUIDE-REFRESH) documents the user's fix.

### #212 · The driver keeps calling an Opus steer every ~90 min while nothing can move (steering 2026-12-18 01:03)

- **What:** the steers at 20:31, 22:01, 23:32 and 01:03 found the same five gated or blocked lots, no new commit, handoff, branch or inbox answer. Each idle steer costs about $0.45 and admits nothing.
- **Options:** (a) the driver skips the steer, and stops the run, when nothing changed since the last review (no new commit on `autopilot/integration` other than steer ticks, no inbox change, no new handoff); (b) back off: double the delay after each idle steer; (c) keep as is.
- **Recommendation:** (a): a gated queue only reopens on a Thomas answer, which starts a new run anyway. It is a driver code change (`tools/autopilot/run.sh`), which the steer may not make, so nothing is applied. **State:** decided (a) by Thomas, 2026-12-18 ("implémente correctifs"); applied in `tools/autopilot/auto.sh` (`state_fp`), autopilot.md §16 item 10.

### #213 · Image pre-pull off the login node, caches cleaned as we go: to discuss (Thomas 2026-12-18)

- **What:** the image pre-pull is the longest phase of an image-heavy Nextflow run (3 to 7 h in round 7, mag cancelled at 0 of 60 images) and runs on the login node. Thomas asked for a pull on a compute node, as needed, with caches on temporary storage and cleaned up.
- **Options:** evaluated in [image cache strategy](../research/image-cache-strategy-2026-12-18.md#evaluation-to-discuss-nothing-decided): A today, B `ociAutoPull`, C a pull job per run on a compute node, D C with early start, E an admin library.
- **Recommendation:** disk hygiene and "n of m" progress first, then C measured on mag, viralrecon and scrnaseq; D only if the measure asks for it; E when IT answers.
- **Questions:** one extra SLURM job per run acceptable? image cache on `/scratch` despite its purge? cache size cap per user?
- **State:** decided (Thomas, 2026-12-18): (1) yes, one pull job per run on a compute node (option C); (2) the image cache stays on `/scratch`, a purge only means images are pulled again; (3) a cap of 200 GB per user for images and conda environments together, least recently used removed first, plus removal after 30 days unused; (4) deleting intermediate files after a successful run is an opt-in box at launch, unchecked by default. Not yet built; the build lot is not queued.


### #214 · Lot T1-PULL-JOB blocked after two failed attempts (autopilot driver, 2026-12-18)

- **What:** the lot failed its shell checks twice: FAIL handoff: 43 lines, expected 1 to 40
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Steering (2026-12-18 19:45):** (a) applied: the work passed its tests; only the handoff was 3 lines too long. New lot T1-PULL-JOB-LAND on `lot/T1-PULL-JOB` trims the handoff and renumbers the lot's own clashing #214. *assumed: steering*
- **Answer (steering, 2026-12-18):** (a) applied: landed by T1-PULL-JOB-LAND. *assumed: steering*

### #215 · Lot G7-GRID-RESULTS blocked after two failed attempts (autopilot driver, 2026-12-18)

- **What:** the lot failed its shell checks twice: FAIL exit_check: '! grep -q '<table' web/src/runs/ResultsBrowser.tsx && (cd web && npx vitest run src/runs/ResultsBrowser.test.tsx)' exited 1:       Tests  1 failed | 15 passed (16)    Start at  21:21:41    Duration  14.21s (transform 1.08s, setup 154ms, import 1.75s, tests 11.78s, environment 381ms)  (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autopilot-driver/.autopilot/runs/20261218T201601Z-G7-GRID-RESULTS.check.log)|FAIL handoff: missing /Users/tweber/Gits/workspaces/spe
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.

### #216 · Lot G7-GRID-TASKS blocked after two failed attempts (autopilot driver, 2026-12-18)

- **What:** the lot failed its shell checks twice: FAIL exit_check: '! grep -q '<table' web/src/runs/ProcessMaster.tsx && (cd web && npx vitest run src/runs/ProcessMaster.test.tsx)' exited 1:     at ModuleJobSync.link (node:internal/modules/esm/module_job:626:17) {   code: 'ERR_MODULE_NOT_FOUND' }  (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autopilot-driver/.autopilot/runs/20261218T202157Z-G7-GRID-TASKS.check.log)
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.

### #217 · Image pull job: its 4-h cap, a timed-out job, and option D (2026-12-18)

- **What:** the pull job (inbox #213 option C, api §5.4) was measured on login1 ([pull job note](../research/pull-job-2026-12-18.md)). scrnaseq's 16 images took 70 min, but viralrecon pulled 32 of 39 in 4 h and hit the cap, and mag needs 60 images at 4–8 min each. A timed-out job fails the run; a Retry goes on from the cache.
- **Options:** (a) keep the 4-h cap, and a timed-out job hands over to the engine (the run goes on, the engine pulls the rest itself) instead of failing; (b) raise the cap to the environment's own time limit (often 24 h), the run still fails if the job runs out of time; (c) keep things as built, Retry is the answer; then, separately, (d) option D: start the engine while the job pulls.
- **Recommendation:** (a), then D as its own lot. A short job queues fast and never holds a run hostage; the engine's own pull is the pre-existing slow path, not a new failure. Memory stays at 4 GB with `-mem 1G` for mksquashfs (built).
- **State:** assumed (autopilot, 2026-12-18): nothing changed in this lot (the build is (c)); the successor lots T1-PULL-JOB-TUNE (a) and T1-START-EARLY (D) are queued, pending Thomas.
- **State, update (T1-PULL-JOB-TUNE, 2026-12-18):** (a) is built (a timed-out or pending-cancelled job hands over to the engine) and, since node-local `/tmp` and 4 CPUs bring viralrecon's 39 images to 35 min, the cap stays at 4 h. Option D is no longer urgent; T1-START-EARLY stays queued for Thomas to drop or keep.

### #218 · Review page (ui-spec §4.5): pick a layout (lot G7-BOARD-REVIEW, 2026-12-19)

- **What:** two comparison boards for the gate Review page, `design/ui-canvas/Proposal-Review-A.dc.html` and `design/ui-canvas/Proposal-Review-B.dc.html`, listed in `Proposal-Index.dc.html`. Example data is domain-neutral; every check name and threshold is labelled as declared by the gate.
- **Options:**
  - (A) Evidence first: the queue is a depictio Projects-style table; a gate opens full width on its declared evidence and checks, with every pending change in one sticky decision bar. Evidence stays readable; the rest of the queue is out of sight while deciding.
  - (B) Queue and detail side by side: a narrow grouped queue beside the selected gate, J / K to move. Fastest through many gates, but the evidence is about 330 px narrower, the queue is a list rather than a table, and §4.5 needs an edit.
- **Recommendation:** A. It is §4.5 as written, no spec edit; states (six) and phone are drawn for A.
- **API gaps either way:** gate waiting time and who can decide, the latest suggestion, which evidence view a gate declares, a preview of what reruns after pending changes; `web/src/api.ts` has no gate calls yet.
- **State:** decided (Thomas, 2026-12-22): layout A, evidence first. The build lot is not written yet; it takes the id G7-BUILD-REVIEW.
- board chosen: G7-BUILD-REVIEW (layout A)

### #219 · Engine starting while the image pull job runs (option D): design done, build or not? (lot T1-START-EARLY, 2026-12-19)

- **What:** the design note [start-early](../research/start-early-2026-12-19.md). A Nextflow task pulls a missing image itself under an advisory lock on `.<image>.lock` (`SingularityCache.groovy:234-243`) and then `Files.move`s it onto the target (`:273`); a pull job that lands the same image first can make that move throw. A job-held lock (option a) only helps where the cache file system shares advisory locks between nodes; the BeeGFS client's default is node-local. Nextflow only: Snakemake pulls before scheduling.
- **Options:** (1) defer: keep the pull job as built (viralrecon 35 min cold, one pull per cache), build D when a 60-image pipeline's wait is the longest phase of real runs; (2) build (a′), a lander on the head that moves the job's staged images into the cache under Nextflow's own lock, with a start gate after the first 3 images (size M; cold-cache wait to about 3 min); (3) build (a) only after a two-node lock test shows the site shares locks (S, site-dependent); (b) warm-only and (c) per-stage jobs are rejected (a failed move, and queue waits).
- **Recommendation:** (1). The note keeps (a′) ready. Before (2), run the 20-line Python-versus-JVM lock test (no cluster).
- **State:** assumed (autopilot, 2026-12-19): nothing built; D stays parked, pending Thomas (inbox #217's successor).

### #220 · Lot G3-R7-LAND blocked after two failed attempts (autopilot driver, 2026-12-19)

- **What:** the lot failed its shell checks twice: FAIL handoff: missing /Users/tweber/Gits/workspaces/spectio-workspace/spectio/../briefs/handoffs/handoff-G3-R7-LAND.md|FAIL successors: no .autopilot/queue.d/G3-R7-LAND.yaml and no 'successors: none' line in the handoff
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Answer (steering, 2026-12-19 01:30):** (a) applied a different way: the merge `6d318574` on `docs/corpus-r7` is complete (no conflict markers) and its check passed (217 passed), so only the handoff and successors file were missing. New lot G3-R7-FINISH continues on the same branch, re-merges integration, writes them, and lets the driver land round 7. *assumed: steering*

### #221 · Lift `manual: T1` so the loop can run corpus round 8? (steering, 2026-12-19)

- **What:** #169 parks track T1 while a hand-run session owns corpus round 8 on `docs/corpus-r7` (shared checkout). That branch's last hand commit is `8118442a` (2026-12-15 08:15), and the loop has since merged integration into it (G3-R7-LAND). G3 is the goal furthest from done, and round 8 has a plan (`tests/pipelines/real/r8/plan.yaml`, 70 entries) but no results section. Steering queued G3-R8-RUN (`lots/g3-r8-run.md`, login1 within `cluster_ok`, Sonnet, $5, exit check greps `Round 8 greens: NF <n>, SMK <m>`) as `proposed`, behind G3-R7-FINISH.
- **Options:** (a) lift `manual: T1` (delete the line under #169) and admit G3-R8-RUN; (b) keep T1 manual and finish round 8 by hand; (c) keep T1 manual but let the loop run round 8 under track T11.
- **Recommendation:** (a): the hand session has been idle for four days, and every other G3 measure waits on round 8's numbers.
- **State:** decided (Thomas, 2026-12-19): (a). `manual: T1` deleted under #169, G3-R8-RUN admitted. Same day: at most 5 runs and 3 pre-pulls at a time (the `cluster_ok` line), and the pull job's time cap raised to 8 h.

### #222 · G3-PREPULL is superseded by the T1-PULL-JOB lots; mark it skipped? (steering, 2026-12-19)

- **What:** lifting `manual: T1` (#221) also opened the two pipeline lots of track T1, G3-PREPULL and G3-CLASSIFY. The batch takes one lot per track, pipeline lots first, so G3-PREPULL (Opus, up to $15) runs before G3-R8-RUN. Its work is done already: T1-PULL-JOB-LAND, -TUNE and -MAG moved the pre-pull into a SLURM job (`docs/research/pull-job-2026-12-18.md`). Steering may not edit `pipeline.yaml` or `state.json`. Also, `ready.py` reads the main checkout's inbox too: that checkout is on `docs/corpus-r7`, whose copy still held `- manual: T1`, so G3-R8-RUN stayed gated after Thomas's answer. Steering applied #221 (a) on that branch too (`a98ad7d4`, one deleted line).
- **Options:** (a) mark G3-PREPULL `skipped` in `state.json` (Thomas or the driver); (b) let it run with its brief cut to "verify and hand off" (a short Opus run, no code); (c) delete it from `pipeline.yaml`.
- **Recommendation:** (a). Until then (b) applies: the brief now says "verify only, no code, no login1".
- **State:** assumed (b) (steering), pending Thomas for (a).
- **Answer (steering, 2026-12-19 14:00):** closed: G3-PREPULL ran under (b), verify-only ($0.39), and is `done`; nothing more to do. *assumed: steering*

### #223 · Lot G3-R8-RUN blocked after two failed attempts (autopilot driver, 2026-12-19)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'grep -q '### Round 8 results' docs/progress/T1-corpus.md && grep -Eq 'Round 8 greens: NF [0-9]+, SMK [0-9]+' docs/progress/T1-corpus.md && uv run -q --no-project --with pyyaml python3 tools/docs/check.py' exited 1 (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autopilot-driver/.autopilot/runs/20261219T084759Z-G3-R8-RUN.check.log)|FAIL handoff: the handoff declares the lot blocked: G3-R8-RUN blocked: login1 is not reachable from this session, so no round 8 run 
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Answer (steering, 2026-12-19 14:00):** (a): the only cause is the network (login1 and every `*.embl.de` host do not resolve from the Mac; VPN down). No brief fault. Retry lot G3-R8-RETRY continues on `lot/G3-R8-RUN`, held by the driver's `vpn` gate until the network is up. *assumed: steering*

### #224 · May `spectio check` read a rule's `threads: 0` and fix it at launch? (steer, 2026-12-19 14:15)

- **What:** the check-vs-run agreement is 18/25 (72 %), G3 asks ≥ 90 % (`docs/progress/T1-corpus.md` § "Check verdict vs run"). snakemake-workflows/dna-seq-varlociraptor says `ready` but fails on SLURM: one rule declares `threads: 0` and `sbatch --cpus-per-task 0` is refused. The literal is readable before launch.
- **Options:** (a) `check` reports such rules as `overlay` (reason named), and the Snakemake SLURM launch passes `--set-threads <rule>=1` for them, so the pipeline runs unchanged; (b) `check` reports them as `unsupported`, no launch change; (c) leave `check` to launch-time facts only (the disagreement stays).
- **Recommendation:** (a): it keeps zero intrusion (G4) and turns a failure into a green run, rather than only relabelling it. Nextflow `--mem 0M` (sarek) is computed at run time and stays out. **Assumed:** (a), lot G3-CHECK-THREADS. *assumed: steering*

### #225 · The driver read a stale handoff and failed a lot that had done its work (steer, 2026-12-19 20:10)

- **What:** the third G3-R8-RUN attempt (18:28 → 20:06) ran corpus round 8 on login1 and wrote its results, which the driver committed as "leftover changes" on `lot/G3-R8-RUN`. It then hit `error_max_turns` before it wrote a handoff. The driver read the handoff left by the 09:47 attempt ("login1 is not reachable") and failed the lot with that reason. Also #223's answer ("VPN down") was wrong: the earlier attempts tried `login1` and `login01.cluster.embl.de`, not the host in `briefs/cluster.md`.
- **Options:** (a) the driver moves or ignores a lot's handoff that is older than the attempt's start, and on `error_max_turns` with a commit on the branch queues a land lot itself; (b) only ignore a stale handoff; (c) no change, steer catches these cases.
- **Recommendation:** (b) now, as a small T17 lot once track T17 is unpaused (#203). It is one mtime test in `run.sh`. (a) adds logic for a rare case. **Assumed: steering:** for this run, lot G3-R8-LAND lands round 8 on the same branch.

### #226 · Lot G3-R8-LAND blocked after two failed attempts (autopilot driver, 2026-12-19)

- **What:** the lot failed its shell checks twice: FAIL merge: merge conflict in tests/pipelines/real/history.jsonl
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.

### #227 · Run the 20 off-catalog pipelines of round 9 as planned? (lot G3-R9-PLAN, 2026-12-19)

- **What:** G3 counts 10 off-catalog pipelines per engine, never run so far. `tests/pipelines/real/r9/plan.yaml` (44 entries) lists them with `off_catalog: true`; this is the human gate of G3 before the run lot. Off-catalog means: Snakemake, absent from `data.json` of snakemake-workflow-catalog (commit 534ef89bf6, 2026-12-14); Nextflow, not in the nf-core organisation. Every pin was read from GitHub on 2026-12-19 (tag and tree exist). Each repository is third-party code that the run executes on login1 with conda or apptainer, and several download genomes or databases at run time.
  - **Snakemake (10):** 2 sudmantlab/loco-pipe@v0.1.0, 6 TurakhiaLab/ROADIES@v0.2.0, 10 majssssa/ParaChrSNP@v0.2.0, 14 ImagoXV/NanoASV@v2.0.0, 18 gbouras13/hybracter@v0.14.1, 22 shandley/hecatomb@v.1.3.4, 26 metagenlab/MeSS@v0.12.0, 30 kdm9/Acanthophis@1.1.0, 34 The-Bevilacqua-Lab/variantfoldrna@v1.2.3, 38 vanheeringen-lab/seq2science@v1.2.6.
  - **Nextflow (10):** 4 PGScatalog/pgsc_calc@v2.3.0, 8 genomic-medicine-sweden/nallo@0.13.0, 12 sanger-tol/readmapping@2.1.3, 16 sanger-tol/treeval@1.5.2, 20 Plant-Food-Research-Open/assemblyqc@3.2.0, 24 phac-nml/mikrokondo@0.10.5, 28 genepi/nf-gwas@v1.0.11, 32 CDCgov/Mira-nf@v2.3.2, 36 ebi-pf-team/interproscan6@6.0.3.0, 40 nextflow-io/rnaseq-nf@v2.4.
  - Spares if a row is dropped: Snakemake maxplanck-ie/snakepipes@v3.5.0, sunbeam-labs/sunbeam@v5.2.2; Nextflow sanger-tol/genomenote@3.0.0, nf-cmgg/structural@0.3.0, sanger-tol/genomeassembly@1.2.1 (tags exist and the tree has a tests directory or a test profile; no entry written).
- **Options:** (a) run as planned; (b) drop or swap named rows (the run lot takes the spares); (c) run only the catalog rows and keep the off-catalog list for later.
- **Recommendation:** (a). **Assumed:** (a), the run lot G3-R9-RUN may go once this entry is in the inbox, as the lot brief says. *assumed: steering*

### #228 · Set `nxf_syntax_parser = "v1"` on the corpus server? (lot G3-R9-RUN, 2026-12-19)

- **What:** Nextflow 26.10 refuses the `nextflow.config` of older pipelines (`def check_max(obj, type)`): round 9 rows 24 (mikrokondo) and 28 (nf-gwas) stopped at the first config read. The run message names the setting `[engines] nxf_syntax_parser = "v1"` (`NXF_SYNTAX_PARSER`, [strict syntax](https://docs.seqera.io/nextflow/strict-syntax)). It is a site setting of the corpus server on login1, not a code change.
- **Options:** (a) set it on the corpus server only, then re-run the two rows; (b) leave the default and count such pipelines as "pipeline" failures; (c) set it per launch (needs a runner change).
- **Recommendation:** (a). **Assumed:** (a) is not applied by this lot (no server change on login1 beyond the run); the next corpus round sets it. *assumed: recommendation, pending Thomas*
- **Applied (G3-R10-RUN, 2026-12-20):** (a) set on the corpus server (`[engines] nxf_syntax_parser = "v1"` in its `spectio.toml`); round 10 row 24 (mikrokondo) went green, row 28 (nf-gwas) passed the parser and failed later for another reason (pre-pull skipped, see Round 10 results).
- **Also built (G4-NXF-PARSER-LAUNCH, 2026-12-24):** (c), `workflow.nxf_syntax_parser` on `POST /runs`, over the server setting ([api §5.6](../specs/api-and-data-model.md#56-pipeline-catalog-001)). (a) stays on the corpus server until its driver sends the value per row. *assumed: recommendation, pending Thomas*

### #229 · Where does a Snakemake `workdir` run, so that `..` paths work? (lot G3-SMK-WORKDIR-PARENT, 2026-12-20)

- **What:** round 10 rows 9 and 31 (zavolanlab/zarp, workdir `tests/test_integration_workflow_with_conda`) and 13 and 15 (zavolanlab/mirflowz, workdir `test`) failed with `FileNotFoundError: '../input_files/samples.tsv'` and `MissingInputException: ../scripts/trim_id_fasta.sh`: the launch directory mirrored the workdir only, so `..` left the mirror. Upstream CI runs them in place. Spec: [api-and-data-model §5.6](../specs/api-and-data-model.md).
- **Options:** (a) mirror the pipeline root's top level, and the workdir at its place below it, the engine starting in `launch/<workdir>`; (b) mirror the workdir and its parent chain only (the same as (a) for a one-name workdir, less of the root); (c) leave it and count such pipelines as "pipeline" failures.
- **Recommendation:** (a): the relative position is kept whatever the pipeline reads above the workdir, and nothing is linked from outside the pipeline root. **Assumed:** (a), built. *assumed: recommendation, pending Thomas*
- **Cost:** the outputs of a workdir run are under `<launch>/<workdir>/` (served as any launch-directory path); `.snakemake/` too.

### #230 · Snakemake `conda:` environments cannot be built on login1's compute nodes: pre-build them on the login node? (lot G3-R11-RUN, 2026-12-20)

- **What:** in round 11, 9 of 18 rows failed for the site and not for the pipeline, and 5 of them (rows 35, 41, 43, 105; row 9 on a failed post-link script) fail in `conda env create` on the compute node (`NewConnectionError` to the channel: no route). The same class held 5 rows in round 10 and rounds 9 before. Each Snakemake rule with a `conda:` file builds its environment inside the SLURM job, where the channels are not reachable. Source: `tests/pipelines/real/r11/results/results.jsonl`, `docs/progress/T1-corpus.md` "Round 11 results".
- **Options:** (a) a pre-build step on the login node (as the image pre-pull does): `snakemake --conda-create-envs-only` into the shared `software-cache/conda` before the first job; (b) route the compute nodes through the site proxy (a site setting, not Spectio's); (c) leave it and count such pipelines as "env" failures.
- **Recommendation:** (a): it matches the pre-pull design (login node does the network work once, jobs only read), and the cache is already shared. **Assumed:** (a) as a candidate lot (successor `G3-SMK-CONDA-PREBUILD`), nothing built yet. *assumed: recommendation, pending Thomas*

### #231 · Can a launch override a Snakemake rule's own resources? (lot G3-R11-FIXPLAN, 2026-12-20)

- **What:** round 11 rows 13 and 15 (zavolanlab/mirflowz v0.10.0) are killed `OUT_OF_MEMORY`: the rule `generate_segemehl_index_genome` declares `resources: mem=60` (`workflow/rules/prepare.smk` lines 172 to 175), meant as 60 GB by the pipeline's own `test/cluster.json` (`"mem": "{resources.mem}G"`) and read as 60 MB here. A launch cannot raise it: `default_resources` is a default that a rule's own value beats ([api §5.7](../specs/api-and-data-model.md), "A default, not an override"), and per-rule values (`--set-resources`) are listed there as 0.0.2. The tree holds no profile that sets it. The plan marks both rows `blocked: resource override` (`tests/pipelines/real/r12/plan.yaml`). Pipelines written for another cluster profile will hit the same wall.
- **Options:** (a) one optional `set_resources` field on `POST /runs` for Snakemake, `{"<rule>": {"mem_mib": N, "time_min": N}}`, written as one `--set-resources <rule>:mem_mb=N` and `<rule>:runtime=N` each (same units and bounds as `default_resources`, §5.7; refused with a workflow profile, as `default_resources` is); (b) leave it: count such pipelines as "pipeline" failures and drop rows 13 and 15; (c) a generic `--set-resources` pass-through (no check of rule names or keys).
- **Recommendation:** (a): the smallest change, one more field in the form that already carries `default_resources`, and it makes the override visible in the run's record. Whether Snakemake's `--set-resources <rule>:mem_mb=N` also replaces the generic resource name `mem` that the rule declares is **[to be validated]**; the lot that builds it tests that first, and if it does not, the key list gains `mem`. **Assumed:** (a), as the candidate lot `G3-SMK-SET-RESOURCES`; nothing built. *assumed: recommendation, pending Thomas*
- **Also noted (no decision needed):** the plan's `--no-hooks` is not passed by the launch (the drive script has no field for it), so a broken `onerror` hook (mirflowz `LOG_DIR`) hides the first error line. Reading the failure from the run's log, not from the last line, is enough.

### #232 · login1 cannot reach `repo.anaconda.com`: the `defaults` channel breaks 6 conda rows (lot G3-R12-RUN, 2026-12-20)

- **What:** in round 12 the conda pre-build (inbox #230, built) ran in the head on login1 and still failed for rows 11, 35, 41, 43, 105 and 109: each env file lists `defaults`, conda asks `https://repo.anaconda.com/pkgs/main/...`, and login1 answers `Network is unreachable` (`curl` returns no connection), while `conda.anaconda.org/conda-forge` and `/bioconda` answer 200 (read from login1, 2026-12-20). So the compute nodes were not the only blocked place for this host. Source: `tests/pipelines/real/r12/results/results.jsonl`, `docs/progress/T1-corpus.md` "Round 12 results".
- **Options:** (a) the pre-build and the jobs run with a `CONDARC` that maps `default_channels` to the conda-forge mirror, so `defaults` resolves to a reachable URL (a Spectio setting in the head script, [to be validated] on one env file with `conda create --dry-run`); (b) ask the site to open `repo.anaconda.com` from login1 (a site setting); (c) leave it and count such pipelines as "env" failures.
- **Recommendation:** (a): it needs no site change and keeps the pre-build design; packages from `defaults` may then come from conda-forge builds, which can change versions: the lot reports which rows still solve. **Assumed:** (a) as the candidate lot `G3-CONDA-DEFAULTS-CHANNEL`; nothing built. *assumed: recommendation, pending Thomas*
- **Also noted (no decision needed):** the pre-build command has no `--cores`, so pipelines whose rules use fractions of the cores (rows 102, 110) fail it with `Workflow requires a total number of cores to be defined`: lot `G3-SMK-PREBUILD-CORES`.

### #233 · Lot G3-SMK-SET-RESOURCES blocked after two failed attempts (autopilot driver, 2026-12-20)

- **What:** the lot failed its shell checks twice: FAIL docs: mkdocs build --strict failed: WARNING -  Doc file 'specs/api-and-data-model.md' contains a link '../decisions/log.md#2026-12-20--a-launch-can-set-a-snakemake-rules-own-resources-set_resources-g3-smk-set-resources-inbox-231-a-assumed', but the doc 'decisions/log.md' does not contain an anchor '#2026-12-20--a-launch-can-set-a-snak
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.

### #234 · Corpus fixes after rounds 8 to 12: decisions (Thomas, 2026-12-20)

- **From:** [corpus failure patterns 2026-12-20](../research/corpus-failure-patterns-2026-12-20.md).
- **#232 (conda `defaults`):** `repo.anaconda.com` is not allowed at the institute: Spectio maps `defaults` to conda-forge in the run's `.condarc` (option a). G3-CONDA-DEFAULTS-CHANNEL goes ahead.
- **#231 (resources):** yes: a pre-submit floor (at least 1 CPU and 1 GB) for every job, plus per-process overrides (Snakemake `set_resources`, Nextflow `withName` blocks in the launch's `-c` config), shown to the user. Launch-time config overrides count as zero-intrusion. New lot G3-NF-RESOURCE-FLOOR.
- **Snakemake engine:** upgrade the corpus server to the latest 9.x by default, with the missing packages, the old venv kept for rollback and the greens rerun (G3-SMK-ENGINE-UPGRADE). Thomas asked how engine upgrades are handled and whether several versions can be tested: Nextflow already runs a chosen version per run (`NXF_VER`, api §5.14); Snakemake has one installed version, and "several installed Snakemake versions" is not built: the upgrade lot proposes it as a successor.
- **G3 count:** whole pipelines only; a Snakemake rule target proves the launch path, not the pipeline (Snakemake is at 6 of 30).
- **Still open (batch 5 of the note):** default `--cores` for a Snakemake SLURM launch, the 120-minute environment time limit, a symlinked root Snakefile, the global v1 parser with a try-then-fallback.


### #235 · Lot G3-SET-RESOURCES-LAND blocked after two failed attempts (autopilot driver, 2026-12-20)

- **What:** the lot failed its shell checks twice: FAIL docs: mkdocs build --strict failed: WARNING -  Doc file 'specs/api-and-data-model.md' contains a link '../decisions/log.md#2026-12-20--a-launch-can-set-a-snakemake-rules-own-resources-set_resources-g3-smk-set-resources-inbox-231-a-assumed', but the doc 'decisions/log.md' does not contain an anchor '#2026-12-20--a-launch-can-set-a-snak
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Steering 2026-12-20 21:45 (assumed: steering):** option (a). Root cause: the link has two dashes after the date, the real anchor one; LAND's own check built `mkdocs.yml` and missed the WARNING line. G3-SET-RESOURCES-ANCHOR makes the one-character fix on the same branch, checked by the driver's own gate. Also closes #233.


### #236 · Which Snakemake does a launch use when pipelines disagree? (G3-SMK-ENGINE-UPGRADE, 2026-12-21)

- **What:** a newer Snakemake does not fix the three family-L pipelines (niekwit methyl-seq, rna-seq-salmon-deseq2, rna-seq-star-tetranscripts): their own `Resources` class shadows the engine's in the rule files from 9.17.0 on. They parse on 9.16.0 and 9.16.1 only. Other pipelines need a newer one (pastForward >= 9.26.1). One engine per server cannot serve both.
- **Options:** (a) several installed Snakemake versions per compute, the check proposes one, the user can override; (b) the user always picks; (c) one engine, accept the three reds.
- **Recommendation:** (a). **Assumed:** (a); proposed lot G3-SMK-ENGINE-VERSIONS (`needs: thomas`, nothing built).
- **Decided (Thomas, 2026-12-21):** (a), several versions with an automatic proposal the user can override. G3-SMK-ENGINE-VERSIONS admitted.

### #237 · Default SLURM job time limit of 120 minutes, and how rules get more (G3-R13-RUN, 2026-12-21)

- **What:** round 13 lost three Snakemake rows to the per-job limit of 120 minutes (RDscan `download_genome`, 4th round in a row; read-alignment-pangenome `recalibrate_base_qualities`; bam2bakR `maketdf`), and four more to job memory (mirflowz `map_genome_*`, StainedGlass, isling, bam2bakR). `set_resources` works (mirflowz row 15 green) but it needs one entry per rule, and the plan only names them after a failure.
- **Options:** (a) keep the defaults; the corpus plan names `set_resources` for each rule that failed on time or memory (round 14 plan, no Spectio change); (b) raise the default job time (for example 240 minutes) as well; (c) let the head retry an `OUT_OF_MEMORY` or `TIMEOUT` job once with double the resource.
- **Recommendation:** (a) now, (c) as a later lot. **Assumed:** (a); proposed lot G3-R14-RESOURCE-PLAN (plan only). Nothing built.
- **Round 14 (2026-12-21, G3-R14-RUN):** row 11 (RDscan `download_genome`) hit its 240-minute limit, while `esearch | efetch` from a compute node answered in under 40 s. Recommendation: leave row 11 out of later plans (a rule target, it does not count for G3). *Assumed.*

- **Decided (Thomas, 2026-12-21):** (c), one retry of an `OUT_OF_MEMORY` or `TIMEOUT` job with double the resource, shown on the run page. Lot G3-SMK-RETRY-DOUBLED.

### #238 · Rules that declare `mem` in GB get megabytes (G3-R14-RESOURCE-PLAN, 2026-12-21)

- **What:** `sacct` on the round 13 jobs shows requests of 1M, 10M, 50M and 100M (mirflowz `mem=50`, StainedGlass `mem=1`, isling `mem_mb=100`; jobs 406838, 406845, 411409, 411559). The pipelines declare a custom `mem` in GB (their legacy `cluster.json` maps it to `{resources.mem}G`); the SLURM executor plugin reads `mem` as MB, and the 1 GiB floor does not apply to a value the rule sets itself. Every rule of such a pipeline fails the same way, one after the other. The round 14 plan lists all 28 rules of mirflowz and StainedGlass that declare `mem`, from their own tree (not from `MaxRSS`).
- **Options:** (a) keep `set_resources` per row in the corpus plan (done in `r14/plan.yaml`, no Spectio change); (b) a check at launch time that warns when a rule's resolved memory is below 1 GiB, with the rule names, so the user sets `set_resources` before the run; (c) the head raises any request below 1 GiB to the floor (changes what the pipeline asked for).
- **Recommendation:** (a) now, (b) as a later lot: it tells the user instead of silently changing the request. **Assumed:** (a); no lot queued. Nothing built.
- **Thomas (2026-12-21): to evaluate.** How `mem` is read likely depends on the Snakemake version and the SLURM executor plugin version; find a smart rule from the context (for example the plugin's own unit handling, a legacy `cluster.json`, a profile's `{resources.mem}G`). Evaluation first, no build.
- **Evaluation (G3-MEM-UNIT-EVAL, 2026-12-22):** [research note](../research/snakemake-mem-units-2026-12-21.md). The Snakemake version decides: up to 9.16.0 a bare `mem` is not sent to SLURM and the default applies; from 9.17.0 it is MB, and `{resources.mem}` carries a unit, so StainedGlass's `-m {resources.mem}G` breaks even with `set_resources`. Only mirflowz and StainedGlass of 67 pipelines are affected, both GB by their own files.
- **Recommendation:** warn at check and Launch with the unit evidence, then propose an engine of 9.16 or lower for such a pipeline (with the engine versions of #236); no silent conversion. **Assumed:** this; lot G3-SMK-MEM-WARN proposed. Nothing built.
- **Override and command (G3-SMK-MEM-STRING, 2026-12-22):** [research note](../research/snakemake-mem-string-2026-12-21.md). No override keeps `{resources.mem}` bare on 9.27.2; on 9.16.1 the `mem_mb` that Spectio already writes does. **Assumed:** keep `mem_mb`, add the api §5.7 sentence and name 9.16.1 in the warning of G3-SMK-MEM-WARN; no spec or code changed.

### #239 · Lot G3-R14-RUN blocked after two failed attempts (autopilot driver, 2026-12-21)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'grep -q '### Round 14 results' docs/progress/T1-corpus.md && grep -q 'Round 14 greens' docs/progress/T1-corpus.md && grep -q 'orphan-check' docs/progress/T1-corpus.md && uv run -q --no-project --with pyyaml python3 tools/docs/check.py' exited 1 (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autopilot-driver/.autopilot/runs/20261221T101049Z-G3-R14-RUN.check.log)|FAIL handoff: missing /Users/tweber/Gits/workspaces/spectio-workspace/spectio/../briefs/handoffs/han
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **State:** done. The lot passed on 2026-12-21 at 21:59 (`d84ab001`).

### #240 · Where a compute names its other Snakemake commands (G3-SMK-ENGINE-VERSIONS, 2026-12-21)

- **What:** the lot added `engine_versions.snakemake_cmds` to a compute in `computes.toml` (version to absolute path, run quoted). Whoever can edit a compute can so name the executable a run of that compute starts; on one's own runner that is no more than a pipeline already does.
- **Options:** (a) keep it on the compute, as decided in #236 (per compute); (b) move it to `[engines] snakemake_cmds` of `spectio.toml`, which only the server's administrator writes, before a central server with shared computes.
- **Recommendation:** (a) now, look again with P4 shared computes. **Assumed:** (a).

### #240 · Lot G3-SMK-ENGINE-VERSIONS blocked after two failed attempts (autopilot driver, 2026-12-21)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'uv run -q --no-project --with pytest --with pyyaml python -m pytest packages/spectio/tests -q -k 'engine_version'' exited 2: ERROR packages/spectio/tests/test_tmux_real.py !!!!!!!!!!!!!!!!!!! Interrupted: 29 errors during collection !!!!!!!!!!!!!!!!!!! 4 deselected, 29 errors in 2.66s  (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autopilot-driver/.autopilot/runs/20261221T142013Z-G3-SMK-ENGINE-VERSIONS.check.log)|FAIL handoff: missing /Users/tweber/Gits/works
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **State:** done. The failure was the expired login (#243); the lot passed on 2026-12-21 at 22:03 (`b5f18216`).

### #241 · Lot G3-MEM-UNIT-EVAL blocked after two failed attempts (autopilot driver, 2026-12-21)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'test -f docs/research/snakemake-mem-units-2026-12-21.md && grep -q Recommendation docs/research/snakemake-mem-units-2026-12-21.md' exited 1 (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autopilot-driver/.autopilot/runs/20261221T162047Z-G3-MEM-UNIT-EVAL.check.log)|FAIL handoff: missing /Users/tweber/Gits/workspaces/spectio-workspace/spectio/../briefs/handoffs/handoff-G3-MEM-UNIT-EVAL.md|FAIL successors: no .autopilot/queue.d/G3-MEM-UNIT-EVAL.yaml and no 'succe
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **State:** done. The failure was the expired login (#243); the lot is pending again.

### #239 · Direction for the corpus: maximise runs that end green (Thomas, 2026-12-21)

- **Decided:** until the end of the week, the steer and the corpus lots prefer what turns rows green: re-runs after a Spectio fix, rows one resource step from green, new pipelines with a test profile and containers. Rows that fail on the pipeline's own code or missing test data are not re-run. Week at 24 % (Thomas, 21:55); the run stays within the budget it was started with. Lot G3-R15-RUN.

### #242 · Lot G3-SMK-RETRY-DOUBLED blocked after two failed attempts (autopilot driver, 2026-12-21)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'uv run -q --no-project --with pytest --with pyyaml python -m pytest packages/spectio/tests -q -k 'retry'' exited 1: =========================== short test summary info ============================ FAILED packages/spectio/tests/test_observed.py::test_terminal_snakemake_run_ends_from_its_spool[checkpoint_flaky_retry-succeeded-None] 1 failed, 15 passed, 1111 deselected in 3.27s  (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autopilot-driver/.autopilot/runs/20261
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **State:** option (a), *assumed: steering* (2026-12-21 22:35). The code stays on its branch; G3-SMK-RETRY-LAND lands it with a check on the two test files it changes. The test that failed reads `/proc` and fails on macOS on integration too: lot G1-PROC-TESTS-LINUX.

### #243 · The Claude login expired during a run and stopped it for the afternoon (steer, 2026-12-21)

- **What:** the sessions of G3-SMK-ENGINE-VERSIONS (15:20) and G3-MEM-UNIT-EVAL (17:20) ended at once, at $0, with "Failed to authenticate: this login reached its time limit and cannot be renewed". The driver counted them as failed lots, which used up attempts and paused track T1. No lot finished between 11:08 and 21:59. A 72 h unattended run (G1) cannot pass while this can happen.
- **Options:** (a) Thomas runs `claude setup-token` once and gives the driver `CLAUDE_CODE_OAUTH_TOKEN` from outside the repository (the error message itself names this for unattended jobs); (b) the driver recognises the message, counts no attempt, sends a notification and waits; (c) sign in again by hand each time.
- **Recommendation:** (a), then (b) as a small T17 lot. **Not applied:** (a) is a credential, so it is Thomas's; (b) touches the driver while it runs, and T17 is paused. The run goes on with the login renewed this evening.

### #244 · What "`check` agrees with the run" should count (steer, 2026-12-21)

- **What:** G3 asks for at least 90 % agreement. The published figure (18/25, 72 %) covers rounds 6 and 7 only. Counted over all rounds it is about 35/63 (56 %): Nextflow 27/31, Snakemake 8/32. Most disagreements are `ready` or `overlay` pipelines that failed with class `pipeline`. Example: `rna-seq-kallisto-sleuth` starts well, then one of its own tools exits 1 on its test data; a check that only reads files cannot see that.
- **Options:** (a) keep the rule: every such failure counts against `check`, and 90 % may be out of reach; (b) keep that figure and publish a second one beside it, which leaves out the failures that only a run can show; (c) replace the rule by the second figure.
- **Recommendation:** (b). Which of the two the 90 % applies to is Thomas's choice, because it changes the goal. **Assumed: steering:** the rule and the goal stay as they are; lot G3-AGREEMENT-CAUSES sorts the disagreements, so both figures can be read.
- **State:** decided in part (Thomas, 2026-12-22): publish both figures (b). Thomas also set the corpus target: 50 Snakemake and 50 Nextflow pipelines executed end to end. Same day, second answer: the 90 % agreement goal applies to the second figure, and at least 90 of the 100 pipelines should end green, if possible.

### #245 · Which Snakemake version the `Resources` rule of `check` judges against (G3-AGREEMENT-CAUSES, 2026-12-21)

- **What:** three niekwit pipelines replace Snakemake's `Resources` class and fail on 9.16.3 or later, but parse up to 9.16.1 ([analysis §4.1](../research/check-agreement-2026-12-21.md)). `spectio check` judges a minimum version only with `--engine-version`, and the corpus check report passes none. Example: `spectio check niekwit/methyl-seq` with no version: say `unsupported`, or `ready` with a note?
- **Options:** (a) without a version, judge against the engine Spectio ships (9.27.x): `unsupported`; with `--engine-version 9.16.1`, a note; (b) without a version, a note only: the verdict stays `ready` or `overlay` and agreement does not move.
- **Recommendation:** (a). **Assumed: lot G3-AGREEMENT-CAUSES:** (a), written into the successor lot's brief.
- **Steering 2026-12-21 23:05 (assumed: steering):** (a) kept, lot admitted. One consequence to know: round 15 runs these three pipelines on 9.16.1. If they end green, `unsupported` (judged on the shipped Snakemake) would count as a wrong verdict, so the round records the version each row ran on, and the agreement figure must compare like with like before it is published again.

### #246 · The `NoneType | type` failures are Snakemake's, not the pipelines' (G3-SMK-OLD-PYTHON, 2026-12-21)

- **What:** Snakemake 9.18.0 and later break `script:`/`wrapper:` jobs that read `snakemake.params` in a rule environment with Python 3.9 or older ([analysis](../research/snakemake-old-python-2026-12-21.md); upstream [snakemake#4287](https://github.com/snakemake/snakemake/issues/4287), open). Corpus rows 109 and 132 are filed as `pipeline` failures. This is also a limit of the engine version Spectio ships.
- **Options:** (a) re-run on 9.16.1 where the analysis says so, and record these rows as an engine cause when round 15 writes its results; (b) keep the class `pipeline` and only re-run; (c) also move the shipped Snakemake back to 9.17.3 or older.
- **Recommendation:** (a). (c) is a larger change than three rows justify.
- **State:** *assumed: lot G3-SMK-OLD-PYTHON*: (a), through the note G3-R15-RUN already reads. No past row was edited. Nothing was posted upstream.

### #247 · Retry with more: a hung job is still run once more, and the run page does not say it (G3-SMK-RETRY-DOUBLED, 2026-12-21)

- **What:** Snakemake's `--retries 1` reruns every failed job, so a hung job (`download_genome`, no CPU used) or a tool error runs once more with the same resources. The "retried with" line is only in `head.out`.
- **Options:** (a) keep it: the rerun is the price of Snakemake's documented retry; (b) patch Snakemake inside the head to refuse the rerun (not documented, breaks with versions); (c) no retry at all for rules that download. Run page: (d) a later lot adds a run event and a note row.
- **Recommendation:** (a) and (d). **Assumed:** (a); proposed lot G3-RETRY-RUN-PAGE for (d).

### #248 · Exit check of G3-SMK-RETRY-DOUBLED cannot pass on macOS (G3-SMK-RETRY-DOUBLED, 2026-12-21)

- **What:** `-k retry` over `packages/spectio/tests` also selects `test_observed.py ...[checkpoint_flaky_retry]`, matched by its name only. Its helper reads `/proc/self/stat`, which macOS does not have, so the check exits 1 (15 passed, 1 failed) although the lot does not touch that test.
- **Options:** (a) narrow this lot's exit check to `test_retry.py` and `test_headscript.py` with `-k retry`, then merge `lot/G3-SMK-RETRY-DOUBLED`; (b) a separate change marks the `/proc` tests as Linux-only, so they are skipped on macOS; (c) run the check on Linux.
- **Recommendation:** (a) now, (b) as its own lot. **Not applied:** a lot does not change its own exit check or skip a test to pass it.
- **State:** (a) applied by steering, 2026-12-21; (b) is lot G1-PROC-TESTS-LINUX.

### #249 · Retry with more breaks every SLURM launch on Snakemake 9.16.1 (G3-R15-RUN, 2026-12-22)

- **What:** on 9.16.1 the `__import__('spectio_retry')` expressions in `--set-resources` are passed on as text. `runtime` stops the head (`Cannot parse runtime value into minutes`); in one row the text reached `sbatch`. 11 of 11 launches on 9.16.1 failed this way in round 15; 9.27.2 evaluates them. The versions in between were not tried **[to be validated]**.
- **Options:** (a) retry only on engine versions known to evaluate the expression, plain values and no `--retries` otherwise; (b) find a form both versions evaluate; (c) drop 9.16.1 as a selectable engine.
- **Recommendation:** (a), in lot G3-SMK-RETRY-OLD-ENGINE. **Assumed:** for round 15 only, retry was turned off on the corpus server (`[engines] extra_args` `--retries 0`, removed after the round) and the 9.16.1 rows were launched again.
- **State:** fixed. retry only on Snakemake 9.22.0 or later, the first tag that evaluates the expression (lot G3-SMK-RETRY-OLD-ENGINE, `test_retry_old_engine_*`).

### #250 · `--cores` in `[engines] extra_args` makes Spectio drop `--jobs` (G3-R15-RUN, 2026-12-22)

- **What:** `_sets_concurrency` treats `--cores` as the concurrency setting, so no `--jobs` is added and a SLURM launch stops with `maximum number of parallel jobs/used nodes has to be specified` (row 113). `--cores` also has no per-launch form, so a pipeline whose pipe group needs more than 8 cores needs a server-wide change.
- **Options:** (a) on a SLURM launch add `--jobs` unless `--jobs`/`-j` is given (`--cores` only caps threads); (b) document that both must be given; (c) a per-launch `cores` value.
- **Recommendation:** (a), with the retry fix. **Assumed:** for row 113 both flags were given, and removed after the run.
- **State:** fixed. `--jobs` is added on SLURM unless `--jobs`/`-j` is given (lot G3-SMK-RETRY-OLD-ENGINE, `test_slurm_jobs_added_beside_user_cores`). The per-launch `cores` value (c) is not built.

### #251 · The Mac's disk is nearly full: 22 GB free (steer, 2026-12-22)

- **What:** `df -g /` went from 44 to 22 GB free during lot G3-R15-RUN, whose own temporary folder was deleted; the cause was not found. The steering rule needs at least 15 GB free before a lot that pulls or builds anything. `git worktree list` shows about 129 worktrees; their size was not measured.
- **Options:** (a) Thomas looks at what grew and removes old worktrees himself; (b) a read-only lot lists the merged worktrees with their sizes, and Thomas approves the list; (c) leave it: heavy local lots stop under 15 GB.
- **Recommendation:** (b), since worktrees may hold unmerged work.
- **State:** open. *Assumed: steering:* (c) until Thomas answers. Nothing was deleted and no lot was queued. 2026-12-23 evening: 14 GB free, under the limit, so no lot that pulls images or builds may start on the Mac. The two corpus lots that touch the disk have the limit in their briefs.

### #252 · The corpus server now carries `libcrypt.so.1` and `wget` for the EL10 jobs (G3-R16-RUN, 2026-12-23)

- **What:** the two Snakemake wrappers of the corpus server put a hand-made folder (`libcompat/` under the server's scratch base: a copy of the login node's `libcrypt.so.1`, and `wget` from conda-forge) on `LD_LIBRARY_PATH` and `PATH`. Nothing of it is in the repository. The original wrappers are in `r16bak/` beside it.
- **Options:** (a) keep it on the corpus server and name it in each round's results; (b) restore the wrappers, so that the corpus measures the cluster as a user finds it (row 21 and row 11 would go red again).
- **Recommendation:** (a): it is what a site admin would set for their users.
- **State:** open. *Assumed:* (a) until Thomas answers.

### #253 · The bare-`mem` warning and the Launch form (G3-SMK-MEM-WARN, 2026-12-23)

- **What:** `spectio check` now warns when a rule's small bare `mem` will be read as MB (cli §7.2), and `GET /workflows:inspect` carries the note in `check.notes`. The web UI renders nothing of `check`, and `web/` was outside the lot's writes, so Launch does not show it. With no engine version named, the note is given too.
- **Options:** (a) a short list of the check's notes on the Review step of Launch; (b) leave it to the CLI and the API.
- **Recommendation:** (a). **Assumed:** (a); proposed lot G3-CHECK-NOTES-UI.
- **State:** open.

### #254 · 40 % of lots on Refract is almost out of reach for this period (steer, 2026-12-23)

- **What:** since 2026-12-16, 31 of 140 lots ran on Refract (22 %). To reach 40 % by 2027-01-12, the next 42 lots would all have to run there. Most of what is left cannot: the corpus rounds need `login1`, the candidate and cause lots read GitHub (the Refract box reaches only the Refract server), and the boards are design work.
- **Options:** (a) keep the 40 % and report it as missed at the end; (b) count only the lots that a tested Refract skill covers; (c) lower the target for this period.
- **Recommendation:** (a). It is honest and changes nothing; the first-try rate and the 72 h run matter more.
- **State:** open. *Assumed: steering:* (a). The goals file is Thomas's and is not changed. Lots that a skill covers still go to Refract.

### #255 · A moved branch still runs the first fetched commit (G5-RUN-COMMIT, 2026-12-23)

- **What:** a Git revision is fetched once (api §5), so a launch of `main` after it moved runs the old checkout. The run now records that commit (§5.17), so the record is exact. Your brief expected a moved branch to give a new version: each run does get its own version row, but the code it runs changes only once the cache is removed.
- **Options:** (a) keep fetch-once; the run shows the commit it ran; (b) fetch a branch again at each launch (one cache directory per commit), a change of launch behaviour.
- **Recommendation:** (a) now; (b) as its own lot if stale branches bite.
- **State:** open. *Assumed: G5-RUN-COMMIT:* (a).

### #255 · The corpus greens were over-counted: 69 whole pipelines, not 97 (found from Thomas's question, 2026-12-23)

- **What:** the `Round N greens` lines added single Nextflow modules and Snakemake workflows green on one rule. Counted as Thomas asked on 2026-12-20 (whole pipelines only): Nextflow 34 (not 57), Snakemake 35 (not 40). Steering read Nextflow as past its target and stopped running Nextflow pipelines from round 14 on.
- **Applied:** the correction is in [T1 corpus](../progress/T1-corpus.md) under round 16. The next rounds count whole pipelines only. Nextflow is back in the plan: lots G3-NF-CANDIDATES and G3-R18-RUN.
- **State:** applied (Thomas's rule of 2026-12-20). Steering: read NF 34, SMK 35 of 50 each.

### #256 · A run that ran no job ends `succeeded` and counted as a green (G3-R17-RUN, 2026-12-23)

- **What:** `CELSeq-pipeline` ended `succeeded` after printing `Neither barcode file or sample sheet was found!`; no rule ran. `history.jsonl` records a success.
- **Options:** (a) leave it out of the whole-pipeline greens (`NO_JOB` in `greens.py`); (b) count every `succeeded` run.
- **Recommendation:** (a). Nothing of the pipeline was shown to work. SMK is 50 without it.
- **State:** open. *Assumed: G3-R17-RUN:* (a).

### #257 · G7 is behind for the second review in a row: track T3 paused for new lots (steer, 2026-12-23)

- **What:** 6 of 15 pages are built from a chosen board, as at the last review, with 20 days left. Three pages have two boards drawn and wait for a pick: Runs (#180), Performance (#194), Target (#195). A rule of the steering says to pause a track that drifts twice.
- **Options:** (a) Thomas picks the three layouts, and their build lots start; (b) lower the goal for this period, for example the pages the pilots will use; (c) keep drawing boards without picks.
- **Recommendation:** (a). The recommended option is A in #194 and #195; #180 has its own.
- **State:** decided (Thomas, 2026-12-27): (a), the layouts are picked (#180, #194, #195, and #208, #259). The UI redesign session builds them; track T3 stays paused for the autopilot.

### #258 · What "100 % of the off-catalog pipelines run" should mean in G4 (steer, 2026-12-23)

- **What:** 33 pipelines are flagged off-catalog in the round plans; 10 have ended green (Nextflow 5 of 10, Snakemake 5 of 23). For the other 23, the last failure is the pipeline's own (16), its test data (4) or the environment (3); none is Spectio's. Example: `sanger-tol/treeval` needs input files its repository does not hold.
- **Options:** (a) "run" means the run ends green; (b) "run" means Spectio launches it with no change to the repository and no failure is Spectio's; (c) publish both.
- **Recommendation:** (c), with (b) as the goal: a pipeline whose test data is missing cannot end green anywhere.
- **State:** open. *Assumed: steering:* (c); the goal is Thomas's and is not changed. Lot G4-OFFCATALOG-MEASURE prints the figures.

### #259 · Administration (ui-spec §4.9): pick a layout (lot G7-BOARD-ADMIN, 2026-12-23)

- **What:** where the detail of a row opens, on every admin page. Two comparison boards, `design/ui-canvas/Proposal-Admin-A.dc.html` and `design/ui-canvas/Proposal-Admin-B.dc.html`, listed in `Proposal-Index.dc.html`. Both draw the shared shell (header, section nav, table, detail) on Users and on Health with the runners, and say how the other pages of §4.9 reuse it. Today Users and Groups use a side panel, Runners and Audit log open the row.
- **Options:**
  - (A) Detail under the row: one full-width table per list; Health is a verdict line, then Components and Runners. Size: about ½ web lot for the shell, Users and Groups, no API change; Health about ½ web lot plus 1 server lot for its checks.
  - (B) List and detail side by side: Users and Groups stay as built, Runners changes. Size: about ⅓ web lot, no API change; Health about ¾ web lot plus the same server lot. Logs and Audit log are too wide for it, and admin-and-operations §2.1 needs an edit.
- **Recommendation:** A. It is what depictio's Users and Projects pages do and what admin-and-operations §2.1 describes, and one rule fits every list. B is better only if editing the members of many groups in a row is the main use. States and phone are drawn for A.
- **API gaps either way** (dashed underline on the boards): `GET /admin/users` has no sign-in source, last login, tokens or projects; `GET /runners` lists only the caller's own runners, without owner or last heartbeat; there is no `GET /admin/health`, no runner diagnostics call and no source for the nav badges.
- **State:** decided (Thomas, 2026-12-27): layout A, detail under the row. Built by the UI redesign session on `feat/ui-redesign`, one PR per page; steering does not admit the queued lot.
- board chosen: G7-BUILD-ADMIN (layout A)

### #260 · Corpus server on a slow `/scratch`: three settings changed (G3-R18-RUN, 2026-12-24)

- **What:** `nextflow -version` passed the 90 s login-shell limit and the head's first HTTPS download failed. For round 18, `SPECTIO_LOGIN_SHELL_TIMEOUT` went from 90 to 900 (server restarted), `nextflow.sh` sets parser v2 for eight typed-params pipelines, and each launch points `custom_config_base` at empty local files. Originals are in `spectio-t1/r18bak/`.
- **Options:** (a) keep the settings for later rounds; (b) restore them once `/scratch` is fast again; (c) let the engine and its JVM live on node-local `/tmp`, an exception to the "`/scratch/tweber` only" rule.
- **Recommendation:** (a). They cost nothing on a fast filesystem. (c) is yours to decide and was not done.
- **State:** open. *Assumed: G3-R18-RUN:* (a).

### #261 · When may the restore drill stop the test instance? (steer, 2026-12-24)

- **What:** G6 asks for a tested database restore. One was made on the test instance ([T5 deploy](../progress/T5-deploy.md), Evidence), but no log was kept. The drill makes a backup, stops the server, restores the backup, starts the server and checks that a known run is back. The test instance is down meanwhile.
- **Options:** (a) name a moment, and lot G6-RESTORE-DRILL runs it; (b) run the script yourself; (c) accept the restore already made as the proof.
- **Recommendation:** (a), before the pilots are invited (before 4 January).
- **State:** open, **not assumed**. Lot G6-RESTORE-SCRIPT only writes the script, with a dry run by default.
- **Update (steer, 2026-12-24 18:25):** the script is ready, `dev/smoke/dev-internal-restore.sh`. It has never run against a real cluster. Without `--yes` it only lists its steps. Writes made between the backup and the stop are lost, and every user signs in again.

### #262 · Which agreement figure the 90 % goal applies to, now that there is a third (G3-AGREEMENT-OVERLAY-NAMED, 2026-12-25)

- **What:** on 2026-12-22 you set the 90 % goal on the second figure, without run-only failures (#244). `agreement.py --history` now prints a third one, which counts as right an `overlay` run that died on the module `check` named and the launch did not supply ([analysis §11](../research/check-agreement-2026-12-21.md)). Example: `check` says hecatomb needs the module `metasnek`, the run is launched without it and dies on `metasnek`. Today: first 66.9 %, second 71.0 %, third 69.5 % (built on the first). The same 4 rows on top of the second would give 74.0 %.
- **Options:** (a) no change: the goal stays on the second figure; (b) the goal moves to the second figure with the named rows counted as right (74.0 % today; the script would print it); (c) the goal moves to the third figure as printed.
- **Recommendation:** (a). The gain is 4 rows, and the runs never showed that they would succeed with the module supplied.
- **State:** open, **not assumed**. Nothing changes until you answer.

### #263 · Clean Spectio's files on `/scratch` before any new corpus round (G3-SCRATCH-COUNT, 2026-12-25)

- **What:** the count of 2026-12-25 (job 643480) gives 14.7 million files under your scratch folder. The limit for a round is 10 million, and the cluster mails above 15 million. So rounds 20, 21 and 22 cannot start. Spectio's folders hold 13.6 million. No Spectio run is active.
- **List:** `../scratch-clean-2026-12-25.md` (private), one path and count per line, 1394 paths, 13.2 million files:

| What | Paths | Files | Cost of deleting |
|---|---|---|---|
| Conda environments of the engine cache | 743 | 12.45 million | the next run that needs one builds it again (slower; a build can now fail where it once worked) |
| `work/` of ended runs | 568 | 0.35 million | those runs cannot be resumed |
| Left-over image build folders | 82 | 0.30 million | none expected [to be validated] |
| Software cache of a test server | 1 | 0.08 million | built again at its next use |

- **Kept:** every run's `launch/` and `.spectio/`, the image cache, the test data.
- **Options:** (a) delete the whole list, in a SLURM job: about 1.5 million files left; (b) only the conda environments: about 2.3 million left; (c) delete nothing: no corpus round starts.
- **Recommendation:** (a). The open rounds rebuild the environments they need.
- **State:** decided (Thomas, 2026-12-26): a smaller list, `../scratch-clean-2026-12-26.md` (private): 1109 paths, 8.0 million files, about 6.7 million left. It keeps the 285 conda environments that the logs of the 50 green Snakemake pipelines name; the package list of the 458 others is saved first. Done by hand in SLURM jobs (record 660057, delete 660410, no failure); the new count (660411) gives 6.7 million files, so the rounds may start. The lot G3-SCRATCH-CLEAN is not needed.
- **Update (steer, 2026-12-25 21:15):** this answer now holds back everything that runs on the cluster: round 20 (off-catalog pipelines), then rounds 21 and 22 (the red pipelines). Their launch values are being prepared meanwhile. Once you answer, the next steering review admits the clean-up lot G3-SCRATCH-CLEAN.
- **Update (steer, 2026-12-25 21:45):** the launch values of rounds 21 (19 pipelines) and 22 (45) are ready. Only their launcher is still being written; after that, nothing useful is left to prepare without this answer.
- **Update (steer, 2026-12-25 22:00):** the launcher is ready and tested without a server. Rounds 20, 21 and 22 now wait for this answer only.

### #264 · Lot G4-R20-RUN blocked after two failed attempts (autopilot driver, 2026-12-25)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'test -s tests/pipelines/real/r20/results.jsonl && grep -q '### Round 20 results' docs/progress/T11-any-pipeline.md && grep -qF "$(uv run -q --no-project --with pyyaml python3 tests/pipelines/real/offcatalog.py | head -1)" docs/progress/T11-any-pipeline.md && uv run -q --no-project --with pyyaml python3 tools/docs/check.py' exited 1 (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autopilot-driver/.autopilot/runs/20261225T200332Z-G4-R20-RUN.check.log)
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Update (steer, 2026-12-25 21:15):** nothing to decide here. The lot stopped as its brief asks, because of #263. G4-R20-RERUN replaces it and starts after the clean-up. *Assumed: steering.*

### #265 · Extra engine packages for five red Snakemake pipelines (G3-RED-TRIAGE, 2026-12-25)

- **What:** hybracter, hecatomb, MeSS, Acanthophis and seq2science stop at `ModuleNotFoundError` in their Snakefile: the engine's environment lacks their own package or a helper (for example `natsort`, `xdg`). Causes and fixes of all red pipelines: `tests/pipelines/real/red/plan.yaml`. No green from them is certain: each may then hit a second blocker.
- **Options:** (a) Spectio lets a Snakemake environment or launch name extra packages, installed beside the engine; (b) nothing in Spectio: install them by hand into the corpus server's engine (their dependencies may conflict); (c) leave the five red.
- **Recommendation:** (a), lot G3-ENGINE-PACKAGES. **Assumed:** (a) (assumed — pending Thomas, inbox #265).
- **Built (G3-ENGINE-PACKAGES, 2026-12-25):** launch field `engine_packages`, `name==version` only (api §5.7). **One case needs more:** MeSS's own package `mess`: the `mess` on PyPI is an unrelated project ([pypi.org/project/mess](https://pypi.org/project/mess/), read 2026-12-25), so its pipeline needs a Git or conda source. **Recommendation:** no Git source; keep MeSS red. **Assumed:** so (assumed — pending Thomas, inbox #265). `seq2science` is not on PyPI either, but its cause is `xdg`, which is; whether it needs more is [to be validated] by its rerun.
- **Update (steer, 2026-12-25 21:45):** seq2science does need more: its Snakefile imports its own package, which PyPI does not have (lot G3-R22-PLAN). It stays red with MeSS, under the same assumption. hybracter, hecatomb and Acanthophis are in round 22.
- **State:** open.

### #266 · The central server cannot run a pilot's pipeline yet (G6-PILOT-PATH, 2026-12-25)

- **What:** by reading the code, a launch from the central server to a user's own runner fails (server paths sent to the runner), the runner cannot be installed or registered from a screen, and there is no SLURM. Details: [pilot path](../research/pilot-path-2026-12-25.md). The pilot window is 04–10/01.
- **Options:** (a) fix the first three blockers now, pilots run a tiny test pipeline on `local`, SLURM after; (b) fix all four before inviting, and move the window if needed; (c) pilots run their own `spectio serve` on a login node, no SSO.
- **Recommendation:** (a). **Assumed:** (a) (assumed — pending Thomas, inbox #266): the two successor lots are proposed; nothing is sent to anyone. Send the invitation only after one real run by a non-admin account.
- **State:** open.
- **Update (steer, 2026-12-25 22:00):** *Assumed: steering:* (a). Four lots are admitted: G6-RUNNER-FETCH and G6-RUNNER-SETUP for the first three blockers, G6-RUNNER-COMPUTES for SLURM, and G6-PILOT-REHEARSAL, which walks the path once on one machine. SLURM follows the first fix and does not hold back the rehearsal. Left for you after that: an instance that runs the new build, one real sign-in without the admin role, then the invitation (before 4 January).
- **Update (steer, 2026-12-25 22:55):** two of the four blockers are fixed: the Account page connects a runner, and a guide installs it from Git. The fix for Git launches is built but not merged (one test failed, see #267). SLURM and the rehearsal come after it.
- **Update (steer, 2026-12-26 00:50):** the four blockers of the first reading are fixed in code. The rehearsal launched from the central server and reached the user's runner, but the run did not succeed: a runner needs Linux, and the test was on a Mac. It also found that the run page cannot show the log of such a run. Next: that log, then the same path on login1 with one small SLURM run. Hold the invitations until that run succeeds. Still left for you: an instance with the new build, and one real sign-in without the admin role.
- **Update (steer, 2026-12-26 04:45):** that run succeeded. A small Git pipeline launched from a central server ran on real SLURM (4 jobs), and its log can be read from the run page's route. It used a copy of the code; a pilot installs from Git, which is tried next (lot G6-PILOT-INSTALL). A launch is slow on the login node: well over 15 minutes for four tiny tasks. *Assumed: steering:* hold the invitations until the Git install has worked once. Still left for you: an instance with the new build, and one real sign-in without the admin role.
- **Update (steer, 2026-12-26 05:55):** the install from Git worked on a login node, and a launch from it succeeded on SLURM (4 jobs). The condition set at 04:45 is met. *Assumed: steering:* before the invitations, the same path is walked once in the web pages (lot G6-PILOT-WEB), since a pilot sees only those. Tell the pilots that the install took 23 minutes and the first small run 14 minutes on that node. Still left for you: an instance with the new build, and one real sign-in without the admin role.
- **Update (steer, 2026-12-26 07:25):** the path was walked in the web pages: 13 of 14 steps pass, on a Mac, so without a successful run. The open step (Home does not say that the runner is offline, #271) would not stop a pilot. *Assumed: steering:* the invitations no longer wait for a task of the autopilot. Left for you, before 4 January: an instance with the new build, then one real sign-in without the admin role and one small launch from its web page. Tell the pilots that a first run can take about 15 minutes on that node: no safe setting was found that halves the start.

### #267 · Lot G6-RUNNER-FETCH blocked after two failed attempts (autopilot driver, 2026-12-25)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'uv run -q --locked pytest -q packages/spectio-server/tests/security/test_runner_fetch.py packages/spectio-server/tests/security/test_runner_binding.py' exited 1: =========================== short test summary info ============================ FAILED packages/spectio-server/tests/security/test_runner_binding.py::test_scripts_and_env_dumps_are_withheld_and_the_wrapper_is_redacted 1 failed, 38 passed in 45.25s  (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autop
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Update (steer, 2026-12-25 22:55):** *Assumed: steering:* (a). The failure comes from the test's own timing, read in the code: the test can ask for a file before its simulated runner has polled once. Lot G6-RUNNER-FETCH-FIX confirms it, repairs the test and lands the work. Nothing to do on your side.

### #268 · Submodules a runner fetches are not held to `allowed_locations` (G6-RUNNER-FETCH, 2026-12-25)

- **What:** the runner checks the pipeline's Git URL against its `allowed_locations` before it fetches. The submodules of the resolved commit are then fetched over `https` or `ssh` only, without redirects, from whatever hosts `.gitmodules` names. The server checks them with its IP guard; a runner has none, so an allowed repository can point the runner at another host.
- **Options:** (a) keep: the user allowed the repository, and pipelines often take submodules from other places; (b) hold each submodule URL to `allowed_locations` too, so users list every one of them.
- **Recommendation:** (a). **Assumed:** (a) (assumed — pending Thomas, inbox #268).
- **State:** open.

### #269 · Config layers on a central server are one set for every user (G6-RUNNER-COMPUTES, 2026-12-25)

- **What:** computes and profiles now come from each user's own runner. Engine settings, run settings and admin rules (api §5.14) are still the server's files, matched by compute or entry name, and any user with a runner could `PUT` them: Alice's engine settings for `slurm` would apply to Bob's launches.
- **Options:** (a) central mode: only an instance admin writes them (who also needs a connected runner); (b) keep them per user, in the runner's files or the database; (c) leave them open to every user.
- **Recommendation:** (a) now, (b) when users ask for their own settings. **Assumed:** (a) (assumed — pending Thomas, inbox #269). Also assumed: a compute whose `env` names a secret is not sent by the runner and cannot be used from the central server. And, as the brief asks: a central launch needs a connected runner (`409`, or `503` when offline), so a run can no longer be queued ahead of it; the catalog no longer checks profile names on save in central mode, since each user's runner has its own.
- **State:** open.

### #270 · Lot G6-PILOT-REHEARSAL blocked after two failed attempts (autopilot driver, 2026-12-26)

- **What:** the lot failed its shell checks twice: FAIL exit_check: 'test -s dev/smoke/pilot-rehearsal.py && grep -Eq '^Rehearsal: [0-9]+/[0-9]+ steps, engine (nextflow|test engine), run succeeded' docs/research/pilot-path-2026-12-25.md && uv run -q --no-project --with pyyaml python3 tools/docs/check.py' exited 1 (full output: /Users/tweber/Gits/workspaces/spectio-workspace/wt/autopilot-driver/.autopilot/runs/20261225T230928Z-G6-PILOT-REHEARSAL.check.log)
- **Options:** (a) fix the brief or the exit_check and set the lot back to pending; (b) drop the lot.
- **Recommendation:** (a). **Assumed:** parked as blocked, the run goes on with the other lots.
- **Update (steer, 2026-12-26 00:50):** *Assumed: steering:* (a). The work is good; the check asked for a run that succeeds, and a runner cannot follow a run on macOS. Lot G6-PILOT-REHEARSAL-LAND lands it with its real result (8 of 10 steps, run failed). Nothing to do on your side.

### #271 · Home does not say that your runner is offline (G6-PILOT-WEB, 2026-12-26)

- **Context:** [web walk](../research/pilot-path-2026-12-25.md#web-pages). On a central server, with the runner stopped, Home shows a launched run as "Cancelling" or "Queued" with no word about the runner. Account, Launch and the run page's log and results tabs do say it.
- **Options:**
  - (a) a one-line notice at the top of Home when the user has runners and none is online, with a link to Account;
  - (b) the same words on the run's row in "Running now";
  - (c) leave it: the run page says it once opened.
- **Recommendation:** (a). It is a layout change on Home, so nothing is built until you choose.
- **State:** decided (Thomas, 2026-12-27): (a), a one-line notice at the top of Home. Built by the UI redesign session on `feat/ui-redesign`.

### #272 · The built-in SLURM compute sets no time limit, so a job gets the site's default (G6-PILOT-SNAKEMAKE, 2026-12-26)

A Snakemake launch from the central server on the built-in `slurm` compute failed: its jobs got the site's default limit (5 minutes on our cluster) and `fastqc` needs about 8. With 60 minutes set at launch it succeeded ([pilot path, Snakemake](../research/pilot-path-2026-12-25.md#snakemake)). A pilot who sets nothing meets this.

- **(a)** A default time per job for a launch that sets none, on the built-in `slurm` compute only; 2 hours, the value the corpus environments use. A compute, the pipeline's own resources and the launch still win. A short partition would refuse or queue a 2-hour job **[to be validated]**.
- **(b)** No default; the Launch page warns when no time is set.
- **(c)** Leave it; the guide says it (done in this lot).

**Recommendation:** (a). **Assumed** — pending Thomas: the successor G6-SLURM-DEFAULT-TIME builds it.
**Update (steer, 2026-12-27):** that lot is admitted, with tests as its check. *Assumed: steering:* (a).
**Update (steer, 2026-12-27 13:35):** built (`cd2bc4b0`), tested in code only. Side effect: a Nextflow launch with no error strategy of its own now also gets one retry, with twice the memory and time. G6-PILOT-DEFAULT-TIME will try it on the cluster.

### #273 · Added engine packages are not found by a Snakefile that looks next to `snakemake` (G4-R20-RERUN, 2026-12-27)

`The-Bevilacqua-Lab/variantfoldrna` `v1.2.3` builds its environment-file paths as `snakemake/../variantfoldrna/…`. With `engine_packages: ["variantfoldrna==1.2.3"]` Spectio installs the package in its own folder ([api §5](../specs/api-and-data-model.md)), so the run still ends with `FileNotFoundError` (round 20, run `run_01MASZANMCP152015EKT7JSRZM`).

- **(a)** Keep the side folder and record the pipeline as not supported this way.
- **(b)** When a launch names `engine_packages`, build one environment per engine and package set that holds Snakemake and the packages together. It costs one full engine install per set.
- **(c)** Let an administrator declare a second Snakemake command that already holds the package, chosen at launch.

**Recommendation:** (a) for now: one known pipeline needs it. **Assumed** — pending Thomas; nothing is built.

### #274 · Two finished tasks still show as "running" in the autopilot state (steer, 2026-12-27)

- **What:** round 20 merged a queue file with a syntax fault (an unquoted `: `). Until this review repaired it, the driver could read no lot: it could not record that G4-R20-RERUN is done (merged, `d206cc2b`), and it refused G6-RUNNER-NO-SLURM, whose own check passed in its session, with "no exit_check found". Both still read `running` in `.autopilot/state.json`, which a steering review may not edit.
- **Options:** (a) you, or a session you open, run in `wt/autopilot-driver`: `uv run -q --with pyyaml python3 tools/autopilot/ready.py --mark G4-R20-RERUN --status done`; (b) leave it: only the counts are wrong.
- **Recommendation:** (a), when convenient. Nothing waits for it: round 21 no longer depends on that entry, because the merge is in the history, and the second task continues as G6-RUNNER-NO-SLURM-LAND. *Assumed: steering:* (b) until then.
- **Prevention:** lot T17-QUEUE-GUARD makes the driver skip a broken file and refuse it before the merge.
- **State:** open.

### #275 · Round 21 leftovers on `/scratch`, to delete (G3-RED-NF, 2026-12-27)

- **What:** round 21 is in the repository (`docs/progress/T1-corpus.md`). Under `/scratch/tweber/spectio-t1`, Spectio made: `r21/img/` (an unfinished image build and its cache) and the `work/` folders of the round's ended runs (run ids in `tests/pipelines/real/r21/results.jsonl`). The run `run_01MAV7ZSEM4KMW8CFKX2A3YNYM` (insdcdownload) was not read to its end: keep it.
- **Options:** (a) you allow their deletion, by full path, in a SLURM job; (b) keep them until the next inventory asks for room (7.4 M entries today, limit 10 M).
- **Recommendation:** (b): nothing is short yet, and a later lot reads the failed runs. *Assumed:* (b); nothing deleted.
- **State:** assumed.
- **Update (G3-R22-READ, 2026-12-28): round 22 leftovers, listed only, nothing deleted.** Under `/scratch/tweber/spectio-t1`, made by Spectio (entries, size): `r22tools/` (61, 44 M), `r22z/` (9, 390 K), `r22envs/` (16 284, 1.3 G), `r22src/` (6 334, 5.4 G), `r22acenv/` (23 146, 476 M), and the `work/` of the round's ended runs (run ids in `tests/pipelines/real/r22/results.jsonl`). `work/` and conda environments go by `scratch_clean.py`; the other folders wait for your OK. The clean-up did not run: `run_01MAWTBX0J8TS6EXX3QE189Z5C` (`PopGLen`) was still active. Last count: 11 383 659 entries under `/scratch/tweber` (2026-12-28, job 705770).
- **Also seen:** your shared conda package cache `/g/korbel2/weber/conda_pkgs` holds a corrupted `r-bh-1.87.0_1-r43hc72bb7e_0`; conda environments of three round 22 pipelines failed to build (link [to be validated]). Not touched.

### #276 · 100 green pipelines per engine before 4 January: the pace, and the VPN (steer, 2026-12-27)

- **What:** Nextflow is at 66 and Snakemake at 52. The queued rounds hold about 50 new Nextflow pipelines for the 34 missing, and about 105 Snakemake ones (45 of them red today) for the 48 missing. Round 21 turned 12 of 19 green in about nine hours. At that rate Nextflow comes close and Snakemake probably falls short. A round starts only while the Mac reaches `login1`, and round 21 lost its last result when it did not.
- **Options:** (a) keep the six rounds in their order, keep the VPN up day and night, and report the real figure on 4 January; (b) run the single modules (round 25) last, so that whole pipelines get the days first; (c) move the date to 12 January, the end of the period.
- **Recommendation:** (a), and (b) if round 22 ends after 30 December. *Assumed: steering:* (a).
- **Update (steer, 2026-12-27 13:35):** the VPN is down, so round 22 has not started. The candidate lists are ready (61 Nextflow, 48 Snakemake) and the launch plans are being written meanwhile. The room for files on `/scratch` is a second limit: #277.
- **Update (steer, 2026-12-27 20:40):** `login1` answers again. Nextflow is at 67, Snakemake at 55, with part of round 22 still running. Missing: 33 and 45. 61 new Nextflow pipelines are ready to launch; the Snakemake side has 48 new ones and what is left of round 22, so 100 is unlikely there by 4 January.
- **Update (steer, 2026-12-28 03:30):** Nextflow is at 90 after round 23, with 31 pipelines ready for the last 10. Snakemake is still at 55: the rest of round 22 is not read yet, and 40 new ones are planned for the 45 missing. *Assumed: steering:* the order of the rounds stays, and a search for 25 to 40 more Snakemake pipelines starts now.
- **Update (steer, 2026-12-28 09:00):** Nextflow 90, Snakemake 60. The cluster is reserved from 1 to 7 January, so nothing can run between 31 December and 4 January: the real deadline is 31 December. Snakemake has 41 new pipelines and about 20 second tries for the 40 missing, so 100 is very unlikely. Nextflow needs 10 more, and its 22 pipelines not launched yet come last, as you asked. **Options:** (a) keep that order; (b) run the Nextflow round before the last Snakemake one (round 27), if it has not started by the evening of 30 December; (c) judge the 100 and 100 on 12 January. **Recommendation:** (b) and (c). *Applied until you answer:* (a), since the order is yours.
- **Also assumed:** G3 and G4 are drifting for the second review in a row, and the steering rule would pause their tracks. They go on, because you queued these rounds yourself today.
- **Update (steer, 2026-12-28 16:30):** still 90 and 60. The single modules reached their target (113 and 85). The Mac lost `login1` at about 13:30 and five rounds wait for it, with 67 hours left before the last allowed launch (31 December, 12:00). **What helps most: reconnect the VPN and keep it up.** Meanwhile the rows left are checked and planned without the cluster. *Assumed: steering:* the order stays 24, 28, 27, 29, then 30; option (b) above is still yours to choose.
- **Update (steer, 2026-12-28 17:05):** `login1` is still out of reach, and the last allowed launch is 67 hours away. All five rounds have a checked plan now; for Nextflow, 19 rows look ready for the 10 missing. **Still what helps most: reconnect the VPN.** Meanwhile one lot scripts the set-up of the rounds. *Assumed: steering:* the order does not change; option (b) is still yours to choose.
- **Update (steer, 2026-12-28 18:00):** `login1` is still out of reach, with 66 hours left before the last allowed launch. The set-up of the rounds is scripted, not yet tried on the cluster. **Still what helps most: reconnect the VPN.** *Assumed: steering:* the order does not change; option (b) is still yours to choose.
- **Update (steer, 2026-12-28 18:50):** `login1` is still out of reach, with 65 hours left before the last allowed launch. **This autopilot run is about to stop on its budget (about one more lot). What helps most, in this order: reconnect the VPN, then start a new run with a new budget;** without both, no round starts before 31 December, 12:00. Round 24 is first in the queue. 35 red Snakemake pipelines and 16 red Nextflow ones were in no round; two lots now plan them, for after 7 January. *Assumed: steering:* the order does not change; option (b) is still yours to choose.
- **Update (steer, 2026-12-29 15:50):** round 24 ran: Snakemake is at 69, Nextflow still at 90. `login1` is out of reach again since about 14:45, with 44 hours left before the last allowed launch (31 December, 12:00). **What helps most: reconnect the VPN.** Rounds 28, 27 and 29 are left before the reservation. Round 24 took over 6 hours for 23 pipelines, so the three may just fit if the cluster is back tonight, and will not if it is back after midday on 30 December. **Your choice:** option (b), round 29 before round 27: Nextflow needs 10 greens and 19 of its 28 rows look ready, while Snakemake cannot reach 100 in time with either order. **Recommendation:** (b) if the cluster is not back by midday on 30 December. *Applied until you answer:* the order does not change.
- **Update (steer, 2026-12-30 05:55):** Nextflow is at 103, target reached; Snakemake at 89. The run in progress was limited to five lots, all done, so **a new autopilot run is needed today** for the three rounds left before 31 December, 12:00: `--only G3-R32-RUN,G4-R31-RUN,G3-R31-SMK`, in that order (assumed: steering). The choice between rounds 29 and 27 is moot: both ran.
- **State:** open.

### #277 · May the corpus rounds clean up after themselves on `/scratch`? (steer, 2026-12-27)

- **What:** about 7.4 million files today, and no round starts above 10 million. One conda environment holds about 16 800 files. The 48 new Snakemake pipelines name 242 environment files (up to about 4.1 million files) and the 92 Snakemake modules up to about 1.5 million more, besides round 22. These are upper bounds, but the Snakemake rounds will probably stop partway for lack of room. Every deletion needs your OK today, and the rounds also run at night.
- **Options:** (a) a standing OK until 12 January, only for what Spectio's own rounds made: after each round, once its results are in the repository, a SLURM job deletes by full path the `work/` of its ended runs and the conda environments that no queued round needs. The list is saved first; `launch/`, the image cache and the test data stay. (b) You approve one list after each round; a round waits for your answer when there is no room. (c) Raise our own limit from 10 to 13 million; the cluster mails above 15 million.
- **Recommendation:** (a). The cost: a pipeline run again later builds its environments again.
- **State:** decided (Thomas, 2026-12-27): (a), and the limit moves: clean when the count comes near 15 million. Applied as: at 13 million no new run starts, the running ones end, `tools/corpus/scratch_clean.py` cleans, a new count follows. Valid until 2027-01-12. It covers `work/` of ended, recorded runs and the conda environments no green or queued pipeline named. Other folders (#275's `r21/img/`, `r22tools` and the like) still need a list.

### #278 · UI redesign: four phone layouts, and how later layouts are picked (UI redesign session, 2026-12-27)

- **What:** one `ux-reviewer` pass over the six built pages found no blocker, 9 majors and 15 minors. Twenty are fixed as they are. Four change a layout on the phone.
- **State:** decided (Thomas, 2026-12-27):
  - Run detail: one line of figures, the segmented bar and its legend; the figures strip goes.
  - Review queue: one card per gate, the whole card a link.
  - Graph as a list: two lines per step (name and state, then jobs, duration and what comes before).
  - Launch: the summary folds to one line, "Summary · 2 to fix", and opens as a bottom sheet.
- **Later layouts of this redesign:** Thomas, the same day: follow the recommendation and go on without asking. The session applies it and writes each one here, so that he can reverse it.

### #279 · Choices the UI redesign session made on its own recommendation (2026-12-27)

- **What:** as asked in #278, the session applied its recommendation and lists each choice here. Each can be reversed.
- **Environments (ui-spec §4.8):** the built Compute screen owns the section; the `Env*` boards only give content. Layout A of `Proposal-Environments`: a compute's Overview gains its runner, the idle nodes of the partitions its profiles use, and its last 7 days. "Connect a runner" moves from Account to Compute. The other option, B, is a Runners tab beside Computes.
- **Account (§4.10):** layout A of `Proposal-Profile`: the page stays one column and gains access tokens; the server's folders go last and only a one-user server shows them. The other option, B, is a profile card with tabs.
- **Performance (§4.12):** "By process" leaves the Tasks tab, replaced by the run's Performance tab. On the phone, a More key holds Performance and Compute, so Compute loses its own key. Plain tables, not AG Grid.
- **Health (§4.9):** the runners are a section of Health; `/admin/runners` leads there. Free disk space: warning under 10 GiB, error under 1 GiB.
- **"Can it run here?" (§4.7):** it never disables Launch, even with a blocker, because the report is advice.
- **State:** assumed, applied.

### #280 · The in-page demo and some docs name one site's partitions, account and folders (UI redesign session, 2026-12-27)

- **What:** the repository is public and site details belong in the site overlays. `web/src/demo/server.ts` and `web/src/demo/config.ts` carry a real site's name, partition names, an account name and folder paths; some tests and research notes carry the partition names. They were there before this redesign, so they are already in the public history.
- **Options:** (a) replace them with neutral names in the demo and the tests, and leave the dated notes and the history; (b) leave everything.
- **Recommendation:** (a), one small lot, no behaviour change.
- **State:** decided (Thomas, 2026-12-27: « suis tes reco »): (a), done the same day for the demo and the tests. Kept: the About page's attribution, dated audit comments in server tests, and the history.

### #281 · UI redesign, lot 1: what a real local server showed, and what only a deployment can show (2026-12-27)

- **How:** local mode needs Linux (inbox #73), so `spectio serve` ran in a throwaway Linux container on the Mac, from the worktree's code, with four tiny Nextflow and Snakemake runs; container and data removed after. No image was pulled. **Assumed:** this is "a local run" of the brief.
- **Fixed:** a reload or a link to `/performance` or `/admin/health` answered 404; a task too short to be sampled showed "0 B" of memory (schedulers §3.6, note of 2026-12-27).
- **Checked:** migration `0030` on a new database, the measures of a Nextflow run, both Performance screens, Compute, access tokens (read-only token refused a launch, revoked token refused), sign-out, Health (the server's own checks; only the multi-user mode was faked in the browser).
- **Seen, not changed (assumed: expected):** a Snakemake run on a local compute has no measured job without a `benchmark:`; Health has no page on a one-user server, though `GET /admin/health` answers there.
- **Only a deployment can show** (yours: nothing was deployed):
  1. migration `0030` on the existing database, with its backfill of older runs;
  2. Health and Administration with real sign-in: the runners section, a runner offline;
  3. measures of jobs on SLURM, and their partitions in both Performance screens;
  4. "Partitions its profiles use" and "idle nodes" on a SLURM compute, and "Can it run here?" against it;
  5. access tokens and sign-out behind the identity provider and the ingress;
  6. both Performance screens with hundreds of jobs: speed and length.
- **State:** open (the list).

### #282 · UI redesign, lot 2: the UX review of the pages of 2026-12-27, and what was not applied (2026-12-27)

- **Review:** `ux-reviewer`, one pass: no blocker, 8 majors, 14 minors. Applied: UX-G7-01 to 05, 07 to 12, 15, 16, 18 to 22, the alignment of 14 and the order of 17 (with the panel of the other lists).
- **UX-G7-06, not applied (assumed):** a failed run whose Resume is refused would make Copy to a new launch the main button. ui-spec §4.4 keeps Resume primary, disabled with its reason, and tests hold it. Recommendation: keep the spec; if the dead button on the phone bothers you, say so and the phone bar alone changes.
- **UX-G7-13, 14, not applied:** the colours of the rule bars on a rule-target run on the phone, and dropping the rule cards under the steps chain there. Recommendation: a small lot with a look at the screen.
- **Users cannot be enabled again (yours):** the API has `:disable` only, and inviting the same email answers 409. The dialogs now say it, and your own row has no Disable. Recommendation: build `POST /admin/users/{id}:enable` (one small lot). *Assumed:* not built in this redesign.
- **State:** assumed, applied.

### #283 · UI redesign, server lots and names: what stays to check (2026-12-27)

- **End-of-run `sacct` sweep:** built (lot 4, schedulers §3.7 note); never run against a real `slurmdbd`, which only a deployment on a SLURM site can show.
- **`tests/e2e/skeleton.spec.ts`:** edited for the Account page and the neutral names, **not run**: it needs a local server (Linux, #73) and the e2e packages on one machine. The next milestone run of `e2e-local` is the first to run it. **Assumed:** acceptable until then.
- **CI on integration PRs:** `lint` (three long lines in `headscript.py` and two tests), `pr-body` and the three security jobs are red on #545 to #549 alike; the promotion to `main` will need them green.
- **State:** open (nothing to decide now).

### #284 · A 0-byte image in the cache is reused by every later run (lot G3-R23-RUN, 2026-12-28)

- **What:** round 23's `genomeassembler` failed three times in `FLYE_HIFI` with `could not open image`. The SIF of that container under the image cache on `/scratch` is 0 bytes, dated 2026-12-10, so every run that asks for it fails the same way. It was not deleted: deleting on `/scratch` needs your OK.
- **Options:** (a) let a small lot make the pre-pull treat an empty cached image as absent and pull it again, and delete this one file now; (b) only delete the file; (c) leave it.
- **Recommendation:** (a). The code part is queued as the proposed lot `G3-EMPTY-IMAGE`; the file waits for your OK.
- **Update (steer, 2026-12-28 03:30):** the code lot is admitted, *assumed: steering*. The file is not touched: until you answer, the corpus server keeps its current code (the new code would replace the file by itself) and `genomeassembler` is not run again.
- **State:** open (deletion reserved to you).

### #285 · `/scratch` is 98 % full: your older files may be deleted by the cluster (steer, 2026-12-28)

- **What:** lot G6-PILOT-DEFAULT-TIME read `df` on `login1` on 2026-12-28: `/scratch` is 98 % full for everyone (24 TB free of 1.1 PB). The [cluster's policy](https://wiki.embl.de/cluster/Env) (read 2026-12-25) says that above 75 % it deletes, without warning, what was not accessed for 3 months. Spectio's own files there are recent. Whether a deletion is planned now is **[to be validated]**.
- **Options:** (a) you check whether something of yours on `/scratch/tweber` is older than 3 months and must be kept, and copy it elsewhere; (b) nothing.
- **Recommendation:** (a). The autopilot does not look at or move your own data. New runs may also fail if the space runs out; the rounds clean Spectio's files as decided in #277.
- **State:** open.

### #286 · Round 25 overwrote your `~/.spectio/spectio.toml` on `login1`, now restored; things left on the cluster (lot G3-R25-RUN, 2026-12-28)

- **What:** a `spectio init` run without `SPECTIO_CONFIG` replaced your file of 2026-11-25. It was restored from the `/home` snapshot of 2026-12-28 09:05 and compared byte for byte. The lost connection left the tmux session `spectio-r25` (the module server) running on `login1`, and no clean-up was done.
- **Options:** (a) the next corpus round stops that session and cleans first; (b) you do it.
- **Recommendation:** (a), *assumed*.
- **Update (steer, 2026-12-28 16:30):** (a) is written in round 24's brief, first step. The shared brief now asks every round to set `SPECTIO_CONFIG` before any `spectio` command.
- **State:** assumed.

### #287 · Central launch of a cluster folder: what the server cannot check (lot G6-RUNNER-PATH, 2026-12-28)

- **What:** the server does not see the folder, and it must not run `nextflow config` on a user's files. So it cannot check the admin's config rules, read an extra `config_file`, or compute the config's defaults for such a launch. A Git location is not concerned.
- **Options:** (a) refuse the launch (and Resume) while a config rule applies to the compute, refuse `config_file`, and leave the config's defaults to the engine; (b) let the runner resolve the config and send it back, a later lot; (c) launch without checking the rules.
- **Recommendation:** (a) now, (b) if pilots need rules with cluster folders. *Assumed (a).*
- **State:** assumed.


### #288 · Round 32: may a corpus row set conda pins on the server? (lot G3-RED-SMK-REST, 2026-12-28)

- **What:** seven rows of `tests/pipelines/real/r32/plan.yaml` (mikropml, SpikeFlow, VIPERA, mirflowz, rna-seq-xengsort, rna-seq-kallisto-sleuth, pod5_by_pore) pin a package from the server's side (`CONDARC` or `CONDA_PINNED_PACKAGES`), so their environments solve to other versions. No file of the pipeline changes. That conda honours the pins is [to be validated].
- **Options:** (a) count such a green and write the pins in its results row; (b) do not count it, and list the pipeline as "needs a change upstream".
- **Recommendation:** (a): it is an engine-side setting, like `engine_packages`. *Assumed (a).*
- **State:** assumed.

### #289 · CI on integration: two red checks need an exception only you can give (UI redesign session, 2026-12-29)

- **Fixed:** `lint` (three long lines and one in a docstring), `pr-body` (the bodies of #545 to #550 did not follow the template; from this PR on they do), the semgrep finding in `runner/prepull.py` (a false positive; the path is now quoted where it is read), zizmor on `milestone.yml` (same reviewed reason as `ci.yml`), and in the dependency audit `vite` 7.3.8, `parse5` 8.1.1, `semver` 6.3.2 (the obsolete picomatch exception is removed).
- **Still red, reserved to you** (security posture, triage-policy), both needed green before a promotion to `main`:
  1. **SAST:** two findings in `spikes/ood-batch-connect/*standin.py`, which run a command through `bash -c` on purpose and are never packaged. (a) add `--exclude spikes` to the semgrep line of `tools/ci/security.sh`; (b) delete the two stand-ins, the spike's note staying in `docs/research/`; (c) rewrite them. **Recommendation:** (a).
  2. **Dependency audit:** `docutils` 0.22.4 (GHSA-c3cf-rq9c-2hg9, GHSA-v94f-35v7-v735), in the Snakemake plugin's `uv.lock`, comes only from the dev dependency `snakemake==9.27.1`, which requires `docutils<0.23`; the fix is 0.23.1. (a) an `osv-scanner.toml` beside that lockfile, two entries with `ignoreUntil = 2027-02-28`; (b) move the Snakemake pin, which is more work and changes what is tested. **Recommendation:** (a).
- **State:** open (waiting for you).

### #290 · Enabling a user again: what comes back (UI redesign session, 2026-12-29)

- **What:** lot 2 builds `POST /admin/users/{id}:enable` and its button (#282). `:disable` only marks the user, so their sessions, access tokens and runner credentials would work again as soon as they are enabled.
- **Options:** (a) revoke all three on enable: they sign in again and register their runner again; (b) revoke sessions and tokens, keep the runner connected; (c) restore everything.
- **Recommendation:** (a), since a user may be disabled because a secret leaked, and loosening later is easy.
- **State:** assumed, applied (authentication §3).

### #291 · What the UI redesign follow-up left (UI redesign session, 2026-12-29)

- **Built:** `ui-redesign-after.md`, its three lots: the red checks on integration (#551), enabling a user (#552), the rule-target run on the phone (UX-G7-13 and 14).
- **Applied on the session's own recommendation:** on a rule-target run with no stages, the phone shows the steps alone; each step is a button that opens its rule and says "· n retried". With stages, the chain and the stage list stay. The bars of every phone process card (not only a rule target's) take their state's colour, as on the Runs list.
- **Seen on the in-page demo and a headless browser, not in a deployment.** A deployment adds to the list of #281: enabling a user with real sign-in, then signing in again and registering the runner again.
- **Yours:** #289 (two red checks), deployment (#281, #283).
- **State:** assumed, applied.

### #292 · May the autopilot start the launch drivers on `login1`? Round 32 is ready and was refused (lot G3-R32-RUN, 2026-12-30)

- **What:** 14 Snakemake pipelines pass their dry run. The auto mode check refused the command that copies `drive.sh` to `login1` and starts two detached `drive_plan.py` drivers there ("Destructive or Unwanted Actions"). Nothing was started. The driver then tried the lot again, which stopped at the same point, and paused the track T1.
- **What the command does:** it launches rows 521, 522, 524, 527, 529, 530, 534 to 539, 543 and 545 as Spectio runs in your name, at most 10 live runs in all, under `/scratch/tweber` only. No restart, nothing cancelled or deleted. The exact command is in this entry on the branch `lot/G3-R32-RUN`.
- **Time:** the last launch before the maintenance is 31 December, 12:00. After that, 7 January.
- **Options:** (a) you allow it: a permission rule for this command, or you start it yourself in a session; (b) it waits for 7 January.
- **Recommendation:** (a) if you can answer before the morning of 31 December, else (b). Snakemake is at 89 for a target of 100, and these 14 rows are the ones closest to ready.
- **To open the lots:** add a list line `board chosen:` followed by `G3-R32-LAUNCH`, and a second one with `G4-R31-RUN` for the off-catalog round, which starts its runs the same way. The line opens the queue only; it does not change what the auto mode check allows.
- **Steering, 2026-12-30 06:30:** both lots wait for you. This is a permission, so nothing is assumed. Lot G3-R31-SMK goes on without the round launches: older runs, dry runs, server update.
- **Round 35 (lot G3-R31-SMK, 2026-12-30):** `r35/plan.yaml` (16 rows, lot G3-R35-LAUNCH) waits for the same answer. The cluster server is updated to the #556 code; no run was started on it.
- **Steering, 2026-12-30 08:55:** G3-R35-LAUNCH is in the queue, after the two others. It needs its own list line, `board chosen:` followed by `G3-R35-LAUNCH`. Since the server's new version has not run anything yet, whichever launch lot comes first starts two small known pipelines per engine before its own rows.
- **State:** open (waiting for you).

### #293 · Four lots are ready, but the current run may not take them (steer, 2026-12-30)

- **What:** the autopilot run started at 06:01 has `--only G3-R32-RUN,G3-R31-SMK`. The first lot is replaced and waits for you (#292); the second starts after 08:24. Four lots that need no cluster are ready outside that list: G4-ROOT-RESOURCES, G4-UNREAD-SCHEMA, G3-AGREEMENT-UNJUDGED-2 and G3-R34-PLAN ($17 at most in all).
- **Options:** (a) once G3-R31-SMK is done, start a run without `--only`; (b) leave them for later.
- **Recommendation:** (a), with one slot as now: `tools/autopilot/run.sh --auto --weekly 12 --slots 1`. Not applied: the list was set when the run was started, and a steer does not start or change a run.
- **Update (steer, 2026-12-30 08:55):** G3-R31-SMK is done, so the current run has nothing left that it may take without your answer to #292. Option (a) can be done now: put a `STOP` file or end the run, then start the new one.
- **State:** open (waiting for you).

### #294 · The UI read on 877 real runs: what changed, and what is left (Thomas, 2027-01-02)

- **What:** Thomas browsed a copy of the corpus runs and asked for detail on the bars, pages and filters on the runs list, what a module run executed, and shorter names; then for the other problems the real runs show. Built and recorded in [ui-spec §4.3, §4.4 and §4.15](../specs/ui-spec.md#43-runs-table-and-rows) and [api §5](../specs/api-and-data-model.md).
- **Choices made without asking** (standing rule of 2026-12-27): the filters are visible from the start; 50 runs per page; the Scope buttons became a filter like the others; the sentence that introduced the Stages card moved to "What the states mean".
- **Left, each needs a choice or more work:**
    - notifications: hundreds unread on a busy server, with no reason and no grouping;
    - runs that failed before their first task (291 of 877): most of their page is empty;
    - a refused Resume is explained twice on a failed run;
    - a module's description and container image are not recorded, so "What ran" cannot show them;
    - small touch targets of the task filters on the phone.
- **Recommendation:** the runs that failed before their first task first, then the notifications (grouped by day, each with its cause).
- **State:** open (the five points above).

### #295 · Runs list, Summary and Graph redone (Thomas, 2027-01-02)

- **Asked by Thomas:** the Runs page is not pretty or clear enough and its filters are scattered; the Summary is busy and its stages unclear, and it should be the first tab; the graph is too dense for many pipelines; the list forgets its filters, selection and place.
- **Done on my recommendation** (rule of 2026-12-27, layouts included), each from a comparison board:
    - Runs list: `Proposal-RunsList-A`, option A, one line of controls and one Filter sheet (B, a column of filters at the left, set aside: a second column beside the sidebar);
    - Summary: `Proposal-Summary-A`, option A, one table of the stages on the run's time axis (B, a path of numbered stops, set aside: no time, and it scrolls past 8 stages);
    - Graph: `Proposal-Graph-A`, option A, the stages, then the steps of one of them (B, a metro map, and C, a list with rails, set aside); the earlier zoomable map stays in the menu as "Free map";
    - the list opens as it was left, and a run opens on its Summary.
- **State:** open, for Thomas to look at the three pages and say if an option he prefers was set aside.

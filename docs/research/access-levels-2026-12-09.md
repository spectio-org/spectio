# Access levels for tutor, support and IT: options to evaluate (2026-12-09)

Design note for [next-wave T9](../playbooks/next-wave.md#t9-access-levels-tutor-support-it-thomas-tres-tres-important). **Status: to evaluate.** Nothing is built and no spec is edited. Thomas wants a tutor, a support person or IT to watch and help debug someone else's run, from the UI and from the CLI or files. This note compares the ways to grant that access, states what each costs, and ends with the questions Thomas must answer. The recommendation in §9 is a proposal, not a decision.

Sources: Spectio code at `autopilot/integration` (`060ed04d`); depictio code at `473b63703` (local `main`, 5 commits behind `origin/main`; permissions code not compared with those 5 commits **[to be validated]**). File:line references are to those commits.

## 1. Today in Spectio

| Fact | Source |
|---|---|
| Two instance roles: `admin` and `user`. | `store/schema.py:494` `INSTANCE_ROLES` |
| Group roles: `member` and `admin`. No `pi`, although the spec lists `pi` ([api §6](../specs/api-and-data-model.md#6-identity-tenancy-and-permissions)). | `store/schema.py:496` `GROUP_MEMBER_ROLES` |
| `can()` has two actions. `read` is the owner, or a member of a group the run is shared with. `write` is the owner alone. Everything else is denied. | `authz.py` `can()` |
| An admin reads no private run. The decision is explicit: "an admin does not read private runs". | `authz.py` module docstring; [decision log 2026-11-29](../decisions/log.md) (accepted by Thomas on 2026-11-30, [inbox #164](../reviews/inbox.md)) |
| A run is private unless it has a row in `run_shares` `(run_id, group_id, shared_by, created_at)`. No expiry, no role, no reason. | `store/schema.py` `run_shares` |
| Only the owner can share, and only with a group the owner belongs to. Members read; they cannot relaunch a copy (decision 2026-11-29). | `api/run_shares.py:64-110` `add_share` |
| One check covers every run-scoped route family: `check_run`. A `GET` needs `read`, any other method needs `write`. An invisible run answers `404`, a visible but unwritable one `403`. | `authz.py` `check_run` |
| `check_run` also resolves `task_id` routes to their run, so task logs and attempt files are covered by the same rule. | `authz.py` `check_run` |
| The audit log is append-only: sign-in, group and membership changes, shares, catalog publication. Reads are not logged. Only an admin reads it (`GET /admin/audit`, filter by `actor` and `action`). A share change is also a run event, visible in the run's history. | `audit.py` module docstring; `api/admin_audit.py:26` |
| A `projects` table exists (`owning_group_id`, `name`, `visibility`) but `can()` does not use it. | `store/schema.py:159-167` |

Two consequences matter for T9:

1. **The "read" of a group share is already total.** `check_run` guards the whole run family, so a group member who can read a run can also read its logs, task attempt files and results. There is no "metadata only" tier today **[to be validated by a route walk: every `GET /runs/{id}/…` and `GET /tasks/{id}/…` route goes through `check_run`]**.
2. **A share is a standing fact, not an event.** There is no expiry and no reason, and nobody is told when the shared group reads the run.

## 2. Reference: depictio roles and projects

Depictio is the model Thomas wants to stay close to ([api §6](../specs/api-and-data-model.md#6-identity-tenancy-and-permissions) already says `viewer`, `editor`, `owner` mean what they mean in depictio).

| Fact in depictio | Source (depictio `473b63703`) |
|---|---|
| The sysadmin is a boolean on the user: `UserBase.is_admin`. | `depictio/models/models/users.py:261-263` |
| Permissions live on the resource, as `Permission`: `owners`, `editors`, `viewers` (users; `viewers` also accepts the string `"*"` for everyone), plus `group_owners`, `group_editors`, `group_viewers`. | `users.py:414-427` |
| A user holds at most one direct role and a group at most one group role. The effective role is the highest of the direct role and the roles of the user's groups, resolved at read time. | `users.py:489-527` |
| Levels are cumulative: viewer 0, editor 1, owner 2. | `depictio/api/v1/permissions.py:27-40` |
| **A sysadmin gets `owner` on every document and no filter on list queries.** | `permissions.py:9`, `89-90`, `139-140` |
| `is_public` and the `"*"` wildcard give a viewer floor to everyone, anonymous users included. | `permissions.py:101-103`, `142-144`, `172-173` |
| Group membership is read live from the `groups` collection, never copied onto the user or a token, so a removal takes effect at once. | `permissions.py:16-18`, `55-63` |
| A group has `users_ids`, `admin_ids` and one `pi_id` (the P.I.). Admins and the P.I. are always members. A P.I. can be named by email before the account exists. | `users.py:205-248` |
| Group admins act on their group (members, promotions); the sysadmin acts on all groups. | `groups_endpoints/utils.py:24-37`; `groups_endpoints/routes.py:227` |
| The unit of sharing is the **project**: `Project.permissions` and `Project.is_public`. Dashboards, workflows and files inherit through their own `permissions`. | `depictio/models/models/projects.py:28-38`; `permissions.py:3-7` |

What depictio does **not** have, as far as I found: any time-limited grant, any "ask for help" flow, any tutor or support role distinct from group admin, or any trail of who read a document (the only `audit` hits under `depictio/api` are in the export routes and settings) **[to be validated against a wider search]**. Depictio's answer to "someone must see everything" is the sysadmin, who sees everything without a trace. Spectio chose the opposite on 2026-11-29. T9 is therefore new design, not a port.

## 3. What "read" covers

A support person helping with a failed run needs, in order of how often: the failure and its log tail, the engine log, the command and parameters, the effective config, the task list and attempts, then file contents (a samplesheet, a result file, a task's `.command.err` in the work directory). The same data is reachable three ways, all through the one server:

| Surface | What it serves | Who actually reads the bytes |
|---|---|---|
| Run page (UI) | state, `failure`, `failures[].log_tail`, `command`, params, config layers, history | the server's store |
| Logs | `GET /runs/{id}/logs`, `GET /tasks/{id}/logs/…`, with `?follow=true` | the user's **runner**, under the user's own UNIX account ([api §5](../specs/api-and-data-model.md#5-endpoint-catalogue-api-v1); `503 runner-offline` when the runner is down) |
| Files | results listing and text, task attempt files, a Nextflow attempt's work directory (`workdir`) | the same runner, limited by the routes' path rules (`check_rel`: relative paths, no `.nextflow`, `.snakemake` or `.spectio` parts) |
| CLI (`spectio`) | the same routes with a token (`spk_<kind>_<random>`, scopes such as `runs:read`, [api §6](../specs/api-and-data-model.md#6-identity-tenancy-and-permissions)) | same as above |
| MCP (later) | same | same; the spec says `can()` serves REST, WES and MCP alike |

Three properties follow, and they hold for every option below:

- **No new reach for a viewer.** Support never gets a shell or a direct file path. A viewer reads only what the run routes serve. Help that needs a shell on the login node (a stuck job, a full disk) is an IT action outside Spectio.
- **One door.** Because UI, CLI and MCP call the same routes behind `check_run`, one change to `can()` covers all of them. A token's scope can only narrow what its principal may do, never widen it **[to be validated: central-mode token scopes are not built yet]**.
- **The runner must be online.** A grant to a run whose owner has disconnected the runner gives only the stored part (state, failure, history). Support sees a `503 runner-offline` for logs and files. That is a limit the UI should say in words, not hide.

What could be sensitive in "read": the work directory and results can hold personal or access-restricted data (patient samples, unpublished results); logs carry paths, sample names and sometimes secrets passed on a command line. This is why §8 asks whether read should have two tiers.

## 4. The three support access models

Running example (names are invented). *Lena*, a PhD student in group *Weber lab* (12 people), runs a pipeline on the cluster and it fails with an out-of-memory error she cannot read. *Marc* is the lab's bioinformatics tutor. *Genomics support* is a core-facility group of three people who serve many labs. *Ines* is IT.

### A. Per run, time-limited: "Ask for help"

Lena opens the failed run and clicks **Ask for help**. She picks who (Marc, or the *Genomics support* group) and a duration (7 days by default). The run becomes readable by that subject until the grant expires or Lena revokes it. She can add a note ("OOM in ALIGN, I do not know which memory to ask").

- **Example.** Lena asks Marc on Monday. He reads the run page, the failing task's `.command.err` and the config, tells her to raise `--max_memory`, and the grant lapses the next Monday. Nobody else in the lab, and nobody in the core facility, could read her run.
- **Strengths.** Least privilege: access exists because the owner decided, for one run, for a bounded time. Consent is explicit and auditable. Works for people outside the group (a core facility, a pipeline author at another institute). Needs no new role.
- **Weaknesses.** The student must know to ask, and must name the right person. A tutor cannot proactively spot a failing run. A beginner who does not know the run is failing gets no help. Each grant is one more row to expire and one more notification.
- **Fits.** Occasional, targeted help; sensitive data; external helpers.

### B. Permanent per group: the team's tutor

An admin (or the group's admin) gives Marc the role **tutor** in *Weber lab*. From then on he can read runs of the lab's members, with no action by the students. *Genomics support* would be a group whose members hold the tutor role in several labs.

- **Example.** Marc opens "Runs of my groups" on Tuesday morning and sees that Lena's run failed overnight, plus two others stuck at a gate. He messages Lena before she asks.
- **Strengths.** Proactive: the tutor sees problems early, which is the point of a tutor. No per-run friction. Matches how labs already work (a postdoc looks over a student's shoulder).
- **Weaknesses.** Standing access to everything the members run, including data the student may not expect a tutor to see. Reverses the posture accepted on 2026-11-29 ("runs are private by default") unless the reach is limited (§8, Q2). Role changes need care: removing Marc from the group must end his reach at once (depictio resolves membership live for the same reason, `permissions.py:16-18`). More audit volume.
- **Fits.** A lab or course with a named tutor and no sensitive-data constraint between members.

### C. Both

Marc holds the tutor role over *Weber lab* with a limited reach, and any user can still grant per-run help to someone outside that reach, such as *Genomics support*.

- **Example.** Lena's run is visible to Marc by default. When it needs the core facility, she asks *Genomics support* for 7 days, and only then can its members read it. When the lab has no tutor, A works alone.
- **Strengths.** Covers both the proactive tutor and the occasional outside helper. A and B stay independent in code: a grant and a tutor edge are two sources of the same `read`.
- **Weaknesses.** Two ways to get access means two things to explain and two to show in the sharing panel ("who can read this run, and why"). The most code.

### Comparison

| | A per run | B permanent tutor | C both |
|---|---|---|---|
| Who decides access | the owner, each time | an admin, once | both |
| Tutor sees failures unprompted | no | yes | yes (own groups) |
| Outside helper (core facility) | yes | only as a member of the group | yes |
| Least privilege | strongest | weakest | medium |
| New data | grant table with expiry | tutor role in `group_members` | both |
| Extra expiry job | yes | no | yes |
| Owner learns of access | at grant time | at role change only, unless §7 notifies | both |
| Code size (relative) | small | small | medium |

## 5. The IT level

Ines runs the instance: users, groups, runners, the catalog, backups. She does not need to read Lena's samples to do that. What she does need:

- the runs list with owner, state, age and size, to find a stuck run or a full work directory, with no content;
- runner and environment health;
- the audit log;
- to disable a user, delete a group, and revoke any grant.

Three options for what she sees of **content** (logs, files):

| Option | What it is | Example | Trade-off |
|---|---|---|---|
| I1. Metadata only | `admin` lists every run (owner, state, timing, resource use) but reads no log or file. Content needs A or B like anyone. | Ines sees that 40 runs hold 6 TB of work directories and asks owners to clean up. | Keeps 2026-11-29 intact. IT cannot debug a run alone; she asks the owner for a grant. |
| I2. Break-glass | I1, plus an admin can open one run's content for a short time by stating a reason. The owner is notified and the audit log records it. | A user left the lab; her run is blocking a shared runner; Ines opens it for 1 hour with the reason "orphaned run, runner blocked". | Needed when the owner is gone or unreachable. Adds a mechanism that can be abused, which the notification and audit contain. |
| I3. Support-like | `admin` reads every run like depictio's sysadmin (`permissions.py:139-140`). | Ines opens any run. | Simplest, but reverses the accepted decision and offers no consent trail. Not recommended. |

OS-level access (the cluster accounts, the shared filesystem) is IT's separate power and stays outside Spectio's model. The note's design cannot, and should not claim to, limit it.

A middle level between `user` and `admin`, **support**, may be needed: someone who may be *asked* (and listed as a helper) and see runs list metadata of their groups, without managing users. This is Q8.

## 6. Projects as in depictio

The spec already has projects: owned by one group, visibility `private`, `group` or `instance`, and grants with roles `viewer < launcher < reviewer < editor < owner` ([api §6](../specs/api-and-data-model.md#6-identity-tenancy-and-permissions)). The code does not use them for access yet: runs are shared with groups through `run_shares`, and the `projects` table exists but `can()` ignores it (`store/schema.py:159`). In depictio the project is where permissions live (`projects.py:37`).

| Option | What changes | Example | Trade-off |
|---|---|---|---|
| P1. Groups only (today) | Nothing. Support access is A and B above. | Lena shares with *Weber lab*. | Smallest. No "this study, with these three people". |
| P2. Polymorphic grants, no projects yet | The grant table stores `(object_type, object_id, subject, role, expires_at)`; `object_type` is `run` today and gains `project` later. | Later: "*Genomics support* is a viewer of project *Cohort-2026*" for the project's life. | One migration avoided. Costs one extra column now. |
| P3. Projects now | Build projects, move shares to project grants, then add support as a project role. | A study folder with Lena as editor, Marc as viewer, *Genomics support* as viewer for the study's length. | Closest to depictio and the spec. Largest: every run needs a project, and the launch flow, lists and sharing change. |

Project-level support access is a good fit for long studies, where per-run grants are noisy and a permanent tutor is too broad.

## 7. Audit of every access

Today reads are never logged, and nothing tells the owner. T9 needs both an audit record and an owner-visible trail, because the owner's consent is the justification for access.

Events to record, in `audit_log` (admin) and as a run event in the run's history (owner), as `run.shared` already does (`api/run_shares.py`):

- grant created, expired, revoked: who, to whom, role, reason, expiry;
- tutor role added or removed;
- break-glass opened, with its reason;
- a **foreign read**: a read whose basis is not "owner". The row carries the basis (`grant`, `tutor`, `group-share`, `break-glass`), the route family (run page, logs, files) and a count.

The volume problem: the run page polls every few seconds and a followed log streams for hours. One row per request would swamp the log and make every `GET` a write on the single SQLite writer.

| Option | Rule | Example | Trade-off |
|---|---|---|---|
| L1. Every request | One row per foreign read. | 6,000 rows for an hour of a followed log. | Complete and unusable. A write per read. |
| L2. Windowed | One row per `(principal, run, basis)` per 15 minutes, with the route families touched and a request count; the first access also appends a run event. | "Marc read run X via grant, logs and files, 214 requests, 10:02-10:17." | Readable, bounded. A request could be missed within a window by design; the first access is always recorded. |
| L3. First access plus file contents | A row at first access, and one per file-content read; none for logs and metadata. | "Marc opened run X; read `samplesheet.csv`." | Least volume and keeps the sensitive reads precise. Misses long log reading. |

Whichever is chosen, the owner sees "who can read this run, and why" in the run's Sharing panel and a "Recent access" list, and an expiring grant sends a notification a day before (the `notifications` family exists, `api/notifications.py`). Group reads that exist today (the `run_shares` case) should use the same record, so the audit does not have two behaviours.

## 8. The change to `can()`

Today (`authz.py`): `Principal(id, single, role, groups)`, `Run(id, owner, shared)`, `can(principal, action, resource) -> bool`, `visible_runs(principal)` (the same rule as SQL), `check_run` (404/403). The change is small and stays in these four places.

1. **New data.**
   - `run_grants` (replaces `run_shares` in practice, or is added beside it): `id`, `run_id`, `subject_kind` (`user` or `group`), `subject_id`, `role` (`read` now), `expires_at`, `reason`, `granted_by`, `created_at`, `revoked_at`. P2's polymorphic form adds `object_type`. Existing `run_shares` rows migrate as grants with no expiry.
   - `group_members.role` gains `tutor` (check constraint `GROUP_MEMBER_ROLES` at `schema.py:496`). A second table is not needed.
   - `users.instance_role` gains `support` only if Q8 says so (`INSTANCE_ROLES` at `schema.py:494`).
2. **`Principal`** gains `tutor_of: frozenset[str]`, filled in `principal_for()` with the groups where the member role is `tutor`.
3. **`Run`** gains `grants: frozenset[str]` (the active subjects) and `owner_groups: frozenset[str]` (needed only for the tutor reach of Q2). `_run_resource()` loads them with one more query.
4. **`can()`** adds, for `read` only:
   ```
   active grant whose subject is the principal or one of its groups (expires_at > now, not revoked)
   or  principal.tutor_of & resource.owner_groups      # B / C only, reach per Q2
   ```
   `write` stays the owner alone. Admin stays outside `can()` for content (I1), or enters through a break-glass grant row (I2), so the rule "no role exception" in the docstring keeps one meaning: a role never reads, a grant does. `can()` takes `now` as a parameter so tests need no clock.
5. **`visible_runs()`** gets the same two clauses in SQL: an `EXISTS` on active `run_grants`, and, for B/C, `runs.owner_principal_id IN (SELECT principal_id FROM group_members WHERE group_id IN tutor_of)`.
6. **`check_run`** returns the *basis* of a successful foreign read (owner, group, grant, tutor, break-glass) so the audit hook of §7 records it without re-deciding. The 404 for an invisible run is unchanged, so a viewer whose grant expired learns nothing.
7. **Routes.** `PUT/GET/DELETE /runs/{id}/grants`; an "Ask for help" convenience that creates a grant with a note and a notification; `PUT /admin/groups/{id}/members/{principal}` takes `tutor`; the admin break-glass route (I2). All inherit the existing admin or owner checks.

Tests that must exist before a build: a grant expires between two requests; a tutor removed from a group loses the run in the same request; a viewer sees `404`, not `403`; the `visible_runs` SQL and `can()` agree for every case (the existing property); a followed log stops when the grant expires **[to be validated: the follow stream must re-check]**.

## 9. Recommendation and costs

A proposal for Thomas to accept, change or reject. It tries to fix only what is needed now and to leave room for the rest.

1. **Model C, in two steps.** Build **A first** (per-run "Ask for help", read for 7 days, to a person or a group), because it is the safest, needs no new role, and answers the cases Thomas gave. Add **B with a limited reach** (the tutor sees only runs *shared with the group*, which makes B a sugar for "share with my group" at the group level plus an "unasked, visible" list) once Thomas picks the reach in Q2.
2. **IT: I2 (metadata for every run, content by break-glass).** It keeps the 2026-11-29 decision for the normal case, and gives IT the one exception it truly needs (orphaned runs).
3. **Read is one tier now (everything the run routes serve), with the file-content tier decided in Q4.** No new behaviour on the routes; one place to change later.
4. **Polymorphic grants (P2)**, projects later. Leave project-level support for when projects land.
5. **Audit L2** (windowed) plus the owner's "Recent access" list.

Costs, in order of size:

| Item | Cost |
|---|---|
| `run_grants` table, migration of `run_shares`, `can()` / `visible_runs()` change, tests of §8 | about one lot; the policy code is under 60 lines |
| Windowed audit with owner-visible run events | about half a lot; it adds a write to a read path, so it needs the writer thread and a de-duplication cache |
| Ask-for-help UI (button, dialog, Sharing panel "who can read this run and why", recent access) | one UI lot with a `ui-designer` board first (T9 step 2) |
| Tutor role and admin UI | a small lot once Q2 is settled |
| Break-glass | a small lot: one route, one notification, one audit action |
| Expiry | checked at every request (`expires_at > now`), so no job is needed for correctness; a daily sweep only cleans rows and sends the one-day warning |

Risks: owners who never learn to use "Ask for help" (mitigation: the failed-run banner offers it); tutors who expect to see runs nobody shared (mitigation: say so in the group page); a read that writes (the audit hook must not make a `GET` fail when the writer is busy, so it is queued, not inline) **[to be validated against the writer's design]**.

## 10. Open questions

Each becomes an `AskUserQuestion` for Thomas. The options are concrete; "Claude's suggestion" repeats §9.

**Q1. Which support access model?**
- A per run only. Example: Lena asks Marc for help on one failed run; no tutor role exists.
- B permanent tutor only. Example: Marc is tutor of *Weber lab* and sees the lab's runs without being asked.
- C both. Example: Marc sees the lab's runs, and Lena also asks *Genomics support* for one run. (Claude's suggestion: A first, B added.)

**Q2. If a tutor role exists, what can a tutor read?**
- Only runs shared with the group. Example: Lena shared her run with *Weber lab*; Marc reads it; her private runs stay private.
- Every run of the group's members. Example: Marc sees all of Lena's runs, with a notice on her profile ("your tutor can read your runs").
- Runs of members that the owner marks "visible to tutors" (a per-run or per-project toggle). Example: Lena marks her teaching-course runs visible, not her thesis runs.

**Q3. "Ask for help": who, and how long?**
- Fixed 7 days, to one person or group. Example: the dialog has a person picker and nothing else.
- Choice of 24 h, 7 days or 30 days. Example: Lena picks 24 h for a quick question.
- Until the run is resolved (closes when the run succeeds, or after 30 days at most). Example: the grant ends when the resumed run finishes.
- Plus: may the owner ask the "support" group (a name shown in the dialog), or a named person only, or both?

**Q4. What does "read" cover?**
- Everything the run routes serve: metadata, logs, work directory and results files. Example: Marc opens `.command.err` and a results table.
- Two tiers: "diagnose" (state, failure, command, config, logs) and "diagnose and files" (adds work-directory and results content). Example: *Genomics support* gets diagnose by default; Lena ticks "also my files" when needed.
- Metadata and logs only; files never. Example: for a clinical lab, support never sees result files through Spectio.

**Q5. What may IT (`admin`) see of someone's run?**
- Metadata only (runs list, sizes, runner health), no content. Example: Ines sees that Lena's run holds 400 GB.
- Metadata, plus break-glass to content with a reason, an expiry of 1 h and an owner notification. Example: orphaned run blocking a runner. (Claude's suggestion.)
- Everything, like depictio's sysadmin. Example: Ines opens any run directly.

**Q6. Who sees the audit of access?**
- Admins only (`GET /admin/audit`). Example: Ines investigates a complaint.
- Admins, and the run's owner for their own runs. Example: Lena sees "Marc read your run on 2 Dec" in the Sharing panel. (Claude's suggestion.)
- Admins, the owner, and a notification to the owner at the first access of each grant. Example: Lena gets "Marc opened your run".

**Q7. How is every access recorded?**
- Every request. Example: one row per log poll; complete but large.
- Windowed: one row per person, run and basis per 15 minutes, with a count. Example: "Marc, run X, logs and files, 214 requests". (Claude's suggestion.)
- First access plus each file-content read. Example: "Marc opened run X; read `samplesheet.csv`".

**Q8. Which levels exist, and where?**
- Instance roles `user` and `admin`, plus the group role `tutor` and per-run grants. Example: Marc is a `user` with the tutor role in one group. (Fewest changes.)
- A third instance role `support`, plus `tutor` and grants. Example: the core facility's staff hold `support`: they appear in every "Ask for help" picker and see the runs list metadata of the groups that granted them.
- Three levels in Admin matching Thomas's wording (end user, bioinformatics/support, IT/sysadmin), with `tutor` as a group-scoped form of the middle one. Example: Admin → Users shows one "Level" column, and a group page shows who tutors it.

**Q9. May a helper act, or only read?**
- Read only. Example: Marc tells Lena to raise the memory; she resumes the run herself.
- Read, plus cancel and resume on a granted run. Example: Marc resumes the run with more memory while Lena is away; the audit shows him as the actor.
- Full help: edit the run's config and relaunch as the owner. Example: Marc relaunches with a fixed config under Lena's name. (Crosses the 2026-11-29 rule that a run's write is the owner's alone, and acts on the cluster under her UNIX account.)

**Q10. Projects.**
- Not now; groups and grants only. Example: Lena shares with *Weber lab* and asks Marc for a week.
- Grants designed for projects, projects built later. Example: next quarter "*Genomics support* is viewer of project *Cohort-2026*". (Claude's suggestion.)
- Projects now, as in depictio. Example: every run lives in a project; support is a project role.

## 11. Next step

Thomas answers Q1 to Q10, then T9 step 2 draws one comparison board from the existing Admin (Users, Groups) and Run pages, with the depictio reference panel, for "Ask for help" and granting access, the levels in Admin, and what a support viewer sees on someone else's run. Only after that do spec edits (`authentication-and-access.md`, `api-and-data-model.md` §6, a decision log entry) and a build lot follow.

## 12. Thomas's answers (2026-12-09)

Thomas answered the open questions of §10 on 2026-12-09. His line: "simple pour démarrer", for the concept and the UI.

- **Q1, model: B.** A permanent tutor only. No "Ask for help" to start with, so Q3 and board option 1 fall away.
- **Q2, the tutor's reach.** The tutor reads every run of the group's members, not only the runs shared with the group.
- **Q4, what read covers.** Everything the run routes serve: metadata, logs, the work directory and results.
- **Q5, IT, and Q6–Q7, audit: to rediscuss.** Keep the simplest form for now. Today's rule stays: an admin does not read private runs. The audit keeps the existing insert-only log, with no new view.
- **Q8, levels.** The instance roles stay `user` and `admin`, and `tutor` is added as a group role.
- **Q9, acting.** The tutor has read only, with one exception being evaluated: duplicating someone's run under the tutor's own UNIX account, as a new run the tutor owns. Thomas asked "dupliquer sous son uname ?". This is still to be evaluated.
- **Q10, projects.** Grants are shaped so projects can come later. Projects themselves are not built now.
- **Board.** Simplify the UI and the concept before the build. The comparison board `AccessLevels.dc.html` stays as the record of the options. A reduced board comes first: a Tutor role in Groups › Members, and a read-only banner on someone else's run.

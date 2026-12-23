# T9 · Access levels: a group tutor, read only

!!! info "2026-12-17 · `autopilot/integration` · tutor role and its admin route built; 2026-12-22: an instance admin reads every run"

This is [next-wave T9](../playbooks/next-wave.md): a tutor, a support person or an IT admin who can watch and help debug someone else's run. What was still open is settled in the [roles note](../research/roles-t9-2026-12-17.md), which picks up [access levels](../research/access-levels-2026-12-09.md) and the [decision log](../decisions/log.md); the built half adds one line to the [API spec](../specs/api-and-data-model.md).

## What changed

- **Tutor, decided 2026-12-09.** A permanent `tutor` role per group, which reads every run of the group's members: metadata, logs, the work directory and results. Read only; there is no "Ask for help" to start with; duplicating a run under the tutor's own UNIX account is to be evaluated. Grants stay shaped for projects later.
- **What lot `G6-ME-GROUP-ROLES` built.** Migration `0024_group_tutor_role.py` adds `tutor` to `GROUP_MEMBER_ROLES` (`member`, `admin`, `tutor`); `authz.py` gives the principal `tutor_of` and the run `owner_groups`, `can(read)` accepts `tutor_of ∩ owner_groups`, and `visible_runs()` lists the members' runs; `GET /me` groups now carry `role`.
- **Admin route for a member's role, built 2026-12-17.** `PUT /admin/groups/{gid}/members/{pid}` takes an optional body `{role}` (`member`, `admin`, `tutor`; default `member`; no body as before; a bad role answers `422`). The caller is an instance admin; a plain user gets `403`. A new member is inserted with the role and the audit `group.member_added` carries `role`; an existing member with a different role is updated and audited as `group.member_role_changed` `{member, from, to}`; the same role or no body means no write and no audit row.
- **Smoke step `role-tutor-seed`, added 2026-12-17.** Opt-in `SMOKE_SEED_TUTOR=1` (with `SMOKE_COOKIE_TUTOR`) adds the step `role-tutor-seed` before `role-tutor`. It finds a group holding A with `GET /admin/groups`, else creates it with `POST /admin/groups` named `smoke-tutor-seed`, then `PUT /admin/groups/{gid}/members/{tutor id}` with `{"role":"tutor"}`. On exit it puts the earlier role back, or DELETEs the membership, or DELETEs the group if the seed made it. Without the variable nothing changes.
- **Instance roles stay `user` and `admin`.** Since 2026-12-22 (inbox #205, option I3) an instance admin reads every run: lists, detail, logs, files and the stream, with no reason asked and no owner notice. A change to someone else's run answers `403`. The admin's notifications stay limited to their own runs, those shared with their groups and those of members they tutor. This replaces the rule of 2026-11-29 (`404`, "no role exception").
- **Read only, 404 outside.** A visible run answers `403` to a tutor's change (the smoke step tries a cancel); a run outside the tutor's groups answers `404`.

## Evidence

- Commit `40536a92` (G6-ME-GROUP-ROLES), "12 files changed, 211 insertions(+), 20 deletions(-)": the migration, `authz.py`, `api/me.py`, `models.py`, `stream.py`, `store/schema.py`, the smoke script, one spec line, and the tests `test_authz_matrix.py` and `test_me.py`.
- Spec line, added 2026-12-17 and marked "assumed — pending Thomas": `principal.groups[]` is `{id, name, role}`, `tutor` reads every run of the group's members and writes none; a visible run answers `403` to a change, a run outside the group `404`.
- Commit `e11ec8bc` (lot `G6-GROUP-MEMBER-ROLE-ROUTE`, 2026-12-17): the new test file `tests/api/test_admin_groups.py` covers the admin call (200), a plain user (403), a bad role (422), the audit row, an idempotent repeat, and no body. Result on the host: 47 passed (`admin_groups`, `me`, `authz_matrix`, `openapi`, `audit`, `run_shares`). The spec line is in [API spec §5.8](../specs/api-and-data-model.md); the OpenAPI snapshot was refreshed.
- Smoke dry run (nothing is called). Step 7 `role-tutor`: a group tutor reads a group member's run (200), cannot cancel it (403), gets 404 on a run outside the group. Step 8 `role-support`: reads A's run and its logs (200), cannot cancel it (403), is refused `/admin/users` (403). Step 9 `role-it`: an IT admin reads `/admin/audit` and `/admin/users` (200), cannot cancel A's run (403).
- Commit `36b43d96` (lot `G6-SMOKE-TUTOR-SEED`, 2026-12-17), `dev/smoke/dev-internal.sh` only: 59 insertions, 2 deletions. `bash -n` ok, `shellcheck -S warning` clean, dry-run lists `role-tutor-seed`. The step was run against a fake `curl` only, not against dev-internal.
- `role-tutor` runs only when `SMOKE_COOKIE_TUTOR` is set and `GET /me` reports a group where the session's role is tutor; else SKIP. The script now keys on the group role from `/me`, as the note recommended. No tutor session exists yet, but the smoke can now seed one itself with `SMOKE_SEED_TUTOR=1`; still not run against dev-internal.

## Next

- Decided 2026-12-22: support is a tutor in each group (option 1, nothing to build); IT is option I3, built. Duplicating a run as a tutor stays open.
- The smoke follows that model since 2026-12-23: `role-tutor` covers support (it now also reads the run's logs, 200, and is refused `/admin/users`, 403); IT is covered by the admin checks of `isolation` (now also `/admin/users` and `/admin/audit`, 200). The two role steps that always skipped, and their cookie variables, are gone, so the step numbers under Evidence are those of the earlier script.
- The script has **not** been run against dev-internal since this change (nor since the admin's read changed): it needs real sessions.

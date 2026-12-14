---
name: server-api-slice
description: Method for one small behaviour change in an existing Spectio API route (packages/spectio-server), with a test that proves it, in at most about 60 added lines. Use when a plan task says a route should answer or refuse something it does not yet, and the change fits in one or two existing modules.
---

# One small behaviour change in a Spectio API route

The result is a small diff: the route's module (and at most one helper module it already imports), one new test
in the existing test file for that route, and, only if the task says so, one spec row. Nothing is committed.

## Budget
- Aim for 20–50 added lines; stop and simplify above 60. A typical solution is about 55 lines including the test.
- Files you may change: the route's module, a module it already imports from `spectio_server/api/`, the route's
  existing test file under `packages/spectio-server/tests/api/`, and the spec row the task names. Never touch
  `openapi/`, migrations (`store/migrations`), `web/`, `models.py`, other tests or other specs.
- About 15–25 tool calls. Do not read whole large files: use `grep -n` and `sed -n 'A,Bp'`.
- **If the prompt lists files to read, read those and nothing else before your first edit.** Read only the named
  functions and tests in them (`grep -n <name>` then `sed -n`), not whole files. Leave the list only when a
  name you need is not defined in it, and then with one `grep -rn`.
- When the prompt lists files, at most one read (grep, sed, Read) per listed entry before your first edit; 12
  otherwise. A listed helper is there so that you do not search for it: read its named part once. You need
  three things only: the handler, the one pattern you will reuse, and the test file's helpers. Stop exploring once
  you have them; your first edit is the test (step 4).
- Line length and layout: never fix by hand. Run `ruff format <your changed .py files>` and
  `ruff check --fix <your changed .py files>` once, after the tests pass (add `--no-cache` to both).
- Never run a whole test directory (`tests/api` takes over 10 minutes and the session drops): only the test file
  of the route.

## Steps
1. **Find the route.** `grep -rn '"/<path fragment>' packages/spectio-server/src/spectio_server/api/` gives the
   `@router.<method>(...)` line; read the handler (`sed -n`), then every helper it calls that the task is about.
   Note what the handler already has in hand (`request`, the body, the resolved workflow, the engine).
2. **Find what already exists.** What you need is often done elsewhere for a sibling route: grep for the key
   words of the task (a field name, a JSON key such as `config_layers` or `sha`). Reuse what exists; do not copy
   a function's body.
   - Database reads: `from spectio_server.api.runs_read import read` then `with read(request) as conn:`, and
     SQLAlchemy Core on the tables of `spectio_server.store.schema` (`runs`, `workflow_versions`, `workflows`).
     The caller is `request.state.principal.id`; a run's owner column is `runs.c.owner_principal_id`, newest first
     by `runs.c.created_at.desc()`, `.limit(1)`, `.first()`.
   - A run's `environment` column is a dict: its `config_layers` list holds `{"id", "sha", ...}`; older runs may
     lack a key, so read with `(x or {}).get(...) or []`.
3. **Read the test file first.** `grep -n '^def \|^from\|^import\|^[A-Z_]* = ' <test file>` lists its helpers
   (e.g. `preview(...)`, `fake_nextflow(...)`) and constants (e.g. `RUNS`, `RESOLVED`). Read the 1–2 existing tests
   closest to the task (`sed -n`) and copy their fixtures (e.g. `authed_client`, `synthetic`) and setup lines
   exactly, including any `monkeypatch.setattr` a similar test needs.
4. **Write the test, then run it and see it fail** for the right reason (an assertion, not an import or fixture
   error): `pytest -q -p no:cacheprovider <test file> -k <name>`. One test, 10–25 lines, with a one-line docstring
   naming the behaviour. Prove both sides: the case that must not trigger and the case that must (e.g. no run yet
   → nothing flagged; same input → nothing; different input → exactly the expected item). To make a run in a test,
   `POST` to the runs route with the body shape the existing tests use and assert `201`.
5. **Make the change.** Smallest edit in the handler: compute the new value once, pass it where it is needed.
   Keep the module's style (type hints, `dict[str, Any]`, a short docstring on a new helper, a one-line comment
   citing the spec section where the code around does).
6. **Run the whole test file**, not just your test: `pytest -q -p no:cacheprovider <test file>`. Fix until it is
   all green. If an older test broke, your change altered existing behaviour: narrow it rather than edit that test.
7. **Spec row** (only if the task asks): change the few words that described the old behaviour, in place, one line.
8. **Format:** `ruff format --no-cache <changed .py files> && ruff check --no-cache --fix <changed .py files>`, then
   run the test file once more.
9. **Finish:** `git diff --stat` and `git status --short`. Check that only the allowed files changed, the added
   lines are within budget, and nothing is committed. Then stop and report in 3 lines: files, lines added,
   test result.

## Pitfalls
- Do not invent new endpoints, models, settings or migrations: the task is a behaviour change on an existing route.
- Do not refactor or reformat code you are not changing; do not add options "for later".
- A test that fails on a fixture or import error proves nothing: fix the setup first.
- Run tests only with the command above (no network, no cache directory); never `pip install`.

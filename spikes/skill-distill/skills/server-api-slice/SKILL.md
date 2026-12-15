---
name: server-api-slice
description: Method for one small behaviour change in one existing module of a Spectio package, an API route in packages/spectio-server or a runner module in packages/spectio, with a test that proves it, in at most about 60 added lines. Use when a plan task says a route or the runner should do, answer or refuse something it does not yet, and the change fits in one or two existing modules.
# Student skill for Refract (T16): copied into the student's workspace by refract-dispatch, kept off Claude's own list.
disable-model-invocation: true
---

# One small behaviour change in an existing Spectio module

The result is a small diff: the module the task names (and at most one helper module it already imports), one new test
in the existing test file for that module, and, only if the task says so, one spec row. Nothing is committed.
The task also names the package (`packages/spectio-server` for a route, `packages/spectio` for the runner) and gives the
test command: `cd` to that package, as the task says, and run pytest on the test file named there.

## Budget
- Aim for 20–50 added lines; stop and simplify above 60. A typical solution is about 55 lines including the test.
- Files you may change: the module the task names, a module it already imports from the same package, its existing test
  file (`packages/spectio-server/tests/api/` for a route, `packages/spectio/tests/` for the runner), and the spec row
  the task names. Never touch `openapi/`, migrations (`store/migrations`), `web/`, `models.py`, other tests or other specs.
- **Work in batches: 12–16 tool calls in all, at most 5 read calls before your first edit.** A good run is:
  1. **Read call 1 takes the whole list at once**, in one Bash call: every listed part, separated by `echo`
     headers. Use `grep -n -A<lines>` to print a named function or class with its body, `cat` for a test file
     under 300 lines, `grep -n -B2 -A6` for a spec row. Do not open listed files one by one with `Read`.
     Keep one call under about 500 lines of output (Bash cuts output above 30 KB); split into two calls if needed.
     ```bash
     cd packages/spectio-server; echo '== route'; grep -n -A60 'def <route>\|def <helper>' src/spectio_server/api/<module>.py
     echo '== tests'; cat tests/api/test_<module>.py; echo '== read'; grep -n -A25 'def read' src/spectio_server/api/runs_read.py
     echo '== tables'; grep -n -A40 '^runs = \|^workflows = ' src/spectio_server/store/schema.py; echo '== fixtures'; grep -n -A20 'def settings\|def writer' tests/conftest.py
     ```
  2. **Read call 2** takes what call 1 cut short (wider `sed -n 'A,Bp'` ranges), all of it in one call.
  3. **Read calls 3–5, only if needed.** Before each, write down every question you still have and answer all of
     them in that one call. A call that answers one question (a single `grep`) costs a turn for nothing; 
     earlier students spent 12–14 such calls and took twice Sonnet's turns for the same diff.
  4. **Then stop reading and write the test.** Anything still unknown shows up when the test runs.
  After the first edit, chain each edit with the command that checks it:
  - **test + run, one call:** add the test (a `python3` script that adds any import it needs and appends the
    test) `&& pytest -q -p no:cacheprovider <test file> -k <name> 2>&1 | tail -15`; it must fail on an assertion;
  - **source + spec row + run, one call:** one `python3` script for every replacement in the source (and the
    spec row, if the task asks), then `&& pytest -q -p no:cacheprovider <test file> 2>&1 | tail -15`:
    ```bash
    python3 - <<'EOF'
    p = "packages/spectio-server/src/spectio_server/api/x.py"; s = open(p).read()
    for old, new in [("old line 1\n", "new line 1\n"), ("old block 2\n", "new block 2\n")]:
        assert s.count(old) == 1, old
        s = s.replace(old, new)
    open(p, "w").write(s)
    EOF
    ```
  - if it fails: one `-x -vv 2>&1 | tail -40` call, then one fix call that re-runs the file;
  - **ruff + re-test, one call** (step 8), and **one finishing call**: `git diff --stat; git status --short`.
- Do not read whole large source files (over 300 lines): use `grep -n` and `sed -n 'A,Bp'`.
- **A test that runs an external program (a stub `apptainer`, a fake engine).** Look in the test file's read for a stub that
  exists (a script held in a string, written to a `bin` folder and put first on `PATH`): reuse its pattern and its helpers.
  A stub that fails its first call and then works counts its calls in a file named by an environment variable the test sets
  (`monkeypatch.setenv`), and tests that call the code with such a stub set any delay variable the task names to `0`.
  Write the stub and the test in **one** edit of the test file (a helper and the test that uses it go together), with one
  image only: with two, the stub's first failure hits the first image and the second one is pulled by the same stub, which
  confuses your assertions. Do not try the stub by hand in `/tmp`: a test that fails is run once with `-x -vv` and fixed.
- **If the prompt lists files to read, read those and nothing else before your first edit.** Read only the named
  functions and tests in them (`grep -n -A<lines> <name>`, all in read call 1), not whole files. Leave the list only when a
  name you need is not defined in it, and then with one `grep -rn`.
- When the prompt lists files, read call 1 takes all the listed parts (see above). A listed helper is
  there so that you do not search for it. You need
  three things only: the handler, the one pattern you will reuse, and the test file's helpers. Stop exploring once
  you have them; your first edit is the test (step 4).
- **Keep every `# noqa: ...` comment** on a line you rewrite (for example the `# noqa: S603` after a `subprocess.run(`): move
  it with the call. A new `subprocess.run(` of your own needs the same comment.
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
3. **Read the test file in read call 1.** `cat` it when under 300 lines, otherwise `grep -n '^def \|^from\|^import\|^[A-Z_]* = ' <test file>` lists its helpers
   (e.g. `preview(...)`, `fake_nextflow(...)`) and constants (e.g. `RUNS`, `RESOLVED`). Read the 1–2 existing tests
   closest to the task (`sed -n`, in the same call) and copy their fixtures (e.g. `authed_client`, `synthetic`) and setup lines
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
   all green. When a test fails, run it once with `-x -vv 2>&1 | tail -40`, read the whole assertion, then fix
   every cause you see in one edit. Do not write debug scripts or re-run without a change in between. If an older test broke, your change altered existing behaviour: narrow it rather than edit that test.
7. **Spec row** (only if the task asks): change the few words that described the old behaviour, in place, one line.
8. **Format and re-test in one call:** `ruff format --no-cache <files> && ruff check --no-cache --fix <files> &&
   pytest -q -p no:cacheprovider <test file>`.
9. **Finish:** `git diff --stat` and `git status --short`. Check that only the allowed files changed, the added
   lines are within budget, and nothing is committed. Then stop and report in 3 lines: files, lines added,
   test result.

## Pitfalls
- Do not invent new endpoints, models, settings or migrations: the task is a behaviour change on an existing route.
- Do not refactor or reformat code you are not changing; do not add options "for later".
- A test that fails on a fixture or import error proves nothing: fix the setup first.
- Run tests only with the command above (no network, no cache directory); never `pip install`.

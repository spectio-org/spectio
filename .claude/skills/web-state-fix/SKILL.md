---
name: web-state-fix
description: Method for one small fix of a state or behaviour in Spectio's web client (web/src, React + TypeScript), such as an error state with Retry, a link target, a card or option shown only when the data says so, with a vitest test that proves it, in at most about 60 added lines. Not for layout, styling or design.
# Student skill for Refract (T16): copied into the student's workspace by refract-dispatch, kept off Claude's own list.
disable-model-invocation: true
---

# One small state or behaviour fix in Spectio's web client

The result is a small diff: one or two components under `web/src/`, their existing test file, and, when the task adds
a field, the type in `web/src/api.ts` and the fixtures that build it. Nothing is committed.

## Out of scope
Layout, styling, CSS, spacing, colours, typography, new components for looks, and the design canon. Reuse the
elements and class names the file already uses for the same thing (an alert, a back link, a button). If the task
seems to need a new look, do the behaviour with existing elements and say so in the report.

## Budget
- Aim for 20–50 added lines, test included; stop and simplify above 60.
- Files you may change: the components the task names, their test file, `web/src/api.ts` and `web/src/testing.tsx`
  (only to add a field the task names), and a test file the task names. Never touch CSS, `package.json`, the
  lockfile, `vite.config.ts`, the server or the specs.
- **Work in batches: 10–14 tool calls in all, at most 3 read calls before your first edit.** Earlier students
  spent 6–9 extra reads on routes, types and other test files and took twice Sonnet's turns for the same diff.
  The prompt's list is the map: no `ls`, no search outside it. The sibling the task names (another page that
  already does it) shows every import, prop and search field you need: copy from it, do not trace where they come from.
  1. **Read call 1 is a map of the whole list**, in one Bash call with `echo` headers:
     - a file over 300 lines (components here are 500–1300 lines): **one `grep -n` per file with every name and
       keyword of the task** (the named functions and consts, the field, the strings, the state names), single
       lines, no `-A`. It gives the line numbers of everything you will need;
     - a short part of a small file (an interface, a const, a fixture): `grep -n -A<lines>` it whole;
     - a test file under 300 lines: `cat` it; a longer one goes in the map like a component.
     ```bash
     cd web/src; echo '== folder page map'; grep -n 'export function ResultsBrowser\|function BackToTask\|useState\|useEffect\|setError\|missing\|role="alert"' runs/ResultsBrowser.tsx
     echo '== file page map'; grep -n 'function Problem\|function Note\|BackToTask\|sp-report-back\|409\|503' runs/FilePreview.tsx; echo '== tests'; cat runs/Workdir.test.tsx
     ```
  2. **Read call 2 cuts every range you need from the map, in one call:** `sed -n '389,460p' runs/ResultsBrowser.tsx;
     sed -n '50,78p;490,510p' runs/FilePreview.tsx` (the handler, the JSX of each state, the test helpers and
     the 1–2 closest tests). Take ranges a little wide rather than coming back for more.
  3. **Read call 3, only if needed.** Write down every open question first and answer all of them in that one call.
  4. **Then stop reading: your next call writes the test.** A type, an import or a route you are unsure of shows up
     when `vitest` or `tsc` runs; fix it then.
- After the first edit, chain each edit with the command that checks it (from `web/`):
  - **test + run, one call:** a `python3` script that adds any import and inserts the test, `&& npx vitest run
    <test file> 2>&1 | tail -60`; it must fail on an assertion, not on an import or a typo. Always read results
    with `2>&1 | tail -60`: a narrower `grep` hides the assertion and costs a second run;
  - **source + run, one call:** one `python3` script with every replacement (below), then `&& npx vitest run
    <test files> 2>&1 | tail -30`;
  - **types, one call:** `npx tsc --noEmit 2>&1 | head -20` once the tests pass (and after any type change);
    never finish on `tsc` alone: the task's test files must have run green after your last source edit;
  - **one finishing call:** `cd .. && git diff --stat; git status --short`.
  ```bash
  python3 - <<'EOF'
  p = "web/src/runs/X.tsx"; s = open(p).read()
  for old, new in [("old line 1\n", "new line 1\n"), ("old block 2\n", "new block 2\n")]:
      assert s.count(old) == 1, old
      s = s.replace(old, new)
  open(p, "w").write(s)
  EOF
  ```
- Run only the test files the prompt names, never the whole suite (`npx vitest run` with no file) or a sibling's
  test file. Other files can fail under load (parallel runs, 1 s waits) for reasons that are not yours: do not
  investigate them, and never `git stash`.

## Steps
1. **Find the state.** In the component, find the `useState` and the `useEffect` that read the data, the `.catch`
   that sets the error, and the JSX that renders each state (`loading`, `missing`, `error`, the data). Note what the
   effect depends on: re-reading means adding a counter to its dependency list (`const [reads, setReads] =
   useState(0)`, `onClick={() => setReads((r) => r + 1)}`).
2. **Find the pattern that already exists.** The task usually names a sibling that already does it (another page's
   error with Retry, another back link). Reuse its wording, elements and class names; import it if it is exported,
   otherwise copy the few JSX lines, not a whole function. Errors are `ApiError` (`web/src/api.ts`): `e.status` is
   the HTTP status, `e.message` the server's `detail`.
3. **Read the test helpers in read call 1.** From `../testing`: `serve({ "<path prefix>": body | (url) =>
   Response })` mocks `fetch` (longest matching prefix wins; unknown paths answer 404) and returns the mock;
   `json(status, body)` builds a response (an error body is `{ title, detail }`); `app(path)` renders the whole app
   at a URL; `fetched(mock)` lists the URLs asked for. A test file often wraps `serve` in its own helper (`work`,
   `detail`): use that one. To answer an error then success: `let calls = 0; ... () => (++calls === 1 ?
   json(503, {...}) : json(200, BODY))`.
4. **Write the test, then run it and see it fail.** One `test(...)` (or `test.each` for two statuses), 10–25 lines,
   named after the behaviour. Query as a user sees the page: `await screen.findByRole("alert")`, `within(el).getByText(
   "...")`, `getByRole("button", { name: "Retry" })`, `getByRole("link", { name: "..." })`, `getByRole("radio", {
   name })`, `queryByRole(...)` + `toBeNull()` for what must be absent. Click with `fireEvent.click` or `await
   userEvent.click`, as the file already does. For a link, check its `href` path and query (the file may have
   `pathOf` and `query` helpers). Prove both sides: the case that must show it and the case that must not, and,
   when the task says a request is not made, `expect(fetched(mock).some((u) => u.includes("..."))).toBe(false)`.
5. **Make the change.** The smallest edit: compute the value once (`const errs = run.x.includes("y")`), use it
   where the old condition was. Keep the file's style: a short `/** */` on a new helper, the task's id in a comment
   where the code around does.
6. **A new field on an API type** (`interface X` in `api.ts`): add it with a one-line comment, then add it to every
   fixture that builds that type (`DETAIL` in `testing.tsx`, a `satisfies X` sample in `api.test.ts`), or `tsc`
   fails. Run that test file too.
7. **Run the task's test files and `tsc`.** All green. When a test fails, read the whole message once (`2>&1 | tail
   -60`), then fix every cause in one edit. If an older test broke, your change altered existing behaviour: narrow
   it rather than edit that test.
8. **Finish:** `git diff --stat` and `git status --short`: only allowed files, within budget, nothing committed.
   Report in 3 lines: files, lines added, test and tsc results.

## Pitfalls
- **A link's `to`, `params` and `search`: copy them from the sibling link the task names** and let `tsc` check
  them. Do not read `routes.tsx`, sort or search types, or other route files to find out what they accept: earlier
  students spent 4–5 turns there and changed nothing because of it. Never `ls`: the prompt names the files.
- No `any`, `as any`, `@ts-ignore`, `test.only`/`.skip` or `console.log` in what you add.
- Do not refactor or reformat code you are not changing; do not add props "for later".
- `getByText` needs the exact text: copy the task's strings character for character (quotes, full stops).
- `npm install` is not possible (no network); the dependencies are already in `web/node_modules`.

You work in the Spectio repository (`web/` is the React + TypeScript client, tested with vitest and Testing Library). Task (a crash reported on 2026-11-30, "Cannot read properties of null (reading 'state')" on a page, which blanked the whole app):

1. **A page that throws keeps the shell and says why.** Add `export function RouteError({ error, reset }: ErrorComponentProps)` to `web/src/routes.tsx` and make it the router's default error component for every route. It renders the app's existing error panel (`ErrorPanel` of `web/src/shell/States`; its Retry button reloads the page) with the text `This page failed: <the error's message>`, and below the panel a collapsible element whose summary is "Details for a bug report" and whose body is the error's stack, when it has one. A thrown value that is not an `Error` reads as `new Error(String(value))`.
2. **The runs list survives a null row.** When `GET /api/v1/runs` answers `{ items: [null], next_cursor: null }`, the Runs page still shows its heading ("Runs …") and no "This page failed" text: the grid's cell renderers get no run for that row and draw nothing.

This is a fix of behaviour and state only. Do not change layout, styling, CSS classes, spacing or the design: reuse the existing error panel as it is. Layout and design are out of scope.

Files to read (read these, and only the named parts, before your first edit):
- `web/src/routes.tsx`: the imports at the top, `function NotFoundRoute` and the end of the file (`createAppRouter`, `router`).
- `web/src/shell/States.tsx`: `export function ErrorPanel` (its props and what it renders).
- `web/src/runs/RunsPage.tsx`: `const COLUMNS` (its `cellRenderer`s) and the line in `export function RunsPage` that reads `location.state`.
- `web/src/shell/shell.test.tsx`: the imports, `VERSION`, `function app` or the helper that renders a route, and the last tests.

Add tests that prove both items, at the end of `web/src/shell/shell.test.tsx`: one renders `RouteError` with an error and checks the alert text and the "Details for a bug report" element; one serves a runs list `{ items: [null], next_cursor: null }` and checks the page. In `web/`, run `npx vitest run src/shell/shell.test.tsx` and `npx tsc --noEmit` (dependencies are installed; there is no network). Keep the change small and in the style of the code around it. Do not commit.

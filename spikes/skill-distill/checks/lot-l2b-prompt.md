You work in the Spectio repository (`web/` is the React + TypeScript client, tested with vitest and Testing Library). Task (FU-P3-124):

A run's head under tmux writes `head.out` but no `head.err`. Today the run page still asks for `head.err` and shows an empty "Head errors" card. The server now says which head logs exist: `RunDetail` carries `head_logs`, an array of `"head-out"` and/or `"head-err"` (see `RunDetail` in `packages/spectio-server/openapi/0.0.1.json`). Make the client follow it:

1. Add `head_logs` to the client's `RunDetail` type, and to the test fixtures that build a `RunDetail` (`DETAIL` in `web/src/testing.tsx`, the `RunDetail` sample in `web/src/api.test.ts`) with both logs.
2. **Summary aside.** A failed run tails the head errors ("Head errors · last lines") only when `head_logs` includes `"head-err"`. Otherwise it tails the engine log ("Engine log · last lines"), as a run that did not fail does.
3. **Logs tab.** The log choice offers "Head errors" only when `head_logs` includes `"head-err"`. A link that asks for `source=head-err` on a run without it shows the engine log instead. In neither case is `source=head-err` requested from the server.

This is a fix of behaviour and state only. Do not change layout, styling, CSS classes, spacing or the design. Layout and design are out of scope.

Files to read (read these, and only the named parts, before your first edit):
- `web/src/api.ts`: `export interface RunDetail` and the `LogSource` type.
- `web/src/runs/RunDetailPage.tsx`: `const LOGS`, `function SummaryAside` (the `failed` choice of card and tail), `function LogsPanel` (its `source` prop and the `SegmentedControl` of logs).
- `web/src/runs/RunDetailPage.test.tsx`: the imports from `../testing` (`app`, `fetched`), the helpers at the top (`ID`, `URL_`, `function detail`), and the existing tests about the "Head errors · last lines" region and the Logs tab (grep `Head errors`).
- `web/src/testing.tsx`: `export const DETAIL`; `web/src/api.test.ts`: the `RunDetail` sample (grep `satisfies RunDetail`).

Add tests that prove items 2 and 3 in `web/src/runs/RunDetailPage.test.tsx`, next to the existing ones. In `web/`, run `npx vitest run src/runs/RunDetailPage.test.tsx src/api.test.ts` and `npx tsc --noEmit` (dependencies are installed; there is no network). Keep the change small and in the style of the code around it. Do not commit.

You work in the Spectio repository (`web/` is the React + TypeScript client, tested with vitest and Testing Library). Task (FU-P3-108b, from the review of the Environments and Launch pages), three findings about focus and wording:

1. **Environments: focus follows the page.** Opening Edit (link "Edit <name>"), New ("New environment") or Duplicate moves focus to the page's heading (the level-1 heading, once the page has loaded the environment it edits). Cancel returns to the list with focus on the link that opened the form (its accessible name: "Edit <name>", "New environment", "Duplicate <name>"). Save keeps its behaviour (the list says "Saved <name>").
2. **Launch: a "Fill the required field" link focuses its field.** In the "Before Launch" list, the link "Fill the required field: input" for a field inside a folded group opens the group and moves focus to the field (the text box named "input …"), and scrolls it into view with `scrollIntoView`. Today the group opens but the focus is lost, because the field is not rendered yet when the link is followed.
3. **Launch: the Engine head reads the same in both places.** Before an engine is chosen, the "Engine head" entry shows "Not chosen yet" in "Where it runs" and in the summary (today the summary shows a computed line).

This is a fix of behaviour and state only. Do not change layout, styling, CSS classes, spacing or the design. Layout and design are out of scope.

Files to read (read these, and only the named parts, before your first edit):
- `web/src/environments/EnvironmentsPage.tsx`: the top of the file (`let next`, `focusHeading`), `export function EnvironmentsPage` (the `useEffect` that reads `next`) and `export function EnvironmentPage` (its `toList`, `onCancel`, the heading).
- `web/src/shell/PageHead.tsx`: the page title element.
- `web/src/launch/LaunchPage.tsx`: `function focusField` and the `Engine head` entry of the summary (`headLine`).
- `web/src/environments/EnvironmentsPage.test.tsx`: the imports, `serve`, `SLURM`, `MINE`, `BUILTINS`, `list`, `API`, and the last tests.
- `web/src/launch/LaunchPage.test.tsx`: the imports, `page`, `load`, `NF_CORE`, `toggle`, `before` and the last tests.

Add tests that prove the three items, at the end of `web/src/environments/EnvironmentsPage.test.tsx` and `web/src/launch/LaunchPage.test.tsx`. In `web/`, run `npx vitest run src/environments/EnvironmentsPage.test.tsx src/launch/LaunchPage.test.tsx` and `npx tsc --noEmit` (dependencies are installed; there is no network). Keep the change small and in the style of the code around it. Do not commit.

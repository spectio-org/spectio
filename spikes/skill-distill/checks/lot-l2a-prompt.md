You work in the Spectio repository (`web/` is the React + TypeScript client, tested with vitest and Testing Library). Task, two findings from the review of the work-directory pages (a job's work directory: `/runs/$id/workdir?task=…&attempt=…` lists a folder, `/runs/$id/workdir/file?…&path=…` shows one file):

1. **The folder page refuses in words, with Retry.** When the folder listing fails with **409**, the page shows an alert (an element with `role="alert"`, as the page's other errors are) titled "The run's directory is not reachable" with the error's message under it; with **503**, "Spectio cannot read the cluster's files right now" with "The file system does not answer. Nothing was lost; try again in a moment.". Both carry a **Retry** button that reads the folder again; on success the listing appears. Other errors keep today's behaviour. The file page already does exactly this: reuse its wording and pattern.
2. **The file page links back to its folder.** On a work-directory file page, the back link (today it goes to the task sheet) goes to the folder page of the file's folder, carrying the page's `sort` and `q`, `focus` = the file's name, and `task` and `attempt`. Its text is the folder's name, or "work directory" for a file at the root. The results file page already links back to its folder this way.

This is a fix of behaviour and state only. Do not change layout, styling, CSS classes, spacing or the design: reuse the elements and classes the file already uses for the same thing. Layout and design are out of scope.

Files to read (read these, and only the named parts, before your first edit):
- `web/src/runs/ResultsBrowser.tsx`: `export function ResultsBrowser` (the folder page: its read, `error` and `missing` states, the back link), `function BackToTask`, `export function BackToRun`.
- `web/src/runs/FilePreview.tsx`: `function Problem` and `function Note` (the 409/503 wording and Retry), and `export function FilePreview` (the back links of the file page, results and work directory).
- `web/src/runs/Workdir.test.tsx`: the imports from `../testing` (`app`, `json`), the helpers at the top (`work`, `query`, `pathOf`, the constants `ID`, `API`, `NAME`, `ROOT_LISTING`) and the tests "the folder page: …" and "the file page of an HTML file: …".

Add tests that prove both behaviours, in `web/src/runs/Workdir.test.tsx`, next to the existing ones. In `web/`, run `npx vitest run src/runs/Workdir.test.tsx` and `npx tsc --noEmit` (dependencies are installed; there is no network). Keep the change small and in the style of the code around it. Do not commit.

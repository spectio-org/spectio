You work in the Spectio repository (`web/` is the React + TypeScript client, tested with vitest and Testing Library). Task (a crash reported on 2026-11-30):

In central mode the catalog is a table, not a file, so the server answers `GET /api/v1/catalog` with `file: null` (`{ items: [...], file: null }`; P4 plan §0). The client assumes a file: opening the Catalog page or the Launch page crashes with "Cannot read properties of null (reading 'state')". Make both read a catalog with no file:

1. The client's `CatalogList` type says `file` may be `null`.
2. **Catalog page.** With `file: null` it lists its entries as with a healthy file (the entry's heading is on the page), shows no file note and no "Saved in <path>" line, and the page does not crash. With a file, nothing changes.
3. **Launch page.** With `file: null` it reads the catalog as a healthy one: its "Manage catalog" button is there and the page does not crash. With a file, nothing changes.

This is a fix of behaviour and state only. Do not change layout, styling, CSS classes, spacing or the design. Layout and design are out of scope.

Files to read (read these, and only the named parts, before your first edit):
- `web/src/api.ts`: `export interface CatalogList`.
- `web/src/catalog/CatalogList.tsx`: `export const waitsFor` and `export function CatalogList` (where it reads the file's state and path).
- `web/src/launch/CatalogPicker.tsx`: `export function CatalogPicker` (the choice of its body by the file's state).
- `web/src/catalog/CatalogPage.test.tsx`: the imports from `../testing`, the helpers at the top (`API`, `ITEMS`, how `serve` answers the list) and the last test.
- `web/src/launch/LaunchCatalog.test.tsx`: the imports, `API`, `RNASEQ`, `LIVER`, `serve` and the last test.

Add tests that prove items 2 and 3: one in `web/src/catalog/CatalogPage.test.tsx` and one in `web/src/launch/LaunchCatalog.test.tsx`, each at the end of its file. In `web/`, run `npx vitest run src/catalog/CatalogPage.test.tsx src/launch/LaunchCatalog.test.tsx` and `npx tsc --noEmit` (dependencies are installed; there is no network). Keep the change small and in the style of the code around it. Do not commit.

# depictio UI parts worth reusing in Spectio (2026-11-30)

Thomas asked on 2026-11-30 to reuse depictio's React code where Spectio still looks unfinished. depictio is MIT-licensed, by the same author. We **copy and adapt**; there is no shared package yet (issue #365). Every ported file starts with `// Adapted from depictio <path> (MIT, same author)`.

**Source.** depictio's viewer is `depictio/viewer/src` in the depictio repository, read on 2026-11-30.
- It uses Mantine ^7.14 and React 18.3. Spectio uses Mantine 7.17.
- It has no router: each page is its own HTML entry.

**Porting cost, every time:**
- rewire the data calls from `depictio-react-core` to `web/src/api.ts`;
- remap the `@iconify/react` and `lucide-react` icons to Spectio's `Icon`, because the `icons.tsx` lint rejects anything else;
- drop the glass theme (`useGlassPages`, `STROKE`).

## 1. Ported on 2026-11-30

| depictio | Spectio | Notes |
|---|---|---|
| `chrome/ProfileBadge.tsx`, `chrome/account/*`, `chrome/ServerStatusBadge.tsx`, `server/ServerInfoPopover`, `chrome/ThemeToggle.tsx` | `web/src/shell/account/` | the sidebar footer |
| `profile/ProfileApp.tsx` (the profile card only) | `web/src/profile/ProfilePage.tsx` | the "Your account" card |
| `admin/AdminTable.tsx`, `components/SortHeader.tsx`, `components/TableDisplayMenu.tsx`, `lib/useTableColumns.ts` | `web/src/shell/table/` | Mantine `Table`, no AG Grid |
| `admin/{CreateUserModal,DeleteUserModal,BulkDeleteModal,Facts}.tsx`, `groups/CreateGroupModal.tsx` | `web/src/admin/` | replace the ad-hoc `Confirm` |
| `auth/AuthCard`, `auth/components/SignInProviders.tsx`, `auth/ssoErrors.ts`, `auth/styles/auth.css` | `auth/static/link.{html,js,css}` | static, no React |

## 2. Worth porting next

| depictio | Port cost | Where it helps Spectio |
|---|---|---|
| `@mantine/notifications` (`notifications.show`), used everywhere in depictio | low: one package, one provider | toasts after launch, cancel, share, admin actions, instead of inline status lines |
| `cli-agents/DisplayTokenModal.tsx` | medium: needs `@mantine/code-highlight` and `js-yaml` | runner registration: show the ready-made runner config once (P4 lot 3) |
| `monitoring/{primitives.tsx,usePolling.ts,format.ts}` | low: generic polling UI | Admin › Runners health, the SLURM queue panel (T3) |
| `hooks/useFolderDropzone.ts`, `components/UnstyledDropZone.tsx` | low | catalog import, samplesheet upload on Launch |
| `coach/*` (store, `CoachCard`, `CoachHost`, `TourButton`) | medium: zustand, and the chapters must be rewritten | onboarding for a first run (T3, later) |
| `about/AboutApp.tsx` | low: mostly static | the About page (T3 batch 3) |
| `chrome/UpdateDot.tsx`, `useUpdateNotice` | low, but needs a server version feed | "new version" dot on the server badge |
| `changes/ChangesSincePref` | medium | "what changed since your last visit" on Home |

## 3. Not worth porting
- **`chrome/Sidebar.tsx` (44K):** the dashboard-tab sidebar, too coupled to depictio's dashboards.
- **`Header.tsx`** and **`NotificationsBell.tsx`:** Spectio already has `shell/TopBar.tsx` and `shell/NotificationsBell.tsx`.
- **Empty, error and loading states:** Spectio's `shell/States.tsx` already covers them.
- **AG Grid group workspace (`groups/GroupsWorkspace.tsx`):** too heavy for a list of groups.

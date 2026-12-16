# Canvas tools

- **`render.js`.** Renders a canvas board to PNG with Playwright, resolving `dc-import`, `sc-for` and `sc-if` the way the canvas host does.

  ```bash
  node tools/canvas/render.js <board.dc.html> <width> <height> <out.png> [css selectors to click before the shot]
  ```

  Example: `node tools/canvas/render.js design/ui-canvas/AdminTasks.dc.html 1440 1180 tasks.png`.

  It needs no `npm install` in the worktree: it takes `playwright` from `NODE_PATH`, else from `$SPECTIO_HOME/npm` (default `~/.local/share/spectio/npm`), where `dev/bootstrap.sh` installs the pinned version. On a machine where bootstrap has not run (it targets Linux), install only the package, once, from the repository root: `d=~/.local/share/spectio/npm; mkdir -p $d && cp dev/npm/package*.json $d && npm ci --prefix $d --ignore-scripts`. The browser is `$PLAYWRIGHT_CHROMIUM_EXECUTABLE` if set, else Playwright's own, else the newest cached `chromium_headless_shell-*`; nothing is downloaded at render time.

- **`collapsify.py`.** Turns section headers in a board into `<details>`/`<summary>` collapsibles.
- **`adminify.py`.** Moves an older Settings board onto the Administration layout: header, `AdminNav` and a "CLI equivalent" block.
- **`mu_*.py`.** Generators for the multi-user boards (projects, project detail, share dialog, users, service accounts). `mu_common.py` holds the shared data.

These are working tools from the design phase. Expect rough edges.

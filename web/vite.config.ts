/// <reference types="vitest/config" />
// The screens (P1 Task 19): `npm run build` writes web/dist, which `spectio serve` serves at `/`.
// No inline script in the build: the server's CSP allows scripts from its own origin only.
import { execSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** The short commit the web is built from, shown on About; "unknown" outside a git checkout. */
function commit(): string {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || "unknown";
  } catch {
    return "unknown";
  }
}

export default defineConfig({
  plugins: [react()],
  // about/build.ts reads them
  define: { __SPECTIO_COMMIT__: JSON.stringify(commit()), __SPECTIO_BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)) },
  build: { outDir: "dist", emptyOutDir: true, assetsInlineLimit: 0 },
  // the decoder worker (runs/imaging/pool.ts) is a file of /assets/; geotiff's decoders are dynamic imports
  worker: { format: "es" },
  test: { environment: "jsdom", globals: true, setupFiles: ["./src/test-setup.ts"], css: { include: [/runs\.css/] } },
});

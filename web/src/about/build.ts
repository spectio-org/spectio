// The commit and the date the web was built from, written in by Vite's `define` (vite.config.ts).
declare const __SPECTIO_COMMIT__: string;
declare const __SPECTIO_BUILD_DATE__: string;

export const BUILD = { commit: __SPECTIO_COMMIT__, date: __SPECTIO_BUILD_DATE__ };

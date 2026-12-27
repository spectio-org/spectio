// The light line icons of the lite boards (24 × 24 paths, round caps), in one place, drawn only
// through `Icon` (or `iconSvg`) at four sizes and one stroke (ui-audit D, UI-02); the lint test in
// icons.test.tsx rejects a path or a stroke anywhere else.

export const ICONS = {
  // shell (LiteSidebar, LiteTopbar)
  home: "M4 13h7V4H4z M13 20h7v-9h-7z M13 4h7v5h-7z M4 20h7v-5H4z",
  runs: "M5 4l14 8-14 8z",
  launch: "M12 3v12 M7 8l5-5 5 5 M5 21h14",
  chevronDown: "M6 9l6 6 6-6",
  chevronRight: "M9 6l6 6-6 6",
  chevronLeft: "M15 6l-6 6 6 6",
  arrowRight: "M5 12h14 M13 6l6 6-6 6",
  check: "M5 12l5 5 9-10",
  checkCheck: "M18 6L7 17l-5-5 M22 10l-7.5 7.5L13 16",
  cross: "M6 6l12 12 M18 6L6 18",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4",
  bell: "M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8 M10 20a2 2 0 0 0 4 0",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z M12 1v2 M12 21v2 M4.2 4.2l1.4 1.4 M18.4 18.4l1.4 1.4 M1 12h2 M21 12h2 M4.2 19.8l1.4-1.4 M18.4 5.6l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0",
  fold: "M4 5h16v14H4z M9 5v14 M16 10l-2 2 2 2",
  unfold: "M4 5h16v14H4z M9 5v14 M14 10l2 2-2 2",
  // run states (ui-spec §3.1): clock, play, flag, pause, slash; done and failed reuse check and cross
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2",
  play: "M7 5l12 7-12 7z",
  flag: "M5 21V4 M5 4h11l-2 4 2 4H5",
  pause: "M8 5v14 M16 5v14",
  slash: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M6 18L18 6",
  // table headers (AG Grid): sort arrows and the unsorted pair
  sortUp: "M12 19.5v-15 M6 10.5l6-6 6 6",
  sortDown: "M12 4.5v15 M6 13.5l6 6 6-6",
  sortBoth: "M7.5 9l4.5-4.5 4.5 4.5 M7.5 15l4.5 4.5 4.5-4.5",
  // sections (LiteHome, LiteRunDetail, LiteRunFailed)
  info: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M12 11v5 M12 8h.01",
  layers: "M12 3l9 5-9 5-9-5z M3 13l9 5 9-5",
  terminal: "M4 5h16v14H4z M7 9l3 3-3 3 M12 15h5",
  file: "M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h7",
  sliders: "M4 6h10 M18 6h2 M16 4v4 M4 12h4 M12 12h8 M10 10v4 M4 18h12 M18 16v4",
  folder: "M3 7h6l2 2h10v10H3z",
  alert: "M12 4l9 16H3z M12 10v4 M12 17h.01",
  list: "M9 6h11 M9 12h11 M9 18h11 M4.5 6h.01 M4.5 12h.01 M4.5 18h.01",
  power: "M12 3v8 M6.3 7.3a8 8 0 1 0 11.4 0",
  pulse: "M3 12h4l3-7 4 14 3-7h4",
  history: "M3 12a9 9 0 1 0 3-6.7 M3 4v5h5 M12 8v4l3 2",
  route: "M5 6a2 2 0 1 0 0 .01 M19 18a2 2 0 1 0 0 .01 M7 6h6a4 4 0 0 1 0 8h-2a4 4 0 0 0 0 8h6",
  server: "M4 5h16v5H4z M4 14h16v5H4z M8 7.5h.01 M8 16.5h.01",
  copy: "M9 9h11v11H9z M5 15H4V4h11v1",
  download: "M12 4v11 M7 10l5 5 5-5 M5 20h14",
  dna: "M7 3c0 6 10 6 10 12s-10 6-10 6 M17 3c0 6-10 6-10 12s10 6 10 6 M9 7h6 M9 17h6",
  scissors: "M6 9a3 3 0 1 0 0-.01 M6 18a3 3 0 1 0 0-.01 M8.5 7.5L20 18 M8.5 16.5L20 6",
  skip: "M5 5l8 7-8 7z M13 5l6 7-6 7",
  chart: "M4 20h16 M7 16v-5 M12 16V7 M17 16v-8",
  reload: "M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7",
  // Launch (LiteLaunch): the preview card and the schema groups the board draws
  fileCode: "M6 3h9l4 4v14H6z M14 3v5h5 M10 12l-2 2 2 2 M14 12l2 2-2 2",
  signpost: "M12 3v18 M5 6h11l3 3-3 3H5z",
  filter: "M4 5h16l-6 7v6l-4 2v-8z",
  tag: "M3 12V4h8l10 10-8 8z M7.5 7.5h.01",
  shield: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z M9 12l2 2 4-4",
  building: "M4 21V7l8-4 8 4v14 M9 21v-5h6v5 M8 10h.01 M12 10h.01 M16 10h.01",
  link: "M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5 M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5",
  externalLink: "M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6",
  catalog: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z M5 17a3 3 0 0 1 3-3h11 M9 8h6",
  group: "M9 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20a6.5 6.5 0 0 1 13 0 M16 5.5a3.5 3.5 0 0 1 0 7 M18 14a6.5 6.5 0 0 1 3.5 6",
  table: "M4 5h16v14H4z M4 10h16 M4 15h16 M10 5v14",
  braces: "M9 4c-2 0-2 2-2 4s-1 4-3 4c2 0 3 2 3 4s0 4 2 4 M15 4c2 0 2 2 2 4s1 4 3 4c-2 0-3 2-3 4s0 4-2 4",
  image: "M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15.5 9h.01",
  pin: "M12 17v5 M9 4h6 M10 4v6l-3 4v3h10v-3l-3-4V4",
  more: "M5 12h1 M11.5 12h1 M18 12h1",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v5 M14 11v5",
  // the log toolbar (UI-11) and the viewer controls of the file preview (UI-17)
  wrap: "M4 6h16 M4 12h13a3 3 0 0 1 0 6h-4 M15 16l-2 2 2 2 M4 18h5",
  follow: "M7 6l5 5 5-5 M7 13l5 5 5-5",
  toStart: "M5 4h14 M12 20V8 M7 13l5-5 5 5",
  toEnd: "M5 20h14 M12 4v12 M7 11l5 5 5-5",
  actualSize: "M4 5h16v14H4z M8 10l1-1v6 M14 10l1-1v6 M11.5 11h.01 M11.5 14h.01",
  zoomIn: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4 M8 11h6 M11 8v6",
  zoomOut: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4 M8 11h6",
  fit: "M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5",
  // Launch's "What to run" choice (#161)
  // the Results tab's report cards (board Proposal-Results-H): a timeline's bars, a DAG's nodes, a report page
  timeline: "M4 4v16 M7 7h7 M10 12h9 M8 17h6",
  dag: "M6 6a2 2 0 1 0 0-.01 M18 12a2 2 0 1 0 0-.01 M6 18a2 2 0 1 0 0-.01 M8 7l8 4 M8 17l8-4",
  report: "M6 3h9l4 4v14H6z M14 3v5h5 M9.5 17v-2 M12.5 17v-5 M15.5 17v-3",
  pipeline: "M3 4h6v5H3z M15 4h6v5h-6z M9 15h6v5H9z M6 9v2.5h12V9 M12 11.5V15",
  step: "M7 7h10v10H7z M10 12h4",
  // the workflow graph (#160, 0.0.2 behind graph_view); `fit` above is its full-screen glyph
  process: "M7 7h10v10H7z M10 3v4 M14 3v4 M10 17v4 M14 17v4 M3 10h4 M3 14h4 M17 10h4 M17 14h4",
  temp: "M7 3h10 M7 21h10 M8 3c0 5 8 5 8 9s-8 4-8 9 M16 3c0 5-8 5-8 9s8 4 8 9",
  conditional: "M6 3v12 M18 9a3 3 0 1 0 0-.01 M6 21a3 3 0 1 0 0-.01 M18 9c0 6-12 3-12 9",
  cached: "M3 5h18v4H3z M5 9v11h14V9 M10 13h4",
  minus: "M6 12h12",
  plus: "M12 6v12 M6 12h12",
  arrowUp: "M12 19V5 M5 12l7-7 7 7",
  arrowDown: "M12 5v14 M19 12l-7 7-7-7",
  channel: "M3 9h18v6H3z M8 9v6 M13 9v6 M18 9v6",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff: "M3 3l18 18 M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9 M6.6 6.6C3.9 8.4 2 12 2 12s4 7 10 7a9.6 9.6 0 0 0 5.4-1.6 M9.9 9.9a3 3 0 0 0 4.2 4.2",
  focus: "M12 3v3 M12 18v3 M3 12h3 M18 12h3 M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  fitBox: "M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5 M9 9h6v6H9z",
  warn: "M12 9v4 M12 17h.01 M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  compact: "M4 7h16 M4 12h10 M4 17h6 M17 14l3 3-3 3",
  binary: "M6 3h9l4 4v14H6z M14 3v5h5 M9 12v4 M12.5 12h1.5v4 M9 18h.01",
  cpu: "M7 7h10v10H7z M10 10h4v4h-4z M10 3v4 M14 3v4 M10 17v4 M14 17v4 M3 10h4 M3 14h4 M17 10h4 M17 14h4",
  memory: "M3 8h18v8H3z M7 8v8 M11 8v8 M15 8v8 M6 16v3 M18 16v3",
  // the admin tables' menus and dialogs
  lock: "M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4",
  userPlus: "M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M3 21a7 7 0 0 1 14 0 M19 8v6 M16 11h6",
  // Compute: the executors' pictograms (a cluster, one machine, Kubernetes' wheel), a GPU card, the
  // two software methods (Apptainer's box, Conda's flask), Edit's pencil and the default's star
  cluster: "M9 3h6v5H9z M3 16h6v5H3z M15 16h6v5h-6z M12 8v4 M6 16v-4h12v4",
  laptop: "M5 5h14v10H5z M2 19h20",
  helm: "M12 3l7.8 3.8 1.9 8.4-5.4 6.8H7.7l-5.4-6.8 1.9-8.4z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  gpu: "M3 6h18v10H3z M6 19h2 M11 19h2 M16 19h2 M12 14a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  box: "M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9",
  flask: "M9 3h6 M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3 M8 15h8",
  pencil: "M4 20h4L19 9l-4-4L4 16z M13 7l4 4",
  // Compute, re-picked from common practice: a server rack (SLURM, a cluster), a ship's wheel with
  // seven spokes (Kubernetes' helm); `laptop` stays for a local machine
  rack: "M4 3h16v5H4z M4 10h16v5H4z M4 17h16v4H4z M7.5 5.5h.01 M7.5 12.5h.01 M7.5 19h.01 M12 5.5h5 M12 12.5h5 M12 19h5",
  wheel: "M12 5.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13 M12 9.8L12 2 M13.7 10.6L19.8 5.8 M14.1 12.5L21.7 14.2 M13 14L16.3 21 M11 14L7.7 21 M9.9 12.5L2.3 14.2 M10.3 10.6L4.2 5.8",
  star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z",
  // About, "The name": a marked sector of sky (the templum), birds in flight, a go and a no-go
  sector: "M12 21L3 7a11 11 0 0 1 18 0z M2 21h20",
  birds: "M2 10c2-4 4-4 6 0 2-4 4-4 6 0 M10 19c2-4 4-4 6 0 2-4 4-4 6 0",
  goNoGo: "M2 13l4 4 6-8 M15 7l7 8 M22 7l-7 8",
  // Launchpad: where a pipeline lives (a GitHub repository, any other Git remote)
  github: "M9 19c-4.3 1.4-4.3-2.5-6-3 M15 22v-3.9a3.4 3.4 0 0 0-.9-2.6c3-.3 6.1-1.5 6.1-6.7A5.2 5.2 0 0 0 18.8 5 4.9 4.9 0 0 0 18.7 1.8S17.6 1.5 15 3.2a13 13 0 0 0-6 0C6.4 1.5 5.3 1.8 5.3 1.8A4.9 4.9 0 0 0 5.2 5 5.2 5.2 0 0 0 3.8 8.7c0 5.4 3.2 6.6 6.2 7a3.4 3.4 0 0 0-.9 2.6V22",
  gitBranch: "M6 3v12 M18 9a3 3 0 1 0 0-.01 M6 21a3 3 0 1 0 0-.01 M18 9c0 6-12 3-12 9",
} as const;

export type IconName = keyof typeof ICONS;

/** The four icon sizes (ui-audit D): inline with text and in buttons and menus 16, top bar, sidebar
 * and tab bar 20, a page head's tile 24; `mark` 12 only for the workflow graph's dense map badges
 * and chips (#160); `hero` 32 only for the big chips of a landing (Home's welcome). */
export const ICON_PX = { mark: 12, inline: 16, button: 16, nav: 20, sidebar: 25, tile: 24, hero: 32 } as const;
export type IconSize = keyof typeof ICON_PX;
const STROKE = 1.75;

/** A line icon. Decorative (`aria-hidden`) unless `label` names it, which makes it an image. */
export function Icon({ name, size = "inline", label }: { name: IconName; size?: IconSize; label?: string }) {
  const px = ICON_PX[size];
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  return (
    <svg
      className="sp-icon"
      width={px}
      height={px}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...a11y}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** The same icon as markup, for a host that takes HTML strings only (AG Grid's `icons`). */
export function iconSvg(name: IconName, size: IconSize = "inline", className = "sp-icon"): string {
  const px = ICON_PX[size];
  return `<svg class="${className}" width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
}

// nf-core groups name a Font Awesome icon (`fa_icon`); Spectio draws a few of them as its own line
// icons and every other one as the neutral sliders (UX-PAR-30). No icon font is loaded.
const GROUP_ICONS: Record<string, IconName> = {
  folder: "folder",
  "folder-open": "folder",
  "file-import": "file",
  dna: "dna",
  cut: "scissors",
  scissors: "scissors",
  "fast-forward": "skip",
  cog: "sliders",
  cogs: "sliders",
  wrench: "sliders",
  microchip: "server",
  server: "server",
  database: "server",
  terminal: "terminal",
  "chart-bar": "chart",
  filter: "filter",
  tag: "tag",
  tags: "tag",
  shield: "shield",
  "shield-alt": "shield",
  "user-shield": "shield",
  university: "building",
  building: "building",
  institution: "building",
  "map-signs": "signpost",
  "align-center": "signpost",
  download: "download",
  "file-download": "download",
  question: "info",
  "question-circle": "info",
  info: "info",
  "info-circle": "info",
  "exclamation-triangle": "alert",
  bug: "alert",
};

/** The line icon of a schema group's `fa_icon` ("fas fa-folder-open"), or the neutral one. */
export function groupIcon(faIcon: string | null): IconName {
  const name = faIcon?.match(/fa-([a-z-]+)\s*$/)?.[1];
  return (name && Object.hasOwn(GROUP_ICONS, name) && GROUP_ICONS[name]) || "sliders"; // SEC-P3PARB-02
}

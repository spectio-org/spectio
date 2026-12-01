import { useComputedColorScheme, useMantineColorScheme } from "@mantine/core";
import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { ServerVersion } from "../api";
import { Icon } from "../icons";
import type { PageCrumb } from "./crumb";
import { NotificationsBell } from "./NotificationsBell";
import { SearchDialog } from "./SearchDialog";

type To = "/" | "/runs" | "/launch" | "/compute" | "/catalog" | "/admin/users";
interface Crumb {
  label: string;
  to?: To;
}

const SECTIONS: Record<string, { label: string; to: To }> = {
  runs: { label: "Runs", to: "/runs" },
  launch: { label: "Launch", to: "/launch" },
  catalog: { label: "Catalog", to: "/catalog" },
  compute: { label: "Compute", to: "/compute" },
  admin: { label: "Administration", to: "/admin/users" },
};

const RUN_PAGES: Record<string, string> = { report: "Report", results: "Results", workdir: "Work directory" };

/** Home > section > item, from the path; every crumb but the last is a link. The URL's own text
 * is never shown (SEC-P3G4-02): an item reads `item`, the page's label (a run's name from the
 * API), else "Run" under /runs, else "Not found"; a run's report viewer ends with "Report", its
 * results browser with "Results", a work directory with "Work directory", and a file page below
 * either with `file`, the name `stat` answered (never the URL's `path`), "File" until then: the run
 * is named once (FU-P3-104, CR-P3FU104-01). */
/** Launch's steps, the last crumb below Launch: Home > Launch > Parameters. */
const LAUNCH_STEPS: Record<string, string> = { pipeline: "Pipeline", parameters: "Parameters", where: "Where & resources", review: "Review & launch" };

export function crumbsFor(pathname: string, item: string | null = null, file: string | null = null): Crumb[] {
  const crumbs: Crumb[] = [{ label: "Home", to: "/" }];
  let previous = "";
  const segments = pathname.split("/").filter(Boolean);
  for (const segment of segments) {
    // A profile's form lives below Compute: Home > Compute > Profiles > <profile>
    if (crumbs.length === 2 && crumbs[1]?.to === "/compute" && segment === "profiles" && segments.length > 2) {
      crumbs.push({ label: "Profiles", to: "/compute" });
      previous = segment;
      continue;
    }
    const tool =
      crumbs[1]?.to === "/launch"
        ? crumbs.length === 2 && Object.hasOwn(LAUNCH_STEPS, segment)
          ? LAUNCH_STEPS[segment]
          : undefined
        : crumbs[1]?.to !== "/runs"
        ? undefined
        : crumbs.length === 3 && Object.hasOwn(RUN_PAGES, segment)
          ? RUN_PAGES[segment]
          : crumbs.length === 4 && segment === "file"
            ? (file ?? "File")
            : undefined;
    crumbs.push((crumbs.length === 1 ? SECTIONS[segment] : undefined) ?? { label: tool ?? item ?? (previous === "runs" ? "Run" : "Not found") });
    previous = segment;
  }
  return crumbs.map((crumb, i) => (i === crumbs.length - 1 ? { label: crumb.label } : crumb));
}

function Breadcrumbs({ crumb }: { crumb: PageCrumb }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const crumbs = crumbsFor(pathname, crumb.item, crumb.file);
  return (
    <nav aria-label="Breadcrumb" className="sp-crumbs">
      <ol>
        {crumbs.map((crumb, i) => (
          <li key={i}>
            {i > 0 && <Icon name="chevronRight" />}
            {crumb.to ? (
              // exact: a section crumb above the page is never "current" (UX-PAR-06)
              <Link to={crumb.to} activeOptions={{ exact: true }}>
                {crumb.label}
              </Link>
            ) : (
              <span aria-current="page">{crumb.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** The official logo (docs/assets/brand/logo_light.svg): the emblem keeps its four brand colours,
 * the wordmark follows the theme's text colour through `currentColor` (#161, inbox Thomas). */
function Logo({ height }: { height: number }) {
  return (
    <svg width={Math.round(height * (130.09 / 31.65))} height={height} viewBox="0 0 130.09 31.65" aria-hidden="true" className="sp-logo">
      <g transform="translate(2.0 2.00) scale(0.22)">
        <path fill="#5A4FCF" d="M86.09 94.24L4.17 94.24A96 96 0 0 1 28.17 36.31Z" />
        <path fill="#8B5CF6" d="M94.24 86.09L36.31 28.17A96 96 0 0 1 94.24 4.17Z" />
        <path fill="#EC5F87" d="M105.76 86.09L105.76 4.17A96 96 0 0 1 163.69 28.17Z" />
        <path fill="#F9A947" d="M113.91 94.24L171.83 36.31A96 96 0 0 1 195.83 94.24Z" />
      </g>
      <path
        fill="currentColor"
        transform="translate(55.00 25.00)"
        d="M6.35 0.23Q4.39 0.23 3 -0.44Q1.61 -1.1 0.48 -2.44L2.55 -4.51Q3.27 -3.56 4.21 -3.05Q5.15 -2.53 6.51 -2.53Q7.73 -2.53 8.45 -3.01Q9.18 -3.5 9.18 -4.35Q9.18 -5.08 8.76 -5.54Q8.35 -6 7.67 -6.33Q6.99 -6.65 6.18 -6.91Q5.36 -7.18 4.54 -7.52Q3.73 -7.87 3.05 -8.38Q2.37 -8.9 1.95 -9.72Q1.54 -10.53 1.54 -11.78Q1.54 -13.25 2.25 -14.28Q2.97 -15.32 4.21 -15.87Q5.45 -16.42 7.01 -16.42Q8.67 -16.42 10 -15.8Q11.34 -15.18 12.19 -14.19L10.12 -12.12Q9.41 -12.9 8.66 -13.27Q7.91 -13.64 6.97 -13.64Q5.89 -13.64 5.27 -13.22Q4.65 -12.81 4.65 -12.03Q4.65 -11.36 5.06 -10.95Q5.47 -10.53 6.15 -10.23Q6.83 -9.94 7.65 -9.66Q8.46 -9.38 9.28 -9.04Q10.1 -8.69 10.78 -8.14Q11.45 -7.59 11.87 -6.73Q12.28 -5.87 12.28 -4.6Q12.28 -2.35 10.7 -1.06Q9.11 0.23 6.35 0.23ZM19.78 0.23Q18.58 0.23 17.62 -0.26Q16.65 -0.76 16.08 -1.61Q15.5 -2.46 15.46 -3.56V-7.5Q15.5 -8.6 16.09 -9.46Q16.68 -10.33 17.63 -10.83Q18.58 -11.34 19.78 -11.34Q21.32 -11.34 22.54 -10.58Q23.76 -9.82 24.46 -8.51Q25.16 -7.2 25.16 -5.54Q25.16 -3.91 24.46 -2.6Q23.76 -1.29 22.54 -0.53Q21.32 0.23 19.78 0.23ZM13.62 4.65V-11.11H16.63V-8.19L16.12 -5.5L16.61 -2.81V4.65ZM19.25 -2.55Q20.08 -2.55 20.72 -2.93Q21.37 -3.31 21.72 -3.99Q22.08 -4.67 22.08 -5.57Q22.08 -6.44 21.72 -7.12Q21.37 -7.8 20.72 -8.18Q20.08 -8.56 19.25 -8.56Q18.45 -8.56 17.8 -8.18Q17.16 -7.8 16.8 -7.12Q16.45 -6.44 16.45 -5.57Q16.45 -4.67 16.8 -3.99Q17.16 -3.31 17.79 -2.93Q18.42 -2.55 19.25 -2.55ZM31.65 0.23Q29.9 0.23 28.54 -0.52Q27.19 -1.26 26.39 -2.58Q25.6 -3.89 25.6 -5.57Q25.6 -7.22 26.37 -8.52Q27.14 -9.82 28.47 -10.59Q29.81 -11.36 31.44 -11.36Q33.05 -11.36 34.28 -10.64Q35.51 -9.91 36.21 -8.66Q36.91 -7.41 36.91 -5.82Q36.91 -5.52 36.88 -5.21Q36.85 -4.9 36.75 -4.51L27.42 -4.49V-6.74L35.35 -6.76L34.13 -5.82Q34.09 -6.81 33.78 -7.47Q33.46 -8.14 32.88 -8.5Q32.29 -8.86 31.44 -8.86Q30.54 -8.86 29.88 -8.45Q29.21 -8.05 28.85 -7.33Q28.5 -6.6 28.5 -5.61Q28.5 -4.6 28.88 -3.85Q29.26 -3.1 29.97 -2.7Q30.68 -2.3 31.62 -2.3Q32.48 -2.3 33.17 -2.59Q33.86 -2.88 34.36 -3.45L36.13 -1.68Q35.33 -0.74 34.17 -0.25Q33 0.23 31.65 0.23ZM43.22 0.23Q41.51 0.23 40.16 -0.53Q38.8 -1.29 38.02 -2.6Q37.24 -3.91 37.24 -5.54Q37.24 -7.2 38.02 -8.51Q38.8 -9.82 40.17 -10.59Q41.54 -11.36 43.22 -11.36Q44.53 -11.36 45.63 -10.88Q46.74 -10.4 47.54 -9.5L45.61 -7.54Q45.17 -8.03 44.56 -8.28Q43.95 -8.53 43.22 -8.53Q42.39 -8.53 41.73 -8.15Q41.08 -7.77 40.7 -7.12Q40.32 -6.46 40.32 -5.57Q40.32 -4.69 40.7 -4.01Q41.08 -3.33 41.73 -2.96Q42.39 -2.58 43.22 -2.58Q43.98 -2.58 44.59 -2.84Q45.19 -3.1 45.63 -3.61L47.59 -1.66Q46.74 -0.74 45.63 -0.25Q44.53 0.23 43.22 0.23ZM49.93 0V-15.73H52.95V0ZM47.33 -8.46V-11.11H55.54V-8.46ZM56.44 0V-11.11H59.48V0ZM57.96 -12.9Q57.22 -12.9 56.74 -13.4Q56.26 -13.89 56.26 -14.63Q56.26 -15.34 56.74 -15.85Q57.22 -16.35 57.96 -16.35Q58.72 -16.35 59.19 -15.85Q59.66 -15.34 59.66 -14.63Q59.66 -13.89 59.19 -13.4Q58.72 -12.9 57.96 -12.9ZM66.56 0.23Q64.88 0.23 63.54 -0.54Q62.19 -1.31 61.4 -2.63Q60.6 -3.96 60.6 -5.59Q60.6 -7.22 61.39 -8.52Q62.17 -9.82 63.53 -10.59Q64.88 -11.36 66.54 -11.36Q68.24 -11.36 69.59 -10.59Q70.93 -9.82 71.71 -8.52Q72.5 -7.22 72.5 -5.59Q72.5 -3.96 71.71 -2.63Q70.93 -1.31 69.59 -0.54Q68.24 0.23 66.56 0.23ZM66.54 -2.58Q67.39 -2.58 68.05 -2.96Q68.7 -3.33 69.06 -4.01Q69.41 -4.69 69.41 -5.57Q69.41 -6.44 69.05 -7.11Q68.68 -7.77 68.03 -8.15Q67.39 -8.53 66.54 -8.53Q65.71 -8.53 65.07 -8.15Q64.42 -7.77 64.05 -7.11Q63.69 -6.44 63.69 -5.57Q63.69 -4.69 64.05 -4.01Q64.42 -3.33 65.07 -2.96Q65.71 -2.58 66.54 -2.58Z"
      />
    </svg>
  );
}


/** A native switch: the label stays "Dark theme", `aria-checked` says whether it is on. */
function ThemeSwitch({ className = "sp-key" }: { className?: string }) {
  const { setColorScheme } = useMantineColorScheme();
  const dark = useComputedColorScheme("light") === "dark";
  return (
    <button
      type="button"
      className={className}
      role="switch"
      aria-checked={dark}
      aria-label="Dark theme"
      onClick={() => setColorScheme(dark ? "light" : "dark")}
    >
      <span className="sp-key-face">
        <Icon name={dark ? "sun" : "moon"} size="nav" />
      </span>
    </button>
  );
}

/** The avatar: a link to the Account page (ui-spec §4.10.1, FU-P3-112). */
function Avatar() {
  return (
    <Link to="/account" className="sp-key sp-avatar" aria-label="Account">
      <span className="sp-key-face">
        <Icon name="person" size="nav" />
      </span>
    </Link>
  );
}

interface Props {
  phone: boolean;
  server: ServerVersion | null;
  down: string | null;
  crumb: PageCrumb;
  /** Receives the phone's title row, where a page puts its h1 (UX-PAR-08). */
  titleRow: (row: HTMLElement | null) => void;
}

/** The floating top bar of the Paper shell (LiteTopbar), or its compact phone form (MLiteTopbar). */
export function TopBar({ phone, server, down, crumb, titleRow }: Props) {
  const [searching, setSearching] = useState(false);
  // ⌘K / Ctrl+K opens the search from anywhere (FU-P3-89)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearching(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const dialog = <SearchDialog opened={searching} onClose={() => setSearching(false)} phone={phone} />;
  if (phone) {
    const node = server ? `Server on ${server.node}, online` : down ? "Server not reached" : "Connecting";
    return (
      <header className="sp-mtopbar">
        <div className="sp-mtopbar-row">
          <Link to="/" className="sp-home" aria-label="Spectio, home">
            <Logo height={24} />
          </Link>
          <span className="sp-grow" />
          <span className="sp-node" role="img" aria-label={node} data-down={!!down || undefined}>
            <span className="sp-dot" aria-hidden="true" />
            <span aria-hidden="true">{server?.node ?? (down ? "offline" : "…")}</span>
          </span>
          <button type="button" className="sp-key" aria-label="Search runs, pipelines and pages" onClick={() => setSearching(true)}>
            <span className="sp-key-face">
              <Icon name="search" size="nav" />
            </span>
          </button>
          <NotificationsBell phone />
          {/* Below 390 px the theme switch hides so the row fits; the Account page sets it too (FU-P3-112). */}
          <ThemeSwitch className="sp-key sp-narrow-hide" />
          <Avatar />
        </div>
        {/* The page's title row (PhoneTitle); hidden while empty, as on Home (MLiteHome). */}
        <div className="sp-mtitle" ref={titleRow} />
        {dialog}
      </header>
    );
  }
  return (
    <header className="sp-topbar">
      <Link to="/" className="sp-home" aria-label="Spectio, home">
        <Logo height={28} />
      </Link>
      <span className="sp-rule" aria-hidden="true" />
      <Breadcrumbs crumb={crumb} />
      <button type="button" className="sp-search" aria-label="Search runs, pipelines and pages" aria-keyshortcuts="Meta+K Control+K" onClick={() => setSearching(true)}>
        <span className="sp-key-face">
          <Icon name="search" size="nav" />
        </span>
        <span className="sp-search-text">Search</span>
        <kbd aria-hidden="true">⌘K</kbd>
      </button>
      <NotificationsBell phone={false} />
      <ThemeSwitch />
      <Avatar />
      {dialog}
    </header>
  );
}

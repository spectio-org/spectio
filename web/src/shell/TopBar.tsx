import { useComputedColorScheme, useMantineColorScheme } from "@mantine/core";
import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { ServerVersion } from "../api";
import { Icon } from "../icons";
import { useRunsSearch } from "../runs/runsPlace";
import { STEPS } from "../launch/wizard/steps";
import type { PageCrumb } from "./crumb";
import { Logo } from "./Logo";
import { NotificationsBell } from "./NotificationsBell";
import { SearchDialog } from "./SearchDialog";
import { Avatar as PersonAvatar } from "./account/Avatar";
import { nameOf, useMe } from "./account/ProfileBadge";

type To = "/" | "/runs" | "/performance" | "/review" | "/launch" | "/compute" | "/catalog" | "/admin/users";
interface Crumb {
  label: string;
  to?: string;
  search?: Record<string, string>;
}

const SECTIONS: Record<string, { label: string; to: To }> = {
  runs: { label: "Runs", to: "/runs" },
  performance: { label: "Performance", to: "/performance" },
  review: { label: "Review", to: "/review" },
  launch: { label: "Launch", to: "/launch" },
  catalog: { label: "Launchpad", to: "/catalog" },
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
const LAUNCH_STEPS: Record<string, string> = Object.fromEntries(STEPS.map((s) => [s.id, s.title]));

export function crumbsFor(pathname: string, item: string | null = null, file: string | null = null, parents: Crumb[] = []): Crumb[] {
  const crumbs: Crumb[] = [{ label: "Home", to: "/" }];
  let previous = "";
  const segments = pathname.split("/").filter(Boolean);
  for (const segment of segments) {
    // Below Compute and the Launchpad the pages name their own crumbs: Compute > <compute> > <profile>,
    // Launchpad > <pipeline> > Edit
    if (crumbs.length >= 2 && (crumbs[1]?.to === "/compute" || crumbs[1]?.to === "/catalog")) {
      if (crumbs.length === 2) crumbs.push(...parents);
      if (crumbs.length > 2 + parents.length) continue;
      crumbs.push({ label: item ?? "Not found" });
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
  const runsSearch = useRunsSearch();
  const crumbs = crumbsFor(pathname, crumb.item, crumb.file, crumb.parents);
  return (
    <nav aria-label="Breadcrumb" className="sp-crumbs">
      <ol>
        {crumbs.map((crumb, i) => (
          <li key={i}>
            {i > 0 && <Icon name="chevronRight" />}
            {crumb.to ? (
              // exact: a section crumb above the page is never "current" (UX-PAR-06)
              <Link to={crumb.to as To} search={(crumb.to === "/runs" ? runsSearch : crumb.search) as never} activeOptions={{ exact: true }}>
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
  const me = useMe();
  const photo = me?.principal?.avatar_url;
  return (
    <Link to="/account" className="sp-key sp-avatar" aria-label="Account">
      <span className="sp-key-face">
        {photo ? <PersonAvatar name={nameOf(me)} src={photo} decorative /> : <Icon name="person" size="nav" />}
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
  /** Receives the desktop bar's centre slot, where a scrolled-away page head shows compactly. */
  headSlot: (slot: HTMLElement | null) => void;
}

/** The floating top bar of the Paper shell (LiteTopbar), or its compact phone form (MLiteTopbar). */
export function TopBar({ phone, server, down, crumb, titleRow, headSlot }: Props) {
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
      <div className="sp-topbar-mid">
        <Breadcrumbs crumb={crumb} />
        {/* A page head that has scrolled out of view shows here in its compact form (PageHead) and
            the breadcrumb gives way: the same box, so the bar does not change height. */}
        <div className="sp-topbar-head" ref={headSlot} />
      </div>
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

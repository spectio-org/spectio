import { Link, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useIsAdmin } from "../access";
import { type ServerVersion, listGates } from "../api";
import { Icon } from "../icons";
import { useFrames } from "../live";
import { useRunsSearch } from "../runs/runsPlace";
import { ACTIVE } from "../runs/stateWord";
import { sharedSummary } from "../shared";
import { ProfileBadge } from "./account/ProfileBadge";
import { ServerStatus } from "./account/ServerStatus";

/** `more`: on the phone the entry is in the More sheet of the tab bar, not on the bar.
 *
 * The 0.0.1 sections (Launchpad, the catalog, between Launch and Compute; Compute, with the execution profiles on it: ui-spec §4.8.1, FU-P3-86f, #408), with the icons and section colours of LiteSidebar and MLiteTabbar (G1).
 * Home is active on `/` only; Runs, Launch and Launchpad also on the pages under them (UX-PAR-06). */
export const NAV = [
  { to: "/", label: "Home", section: "home", icon: "home", exact: true },
  { to: "/runs", label: "Runs", section: "runs", icon: "runs", exact: false },
  { to: "/performance", label: "Performance", section: "performance", icon: "chart", exact: false, more: true },
  { to: "/review", label: "Review", section: "review", icon: "flag", exact: false },
  { to: "/launch", label: "Launch", section: "launch", icon: "launch", exact: false },
  { to: "/catalog", label: "Launchpad", section: "catalog", icon: "catalog", exact: false },
  { to: "/compute", label: "Compute", section: "environments", icon: "server", exact: false, more: true },
] as const;

/** The props that mark a link as current on a page outside its path (Admin), as the router does for its active link. */
export const marked = (to: string, item: string | null) => (to === item ? { "aria-current": "page" as const, "data-status": "active" } : {});

/** The number of active runs, from `GET /runs:summary`, refreshed on stream frames (UX-PAR-07). */
function useActiveCount(): number {
  const [count, setCount] = useState(0);
  const load = useCallback((since = 0) => {
    sharedSummary(since)
      .then((s) => setCount((s.groups ?? []).filter((g) => ACTIVE.includes(g.key)).reduce((n, g) => n + g.count, 0)))
      .catch(() => setCount(0));
  }, []);
  useEffect(() => load(), [load]);
  useFrames(load);
  return count;
}

/** The number of open gates the caller decides, refreshed on stream frames. */
function useGateCount(): number {
  const [count, setCount] = useState(0);
  const load = useCallback(() => {
    listGates({ state: "open" })
      .then((l) => setCount((l.items ?? []).filter((g) => g.can_decide).length))
      .catch(() => setCount(0));
  }, []);
  useEffect(load, [load]);
  useFrames(load);
  return count;
}

interface Props {
  open: boolean;
  onFold: () => void;
  server: ServerVersion | null;
  down: string | null;
}

/** The foldable sidebar: "Workspace" eyebrow, the sections, account, server status and theme in its foot. Folded,
 * it is the icon rail; labels stay in the accessibility tree, so no link loses its name. */
export function Sidebar({ open, onFold, server, down }: Props) {
  const active = useActiveCount();
  const runsSearch = useRunsSearch();
  const gates = useGateCount();
  const admin = useIsAdmin();
  const inAdmin = useRouterState({ select: (s) => s.location.pathname.startsWith("/admin") });
  return (
    <nav className="sp-sidebar" data-open={open} aria-label="Main">
      <div className="sp-sidebar-head">
        <span className="sp-eyebrow sp-fade" aria-hidden={!open || undefined}>
          Workspace
        </span>
        <button
          type="button"
          className="sp-key sp-fold"
          aria-expanded={open}
          aria-controls="sp-nav-items"
          aria-label={open ? "Fold the sidebar" : "Unfold the sidebar"}
          onClick={onFold}
        >
          <Icon name={open ? "fold" : "unfold"} size="nav" />
        </button>
      </div>
      <div id="sp-nav-items" className="sp-nav-items">
        {NAV.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            search={(item.to === "/runs" ? runsSearch : {}) as never}
            activeOptions={{ exact: item.exact, includeSearch: false }}
            className="sp-nav-item"
            data-section={item.section}
          >
            <Icon name={item.icon} size="sidebar" />
            <span className="sp-fade">{item.label}</span>
            {item.to === "/review" && gates > 0 && (
              <>
                <span className="sp-badge" aria-hidden="true">
                  {gates}
                </span>
                <span className="sp-sr">, {gates} {gates === 1 ? "gate waits" : "gates wait"} for you</span>
              </>
            )}
            {item.to === "/runs" && active > 0 && (
              <>
                <span className="sp-badge" aria-hidden="true">
                  {active}
                </span>
                <span className="sp-sr">, {active} active {active === 1 ? "run" : "runs"}</span>
              </>
            )}
          </Link>
        ))}
        {admin && (
          <Link to="/admin/users" className="sp-nav-item" data-section="home" {...marked("/admin/users", inAdmin ? "/admin/users" : null)}>
            <Icon name="person" size="sidebar" />
            <span className="sp-fade">Admin</span>
          </Link>
        )}
        <Link to="/about" className="sp-nav-item" data-section="home">
          <Icon name="info" size="sidebar" />
          <span className="sp-fade">About</span>
        </Link>
      </div>
      <div className="sp-sidebar-foot">
        <ProfileBadge />
        <ServerStatus server={server} down={down} />
        {/* The executor and the server's node are in the status popover; the foot says only why it is down. */}
        {down && (
          <span className="sp-foot-text sp-fade" role="status">
            {down}
          </span>
        )}
      </div>
    </nav>
  );
}

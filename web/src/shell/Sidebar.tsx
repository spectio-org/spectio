import { Link, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useIsAdmin, useWho } from "../access";
import type { ServerVersion } from "../api";
import { Icon } from "../icons";
import { useFrames } from "../live";
import { ACTIVE, executorLabel } from "../runs/stateWord";
import { sharedSummary } from "../shared";
import { ProfileBadge } from "./account/ProfileBadge";
import { ServerStatus } from "./account/ServerStatus";

/** The 0.0.1 sections (Catalog between Launch and Compute; Compute, with the execution profiles on it: ui-spec §4.8.1, FU-P3-86f, #408), with the icons and section colours of LiteSidebar and MLiteTabbar (G1).
 * Home is active on `/` only; Runs, Launch and Catalog also on the pages under them (UX-PAR-06). */
export const NAV = [
  { to: "/", label: "Home", section: "home", icon: "home", exact: true },
  { to: "/runs", label: "Runs", section: "runs", icon: "runs", exact: false },
  { to: "/launch", label: "Launch", section: "launch", icon: "launch", exact: false },
  { to: "/catalog", label: "Catalog", section: "catalog", icon: "catalog", exact: false },
  { to: "/compute", label: "Compute", section: "environments", icon: "server", exact: false },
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
  const admin = useIsAdmin();
  const { central } = useWho();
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
            activeOptions={{ exact: item.exact }}
            className="sp-nav-item"
            data-section={item.section}
          >
            <Icon name={item.icon} size="sidebar" />
            <span className="sp-fade">{item.label}</span>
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
        <Link to="/about" className="sp-nav-item sp-nav-about" data-section="home">
          <Icon name="info" size="sidebar" />
          <span className="sp-fade">About</span>
        </Link>
      </div>
      <div className="sp-sidebar-foot">
        <ProfileBadge />
        <ServerStatus server={server} down={down} />
        {/* Single mode keeps a short host line; central mode has it in the status popover. */}
        {(!central || down) && (
          <span className="sp-foot-text sp-fade" role="status">
            {server ? `${executorLabel(server.executor)} · server on ${server.node}` : down}
          </span>
        )}
      </div>
    </nav>
  );
}

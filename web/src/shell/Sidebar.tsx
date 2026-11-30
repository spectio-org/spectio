import { Link, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useIsAdmin, useWho } from "../access";
import { type ServerVersion, runsSummary } from "../api";
import { Icon } from "../icons";
import { useFrames } from "../live";
import { ACTIVE, executorLabel } from "../runs/stateWord";
import { ProfileBadge } from "./account/ProfileBadge";
import { ServerStatus } from "./account/ServerStatus";
import { ThemeToggle } from "./account/ThemeToggle";

/** The 0.0.1 sections (Compute and Profiles: ui-spec §4.8.1, FU-P3-86f, #408), with the icons and section colours of LiteSidebar and MLiteTabbar (G1).
 * Home is active on `/` only; Runs and Launch also on the pages under them (UX-PAR-06). */
export const NAV = [
  { to: "/", label: "Home", section: "home", icon: "home", exact: true },
  { to: "/runs", label: "Runs", section: "runs", icon: "runs", exact: false },
  { to: "/launch", label: "Launch", section: "launch", icon: "launch", exact: false },
  { to: "/compute", label: "Compute", section: "environments", icon: "server", exact: false },
  { to: "/profiles", label: "Profiles", section: "environments", icon: "sliders", exact: false },
] as const;

/** The `NAV` item marked on a page outside its path: the Catalog pages are Launch's (ui-spec §4.7.1). */
export function useMarkedItem(): string | null {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return pathname === "/catalog" || pathname.startsWith("/catalog/") ? "/launch" : null;
}
/** The props that mark a `NAV` link as current, as the router does for its active link. */
export const marked = (to: string, item: string | null) => (to === item ? { "aria-current": "page" as const, "data-status": "active" } : {});

/** The number of active runs, from `GET /runs:summary`, refreshed on stream frames (UX-PAR-07). */
function useActiveCount(): number {
  const [count, setCount] = useState(0);
  const load = useCallback(() => {
    runsSummary()
      .then((s) => setCount((s.groups ?? []).filter((g) => ACTIVE.includes(g.key)).reduce((n, g) => n + g.count, 0)))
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
  const mark = useMarkedItem();
  const admin = useIsAdmin();
  const { central } = useWho();
  const inAdmin = useRouterState({ select: (s) => s.location.pathname.startsWith("/admin") });
  return (
    <nav className="sp-sidebar" data-open={open} aria-label="Main">
      <div className="sp-sidebar-head">
        {open && <span className="sp-eyebrow">Workspace</span>}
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
            {...marked(item.to, mark)}
          >
            <Icon name={item.icon} size="sidebar" />
            <span className={open ? undefined : "sp-sr"}>{item.label}</span>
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
            <span className={open ? undefined : "sp-sr"}>Admin</span>
          </Link>
        )}
      </div>
      <div className="sp-sidebar-foot">
        <ProfileBadge open={open} />
        <ServerStatus open={open} server={server} down={down} />
        {/* Single mode keeps a short host line; central mode has it in the status popover. */}
        {(!central || down) && (
          <span className={open ? "sp-foot-text" : "sp-sr"} role="status">
            {server ? `${executorLabel(server.executor)} · server on ${server.node}` : down}
          </span>
        )}
        <ThemeToggle />
      </div>
    </nav>
  );
}

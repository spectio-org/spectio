import "../runs/runs.css";
import "./admin.css";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useId } from "react";
import { useIsAdmin, useWho } from "../access";
import { Icon, type IconName } from "../icons";
import { usePageCrumb } from "../shell/crumb";
import { PageHead } from "../shell/PageHead";
import { EmptyState, SkeletonRows } from "../shell/States";

// The shell of the admin pages (P4 plan §4, lot 5): the page head, the section nav, and the
// instance-admin gate. The server refuses every `admin/*` route to anyone else; the pages do not
// show to them either, rather than show what they cannot do.

// Adapted from depictio depictio/viewer/src/admin/AdminApp.tsx (MIT, same author): the section nav
// in headed groups, the open section beside it.
export const ADMIN_GROUPS: { heading: string; pages: { to: string; label: string; icon: IconName }[] }[] = [
  {
    heading: "People",
    pages: [
      { to: "/admin/users", label: "Users", icon: "person" },
      { to: "/admin/groups", label: "Groups", icon: "group" },
    ],
  },
  { heading: "Activity", pages: [{ to: "/admin/audit", label: "Audit", icon: "history" }] },
  { heading: "Instance", pages: [{ to: "/admin/runners", label: "Runners", icon: "terminal" }] },
];

/** The admin sections, each group under its heading; the open one is marked. On a phone the groups
 * run as one strip above the section. */
export function AdminNav() {
  const id = useId();
  return (
    <nav aria-label="Administration" className="sp-admin-nav">
      {ADMIN_GROUPS.map((group) => (
        <div key={group.heading} role="group" aria-labelledby={`${id}-${group.heading}`} className="sp-admin-navgroup">
          <span id={`${id}-${group.heading}`} className="sp-admin-navhead">
            {group.heading}
          </span>
          {group.pages.map((page) => (
            <Link key={page.to} to={page.to} className="sp-admin-link" activeProps={{ "aria-current": "page", "data-status": "active" }}>
              <Icon name={page.icon} />
              {page.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** One paper panel: the surface every admin section is drawn on. */
export function AdminPanel({ children, label, className }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <section aria-label={label} className={className ? `sp-admin-panel ${className}` : "sp-admin-panel"}>
      {children}
    </section>
  );
}

/** Master-detail (Adapted from depictio depictio/viewer/src/admin/groups/GroupsWorkspace.tsx, MIT, same
 * author): the list at the left, the selected item at the right; stacked on a phone. */
export function AdminSplit({ list, detail }: { list: ReactNode; detail: ReactNode }) {
  return (
    <div className="sp-admin-split">
      {list}
      {detail}
    </div>
  );
}

export function AdminPage({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  const { ready } = useWho();
  const admin = useIsAdmin();
  usePageCrumb(title);
  useEffect(() => {
    document.title = `${title} · Administration · Spectio`;
  }, [title]);
  return (
    <div className="sp-page sp-admin">
      <PageHead section="home" icon="shield" title={title} sub={sub} />
      {!ready ? (
        <SkeletonRows />
      ) : !admin ? (
        <EmptyState icon="person">Administration is for instance admins of a multi-user server.</EmptyState>
      ) : (
        <div className="sp-admin-layout">
          <AdminNav />
          <div className="sp-admin-body">{children}</div>
        </div>
      )}
    </div>
  );
}

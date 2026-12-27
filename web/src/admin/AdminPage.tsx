import "../runs/runs.css";
import "./admin.css";
import { Button, Drawer } from "@mantine/core";
import { Link, useRouterState } from "@tanstack/react-router";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useIsAdmin, useWho } from "../access";
import { Icon, type IconName } from "../icons";
import { usePageCrumb } from "../shell/crumb";
import { usePhone } from "../shell/layout";
import { PageHead } from "../shell/PageHead";
import { EmptyState, SkeletonRows } from "../shell/States";
import { SectionCard } from "../shell/ui";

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
  {
    heading: "Activity",
    pages: [
      { to: "/admin/runners", label: "Runners", icon: "terminal" },
      { to: "/admin/audit", label: "Audit log", icon: "history" },
    ],
  },
];

/** The admin sections, each group under its heading; the open one is marked. */
function AdminLinks({ onPick }: { onPick?: () => void }) {
  const id = useId();
  return (
    <nav aria-label="Administration" className="sp-admin-nav">
      {ADMIN_GROUPS.map((group) => (
        <div key={group.heading} role="group" aria-labelledby={`${id}-${group.heading}`} className="sp-admin-navgroup">
          <span id={`${id}-${group.heading}`} className="sp-admin-navhead">
            {group.heading}
          </span>
          {group.pages.map((page) => (
            <Link key={page.to} to={page.to} className="sp-admin-link" onClick={onPick} activeProps={{ "aria-current": "page", "data-status": "active" }}>
              <Icon name={page.icon} />
              {page.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** The section nav: beside the page, and on a phone one button that opens it in a bottom sheet. */
function AdminNav() {
  const phone = usePhone();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  if (!phone) return <AdminLinks />;
  const here = ADMIN_GROUPS.flatMap((g) => g.pages.map((p) => ({ ...p, heading: g.heading }))).find((p) => p.to === path);
  return (
    <>
      <Button variant="default" fullWidth justify="space-between" className="sp-admin-navbutton" rightSection={<Icon name="chevronDown" />} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        {here ? `${here.heading} · ${here.label}` : "Sections"}
      </Button>
      <Drawer opened={open} onClose={() => setOpen(false)} position="bottom" title="Administration" returnFocus closeButtonProps={{ "aria-label": "Close the sections" }} classNames={{ content: "sp-bottom-sheet", title: "sp-sheet-title" }}>
        <AdminLinks onPick={() => setOpen(false)} />
      </Drawer>
    </>
  );
}

const SUB = "People, activity and runners of this instance";

/** The shell, and the one card of the section: its title names the page in the crumbs and the tab. */
export function AdminPage({ title, sub, icon, children }: { title: string; sub: string; icon: IconName; children: ReactNode }) {
  const { ready } = useWho();
  const admin = useIsAdmin();
  const phone = usePhone();
  usePageCrumb(title);
  useEffect(() => {
    document.title = `${title} · Administration · Spectio`;
  }, [title]);
  return (
    <div className="sp-page sp-admin">
      <PageHead section="home" icon="shield" title="Administration" sub={phone ? undefined : SUB} phoneTitle="title" />
      {!ready ? (
        <SkeletonRows />
      ) : !admin ? (
        <EmptyState icon="person">Administration is for instance admins of a multi-user server.</EmptyState>
      ) : (
        <div className="sp-admin-layout">
          <AdminNav />
          <div className="sp-admin-body">
            <SectionCard title={title} description={sub} icon={icon} section="home" collapsible={!phone}>
              {children}
            </SectionCard>
          </div>
        </div>
      )}
    </div>
  );
}

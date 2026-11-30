import "../runs/runs.css";
import "./admin.css";
import { Button, Modal } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import { useIsAdmin, useWho } from "../access";
import { usePageCrumb } from "../shell/crumb";
import { PageHead } from "../shell/PageHead";
import { EmptyState, SkeletonRows } from "../shell/States";

// The shell of the admin pages (P4 plan §4, lot 5): the page head, the section links, and the
// instance-admin gate. The server refuses every `admin/*` route to anyone else; the pages do not
// show to them either, rather than show what they cannot do.

export const ADMIN_PAGES = [
  { to: "/admin/users", label: "Users" },
  { to: "/admin/groups", label: "Groups" },
  { to: "/admin/audit", label: "Audit" },
  { to: "/admin/runners", label: "Runners" },
] as const;

/** The links between the admin pages, in the sidebar's own link style. */
export function AdminNav() {
  return (
    <nav aria-label="Administration" className="sp-admin-nav">
      {ADMIN_PAGES.map((page) => (
        <Link key={page.to} to={page.to} className="sp-admin-link" activeProps={{ "aria-current": "page", "data-status": "active" }}>
          {page.label}
        </Link>
      ))}
    </nav>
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
      <PageHead section="home" icon="person" title={title} sub={sub} />
      {!ready ? (
        <SkeletonRows />
      ) : !admin ? (
        <EmptyState icon="person">Administration is for instance admins of a multi-user server.</EmptyState>
      ) : (
        <>
          <AdminNav />
          {children}
        </>
      )}
    </div>
  );
}

/** Asks before an action that cannot be undone from the page; Cancel has focus first, and focus
 * returns to the opener (Mantine's `returnFocus`). */
export function Confirm({ title, children, confirm, opened, onClose, onConfirm }: {
  title: string;
  children: ReactNode;
  confirm: string;
  opened: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={title} returnFocus centered classNames={{ title: "sp-sheet-title" }}>
      <p>{children}</p>
      <div className="sp-dialog-foot">
        <Button variant="default" data-autofocus onClick={onClose}>
          Cancel
        </Button>
        <Button color="failed" onClick={onConfirm}>
          {confirm}
        </Button>
      </div>
    </Modal>
  );
}

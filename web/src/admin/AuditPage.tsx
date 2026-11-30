import { Button, TextInput } from "@mantine/core";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { type AuditEntry, listAudit } from "../api";
import { Ago } from "../shell/Ago";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminPage } from "./AdminPage";
import { Facts } from "./Facts";

interface Filter {
  actor: string;
  action: string;
}

type Col = "action" | "when" | "actor" | "object" | "details";

const objectOf = (r: AuditEntry) => (r.object_type ? `${r.object_type} ${r.object_id ?? ""}`.trim() : "");
const diffOf = (r: AuditEntry) => (r.diff ? JSON.stringify(r.diff) : "");
const COLUMNS: AdminTableColumn<AuditEntry, Col>[] = [
  { key: "action", label: "Action", alwaysVisible: true, sortValue: (r) => r.action, render: (r) => r.action },
  { key: "when", label: "When", sortValue: (r) => Date.parse(r.created_at), render: (r) => <Ago iso={r.created_at} /> },
  { key: "actor", label: "Actor", sortValue: (r) => r.principal_id, render: (r) => <span className="sp-mono">{r.principal_id ?? "—"}</span> },
  { key: "object", label: "Object", sortValue: objectOf, render: (r) => <span className="sp-mono">{objectOf(r) || "—"}</span> },
  { key: "details", label: "Details", defaultVisible: false, render: (r) => <span className="sp-mono sp-admin-diff">{diffOf(r) || "—"}</span> },
];

/** Audit (P4 §1, lot 5): every instance-level action, newest first, a page of 50 at a time,
 * narrowed by actor (a user ID) or action (a name such as `group.created`). Read-only: no route
 * changes a row. The table's own search only narrows the entries already loaded. */
export function AuditPage() {
  const [draft, setDraft] = useState<Filter>({ actor: "", action: "" });
  const [filter, setFilter] = useState<Filter>(draft);
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const read = useCallback(
    (cursor: string | null) => {
      setError(null);
      listAudit({ actor: filter.actor, action: filter.action, cursor }).then(
        (page) => {
          setRows((shown) => (cursor && shown ? [...shown, ...page.items] : page.items));
          setNext(page.next);
          setMore(false);
        },
        (e: Error) => (setError(e.message), setMore(false)),
      );
    },
    [filter],
  );
  useEffect(() => {
    setRows(null);
    read(null);
  }, [read]);
  const apply = (e: FormEvent) => {
    e.preventDefault();
    setFilter({ actor: draft.actor.trim(), action: draft.action.trim() });
  };
  return (
    <AdminPage title="Audit" sub="Who did what on this instance, newest first">
      <form className="sp-admin-form" onSubmit={apply} role="search" aria-label="Filter the audit log">
        <TextInput label="Actor (user ID)" value={draft.actor} onChange={(e) => setDraft({ ...draft, actor: e.currentTarget.value })} />
        <TextInput label="Action" placeholder="group.created" value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.currentTarget.value })} />
        <Button type="submit">Apply filters</Button>
      </form>
      {error ? (
        <ErrorPanel onRetry={() => read(null)}>The audit log could not be read. {error}</ErrorPanel>
      ) : !rows ? (
        <SkeletonRows />
      ) : rows.length === 0 ? (
        <EmptyState icon="file">No audit entry matches.</EmptyState>
      ) : (
        <>
          <AdminTable
            label="Audit log"
            rows={rows}
            rowKey={(r) => r.id}
            rowLabel={(r) => `${r.action} ${r.id}`}
            columns={COLUMNS}
            storageKey="spectio.admin.audit.columns.v1"
            defaultSort={{ key: "when", dir: "desc" }}
            searchText={(r) => `${r.action} ${r.principal_id ?? ""} ${objectOf(r)} ${diffOf(r)}`}
            searchPlaceholder="Search the loaded entries"
            renderDetail={(r) => (
              <Facts
                items={[
                  { label: "Entry ID", value: <span className="sp-mono">{r.id}</span> },
                  { label: "When", value: <Ago iso={r.created_at} /> },
                  { label: "Actor", value: <span className="sp-mono">{r.principal_id ?? "—"}</span> },
                  { label: "Object", value: <span className="sp-mono">{objectOf(r) || "—"}</span> },
                  { label: "Details", value: <span className="sp-mono sp-admin-diff">{diffOf(r) || "—"}</span> },
                ]}
              />
            )}
          />
          {next && (
            <div className="sp-admin-more">
              <Button variant="default" loading={more} onClick={() => (setMore(true), read(next))}>
                Load older entries
              </Button>
            </div>
          )}
        </>
      )}
    </AdminPage>
  );
}

import { Button, TextInput } from "@mantine/core";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { type AuditEntry, listAudit } from "../api";
import { Ago } from "../shell/Ago";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminPage } from "./AdminPage";
import { Facts } from "./Facts";
import { useDirectory } from "./useDirectory";

interface Filter {
  actor: string;
  action: string;
}

type Col = "action" | "when" | "actor" | "object" | "details";

type Names = (id: string | null) => string;
// a user's email where the server gives a `usr_` ID (actor, or the object of a user action)
const objectOf = (r: AuditEntry, nameOf: Names) => (r.object_type ? `${r.object_type} ${r.object_type === "user" ? nameOf(r.object_id) : (r.object_id ?? "")}`.trim() : "");
const diffOf = (r: AuditEntry) => (r.diff ? JSON.stringify(r.diff) : "");
const columnsFor = (nameOf: Names): AdminTableColumn<AuditEntry, Col>[] => [
  { key: "action", label: "Action", alwaysVisible: true, sortValue: (r) => r.action, render: (r) => r.action },
  { key: "when", label: "When", sortValue: (r) => Date.parse(r.created_at), render: (r) => <Ago iso={r.created_at} /> },
  { key: "actor", label: "Actor", sortValue: (r) => nameOf(r.principal_id), render: (r) => nameOf(r.principal_id) || "—" },
  { key: "object", label: "Object", sortValue: (r) => objectOf(r, nameOf), render: (r) => <span className="sp-mono">{objectOf(r, nameOf) || "—"}</span> },
  { key: "details", label: "Details", defaultVisible: false, render: (r) => <span className="sp-mono sp-admin-diff">{diffOf(r) || "—"}</span> },
];

/** Audit (P4 §1, lot 5): every instance-level action, newest first, a page of 50 at a time,
 * narrowed by actor (a user ID) or action (a name such as `group.created`). Read-only: no route
 * changes a row. The table's own search only narrows the entries already loaded. */
export function AuditPage() {
  const people = useDirectory();
  const { nameOf } = people;
  const columns = useMemo(() => columnsFor(nameOf), [nameOf]);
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
    setFilter({ actor: people.idOf(draft.actor), action: draft.action.trim() });
  };
  return (
    <AdminPage title="Audit log" sub="Who did what on this instance, newest first" icon="history">
        <form className="sp-admin-form" onSubmit={apply} role="search" aria-label="Filter the audit log">
          <TextInput label="Actor (email or user ID)" value={draft.actor} onChange={(e) => setDraft({ ...draft, actor: e.currentTarget.value })} />
          <TextInput label="Action" placeholder="group.created" value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.currentTarget.value })} />
          <Button type="submit">Apply filters</Button>
        </form>
        {error && !rows ? (
          <ErrorPanel onRetry={() => read(null)}>The audit log could not be read. {error}</ErrorPanel>
        ) : !rows ? (
          <SkeletonRows />
        ) : rows.length === 0 ? (
          <EmptyState icon="file">No audit entry matches.</EmptyState>
        ) : (
          <>
            <AdminTable
              bare
              cards
              label="Audit log"
              rows={rows}
              rowKey={(r) => r.id}
              rowLabel={(r) => `${r.action} ${r.id}`}
              columns={columns}
              storageKey="spectio.admin.audit.columns.v1"
              defaultSort={{ key: "when", dir: "desc" }}
              searchText={(r) => `${r.action} ${r.principal_id ?? ""} ${nameOf(r.principal_id)} ${objectOf(r, nameOf)} ${diffOf(r)}`}
              searchPlaceholder="Search the loaded entries"
              renderDetail={(r) => (
                <Facts
                  items={[
                    { label: "Entry ID", value: <span className="sp-mono">{r.id}</span> },
                    { label: "When", value: <Ago iso={r.created_at} /> },
                    { label: "Actor", value: r.principal_id ? <>{nameOf(r.principal_id)} <span className="sp-mono">{r.principal_id}</span></> : "—" },
                    { label: "Object", value: <span className="sp-mono">{objectOf(r, nameOf) || "—"}</span> },
                    { label: "Details", value: <span className="sp-mono sp-admin-diff">{diffOf(r) || "—"}</span> },
                  ]}
                />
              )}
            />
            {next && (
              <div className="sp-admin-more">
                {error && <p role="alert" className="sp-admin-problem">The older entries could not be read. {error}</p>}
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

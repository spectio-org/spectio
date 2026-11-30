import { Button, TextInput } from "@mantine/core";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { type AuditEntry, listAudit } from "../api";
import { Ago } from "../shell/Ago";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminPage } from "./AdminPage";

interface Filter {
  actor: string;
  action: string;
}

/** Audit (P4 §1, lot 5): every instance-level action, newest first, a page of 50 at a time,
 * narrowed by actor (a user ID) or action (a name such as `group.created`). Read-only: no route
 * changes a row. */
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
          <div className="sp-table-wrap">
            <table className="sp-table">
              <caption className="sp-sr">Audit log</caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Actor</th>
                  <th scope="col">Action</th>
                  <th scope="col">Object</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Ago iso={r.created_at} />
                    </td>
                    <td className="sp-mono">{r.principal_id ?? "—"}</td>
                    <th scope="row">{r.action}</th>
                    <td className="sp-mono">{r.object_type ? `${r.object_type} ${r.object_id ?? ""}`.trim() : "—"}</td>
                    <td className="sp-mono sp-admin-diff">{r.diff ? JSON.stringify(r.diff) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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

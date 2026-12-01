import { Button } from "@mantine/core";
import { useMemo, useState } from "react";
import { type RunnerRow, listRunners, revokeRunner } from "../api";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminPage, AdminPanel } from "./AdminPage";
import { BulkActionModal } from "./BulkActionModal";
import { ConfirmModal } from "./ConfirmModal";
import { Facts } from "./Facts";
import { useLoad } from "./useLoad";

const read = () => listRunners().then((r) => r.runners);

type Col = "host" | "version" | "status" | "connection";

const nameOf = (r: RunnerRow) => r.host ?? r.id;
const connection = (r: RunnerRow) => (r.online ? "Online" : "Offline");
const COLUMNS: AdminTableColumn<RunnerRow, Col>[] = [
  { key: "host", label: "Host", alwaysVisible: true, sortValue: nameOf, render: nameOf },
  { key: "version", label: "Version", sortValue: (r) => r.version, render: (r) => r.version ?? "—" },
  { key: "status", label: "Status", sortValue: (r) => r.status, render: (r) => r.status },
  { key: "connection", label: "Connection", sortValue: connection, render: connection },
];

/** Runners (P4 §3): the runners `GET /runners` lists (the caller's own until the server lists every user's), with their state. Revoke ends a runner's
 * credential; it connects again only with a new registration token from its owner's Profile. */
export function RunnersPage() {
  const { data, error, load } = useLoad(read);
  const [asking, setAsking] = useState<RunnerRow | null>(null);
  const [bulk, setBulk] = useState<RunnerRow[] | null>(null);
  const bulkItems = useMemo(() => (bulk ?? []).map((r) => ({ id: r.id, label: nameOf(r) })), [bulk]);
  const selection = useMemo(
    () => ({
      getId: (r: RunnerRow) => r.id,
      actions: (selected: RunnerRow[]) => (
        <Button variant="default" size="xs" onClick={() => setBulk(selected)}>
          Revoke {selected.length}
        </Button>
      ),
    }),
    [],
  );
  return (
    <AdminPage title="Runners" sub="Where runs launch: a runner is one user's login node">
      <AdminPanel label="Runners">
        {error ? (
          <ErrorPanel onRetry={load}>The runners could not be read. {error}</ErrorPanel>
        ) : !data ? (
          <SkeletonRows />
        ) : data.length === 0 ? (
          <EmptyState icon="terminal">No runner is registered.</EmptyState>
        ) : (
          <AdminTable
            label="Runners"
            rows={data}
            rowKey={(r) => r.id}
            rowLabel={nameOf}
            columns={COLUMNS}
            storageKey="spectio.admin.runners.columns.v1"
            defaultSort={{ key: "host" }}
            searchText={(r) => `${nameOf(r)} ${r.version ?? ""} ${r.status} ${connection(r)}`}
            searchPlaceholder="Search runners"
            selection={selection}
            renderDetail={(r) => (
              <Facts
                items={[
                  { label: "Runner ID", value: <span className="sp-mono">{r.id}</span> },
                  { label: "Host", value: r.host ?? "—" },
                  { label: "Version", value: r.version ?? "—" },
                  { label: "Status", value: r.status },
                  { label: "Connection", value: connection(r) },
                ]}
              />
            )}
            rowActions={(r) => (
              <Button variant="default" size="xs" onClick={() => setAsking(r)} aria-label={`Revoke ${nameOf(r)}`}>
                Revoke
              </Button>
            )}
          />
        )}
      </AdminPanel>
      <ConfirmModal title="Revoke this runner?" confirm="Revoke" opened={asking !== null} onClose={() => setAsking(null)} onConfirm={() => revokeRunner(asking!.id).then(load)}>
        {asking && nameOf(asking)} is disconnected and its credential stops working. Its owner registers it again with a new token.
      </ConfirmModal>
      <BulkActionModal
        opened={bulk !== null}
        verb={{ base: "Revoke", ing: "Revoking", done: "revoked" }}
        noun="runners"
        nounSingular="runner"
        items={bulkItems}
        note="Each is disconnected and its credential stops working. Its owner registers it again with a new token."
        onRun={revokeRunner}
        onDone={load}
        onClose={() => setBulk(null)}
      />
    </AdminPage>
  );
}

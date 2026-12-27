import { ActionIcon, Button } from "@mantine/core";
import { useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { type AdminRunnerRow, listAllRunners, revokeRunner } from "../api";
import { Icon } from "../icons";
import { Ago } from "../shell/Ago";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { usePhone } from "../shell/layout";
import { SectionCard, Tag } from "../shell/ui";
import { BulkActionModal } from "./BulkActionModal";
import { ConfirmModal } from "./ConfirmModal";
import { Facts } from "./Facts";
import { useDirectory } from "./useDirectory";
import { useLoad } from "./useLoad";

const read = () => listAllRunners().then((r) => r.runners);

type Col = "host" | "version" | "connection" | "seen" | "owner";

const nameOf = (r: AdminRunnerRow) => r.host ?? r.id;
const connection = (r: AdminRunnerRow) => (r.online ? "Online" : "Offline");
const connectionTag = (r: AdminRunnerRow) => <Tag tone={r.online ? "ok" : "danger"}>{connection(r)}</Tag>;

const canRevoke = (r: AdminRunnerRow) => r.status !== "revoked";

/** Health's Runners section (P4 §3): every user's runner (`GET /admin/runners`), with its owner and state.
 * Revoke ends a runner's credential; it connects again only with a new registration token from its owner's Profile. */
export function RunnersCard() {
  const { data, error, load } = useLoad(read);
  const phone = usePhone();
  const here = useRouterState({ select: (s) => s.location.hash === "runners" });
  const top = useRef<HTMLDivElement>(null);
  // `/admin/health#runners` (the nav, and the old `/admin/runners`) lands on this section
  useEffect(() => {
    if (here) top.current?.scrollIntoView?.();
  }, [here]);
  const { nameOf: ownerOf } = useDirectory();
  const columns = useMemo<AdminTableColumn<AdminRunnerRow, Col>[]>(
    () => [
      {
        key: "host",
        label: "Host",
        alwaysVisible: true,
        sortValue: nameOf,
        render: (r) => (
          <span className="sp-admin-who">
            <Icon name="terminal" />
            {nameOf(r)}
            {/* "pending" or "revoked": a runner that cannot connect says why beside its name */}
            {r.status !== "connected" && <Tag>{r.status}</Tag>}
          </span>
        ),
      },
      { key: "version", label: "Version", sortValue: (r) => r.version, render: (r) => r.version ?? "—" },
      { key: "connection", label: "Connection", sortValue: connection, render: connectionTag },
      { key: "seen", label: "Last contact", sortValue: (r) => r.last_seen_at ?? "", render: (r) => (r.last_seen_at ? <Ago iso={r.last_seen_at} /> : "—") },
      { key: "owner", label: "Owner", sortValue: (r) => ownerOf(r.owner_principal_id), render: (r) => ownerOf(r.owner_principal_id) },
    ],
    [ownerOf],
  );
  const [asking, setAsking] = useState<AdminRunnerRow | null>(null);
  const [bulk, setBulk] = useState<AdminRunnerRow[] | null>(null);
  const bulkItems = useMemo(() => (bulk ?? []).map((r) => ({ id: r.id, label: nameOf(r) })), [bulk]);
  const selection = useMemo(
    () => ({
      getId: (r: AdminRunnerRow) => r.id,
      isSelectable: canRevoke,
      actions: (selected: AdminRunnerRow[]) => (
        <Button variant="default" size="xs" onClick={() => setBulk(selected)}>
          Revoke {selected.length}
        </Button>
      ),
    }),
    [],
  );
  return (
    <div ref={top}>
    <SectionCard id="runners" title="Runners" description={data?.length ? `${data.filter((r) => r.online).length} of ${data.length} online` : "Where runs launch: a runner is one user's login node"} icon="terminal" section="home" collapsible={!phone}>
      {error ? (
        <ErrorPanel onRetry={load}>The runners could not be read. {error}</ErrorPanel>
      ) : !data ? (
        <SkeletonRows />
      ) : data.length === 0 ? (
        <EmptyState icon="terminal">No runner is registered.</EmptyState>
      ) : (
        <AdminTable
          bare
          cards
          label="Runners"
          rows={data}
          rowKey={(r) => r.id}
          rowLabel={nameOf}
          columns={columns}
          storageKey="spectio.admin.runners.columns.v2"
          defaultSort={{ key: "host" }}
          searchText={(r) => `${nameOf(r)} ${r.version ?? ""} ${r.status} ${connection(r)} ${ownerOf(r.owner_principal_id)}`}
          searchPlaceholder="Search runners"
          selection={selection}
          renderDetail={(r) => (
            <div className="sp-admin-open">
              <Facts
                across
                items={[
                  { label: "Runner ID", value: <span className="sp-mono">{r.id}</span> },
                  { label: "Version", value: r.version ?? "—" },
                  { label: "Last contact", value: r.last_seen_at ? <Ago iso={r.last_seen_at} /> : "—" },
                  { label: "Registration", value: r.status },
                  { label: "Connection", value: connection(r) },
                  { label: "Owner", value: ownerOf(r.owner_principal_id) },
                ]}
              />
              {canRevoke(r) && (
                <div className="sp-admin-acts">
                  <Button variant="light" color="failed" leftSection={<Icon name="cross" />} onClick={() => setAsking(r)}>
                    Revoke
                  </Button>
                  <span className="sp-muted">Ends its credential; the owner registers it again.</span>
                </div>
              )}
            </div>
          )}
          rowActions={(r) =>
            canRevoke(r) && (
              <ActionIcon variant="subtle" color="gray" onClick={() => setAsking(r)} aria-label={`Revoke ${nameOf(r)}`}>
                <Icon name="cross" />
              </ActionIcon>
            )
          }
        />
      )}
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
    </SectionCard>
    </div>
  );
}

import { Button } from "@mantine/core";
import { useMemo, useState } from "react";
import { type AdminUser, disableUser, listUsers } from "../api";
import { Icon } from "../icons";
import { Ago } from "../shell/Ago";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminPage } from "./AdminPage";
import { BulkActionModal } from "./BulkActionModal";
import { ConfirmModal } from "./ConfirmModal";
import { CreateUserModal } from "./CreateUserModal";
import { Facts } from "./Facts";
import { useLoad } from "./useLoad";

type Col = "email" | "role" | "status" | "added";

const nameOf = (u: AdminUser) => u.email ?? u.principal_id;
const COLUMNS: AdminTableColumn<AdminUser, Col>[] = [
  { key: "email", label: "Email", alwaysVisible: true, sortValue: nameOf, render: nameOf },
  { key: "role", label: "Role", sortValue: (u) => u.instance_role, render: (u) => (u.instance_role === "admin" ? "Admin" : "User") },
  { key: "status", label: "Status", sortValue: (u) => (u.disabled_at ? "Disabled" : "Active"), render: (u) => (u.disabled_at ? "Disabled" : "Active") },
  { key: "added", label: "Added", sortValue: (u) => Date.parse(u.created_at), render: (u) => <Ago iso={u.created_at} /> },
];

/** Users (P4 §2, §4): who may sign in. Spectio is invite-only: an admin adds an email address, and
 * the person signs in with it through the identity provider. Disabling ends their access. */
export function UsersPage() {
  const { data, error, load } = useLoad(listUsers);
  const [inviting, setInviting] = useState(false);
  const [asking, setAsking] = useState<AdminUser | null>(null);
  const [bulk, setBulk] = useState<AdminUser[] | null>(null);
  const bulkItems = useMemo(() => (bulk ?? []).map((u) => ({ id: u.principal_id, label: nameOf(u) })), [bulk]);
  const selection = useMemo(
    () => ({
      getId: (u: AdminUser) => u.principal_id,
      isSelectable: (u: AdminUser) => !u.disabled_at,
      actions: (selected: AdminUser[]) => (
        <Button variant="default" size="xs" onClick={() => setBulk(selected)}>
          Disable {selected.length}
        </Button>
      ),
    }),
    [],
  );
  return (
    <AdminPage title="Users" sub="Who can sign in: invite people by email, disable who should not">
      {error ? (
        <ErrorPanel onRetry={load}>The users could not be read. {error}</ErrorPanel>
      ) : !data ? (
        <SkeletonRows />
      ) : (
        <AdminTable
          label="Users"
          rows={data.items}
          rowKey={(u) => u.principal_id}
          rowLabel={nameOf}
          columns={COLUMNS}
          storageKey="spectio.admin.users.columns.v1"
          defaultSort={{ key: "email" }}
          searchText={(u) => `${nameOf(u)} ${u.instance_role} ${u.disabled_at ? "disabled" : "active"}`}
          searchPlaceholder="Search users"
          emptyLabel="No one is invited yet. Use Invite user."
          toolbarExtra={
            <Button size="sm" leftSection={<Icon name="userPlus" />} onClick={() => setInviting(true)}>
              Invite user
            </Button>
          }
          selection={selection}
          renderDetail={(u) => (
            <Facts
              items={[
                { label: "User ID", value: <span className="sp-mono">{u.principal_id}</span> },
                { label: "Role", value: u.instance_role === "admin" ? "Admin" : "User" },
                { label: "Status", value: u.disabled_at ? <>Disabled <Ago iso={u.disabled_at} /></> : "Active" },
                { label: "Added", value: <Ago iso={u.created_at} /> },
              ]}
            />
          )}
          rowActions={(u) =>
            !u.disabled_at && (
              <Button variant="default" size="xs" onClick={() => setAsking(u)} aria-label={`Disable ${nameOf(u)}`}>
                Disable
              </Button>
            )
          }
        />
      )}
      <CreateUserModal opened={inviting} onClose={() => setInviting(false)} onCreated={() => (setInviting(false), load())} />
      <ConfirmModal
        title="Disable this user?"
        confirm="Disable"
        opened={asking !== null}
        onClose={() => setAsking(null)}
        onConfirm={() => disableUser(asking!.principal_id).then(load)}
      >
        {asking && nameOf(asking)} will be signed out and cannot sign in again until an admin lets them back in. Their runs stay.
      </ConfirmModal>
      <BulkActionModal
        opened={bulk !== null}
        verb={{ base: "Disable", ing: "Disabling", done: "disabled" }}
        noun="users"
        nounSingular="user"
        items={bulkItems}
        note="They are signed out and cannot sign in again until an admin lets them back in. Their runs stay."
        onRun={disableUser}
        onDone={load}
        onClose={() => setBulk(null)}
      />
    </AdminPage>
  );
}

import { Badge, Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { type AdminUser, disableUser, listAdminGroups, listUsers } from "../api";
import { Icon } from "../icons";
import { Ago } from "../shell/Ago";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminPage, AdminPanel, AdminSplit } from "./AdminPage";
import { BulkActionModal } from "./BulkActionModal";
import { ConfirmModal } from "./ConfirmModal";
import { CreateUserModal } from "./CreateUserModal";
import { Facts } from "./Facts";
import { useLoad } from "./useLoad";
import { useSelected } from "./useSelected";

// Adapted from depictio depictio/viewer/src/admin/groups/GroupsWorkspace.tsx and GroupDetailPanel.tsx
// (MIT, same author): the master-detail layout, here for users.

const nameOf = (u: AdminUser) => u.email ?? u.principal_id;
const roleOf = (u: AdminUser) => (u.instance_role === "admin" ? "Admin" : "User");
const statusOf = (u: AdminUser) => (u.disabled_at ? "Disabled" : "Active");

/** Users (P4 §2, §4): who may sign in. Spectio is invite-only: an admin adds an email address, and
 * the person signs in with it through the identity provider. Disabling ends their access. */
export function UsersPage() {
  const { data, error, load } = useLoad(listUsers);
  // the groups a user is in: best effort, the detail shows none if the read fails
  const { data: groups } = useLoad(listAdminGroups);
  const [openId, open] = useSelected("u");
  const [inviting, setInviting] = useState(false);
  const [asking, setAsking] = useState<AdminUser | null>(null);
  const [bulk, setBulk] = useState<AdminUser[] | null>(null);
  const bulkItems = useMemo(() => (bulk ?? []).map((u) => ({ id: u.principal_id, label: nameOf(u) })), [bulk]);
  const columns = useMemo<AdminTableColumn<AdminUser, "email" | "role" | "status">[]>(
    () => [
      {
        key: "email",
        label: "Email",
        alwaysVisible: true,
        sortValue: nameOf,
        render: (u) => (
          <button type="button" className="sp-admin-pick" aria-current={u.principal_id === openId || undefined} onClick={() => open(u.principal_id)}>
            <Icon name="person" />
            {nameOf(u)}
          </button>
        ),
      },
      { key: "role", label: "Role", sortValue: roleOf, render: roleOf },
      { key: "status", label: "Status", sortValue: statusOf, render: (u) => <Badge variant="light" color={u.disabled_at ? "gray" : "green"}>{statusOf(u)}</Badge> },
    ],
    [openId, open],
  );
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
  const user = data?.items.find((u) => u.principal_id === openId) ?? null;
  const memberOf = user && (groups?.items ?? []).filter((g) => g.members.some((m) => m.principal_id === user.principal_id));
  return (
    <AdminPage title="Users" sub="Who can sign in: invite people by email, disable who should not">
      {error ? (
        <AdminPanel>
          <ErrorPanel onRetry={load}>The users could not be read. {error}</ErrorPanel>
        </AdminPanel>
      ) : !data ? (
        <AdminPanel>
          <SkeletonRows />
        </AdminPanel>
      ) : (
        <AdminSplit
          list={
            <AdminPanel label="Users" className="sp-admin-master">
              <AdminTable
                embedded
                label="Users"
                rows={data.items}
                rowKey={(u) => u.principal_id}
                rowLabel={nameOf}
                columns={columns}
                storageKey="spectio.admin.users.columns.v2"
                defaultSort={{ key: "email" }}
                searchText={(u) => `${nameOf(u)} ${u.instance_role} ${statusOf(u)}`}
                searchPlaceholder="Search users"
                emptyLabel="No one is invited yet. Use Invite user."
                toolbarExtra={
                  <Button size="sm" variant="light" leftSection={<Icon name="userPlus" />} onClick={() => setInviting(true)}>
                    Invite user
                  </Button>
                }
                selection={selection}
                onRowClick={(u) => open(u.principal_id)}
                isActive={(u) => u.principal_id === openId}
              />
            </AdminPanel>
          }
          detail={
            user ? (
              <AdminPanel label={`User ${nameOf(user)}`} className="sp-admin-detail">
                <header className="sp-admin-dhead">
                  <span className="sp-admin-chip" aria-hidden="true">
                    <Icon name="person" size="nav" />
                  </span>
                  <h2 className="sp-admin-dtitle">{nameOf(user)}</h2>
                  <Badge variant="light" color={user.disabled_at ? "gray" : "green"}>
                    {statusOf(user)}
                  </Badge>
                  {!user.disabled_at && (
                    <Button className="sp-admin-dend" variant="light" color="red" leftSection={<Icon name="power" />} onClick={() => setAsking(user)} aria-label={`Disable ${nameOf(user)}`}>
                      Disable
                    </Button>
                  )}
                </header>
                <Facts
                  items={[
                    { label: "Email", value: user.email ?? "—" },
                    { label: "User ID", value: <span className="sp-mono">{user.principal_id}</span> },
                    { label: "Role", value: roleOf(user) },
                    { label: "Status", value: user.disabled_at ? <>Disabled <Ago iso={user.disabled_at} /></> : "Active" },
                    { label: "Added", value: <Ago iso={user.created_at} /> },
                  ]}
                />
                <div className="sp-admin-section">
                  <h3 className="sp-admin-shead">
                    <Icon name="group" />
                    Groups
                    <span className="sp-admin-count">{memberOf?.length ?? 0}</span>
                  </h3>
                  {memberOf && memberOf.length > 0 ? (
                    <ul className="sp-admin-members" aria-label={`Groups of ${nameOf(user)}`}>
                      {memberOf.map((g) => (
                        <li key={g.id}>
                          <Link to="/admin/groups" search={{ g: g.id } as never} className="sp-admin-who">
                            <Icon name="group" />
                            {g.name}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="sp-muted">Not in a group.</p>
                  )}
                </div>
                <p className="sp-muted sp-admin-note">Disabling signs the user out and blocks the next sign-in; their runs stay.</p>
              </AdminPanel>
            ) : (
              <AdminPanel className="sp-admin-detail">
                <p className="sp-admin-pick-empty">{openId ? "This user no longer exists." : "Select a user to see their role and groups."}</p>
              </AdminPanel>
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

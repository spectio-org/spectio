import { ActionIcon, Button, SegmentedControl, VisuallyHidden } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useWho } from "../access";
import { type AdminUser, disableUser, enableUser, listAdminGroups, listUsers } from "../api";
import { Icon } from "../icons";
import { Ago } from "../shell/Ago";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { Tag } from "../shell/ui";
import { AdminPage } from "./AdminPage";
import { BulkActionModal } from "./BulkActionModal";
import { ConfirmModal } from "./ConfirmModal";
import { CreateUserModal } from "./CreateUserModal";
import { Facts } from "./Facts";
import { useLoad } from "./useLoad";
import { useSelected } from "./useSelected";

const nameOf = (u: AdminUser) => u.email ?? u.principal_id;
const roleOf = (u: AdminUser) => (u.instance_role === "admin" ? "Admin" : "User");
const statusOf = (u: AdminUser) => (u.disabled_at ? "Disabled" : "Active");
const statusTag = (u: AdminUser) => <Tag tone={u.disabled_at ? "neutral" : "ok"}>{statusOf(u)}</Tag>;
const STATES = ["All", "Active", "Disabled"] as const;
type State = (typeof STATES)[number];

/** Users (P4 §2, §4): who may sign in. Spectio is invite-only: an admin adds an email address, and
 * the person signs in with it through the identity provider. Disabling ends their access. */
export function UsersPage() {
  const { data, error, load } = useLoad(listUsers);
  // the groups a user is in: best effort, the detail shows none if the read fails
  const { data: groups } = useLoad(listAdminGroups);
  const [openId, open] = useSelected("u");
  const me = useWho().access.id;
  const [state, setState] = useState<State>("All");
  const [inviting, setInviting] = useState(false);
  const [asking, setAsking] = useState<AdminUser | null>(null);
  const [enabling, setEnabling] = useState<AdminUser | null>(null);
  const [bulk, setBulk] = useState<AdminUser[] | null>(null);
  const bulkItems = useMemo(() => (bulk ?? []).map((u) => ({ id: u.principal_id, label: nameOf(u) })), [bulk]);
  const groupsOf = useMemo(() => {
    const of = new Map<string, NonNullable<typeof groups>["items"]>();
    for (const g of groups?.items ?? []) for (const m of g.members) of.set(m.principal_id, [...(of.get(m.principal_id) ?? []), g]);
    return of;
  }, [groups]);
  const columns = useMemo<AdminTableColumn<AdminUser, "email" | "role" | "status" | "groups" | "added">[]>(
    () => [
      {
        key: "email",
        label: "Email",
        alwaysVisible: true,
        sortValue: nameOf,
        render: (u) => (
          <span className="sp-admin-who">
            <Icon name="person" />
            {nameOf(u)}
            {u.principal_id === me && <Tag tone="warn">You</Tag>}
          </span>
        ),
      },
      { key: "role", label: "Role", sortValue: roleOf, render: (u) => <Tag tone={u.instance_role === "admin" ? "info" : "neutral"}>{roleOf(u)}</Tag> },
      { key: "status", label: "Status", sortValue: statusOf, render: statusTag },
      // "—": the groups could not be read
      { key: "groups", label: "Groups", sortValue: (u) => (groups ? (groupsOf.get(u.principal_id)?.length ?? 0) : null), render: (u) => (groups ? (groupsOf.get(u.principal_id)?.length ?? 0) : "—") },
      { key: "added", label: "Added", sortValue: (u) => Date.parse(u.created_at), render: (u) => <Ago iso={u.created_at} dateOnly /> },
    ],
    [me, groups, groupsOf],
  );
  const selection = useMemo(
    () => ({
      getId: (u: AdminUser) => u.principal_id,
      isSelectable: (u: AdminUser) => !u.disabled_at && u.principal_id !== me,
      actions: (selected: AdminUser[]) => (
        <Button variant="default" size="xs" onClick={() => setBulk(selected)}>
          Disable {selected.length}
        </Button>
      ),
    }),
    [me],
  );
  const items = data?.items ?? [];
  const disabled = items.filter((u) => u.disabled_at).length;
  const counts: Record<State, number> = { All: items.length, Active: items.length - disabled, Disabled: disabled };
  const shown = useMemo(() => (data?.items ?? []).filter((u) => state === "All" || statusOf(u) === state), [data, state]);
  const detail = (u: AdminUser) => {
    const memberOf = groupsOf.get(u.principal_id) ?? [];
    return (
      <div role="group" aria-label={`User ${nameOf(u)}`} className="sp-admin-open">
        <Facts
          across
          items={[
            { label: "User ID", value: <span className="sp-mono">{u.principal_id}</span> },
            { label: "Added", value: <Ago iso={u.created_at} dateOnly /> },
            { label: "Role", value: roleOf(u) },
            { label: "Status", value: u.disabled_at ? <>Disabled <Ago iso={u.disabled_at} /></> : "Active" },
          ]}
        />
        <div>
          <h4 className="sp-admin-shead">Groups</h4>
          {memberOf.length > 0 ? (
            <ul className="sp-admin-chips" aria-label={`Groups of ${nameOf(u)}`}>
              {memberOf.map((g) => (
                <li key={g.id}>
                  <Link to="/admin/groups" search={{ g: g.id } as never} className="sp-admin-grouplink">
                    <Tag>{g.name}</Tag>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="sp-muted">{groups ? "Not in a group." : "The groups could not be read."}</p>
          )}
        </div>
        {!u.disabled_at && u.principal_id !== me && (
          <div className="sp-admin-acts">
            <Button variant="light" color="failed" leftSection={<Icon name="power" />} onClick={() => setAsking(u)}>
              Disable
            </Button>
            <span className="sp-muted">Signs the user out and blocks the next sign-in; their runs stay.</span>
          </div>
        )}
        {u.disabled_at && (
          <div className="sp-admin-acts">
            <Button variant="light" leftSection={<Icon name="power" />} onClick={() => setEnabling(u)}>
              Enable
            </Button>
            <span className="sp-muted">The user can sign in again.</span>
          </div>
        )}
      </div>
    );
  };
  return (
    <AdminPage title="Users" sub="Who can sign in" icon="person">
      {error ? (
        <ErrorPanel onRetry={load}>The users could not be read. {error}</ErrorPanel>
      ) : !data ? (
        <SkeletonRows />
      ) : (
        <>
          {openId && !items.some((u) => u.principal_id === openId) && <p role="status">This user no longer exists.</p>}
          <AdminTable
            bare
            cards
            hideCount
            label="Users"
            rows={shown}
            rowKey={(u) => u.principal_id}
            rowLabel={nameOf}
            columns={columns}
            storageKey="spectio.admin.users.columns.v3"
            defaultSort={{ key: "email" }}
            searchText={(u) => `${nameOf(u)} ${u.instance_role} ${statusOf(u)}`}
            searchPlaceholder="Search users"
            emptyLabel={items.length === 0 ? "No one is invited yet. Use Invite user." : `No ${state.toLowerCase()} user.`}
            toolbarExtra={
              <>
                <SegmentedControl
                  className="sp-seg"
                  size="sm"
                  aria-label="Show users"
                  value={state}
                  onChange={(v) => setState(v as State)}
                  data={STATES.map((value) => ({
                    value,
                    label: (
                      <>
                        {/* one name with a separator ("Active, 5"): spans would join it as "Active5" */}
                        <span className="sp-segment" aria-hidden="true">
                          {value}
                          <span className="sp-seg-count">{counts[value]}</span>
                        </span>
                        <VisuallyHidden>{`${value}, ${counts[value]}`}</VisuallyHidden>
                      </>
                    ),
                  }))}
                />
                <Button size="sm" variant="light" leftSection={<Icon name="userPlus" />} onClick={() => setInviting(true)}>
                  Invite user
                </Button>
              </>
            }
            selection={selection}
            rowActions={(u) =>
              u.disabled_at ? (
                <ActionIcon variant="subtle" color="gray" onClick={() => setEnabling(u)} aria-label={`Enable ${nameOf(u)}`}>
                  <Icon name="power" />
                </ActionIcon>
              ) : (
                u.principal_id !== me && (
                  <ActionIcon variant="subtle" color="gray" onClick={() => setAsking(u)} aria-label={`Disable ${nameOf(u)}`}>
                    <Icon name="power" />
                  </ActionIcon>
                )
              )
            }
            renderDetail={detail}
            initialOpen={openId}
            onToggleRow={(id, opening) => (opening ? open(id) : id === openId && open(null))}
          />
          <p className="sp-muted sp-admin-foot">
            {items.length} {items.length === 1 ? "user" : "users"} · {counts.Active} active · {disabled} disabled
          </p>
        </>
      )}
      <CreateUserModal opened={inviting} onClose={() => setInviting(false)} onCreated={() => (setInviting(false), load())} />
      <ConfirmModal
        title="Disable this user?"
        confirm="Disable"
        opened={asking !== null}
        onClose={() => setAsking(null)}
        onConfirm={() => disableUser(asking!.principal_id).then(load)}
      >
        {asking && nameOf(asking)} will be signed out and cannot sign in again. Their runs stay.
      </ConfirmModal>
      <ConfirmModal
        title="Enable this user?"
        confirm="Enable"
        color="blue"
        opened={enabling !== null}
        onClose={() => setEnabling(null)}
        onConfirm={() => enableUser(enabling!.principal_id).then(load)}
      >
        {enabling && nameOf(enabling)} will be able to sign in again. Their earlier sessions, access tokens and runner connections stay revoked.
      </ConfirmModal>
      <BulkActionModal
        opened={bulk !== null}
        verb={{ base: "Disable", ing: "Disabling", done: "disabled" }}
        noun="users"
        nounSingular="user"
        items={bulkItems}
        note="They are signed out and cannot sign in again. Their runs stay."
        onRun={disableUser}
        onDone={load}
        onClose={() => setBulk(null)}
      />
    </AdminPage>
  );
}

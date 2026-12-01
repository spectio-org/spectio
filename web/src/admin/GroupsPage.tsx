import { ActionIcon, Button, TextInput } from "@mantine/core";
import { type FormEvent, useId, useMemo, useState } from "react";
import { type AdminGroup, type AdminGroupMember, addGroupMember, deleteGroup, listAdminGroups, removeGroupMember } from "../api";
import { Icon } from "../icons";
import { Ago } from "../shell/Ago";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminPage, AdminPanel, AdminSplit } from "./AdminPage";
import { BulkActionModal } from "./BulkActionModal";
import { ConfirmModal } from "./ConfirmModal";
import { CreateGroupModal } from "./CreateGroupModal";
import { Facts } from "./Facts";
import { useDirectory } from "./useDirectory";
import { useLoad } from "./useLoad";
import { useSelected } from "./useSelected";

// Adapted from depictio depictio/viewer/src/admin/groups/GroupsWorkspace.tsx and GroupDetailPanel.tsx
// (MIT, same author): the groups list at the left, the open group's members at the right.

type Directory = ReturnType<typeof useDirectory>;

/** The detail of one group: its members, each removable, and a field to add one by email or user ID. */
function GroupDetail({ group, people, onChange, onProblem, onDelete }: { group: AdminGroup; people: Directory; onChange: () => void; onProblem: (p: string | null) => void; onDelete: () => void }) {
  const [who, setWho] = useState("");
  const listId = useId();
  const act = (what: string, call: Promise<unknown>) =>
    call.then(
      () => (onProblem(null), onChange(), true),
      (e: Error) => (onProblem(`${what} failed. ${e.message}`), false),
    );
  const add = (e: FormEvent) => {
    e.preventDefault();
    void act("Adding the member", addGroupMember(group.id, people.idOf(who))).then((ok) => ok && setWho(""));
  };
  const columns = useMemo<AdminTableColumn<AdminGroupMember, "member" | "role">[]>(
    () => [
      {
        key: "member",
        label: "Member",
        alwaysVisible: true,
        sortValue: (m) => people.nameOf(m.principal_id),
        render: (m) => (
          <span className="sp-admin-who">
            <Icon name="person" />
            {people.nameOf(m.principal_id)}
          </span>
        ),
      },
      { key: "role", label: "Role", sortValue: (m) => m.role, render: (m) => m.role },
    ],
    [people],
  );
  const open = new Set(group.members.map((m) => m.principal_id));
  return (
    <AdminPanel label={`Group ${group.name}`} className="sp-admin-detail">
      <header className="sp-admin-dhead">
        <span className="sp-admin-chip" aria-hidden="true">
          <Icon name="group" size="nav" />
        </span>
        <h2 className="sp-admin-dtitle">{group.name}</h2>
        <span className="sp-admin-count">{group.members.length === 1 ? "1 member" : `${group.members.length} members`}</span>
        <Button className="sp-admin-dend" variant="light" color="red" leftSection={<Icon name="trash" />} onClick={onDelete} aria-label={`Delete group ${group.name}`}>
          Delete group
        </Button>
      </header>
      <Facts
        items={[
          { label: "Group ID", value: <span className="sp-mono">{group.id}</span> },
          { label: "Source", value: group.source },
          { label: "Created", value: <Ago iso={group.created_at} /> },
        ]}
      />
      <div className="sp-admin-section">
        <h3 className="sp-admin-shead">
          <Icon name="group" />
          Members
          <span className="sp-admin-count">{group.members.length}</span>
        </h3>
        <AdminTable
          embedded
          label={`Members of ${group.name}`}
          rows={group.members}
          rowKey={(m) => m.principal_id}
          rowLabel={(m) => people.nameOf(m.principal_id)}
          columns={columns}
          storageKey="spectio.admin.group-members.columns.v1"
          defaultSort={{ key: "member" }}
          searchText={(m) => `${people.nameOf(m.principal_id)} ${m.principal_id}`}
          searchPlaceholder="Filter members"
          emptyLabel="No members yet."
          rowActions={(m) => (
            <ActionIcon variant="subtle" color="red" onClick={() => void act("Removing the member", removeGroupMember(group.id, m.principal_id))} aria-label={`Remove ${people.nameOf(m.principal_id)} from ${group.name}`}>
              <Icon name="trash" />
            </ActionIcon>
          )}
        />
      </div>
      <form className="sp-admin-addrow" onSubmit={add}>
        <TextInput
          aria-label={`Add a member to ${group.name} (email or user ID)`}
          placeholder="Type to search users"
          list={listId}
          leftSection={<Icon name="userPlus" />}
          required
          value={who}
          onChange={(e) => setWho(e.currentTarget.value)}
        />
        <datalist id={listId}>
          {people.users
            .filter((u) => u.email && !open.has(u.principal_id))
            .map((u) => (
              <option key={u.principal_id} value={u.email!} />
            ))}
        </datalist>
        <Button type="submit" variant="light" leftSection={<Icon name="plus" />} disabled={!who.trim()} aria-label={`Add member to ${group.name}`}>
          Add member
        </Button>
      </form>
    </AdminPanel>
  );
}

/** Groups (P4 §1, §4): what a run is shared with. Created and filled by an admin. */
export function GroupsPage() {
  const { data, error, load } = useLoad(listAdminGroups);
  const people = useDirectory();
  const [openId, open] = useSelected("g");
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState<AdminGroup | null>(null);
  const [bulk, setBulk] = useState<AdminGroup[] | null>(null);
  const bulkItems = useMemo(() => (bulk ?? []).map((g) => ({ id: g.id, label: g.name })), [bulk]);
  const columns = useMemo<AdminTableColumn<AdminGroup, "name" | "members">[]>(
    () => [
      {
        key: "name",
        label: "Group",
        alwaysVisible: true,
        sortValue: (g) => g.name,
        render: (g) => (
          <button type="button" className="sp-admin-pick" aria-current={g.id === openId || undefined} onClick={() => open(g.id)}>
            <Icon name="group" />
            {g.name}
          </button>
        ),
      },
      { key: "members", label: "Members", sortValue: (g) => g.members.length, render: (g) => g.members.length },
    ],
    [openId, open],
  );
  const selection = useMemo(
    () => ({
      getId: (g: AdminGroup) => g.id,
      actions: (selected: AdminGroup[]) => (
        <Button variant="default" size="xs" onClick={() => setBulk(selected)}>
          Delete {selected.length}
        </Button>
      ),
    }),
    [],
  );
  const group = data?.items.find((g) => g.id === openId) ?? null;
  return (
    <AdminPage title="Groups" sub="A run is shared with a group its owner belongs to">
      {problem && (
        <p role="alert" className="sp-admin-problem">
          {problem}
        </p>
      )}
      {error ? (
        <AdminPanel>
          <ErrorPanel onRetry={load}>The groups could not be read. {error}</ErrorPanel>
        </AdminPanel>
      ) : !data ? (
        <AdminPanel>
          <SkeletonRows />
        </AdminPanel>
      ) : (
        <AdminSplit
          list={
            <AdminPanel label="Groups" className="sp-admin-master">
              <AdminTable
                embedded
                label="Groups"
                rows={data.items}
                rowKey={(g) => g.id}
                rowLabel={(g) => g.name}
                columns={columns}
                storageKey="spectio.admin.groups.columns.v2"
                defaultSort={{ key: "name" }}
                searchText={(g) => `${g.name} ${g.source} ${g.members.map((m) => `${m.principal_id} ${people.nameOf(m.principal_id)}`).join(" ")}`}
                searchPlaceholder="Search groups"
                emptyLabel="No group yet. Use New group."
                toolbarExtra={
                  <Button size="sm" variant="light" leftSection={<Icon name="plus" />} onClick={() => setCreating(true)}>
                    New group
                  </Button>
                }
                selection={selection}
                onRowClick={(g) => open(g.id)}
                isActive={(g) => g.id === openId}
              />
            </AdminPanel>
          }
          detail={
            group ? (
              <GroupDetail key={group.id} group={group} people={people} onChange={load} onProblem={setProblem} onDelete={() => setAsking(group)} />
            ) : (
              <AdminPanel className="sp-admin-detail">
                <p className="sp-admin-pick-empty">{openId ? "This group no longer exists." : "Select a group to see its members."}</p>
              </AdminPanel>
            )
          }
        />
      )}
      <CreateGroupModal opened={creating} onClose={() => setCreating(false)} onCreated={() => (setCreating(false), setProblem(null), load())} />
      <ConfirmModal
        title="Delete this group?"
        confirm="Delete group"
        opened={asking !== null}
        onClose={() => setAsking(null)}
        onConfirm={() => deleteGroup(asking!.id).then(() => (asking!.id === openId && open(null), load()))}
      >
        {asking?.name} is deleted with its memberships; runs shared with it are no longer shared.
      </ConfirmModal>
      <BulkActionModal
        opened={bulk !== null}
        verb={{ base: "Delete", ing: "Deleting", done: "deleted" }}
        noun="groups"
        nounSingular="group"
        items={bulkItems}
        note="Each is deleted with its memberships; runs shared with it are no longer shared."
        onRun={deleteGroup}
        onDone={load}
        onClose={() => setBulk(null)}
      />
    </AdminPage>
  );
}

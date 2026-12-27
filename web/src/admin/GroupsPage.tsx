import { ActionIcon, Button, TextInput } from "@mantine/core";
import { type FormEvent, useId, useMemo, useState } from "react";
import { type AdminGroup, type AdminGroupMember, addGroupMember, deleteGroup, listAdminGroups, removeGroupMember } from "../api";
import { Icon } from "../icons";
import { Ago } from "../shell/Ago";
import { usePhone } from "../shell/layout";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminPage } from "./AdminPage";
import { BulkActionModal } from "./BulkActionModal";
import { ConfirmModal } from "./ConfirmModal";
import { CreateGroupModal } from "./CreateGroupModal";
import { Facts } from "./Facts";
import { useDirectory } from "./useDirectory";
import { useLoad } from "./useLoad";
import { useSelected } from "./useSelected";

// Adapted from depictio depictio/viewer/src/admin/groups/GroupDetailPanel.tsx (MIT, same author): a
// group's members and roles, here under its row.

type Directory = ReturnType<typeof useDirectory>;

/** The open row of one group: its members, each removable, and a field to add one by email or user ID. */
function GroupDetail({ group, people, onChange, onDelete }: { group: AdminGroup; people: Directory; onChange: () => void; onDelete: () => void }) {
  const [who, setWho] = useState("");
  const [removing, setRemoving] = useState<AdminGroupMember | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const listId = useId();
  const act = (what: string, call: Promise<unknown>) =>
    call.then(
      () => (setProblem(null), onChange(), true),
      (e: Error) => (setProblem(`${what} failed. ${e.message}`), false),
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
    <div role="group" aria-label={`Group ${group.name}`} className="sp-admin-open">
      <Facts
        across
        items={[
          { label: "Group ID", value: <span className="sp-mono">{group.id}</span> },
          { label: "Source", value: group.source },
          { label: "Created", value: <Ago iso={group.created_at} dateOnly /> },
        ]}
      />
      <div>
        <h4 className="sp-admin-shead">Members</h4>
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
            <ActionIcon variant="subtle" color="red" onClick={() => setRemoving(m)} aria-label={`Remove ${people.nameOf(m.principal_id)} from ${group.name}`}>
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
          error={problem}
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
      <ConfirmModal
        title="Remove this member?"
        confirm="Remove"
        opened={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => removeGroupMember(group.id, removing!.principal_id).then(() => onChange())}
      >
        {removing && people.nameOf(removing.principal_id)} leaves {group.name} and loses the runs shared with it.
      </ConfirmModal>
      <div className="sp-admin-acts">
        <Button variant="light" color="failed" leftSection={<Icon name="trash" />} onClick={onDelete} aria-label={`Delete group ${group.name}`}>
          Delete group
        </Button>
      </div>
    </div>
  );
}

/** Groups (P4 §1, §4): what a run is shared with. Created and filled by an admin. */
export function GroupsPage() {
  const { data, error, load } = useLoad(listAdminGroups);
  const people = useDirectory();
  const [openId, open] = useSelected("g");
  const phone = usePhone();
  const [creating, setCreating] = useState(false);
  const [asking, setAsking] = useState<AdminGroup | null>(null);
  const [bulk, setBulk] = useState<AdminGroup[] | null>(null);
  const bulkItems = useMemo(() => (bulk ?? []).map((g) => ({ id: g.id, label: g.name })), [bulk]);
  const columns = useMemo<AdminTableColumn<AdminGroup, "name" | "members" | "created">[]>(
    () => [
      {
        key: "name",
        label: "Group",
        alwaysVisible: true,
        sortValue: (g) => g.name,
        render: (g) => (
          <span className="sp-admin-who">
            <Icon name="group" />
            {g.name}
          </span>
        ),
      },
      // a card has no header to say what the number counts
      { key: "members", label: "Members", sortValue: (g) => g.members.length, render: (g) => (phone ? `${g.members.length} ${g.members.length === 1 ? "member" : "members"}` : g.members.length) },
      { key: "created", label: "Created", sortValue: (g) => Date.parse(g.created_at), render: (g) => <Ago iso={g.created_at} dateOnly /> },
    ],
    [phone],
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
  return (
    <AdminPage title="Groups" sub="A run is shared with a group its owner belongs to" icon="group">
      {error ? (
        <ErrorPanel onRetry={load}>The groups could not be read. {error}</ErrorPanel>
      ) : !data ? (
        <SkeletonRows />
      ) : (
        <>
          {openId && !data.items.some((g) => g.id === openId) && <p role="status">This group no longer exists.</p>}
          <AdminTable
            bare
            cards
            label="Groups"
            rows={data.items}
            rowKey={(g) => g.id}
            rowLabel={(g) => g.name}
            columns={columns}
            storageKey="spectio.admin.groups.columns.v3"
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
            rowActions={(g) => (
              <ActionIcon variant="subtle" color="gray" onClick={() => setAsking(g)} aria-label={`Delete ${g.name}`}>
                <Icon name="trash" />
              </ActionIcon>
            )}
            renderDetail={(g) => <GroupDetail group={g} people={people} onChange={load} onDelete={() => setAsking(g)} />}
            initialOpen={openId}
            onToggleRow={(id, opening) => (opening ? open(id) : id === openId && open(null))}
          />
        </>
      )}
      <CreateGroupModal opened={creating} onClose={() => setCreating(false)} onCreated={() => (setCreating(false), load())} />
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

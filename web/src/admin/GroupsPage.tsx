import { Button, TextInput } from "@mantine/core";
import { type FormEvent, useMemo, useState } from "react";
import { type AdminGroup, addGroupMember, deleteGroup, listAdminGroups, removeGroupMember } from "../api";
import { Icon } from "../icons";
import { Ago } from "../shell/Ago";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminPage } from "./AdminPage";
import { BulkActionModal } from "./BulkActionModal";
import { ConfirmModal } from "./ConfirmModal";
import { CreateGroupModal } from "./CreateGroupModal";
import { Facts } from "./Facts";
import { useLoad } from "./useLoad";

type Col = "name" | "members" | "source" | "created";

const COLUMNS: AdminTableColumn<AdminGroup, Col>[] = [
  { key: "name", label: "Name", alwaysVisible: true, sortValue: (g) => g.name, render: (g) => g.name },
  { key: "members", label: "Members", sortValue: (g) => g.members.length, render: (g) => g.members.length },
  { key: "source", label: "Source", sortValue: (g) => g.source, render: (g) => g.source },
  { key: "created", label: "Created", sortValue: (g) => Date.parse(g.created_at), render: (g) => <Ago iso={g.created_at} /> },
];

/** The detail of one group: its members, each removable, and a field to add one by user ID. */
function GroupDetail({ group, onChange, onProblem }: { group: AdminGroup; onChange: () => void; onProblem: (p: string | null) => void }) {
  const [who, setWho] = useState("");
  const act = (what: string, call: Promise<unknown>) =>
    call.then(
      () => (onProblem(null), onChange(), true),
      (e: Error) => (onProblem(`${what} failed. ${e.message}`), false),
    );
  const add = (e: FormEvent) => {
    e.preventDefault();
    void act("Adding the member", addGroupMember(group.id, who.trim())).then((ok) => ok && setWho(""));
  };
  return (
    <>
      <Facts items={[{ label: "Group ID", value: <span className="sp-mono">{group.id}</span> }]} />
      {group.members.length === 0 ? (
        <p className="sp-muted">No members yet.</p>
      ) : (
        <ul className="sp-admin-members" aria-label={`Members of ${group.name}`}>
          {group.members.map((m) => (
            <li key={m.principal_id}>
              <span className="sp-mono">{m.principal_id}</span>
              <Button variant="default" size="xs" onClick={() => void act("Removing the member", removeGroupMember(group.id, m.principal_id))} aria-label={`Remove ${m.principal_id} from ${group.name}`}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form className="sp-admin-form" onSubmit={add}>
        <TextInput label={`Add a member to ${group.name} (user ID)`} required value={who} onChange={(e) => setWho(e.currentTarget.value)} />
        <Button type="submit" variant="default" aria-label={`Add member to ${group.name}`}>
          Add member
        </Button>
      </form>
    </>
  );
}

/** Groups (P4 §1, §4): what a run is shared with. Created and filled by an admin. */
export function GroupsPage() {
  const { data, error, load } = useLoad(listAdminGroups);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState<AdminGroup | null>(null);
  const [bulk, setBulk] = useState<AdminGroup[] | null>(null);
  const bulkItems = useMemo(() => (bulk ?? []).map((g) => ({ id: g.id, label: g.name })), [bulk]);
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
    <AdminPage title="Groups" sub="A run is shared with a group its owner belongs to">
      {problem && (
        <p role="alert" className="sp-admin-problem">
          {problem}
        </p>
      )}
      {error ? (
        <ErrorPanel onRetry={load}>The groups could not be read. {error}</ErrorPanel>
      ) : !data ? (
        <SkeletonRows />
      ) : (
        <AdminTable
          label="Groups"
          rows={data.items}
          rowKey={(g) => g.id}
          rowLabel={(g) => g.name}
          columns={COLUMNS}
          storageKey="spectio.admin.groups.columns.v1"
          defaultSort={{ key: "name" }}
          searchText={(g) => `${g.name} ${g.source} ${g.members.map((m) => m.principal_id).join(" ")}`}
          searchPlaceholder="Search groups"
          emptyLabel="No group yet. Use New group."
          toolbarExtra={
            <Button size="sm" leftSection={<Icon name="plus" />} onClick={() => setCreating(true)}>
              New group
            </Button>
          }
          selection={selection}
          renderDetail={(g) => <GroupDetail group={g} onChange={load} onProblem={setProblem} />}
          rowActions={(g) => (
            <Button variant="default" size="xs" onClick={() => setAsking(g)} aria-label={`Delete group ${g.name}`}>
              Delete group
            </Button>
          )}
        />
      )}
      <CreateGroupModal opened={creating} onClose={() => setCreating(false)} onCreated={() => (setCreating(false), setProblem(null), load())} />
      <ConfirmModal title="Delete this group?" confirm="Delete group" opened={asking !== null} onClose={() => setAsking(null)} onConfirm={() => deleteGroup(asking!.id).then(load)}>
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

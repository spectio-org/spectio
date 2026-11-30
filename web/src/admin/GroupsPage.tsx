import { Button, TextInput } from "@mantine/core";
import { type FormEvent, useState } from "react";
import { type AdminGroup, addGroupMember, createGroup, deleteGroup, listAdminGroups, removeGroupMember } from "../api";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminPage, Confirm } from "./AdminPage";
import { useLoad } from "./useLoad";

/** One group: its members, each removable, a field to add one by user ID, and Delete. */
function Group({ group, onChange, onProblem }: { group: AdminGroup; onChange: () => void; onProblem: (p: string | null) => void }) {
  const [who, setWho] = useState("");
  const [deleting, setDeleting] = useState(false);
  const act = (what: string, call: Promise<unknown>) =>
    call.then(
      () => (onProblem(null), onChange()),
      (e: Error) => onProblem(`${what} failed. ${e.message}`),
    );
  const add = (e: FormEvent) => {
    e.preventDefault();
    act("Adding the member", addGroupMember(group.id, who.trim())).then(() => setWho(""));
  };
  return (
    <section className="sp-admin-group" aria-labelledby={`g-${group.id}`}>
      <header>
        <h2 id={`g-${group.id}`}>{group.name}</h2>
        <Button variant="default" size="xs" onClick={() => setDeleting(true)} aria-label={`Delete group ${group.name}`}>
          Delete group
        </Button>
      </header>
      {group.members.length === 0 ? (
        <p className="sp-muted">No members yet.</p>
      ) : (
        <ul className="sp-admin-members" aria-label={`Members of ${group.name}`}>
          {group.members.map((m) => (
            <li key={m.principal_id}>
              <span className="sp-mono">{m.principal_id}</span>
              <Button variant="default" size="xs" onClick={() => act("Removing the member", removeGroupMember(group.id, m.principal_id))} aria-label={`Remove ${m.principal_id} from ${group.name}`}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form className="sp-admin-form" onSubmit={add}>
        <TextInput label={`Add a member to ${group.name} (user ID)`} required value={who} onChange={(e) => setWho(e.currentTarget.value)} />
        <Button type="submit" variant="default">
          Add member
        </Button>
      </form>
      <Confirm title="Delete this group?" confirm="Delete group" opened={deleting} onClose={() => setDeleting(false)} onConfirm={() => (setDeleting(false), act("Deleting the group", deleteGroup(group.id)))}>
        {group.name} is deleted with its memberships; runs shared with it are no longer shared.
      </Confirm>
    </section>
  );
}

/** Groups (P4 §1, §4): what a run is shared with. Created and filled by an admin. */
export function GroupsPage() {
  const { data, error, load } = useLoad(listAdminGroups);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const create = (e: FormEvent) => {
    e.preventDefault();
    createGroup(name.trim()).then(
      () => (setName(""), setProblem(null), load()),
      (err: Error) => setProblem(`Creating the group failed. ${err.message}`),
    );
  };
  return (
    <AdminPage title="Groups" sub="A run is shared with a group its owner belongs to">
      <form className="sp-admin-form" onSubmit={create}>
        <TextInput label="New group name" required value={name} onChange={(e) => setName(e.currentTarget.value)} />
        <Button type="submit">Create group</Button>
      </form>
      {problem && <p role="alert">{problem}</p>}
      {error ? (
        <ErrorPanel onRetry={load}>The groups could not be read. {error}</ErrorPanel>
      ) : !data ? (
        <SkeletonRows />
      ) : data.items.length === 0 ? (
        <EmptyState icon="person">No group yet. Create one above.</EmptyState>
      ) : (
        <div className="sp-admin-groups">
          {data.items.map((g) => (
            <Group key={g.id} group={g} onChange={load} onProblem={setProblem} />
          ))}
        </div>
      )}
    </AdminPage>
  );
}

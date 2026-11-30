import { Button, TextInput } from "@mantine/core";
import { type FormEvent, useState } from "react";
import { type AdminUser, disableUser, inviteUser, listUsers } from "../api";
import { Ago } from "../shell/Ago";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminPage, Confirm } from "./AdminPage";
import { useLoad } from "./useLoad";

/** Users (P4 §2, §4): who may sign in. Spectio is invite-only: an admin adds an email address, and
 * the person signs in with it through the identity provider. Disabling ends their access. */
export function UsersPage() {
  const { data, error, load } = useLoad(listUsers);
  const [email, setEmail] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState<AdminUser | null>(null);
  const invite = (e: FormEvent) => {
    e.preventDefault();
    inviteUser(email.trim()).then(
      () => (setEmail(""), setProblem(null), load()),
      (err: Error) => setProblem(`The invitation failed. ${err.message}`),
    );
  };
  const disable = () => {
    const user = asking;
    setAsking(null);
    if (user) disableUser(user.principal_id).then(() => (setProblem(null), load()), (err: Error) => setProblem(`Disabling failed. ${err.message}`));
  };
  return (
    <AdminPage title="Users" sub="Who can sign in: invite people by email, disable who should not">
      <form className="sp-admin-form" onSubmit={invite}>
        <TextInput label="Email address" type="email" required value={email} onChange={(e) => setEmail(e.currentTarget.value)} />
        <Button type="submit">Invite</Button>
      </form>
      {problem && <p role="alert">{problem}</p>}
      {error ? (
        <ErrorPanel onRetry={load}>The users could not be read. {error}</ErrorPanel>
      ) : !data ? (
        <SkeletonRows />
      ) : data.items.length === 0 ? (
        <EmptyState icon="person">No one is invited yet. Invite an email address above.</EmptyState>
      ) : (
        <div className="sp-table-wrap">
          <table className="sp-table">
            <caption className="sp-sr">Users</caption>
            <thead>
              <tr>
                <th scope="col">Email</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Added</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((user) => (
                <tr key={user.principal_id}>
                  <th scope="row">{user.email ?? user.principal_id}</th>
                  <td>{user.instance_role === "admin" ? "Admin" : "User"}</td>
                  <td>{user.disabled_at ? "Disabled" : "Active"}</td>
                  <td>
                    <Ago iso={user.created_at} />
                  </td>
                  <td>
                    {!user.disabled_at && (
                      <Button variant="default" size="xs" onClick={() => setAsking(user)} aria-label={`Disable ${user.email ?? user.principal_id}`}>
                        Disable
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Confirm title="Disable this user?" confirm="Disable" opened={asking !== null} onClose={() => setAsking(null)} onConfirm={disable}>
        {asking?.email ?? asking?.principal_id} will be signed out and cannot sign in again until an admin lets them back in. Their runs stay.
      </Confirm>
    </AdminPage>
  );
}

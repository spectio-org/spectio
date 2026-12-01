import { useEffect, useMemo, useState } from "react";
import { type AdminUser, listUsers } from "../api";

/** The users by ID, so a page can show an email where the server gives a `usr_` ID. The read is
 * best effort: if it fails, the pages show the IDs. */
export function useDirectory() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  useEffect(() => {
    let live = true;
    listUsers().then(
      (r) => live && setUsers(r.items),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => {
    const byId = new Map(users.map((u) => [u.principal_id, u]));
    return {
      users,
      /** The email of a user, else the ID given. */
      nameOf: (id: string | null) => (id === null ? "" : (byId.get(id)?.email ?? id)),
      /** The ID behind an email typed by an admin; any other text is taken as an ID. */
      idOf: (text: string) => users.find((u) => u.email?.toLowerCase() === text.trim().toLowerCase())?.principal_id ?? text.trim(),
    };
  }, [users]);
}

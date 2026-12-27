// Adapted from depictio depictio/viewer/src/chrome/ProfileBadge.tsx (MIT, same author)
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useWho } from "../../access";
import { ApiError, type Me } from "../../api";
import { ME_CHANGED, sharedMe } from "../../shared";
import { Avatar } from "./Avatar";

/** The caller's `GET /me`, read once and again when they change it (their picture); null until it
 * answers or when it fails. */
export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    let current = true;
    const load = (since = 0) =>
      sharedMe(since).then(
        (m) => current && setMe(m),
        // signed out: the name and picture go; any other failure keeps what was read
        (e: Error) => current && e instanceof ApiError && e.status === 401 && setMe(null),
      );
    const changed = (event: Event) => load((event as CustomEvent<number>).detail);
    load();
    window.addEventListener(ME_CHANGED, changed);
    return () => {
      current = false;
      window.removeEventListener(ME_CHANGED, changed);
    };
  }, []);
  return me;
}

/** The name a person is shown by: their display name, else the email, else the Unix user. A
 * display name that is just the server's Unix user (the bootstrap admin's) is not theirs. */
export function nameOf(me: Me | null): string {
  const p = me?.principal;
  const own = p?.display_name && p.display_name !== p.user ? p.display_name : null;
  return own || p?.email || p?.user || "Account";
}

const ROLES = { admin: "Admin", user: "User" } as const;

/** The sidebar's account entry: avatar, name and role, a plain link to the Account page (Sign out
 * is there; Admin has its own sidebar link). Folded to the rail, only the avatar shows (the sidebar
 * fades the text out, it stays in the accessibility tree, so the link keeps its name). */
export function ProfileBadge() {
  const me = useMe();
  const { central, access } = useWho();
  const name = nameOf(me);
  const role = central ? (access.role ? ROLES[access.role] : "") : "Single user";
  return (
    <Link to="/account" className="sp-acct">
      <Avatar name={name} src={me?.principal?.avatar_url} decorative />
      <span className="sp-acct-text sp-fade">
        <span className="sp-acct-name">{name}</span>
        {role && <span className="sp-acct-role">{role}</span>}
      </span>
    </Link>
  );
}

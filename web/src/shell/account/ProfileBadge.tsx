// Adapted from depictio depictio/viewer/src/chrome/ProfileBadge.tsx (MIT, same author)
import { Menu } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useIsAdmin, useWho } from "../../access";
import { type Me, signOut } from "../../api";
import { sharedMe } from "../../shared";
import { Icon } from "../../icons";
import { Avatar } from "./Avatar";

/** The caller's `GET /me`, read once; null until it answers or when it fails. */
export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    let current = true;
    sharedMe().then(
      (m) => current && setMe(m),
      () => {},
    );
    return () => {
      current = false;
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

/** The sidebar's account entry: avatar, name and role; its menu holds Account, Admin (for an
 * instance admin) and Sign out. Folded to the rail, only the avatar shows and the text stays in
 * the accessibility tree. */
export function ProfileBadge({ open }: { open: boolean }) {
  const me = useMe();
  const { central, access } = useWho();
  const admin = useIsAdmin();
  const [failed, setFailed] = useState<string | null>(null);
  const name = nameOf(me);
  const role = central ? (access.role ? ROLES[access.role] : "") : "Single user";
  const leave = () => {
    setFailed(null);
    signOut().then(
      () => window.location.assign("/"),
      (e: Error) => setFailed(e.message),
    );
  };
  return (
    <>
      <Menu position="right-end" offset={10} withinPortal shadow="md" width={200}>
        <Menu.Target>
          <button type="button" className="sp-acct">
            <Avatar name={name} />
            <span className={open ? "sp-acct-text" : "sp-sr"}>
              <span className="sp-acct-name">{name}</span>
              {role && <span className="sp-acct-role">{role}</span>}
            </span>
          </button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item component={Link} to="/account" leftSection={<Icon name="person" />}>
            Account
          </Menu.Item>
          {admin && (
            <Menu.Item component={Link} to="/admin/users" leftSection={<Icon name="shield" />}>
              Admin
            </Menu.Item>
          )}
          <Menu.Divider />
          <Menu.Item leftSection={<Icon name="power" />} onClick={leave}>
            Sign out
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      {failed && (
        <span role="alert" className="sp-foot-text">
          Could not sign out. {failed}
        </span>
      )}
    </>
  );
}

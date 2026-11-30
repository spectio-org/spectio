import { createContext, useContext } from "react";
import { type Access, NO_ACCESS } from "./api";

/** Who is using the app, read once by the shell (like `ServerContext`): `central` is the server's
 * multi-user mode, `access` the caller's id, role and groups there. Single mode, and a read that
 * has not answered, are `{ central: false, access: NO_ACCESS }`: nothing multi-user shows. */
export interface Who {
  central: boolean;
  access: Access;
  /** The mode has been read: until then an admin page waits instead of saying "not available". */
  ready: boolean;
}
export const SINGLE: Who = { central: false, access: NO_ACCESS, ready: false };
export const AccessContext = createContext<Who>(SINGLE);
export const useWho = () => useContext(AccessContext);
/** An instance admin in central mode. */
export const useIsAdmin = () => {
  const { central, access } = useWho();
  return central && access.role === "admin";
};

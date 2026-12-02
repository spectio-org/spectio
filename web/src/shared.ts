// One request for what several parts of a page show (the shell's sidebar, bell and avatar, and the
// page itself): `GET /me`, `GET /me/notifications` and `GET /runs:summary`. Callers that ask while
// the request is out, or within FRESH_MS of its answer, share it. A refresh for a frame of the live
// stream (`since`, its number from `useFrames`; `nextSeq()` for a retry) goes to the server again,
// unless the held request was already made for that frame or a later one (the sidebar and the page
// both refresh on it).
import { type Me, type Notifications, type Summary, getMe, listNotifications, runsSummary } from "./api";

const FRESH_MS = 2000;
const entries = new Map<string, { since: number; at: number; pending: boolean; answer: Promise<unknown> }>();

export function shared<T>(key: string, read: () => Promise<T>, since = 0): Promise<T> {
  const held = entries.get(key);
  const now = Date.now();
  const reusable = since ? held && held.since >= since : held && (held.pending || now - held.at < FRESH_MS);
  if (held && reusable) return held.answer as Promise<T>;
  const entry = { since, at: now, pending: true, answer: null as unknown as Promise<T> };
  entry.answer = read().then(
    (value) => ((entry.at = Date.now()), (entry.pending = false), value),
    (error) => {
      // A failure is not kept: the next caller asks again
      if (entries.get(key) === entry) entries.delete(key);
      throw error;
    },
  );
  entries.set(key, entry);
  return entry.answer as Promise<T>;
}

/** For tests: forget what was read. */
export const resetShared = () => entries.clear();

export const sharedMe = (since = 0): Promise<Me> => shared("me", () => getMe(), since);
export const sharedNotifications = (since = 0): Promise<Notifications> => shared("notifications", () => listNotifications(), since);
export const sharedSummary = (since = 0): Promise<Summary> => shared("summary", () => runsSummary(), since);

/** Fired when the caller's own `/me` changed (their picture): the parts that show it read it again. */
export const ME_CHANGED = "spectio:me-changed";
export const announceMeChanged = (seq: number) => window.dispatchEvent(new CustomEvent<number>(ME_CHANGED, { detail: seq }));

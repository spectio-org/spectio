import { useCallback, useEffect, useState } from "react";
import { ApiError, type Revisions, listRevisions } from "../api";

export type RevisionsState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; data: Revisions }
  | { status: "error"; reason: string };

/** Only a Git location has tags and branches: not a directory, not a module, not empty. */
export const listable = (location: string) => {
  const text = location.trim();
  return text !== "" && !text.startsWith("/") && !text.startsWith("~") && !text.startsWith(".");
};

const reasonOf = (e: unknown) => (e instanceof ApiError ? (e.errors[0]?.message ?? e.message) : e instanceof Error ? e.message : "the request failed");

/** The tags and branches of `location`, read once `enabled` is true (a dropdown that is open, a tab
 * that is shown) and again when the location changes or after `retry`. A failure is not kept: the
 * next `enabled` reads again. */
export function useRevisions(location: string, enabled: boolean): RevisionsState & { retry: () => void } {
  const [held, setHeld] = useState<{ location: string; state: RevisionsState }>({ location: "", state: { status: "idle" } });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const wanted = location.trim();
  const ok = listable(wanted);

  useEffect(() => {
    if (!enabled || !ok) return;
    if (held.location === wanted && (held.state.status === "ready" || held.state.status === "loading")) return;
    const stop = new AbortController();
    setHeld({ location: wanted, state: { status: "loading" } });
    listRevisions(wanted, stop.signal).then(
      (data) => setHeld({ location: wanted, state: { status: "ready", data } }),
      (e) => {
        if (!stop.signal.aborted) setHeld({ location: wanted, state: { status: "error", reason: reasonOf(e) } });
      },
    );
    return () => stop.abort();
    // `held` is what this effect writes: it must not restart it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ok, wanted, attempt]);

  const state: RevisionsState = ok && held.location === wanted ? held.state : { status: "idle" };
  return { ...state, retry };
}

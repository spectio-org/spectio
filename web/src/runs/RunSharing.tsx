import { Button, Checkbox, Modal } from "@mantine/core";
import { useCallback, useEffect, useState } from "react";
import { type Who, useWho } from "../access";
import { type RunDetail, type RunHistoryEvent, type RunShare, addShare, getRunHistory, listShares, removeShare } from "../api";
import { Ago } from "../shell/Ago";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";

// Run sharing in central mode (P4 §1, §4; lot 4): the owner shares a run with groups they belong
// to; everyone who can read it sees whom it is shared with; the History tab lists the actions
// users took on it (lot 5). Nothing here shows in single mode.

/** The groups the run is shared with, read for everyone who can read the run; `[]` in single mode. */
export function useShares(runId: string) {
  const { central } = useWho();
  const [shares, setShares] = useState<RunShare[]>([]);
  const load = useCallback(() => {
    if (central) listShares(runId).then((r) => setShares(r.items), () => setShares([]));
  }, [central, runId]);
  useEffect(load, [load]);
  return { shares, load };
}

/** Whether the caller owns the run: the one who may share it. */
export function useOwns(run: RunDetail): boolean {
  const who = useWho();
  return who.central && mayChange(who, run);
}

/** Whether the caller may change the run (`authz.can` write): everyone in single mode, its owner
 * alone in central mode — not an admin, a tutor or a member of a group it is shared with. */
export function mayChange({ central, access }: Who, run: RunDetail): boolean {
  return !central || (access.id !== null && run.owner_principal_id === access.id);
}

/** The "Shared with …" chip under the header's run line. */
export function SharedWith({ shares }: { shares: RunShare[] }) {
  if (shares.length === 0) return null;
  return <span className="sp-chip">Shared with {shares.map((s) => s.group.name).join(", ")}</span>;
}

/** The owner's Share button and its dialog: the owner's groups as checkboxes, each change saved at once. */
export function ShareButton({ run, shares, onChange, fullWidth }: { run: RunDetail; shares: RunShare[]; onChange: () => void; fullWidth?: boolean }) {
  const { access } = useWho();
  const [opened, setOpened] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const shared = new Set(shares.map((s) => s.group.id));
  const toggle = (id: string, on: boolean) =>
    (on ? addShare(run.id, id) : removeShare(run.id, id)).then(
      () => (setProblem(null), onChange()),
      (e: Error) => setProblem(`Sharing failed. ${e.message}`),
    );
  return (
    <>
      <Button variant="default" onClick={() => setOpened(true)} fullWidth={fullWidth}>
        Share
      </Button>
      <Modal opened={opened} onClose={() => setOpened(false)} title="Share this run" returnFocus centered classNames={{ title: "sp-sheet-title" }}>
        <p>Members of the groups you tick can read this run. They cannot change it.</p>
        {access.groups.length === 0 ? (
          <p className="sp-muted">You belong to no group. An admin adds you to one first.</p>
        ) : (
          <fieldset className="sp-share-groups">
            <legend className="sp-sr">Groups to share with</legend>
            {access.groups.map((g, i) => (
              <Checkbox key={g.id} label={g.name} checked={shared.has(g.id)} onChange={(e) => toggle(g.id, e.currentTarget.checked)} data-autofocus={i === 0 || undefined} mb="xs" />
            ))}
          </fieldset>
        )}
        {problem && <p role="alert">{problem}</p>}
        <div className="sp-dialog-foot">
          <Button variant="default" onClick={() => setOpened(false)}>
            Done
          </Button>
        </div>
      </Modal>
    </>
  );
}

/** What an `api` event of a run says, in words; an unknown type shows its own name. */
function actionWords(e: RunHistoryEvent): string {
  const group = typeof e.payload?.group === "string" ? ` with group ${e.payload.group}` : "";
  const known: Record<string, string> = {
    "spectio.run.shared": `Shared${group}`,
    "spectio.run.unshared": `Stopped sharing${group}`,
  };
  return known[e.type] ?? e.type.replace(/^spectio\.run\./, "");
}

/** The History tab: the user actions on the run, oldest first, each with who did it. */
export function HistoryPanel({ runId }: { runId: string }) {
  const { access } = useWho();
  const [items, setItems] = useState<RunHistoryEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    getRunHistory(runId).then((r) => setItems(r.items), (e: Error) => setError(e.message));
  }, [runId]);
  useEffect(load, [load]);
  if (error) return <ErrorPanel onRetry={load}>The history could not be read. {error}</ErrorPanel>;
  if (!items) return <SkeletonRows />;
  if (items.length === 0) return <EmptyState icon="clock">No one has acted on this run yet.</EmptyState>;
  return (
    <div className="sp-table-wrap">
      <table className="sp-table">
        <caption className="sp-sr">History of the run</caption>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Who</th>
            <th scope="col">Action</th>
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={e.seq}>
              <td>
                <Ago iso={e.created_at} />
              </td>
              <td className="sp-mono">{e.actor_principal_id === access.id && access.id ? "You" : (e.actor_principal_id ?? e.actor_kind ?? "—")}</td>
              <th scope="row">{actionWords(e)}</th>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

import { Button } from "@mantine/core";
import { useState } from "react";
import { type RunnerRow, listRunners, revokeRunner } from "../api";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminPage, Confirm } from "./AdminPage";
import { useLoad } from "./useLoad";

const read = () => listRunners().then((r) => r.runners);

/** Runners (P4 §3): the runners `GET /runners` lists (the caller's own until the server lists every user's), with their state. Revoke ends a runner's
 * credential; it connects again only with a new registration token from its owner's Profile. */
export function RunnersPage() {
  const { data, error, load } = useLoad(read);
  const [asking, setAsking] = useState<RunnerRow | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const revoke = () => {
    const runner = asking;
    setAsking(null);
    if (runner) revokeRunner(runner.id).then(() => (setProblem(null), load()), (e: Error) => setProblem(`Revoking failed. ${e.message}`));
  };
  return (
    <AdminPage title="Runners" sub="Where runs launch: a runner is one user's login node">
      {problem && <p role="alert">{problem}</p>}
      {error ? (
        <ErrorPanel onRetry={load}>The runners could not be read. {error}</ErrorPanel>
      ) : !data ? (
        <SkeletonRows />
      ) : data.length === 0 ? (
        <EmptyState icon="terminal">No runner is registered.</EmptyState>
      ) : (
        <div className="sp-table-wrap">
          <table className="sp-table">
            <caption className="sp-sr">Runners</caption>
            <thead>
              <tr>
                <th scope="col">Host</th>
                <th scope="col">Version</th>
                <th scope="col">Status</th>
                <th scope="col">Connection</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <th scope="row">{r.host ?? r.id}</th>
                  <td>{r.version ?? "—"}</td>
                  <td>{r.status}</td>
                  <td>{r.online ? "Online" : "Offline"}</td>
                  <td>
                    <Button variant="default" size="xs" onClick={() => setAsking(r)} aria-label={`Revoke ${r.host ?? r.id}`}>
                      Revoke
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Confirm title="Revoke this runner?" confirm="Revoke" opened={asking !== null} onClose={() => setAsking(null)} onConfirm={revoke}>
        {asking?.host ?? asking?.id} is disconnected and its credential stops working. Its owner registers it again with a new token.
      </Confirm>
    </AdminPage>
  );
}

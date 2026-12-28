import "./environment.css";
import { Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { type ClusterFacts, type ExecutionProfile, type PerfSummary, getClusterFacts, getHealth, getPerfSummary } from "../api";
import { label } from "../environments/fields";
import { Icon } from "../icons";
import { Ago } from "../shell/Ago";
import { usePhone } from "../shell/layout";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { SectionCard, Tag } from "../shell/ui";
import { askedBy, gpus, idleOf, longest, oneNode, usedPartitions } from "./partitions";
import { profileTo } from "./search";

// Where a compute's runs can go now (ui-spec §4.8.2; board Proposal-Environments-A): the cluster's
// partitions, the free space of the runs folder and the last week's runs. Each is read on its own, so
// that nothing of the page waits for it.

/** `GET /cluster/facts`, read once (no polling: they are kept ten minutes, and `fetched_at` says
 * their age). With one user they are the server's own host's; with several, the caller's runner's.
 * A host with no SLURM is `failed` for the partitions, and still says its runs folder. */
export function useClusterFacts(enabled: boolean) {
  const [state, setState] = useState<{ facts: ClusterFacts | null; failed: boolean }>({ facts: null, failed: false });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setState({ facts: null, failed: false });
    getClusterFacts().then(
      (facts) => live && setState({ facts, failed: !facts.scheduler }),
      () => live && setState({ facts: null, failed: true }),
    );
    return () => void (live = false);
  }, [enabled, round]);
  return { ...state, retry: useCallback(() => setRound((r) => r + 1), []) };
}

const bytes = (n: number) => (n >= 1024 ** 4 ? `${(n / 1024 ** 4).toFixed(1)} TiB` : `${(n / 1024 ** 3).toFixed(1)} GiB`);
export const freeOf = (runs: ClusterFacts["runs"]) =>
  runs && runs.free_bytes !== null && runs.total_bytes !== null ? `${bytes(runs.free_bytes)} of ${bytes(runs.total_bytes)}` : null;

/** The free space of the runs folder's disk as the server's health check says it, or null: refused,
 * absent and unreadable all say nothing. */
export function useFreeDisk(enabled: boolean): string | null {
  const [free, setFree] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    getHealth().then(
      (h) => {
        const said = h.checks.find((c) => c.id === "runs-disk")?.summary.match(/^(.+) free of (.+)\.$/);
        if (live && said) setFree(`${said[1]} of ${said[2]}`);
      },
      () => {},
    );
    return () => void (live = false);
  }, [enabled]);
  return free;
}

/** Idle nodes of the partitions the profiles ask for, at most three; null when not known. */
export function idleNow(facts: ClusterFacts | null, profiles: ExecutionProfile[]) {
  if (!facts) return null;
  const found = usedPartitions(facts, profiles).flatMap((name) => facts.partitions.find((p) => p.name === name) ?? []);
  if (found.length === 0) return null;
  return (
    <span className="sp-idle">
      {found.slice(0, 3).map((p) => (
        <span key={p.name}>
          <span className="sp-mono">{p.name}</span> {p.allowed ? <b>{idleOf(p).idle}</b> : <Tag tone="warn">Not for your accounts</Tag>}
        </span>
      ))}
    </span>
  );
}

export function PartitionsCard({ cluster, profiles }: { cluster: ReturnType<typeof useClusterFacts>; profiles: ExecutionProfile[] }) {
  const [all, setAll] = useState(false);
  const { facts, failed, retry } = cluster;
  const used = facts ? usedPartitions(facts, profiles) : [];
  const mine = used.flatMap((name) => facts?.partitions.find((p) => p.name === name) ?? []);
  const others = facts?.partitions.filter((p) => !used.includes(p.name)) ?? [];
  const unknown = facts ? used.filter((name) => !facts.partitions.some((p) => p.name === name)) : [];
  const rows = all ? [...mine, ...others] : mine;
  // on a phone the button sits under the list: the card's head has no room for it beside the fold
  const phone = usePhone();
  const more = others.length > 0 && (
    <Button variant="default" className="sp-touch" fullWidth={phone} aria-expanded={all} onClick={() => setAll((v) => !v)}>
      {all ? "Hide the others" : `Show the other ${others.length}`}
    </Button>
  );
  return (
    <SectionCard
      title="Partitions its profiles use"
      icon="rack"
      section="environments"
      collapsible
      description={facts ? <>Asked from SLURM <Ago iso={facts.fetched_at} /></> : undefined}
      actions={!phone && more ? more : undefined}
    >
      {failed ? (
        <ErrorPanel onRetry={retry}>SLURM gave no answer. Your profiles and launches still work.</ErrorPanel>
      ) : !facts ? (
        <SkeletonRows label="Asking SLURM…" />
      ) : (
        <>
          {rows.length > 0 ? (
            <table className="sp-parts" aria-label="Partitions">
              <thead>
                <tr>
                  {["Partition", "Nodes", "One node", "GPU", "Longest job", "Asked by"].map((h) => (
                    <th key={h} scope="col">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const { idle, nodes } = idleOf(p);
                  const asked = askedBy(profiles, p);
                  return (
                    <tr key={p.name}>
                      <th scope="row">
                        <span className="sp-mono">{p.name}</span> {p.default && <Tag>Default</Tag>} {!p.allowed && <Tag tone="warn">Not for your accounts</Tag>}
                      </th>
                      <td data-label="Nodes">
                        <span className="sp-meter" aria-hidden="true">
                          <i style={{ width: `${nodes ? (100 * idle) / nodes : 0}%` }} />
                        </span>
                        <span><b>{idle}</b> of {nodes} idle</span>
                      </td>
                      <td data-label="One node">{oneNode(p)}</td>
                      <td data-label="GPU">{gpus(p)}</td>
                      <td data-label="Longest job">{longest(p.max_time_min)}</td>
                      <td data-label="Asked by">
                        {asked.length === 0 ? "—" : (
                          <span className="sp-parts-asked">
                            {asked.map((x) => (
                              <Link key={x.name} {...profileTo(x.compute, x.name)}>{label(x)}</Link>
                            ))}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p className="sp-env-hint">{profiles.length === 0 ? "No profile on this compute asks for a partition yet." : "SLURM lists none of the partitions the profiles ask for."}</p>
          )}
          {unknown.length > 0 && rows.length > 0 && <p className="sp-env-hint">Not listed by SLURM: <span className="sp-mono">{unknown.join(", ")}</span></p>}
          {rows.length > 0 && <p className="sp-env-hint">Idle = no job on the node. A node in use can still take small jobs.</p>}
          {phone && more}
        </>
      )}
    </SectionCard>
  );
}

/** The last 7 days of the runs on a compute, from one `GET /performance:summary` (the server takes
 * one such query per user at a time, so a refusal is only said, never retried). The route's
 * `environment` is the name a run keeps, which is its execution profile's, not the compute's. */
export function LastWeekCard({ profiles }: { profiles: string[] }) {
  // the route takes at most 20 values of a filter
  const names = profiles.slice(0, 20);
  const key = names.join(",");
  const [found, setFound] = useState<PerfSummary | "failed" | null>(null);
  useEffect(() => {
    let live = true;
    setFound(null);
    getPerfSummary({ range: "7d", environment: key.split(","), group_by: "partition", metrics: "cpu_eff", state: "all" }).then(
      (s) => live && setFound(s),
      () => live && setFound("failed"),
    );
    return () => void (live = false);
  }, [key]);
  return (
    <SectionCard title="Last 7 days here" icon="chart" section="environments" collapsible description="Jobs that ended">
      {found === null ? (
        <SkeletonRows rows={1} label="Loading the last 7 days…" />
      ) : found === "failed" ? (
        <p className="sp-env-hint">The figures are not available right now. Performance has them.</p>
      ) : found.totals.jobs === 0 ? (
        <p className="sp-env-hint">No job ended here in the last 7 days.</p>
      ) : (
        <dl className="sp-facts">
          <div><dt>Runs</dt><dd>{found.totals.runs}</dd></div>
          <div><dt>Jobs</dt><dd>{found.totals.jobs.toLocaleString("en-GB")}</dd></div>
          <div><dt>Busiest partition</dt><dd className="sp-mono">{found.groups[0]?.key.partition ?? "—"}</dd></div>
        </dl>
      )}
      <Link className="sp-perf-link" to="/performance" search={{ range: "7d", environment: names, state: "all" }}>
        <Icon name="chart" /> Open in Performance
      </Link>
    </SectionCard>
  );
}

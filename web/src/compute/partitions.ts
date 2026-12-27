// What a compute's profiles ask of the cluster, over `GET /cluster/facts` (ui-spec §4.8.2). Pure.
import type { ClusterFacts, ExecutionProfile } from "../api";
import { memWords } from "../environments/fields";
import type { Partition } from "./placement";

/** The partitions the profiles ask for, the cluster's default first: a profile that names none runs
 * on the default, and one may name several (`a,b`). */
export function usedPartitions(facts: ClusterFacts, profiles: ExecutionProfile[]): string[] {
  const dflt = facts.partitions.find((p) => p.default)?.name;
  const found = profiles.flatMap((p) => p.resources.partition?.split(",") ?? (dflt ? [dflt] : []));
  return [...new Set(found)].sort((a, b) => Number(b === dflt) - Number(a === dflt));
}

export const askedBy = (profiles: ExecutionProfile[], p: Partition) =>
  profiles.filter((x) => (x.resources.partition ? x.resources.partition.split(",").includes(p.name) : p.default));

export const idleOf = (p: Partition) => ({
  idle: p.groups.reduce((n, g) => n + g.idle, 0),
  nodes: p.groups.reduce((n, g) => n + g.nodes, 0),
});

/** The largest node of the partition; "up to" when its nodes differ. */
export function oneNode(p: Partition): string {
  if (p.groups.length === 0) return "—";
  const cpus = Math.max(...p.groups.map((g) => g.cpus));
  const mem = Math.max(...p.groups.map((g) => g.mem_mib));
  const differ = p.groups.some((g) => g.cpus !== cpus || g.mem_mib !== mem);
  return `${differ ? "up to " : ""}${cpus} CPUs · ${memWords(mem)}`;
}

/** The most GPUs of each type on one node: `4 × A100`. */
export function gpus(p: Partition): string {
  const most = new Map<string, number>();
  for (const x of p.groups.flatMap((g) => g.gpus)) {
    const type = x.type ?? "GPU";
    most.set(type, Math.max(most.get(type) ?? 0, x.count));
  }
  return [...most].map(([type, n]) => `${n} × ${type}`).join(", ") || "—";
}

export function longest(min: number | null): string {
  if (min === null) return "No limit";
  if (min % 1440 === 0 && min > 0) return `${min / 1440} ${min === 1440 ? "day" : "days"}`;
  return min % 60 === 0 && min > 0 ? `${min / 60} h` : `${min} min`;
}

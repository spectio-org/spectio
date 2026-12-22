import type { Gate, GateCheck, GateDetail } from "../api";
import { ago } from "../shell/Ago";

/** "6 / 8 pass · 1 warning · 1 failing" (ui-spec §3.3): the counts in words, never a colour alone. */
export function checkWords({ pass, warn, fail }: Gate["summary"]): string {
  const total = pass + warn + fail;
  if (total === 0) return "No check declared";
  return [`${pass} / ${total} pass`, warn > 0 && `${warn} ${warn === 1 ? "warning" : "warnings"}`, fail > 0 && `${fail} failing`].filter(Boolean).join(" · ");
}

/** "38 min", "2 h 14 min", "3 days": how long a gate has been open. */
export function waited(iso: string, now = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
  const days = Math.floor(minutes / (24 * 60));
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/** Amber over one hour (ui-spec §4.5). */
export const isLong = (iso: string, now = new Date()) => now.getTime() - new Date(iso).getTime() > 3600_000;

const NUMBER = new Intl.NumberFormat("en", { maximumSignificantDigits: 4 });
export const num = (value: number | null) => (value === null ? "—" : NUMBER.format(value));

export function threshold({ min, max }: Pick<GateCheck, "min" | "max">): string {
  return [min !== null && `≥ ${num(min)}`, max !== null && `≤ ${num(max)}`].filter(Boolean).join(" and ") || "—";
}

/** The check's verdict in words: "Pass", "2 failing", "1 warning", "Not read". */
export function verdictWords(c: GateCheck): string {
  if (c.status === "pass") return "Pass";
  if (c.items === 0) return "Not read";
  const n = c.failed + c.unread;
  return c.status === "warn" ? `${n} ${n === 1 ? "warning" : "warnings"}` : `${n} failing`;
}

export const deciderWords = (g: Gate, me: boolean) => (me || g.can_decide ? "You" : (g.decider.name ?? "The run's owner"));

/** "Anna Ruiz approved this gate 5 min ago", or the server when every blocking check passed. */
export function resolutionWords(g: Gate): string {
  if (g.state === "superseded") return "The run was cancelled before anyone decided.";
  if (!g.resolution) return "";
  const who = g.resolution.actor_kind === "service" ? "Spectio" : (g.resolution.name ?? "The run's owner");
  return `${who} ${g.resolution.verdict ?? "decided"} this gate ${ago(g.resolution.decided_at)}`;
}

/** After the last stage nothing is left to run: the decision is a verdict on the results. */
export const isLast = (g: GateDetail) => g.position !== null && g.next_stages.length === 0;

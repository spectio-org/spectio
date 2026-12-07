import { expect, test } from "vitest";
import type { CatalogItem, Process, Run } from "../api";
import { run } from "../testing";
import { activity, currentProcess, needsAttention, quickLaunch } from "./homeData";

const NOW = new Date(2026, 11, 7, 15, 0); // 7 Dec 2026, 15:00 local
const at = (day: number, month = 11) => new Date(2026, month, day, 10).toISOString();
const r = (over: Record<string, unknown>) => run(over) as unknown as Run;

test("activity counts each run on the local day it was created, today last, and the rate leaves cancelled out", () => {
  const runs = [
    r({ id: "a", state: "running", created_at: at(7) }),
    r({ id: "b", state: "succeeded", created_at: at(6) }),
    r({ id: "c", state: "failed", created_at: at(6) }),
    r({ id: "d", state: "cancelled", created_at: at(1) }),
    r({ id: "e", state: "succeeded", created_at: at(23, 10) }), // 23 Nov, 14 days back: out
  ];
  const a = activity(runs, NOW);
  expect(a.days).toHaveLength(14);
  expect(a.days[0].day).toBe("2026-11-24");
  expect(a.days[13]).toMatchObject({ day: "2026-12-07", active: 1 });
  expect(a.days[12]).toMatchObject({ day: "2026-12-06", succeeded: 1, failed: 1 });
  expect(a.days[7]).toMatchObject({ day: "2026-12-01", cancelled: 1 });
  expect(a.runs).toBe(4);
  expect(a.tasks).toBe(4 * 24);
  expect(a.successRate).toBe(50);
  expect(a.partial).toBe(false);
});

test("activity is partial when a next page may still hold runs of the window", () => {
  expect(activity([r({ created_at: at(3) })], NOW, true).partial).toBe(true);
  expect(activity([r({ created_at: at(3) }), r({ created_at: at(1, 10) })], NOW, true).partial).toBe(false);
  expect(activity([], NOW).successRate).toBeNull();
});

test("needsAttention puts the gates first, then the failed runs of the window, newest first, at most three", () => {
  const gate = r({ id: "g", state: "awaiting_review" });
  const failed = (id: string, day: number) => r({ id, state: "failed", ended_at: at(day) });
  const list = needsAttention([gate, r({ id: "x", state: "running" })], [failed("f1", 2), failed("f2", 6), failed("f3", 4), failed("f4", 5), r({ id: "old", state: "failed", ended_at: at(10, 10) })], NOW);
  expect(list.map((x) => x.id)).toEqual(["g", "f2", "f4", "f3"]);
});

test("currentProcess is the process with the most tasks running, else queued; null when none is busy", () => {
  const p = (process: string, counts: Record<string, number>) => ({ process, stage_id: null, counts, retries: 0 }) as Process;
  expect(currentProcess([p("A", { running: 1 }), p("B", { running: 3 }), p("C", { succeeded: 9 })])).toEqual({ process: "B", running: 3, queued: 0 });
  expect(currentProcess([p("A", { submitted: 2 })])).toEqual({ process: "A", running: 0, queued: 2 });
  expect(currentProcess([p("A", { succeeded: 2 })])).toBeNull();
  expect(currentProcess([{ process: "odd" } as Process])).toBeNull();
});

test("quickLaunch: the pipelines launched last, one each, matched to their Launchpad entry, then entries up to the max", () => {
  const entry = (name: string, location: string) => ({ name, label: null, engine: "nextflow", location, revision: null, profile: null, params_file: null, etag: '"e"' }) as CatalogItem;
  const runs = [
    r({ id: "1", created_at: at(7), workflow: { engine: "nextflow", location: "/p/rnaseq", name: "nf-core/rnaseq", version: null } }),
    r({ id: "2", created_at: at(6), workflow: { engine: "nextflow", location: "/p/rnaseq", name: "nf-core/rnaseq", version: null } }),
    r({ id: "3", created_at: at(5), workflow: { engine: "nextflow", location: "/store/nf-core/sarek/3.5.0", name: "nf-core/sarek", version: "3.5.0" } }),
    r({ id: "4", created_at: at(4), origin: "cli-observed", workflow: { engine: "snakemake", location: "/p/hand", name: null, version: null } }),
  ];
  const items = quickLaunch(runs, [entry("sarek", "nf-core/sarek"), entry("atac", "nf-core/atacseq")], 3);
  expect(items.map((i) => i.key)).toEqual(["dir:/p/rnaseq", "entry::sarek", "entry::atac"]);
  expect(items[1].run?.id).toBe("3");
  expect(items[2].run).toBeUndefined();
});

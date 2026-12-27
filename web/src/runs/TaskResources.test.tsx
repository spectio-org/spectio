// The Tasks tab's Resources cell per job (P1 Task 35; drawn as bars, Thomas 2026-12-07, board
// Proposal-Run-I).
import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, app, run, serve, stubStream } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const GIB = 1024 ** 3;
const eff = (over: Record<string, unknown>) => ({
  jobs: { done: 48, total: 48 },
  measured: 48,
  pending_accounting: 0,
  cpu_mean: 0.34,
  cpu_max: 0.41,
  mem_mean: 0.03,
  mem_max: 0.05,
  requested: { cpus: 6, mem_bytes: 36 * GIB, time_limit_s: 4 * 3600, varies: false },
  used: { peak_rss_bytes_max: 1.6 * GIB, elapsed_s_max: 180 },
  ...over,
});
const PROCESSES = {
  items: [
    // listed A to Z, STAR_ALIGN first in the pipeline (FU-P3-82)
    { process: "NFCORE:RNASEQ:FASTQC", stage_id: null, counts: { succeeded: 48 }, retries: 0, efficiency: eff({}), pipeline_order: 1 },
    { process: "NFCORE:RNASEQ:STAR_ALIGN", stage_id: null, counts: { succeeded: 20 }, retries: 0, efficiency: eff({ jobs: { done: 20, total: 20 }, measured: 20, cpu_mean: 0.81, cpu_max: 0.95, mem_mean: 0.62, mem_max: 0.71, requested: { cpus: 12, mem_bytes: 72 * GIB, time_limit_s: 8 * 3600, varies: true } }), pipeline_order: 0 },
  ],
};
const TASKS = {
  items: [
    {
      id: "tsk_1", process: "NFCORE:RNASEQ:FASTQC", tag: "S01", name: "FASTQC (S01)", state: "succeeded", stage_id: null, attempt_n: 1,
      resources: { cpus: 6, memory_bytes: 36 * GIB, time_s: 4 * 3600, realtime_s: 180, cpu_percent: 204, peak_rss_bytes: GIB, source: "trace" },
      slurm: null,
      efficiency: { cpu: 0.34, mem: 0.03, elapsed_s: 180, peak_rss_bytes: GIB, state: "available", source: "sacct", reason: null },
    },
  ],
  next: null,
};

function served(processes: unknown = PROCESSES) {
  return serve({
    [`${URL_}/processes`]: processes,
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: TASKS,
    [`${URL_}/logs`]: () => new Response(""),
    [URL_]: { ...DETAIL, ...run({ state: "succeeded", ended_at: "2026-10-31T09:00:00+00:00" }), params: {} },
  });
}


/** A succeeded task with these resources over the usual ones. */
const task = (id: string, process: string, over: Record<string, unknown>, state = "succeeded") => ({
  id, process, tag: id, name: `${process} (${id})`, state, stage_id: null, attempt_n: 1, slurm: null,
  resources: { cpus: 6, memory_bytes: 36 * GIB, time_s: 4 * 3600, realtime_s: 180, cpu_percent: 204, peak_rss_bytes: GIB, source: "trace", ...over },
});
test("the task list has one Resources cell: three bars, their words for a screen reader, the source below", async () => {
  served();
  app(`/runs/${ID}?tab=tasks`);
  const table = await screen.findByRole("table", { name: "Tasks" });
  const head = within(table).getByRole("columnheader", { name: "Resources" });
  expect(head).toHaveAccessibleDescription("From sacct when the job has ended; before that from the engine's trace or benchmark");
  const cell = within(within(table).getAllByRole("row")[1]).getAllByRole("cell")[4];
  // 1 GB of 36 GB is low; CPU from sacct's efficiency; the duration of its 4 h limit
  expect(cell.querySelector(".sp-sr")!.textContent).toBe("Memory: peak 1.0 GB of 36.0 GB asked, 3 %, low. CPU: 34 % used of 6 CPUs. Duration: 3 min of a 4 h limit, low.");
  expect(cell.querySelector(".sp-res-bars")).toHaveAttribute("aria-hidden", "true");
  expect(cell.querySelector('.sp-rbar[data-tone="low"]')).not.toBeNull();
  expect(within(table).queryByRole("columnheader", { name: "Mem eff." })).toBeNull();
});

test("a task at its memory limit says so beside its state; near the limit is the bar's colour only; nothing recorded reads —", async () => {
  serve({
    [`${URL_}/processes`]: PROCESSES,
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: {
      items: [
        task("OOM", "NFCORE:RNASEQ:QC_STATS", { memory_bytes: 8 * GIB, peak_rss_bytes: 8 * GIB }, "failed"),
        task("NEAR", "NFCORE:RNASEQ:ALIGN", { memory_bytes: 36 * GIB, peak_rss_bytes: 34 * GIB }),
        task("R1", "NFCORE:RNASEQ:FINAL_REPORT", { realtime_s: 0, peak_rss_bytes: 0, cpu_percent: 0 }),
      ],
      next: null,
    },
    [`${URL_}/logs`]: () => new Response(""),
    [URL_]: { ...DETAIL, ...run({ state: "failed", ended_at: "2026-10-31T09:00:00+00:00" }), params: {} },
  });
  app(`/runs/${ID}?tab=tasks`);
  const table = await screen.findByRole("table", { name: "Tasks" });
  const [, oom, near, none] = within(table).getAllByRole("row");
  expect(within(oom).getByText("memory limit")).toBeInTheDocument();
  expect(oom.querySelector('.sp-rbar[data-tone="over"]')).not.toBeNull();
  expect(near.textContent).not.toContain("near limit");
  expect(near.querySelector('.sp-rbar[data-tone="near"]')).not.toBeNull();
  expect(near.querySelector(".sp-res .sp-sr")!.textContent).toContain("94 %, near the limit");
  expect(none.querySelector(".sp-res .sp-sr")!.textContent).toBe("No metric was recorded for this task.");
  expect(none.textContent).not.toMatch(/0 B|0 s/);
  expect([...none.querySelectorAll(".sp-rbar-v")].map((v) => v.textContent)).toEqual(["—", "—", "—"]);
});

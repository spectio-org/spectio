// The run page of direction A "Ops console": the stage bar, the KPI strip and the docked log.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, app, run, serve, stubStream } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const eff = (over: Record<string, unknown>) => ({
  jobs: { done: 4, total: 4 },
  measured: 4,
  pending_accounting: 0,
  cpu_mean: 0.5,
  cpu_max: 0.6,
  mem_mean: 0.25,
  mem_max: 0.3,
  requested: { cpus: 2, mem_bytes: 1024 ** 3, time_limit_s: 600, varies: false },
  used: { peak_rss_bytes_max: 1024 ** 2, elapsed_s_max: 60 },
  ...over,
});
const STAGES = {
  items: [
    { id: "s1", position: 0, name: "Align", source: "detected", state: "completed", task_counts: {} },
    { id: "s2", position: 1, name: "Count", source: "detected", state: "running", task_counts: {} },
  ],
};

function served(state: "running" | "succeeded", stages: unknown = STAGES, processes: unknown[] = []) {
  const ended = state === "running" ? {} : { ended_at: "2026-10-31T09:00:00+00:00" };
  return serve({
    [`${URL_}/processes`]: { items: processes },
    [`${URL_}/stages`]: stages,
    [`${URL_}/tasks`]: { items: [], next: null },
    [`${URL_}/logs`]: () => new Response("INFO started\nWARN slow\n"),
    [URL_]: { ...DETAIL, ...run({ state, ...ended, task_counts: { succeeded: 24, running: 3, pending: 4, submitted: 1, failed: 0 } }), params: {} },
  });
}

test("the header shows the stage bar and the KPI strip from the served data", async () => {
  served("running", STAGES, [
    { process: "A", stage_id: "s1", counts: { succeeded: 4 }, retries: 2, efficiency: eff({}) },
    { process: "B", stage_id: "s2", counts: { running: 1 }, retries: 1, efficiency: eff({ measured: 12, cpu_mean: 0.8, mem_mean: 0.5 }) },
  ]);
  app(`/runs/${ID}?tab=summary`);
  const stages = await screen.findByRole("list", { name: "Stages" });
  expect(within(stages).getAllByRole("listitem")).toHaveLength(2);
  expect(within(stages).getByText("Align")).toBeInTheDocument();
  const strip = screen.getByRole("list", { name: "Key figures" });
  const card = (label: string) => within(strip).getByText(label).closest("li")!;
  expect(card("Tasks done")).toHaveTextContent("24");
  expect(card("Running")).toHaveTextContent("3");
  expect(card("Pending")).toHaveTextContent("5"); // queued and not started
  expect(card("Retries")).toHaveTextContent("3");
  // weighted by the measured jobs: (0.5 * 4 + 0.8 * 12) / 16 = 0.725 and (0.25 * 4 + 0.5 * 12) / 16 = 0.4375
  expect(card("CPU use")).toHaveTextContent("73 %");
  expect(card("Memory use")).toHaveTextContent("44 %");
});

test("no stage list without stages, no CPU or memory card before a job is measured", async () => {
  served("running", { items: [] });
  app(`/runs/${ID}?tab=summary`);
  await screen.findByRole("list", { name: "Key figures" });
  expect(screen.queryByRole("list", { name: "Stages" })).toBeNull();
  expect(screen.queryByText("CPU use")).toBeNull();
  expect(screen.queryByText("Memory use")).toBeNull();
});

test("Run C: the log dock is folded by default, even while the run is active, and toggles with a native button", async () => {
  served("running");
  app(`/runs/${ID}?tab=tasks`);
  const toggle = await screen.findByRole("button", { name: /^Log\b/ });
  expect(toggle.tagName).toBe("BUTTON");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  const dock = screen.getByRole("region", { name: "Run log" });
  expect(within(dock).queryByText(/WARN slow/)).toBeNull();
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(await within(dock).findByText(/WARN slow/)).toBeInTheDocument();
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(within(dock).queryByText(/WARN slow/)).toBeNull();
});

test("the log dock is folded once the run has ended too, and opens on demand", async () => {
  served("succeeded");
  app(`/runs/${ID}?tab=summary`);
  const toggle = await screen.findByRole("button", { name: /^Log\b/ });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  const dock = screen.getByRole("region", { name: "Run log" });
  expect(within(dock).queryByText(/WARN slow/)).toBeNull();
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(await within(dock).findByText(/WARN slow/)).toBeInTheDocument();
});

test("the folded dock is the first thing in its section, and the open log comes after the bar in the DOM but above it", async () => {
  served("running");
  app(`/runs/${ID}?tab=tasks`);
  const toggle = await screen.findByRole("button", { name: /^Log\b/ });
  const dock = screen.getByRole("region", { name: "Run log" });
  // the bar is first for the keyboard; the CSS (column-reverse) puts it at the bottom
  expect(dock.firstElementChild).toContainElement(toggle);
  expect(dock.lastElementChild).toHaveClass("sp-logdock-body");
});

test("the Logs tab has its own viewer and no dock", async () => {
  served("running");
  app(`/runs/${ID}?tab=logs`);
  await screen.findByRole("region", { name: "Logs" });
  expect(screen.queryByRole("region", { name: "Run log" })).toBeNull();
});

test("an ended run's outcome tiles sit in one band: one list of equal tiles, none boxed apart", async () => {
  served("succeeded", STAGES, [{ process: "A", stage_id: "s1", counts: { succeeded: 4 }, retries: 0, efficiency: eff({}) }]);
  app(`/runs/${ID}?tab=summary`);
  const strip = await screen.findByRole("list", { name: "Key figures" });
  expect(strip).toHaveAttribute("data-ended");
  expect(strip.className).toBe("sp-kpis");
  const labels = within(strip).getAllByRole("listitem").map((li) => li.querySelector(".sp-kpi-label")?.textContent);
  expect(labels).toEqual(["Tasks done", "Took", "Peak memory", "CPU use", "Memory use"]);
  expect(document.querySelectorAll(".sp-kpis")).toHaveLength(1);
});

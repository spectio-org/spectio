// The Performance tab of a run (ui-spec §4.12; board Proposal-Performance-A): GET /runs/{id}/performance.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PERF_METRICS, type PerfMetric, type PerfProcess } from "../api";
import { DETAIL, app, fetched, json, run, serve, stubStream, viewport } from "../testing";
import { axisOf, toCsv } from "./performance";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const GIB = 1024 ** 3;

const stats = (median: number) => ({ n: 4, min: median / 2, q1: median * 0.8, median, q3: median * 1.1, max: median * 1.5, mean: median, min_task: { task_id: "tsk_lo", tag: "S01" }, max_task: { task_id: "tsk_hi", tag: "S02" } });
const VALUES: Partial<Record<PerfMetric, number>> = { cpu_percent: 204, cpu_eff: 0.34, peak_rss_bytes: 2 * GIB, mem_eff: 0.06, realtime_s: 120, time_eff: 0.01 };

const process = (name: string, order: number, over: Partial<PerfProcess> = {}, values = VALUES): PerfProcess => ({
  process_or_rule: name,
  stage_id: null,
  pipeline_order: order,
  n: 4,
  measured: 4,
  jobs: { done: 4, total: 4 },
  sources: { trace: 4 },
  requested: { cpus: 6, mem_bytes: 36 * GIB, time_limit_s: 3600, varies: false },
  stats: Object.fromEntries(PERF_METRICS.map((m) => [m, values[m] === undefined ? null : stats(values[m]!)])),
  waste: [],
  ...over,
});

// in pipeline order, as the route answers them
const PROCESSES = [
  process("NF:STAR_ALIGN", 0, {}, { ...VALUES, peak_rss_bytes: 30 * GIB }),
  process("NF:FASTQC", 1, { waste: [{ metric: "mem_eff", below: 0.25, jobs: 4 }] }),
];

/** The route as the server answers it: only the metrics asked for, points only when asked. */
function performance(processes = PROCESSES, over: Record<string, unknown> = {}) {
  return (url: URL) => {
    const wanted = url.searchParams.get("metrics")!.split(",") as PerfMetric[];
    expect(wanted.length).toBeLessThanOrEqual(4);
    return json(200, {
      run_id: ID,
      measured: processes.reduce((n, p) => n + p.measured, 0),
      total: processes.reduce((n, p) => n + p.n, 0),
      cached: 0,
      pending_accounting: 0,
      processes_truncated: false,
      processes: processes.map((p) => ({ ...p, stats: Object.fromEntries(wanted.map((m) => [m, p.stats[m]])) })),
      ...(url.searchParams.get("points") === "true" ? { points: { items: [{ task_id: "tsk_lo", attempt: 1, process_or_rule: "NF:FASTQC", tag: "S01", partition: null, source: "trace", [wanted[0]]: GIB }], truncated: false, stride: 1 } } : {}),
      ...over,
    });
  };
}

function served(answer: unknown = performance(), detail: Record<string, unknown> = {}) {
  return serve({
    [`${URL_}/performance`]: answer,
    [`${URL_}/processes`]: { items: [] },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: { items: [], next: null },
    [`${URL_}/logs`]: () => new Response(""),
    [URL_]: { ...DETAIL, ...run({ state: "succeeded", ended_at: "2026-10-31T09:00:00+00:00" }), params: {}, ...detail },
  });
}

test("the route is read only once the tab is open", async () => {
  const mock = served();
  app(`/runs/${ID}?tab=tasks`);
  await screen.findByRole("tab", { name: "Performance" });
  expect(fetched(mock).filter((u) => u.includes("/performance"))).toEqual([]);
  await userEvent.click(screen.getByRole("tab", { name: "Performance" }));
  await screen.findByRole("tablist", { name: "Metric" });
  await waitFor(() => expect(fetched(mock).some((u) => u.includes("metrics=peak_rss_bytes&points=true"))).toBe(true));
});

test("memory first; tabs with no value are hidden; the metric goes to the URL; wait has no request", async () => {
  served(performance([process("NF:FASTQC", 0, {}, { ...VALUES, wait_s: 30 })]));
  const router = app(`/runs/${ID}?tab=performance`);
  const tabs = await screen.findByRole("tablist", { name: "Metric" });
  expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["CPU", "Memory", "Time", "Wait"]);
  expect(within(tabs).getByRole("tab", { name: "Memory" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("radio", { name: "Virtual" })).toBeDisabled();
  await userEvent.click(screen.getByRole("radio", { name: "% of request" }));
  expect(screen.getByRole("heading", { name: "Memory efficiency per process" })).toBeInTheDocument();
  await userEvent.click(within(tabs).getByRole("tab", { name: "Wait" }));
  expect(router.state.location.search).toMatchObject({ tab: "performance", metric: "wait" });
  expect(screen.getByRole("radio", { name: "Used" })).toBeChecked();
  expect(screen.getByRole("group", { name: "Show" })).toBeDisabled();
  expect(screen.getByText("No request for this metric")).toBeInTheDocument();
});

test("the chart's caption names the highest median; Table gives the same numbers", async () => {
  served();
  app(`/runs/${ID}?tab=performance`);
  const figure = await screen.findByRole("figure");
  expect(figure.querySelector("figcaption")!.textContent).toContain("Peak memory per process, 2 processes; highest median: STAR_ALIGN, 30.0 GB.");
  expect(screen.getByText("8 of 8 tasks measured · Nextflow trace")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: "Table" }));
  const table = screen.getByRole("table", { name: "Peak memory per process" });
  expect(within(table).getAllByRole("row")[2].textContent).toContain("1.0 GB1.6 GB2.0 GB");
});

test("the table: pipeline order, A to Z, and the lowest job opens in Tasks", async () => {
  served();
  const router = app(`/runs/${ID}?tab=performance`);
  const table = await screen.findByRole("table", { name: "Processes of the run" });
  const names = () => within(table).getAllByRole("button", { name: /, 4 tasks$/ }).map((b) => b.getAttribute("aria-label"));
  expect(names()).toEqual(["NF:STAR_ALIGN, 4 tasks", "NF:FASTQC, 4 tasks"]);
  await userEvent.click(screen.getByRole("radio", { name: "A to Z" }));
  expect(names()).toEqual(["NF:FASTQC, 4 tasks", "NF:STAR_ALIGN, 4 tasks"]);
  await userEvent.click(within(table).getByRole("button", { name: "Lowest of NF:FASTQC: S01" }));
  expect(router.state.location.search).toMatchObject({ tab: "tasks", process: "NF:FASTQC", t: "tsk_lo" });
});

test("a waste line shows the tasks of its process", async () => {
  served();
  const router = app(`/runs/${ID}?tab=performance`);
  const waste = await screen.findByRole("list", { name: "Waste" });
  expect(waste.textContent).toContain("4 tasks of FASTQC used under 25 % of their memory · median 2.0 GB of 36.0 GB");
  await userEvent.click(within(waste).getByRole("button", { name: "Show tasks of NF:FASTQC, low memory use" }));
  expect(router.state.location.search).toMatchObject({ tab: "tasks", process: "NF:FASTQC", sort: "mem_eff" });
});

test("the Tasks tab says the list is sorted, asks the route for it, and goes back", async () => {
  const mock = served();
  const router = app(`/runs/${ID}?tab=tasks&sort=cpu_eff`);
  expect(await screen.findByText(/Sorted by CPU efficiency, lowest first/)).toBeInTheDocument();
  await waitFor(() => expect(fetched(mock).some((u) => u.includes("/tasks?sort=cpu_eff&limit=50"))).toBe(true));
  await userEvent.click(screen.getByRole("button", { name: "Back to the order Nextflow reported them" }));
  expect(router.state.location.search).not.toHaveProperty("sort");
  expect(await screen.findByText(/In the order Nextflow first reported them/)).toBeInTheDocument();
});

test("partly measured, pending, truncated and sampled are said in words; a missing measure is never 0", async () => {
  const rows = [process("call", 0, { n: 4, measured: 2, sources: { benchmark: 1, sacct: 1 } }), process("sort", 1, { measured: 0, sources: {} }, {})];
  served(performance(rows, { pending_accounting: 3, processes_truncated: true, cached: 2 }), { workflow: { engine: "snakemake", engine_version: "9", location: "/p", name: "p", version: null } });
  app(`/runs/${ID}?tab=performance`);
  expect(await screen.findByText("2 of 8 jobs measured · mixed sources: Snakemake benchmark 1, SLURM accounting 1")).toBeInTheDocument();
  expect(screen.getByText("3 jobs are waiting for SLURM accounting at the run's end; the numbers may change.")).toBeInTheDocument();
  expect(screen.getByText("Showing the first 2 rules in pipeline order.")).toBeInTheDocument();
  expect(screen.getByText("2 jobs were cached; their measures are not in this run.")).toBeInTheDocument();
  const row = within(screen.getByRole("table", { name: "Rules of the run" })).getByRole("button", { name: "sort, 4 jobs" }).closest("tr")!;
  expect(row.textContent).toContain("0 / 4");
  expect(row.textContent).not.toContain("0 B");
  expect(screen.getByRole("figure").textContent).toContain("not measured");
});

test("an ended run with no measure says why", async () => {
  served(performance([process("call", 0, { measured: 0, sources: {} }, {})]), { workflow: { engine: "snakemake", engine_version: "9", location: "/p", name: "p", version: null } });
  app(`/runs/${ID}?tab=performance`);
  expect(await screen.findByText(/This run has no measured jobs\. These jobs have no measures: add a `benchmark:`/)).toBeInTheDocument();
  expect(screen.queryByRole("figure")).toBeNull();
});

test("a live run with no measure yet says when it appears", async () => {
  served(performance([]), { state: "running", ended_at: null });
  app(`/runs/${ID}?tab=performance`);
  expect(await screen.findByText("Performance appears once a run has finished tasks.")).toBeInTheDocument();
  expect(screen.getByText(/^Updated \d+ s ago$/)).toBeInTheDocument();
});

test("a failed read says so, and Retry reads again", async () => {
  let fail = true;
  const answer = performance();
  served((url: URL) => (fail ? json(422, { title: "Range too wide", detail: "the query took over 5 s" }) : answer(url)));
  app(`/runs/${ID}?tab=performance`);
  expect(await screen.findByRole("alert")).toHaveTextContent("Performance could not be read: the query took over 5 s");
  fail = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("tablist", { name: "Metric" })).toBeInTheDocument();
});

test("on the phone: a block per process with its values in words, and cards for the table", async () => {
  viewport(390);
  served();
  app(`/runs/${ID}?tab=performance`);
  const chart = await screen.findByRole("list", { name: "Peak memory per process" });
  expect(within(chart).getAllByRole("listitem")[1].textContent).toContain("median 2.0 GB · Q1–Q3 1.6 GB–2.2 GB · min–max 1.0 GB–3.0 GB · request 36.0 GB");
  const cards = screen.getByRole("list", { name: "Processes" });
  expect(cards.textContent).toContain("Memory efficiency, median6 %Peak memory, max3.0 GB");
  expect(within(cards).queryByText("Requested")).toBeNull();
  await userEvent.click(within(cards).getByRole("button", { name: "All measures of NF:FASTQC" }));
  expect(within(cards).getByText("Requested")).toBeInTheDocument();
  expect(screen.queryByRole("table", { name: "Processes of the run" })).toBeNull();
});

test("the CSV keeps raw numbers, leaves a missing one empty and quotes what reads as a formula", () => {
  const csv = toCsv("process", [process("=cmd()", 0, {}, { peak_rss_bytes: 1024 })]).split("\n");
  expect(csv[1].startsWith("'=cmd(),4,4,Nextflow trace,6,")).toBe(true);
  expect(csv[1]).toContain(",,,,1024,1536,");
});

test("an axis ends on a round value of the metric's unit", () => {
  expect(axisOf("peak_rss_bytes", 31.2 * GIB).max).toBe(40 * GIB);
  expect(axisOf("realtime_s", 100).ticks).toEqual([0, 30, 60, 90, 120]);
  expect(axisOf("cpu_eff", 1).max).toBeCloseTo(1);
  expect(axisOf("wait_s", 0).max).toBe(4);
});

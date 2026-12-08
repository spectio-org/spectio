// The By process (By rule) view of the Tasks tab, and the Resources cell per job (P1 Task 35;
// ui-spec §4.4 note 2026-11-07; boards LiteRunEfficiency, LiteRunTasks; drawn as bars and ranges,
// Thomas 2026-12-07, board Proposal-Run-I).
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, app, run, serve, stubStream, viewport } from "../testing";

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


/** Tasks for the ranges: three FASTQC tasks (one of them cached with its metrics), and FINAL_REPORT,
 * which recorded nothing (all zero). */
const task = (id: string, process: string, over: Record<string, unknown>, state = "succeeded") => ({
  id, process, tag: id, name: `${process} (${id})`, state, stage_id: null, attempt_n: 1, slurm: null,
  resources: { cpus: 6, memory_bytes: 36 * GIB, time_s: 4 * 3600, realtime_s: 180, cpu_percent: 204, peak_rss_bytes: GIB, source: "trace", ...over },
});
const SPREAD_TASKS = {
  items: [
    task("S01", "NFCORE:RNASEQ:FASTQC", { realtime_s: 60, peak_rss_bytes: GIB }),
    task("S02", "NFCORE:RNASEQ:FASTQC", { realtime_s: 120, peak_rss_bytes: 2 * GIB }),
    task("S03", "NFCORE:RNASEQ:FASTQC", { realtime_s: 600, peak_rss_bytes: 4 * GIB }),
    task("R1", "NFCORE:RNASEQ:FINAL_REPORT", { realtime_s: 0.012, peak_rss_bytes: 0, cpu_percent: 0 }),
  ],
  next: null,
};

test("By process is a tab button; its sort buttons are native buttons; each row names its process", async () => {
  served();
  app(`/runs/${ID}?tab=tasks`);
  const tab = await screen.findByRole("tab", { name: "By process" });
  expect(tab.tagName).toBe("BUTTON");
  expect(screen.getByRole("tab", { name: "Task list" })).toHaveAttribute("aria-selected", "true");
  await userEvent.click(tab);
  expect(tab).toHaveAttribute("aria-selected", "true");
  const table = screen.getByRole("table", { name: "Tasks by process" });
  const sorts = within(table).getAllByRole("button", { name: /^Sort by / });
  expect(sorts.map((b) => b.getAttribute("aria-label"))).toEqual(["Sort by Process", "Sort by Tasks", "Sort by Duration", "Sort by Peak memory", "Sort by CPU used"]);
  for (const b of sorts) expect(b.tagName).toBe("BUTTON");
  await userEvent.click(within(table).getByRole("button", { name: "Sort by CPU used" }));
  expect(within(table).getByRole("columnheader", { name: /CPU used/ })).toHaveAttribute("aria-sort", "ascending");
  let rows = within(table).getAllByRole("row").slice(1);
  expect(within(rows[0]).getByRole("button", { name: "Show the tasks of process NFCORE:RNASEQ:FASTQC" })).toBeInTheDocument();
  expect(rows[0].textContent).toContain("48 done");
  await userEvent.click(within(table).getByRole("button", { name: "Sort by CPU used" }));
  rows = within(table).getAllByRole("row").slice(1);
  expect(rows[0].textContent).toContain("STAR_ALIGN");
  expect(screen.getByText("48 tasks of FASTQC used under 25 % of their memory.")).toBeInTheDocument();
  // the row's name opens the task list filtered to it
  await userEvent.click(screen.getByRole("button", { name: "Show the tasks of process NFCORE:RNASEQ:FASTQC" }));
  expect(await screen.findByRole("tab", { name: "Task list" })).toHaveAttribute("aria-selected", "true");
  expect((screen.getByRole("textbox", { name: "Process" }) as HTMLInputElement).value).toMatch(/^FASTQC \(/);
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

test("By process draws each process's tasks as ranges: lowest, median and highest of its limit; nothing recorded reads —", async () => {
  serve({
    [`${URL_}/processes`]: {
      items: [
        ...PROCESSES.items,
        { process: "NFCORE:RNASEQ:FINAL_REPORT", stage_id: null, counts: { succeeded: 1 }, retries: 0, pipeline_order: 2, efficiency: eff({ jobs: { done: 1, total: 1 }, measured: 1, cpu_mean: 0, cpu_max: 0, mem_mean: 0, mem_max: 0, used: { peak_rss_bytes_max: 0, elapsed_s_max: 0.012 } }) },
      ],
    },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: SPREAD_TASKS,
    [`${URL_}/logs`]: () => new Response(""),
    [URL_]: { ...DETAIL, ...run({ state: "succeeded", ended_at: "2026-10-31T09:00:00+00:00" }), params: {} },
  });
  app(`/runs/${ID}?tab=tasks`);
  await userEvent.click(await screen.findByRole("tab", { name: "By process" }));
  const table = screen.getByRole("table", { name: "Tasks by process" });
  const row = (name: string) => within(table).getAllByRole("row").find((r) => r.textContent?.includes(name))!;
  const cells = (name: string) => within(row(name)).getAllByRole("cell").map((c) => c.textContent);
  // FASTQC from its three tasks: 1, 2 and 10 min of 4 h; 1, 2 and 4 GB of 36 GB
  expect(await within(table).findByText("2 min")).toBeInTheDocument();
  expect(cells("FASTQC")[2]).toBe("1 min – 2 min – 10 minof 4 h");
  expect(cells("FASTQC")[3]).toBe("1.0 GB – 2.0 GB – 4.0 GBof 36.0 GB");
  expect(cells("FASTQC")[0]).toContain("6 CPUs · 36.0 GB · 4 h");
  // STAR_ALIGN's tasks were not read: the API's mean and highest
  expect(cells("STAR_ALIGN")[4]).toBe("mean 81 % · max 95 %");
  // FINAL_REPORT: the trace's 0 B and a few ms with no CPU (minikube, 2026-12-07) read "—", not "0 B" and "0 s"
  expect(cells("FINAL_REPORT").slice(2)).toEqual(["—", "—", "—"]);
});

test("By process: a process near its memory limit is amber, and its tasks done after a retry are their own segment", async () => {
  serve({
    [`${URL_}/processes`]: {
      items: [
        { process: "ALIGN", stage_id: null, counts: { succeeded: 24 }, retries: 0, pipeline_order: 0, efficiency: eff({ jobs: { done: 24, total: 24 }, measured: 24, mem_mean: 0.88, mem_max: 0.94, requested: { cpus: 12, mem_bytes: 36 * GIB, time_limit_s: 7200, varies: false }, used: { peak_rss_bytes_max: 0.94 * 36 * GIB, elapsed_s_max: 4200 } }) },
        { process: "QC_STATS", stage_id: null, counts: { succeeded: 24 }, retries: 1, pipeline_order: 1, efficiency: eff({ jobs: { done: 24, total: 24 } }) },
      ],
    },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: { items: [], next: null },
    [`${URL_}/logs`]: () => new Response(""),
    [URL_]: { ...DETAIL, ...run({ state: "succeeded", ended_at: "2026-10-31T09:00:00+00:00" }), params: {} },
  });
  app(`/runs/${ID}?tab=tasks`);
  await userEvent.click(await screen.findByRole("tab", { name: "By process" }));
  const table = screen.getByRole("table", { name: "Tasks by process" });
  const align = within(table).getAllByRole("row").find((r) => r.textContent?.includes("ALIGN"))!;
  expect(within(align).getAllByRole("cell")[3].querySelector('.sp-rrange[data-tone="near"]')).not.toBeNull();
  const qc = within(table).getAllByRole("row").find((r) => r.textContent?.includes("QC_STATS"))!;
  expect(qc.querySelector('[data-seg="retried"]')).not.toBeNull();
  expect(within(qc).getAllByRole("cell")[1].textContent).toBe("24 done1 retried");
});

test("on the phone By process is one card per process, with a Sort by select", async () => {
  viewport(390);
  served();
  app(`/runs/${ID}?tab=tasks`);
  await userEvent.click(await screen.findByRole("tab", { name: "By process" }));
  expect(screen.getByRole("combobox", { name: "Sort by" })).toBeInTheDocument();
  const cards = screen.getByRole("list", { name: "Tasks by process" });
  const first = within(cards).getAllByRole("listitem")[0];
  expect(within(first).getByRole("button", { name: "Show the tasks of process NFCORE:RNASEQ:STAR_ALIGN" })).toBeInTheDocument();
  for (const k of ["Tasks", "Duration", "Peak memory", "CPU used"]) expect(within(first).getByText(k, { selector: "dt" })).toBeInTheDocument();
});

test("the Task list and By process tabs each control their tab panel (CR-P3T35-03)", async () => {
  served();
  app(`/runs/${ID}?tab=tasks`);
  const list = await screen.findByRole("tab", { name: "Task list" });
  let panel = screen.getByRole("tabpanel", { name: "Task list" });
  expect(list).toHaveAttribute("aria-controls", panel.id);
  expect(within(panel).getByRole("table", { name: "Tasks" })).toBeInTheDocument();
  const byProcess = screen.getByRole("tab", { name: "By process" });
  await userEvent.click(byProcess);
  panel = screen.getByRole("tabpanel", { name: "By process" });
  expect(byProcess).toHaveAttribute("aria-controls", panel.id);
  expect(within(panel).getByRole("table", { name: "Tasks by process" })).toBeInTheDocument();
});

test("'vary' is one mark per row, in the requests line, never on a request value (CR-P3T35-05)", async () => {
  served();
  app(`/runs/${ID}?tab=tasks`);
  await userEvent.click(await screen.findByRole("tab", { name: "By process" }));
  const table = screen.getByRole("table", { name: "Tasks by process" });
  const row = within(table).getAllByRole("row").find((r) => r.textContent?.includes("STAR_ALIGN"))!;
  expect(row.querySelector(".sp-bp-asked")!.textContent).toBe("12 CPUs · 72.0 GB · 8 h · vary");
  expect(row.textContent?.match(/vary/g)).toHaveLength(1);
  const other = within(table).getAllByRole("row").find((r) => r.textContent?.includes("FASTQC"))!;
  expect(other.textContent).not.toContain("vary");
});

const names = (rows: HTMLElement[]) => rows.map((r) => within(r).getAllByRole("button")[0].getAttribute("aria-label")?.split(":").pop());

test("By process opens in pipeline order; 'A to Z' and back are radio buttons, by keyboard too (FU-P3-82)", async () => {
  served();
  app(`/runs/${ID}?tab=tasks`);
  await userEvent.click(await screen.findByRole("tab", { name: "By process" }));
  // no empty toolbar band above the order (Thomas, 2026-12-07)
  expect(screen.queryByRole("group", { name: "Tasks tools" })).toBeNull();
  const order = screen.getByRole("radiogroup", { name: "Order" });
  const pipeline = within(order).getByRole("radio", { name: "Pipeline order" });
  const az = within(order).getByRole("radio", { name: "A to Z" });
  expect(pipeline.tagName).toBe("INPUT");
  expect(pipeline).toBeChecked();
  const table = screen.getByRole("table", { name: "Tasks by process" });
  const body = () => within(table).getAllByRole("row").slice(1);
  expect(names(body())).toEqual(["STAR_ALIGN", "FASTQC"]);
  expect(within(table).queryAllByRole("columnheader").filter((h) => h.hasAttribute("aria-sort"))).toHaveLength(0);
  await userEvent.click(az);
  expect(az).toBeChecked();
  expect(names(body())).toEqual(["FASTQC", "STAR_ALIGN"]);
  // a column sort still works, and leaves neither order checked
  await userEvent.click(within(table).getByRole("button", { name: "Sort by CPU used" }));
  expect(names(body())).toEqual(["FASTQC", "STAR_ALIGN"]);
  await userEvent.click(within(table).getByRole("button", { name: "Sort by CPU used" }));
  expect(names(body())).toEqual(["STAR_ALIGN", "FASTQC"]);
  expect(pipeline).not.toBeChecked();
  expect(az).not.toBeChecked();
  // by keyboard: Tab reaches the group, the arrows move between the two orders
  az.focus();
  await userEvent.keyboard(" ");
  expect(names(body())).toEqual(["FASTQC", "STAR_ALIGN"]);
  await userEvent.keyboard("{ArrowUp}");
  expect(pipeline).toBeChecked();
  expect(names(body())).toEqual(["STAR_ALIGN", "FASTQC"]);
});

test("on the phone the cards open in pipeline order, with the same two orders (FU-P3-82)", async () => {
  viewport(390);
  served();
  app(`/runs/${ID}?tab=tasks`);
  await userEvent.click(await screen.findByRole("tab", { name: "By process" }));
  const cards = () => within(screen.getByRole("list", { name: "Tasks by process" })).getAllByRole("listitem");
  expect(names(cards())).toEqual(["STAR_ALIGN", "FASTQC"]);
  expect(screen.getByRole("combobox", { name: "Sort by" })).toHaveValue("pipeline:asc");
  await userEvent.click(screen.getByRole("radio", { name: "A to Z" }));
  expect(names(cards())).toEqual(["FASTQC", "STAR_ALIGN"]);
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Sort by" }), "Pipeline order");
  expect(names(cards())).toEqual(["STAR_ALIGN", "FASTQC"]);
});

test("#385: the header says Tasks, every sortable header has a sort icon, the one in use shows its direction", async () => {
  served();
  app(`/runs/${ID}?tab=tasks`);
  await userEvent.click(await screen.findByRole("tab", { name: "By process" }));
  const table = screen.getByRole("table", { name: "Tasks by process" });
  expect(table).toHaveAttribute("data-density", "compact");
  const tasks = within(table).getByRole("button", { name: "Sort by Tasks" });
  // the unsorted affordance is an icon, not text; no text arrow anywhere
  for (const b of within(table).getAllByRole("button", { name: /^Sort by / })) expect(b.querySelector("svg.sp-icon")).not.toBeNull();
  expect(table.textContent).not.toMatch(/[↑↓]/);
  const path = (b: HTMLElement) => b.querySelector("svg path")!.getAttribute("d");
  const unsorted = path(tasks);
  await userEvent.click(tasks);
  expect(tasks).toHaveAttribute("data-on");
  expect(path(tasks)).not.toBe(unsorted);
  const up = path(tasks);
  await userEvent.click(tasks);
  expect(path(tasks)).not.toBe(up);
  expect(within(table).getByRole("columnheader", { name: /Tasks/ })).toHaveAttribute("aria-sort", "descending");
  expect(table.textContent).toContain("48 done");
});

test("T2: rules with no job in the run hide behind one '2 unused rules' button, which expands them in place", async () => {
  serve({
    [`${URL_}/processes`]: {
      items: [
        ...PROCESSES.items,
        { process: "mosaic_count", stage_id: null, counts: {}, retries: 0, pipeline_order: 2 },
        { process: "plot_unused", stage_id: null, counts: { succeeded: 0 }, retries: 0, pipeline_order: 3 },
      ],
    },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: TASKS,
    [`${URL_}/logs`]: () => new Response(""),
    [URL_]: { ...DETAIL, ...(r => ({ ...r, workflow: { ...r.workflow, engine: "snakemake" } }))(run({ state: "succeeded", ended_at: "2026-10-31T09:00:00+00:00" })), params: {} },
  });
  app(`/runs/${ID}?tab=tasks`);
  await userEvent.click(await screen.findByRole("tab", { name: "By rule" }));
  const table = screen.getByRole("table", { name: "Jobs by rule" });
  expect(within(table).getAllByRole("row")).toHaveLength(3); // the header and the two rules used
  expect(within(table).queryByText("mosaic_count")).toBeNull();
  const toggle = screen.getByRole("button", { name: "2 unused rules" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(toggle);
  expect(within(table).getAllByRole("row")).toHaveLength(5);
  expect(screen.getByRole("button", { name: "Hide 2 unused rules" })).toHaveAttribute("aria-expanded", "true");
});

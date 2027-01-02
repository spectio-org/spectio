// The Summary's master-detail (Run C): the process rows at the left, the selected process at the right.
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, NO_RESOURCES, app, fetched, run, serve, stubStream, viewport } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const GIB = 1024 ** 3;
const proc = (process: string, counts: Record<string, number>, over: Record<string, unknown> = {}) => ({ process, stage_id: null, counts, retries: 0, ...over });
const EFF = {
  jobs: { done: 4, total: 6 },
  measured: 4,
  pending_accounting: 0,
  cpu_mean: 0.5,
  cpu_max: 0.6,
  mem_mean: 0.25,
  mem_max: 0.3,
  requested: { cpus: 2, mem_bytes: 8 * GIB, time_limit_s: 3600, varies: false },
  used: { peak_rss_bytes_max: 4 * GIB, elapsed_s_max: 900 },
};
const task = (n: number, state: string) => ({
  id: `tsk_${n}`,
  process: "NF:ALIGN",
  tag: `S0${n}`,
  name: null,
  state,
  stage_id: null,
  attempt_n: 1,
  resources: { ...NO_RESOURCES, cpu_percent: 880, memory_bytes: 8 * GIB, peak_rss_bytes: 6 * GIB, realtime_s: 120 },
});

function served(processes: unknown[], more: Record<string, unknown> = {}) {
  return serve({
    [`${URL_}/processes`]: { items: processes },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: { items: [task(1, "running"), task(2, "failed")], next: null },
    [`${URL_}/logs`]: () => new Response(""),
    [URL_]: { ...DETAIL, ...run(), params: {} },
    ...more,
  });
}
const panel = (name: string) => screen.findByRole("region", { name: `${name}, selected process` });

test("no panel until a step is chosen; Close gives the table its width back", async () => {
  served([proc("NF:FASTQC", { succeeded: 4 }), proc("NF:ALIGN", { running: 2, pending: 4 })]);
  const router = app(`/runs/${ID}`);
  const row = await screen.findByRole("button", { name: "Show process NF:ALIGN" });
  expect(screen.queryByRole("region", { name: /selected process/ })).toBeNull();
  await userEvent.click(row);
  expect(await panel("ALIGN")).toBeInTheDocument();
  expect(row).toHaveAttribute("aria-current", "true");
  await userEvent.click(screen.getByRole("button", { name: "Close the details" }));
  await waitFor(() => expect(screen.queryByRole("region", { name: /selected process/ })).toBeNull());
  expect(router.state.location.search).toEqual({ tab: "summary" });
});

test("the selection is the URL's ?p=: a row sets it, and a link opens on it", async () => {
  served([proc("NF:FASTQC", { succeeded: 4 }), proc("NF:ALIGN", { running: 2 })]);
  const router = app(`/runs/${ID}?p=NF:FASTQC`);
  expect(await panel("FASTQC")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Show process NF:ALIGN" }));
  expect(await panel("ALIGN")).toBeInTheDocument();
  expect(router.state.location.search).toEqual({ p: "NF:ALIGN" });
  expect(screen.getByRole("button", { name: "Show process NF:ALIGN" })).toHaveAttribute("aria-current", "true");
});

test("an unknown ?p= shows no panel", async () => {
  served([proc("NF:FASTQC", { succeeded: 4 }), proc("NF:ALIGN", { running: 2 })]);
  app(`/runs/${ID}?p=NF:NOPE`);
  expect(await screen.findByRole("button", { name: "Show process NF:ALIGN" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: /selected process/ })).toBeNull();
});

test("the panel shows its counts and resource meters from the process's efficiency", async () => {
  served([proc("NF:ALIGN", { succeeded: 4, running: 1, submitted: 1 }, { efficiency: EFF, retries: 2 })]);
  app(`/runs/${ID}?p=NF:ALIGN`);
  const p = await panel("ALIGN");
  // done, cached, running, queued and failed: one bar and its legend
  expect(within(p).getByText("4 / 6").parentElement).toHaveTextContent("4 / 6 done");
  const legend = within(p).getByRole("list", { name: "ALIGN tasks by state" });
  expect(within(legend).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["4 succeeded", "1 running", "1 queued"]);
  const figures = within(p).getByLabelText("ALIGN figures");
  expect(within(figures).getByText("Peak memory").nextElementSibling).toHaveTextContent("4.0 GB of 8.0 GB");
  expect(within(figures).getByText("CPU efficiency").nextElementSibling).toHaveTextContent("50 %");
  expect(within(figures).getByText("Longest").nextElementSibling).toHaveTextContent("15 min of 1 h");
  expect(within(p).getByText("2 retried")).toBeInTheDocument();
});

test("the running, queued and failed tasks are rows that open the job in the same panel, with a breadcrumb back", async () => {
  const mock = served([proc("NF:ALIGN", { running: 1, failed: 1 })]);
  const router = app(`/runs/${ID}?p=NF:ALIGN`);
  const p = await panel("ALIGN");
  const table = await within(p).findByRole("grid", { name: "Tasks of ALIGN in flight" });
  await waitFor(() => expect(fetched(mock).some((u) => u.startsWith(`${URL_}/tasks?state=running,submitted,failed&process=NF:ALIGN`))).toBe(true));
  expect(within(table).getByText("Failed")).toBeInTheDocument();
  expect(within(table).getAllByText("6.0 GB of 8.0 GB")).toHaveLength(2);
  await userEvent.click(within(table).getByRole("button", { name: "Open task ALIGN (S02)" }));
  // no drawer: the job takes the process panel's place, and the URL names both
  const job = await screen.findByRole("region", { name: "ALIGN (S02), task" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("region", { name: "ALIGN, selected process" })).toBeNull();
  expect(router.state.location.search).toEqual({ tab: "summary", p: "NF:ALIGN", t: "tsk_2" });
  expect(job).toHaveFocus();
  const crumbs = within(job).getByRole("navigation", { name: "Breadcrumb" });
  expect(within(crumbs).getByText("Task")).toHaveAttribute("aria-current", "page");
  // the sections the drawer had
  for (const section of ["Job", "Resources", "Files"]) expect(within(job).getByRole("heading", { name: section })).toBeInTheDocument();
  // the list at the left stays, with the process still marked
  expect(screen.getByRole("button", { name: "Show process NF:ALIGN" })).toHaveAttribute("aria-current", "true");
  // the breadcrumb goes back to the process, and the focus goes to its panel
  await userEvent.click(within(crumbs).getByRole("button", { name: "Back to process NF:ALIGN" }));
  expect(await panel("ALIGN")).toHaveFocus();
  expect(screen.queryByRole("region", { name: "ALIGN (S02), task" })).toBeNull();
  expect(router.state.location.search).toEqual({ tab: "summary", p: "NF:ALIGN" });
});

test("the process's own task table never repeats its name: the tag, or one column per wildcard, identifies a task", async () => {
  served([proc("NF:ALIGN", { running: 1, failed: 1 })]);
  app(`/runs/${ID}?p=NF:ALIGN`);
  const p = await panel("ALIGN");
  const table = await within(p).findByRole("grid", { name: "Tasks of ALIGN in flight" });
  expect(within(table).getAllByRole("columnheader").slice(0, 2).map((h) => h.textContent?.trim())).toEqual(["Tag", "State"]);
  expect(within(table).queryByText("ALIGN")).toBeNull();
  expect(within(within(table).getAllByRole("row")[1]).getAllByRole("gridcell")[0]).toHaveTextContent("S01");
  cleanup();
  // Snakemake: every wildcard is a column, sample among them
  const job = (n: number, wildcards: Record<string, string>) => ({
    ...task(n, "failed"),
    process: "call_variants",
    tag: Object.entries(wildcards).map(([k, v]) => `${k}=${v}`).join(", "),
    wildcards,
  });
  served([proc("call_variants", { failed: 2 })], {
    [`${URL_}/tasks`]: { items: [job(1, { cell: "C01", chrom: "chr1", sample: "S1" }), job(2, { cell: "C02", chrom: "chr2", sample: "S1" })], next: null },
    [URL_]: { ...DETAIL, ...run({ workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/p/smk", name: "smk", version: null } }), params: {} },
  });
  app(`/runs/${ID}?p=call_variants`);
  const smk = await within(await screen.findByRole("region", { name: "call_variants, selected rule" })).findByRole("grid", { name: "Jobs of call_variants in flight" });
  expect(within(smk).getAllByRole("columnheader").slice(0, 4).map((h) => h.textContent?.trim())).toEqual(["cell", "chrom", "sample", "State"]);
  expect(within(within(smk).getAllByRole("row")[2]).getAllByRole("gridcell").slice(0, 3).map((c) => c.textContent)).toEqual(["C02", "chr2", "S1"]);
});

test("the in-flight tasks are an AG Grid: headers sort, the state rail is the row's tone, no HTML table is left", async () => {
  served([proc("NF:ALIGN", { running: 1, failed: 1 })]);
  app(`/runs/${ID}?p=NF:ALIGN`);
  const p = await panel("ALIGN");
  const grid = await within(p).findByRole("grid", { name: "Tasks of ALIGN in flight" });
  expect(p.querySelector("table")).toBeNull();
  const tag = within(grid).getByRole("columnheader", { name: /Tag/ });
  expect(tag).toHaveAttribute("aria-sort", "none");
  act(() => tag.focus());
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(tag).toHaveAttribute("aria-sort", "ascending"));
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(tag).toHaveAttribute("aria-sort", "descending"));
  expect(within(within(grid).getAllByRole("row")[1]).getAllByRole("gridcell")[0]).toHaveTextContent("S02");
  // the failed row's rail
  const failed = within(grid).getByText("Failed").closest(".ag-row") as HTMLElement;
  expect(failed.style.getPropertyValue("--tone")).toBe("var(--sp-state-failed)");
});

test("Enter on a task's first cell opens the job, as a click on its button does", async () => {
  served([proc("NF:ALIGN", { running: 1, failed: 1 })]);
  const router = app(`/runs/${ID}?p=NF:ALIGN`);
  const grid = await within(await panel("ALIGN")).findByRole("grid", { name: "Tasks of ALIGN in flight" });
  const cell = within(within(grid).getAllByRole("row")[1]).getAllByRole("gridcell")[0];
  act(() => cell.focus());
  await userEvent.keyboard("{Enter}");
  expect(await screen.findByRole("region", { name: "ALIGN (S01), task" })).toBeInTheDocument();
  expect(router.state.location.search).toEqual({ tab: "summary", p: "NF:ALIGN", t: "tsk_1" });
});

test("a URL with ?p= and &t= opens the job in the panel; another process in the list closes it", async () => {
  served([proc("NF:FASTQC", { succeeded: 4 }), proc("NF:ALIGN", { running: 1, failed: 1 })]);
  const router = app(`/runs/${ID}?p=NF:ALIGN&t=tsk_2`);
  expect(await screen.findByRole("region", { name: "ALIGN (S02), task" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Show process NF:FASTQC" }));
  expect(await panel("FASTQC")).toBeInTheDocument();
  expect(router.state.location.search).toEqual({ p: "NF:FASTQC" });
});

test("a task id that is no task of the run says so and leaves the process panel", async () => {
  served([proc("NF:ALIGN", { running: 1 })]);
  app(`/runs/${ID}?p=NF:ALIGN&t=tsk_999`);
  expect(await screen.findByText("This task could not be reopened.")).toBeInTheDocument();
  expect(await panel("ALIGN")).toBeInTheDocument();
});

test("All tasks goes to the Tasks tab on the process", async () => {
  served([proc("NF:ALIGN", { running: 1 })]);
  const router = app(`/runs/${ID}?p=NF:ALIGN`);
  await userEvent.click(await screen.findByRole("button", { name: "Open ALIGN in Tasks" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "tasks", process: "NF:ALIGN" }));
});

test("a row is one line: the state word is its description, not a second line of text", async () => {
  served([proc("NF:ALIGN", { running: 2 })]);
  app(`/runs/${ID}`);
  const row = await screen.findByRole("button", { name: "Show process NF:ALIGN" });
  expect(row).toHaveAccessibleDescription("Running");
  expect(row.querySelector(".sp-sg-mark")).toHaveAttribute("title", "Running");
});

test("a finished process shows its summary: shortest, median and longest, peak memory, a link to its tasks", async () => {
  const timed = (n: number, s: number, peak: number) => ({ ...task(n, "succeeded"), resources: { ...NO_RESOURCES, realtime_s: s, peak_rss_bytes: peak * GIB, memory_bytes: 8 * GIB } });
  served([proc("NF:ALIGN", { succeeded: 3 })], {
    [`${URL_}/tasks`]: { items: [timed(1, 60, 1), timed(2, 180, 3), timed(3, 120, 2)], next: null },
  });
  const router = app(`/runs/${ID}?p=NF:ALIGN`);
  const p = await panel("ALIGN");
  const summary = await within(p).findByLabelText("ALIGN summary");
  expect(within(summary).getByText("Shortest").nextElementSibling).toHaveTextContent("1 min");
  expect(within(summary).getByText("Median").nextElementSibling).toHaveTextContent("2 min");
  expect(within(summary).getByText("Longest").nextElementSibling).toHaveTextContent("3 min");
  expect(within(summary).getByText("Peak memory").nextElementSibling).toHaveTextContent("3.0 GB of 8.0 GB");
  expect(within(p).queryByRole("grid")).toBeNull();
  await userEvent.click(within(p).getByRole("button", { name: "See the 3 tasks" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "tasks", process: "NF:ALIGN" }));
});

test("once the run has ended the panel lists failed tasks, and a process with no job reads 0, not 0 yet", async () => {
  served([proc("NF:ALIGN", { failed: 1, succeeded: 1 }), proc("NF:MERGE", {})], { [URL_]: { ...DETAIL, ...run({ state: "failed", ended_at: "2026-10-25T10:00:00Z" }), params: {} } });
  app(`/runs/${ID}?p=NF:ALIGN`);
  const align = await panel("ALIGN");
  expect(within(align).getByRole("heading", { level: 4, name: "Failed tasks" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Show process NF:MERGE" }).closest("tr")).toHaveTextContent("Not run");
});

test("on the phone a row counts only what is not zero, and a step's details are a sheet", async () => {
  viewport(390);
  served([proc("NF:ALIGN", { failed: 1, succeeded: 1 }), proc("NF:SORT", { succeeded: 2 })]);
  app(`/runs/${ID}`);
  const [align, sort] = await Promise.all(["ALIGN", "SORT"].map(async (n) => (await screen.findByRole("button", { name: `Show process NF:${n}` })).closest("tr")!));
  expect(align).toHaveTextContent("1 failed");
  expect(align).not.toHaveTextContent(/running|queued|pending|retried/);
  expect(sort).not.toHaveTextContent(/running|failed/);
  await userEvent.click(screen.getByRole("button", { name: "Show process NF:ALIGN" }));
  const sheet = await screen.findByRole("dialog");
  expect(within(sheet).getByRole("region", { name: "ALIGN, selected process" })).toBeInTheDocument();
});

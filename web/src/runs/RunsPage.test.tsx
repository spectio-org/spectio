/// <reference types="node" />
import { readFileSync } from "node:fs";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FakeEventSource, app, fetched, json, run, serve, stubStream, viewport } from "../testing";
import { ROW_HEIGHT, ROW_HEIGHT_COMPACT } from "./RunsPage";

// The runs page renders AG Grid and these tests type with userEvent: several take 3 to 4.5 s
// here and went past the default 5 s on CI once FU-P3-115b added its columns (#248).
vi.setConfig({ testTimeout: 15_000 });

beforeEach(stubStream);
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear(); // the column picker, order and density are kept in the browser
});

const SUMMARY = { groups: [{ key: "running", count: 1 }, { key: "failed", count: 1 }] };
const observed = run({
  id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V2X",
  name: "pilot-hand",
  origin: "cli-observed",
  head: { session: null, node: "login1", alive: true, exit_code: null, checked: true },
});
const failed = run({
  id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V3Y",
  name: "sarek-c",
  state: "failed",
  ended_at: "2026-10-31T08:00:00+00:00",
  failure: { class: "task_failed", message: "exit 1 · DEEPVARIANT (NA12878)" },
});

test('the empty list reads "No runs yet." with a link to launch', async () => {
  serve({ "/api/v1/runs:summary": { groups: [] }, "/api/v1/runs": { items: [], next: null } });
  app("/runs");
  const empty = (await screen.findByText("No runs yet.")).parentElement!;
  expect(within(empty).getByRole("link", { name: "Launch a workflow" })).toHaveAttribute("href", "/launch");
  expect(screen.getByRole("heading", { level: 1, name: "Runs" })).toBeInTheDocument();
});

test("the table shows each run with its state Tag and line, a row label, and a terminal run's Tag", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), observed, failed], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const header = within(table).getAllByRole("columnheader").map((h) => h.textContent?.trim());
  expect(header).toEqual(["", "Pinned", "Run", "Pipeline", "State", "Tasks", "Started", "Duration", "Open or copy", "Cancel or delete"]);
  // the API's order, newest first: no header is sorted until one is pressed (FU-P3-115b)
  expect(within(table).getByRole("columnheader", { name: "Run" })).toHaveAttribute("aria-sort", "none");
  const open = within(table).getByRole("link", { name: "Open run rnaseq-a" });
  expect(open).toHaveAttribute("href", "/runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V1W");
  const row = open.closest('[role="row"]') as HTMLElement;
  expect(within(row).getByText("Running")).toBeInTheDocument();
  expect(row.querySelector(".sp-done")).toHaveTextContent("24 / 32 tasks"); // one format, the unit for a screen reader (#385)
  expect(within(row).getByText("7T9V1W")).toBeInTheDocument();
  const hand = within(table).getByRole("link", { name: "Open run pilot-hand" }).closest('[role="row"]') as HTMLElement;
  // a run from a terminal has its Tag
  expect(within(hand).getByText("From a terminal")).toHaveClass("sp-tag");
  const bad = within(table).getByRole("link", { name: "Open run sarek-c" }).closest('[role="row"]') as HTMLElement;
  expect(within(bad).getByText("Failed")).toBeInTheDocument();
  // one Tag and one short line under it: what failed
  const state = within(bad).getByText("Failed").closest('[role="gridcell"]') as HTMLElement;
  expect(within(bad).getByText("Failed")).toHaveClass("sp-tag");
  expect(state.textContent).toBe("FailedTask failed");
});

test("#161: the state filter's items are radios with their count; the search asks the server", async () => {
  const mock = serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const group = await screen.findByRole("radiogroup", { name: "Show runs" });
  // each item carries its word and its count (the count follows
  // the word inside the name, as the pills' did)
  const items: [RegExp, string][] = [
    [/^All/, "2"],
    [/^Active/, "1"],
    [/^Failed/, "1"],
    [/^Succeeded/, "0"],
    [/^Cancelled/, "0"],
  ];
  for (const [name, n] of items) {
    const input = within(group).getByRole("radio", { name });
    // Mantine's item label is the input's sibling, pointing at it with htmlFor
    const item = group.querySelector(`label[for="${input.id}"]`) as HTMLElement;
    expect(item.querySelector(".sp-seg-count")?.textContent).toBe(n);
  }
  expect(within(group).getByRole("radio", { name: /^All/ })).toBeChecked();
  await userEvent.click(within(group).getByRole("radio", { name: /^Failed/ }));
  expect(screen.getByRole("radio", { name: /^Failed/ })).toBeChecked();
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?state=failed&limit=50"));
  await userEvent.click(screen.getByRole("radio", { name: /^Active/ }));
  await waitFor(() =>
    expect(fetched(mock)).toContain("/api/v1/runs?state=preparing,queued,running,pausing,paused,awaiting_review,cancelling&limit=50"),
  );
  await userEvent.type(screen.getByRole("searchbox", { name: "Search a run or a pipeline" }), "rna");
  await waitFor(() => expect(fetched(mock).some((u) => u.includes("q=rna"))).toBe(true));
});

test("the pages: the numbers, Next and the runs per page ask the server, live in the URL, and replace the rows", async () => {
  const mock = serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs?limit=50&offset=50": { items: [failed], next: null, total: 51 },
    "/api/v1/runs": { items: [run()], next: "abc", total: 51 },
  });
  const router = app("/runs");
  const pager = await screen.findByRole("navigation", { name: "Pages of runs" });
  expect(within(pager).getByRole("button", { name: "Page 1" })).toHaveAttribute("aria-current", "page");
  await userEvent.click(within(pager).getByRole("button", { name: "Next page" }));
  expect(await screen.findByRole("link", { name: "Open run sarek-c" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Open run rnaseq-a" })).toBeNull();
  expect(screen.getByText("51–51 of 51 runs · newest first")).toBeInTheDocument();
  expect(router.state.location.search).toEqual({ page: 2 });
  // another list starts at its first page
  await userEvent.click(screen.getByRole("radio", { name: /^Failed/ }));
  await waitFor(() => expect(router.state.location.search).toEqual({ state: "failed" }));
  // the size is kept in this browser
  await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Runs per page" }), "25");
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?state=failed&limit=25"));
  expect(window.localStorage.getItem("spectio.runs.pageSize.v1")).toBe("25");
});

test("a page past the end, as after a delete, leads to the last one", async () => {
  serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs?limit=50&offset=400": { items: [], next: null, total: 60 },
    "/api/v1/runs?limit=50&offset=50": { items: [failed], next: null, total: 60 },
  });
  const router = app("/runs?page=9");
  expect(await screen.findByRole("link", { name: "Open run sarek-c" })).toBeInTheDocument();
  expect(router.state.location.search).toEqual({ page: 2 });
});

test("a stream frame refetches the list; a lost stream reads Reconnecting…", async () => {
  const mock = serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  await screen.findByRole("link", { name: "Open run rnaseq-a" });
  const stream = FakeEventSource.last!;
  expect(stream.url).toBe("/api/v1/events/stream");
  stream.open();
  expect(await screen.findByText(/live, updated \d+ s ago/)).toBeInTheDocument();
  const before = fetched(mock).filter((u) => u.startsWith("/api/v1/runs?")).length;
  stream.frame({ run_id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W" });
  await waitFor(
    () => expect(fetched(mock).filter((u) => u.startsWith("/api/v1/runs?")).length).toBeGreaterThan(before),
    { timeout: 3000 },
  );
  stream.fail();
  expect(await screen.findByText("Reconnecting…")).toBeInTheDocument();
});

test("an older response that lands last does not overwrite the list of the pressed filter", async () => {
  let release: () => void = () => {};
  serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs?state=failed": { items: [failed], next: null },
    "/api/v1/runs": () => new Promise<Response>((done) => (release = () => done(json(200, { items: [run()], next: null })))),
  });
  app("/runs");
  await userEvent.click(await screen.findByRole("radio", { name: /^Failed/ }));
  expect(await screen.findByRole("link", { name: "Open run sarek-c" })).toBeInTheDocument();
  release();
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByRole("link", { name: "Open run rnaseq-a" })).toBeNull();
  expect(screen.getByRole("link", { name: "Open run sarek-c" })).toBeInTheDocument();
});

test("a stream frame reads the page shown again, not the first one", async () => {
  const mock = serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs": { items: [run()], next: null, total: 51 },
  });
  app("/runs?page=2");
  await screen.findByRole("link", { name: "Open run rnaseq-a" });
  const asked = () => fetched(mock).filter((u) => u === "/api/v1/runs?limit=50&offset=50").length;
  const before = asked();
  const stream = FakeEventSource.last!;
  stream.open();
  stream.frame({ run_id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W" });
  await waitFor(() => expect(asked()).toBeGreaterThan(before), { timeout: 3000 });
  expect(fetched(mock)).not.toContain("/api/v1/runs?limit=50");
});

test("UX-PAR-01, inbox #91 (b): each row shows its pipeline's mark: nf-core for an nf-core/ name, else the engine's", async () => {
  const snake = run({
    id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V4Z",
    name: "plate-qc-a",
    workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/shared/demo-lab/pipelines/plate-qc", name: "plate-qc", version: null },
    summary: { tasks: { done: 31, total: 96, failed: 0, cached: 0 }, last_failure: null, stage_mode: "quarters" },
  });
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), snake], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const nf = within(table).getByRole("link", { name: "Open run rnaseq-a" }).closest('[role="row"]') as HTMLElement;
  const mark = within(nf).getByRole("img", { name: "nf-core" });
  expect(mark.getAttribute("src")).toMatch(/logo-nf-core/);
  expect(Number(mark.getAttribute("width"))).toBeGreaterThanOrEqual(16);
  expect(Number(mark.getAttribute("width"))).toBeLessThanOrEqual(24);
  // The pipeline's name, then whose it is and its version; Nextflow's running total is "known so far".
  expect(within(nf).getByText("rnaseq").parentElement).toHaveTextContent("rnaseqnf-core · 3.27.0");
  expect(nf.querySelector(".sp-done")).toHaveTextContent(/known so far$/);
  const sm = within(table).getByRole("link", { name: "Open run plate-qc-a" }).closest('[role="row"]') as HTMLElement;
  expect(within(sm).getByRole("img", { name: "Snakemake" }).getAttribute("src")).toMatch(/logo-snakemake/);
  expect(sm.querySelector(".sp-done")).toHaveTextContent(/^\d+ \/ \d+ jobs$/); // UX-PAR-20, the unit inline (#385)
  // a path gives way to the pipeline's name; the state's line says what runs
  expect(within(sm).getByText("plate-qc")).toHaveClass("sp-what-name");
  expect(within(sm).getByText("3 jobs running")).toBeInTheDocument();
});

test("UX-PAR-12: the state filter lives in the URL, so Home's cards can link to it", async () => {
  const mock = serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [failed], next: null } });
  const router = app("/runs?state=failed");
  expect(await screen.findByRole("radio", { name: /^Failed/ })).toBeChecked();
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?state=failed&limit=50"));
  await userEvent.click(screen.getByRole("radio", { name: /^All/ }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
  await userEvent.click(screen.getByRole("radio", { name: /^Active/ }));
  await waitFor(() => expect(router.state.location.search).toEqual({ state: "active" }));
});

test("UX-PAR-12: the name filter lives in the URL too, next to the state filter", async () => {
  const mock = serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [failed], next: null } });
  const router = app("/runs?state=failed&q=sar");
  expect(await screen.findByRole("searchbox", { name: "Search a run or a pipeline" })).toHaveValue("sar");
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?state=failed&q=sar&limit=50"));
  await userEvent.type(screen.getByRole("searchbox", { name: "Search a run or a pipeline" }), "ek");
  await waitFor(() => expect(router.state.location.search).toEqual({ state: "failed", q: "sarek" }));
  await userEvent.click(screen.getByRole("radio", { name: /^All/ }));
  await waitFor(() => expect(router.state.location.search).toEqual({ q: "sarek" }));
  await userEvent.clear(screen.getByRole("searchbox", { name: "Search a run or a pipeline" }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
});

test("CR-P3PARA-09: the name box follows the URL when a link drops or changes q", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [failed], next: null } });
  const router = app("/runs?q=sar");
  const box = await screen.findByRole("searchbox", { name: "Search a run or a pipeline" });
  expect(box).toHaveValue("sar");
  // A link to /runs with no q (Home's "All runs"): the box empties with the list.
  act(() => void router.navigate({ to: "/runs" }));
  await waitFor(() => expect(box).toHaveValue(""));
  act(() => void router.navigate({ to: "/runs", search: { q: "rna" } }));
  await waitFor(() => expect(box).toHaveValue("rna"));
  // Typing still lands in the URL, and a trailing space the user typed stays in the box.
  await userEvent.type(box, "seq ");
  await waitFor(() => expect(router.state.location.search).toEqual({ q: "rnaseq" }));
  await new Promise((r) => setTimeout(r, 300));
  expect(box).toHaveValue("rnaseq ");
});

test("UX-PAR-18: the footer says which runs are shown, of how many", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: "abc", total: 2 } });
  app("/runs");
  expect(await screen.findByText("1–1 of 2 runs · newest first")).toBeInTheDocument();
  expect(screen.getByRole("searchbox", { name: "Search a run or a pipeline" })).toBeInTheDocument();
});

test("a Tasks cell is the count, the succeeded and failed tasks, then the bar; words when no task is known", async () => {
  const none = { task_counts: {}, summary: { tasks: { done: 0, total: 0, failed: 0, cached: 0 }, last_failure: null, stage_mode: "quarters" as const } };
  const empty = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V6A", name: "just-queued", state: "queued", ...none });
  const early = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V6B", name: "never-began", state: "failed", ...none });
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), { ...failed, task_counts: { succeeded: 76, failed: 4 } }, empty, early], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const cells = [...table.querySelectorAll(".sp-prog-cell")];
  expect(cells).toHaveLength(2);
  for (const cell of cells) expect(cell.children[1]).toHaveClass("sp-prog-bar");
  expect(cells[1].querySelector(".sp-tallies")).toHaveTextContent("76 succeeded 4 failed");
  // the bar says each state's count and share
  await userEvent.hover(cells[1].querySelector(".sp-prog-bar")!);
  expect(await screen.findByRole("tooltip")).toHaveTextContent(/Tasks of sarek-c.*76 succeeded 95 %.*4 failed 5 %/);
  expect([...table.querySelectorAll(".sp-prog-none")].map((c) => c.textContent)).toEqual(["—", "No task started"]);
  // the column head follows the cell: left, not right-aligned
  expect(within(table).getByRole("columnheader", { name: "Tasks" })).not.toHaveClass("ag-right-aligned-header");
});

/** `GET /runs:summary` by what it groups, whatever the filters; the states otherwise. */
const facets = (by: Record<string, string[]>) => (url: URL) => {
  const keys = by[url.searchParams.get("group_by") ?? ""];
  return json(200, keys ? { groups: keys.map((key, n) => ({ key, count: n + 1 })) } : SUMMARY);
};
const openFilters = async () => {
  await userEvent.click(await screen.findByRole("button", { name: /^Filter/ }));
  return screen.findByRole("dialog", { name: /^Filter/ }); // named by its button
};

test("one Filter button holds every filter; each asks the server, lives in the URL and shows as a chip", async () => {
  const mock = serve({
    "/api/v1/runs:summary": facets({
      engine: ["nextflow", "snakemake"],
      source: ["git", "nf-core"],
      workflow: ["nf-core/rnaseq", "nf-core/sarek"],
      failure: ["tool_error"],
      target: ["none"],
    }),
    "/api/v1/runs": { items: [run(), failed], next: null },
  });
  const router = app("/runs?page=3&state=failed");
  const sheet = await openFilters();
  await userEvent.click(await within(sheet).findByRole("radio", { name: "Snakemake 2" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ state: "failed", engine: "snakemake" }));
  await userEvent.click(within(sheet).getByRole("radio", { name: "nf-core 2" }));
  await userEvent.click(within(sheet).getByRole("radio", { name: "Tool error 1" }));
  await userEvent.click(within(sheet).getByRole("radio", { name: /^sarek nf-core/ }));
  const asked = "engine=snakemake&source=nf-core&workflow=nf-core/sarek&failure=tool_error";
  await waitFor(() => expect(fetched(mock)).toContain(`/api/v1/runs?state=failed&${asked}&limit=50`));
  // the state buttons count under the filters, and a filter's choices under the state and the other filters
  expect(fetched(mock)).toContain(`/api/v1/runs:summary?group_by=state&${asked}`);
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs:summary?group_by=engine&state=failed&source=nf-core&workflow=nf-core/sarek&failure=tool_error"));
  await userEvent.click(within(sheet).getByRole("button", { name: "Done" }));
  const chips = await screen.findByRole("group", { name: "Filters set" });
  expect(screen.getByRole("button", { name: "Filter, 4 set" })).toBeInTheDocument();
  await userEvent.click(within(chips).getByRole("button", { name: "Remove Engine: Snakemake" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ state: "failed", source: "nf-core", workflow: "nf-core/sarek", failure: "tool_error" }));
  await userEvent.click(within(chips).getByRole("button", { name: "Clear all" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ state: "failed" }));
  expect(screen.queryByRole("group", { name: "Filters set" })).toBeNull();
  // a day, as Home's Activity links to it
  act(() => void router.navigate({ to: "/runs", search: { started: "2026-10-31" } }));
  await waitFor(() => expect(fetched(mock).some((u) => /runs\?since=2026-10-3[01]T.*&until=2026-1[01]-\d\dT.*&limit=50/.test(u))).toBe(true));
  await userEvent.click(await screen.findByRole("button", { name: /^Remove Created: Sat/ }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
});

test("UX-G3a-05: below 1100 px the grid drops Started", async () => {
  viewport(1024);
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  // the media query is read in an effect: the grid first renders wide, then drops Started
  await waitFor(() =>
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent?.trim())).toEqual(["", "Pinned", "Run", "Pipeline", "State", "Tasks", "Duration", "Open or copy", "Cancel or delete"]),
  );
});

test("a cell takes focus from the keyboard: the header, then the first run's name cell", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), failed], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  act(() => within(table).getByRole("columnheader", { name: "Run" }).focus());
  await userEvent.keyboard("{ArrowDown}");
  await waitFor(() => expect(document.activeElement).toHaveAttribute("role", "gridcell"));
  expect(document.activeElement).toHaveTextContent("rnaseq-a");
});

test("CR-P3FU101A-01: Enter on a run's name cell opens the run", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), failed], next: null } });
  const router = app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  act(() => within(table).getByRole("columnheader", { name: "Run" }).focus());
  await userEvent.keyboard("{ArrowDown}");
  await waitFor(() => expect(document.activeElement).toHaveTextContent("rnaseq-a"));
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(router.state.location.pathname).toBe("/runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V1W"));
});

const MODULE_TARGET = {
  kind: "module",
  name: "nf-core/fastqc",
  version: "0.0.0-6d1763b",
  hash: null,
  source: "registry",
  path: null,
  flag: null,
  more: 0,
  checksum_changed: null,
} as const;
const moduleRun = run({
  id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V4Z",
  name: "fastqc-one",
  target: {
    kind: "module",
    name: "nf-core/fastqc",
    version: "0.0.0-6d1763b",
    hash: null,
    source: "registry",
    path: null,
    flag: null,
    more: 0,
    checksum_changed: null,
  },
});

test("#161: a module or rule run carries its Tag, and the Scope filter is kept in the URL", async () => {
  const ruleRun = run({
    id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V5Z",
    name: "qc-one",
    target: { ...MODULE_TARGET, kind: "rule", name: "qc_report", version: null, source: null, flag: "target", checksum_changed: null },
  });
  const changed = run({
    id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V6Z",
    name: "fastqc-two",
    target: { ...MODULE_TARGET, checksum_changed: true },
  });
  const mock = serve({ "/api/v1/runs:summary": facets({ target: ["module", "none", "rule"] }), "/api/v1/runs": { items: [moduleRun, ruleRun, changed, run()], next: null } });
  const router = app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const rowOf = (name: string) => within(table).getByRole("link", { name: `Open run ${name}` }).closest("[role=row]") as HTMLElement;
  // a module run is its module: its name, whose it is, and the Tag
  expect(within(rowOf("fastqc-one")).getByText("fastqc")).toHaveClass("sp-what-name");
  expect(within(rowOf("fastqc-one")).getByText("Module")).toHaveClass("sp-tag");
  expect(within(rowOf("qc-one")).getByText("qc_report", { exact: false, selector: ".sp-tag" })).toHaveTextContent("Rule · qc_report");
  expect(within(rowOf("qc-one")).getByText("qc_report", { exact: false, selector: ".sp-tag" })).toHaveAttribute("data-tone", "sky");
  expect(within(rowOf("fastqc-two")).getByText("checksum changed")).toBeInTheDocument();
  const sheet = await openFilters();
  const scope = await within(sheet).findByRole("radiogroup", { name: "Scope" });
  expect(within(scope).getAllByRole("radio").map((o) => (o as HTMLInputElement).value)).toEqual(["module", "none", "rule", "any"]);
  await userEvent.click(within(scope).getByRole("radio", { name: "Single steps 4" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ target: "any" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?target=any&limit=50"));
  await userEvent.click(within(sheet).getByRole("button", { name: "Clear Scope" }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
});

test("#161: with no run of one step, there is no Scope filter", async () => {
  serve({ "/api/v1/runs:summary": facets({ target: ["none"] }), "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  expect(table).toBeInTheDocument();
  const sheet = await openFilters();
  expect(within(sheet).getByRole("radiogroup", { name: "Created" })).toBeInTheDocument();
  expect(within(sheet).queryByRole("radiogroup", { name: "Scope" })).toBeNull();
});

test("#161: an unknown ?target= is dropped", async () => {
  const mock = serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [moduleRun], next: null } });
  app("/runs?target=bogus&state=failed");
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?state=failed&limit=50"));
  expect(screen.queryByRole("group", { name: "Filters set" })).toBeNull();
});

// FU-P3-115b: selection, the bulk bar and its Delete sheet, the pin button, sortable headers.
const done = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V5Q", name: "atac-d", state: "succeeded", ended_at: "2026-10-31T09:00:00+00:00" });
const LIST = { "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), failed, done], next: null } };
const tick = (name: string) => userEvent.click(screen.getByRole("checkbox", { name: `Select run ${name}` }));

test("FU-P3-115b: a selected run that has not ended keeps Delete refused, with its reason", async () => {
  serve(LIST);
  app("/runs");
  await screen.findByRole("grid", { name: "Runs" });
  await tick("sarek-c");
  expect(screen.getByText("1 selected")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Delete…" })).not.toHaveAttribute("aria-disabled");
  await tick("rnaseq-a");
  const del = screen.getByRole("button", { name: "Delete…" });
  expect(del).toHaveAttribute("aria-disabled", "true");
  expect(del).toHaveAccessibleDescription("1 selected run has not ended: cancel it first");
  await userEvent.click(del);
  expect(screen.queryByRole("dialog")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Clear selection" }));
  expect(screen.queryByText(/selected$/)).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Select run sarek-c" })).not.toBeChecked();
});

test("FU-P3-115b: the Delete sheet lists the runs and sends directories only when ticked", async () => {
  const bodies: unknown[] = [];
  serve({
    ...LIST,
    "/api/v1/runs:delete": (_url: URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return json(200, { deleted: [failed.id, done.id], directories: [] });
    },
  });
  app("/runs");
  await screen.findByRole("grid", { name: "Runs" });
  await userEvent.click(screen.getByRole("checkbox", { name: "Select all runs on this page" }));
  await tick("rnaseq-a");
  const opener = screen.getByRole("button", { name: "Delete…" });
  await userEvent.click(opener);
  const sheet = await screen.findByRole("dialog", { name: "Delete 2 runs?" });
  expect(sheet).toHaveAttribute("aria-modal", "true");
  expect(within(sheet).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["sarek-c · Failed", "atac-d · Succeeded"]);
  expect(within(sheet).getByRole("checkbox", { name: "Also delete their run directories" })).not.toBeChecked();
  // the dialog footer of ui-spec §12.4 (UI-18): Cancel then the confirm, in the theme's failed colour
  const foot = sheet.querySelector(".sp-dialog-foot")!;
  expect(within(foot as HTMLElement).getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancel", "Delete"]);
  const confirm = within(sheet).getByRole("button", { name: "Delete" });
  expect(confirm.getAttribute("style")).toContain("--mantine-color-failed");
  expect(confirm.getAttribute("style")).not.toContain("--mantine-color-red");
  expect(opener.getAttribute("style") ?? "").not.toContain("--mantine-color-red");
  await userEvent.click(within(sheet).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(bodies).toEqual([{ ids: [failed.id, done.id], directories: false }]));
  expect(await screen.findByText("2 runs deleted")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  // Delete… has gone with the selection: focus lands on what the delete said
  await waitFor(() => expect(document.activeElement).toHaveTextContent("2 runs deleted"));

  await tick("atac-d");
  await userEvent.click(screen.getByRole("button", { name: "Delete…" }));
  const again = await screen.findByRole("dialog", { name: "Delete 1 run?" });
  // one run: the sheet's words are singular (FU-P3-116)
  expect(again).toHaveTextContent("Spectio forgets this run: it leaves the list, the counts and Home. Its files stay where they are.");
  expect(again).toHaveTextContent("Removes /scratch/alice/spectio-runs/<run ID> of the run:");
  expect(again).not.toHaveTextContent(/these runs|each run/);
  await userEvent.click(within(again).getByRole("checkbox", { name: "Also delete its run directory" }));
  await userEvent.click(within(again).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(bodies[1]).toEqual({ ids: [done.id], directories: true }));
});

test("FU-P3-115b: a 409 keeps the sheet open with the run named and why", async () => {
  serve({
    ...LIST,
    "/api/v1/runs:delete": () =>
      json(409, {
      type: "/problems/directory-not-removable",
      title: "Directory not removable",
      detail: "Spectio removes only a run directory it created and no other run uses.",
      errors: [{ field: failed.id, message: "started from a terminal: its launch directory is your own" }],
    }),
  });
  app("/runs");
  await screen.findByRole("grid", { name: "Runs" });
  await tick("sarek-c");
  await userEvent.click(screen.getByRole("button", { name: "Delete…" }));
  const sheet = await screen.findByRole("dialog", { name: "Delete 1 run?" });
  await userEvent.click(within(sheet).getByRole("checkbox", { name: "Also delete its run directory" }));
  await userEvent.click(within(sheet).getByRole("button", { name: "Delete" }));
  const alert = await within(sheet).findByRole("alert");
  expect(alert).toHaveTextContent("Nothing was deleted. Spectio removes only a run directory it created and no other run uses.");
  expect(alert).toHaveTextContent("sarek-c: started from a terminal: its launch directory is your own");
  expect(screen.getByRole("dialog", { name: "Delete 1 run?" })).toBeInTheDocument();
});

test("FU-P3-115b: the pin button is pressed for a pinned run and sends PATCH pinned", async () => {
  const calls: { url: string; method?: string; body?: string }[] = [];
  serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs/": (url: URL, init?: RequestInit) => {
      calls.push({ url: url.pathname, method: init?.method, body: String(init?.body) });
      return json(200, { ...failed, pinned: true });
    },
    "/api/v1/runs": { items: [run({ pinned: true }), failed], next: null },
  });
  app("/runs");
  await screen.findByRole("grid", { name: "Runs" });
  expect(screen.getByRole("button", { name: "Pin run rnaseq-a" })).toHaveAttribute("aria-pressed", "true");
  const pin = screen.getByRole("button", { name: "Pin run sarek-c" });
  expect(pin).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(pin);
  await waitFor(() => expect(calls).toEqual([{ url: `/api/v1/runs/${failed.id}`, method: "PATCH", body: '{"pinned":true}' }]));
});

test("FU-P3-115b: a header sorts on the server, lives in the URL, and the footer says the order", async () => {
  const mock = serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), failed], next: "abc" } });
  const router = app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const name = within(table).getByRole("columnheader", { name: "Run" });
  expect(name).toHaveAttribute("aria-sort", "none");
  act(() => name.focus());
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(router.state.location.search).toEqual({ sort: "name" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?sort=name&limit=50"));
  expect(name).toHaveAttribute("aria-sort", "ascending");
  expect(await screen.findByText("2 runs · by name")).toBeInTheDocument();
  // the server's order stays: the grid does not sort the rows itself
  const links = within(table).getAllByRole("link", { name: /^Open run / }).map((a) => a.textContent);
  expect(links).toEqual(["rnaseq-a", "sarek-c"]);
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?sort=-name&limit=50"));
  // a sort change asks for a first page
  expect(fetched(mock).filter((u) => u.includes("offset"))).toEqual([]);
});

test("FU-P3-115b: a sort from the URL is asked for and shown on its header", async () => {
  const mock = serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [failed], next: null } });
  app("/runs?sort=-duration&state=failed");
  const table = await screen.findByRole("grid", { name: "Runs" });
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?state=failed&sort=-duration&limit=50"));
  await waitFor(() => expect(within(table).getByRole("columnheader", { name: "Duration" })).toHaveAttribute("aria-sort", "descending"));
  expect(screen.getByText(/longest first$/)).toBeInTheDocument();
});

test("FU-P3-115b: on a phone each card starts with its box, and the bulk bar follows it", async () => {
  viewport(360);
  serve(LIST);
  app("/runs");
  await screen.findByRole("list", { name: "Runs" });
  // its own class, not the select wrappers' full-width one; its label is the 44 px hit area (UX-P3FU115B-01, -02)
  const box = screen.getByRole("checkbox", { name: "Select run atac-d" });
  expect(box).toHaveClass("sp-row-check");
  expect(box).not.toHaveClass("sp-select");
  expect(box.parentElement).toHaveClass("sp-row-hit");
  await userEvent.click(box.parentElement!);
  expect(box).toBeChecked();
  expect(screen.getByText("1 selected")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Delete…" })).not.toHaveAttribute("aria-disabled");
});

test("FU-P3-115b: from the keyboard, Space on a Select cell ticks its box and on the header ticks all", async () => {
  serve(LIST);
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const head = screen.getByRole("checkbox", { name: "Select all runs on this page" }).closest('[role="columnheader"]') as HTMLElement;
  act(() => within(table).getByRole("columnheader", { name: "Run" }).focus());
  await userEvent.keyboard("{ArrowDown}{ArrowLeft}{ArrowLeft}");
  await waitFor(() => expect(document.activeElement).toHaveAttribute("aria-colindex", "1"));
  await userEvent.keyboard(" ");
  expect(screen.getByRole("checkbox", { name: "Select run rnaseq-a" })).toBeChecked();
  act(() => head.focus());
  await userEvent.keyboard(" ");
  expect(screen.getByText("3 selected")).toBeInTheDocument();
});

test("CR-P3FU115B-01: a deleted run leaves the page at once", async () => {
  let gone = false;
  serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs:delete": () => ((gone = true), json(200, { deleted: [done.id], directories: [] })),
    "/api/v1/runs": () => json(200, { items: gone ? [failed] : [done, failed], next: null, total: gone ? 1 : 2 }),
  });
  app("/runs");
  await screen.findByRole("link", { name: "Open run atac-d" });
  await tick("atac-d");
  await userEvent.click(screen.getByRole("button", { name: "Delete…" }));
  const sheet = await screen.findByRole("dialog", { name: "Delete 1 run?" });
  await userEvent.click(within(sheet).getByRole("button", { name: "Delete" }));
  expect(await screen.findByText("1 run deleted")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole("link", { name: "Open run atac-d" })).toBeNull());
  expect(screen.getByRole("link", { name: "Open run sarek-c" })).toBeInTheDocument();
});

test("CR-P3FU115B-03: the grid sorts on one column only: Shift on a second header does not add a sort", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), failed], next: null } });
  app("/runs?sort=name");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const name = within(table).getByRole("columnheader", { name: "Run" });
  await waitFor(() => expect(name).toHaveAttribute("aria-sort", "ascending"));
  const state = within(table).getByRole("columnheader", { name: "State" });
  act(() => state.focus());
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
  await waitFor(() => expect(state).toHaveAttribute("aria-sort", "ascending"));
  expect(name).toHaveAttribute("aria-sort", "none");
});

test("CR-P3FU115B-04: a pin that succeeds clears what a failed one said", async () => {
  let fail = true;
  serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs/": () => (fail ? json(500, { title: "Server error", detail: "boom" }) : json(200, { ...failed, pinned: true })),
    "/api/v1/runs": { items: [run(), failed], next: null },
  });
  app("/runs");
  await screen.findByRole("grid", { name: "Runs" });
  await userEvent.click(screen.getByRole("button", { name: "Pin run sarek-c" }));
  expect(await screen.findByText(/^sarek-c was not pinned/)).toBeInTheDocument();
  fail = false;
  await userEvent.click(screen.getByRole("button", { name: "Pin run sarek-c" }));
  await waitFor(() => expect(screen.queryByText(/^sarek-c was not pinned/)).toBeNull());
});

// FU-P3-116: AG Grid's own icon set is left out (CSP, ui-spec §4.13), so every icon a grid shows
// is ours: an empty `.ag-icon` would draw as a solid square.
const shownIcons = (root: HTMLElement) => Array.from(root.querySelectorAll(".ag-icon")).filter((el) => !el.closest(".ag-hidden"));

test("FU-P3-116: sortable headers hold our SVG icons, sorted or not, and no empty AG Grid icon shows", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), failed], next: null } });
  app("/runs?sort=name");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const name = within(table).getByRole("columnheader", { name: "Run" });
  await waitFor(() => expect(name).toHaveAttribute("aria-sort", "ascending"));
  expect(name.querySelector(".ag-sort-ascending-icon:not(.ag-hidden) svg.sp-grid-icon")).not.toBeNull();
  const state = within(table).getByRole("columnheader", { name: "State" });
  expect(state.querySelector(".ag-sort-none-icon:not(.ag-hidden) svg.sp-grid-icon")).not.toBeNull();
  expect(shownIcons(table)).toEqual([]);
});

test("FU-P3-116: after Pin, focus stays on the pinned run's Pin button once its row moves to the top", async () => {
  let pinned = false;
  serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs/": () => ((pinned = true), json(200, { ...failed, pinned: true })),
    "/api/v1/runs": () => json(200, { items: pinned ? [{ ...failed, pinned: true }, run()] : [run(), failed], next: null }),
  });
  app("/runs");
  await screen.findByRole("grid", { name: "Runs" });
  await userEvent.click(screen.getByRole("button", { name: "Pin run sarek-c" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Pin run sarek-c" })).toHaveAttribute("aria-pressed", "true"));
  const rows = screen.getAllByRole("link", { name: /^Open run / }).map((a) => a.textContent);
  expect(rows).toEqual(["sarek-c", "rnaseq-a"]);
  await waitFor(() => expect(screen.getByRole("button", { name: "Pin run sarek-c" })).toHaveFocus());
});

// FU-P3-119: the open minors UX-P3FU115B-06 to -11 of the runs table's actions.
test("UX-P3FU115B-06: on a phone each card has its pin, pressed for a pinned run", async () => {
  viewport(360);
  const calls: { url: string; method?: string }[] = [];
  serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs/": (url: URL, init?: RequestInit) => (calls.push({ url: url.pathname, method: init?.method }), json(200, { ...failed, pinned: true })),
    "/api/v1/runs": { items: [run({ pinned: true }), failed], next: null },
  });
  app("/runs");
  await screen.findByRole("list", { name: "Runs" });
  expect(screen.getByRole("button", { name: "Pin run rnaseq-a" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "Pin run sarek-c" }));
  await waitFor(() => expect(calls).toEqual([{ url: `/api/v1/runs/${failed.id}`, method: "PATCH" }]));
});

test("UX-P3FU115B-07: a directory the server refuses marks the directories box invalid, described by why", async () => {
  serve({
    ...LIST,
    "/api/v1/runs:delete": () =>
      json(409, {
        type: "/problems/directory-not-removable",
        title: "Directory not removable",
        detail: "Spectio removes only a run directory it created and no other run uses.",
        errors: [{ field: failed.id, message: "started from a terminal: its launch directory is your own" }],
      }),
  });
  app("/runs");
  await screen.findByRole("grid", { name: "Runs" });
  await tick("sarek-c");
  await userEvent.click(screen.getByRole("button", { name: "Delete…" }));
  const sheet = await screen.findByRole("dialog", { name: "Delete 1 run?" });
  const dirs = within(sheet).getByRole("checkbox", { name: "Also delete its run directory" });
  expect(dirs).not.toHaveAttribute("aria-invalid");
  await userEvent.click(dirs);
  await userEvent.click(within(sheet).getByRole("button", { name: "Delete" }));
  await within(sheet).findByRole("alert");
  expect(dirs).toHaveAttribute("aria-invalid", "true");
  expect(dirs).toHaveAccessibleDescription(/This cannot be undone\. Nothing was deleted\. .*sarek-c: started from a terminal/);
  // unticked, the refusal no longer applies to the box
  await userEvent.click(dirs);
  expect(dirs).not.toHaveAttribute("aria-invalid");
});

test("UX-P3FU115B-08: the select-all box is mixed while some runs of the page are selected", async () => {
  serve(LIST);
  app("/runs");
  await screen.findByRole("grid", { name: "Runs" });
  const all = screen.getByRole("checkbox", { name: "Select all runs on this page" }) as HTMLInputElement;
  expect(all.indeterminate).toBe(false);
  await tick("sarek-c");
  expect(all.indeterminate).toBe(true);
  expect(all).not.toBeChecked();
  await userEvent.click(all);
  expect(all.indeterminate).toBe(false);
  expect(all).toBeChecked();
});

test("UX-P3FU115B-09: with a pinned run shown, the footer says pinned first, then the order", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run({ pinned: true }), failed], next: null } });
  app("/runs?sort=name");
  await screen.findByRole("grid", { name: "Runs" });
  expect(await screen.findByText("2 runs · pinned first, then by name")).toBeInTheDocument();
});

test("UX-P3FU115B-10: a third press on a sorted header restores the default order, newest first", async () => {
  const mock = serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), failed], next: null } });
  const router = app("/runs?sort=-name");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const name = within(table).getByRole("columnheader", { name: "Run" });
  await waitFor(() => expect(name).toHaveAttribute("aria-sort", "descending"));
  act(() => name.focus());
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(router.state.location.search).toEqual({}));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?limit=50"));
  expect(name).toHaveAttribute("aria-sort", "none");
  expect(await screen.findByText("2 runs · newest first")).toBeInTheDocument();
});

test("UX-P3FU115B-11: what a delete said goes once the list is filtered or a run is ticked", async () => {
  serve({ ...LIST, "/api/v1/runs:delete": () => json(200, { deleted: [failed.id], directories: [] }) });
  app("/runs");
  await screen.findByRole("grid", { name: "Runs" });
  await tick("sarek-c");
  await userEvent.click(screen.getByRole("button", { name: "Delete…" }));
  await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
  expect(await screen.findByText("1 run deleted")).toBeInTheDocument();
  await tick("atac-d");
  expect(screen.queryByText("1 run deleted")).toBeNull();

  await userEvent.click(screen.getByRole("button", { name: "Clear selection" }));
  await tick("atac-d");
  await userEvent.click(screen.getByRole("button", { name: "Delete…" }));
  await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
  expect(await screen.findByText("1 run deleted")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("radio", { name: /^Failed/ }));
  expect(screen.queryByText("1 run deleted")).toBeNull();
});

test("one line of controls: the search, the states, Filter, the table's display and the link", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const bar = await screen.findByRole("group", { name: "Filter runs" });
  expect(within(bar).getByRole("searchbox", { name: "Search a run or a pipeline" })).toBeInTheDocument();
  expect(within(bar).getByRole("radiogroup", { name: "Show runs" })).toBeInTheDocument();
  for (const name of ["Filter", "Table display", "Copy link to this list"]) expect(within(bar).getByRole("button", { name })).toBeInTheDocument();
  // the selection's bar takes its place
  await userEvent.click(await screen.findByRole("checkbox", { name: "Select run rnaseq-a" }));
  expect(screen.queryByRole("group", { name: "Filter runs" })).toBeNull();
  await userEvent.click(within(screen.getByRole("group", { name: "Selected runs" })).getByRole("button", { name: "Clear selection" }));
  expect(screen.getByRole("group", { name: "Filter runs" })).toBeInTheDocument();
});

test("a live row opens its logs and cancels after asking; an ended one is copied or deleted", async () => {
  const posted: string[] = [];
  const done = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V7Q", name: "atac-e", state: "succeeded", ended_at: "2026-10-31T09:00:00+00:00" });
  serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs/": (url: URL, init?: RequestInit) => (posted.push(`${init?.method} ${url.pathname}`), json(202, run({ state: "cancelling" }))),
    "/api/v1/runs": { items: [run(), done], next: null },
  });
  app("/runs");
  await screen.findByRole("grid", { name: "Runs" });
  expect(screen.getByRole("link", { name: "Logs rnaseq-a" })).toHaveAttribute("href", `/runs/${run().id}?tab=logs`);
  expect(screen.getByRole("link", { name: "Copy to a new launch atac-e" })).toHaveAttribute("href", `/launch?from=${done.id}`);
  expect(screen.queryByRole("button", { name: "Cancel atac-e" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Cancel rnaseq-a" }));
  const ask = await screen.findByRole("dialog", { name: "Cancel this run?" });
  expect(posted).toEqual([]);
  await userEvent.click(within(ask).getByRole("button", { name: "Cancel the run" }));
  await waitFor(() => expect(posted).toEqual([`POST /api/v1/runs/${run().id}:cancel`]));
  expect(await screen.findByText("Cancelling rnaseq-a")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Delete atac-e" }));
  expect(await screen.findByRole("dialog", { name: "Delete 1 run?" })).toBeInTheDocument();
});

test("Where, once shown, is the environment's label over its partition", async () => {
  window.localStorage.setItem("spectio.runs.columns.v2", JSON.stringify(["name", "where"]));
  const on = run({ environment: { name: "slurm", label: "HPC SLURM", executor: "slurm", slurm: { partition: "htc", account: null, time_min: null, mem_mib: null }, local: null, software: null, apptainer_args: null, compute: null, execution_profile: null, state: "recorded" } });
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [on], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  expect(within(table).getByText("HPC SLURM")).toBeInTheDocument();
  expect(within(table).getByText("htc")).toBeInTheDocument();
  window.localStorage.removeItem("spectio.runs.columns.v2");
});

test("on a phone, Filters opens a bottom sheet with the sort, kept in the URL", async () => {
  viewport(360);
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  const router = app("/runs");
  await userEvent.click(await screen.findByRole("button", { name: "Filter" }));
  const sheet = await screen.findByRole("dialog", { name: "Filters" });
  await userEvent.selectOptions(within(sheet).getByRole("combobox", { name: "Sort" }), "name");
  await waitFor(() => expect(router.state.location.search).toEqual({ sort: "name" }));
  expect(within(sheet).getByRole("button", { name: "Show 1 run" })).toBeInTheDocument();
});

test("UI-08: Started is a §12.8 date in a <time>, the exact time in its name; the pin has its own column", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-31T09:40:05+00:00"));
  try {
    serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
    app("/runs");
    const table = await screen.findByRole("grid", { name: "Runs" });
    const row = within(table).getByRole("link", { name: "Open run rnaseq-a" }).closest('[role="row"]') as HTMLElement;
    const at = within(row).getByText("2 h ago");
    expect(at.tagName).toBe("TIME");
    expect(at).toHaveAttribute("datetime", "2026-10-31T07:40:05+00:00");
    expect(at.getAttribute("aria-label")).toMatch(/^2 h ago, 2026-10-31 \d\d:40$/);
    // the pin is a star in its own column, so it lines up from row to row (§12.8)
    const pin = within(row).getByRole("button", { name: "Pin run rnaseq-a" });
    expect(pin.closest('[role="gridcell"]')).toHaveAttribute("col-id", "pin");
    expect(within(row).getByRole("link", { name: "Open run rnaseq-a" }).parentElement).toHaveClass("sp-run-name");
  } finally {
    vi.useRealTimers();
  }
});

/** Focuses `el` as a keyboard does. The tooltip opens on `:focus-visible` only, and jsdom's guess
 * at it does not follow a programmatic focus, so the test says the focus is visible. */
function keyboardFocus(el: HTMLElement) {
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, s: string) {
    return s === ":focus-visible" ? this === document.activeElement : matches.call(this, s);
  });
  act(() => el.focus());
}

test("CR-P3UI08-01: a clamped run name shows in full in a tooltip on keyboard focus", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  try {
    keyboardFocus(within(table).getByRole("link", { name: "Open run rnaseq-a" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("rnaseq-a");
  } finally {
    vi.restoreAllMocks();
  }
});

test("CR-P3UI08-01: on a phone the card's run name has the same tooltip on keyboard focus", async () => {
  viewport(360);
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const list = await screen.findByRole("list", { name: "Runs" });
  try {
    keyboardFocus(within(list).getByRole("link", { name: "Open run rnaseq-a" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("rnaseq-a");
  } finally {
    vi.restoreAllMocks();
  }
});

test("CR-01 (#385): a checkpoint run's progress reads in full in its cell, in a column wide enough for it", async () => {
  const open = run({
    id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V5Z",
    name: "wgs-open",
    summary: { tasks: { done: 242, total: 347, failed: 0, cached: 0, lower_bound: true }, last_failure: null, stage_mode: "quarters" },
  });
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [open], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const cell = within(table).getByText("242 / at least 347").closest('[role="gridcell"]') as HTMLElement;
  expect(cell.querySelector(".sp-done")).toHaveTextContent("242 / at least 347 tasks");
  expect(cell.querySelector(".sp-segbar")).not.toBeNull(); // the count, then the bar
  // the widths are written on the cells and headers: with margin for the longest text, not just the shortest
  expect(parseInt(cell.style.width, 10)).toBeGreaterThanOrEqual(110); // "242 / at least 347" on one line, the unit under it
  const started = within(table).getByRole("columnheader", { name: "Started" });
  expect(parseInt(started.style.width, 10)).toBeGreaterThanOrEqual(92); // "2 h ago", or a date and time on two lines
});

test("#353: the arrow keys to a Workflow or a Run cell open its tooltip; the cell's name says it whole, the chip stays in it", async () => {
  const changed = run({
    name: "fastqc-two",
    target: { ...MODULE_TARGET, kind: "rule", name: "qc_report", version: null, source: null, flag: "target", checksum_changed: true },
  });
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [changed], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const text = "nf-core/rnaseq 3.27.0 · rule qc_report · checksum changed";
  const cell = (col: string) => table.querySelector(`.ag-row [col-id="${col}"]`) as HTMLElement;
  // the clamp is CSS only: the cell's text holds all of it, and the warning stays visible in the cell
  for (const part of ["rnaseq", "nf-core", "3.27.0", "qc_report", "checksum changed"]) expect(cell("workflow")).toHaveTextContent(part);
  expect(within(cell("workflow")).getByText("checksum changed").closest(".sp-tag")).not.toBeNull();
  // from the State cell, as a user: the arrow keys (AG Grid never focuses a cell's own link or text)
  await userEvent.click(cell("state"));
  await userEvent.keyboard("{ArrowLeft}");
  expect(document.activeElement).toBe(cell("workflow"));
  expect(await screen.findByRole("tooltip")).toHaveTextContent(text);
  await userEvent.keyboard("{Escape}"); // dismissable (WCAG 1.4.13), the cell keeps its focus
  await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  expect(document.activeElement).toBe(cell("workflow"));
  await userEvent.keyboard("{ArrowLeft}");
  expect(document.activeElement).toBe(cell("name"));
  await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent("fastqc-two"));
});

test("#353: every row has the one height, and the tallest cell fits it", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), observed], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  for (const row of within(table).getAllByRole("row").filter((r) => r.classList.contains("ag-row"))) {
    expect(row.style.height).toBe(`${ROW_HEIGHT}px`);
  }
  const rule = (file: string, selector: string) => {
    const css = readFileSync(new URL(file, import.meta.url), "utf8");
    const at = css.indexOf(`${selector} {`);
    expect(at, `${selector} in ${file}`).toBeGreaterThanOrEqual(0);
    return css.slice(at, css.indexOf("}", at));
  };
  // the tallest cell is State: a 24 px Tag, 2 px, one line of text at 1.45; then the cell's padding
  // (4 px twice) and 3 px of borders
  expect(rule("../app.css", ".sp-grid-runs .ag-cell")).toContain("line-height: 1.45;");
  expect(rule("../shell/ui/ui.css", ".sp-tag")).toContain("height: 24px;");
  expect(rule("./runs-table.css", ".sp-two")).toContain("gap: 2px;");
  expect(ROW_HEIGHT).toBeGreaterThanOrEqual(24 + 2 + Math.ceil(13 * 1.45) + 2 * 4 + 3);
});

test("CR-07 (#385): a run card has no empty context line when its state has no context", async () => {
  viewport(360);
  const done = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V6Z", name: "wgs-done", state: "succeeded", ended_at: "2026-10-31T08:00:00+00:00" });
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [done], next: null } });
  app("/runs");
  const list = await screen.findByRole("list", { name: "Runs" });
  const card = within(list).getByRole("link", { name: "Open run wgs-done" }).closest("li") as HTMLElement;
  expect([...card.querySelectorAll("span")].filter((s) => s.children.length === 0 && s.textContent === "" && !s.closest(".sp-prog-bar"))).toEqual([]);
});

const headers = (table: HTMLElement) => within(table).getAllByRole("columnheader").map((h) => h.textContent?.trim());

test("the column picker hides and shows columns of the list, and the choice is remembered in this browser", async () => {
  window.localStorage.removeItem("spectio.runs.columns.v2");
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), observed], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  expect(headers(table)).not.toContain("Where"); // one value for most rows: a click away
  await userEvent.click(screen.getByRole("button", { name: "Table display" }));
  // the Run column cannot be hidden
  expect(await screen.findByRole("menuitem", { name: /^Run, always shown/ })).toHaveAttribute("disabled");
  await userEvent.click(screen.getByRole("menuitem", { name: /^Where, hidden/ }));
  await waitFor(() => expect(headers(table)).toContain("Where"));
  expect(JSON.parse(window.localStorage.getItem("spectio.runs.columns.v2")!)).toContain("where");
  await userEvent.click(screen.getByRole("menuitem", { name: /^Where, shown/ }));
  await waitFor(() => expect(headers(table)).not.toContain("Where"));
  window.localStorage.removeItem("spectio.runs.columns.v2");
});

test("a column hidden in an earlier visit stays hidden", async () => {
  window.localStorage.setItem("spectio.runs.columns.v2", JSON.stringify(["name", "workflow", "progress", "started_at"]));
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  expect(headers(table)).toEqual(["", "Pinned", "Run", "Pipeline", "Tasks", "Started", "Open or copy", "Cancel or delete"]);
  window.localStorage.removeItem("spectio.runs.columns.v2");
});

test("the columns follow the order saved for this browser", async () => {
  window.localStorage.setItem("spectio.runs.columnOrder.v2", JSON.stringify(["state", "name", "duration"]));
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  // the Select box and the pin stay first; the saved ones follow in their order, the rest after them
  expect(headers(table).slice(0, 5)).toEqual(["", "Pinned", "State", "Run", "Duration"]);
  window.localStorage.removeItem("spectio.runs.columnOrder.v2");
});

test("the compact density gives the rows a shorter height, remembered too", async () => {
  window.localStorage.removeItem("spectio.runs.tableDensity.v1");
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const row = () => table.querySelector<HTMLElement>(".ag-row")!;
  expect(row().style.height).toBe(`${ROW_HEIGHT}px`);
  await userEvent.click(screen.getByRole("button", { name: "Table display" }));
  await userEvent.click(await screen.findByText("Compact"));
  await waitFor(() => expect(row().style.height).toBe(`${ROW_HEIGHT_COMPACT}px`));
  expect(window.localStorage.getItem("spectio.runs.tableDensity.v1")).toBe("compact");
  window.localStorage.removeItem("spectio.runs.tableDensity.v1");
});

test("#161: the Single steps scope with no such run says so, and Any scope leads back", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [], next: null } });
  const router = app("/runs?target=any");
  expect(await screen.findByText("No run targets one step")).toBeInTheDocument();
  expect(screen.queryByText("No run matches these filters.")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Any scope" }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
});

test("the links back to the list open it as it was left, with its selection", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run({ name: "sarek-germline", state: "failed" })], total: 1 } });
  const router = app("/runs?state=failed&engine=nextflow");
  const pick = await screen.findByRole("checkbox", { name: /sarek-germline/ });
  await userEvent.click(pick);
  act(() => void router.navigate({ to: "/about" }));
  await waitFor(() => expect(screen.queryByRole("checkbox", { name: /sarek-germline/ })).toBeNull());
  await userEvent.click(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: /^Runs/ }));
  await waitFor(() => expect(router.state.location.search).toMatchObject({ state: "failed", engine: "nextflow" }));
  expect(await screen.findByRole("checkbox", { name: /sarek-germline/ })).toBeChecked();
});

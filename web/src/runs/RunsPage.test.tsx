/// <reference types="node" />
import { readFileSync } from "node:fs";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FakeEventSource, app, fetched, json, run, serve, stubStream, viewport } from "../testing";
import { ICONS } from "../icons";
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

test("the table shows each run with its state Tag and line, a row label, and a terminal run's Tag and host", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), observed, failed], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const header = within(table).getAllByRole("columnheader").map((h) => h.textContent?.trim());
  expect(header).toEqual(["", "Pinned", "Run", "State", "Pipeline", "Progress", "Where", "Started", "Duration", "Open or copy", "Cancel or delete"]);
  // the API's order, newest first: no header is sorted until one is pressed (FU-P3-115b)
  expect(within(table).getByRole("columnheader", { name: "Run" })).toHaveAttribute("aria-sort", "none");
  const open = within(table).getByRole("link", { name: "Open run rnaseq-a" });
  expect(open).toHaveAttribute("href", "/runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V1W");
  const row = open.closest('[role="row"]') as HTMLElement;
  expect(within(row).getByText("Running")).toBeInTheDocument();
  expect(row.querySelector(".sp-done")).toHaveTextContent("24 / 32 tasks"); // one format, the unit inline (#385)
  expect(within(row).getByText("7T9V1W")).toBeInTheDocument();
  const hand = within(table).getByRole("link", { name: "Open run pilot-hand" }).closest('[role="row"]') as HTMLElement;
  // a run from a terminal: its Tag, and in Where its head's host
  expect(within(hand).getByText("From a terminal")).toHaveClass("sp-tag");
  expect(within(hand).getByText("login1")).toBeInTheDocument();
  expect(within(hand).getByText("no environment")).toBeInTheDocument();
  const bad = within(table).getByRole("link", { name: "Open run sarek-c" }).closest('[role="row"]') as HTMLElement;
  expect(within(bad).getByText("Failed")).toBeInTheDocument();
  // one Tag and one short line under it: what failed
  const state = within(bad).getByText("Failed").closest('[role="gridcell"]') as HTMLElement;
  expect(within(bad).getByText("Failed")).toHaveClass("sp-tag");
  expect(state.textContent).toBe("FailedTask failed");
});

test("#161: the state filter's items are radios with their icon and their count; the name filter asks for a prefix", async () => {
  const mock = serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const group = await screen.findByRole("radiogroup", { name: "Show runs" });
  // each item carries its word, the icon its states' words wear, and its count (the count follows
  // the word inside the name, as the pills' did)
  const items: [RegExp, keyof typeof ICONS, string][] = [
    [/^All/, "list", "2"],
    [/^Active/, "play", "1"],
    [/^Failed/, "cross", "1"],
    [/^Succeeded/, "check", "0"],
    [/^Cancelled/, "slash", "0"],
  ];
  for (const [name, icon, n] of items) {
    const input = within(group).getByRole("radio", { name });
    // Mantine's item label is the input's sibling, pointing at it with htmlFor
    const item = group.querySelector(`label[for="${input.id}"]`) as HTMLElement;
    expect(item.querySelector("svg path")).toHaveAttribute("d", ICONS[icon]);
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
  await userEvent.type(screen.getByRole("searchbox", { name: "Filter by run name" }), "rna");
  await waitFor(() => expect(fetched(mock).some((u) => u.includes("q=rna"))).toBe(true));
});

test("Load more asks for the next page and appends it", async () => {
  serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs?limit=50&cursor=abc": { items: [failed], next: null },
    "/api/v1/runs": { items: [run()], next: "abc" },
  });
  app("/runs");
  await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
  expect(await screen.findByRole("link", { name: "Open run sarek-c" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open run rnaseq-a" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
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

test("a stream frame refreshes the first page and keeps the rows Load more added, and the cursor", async () => {
  const older = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V0A", name: "old-b", created_at: "2026-10-30T07:40:00+00:00" });
  const mock = serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs?limit=50&cursor=abc": { items: [older], next: "def" },
    "/api/v1/runs": { items: [run()], next: "abc" },
  });
  app("/runs");
  await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
  expect(await screen.findByRole("link", { name: "Open run old-b" })).toBeInTheDocument();
  const stream = FakeEventSource.last!;
  stream.open();
  const before = fetched(mock).filter((u) => u === "/api/v1/runs?limit=50").length;
  stream.frame({ run_id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W" });
  await waitFor(() => expect(fetched(mock).filter((u) => u === "/api/v1/runs?limit=50").length).toBeGreaterThan(before), {
    timeout: 3000,
  });
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.getByRole("link", { name: "Open run old-b" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open run rnaseq-a" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Load more" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?limit=50&cursor=def"));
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
  // The version sits on the name's line (UX-PAR-17), Nextflow's running total is "known so far".
  expect(within(nf).getByText("nf-core/rnaseq").parentElement).toHaveTextContent("3.27.0nf-core/rnaseq");
  expect(within(nf).getByText("known so far")).toBeInTheDocument();
  const sm = within(table).getByRole("link", { name: "Open run plate-qc-a" }).closest('[role="row"]') as HTMLElement;
  expect(within(sm).getByRole("img", { name: "Snakemake" }).getAttribute("src")).toMatch(/logo-snakemake/);
  expect(sm.querySelector(".sp-done")).toHaveTextContent(/^\d+ \/ \d+ jobs$/); // UX-PAR-20, the unit inline (#385)
  // a path gives way to the pipeline's name; the state's line says what runs
  expect(within(sm).getByText("plate-qc")).toHaveClass("sp-place");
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
  expect(await screen.findByRole("searchbox", { name: "Filter by run name" })).toHaveValue("sar");
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?state=failed&q=sar&limit=50"));
  await userEvent.type(screen.getByRole("searchbox", { name: "Filter by run name" }), "ek");
  await waitFor(() => expect(router.state.location.search).toEqual({ state: "failed", q: "sarek" }));
  await userEvent.click(screen.getByRole("radio", { name: /^All/ }));
  await waitFor(() => expect(router.state.location.search).toEqual({ q: "sarek" }));
  await userEvent.clear(screen.getByRole("searchbox", { name: "Filter by run name" }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
});

test("CR-P3PARA-09: the name box follows the URL when a link drops or changes q", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [failed], next: null } });
  const router = app("/runs?q=sar");
  const box = await screen.findByRole("searchbox", { name: "Filter by run name" });
  expect(box).toHaveValue("sar");
  // The sidebar's Runs link goes to /runs, with no q: the box empties with the list.
  await userEvent.click(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: /^Runs/ }));
  await waitFor(() => expect(box).toHaveValue(""));
  act(() => void router.navigate({ to: "/runs", search: { q: "rna" } }));
  await waitFor(() => expect(box).toHaveValue("rna"));
  // Typing still lands in the URL, and a trailing space the user typed stays in the box.
  await userEvent.type(box, "seq ");
  await waitFor(() => expect(router.state.location.search).toEqual({ q: "rnaseq" }));
  await new Promise((r) => setTimeout(r, 300));
  expect(box).toHaveValue("rnaseq ");
});

test("UX-PAR-18: the footer counts the rows shown against the filter's total", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: "abc" } });
  app("/runs");
  expect(await screen.findByText("1 of 2 runs · newest first")).toBeInTheDocument();
  expect(screen.getByRole("searchbox", { name: "Filter by run name" })).toBeInTheDocument();
});

test("every Progress cell is the same count then its bar, with an empty bar and a dash when no task is known", async () => {
  const empty = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V6A", name: "just-queued", state: "queued", summary: { tasks: { done: 0, total: 0, failed: 0, cached: 0 }, last_failure: null, stage_mode: "quarters" } });
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), failed, empty], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const cells = [...table.querySelectorAll(".sp-prog-cell")];
  expect(cells).toHaveLength(3);
  // the bar is the last thing in each cell, whatever the cell says before it
  for (const cell of cells) expect(cell.lastElementChild).toHaveClass("sp-bar");
  expect(cells[2]).toHaveTextContent("—");
  expect(cells[2]).toHaveAttribute("data-empty");
  // the column head follows the cell: left, not right-aligned
  expect(within(table).getByRole("columnheader", { name: "Progress" })).not.toHaveClass("ag-right-aligned-header");
});

test("column filters: Filters shows a field per filterable column; State and Started choose, Pipeline searches the rows held", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), observed, failed], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const funnel = screen.getByRole("button", { name: "Filters" });
  expect(funnel).toHaveAttribute("aria-pressed", "false");
  expect(screen.queryByRole("combobox", { name: "Filter State" })).toBeNull();
  await userEvent.click(funnel);
  expect(funnel).toHaveAttribute("aria-pressed", "true");
  for (const column of ["State", "Started"]) expect(await screen.findByRole("combobox", { name: `Filter ${column}` })).toBeInTheDocument();
  // a choice among the states the rows have
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Filter State" }), "Failed");
  await waitFor(() => expect(within(table).queryByRole("link", { name: "Open run rnaseq-a" })).toBeNull());
  expect(within(table).getByRole("link", { name: "Open run sarek-c" })).toBeInTheDocument();
  expect(screen.getByText(/1 of 3 loaded runs match the column filters/)).toBeInTheDocument();
  // nothing matches: the panel says so and clears every filter
  await userEvent.type(screen.getByRole("textbox", { name: "Filter Pipeline" }), "nothing");
  expect(await screen.findByText("No run matches these filters.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Clear the filters" }));
  await waitFor(() => expect(within(table).getByRole("link", { name: "Open run rnaseq-a" })).toBeInTheDocument());
});

test("UX-G3a-05: below 1100 px the grid drops Started", async () => {
  viewport(1024);
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  // the media query is read in an effect: the grid first renders wide, then drops Started
  await waitFor(() =>
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent?.trim())).toEqual(["", "Pinned", "Run", "State", "Pipeline", "Progress", "Where", "Duration", "Open or copy", "Cancel or delete"]),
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

test("#161: a module or rule run carries its Tag, and the Scope radios under Filters filter, kept in the URL", async () => {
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
  const mock = serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [moduleRun, ruleRun, changed, run()], next: null } });
  const router = app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  const rowOf = (name: string) => within(table).getByRole("link", { name: `Open run ${name}` }).closest("[role=row]") as HTMLElement;
  expect(within(rowOf("fastqc-one")).getByText("nf-core/").parentElement).toHaveTextContent("Module · nf-core/fastqc");
  expect(within(rowOf("qc-one")).getByText("qc_report", { exact: false, selector: ".sp-tag" })).toHaveTextContent("Rule · qc_report");
  expect(within(rowOf("qc-one")).getByText("qc_report", { exact: false, selector: ".sp-tag" })).toHaveAttribute("data-tone", "sky");
  expect(within(rowOf("fastqc-two")).getByText("checksum changed")).toBeInTheDocument();
  expect(screen.queryByRole("radiogroup", { name: "Scope" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Filters" }));
  const scope = screen.getByRole("radiogroup", { name: "Scope" });
  expect(within(scope).getAllByRole("radio").map((r) => r.getAttribute("value"))).toEqual(["all", "none", "any"]);
  expect(within(scope).getByRole("radio", { name: "Any scope" })).toBeChecked();
  await userEvent.click(within(scope).getByRole("radio", { name: "Single steps" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ target: "any" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?target=any&limit=50"));
  expect(within(scope).getByRole("radio", { name: "Single steps" })).toBeChecked();
  // the summary counts by state, not by target: no "of N" while a target filter is set
  expect(screen.queryByText(/ of \d+ runs/)).not.toBeInTheDocument();
  await userEvent.click(within(scope).getByRole("radio", { name: "Any scope" }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
});

test("#161: with the flag off and no target run, there is no Scope filter", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  expect(table).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Filters" }));
  expect(screen.queryByRole("radiogroup", { name: "Scope" })).toBeNull();
});

test("#161: an unknown ?target= is dropped", async () => {
  const mock = serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [moduleRun], next: null } });
  app("/runs?target=bogus&state=failed");
  await userEvent.click(await screen.findByRole("button", { name: "Filters" }));
  const scope = await screen.findByRole("radiogroup", { name: "Scope" });
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?state=failed&limit=50"));
  expect(within(scope).getByRole("radio", { name: "Any scope" })).toBeChecked();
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
  expect(await screen.findByText("2 of 2 runs · by name")).toBeInTheDocument();
  // the server's order stays: the grid does not sort the rows itself
  const links = within(table).getAllByRole("link", { name: /^Open run / }).map((a) => a.textContent);
  expect(links).toEqual(["rnaseq-a", "sarek-c"]);
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runs?sort=-name&limit=50"));
  // a sort change asks for a first page: no cursor of the old order
  expect(fetched(mock).filter((u) => u.includes("cursor"))).toEqual([]);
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

test("CR-P3FU115B-01: a run deleted from the rows Load more added leaves the list", async () => {
  const old = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V0A", name: "old-b", state: "succeeded", created_at: "2026-10-30T07:40:00+00:00", ended_at: "2026-10-30T08:00:00+00:00" });
  const oldest = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V0B", name: "old-c", state: "failed", created_at: "2026-10-30T07:30:00+00:00", ended_at: "2026-10-30T08:00:00+00:00" });
  serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs:delete": () => json(200, { deleted: [old.id], directories: [] }),
    "/api/v1/runs?limit=50&cursor=abc": { items: [old, oldest], next: "def" },
    "/api/v1/runs": { items: [run()], next: "abc" },
  });
  app("/runs");
  await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
  await screen.findByRole("link", { name: "Open run old-b" });
  await tick("old-b");
  await userEvent.click(screen.getByRole("button", { name: "Delete…" }));
  const sheet = await screen.findByRole("dialog", { name: "Delete 1 run?" });
  await userEvent.click(within(sheet).getByRole("button", { name: "Delete" }));
  expect(await screen.findByText("1 run deleted")).toBeInTheDocument();
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByRole("link", { name: "Open run old-b" })).toBeNull();
  expect(screen.getByRole("link", { name: "Open run old-c" })).toBeInTheDocument();
});

test("CR-P3FU115B-02: under another sort, a row that leaves the first page stays, and Load more does not repeat it", async () => {
  let first = { items: [run(), failed], next: "abc" };
  serve({
    "/api/v1/runs:summary": SUMMARY,
    "/api/v1/runs?sort=-duration&limit=50&cursor=abc": { items: [done], next: "def" },
    "/api/v1/runs?sort=-duration&limit=50&cursor=def": { items: [failed], next: null },
    "/api/v1/runs": () => json(200, first),
  });
  app("/runs?sort=-duration");
  await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
  await screen.findByRole("link", { name: "Open run atac-d" });
  first = { items: [run(), done], next: "abc" };
  const stream = FakeEventSource.last!;
  stream.open();
  stream.frame({ run_id: failed.id });
  await waitFor(() => expect(screen.getAllByRole("link", { name: "Open run atac-d" })).toHaveLength(1), { timeout: 3000 });
  await new Promise((r) => setTimeout(r, 1200));
  expect(screen.getByRole("link", { name: "Open run sarek-c" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Load more" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Load more" })).toBeNull());
  expect(screen.getAllByRole("link", { name: "Open run sarek-c" })).toHaveLength(1);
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
  expect(await screen.findByText("2 of 2 runs · pinned first, then by name")).toBeInTheDocument();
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
  expect(await screen.findByText("2 of 2 runs · newest first")).toBeInTheDocument();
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

test("UI-08: the search and its tray share the toolbar row; the state filter heads the panel", async () => {
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const bar = await screen.findByRole("group", { name: "Filter runs" });
  expect(within(bar).getByRole("searchbox", { name: "Filter by run name" })).toBeInTheDocument();
  expect(within(bar).getByRole("button", { name: "Filters" })).toBeInTheDocument();
  expect(within(bar).getByRole("button", { name: "Copy link to this list" })).toBeInTheDocument();
  const panel = (await screen.findByRole("radiogroup", { name: "Show runs" })).closest(".sp-runs-panel") as HTMLElement;
  expect(within(panel).getByRole("button", { name: "Table display" })).toBeInTheDocument();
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

test("Where is the environment's label over its partition", async () => {
  const on = run({ environment: { name: "slurm", label: "HPC SLURM", executor: "slurm", slurm: { partition: "htc", account: null, time_min: null, mem_mib: null }, local: null, software: null, apptainer_args: null, compute: null, execution_profile: null, state: "recorded" } });
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [on], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  expect(within(table).getByText("HPC SLURM")).toBeInTheDocument();
  expect(within(table).getByText("htc")).toBeInTheDocument();
});

test("on a phone, Filters opens a bottom sheet with the sort, kept in the URL", async () => {
  viewport(360);
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  const router = app("/runs");
  await userEvent.click(await screen.findByRole("button", { name: "Filters" }));
  const sheet = await screen.findByRole("dialog", { name: "Filters" });
  await userEvent.selectOptions(within(sheet).getByRole("combobox", { name: "Sort" }), "name");
  await waitFor(() => expect(router.state.location.search).toEqual({ sort: "name" }));
  expect(within(sheet).getByRole("button", { name: "Show 2 runs" })).toBeInTheDocument();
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
  expect(cell.querySelector(".sp-bar")).not.toBeNull(); // the count, then the bar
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
  for (const part of ["nf-core/rnaseq", "3.27.0", "qc_report", "checksum changed"]) expect(cell("workflow")).toHaveTextContent(part);
  expect(within(cell("workflow")).getByText("checksum changed").closest(".sp-tag")).not.toBeNull();
  // from the State cell, as a user: the arrow keys (AG Grid never focuses a cell's own link or text)
  await userEvent.click(cell("state"));
  await userEvent.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(cell("workflow"));
  expect(await screen.findByRole("tooltip")).toHaveTextContent(text);
  await userEvent.keyboard("{Escape}"); // dismissable (WCAG 1.4.13), the cell keeps its focus
  await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  expect(document.activeElement).toBe(cell("workflow"));
  await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
  expect(document.activeElement).toBe(cell("name"));
  await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent("fastqc-two"));
});

test("#353: every row has the one height, sized for the worst cell as runs.css lays it out (two lines of Tags, 63 px)", async () => {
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
  // one clamped line each, the Run link's and the pipeline's, at the cell's 1.45 line height
  expect(rule("./runs.css", ".sp-run-name .sp-run-link")).toContain("-webkit-line-clamp: 1;");
  expect(rule("./runs.css", ".sp-grid-runs .sp-pipeline > span:last-child")).toContain("-webkit-line-clamp: 1;");
  expect(rule("../app.css", ".sp-grid-runs .ag-cell")).toContain("line-height: 1.45;");
  // the Pipeline cell of a run with a target: two lines of 24 px Tags, 4 px between, the cell's
  // padding (xs = 4 px twice) and 3 px of borders
  expect(rule("../shell/ui/ui.css", ".sp-tag")).toContain("height: 24px;");
  expect(rule("./runs.css", ".sp-grid-runs .sp-what-ran")).toContain("gap: var(--mantine-spacing-xs);");
  expect(ROW_HEIGHT).toBe(24 + 4 + 24 + 2 * 4 + 3);
});

test("CR-07 (#385): a run card has no empty context line when its state has no context", async () => {
  viewport(360);
  const done = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V6Z", name: "wgs-done", state: "succeeded", ended_at: "2026-10-31T08:00:00+00:00" });
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [done], next: null } });
  app("/runs");
  const list = await screen.findByRole("list", { name: "Runs" });
  const card = within(list).getByRole("link", { name: "Open run wgs-done" }).closest("li") as HTMLElement;
  expect([...card.querySelectorAll("span")].filter((s) => s.children.length === 0 && s.textContent === "" && !s.closest(".sp-bar"))).toEqual([]);
});

const headers = (table: HTMLElement) => within(table).getAllByRole("columnheader").map((h) => h.textContent?.trim());

test("the column picker hides and shows columns of the list, and the choice is remembered in this browser", async () => {
  window.localStorage.removeItem("spectio.runs.columns.v1");
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run(), observed], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  expect(headers(table)).toContain("Where");
  await userEvent.click(screen.getByRole("button", { name: "Table display" }));
  // the Run column cannot be hidden
  expect(await screen.findByRole("menuitem", { name: /^Run, always shown/ })).toHaveAttribute("disabled");
  await userEvent.click(screen.getByRole("menuitem", { name: /^Where, shown/ }));
  await waitFor(() => expect(headers(table)).not.toContain("Where"));
  expect(JSON.parse(window.localStorage.getItem("spectio.runs.columns.v1")!)).not.toContain("where");
  await userEvent.click(screen.getByRole("menuitem", { name: /^Where, hidden/ }));
  await waitFor(() => expect(headers(table)).toContain("Where"));
  window.localStorage.removeItem("spectio.runs.columns.v1");
});

test("a column hidden in an earlier visit stays hidden", async () => {
  window.localStorage.setItem("spectio.runs.columns.v1", JSON.stringify(["name", "state", "workflow", "progress", "started_at", "duration"]));
  window.localStorage.setItem("spectio.runs.columns.where.v1", "1"); // offered already
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  expect(headers(table)).toEqual(["", "Pinned", "Run", "State", "Pipeline", "Progress", "Started", "Duration", "Open or copy", "Cancel or delete"]);
  window.localStorage.removeItem("spectio.runs.columns.v1");
});

test("the columns follow the order saved for this browser", async () => {
  window.localStorage.setItem("spectio.runs.columnOrder.v1", JSON.stringify(["state", "name", "where"]));
  serve({ "/api/v1/runs:summary": SUMMARY, "/api/v1/runs": { items: [run()], next: null } });
  app("/runs");
  const table = await screen.findByRole("grid", { name: "Runs" });
  // the Select box and the pin stay first; the saved ones follow in their order, the rest after them
  expect(headers(table).slice(0, 5)).toEqual(["", "Pinned", "State", "Run", "Where"]);
  window.localStorage.removeItem("spectio.runs.columnOrder.v1");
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

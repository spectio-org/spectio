import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FakeEventSource, app, fetched, json, run, serve, stubStream } from "../testing";

beforeEach(() => {
  stubStream();
  window.localStorage.clear(); // a card folded by one test is not folded in the next
});
afterEach(() => vi.unstubAllGlobals());

const ended = run({
  id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V3Y",
  name: "fetch-geo-2610",
  state: "succeeded",
  ended_at: "2026-10-31T07:39:00+00:00",
  workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/g/demo-lab/pipelines/plate-qc", name: "plate-qc", version: null },
});

test("home shows the count cards, the active runs, the runs that ended and the pipelines", async () => {
  serve({
    "/api/v1/runs:summary": { groups: [{ key: "running", count: 4 }, { key: "succeeded", count: 5 }] },
    "/api/v1/runs?sort=-ended_at": { items: [ended], next: null },
    "/api/v1/runs?state=": { items: [run()], next: null },
    "/api/v1/runs": { items: [run(), ended], next: null },
  });
  app("/");
  const cards = await screen.findByRole("list", { name: "Runs by state" });
  expect(within(cards).getByText("4")).toBeInTheDocument();
  expect(within(cards).getByText("5")).toBeInTheDocument();
  const active = screen.getByRole("region", { name: "Active runs" });
  expect(await within(active).findByRole("link", { name: "Open run rnaseq-a" })).toBeInTheDocument();
  const finished = screen.getByRole("region", { name: "Finished recently" });
  expect(await within(finished).findByRole("link", { name: "Open run fetch-geo-2610" })).toBeInTheDocument();
  const pipelines = screen.getByRole("region", { name: "Your pipelines" });
  expect(await within(pipelines).findByText("/g/demo-lab/pipelines/plate-qc")).toBeInTheDocument();
  expect(within(pipelines).getByText("/g/demo-lab/pipelines/rnaseq")).toBeInTheDocument();
  // ui-spec §4.7.1: Home reaches the Catalog page (FU-P3-87d)
  expect(within(pipelines).getByRole("link", { name: "Launchpad" })).toHaveAttribute("href", "/catalog");
  expect(screen.getByRole("link", { name: "Launch a workflow" })).toHaveAttribute("href", "/launch");
  expect(within(active).getByRole("link", { name: "All runs" })).toHaveAttribute("href", "/runs");
  // inbox #91 (b): the pipeline's mark, nf-core for an nf-core/ name, else the engine's (P3-parC)
  const nf = within(active).getByRole("link", { name: "Open run rnaseq-a" }).closest("li")!;
  expect(within(nf).getByRole("img", { name: "nf-core" })).toBeInTheDocument();
  const sm = within(finished).getByRole("link", { name: "Open run fetch-geo-2610" }).closest("li")!;
  expect(within(sm).getByRole("img", { name: "Snakemake" })).toBeInTheDocument();
  expect(within(pipelines).getByRole("img", { name: "nf-core" })).toBeInTheDocument();
  expect(within(pipelines).getByRole("img", { name: "Snakemake" })).toBeInTheDocument();
});

const compute = (over: Record<string, unknown> = {}) => ({
  name: "local",
  label: "This machine",
  executor: "local",
  slurm: null,
  local: { cpus: null, mem_mib: null },
  software: ["conda"],
  apptainer_args: "",
  builtin: true,
  usable: true,
  unusable_reason: null,
  etag: '"a"',
  ...over,
});
const FILE = { path: "~/.spectio/computes.toml", state: "ok", detail: null };

test("home with no run welcomes and lists the three steps with their state", async () => {
  serve({
    "/api/v1/runs:summary": { groups: [] },
    "/api/v1/runs": { items: [], next: null },
    "/api/v1/computes": { items: [compute()], file: FILE },
  });
  app("/");
  const welcome = await screen.findByRole("region", { name: "Launch, watch and steer your pipelines" });
  expect(within(welcome).getByRole("link", { name: "Launch a workflow" })).toHaveAttribute("href", "/launch");
  // one "Launch a workflow" only: the head leaves its button to the welcome
  expect(screen.getAllByRole("link", { name: "Launch a workflow" })).toHaveLength(1);
  const steps = within(await screen.findByRole("list", { name: "Steps to your first run" })).getAllByRole("listitem");
  expect(steps).toHaveLength(3);
  // 1. the built-in compute counts as done; the catalog is empty; nothing has run
  expect(await within(steps[0]).findByText("This machine is ready.")).toBeInTheDocument();
  expect(steps[0]).toHaveAttribute("data-state", "done");
  expect(within(steps[0]).getByRole("link", { name: "Manage computes" })).toHaveAttribute("href", "/compute");
  expect(await within(steps[1]).findByText(/Launchpad is empty/)).toBeInTheDocument();
  expect(steps[1]).toHaveAttribute("data-state", "todo");
  expect(within(steps[1]).getByRole("link", { name: "Add a pipeline" })).toHaveAttribute("href", "/catalog/new");
  expect(steps[2]).toHaveAttribute("data-state", "todo");
  expect(within(steps[2]).getByRole("link", { name: "Launch your first run" })).toHaveAttribute("href", "/launch");
  expect(screen.getByText("1 of 3 done")).toBeInTheDocument();
  // the test pipelines hint, and where runs go
  expect(screen.getByRole("link", { name: /How to get the synthetic test pipelines/ })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Where your runs go" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Active runs" })).toBeNull();
});

test("a pipeline in the catalog marks step 2 done; a read that fails leaves its step open", async () => {
  serve({
    "/api/v1/runs:summary": { groups: [] },
    "/api/v1/runs": { items: [], next: null },
    "/api/v1/computes": () => json(500, { title: "Boom", detail: "no" }),
    "/api/v1/catalog": {
      items: [{ name: "plate-qc", etag: '"p"' }],
      file: { path: "~/.spectio/catalog.toml", state: "ok", detail: null },
    },
  });
  app("/");
  const steps = within(await screen.findByRole("list", { name: "Steps to your first run" })).getAllByRole("listitem");
  expect(await within(steps[1]).findByText("1 pipeline in the Launchpad.")).toBeInTheDocument();
  expect(steps[1]).toHaveAttribute("data-state", "done");
  expect(within(steps[1]).getByRole("link", { name: "Open the Launchpad" })).toHaveAttribute("href", "/catalog");
  expect(await within(steps[0]).findByText("The computes could not be read.")).toBeInTheDocument();
  expect(steps[0]).toHaveAttribute("data-state", "unknown");
  expect(within(steps[0]).getByRole("link", { name: "Set up a compute" })).toHaveAttribute("href", "/compute");
  expect(screen.getByText("1 of 3 done")).toBeInTheDocument();
});

test("a card with nothing to show is left out of Home", async () => {
  serve({
    "/api/v1/runs:summary": { groups: [{ key: "succeeded", count: 1 }] },
    "/api/v1/runs?sort=-ended_at": { items: [ended], next: null },
    "/api/v1/runs?state=": { items: [], next: null },
    "/api/v1/runs": { items: [ended], next: null },
  });
  app("/");
  expect(await screen.findByRole("region", { name: "Finished recently" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Active runs" })).toBeNull();
  expect(screen.queryByRole("list", { name: "Steps to your first run" })).toBeNull();
});

test("a finished run whose failure has no message still says why (UX-PAR-16)", async () => {
  const failed = run({ ...ended, state: "failed", failure: { class: "tool_error", message: "", task_id: null, attempt_n: 1 } });
  serve({
    "/api/v1/runs:summary": { groups: [{ key: "failed", count: 1 }] },
    "/api/v1/runs?sort=-ended_at": { items: [failed], next: null },
    "/api/v1/runs?state=": { items: [], next: null },
    "/api/v1/runs": { items: [failed], next: null },
  });
  app("/");
  const finished = await screen.findByRole("region", { name: "Finished recently" });
  const row = (await within(finished).findByRole("link", { name: "Open run fetch-geo-2610" })).closest("li")!;
  expect(within(row).getByText("plate-qc")).toBeInTheDocument();
  expect(row).toHaveTextContent("plate-qc · tool error");
});

test("an older refresh that lands last does not overwrite a newer one", async () => {
  let calls = 0;
  let release: () => void = () => {};
  serve({
    "/api/v1/runs:summary": { groups: [{ key: "running", count: 1 }] },
    "/api/v1/runs?sort=-ended_at": { items: [], next: null },
    "/api/v1/runs?state=": () => {
      calls += 1;
      if (calls > 1) return json(200, { items: [run({ name: "newer" })], next: null });
      return new Promise<Response>((done) => (release = () => done(json(200, { items: [run({ name: "older" })], next: null }))));
    },
    "/api/v1/runs": { items: [], next: null },
  });
  app("/");
  await screen.findByRole("list", { name: "Runs by state" }).catch(() => undefined);
  FakeEventSource.last!.open();
  const active = await screen.findByRole("region", { name: "Active runs" });
  expect(await within(active).findByRole("link", { name: "Open run newer" })).toBeInTheDocument();
  release();
  await new Promise((r) => setTimeout(r, 50));
  expect(within(active).queryByRole("link", { name: "Open run older" })).toBeNull();
});

test("UX-PAR-11/12/13/16: subtitle words, linked cards with a detail line, a non-blank failure and where runs go", async () => {
  const failed = run({
    ...ended,
    id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V5A",
    name: "wgs-cohort-12",
    state: "failed",
    failure: { class: "tool_error", message: "", task_id: null, attempt_n: 1 },
    summary: { tasks: { done: 143, total: 175, failed: 2, cached: 0 }, last_failure: null, stage_mode: "quarters" },
  });
  const hand = run({ origin: "cli-observed", name: "pilot-hand" });
  serve({
    "/api/v1/runs:summary": { groups: [{ key: "running", count: 4 }, { key: "queued", count: 1 }, { key: "failed", count: 3 }] },
    "/api/v1/runs?sort=-ended_at": { items: [failed, ended], next: null },
    "/api/v1/runs?state=": { items: [hand, run()], next: null },
    "/api/v1/runs": { items: [run(), ended], next: null },
  });
  app("/");
  expect(await screen.findByText("4 runs running and 1 queued")).toBeInTheDocument();
  const cards = await screen.findByRole("list", { name: "Runs by state" });
  const failedCard = within(cards).getByRole("link", { name: "3 runs failed, show them" });
  expect(failedCard).toHaveAttribute("href", "/runs?state=failed");
  expect(within(failedCard).getByText("latest: wgs-cohort-12")).toBeInTheDocument();
  expect(within(cards).getByRole("link", { name: "4 runs running, show them" })).toHaveAttribute("href", "/runs?state=active");
  expect(within(cards).getByText("1 started from a terminal")).toBeInTheDocument();

  const finished = screen.getByRole("region", { name: "Finished recently" });
  const row = (await within(finished).findByRole("link", { name: "Open run wgs-cohort-12" })).closest("li")!;
  expect(within(row).getByText(/tool error · see the failed jobs/)).toBeInTheDocument();
  expect(within(row).getByRole("img", { name: "Snakemake" })).toBeInTheDocument();

  const active = screen.getByRole("region", { name: "Active runs" });
  const handRow = within(active).getByRole("link", { name: "Open run pilot-hand" }).closest("li")!;
  expect(within(handRow).getByText(/from a terminal/)).toBeInTheDocument();

  const where = screen.getByRole("region", { name: "Where your runs go" });
  expect(await within(where).findByText("/scratch/amartin/spectio-runs")).toBeInTheDocument();
  expect(within(where).getByText("login1")).toBeInTheDocument();
  expect(within(where).getByText("as amartin")).toBeInTheDocument();
  // The executor and node are in the status popover, not in the sidebar's foot (Thomas, 2026-12-01).
  const sidebar = screen.getByRole("navigation", { name: "Main" });
  expect(within(sidebar).queryByText(/server on login1/)).toBeNull();
});

test("P3-parD: a pipeline of Your pipelines opens Launch prefilled with its directory", async () => {
  serve({
    "/api/v1/runs:summary": { groups: [{ key: "succeeded", count: 1 }] },
    "/api/v1/runs?sort=-ended_at": { items: [ended], next: null },
    "/api/v1/runs?state=": { items: [], next: null },
    "/api/v1/runs": { items: [ended], next: null },
  });
  app("/");
  const pipelines = await screen.findByRole("region", { name: "Your pipelines" });
  const link = await within(pipelines).findByRole("link", { name: "Launch plate-qc, /g/demo-lab/pipelines/plate-qc" });
  expect(link).toHaveAttribute("href", "/launch?location=%2Fg%2Fdemo-lab%2Fpipelines%2Fplate-qc");
});

test("UI-07: every Home section is a card with the shared card head (ui-spec §12.7)", async () => {
  serve({
    "/api/v1/runs:summary": { groups: [{ key: "running", count: 1 }, { key: "succeeded", count: 1 }] },
    "/api/v1/runs?sort=-ended_at": { items: [ended], next: null },
    "/api/v1/runs?state=": { items: [run()], next: null },
    "/api/v1/runs": { items: [run(), ended], next: null },
  });
  app("/");
  for (const name of ["Active runs", "Finished recently", "Your pipelines", "Where your runs go"]) {
    const card = await screen.findByRole("region", { name });
    expect(card).toHaveClass("sp-sc");
    expect(within(card).getByRole("heading", { level: 3, name })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name })).toHaveAttribute("aria-expanded", "true");
  }
  // a section link sits in the card head, never on its own row
  const active = screen.getByRole("region", { name: "Active runs" });
  expect(within(active).getByRole("link", { name: "All runs" }).closest(".sp-sc-head")).not.toBeNull();
  const pipelines = screen.getByRole("region", { name: "Your pipelines" });
  expect(within(pipelines).getByRole("link", { name: "Launchpad" }).closest(".sp-sc-head")).not.toBeNull();
  // folding hides the body and is remembered for Home
  fireEvent.click(within(active).getByRole("button", { name: "Active runs" }));
  expect(within(active).queryByRole("link", { name: "Open run rnaseq-a" })).toBeNull();
  expect(window.localStorage.getItem("spectio-open:home:home-active")).toBe("0");
});

test("CR-E (#385): a cancelled run's row has no dangling separator, and an active run with no context has no empty muted span", async () => {
  const cancelled = run({ ...ended, id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V7Y", name: "stopped-run", state: "cancelled" });
  const paused = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V8Y", name: "paused-run", state: "paused", task_counts: {} });
  const observed = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V9Y", name: "observed-run", state: "paused", origin: "cli-observed", task_counts: {} });
  serve({
    "/api/v1/runs:summary": { groups: [{ key: "cancelled", count: 1 }, { key: "paused", count: 2 }] },
    "/api/v1/runs?sort=-ended_at": { items: [cancelled], next: null },
    "/api/v1/runs?state=": { items: [paused, observed], next: null },
    "/api/v1/runs": { items: [paused, observed, cancelled], next: null },
  });
  app("/");
  const finished = await screen.findByRole("region", { name: "Finished recently" });
  const row = (await within(finished).findByRole("link", { name: "Open run stopped-run" })).closest("li")!;
  expect(row).toHaveTextContent("plate-qc");
  expect(row.textContent).not.toMatch(/·\s*$|·\s*Today|·\s*\d{4}/);
  expect(row.textContent).not.toContain("plate-qc ·");
  const active = screen.getByRole("region", { name: "Active runs" });
  const plain = (await within(active).findByRole("link", { name: "Open run paused-run" })).closest("li")!;
  expect([...plain.querySelectorAll("span.sp-muted")].filter((s) => s.textContent === "")).toEqual([]);
  const hand = within(active).getByRole("link", { name: "Open run observed-run" }).closest("li")!;
  expect(hand).toHaveTextContent("from a terminal");
  expect(hand.textContent).not.toContain("from a terminal ·");
});

test("each page load asks /me, /me/notifications and /runs:summary once, though several parts of the page show them", async () => {
  const mock = serve({
    "/api/v1/me/notifications": { items: [], unread: 0 },
    "/api/v1/me": { principal: { user: "amartin" }, paths: {} },
    "/api/v1/runs:summary": { groups: [{ key: "running", count: 4 }] },
    "/api/v1/runs": { items: [], next: null },
  });
  app("/");
  await screen.findByRole("list", { name: "Runs by state" });
  FakeEventSource.last!.open(); // the stream connecting does not read again what was just read
  await new Promise((r) => setTimeout(r, 50));
  const paths = ["/api/v1/me", "/api/v1/me/notifications", "/api/v1/runs:summary?group_by=state"];
  const count = (path: string) => fetched(mock).filter((u) => u === path).length;
  expect(paths.map(count)).toEqual([1, 1, 1]);
  // a run's frame still refreshes them, the sidebar and the page sharing one summary read
  FakeEventSource.last!.frame({ run_id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V3Y" });
  await waitFor(() => expect(paths.map(count)).toEqual([1, 2, 2]));
});

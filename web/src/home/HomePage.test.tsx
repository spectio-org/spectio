import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, FakeEventSource, app, fetched, json, run, serve, stubStream } from "../testing";
import { isoDay } from "../shell/Ago";

beforeEach(() => {
  stubStream();
  window.localStorage.clear(); // a card folded by one test is not folded in the next
});
afterEach(() => vi.unstubAllGlobals());

/** An ISO time `hours` before now: Activity and Needs attention read the last 14 days. */
const before = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();

const ended = run({
  id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V3Y",
  name: "fetch-geo-2610",
  state: "succeeded",
  created_at: before(5),
  started_at: before(5),
  ended_at: before(4),
  workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/shared/demo-lab/pipelines/plate-qc", name: "plate-qc", version: null },
  summary: { tasks: { done: 12, total: 12, failed: 0, cached: 0 }, last_failure: null, stage_mode: "quarters" },
});
const active = run({ created_at: before(2), started_at: before(2) });
const ACTIVE_ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";

/** The reads of a Home with runs: the summary, the active runs, the last to end, the recent ones. */
function home(over: { groups?: { key: string; count: number }[]; active?: unknown[]; ended?: unknown[]; recent?: unknown[] } & Record<string, unknown> = {}) {
  const { groups, active: a, ended: e, recent, ...more } = over;
  return serve({
    "/api/v1/runs:summary": { groups: groups ?? [{ key: "running", count: 1 }, { key: "succeeded", count: 1 }] },
    "/api/v1/runs:activity": { days: [] },
    "/api/v1/runs?state=": { items: a ?? [active], next: null },
    "/api/v1/runs?sort=-ended_at": { items: e ?? [ended], next: null },
    "/api/v1/runs?sort=-created_at": { items: recent ?? [active, ended], next: null },
    [`/api/v1/runs/${ACTIVE_ID}/processes`]: {
      items: [
        { process: "NFCORE_RNASEQ:FASTQC", stage_id: null, counts: { succeeded: 8, running: 1 }, retries: 0 },
        { process: "NFCORE_RNASEQ:STAR_ALIGN", stage_id: null, counts: { succeeded: 4, running: 2, submitted: 1 }, retries: 0 },
      ],
    },
    ...more,
  });
}

test("Home shows the count cards, the runs running now with their bar and process, the last runs as a table, and Quick launch", async () => {
  home();
  app("/");
  const cards = await screen.findByRole("list", { name: "Runs by state" });
  expect(within(cards).getByRole("link", { name: "1 run active, show them" })).toHaveAttribute("href", "/runs?state=active");
  const now = await screen.findByRole("region", { name: "Running now" });
  const row = (await within(now).findByRole("link", { name: "Open run rnaseq-a" })).closest("li")!;
  expect(row).toHaveTextContent("24 / 32 tasks");
  expect(within(row).getByRole("list", { name: "rnaseq-a, tasks by state" })).toHaveTextContent("24 succeeded");
  expect(within(row).getByRole("img", { name: "nf-core" })).toBeInTheDocument();
  // the process with the most tasks running, its full name read out
  expect(await within(row).findByText("NFCORE_RNASEQ:STAR_ALIGN")).toBeInTheDocument();
  expect(within(row).getByText("2 running")).toBeInTheDocument();
  expect(within(row).getByText(/Running for/)).toBeInTheDocument();
  expect(within(now).getByRole("link", { name: "All runs" })).toHaveAttribute("href", "/runs?state=active");

  const finished = screen.getByRole("region", { name: "Finished recently" });
  const table = within(finished).getByRole("table", { name: "Finished recently" });
  expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Status", "Run", "Pipeline", "Engine", "Tasks", "Duration", "Ended"]);
  const tr = within(table).getByRole("rowheader", { name: "Open run fetch-geo-2610" }).closest("tr")!;
  expect(within(tr).getByText("Succeeded")).toBeInTheDocument();
  expect(within(tr).getByRole("img", { name: "Snakemake" })).toBeInTheDocument();
  expect(tr).toHaveTextContent("12 / 12");
  expect(tr).toHaveTextContent("1 h");
  expect(tr).toHaveTextContent("4 h ago");

  const quick = screen.getByRole("region", { name: "Quick launch" });
  // the pipeline launched last comes first
  const launches = within(quick).getAllByRole("link", { name: /^Launch / });
  expect(launches.map((l) => l.getAttribute("aria-label"))).toEqual(["Launch nf-core/rnaseq, /shared/demo-lab/pipelines/rnaseq", "Launch plate-qc, /shared/demo-lab/pipelines/plate-qc"]);
  expect(launches[1]).toHaveAttribute("href", "/launch?location=%2Fshared%2Fdemo-lab%2Fpipelines%2Fplate-qc");
  expect(within(quick).getByRole("link", { name: "Launchpad" })).toHaveAttribute("href", "/catalog");
  expect(screen.getByRole("link", { name: "Launch a workflow" })).toHaveAttribute("href", "/launch");
});

test("with nothing running, Running now is one quiet line, not an empty card", async () => {
  home({ groups: [{ key: "succeeded", count: 1 }], active: [], recent: [ended] });
  app("/");
  expect(await screen.findByText("Nothing is running right now.")).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Running now" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Needs attention" })).toBeNull();
  expect(await screen.findByRole("region", { name: "Finished recently" })).toBeInTheDocument();
  expect(screen.queryByRole("list", { name: "Steps to your first run" })).toBeNull();
});

const FAILED_ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V5A";
const GATE_ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V6B";
const failed = run({
  ...ended,
  id: FAILED_ID,
  name: "atac-pilot-04",
  state: "failed",
  created_at: before(5),
  ended_at: before(3),
  workflow: { engine: "nextflow", engine_version: "26.10.4", location: "/shared/demo-lab/pipelines/atacseq", name: "nf-core/atacseq", version: "2.1.2" },
  failure: { class: "out_of_memory", message: "Process exceeded its memory", task_id: "tsk_9", attempt_n: 1 },
  summary: { tasks: { done: 87, total: 112, failed: 1, cached: 0 }, last_failure: null, stage_mode: "quarters" },
});
const gate = run({ id: GATE_ID, name: "wgs-trio-qc", state: "awaiting_review", created_at: before(1), task_counts: { succeeded: 64 } });

test("Needs attention: the run at a gate, then the failed run with its process, its cause and the run page's actions", async () => {
  home({
    groups: [{ key: "awaiting_review", count: 1 }, { key: "failed", count: 1 }],
    active: [gate],
    ended: [failed],
    recent: [gate, failed],
    [`/api/v1/runs/${GATE_ID}/stages`]: {
      items: [
        { id: "s1", position: 1, name: "Align", source: "declared", state: "completed", task_counts: {} },
        { id: "s2", position: 2, name: "Coverage QC", source: "declared", state: "awaiting_review", task_counts: {} },
        { id: "s3", position: 3, name: "Call", source: "declared", state: "not_started", task_counts: {} },
      ],
    },
    [`/api/v1/runs/${FAILED_ID}`]: {
      ...failed,
      ...DETAIL,
      failures: [
        {
          task_id: "tsk_9",
          process: "NFCORE_ATACSEQ:MACS2_CALLPEAK",
          tag: "sample_B2",
          attempt_n: 1,
          native_id: null,
          exit_code: 137,
          message: "Process exceeded its 16 GB memory limit\nCommand executed: macs2 callpeak",
          log_tail: null,
          scheduler: null,
          work_dir: null,
        },
      ],
      actions: { resume: { allowed: true, reason: null } },
    },
  });
  app("/");
  const card = await screen.findByRole("region", { name: "Needs attention" });
  // a row's own list is its tasks by state
  const rows = [...within(card).getByRole("list", { name: "Needs attention" }).children] as HTMLElement[];
  expect(rows).toHaveLength(2);
  // the gate first, named from the run's stages
  expect(within(rows[0]).getByRole("link", { name: "Open run wgs-trio-qc" })).toBeInTheDocument();
  expect(await within(rows[0]).findByText("Gate: Coverage QC (stage 2 of 3)")).toBeInTheDocument();
  expect(within(rows[0]).getByRole("link", { name: "Review wgs-trio-qc" })).toHaveAttribute("href", `/review?run=${GATE_ID}`);
  expect(screen.queryByRole("region", { name: "Running now" })).toBeNull();
  // the failed run: its culprit and the first line of the cause, then Open, Resume and Copy
  expect(await within(rows[1]).findByText("NFCORE_ATACSEQ:MACS2_CALLPEAK")).toBeInTheDocument();
  expect(within(rows[1]).getByText("out of memory · Process exceeded its 16 GB memory limit")).toBeInTheDocument();
  expect(within(rows[1]).getByRole("link", { name: "Open atac-pilot-04" })).toHaveAttribute("href", `/runs/${FAILED_ID}`);
  expect(await within(rows[1]).findByRole("button", { name: "Resume atac-pilot-04" })).toBeInTheDocument();
  expect(within(rows[1]).getByRole("link", { name: "Copy atac-pilot-04 to a new launch" })).toHaveAttribute("href", `/launch?from=${FAILED_ID}`);
  expect(within(card).getByRole("link", { name: "Failed runs" })).toHaveAttribute("href", "/runs?state=failed");
});

test("a failed run whose failure has no message still says why (UX-PAR-16), and a failed run resumed already names its resume", async () => {
  const bare = run({ ...failed, failure: { class: "tool_error", message: "", task_id: null, attempt_n: 1 } });
  home({
    groups: [{ key: "failed", count: 1 }],
    active: [],
    ended: [bare],
    recent: [bare],
    [`/api/v1/runs/${FAILED_ID}`]: { ...bare, ...DETAIL, resumed_as: [{ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V9Z", name: "atac-pilot-04-r", state: "running" }] },
  });
  app("/");
  const card = await screen.findByRole("region", { name: "Needs attention" });
  expect(within(card).getByText("tool error · see the failed tasks")).toBeInTheDocument();
  expect(await within(card).findByRole("link", { name: "atac-pilot-04-r" })).toHaveAttribute("href", "/runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V9Z");
  expect(within(card).queryByRole("button", { name: /^Resume/ })).toBeNull();
});

test("a failed run older than the 14 days needs no attention", async () => {
  const old = run({ ...failed, created_at: before(24 * 20), ended_at: before(24 * 20) });
  home({ groups: [{ key: "failed", count: 1 }], active: [], ended: [old], recent: [old] });
  app("/");
  await screen.findByRole("region", { name: "Finished recently" });
  expect(screen.queryByRole("region", { name: "Needs attention" })).toBeNull();
});

test("Activity: the last 14 days by state, with the runs, the tasks done and the success rate beside them", async () => {
  const day = (hours: number, over: object) => ({ day: isoDay(new Date(before(hours))), succeeded: 0, failed: 0, cancelled: 0, active: 0, tasks_done: 0, ...over });
  home({ "/api/v1/runs:activity": { days: [day(24 * 30, { succeeded: 7, tasks_done: 7 }), day(26, { failed: 1, tasks_done: 87 }), day(0, { succeeded: 1, active: 1, tasks_done: 36 })] } });
  app("/");
  const card = await screen.findByRole("region", { name: "Activity" });
  const figs = within(card).getAllByRole("definition").map((d) => d.textContent);
  // three runs in the window (the 30-day-old one is out); 24 + 12 + 87 tasks done; 1 of 2 ended succeeded
  expect(figs).toEqual(["3", "123", "50 %"]);
  expect(within(card).getByRole("list", { name: "Runs by state, last 14 days" })).toHaveTextContent("1 succeeded1 failed1 active");
  const days = within(card).getByRole("list", { name: "Runs per day, last 14 days" });
  expect(within(days).getAllByRole("listitem")).toHaveLength(14);
  // a day with runs opens the Runs list on that day, and says its counts on hover
  const bar = within(days).getAllByRole("link", { name: /Show these runs$/ })[0];
  expect(bar.getAttribute("href")).toMatch(/^\/runs\?started=\d{4}-\d\d-\d\d$/);
  await userEvent.hover(bar);
  expect(await screen.findByRole("tooltip")).toHaveTextContent(/1 failed 100 %/);
});

test("Quick launch: a run's pipeline that is in the Launchpad launches the entry; the Launchpad makes up the rest", async () => {
  home({
    "/api/v1/catalog": {
      items: [
        { name: "rnaseq", label: "RNA-seq", engine: "nextflow", location: "/shared/demo-lab/pipelines/rnaseq", revision: null, profile: null, params_file: null, etag: '"r"' },
        { name: "sarek", label: null, engine: "nextflow", location: "nf-core/sarek", revision: "3.5.0", profile: null, params_file: null, etag: '"s"' },
      ],
      file: { path: "~/.spectio/catalog.toml", state: "ok", detail: null },
    },
  });
  app("/");
  const quick = await screen.findByRole("region", { name: "Quick launch" });
  const entry = await within(quick).findByRole("link", { name: "Launch RNA-seq" });
  expect(entry).toHaveAttribute("href", "/launch?pipeline=rnaseq");
  const launches = within(quick).getAllByRole("link", { name: /^Launch / }).map((l) => l.getAttribute("aria-label"));
  expect(launches).toEqual(["Launch RNA-seq", "Launch plate-qc, /shared/demo-lab/pipelines/plate-qc", "Launch sarek"]);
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
  const now = await screen.findByRole("region", { name: "Running now" });
  expect(await within(now).findByRole("link", { name: "Open run newer" })).toBeInTheDocument();
  release();
  await new Promise((r) => setTimeout(r, 50));
  expect(within(now).queryByRole("link", { name: "Open run older" })).toBeNull();
});

test("UX-PAR-11/12/13: subtitle words, linked cards with a detail line, a run from a terminal, and where runs go", async () => {
  const hand = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V2X", origin: "cli-observed", name: "pilot-hand", created_at: before(1) });
  const bare = run({ ...failed, name: "wgs-cohort-12", failure: { class: "tool_error", message: "", task_id: null, attempt_n: 1 } });
  home({
    groups: [{ key: "running", count: 4 }, { key: "queued", count: 1 }, { key: "failed", count: 3 }],
    active: [hand, active],
    ended: [bare, ended],
    recent: [hand, active, bare, ended],
  });
  app("/");
  expect(await screen.findByText("4 runs running and 1 queued")).toBeInTheDocument();
  const cards = await screen.findByRole("list", { name: "Runs by state" });
  const failedCard = within(cards).getByRole("link", { name: "3 runs failed, show them" });
  expect(failedCard).toHaveAttribute("href", "/runs?state=failed");
  expect(within(failedCard).getByText("latest: wgs-cohort-12")).toBeInTheDocument();
  expect(within(cards).getByRole("link", { name: "5 runs active, show them" })).toHaveAttribute("href", "/runs?state=active");
  expect(within(cards).getByText("1 started from a terminal")).toBeInTheDocument();

  const now = screen.getByRole("region", { name: "Running now" });
  const handRow = (await within(now).findByRole("link", { name: "Open run pilot-hand" })).closest("li")!;
  expect(within(handRow).getByText(/from a terminal/)).toBeInTheDocument();
  // a run started from a terminal is not launched again from Quick launch
  const quick = screen.getByRole("region", { name: "Quick launch" });
  expect(within(quick).getAllByRole("link", { name: /^Launch / })).toHaveLength(3);

  const where = screen.getByRole("region", { name: "Where your runs go" });
  expect(await within(where).findByText("/scratch/alice/spectio-runs")).toBeInTheDocument();
  expect(within(where).getByText("login1")).toBeInTheDocument();
  expect(within(where).getByText("as amartin")).toBeInTheDocument();
  // The executor and node are in the status popover, not in the sidebar's foot (Thomas, 2026-12-01).
  const sidebar = screen.getByRole("navigation", { name: "Main" });
  expect(within(sidebar).queryByText(/server on login1/)).toBeNull();
});

test("a paused run is in Running now with its state word, and no empty muted text", async () => {
  const paused = run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V8Y", name: "paused-run", state: "paused", task_counts: {}, created_at: before(1) });
  home({ groups: [{ key: "paused", count: 1 }], active: [paused], ended: [], recent: [paused] });
  app("/");
  const now = await screen.findByRole("region", { name: "Running now" });
  const row = (await within(now).findByRole("link", { name: "Open run paused-run" })).closest("li")!;
  expect(within(row).getByText("Paused")).toBeInTheDocument();
  expect([...row.querySelectorAll("span.sp-muted")].filter((s) => s.textContent === "")).toEqual([]);
});

test("UI-07: every Home section is a card with the shared card head (ui-spec §12.7)", async () => {
  home({ ended: [failed, ended], recent: [active, failed, ended] });
  app("/");
  for (const name of ["Running now", "Needs attention", "Finished recently", "Activity", "Quick launch", "Where your runs go"]) {
    const card = await screen.findByRole("region", { name });
    expect(card).toHaveClass("sp-sc");
    expect(within(card).getByRole("heading", { level: 3, name })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name })).toHaveAttribute("aria-expanded", "true");
  }
  // a section link sits in the card head, never on its own row
  const now = screen.getByRole("region", { name: "Running now" });
  expect(within(now).getByRole("link", { name: "All runs" }).closest(".sp-sc-head")).not.toBeNull();
  const quick = screen.getByRole("region", { name: "Quick launch" });
  expect(within(quick).getByRole("link", { name: "Launchpad" }).closest(".sp-sc-head")).not.toBeNull();
  // folding hides the body and is remembered for Home
  fireEvent.click(within(now).getByRole("button", { name: "Running now" }));
  expect(within(now).queryByRole("link", { name: "Open run rnaseq-a" })).toBeNull();
  expect(window.localStorage.getItem("spectio-open:home:home-running")).toBe("0");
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
  expect(screen.queryByRole("region", { name: "Running now" })).toBeNull();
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
  expect(await within(steps[0]).findByText(/^The computes could not be read\. \S/)).toBeInTheDocument();
  expect(steps[0]).toHaveAttribute("data-state", "unknown");
  expect(within(steps[0]).getByRole("link", { name: "Set up a compute" })).toHaveAttribute("href", "/compute");
  expect(screen.getByText("1 of 3 done")).toBeInTheDocument();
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

const RUNNER = { id: "rnr_1", host: "login1", version: "0.0.2", status: "active", online: false };

test("Home says that the caller's runner is offline, with the way to reconnect it", async () => {
  home({ "/api/v1/runners": { runners: [RUNNER, { ...RUNNER, id: "rnr_0", host: "old", status: "revoked" }] } });
  app("/");
  const notice = await screen.findByText("Your runner on login1 is offline.");
  const region = notice.closest<HTMLElement>("[role=status]")!;
  expect(within(region).getByRole("link", { name: "See how to reconnect" })).toHaveAttribute("href", "/compute");
});

test.each([
  ["one runner of two is online", [RUNNER, { ...RUNNER, id: "rnr_2", online: true }]],
  ["the caller has no runner", []],
  ["the only runner is revoked", [{ ...RUNNER, status: "revoked" }]],
])("Home has no runner notice when %s", async (_, runners) => {
  const mock = home({ "/api/v1/runners": { runners } });
  app("/");
  await screen.findByRole("list", { name: "Runs by state" });
  await vi.waitFor(() => expect(mock.mock.calls.some(([u]) => String(u).includes("/runners"))).toBe(true));
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByText(/offline/)).toBeNull();
});

test("an old finished run shows its date only, the time in the accessible name; Quick launch keeps the version with the source", async () => {
  const old = { ...ended, started_at: "2026-01-05T08:00:00", ended_at: "2026-01-05T09:30:00", workflow: { ...ended.workflow, version: "2.1.0" } };
  home({ ended: [old], recent: [old] });
  app("/");
  const finished = await screen.findByRole("region", { name: "Finished recently" });
  const when = finished.querySelector("time")!;
  expect(when).toHaveTextContent(/^2026-01-05$/);
  expect(when).toHaveAttribute("aria-label", "2026-01-05 09:30");
  const quick = await screen.findByRole("region", { name: "Quick launch" });
  const version = await within(quick).findByText("2.1.0");
  expect(version.closest(".sp-quick-sub")).not.toBeNull();
});

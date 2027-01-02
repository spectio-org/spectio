import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { viewport, DETAIL, FakeEventSource, NO_RESOURCES, VERSION, app, fetched, json, run, serve, stubStream } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

/** A clipboard that keeps what was written (jsdom has none); `readText` reads the last. */
beforeEach(() => {
  let last = "";
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => void (last = text), readText: async () => last },
  });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard");
});

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const PROCESSES = {
  items: [
    { process: "NFCORE:RNASEQ:FASTQC", stage_id: null, counts: { succeeded: 12 }, retries: 0 },
    { process: "NFCORE:RNASEQ:ALIGN", stage_id: null, counts: { succeeded: 12, running: 3, pending: 5 }, retries: 1 },
  ],
};
const TASKS = {
  items: [{ id: "tsk_1", process: "NFCORE:RNASEQ:ALIGN", tag: "S01", name: "ALIGN (S01)", state: "failed", stage_id: null, attempt_n: 1, resources: NO_RESOURCES }],
  next: null,
};

/** The shared run header (LiteRunDetail), once the run has loaded. */
async function runHeader() {
  return (await screen.findByRole("heading", { level: 1 })).closest("header")!;
}

/** Run C folds the Facts on every tab: a test that reads a fact opens them first. */
async function openFacts() {
  const button = await screen.findByRole("button", { name: /^Facts/ });
  if (button.getAttribute("aria-expanded") !== "true") await userEvent.click(button);
}

function detail(over: Record<string, unknown> = {}, more: Record<string, unknown> = {}) {
  return serve({
    [`${URL_}/processes`]: PROCESSES,
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: TASKS,
    [`${URL_}/logs?source=engine`]: () => new Response("N E X T F L O W  ~  version 26.10.4\n"),
    [URL_]: { ...DETAIL, ...run(over), params: { outdir: "results", depth: 3 } },
    ...more,
  });
}

test("the header names the run, its state word and short id; the crumb is the run's name", async () => {
  detail({ name: "rnaseq-2026-10-25" });
  app(`/runs/${ID}`);
  expect(await screen.findByRole("heading", { level: 1, name: "rnaseq-2026-10-25" })).toBeInTheDocument();
  expect(screen.getByText("7T9V1W")).toBeInTheDocument();
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(await within(crumbs).findByText("rnaseq-2026-10-25")).toHaveAttribute("aria-current", "page");
  expect(within(crumbs).queryByText(ID)).toBeNull();
  expect(document.title).toBe("rnaseq-2026-10-25 · Spectio");
});

test("Cancel asks first in a modal dialog, returns focus, then posts :cancel", async () => {
  const cancelled = vi.fn((_url: URL, _init?: RequestInit) => json(202, { ...DETAIL, ...run({ state: "cancelling" }) }));
  detail({}, { [`${URL_}:cancel`]: cancelled });
  app(`/runs/${ID}`);
  const cancel = await screen.findByRole("button", { name: "Cancel run" });
  await userEvent.click(cancel);
  const dialog = await screen.findByRole("dialog", { name: "Cancel this run?" });
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(
    within(dialog).getByText("Spectio stops its head with signals, and the engine stops its tasks."),
  ).toBeInTheDocument();
  // ui-spec §12.4 (UI-18): Keep running then the confirm, in the theme's failed colour
  expect(within(dialog.querySelector(".sp-dialog-foot") as HTMLElement).getAllByRole("button").map((b) => b.textContent)).toEqual(["Keep running", "Cancel the run"]);
  expect(within(dialog).getByRole("button", { name: "Cancel the run" }).getAttribute("style")).toContain("--mantine-color-failed");
  await userEvent.click(within(dialog).getByRole("button", { name: "Keep running" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(cancel).toHaveFocus());
  expect(cancelled).not.toHaveBeenCalled();

  await userEvent.click(cancel);
  await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel the run" }));
  await waitFor(() => expect(cancelled).toHaveBeenCalledTimes(1));
  expect(cancelled.mock.calls[0][1]).toMatchObject({ method: "POST" });
  expect(await screen.findByText("Cancelling")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Cancel run" })).toBeNull();
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
  expect(document.activeElement).not.toBe(document.body);
});

test("no Cancel on a terminal run, nor on a run started from a terminal", async () => {
  detail({ origin: "cli-observed", head: { session: null, node: "login2", alive: true, exit_code: null, checked: false } });
  app(`/runs/${ID}`);
  await screen.findByRole("heading", { level: 1 });
  expect(screen.queryByRole("button", { name: "Cancel run" })).toBeNull();
  await openFacts();
  expect(screen.getByText("Not checked (on login2, started from a terminal)")).toBeInTheDocument();
});

test("a run started from a terminal on this host and boot has its head checked", async () => {
  detail({ origin: "cli-observed", head: { session: null, node: "login1", alive: true, exit_code: null, checked: true } });
  app(`/runs/${ID}`);
  await openFacts();
  expect(await screen.findByText("Alive")).toBeInTheDocument();
});

test("the facts say the head is not started yet while head is null", async () => {
  detail({ state: "queued", head: null, started_at: null });
  app(`/runs/${ID}`);
  await openFacts();
  expect(await screen.findByText("Not started yet")).toBeInTheDocument();
});

test("with no stage, the flat processes list and its line", async () => {
  detail();
  app(`/runs/${ID}`);
  expect(
    await screen.findByText("No stages for this pipeline: processes as the engine reports them."),
  ).toBeInTheDocument();
  const list = screen.getByRole("list", { name: "Processes" });
  const align = within(list).getByText("NFCORE:RNASEQ:ALIGN").closest("li")!;
  expect(within(align).getByText("Running")).toBeInTheDocument();
  expect(within(within(list).getByText("NFCORE:RNASEQ:FASTQC").closest("li")!).getByText("Succeeded")).toBeInTheDocument();
});

test("with stages, the stage list and the header line", async () => {
  detail(
    {},
    {
      [`${URL_}/stages`]: {
        items: [
          { id: "st1", position: 1, name: "QC", source: "detected", state: "completed", task_counts: { succeeded: 12 } },
          { id: "st2", position: 2, name: "Align", source: "declared", state: "running", task_counts: { succeeded: 12, running: 3 } },
        ],
      },
    },
  );
  app(`/runs/${ID}`);
  expect(await screen.findByText(/1 of 2 stages done · 1 running/)).toBeInTheDocument();
  // the stage's name is in the header's stage bar and in the Summary's stage list
  expect(screen.getAllByText("QC")).toHaveLength(2);
  expect(screen.getByText("Declared")).toBeInTheDocument();
  expect(screen.queryByText(/No stages for this pipeline/)).toBeNull();
});

test("the stages note says why declared stages were not applied, (P1 Task 27)", async () => {
  const note = "2 lab overlays match this run (a.spectio.yml, b.spectio.yml): none was applied.";
  detail({ summary: { tasks: { done: 0, total: 0, failed: 0, cached: 0 }, last_failure: null, stage_mode: "quarters" } }, {
    [URL_]: { ...DETAIL, ...run(), stages_note: note },
  });
  app(`/runs/${ID}`);
  expect(await screen.findByRole("note")).toHaveTextContent(note);
  expect(screen.getByText(/No stages for this pipeline/)).toBeInTheDocument();
});

test("what an ended run does not record, and why, waits behind its button", async () => {
  const not_recorded = [
    { item: "commit", reason: "no clean Git checkout at launch" },
    { item: "graph", reason: "the engine sent none" },
  ];
  detail({}, { [URL_]: { ...DETAIL, ...run(), not_recorded } });
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("button", { name: "What this run did not record" }));
  expect(screen.getByText("Git commit: no clean Git checkout at launch")).toBeInTheDocument();
  expect(screen.getByText("graph: the engine sent none")).toBeInTheDocument();
});

test("the stages note over detected stages", async () => {
  const note = "The stages of spectio.yml were not applied: NFCORE:QC matches 2 stages.";
  detail({}, {
    [URL_]: { ...DETAIL, ...run(), stages_note: note },
    [`${URL_}/stages`]: { items: [{ id: "detected:1", position: 1, name: "QC", source: "detected", state: "running", task_counts: {} }] },
  });
  app(`/runs/${ID}`);
  expect(await screen.findByRole("note")).toHaveTextContent(note);
  expect(screen.getByText("Detected")).toBeInTheDocument();
});

test("the Stages card says what detected stages were grouped by (ui-spec §5.1.1)", async () => {
  detail({}, {
    [URL_]: { ...DETAIL, ...run(), stages_basis: ["files", "prefix", "other"] },
    [`${URL_}/stages`]: { items: [{ id: "detected:1", position: 1, name: "QC", source: "detected", state: "running", task_counts: {} }] },
  });
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("button", { name: "What the states mean" }));
  expect(screen.getByText(/Detected from rule files, shared name prefixes\./)).toBeInTheDocument();
});

test("a note says what the SLURM memory floor raised at launch (api §5.7)", async () => {
  detail({}, { [URL_]: { ...DETAIL, ...run(), resource_notes: ["memory raised from 512 to 1024 MiB"] } });
  app(`/runs/${ID}`);
  expect(await screen.findByRole("note")).toHaveTextContent("Memory floor: memory raised from 512 to 1024 MiB");
});

test("no stages note when the run has none", async () => {
  detail();
  app(`/runs/${ID}`);
  await screen.findByText(/No stages for this pipeline/);
  expect(screen.queryByRole("note")).toBeNull();
});

test("a stalled run says its SLURM jobs are gone from squeue and sacct (FU-P3-126)", async () => {
  detail({}, {
    [URL_]: { ...DETAIL, ...run(), stall: { tasks: 12, since: "2026-11-23T10:30:00+00:00" } },
  });
  app(`/runs/${ID}`);
  const note = await screen.findByText(/^12 tasks are running but their SLURM jobs are gone from squeue and sacct since \d\d:\d\d/);
  expect(note).toHaveAttribute("role", "status");
});

test("a failed run with no failed task opens its tasks on All, not on an empty list", async () => {
  detail({ state: "failed", ended_at: "2026-10-31T08:00:00+00:00", summary: { ...run().summary, tasks: { done: 24, total: 32, failed: 0, cached: 0 } } });
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("tab", { name: "Tasks" }));
  expect(screen.getByRole("button", { name: /^All/ })).toHaveAttribute("aria-pressed", "true");
});

test("a module run without results opens on what ran: its inputs, what it asked for and its command", async () => {
  const target = { kind: "module", name: "nf-core/fastqc", version: "0.0.0-6d1763b", hash: null, source: "registry", path: null, flag: null, more: 0, checksum_changed: null };
  detail({}, { [URL_]: { ...DETAIL, ...run({ state: "succeeded", ended_at: "2026-10-31T08:00:00+00:00" }), target, results_dir: null, params: { meta: { id: "test" }, reads: "/data/a.fq.gz" }, command: { argv: ["nextflow"], text: "nextflow module run nf-core/fastqc" } } });
  app(`/runs/${ID}`);
  const card = await screen.findByRole("region", { name: /What ran/ });
  const inputs = within(card).getByRole("list", { name: "Inputs given" });
  expect(within(inputs).getAllByRole("listitem").map((li) => li.textContent)).toEqual([expect.stringContaining("meta.idtest"), expect.stringContaining("reads/data/a.fq.gz")]);
  expect(within(card).getByText("nextflow module run nf-core/fastqc")).toBeInTheDocument();
  expect(await within(card).findByRole("button", { name: /^Script, log and files of/ })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
});

test("on a failed run the tasks filter starts at failed", async () => {
  const mock = detail({ state: "failed", ended_at: "2026-10-31T08:00:00+00:00", summary: { ...run().summary, tasks: { done: 24, total: 32, failed: 1, cached: 0 } } });
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("tab", { name: "Tasks" }));
  expect(screen.getByRole("button", { name: /^Failed/ })).toHaveAttribute("aria-pressed", "true");
  await waitFor(() => expect(fetched(mock)).toContain(`${URL_}/tasks?state=failed&limit=50`));
  expect(await screen.findByRole("button", { name: "Open task ALIGN (S01)" })).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Process" })).toBeInTheDocument();
});

test("the parameters table, and a log loaded on click", async () => {
  detail({}, { [`${URL_}/logs?source=head-out`]: () => new Response("head says hello\n") });
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("tab", { name: "Parameters" }));
  // label and value rows, not a table; shown at once, the defaults are what folds
  expect(screen.queryByRole("table", { name: "Parameters" })).toBeNull();
  expect(within(screen.getByRole("region", { name: "Parameters" })).getByText("outdir").nextElementSibling).toHaveTextContent("results");
  await userEvent.click(screen.getByRole("tab", { name: "Logs" }));
  await userEvent.click(screen.getByRole("radio", { name: "Head output" }));
  expect(await screen.findByText(/head says hello/)).toBeInTheDocument();
});

test("a frame for this run refetches it; none once it is terminal", async () => {
  let state = "running";
  const mock = detail({}, { [URL_]: () => json(200, { ...DETAIL, ...run({ state }), params: {} }) });
  app(`/runs/${ID}`);
  await screen.findByRole("heading", { level: 1 });
  const count = () => fetched(mock).filter((u) => u === URL_).length;
  const before = count();
  state = "succeeded";
  FakeEventSource.last!.frame({ run_id: "run_other" });
  FakeEventSource.last!.frame({ run_id: ID });
  await waitFor(() => expect(count()).toBe(before + 1), { timeout: 3000 });
  // in the header: a process row can read Succeeded too (#385)
  expect(await within(await runHeader()).findByText("Succeeded")).toBeInTheDocument();
  FakeEventSource.last!.frame({ run_id: ID });
  await new Promise((r) => setTimeout(r, 1200));
  expect(count()).toBe(before + 1);
});

test("a malformed run id shows not-found inside the shell, without asking the server", async () => {
  const mock = detail();
  app("/runs/%E0");
  expect(await screen.findByRole("heading", { level: 1, name: "No such run" })).toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "All runs" })).toHaveAttribute("href", "/runs");
  expect(fetched(mock).some((u) => u.startsWith("/api/v1/runs/"))).toBe(false);
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(within(crumbs).queryByText("%E0")).toBeNull();
});

test("an unknown run id shows not-found", async () => {
  serve({});
  app("/runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V9Z");
  expect(await screen.findByRole("heading", { level: 1, name: "No such run" })).toBeInTheDocument();
});

test("UX-PAR-26: the Tasks tab filters by pressed state buttons and refreshes on frames", async () => {
  const mock = detail({ task_counts: { succeeded: 24, running: 3, pending: 5 } });
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("tab", { name: "Tasks" }));
  const filters = screen.getByRole("group", { name: "Show tasks" });
  expect(within(filters).getByRole("button", { name: /^All\s*32/ })).toHaveAttribute("aria-pressed", "true");
  const running = within(filters).getByRole("button", { name: /^Running\s*3/ });
  expect(within(filters).getByRole("button", { name: /^Failed\s*0/ })).toBeInTheDocument();
  await userEvent.click(running);
  expect(running).toHaveAttribute("aria-pressed", "true");
  await waitFor(() => expect(fetched(mock)).toContain(`${URL_}/tasks?state=running&limit=50`));
  // The task cell reads the process, then its tag on a second line, and its state is a word with an icon in a tone.
  const table = await screen.findByRole("table", { name: "Tasks" });
  const row = within(table).getByText("ALIGN").closest("tr")!;
  expect(row).toHaveTextContent("ALIGN");
  expect(within(row).getByText("S01")).toBeInTheDocument();
  expect(within(row).getByText("Failed").closest("[data-tone]")).toHaveAttribute("data-tone", "failed");
  // Live: a frame for this run refetches the shown page.
  const count = () => fetched(mock).filter((u) => u.startsWith(`${URL_}/tasks`)).length;
  const before = count();
  FakeEventSource.last!.frame({ run_id: ID });
  await waitFor(() => expect(count()).toBeGreaterThan(before), { timeout: 3000 });
  expect(screen.getByText(/1 of 3 tasks/)).toBeInTheDocument();
});

test("UX-PAR-20/21/22: a Snakemake run reads jobs and rules; facts sit in the header with the engine mark", async () => {
  detail({
    workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/shared/demo-lab/pipelines/wgs", name: "wgs-germline", version: null },
  });
  app(`/runs/${ID}`);
  const header = await runHeader();
  expect(within(header).getByText("24 / 32 jobs")).toBeInTheDocument();
  await openFacts();
  expect(within(header).getByText("Snakemake 9.27.1 · test")).toBeInTheDocument();
  expect(within(header).getByText("wgs-germline (no version declared)")).toBeInTheDocument();
  expect(within(header).getAllByRole("img", { name: "Snakemake" }).length).toBeGreaterThan(0);
  expect(within(header).getByText(`/scratch/alice/spectio-runs/${ID}`)).toBeInTheDocument();
  const chips = within(header).getByRole("list", { name: "Jobs by state" }); // CR-P3PARA-07
  expect(within(chips).getByText("0 failed").closest("[data-tone]")).toHaveAttribute("data-tone", "failed");
  expect(within(chips).getByText("1 retried")).toBeInTheDocument();
  expect(screen.getByRole("list", { name: "Rules" })).toBeInTheDocument();
  // CR-P3PARA-03: the engine's mark beside the Pipeline fact.
  const pipeline = within(header).getByText("wgs-germline (no version declared)").closest("dd")!;
  expect(within(pipeline).getByRole("img", { name: "Snakemake" })).toBeInTheDocument();
  // The facts stay on every tab, folded on the tabs other than Summary (UI-09, ui-spec §12.7).
  await userEvent.click(screen.getByRole("tab", { name: "Logs" }));
  const facts = within(within(await runHeader()).getByRole("region", { name: "Facts" })).getByRole("button", { name: /^Facts/ });
  expect(facts).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(facts);
  expect(within(await runHeader()).getByText("Snakemake 9.27.1 · test")).toBeInTheDocument();
  // CR-P3PARA-07: the Jobs tab names its filters and table in the engine's words.
  await userEvent.click(screen.getByRole("tab", { name: "Jobs" }));
  expect(screen.getByRole("group", { name: "Show jobs" })).toBeInTheDocument();
  expect(await screen.findByRole("table", { name: "Jobs" })).toBeInTheDocument();
});

test("UX-PAR-25/16: a failed run opens on Why it failed, never blank, with a way to the failed tasks", async () => {
  const mock = detail({
    state: "failed",
    ended_at: "2026-10-31T08:00:00+00:00",
    failure: { class: "tool_error", message: "", task_id: null, attempt_n: 1 },
    head: { session: `spectio-${ID}`, node: "login1", alive: false, exit_code: 1, checked: true },
    summary: { tasks: { done: 24, total: 32, failed: 2, cached: 0 }, last_failure: null, stage_mode: "quarters" },
  }, { [`${URL_}/logs?source=head-err`]: () => new Response("line 1\nError in rule x\n") });
  app(`/runs/${ID}`);
  const why = await screen.findByRole("region", { name: "Why it failed" });
  // one banner, over the same Summary a running run has: the processes list is there too
  expect(await screen.findByRole("list", { name: "Processes" })).toBeInTheDocument();
  expect(within(why).getByText("tool error")).toBeInTheDocument();
  expect(within(why).getByText("2 tasks failed, and the run stopped")).toBeInTheDocument();
  expect(within(await runHeader()).getByText(/^ended/)).toBeInTheDocument(); // "ended" and the <Ago> time after it
  // The head has ended: folded, with its exit code as the summary.
  expect(screen.getByRole("button", { name: /^The head has ended\s*exit 1/ })).toHaveAttribute("aria-expanded", "false");
  expect(await screen.findByText(/Error in rule x/)).toBeInTheDocument();
  await userEvent.click(within(why).getByRole("button", { name: "Tasks, filtered to Failed" }));
  expect(screen.getByRole("tab", { name: "Tasks" })).toHaveAttribute("aria-selected", "true");
  await waitFor(() => expect(fetched(mock)).toContain(`${URL_}/tasks?state=failed&limit=50`));
});

test("a failed run says its failure once: short in the card, the full message only behind the button (inbox #161)", async () => {
  const message = `KeyError in file "/scratch/x/data/pipelines/github.com/org/repo/main/workflow/rules/common.smk", line 8: 'sample_sheet'\nFile "/scratch/x/data/pipelines/github.com/org/repo/main/workflow/rules/common.smk", line 8, in <module>`;
  detail({
    state: "failed",
    ended_at: "2026-10-31T08:00:00+00:00",
    failure: { class: "tool_error", message, task_id: null, attempt_n: 1 },
    head: { session: `spectio-${ID}`, node: "login1", alive: false, exit_code: 1, checked: true },
    summary: { tasks: { done: 24, total: 32, failed: 2, cached: 0 }, last_failure: null, stage_mode: "quarters" },
  });
  app(`/runs/${ID}`);
  const why = await screen.findByRole("region", { name: "Why it failed" });
  // the short form, once, as the title line
  expect(within(why).getAllByText("KeyError 'sample_sheet' · workflow/rules/common.smk:8")).toHaveLength(1);
  // the long message is nowhere while the button is folded — not in the header either
  expect(within(why).queryByText(/KeyError in file/)).toBeNull();
  expect(within(await runHeader()).queryByText(/KeyError/)).toBeNull();
  const toggle = within(why).getByRole("button", { name: "Show full message" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(within(why).getAllByText(/KeyError in file/)).toHaveLength(1);
  // the way to the engine log sits with it, and the resume of the header is offered here too
  expect(within(why).getByRole("button", { name: "Open the engine log" })).toBeInTheDocument();
  expect(within(why).getByRole("button", { name: "Resume" })).toBeInTheDocument();
});

test("UX-PAR-23: the Summary aside opens the head by hand and tails the engine log", async () => {
  detail({}, { "/api/v1/version": { ...VERSION, executor: "slurm" } });
  app(`/runs/${ID}`);
  const attach = await screen.findByRole("region", { name: "Open the head by hand" });
  // Each value quoted, the session targeted exactly (SEC-P3PARA-01; dev-env §15.3 req. 11).
  expect(within(attach).getByText(`ssh -- 'login1' tmux attach -t '=spectio-${ID}'`, { normalizer: (t) => t.replace(/\s+/g, " ") })).toBeInTheDocument();
  expect(within(attach).getByRole("button", { name: "Copy the commands to open the head by hand" })).toBeInTheDocument();
  const log = screen.getByRole("region", { name: "Engine log · last lines" });
  expect(await within(log).findByText(/N E X T F L O W/)).toBeInTheDocument();
  const params = screen.getByRole("button", { name: /^Parameters\s*2 set at launch/ });
  expect(params).toHaveAttribute("aria-expanded", "false");
});

test("the log tail of an ended run reads Empty., and its lines carry the level tint", async () => {
  detail({ state: "succeeded", ended_at: "2026-10-31T08:00:00+00:00" }, { [`${URL_}/logs?source=engine`]: () => new Response("") });
  app(`/runs/${ID}?tab=summary`);
  const log = await screen.findByRole("region", { name: "Engine log · last lines" });
  expect(await within(log).findByText("Empty.")).toBeInTheDocument();
});

test("FU-P3-80: a frame for this run reads the Summary log tail again; none once the run has ended", async () => {
  let text = "line one\n";
  let state = "running";
  const mock = detail({}, {
    [URL_]: () => json(200, { ...DETAIL, ...run({ state }), params: {} }),
    [`${URL_}/logs?source=engine`]: () => new Response(text),
  });
  app(`/runs/${ID}`);
  const log = await screen.findByRole("region", { name: "Engine log · last lines" });
  expect(await within(log).findByText("line one")).toBeInTheDocument();
  const count = () => fetched(mock).filter((u) => u.endsWith("logs?source=engine")).length;
  text = "line one\nline two\n";
  FakeEventSource.last!.frame({ run_id: ID });
  expect(await within(log).findByText("line two", {}, { timeout: 3000 })).toBeInTheDocument();
  state = "succeeded";
  FakeEventSource.last!.frame({ run_id: ID });
  expect(await within(await runHeader()).findByText("Succeeded", {}, { timeout: 3000 })).toBeInTheDocument();
  await new Promise((r) => setTimeout(r, 300)); // the tail reads once more as the run ends
  const before = count();
  FakeEventSource.last!.frame({ run_id: ID });
  await new Promise((r) => setTimeout(r, 1200));
  expect(count()).toBe(before);
});

test("the log tail tints its lines by level, as the Logs tab does", async () => {
  detail({}, { [`${URL_}/logs?source=engine`]: () => new Response("all good\nWARN slow disk\nERROR boom\n") });
  app(`/runs/${ID}`);
  const log = await screen.findByRole("region", { name: "Engine log · last lines" });
  expect(await within(log).findByText("ERROR boom")).toHaveAttribute("data-tone", "failed");
  expect(within(log).getByText("WARN slow disk")).toHaveAttribute("data-tone", "review");
  expect(within(log).getByText("all good")).not.toHaveAttribute("data-tone");
});

test("Download attaches its anchor to the page and revokes the URL after the click", async () => {
  detail();
  const revoke = vi.fn();
  const { createObjectURL, revokeObjectURL } = URL; // restored after the test (CR-P3PARA-10)
  Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: revoke });
  const attached: boolean[] = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    attached.push(document.body.contains(this));
  });
  try {
    app(`/runs/${ID}`);
    await userEvent.click(await screen.findByRole("tab", { name: "Logs" }));
    await screen.findByText(/N E X T F L O W/, { selector: "span" });
    screen.getByRole("button", { name: "Download last 64 KiB" }).click();
    expect(attached).toEqual([true]);
    expect(document.querySelector("a[download]")).toBeNull();
    expect(revoke).not.toHaveBeenCalled();
    await waitFor(() => expect(revoke).toHaveBeenCalledWith("blob:x"));
  } finally {
    click.mockRestore();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
  }
  // CR-P3PARA-10: the stubs do not outlive the test
  expect(URL.createObjectURL).toBe(createObjectURL);
  expect(URL.revokeObjectURL).toBe(revokeObjectURL);
});

test("UX-PAR-23: with the local executor the head has no terminal: its process instead", async () => {
  detail({ head: { session: "18823.3644058", node: "login1", alive: true, exit_code: null, checked: true } });
  app(`/runs/${ID}`);
  const attach = await screen.findByRole("region", { name: "Open the head by hand" });
  expect(within(attach).getByText("ps -o pid,etime,args --sid 18823")).toBeInTheDocument();
  expect(within(attach).queryByText(/tmux/)).toBeNull();
});

test.each([
  ["a node that starts with -", { session: `spectio-${ID}`, node: "-oProxyCommand=x" }],
  ["a session with shell words", { session: "spectio-$(rm -rf ~)", node: "login1" }],
])("SEC-P3PARA-01: no head commands to copy for %s", async (_, head) => {
  detail({ head: { ...head, alive: true, exit_code: null, checked: true } }, { "/api/v1/version": { ...VERSION, executor: "slurm" } });
  app(`/runs/${ID}`);
  await screen.findByRole("region", { name: "Engine log · last lines" });
  expect(screen.queryByRole("region", { name: "Open the head by hand" })).toBeNull();
});

test("UX-PAR-27: the Logs tab opens on the engine log, with Reload and Download", async () => {
  const mock = detail();
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("tab", { name: "Logs" }));
  const logs = screen.getByRole("radiogroup", { name: "Log" });
  expect(within(logs).getByRole("radio", { name: "Engine log" })).toBeChecked();
  expect(await screen.findByLabelText("Engine log", { selector: "pre" })).toHaveTextContent("N E X T F L O W");
  const before = fetched(mock).filter((u) => u.endsWith("logs?source=engine")).length;
  await userEvent.click(screen.getByRole("button", { name: "Reload" }));
  await waitFor(() => expect(fetched(mock).filter((u) => u.endsWith("logs?source=engine")).length).toBe(before + 1));
  expect(screen.getByRole("button", { name: "Download last 64 KiB" })).toBeInTheDocument();
  expect(screen.getByText(/stay in its work directory/)).toBeInTheDocument();
});

test("UX-PAR-29: the Cancel dialog says what stops and how, for the server's executor", async () => {
  detail();
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("button", { name: "Cancel run" }));
  const dialog = await screen.findByRole("dialog", { name: "Cancel this run?" });
  expect(within(dialog).getByText(/rnaseq-a has 3 running and 5 pending tasks; they will not finish/)).toBeInTheDocument();
  expect(within(dialog).getByText(/process group/)).toBeInTheDocument(); // VERSION.executor is local
});

test("P3-parB: a run that has ended but whose head end is not yet reported shows Head Ending, not Alive", async () => {
  detail({ state: "succeeded", head: { session: "18823.3644058", node: "login1", alive: true, exit_code: null, checked: true } });
  app(`/runs/${ID}?tab=summary`);
  await openFacts();
  expect(await screen.findByText("Ending")).toBeInTheDocument();
  expect(screen.queryByText("Alive")).toBeNull();
});

// P3-parC: the run detail against LiteRunDetail, LiteRunLogs and LiteRunActions.

test("P3-parC: an nf-core/ pipeline shows the nf-core mark in the header tile and the Pipeline fact; the Engine fact keeps Nextflow's", async () => {
  detail();
  app(`/runs/${ID}`);
  const header = await runHeader();
  await openFacts();
  expect(header.querySelector(".sp-mark-tile img")).toHaveAttribute("alt", "nf-core");
  const pipeline = within(header).getByText("nf-core/rnaseq 3.27.0").closest("dd")!;
  expect(within(pipeline).getByRole("img", { name: "nf-core" })).toBeInTheDocument();
  const engine = within(header).getByText("Nextflow 26.10.4 · test").closest("dd")!;
  expect(engine.querySelector("img")).toHaveAttribute("src", expect.stringContaining("logo-nextflow"));
});

test("P3-parC: Copy's items in More actions: config, run directory and run ID; arrows move, Escape returns", async () => {
  detail();
  app(`/runs/${ID}`);
  const more = await within(await runHeader()).findByRole("button", { name: "More actions" });
  expect(more).toHaveAttribute("aria-haspopup", "menu");
  expect(more).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(more);
  expect(more).toHaveAttribute("aria-expanded", "true");
  const menu = await screen.findByRole("menu");
  const items = within(menu).getAllByRole("menuitem");
  expect(items.map((i) => i.textContent)).toEqual(["Pin", "Copy config (params.json)", "Copy run directory", "Copy run ID"]);
  expect(items.every((i) => i.tagName === "BUTTON")).toBe(true);
  await userEvent.keyboard("{ArrowDown}");
  expect(items[0]).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  expect(items[1]).toHaveFocus();
  await userEvent.keyboard("{ArrowUp}{ArrowUp}");
  expect(items[3]).toHaveFocus(); // wraps
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  await waitFor(() => expect(more).toHaveFocus());

  await userEvent.click(more);
  await userEvent.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "Copy run directory" }));
  expect(await navigator.clipboard.readText()).toBe(`/scratch/alice/spectio-runs/${ID}`);
  expect(screen.getByText("Copied the run directory")).toHaveAttribute("role", "status");
  await waitFor(() => expect(more).toHaveFocus());
  await userEvent.click(more);
  await userEvent.click(await screen.findByRole("menuitem", { name: "Copy config (params.json)" }));
  expect(JSON.parse(await navigator.clipboard.readText())).toEqual({ outdir: "results", depth: 3 });
});

test("P3-parC: a Snakemake run copies its config as config.yaml; a run from a terminal has no run directory to copy", async () => {
  detail({
    origin: "cli-observed",
    workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/shared/demo-lab/pipelines/wgs", name: "wgs-germline", version: null },
  });
  app(`/runs/${ID}`);
  await userEvent.click(await within(await runHeader()).findByRole("button", { name: "More actions" }));
  const items = within(await screen.findByRole("menu")).getAllByRole("menuitem");
  expect(items.map((i) => i.textContent)).toEqual(["Pin", "Copy config (config.yaml)", "Copy run ID"]);
  await userEvent.click(items[1]);
  expect(await navigator.clipboard.readText()).toBe("outdir: results\ndepth: 3\n");
});

test("P3-parC: the tab and the log source are in the URL: a log view can be linked and reloaded", async () => {
  const mock = detail({}, { [`${URL_}/logs?source=head-err`]: () => new Response("boom\n") });
  const router = app(`/runs/${ID}?tab=logs&source=head-err`);
  expect(await screen.findByRole("tab", { name: "Logs" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("radio", { name: "Head errors" })).toBeChecked();
  await waitFor(() => expect(fetched(mock)).toContain(`${URL_}/logs?source=head-err`));
  await userEvent.click(screen.getByRole("radio", { name: "Engine log" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "logs", source: "engine" }));
  await userEvent.click(screen.getByRole("tab", { name: "Tasks" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "tasks" }));
  await userEvent.click(screen.getByRole("tab", { name: "Summary" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "summary" }));
});

test("FU-P3-109: the URL is the source of truth: Back and Forward step through the tabs and log sources", async () => {
  detail({}, { [`${URL_}/logs?source=head-err`]: () => new Response("boom\n") });
  const router = app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("tab", { name: "Logs" }));
  await userEvent.click(screen.getByRole("radio", { name: "Head errors" }));
  await userEvent.click(screen.getByRole("tab", { name: "Parameters" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "parameters" }));
  act(() => router.history.back());
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "logs", source: "head-err" }));
  expect(screen.getByRole("tab", { name: "Logs" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("radio", { name: "Head errors" })).toBeChecked();
  act(() => router.history.back());
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "logs", source: "engine" }));
  expect(screen.getByRole("radio", { name: "Engine log" })).toBeChecked();
  act(() => router.history.back());
  await waitFor(() => expect(router.state.location.search).toEqual({}));
  expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
  act(() => router.history.forward());
  await waitFor(() => expect(screen.getByRole("tab", { name: "Logs" })).toHaveAttribute("aria-selected", "true"));
  expect(router.state.location.pathname).toBe(`/runs/${ID}`);
});

test("P3-parC: the picked log source is kept across a tab switch (CR-P3PARC-02)", async () => {
  detail({}, { [`${URL_}/logs?source=head-err`]: () => new Response("boom\n") });
  app(`/runs/${ID}?tab=logs`);
  await userEvent.click(await screen.findByRole("radio", { name: "Head errors" }));
  await userEvent.click(screen.getByRole("tab", { name: "Summary" }));
  await userEvent.click(screen.getByRole("tab", { name: "Logs" }));
  expect(await screen.findByRole("radio", { name: "Head errors" })).toBeChecked();
});

test("P3-parC: an unknown tab or source in the URL falls back to the Summary and the engine log", async () => {
  const mock = detail();
  app(`/runs/${ID}?tab=nope&source=%2Fetc%2Fpasswd`);
  expect(await screen.findByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
  await userEvent.click(screen.getByRole("tab", { name: "Logs" }));
  expect(screen.getByRole("radio", { name: "Engine log" })).toBeChecked();
  expect(fetched(mock).some((u) => u.includes("passwd"))).toBe(false);
});

test("P3-parC: the aside's All logs opens the Logs tab on the tail's source, with focus on the panel", async () => {
  detail({
    state: "failed",
    ended_at: "2026-10-31T08:00:00+00:00",
    head: { session: `spectio-${ID}`, node: "login1", alive: false, exit_code: 1, checked: true },
  }, { [`${URL_}/logs?source=head-err`]: () => new Response("Error in rule x\n") });
  const router = app(`/runs/${ID}`);
  const tail = await screen.findByRole("region", { name: "Head errors · last lines" });
  await userEvent.click(within(tail).getByRole("button", { name: /^Open the full head errors/ }));
  expect(screen.getByRole("tab", { name: "Logs" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("radio", { name: "Head errors" })).toBeChecked();
  await waitFor(() => expect(screen.getByRole("tabpanel", { name: "Logs" })).toHaveFocus());
  expect(router.state.location.search).toEqual({ tab: "logs", source: "head-err", from: "summary" });
});

test("FU-P3-124: a head with no head.err: the failed run's aside tails the engine log, and head-err is never asked for", async () => {
  const mock = detail({
    state: "failed",
    ended_at: "2026-10-31T08:00:00+00:00",
    head: { session: `spectio-${ID}`, node: "login1", alive: false, exit_code: 1, checked: true },
    head_logs: ["head-out"],
  });
  app(`/runs/${ID}`);
  const tail = await screen.findByRole("region", { name: "Engine log · last lines" });
  expect(await within(tail).findByText(/N E X T F L O W/)).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Head errors · last lines" })).toBeNull();
  expect(screen.queryByText("Not written yet.")).toBeNull();
  await userEvent.click(screen.getByRole("tab", { name: "Logs" }));
  expect(screen.getByRole("radio", { name: "Head output" })).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: "Head errors" })).toBeNull();
  expect(fetched(mock).some((u) => u.includes("source=head-err"))).toBe(false);
});

test("FU-P3-124: a linked Head errors view of a head with no head.err shows the engine log", async () => {
  const mock = detail({ head_logs: ["head-out"] });
  app(`/runs/${ID}?tab=logs&source=head-err`);
  expect(await screen.findByRole("radio", { name: "Engine log" })).toBeChecked();
  await waitFor(() => expect(fetched(mock)).toContain(`${URL_}/logs?source=engine`));
  expect(fetched(mock).some((u) => u.includes("source=head-err"))).toBe(false);
});

test("FU-P3-88a: the last lines open the full log; Back to Summary returns, with focus on the opener", async () => {
  detail();
  const router = app(`/runs/${ID}`);
  const tail = await screen.findByRole("region", { name: "Engine log · last lines" });
  // a click on the lines themselves opens the full log too
  await userEvent.click(within(tail).getByLabelText("Engine log, last lines"));
  expect(screen.getByRole("tab", { name: "Logs" })).toHaveAttribute("aria-selected", "true");
  expect(router.state.location.search).toEqual({ tab: "logs", source: "engine", from: "summary" });
  // another source keeps the way back
  await userEvent.click(screen.getByRole("radio", { name: "Head output" }));
  expect(router.state.location.search).toEqual({ tab: "logs", source: "head-out", from: "summary" });
  await userEvent.click(screen.getByRole("button", { name: "Back to Summary" }));
  expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
  expect(router.state.location.search).toEqual({ tab: "summary" });
  const back = await screen.findByRole("region", { name: "Engine log · last lines" });
  await waitFor(() => expect(within(back).getByRole("button", { name: /^Open the full engine log/ })).toHaveFocus());
});

test("FU-P3-88a: selecting text in the last lines does not open the full log", async () => {
  detail();
  const router = app(`/runs/${ID}`);
  const tail = await screen.findByRole("region", { name: "Engine log · last lines" });
  const spy = vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "ERROR line" } as Selection);
  fireEvent.click(within(tail).getByLabelText("Engine log, last lines"));
  spy.mockRestore();
  expect(router.state.location.search).toEqual({});
  expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
});

test("FU-P3-88a: from=summary in the URL keeps Back to Summary; Logs opened from its tab has none", async () => {
  detail();
  const router = app(`/runs/${ID}?tab=logs&source=engine&from=summary`);
  expect(await screen.findByRole("button", { name: "Back to Summary" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: "Parameters" }));
  await userEvent.click(screen.getByRole("tab", { name: "Logs" }));
  expect(router.state.location.search).toEqual({ tab: "logs", source: "engine" });
  expect(screen.queryByRole("button", { name: "Back to Summary" })).toBeNull();
});

test("P3-parC: the log's file on the server, with Copy; an Open raw link to the same text", async () => {
  detail({}, { [`${URL_}/logs?source=head-out`]: () => new Response("hello\n") });
  app(`/runs/${ID}?tab=logs&source=engine`);
  const file = await screen.findByLabelText("File");
  expect(file).toHaveTextContent(`/scratch/alice/spectio-runs/${ID}/launch/.nextflow.log`);
  await userEvent.click(screen.getByRole("button", { name: "Copy the engine log path" }));
  expect(await navigator.clipboard.readText()).toBe(`/scratch/alice/spectio-runs/${ID}/launch/.nextflow.log`);
  const raw = screen.getByRole("link", { name: /^Open raw/ });
  expect(raw).toHaveAttribute("href", `/api/v1/runs/${ID}/logs?source=engine`);
  expect(raw).toHaveAttribute("target", "_blank");
  expect(raw).toHaveAttribute("rel", expect.stringContaining("noopener"));
  await userEvent.click(screen.getByRole("radio", { name: "Head output" }));
  expect(screen.getByLabelText("File")).toHaveTextContent(`/scratch/alice/spectio-runs/${ID}/launch/.spectio/head.out`);
  expect(screen.getByRole("link", { name: /^Open raw/ })).toHaveAttribute("href", `/api/v1/runs/${ID}/logs?source=head-out`);
});

test("P3-parC: Snakemake's engine log is the newest file of a directory", async () => {
  detail({
    workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/g/wgs", name: "wgs", version: null },
  });
  app(`/runs/${ID}?tab=logs&source=engine`);
  expect(await screen.findByLabelText("File")).toHaveTextContent(`/scratch/alice/spectio-runs/${ID}/launch/.snakemake/log/`);
  expect(screen.getByText(/the newest \.log there/)).toBeInTheDocument();
});

test("P3-parC: a run from a terminal has no File row", async () => {
  detail({ origin: "cli-observed" });
  app(`/runs/${ID}?tab=logs&source=engine`);
  await screen.findByLabelText("Engine log", { selector: "pre" });
  expect(screen.queryByLabelText("File")).toBeNull();
});

test("P3-parC: the viewer does not wrap, opens at its newest lines, and tints levels as the board does", async () => {
  const top = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
  const height = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight")!;
  Object.defineProperty(Element.prototype, "scrollHeight", { configurable: true, get: () => 900 });
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get(this: { _top?: number }) {
      return this._top ?? 0;
    },
    set(this: { _top?: number }, v: number) {
      this._top = v;
    },
  });
  try {
    detail({}, {
      [`${URL_}/logs?source=engine`]: () =>
        new Response(
          "Oct-25 07:40:12 [main] INFO  nextflow.cli.CmdRun - N E X T F L O W\n" +
            "[88/f1d0e2] STAR_ALIGN (S04) completed\n" +
            "retry 1/3 with memory 8 GB\n" +
            "ERROR nextflow.processor.TaskProcessor - exit 137\n" +
            "nextflow.Session - progress 524 / 803 tasks\n" +
            "Finished job 12.\n",
        ),
    });
    app(`/runs/${ID}?tab=logs&source=engine`);
    const pre = await screen.findByLabelText("Engine log", { selector: "pre" });
    await within(pre).findByText(/completed/);
    expect(pre).toHaveClass("sp-nowrap");
    expect(pre).toHaveAttribute("tabindex", "0");
    await waitFor(() => expect(pre.scrollTop).toBe(900));
    expect(within(pre).getByText(/N E X T F L O W/)).not.toHaveAttribute("data-tone");
    expect(within(pre).getByText(/completed/)).toHaveAttribute("data-tone", "ok");
    expect(within(pre).getByText(/Finished job/)).toHaveAttribute("data-tone", "ok");
    expect(within(pre).getByText(/retry 1\/3/)).toHaveAttribute("data-tone", "review");
    expect(within(pre).getByText(/exit 137/)).toHaveAttribute("data-tone", "failed");
    expect(within(pre).getByText(/progress 524/)).toHaveAttribute("data-tone", "progress");
  } finally {
    Object.defineProperty(Element.prototype, "scrollTop", top);
    Object.defineProperty(Element.prototype, "scrollHeight", height);
  }
});

test("P3-parC: the note under the viewer leads to the Tasks tab", async () => {
  detail();
  app(`/runs/${ID}?tab=logs&source=engine`);
  await userEvent.click(await screen.findByRole("button", { name: /open a task in Tasks/ }));
  expect(screen.getByRole("tab", { name: "Tasks" })).toHaveAttribute("aria-selected", "true");
});

// P3-parD: what looked interactive works (the clickability inventory).

test("P3-parD: a task count chip opens the Tasks tab filtered on its state; one without a filter stays text", async () => {
  const mock = detail();
  app(`/runs/${ID}`);
  const chips = within(await runHeader()).getByRole("list", { name: "Tasks by state" });
  expect(within(chips).queryByRole("button", { name: /retried/ })).toBeNull();
  expect(within(chips).getByText("1 retried")).toBeInTheDocument();
  await userEvent.click(within(chips).getByRole("button", { name: "Show the 3 running tasks" }));
  expect(screen.getByRole("tab", { name: "Tasks" })).toHaveAttribute("aria-selected", "true");
  const filters = await screen.findByRole("group", { name: "Show tasks" });
  expect(within(filters).getByRole("button", { name: /Running/ })).toHaveAttribute("aria-pressed", "true");
  await waitFor(() => expect(fetched(mock)).toContain(`${URL_}/tasks?state=running&limit=50`));
});

test("P3-parD: the Facts' pipeline directory has a Copy button", async () => {
  detail();
  app(`/runs/${ID}`);
  await runHeader();
  await openFacts();
  await userEvent.click(screen.getByRole("button", { name: "Copy the pipeline directory" }));
  expect(await navigator.clipboard.readText()).toBe("/shared/demo-lab/pipelines/rnaseq");
});

const FAILED_ALIGN = {
  task_id: "tsk_1",
  process: "NFCORE:RNASEQ:ALIGN",
  tag: "S01",
  attempt_n: 1,
  native_id: null,
  exit_code: 1,
  message: "Process `ALIGN (S01)` terminated with an error exit status (1)",
  log_tail: "a\nb\nc\nd\ne\nf\ng\nboom",
  scheduler: { state: null, reason: null, state_source: null, max_rss_bytes: null, req_mem_bytes: null, elapsed_s: null, time_limit_s: null, usage_source: null, accounting: "unavailable" },
  work_dir: null,
};

test("a failed run: the banner names the job that failed first, with its exit code and last lines; Show the job opens it in the panel", async () => {
  detail({
    state: "failed",
    ended_at: "2026-10-31T08:00:00+00:00",
    failure: { class: "tool_error", message: "", task_id: "tsk_1", attempt_n: 1 },
    summary: { tasks: { done: 24, total: 32, failed: 1, cached: 0 }, last_failure: null, stage_mode: "quarters" },
    failures: [FAILED_ALIGN],
    failures_total: 1,
  });
  app(`/runs/${ID}`);
  const why = await screen.findByRole("region", { name: "Why it failed" });
  const job = within(why).getByRole("article", { name: "ALIGN (S01), attempt 1" });
  expect(within(job).getByText("Exit code").nextSibling).toHaveTextContent("1");
  // the last lines only: the tail's first lines are cut
  expect(within(job).getByLabelText("ALIGN (S01), last lines")).not.toHaveTextContent(/^a\n/);
  expect(within(job).getByLabelText("ALIGN (S01), last lines")).toHaveTextContent("boom");
  // the failed job's process is the one shown at the right, without a click
  expect(await screen.findByRole("region", { name: "ALIGN, selected process" })).toBeInTheDocument();
  await userEvent.click(within(job).getByRole("button", { name: "Show the job ALIGN (S01)" }));
  expect(await screen.findByRole("region", { name: "ALIGN (S01), task" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a failed run keeps the layout of a running one: the same header, tiles, tabs and process master-detail, with one banner", async () => {
  detail({
    state: "failed",
    ended_at: "2026-10-31T08:00:00+00:00",
    failure: { class: "tool_error", message: "", task_id: "tsk_1", attempt_n: 1 },
    summary: { tasks: { done: 24, total: 32, failed: 1, cached: 0 }, last_failure: null, stage_mode: "quarters" },
    failures: [FAILED_ALIGN],
    failures_total: 1,
  });
  app(`/runs/${ID}`);
  expect(await screen.findAllByRole("region", { name: "Why it failed" })).toHaveLength(1);
  expect(screen.getByRole("list", { name: "Key figures" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
  expect(await screen.findByRole("list", { name: "Processes" })).toBeInTheDocument();
  // the failed process is preselected, so its failed task is already in the panel's table
  expect(await screen.findByRole("region", { name: "ALIGN, selected process" })).toBeInTheDocument();
  // no second layout: the old cards and their count line are gone
  expect(screen.queryByText(/First to fail/)).toBeNull();
});

test("P3-parD: the Logs tab's viewer has the search and the level filter", async () => {
  detail();
  app(`/runs/${ID}?tab=logs`);
  expect(await screen.findByRole("searchbox", { name: "Search the engine log" })).toBeInTheDocument();
  expect(screen.getByRole("group", { name: "Show lines" })).toBeInTheDocument();
});

test("P3-parD: a count chip on the Tasks tab already shown focuses its panel; the next tab switch keeps focus on the tab (CR-P3PARD-01)", async () => {
  detail();
  const router = app(`/runs/${ID}?tab=tasks`);
  const chips = within(await runHeader()).getByRole("list", { name: "Tasks by state" });
  await userEvent.click(within(chips).getByRole("button", { name: "Show the 3 running tasks" }));
  expect(router.state.location.search).toEqual({ tab: "tasks" });
  await waitFor(() => expect(screen.getByRole("tabpanel", { name: "Tasks" })).toHaveFocus());
  const logs = screen.getByRole("tab", { name: "Logs" });
  await userEvent.click(logs);
  await screen.findByRole("tabpanel", { name: "Logs" });
  expect(logs).toHaveFocus();
});

// Process and rule states, checkpoints and "at least" (P1 Task 35; ui-spec §5.2; boards
// LiteRunDetailSnakemake, LiteRunDetail, MLiteRunDetail).
const SNAKEMAKE = { engine: "snakemake", engine_version: "9.5.1", location: "/shared/demo-lab/mosaicatcher", name: "mosaicatcher-pipeline", version: "2.5.1" };
const RULES = {
  items: [
    { process: "segmentation", stage_id: null, counts: { running: 1 }, retries: 0, status: "running", is_checkpoint: true, lower_bound: false },
    { process: "regenotype_SNVs", stage_id: null, counts: {}, retries: 0, status: "not_needed", is_checkpoint: false, lower_bound: false },
    { process: "segmentation_selection", stage_id: null, counts: {}, retries: 0, status: "awaiting_checkpoint", is_checkpoint: false, lower_bound: false },
    { process: "plot_SV_calls", stage_id: null, counts: { pending: 3 }, retries: 0, status: "pending", is_checkpoint: false, lower_bound: true },
    { process: "samtools_faindex", stage_id: null, counts: {}, retries: 0, status: "up_to_date", is_checkpoint: false, lower_bound: false },
  ],
};
const CHECKPOINT_LINE =
  "A checkpoint: once its jobs succeed, Snakemake updates the DAG from their outputs. A resume skips the jobs that finished and updates the DAG from the outputs they left.";
const snakemakeRun = () =>
  detail(
    {
      workflow: SNAKEMAKE,
      task_counts: { succeeded: 242, running: 1, pending: 3 },
      summary: { tasks: { done: 242, total: 347, failed: 0, cached: 0, lower_bound: true }, last_failure: null, stage_mode: "quarters", open_checkpoints: ["segmentation"], dag_updates: 1 },
    },
    { [`${URL_}/processes`]: RULES },
  );

test("with every rule up to date the run reads 'Nothing to run' (ui-spec §5.2, CR-P3T35-04)", async () => {
  const upToDate = (process: string) => ({ process, stage_id: null, counts: {}, retries: 0, status: "up_to_date", is_checkpoint: false, lower_bound: false });
  detail(
    { workflow: SNAKEMAKE, task_counts: {}, summary: { tasks: { done: 0, total: 0, failed: 0, cached: 0 }, last_failure: null, stage_mode: "quarters" } },
    { [`${URL_}/processes`]: { items: [upToDate("samtools_faindex"), upToDate("plot_SV_calls")] } },
  );
  app(`/runs/${ID}`);
  expect(await screen.findByText("Nothing to run: all outputs are up to date")).toBeInTheDocument();
});

test("a rule waiting for a checkpoint reads 'Waiting for checkpoint <rule>', not Pending", async () => {
  snakemakeRun();
  app(`/runs/${ID}`);
  const list = await screen.findByRole("list", { name: "Rules" });
  const row = (name: string) => within(list).getByRole("button", { name: `Show rule ${name}` }).closest("li")!;
  expect(within(row("segmentation_selection")).getByText("Waiting for checkpoint segmentation")).toBeInTheDocument();
  expect(within(row("segmentation_selection")).queryByText("Pending")).toBeNull();
  expect(within(row("samtools_faindex")).getByText("Up to date")).toBeInTheDocument();
  // FU-P3-88a: a light mark, an icon and the word, not a filled chip
  const mark = within(row("segmentation")).getByText("Checkpoint");
  expect(mark.closest(".sp-chip")).toBeNull();
  expect(mark.closest(".sp-checkpoint")!.querySelector("svg")).not.toBeNull();
  expect(within(row("plot_SV_calls")).getByText("0 / at least 3")).toBeInTheDocument();
  // Not needed is greyed and listed after the others
  const names = within(list).getAllByRole("button", { name: /^Show rule / }).map((b) => b.getAttribute("aria-label"));
  expect(names[names.length - 1]).toBe("Show rule regenotype_SNVs");
  expect(within(row("regenotype_SNVs")).getByText("Not needed in this run")).toBeInTheDocument();
  expect(row("regenotype_SNVs")).toHaveAttribute("data-quiet");
});

test("FU-P3-88a: a checkpoint rule's panel shows the light mark and says what a checkpoint does", async () => {
  snakemakeRun();
  app(`/runs/${ID}`);
  const list = await screen.findByRole("list", { name: "Rules" });
  await userEvent.click(within(list).getByRole("button", { name: "Show rule segmentation" }));
  const sheet = await screen.findByRole("region", { name: "segmentation, selected rule" });
  const mark = within(sheet).getByText("Checkpoint");
  expect(mark.closest(".sp-chip")).toBeNull();
  expect(mark.closest(".sp-checkpoint")!.querySelector("svg")).not.toBeNull();
  expect(within(sheet).getByText(CHECKPOINT_LINE)).toBeInTheDocument();
});

test("the header reads 'at least n jobs' while a checkpoint is open", async () => {
  snakemakeRun();
  app(`/runs/${ID}`);
  const header = await runHeader();
  expect(within(header).getByText("242 / at least 347 jobs")).toBeInTheDocument();
  expect(await screen.findByText("The DAG grows after checkpoint segmentation: more jobs may come.")).toBeInTheDocument();
  expect(screen.getByText(/^DAG updated after a checkpoint/)).toBeInTheDocument();
});

test("#161: rules that never started read one muted line, and the legend waits behind its button", async () => {
  detail(
    { workflow: SNAKEMAKE, state: "failed", ended_at: "2026-10-31T08:00:00+00:00" },
    { [`${URL_}/processes`]: { items: [] } },
  );
  app(`/runs/${ID}`);
  expect(await screen.findByText("No job started.")).toBeInTheDocument();
  expect(screen.queryByRole("table", { name: "Rules" })).toBeNull();
  const what = screen.getByRole("button", { name: "What the states mean" });
  expect(what).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(what);
  expect(screen.getByText(/^Failed: a job failed on its last attempt\./)).toBeInTheDocument();
});

test("a Nextflow process with no task reads 'No task (condition or empty input)'", async () => {
  detail(
    { state: "succeeded", ended_at: "2026-10-31T09:00:00+00:00", engine_settings: { cleanup: true, notemp: null } },
    {
      [`${URL_}/processes`]: {
        items: [
          { process: "NFCORE:RNASEQ:FASTQC", stage_id: null, counts: { succeeded: 12 }, retries: 0, status: "done" },
          { process: "NFCORE:RNASEQ:UMITOOLS_DEDUP", stage_id: null, counts: {}, retries: 0, status: "no_tasks" },
        ],
      },
    },
  );
  app(`/runs/${ID}?tab=summary`);
  const list = await screen.findByRole("list", { name: "Processes" });
  const row = within(list).getByRole("button", { name: "Show process NFCORE:RNASEQ:UMITOOLS_DEDUP" }).closest("li")!;
  expect(within(row).getByText("No task (condition or empty input)")).toBeInTheDocument();
  expect(within(row).queryByText("Not run")).toBeNull();
  // the legend waits behind its button (inbox #161)
  await userEvent.click(screen.getByRole("button", { name: "What the states mean" }));
  expect(screen.getByText(/Processes the script does not call in this run are not listed\./)).toBeInTheDocument();
  await openFacts();
  expect(within(await runHeader()).getByText("Work directory cleaned after success (cleanup = true)")).toBeInTheDocument();
});

// #161 (ui-spec §4.15): runs that target one Nextflow module or one Snakemake rule.
const TARGET_NONE = { version: null, hash: null, source: null, path: null, more: 0, checksum_changed: null };
const RULE_TARGET = { ...TARGET_NONE, kind: "rule", name: "qc_report", flag: "target" };
const MODULE_TARGET = { ...TARGET_NONE, kind: "module", name: "nf-core/fastqc", version: "0.0.0-6d1763b", source: "registry", flag: null };

test("#161: a rule target run shows its steps to the target, and the rules it does not need apart", async () => {
  const rule = (process: string, status: string, counts = {}) => ({ process, stage_id: null, counts, retries: 0, status, is_checkpoint: false, lower_bound: false });
  detail(
    { workflow: SNAKEMAKE, target: RULE_TARGET, task_counts: { succeeded: 25 } },
    {
      [`${URL_}/processes`]: {
        items: [rule("make_reads", "done", { succeeded: 12 }), rule("qc_report", "done", { succeeded: 1 }), rule("merge", "not_needed"), rule("align", "not_needed")],
      },
      [URL_]: { ...DETAIL, ...run({ workflow: SNAKEMAKE, target: RULE_TARGET }), stages_note: "This run targets rule qc_report" },
    },
  );
  app(`/runs/${ID}`);
  const header = await runHeader();
  expect(within(header).getByRole("group", { name: "Target: rule qc_report" })).toBeInTheDocument();
  const table = await screen.findByRole("list", { name: "Rules" });
  expect(within(table).queryByRole("button", { name: "Show rule merge" })).toBeNull();
  expect(within(table).getByRole("button", { name: "Show rule qc_report" })).toBeInTheDocument();
  expect(screen.getByText("This run targets rule qc_report")).toBeInTheDocument();
  expect(screen.queryByText(/No stages for this pipeline/)).toBeNull();
  // the chain to the target, in pipeline order, then the rules it does not need, dimmed
  const steps = screen.getByRole("list", { name: "Steps to the target" });
  expect(within(steps).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    "make_readsSucceeded 12 / 12",
    "qc_reportSucceeded 1 / 1 · target",
  ]);
  const list = screen.getByRole("list", { name: "Rules outside the target" });
  expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["merge", "align"]);
  // the legend waits behind its button (inbox #161)
  await userEvent.click(screen.getByRole("button", { name: "What the states mean" }));
  expect(screen.getByText(/Outside the target: the rule is not needed to make the target\./)).toBeInTheDocument();
  expect(screen.queryByText(/Not needed in this run:/)).toBeNull();
});

test("#161: a module run names its module and version, and says it publishes no results directory", async () => {
  detail(
    { target: MODULE_TARGET, state: "succeeded", ended_at: "2026-10-31T08:00:00+00:00" },
    {
      [`${URL_}/processes`]: { items: [{ process: "FASTQC", stage_id: null, counts: { succeeded: 1 }, retries: 0, status: "done", is_checkpoint: false, lower_bound: false }] },
      [URL_]: { ...DETAIL, ...run({ target: MODULE_TARGET, state: "succeeded", ended_at: "2026-10-31T08:00:00+00:00" }), stages_note: "This run targets one module" },
    },
  );
  app(`/runs/${ID}?tab=summary`);
  const header = await runHeader();
  await openFacts();
  expect(within(header).getByRole("group", { name: "Target: module nf-core/fastqc 0.0.0-6d1763b" })).toBeInTheDocument();
  expect(within(header).getByText("checksum: after install")).toBeInTheDocument();
  // a registry module has no directory to copy; the facts name the module
  expect(within(header).getAllByText("Module")).toHaveLength(2); // the target tag and the facts
  expect(within(header).queryByText("Pipeline directory")).toBeNull();
  expect(await screen.findByText("This run targets one module")).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Stages" })).toBeNull();
  await userEvent.click(screen.getByRole("tab", { name: "Results" }));
  expect(
    await screen.findByText(/^This module run publishes no results directory: its outputs are in the task's work directory/),
  ).toBeInTheDocument();
});

test("#161: a local module run shows its directory as Module directory, with a Copy", async () => {
  const local = { ...MODULE_TARGET, name: "spectio/hello", version: "1.0.0", source: "local", path: "/g/lab/modules/hello" };
  detail({ target: local }, { [URL_]: { ...DETAIL, ...run({ target: local }), stages_note: "This run targets one module" } });
  app(`/runs/${ID}`);
  const header = await runHeader();
  await openFacts();
  expect(within(header).getByRole("group", { name: "Target: module spectio/hello 1.0.0 · local" })).toBeInTheDocument();
  expect(within(header).getByText("Module directory")).toBeInTheDocument();
  expect(within(header).queryByText("Pipeline directory")).toBeNull();
  expect(within(header).getByRole("button", { name: /Copy the module directory/ })).toBeInTheDocument();
});

test("UX-P3FU115B-04: Delete… on Run detail returns to Runs with what the delete said, focused there", async () => {
  detail(
    { state: "succeeded", ended_at: "2026-10-31T09:00:00+00:00" },
    {
      "/api/v1/runs:delete": () => json(200, { deleted: [ID], directories: [{ id: ID, result: "failed" }] }),
      "/api/v1/runs:summary": { groups: [] },
      "/api/v1/runs": { items: [], next: null },
    },
  );
  const router = app(`/runs/${ID}`);
  await userEvent.click(await within(await runHeader()).findByRole("button", { name: "More actions" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Delete…" }));
  const sheet = await screen.findByRole("dialog", { name: "Delete 1 run?" });
  await userEvent.click(within(sheet).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/runs"));
  const said = (await screen.findByText("1 run deleted")).closest(".sp-said")!;
  expect(said).toHaveTextContent(/could not be removed/);
  await waitFor(() => expect(document.activeElement).toHaveTextContent("1 run deleted"));
});

test("FU-P3-119: an ended run whose jobs sacct has not measured yet is read again, until they are", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    let measured = 0;
    const efficiency = () => ({
      jobs: { done: 12, total: 12 },
      measured,
      pending_accounting: 12 - measured,
      cpu_mean: null, cpu_max: null, mem_mean: null, mem_max: null,
      requested: { cpus: null, mem_bytes: null, time_limit_s: null, varies: false },
      used: { peak_rss_bytes_max: null, elapsed_s_max: null },
    });
    const mock = detail(
      { state: "succeeded", ended_at: "2026-10-31T09:00:00+00:00" },
      { [`${URL_}/processes`]: () => json(200, { items: [{ ...PROCESSES.items[0], efficiency: efficiency() }] }) },
    );
    const reads = () => fetched(mock).filter((u) => u.endsWith("/processes")).length;
    app(`/runs/${ID}`);
    await runHeader();
    await waitFor(() => expect(reads()).toBe(1));
    measured = 12; // sacct has answered
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    await waitFor(() => expect(reads()).toBe(2));
    await act(() => vi.advanceTimersByTimeAsync(90_000));
    expect(reads()).toBe(2);
  } finally {
    vi.useRealTimers();
  }
});

test("UI-10: the Tasks tab starts with one toolbar: the state filters and the Process select", async () => {
  detail();
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("tab", { name: "Tasks" }));
  const tools = screen.getByRole("group", { name: "Tasks tools" });
  // By process moved to the Performance tab (ui-spec §4.12): the Tasks tab has one view
  expect(screen.queryByRole("tablist", { name: "Tasks view" })).toBeNull();
  expect(within(tools).getByRole("group", { name: "Show tasks" })).toBeInTheDocument();
  expect(within(tools).getByRole("textbox", { name: "Process" })).toBeInTheDocument();
  expect(document.querySelector("select")).toBeNull();
});

test("UI-10: the Parameters tab: a filter in the toolbar, then the values in a card, keys and values in mono", async () => {
  detail();
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("tab", { name: "Parameters" }));
  expect(screen.getByRole("heading", { level: 3, name: "Parameters" })).toBeInTheDocument();
  expect(screen.getByText("2 set at launch")).toBeInTheDocument();
  const panel = screen.getByRole("region", { name: "Parameters" });
  expect(within(panel).getAllByRole("term").map((t) => t.textContent)).toEqual(["outdir", "depth"]);
  expect(within(panel).getByText("depth")).toHaveClass("sp-mono");
  expect(within(panel).getByText("3")).toHaveClass("sp-mono");
  await userEvent.type(within(screen.getByRole("group", { name: "Parameters tools" })).getByRole("searchbox", { name: "Filter the parameters" }), "depth");
  expect(within(panel).getAllByRole("term").map((t) => t.textContent)).toEqual(["depth"]);
  expect(screen.getByText("1 of 2")).toBeInTheDocument();
});

test("Parameters by the schema's groups: Changed only at first, the defaults behind Show all, the rest in Not in the schema", async () => {
  const schema = {
    definitions: {
      io: { title: "Input/output options", properties: { outdir: { type: "string" }, email: { type: "string" } } },
      align: { title: "Alignment options", properties: { depth: { type: "integer", default: 3 }, aligner: { type: "string", default: "star" } } },
    },
    allOf: [{ $ref: "#/definitions/io" }, { $ref: "#/definitions/align" }],
  };
  const mock = detail({}, { "/api/v1/workflows:inspect": { schema, defaults: {} }, [URL_]: { ...DETAIL, ...run({}), params: { outdir: "results", depth: 3, extra: { a: 1 } } } });
  app(`/runs/${ID}?tab=parameters`);
  const io = await screen.findByRole("region", { name: "Input/output options" });
  expect(fetched(mock).some((u) => u.startsWith("/api/v1/workflows:inspect?location="))).toBe(true);
  const only = screen.getByRole("switch", { name: "Changed only" });
  expect(only).toHaveAttribute("aria-checked", "true");
  expect(within(io).getAllByRole("term").map((t) => t.textContent)).toEqual(["outdir"]);
  expect(within(io).getByText("1 changed")).toBeInTheDocument();
  // depth is set at its default: nothing changed in Alignment options, so it is hidden
  expect(screen.queryByRole("region", { name: "Alignment options" })).toBeNull();
  expect(screen.getByText(/1 group with nothing changed and 3 defaults are hidden/)).toBeInTheDocument();
  // a value the schema does not know
  const other = screen.getByRole("region", { name: "Not in the schema" });
  expect(within(other).getByText("extra").nextElementSibling).toHaveTextContent('{"a":1}');
  await userEvent.click(screen.getByRole("button", { name: "Show all" }));
  expect(only).toHaveAttribute("aria-checked", "false");
  expect(within(io).getAllByRole("term").map((t) => t.textContent)).toEqual(["outdir", "email"]);
  const align = screen.getByRole("region", { name: "Alignment options" });
  const fold = within(align).getByRole("button", { name: /^Alignment options/ });
  expect(fold).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(fold);
  expect(within(align).getAllByRole("term").map((t) => t.textContent)).toEqual(["depth", "aligner"]);
  expect(within(align).getByText("aligner").nextElementSibling).toHaveTextContent("star");
});

test("UI-11: the Logs toolbar: the actions are named icon buttons, Copy copies the log", async () => {
  detail();
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("tab", { name: "Logs" }));
  await screen.findByText(/N E X T F L O W/);
  const tools = screen.getByRole("group", { name: "Engine log tools" });
  for (const name of ["Reload", "Download last 64 KiB", "Copy the engine log", "Wrap lines", "Follow the end"]) {
    expect(within(tools).getByRole("button", { name })).toBeInTheDocument();
  }
  expect(within(tools).getByRole("link", { name: /^Open raw/ })).toBeInTheDocument();
  await userEvent.click(within(tools).getByRole("button", { name: "Copy the engine log" }));
  expect(await navigator.clipboard.readText()).toBe("N E X T F L O W  ~  version 26.10.4\n");
  expect(await screen.findByText("Copied the engine log")).toHaveAttribute("role", "status");
});

test("UI-11: Copy the log without a clipboard says it could not copy", async () => {
  Reflect.deleteProperty(navigator, "clipboard");
  detail();
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("tab", { name: "Logs" }));
  await screen.findByText(/N E X T F L O W/);
  await userEvent.click(within(screen.getByRole("group", { name: "Engine log tools" })).getByRole("button", { name: "Copy the engine log" }));
  expect(await screen.findByText(/^Could not copy the engine log/)).toHaveAttribute("role", "status");
});

test("UI-11: a log not written yet is an empty state, a failed read an error with Retry", async () => {
  let status = 404;
  const mock = detail({}, { [`${URL_}/logs?source=engine`]: () => json(status, { title: "nope" }) });
  app(`/runs/${ID}`);
  await userEvent.click(await screen.findByRole("tab", { name: "Logs" }));
  expect(await screen.findByText("This log is not written yet.")).toBeInTheDocument();
  expect(screen.queryByLabelText("Engine log", { selector: "pre" })).toBeNull();
  status = 500;
  await userEvent.click(screen.getByRole("button", { name: "Reload" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(/The engine log could not be read/);
  const before = fetched(mock).filter((u) => u.endsWith("logs?source=engine")).length;
  await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(fetched(mock).filter((u) => u.endsWith("logs?source=engine")).length).toBe(before + 1));
});

test("D-09: a 409 run-dir-unreachable on the Logs tab names the directory it tried", async () => {
  detail({}, {
    [`${URL_}/logs?source=engine`]: () =>
      json(409, {
        type: "/problems/run-dir-unreachable",
        title: "Run directory not reachable",
        status: 409,
        detail: "Run directory not reachable: /scratch/gone/run_x/launch",
      }),
  });
  app(`/runs/${ID}?tab=logs`);
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(/The engine log could not be read: Run directory not reachable: \/scratch\/gone\/run_x\/launch/);
  expect(document.body.textContent).not.toMatch(/cleaned/i);
});

test("#385: a Snakemake job's wildcards are one column each, sample and every other, and the rule is not repeated in its own table", async () => {
  const job = { id: "tsk_9", process: "align", tag: "cell=C01, chrom=chr1, sample=S1", wildcards: { cell: "C01", chrom: "chr1", sample: "S1" }, name: null, state: "succeeded", stage_id: null, attempt_n: 1, resources: NO_RESOURCES };
  detail(
    { workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/g/wgs", name: "wgs", version: null } },
    { [`${URL_}/tasks`]: { items: [job, { ...job, id: "tsk_10", tag: "cell=C02, chrom=chr2, sample=S1", wildcards: { cell: "C02", chrom: "chr2", sample: "S1" } }], next: null } },
  );
  app(`/runs/${ID}?tab=tasks&process=align`);
  const table = await screen.findByRole("table", { name: "Jobs" });
  const heads = within(table).getAllByRole("columnheader").map((h) => h.textContent);
  // the wildcards in the order they come, then the usual columns; no Rule column for a table of one rule
  expect(heads.slice(0, 4)).toEqual(["cell", "chrom", "sample", "State"]);
  expect(heads).not.toContain("Rule");
  const row = within(table).getAllByRole("row")[1];
  expect(within(row).getAllByRole("cell").slice(0, 3).map((c) => c.textContent)).toEqual(["C01", "chr1", "S1"]);
  expect(within(row).queryByText("align")).toBeNull();
  // the first value opens the job, named whole
  await userEvent.click(within(row).getByRole("button", { name: "Open job align (cell=C01, chrom=chr1, sample=S1)" }));
  expect(await screen.findByRole("region", { name: "align (cell=C01, chrom=chr1, sample=S1), job" })).toBeInTheDocument();
});

test("#385: the Tasks tab of every process has a Process column then the wildcards (a tag from an older server is read as wildcards)", async () => {
  const job = { id: "tsk_9", process: "align", tag: "cell=C01, sample=S1", name: null, state: "succeeded", stage_id: null, attempt_n: 1, resources: NO_RESOURCES };
  detail(
    { workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/g/wgs", name: "wgs", version: null } },
    { [`${URL_}/tasks`]: { items: [job], next: null } },
  );
  app(`/runs/${ID}?tab=tasks`);
  const table = await screen.findByRole("table", { name: "Jobs" });
  expect(within(table).getAllByRole("columnheader").slice(0, 4).map((h) => h.textContent)).toEqual(["Rule", "cell", "sample", "State"]);
  const row = within(table).getAllByRole("row")[1];
  expect(within(row).getAllByRole("cell").slice(0, 3).map((c) => c.textContent)).toEqual(["align", "C01", "S1"]);
});

test("#385: a Nextflow task's tag is its own column; the process is a column only where the table spans processes", async () => {
  detail();
  app(`/runs/${ID}?tab=tasks`);
  const all = await screen.findByRole("table", { name: "Tasks" });
  expect(within(all).getAllByRole("columnheader").slice(0, 3).map((h) => h.textContent)).toEqual(["Process", "Tag", "State"]);
  const open = within(all).getByRole("button", { name: "Open task ALIGN (S01)" });
  expect(open).toHaveTextContent("ALIGN");
  expect(within(within(all).getAllByRole("row")[1]).getAllByRole("cell")[1]).toHaveTextContent("S01");
});

test("#385: filtered to one process, the Tasks table drops the Process column: only the tag identifies a task", async () => {
  detail();
  app(`/runs/${ID}?tab=tasks&process=NFCORE:RNASEQ:ALIGN`);
  const table = await screen.findByRole("table", { name: "Tasks" });
  expect(within(table).getAllByRole("columnheader").slice(0, 2).map((h) => h.textContent)).toEqual(["Tag", "State"]);
  expect(within(table).getByRole("button", { name: "Open task ALIGN (S01)" })).toHaveTextContent("S01");
  expect(within(table).queryByText("ALIGN")).toBeNull();
});

test("#385: a task waiting in the scheduler is Queued, in its own chip, filter and column; Pending is pending only", async () => {
  const waiting = { id: "tsk_2", process: "NFCORE:RNASEQ:ALIGN", tag: "S02", name: "ALIGN (S02)", state: "submitted", stage_id: null, attempt_n: 1, resources: NO_RESOURCES };
  const mock = detail(
    { task_counts: { succeeded: 2, submitted: 4, pending: 3 }, summary: { tasks: { done: 2, total: 9, failed: 0, cached: 0 }, last_failure: null, stage_mode: "quarters" } },
    {
      [`${URL_}/processes`]: { items: [{ process: "NFCORE:RNASEQ:ALIGN", stage_id: null, counts: { succeeded: 2, submitted: 4, pending: 3 }, retries: 0 }] },
      [`${URL_}/tasks`]: { items: [waiting], next: null },
    },
  );
  app(`/runs/${ID}`);
  const header = await runHeader();
  const chips = within(header).getByRole("list", { name: "Tasks by state" });
  expect(within(chips).getByText("4 queued")).toBeInTheDocument();
  expect(within(chips).getByText("3 pending")).toBeInTheDocument();
  // the process rows: the count and the bar, the state word; the selected process shows its figures
  const list = await screen.findByRole("list", { name: "Processes" });
  const row = within(list).getByText("NFCORE:RNASEQ:ALIGN").closest("li")!;
  expect(within(row).getByText("Queued")).toBeInTheDocument();
  expect(within(row).getByText("2 / 9")).toBeInTheDocument();
  const legend = within(screen.getByRole("region", { name: "ALIGN, selected process" })).getByRole("list", { name: "ALIGN tasks by state" });
  expect(within(legend).getByText("queued", { exact: false })).toHaveTextContent("4 queued");
  // the chip opens the Tasks tab on Queued, which asks for `submitted` only
  await userEvent.click(within(chips).getByRole("button", { name: "Show the 4 queued tasks" }));
  const filters = await screen.findByRole("group", { name: "Show tasks" });
  expect(within(filters).getByRole("button", { name: /^Queued\s*4/ })).toHaveAttribute("aria-pressed", "true");
  expect(within(filters).getByRole("button", { name: /^Pending\s*3/ })).toHaveAttribute("aria-pressed", "false");
  await waitFor(() => expect(fetched(mock)).toContain(`${URL_}/tasks?state=submitted&limit=50`));
  expect(within(await screen.findByRole("table", { name: "Tasks" })).getByText("Queued").closest("[data-tone]")).toHaveAttribute("data-tone", "queued");
  await userEvent.click(within(filters).getByRole("button", { name: /^Pending\s*3/ }));
  await waitFor(() => expect(fetched(mock)).toContain(`${URL_}/tasks?state=pending&limit=50`));
});

test("#385: the header says the failed count with the progress, and the table headers say the same thing", async () => {
  detail({
    state: "failed",
    ended_at: "2026-10-31T08:00:00+00:00",
    failure: { class: "tool_error", message: "boom" },
    summary: { tasks: { done: 24, total: 32, failed: 2, cached: 0 }, last_failure: null, stage_mode: "quarters" },
  });
  app(`/runs/${ID}`);
  const header = await runHeader();
  expect(within(header).getByText("24 / 32 tasks")).toBeInTheDocument();
  expect(header.textContent).toContain("24 / 32 tasks · 2 failed");
  expect(header.textContent).not.toContain("2 tasks failed");
  await userEvent.click(await screen.findByRole("tab", { name: "Tasks" }));
  const table = await screen.findByRole("table", { name: "Tasks" });
  expect(table).toHaveAttribute("data-density", "compact");
  // one Resources cell for what each task asked and used (board Proposal-Run-I)
  const heads = within(table).getAllByRole("columnheader").map((h) => h.textContent);
  expect(heads).toEqual(expect.arrayContaining(["State", "Attempt", "Resources"]));
  for (const gone of ["CPUs asked", "Memory asked", "Peak memory", "Time limit", "CPU eff.", "Mem eff."]) expect(heads).not.toContain(gone);
});

test("#385: a long task name is cut by the CSS and shown whole in a tooltip on focus, its label unchanged", async () => {
  detail();
  app(`/runs/${ID}?tab=tasks`);
  const open = await within(await screen.findByRole("table", { name: "Tasks" })).findByRole("button", { name: "Open task ALIGN (S01)" });
  expect(open).toHaveClass("sp-open");
  // as a keyboard focuses it: the tooltip opens on :focus-visible, which jsdom does not follow
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, s: string) {
    return s === ":focus-visible" ? this === document.activeElement : matches.call(this, s);
  });
  try {
    act(() => open.focus());
    expect(await screen.findByRole("tooltip")).toHaveTextContent("ALIGN (S01)");
  } finally {
    vi.restoreAllMocks();
  }
});

test("#353 (#385 round 2): a run where no job ran shows no zero failed or retried chip; once a task exists they show even at zero", async () => {
  detail(
    { state: "failed", task_counts: {}, ended_at: "2026-10-31T08:00:00+00:00", failure: { class: "head_lost", message: "" }, summary: { tasks: { done: 0, total: 0, failed: 0, cached: 0 }, last_failure: null, stage_mode: "quarters" } },
    { [`${URL_}/processes`]: { items: [] } },
  );
  app(`/runs/${ID}`);
  const header = await runHeader();
  expect(within(header).queryByText("0 failed")).toBeNull();
  expect(within(header).queryByText("0 retried")).toBeNull();
});

test("#353 (#385 round 2): with a task in the run, failed and retried show even at zero", async () => {
  detail(
    { task_counts: { running: 1 } },
    { [`${URL_}/processes`]: { items: [{ process: "NFCORE:RNASEQ:ALIGN", stage_id: null, counts: { running: 1 }, retries: 0 }] } },
  );
  app(`/runs/${ID}`);
  const chips = within(await runHeader()).getByRole("list", { name: "Tasks by state" });
  expect(within(chips).getByText("0 failed")).toBeInTheDocument();
  expect(within(chips).getByText("0 retried")).toBeInTheDocument();
});

test("a finished run opens on its Summary, first; Results is the next tab", async () => {
  detail({ state: "succeeded", ended_at: "2026-10-31T08:00:00+00:00", results_dir: "/scratch/rnaseq/results" }, { [`${URL_}/results`]: { path: "", exists: true, entries: [], reports: [], truncated: false } });
  const router = app(`/runs/${ID}`);
  const tabs = await screen.findAllByRole("tab");
  expect(tabs[0]).toHaveAccessibleName("Summary");
  expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  expect(tabs[1]).toHaveAccessibleName("Results");
  await userEvent.click(tabs[1]!);
  expect(await screen.findByRole("region", { name: "Results and reports" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: "Summary" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "summary" }));
  expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
  expect(screen.queryByRole("region", { name: "Results and reports" })).toBeNull();
});

test("T2: a running run has no Results tab and opens on the Summary, with its Results section", async () => {
  detail({ state: "running", results_dir: "/scratch/rnaseq/results" }, { [`${URL_}/results`]: { path: "", exists: false, entries: [], reports: [], truncated: false } });
  app(`/runs/${ID}`);
  expect(await screen.findByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
  expect(screen.queryByRole("tab", { name: "Results" })).toBeNull();
  expect(await screen.findByRole("region", { name: "Results and reports" })).toBeInTheDocument();
});

test("#161: a target run keeps its header while the rules load, fail, then are retried into an empty state", async () => {
  let answers = 0;
  detail(
    {},
    {
      [`${URL_}/processes`]: () =>
        ++answers === 1 ? json(502, { type: "/problems/bad-gateway", title: "The server did not answer", status: 502 }) : json(200, { items: [] }),
      [URL_]: { ...DETAIL, ...run({ workflow: SNAKEMAKE, target: RULE_TARGET, state: "queued" }), stages_note: "This run targets rule qc_report" },
    },
  );
  app(`/runs/${ID}`);
  const header = await runHeader();
  expect(within(header).getByRole("group", { name: "Target: rule qc_report" })).toBeInTheDocument();
  expect(await screen.findByText(/^The rules could not be loaded:/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText(/^No job started\. The steps appear once Snakemake plans the jobs\./)).toBeInTheDocument();
  expect(screen.getByText("This run targets rule qc_report")).toBeInTheDocument();
  expect(screen.queryByRole("list", { name: "Steps to the target" })).toBeNull();
});

test("#282: on the phone a rule target run shows its steps alone, each name opening its rule", async () => {
  viewport(390);
  const rule = (process: string, retries: number) => ({ process, stage_id: null, counts: { succeeded: 1 }, retries, status: "done", is_checkpoint: false, lower_bound: false });
  detail(
    { workflow: SNAKEMAKE, target: RULE_TARGET },
    {
      [`${URL_}/processes`]: { items: [rule("make_reads", 2), rule("qc_report", 0)] },
      [URL_]: { ...DETAIL, ...run({ workflow: SNAKEMAKE, target: RULE_TARGET }) },
    },
  );
  app(`/runs/${ID}`);
  const steps = await screen.findByRole("list", { name: "Steps to the target" });
  expect(screen.queryByRole("list", { name: "Rules" })).toBeNull();
  expect(within(steps).getByText(/2 retried/)).toBeInTheDocument();
  await userEvent.setup().click(within(steps).getByRole("button", { name: "Open rule qc_report" }));
  expect(await screen.findByRole("button", { name: "All rules" })).toBeInTheDocument();
});

test("#195: a rule target run whose pipeline has stages shows the chain in its Stages card", async () => {
  const rule = (process: string, stage_id: string, order: number) => ({ process, stage_id, pipeline_order: order, counts: { succeeded: 1 }, retries: 0, status: "done" });
  const stage = (id: string, position: number) => ({ id, position, name: id, source: "detected", state: "completed", task_counts: { succeeded: 1 } });
  detail(
    { workflow: SNAKEMAKE, target: RULE_TARGET },
    {
      [`${URL_}/stages`]: { items: [stage("reads", 1), stage("report", 2)] },
      [`${URL_}/processes`]: { items: [rule("qc_report", "report", 2), rule("make_reads", "reads", 1), { process: "merge", stage_id: "report", counts: {}, retries: 0, status: "not_needed" }] },
    },
  );
  app(`/runs/${ID}`);
  const card = await screen.findByRole("region", { name: "Stages" });
  const steps = within(card).getByRole("list", { name: "Steps to the target" });
  expect(within(steps).getAllByRole("listitem").map((li) => li.getAttribute("data-target") ?? "")).toEqual(["", "true"]);
  expect(within(within(card).getByRole("list", { name: "Rules outside the target" })).getByText("merge")).toBeInTheDocument();
});

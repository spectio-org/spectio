// Each job's files in the task sheet (P1 Task 32; ui-spec §4.4 note 2026-10-28, Job files; boards
// LiteTaskFiles, MLiteTaskFilesSheet and every panel of LiteTaskFilesStates), read from P1 Task 28's
// routes: the listing names each file with its state, a read returns its last 64 KiB as text.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, app, fetched, json, run, serve, stubStream, viewport } from "../testing";

// The tasks table is a lazy chunk (AG Grid): under CI load it can take longer than findBy's 1 s default.
const LAZY_GRID = { timeout: 5000 };

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const PROCESS = "NFCORE:RNASEQ:SUBREAD_FEATURECOUNTS";
const WORK = "/scratch/amartin/spectio-runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V1W/work/9d/77c2140f5be3a1c96e04d2b88a7f13";
const GIB = 1024 ** 3;
const RESOURCES = { cpus: 6, memory_bytes: 8 * GIB, time_s: 8 * 3600, realtime_s: 360, cpu_percent: 412, peak_rss_bytes: 8 * GIB, source: "trace" };
const TASK = {
  id: "tsk_19",
  process: PROCESS,
  tag: "S19",
  name: "SUBREAD_FEATURECOUNTS (S19)" as string | null,
  state: "failed",
  stage_id: null,
  attempt_n: 2 as number | null,
  resources: RESOURCES,
};
const file = (name: string, kind: string, over: Record<string, unknown> = {}) => ({
  name,
  kind,
  size: 2458,
  mtime: "2026-10-31T08:42:00+00:00",
  state: "present",
  note: null,
  ...over,
});
const NF_FILES = [
  file(".command.sh", "script", { note: "May show values from your parameters or environment." }),
  file(".command.run", "wrapper", { note: "The value of every variable is hidden." }),
  file(".command.out", "stdout", { size: 3250586 }),
  file(".command.err", "stderr", { size: 0 }),
  file(".command.log", "job_log", { note: "May show values from your parameters or environment." }),
  file(".exitcode", "exit", { size: 4 }),
  file(".command.begin", "marker", { size: 0 }),
  file(".command.trace", "trace", { state: "absent", size: null, mtime: null }),
];
const listing = (files: unknown[], n = 2, work_dir: string | null = WORK) => ({ task_id: "tsk_19", attempt: n, work_dir, native_id: "8812477", files });
const FILES = `/api/v1/tasks/tsk_19/attempts`;

function detail(files: Record<string, unknown>, over: Record<string, unknown> = {}, task = TASK) {
  return serve({
    [`${URL_}/processes`]: { items: [{ process: PROCESS, stage_id: null, counts: { failed: 1 }, retries: 1 }] },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: { items: [task], next: null },
    [`${URL_}/logs`]: () => new Response(""),
    [URL_]: { ...DETAIL, ...run({ state: "failed", ...over }), params: {}, failures: [], failures_total: 0 },
    ...files,
  });
}

/** The Tasks tab, then the row's Files button; returns the button and the job's panel (no drawer). */
async function openFiles(name = "Files of SUBREAD_FEATURECOUNTS (S19), attempt 2") {
  app(`/runs/${ID}?tab=tasks`);
  const button = await screen.findByRole("button", { name }, LAZY_GRID);
  await userEvent.click(button);
  const sheet = await screen.findByRole("region", { name: /^SUBREAD_FEATURECOUNTS \(S19\), (task|job)$/ });
  return { button, sheet };
}

const text = (body: string) => () => new Response(body, { headers: { "content-type": "text/plain" } });

test("Files opens the job in the panel on .command.log for a failed attempt, with no dialog", async () => {
  const mock = detail({
    [`${FILES}/2/files/.command.log`]: text("Running\nslurmstepd: error: Detected 1 oom_kill event\n"),
    [`${FILES}/2/files`]: listing(NF_FILES),
  });
  const { sheet } = await openFiles();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(sheet).toHaveFocus();
  const selected = within(sheet).getByRole("tab", { selected: true });
  expect(selected).toHaveTextContent(".command.log");
  const panel = within(sheet).getByRole("tabpanel", { name: ".command.log" });
  expect(await within(panel).findByText(/oom_kill event/)).toBeInTheDocument();
  expect(fetched(mock)).toContain(`${FILES}/2/files/.command.log`);
  expect(within(sheet).getByText(WORK)).toBeInTheDocument();
  expect(within(sheet).getByRole("button", { name: "Copy the work directory" })).toBeInTheDocument();
  expect(within(panel).getByText("May show values from your parameters or environment.")).toBeInTheDocument();
});

test("tabs are buttons with role tab, in the spec's order; More files shows the last two", async () => {
  detail({
    [`${FILES}/2/files/`]: text("x\n"),
    [`${FILES}/2/files`]: listing(NF_FILES),
  });
  const { sheet } = await openFiles();
  const tabs = within(sheet).getAllByRole("tab");
  for (const tab of tabs) expect(tab.tagName).toBe("BUTTON");
  expect(tabs.map((t) => t.textContent)).toEqual([".command.log", ".command.err", ".command.out", ".command.sh", ".command.run", ".exitcode"]);
  await userEvent.click(within(sheet).getByRole("button", { name: "More files" }));
  expect(within(sheet).getAllByRole("tab").map((t) => t.textContent)).toEqual([
    ".command.log", ".command.err", ".command.out", ".command.sh", ".command.run", ".exitcode", ".command.begin", ".command.trace · missing",
  ]);
  // arrow keys move between tabs (ARIA tabs pattern)
  within(sheet).getByRole("tab", { name: ".command.log" }).focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(within(sheet).getByRole("tab", { name: ".command.err" })).toHaveFocus();
  expect(within(sheet).getByRole("tab", { name: ".command.err" })).toHaveAttribute("aria-selected", "true");
});

test("the size line says 'whole file' or 'last 64 KiB of …'; Download says 'Download last 1 MiB' for a larger file", async () => {
  detail({
    [`${FILES}/2/files/`]: text("line\n"),
    [`${FILES}/2/files`]: listing(NF_FILES),
  });
  const { sheet } = await openFiles();
  let panel = within(sheet).getByRole("tabpanel");
  expect(await within(panel).findByText(/^whole file · 2\.4 KiB · written /)).toBeInTheDocument();
  const small = within(panel).getByRole("link", { name: "Download .command.log" });
  expect(small).toHaveTextContent(/^Download$/);
  expect(small).toHaveAttribute("href", `${FILES}/2/files/.command.log?tail=1048576&download=true`);
  await userEvent.click(within(sheet).getByRole("tab", { name: ".command.out" }));
  panel = within(sheet).getByRole("tabpanel");
  expect(await within(panel).findByText(/^last 64 KiB of 3\.1 MiB · written /)).toBeInTheDocument();
  expect(within(panel).getByRole("link", { name: "Download last 1 MiB of .command.out" })).toHaveTextContent("Download last 1 MiB");
});

test("a missing file says why, in words, and its tab label carries the state", async () => {
  const states = [
    file(".command.log", "job_log", { state: "not_yet", size: null, mtime: null }),
    file(".command.err", "stderr", { state: "cleaned", size: null, mtime: null }),
    file(".command.out", "stdout", { state: "absent", size: null, mtime: null }),
    file(".command.sh", "script", { state: "deleted_after_success", size: null, mtime: null }),
  ];
  detail({ [`${FILES}/2/files`]: listing(states) }, {}, { ...TASK, state: "running" });
  const { sheet } = await openFiles();
  expect(within(sheet).getAllByRole("tab").map((t) => t.textContent)).toEqual([
    ".command.log · not yet", ".command.err · gone", ".command.out · missing", ".command.sh · deleted",
  ]);
  const says = async (tab: string, words: string) => {
    await userEvent.click(within(sheet).getByRole("tab", { name: tab }));
    expect(within(within(sheet).getByRole("tabpanel")).getByText(words)).toBeInTheDocument();
  };
  await says(".command.log · not yet", "The job has not written this file yet");
  await says(".command.err · gone", "The work directory was removed");
  await says(".command.out · missing", "The job ended without writing this file");
  await says(".command.sh · deleted", "Deleted by the Snakemake SLURM plugin after the job succeeded");
});

test("a read refused: 415 not text, 410 gone, 503 offline with Retry", async () => {
  let offline = true;
  detail({
    [`${FILES}/2/files/.command.log`]: () => json(415, { title: "Binary file" }),
    [`${FILES}/2/files/.command.err`]: () => json(410, { title: "Cleaned" }),
    [`${FILES}/2/files/.command.out`]: () => (offline ? json(503, { title: "File system not answering" }) : new Response("back\n")),
    [`${FILES}/2/files`]: listing(NF_FILES),
  });
  const { sheet } = await openFiles();
  let panel = within(sheet).getByRole("tabpanel");
  expect(await within(panel).findByText("This file is not text. Download it to open it")).toBeInTheDocument();
  await userEvent.click(within(sheet).getByRole("tab", { name: ".command.err" }));
  panel = within(sheet).getByRole("tabpanel");
  expect(await within(panel).findByText("The work directory was removed")).toBeInTheDocument();
  await userEvent.click(within(sheet).getByRole("tab", { name: ".command.out" }));
  panel = within(sheet).getByRole("tabpanel");
  expect(await within(panel).findByText("Spectio cannot read the cluster's files right now")).toBeInTheDocument();
  offline = false;
  await userEvent.click(within(panel).getByRole("button", { name: "Retry" }));
  expect(await within(within(sheet).getByRole("tabpanel")).findByText("back")).toBeInTheDocument();
});

test("a read that 404s while the listing still says present: Retry reads the file again (CR-P3T32-02)", async () => {
  let gone = true;
  detail({
    [`${FILES}/2/files/.command.log`]: () => (gone ? json(404, { title: "Not found" }) : new Response("here again\n")),
    [`${FILES}/2/files`]: listing(NF_FILES),
  });
  const { sheet } = await openFiles();
  const panel = within(sheet).getByRole("tabpanel");
  expect(await within(panel).findByText("This file is not there now")).toBeInTheDocument();
  gone = false;
  await userEvent.click(within(panel).getByRole("button", { name: "Retry" }));
  expect(await within(within(sheet).getByRole("tabpanel")).findByText("here again")).toBeInTheDocument();
});

test("picking another attempt says 'Loading the files…' until its listing comes (CR-P3T32-03)", async () => {
  let answer: (r: Response) => void = () => undefined;
  detail({
    [`${FILES}/1/files`]: () => new Promise<Response>((resolve) => (answer = resolve)),
    [`${FILES}/2/files/`]: text("second try\n"),
    [`${FILES}/2/files`]: listing([file(".command.log", "job_log")]),
  });
  const { sheet } = await openFiles();
  expect(await within(sheet).findByText("second try")).toBeInTheDocument();
  await userEvent.selectOptions(within(sheet).getByRole("combobox", { name: "Attempt" }), "1");
  expect(within(sheet).getByText("Loading the files…")).toBeInTheDocument();
  expect(within(sheet).queryByText("This attempt has no file to show.")).toBeNull();
  answer(json(200, listing([], 1)));
  expect(await within(sheet).findByText("This attempt has no file to show.")).toBeInTheDocument();
});

test("the listing itself offline: the reason in words and Retry", async () => {
  let offline = true;
  detail({ [`${FILES}/2/files`]: () => (offline ? json(503, { title: "File system not answering" }) : json(200, listing([]))) });
  const { sheet } = await openFiles();
  expect(await within(sheet).findByText("Spectio cannot read the cluster's files right now")).toBeInTheDocument();
  offline = false;
  await userEvent.click(within(sheet).getByRole("button", { name: "Retry" }));
  expect(await within(sheet).findByText("This attempt has no file to show.")).toBeInTheDocument();
});

test("an earlier attempt's files: the Attempt select lists 1 to the last", async () => {
  const mock = detail({
    [`${FILES}/1/files/`]: text("first try\n"),
    [`${FILES}/1/files`]: listing([file(".command.log", "job_log")], 1),
    [`${FILES}/2/files/`]: text("second try\n"),
    [`${FILES}/2/files`]: listing([file(".command.log", "job_log")]),
  });
  const { sheet } = await openFiles();
  expect(await within(sheet).findByText("second try")).toBeInTheDocument();
  await userEvent.selectOptions(within(sheet).getByRole("combobox", { name: "Attempt" }), "1");
  expect(await within(sheet).findByText("first try")).toBeInTheDocument();
  expect(fetched(mock)).toContain(`${FILES}/1/files`);
});

test("the task's facts: last attempt, resources with near limit in words; no note about Tasks 28 and 29", async () => {
  detail({ [`${FILES}/2/files`]: listing([]) });
  const { sheet } = await openFiles();
  const facts = sheet;
  expect(within(facts).getByText("Memory, asked · peak").nextSibling).toHaveTextContent("8.0 GB · 8.0 GB near limit");
  expect(within(facts).getByText("Time limit · duration").nextSibling).toHaveTextContent("8 h · 6 min");
  expect(within(facts).getByText("CPUs · CPU %").nextSibling).toHaveTextContent("6 · 412 %");
  expect(within(facts).getByText("Last attempt").nextSibling).toHaveTextContent("2");
  expect(within(sheet).queryByText(/Tasks 28 and 29/)).toBeNull();
});

test("Snakemake: the launch directory, the SLURM log first, and no job script", async () => {
  const smk = [
    file(".snakemake/slurm_logs/rule_bwa_mem/WGS-07/48731209.log", "slurm_log"),
    file("logs/bwa_mem/WGS-07.log", "rule_log"),
  ];
  const launchDir = "/scratch/amartin/spectio-runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V1W/launch";
  const mock = detail(
    {
      [`${FILES}/2/files/`]: text("[M::mem_process_seqs] Processed\n"),
      [`${FILES}/2/files`]: listing(smk, 2, launchDir),
    },
    { workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/p/wgs", name: "wgs", version: null } },
    { ...TASK, process: "bwa_mem", tag: "sample=WGS-07", name: null },
  );
  app(`/runs/${ID}?tab=tasks`);
  await userEvent.click(await screen.findByRole("button", { name: "Files of bwa_mem (sample=WGS-07), attempt 2" }, LAZY_GRID));
  const sheet = await screen.findByRole("region", { name: "bwa_mem (sample=WGS-07), job" });
  expect(within(sheet).getByText("Launch directory")).toBeInTheDocument();
  expect(within(sheet).getByRole("tab", { selected: true })).toHaveTextContent("SLURM log");
  expect(await within(sheet).findByText(/mem_process_seqs/)).toBeInTheDocument();
  expect(fetched(mock)).toContain(`${FILES}/2/files/.snakemake/slurm_logs/rule_bwa_mem/WGS-07/48731209.log`);
  expect(within(sheet).getByText("Snakemake keeps no job script; the rule's command is in the Snakefile.")).toBeInTheDocument();
  expect(within(sheet).queryByRole("link", { name: "Browse work directory" })).toBeNull(); // FU-P3-85e: Nextflow only
});

test("on the phone the files are a native select labelled File", async () => {
  viewport(390);
  detail({
    [`${FILES}/2/files/`]: text("x\n"),
    [`${FILES}/2/files`]: listing(NF_FILES),
  });
  const { sheet } = await openFiles();
  const select = within(sheet).getByRole("combobox", { name: "File" });
  expect(select).toHaveValue(".command.log");
  expect(within(sheet).queryAllByRole("tab")).toHaveLength(0);
  expect(within(select).getByRole("option", { name: ".command.trace · missing" })).toBeInTheDocument();
});

test("one Resources cell per task: its words for a screen reader, a limit reached as text after the state; unknown values read —", async () => {
  const fresh = { ...TASK, id: "tsk_20", tag: "S20", name: "SUBREAD_FEATURECOUNTS (S20)", state: "pending", attempt_n: null, resources: { ...RESOURCES, realtime_s: null, cpu_percent: null, peak_rss_bytes: null } };
  serve({
    [`${URL_}/processes`]: { items: [{ process: PROCESS, stage_id: null, counts: { failed: 1, pending: 1 }, retries: 1 }] },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: { items: [TASK, fresh], next: null },
    [URL_]: { ...DETAIL, ...run({ state: "running" }), params: {}, failures: [], failures_total: 0 },
  });
  app(`/runs/${ID}?tab=tasks`);
  const table = await screen.findByRole("table", { name: "Tasks" });
  const heads = within(table).getAllByRole("columnheader").map((h) => h.textContent);
  expect(heads).toEqual(["Process", "Tag", "State", "Attempt", "Resources", "Files"]); // memory, CPU and time are one cell, no longer six columns
  const [, failedRow, pendingRow] = within(table).getAllByRole("row");
  const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);
  const failed = cells(failedRow);
  expect(failed[1]).toBe("S19");
  expect(failed[2]).toBe("Failedmemory limit"); // peak = asked: the limit reached is a word after the state
  expect(failed[3]).toBe("2");
  expect(failed[4]).toContain("Memory: peak 8.0 GB of 8.0 GB asked, 100 %, at the limit.");
  expect(failed[4]).toContain("CPU: 69 % used of 6 CPUs.");
  expect(failed[4]).toContain("Duration: 6 min of a 8 h limit");
  expect(failed[5]).toBe("Files");
  const pending = cells(pendingRow);
  expect(pending[2]).toBe("Pending"); // no problem word
  expect(pending[3]).toBe("—"); // no attempt yet
  expect(pending[4]).toContain("No metric was recorded for this task.");
  expect(pending[4]?.replace("No metric was recorded for this task.", "")).toBe("———"); // the three bars read —
  expect(within(pendingRow).getByRole("button", { name: "Files of SUBREAD_FEATURECOUNTS (S20)" })).toBeInTheDocument();
});

test("on the phone each task has one resources line and a full-width Files button", async () => {
  viewport(390);
  detail({ [`${FILES}/2/files`]: listing([]) });
  app(`/runs/${ID}?tab=tasks`);
  const cards = await screen.findByRole("list", { name: "Tasks" });
  expect(within(cards).getByText("attempt 2 · asked 8.0 GB · peak 8.0 GB, near limit · limit 8 h")).toBeInTheDocument();
  await userEvent.click(within(cards).getByRole("button", { name: "Files of SUBREAD_FEATURECOUNTS (S19), attempt 2" }));
  expect(await screen.findByRole("region", { name: "SUBREAD_FEATURECOUNTS (S19), task" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("Outputs tab: a removed temporary output reads 'deleted by Snakemake (temporary)'", async () => {
  const outputs = [
    { path: "counts/S19.tsv", state: "present", protected: true, removed_at: null },
    { path: "sorted/S19.bam", state: "temp_removed", protected: false, removed_at: "2026-10-31T08:50:00+00:00" },
    { path: "segmentation/<TBD>", state: "tbd", protected: false, removed_at: null },
  ];
  detail(
    {
      [`${FILES}/2/files/`]: text("x\n"),
      [`${FILES}/2/files`]: { ...listing([file("logs/S19.log", "rule_log")]), outputs },
    },
    { workflow: { engine: "snakemake", engine_version: "9.5.1", location: "/g/x", name: null, version: null } },
  );
  const { sheet } = await openFiles();
  const tab = within(sheet).getByRole("tab", { name: "Outputs (3)" });
  expect(tab.tagName).toBe("BUTTON");
  await userEvent.click(tab);
  const panel = within(sheet).getByRole("tabpanel");
  const rows = within(panel).getAllByRole("listitem").map((li) => li.firstElementChild?.textContent);
  expect(rows[0]).toBe("counts/S19.tsv · present · write-protected");
  expect(rows[1]).toMatch(/^sorted\/S19\.bam · deleted by Snakemake \(temporary\) · /);
  expect(rows[2]).toBe("segmentation/<TBD> · decided after the checkpoint");
});

test("a Snakemake attempt with no log file opens on its Outputs tab", async () => {
  const outputs = [{ path: "counts/S19.tsv", state: "present", protected: true, removed_at: null }];
  detail(
    { [`${FILES}/2/files`]: { ...listing([]), outputs } },
    { workflow: { engine: "snakemake", engine_version: "9.5.1", location: "/g/x", name: null, version: null } },
  );
  const { sheet } = await openFiles();
  const tab = await within(sheet).findByRole("tab", { name: "Outputs (1)" });
  expect(tab).toHaveAttribute("aria-selected", "true");
  const rows = within(within(sheet).getByRole("tabpanel")).getAllByRole("listitem").map((li) => li.firstElementChild?.textContent);
  expect(rows).toEqual(["counts/S19.tsv · present · write-protected"]);
  expect(within(sheet).queryByText("This attempt has no file to show.")).toBeNull();
});

test("with cleanup = true a cleaned work directory says cleanup removed it", async () => {
  detail(
    { [`${FILES}/2/files`]: listing([file(".command.log", "job_log", { state: "cleaned", size: null, mtime: null })]) },
    { state: "succeeded", engine_settings: { cleanup: true, notemp: null } },
    { ...TASK, state: "succeeded" },
  );
  const { sheet } = await openFiles();
  expect(within(sheet).getByText("This job's work directory was removed by cleanup = true")).toBeInTheDocument();
});

const SNAKEMAKE = { workflow: { engine: "snakemake", engine_version: "9.5.1", location: "/g/x", name: null, version: null } };

test("Outputs: a present output inside the results gets Preview, named after its path; any other output Copy path only (FU-P3-85d)", async () => {
  const outputs = [
    { path: "counts/S19.tsv", state: "present", protected: false, removed_at: null },
    { path: "counts", state: "present", protected: false, removed_at: null },
    { path: "/abs/S19.bam", state: "present", protected: false, removed_at: null },
    { path: "../up/S19.txt", state: "present", protected: false, removed_at: null },
    { path: "sorted/S19.bam", state: "temp_removed", protected: false, removed_at: "2026-10-31T08:50:00+00:00" },
  ];
  detail({ [`${FILES}/2/files`]: { ...listing([]), outputs } }, SNAKEMAKE);
  const { sheet } = await openFiles();
  const panel = await within(sheet).findByRole("tabpanel");
  const preview = within(panel).getByRole("link", { name: "Preview counts/S19.tsv" });
  const url = new URL(preview.getAttribute("href")!, "http://x");
  expect(url.pathname).toBe(`/runs/${ID}/results/file`);
  expect(Object.fromEntries(url.searchParams)).toEqual({ path: "counts/S19.tsv", task: "tsk_19", attempt: "2" });
  expect(getComputedStyle(preview).color).toBe("var(--sp-text-link)"); // FU-P3-104: the app's link style
  // a folder goes through the same page, which sends a folder to the folder page
  expect(within(panel).getByRole("link", { name: "Preview counts" })).toBeInTheDocument();
  expect(within(panel).getAllByRole("link", { name: /^Preview / })).toHaveLength(2);
  for (const path of outputs.map((o) => o.path)) expect(within(panel).getByRole("button", { name: `Copy ${path}` })).toBeInTheDocument();
});

test("the run's URL with &task= and &attempt= reopens the job's panel on that attempt, focus on it (FU-P3-85d)", async () => {
  const mock = detail({
    [`${FILES}/1/files/.command.log`]: text("first try\n"),
    [`${FILES}/1/files`]: listing([file(".command.log", "job_log")], 1),
  });
  const router = app(`/runs/${ID}?task=tsk_19&attempt=1`);
  const sheet = await screen.findByRole("region", { name: "SUBREAD_FEATURECOUNTS (S19), task" });
  expect(await within(sheet).findByRole("combobox", { name: "Attempt" })).toHaveValue("1");
  await waitFor(() => expect(sheet).toHaveFocus());
  expect(await within(sheet).findByText("first try")).toBeInTheDocument();
  expect(fetched(mock)).toContain(`${FILES}/1/files`);
  // the breadcrumb goes back to the process, and the old task and attempt leave the URL
  await userEvent.click(within(sheet).getByRole("button", { name: /^Back to process / }));
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "summary", p: PROCESS }));
});

test("a task the run's listing does not have opens no panel and says so (CR-P3FU85D-01)", async () => {
  detail({ [`${FILES}/2/files`]: listing([]) });
  app(`/runs/${ID}?task=tsk_99&attempt=1`);
  await screen.findByRole("heading", { level: 1 });
  expect(await screen.findByText("This task could not be reopened.")).toHaveAttribute("role", "status");
  expect(screen.queryByRole("region", { name: /, task$/ })).toBeNull();
});

test("a Nextflow attempt with a work directory: Browse work directory beside Copy, to the folder page (FU-P3-85e)", async () => {
  detail({ [`${FILES}/2/files`]: listing(NF_FILES) });
  const { sheet } = await openFiles();
  const browse = await within(sheet).findByRole("link", { name: "Browse work directory" });
  const href = new URL(browse.getAttribute("href")!, "http://x");
  expect(href.pathname).toBe(`/runs/${ID}/workdir`);
  expect(Object.fromEntries(href.searchParams)).toEqual({ task: "tsk_19", attempt: "2" });
  expect(getComputedStyle(browse).color).toBe("var(--sp-text-link)"); // FU-P3-104: the app's link style
  expect(within(sheet).getByRole("button", { name: "Copy the work directory" })).toBeInTheDocument();
});

test("a cleaned work directory: 'The work directory was removed' in place of Browse (FU-P3-85e)", async () => {
  detail({ [`${FILES}/2/files`]: listing([file(".command.log", "job_log", { state: "cleaned", size: null, mtime: null }), file(".exitcode", "exit", { state: "cleaned", size: null, mtime: null })]) });
  const { sheet } = await openFiles();
  const row = await within(sheet).findByText(WORK);
  await waitFor(() => expect(row.parentElement).toHaveTextContent("The work directory was removed"));
  expect(within(sheet).queryByRole("link", { name: "Browse work directory" })).toBeNull();
});

test("no Browse for a run started from a terminal, nor for Snakemake (FU-P3-85e)", async () => {
  detail({ [`${FILES}/2/files`]: listing(NF_FILES) }, { origin: "cli-observed" });
  const { sheet } = await openFiles();
  await within(sheet).findByText(WORK);
  expect(within(sheet).queryByRole("link", { name: "Browse work directory" })).toBeNull();
});

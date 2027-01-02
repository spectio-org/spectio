// The failed run's one banner (P1 Task 32 on Task 29's `failures`; ui-spec §4.4 note 2026-10-28,
// Failure summary; review round 4): the job that failed first, its attempt, job ID, exit code, SLURM
// state and where it came from, memory and time asked and used, the engine's message unchanged, its
// last lines, Show the job and Copy work directory.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, VERSION, app, run, serve, stubStream, viewport } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const GIB = 1024 ** 3;
const WORK = "/scratch/alice/spectio-runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V1W/work/9d/77c2140f";
const SCHEDULER = {
  state: "OUT_OF_MEMORY",
  reason: "Step 0: OutOfMemory",
  state_source: "sacct",
  max_rss_bytes: 2 * GIB,
  req_mem_bytes: 2 * GIB,
  elapsed_s: 4320,
  time_limit_s: 4 * 3600,
  usage_source: "sacct",
  accounting: "available",
};
const FAILURE = {
  task_id: "tsk_1",
  process: "NFCORE:RNASEQ:ALIGN",
  tag: "S00",
  attempt_n: 2,
  native_id: "8812402",
  exit_code: 137,
  message: "Process `ALIGN (S00)` terminated with an error exit status (137)",
  log_tail: "line 1\nslurmstepd: error: Detected 1 oom_kill event in StepId=8812402.batch\n",
  scheduler: SCHEDULER,
  work_dir: WORK,
};

function failed(over: Record<string, unknown> = {}, more: Record<string, unknown> = {}) {
  return serve({
    "/api/v1/version": { ...VERSION, executor: "slurm" },
    [`${URL_}/processes`]: { items: [{ process: "NFCORE:RNASEQ:ALIGN", stage_id: null, counts: { failed: 1, succeeded: 3 }, retries: 1 }] },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: { items: [], next: null },
    [`${URL_}/logs`]: () => new Response(""),
    "/api/v1/tasks/tsk_1/attempts/2/files/": () => new Response("oom\n"),
    "/api/v1/tasks/tsk_1/attempts/2/files": {
      task_id: "tsk_1",
      attempt: 2,
      work_dir: WORK,
      native_id: "8812402",
      files: [{ name: ".command.log", kind: "job_log", size: 4, mtime: null, state: "present", note: null }],
    },
    [URL_]: {
      ...DETAIL,
      ...run({
        state: "failed",
        ended_at: "2026-10-31T08:00:00+00:00",
        failure: { class: "tool_error", message: "", task_id: "tsk_1", attempt_n: 2 },
        summary: { tasks: { done: 3, total: 4, failed: 1, cached: 0 }, last_failure: null, stage_mode: "quarters" },
      }),
      params: {},
      failures: [FAILURE],
      failures_total: 1,
      ...over,
    },
    ...more,
  });
}

const card = async (name = "ALIGN (S00), attempt 2") => screen.findByRole("article", { name });
const fact = (scope: HTMLElement, name: string) => within(scope).getByText(name).nextSibling;

test("failed run: Why it failed shows SLURM state, requested and used memory, last lines", async () => {
  failed();
  app(`/runs/${ID}`);
  const job = await card();
  const why = screen.getByRole("region", { name: "Why it failed" });
  expect(within(why).getByRole("heading", { level: 2 })).toHaveTextContent("Tool error in ALIGN");
  expect(within(why).getByText("OUT_OF_MEMORY")).toBeInTheDocument();
  expect(fact(job, "SLURM job")).toHaveTextContent("8812402");
  expect(fact(job, "Exit code")).toHaveTextContent("137, attempt 2");
  expect(fact(job, "Memory")).toHaveTextContent("2.0 GB of 2.0 GB near limit");
  expect(fact(job, "Time")).toHaveTextContent("1 h 12 min of 4 h");
  expect(within(job).getByText(FAILURE.message)).toBeInTheDocument();
  expect(within(job).getByText("SLURM state: from sacct · Reason: Step 0: OutOfMemory · used: from sacct")).toBeInTheDocument();
  const tail = within(job).getByLabelText("ALIGN (S00), last lines");
  expect(tail).toHaveTextContent(/oom_kill event/);
  expect(within(job).getByRole("button", { name: "Copy the work directory of ALIGN (S00)" })).toBeInTheDocument();
});

test("the run's message, also on the culprit's card, is shown once (CR-P3T32-04)", async () => {
  failed({ failure: { class: "tool_error", message: FAILURE.message, task_id: "tsk_1", attempt_n: 2 } });
  app(`/runs/${ID}`);
  const job = await card();
  const why = screen.getByRole("region", { name: "Why it failed" });
  expect(within(why).getAllByText(FAILURE.message)).toHaveLength(1);
  expect(within(job).getByText(FAILURE.message)).toBeInTheDocument();
});

test("Open the task's log opens the job in the Summary's panel on its job log; the breadcrumb goes back", async () => {
  failed();
  app(`/runs/${ID}`);
  await userEvent.click(within(await card()).getByRole("button", { name: "Open the log of ALIGN (S00)" }));
  const job = await screen.findByRole("region", { name: "ALIGN (S00), task" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(await within(job).findByText("oom")).toBeInTheDocument();
  expect(within(job).getByRole("tab", { selected: true })).toHaveTextContent(".command.log");
  await userEvent.click(within(job).getByRole("button", { name: "Back to process NFCORE:RNASEQ:ALIGN" }));
  expect(await screen.findByRole("region", { name: "ALIGN, selected process" })).toBeInTheDocument();
});

test("Snakemake: the state from the plugin's message, usage unavailable, Copy launch directory", async () => {
  const smk = {
    ...FAILURE,
    process: "bwa_mem",
    tag: "sample=WGS-07",
    message: null,
    work_dir: "/scratch/alice/spectio-runs/x/launch",
    scheduler: { ...SCHEDULER, state_source: "engine_message", max_rss_bytes: null, elapsed_s: null, usage_source: null, accounting: "unavailable" },
  };
  failed({
    workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/p/wgs", name: "wgs", version: null },
    failures: [smk],
  });
  app(`/runs/${ID}`);
  const job = await card("bwa_mem (sample=WGS-07), attempt 2");
  expect(fact(job, "Memory")).toHaveTextContent("2.0 GB asked");
  expect(
    within(job).getByText("SLURM state: from the Snakemake SLURM plugin's message · Reason: Step 0: OutOfMemory · used: SLURM accounting unavailable"),
  ).toBeInTheDocument();
  expect(within(job).getByRole("button", { name: "Copy the launch directory of bwa_mem (sample=WGS-07)" })).toBeInTheDocument();
});

test("sacct still asked: the line says so", async () => {
  failed({ failures: [{ ...FAILURE, scheduler: { ...SCHEDULER, state: null, reason: null, state_source: null, usage_source: null, max_rss_bytes: null, elapsed_s: null, accounting: "pending" } }] });
  app(`/runs/${ID}`);
  expect(within(await card()).getByText("SLURM state: asking sacct · used: asking sacct")).toBeInTheDocument();
});

test("the local executor: a process ID, no SLURM line, used from the Nextflow trace", async () => {
  failed(
    { failures: [{ ...FAILURE, native_id: "4242", scheduler: { ...SCHEDULER, state: null, reason: null, state_source: null, usage_source: "trace", accounting: "unavailable" } }] },
    { "/api/v1/version": VERSION },
  );
  app(`/runs/${ID}`);
  const job = await card();
  expect(fact(job, "Job ID")).toHaveTextContent("4242");
  expect(within(job).queryByText(/SLURM/)).toBeNull();
  expect(within(job).getByText("used: from the Nextflow trace")).toBeInTheDocument();
});

test("more failures than shown: '1 of 12 failed tasks', and the failed tasks are a click away", async () => {
  failed({ failures_total: 12 });
  app(`/runs/${ID}`);
  const why = await screen.findByRole("region", { name: "Why it failed" });
  expect(await within(why).findByText("1 of 12 failed tasks")).toBeInTheDocument();
  expect(within(why).getByRole("button", { name: "See the 12 failed tasks" })).toBeInTheDocument();
});

test("on the phone the banner is one column of label and value rows", async () => {
  viewport(390);
  failed();
  app(`/runs/${ID}`);
  const job = await card();
  expect(fact(job, "Exit code")).toHaveTextContent("137");
  expect(within(job).getByRole("button", { name: "Open the log of ALIGN (S00)" })).toBeInTheDocument();
});

test("a killed Nextflow head is the engine's failure: its message is the title, the job it cut is context", async () => {
  const cut = { ...FAILURE, process: "QC_STATS", tag: "S09", attempt_n: 1, exit_code: null, message: null, stopped_with_head: true };
  failed({
    ...run({
      state: "failed",
      ended_at: "2026-10-31T08:00:00+00:00",
      failure: { class: "engine_fault", message: "Nextflow was killed (exit 137, signal 9): out of memory?", task_id: null, attempt_n: null },
      summary: { tasks: { done: 3, total: 9, failed: 1, cached: 0 }, last_failure: null, stage_mode: "quarters" },
    }),
    failures: [cut],
    failures_total: 1,
  });
  app(`/runs/${ID}`);
  const banner = await screen.findByRole("region", { name: "Why it failed" });
  expect(within(banner).getByRole("heading", { level: 2 })).toHaveTextContent("Nextflow was killed (exit 137, signal 9): out of memory?");
  expect(within(banner).getByText("Running when Nextflow stopped, for context:")).toBeInTheDocument();
  expect(within(banner).queryByText(/failed, and the run stopped/)).toBeNull();
});

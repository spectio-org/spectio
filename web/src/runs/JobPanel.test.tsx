// A job opens at the same level as a process, in the Summary's master-detail (Thomas 2026-12-01: no
// job drawer any more): it replaces the process panel at the right, under a "Process > job"
// breadcrumb, and the URL is ?p=<process>&t=<task id>. Its sections are the drawer's: resources
// asked against used, timings, result, SLURM, files (TaskFiles.test.tsx, P1 Task 32).
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, NO_RESOURCES, app, run, serve, stubStream, viewport } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const ALIGN = "NFCORE:RNASEQ:ALIGN";
const PROCESSES = {
  items: [
    { process: "NFCORE:RNASEQ:FASTQC", stage_id: "st1", counts: { succeeded: 12 }, retries: 0 },
    { process: ALIGN, stage_id: "st2", counts: { succeeded: 2, running: 1, failed: 1, cached: 1 }, retries: 2 },
  ],
};
const STAGES = {
  items: [
    { id: "st1", position: 1, name: "QC", source: "detected", state: "completed", task_counts: { succeeded: 12 } },
    { id: "st2", position: 2, name: "Align", source: "declared", state: "running", task_counts: { succeeded: 2, running: 1, failed: 1, cached: 1 } },
  ],
};
const task = (n: number, state = "succeeded") => ({
  id: `tsk_${n}`,
  process: ALIGN,
  tag: `S0${n}`,
  name: null, // the server keeps a name only for an untagged task (inbox #77)
  state,
  stage_id: "st2",
  attempt_n: 1,
  resources: NO_RESOURCES,
});

function detail(over: Record<string, unknown> = {}, more: Record<string, unknown> = {}) {
  return serve({
    [`${URL_}/processes`]: PROCESSES,
    [`${URL_}/stages`]: STAGES,
    [`${URL_}/tasks?process=${encodeURIComponent(ALIGN)}&limit=50&cursor=c2`]: { items: [task(3, "failed")], next: null },
    [`${URL_}/tasks?process=${encodeURIComponent(ALIGN)}`]: { items: [task(1), task(2, "running")], next: "c2" },
    [`${URL_}/tasks`]: { items: [task(1), task(2, "running")], next: null },
    [`${URL_}/logs`]: () => new Response(""),
    [URL_]: { ...DETAIL, ...run(over), params: {} },
    "/api/v1/tasks/": { task_id: "tsk_1", attempt: 1, work_dir: null, native_id: null, files: [] },
    ...more,
  });
}

/** The stages table; Align is open, since it runs. */
const alignList = async () => screen.findByRole("table", { name: "Stages" });
/** A row shows its process at the right, with its running tasks as rows. */
const alignPanel = async () => {
  await userEvent.click(await within(await alignList()).findByRole("button", { name: `Show process ${ALIGN}` }));
  return screen.findByRole("region", { name: "ALIGN, selected process" });
};

test("a task row of the process panel opens the job in the same panel: its facts and its files, no dialog", async () => {
  const router = (detail(), app(`/runs/${ID}`));
  const panel = await alignPanel();
  await userEvent.click(await within(panel).findByRole("button", { name: "Open task ALIGN (S02)" }));
  const job = await screen.findByRole("region", { name: "ALIGN (S02), task" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(job).toHaveFocus();
  expect(router.state.location.search).toEqual({ tab: "summary", p: ALIGN, t: "tsk_2" });
  expect(within(job).getByText("tsk_2")).toBeInTheDocument();
  // the head holds the rule, the state (icon and word) and the ID; the sections do not repeat them
  const head = job.querySelector(".sp-job-head") as HTMLElement;
  expect(within(head).getByRole("heading", { level: 3, name: "ALIGN (S02)" })).toBeInTheDocument();
  expect(within(head).getByText("Running")).toBeInTheDocument();
  expect(within(job).getAllByText("Running")).toHaveLength(1);
  expect(within(job).queryByText("State", { selector: "dt" })).toBeNull();
  expect(within(job).getByText("Stage 2 · Align")).toBeInTheDocument();
  expect(within(job).getByRole("heading", { name: "Resources" })).toBeInTheDocument();
  expect(within(job).getByText("Time limit · duration")).toBeInTheDocument();
  expect(within(job).getByRole("heading", { name: "Files" })).toBeInTheDocument();
  expect(await within(job).findByText("This attempt has no file to show.")).toBeInTheDocument();
  expect(within(job).queryByRole("note")).toBeNull();
  // the breadcrumb, and the facts' process link, go back to the process
  await userEvent.click(within(job).getByRole("button", { name: `Back to process ${ALIGN}` }));
  expect(await screen.findByRole("region", { name: "ALIGN, selected process" })).toHaveFocus();
  expect(router.state.location.search).toEqual({ tab: "summary", p: ALIGN });
});

test("a task row in the Tasks tab opens the job in the Tasks tab, not the Summary; Snakemake words", async () => {
  detail({ workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/p/smk", name: "smk", version: null } });
  const router = app(`/runs/${ID}?tab=tasks`);
  const table = await screen.findByRole("table", { name: "Jobs" });
  await userEvent.click(await within(table).findByRole("button", { name: "Open job ALIGN (S01)" }));
  const job = await screen.findByRole("region", { name: "ALIGN (S01), job" });
  expect(screen.queryByRole("dialog")).toBeNull();
  // the tab stays: Jobs can show a job
  expect(router.state.location.search).toEqual({ tab: "tasks", t: "tsk_1" });
  expect(screen.getByRole("tab", { name: "Jobs" })).toHaveAttribute("aria-selected", "true");
  expect(await within(job).findByText("Snakemake keeps no job script; the rule's command is in the Snakefile.")).toBeInTheDocument();
  expect(within(job).queryByRole("note")).toBeNull();
  // All jobs goes back to the list
  await userEvent.click(screen.getByRole("button", { name: "All jobs" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "tasks" }));
  expect(await screen.findByRole("table", { name: "Jobs" })).toBeInTheDocument();
  // the job's rule link, in the Jobs tab, shows that rule's jobs there
  await userEvent.click(await within(await screen.findByRole("table", { name: "Jobs" })).findByRole("button", { name: "Open job ALIGN (S01)" }));
  await userEvent.click(within(await screen.findByRole("region", { name: "ALIGN (S01), job" })).getByRole("button", { name: `Open rule ${ALIGN}` }));
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "tasks", process: ALIGN }));
});

test("a job opened in the Summary stays in the Summary's panel", async () => {
  detail();
  const router = app(`/runs/${ID}?tab=summary`);
  await userEvent.click(await within(await alignList()).findByRole("button", { name: `Show process ${ALIGN}` }));
  const panel = await screen.findByRole("region", { name: "ALIGN, selected process" });
  await userEvent.click(await within(panel).findByRole("button", { name: "Open task ALIGN (S02)" }));
  await screen.findByRole("region", { name: "ALIGN (S02), task" });
  expect(router.state.location.search).toEqual({ tab: "summary", p: ALIGN, t: "tsk_2" });
});

test("the Files button of a Tasks row opens the same job panel", async () => {
  detail();
  app(`/runs/${ID}?tab=tasks`);
  await userEvent.click(await screen.findByRole("button", { name: "Files of ALIGN (S02), attempt 1" }));
  expect(await screen.findByRole("region", { name: "ALIGN (S02), task" })).toBeInTheDocument();
});

test("the URL ?tab=tasks&process= opens the Tasks tab on that process; changing it keeps the URL", async () => {
  detail();
  const router = app(`/runs/${ID}?tab=tasks&process=${encodeURIComponent(ALIGN)}`);
  const select = await screen.findByRole("textbox", { name: "Process" });
  expect((select as HTMLInputElement).value).toMatch(/^ALIGN \(/);
  Element.prototype.scrollIntoView = () => {}; // jsdom has none; the Select scrolls to its option
  await userEvent.click(select);
  await userEvent.click(await screen.findByRole("option", { name: /^All processes/ }));
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "tasks" }));
});

test("the old &task=&attempt= link (back from a Preview) opens that job in the panel, even on a finished run", async () => {
  detail({ state: "succeeded", ended_at: "2026-10-31T09:00:00+00:00" });
  app(`/runs/${ID}?task=tsk_2&attempt=1`);
  expect(await screen.findByRole("region", { name: "ALIGN (S02), task" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("on the phone a chosen process or a job opens in a sheet over the table", async () => {
  viewport(390);
  detail();
  app(`/runs/${ID}`);
  const table = await alignList();
  await userEvent.click(within(table).getByRole("button", { name: `Show process ${ALIGN}` }));
  const sheet = await screen.findByRole("dialog");
  const panel = within(sheet).getByRole("region", { name: "ALIGN, selected process" });
  await userEvent.click(await within(panel).findByRole("button", { name: "Open task ALIGN (S02)" }));
  expect(await screen.findByRole("region", { name: "ALIGN (S02), task" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: `Back to process ${ALIGN}` }));
  await screen.findByRole("region", { name: "ALIGN, selected process" });
  await userEvent.click(screen.getByRole("button", { name: "Close the details" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("table", { name: "Stages" })).toBeInTheDocument();
});

test("#385: a Snakemake job's head has the rule as its title and one labelled badge per wildcard", async () => {
  const job = { ...task(1), process: "align", tag: "cell=C01, sample=S1" };
  detail(
    { workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/p/smk", name: "smk", version: null } },
    { [`${URL_}/tasks`]: { items: [job], next: null } },
  );
  app(`/runs/${ID}?tab=tasks`);
  await userEvent.click(await screen.findByRole("button", { name: "Open job align (cell=C01, sample=S1)" }));
  const panel = await screen.findByRole("region", { name: "align (cell=C01, sample=S1), job" });
  const head = panel.querySelector(".sp-job-head") as HTMLElement;
  expect(within(head).getByText("align")).toBeInTheDocument();
  const parts = within(head).getByRole("list", { name: "Wildcards" });
  expect(within(parts).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["cell: C01", "sample: S1"]);
  expect(within(panel).queryByText("Tag", { selector: "dt" })).toBeNull();
});

test("#385: a Nextflow task's head shows the tag as one badge", async () => {
  detail();
  app(`/runs/${ID}?tab=tasks`);
  await userEvent.click(await screen.findByRole("button", { name: "Open task ALIGN (S02)" }));
  const panel = await screen.findByRole("region", { name: "ALIGN (S02), task" });
  const head = panel.querySelector(".sp-job-head") as HTMLElement;
  expect(within(within(head).getByRole("list", { name: "Tag" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["S02"]);
});

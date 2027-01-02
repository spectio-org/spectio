// UI-09: the run header's actions (ui-spec §12.4, §12.5, §12.7, §4.11): one primary chosen by the
// run's state, the rest in a "More actions" menu with Delete… last, the Copy items in that menu,
// the primary in the pinned bar on the phone, and Facts folded on every tab but Summary.
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, app, json, run, serve, stubStream, viewport } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());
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
const ENDED = { ended_at: "2026-10-31T08:00:00+00:00", head: { session: `spectio-${ID}`, node: "login1", alive: false, exit_code: 1, checked: true } };

function detail(over: Record<string, unknown>) {
  const body = {
    ...DETAIL,
    ...run({ name: "wgs-cohort-12", params: { outdir: "results" }, ...over }),
    actions: { resume: { allowed: over.state === "failed", reason: null } },
    command: { argv: ["nextflow", "run", "/g/p"], text: "nextflow run /g/p" },
  };
  serve({
    [`${URL_}/processes`]: { items: [] },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/logs`]: () => new Response(""),
    [`${URL_}/results`]: { root: "/g/out", path: "", exists: false, entries: [], truncated: false, reports: [] },
    "/api/v1/runs:delete": () => json(200, { deleted: [ID], directories: [] }),
    [URL_]: (_url: URL, init?: RequestInit) => json(200, init?.method === "PATCH" ? { ...body, pinned: true } : body),
  });
}

const header = async () => (await screen.findByRole("heading", { level: 1 })).closest("header")!;
/** The header's own actions, outside the menu: the primary and More actions. */
const actions = async () => {
  const head = await header();
  await within(head).findByRole("button", { name: "More actions" });
  return [...head.querySelectorAll<HTMLElement>(".sp-run-actions a, .sp-run-actions button")].map((b) => b.getAttribute("aria-label") ?? b.textContent);
};
const openMenu = async () => {
  await userEvent.click(within(await header()).getByRole("button", { name: "More actions" }));
  return screen.findByRole("menu");
};
const itemNames = (menu: HTMLElement) => within(menu).getAllByRole("menuitem").map((i) => i.textContent);

test.each([
  { state: "running", primary: "Cancel run" },
  { state: "failed", primary: "Resume" },
  { state: "cancelled", primary: "Resume" },
  { state: "succeeded", primary: "Copy to a new launch" },
])("a $state run shows one primary, $primary, then More actions", async ({ state, primary }) => {
  detail(state === "running" ? { state } : { state, ...ENDED });
  app(`/runs/${ID}`);
  expect(await actions()).toEqual(["More actions", primary]);
});

test("a run started from a terminal has no primary, only More actions", async () => {
  detail({ state: "failed", origin: "cli-observed", ...ENDED });
  app(`/runs/${ID}`);
  expect(await actions()).toEqual(["More actions"]);
});

test("More actions holds the other actions, the Copy items, and Delete… last after a divider", async () => {
  detail({ state: "failed", ...ENDED });
  app(`/runs/${ID}`);
  const more = within(await header()).getByRole("button", { name: "More actions" });
  expect(more).toHaveAttribute("aria-haspopup", "menu");
  const menu = await openMenu();
  expect(itemNames(menu)).toEqual([
    "Copy to a new launch",
    "Pin",
    "Copy command",
    "Copy config (params.json)",
    "Copy run directory",
    "Copy run ID",
    "Delete…",
  ]);
  const items = within(menu).getAllByRole("menuitem");
  expect(items.at(-1)!.previousElementSibling).toHaveClass("mantine-Menu-divider");
  expect(items.at(-1)).toHaveClass("sp-menu-danger");
  expect(items[0]).toHaveAttribute("href", `/launch?from=${ID}`);
});

test("a running run's menu has Pin and Copy, and no Delete…", async () => {
  detail({ state: "running" });
  app(`/runs/${ID}`);
  const menu = await openMenu();
  expect(itemNames(menu)).toEqual(["Pin", "Copy command", "Copy config (params.json)", "Copy run directory", "Copy run ID"]);
});

test("every item is reachable by keyboard; Escape closes and returns to More actions", async () => {
  detail({ state: "succeeded", ...ENDED });
  app(`/runs/${ID}`);
  const more = within(await header()).getByRole("button", { name: "More actions" });
  more.focus();
  await userEvent.keyboard("{Enter}");
  const menu = await screen.findByRole("menu");
  const items = within(menu).getAllByRole("menuitem");
  await userEvent.keyboard("{ArrowDown}");
  const seen = [document.activeElement];
  for (let i = 1; i < items.length; i++) {
    await userEvent.keyboard("{ArrowDown}");
    seen.push(document.activeElement);
  }
  expect(seen).toEqual(items);
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  await waitFor(() => expect(more).toHaveFocus());
});

test("a Copy item copies, closes the menu and says so in the header's status", async () => {
  detail({ state: "succeeded", ...ENDED });
  app(`/runs/${ID}`);
  const menu = await openMenu();
  await userEvent.click(within(menu).getByRole("menuitem", { name: "Copy run ID" }));
  expect(await navigator.clipboard.readText()).toBe(ID);
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(within(await header()).getByText("Copied the run ID")).toHaveAttribute("role", "status");
});

test("Pin in the menu pins the run; the next opening says Unpin", async () => {
  detail({ state: "succeeded", ...ENDED });
  app(`/runs/${ID}`);
  await userEvent.click(within(await openMenu()).getByRole("menuitem", { name: "Pin" }));
  expect(await within(await openMenu()).findByRole("menuitem", { name: "Unpin" })).toBeInTheDocument();
});

test("Delete… in the menu opens its dialog, and Cancel returns focus to More actions", async () => {
  detail({ state: "succeeded", ...ENDED });
  app(`/runs/${ID}`);
  await userEvent.click(within(await openMenu()).getByRole("menuitem", { name: "Delete…" }));
  const dialog = await screen.findByRole("dialog", { name: "Delete 1 run?" });
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(screen.getByRole("button", { name: "More actions" })).toHaveFocus());
});

test("on the phone the primary sits in the pinned action bar, More actions stays in the header", async () => {
  viewport(390);
  detail({ state: "failed", ...ENDED });
  app(`/runs/${ID}`);
  // the why card offers a Resume too; the header's own one is the pinned bar's
  const resumes = await screen.findAllByRole("button", { name: "Resume" });
  expect(resumes.find((b) => b.closest(".sp-run-bar"))).toBeDefined();
  expect(screen.getByRole("button", { name: "More actions" }).closest(".sp-run-bar")).toBeNull();
});

test("Facts are folded at the bottom of the Summary, open on a click, and are on no other tab", async () => {
  detail({ state: "succeeded", ...ENDED });
  app(`/runs/${ID}?tab=tasks`);
  await header();
  expect(screen.queryByRole("region", { name: "Facts" })).toBeNull();
  await userEvent.click(screen.getByRole("tab", { name: "Summary" }));
  const facts = within(await screen.findByRole("region", { name: "Facts" })).getByRole("button", { name: /^Facts/ });
  expect(facts).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(facts);
  expect(facts).toHaveAttribute("aria-expanded", "true");
});

test("a run that failed before any task: no stages table, its message, Facts open, Copy to a new launch first and Resume kept", async () => {
  detail({
    state: "failed",
    ...ENDED,
    failure: { class: "input_check", message: "The file samplesheet.csv does not exist", task_id: null, attempt_n: null },
    summary: { tasks: { done: 0, total: 0, failed: 0, cached: 0 }, last_failure: null, stage_mode: "quarters" },
    task_counts: {},
  });
  app(`/runs/${ID}`);
  const why = await screen.findByRole("region", { name: "Why it failed" });
  expect(within(why).getByRole("heading", { level: 2 })).toHaveTextContent("The file samplesheet.csv does not exist");
  expect(within(why).getByRole("button", { name: "See the parameters" })).toBeInTheDocument();
  expect(within(why).getByRole("button", { name: "Resume" })).toBeInTheDocument();
  expect(within(await header()).getByRole("link", { name: "Copy to a new launch" })).toBeInTheDocument();
  expect(within(await header()).queryByRole("button", { name: "Resume" })).toBeNull();
  expect(within(await screen.findByRole("region", { name: "Facts" })).getByRole("button", { name: /^Facts/ })).toHaveAttribute("aria-expanded", "true");
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByRole("region", { name: /^(Stages|Processes)$/ })).toBeNull();
});

test("#161: a failed run's Facts start collapsed, without their Failure row", async () => {
  detail({
    state: "failed",
    ...ENDED,
    failure: { class: "tool_error", message: "KeyError 'sample_sheet'", task_id: null, attempt_n: 1 },
    summary: { tasks: { done: 24, total: 32, failed: 2, cached: 0 }, last_failure: null, stage_mode: "quarters" },
  });
  app(`/runs/${ID}`);
  const region = await screen.findByRole("region", { name: "Facts" });
  const facts = within(region).getByRole("button", { name: /^Facts/ });
  expect(facts.tagName).toBe("BUTTON"); // expandable by keyboard
  expect(facts).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(facts);
  expect(facts).toHaveAttribute("aria-expanded", "true");
  const dl = region.querySelector(".sp-facts")!;
  expect(dl).not.toBeNull();
  expect(within(dl as HTMLElement).queryByText("Failure")).toBeNull();
  // the failure is said in the why card instead, never in the header
  expect(within(await header()).queryByText(/KeyError/)).toBeNull();
});

/** A stand-in for IntersectionObserver that the test drives: `scrollPast(true)` is the name row out of view. */
function watchScroll() {
  const watchers: ((entries: unknown[]) => void)[] = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: unknown[]) => void) {
        watchers.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
  return (past: boolean) =>
    act(() => watchers.forEach((w) => w([{ isIntersecting: !past, boundingClientRect: { top: past ? -300 : 40 } }])));
}

test("once the full header has scrolled away, a compact band sticks with the name, state, progress and the primary action", async () => {
  const scrollPast = watchScroll();
  detail({ summary: { tasks: { done: 10, total: 54, failed: 0, cached: 0 }, last_failure: null, stage_mode: "quarters" } });
  app(`/runs/${ID}`);
  await header();
  expect(screen.queryByRole("group", { name: "Run, compact" })).toBeNull();
  scrollPast(true);
  const band = await screen.findByRole("group", { name: "Run, compact" });
  expect(within(band).getByText("wgs-cohort-12")).toBeInTheDocument();
  expect(within(band).getByText("Running")).toBeInTheDocument();
  expect(within(band).getByText(/10 \/ 54 tasks/)).toBeInTheDocument();
  expect(within(band).getByRole("button", { name: "Cancel run" })).toBeInTheDocument();
  // back at the top, the band goes and the full header is the only one
  scrollPast(false);
  await waitFor(() => expect(screen.queryByRole("group", { name: "Run, compact" })).toBeNull());
});

test("the Facts are label and value rows in their own grid, with no row for a fact that has no value yet", async () => {
  detail({ state: "queued", started_at: null, head: null });
  app(`/runs/${ID}`);
  const region = await screen.findByRole("region", { name: "Facts" });
  const facts = within(region).getByRole("button", { name: /^Facts/ });
  if (facts.getAttribute("aria-expanded") !== "true") await userEvent.click(facts);
  const list = region.querySelector(".sp-run-facts") as HTMLElement;
  const terms = within(list).getAllByRole("term").map((t) => t.textContent);
  expect(terms).toEqual(expect.arrayContaining(["Pipeline", "Head"]));
  for (const empty of ["Started", "Ended", "Duration", "Head session", "Exit code"]) expect(terms).not.toContain(empty);
  for (const value of within(list).getAllByRole("definition")) expect(value.textContent).not.toBe("");
});

test("a started run with no task names the step its head is on", async () => {
  detail({ state: "running", preparing_step: "Listing images" });
  app(`/runs/${ID}`);
  expect(within(await header()).getByText("Listing images")).toBeInTheDocument();
});

test("on the phone the incomplete run's bar has its done count and the other states under it", async () => {
  viewport(390);
  detail({ state: "failed", ...ENDED, summary: { tasks: { done: 29, total: 32, failed: 1, cached: 0 }, last_failure: null, stage_mode: "quarters" }, task_counts: { succeeded: 29, failed: 1, not_scheduled: 2 } });
  app(`/runs/${ID}`);
  const line = (await screen.findByRole("list", { name: "Tasks by state" })).closest(".sp-run-progress")!;
  expect(line).toHaveTextContent("29 / 32 tasks done");
  expect(line).toHaveTextContent("1 failed");
  expect(line).toHaveTextContent("2 not scheduled");
});

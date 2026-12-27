// The links to other tools (api §7): the run page's Data trail panel and the runs list's two columns.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LinkRole, RunLinks } from "../api";
import { DETAIL, app, json, run, serve, stubStream } from "../testing";

beforeEach(stubStream);
beforeEach(() => window.localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const group = (over: Partial<RunLinks>): RunLinks => ({ source: "labid", source_name: "LabID", type: "dataset", type_name: "datasets", role: "input", count: 5, url: null, ...over });
const INPUTS = group({});
const RECORD = group({ type: "run", type_name: "run record", role: "record", count: 1, url: "https://labid.example/r/9" });
const BOARD = group({ source: "depictio", source_name: "depictio", type: "dashboard", type_name: "dashboard", role: "result", count: 1, url: "https://depictio.example/b/1" });
const ref = (ref: string, role: LinkRole | null, name: string | null, url: string | null) => ({ ref, role, name, url });
const REFS = [
  ref("depictio:dashboard/b1", "result", "QC", "https://depictio.example/b/1"),
  ...[10, 2, 3, 4, 1].map((n) => ref(`labid:dataset/${n}`, "input", `S${String(n).padStart(2, "0")}`, n === 2 ? null : `https://labid.example/d/${n}`)),
  ref("labid:run/9", "record", null, "https://labid.example/r/9"),
];

function detail(over: Record<string, unknown>) {
  const url = `/api/v1/runs/${ID}`;
  serve({
    [`${url}/processes`]: { items: [] },
    [`${url}/stages`]: { items: [] },
    [`${url}/logs`]: () => new Response(""),
    [`${url}/results`]: { root: "/g/out", path: "", exists: false, entries: [], truncated: false, reports: [] },
    [url]: { ...DETAIL, ...run({ name: "liver-7" }), ...over },
  });
  app(`/runs/${ID}`);
}

test("the panel is a chain: inputs, this run, results, each record opening in its tool", async () => {
  detail({ links: [BOARD, { ...BOARD, type: "project", type_name: "project" }, INPUTS, RECORD], external_refs: REFS });
  const panel = await screen.findByRole("region", { name: "Data trail" });
  const steps = within(panel).getAllByRole("listitem").map((li) => li.textContent?.trim());
  expect(steps).toEqual(["From LabID5 datasetsS01S02S03+2 more", "This runliver-7Run recordin LabID", "In depictio1 dashboardQC1 project"]);
  expect(panel.querySelectorAll('img[data-source="labid"]')).toHaveLength(2);
  expect(panel.querySelectorAll('img[data-source="depictio"]')).toHaveLength(1);
  const link = within(panel).getByRole("link", { name: "S01 in LabID (new tab)" });
  expect(link).toHaveAttribute("href", "https://labid.example/d/1");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  expect(within(panel).queryByRole("link", { name: /S02/ })).toBeNull(); // no address: plain text
  expect(within(panel).getByText("S02")).toBeInTheDocument();
  expect(within(panel).getByRole("link", { name: "Run record in LabID (new tab)" })).toBeInTheDocument(); // no name: the word for it
  expect(within(panel).getByRole("link", { name: "QC in depictio (new tab)" })).toBeInTheDocument();
});

test("the records past the third are in a list one can search", async () => {
  detail({ links: [INPUTS], external_refs: REFS });
  const more = await screen.findByRole("button", { name: "Show all 5 datasets" });
  expect(more).toHaveTextContent("+2 more");
  await userEvent.click(more);
  const list = await screen.findByRole("dialog");
  expect(within(list).getAllByRole("listitem")).toHaveLength(5);
  await userEvent.type(within(list).getByRole("searchbox", { name: "Search 5 datasets" }), "s04");
  expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["S04"]);
});

test("folded, the panel stays folded at the next visit", async () => {
  detail({ links: [INPUTS], external_refs: REFS });
  await userEvent.click(await screen.findByRole("button", { name: "Data trail" }));
  expect(screen.getByRole("button", { name: "Data trail" })).toHaveAttribute("aria-expanded", "false");
  expect(window.localStorage.getItem("spectio-open:run:data-trail")).toBe("0");
});

test.each([{ links: [], external_refs: [] }, { links: undefined, external_refs: undefined }])("no link, no panel: %j", async (over) => {
  detail(over);
  await screen.findByRole("heading", { level: 1 });
  expect(screen.queryByRole("region", { name: "Data trail" })).toBeNull();
});

test("a succeeded run is sent on a click, and the panel follows the send", async () => {
  const url = `/api/v1/runs/${ID}`;
  const body = (depictio: unknown, over = {}) => ({ ...DETAIL, ...run({ name: "liver-7", state: "succeeded" }), links: [], external_refs: [], depictio, ...over });
  const post = vi.fn(() => Promise.resolve(json(202, body({ state: "sending", detail: null }))));
  serve({
    [`${url}/processes`]: { items: [] },
    [`${url}/stages`]: { items: [] },
    [`${url}/logs`]: () => new Response(""),
    [`${url}/results`]: { root: "/g/out", path: "", exists: false, entries: [], truncated: false, reports: [] },
    [`${url}:depictio`]: post,
    [url]: body({ state: "failed", detail: "S3 check failed" }),
  });
  app(`/runs/${ID}`);
  const panel = await screen.findByRole("region", { name: "Data trail" });
  expect(within(panel).getByRole("alert")).toHaveTextContent("Not sent: S3 check failed");
  await userEvent.click(within(panel).getByRole("button", { name: "Try again" }));
  expect(post).toHaveBeenCalledTimes(1);
  expect(await within(panel).findByRole("status")).toHaveTextContent("Making the dashboard");
  expect(within(panel).queryByRole("button", { name: /dashboard|again/ })).toBeNull();
});

test.each([
  ["running", "Ready to send when the run succeeds"],
  ["failed", "The run did not succeed: nothing to send"],
] as const)("a linked run that is %s says when its results can be sent", async (state, words) => {
  detail({ ...run({ state }), id: ID, links: [INPUTS], external_refs: REFS, depictio: { state: "not-ready", detail: null } });
  expect(within(await screen.findByRole("region", { name: "Data trail" })).getByText(words)).toBeInTheDocument();
});

const list = async (items: unknown[]) => {
  serve({ "/api/v1/runs:summary": { total: items.length, groups: [] }, "/api/v1/runs": { items, next: null } });
  app("/runs");
  return screen.findByRole("grid", { name: "Runs" });
};
const headers = (table: HTMLElement) => within(table).getAllByRole("columnheader").map((h) => h.textContent?.trim());

test("two columns, each with the tool's mark and name; columns saved before they exist show them once", async () => {
  window.localStorage.setItem("spectio.runs.columns.v1", JSON.stringify(["name", "state"]));
  const table = await list([run({ links: [BOARD, INPUTS, RECORD] }), run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V1X", name: "other", links: [] })]);
  // Where is a later column too, offered once; the pin and the actions are always there
  await waitFor(() => expect(headers(table)).toEqual(["", "Pinned", "Run", "State", "Data from", "Results in", "Where", "Open or copy", "Cancel or delete"]));
  const from = await within(table).findByRole("link", { name: /^5 datasets from LabID, / });
  expect(from).toHaveAttribute("href", `/runs/${ID}`);
  expect(from.closest(".sp-trail-cell")).toHaveTextContent("5 datasetsLabID");
  expect(within(table).getByRole("link", { name: /^Dashboard of .* in depictio \(new tab\)$/ })).toHaveAttribute("href", "https://depictio.example/b/1");
  expect(within(table).getAllByText("—")).toHaveLength(4); // the other run's two ends, and Where on both
});

test("a source with no mark of its own has its name; a column no run needs is left out", async () => {
  const table = await list([run({ links: [group({ source: "scenes", source_name: "Scene archive", type: "scene", type_name: "scenes", count: 2 }), INPUTS] })]);
  await waitFor(() => expect(headers(table)).toContain("Data from"));
  expect(headers(table)).not.toContain("Results in");
  const cell = (await within(table).findByRole("link", { name: /^2 scenes from Scene archive, / })).closest(".sp-trail-cell")!;
  expect(cell).toHaveTextContent("2 scenesScene archive +1 more");
  expect(cell.querySelector("img")).toBeNull();
});

test("no link, no column", async () => {
  const names = headers(await list([run({ links: [] })]));
  expect(names).not.toContain("Data from");
  expect(names).not.toContain("Results in");
});

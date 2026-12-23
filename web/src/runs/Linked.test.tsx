// The links to other tools (api §7): the run page's Linked panel and the runs list's column.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LinkRole, RunLinks } from "../api";
import { DETAIL, app, run, serve, stubStream } from "../testing";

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
  detail({ links: [BOARD, INPUTS, RECORD], external_refs: REFS });
  const panel = await screen.findByRole("region", { name: "Linked" });
  const steps = within(panel).getAllByRole("listitem").map((li) => li.textContent);
  expect(steps.map((s) => s?.trim().split(/(?<=Inputs|This run|Results)/)[0])).toEqual(["Inputs", "This run", "Results"]);
  expect(steps[0]).toContain("5 datasets LabIDS01S02S03+2 more");
  expect(panel).toHaveTextContent("5 datasets in LabID · 1 run record in LabID · 1 dashboard in depictio");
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
  await userEvent.click(await screen.findByRole("button", { name: "Linked" }));
  expect(screen.getByRole("button", { name: "Linked" })).toHaveAttribute("aria-expanded", "false");
  expect(window.localStorage.getItem("spectio-open:run:linked")).toBe("0");
});

test.each([{ links: [], external_refs: [] }, { links: undefined, external_refs: undefined }])("no link, no panel: %j", async (over) => {
  detail(over);
  await screen.findByRole("heading", { level: 1 });
  expect(screen.queryByRole("region", { name: "Linked" })).toBeNull();
});

const list = async (items: unknown[]) => {
  serve({ "/api/v1/runs:summary": { total: items.length, groups: [] }, "/api/v1/runs": { items, next: null } });
  app("/runs");
  return screen.findByRole("grid", { name: "Runs" });
};
const headers = (table: HTMLElement) => within(table).getAllByRole("columnheader").map((h) => h.textContent?.trim());

test("the list says the links in words, and a column saved before it exists shows it once", async () => {
  window.localStorage.setItem("spectio.runs.columns.v1", JSON.stringify(["name", "state"]));
  const table = await list([run({ links: [BOARD, INPUTS, RECORD] }), run({ id: "run_01JBC6Q4ZK7M8N2P3R5S7T9V1X", name: "other", links: [] })]);
  await waitFor(() => expect(headers(table)).toEqual(["", "Run", "State", "Linked"]));
  expect(await within(table).findByRole("link", { name: /^5 from LabID, / })).toHaveAttribute("href", `/runs/${ID}`);
  expect(within(table).getByRole("link", { name: /^Dashboard of .* in depictio \(new tab\)$/ })).toHaveAttribute("href", "https://depictio.example/b/1");
  expect(within(table).getByText("—")).toBeInTheDocument();
});

test("no linked run, no column", async () => {
  expect(headers(await list([run({ links: [] })]))).not.toContain("Linked");
});

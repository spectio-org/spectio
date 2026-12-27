import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test } from "vitest";
import type { CheckResult, Gate, GateDetail } from "../api";
import { FakeEventSource, app, json, serve, stubStream, viewport } from "../testing";
import { binsOf } from "./Distribution";
import { checkWords, threshold, verdictWords, waited } from "./gateWords";

// Not an omics example (ui-canon §3): a Landsat time series, as on the board.
const CHECKS: Gate["checks"] = [
  { id: "cloud_cover", source: "table:scenes.tsv#scene:cloud", min: null, max: 30, severity: "block", status: "fail", items: 3, passed: 2, failed: 1, unread: 0, worst: 81, message: null },
  { id: "valid_pixels", source: "table:scenes.tsv#scene:valid", min: 80, max: null, severity: "warn", status: "pass", items: 3, passed: 3, failed: 0, unread: 0, worst: 88, message: null },
];
const gate = (over: Partial<GateDetail> = {}): GateDetail => ({
  id: "gate_1",
  key: "scene-quality",
  title: "Are the scenes clear enough?",
  state: "open",
  opened_at: new Date(Date.now() - 134 * 60000).toISOString(),
  run: { id: "run_01MAERPR2AWAPW025PZJAD5DD1", name: "landsat-ndvi-1987", state: "awaiting_review", engine: "nextflow", workflow: "ndvi-timeseries" },
  stage: { id: "mask", name: "Cloud mask" },
  summary: { pass: 1, warn: 0, fail: 1 },
  checks: CHECKS,
  notes: [],
  decider: { id: "usr_a", name: "Anna Ruiz" },
  can_decide: true,
  resolution: null,
  position: 2,
  stages: 4,
  next_stages: ["Zonal statistics", "Trend"],
  etag: '"gate_1-open"',
  ...over,
});
const APPROVED: Partial<GateDetail> = {
  state: "decided",
  can_decide: false,
  etag: '"gate_1-decided"',
  resolution: { action: "approve", verdict: "approved", decided_at: new Date().toISOString(), actor_kind: "person", principal_id: "usr_a", name: "Anna Ruiz", justification: null },
};
const result = (item: string, value: number, verdict: CheckResult["verdict"]): CheckResult => ({ check_key: "cloud_cover", item_key: item, value, verdict, severity: "block", file: "scenes.tsv", message: null });
const RESULTS = { items: [result("LT05_0614", 81, "fail"), result("LT05_0630", 12, "pass"), result("LT05_0716", 9, "pass")], total: 3 };

function answers(one: GateDetail, open: Gate[] = [one], decided: Gate[] = []) {
  return {
    "/api/v1/gates?state=open": { items: open, total: open.length },
    "/api/v1/gates?state=decided": { items: decided, total: decided.length },
    [`/api/v1/gates/${one.id}`]: one,
    [`/api/v1/gates/${one.id}/checks`]: RESULTS,
  };
}
const sent = (mock: ReturnType<typeof serve>) => mock.mock.calls.filter(([, init]) => init?.method === "POST").map(([url, init]) => ({ url: String(url), headers: init?.headers, body: JSON.parse(String(init?.body)) }));

beforeEach(stubStream);

test("the words of a gate", () => {
  expect(checkWords({ pass: 6, warn: 1, fail: 1 })).toBe("6 / 8 pass · 1 warning · 1 failing");
  expect(checkWords({ pass: 0, warn: 0, fail: 0 })).toBe("No check declared");
  expect(threshold({ min: 80, max: null })).toBe("≥ 80");
  expect(verdictWords(CHECKS[0])).toBe("1 failing");
  expect(verdictWords({ ...CHECKS[0], items: 0, failed: 0, unread: 1 })).toBe("Not read");
  expect(waited("2026-12-22T10:00:00Z", new Date("2026-12-22T12:14:00Z"))).toBe("2 h 14 min");
});

test("the distribution's bins hold every value, the highest included", () => {
  const bins = binsOf([1, 2, 3, 100].map((value) => ({ value, ok: value < 50 })));
  expect(bins.reduce((n, b) => n + b.pass + b.fail, 0)).toBe(4);
  expect(bins[bins.length - 1].fail).toBe(1);
  expect(binsOf([{ value: 5, ok: true }])).toHaveLength(1);
});

test("the queue lists what waits for you, and opens a gate", async () => {
  const other = gate({ id: "gate_2", title: "Is the model fit good?", can_decide: false });
  serve(answers(gate(), [gate(), other]));
  app("/review");
  const table = await screen.findByRole("table", { name: "Open gates" });
  expect(within(table).getByText("1 / 2 pass · 1 failing")).toBeInTheDocument();
  expect(within(table).getByText("2 h 14 min")).toBeInTheDocument();
  expect(within(table).queryByText("Is the model fit good?")).not.toBeInTheDocument();
  expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByText("Review")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Review, 1 gate waits for you/ })).toHaveAttribute("aria-current", "page");
  await userEvent.click(screen.getByRole("radio", { name: "All waiting 2" }));
  expect(await screen.findByText("Is the model fit good?")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("link", { name: "Open Are the scenes clear enough?, landsat-ndvi-1987" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Are the scenes clear enough?" })).toBeInTheDocument();
});

test("an empty queue says what makes a gate appear; a failed read can be retried", async () => {
  serve(answers(gate(), []));
  app("/review");
  expect(await screen.findByText(/Nothing waits for you/)).toBeInTheDocument();
  cleanup();
  serve({ "/api/v1/gates": () => json(502, { detail: "the server did not answer" }) });
  app("/review");
  expect(await screen.findByRole("alert")).toHaveTextContent("The gates could not be loaded: the server did not answer");
  expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
});

test("a gate shows its evidence and checks, and approve sends the ETag and the comment", async () => {
  const mock = serve({ ...answers(gate()), "/api/v1/gates/gate_1/decisions": () => json(201, gate(APPROVED)) });
  app("/review/gate_1");
  expect(await screen.findByRole("img", { name: /cloud_cover: 3 values from 9 to 81, 1 outside ≤ 30/ })).toBeInTheDocument();
  expect(within(screen.getByRole("table", { name: "Flagged items" })).getByText("LT05_0614")).toBeInTheDocument();
  expect(within(screen.getByRole("table", { name: "Gate checks" })).getByText("1 failing")).toBeInTheDocument();
  const bar = screen.getByRole("region", { name: "Decision" });
  expect(bar).toHaveTextContent("Zonal statistics");
  await userEvent.type(within(bar).getByRole("textbox", { name: "Comment (optional)" }), "one cloudy scene is fine");
  await userEvent.click(within(bar).getByRole("button", { name: "Approve and continue" }));
  expect(await screen.findByText(/Anna Ruiz approved this gate/)).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Decision" })).not.toBeInTheDocument();
  expect(sent(mock)).toEqual([
    { url: "/api/v1/gates/gate_1/decisions", headers: { "content-type": "application/json", "if-match": '"gate_1-open"' }, body: { action: "approve", justification: "one cloudy scene is fine" } },
  ]);
});

test("stop asks for a reason first", async () => {
  const mock = serve({ ...answers(gate()), "/api/v1/gates/gate_1/decisions": () => json(201, gate({ ...APPROVED, resolution: { ...APPROVED.resolution!, action: "stop", verdict: "rejected", justification: "too cloudy" } })) });
  app("/review/gate_1");
  await userEvent.click(await screen.findByRole("button", { name: "Stop run" }));
  const dialog = await screen.findByRole("dialog", { name: "Stop the run here?" });
  await userEvent.click(within(dialog).getByRole("button", { name: "Stop run" }));
  expect(within(dialog).getByText("Say why.")).toBeInTheDocument();
  expect(sent(mock)).toHaveLength(0);
  await userEvent.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "too cloudy");
  await userEvent.click(within(dialog).getByRole("button", { name: "Stop run" }));
  expect(await screen.findByText(/Anna Ruiz rejected this gate/)).toBeInTheDocument();
  expect(sent(mock)[0].body).toEqual({ action: "stop", justification: "too cloudy" });
});

test("after the last stage the bar approves or rejects the results", async () => {
  serve(answers(gate({ position: 4, next_stages: [] })));
  app("/review/gate_1");
  const bar = await screen.findByRole("region", { name: "Decision" });
  expect(within(bar).getByRole("button", { name: "Approve" })).toBeInTheDocument();
  expect(within(bar).getByRole("button", { name: "Reject" })).toBeInTheDocument();
});

test("someone decided first (412): says so and shows their decision", async () => {
  let decided = false;
  serve({
    ...answers(gate()),
    "/api/v1/gates/gate_1": () => json(200, decided ? gate(APPROVED) : gate()),
    "/api/v1/gates/gate_1/checks": RESULTS,
    "/api/v1/gates/gate_1/decisions": () => ((decided = true), json(412, { detail: "This gate was already approved, by Anna Ruiz." })),
  });
  app("/review/gate_1");
  await userEvent.click(await screen.findByRole("button", { name: "Approve and continue" }));
  expect(await screen.findByText("Someone decided first: your decision was not applied")).toBeInTheDocument();
  expect(await screen.findByText(/Anna Ruiz approved this gate/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Approve and continue" })).not.toBeInTheDocument();
});

test("a reader sees who decides, and no button", async () => {
  serve(answers(gate({ can_decide: false })));
  app("/review/gate_1");
  expect(await screen.findByText("You can read this gate, not decide it. Anna Ruiz decides.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Approve and continue" })).not.toBeInTheDocument();
});

test("the bell's link lands on the gate the run waits at", async () => {
  serve({ ...answers(gate()), "/api/v1/gates?run=": { items: [gate()], total: 1 } });
  app("/review?run=run_01MAERPR2AWAPW025PZJAD5DD1");
  expect(await screen.findByRole("heading", { level: 1, name: "Are the scenes clear enough?" })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByText("1 of 1")).toBeInTheDocument());
});

test("on the phone the queue is one card per gate, the whole card its link (UX-12)", async () => {
  viewport(390);
  serve(answers(gate()));
  const router = app("/review");
  const list = await screen.findByRole("list", { name: "Open gates" });
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  const card = within(list).getByRole("link");
  for (const words of ["Are the scenes clear enough?", "landsat-ndvi-1987", "1 / 2 pass · 1 failing", "Waiting 2 h 14 min"]) expect(card).toHaveTextContent(words);
  const search = screen.getByRole("searchbox", { name: "Search gate, run, workflow" });
  await userEvent.type(search, "zzz");
  expect(screen.getByText("No gate matches this search.")).toBeInTheDocument();
  await userEvent.clear(search);
  await userEvent.type(search, "LANDSAT");
  await userEvent.click(within(list).getByRole("link"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/review/gate_1"));
});

test("the phone's checks have the threshold and the worst value under the name (UX-13)", async () => {
  viewport(390);
  serve(answers(gate()));
  app("/review/gate_1");
  const table = await screen.findByRole("table", { name: "Gate checks" });
  expect(within(table).getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Check", "Verdict"]);
  expect(within(table).getByRole("rowheader", { name: /cloud_cover/ })).toHaveTextContent("≤ 30 · worst 81");
});

test("a failed refresh says so above what is shown, with Retry (UX-15)", async () => {
  let down = false;
  const or = (body: unknown) => () => (down ? json(502, { detail: "the server did not answer" }) : json(200, body));
  serve({ "/api/v1/gates": or({ items: [gate()], total: 1 }) });
  app("/review");
  await screen.findByRole("table", { name: "Open gates" });
  down = true;
  FakeEventSource.last!.open();
  FakeEventSource.last!.frame({ run_id: gate().run.id });
  expect(await screen.findByRole("alert", {}, { timeout: 3000 })).toHaveTextContent("Not updated: the server did not answer");
  expect(screen.getByRole("table", { name: "Open gates" })).toBeInTheDocument();
  cleanup();
  stubStream();
  down = false;
  serve({ "/api/v1/gates/gate_1/checks": or(RESULTS), "/api/v1/gates/gate_1": or(gate()), "/api/v1/gates": or({ items: [gate()], total: 1 }) });
  app("/review/gate_1");
  await screen.findByRole("heading", { level: 1 });
  down = true;
  FakeEventSource.last!.open();
  FakeEventSource.last!.frame({ run_id: gate().run.id });
  expect(await screen.findByRole("alert", {}, { timeout: 3000 })).toHaveTextContent("Not updated: the server did not answer");
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Are the scenes clear enough?");
  down = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

test("J and K walk the queue, not while typing nor with a modifier; no key approves (UX-16)", async () => {
  const two = gate({ id: "gate_2", title: "Is the model fit good?" });
  const mock = serve({ ...answers(gate(), [gate(), two]), "/api/v1/gates/gate_2": two, "/api/v1/gates/gate_2/checks": RESULTS });
  const router = app("/review/gate_1");
  await screen.findByText("1 of 2");
  await userEvent.type(screen.getByRole("textbox", { name: "Comment (optional)" }), "jk");
  await userEvent.click(screen.getByRole("heading", { level: 1 }));
  await userEvent.keyboard("{Control>}j{/Control}{Meta>}j{/Meta}ka{Enter}");
  expect(router.state.location.pathname).toBe("/review/gate_1");
  await userEvent.keyboard("j");
  await screen.findByRole("heading", { level: 1, name: "Is the model fit good?" });
  await screen.findByText("2 of 2");
  await userEvent.keyboard("k");
  await waitFor(() => expect(router.state.location.pathname).toBe("/review/gate_1"));
  expect(sent(mock)).toHaveLength(0);
});

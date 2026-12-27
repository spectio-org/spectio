// Access tokens on the Account page (ui-spec §4.10, auth §3.2; board Proposal-Profile-A): the list
// with the ended ones hidden, create (shown once), revoke, and where the secret may never be.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { isoDay } from "../shell/Ago";
import { app, fetched, json, serve, stubStream, viewport } from "../testing";

const dom = (globalThis as unknown as { jsdom?: { window: Window } }).jsdom;
if (dom && !window.localStorage) Object.defineProperty(window, "localStorage", { configurable: true, value: dom.window.localStorage });

const ME_URL = "/api/v1/me";
const TOKENS = "/api/v1/tokens";
const SECRET = "spt_EXAMPLE-NOT-A-REAL-TOKEN";
const ME = {
  principal: { user: "amartin", uid: 1000 },
  session: { started_at: "2026-11-10T07:40:00+00:00", expires_at: null },
  paths: { config_file: "/c", data_dir: "/d", db_dir: "/b", observed_dir: "/o" },
};
const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const token = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  name,
  scopes: ["runs:read"],
  created_at: "2026-12-03T10:00:00+00:00",
  expires_at: at(300),
  revoked_at: null as string | null,
  last_used_at: null,
  last_ip: null,
  ...over,
});
const NIGHTLY = token("tok_1", "Nightly script", { scopes: ["runs:launch", "runs:read"], last_used_at: at(-0.1), last_ip: "192.0.2.14" });
const DISPLAY = token("tok_2", "Team display", { expires_at: at(3.5) });
const OLD = token("tok_3", "Old laptop", { expires_at: at(-10) });
const FIRST = token("tok_4", "First test", { revoked_at: at(-20) });

let stored: ReturnType<typeof token>[];
const tokens = (post?: () => Response) => ({
  [ME_URL]: ME,
  [TOKENS]: (url: URL, init?: RequestInit) => {
    if (init?.method === "POST") return post ? post() : (stored.push(token("tok_new", "CI")), json(201, { ...token("tok_new", "CI"), token: SECRET }));
    if (init?.method === "DELETE") {
      stored = stored.map((t) => (url.pathname.endsWith(t.id) ? { ...t, revoked_at: at(0) } : t));
      return new Response(null, { status: 204 });
    }
    return json(200, { items: stored });
  },
});

beforeEach(() => {
  stored = [NIGHTLY, DISPLAY, OLD, FIRST];
  stubStream();
  window.localStorage.clear();
  window.sessionStorage.clear();
  viewport(1440);
});
afterEach(() => (vi.restoreAllMocks(), vi.unstubAllGlobals()));

const card = async () => (await screen.findByRole("heading", { name: "Access tokens" })).closest("section")!;
const newToken = async () => within(await card()).findByRole("button", { name: "New token" });
/** Opens the dialog, fills the name and creates. */
async function create(name = "CI") {
  await userEvent.click(await newToken());
  const dialog = await screen.findByRole("dialog");
  await userEvent.type(within(dialog).getByRole("textbox", { name: "Name" }), name);
  await userEvent.click(within(dialog).getByRole("button", { name: "Create" }));
}
const everywhere = () =>
  [window.location.href, JSON.stringify({ ...window.localStorage }), JSON.stringify({ ...window.sessionStorage }), document.cookie, document.body.innerHTML].join("\n");

test("the list says rights, created, last used and expiry, with the ended ones hidden", async () => {
  serve(tokens());
  app("/account");
  const where = await card();
  const table = await within(where).findByRole("table", { name: "Access tokens" });
  const row = within(table).getByRole("row", { name: /Nightly script/ });
  expect(row).toHaveTextContent("See runs");
  expect(row).toHaveTextContent("Launch runs");
  expect(row).toHaveTextContent("created 2026-12-03");
  expect(row).toHaveTextContent("2 h ago192.0.2.14");
  expect(row).toHaveTextContent(isoDay(new Date(NIGHTLY.expires_at)));
  const soon = within(table).getByRole("row", { name: /Team display/ });
  expect(soon).toHaveTextContent("Never");
  expect(soon).toHaveTextContent("In 4 days");
  expect(within(where).queryByText("Old laptop")).toBeNull();
  expect(within(where).queryByRole("textbox", { name: "Search tokens" })).toBeNull();
  const show = within(where).getByRole("button", { name: "Show 2 ended" });
  await userEvent.click(show);
  const ended = within(where).getByRole("table", { name: "Ended tokens" });
  expect(within(ended).getByRole("row", { name: /Old laptop/ })).toHaveTextContent("Expired");
  expect(within(ended).getByRole("row", { name: /First test/ })).toHaveTextContent("Revoked");
  expect(within(ended).queryByRole("button", { name: /Revoke/ })).toBeNull();
  await userEvent.click(within(where).getByRole("button", { name: "Hide ended" }));
  expect(within(where).queryByRole("table", { name: "Ended tokens" })).toBeNull();
});

test("above 10 live tokens a search box appears", async () => {
  stored = Array.from({ length: 11 }, (_, i) => token(`tok_${i}`, `script ${i}`));
  serve(tokens());
  app("/account");
  expect(await within(await card()).findByRole("textbox", { name: "Search tokens" })).toBeInTheDocument();
});

test("with no token the section says so and offers New token", async () => {
  stored = [];
  serve(tokens());
  app("/account");
  expect(await within(await card()).findByText(/^No access token\./)).toBeInTheDocument();
  expect(await newToken()).toBeInTheDocument();
});

test("a list that cannot be read fails alone, and Retry reads it again", async () => {
  let fail = true;
  serve({ [ME_URL]: ME, [TOKENS]: () => (fail ? json(500, { title: "Server error", detail: "boom" }) : json(200, { items: [NIGHTLY] })) });
  app("/account");
  const where = await card();
  expect(await within(where).findByRole("alert")).toHaveTextContent("Your tokens could not be read. They still work. boom");
  expect(await screen.findByRole("heading", { name: "Account", level: 3 })).toBeInTheDocument();
  fail = false;
  await userEvent.click(within(where).getByRole("button", { name: "Retry" }));
  expect(await within(where).findByText("Nightly script")).toBeInTheDocument();
  expect(within(where).getByRole("heading", { name: "Access tokens" })).toHaveFocus();
});

test("a field's error is under the field, and nothing is sent", async () => {
  const mock = serve(tokens());
  app("/account");
  await userEvent.click(await newToken());
  const dialog = await screen.findByRole("dialog", { name: "New access token" });
  await waitFor(() => expect(within(dialog).getByRole("textbox", { name: "Name" })).toHaveFocus());
  await userEvent.click(within(dialog).getByRole("checkbox", { name: /See runs/ }));
  await userEvent.click(within(dialog).getByRole("button", { name: "Create" }));
  expect(within(dialog).getByText("Give it a name.")).toBeInTheDocument();
  expect(within(dialog).getByText("Choose at least one right.")).toBeInTheDocument();
  expect(mock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(async () => expect(await newToken()).toHaveFocus());
});

test("Create sends the name, the rights and the days; the server's refusal stays in the dialog", async () => {
  const mock = serve(tokens(() => json(422, { title: "Invalid", detail: "invalid", errors: [{ field: "token", message: "at most 50 live tokens: revoke one first" }] })));
  app("/account");
  await userEvent.click(await newToken());
  const dialog = await screen.findByRole("dialog");
  await userEvent.type(within(dialog).getByRole("textbox", { name: "Name" }), " CI ");
  await userEvent.click(within(dialog).getByRole("checkbox", { name: /Launch runs/ }));
  await userEvent.selectOptions(within(dialog).getByRole("combobox", { name: "Expires after" }), "30");
  await userEvent.click(within(dialog).getByRole("button", { name: "Create" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("You have 50 live tokens, the most allowed. Revoke one first.");
  const sent = mock.mock.calls.find(([, init]) => init?.method === "POST")!;
  expect(JSON.parse(String(sent[1]?.body))).toEqual({ name: "CI", scopes: ["runs:read", "runs:launch"], expires_in_days: 30 });
});

test("the secret is shown once: only Done closes the dialog, and then it is nowhere", async () => {
  const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level));
  const mock = serve(tokens());
  app("/account");
  await create();
  const dialog = await screen.findByRole("dialog", { name: "CI is ready" });
  expect(within(dialog).getByText(SECRET)).toBeInTheDocument();
  expect(dialog).toHaveTextContent("Copy it now. It is not shown again.");
  // the example reads the variable, it never writes the secret out
  expect(dialog).toHaveTextContent('-H "Authorization: Bearer $SPECTIO_TOKEN"');
  expect(within(dialog).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Copy the token", "Copy the example", "Done"]);
  await userEvent.keyboard("{Escape}");
  await userEvent.click(document.body);
  expect(screen.getByRole("dialog", { name: "CI is ready" })).toBeInTheDocument();
  expect(window.location.href).not.toContain("spt_");
  expect(JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }, document.cookie])).not.toContain("spt_");
  await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(async () => expect(await newToken()).toHaveFocus());
  expect(within(await card()).getByText("CI")).toBeInTheDocument(); // the list was read again
  expect(everywhere()).not.toContain(SECRET);
  expect(fetched(mock).join()).not.toContain("spt_");
  expect(mock.mock.calls.map(([, init]) => String(init?.body ?? "")).join()).not.toContain("spt_");
  expect(logs.flatMap((spy) => spy.mock.calls).join()).not.toContain("spt_");
  // the next dialog starts empty
  await userEvent.click(await newToken());
  expect(within(await screen.findByRole("dialog", { name: "New access token" })).getByRole("textbox", { name: "Name" })).toHaveValue("");
  expect(everywhere()).not.toContain(SECRET);
});

test("a clipboard that refuses says so without repeating the secret", async () => {
  serve(tokens());
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: () => Promise.reject(new Error(SECRET)) } });
  app("/account");
  await create();
  const dialog = await screen.findByRole("dialog", { name: "CI is ready" });
  await userEvent.click(within(dialog).getByRole("button", { name: "Copy the token" }));
  const said = await within(dialog).findByText("Could not copy: select the text instead");
  expect(said.textContent).not.toContain("spt_");
});

test("Revoke asks first, Cancel has the focus and gives it back", async () => {
  const mock = serve(tokens());
  app("/account");
  const revoke = await within(await card()).findByRole("button", { name: "Revoke Nightly script" });
  await userEvent.click(revoke);
  const dialog = await screen.findByRole("dialog", { name: "Revoke Nightly script?" });
  expect(dialog).toHaveTextContent("What uses it stops working at once. Last used 2 h ago from 192.0.2.14.");
  expect(dialog).toHaveTextContent("Runs it started go on.");
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus());
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(revoke).toHaveFocus());
  expect(mock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
});

test("a revoked token leaves the list and a line that takes the focus says so", async () => {
  const mock = serve(tokens());
  app("/account");
  const where = await card();
  await userEvent.click(await within(where).findByRole("button", { name: "Revoke Nightly script" }));
  await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Revoke" }));
  const said = await within(where).findByText("Nightly script is revoked.");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(mock.mock.calls.find(([, init]) => init?.method === "DELETE")?.[0]).toBe(`${TOKENS}/tok_1`);
  expect(said).toHaveFocus();
  expect(within(where).queryByRole("button", { name: "Revoke Nightly script" })).toBeNull();
  expect(within(where).getByRole("button", { name: "Show 3 ended" })).toBeInTheDocument();
});

test("on the phone the tokens are a list, and the new one is in a bottom sheet", async () => {
  viewport(390);
  serve(tokens());
  app("/account");
  const where = await card();
  const list = await within(where).findByRole("list", { name: "Access tokens" });
  expect(within(where).queryByRole("table")).toBeNull();
  expect(list).toHaveTextContent("See and launch runs");
  expect(list).toHaveTextContent("ends in 4 days");
  expect(within(list).getByRole("button", { name: "Revoke Team display" })).toBeInTheDocument();
  await create();
  const sheet = await screen.findByRole("dialog", { name: "CI is ready" });
  expect(sheet.closest(".mantine-Drawer-inner")).not.toBeNull();
  expect(within(sheet).getByRole("button", { name: "Copy the token" })).toHaveTextContent("Copy the token");
});

test("the in-page demo answers a token with an obviously fake secret", async () => {
  const { answer } = await import("../demo/server");
  const url = new URL("http://demo.invalid/api/v1/tokens");
  const made = await answer(url, "POST", JSON.stringify({ name: "CI", scopes: ["runs:read"], expires_in_days: 7 })).json();
  expect(made.token).toBe(SECRET);
  expect(JSON.stringify(await answer(url).json())).not.toContain("spt_");
});

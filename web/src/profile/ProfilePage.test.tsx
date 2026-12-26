// The Account page of 0.0.1 (FU-P3-112; ui-spec §4.10.1; boards LiteProfile, MLiteProfile): Sign
// out in the head, who the server runs as, this session, the config paths with Copy, the theme and
// the remembered views.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { app, json, serve, stubStream, viewport } from "../testing";
import { ago } from "../shell/Ago";
import { THEME_KEY } from "../shell/theme";

// Node 26 has its own `localStorage` global, undefined without --localstorage-file, which hides
// jsdom's: give the page jsdom's again. A no-op on a Node without it.
const dom = (globalThis as unknown as { jsdom?: { window: Window } }).jsdom;
if (dom && !window.localStorage) Object.defineProperty(window, "localStorage", { configurable: true, value: dom.window.localStorage });

const ME_URL = "/api/v1/me";
const SIGN_OUT = "/api/v1/auth/session:sign-out";
const ME = {
  principal: { user: "amartin", uid: 1000 },
  session: { started_at: "2026-11-10T07:40:00+00:00", expires_at: "2026-11-17T07:40:00+00:00" },
  paths: {
    config_file: "/home/amartin/.spectio/spectio.toml",
    data_dir: "/home/amartin/.spectio",
    db_dir: "/tmp/spectio-1000",
    observed_dir: "/home/amartin/.spectio/observed",
  },
};

beforeEach(() => {
  stubStream();
  window.localStorage.clear();
  viewport(1440);
});
afterEach(() => vi.unstubAllGlobals());

/** The top bar, once the shell is up (jsdom counts every <header> as a banner). */
async function topBar(selector: string) {
  await screen.findByRole("navigation", { name: "Main" });
  return document.querySelector<HTMLElement>(selector)!;
}

test("the avatar in the top bar is a link to /account", async () => {
  serve({ [ME_URL]: ME });
  app("/");
  const bar = await topBar("header.sp-topbar");
  const avatar = await within(bar).findByRole("link", { name: "Account" });
  expect(avatar).toHaveAttribute("href", "/account");
  await userEvent.click(avatar);
  expect(await screen.findByRole("heading", { level: 1, name: "Account" })).toBeInTheDocument();
});

test("/profile redirects to /account, the page's name, which does not clash with Profiles", async () => {
  serve({ [ME_URL]: ME });
  const router = app("/profile");
  expect(await screen.findByRole("heading", { level: 1, name: "Account" })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/account");
});

test("/account names who the server runs as and this session", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  const who = (await screen.findByRole("heading", { name: "Who the server runs as" })).closest("section")!;
  expect(within(who).getByText("amartin")).toBeInTheDocument();
  expect(within(who).getByText("1000")).toBeInTheDocument();
  const session = screen.getByRole("heading", { name: "This session" }).closest("section")!;
  expect(session).toHaveTextContent(`Started${ago(ME.session.started_at)}`);
  expect(session).toHaveTextContent(`Expires${ago(ME.session.expires_at)}`); // #375: a real end
  expect(session).not.toHaveTextContent("server stops");
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(within(crumbs).getByText("Account")).toHaveAttribute("aria-current", "page");
});

test("a session with no end date says it ends when you sign out", async () => {
  serve({ [ME_URL]: { ...ME, session: { ...ME.session, expires_at: null } } });
  app("/account");
  const session = (await screen.findByRole("heading", { name: "This session" })).closest("section")!;
  expect(session).toHaveTextContent("Ends when you sign out");
});

test("Sign out, in the page head, posts, then says how to sign in again", async () => {
  const mock = serve({ [ME_URL]: ME, [SIGN_OUT]: () => new Response(null, { status: 204 }) });
  app("/account");
  const button = await screen.findByRole("button", { name: "Sign out" });
  expect(button.closest(".sp-head")).not.toBeNull(); // placed at the top right, not inside a card
  await userEvent.click(button);
  const out = mock.mock.calls.find(([input]) => String(input).endsWith(SIGN_OUT));
  expect(out?.[1]?.method).toBe("POST");
  const said = await screen.findByText(/^Signed out of this session\./);
  expect(said).toHaveAttribute("role", "status");
  expect(said).toHaveTextContent("spectio login --print-link");
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  expect(said).toHaveFocus(); // UX-P3FU112-01: the focused button is gone, its status takes focus
  expect(screen.queryByRole("heading", { name: "This session" })).toBeNull();
});

test("no About link on the Account page: About is in the sidebar", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  await screen.findByRole("heading", { name: "Your account" });
  const main = document.querySelector<HTMLElement>(".sp-prof")!;
  expect(within(main).queryByRole("link", { name: /About/ })).toBeNull();
  expect(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: "About" })).toBeInTheDocument();
});

test("Forget remembered views clears the views kept in this browser, not the theme", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  const card = (await screen.findByRole("heading", { name: "Remembered views" })).closest("section")!;
  window.localStorage.setItem("spectio.runs.tableDensity.v1", "compact");
  window.localStorage.setItem("spectio-open:run:facts", "0");
  window.localStorage.setItem(THEME_KEY, "dark");
  window.localStorage.setItem("other", "kept");
  await userEvent.click(within(card).getByRole("button", { name: "Forget remembered views" }));
  expect(window.localStorage.getItem("spectio.runs.tableDensity.v1")).toBeNull();
  expect(window.localStorage.getItem("spectio-open:run:facts")).toBeNull();
  expect(window.localStorage.getItem(THEME_KEY)).toBe("dark");
  expect(window.localStorage.getItem("other")).toBe("kept");
  expect(within(card).getByRole("status")).toHaveTextContent("Forgotten: the pages open with their default views.");
});

test("a failed sign-out stays signed in and says why", async () => {
  serve({ [ME_URL]: ME, [SIGN_OUT]: () => json(500, { title: "Server error", detail: "boom" }) });
  app("/account");
  await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not sign out. boom");
  expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
});

test("the config paths are read-only text, each with its own Copy button", async () => {
  serve({ [ME_URL]: ME });
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  app("/account");
  const paths = (await screen.findByRole("heading", { name: "Config paths" })).closest("section")!;
  expect(within(paths).queryByRole("textbox")).toBeNull();
  for (const path of Object.values(ME.paths)) expect(within(paths).getByText(path)).toBeInTheDocument();
  const copies = within(paths).getAllByRole("button", { name: /^Copy / });
  expect(copies.map((b) => b.getAttribute("aria-label"))).toEqual([
    "Copy the config file path",
    "Copy the data directory path",
    "Copy the database directory path",
    "Copy the observed runs directory path",
  ]);
  await userEvent.click(within(paths).getByRole("button", { name: "Copy the database directory path" }));
  expect(writeText).toHaveBeenCalledWith("/tmp/spectio-1000");
  expect(await within(paths).findByText("Copied the database directory path")).toBeInTheDocument();
  expect(within(paths).getByRole("button", { name: "Copy the database directory path" })).toHaveTextContent("Copied");
  expect(within(paths).getByRole("button", { name: "Copy the config file path" })).toHaveTextContent(/^Copy$/);
  await waitFor(() => expect(within(paths).getByRole("button", { name: "Copy the database directory path" })).toHaveTextContent(/^Copy$/), { timeout: 3000 });
});

test("the theme is three native radios: Light, Dark, System", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  const group = await screen.findByRole("radiogroup", { name: "Theme" });
  const radios = within(group).getAllByRole("radio");
  expect(radios.map((r) => r.tagName)).toEqual(["INPUT", "INPUT", "INPUT"]);
  expect(within(group).getByRole("radio", { name: "System" })).toBeChecked();
  await userEvent.click(within(group).getByRole("radio", { name: "Dark" }));
  expect(document.documentElement).toHaveAttribute("data-mantine-color-scheme", "dark");
  expect(window.localStorage.getItem(THEME_KEY)).toBe("dark");
  expect(within(group).getByRole("radio", { name: "Dark" })).toBeChecked();
  await userEvent.click(within(group).getByRole("radio", { name: "Light" }));
  expect(document.documentElement).toHaveAttribute("data-mantine-color-scheme", "light");
});

test("a failed read says why and retries; the theme still works", async () => {
  let fail = true;
  serve({ [ME_URL]: () => (fail ? json(500, { title: "Server error", detail: "boom" }) : json(200, ME)) });
  app("/account");
  expect(await screen.findByRole("alert")).toHaveTextContent("Your profile could not be read. boom");
  expect(screen.getByRole("radiogroup", { name: "Theme" })).toBeInTheDocument();
  fail = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.getAllByText("amartin").length).toBeGreaterThan(0));
  // UX-P3FU112-01: Retry is gone once the profile loads, so focus moves to the first card's heading
  expect(screen.getByRole("heading", { name: "Your account" })).toHaveFocus();
});

test("phone (360 px): the title is the top bar's h1 and the avatar links to /account", async () => {
  viewport(360);
  serve({ [ME_URL]: ME });
  app("/account");
  const bar = await topBar("header.sp-mtopbar");
  expect(await within(bar).findByRole("heading", { level: 1, name: "Account" })).toBeInTheDocument();
  expect(within(bar).getByRole("link", { name: "Account" })).toHaveAttribute("href", "/account");
  expect(await within(bar).findByText("Single-user mode · amartin")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
});

test("FU-P3-116: /account names the browser tab, as the other pages do", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  await screen.findByRole("heading", { level: 1, name: "Account" });
  await waitFor(() => expect(document.title).toBe("Account · Spectio"));
});

test("UI-16: each card has the shared card head with its tile and fold; Copy and the theme are Mantine controls", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  const paths = (await screen.findByRole("heading", { name: "Config paths" })).closest("section")!;
  expect(paths.querySelector(".sp-cardhead .sp-cardhead-tile svg")).not.toBeNull();
  const fold = within(paths).getByRole("button", { name: "Config paths" });
  expect(fold).toHaveAttribute("aria-expanded", "true");
  await userEvent.click(fold);
  expect(fold).toHaveAttribute("aria-expanded", "false");
  expect(within(paths).queryByRole("button", { name: "Copy the config file path" })).toBeNull();
  await userEvent.click(fold);
  expect(within(paths).getByRole("button", { name: "Copy the config file path" })).toHaveClass("mantine-Button-root");
  const group = screen.getByRole("radiogroup", { name: "Theme" });
  expect(within(group).getByRole("radio", { name: "Dark" })).toHaveClass("mantine-Radio-radio");
});

const CENTRAL = {
  ...ME,
  principal: {
    ...ME.principal,
    id: "prn_1",
    email: "anna.martin@embl.de",
    display_name: "Anna Martin",
    role: "admin",
    groups: [{ id: "grp_1", name: "Demo lab" }, { id: "grp_2", name: "Core facility" }],
  },
};

test("the profile card in single mode: avatar, the Unix user and how you sign in, no role or groups", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  const card = (await screen.findByRole("heading", { name: "Your account" })).closest("section")!;
  expect(card).toHaveTextContent("AM"); // initials of amartin
  expect(card).toHaveTextContent("amartin");
  expect(card).toHaveTextContent("Unix account (single-user mode)");
  expect(within(card).queryByText("Groups")).toBeNull();
  expect(within(card).queryByText("Role")).toBeNull();
});

test("the profile card in central mode: name, email, provider, role and groups", async () => {
  serve({
    "/api/v1/auth/config": { mode: "central", methods: ["oidc"], providers: [] },
    [ME_URL]: { ...CENTRAL, principal: { ...CENTRAL.principal, provider: "EMBL SSO" } },
  });
  app("/account");
  const card = (await screen.findByRole("heading", { name: "Your account" })).closest("section")!;
  expect(within(card).getByText("Anna Martin")).toBeInTheDocument();
  const facts = card.querySelector("dl")!;
  expect(facts).toHaveTextContent("Emailanna.martin@embl.de");
  expect(facts).toHaveTextContent("Sign-inEMBL SSO");
  expect(facts).toHaveTextContent("RoleAdmin");
  expect(facts).toHaveTextContent("GroupsDemo lab, Core facility");
  // the theme and sign-out parts stay below the card
  expect(screen.getByRole("radiogroup", { name: "Theme" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
});

test("a central account without groups says None, and without a provider says Single sign-on", async () => {
  serve({
    "/api/v1/auth/config": { mode: "central", methods: ["oidc"], providers: [] },
    [ME_URL]: { ...CENTRAL, principal: { ...CENTRAL.principal, role: "user", groups: [] } },
  });
  app("/account");
  const facts = (await screen.findByRole("heading", { name: "Your account" })).closest("section")!.querySelector("dl")!;
  expect(facts).toHaveTextContent("GroupsNone");
  expect(facts).toHaveTextContent("Sign-inSingle sign-on");
  expect(facts).toHaveTextContent("RoleUser");
});

test("Connect a runner: the command and its token are shown once, in central mode only", async () => {
  const command = "SPECTIO_RUNNER_TOKEN=sprt_secret spectio runner connect https://spectio.example.org";
  const mock = serve({
    "/api/v1/auth/config": { mode: "central", methods: ["oidc"], providers: [] },
    [ME_URL]: CENTRAL,
    "/api/v1/runners:register-token": () =>
      json(201, { token: "sprt_secret", runner_id: "rnr_1", expires_at: "2026-11-17T07:55:00+00:00", command }),
  });
  app("/account");
  const card = (await screen.findByRole("heading", { name: "Connect a runner" })).closest("section")!;
  expect(document.body).not.toHaveTextContent("sprt_secret");
  await userEvent.click(within(card).getByRole("button", { name: "Get the command" }));
  const shown = await within(card).findByText(command);
  expect(screen.getAllByText(/sprt_secret/)).toEqual([shown]);
  expect(within(card).queryByRole("button", { name: "Get the command" })).toBeNull();
  expect(within(card).getByRole("button", { name: "Copy the connect command" })).toBeInTheDocument();
  expect(within(card).getByRole("status", { name: "Connect command" })).toHaveFocus();
  const posts = mock.mock.calls.filter(([input]) => String(input).includes("register-token"));
  expect(posts).toHaveLength(1);
  expect(posts[0][1]?.method).toBe("POST");
  expect(mock.mock.calls.some(([input]) => String(input).includes("sprt_secret"))).toBe(false);
  expect(JSON.stringify(window.localStorage)).not.toContain("sprt_secret");
  // folding the card keeps the command: it cannot be read again from the server
  const fold = within(card).getByRole("button", { name: "Connect a runner" });
  await userEvent.click(fold);
  await userEvent.click(fold);
  expect(within(card).getByText(command)).toBeInTheDocument();
});

test("connect a runner is absent in single mode", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  await screen.findByRole("heading", { name: "Config paths" });
  expect(screen.queryByRole("heading", { name: "Connect a runner" })).toBeNull();
});

test("Connect a runner: the caller's runners say whether they are connected; a revoked one is left out", async () => {
  const runner = (id: string, online: boolean, status = "active") => ({ id, host: `${id}.example.org`, version: "0.0.1", status, online });
  serve({
    "/api/v1/auth/config": { mode: "central", methods: ["oidc"], providers: [] },
    [ME_URL]: ME,
    "/api/v1/runners": { runners: [runner("on", true), runner("off", false), runner("gone", false, "revoked")] },
  });
  app("/account");
  const list = await screen.findByRole("status", { name: "Your runners" });
  expect(list).toHaveTextContent("Runner on on.example.org: online.");
  expect(list).toHaveTextContent("Runner on off.example.org: offline. Run spectio runner connect again on that machine.");
  expect(list).not.toHaveTextContent("gone");
});

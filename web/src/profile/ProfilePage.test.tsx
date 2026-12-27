// The Account page (ui-spec §4.10; board Proposal-Profile-A): Sign out in the head, the account and
// its session, the preferences and, on a one-user server, its folders with Copy. The tokens are in
// Tokens.test.tsx.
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
  const account = (await screen.findByRole("heading", { name: "Account", level: 3 })).closest("section")!;
  expect(account).toHaveTextContent("Only user of this server");
  expect(account).toHaveTextContent("Unix useramartin (1000)");
  expect(account).toHaveTextContent(`Signed in${ago(ME.session.started_at)}`);
  expect(account).toHaveTextContent(`Session ends${ago(ME.session.expires_at)}, if not used`); // #375: a real end
  expect(account).not.toHaveTextContent("Groups");
  const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
  expect(headings).toEqual(["Account", "Access tokens", "Preferences", "Server"]);
  expect(screen.queryByText(/Looking for your runner/)).toBeNull();
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(within(crumbs).getByText("Account")).toHaveAttribute("aria-current", "page");
});

test("a session with no end date says it ends when you sign out", async () => {
  serve({ [ME_URL]: { ...ME, session: { ...ME.session, expires_at: null } } });
  app("/account");
  const account = (await screen.findByRole("heading", { name: "Account", level: 3 })).closest("section")!;
  expect(account).toHaveTextContent("When you sign out");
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
  expect(screen.getByText("spectio login --print-link")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  expect(said).toHaveFocus(); // UX-P3FU112-01: the focused button is gone, its status takes focus
  for (const name of ["Account", "Access tokens", "Server"]) expect(screen.queryByRole("heading", { name, level: 3 })).toBeNull();
  expect(screen.getByRole("heading", { name: "Preferences" })).toBeInTheDocument();
});

test("no About link on the Account page: About is in the sidebar", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  await screen.findByRole("heading", { name: "Account", level: 3 });
  const main = document.querySelector<HTMLElement>(".sp-prof")!;
  expect(within(main).queryByRole("link", { name: /About/ })).toBeNull();
  expect(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: "About" })).toBeInTheDocument();
});

test("Forget remembered views clears the views kept in this browser, not the theme", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  const card = (await screen.findByRole("heading", { name: "Preferences" })).closest("section")!;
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
  const paths = (await screen.findByRole("heading", { name: "Server" })).closest("section")!;
  const fold = within(paths).getByRole("button", { name: "Server" });
  expect(fold).toHaveAttribute("aria-expanded", "false"); // folded at first
  await userEvent.click(fold);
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
  expect(await screen.findByRole("alert")).toHaveTextContent("Your account could not be read. boom");
  expect(screen.getByRole("radiogroup", { name: "Theme" })).toBeInTheDocument();
  fail = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.getAllByText("amartin").length).toBeGreaterThan(0));
  // UX-P3FU112-01: Retry is gone once the profile loads, so focus moves to the first card's heading
  expect(screen.getByRole("heading", { name: "Account", level: 3 })).toHaveFocus();
});

test("phone (360 px): the title is the top bar's h1 and the avatar links to /account", async () => {
  viewport(360);
  serve({ [ME_URL]: ME });
  app("/account");
  const bar = await topBar("header.sp-mtopbar");
  expect(await within(bar).findByRole("heading", { level: 1, name: "Account" })).toBeInTheDocument();
  expect(within(bar).getByRole("link", { name: "Account" })).toHaveAttribute("href", "/account");
  expect(await within(bar).findByText("amartin · Only user")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
});

test("FU-P3-116: /account names the browser tab, as the other pages do", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  await screen.findByRole("heading", { level: 1, name: "Account" });
  await waitFor(() => expect(document.title).toBe("Account · Spectio"));
});

test("UI-16: each section is the kit's card, with its icon chip and fold", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  await screen.findByRole("heading", { name: "Server" });
  for (const name of ["Account", "Access tokens", "Preferences", "Server"]) {
    const section = screen.getByRole("heading", { name, level: 3 }).closest("section")!;
    expect(section).toHaveClass("sp-sc");
    expect(section.querySelector(".sp-sc-head svg")).not.toBeNull();
    const fold = within(section).getByRole("button", { name });
    const open = fold.getAttribute("aria-expanded") === "true";
    expect(open).toBe(name !== "Server");
    await userEvent.click(fold);
    expect(fold).toHaveAttribute("aria-expanded", String(!open));
  }
});

const CENTRAL_ME = {
  principal: {
    user: "svc",
    uid: 1000,
    id: "usr_1",
    email: "alice@example.com",
    display_name: "Alice Martin",
    role: "user",
    groups: [
      { id: "g1", name: "Imaging", role: "member" },
      { id: "g2", name: "Teaching", role: "tutor" },
    ],
  },
  session: ME.session,
  paths: null,
};
const SEVERAL = { "/api/v1/auth/config": { mode: "central", methods: ["oidc"], providers: [] }, [ME_URL]: CENTRAL_ME };
const account = async () => (await screen.findByRole("heading", { name: "Account", level: 3 })).closest("section")!;

test("the account card in single mode: avatar, the Unix user and how you sign in, no role or groups", async () => {
  serve({ [ME_URL]: ME });
  app("/account");
  const card = await account();
  expect(card).toHaveTextContent("AM"); // initials of amartin
  expect(card).toHaveTextContent("Sign-inUnix account");
  expect(within(card).queryByText("Groups")).toBeNull();
  expect(within(card).queryByText("Email")).toBeNull();
});

test("a central account without groups says None; a provider the server names is shown", async () => {
  serve({ ...SEVERAL, [ME_URL]: { ...CENTRAL_ME, principal: { ...CENTRAL_ME.principal, role: "admin", groups: [], provider: "Example SSO" } } });
  app("/account");
  const card = await account();
  await waitFor(() => expect(card).toHaveTextContent("Sign-inExample SSO"));
  expect(card).toHaveTextContent("Admin");
  expect(card).toHaveTextContent("GroupsNone");
});

test("with several users: the role in each group, no Server section, and the runner is in Compute", async () => {
  serve(SEVERAL);
  app("/account");
  const card = await account();
  expect(card).toHaveTextContent("Alice Martin");
  expect(card).toHaveTextContent("User");
  expect(card).toHaveTextContent("Emailalice@example.com");
  expect(card).toHaveTextContent("GroupsImaging member, Teaching tutor");
  expect(card).toHaveTextContent("Sign-inSingle sign-on");
  expect(screen.queryByRole("button", { name: "Get the command" })).toBeNull();
  expect(screen.queryByRole("heading", { name: "Server" })).toBeNull();
  const main = document.querySelector<HTMLElement>(".sp-prof")!;
  expect(within(main).getByRole("link", { name: "Compute" })).toHaveAttribute("href", "/compute");
});

test("with several users Sign out leads to the sign-in page and leaves no account data", async () => {
  const replace = vi.fn();
  vi.stubGlobal("location", { ...window.location, replace });
  let signedOut = false;
  serve({
    ...SEVERAL,
    [ME_URL]: () => (signedOut ? json(401, { title: "Sign-in required" }) : json(200, CENTRAL_ME)),
    [SIGN_OUT]: () => ((signedOut = true), new Response(null, { status: 204 })),
  });
  app("/account");
  await screen.findByRole("heading", { name: "Account", level: 3 });
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/auth/link"));
  expect(screen.queryByText(/print-link|spectio serve/)).toBeNull();
  await waitFor(() => expect(document.body).not.toHaveTextContent("Alice Martin"));
  expect(document.body).not.toHaveTextContent("alice@example.com");
  expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
});

test("on the phone Sign out is last on the page", async () => {
  viewport(390);
  serve({ [ME_URL]: ME });
  app("/account");
  await screen.findByRole("heading", { name: "Account", level: 3 });
  const main = document.querySelector<HTMLElement>(".sp-prof")!;
  expect(main.lastElementChild).toBe(screen.getByRole("button", { name: "Sign out" }));
});

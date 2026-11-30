// The sidebar's foot (shell/account): the account menu, the server status popover and the theme
// switch, in single and in central mode.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { app, json, serve, stubStream, viewport } from "../../testing";
import { initialsOf } from "./Avatar";
import { nameOf } from "./ProfileBadge";

const ME_URL = "/api/v1/me";
const SIGN_OUT = "/api/v1/auth/session:sign-out";
const PATHS = { config_file: "/c", data_dir: "/d", db_dir: "/b", observed_dir: "/o" };
const SESSION = { started_at: "2026-11-10T07:40:00+00:00", expires_at: null };
const SINGLE_ME = { principal: { user: "amartin", uid: 1000, display_name: "amartin", role: "admin" }, session: SESSION, paths: PATHS };
const central = (role: "admin" | "user") => ({
  "/api/v1/auth/config": { mode: "central", methods: ["oidc"], providers: [] },
  [ME_URL]: {
    principal: { user: "svc", uid: 1000, id: "prn_1", email: "anna.martin@embl.de", display_name: "Anna Martin", role, groups: [] },
    session: SESSION,
    paths: PATHS,
  },
});

beforeEach(() => {
  stubStream();
  window.localStorage.clear();
  viewport(1440);
});
afterEach(() => vi.unstubAllGlobals());

const sidebar = () => screen.findByRole("navigation", { name: "Main" });

test("initials: two letters from a name, a dotted email or a single word", () => {
  expect(initialsOf("Anna Martin")).toBe("AM");
  expect(initialsOf("anna.martin@embl.de")).toBe("AM");
  expect(initialsOf("amartin")).toBe("AM");
  expect(initialsOf("x")).toBe("X");
  expect(initialsOf("")).toBe("?");
});

test("single mode: the foot has the account, the status, a short host line", async () => {
  serve({ [ME_URL]: SINGLE_ME });
  app("/");
  const foot = within(await sidebar());
  const account = await foot.findByRole("button", { name: /amartin/ });
  expect(account).toHaveTextContent("Single user");
  expect(await foot.findByText("Spectio 0.0.1 · online")).toBeInTheDocument();
  expect(foot.getByText(/^Local · server on login1$/)).toBeInTheDocument(); // no account line
  expect(foot.queryByText(/your account/)).toBeNull();
});

test("the account menu in single mode: Profile and Sign out, no Admin", async () => {
  serve({ [ME_URL]: SINGLE_ME });
  app("/");
  await userEvent.click(await within(await sidebar()).findByRole("button", { name: /amartin/ }));
  const menu = await screen.findByRole("menu");
  expect(within(menu).getByRole("menuitem", { name: "Profile" })).toHaveAttribute("href", "/profile");
  expect(within(menu).queryByRole("menuitem", { name: "Admin" })).toBeNull();
  expect(within(menu).getByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();
});

test("central mode, admin: name and role, the menu offers Admin, and the host line is gone", async () => {
  serve(central("admin"));
  app("/");
  const foot = within(await sidebar());
  const account = await foot.findByRole("button", { name: /Anna Martin/ });
  await vi.waitFor(() => expect(account).toHaveTextContent("Admin"));
  expect(account).toHaveTextContent("AM");
  expect(foot.queryByText(/server on login1/)).toBeNull();
  await userEvent.click(account);
  const menu = await screen.findByRole("menu");
  expect(within(menu).getByRole("menuitem", { name: "Admin" })).toHaveAttribute("href", "/admin/users");
});

test("central mode, plain user: no Admin in the menu", async () => {
  serve(central("user"));
  app("/");
  const account = await within(await sidebar()).findByRole("button", { name: /Anna Martin/ });
  await vi.waitFor(() => expect(account).toHaveTextContent("User"));
  await userEvent.click(account);
  const menu = await screen.findByRole("menu");
  expect(within(menu).queryByRole("menuitem", { name: "Admin" })).toBeNull();
});

test("Sign out in the menu posts the sign-out; a failure says why", async () => {
  const mock = serve({ [ME_URL]: SINGLE_ME, [SIGN_OUT]: () => json(500, { title: "Server error", detail: "boom" }) });
  app("/");
  await userEvent.click(await within(await sidebar()).findByRole("button", { name: /amartin/ }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
  expect(await within(await sidebar()).findByRole("alert")).toHaveTextContent("Could not sign out. boom");
  const out = mock.mock.calls.find(([input]) => String(input).endsWith(SIGN_OUT));
  expect(out?.[1]?.method).toBe("POST");
});

test("the status badge opens the server popover: version, mode, executor and the two links", async () => {
  serve({ [ME_URL]: SINGLE_ME });
  app("/");
  const badge = await within(await sidebar()).findByRole("button", { name: "Spectio 0.0.1 · online" });
  await userEvent.click(badge);
  const info = await screen.findByRole("dialog");
  expect(info).toHaveTextContent("Version0.0.1");
  expect(info).toHaveTextContent("ModeSingle user");
  expect(info).toHaveTextContent("ExecutorLocal");
  expect(info).toHaveTextContent("Server onlogin1");
  expect(within(info).getByRole("link", { name: /Documentation/ })).toHaveAttribute("href", "https://spectio.pages.dev/");
  expect(within(info).getByRole("link", { name: /Report an issue/ })).toHaveAttribute("href", "https://github.com/spectio-org/spectio/issues");
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("central mode: the popover names the mode Central", async () => {
  serve(central("admin"));
  app("/");
  await userEvent.click(await within(await sidebar()).findByRole("button", { name: "Spectio 0.0.1 · online" }));
  const info = await screen.findByRole("dialog");
  await vi.waitFor(() => expect(info).toHaveTextContent("ModeCentral"));
});

test("folded to the rail, the account and the status keep their names", async () => {
  viewport(1024);
  serve({ [ME_URL]: SINGLE_ME });
  app("/");
  const foot = within(await sidebar());
  expect(await foot.findByRole("button", { name: /amartin/ })).toBeInTheDocument();
  expect(await foot.findByRole("button", { name: "Spectio 0.0.1 · online" })).toBeInTheDocument();
});

test("the bootstrap admin is named by their email, not by the server's Unix user", () => {
  const principal = { user: "spectio", uid: 10001, display_name: "spectio", email: "thomas@spectio.test" };
  expect(nameOf({ principal } as unknown as Parameters<typeof nameOf>[0])).toBe("thomas@spectio.test");
  expect(nameOf({ principal: { ...principal, display_name: "Thomas" } } as unknown as Parameters<typeof nameOf>[0])).toBe("Thomas");
  expect(nameOf({ principal: { user: "amartin", uid: 1, display_name: "amartin" } } as unknown as Parameters<typeof nameOf>[0])).toBe("amartin");
});

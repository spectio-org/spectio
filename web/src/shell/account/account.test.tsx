// The sidebar's foot (shell/account): the account link, the server status popover, in single and
// in central mode.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { app, serve, stubStream, viewport } from "../../testing";
import { initialsOf } from "./Avatar";
import { nameOf } from "./ProfileBadge";

const ME_URL = "/api/v1/me";
const PATHS = { config_file: "/c", data_dir: "/d", db_dir: "/b", observed_dir: "/o" };
const SESSION = { started_at: "2026-11-10T07:40:00+00:00", expires_at: null };
const SINGLE_ME = { principal: { user: "amartin", uid: 1000, display_name: "amartin", role: "admin" }, session: SESSION, paths: PATHS };
const central = (role: "admin" | "user") => ({
  "/api/v1/auth/config": { mode: "central", methods: ["oidc"], providers: [] },
  [ME_URL]: {
    principal: { user: "svc", uid: 1000, id: "prn_1", email: "anna.martin@example.org", display_name: "Anna Martin", role, groups: [] },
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
  expect(initialsOf("anna.martin@example.org")).toBe("AM");
  expect(initialsOf("amartin")).toBe("AM");
  expect(initialsOf("x")).toBe("X");
  expect(initialsOf("")).toBe("?");
});

test("single mode: the foot has the account and the status, no host line", async () => {
  serve({ [ME_URL]: SINGLE_ME });
  app("/");
  const foot = within(await sidebar());
  const account = await foot.findByRole("link", { name: /amartin/ });
  expect(account).toHaveTextContent("Single user");
  expect(await foot.findByText("v0.0.1")).toBeInTheDocument();
  expect(foot.queryByText(/server on login1/)).toBeNull(); // in the status popover
  expect(foot.queryByText(/your account/)).toBeNull();
});

test("the account entry is a plain link to /account: no menu, Sign out is on the page", async () => {
  serve({ [ME_URL]: SINGLE_ME });
  const router = app("/");
  const account = await within(await sidebar()).findByRole("link", { name: /amartin/ });
  expect(account).toHaveAttribute("href", "/account");
  expect(account).not.toHaveAttribute("aria-haspopup");
  await userEvent.click(account);
  expect(screen.queryByRole("menu")).toBeNull();
  expect(await screen.findByRole("heading", { level: 1, name: "Account" })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/account");
  expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  expect(within(await sidebar()).getByRole("link", { name: /amartin/ })).toHaveAttribute("aria-current", "page");
});

test("central mode, admin: name and role on the account link; Admin is its own sidebar link", async () => {
  serve(central("admin"));
  app("/");
  const foot = within(await sidebar());
  const account = await foot.findByRole("link", { name: /Anna Martin/ });
  await vi.waitFor(() => expect(account).toHaveTextContent("Admin"));
  expect(account).toHaveTextContent("AM");
  expect(foot.queryByText(/server on login1/)).toBeNull();
  expect(await foot.findByRole("link", { name: "Admin" })).toHaveAttribute("href", "/admin/users");
});

test("central mode, plain user: the role says User and there is no Admin link", async () => {
  serve(central("user"));
  app("/");
  const foot = within(await sidebar());
  const account = await foot.findByRole("link", { name: /Anna Martin/ });
  await vi.waitFor(() => expect(account).toHaveTextContent("User"));
  expect(foot.queryByRole("link", { name: "Admin" })).toBeNull();
});

test("the status badge opens the server popover: version, mode, executor and the two links", async () => {
  serve({ [ME_URL]: SINGLE_ME });
  app("/");
  const badge = await within(await sidebar()).findByRole("button", { name: "Online v0.0.1" });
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
  await userEvent.click(await within(await sidebar()).findByRole("button", { name: "Online v0.0.1" }));
  const info = await screen.findByRole("dialog");
  await vi.waitFor(() => expect(info).toHaveTextContent("ModeCentral"));
});

test("folded to the rail, the account and the status keep their names", async () => {
  viewport(1024);
  serve({ [ME_URL]: SINGLE_ME });
  app("/");
  const foot = within(await sidebar());
  expect(await foot.findByRole("link", { name: /amartin/ })).toBeInTheDocument();
  expect(await foot.findByRole("button", { name: "Online v0.0.1" })).toBeInTheDocument();
});

test("the bootstrap admin is named by their email, not by the server's Unix user", () => {
  const principal = { user: "spectio", uid: 10001, display_name: "spectio", email: "thomas@spectio.test" };
  expect(nameOf({ principal } as unknown as Parameters<typeof nameOf>[0])).toBe("thomas@spectio.test");
  expect(nameOf({ principal: { ...principal, display_name: "Thomas" } } as unknown as Parameters<typeof nameOf>[0])).toBe("Thomas");
  expect(nameOf({ principal: { user: "amartin", uid: 1, display_name: "amartin" } } as unknown as Parameters<typeof nameOf>[0])).toBe("amartin");
});

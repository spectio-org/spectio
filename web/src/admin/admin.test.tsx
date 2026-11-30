// The admin pages (P4 lot 5), central mode: reached only by an instance admin; Users, Groups,
// Audit and Runners against the server's routes.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { app, fetched, json, serve, stubStream, viewport } from "../testing";

beforeEach(() => {
  stubStream();
  viewport(1440);
});
afterEach(() => vi.unstubAllGlobals());

const CENTRAL = { mode: "central", methods: ["oidc"], providers: [{ id: "embl", label: "EMBL" }] };
const me = (role: "admin" | "user") => ({
  principal: { user: "thomas", uid: 1, id: "usr_thomas", role, groups: [] },
  session: { started_at: null, expires_at: null },
  paths: { config_file: "", data_dir: "", db_dir: "", observed_dir: "" },
});
const admin = (more: Record<string, unknown> = {}) => serve({ "/api/v1/auth/config": CENTRAL, "/api/v1/me": me("admin"), ...more });
const USER = (over: Record<string, unknown> = {}) => ({
  principal_id: "usr_alice",
  email: "alice@embl.de",
  instance_role: "user",
  disabled_at: null,
  created_at: "2026-11-01T08:00:00+00:00",
  ...over,
});

test("the Admin link is in the sidebar for an admin only, and not in single mode", async () => {
  serve({});
  app("/");
  await screen.findByRole("navigation", { name: "Main" });
  expect(screen.queryByRole("link", { name: "Admin" })).toBeNull();
});

test("an admin sees the Admin link, which opens Users", async () => {
  admin({ "/api/v1/admin/users": { items: [USER()] } });
  const router = app("/");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("link", { name: "Admin" }));
  await screen.findByRole("heading", { level: 1, name: "Users" });
  expect(router.state.location.pathname).toBe("/admin/users");
  const nav = screen.getByRole("navigation", { name: "Administration" });
  expect(within(nav).getAllByRole("link").map((l) => l.textContent)).toEqual(["Users", "Groups", "Audit", "Runners"]);
});

test("a user who is not an admin gets no Admin link and no page", async () => {
  serve({ "/api/v1/auth/config": CENTRAL, "/api/v1/me": me("user") });
  app("/admin/users");
  expect(await screen.findByText(/Administration is for instance admins/)).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Admin" })).toBeNull();
  expect(screen.queryByRole("navigation", { name: "Administration" })).toBeNull();
});

test("Users: invite by email, then disable after confirming", async () => {
  let items = [USER()];
  const mock = admin({
    "/api/v1/admin/users": (_url: URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        items = [...items, USER({ principal_id: "usr_bob", email: "bob@embl.de" })];
        return json(201, items[1]);
      }
      return json(200, { items });
    },
    "/api/v1/admin/users/usr_alice:disable": () => {
      items = [USER({ disabled_at: "2026-11-30T08:00:00+00:00" })];
      return new Response(null, { status: 204 });
    },
  });
  app("/admin/users");
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText(/^Email address/), "bob@embl.de");
  await user.click(screen.getByRole("button", { name: "Invite" }));
  expect(await screen.findByRole("rowheader", { name: "bob@embl.de" })).toBeInTheDocument();
  const send = mock.mock.calls.find(([, init]) => init?.method === "POST")!;
  expect(JSON.parse(String(send[1]!.body))).toEqual({ email: "bob@embl.de" });

  const open = screen.getByRole("button", { name: "Disable alice@embl.de" });
  await user.click(open);
  const dialog = await screen.findByRole("dialog", { name: "Disable this user?" });
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
  await user.click(within(dialog).getByRole("button", { name: "Disable" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/admin/users/usr_alice:disable"));
  expect(await screen.findByText("Disabled")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Disable alice@embl.de" })).toBeNull();
});

test("Groups: create a group, add and remove a member", async () => {
  let groups = [{ id: "grp_a", name: "genecore", source: "admin", members: [{ principal_id: "usr_alice", role: "member" }], created_at: "2026-11-01T08:00:00+00:00" }];
  const mock = admin({
    "/api/v1/admin/groups/grp_a/members/usr_bob": (_url: URL, init?: RequestInit) => {
      if (init?.method === "PUT") {
        groups = [{ ...groups[0]!, members: [...groups[0]!.members, { principal_id: "usr_bob", role: "member" }] }];
        return json(200, { principal_id: "usr_bob", role: "member" });
      }
      groups = [{ ...groups[0]!, members: groups[0]!.members.filter((m) => m.principal_id !== "usr_bob") }];
      return new Response(null, { status: 204 });
    },
    "/api/v1/admin/groups": (_url: URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        groups = [...groups, { id: "grp_b", name: "sauer-lab", source: "admin", members: [], created_at: "2026-11-30T08:00:00+00:00" }];
        return json(201, groups[1]);
      }
      return json(200, { items: groups });
    },
  });
  app("/admin/groups");
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText(/^New group name/), "sauer-lab");
  await user.click(screen.getByRole("button", { name: "Create group" }));
  expect(await screen.findByRole("heading", { level: 2, name: "sauer-lab" })).toBeInTheDocument();
  expect(JSON.parse(String(mock.mock.calls.find(([, i]) => i?.method === "POST")![1]!.body))).toEqual({ name: "sauer-lab", members: [] });

  await user.type(screen.getByLabelText(/^Add a member to genecore/), "usr_bob");
  await user.click(screen.getAllByRole("button", { name: "Add member" })[0]!);
  const remove = await screen.findByRole("button", { name: "Remove usr_bob from genecore" });
  await user.click(remove);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Remove usr_bob from genecore" })).toBeNull());
  expect(screen.getByRole("button", { name: "Remove usr_alice from genecore" })).toBeInTheDocument();
});

const ENTRY = (n: number, action = "group.created") => ({
  id: `aud_${n}`,
  principal_id: "usr_thomas",
  action,
  object_type: "group",
  object_id: `grp_${n}`,
  diff: { name: `g${n}` },
  ip: null,
  created_at: "2026-11-30T08:00:00+00:00",
});

test("Audit: a table, the older page on request, and the filters in the query", async () => {
  const mock = admin({
    "/api/v1/admin/audit": (url: URL) => {
      const q = url.searchParams;
      if (q.get("action") === "run.shared") return json(200, { items: [ENTRY(9, "run.shared")], next: null });
      return q.get("cursor") ? json(200, { items: [ENTRY(2)], next: null }) : json(200, { items: [ENTRY(1)], next: "cur1" });
    },
  });
  app("/admin/audit");
  const user = userEvent.setup();
  const table = await screen.findByRole("table", { name: "Audit log" });
  expect(within(table).getByText("grp_1", { exact: false })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Load older entries" }));
  await waitFor(() => expect(within(table).getByText("grp_2", { exact: false })).toBeInTheDocument());
  expect(within(table).getByText("grp_1", { exact: false })).toBeInTheDocument();
  expect(fetched(mock)).toContain("/api/v1/admin/audit?limit=50&cursor=cur1");
  expect(screen.queryByRole("button", { name: "Load older entries" })).toBeNull();

  await user.type(screen.getByLabelText("Action"), "run.shared");
  await user.type(screen.getByLabelText("Actor (user ID)"), "usr_thomas");
  await user.click(screen.getByRole("button", { name: "Apply filters" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/admin/audit?limit=50&actor=usr_thomas&action=run.shared"));
  expect(await within(await screen.findByRole("table", { name: "Audit log" })).findByText("grp_9", { exact: false })).toBeInTheDocument();
});

test("Runners: list and revoke after confirming", async () => {
  let runners = [{ id: "rnr_1", host: "login1", version: "0.0.1", status: "connected", online: true }];
  const mock = admin({
    "/api/v1/runners/rnr_1:revoke": () => {
      runners = [];
      return new Response(null, { status: 204 });
    },
    "/api/v1/runners": () => json(200, { runners }),
  });
  app("/admin/runners");
  const user = userEvent.setup();
  expect(await screen.findByText("Online")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Revoke login1" }));
  const dialog = await screen.findByRole("dialog", { name: "Revoke this runner?" });
  await user.click(within(dialog).getByRole("button", { name: "Revoke" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runners/rnr_1:revoke"));
  expect(await screen.findByText("No runner is registered.")).toBeInTheDocument();
});

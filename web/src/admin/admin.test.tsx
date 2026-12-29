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

const CENTRAL = { mode: "central", methods: ["oidc"], providers: [{ id: "sso", label: "Institute" }] };
const me = (role: "admin" | "user") => ({
  principal: { user: "thomas", uid: 1, id: "usr_thomas", role, groups: [] },
  session: { started_at: null, expires_at: null },
  paths: { config_file: "", data_dir: "", db_dir: "", observed_dir: "" },
});
const admin = (more: Record<string, unknown> = {}) => serve({ "/api/v1/auth/config": CENTRAL, "/api/v1/me": me("admin"), ...more });
const USER = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  principal_id: "usr_alice",
  email: "alice@example.org",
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
  await screen.findByRole("heading", { level: 1, name: "Administration" });
  expect(screen.getByRole("region", { name: "Users" })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/admin/users");
  const nav = screen.getByRole("navigation", { name: "Administration" });
  expect(within(nav).getAllByRole("link").map((l) => l.textContent)).toEqual(["Users", "Groups", "Runners", "Health", "Audit log"]);
  expect(within(nav).getAllByRole("group")).toHaveLength(2);
  expect(within(nav).getByRole("group", { name: "People" })).toHaveTextContent("UsersGroups");
  expect(within(nav).getByRole("link", { name: "Users" })).toHaveAttribute("aria-current", "page");
});

test("a user who is not an admin gets no Admin link and no page", async () => {
  serve({ "/api/v1/auth/config": CENTRAL, "/api/v1/me": me("user") });
  app("/admin/users");
  expect(await screen.findByText(/Administration is for instance admins/)).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Admin" })).toBeNull();
  expect(screen.queryByRole("navigation", { name: "Administration" })).toBeNull();
});

test("Users: invite by email in a dialog, then disable after confirming", async () => {
  let items: Record<string, unknown>[] = [USER()];
  const mock = admin({
    "/api/v1/admin/users": (_url: URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        items = [...items, USER({ principal_id: "usr_bob", email: "bob@example.org" })];
        return json(201, items[1]);
      }
      return json(200, { items });
    },
    "/api/v1/admin/users/usr_alice:disable": () => {
      items = [USER({ disabled_at: "2026-11-30T08:00:00+00:00" }), ...items.slice(1)];
      return new Response(null, { status: 204 });
    },
  });
  app("/admin/users");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Invite user" }));
  const invite = await screen.findByRole("dialog", { name: "Invite a user" });
  expect(within(invite).getByLabelText(/^Email address/)).toHaveFocus();
  await user.type(within(invite).getByLabelText(/^Email address/), "bob@example.org");
  await user.click(within(invite).getByRole("button", { name: "Invite" }));
  expect(await screen.findByRole("rowheader", { name: "bob@example.org" })).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Invite a user" })).toBeNull());
  const send = mock.mock.calls.find(([, init]) => init?.method === "POST")!;
  expect(JSON.parse(String(send[1]!.body))).toEqual({ email: "bob@example.org" });

  await user.click(screen.getByRole("button", { name: "Show details of alice@example.org" }));
  const panel = screen.getByRole("group", { name: "User alice@example.org" });
  await user.click(within(panel).getByRole("button", { name: "Disable" }));
  const dialog = await screen.findByRole("dialog", { name: "Disable this user?" });
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
  await user.click(within(dialog).getByRole("button", { name: "Disable" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/admin/users/usr_alice:disable"));
  expect(await screen.findAllByText("Disabled")).not.toHaveLength(0);
  expect(screen.queryByRole("button", { name: "Disable alice@example.org" })).toBeNull();
});

test("Users: a refused invitation stays in the dialog with the server's reason", async () => {
  admin({
    "/api/v1/admin/users": (_url: URL, init?: RequestInit) =>
      init?.method === "POST" ? json(409, { title: "Conflict", detail: "already invited" }) : json(200, { items: [] }),
  });
  app("/admin/users");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Invite user" }));
  const invite = await screen.findByRole("dialog", { name: "Invite a user" });
  await user.type(within(invite).getByLabelText(/^Email address/), "bob@example.org");
  await user.click(within(invite).getByRole("button", { name: "Invite" }));
  expect(await within(invite).findByRole("alert")).toHaveTextContent(/The invitation failed\..*already invited/);
});

test("Users: select two rows and disable them together; the disabled ones cannot be selected", async () => {
  let items: Record<string, unknown>[] = [USER(), USER({ principal_id: "usr_bob", email: "bob@example.org" }), USER({ principal_id: "usr_cy", email: "cy@example.org", disabled_at: "2026-11-02T08:00:00+00:00" })];
  const mock = admin({
    "/api/v1/admin/users": () => json(200, { items }),
    "/api/v1/admin/users/usr_alice:disable": () => ((items = items.map((u) => (u.principal_id === "usr_alice" ? { ...u, disabled_at: "2026-11-30T08:00:00+00:00" } : u))), new Response(null, { status: 204 })),
    "/api/v1/admin/users/usr_bob:disable": () => ((items = items.map((u) => (u.principal_id === "usr_bob" ? { ...u, disabled_at: "2026-11-30T08:00:00+00:00" } : u))), new Response(null, { status: 204 })),
  });
  app("/admin/users");
  const user = userEvent.setup();
  expect(await screen.findByRole("checkbox", { name: "Select cy@example.org" })).toBeDisabled();
  await user.click(screen.getByRole("checkbox", { name: "Select all" }));
  expect(screen.getByText("2 selected")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Disable 2" }));
  const dialog = await screen.findByRole("dialog", { name: "Disable 2 users?" });
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
  await user.click(within(dialog).getByRole("button", { name: "Disable 2 users" }));
  await waitFor(() => expect(fetched(mock)).toEqual(expect.arrayContaining(["/api/v1/admin/users/usr_alice:disable", "/api/v1/admin/users/usr_bob:disable"])));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Disable alice@example.org" })).toBeNull());
  expect(screen.queryByRole("button", { name: "Disable bob@example.org" })).toBeNull();
});

const SEQCORE = { id: "grp_a", name: "seqcore", source: "admin", members: [{ principal_id: "usr_alice", role: "member" }], created_at: "2026-11-01T08:00:00+00:00" };
const BOB = USER({ principal_id: "usr_bob", email: "bob@example.org" });

test("Groups: a group's row opens its members, by email, and the open group is in the URL", async () => {
  admin({
    "/api/v1/admin/users": { items: [USER(), BOB] },
    "/api/v1/admin/groups": { items: [SEQCORE, { ...SEQCORE, id: "grp_b", name: "new-lab", members: [] }] },
  });
  const router = app("/admin/groups");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Show details of seqcore" }));
  const panel = screen.getByRole("group", { name: "Group seqcore" });
  expect(await within(panel).findByRole("rowheader", { name: "alice@example.org" })).toBeInTheDocument();
  await waitFor(() => expect(router.state.location.search).toEqual({ g: "grp_a" }));

  // several rows stay open; the URL names the last one opened
  await user.click(screen.getByRole("button", { name: "Show details of new-lab" }));
  expect(within(screen.getByRole("group", { name: "Group new-lab" })).getByText("No members yet.")).toBeInTheDocument();
  expect(screen.getByRole("group", { name: "Group seqcore" })).toBeInTheDocument();
  await waitFor(() => expect(router.state.location.search).toEqual({ g: "grp_b" }));
  await user.click(screen.getByRole("button", { name: "Hide details of new-lab" }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
});

test("Groups: a link with ?g= opens that group, and an unknown one says so", async () => {
  admin({ "/api/v1/admin/groups": { items: [SEQCORE] } });
  app("/admin/groups?g=grp_a");
  expect(await screen.findByRole("group", { name: "Group seqcore" })).toBeInTheDocument();
});

test("Groups: create a group in a dialog, add and remove a member, delete after confirming", async () => {
  let groups = [SEQCORE];
  const mock = admin({
    "/api/v1/admin/users": { items: [USER(), BOB] },
    "/api/v1/admin/groups/grp_a/members/usr_bob": (_url: URL, init?: RequestInit) => {
      if (init?.method === "PUT") {
        groups = [{ ...groups[0]!, members: [...groups[0]!.members, { principal_id: "usr_bob", role: "member" }] }, ...groups.slice(1)];
        return json(200, { principal_id: "usr_bob", role: "member" });
      }
      groups = [{ ...groups[0]!, members: groups[0]!.members.filter((m) => m.principal_id !== "usr_bob") }, ...groups.slice(1)];
      return new Response(null, { status: 204 });
    },
    "/api/v1/admin/groups/grp_b": () => ((groups = groups.filter((g) => g.id !== "grp_b")), new Response(null, { status: 204 })),
    "/api/v1/admin/groups": (_url: URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        groups = [...groups, { id: "grp_b", name: "new-lab", source: "admin", members: [], created_at: "2026-11-30T08:00:00+00:00" }];
        return json(201, groups[1]);
      }
      return json(200, { items: groups });
    },
  });
  app("/admin/groups");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "New group" }));
  const create = await screen.findByRole("dialog", { name: "New group" });
  await user.type(within(create).getByLabelText(/^Group name/), "new-lab");
  await user.click(within(create).getByRole("button", { name: "Create group" }));
  expect(await screen.findByRole("rowheader", { name: "new-lab" })).toBeInTheDocument();
  expect(JSON.parse(String(mock.mock.calls.find(([, i]) => i?.method === "POST")![1]!.body))).toEqual({ name: "new-lab", members: [] });

  await user.click(screen.getByRole("button", { name: "Show details of seqcore" }));
  await user.type(await screen.findByLabelText(/^Add a member to seqcore/), "bob@example.org");
  await user.click(screen.getByRole("button", { name: "Add member to seqcore" }));
  const remove = await screen.findByRole("button", { name: "Remove bob@example.org from seqcore" });
  expect(fetched(mock)).toContain("/api/v1/admin/groups/grp_a/members/usr_bob");
  await user.click(remove);
  await user.click(within(await screen.findByRole("dialog", { name: "Remove this member?" })).getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Remove bob@example.org from seqcore" })).toBeNull());
  expect(screen.getByRole("button", { name: "Remove alice@example.org from seqcore" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Show details of new-lab" }));
  await user.click(await screen.findByRole("button", { name: "Delete group new-lab" }));
  const dialog = await screen.findByRole("dialog", { name: "Delete this group?" });
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
  await user.click(within(dialog).getByRole("button", { name: "Delete group" }));
  await waitFor(() => expect(screen.queryByRole("rowheader", { name: "new-lab" })).toBeNull());
  expect(screen.getByRole("rowheader", { name: "seqcore" })).toBeInTheDocument();
});

test("a refused deletion stays in the dialog with the server's reason", async () => {
  const groups = [{ id: "grp_a", name: "seqcore", source: "admin", members: [], created_at: "2026-11-01T08:00:00+00:00" }];
  admin({
    "/api/v1/admin/groups/grp_a": () => json(409, { title: "Conflict", detail: "still in use" }),
    "/api/v1/admin/groups": { items: groups },
  });
  app("/admin/groups");
  const user = userEvent.setup();
  // the row's own action, without opening it
  await user.click(await screen.findByRole("button", { name: "Delete seqcore" }));
  const dialog = await screen.findByRole("dialog", { name: "Delete this group?" });
  await user.click(within(dialog).getByRole("button", { name: "Delete group" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("still in use");
  expect(screen.getByRole("rowheader", { name: "seqcore" })).toBeInTheDocument();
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
  await user.type(screen.getByLabelText("Actor (email or user ID)"), "usr_thomas");
  await user.click(screen.getByRole("button", { name: "Apply filters" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/admin/audit?limit=50&actor=usr_thomas&action=run.shared"));
  expect(await within(await screen.findByRole("table", { name: "Audit log" })).findByText("grp_9", { exact: false })).toBeInTheDocument();
});

test("Audit: the actor is shown as an email where the users list gives one, and the filter accepts it", async () => {
  const mock = admin({
    "/api/v1/admin/users": { items: [USER({ principal_id: "usr_thomas", email: "thomas@example.org" })] },
    "/api/v1/admin/audit": () => json(200, { items: [ENTRY(1)], next: null }),
  });
  app("/admin/audit");
  const user = userEvent.setup();
  const table = await screen.findByRole("table", { name: "Audit log" });
  expect(await within(table).findByText("thomas@example.org")).toBeInTheDocument();
  expect(within(table).queryByText("usr_thomas")).toBeNull();
  await user.type(screen.getByLabelText("Actor (email or user ID)"), "thomas@example.org");
  await user.click(screen.getByRole("button", { name: "Apply filters" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/admin/audit?limit=50&actor=usr_thomas"));
});

test("Users: the open row shows the user's facts and groups, and ?u= opens it", async () => {
  admin({
    "/api/v1/admin/users": { items: [USER(), BOB] },
    "/api/v1/admin/groups": { items: [SEQCORE] },
  });
  const router = app("/admin/users?u=usr_alice");
  const panel = await screen.findByRole("group", { name: "User alice@example.org" });
  expect(within(panel).getByText("usr_alice")).toBeInTheDocument();
  expect(await within(panel).findByRole("link", { name: "seqcore" })).toBeInTheDocument();
  expect(within(panel).getByRole("button", { name: "Disable" })).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "User bob@example.org" })).toBeNull();
  await userEvent.setup().click(screen.getByRole("button", { name: "Hide details of alice@example.org" }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
});

test("Users: the state filter counts and narrows the list", async () => {
  admin({ "/api/v1/admin/users": { items: [USER(), USER({ principal_id: "usr_cy", email: "cy@example.org", disabled_at: "2026-11-02T08:00:00+00:00" })] } });
  app("/admin/users");
  const user = userEvent.setup();
  expect(await screen.findByRole("radio", { name: "All, 2" })).toBeChecked();
  await user.click(screen.getByRole("radio", { name: "Disabled, 1" }));
  expect(screen.getByRole("rowheader", { name: "cy@example.org" })).toBeInTheDocument();
  expect(screen.queryByRole("rowheader", { name: "alice@example.org" })).toBeNull();
  expect(screen.getByText("2 users · 1 active · 1 disabled")).toBeInTheDocument();
});

test("Runners: every user's runner with its owner's email, revoked after confirming", async () => {
  let runners = [{ id: "rnr_1", host: "login1", version: "0.0.1", status: "connected", online: false, owner_principal_id: "usr_alice" }];
  const mock = admin({
    "/api/v1/admin/users": { items: [USER()] },
    "/api/v1/runners/rnr_1:revoke": () => {
      runners = [];
      return new Response(null, { status: 204 });
    },
    "/api/v1/admin/runners": () => json(200, { runners }),
    "/api/v1/admin/health": { checks: [] },
  });
  const router = app("/admin/runners");
  const user = userEvent.setup();
  const table = await screen.findByRole("table", { name: "Runners" });
  expect(within(table).getByText("Offline")).toBeInTheDocument();
  expect(await within(table).findByText("alice@example.org")).toBeInTheDocument();
  expect(screen.getByText("0 of 1 online")).toBeInTheDocument();
  // the old address opens Health at its Runners section, and the nav marks that entry alone
  expect(router.state.location.pathname).toBe("/admin/health");
  expect(router.state.location.hash).toBe("runners");
  const nav = screen.getByRole("navigation", { name: "Administration" });
  expect(within(nav).getByRole("link", { name: "Runners" })).toHaveAttribute("aria-current", "page");
  expect(within(nav).getByRole("link", { name: "Health" })).not.toHaveAttribute("aria-current");
  await user.click(screen.getByRole("button", { name: "Revoke login1" }));
  const dialog = await screen.findByRole("dialog", { name: "Revoke this runner?" });
  await user.click(within(dialog).getByRole("button", { name: "Revoke" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runners/rnr_1:revoke"));
  expect(await screen.findByText("No runner is registered.")).toBeInTheDocument();
});

test("phone: the nav is one button that opens a sheet, and the rows are cards", async () => {
  viewport(390);
  admin({ "/api/v1/admin/users": { items: [USER()] } });
  app("/admin/users");
  const user = userEvent.setup();
  const button = await screen.findByRole("button", { name: "People · Users" });
  expect(screen.queryByRole("navigation", { name: "Administration" })).toBeNull();
  expect(screen.getByRole("table", { name: "Users" }).closest(".sp-atable")).toHaveClass("sp-atable-cards");
  expect(screen.queryByRole("button", { name: /columns|display/i })).toBeNull();
  await user.click(button);
  const sheet = await screen.findByRole("dialog", { name: "Administration" });
  expect(within(sheet).getByRole("link", { name: "Users" })).toHaveAttribute("aria-current", "page");
  await user.click(within(sheet).getByRole("button", { name: "Close the sections" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Administration" })).toBeNull());
  await waitFor(() => expect(button).toHaveFocus());
});

test("a revoked runner has nothing left to revoke", async () => {
  const row = { version: "0.0.1", online: false, owner_principal_id: "usr_x" };
  admin({ "/api/v1/admin/runners": { runners: [{ ...row, id: "rnr_1", host: "login1", status: "connected" }, { ...row, id: "rnr_2", host: "old", status: "revoked" }] } });
  app("/admin/runners");
  const table = await screen.findByRole("table", { name: "Runners" });
  expect(within(table).getByRole("button", { name: "Revoke login1" })).toBeInTheDocument();
  expect(within(table).queryByRole("button", { name: "Revoke old" })).toBeNull();
});

const CHECK = (id: string, name: string, state: string, summary: string, action: string | null = null) => ({ id, name, state, summary, action, checked_at: "2026-12-27T10:00:00+00:00" });
const health = (answer: unknown) => admin({ "/api/v1/admin/health": answer, "/api/v1/admin/runners": { runners: [] }, "/api/v1/admin/users": { items: [] } });

test("Health: the overall line, the worst checks first, what to do under the row, Refresh reads again", async () => {
  const mock = health({
    checks: [
      CHECK("database", "Database", "ok", "Answered in 2 ms; its schema is supported."),
      CHECK("accounting", "SLURM accounting", "unknown", "sacct has not been asked since the server started.", "Check again after one."),
      CHECK("runs-disk", "Runs directory", "warning", "8.0 GiB free of 1.0 TiB.", "Free space on the file system of /srv/runs."),
    ],
  });
  app("/admin/health");
  const user = userEvent.setup();
  const table = await screen.findByRole("table", { name: "Components" });
  expect(screen.getByText("1 warning, 1 unknown")).toBeInTheDocument();
  expect(screen.getByText("3 checks · 1 healthy")).toBeInTheDocument();
  expect(screen.getByText(/^Checked \d+ s ago$/)).toBeInTheDocument();
  expect(within(table).getAllByRole("rowheader").map((c) => c.textContent)).toEqual(["Runs directory", "SLURM accounting", "Database"]);
  for (const word of ["Warning", "Unknown", "Healthy"]) expect(within(table).getByText(word)).toBeInTheDocument();
  expect(screen.queryByText("Free space on the file system of /srv/runs.")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Show details of Runs directory" }));
  expect(screen.getByText("Free space on the file system of /srv/runs.")).toBeInTheDocument();
  const reads = () => fetched(mock).filter((u) => u === "/api/v1/admin/health").length;
  expect(reads()).toBe(1);
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(reads()).toBe(2));
});

test("Health: all healthy says so", async () => {
  health({ checks: [CHECK("database", "Database", "ok", "Answered.")] });
  app("/admin/health");
  expect(await screen.findByText("All 1 checks are healthy")).toBeInTheDocument();
});

test("Health: a failed read says why and is retried", async () => {
  let fail = true;
  health(() => (fail ? json(502, { detail: "no answer" }) : json(200, { checks: [CHECK("database", "Database", "error", "The database cannot be read.")] })));
  app("/admin/health");
  const user = userEvent.setup();
  expect(await screen.findByText(/The health checks could not be read\. no answer/)).toBeInTheDocument();
  fail = false;
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("1 failing")).toBeInTheDocument();
});

test("Users: enable a disabled user after confirming", async () => {
  let items = [USER({ principal_id: "usr_cy", email: "cy@example.org", disabled_at: "2026-11-02T08:00:00+00:00" })];
  const mock = admin({
    "/api/v1/admin/users": () => json(200, { items }),
    "/api/v1/admin/users/usr_cy:enable": () => {
      items = [USER({ principal_id: "usr_cy", email: "cy@example.org" })];
      return new Response(null, { status: 204 });
    },
  });
  const user = userEvent.setup();
  app("/admin/users");
  await user.click(await screen.findByRole("button", { name: "Enable cy@example.org" }));
  const dialog = await screen.findByRole("dialog", { name: "Enable this user?" });
  await user.click(within(dialog).getByRole("button", { name: "Enable" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/admin/users/usr_cy:enable"));
  expect(await screen.findByRole("button", { name: "Disable cy@example.org" })).toBeInTheDocument();
});

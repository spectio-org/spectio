// Run sharing and history in central mode (P4 lots 4 and 5): the owner's Share dialog, the
// "Shared with" chip for readers, the History tab; none of it in single mode.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, app, fetched, json, run, serve, stubStream, viewport } from "../testing";

beforeEach(() => {
  stubStream();
  viewport(1440);
});
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const CENTRAL = { mode: "central", methods: ["oidc"], providers: [{ id: "embl", label: "EMBL" }] };
const me = (id: string) => ({
  principal: { user: "alice", uid: 1, id, role: "user", groups: [{ id: "grp_a", name: "genecore" }, { id: "grp_b", name: "sauer-lab" }] },
  session: { started_at: null, expires_at: null },
  paths: { config_file: "", data_dir: "", db_dir: "", observed_dir: "" },
});

/** A run owned by `usr_alice`, shared with `shared`, read by `reader`. */
function central(reader: string, shared: { id: string; name: string }[] = [], more: Record<string, unknown> = {}) {
  return serve({
    "/api/v1/auth/config": CENTRAL,
    "/api/v1/me": me(reader),
    [`${URL_}/processes`]: { items: [] },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: { items: [], next: null },
    [`${URL_}/shares`]: { items: shared.map((group) => ({ group, shared_by: "usr_alice", created_at: "2026-11-30T08:00:00+00:00" })) },
    [`${URL_}/history`]: {
      items: [
        { seq: 3, type: "spectio.run.shared", actor_principal_id: "usr_alice", actor_kind: "user", payload: { group: "grp_a" }, created_at: "2026-11-30T08:00:00+00:00" },
        { seq: 5, type: "spectio.run.cancelled", actor_principal_id: "usr_bob", actor_kind: "user", payload: null, created_at: "2026-11-30T09:00:00+00:00" },
      ],
    },
    [URL_]: { ...DETAIL, ...run({ owner_principal_id: "usr_alice" }), params: {} },
    ...more,
  });
}

test("the owner shares with a group from the dialog, and the chip names it", async () => {
  let shared: { id: string; name: string }[] = [];
  const mock = central("usr_alice", [], {
    [`${URL_}/shares`]: (_url: URL, init?: RequestInit) => {
      if (init?.method === "PUT") {
        shared = [{ id: "grp_a", name: "genecore" }];
        return json(200, { group: shared[0], shared_by: "usr_alice", created_at: "x" });
      }
      return json(200, { items: shared.map((group) => ({ group, shared_by: "usr_alice", created_at: "x" })) });
    },
  });
  app(`/runs/${ID}`);
  const user = userEvent.setup();
  const share = await screen.findByRole("button", { name: "Share" });
  await user.click(share);
  const dialog = await screen.findByRole("dialog", { name: "Share this run" });
  expect(dialog).toHaveAttribute("aria-modal", "true");
  const box = within(dialog).getByRole("checkbox", { name: "genecore" });
  expect(within(dialog).getByRole("checkbox", { name: "sauer-lab" })).not.toBeChecked();
  await user.click(box);
  await waitFor(() => expect(box).toBeChecked());
  expect(mock).toHaveBeenCalledWith(`${URL_}/shares/grp_a`, expect.objectContaining({ method: "PUT" }));
  await user.click(within(dialog).getByRole("button", { name: "Done" }));
  expect(await screen.findByText("Shared with genecore")).toBeInTheDocument();
  await waitFor(() => expect(share).toHaveFocus());
});

test("unticking removes the share", async () => {
  const mock = central("usr_alice", [{ id: "grp_a", name: "genecore" }], {
    [`${URL_}/shares/grp_a`]: () => new Response(null, { status: 204 }),
  });
  app(`/runs/${ID}`);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Share" }));
  await user.click(await screen.findByRole("checkbox", { name: "genecore" }));
  await waitFor(() => expect(fetched(mock)).toContain(`/api/v1/runs/${ID}/shares/grp_a`));
  expect(mock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(true);
});

test("a reader who is not the owner sees the chip and no Share control", async () => {
  central("usr_carol", [{ id: "grp_a", name: "genecore" }]);
  app(`/runs/${ID}`);
  expect(await screen.findByText("Shared with genecore")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
});

test("the History tab lists the actions with their actors", async () => {
  central("usr_alice");
  app(`/runs/${ID}?tab=history`);
  const table = await screen.findByRole("table", { name: "History of the run" });
  expect(within(table).getByText("Shared with group grp_a")).toBeInTheDocument();
  expect(within(table).getByText("You")).toBeInTheDocument();
  expect(within(table).getByText("usr_bob")).toBeInTheDocument();
  expect(within(table).getByText("cancelled")).toBeInTheDocument();
});

test("single mode shows no Share, no chip and no History tab", async () => {
  const mock = serve({
    [`${URL_}/processes`]: { items: [] },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: { items: [], next: null },
    [URL_]: { ...DETAIL, ...run({ owner_principal_id: "usr_alice" }), params: {} },
  });
  app(`/runs/${ID}`);
  await screen.findByRole("heading", { level: 1 });
  expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
  expect(screen.queryByRole("tab", { name: "History" })).toBeNull();
  // the avatar in the sidebar reads /me once; nothing else does in single mode
  expect(fetched(mock).some((u) => u.includes("/shares") || u.includes("/history"))).toBe(false);
  expect(fetched(mock).filter((u) => u === "/api/v1/me")).toHaveLength(1);
});

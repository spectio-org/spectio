// The picture on the Account page: shown in the sidebar, top bar and card; changed by a file that is
// previewed then saved; refused with a message under the buttons; removed or swapped for the
// sign-in provider's.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { app, json, serve, stubStream, viewport } from "../testing";

const ME_URL = "/api/v1/me";
const AVATAR = "/api/v1/me/avatar";
const PATHS = { config_file: "/c", data_dir: "/d", db_dir: "/b", observed_dir: "/o" };
const SESSION = { started_at: "2026-11-10T07:40:00+00:00", expires_at: null };
const PERSON = { user: "svc", uid: 1000, id: "usr_1", email: "anna.martin@example.org", display_name: "Anna Martin", role: "user", groups: [] };
const me = (extra: Record<string, unknown>) => ({ principal: { ...PERSON, ...extra }, session: SESSION, paths: PATHS });
const NONE = { avatar_url: null, avatar_source: null, avatar_has_provider: false };
const PROVIDER = { avatar_url: "/api/v1/users/usr_1/avatar?v=0", avatar_source: "provider", avatar_has_provider: true };
const UPLOAD = { avatar_url: "/api/v1/users/usr_1/avatar?v=5", avatar_source: "upload", avatar_has_provider: true };
const CENTRAL = { "/api/v1/auth/config": { mode: "central", methods: ["oidc"], providers: [] } };
const png = () => new File([new Uint8Array([137, 80, 78, 71])], "me.png", { type: "image/png" });

beforeEach(() => {
  stubStream();
  window.localStorage.clear();
  viewport(1440);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() }));
});
afterEach(() => vi.unstubAllGlobals());

const user = () => userEvent.setup({ applyAccept: false });
const card = async () => (await screen.findByRole("heading", { name: "Account", level: 3 })).closest("section")!;

test("the picture shows in the sidebar, the top bar and the account card", async () => {
  serve({ ...CENTRAL, [ME_URL]: me(PROVIDER) });
  app("/account");
  const where = await card();
  await waitFor(() => expect(within(where).getByRole("button", { name: "Change photo" })).toBeInTheDocument());
  await waitFor(() => expect(document.querySelectorAll(`img[src="${PROVIDER.avatar_url}"]`).length).toBe(3));
  expect(document.querySelector("header.sp-topbar img")).not.toBeNull();
  expect(document.querySelector(".sp-sidebar img")).not.toBeNull();
});

test("with no picture the initials show and there is nothing to remove", async () => {
  serve({ ...CENTRAL, [ME_URL]: me(NONE) });
  app("/account");
  const where = await card();
  expect(where.querySelector("img")).toBeNull();
  expect(within(where).getByText("AM")).toBeInTheDocument();
  expect(within(where).queryByRole("button", { name: /Remove photo|sign-in photo/ })).toBeNull();
});

test("a chosen file is previewed, then saved with its own type, and every avatar reads /me again", async () => {
  let now: Record<string, unknown> = NONE;
  const mock = serve({
    ...CENTRAL,
    [ME_URL]: () => json(200, me(now)),
    [AVATAR]: () => ((now = UPLOAD), json(200, UPLOAD)),
  });
  app("/account");
  const where = await card();
  await user().upload(within(where).getByLabelText("Photo file"), png());
  expect(where.querySelector("img")).toHaveAttribute("src", "blob:preview");
  expect(mock.mock.calls.some(([u]) => String(u).endsWith(AVATAR))).toBe(false); // not sent yet
  await user().click(within(where).getByRole("button", { name: "Save photo" }));
  const put = mock.mock.calls.find(([u]) => String(u).endsWith(AVATAR));
  expect(put?.[1]?.method).toBe("PUT");
  expect((put?.[1]?.headers as Record<string, string>)["Content-Type"]).toBe("image/png");
  await waitFor(() => expect(document.querySelectorAll(`img[src="${UPLOAD.avatar_url}"]`).length).toBe(3));
  expect(within(where).getByRole("status")).toHaveTextContent("Photo saved.");
  expect(within(where).getByRole("button", { name: "Change photo" })).toHaveFocus();
  expect(within(where).getByRole("button", { name: "Use my sign-in photo" })).toBeInTheDocument();
});

test("Cancel drops the preview and sends nothing", async () => {
  const mock = serve({ ...CENTRAL, [ME_URL]: me(NONE) });
  app("/account");
  const where = await card();
  await user().upload(within(where).getByLabelText("Photo file"), png());
  await user().click(within(where).getByRole("button", { name: "Cancel" }));
  expect(where.querySelector("img")).toBeNull();
  expect(within(where).getByRole("button", { name: "Change photo" })).toHaveFocus();
  expect(mock.mock.calls.some(([u]) => String(u).endsWith(AVATAR))).toBe(false);
});

test("a file that is not a PNG, JPEG or WebP is refused under the buttons", async () => {
  serve({ ...CENTRAL, [ME_URL]: me(NONE) });
  app("/account");
  const where = await card();
  await user().upload(within(where).getByLabelText("Photo file"), new File(["<svg/>"], "x.svg", { type: "image/svg+xml" }));
  expect(await within(where).findByRole("alert")).toHaveTextContent("Choose a PNG, JPEG or WebP image.");
  expect(within(where).queryByRole("button", { name: "Save photo" })).toBeNull();
});

test("a file over 1 MB is refused", async () => {
  serve({ ...CENTRAL, [ME_URL]: me(NONE) });
  app("/account");
  const where = await card();
  const big = new File([new Uint8Array(1048577)], "big.png", { type: "image/png" });
  await user().upload(within(where).getByLabelText("Photo file"), big);
  expect(await within(where).findByRole("alert")).toHaveTextContent("too large");
});

test("the server's refusal is written under the buttons and the old picture stays", async () => {
  serve({
    ...CENTRAL,
    [ME_URL]: me(PROVIDER),
    [AVATAR]: () => json(415, { type: "/problems/unsupported-media-type", title: "Unsupported media type", detail: "no" }),
  });
  app("/account");
  const where = await card();
  await user().upload(within(where).getByLabelText("Photo file"), png());
  await user().click(within(where).getByRole("button", { name: "Save photo" }));
  expect(await within(where).findByRole("alert")).toHaveTextContent("The server does not accept that image");
  expect(within(where).getByRole("button", { name: "Save photo" })).toBeInTheDocument(); // can retry or cancel
});

test("Use my sign-in photo removes the upload", async () => {
  let now: Record<string, unknown> = UPLOAD;
  const mock = serve({
    ...CENTRAL,
    [ME_URL]: () => json(200, me(now)),
    [AVATAR]: () => ((now = PROVIDER), new Response(null, { status: 204 })),
  });
  app("/account");
  const where = await card();
  await user().click(await within(where).findByRole("button", { name: "Use my sign-in photo" }));
  const del = mock.mock.calls.find(([u]) => String(u).endsWith(AVATAR));
  expect(del?.[1]?.method).toBe("DELETE");
  await waitFor(() => expect(within(where).queryByRole("button", { name: "Use my sign-in photo" })).toBeNull());
  expect(where.querySelector("img")).toHaveAttribute("src", PROVIDER.avatar_url);
  expect(within(where).getByRole("status")).toHaveTextContent("Photo removed.");
});

test("with no provider picture the button says Remove photo", async () => {
  serve({ ...CENTRAL, [ME_URL]: me({ ...UPLOAD, avatar_has_provider: false }) });
  app("/account");
  const where = await card();
  expect(await within(where).findByRole("button", { name: "Remove photo" })).toBeInTheDocument();
});

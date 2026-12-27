import { MantineProvider } from "@mantine/core";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { RouteError, createAppRouter } from "../routes";
import { DETAIL, json, run, serve, viewport } from "../testing";
import { THEME_KEY, providerProps } from "./theme";

const VERSION = {
  version: "0.0.1",
  node: "login1",
  runs_root: "/scratch/alice/spectio-runs",
  account: "amartin",
  executor: "slurm",
};

function app(path = "/") {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(
    <MantineProvider {...providerProps}>
      <RouterProvider router={router} />
    </MantineProvider>,
  );
  return router;
}

beforeEach(() => {
  window.localStorage.clear();
  viewport(1440);
  // VERSION for GET /version only: any other path (/launch reads /execution-profiles) is a 404 problem
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/api/v1/version")
        ? new Response(JSON.stringify(VERSION), { status: 200 })
        : new Response(JSON.stringify({ title: "Not found", detail: "no such path" }), { status: 404 }),
    ),
  );
});
afterEach(() => vi.unstubAllGlobals());

test("theme toggle is a button and switches the scheme", async () => {
  app();
  const toggle = await screen.findByRole("switch", { name: "Dark theme" });
  expect(toggle.tagName).toBe("BUTTON");
  expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(document.documentElement).toHaveAttribute("data-mantine-color-scheme", "light");

  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-checked", "true");
  expect(document.documentElement).toHaveAttribute("data-mantine-color-scheme", "dark");
  expect(window.localStorage.getItem(THEME_KEY)).toBe("dark");

  await userEvent.click(toggle);
  expect(document.documentElement).toHaveAttribute("data-mantine-color-scheme", "light");
});

test("sidebar folds with a button[aria-expanded]", async () => {
  app();
  const fold = await screen.findByRole("button", { name: "Fold the sidebar" });
  expect(fold).toHaveAttribute("aria-expanded", "true");
  const items = document.getElementById(fold.getAttribute("aria-controls")!);
  expect(items).not.toBeNull();
  const sidebar = screen.getByRole("navigation", { name: "Main" });
  expect(within(sidebar).getByText("Workspace")).toBeVisible();

  await userEvent.click(fold);
  expect(fold).toHaveAttribute("aria-expanded", "false");
  expect(fold).toHaveAccessibleName("Unfold the sidebar");
  // the eyebrow fades out with the fold and leaves the accessibility tree
  expect(within(sidebar).getByText("Workspace")).toHaveAttribute("aria-hidden", "true");
  // Folded to the rail, every link keeps its name.
  for (const name of ["Home", "Runs", "Launch", "Compute"]) {
    expect(within(sidebar).getByRole("link", { name })).toBeInTheDocument();
  }
  expect(within(sidebar).queryByRole("link", { name: "Profiles" })).toBeNull(); // they are on the Compute page
  // The server's node is in the status popover, not in the sidebar's foot.
  expect(within(sidebar).queryByText(/server on login1/)).toBeNull();
});

test("the tablet rail is folded by default", async () => {
  viewport(1024);
  app();
  const fold = await screen.findByRole("button", { name: "Unfold the sidebar" });
  expect(fold).toHaveAttribute("aria-expanded", "false");
});

test("below 768 px the tab bar replaces the sidebar", async () => {
  viewport(390);
  app("/launch");
  const tabs = await screen.findByRole("navigation", { name: "Main" });
  expect(screen.queryByRole("button", { name: /the sidebar/ })).toBeNull();
  expect(screen.getAllByRole("navigation", { name: "Main" })).toHaveLength(1);
  expect(tabs).toHaveAttribute("data-shell", "tabbar");
  expect(within(tabs).getByRole("link", { name: "Launch" })).toHaveAttribute("aria-current", "page");
  expect(within(tabs).getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
  // Performance and Compute are in the More sheet (ui-spec §4.12).
  expect(within(tabs).queryByRole("link", { name: "Compute" })).toBeNull();
  await userEvent.click(within(tabs).getByRole("button", { name: "More" }));
  const more = await screen.findByRole("navigation", { name: "More" });
  expect(within(more).getAllByRole("link").map((l) => l.textContent)).toEqual(["Performance", "Compute"]);
  await userEvent.keyboard("{Escape}");
  // The phone top bar names the server's node.
  expect(await screen.findByRole("img", { name: "Server on login1, online" })).toBeInTheDocument();
});

test("breadcrumbs follow the route", async () => {
  const router = app("/runs/run_01K8T2F1XT");
  const crumbs = await screen.findByRole("navigation", { name: "Breadcrumb" });
  expect(within(crumbs).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
  expect(within(crumbs).getByRole("link", { name: "Runs" })).toHaveAttribute("href", "/runs");
  // The URL's text is not a label (SEC-P3G4-02): a run's crumb is "Run" until its name loads.
  expect(within(crumbs).getByText("Run")).toHaveAttribute("aria-current", "page");
  expect(within(crumbs).queryByText("run_01K8T2F1XT")).toBeNull();

  await router.navigate({ to: "/launch" });
  expect(await within(crumbs).findByText("Pipeline")).toHaveAttribute("aria-current", "page"); // /launch opens its first step
  expect(within(crumbs).getByRole("link", { name: "Launch" })).toHaveAttribute("href", "/launch");
  expect(within(crumbs).queryByRole("link", { name: "Runs" })).toBeNull();
});

test.each([
  ["/runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V1W/results/file?path=counts.tsv", "Results", "File"],
  ["/runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V1W/workdir?task=tsk_19&attempt=2", "Work directory", null],
  ["/runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V1W/workdir/file?task=tsk_19&attempt=2&path=a.txt", "Work directory", "File"],
])("FU-P3-104: the breadcrumb of %s names the run once", async (path, page, last) => {
  // the run's name loads; its files and tasks are not there (the page's own state does not matter here)
  serve({ "/api/v1/runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V1W": { ...run(), ...DETAIL }, "/api/v1/runs/run_01JBC6Q4ZK7M8N2P3R5S7T9V1W/": () => json(404, { title: "Not found" }) });
  app(path);
  const crumbs = await screen.findByRole("navigation", { name: "Breadcrumb" });
  await within(crumbs).findAllByText("rnaseq-a");
  const items = within(crumbs).getAllByRole("listitem").map((li) => li.textContent);
  expect(items).toEqual(["Home", "Runs", "rnaseq-a", page, ...(last ? [last] : [])]);
});

test("CR-P3FU104-01: a file page's breadcrumb ends with the name the server answered for, not the URL's", async () => {
  const id = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
  const stat = { root: "/shared/demo-lab/rnaseq", path: "tables/counts.tsv", name: "counts.tsv", type: "file", size: 12, mtime: "2026-11-10T09:00:00Z" };
  serve({ [`/api/v1/runs/${id}`]: { ...run(), ...DETAIL }, [`/api/v1/runs/${id}/`]: () => json(404, { title: "Not found" }), [`/api/v1/runs/${id}/results/stat/`]: stat });
  app(`/runs/${id}/results/file?path=tables/counts.tsv`);
  const crumbs = await screen.findByRole("navigation", { name: "Breadcrumb" });
  expect(await within(crumbs).findByText("counts.tsv")).toHaveAttribute("aria-current", "page");
  expect(within(crumbs).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Home", "Runs", "rnaseq-a", "Results", "counts.tsv"]);
  expect(within(crumbs).queryByText("tables/counts.tsv")).toBeNull();
});

test("a malformed percent sequence keeps the shell (CR-P3G4-01)", async () => {
  app("/runs/%E0");
  const crumbs = await screen.findByRole("navigation", { name: "Breadcrumb" });
  expect(within(crumbs).getByText("Run")).toHaveAttribute("aria-current", "page");
});

test("the phone node pill stays neutral while connecting (CR-P3G4-02)", async () => {
  viewport(390);
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
  app();
  const pill = await screen.findByRole("img", { name: "Connecting" });
  expect(pill).not.toHaveAttribute("data-down");
});

test("UX-PAR-06: on a run's page, Runs is the active item and only the last crumb is current", async () => {
  app("/runs/run_01K8T2F1XT");
  const sidebar = await screen.findByRole("navigation", { name: "Main" });
  expect(within(sidebar).getByRole("link", { name: /^Runs/ })).toHaveAttribute("aria-current", "page");
  expect(within(sidebar).getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  const current = crumbs.querySelectorAll('[aria-current="page"]');
  expect(current).toHaveLength(1);
  expect(current[0]).toHaveTextContent("Run");
  expect(within(crumbs).getByRole("link", { name: "Runs" })).not.toHaveAttribute("aria-current");
});

test("UX-PAR-06: on the phone, the Runs tab stays active on a run's page", async () => {
  viewport(390);
  app("/runs/run_01K8T2F1XT");
  const tabs = await screen.findByRole("navigation", { name: "Main" });
  expect(within(tabs).getByRole("link", { name: /^Runs/ })).toHaveAttribute("aria-current", "page");
  expect(within(tabs).getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
});

test("UX-PAR-07: the Runs item counts the active runs, also for a screen reader", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const body = String(input).includes("runs:summary")
        ? { groups: [{ key: "running", count: 4 }, { key: "queued", count: 2 }, { key: "failed", count: 3 }] }
        : VERSION;
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  app("/");
  const sidebar = await screen.findByRole("navigation", { name: "Main" });
  expect(await within(sidebar).findByRole("link", { name: "Runs, 6 active runs" })).toBeInTheDocument();
});

test("UI-04: the top bar keys share one face and one 20 px icon", async () => {
  app();
  const bar = (await screen.findByRole("switch", { name: "Dark theme" })).closest("header")!;
  const keys = [
    within(bar).getByRole("button", { name: "Search runs, pipelines and pages" }),
    within(bar).getByRole("button", { name: /notifications/i }),
    within(bar).getByRole("switch", { name: "Dark theme" }),
    within(bar).getByRole("link", { name: "Account" }),
  ];
  for (const key of keys) {
    const icons = key.querySelectorAll("svg");
    expect(icons).toHaveLength(1);
    expect(icons[0]).toHaveAttribute("width", "20");
    expect(icons[0].parentElement).toHaveClass("sp-key-face");
  }
});

test("UI-04: sidebar items share the 25 px icon, the fold key and status keep theirs", async () => {
  app();
  const sidebar = await screen.findByRole("navigation", { name: "Main" });
  // the account link in the foot shows the avatar, not an icon
  for (const link of within(sidebar).getAllByRole("link").filter((l) => !l.classList.contains("sp-acct"))) {
    expect(link.querySelector("svg")).toHaveAttribute("width", "25");
  }
  const fold = within(sidebar).getByRole("button", { name: "Fold the sidebar" });
  expect(fold.querySelector("svg")).toHaveAttribute("width", "20");
  expect(sidebar.querySelector(".sp-status .sp-dot")).not.toBeNull(); // a dot, not an icon
});

test("#161 (inbox Thomas): the home link is the official logo, 28 px, its wordmark in the theme's colour", async () => {
  app();
  const bar = (await screen.findByRole("switch", { name: "Dark theme" })).closest("header")!;
  const home = within(bar).getByRole("link", { name: "Spectio, home" });
  const logo = home.querySelector("svg")!;
  expect(logo).toHaveAttribute("height", "28");
  expect(logo.getAttribute("width")).toBe(String(Math.round(28 * (1221.7 / 177.2))));
  // the emblem keeps its four brand colours
  const brand = logo.querySelectorAll('path[fill="#5A4FCF"], path[fill="#8B5CF6"], path[fill="#EC5F87"], path[fill="#F9A947"]');
  expect(brand).toHaveLength(4);
  // the wordmark follows the theme's text colour instead of the light scheme's fixed hex
  expect(logo.querySelector('path[fill="currentColor"]')).not.toBeNull();
  expect(home.querySelector(".sp-word")).toBeNull();
});

test("#161 (inbox Thomas): on the phone the logo reads at 24 px", async () => {
  viewport(390);
  app("/launch");
  const bar = (await screen.findByRole("img", { name: "Server on login1, online" })).closest("header")!;
  const logo = within(bar).getByRole("link", { name: "Spectio, home" }).querySelector("svg")!;
  expect(logo).toHaveAttribute("height", "24");
});

test("a null row in the runs list does not break the page", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/api/v1/version")
        ? new Response(JSON.stringify(VERSION), { status: 200 })
        : new URL(String(input), "http://127.0.0.1").pathname === "/api/v1/runs"
          ? new Response(JSON.stringify({ items: [null], next_cursor: null }), { status: 200, headers: { "content-type": "application/json" } })
          : new Response(JSON.stringify({ title: "Not found", detail: "no such path" }), { status: 404 }),
    ),
  );
  app("/runs");
  expect(await screen.findByRole("heading", { name: /^Runs/ })).toBeInTheDocument();
  expect(screen.queryByText(/^This page failed: /)).toBeNull();
});

test("a page that throws shows its error and its stack", () => {
  const error = new Error("Cannot read properties of null (reading 'state')");
  render(
    <MantineProvider {...providerProps}>
      <RouteError error={error} reset={() => {}} />
    </MantineProvider>,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("This page failed: Cannot read properties of null (reading 'state')");
  expect(screen.getByText("Details for a bug report")).toBeInTheDocument();
});

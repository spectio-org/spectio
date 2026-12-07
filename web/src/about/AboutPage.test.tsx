// The About page: the logo, what Spectio is, the version and mode the shell already read, and the links.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VERSION, app, serve, stubStream, viewport } from "../testing";
import { BUILD } from "./build";

beforeEach(() => {
  stubStream();
  viewport(1440);
});
afterEach(() => vi.unstubAllGlobals());

test("/about shows the logo, the name and what Spectio does", async () => {
  serve({});
  app("/about");
  expect(await screen.findByRole("heading", { level: 1, name: "About" })).toBeInTheDocument();
  const hero = screen.getByRole("region", { name: "Spectio" });
  expect(hero.querySelector("svg.sp-logo")).not.toBeNull();
  expect(within(hero).getByText("Launch, watch and steer Nextflow and Snakemake runs.")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "What Spectio does" })).toBeInTheDocument();
});

test("/about tells the name in three steps and maps it to Spectio", async () => {
  serve({});
  app("/about");
  const name = (await screen.findByRole("heading", { name: "The name" })).closest("section")!;
  const steps = within(within(name).getByRole("list")).getAllByRole("listitem");
  expect(steps.map((li) => within(li).getByRole("heading").textContent)).toEqual(["Mark out a sector", "Watch the signs", "Go or no-go"]);
  expect(steps[0]).toHaveTextContent("templum");
  expect(steps[1]).toHaveTextContent("avis");
  expect(name).toHaveTextContent("a sector of your cluster, signals from tasks and logs, QC gates");
});

test("/about says Spectio works with depictio", async () => {
  serve({});
  app("/about");
  const card = (await screen.findByRole("heading", { name: "Works with depictio" })).closest("section")!;
  expect(card).toHaveTextContent("depictio shows the results; Spectio runs the pipelines that produce them.");
  expect(screen.queryByText(/Sibling of depictio/)).toBeNull();
});

test("/about reads the version and the mode from the shell's data", async () => {
  serve({});
  app("/about");
  const server = (await screen.findByRole("heading", { name: "This server" })).closest("section")!;
  expect(await within(server).findByText(VERSION.version)).toBeInTheDocument();
  expect(within(server).getByText(/Single-user/)).toBeInTheDocument();
  expect(screen.getByText(`Version ${VERSION.version}`)).toBeInTheDocument();
  expect(screen.getByText("Single-user mode")).toBeInTheDocument();
});

test("/about shows the commit and the build date written in at build time, next to the version", async () => {
  serve({});
  app("/about");
  expect(BUILD.commit).toMatch(/^([0-9a-f]{7,}|unknown)$/);
  expect(BUILD.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(await screen.findByText(`Commit ${BUILD.commit}`)).toBeInTheDocument();
  const facts = (await screen.findByRole("heading", { name: "This server" })).closest("section")!.querySelector("dl")!;
  await within(facts).findByText(VERSION.version);
  expect(facts).toHaveTextContent(`Version${VERSION.version}Commit${BUILD.commit}Built${BUILD.date}`);
});

test("/about links to the docs, GitHub, bug reports, the licence and depictio, each opening apart", async () => {
  serve({});
  app("/about");
  await screen.findByRole("heading", { level: 1, name: "About" });
  const href = (name: RegExp) => screen.getByRole("link", { name });
  expect(href(/^Documentation/)).toHaveAttribute("href", "https://spectio.pages.dev/");
  expect(href(/^GitHub/)).toHaveAttribute("href", "https://github.com/spectio-org/spectio");
  expect(href(/^Report a bug/)).toHaveAttribute("href", "https://github.com/spectio-org/spectio/issues/new");
  expect(href(/^Licence/)).toHaveAttribute("href", "https://github.com/spectio-org/spectio#licence");
  expect(href(/^depictio/)).toHaveAttribute("href", "https://github.com/depictio/depictio");
  for (const link of screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("https://"))) {
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
  }
  expect(screen.getByRole("img", { name: /EMBL/ })).toBeInTheDocument();
});

test("the sidebar's About entry opens the page", async () => {
  serve({});
  app("/");
  const nav = await screen.findByRole("navigation", { name: "Main" });
  const link = within(nav).getByRole("link", { name: "About" });
  expect(link).toHaveAttribute("href", "/about");
  await userEvent.click(link);
  expect(await screen.findByRole("heading", { level: 1, name: "About" })).toBeInTheDocument();
  expect(within(nav).getByRole("link", { name: "About" })).toHaveAttribute("aria-current", "page");
});

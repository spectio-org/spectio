// The About page: the logo, what Spectio is, the version and mode the shell already read, and the links.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VERSION, app, serve, stubStream, viewport } from "../testing";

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
  const name = screen.getByRole("heading", { name: "The name" }).closest("section")!;
  expect(name).toHaveTextContent("the right to observe the auspices");
  expect(name).toHaveTextContent("go or a no-go");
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

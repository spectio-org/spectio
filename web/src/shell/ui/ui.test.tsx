/// <reference types="node" />
// The UI kit (shell/ui): SectionCard, IconChip, Tag, FormError, and the rules shell.css and theme.ts
// give the controls around them.
import { readFileSync } from "node:fs";
import { Button, MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { providerProps } from "../theme";
import { FormError, IconChip, RowActions, SectionCard, Tag } from ".";

const wrap = (ui: React.ReactElement) => render(<MantineProvider {...providerProps}>{ui}</MantineProvider>);
const shellCss = readFileSync("src/shell/shell.css", "utf8");

test("a SectionCard is a region named by its h3, with a chip, a one-line description and actions", () => {
  wrap(
    <SectionCard id="c" icon="server" section="environments" title="Compute" description="Where runs execute" actions={<Button>Add</Button>}>
      <p>body</p>
    </SectionCard>,
  );
  const region = screen.getByRole("region", { name: "Compute" });
  expect(within(region).getByRole("heading", { level: 3, name: "Compute" })).toHaveAttribute("id", "c-title");
  expect(within(region).getByText("Where runs execute")).toBeInTheDocument();
  expect(within(region).getByRole("button", { name: "Add" })).toBeInTheDocument();
  const chip = region.querySelector(".mantine-ThemeIcon-root");
  expect(chip).toHaveAttribute("data-variant", "light");
  expect(chip).toHaveAttribute("data-section", "environments");
  expect(chip).toHaveAttribute("aria-hidden", "true");
  expect(screen.queryByRole("button", { name: "Compute" })).toBeNull();
});

test("a form-level error is one Alert right under the header, above the body", () => {
  wrap(
    <SectionCard id="c" title="Profile" error="The server refused the profile.">
      <p>body</p>
    </SectionCard>,
  );
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent("The server refused the profile.");
  const region = screen.getByRole("region", { name: "Profile" });
  const [head, error, body] = [...region.children];
  expect(head.tagName).toBe("HEADER");
  expect(error).toBe(alert);
  expect(body).toHaveAttribute("id", "c-body");
  expect(screen.getAllByRole("alert")).toHaveLength(1);
});

test("a collapsible card folds its body with a button named by the title", async () => {
  const user = userEvent.setup();
  wrap(
    <SectionCard id="c" title="Runs" collapsible error="Could not read the runs.">
      <p>body</p>
    </SectionCard>,
  );
  const fold = screen.getByRole("button", { name: "Runs" });
  expect(fold).toHaveAttribute("aria-expanded", "true");
  expect(fold).toHaveAttribute("aria-controls", "c-body");
  await user.click(fold);
  expect(fold).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("body").parentElement).toHaveAttribute("hidden");
  // the error is not part of the body: it stays visible while the card is folded
  expect(screen.getByRole("alert")).toBeVisible();
});

test("a controlled card reports its fold", async () => {
  const user = userEvent.setup();
  const seen: boolean[] = [];
  wrap(
    <SectionCard id="c" title="Runs" collapsible open onOpenChange={(o) => seen.push(o)}>
      <p>body</p>
    </SectionCard>,
  );
  await user.click(screen.getByRole("button", { name: "Runs" }));
  expect(seen).toEqual([false]);
});

test("IconChip is a light ThemeIcon in three sizes, coloured by section tokens", () => {
  const { container } = wrap(
    <>
      <IconChip icon="home" size="sm" />
      <IconChip icon="home" size="md" section="launch" />
      <IconChip icon="home" size="lg" section="catalog" />
    </>,
  );
  const chips = [...container.querySelectorAll<HTMLElement>(".mantine-ThemeIcon-root")];
  expect(chips.map((c) => c.querySelector("svg")?.getAttribute("width"))).toEqual(["16", "20", "24"]);
  expect(chips[1].style.getPropertyValue("--ti-color")).toBe("var(--sp-section-launch)");
  expect(chips[1].style.getPropertyValue("--ti-bg")).toBe("var(--sp-section-launch-bg)");
  expect(chips[0].style.getPropertyValue("--ti-color")).toBe("var(--sp-accent-fg)");
});

test("a Tag is plain text in a tone, with an optional icon", () => {
  const { container } = wrap(
    <>
      <Tag>Local</Tag>
      <Tag tone="ok" icon="check">
        Done
      </Tag>
    </>,
  );
  const [plain, ok] = [...container.querySelectorAll<HTMLElement>(".sp-tag")];
  expect(plain).toHaveAttribute("data-tone", "neutral");
  expect(plain.querySelector("svg")).toBeNull();
  expect(ok).toHaveAttribute("data-tone", "ok");
  expect(ok.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  expect(ok).toHaveTextContent("Done");
});

test("FormError is a failed-coloured Alert", () => {
  wrap(<FormError>Something went wrong.</FormError>);
  expect(screen.getByRole("alert")).toHaveClass("sp-form-error");
});

test("the kit's stylesheet is sentence case, with no uppercase", () => {
  const css = readFileSync("src/shell/ui/ui.css", "utf8");
  expect(css).not.toMatch(/text-transform:\s*uppercase/);
  // a Mantine Badge reads as a Tag
  expect(shellCss).toMatch(/\.mantine-Badge-root \{[^}]*text-transform: none/);
});

test("desktop and tablet: the shell is one viewport tall, only the page scrolls", () => {
  expect(shellCss).toMatch(/\.sp-shell:not\(\[data-layout="phone"\]\) \{[^}]*height: 100dvh;[^}]*overflow: hidden/);
  expect(shellCss).toMatch(/\.sp-main \{[^}]*overflow-y: auto/);
  // the sidebar no longer sticks to the window: it fills the body; only its list of sections scrolls,
  // so the account and status keep their place on the rail's axis
  expect(shellCss).toMatch(/\.sp-nav-items \{[^}]*overflow-y: auto/);
  expect(shellCss).not.toMatch(/\.sp-sidebar \{[^}]*position: sticky/);
});

test("folding animates the width and fades the labels, unless the reader prefers reduced motion", () => {
  expect(shellCss).toMatch(/\.sp-sidebar \{[^}]*transition: width 200ms/);
  expect(shellCss).toMatch(/\.sp-fade \{[^}]*transition:[^}]*opacity/);
  expect(shellCss).toMatch(/prefers-reduced-motion: reduce\) \{[^}]*\.sp-sidebar[^}]*transition: none !important/);
});

test("RowActions: icon-only main and Edit named after the row, a tooltip on focus; Delete is last in the menu, after a divider", async () => {
  const launched: string[] = [];
  wrap(
    <RowActions
      name="rnaseq"
      main={{ label: "Launch", icon: "runs", onClick: () => launched.push("launch") }}
      edit={{ label: "Edit", icon: "pencil", onClick: () => launched.push("edit") }}
      menu={[
        { label: "Delete", icon: "trash", destructive: true, onClick: () => launched.push("delete") },
        { label: "Duplicate", icon: "copy", onClick: () => launched.push("duplicate") },
      ]}
    />,
  );
  const main = screen.getByRole("button", { name: "Launch rnaseq" });
  expect(main).toHaveTextContent(""); // icon-only
  await userEvent.tab();
  expect(main).toHaveFocus();
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Launch");
  await userEvent.click(main);
  await userEvent.click(screen.getByRole("button", { name: "Edit rnaseq" }));
  await userEvent.click(screen.getByRole("button", { name: "Actions for rnaseq" }));
  const items = await screen.findAllByRole("menuitem");
  // given Delete first, it is still drawn last, red, after a divider
  expect(items.map((i) => i.textContent)).toEqual(["Duplicate", "Delete"]);
  expect(items[1].previousElementSibling).toHaveClass("mantine-Menu-divider");
  expect(items[1]).toHaveClass("sp-menu-danger");
  await userEvent.click(items[1]);
  expect(launched).toEqual(["launch", "edit", "delete"]);
});

test("each section re-points the accent: buttons, links and the focus ring follow the page's colour (shell.css)", () => {
  for (const section of ["home", "runs", "review", "launch", "environments", "catalog"]) {
    expect(shellCss).toContain(`[data-page-section="${section}"] {`);
  }
  // Mantine's violet (what Button, Tabs, SegmentedControl, Switch and Chip resolve to) and the accent role
  expect(shellCss).toMatch(/\[data-page-section\] \{[^}]*--mantine-color-violet-filled: var\(--sp-page-fill\)/);
  expect(shellCss).toMatch(/\[data-page-section\] \{[^}]*--sp-accent: var\(--sp-page-fill\)/);
});

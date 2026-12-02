import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test } from "vitest";
import { providerProps } from "../shell/theme";
import { json, serve } from "../testing";
import { RevisionPicker } from "./RevisionPicker";
import { age } from "./format";

const REVISIONS = {
  location: "https://github.com/nf-core/rnaseq",
  default_branch: "master",
  tags: [
    { name: "3.18.0", commit: "a".repeat(40), date: new Date(Date.now() - 3 * 86_400_000).toISOString() },
    { name: "3.17.0", commit: "b".repeat(40) },
  ],
  branches: [
    { name: "master", commit: "c".repeat(40) },
    { name: "dev", commit: "d".repeat(40) },
  ],
};

function Harness({ location = "nf-core/rnaseq", known = [] as string[] }) {
  const [value, setValue] = useState("");
  return (
    <MantineProvider {...providerProps}>
      <RevisionPicker location={location} value={value} onChange={setValue} known={known} label="Revision" />
      <output data-testid="value">{value}</output>
    </MantineProvider>
  );
}

test("the dropdown lists the real tags and branches, marks the newest tag and the default branch, and picks one", async () => {
  const mock = serve({ "/api/v1/workflows:revisions": REVISIONS });
  const user = userEvent.setup();
  render(<Harness />);
  expect(mock).not.toHaveBeenCalled(); // read when the dropdown opens
  await user.click(screen.getByRole("textbox", { name: /Revision/ }));
  expect(await screen.findByText("Tags")).toBeInTheDocument();
  expect(screen.getByText("Branches")).toBeInTheDocument();
  expect(mock.mock.calls[0][0]).toBe("/api/v1/workflows:revisions?location=nf-core%2Frnaseq");
  const newest = screen.getByRole("option", { name: /3\.18\.0/ });
  expect(within(newest).getByText("latest")).toBeInTheDocument();
  expect(within(newest).getByText("3 days ago")).toBeInTheDocument();
  expect(within(screen.getByRole("option", { name: /3\.17\.0/ })).queryByText("latest")).toBeNull();
  expect(within(screen.getByRole("option", { name: /master/ })).getByText("default")).toBeInTheDocument();
  await user.click(screen.getByRole("option", { name: /dev/ }));
  expect(screen.getByTestId("value")).toHaveTextContent("dev");
});

test("typing narrows the lists, and a commit can still be typed", async () => {
  serve({ "/api/v1/workflows:revisions": REVISIONS });
  const user = userEvent.setup();
  render(<Harness />);
  const field = screen.getByRole("textbox", { name: /Revision/ });
  await user.click(field);
  await screen.findByText("Tags");
  await user.type(field, "3.17");
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([expect.stringContaining("3.17.0"), expect.stringContaining("Use")]);
  await user.clear(field);
  await user.type(field, "0123abc");
  expect(await screen.findByText(/as typed/)).toBeInTheDocument();
  await user.keyboard("{Enter}");
  expect(screen.getByTestId("value")).toHaveTextContent("0123abc");
});

test("keyboard: arrows move through the options and Enter picks", async () => {
  serve({ "/api/v1/workflows:revisions": REVISIONS });
  const user = userEvent.setup();
  render(<Harness />);
  await user.click(screen.getByRole("textbox", { name: /Revision/ }));
  await screen.findByText("Tags");
  await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
  expect(screen.getByTestId("value")).toHaveTextContent("3.17.0");
});

test("a failure is said in words, the field stays editable and the Launchpad's revisions are offered", async () => {
  serve({
    "/api/v1/workflows:revisions": () => json(422, { type: "/problems/validation-failed", title: "x", status: 422, errors: [{ field: "location", message: "not listed: repository not found" }] }),
  });
  const user = userEvent.setup();
  render(<Harness known={["v1.2"]} />);
  const field = screen.getByRole("textbox", { name: /Revision/ });
  await user.click(field);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not list the revisions: not listed: repository not found");
  expect(screen.getByRole("option", { name: "v1.2" })).toBeInTheDocument();
  await user.type(field, "abc");
  await waitFor(() => expect(screen.getByTestId("value")).toHaveTextContent("abc"));
});

test("a directory is a plain field: nothing is read", async () => {
  const mock = serve({});
  const user = userEvent.setup();
  render(<Harness location="/g/lab/pipeline" />);
  await user.click(screen.getByRole("textbox", { name: /Revision/ }));
  expect(mock).not.toHaveBeenCalled();
  expect(screen.queryByText("Tags")).toBeNull();
});

test("age: days, months and years", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  expect(age("2026-12-01T00:00:00Z", now)).toBe("today");
  expect(age("2026-11-30T00:00:00Z", now)).toBe("1 day ago");
  expect(age("2026-06-01T00:00:00Z", now)).toBe("6 months ago");
  expect(age("2024-12-01T00:00:00Z", now)).toBe("2 years ago");
  expect(age(undefined, now)).toBeNull();
});

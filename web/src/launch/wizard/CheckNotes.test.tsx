import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { CheckReport } from "../../api";
import { CheckLine } from "./CheckLine";

const NOTE = "align (mem=50) will be read as 50 MB, not 50 GB";
const report = (part: Partial<CheckReport>): CheckReport => ({
  schema: 1,
  engine: "snakemake",
  capabilities: {},
  launch_values: [],
  overlay: [],
  unsupported: [],
  notes: [],
  verdict: "ready",
  ...part,
});

describe("check notes", () => {
  it("check notes are listed as warnings, without a blocker or an overlay", () => {
    const { container } = render(<CheckLine check={report({ notes: [NOTE, "second note"] })} entry={undefined} />);
    expect(screen.getByText(NOTE).closest("p")).toHaveAttribute("data-tone", "warn");
    expect(screen.getByText("second note")).toBeTruthy();
    expect(container.textContent).not.toContain("Can it run here?");
  });

  it("check notes follow the blockers line", () => {
    const { container } = render(<CheckLine check={report({ unsupported: ["no"], notes: [NOTE] })} entry={undefined} />);
    expect([...container.querySelectorAll("p")].map((p) => p.textContent)).toEqual(["Can it run here? 1 blocker", NOTE]);
  });

  it("check notes: nothing when the list is empty", () => {
    const { container } = render(<CheckLine check={report({})} entry={undefined} />);
    expect(container.innerHTML).toBe("");
  });
});

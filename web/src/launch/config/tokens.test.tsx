// Tokens tell a file, a flag, a profile and a parameter apart; the command is one flag per line.
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import type { ConfigLayer } from "../../api";
import { CommandLine, LayerName, Token, commandParts } from "./parts";

/** The token whose whole text is `text` (a file's extension is a span of its own). */
const tokenOf = (root: HTMLElement, text: string) => [...root.querySelectorAll(".cfg-tok")].find((t) => t.textContent === text)!;

const NF = "nextflow run nf-core/rnaseq -r 3.14.0 \\\n  -profile singularity,embl \\\n  -c 1-engine-settings.config -c 3-this-run.config \\\n  -params-file params.json --outdir results";

test("commandParts: the program, then each option with its values, profiles split on commas", () => {
  const { program, options } = commandParts(NF);
  expect(program).toEqual(["nextflow", "run", "nf-core/rnaseq"]);
  expect(options).toEqual([
    { flag: "-r", values: ["3.14.0"] },
    { flag: "-profile", values: ["singularity", "embl"] },
    { flag: "-c", values: ["1-engine-settings.config"] },
    { flag: "-c", values: ["3-this-run.config"] },
    { flag: "-params-file", values: ["params.json"] },
    { flag: "--outdir", values: ["results"] },
  ]);
});

test("CommandLine: a line per option, each word a token of its kind, the text still one command", () => {
  render(<CommandLine command={NF} />);
  const group = screen.getByRole("group", { name: "The command Spectio runs" });
  expect(group).toHaveTextContent("nextflow run nf-core/rnaseq -r 3.14.0 -profile singularity embl -c 1-engine-settings.config");
  const kind = (text: string) => tokenOf(group, text).getAttribute("data-kind");
  expect(kind("-profile")).toBe("flag");
  expect(kind("singularity")).toBe("profile");
  expect(kind("-c")).toBe("flag");
  expect(kind("3-this-run.config")).toBe("file");
  expect(kind("params.json")).toBe("file");
  expect(kind("--outdir")).toBe("param");
  expect(group.querySelectorAll(".cfg-cmd-line")).toHaveLength(7);
});

test("Token: a file and a profile carry their icon, a flag and a parameter none", () => {
  render(
    <p>
      <Token kind="file">nextflow.config</Token>
      <Token kind="profile">--workflow-profile</Token>
      <Token kind="flag">-c</Token>
      <Token kind="param">--input</Token>
    </p>,
  );
  const tok = (text: string) => tokenOf(document.body, text);
  expect(tok("nextflow.config").querySelector("svg")).not.toBeNull();
  expect(tok("--workflow-profile").querySelector("svg")).not.toBeNull();
  expect(tok("-c").querySelector("svg")).toBeNull();
  expect(tok("--input")).toHaveAttribute("data-kind", "param");
  expect(tok("nextflow.config").querySelector(".cfg-tok-ext")).toHaveTextContent(/^\.config$/); // muted, as in a file explorer
});

test("LayerName: a file's basename, its full path for screen readers; the admin rules plain, not a file", () => {
  const layer = (file: string, group: string) => ({ id: file, file, group }) as ConfigLayer;
  const { container } = render(
    <p>
      <LayerName layer={layer("nf-core/rnaseq/nextflow.config", "pipeline")} />
      <LayerName layer={layer("admin rules", "admin")} />
    </p>,
  );
  const file = container.querySelector(".cfg-tok")!;
  expect(file.querySelector("span[aria-hidden]")).toHaveTextContent(/^nextflow\.config$/);
  expect(file.querySelector(".sp-sr")).toHaveTextContent("nf-core/rnaseq/nextflow.config");
  expect(screen.getByText("admin rules").closest(".cfg-tok")).toBeNull();
});

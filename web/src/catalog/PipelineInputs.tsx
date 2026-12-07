import type { Inspected } from "../api";
import { plural } from "../runs/stateWord";
import { EmptyState } from "../shell/States";
import { SectionCard, Tag } from "../shell/ui";
import { type InputKind, type InputRow, type SheetColumn, exampleSheet, inputsOf, valueLine } from "./pipelineData";

// The pipeline page's Inputs tab (board Proposal-Pipeline-H): what the pipeline takes in, read
// from its schema by `workflows:inspect`. A samplesheet shows its columns and an example row
// built from its column schema.

const KIND: Record<InputKind, string> = {
  samplesheet: "Samplesheet",
  file: "File",
  directory: "Directory",
  path: "Path",
  output: "Where results go",
};

export function InputsTab({ data }: { data: Inspected }) {
  const inputs = inputsOf(data);
  if (inputs.length === 0) {
    return (
      <EmptyState icon="file">
        {data.schema ? "The schema names no file, directory or samplesheet." : "This pipeline has no parameter schema: its inputs cannot be read."}
      </EmptyState>
    );
  }
  const sheets = inputs.filter((i) => i.kind === "samplesheet").length;
  const source = data.schema_source === "inferred" ? "config/config.yaml" : data.schema_source;
  return (
    <SectionCard title="Inputs" icon="file" section="catalog" description={`${plural(inputs.length, "input", "inputs")} from ${source}${sheets ? `, ${plural(sheets, "samplesheet", "samplesheets")}` : ""}`}>
      <ul className="sp-pl-inputs" aria-label="Inputs">
        {inputs.map((input) => (
          <Input key={input.name} input={input} />
        ))}
      </ul>
    </SectionCard>
  );
}

function Input({ input }: { input: InputRow }) {
  const value = valueLine(input.value);
  return (
    <li className="sp-pl-input">
      <div className="sp-pl-input-head">
        <span className="sp-mono sp-pl-input-name">{input.name}</span>
        {input.required && <Tag tone="warn">Required</Tag>}
        <Tag tone={input.kind === "samplesheet" ? "brand" : "neutral"}>{KIND[input.kind]}</Tag>
        {input.format && <Tag>{input.format}</Tag>}
      </div>
      {input.description && <p>{input.description}</p>}
      {(input.pattern || value) && (
        <p className="sp-muted sp-pl-input-facts">
          {input.pattern && (
            <span>
              Pattern <span className="sp-mono">{input.pattern}</span>
            </span>
          )}
          {value && (
            <span>
              Default <span className="sp-mono">{value}</span>
            </span>
          )}
        </p>
      )}
      {input.kind === "samplesheet" && <Sheet input={input} />}
    </li>
  );
}

function Sheet({ input }: { input: InputRow }) {
  if (input.columns === null) {
    return <p className="sp-muted">Its column schema{input.sheet ? <span className="sp-mono">{` ${input.sheet}`}</span> : null} could not be read.</p>;
  }
  if (input.columns.length === 0) return <p className="sp-muted">Its schema lists no column.</p>;
  return (
    <>
      <SheetColumns name={input.name} columns={input.columns} />
      <p className="sp-pl-note sp-muted">An example row, built from the schema</p>
      <pre className="sp-pl-example" aria-label={`An example of ${input.name}`}>
        {exampleSheet(input.columns, input.separator)}
      </pre>
    </>
  );
}

/** The columns a samplesheet takes: the Inputs tab and the launch form's field share it. */
export function SheetColumns({ name, columns, compact }: { name: string; columns: SheetColumn[]; compact?: boolean }) {
  return (
    <div className="sp-pl-ptable sp-pl-sheet">
      <table>
        <caption className="sp-sr">{`Columns of ${name}`}</caption>
        <thead>
          <tr>
            <th scope="col">Column</th>
            <th scope="col">Type</th>
            <th scope="col">Required</th>
            {!compact && <th scope="col">Pattern</th>}
            <th scope="col">What it holds</th>
          </tr>
        </thead>
        <tbody>
          {columns.map((c) => (
            <tr key={c.name}>
              <th scope="row" className="sp-mono">
                {c.name}
              </th>
              <td>{c.type}</td>
              <td>{c.required ? "Yes" : "No"}</td>
              {!compact && <td className="sp-mono">{c.pattern ?? "—"}</td>}
              <td className="sp-muted">{c.description ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

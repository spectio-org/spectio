import "./pipeline.css";
import type { SheetColumn } from "./pipelineData";

// A samplesheet's columns as a table: the pipeline page's Inputs tab and the launch form's
// samplesheet field share it (board Proposal-Pipeline-H).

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

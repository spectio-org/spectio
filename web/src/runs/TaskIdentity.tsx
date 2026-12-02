import type { ReactNode } from "react";
import type { Task } from "../api";
import { NameTip, ProcessName, taskLabel } from "./RunState";
import { taskName } from "./taskName";
import type { words } from "./stateWord";

// What identifies a job in a table of one process (or of all of them): its wildcards, one column
// per name for Snakemake (sample, cell, chrom, ...), the tag for Nextflow, else the engine's name for
// it. The process's own name is a column only where the table spans several processes: it is never
// repeated in the table of its own jobs. The first cell opens the job.

type Words = ReturnType<typeof words>;

/** One identifying column: `key` is the wildcard's name, or "" for a Nextflow tag and an untagged task. */
export interface IdentityColumn {
  key: string;
  label: string;
}

/** The values a task shows in the identifying columns, by column key. */
function identityOf(task: Task): Record<string, string> {
  if (task.wildcards && Object.keys(task.wildcards).length) return task.wildcards;
  const { parts } = taskName(task);
  return Object.fromEntries(parts.map((p) => [p.key ?? "", p.value]));
}

/** The columns of these tasks, in the order their names are first met; a table of tasks with no
 * wildcard and no tag keeps one column, the engine's name for the job ("Job", "Task"). */
export function identityColumns(tasks: Task[], w: Words): IdentityColumn[] {
  const keys: string[] = [];
  for (const t of tasks) for (const key of Object.keys(identityOf(t))) if (!keys.includes(key)) keys.push(key);
  if (!keys.length) return [{ key: "", label: w.Unit }];
  return keys.map((key) => ({ key, label: key || "Tag" }));
}

/** The heads: the process (when asked), then one per identifying column. */
export function IdentityHeads({ columns, showProcess, w }: { columns: IdentityColumn[]; showProcess: boolean; w: Words }) {
  return (
    <>
      {showProcess && <th scope="col">{w.Group}</th>}
      {columns.map((c) => (
        <th key={c.key} scope="col">
          {c.label}
        </th>
      ))}
    </>
  );
}

/** The cells of one task: the first of them (the process, else the first wildcard) is the button that
 * opens the job; its label names the row whole, as the job's panel does. */
export function IdentityCells({
  task,
  columns,
  showProcess,
  w,
  tone,
  onOpen,
}: {
  task: Task;
  columns: IdentityColumn[];
  showProcess: boolean;
  w: Words;
  tone: string;
  onOpen: (t: Task) => void;
}) {
  const values = identityOf(task);
  const open = (content: ReactNode) => (
    <NameTip label={taskLabel(task)}>
      <button type="button" className="sp-link-button sp-open sp-open-task" aria-label={`Open ${w.unit} ${taskLabel(task)}`} onClick={() => onOpen(task)}>
        {content}
      </button>
    </NameTip>
  );
  const value = (c: IdentityColumn) => values[c.key] ?? (c.key === "" ? (task.name ?? "—") : "—");
  return (
    <>
      {showProcess && (
        <td data-rail="" data-tone={tone} className="sp-task">
          {open(<ProcessName name={task.process} />)}
        </td>
      )}
      {columns.map((c, i) => {
        const first = !showProcess && i === 0;
        return (
          <td key={c.key} className={first ? "sp-wild sp-task" : "sp-wild"} data-rail={first ? "" : undefined} data-tone={first ? tone : undefined} title={showProcess || !first ? value(c) : undefined}>
            {first ? open(<span className="sp-wild-value">{value(c)}</span>) : <span className="sp-wild-value">{value(c)}</span>}
          </td>
        );
      })}
    </>
  );
}

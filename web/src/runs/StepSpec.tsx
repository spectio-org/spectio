import { Button } from "@mantine/core";
import { type ReactNode, useEffect, useState } from "react";
import { type RunDetail, type Task, listTasks } from "../api";
import { Icon } from "../icons";
import { FoldSection } from "../shell/FoldSection";
import { CopyButton } from "./CopyMenu";
import { bytes } from "./resources";
import { formatDuration, lastSegment, plural, words } from "./stateWord";
import { targetText } from "./target";

// What a run of one module or one rule executed (ui-spec §4.15, added 2027-01-02): what was given
// to it, what it asked for, the engine's command, its script and its files, on one card. It reads
// what the run already has: nothing is asked of the engine.

/** The inputs given, one row per leaf: `meta.id`, `fasta`. */
function leaves(value: unknown, path = ""): [string, string][] {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
  }
  return [[path, typeof value === "string" ? value : JSON.stringify(value)]];
}

const MAX_INPUTS = 12;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A value on one line, cut in its middle's place by CSS, whole in its title and its copy button. */
function Copied({ text, name }: { text: string; name: string }) {
  return (
    <span className="sp-spec-copied">
      <code title={text}>{text}</code>
      <CopyButton text={text} name={name} />
    </span>
  );
}

/** The job that stands for the run: the module's only one, else the target rule's first. */
function useStepTask(run: RunDetail): Task | null {
  const [task, setTask] = useState<Task | null>(null);
  const { total } = run.summary.tasks;
  useEffect(() => {
    const controller = new AbortController();
    const rule = run.target?.kind === "rule" ? run.target.name : undefined;
    listTasks(run.id, { process: rule, limit: 1 }, controller.signal).then(
      (page) => setTask(page.items?.[0] ?? null),
      () => {}, // the card says what the run itself knows
    );
    return () => controller.abort();
  }, [run.id, run.state, total]);
  return task;
}

export function StepSpec({ run, onOpenTask }: { run: RunDetail; onOpenTask: (task: Task) => void }) {
  const task = useStepTask(run);
  const target = run.target!;
  const w = words(run.workflow.engine);
  const inputs = Object.entries(run.params).flatMap(([k, v]) => leaves(v, k));
  const r = task?.resources;
  const asked = r && [r.cpus !== null && plural(r.cpus, "CPU", "CPUs"), r.memory_bytes !== null && bytes(r.memory_bytes), r.time_s !== null && `${formatDuration(r.time_s)} at most`].filter(Boolean).join(" · ");
  const env = run.environment;
  const where = env && [env.label ?? env.name, env.slurm?.partition, ...(env.software ?? [])].filter(Boolean).join(" · ");
  return (
    <FoldSection id="step" screen="run" icon="step" title="What ran" summary={targetText(target)} card>
      <dl className="sp-spec">
        {inputs.length > 0 && (
          <Row label="Inputs given">
            <ul aria-label="Inputs given">
              {inputs.slice(0, MAX_INPUTS).map(([key, value]) => (
                <li key={key}>
                  <span className="sp-mono sp-muted">{key}</span>
                  <Copied text={value} name={`Copy ${key}`} />
                </li>
              ))}
            </ul>
            {inputs.length > MAX_INPUTS && <span className="sp-muted">and {inputs.length - MAX_INPUTS} more, in the Parameters tab</span>}
          </Row>
        )}
        {asked && <Row label="Resources asked">{asked}</Row>}
        {where && <Row label="Where">{where}</Row>}
        {run.command && (
          <Row label="Engine command">
            <Copied text={run.command.text} name="Copy the engine command" />
          </Row>
        )}
      </dl>
      {task && (
        <div className="sp-actions">
          <Button variant="default" size="xs" leftSection={<Icon name="terminal" size="button" />} onClick={() => onOpenTask(task)}>
            Script, log and files of {lastSegment(task.process)}
          </Button>
          {target.kind === "module" && !run.results_dir && <span className="sp-muted">Its outputs are in the {w.unit}'s files.</span>}
        </div>
      )}
    </FoldSection>
  );
}

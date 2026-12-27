import { Button, SegmentedControl, Table, TextInput } from "@mantine/core";
import { useState } from "react";
import { type AdminRule, type AdminRules, type Compute, type Engine, getAdminRules, putAdminRules } from "../api";
import { label as labelOf } from "../environments/fields";
import { Icon } from "../icons";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { SectionCard } from "../shell/ui";
import { EngineTabs, LevelLine, ProblemWords, type SaveProblem, engineName, saveProblem, useStored } from "./layerKit";
import { tabIds } from "./Tabs";

// Compute › Rules (api §5.14 layer 4, board Proposal-ConfigSimple frame c), for instance admins: what
// each engine setting may be on this compute, per engine. Free, Bounded (a maximum or an allowed
// list) or Locked (a value). Spectio checks them at every launch and blocks a run that breaks one;
// SLURM's QOS stays the hard limit.

type Mode = AdminRule["mode"];
type Bound = "max" | "allowed";
interface Preset {
  key: string;
  label: string;
  engine_key: string;
  bound: Bound;
  /** An example in the engine's own words, for the field. */
  example: string;
}

/** The settings every compute offers a rule for, in the engine's own keys. */
export const PRESETS: Record<Engine, Preset[]> = {
  nextflow: [
    { key: "parallel-jobs", label: "Parallel jobs", engine_key: "executor.queueSize", bound: "max", example: "100" },
    { key: "submit-rate", label: "Submit rate", engine_key: "executor.submitRateLimit", bound: "max", example: "10/1s" },
    { key: "partition", label: "Partition", engine_key: "process.queue", bound: "allowed", example: "standard, bigmem" },
    { key: "memory", label: "Memory per task", engine_key: "process.memory", bound: "max", example: "512.GB" },
    { key: "time", label: "Time per task", engine_key: "process.time", bound: "max", example: "7d" },
    { key: "sbatch-options", label: "sbatch options", engine_key: "process.clusterOptions", bound: "allowed", example: "--qos=normal" },
  ],
  snakemake: [
    { key: "parallel-jobs", label: "Parallel jobs", engine_key: "jobs", bound: "max", example: "100" },
    { key: "submit-rate", label: "Submit rate", engine_key: "max-jobs-per-timespan", bound: "max", example: "10/1s" },
    { key: "partition", label: "Partition", engine_key: "slurm_partition", bound: "allowed", example: "standard, bigmem" },
    { key: "memory", label: "Memory per task", engine_key: "mem_mb", bound: "max", example: "524288" },
    { key: "time", label: "Time per task", engine_key: "runtime", bound: "max", example: "10080" },
    { key: "sbatch-options", label: "sbatch options", engine_key: "slurm_extra", bound: "allowed", example: "--qos=normal" },
  ],
};

interface Row {
  key: string;
  label: string;
  engine_key: string;
  bound: Bound;
  example: string;
  mode: Mode;
  value: string;
  max: string;
  allowed: string;
}

const text = (v: string | number | null) => (v === null ? "" : String(v));
/** A figure goes as a number, anything else (`10/1s`, `512.GB`) as text. */
const valueOf = (v: string): string | number => (/^\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : v.trim());

/** The presets, each with its stored rule when there is one, then the stored rules no preset names. */
function rowsOf(engine: Engine, rules: AdminRule[]): Row[] {
  const fromRule = (r: AdminRule, preset?: Preset): Row => ({
    key: r.key,
    label: r.label ?? preset?.label ?? r.key,
    engine_key: r.engine_key,
    bound: preset?.bound ?? (r.allowed ? "allowed" : "max"),
    example: preset?.example ?? "",
    mode: r.mode,
    value: text(r.value),
    max: text(r.max),
    allowed: (r.allowed ?? []).join(", "),
  });
  const presets = PRESETS[engine].map((p) => {
    const stored = rules.find((r) => r.key === p.key);
    return stored ? fromRule(stored, p) : { ...p, mode: "free" as Mode, value: "", max: "", allowed: "" };
  });
  return [...presets, ...rules.filter((r) => !PRESETS[engine].some((p) => p.key === r.key)).map((r) => fromRule(r))];
}

function ruleOf(row: Row): AdminRule {
  const allowed = row.allowed.split(",").map((a) => a.trim()).filter(Boolean);
  return {
    key: row.key,
    label: row.label,
    engine_key: row.engine_key,
    mode: row.mode,
    value: row.mode === "locked" ? valueOf(row.value) : null,
    max: row.mode === "bounded" && row.max.trim() ? valueOf(row.max) : null,
    allowed: row.mode === "bounded" && allowed.length ? allowed : null,
  };
}

/** What the row still needs before Save, in the words of its field. */
function missing(row: Row): string | null {
  if (row.mode === "locked" && !row.value.trim()) return "Give the value it is locked at";
  if (row.mode === "bounded" && !row.max.trim() && !row.allowed.trim()) return row.bound === "allowed" ? "Give at least one allowed value" : "Give a maximum";
  return null;
}

export function RulesTab({ compute, engine, onEngine }: { compute: Compute; engine: Engine; onEngine: (engine: Engine) => void }) {
  const ids = tabIds("rules", engine);
  return (
    <>
      <EngineTabs base="rules" label={`Rules of ${labelOf(compute)}, by engine`} value={engine} onChange={onEngine} />
      <div role="tabpanel" id={ids.panel} aria-labelledby={ids.tab} className="sp-ctab-panel">
        <RulesCard key={engine} compute={compute} engine={engine} />
      </div>
    </>
  );
}

function RulesCard({ compute, engine }: { compute: Compute; engine: Engine }) {
  const { stored, reload, set } = useStored((signal) => getAdminRules(compute.name, engine, signal), `${compute.name}/${engine}`);
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const word = engineName(engine);
  const again = () => (setProblem(null), reload());
  return (
    <SectionCard
      title={`Rules for ${labelOf(compute)}`}
      icon="shield"
      section="environments"
      description={`What users may set for ${word}. Spectio checks them at every launch, relaunch and resume.`}
      error={problem && (problem.text || problem.stale) ? <ProblemWords problem={problem} onReload={again} /> : null}
    >
      <p role="status" className="sp-sr">
        {said}
      </p>
      <LevelLine level="Cluster">level: applies to every run on this compute, whoever launches it.</LevelLine>
      {stored.state === "loading" ? (
        <SkeletonRows rows={6} label={`Loading the ${word} rules…`} />
      ) : stored.state === "failed" ? (
        <ErrorPanel onRetry={reload}>{`The ${word} rules could not be read. ${stored.text}`}</ErrorPanel>
      ) : (
        <RulesForm
          key={stored.data.etag}
          compute={compute}
          engine={engine}
          saved={stored.data}
          fields={problem?.fields ?? {}}
          onSaved={(data) => (set(data), setProblem(null), setSaid(`Saved the ${word} rules`))}
          onProblem={setProblem}
        />
      )}
    </SectionCard>
  );
}

const RULE_FIELD = /^rules\.\d+(\.(value|max|allowed)(\.\d+)?)?$/;

function RulesForm({
  compute,
  engine,
  saved,
  fields,
  onSaved,
  onProblem,
}: {
  compute: Compute;
  engine: Engine;
  saved: AdminRules;
  fields: Record<string, string>;
  onSaved: (data: AdminRules) => void;
  onProblem: (problem: SaveProblem | null) => void;
}) {
  const initial = rowsOf(engine, saved.rules);
  const [rows, setRows] = useState<Row[]>(initial);
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [cleared, setCleared] = useState<Set<number>>(new Set());
  const dirty = JSON.stringify(rows.map(ruleOf)) !== JSON.stringify(initial.map(ruleOf));
  const change = (i: number, patch: Partial<Row>) => {
    setRows((all) => all.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    setCleared((c) => new Set([...c, i]));
  };
  /** The server's word on one row's field, until the row is changed. */
  const serverSays = (i: number, field: string) =>
    cleared.has(i) ? undefined : (Object.entries(fields).find(([k]) => k === `rules.${i}.${field}` || k.startsWith(`rules.${i}.${field}.`))?.[1] ?? fields[`rules.${i}`]);

  const save = () => {
    setTried(true);
    if (rows.some(missing)) return;
    setSending(true);
    onProblem(null);
    putAdminRules(compute.name, engine, rows.map(ruleOf), saved.etag)
      .then(onSaved, (e) => (setCleared(new Set()), onProblem(saveProblem(e, (f) => RULE_FIELD.test(f)))))
      .finally(() => setSending(false));
  };
  const empty = saved.rules.length === 0;

  return (
    <form className="sp-layer-form" onSubmit={(e) => (e.preventDefault(), save())} noValidate>
      {empty && <p className="sp-env-hint">No rule yet: every setting is free.</p>}
      <div className="sp-atable-frame sp-rules">
        <Table verticalSpacing="sm">
          <Table.Caption className="sp-sr">{`${engineName(engine)} rules of ${labelOf(compute)}`}</Table.Caption>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{`Setting (${engineName(engine)} key)`}</Table.Th>
              <Table.Th>Mode</Table.Th>
              <Table.Th>Value</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((row, i) => (
              <RuleRow key={row.key} row={row} error={(tried ? missing(row) : null) ?? serverSays(i, row.mode === "locked" ? "value" : row.bound)} onChange={(patch) => change(i, patch)} />
            ))}
          </Table.Tbody>
        </Table>
      </div>
      <div className="sp-note sp-layer-slurm">
        <Icon name="lock" />
        <div>
          <strong>SLURM limits</strong>
          <span className="sp-env-hint"> read-only, enforced by SLURM itself</span>
          <p>SLURM QOS remains the hard limit. A rule here only narrows what Spectio lets a run ask for; a run that breaks one is blocked, never changed.</p>
        </div>
      </div>
      <div className="sp-form-bar">
        <p className="sp-env-hint">Applies to the next launches, relaunches and resumes.</p>
        <div className="sp-actions">
          {dirty && (
            <Button variant="default" onClick={() => (setRows(initial), setTried(false), onProblem(null))}>
              Cancel
            </Button>
          )}
          <Button type="submit" variant="filled" leftSection={<Icon name="check" />} loading={sending} disabled={!dirty}>
            Save rules
          </Button>
        </div>
      </div>
    </form>
  );
}

const MODES: { value: Mode; word: string }[] = [
  { value: "free", word: "Free" },
  { value: "bounded", word: "Bounded" },
  { value: "locked", word: "Locked" },
];

function RuleRow({ row, error, onChange }: { row: Row; error?: string | null; onChange: (patch: Partial<Row>) => void }) {
  const field: "value" | "max" | "allowed" = row.mode === "locked" ? "value" : row.bound;
  const lead = row.mode === "locked" ? "locked at" : row.bound === "allowed" ? "one of" : "at most";
  const what = row.mode === "locked" ? "Value" : row.bound === "allowed" ? "Allowed values" : "Maximum";
  return (
    <Table.Tr data-mode={row.mode}>
      <Table.Th scope="row" className="sp-rule-name">
        <span>{row.label}</span>
        <span className="sp-mono">{row.engine_key}</span>
      </Table.Th>
      <Table.Td data-label="Mode">
        <SegmentedControl
          size="xs"
          radius="xl"
          aria-label={`Mode of ${row.label}`}
          value={row.mode}
          onChange={(v) => onChange({ mode: v as Mode })}
          data={MODES.map((m) => ({
            value: m.value,
            label: (
              <span className="sp-rule-mode">
                {m.value === "locked" && <Icon name="lock" />}
                {m.word} <span className="sp-sr">{`for ${row.label}`}</span>
              </span>
            ),
          }))}
        />
      </Table.Td>
      <Table.Td data-label="Value" className="sp-rule-value">
        {row.mode === "free" ? (
          <span className="sp-env-hint">Any value</span>
        ) : (
          <TextInput
            size="xs"
            leftSection={<span className="sp-rule-lead">{lead}</span>}
            leftSectionWidth="4.5rem"
            aria-label={`${what} of ${row.label}${row.bound === "allowed" && row.mode === "bounded" ? ", separated by commas" : ""}`}
            placeholder={row.example}
            value={row[field]}
            onChange={(e) => onChange({ [field]: e.currentTarget.value })}
            error={error || undefined}
          />
        )}
      </Table.Td>
    </Table.Tr>
  );
}

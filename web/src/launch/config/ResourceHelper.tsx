import { Button, SegmentedControl, Select, TextInput } from "@mantine/core";
import { useEffect, useState } from "react";
import type { ConfigRule, ConfigSummaryLine, Engine } from "../../api";
import { Icon } from "../../icons";
import { Sheet } from "../CatalogPicker";
import { type ResourceChange, insertResource, previewResource } from "./helpers";
import { LinePreview } from "./parts";

// The resource helper (board frame e): one resource of one process or rule, only the values the
// cluster's rules allow; locked settings are greyed with their reason. It writes one line into this
// run's text, which stays the only source: nothing else is saved.

type Kind = "memory" | "time" | "cpus" | "partition";
const KINDS: { kind: Kind; label: string; unit: string }[] = [
  { kind: "memory", label: "Memory", unit: "GB" },
  { kind: "time", label: "Time", unit: "hours" },
  { kind: "cpus", label: "CPUs", unit: "CPUs" },
  { kind: "partition", label: "Partition", unit: "" },
];
const LOCKED_WHY = "Set by your cluster admin";

/** What a bounded rule allows, in words: "up to 512 GB", "standard or bigmem"; "any" when free. */
function limitWords(kind: Kind, rule: ConfigRule | undefined): string {
  if (!rule || rule.mode === "free") return "any";
  if (rule.allowed?.length) return rule.allowed.join(" or ");
  if (rule.max == null) return "any";
  if (kind === "memory") return `up to ${Math.round(rule.max / 1024)} GB`;
  if (kind === "time") return rule.max % 1440 === 0 ? `up to ${rule.max / 1440} days` : `up to ${Math.round(rule.max / 60)} hours`;
  return `up to ${rule.max}`;
}

/** The change the value makes, or why it cannot be written. */
function read(kind: Kind, value: string, rule: ConfigRule | undefined): { change?: Omit<ResourceChange, "target">; wrong?: string } {
  const v = value.trim();
  if (!v) return {};
  if (kind === "partition") {
    if (rule?.allowed?.length && !rule.allowed.includes(v)) return { wrong: `Not allowed here: ${rule.allowed.join(" or ")}` };
    return /^[A-Za-z0-9._-]+$/.test(v) ? { change: { partition: v } } : { wrong: "A partition name: letters, digits, dots, dashes" };
  }
  const n = Number(v);
  if (!/^\d+(\.\d+)?$/.test(v) || n <= 0) return { wrong: kind === "cpus" ? "A whole number, such as 8" : "A number, such as 16" };
  const amount = kind === "memory" ? Math.round(n * 1024) : kind === "time" ? Math.round(n * 60) : n;
  if (kind === "cpus" && !Number.isInteger(n)) return { wrong: "A whole number, such as 8" };
  if (rule?.mode === "bounded" && rule.max != null && amount > rule.max) return { wrong: `At most ${limitWords(kind, rule).replace("up to ", "")}` };
  return { change: kind === "memory" ? { memory_mb: amount } : kind === "time" ? { time_min: amount } : { cpus: amount } };
}

interface Props {
  opened: boolean;
  onClose: () => void;
  engine: Engine;
  /** The text the line goes into. */
  text: string;
  onInsert: (text: string) => void;
  /** The compute's rules for this engine; null when they could not be read. */
  rules: ConfigRule[] | null;
  /** The summary's locked lines, the greyed rows when the rules are not known. */
  locked: ConfigSummaryLine[];
  /** The process or rule first offered. */
  target: string;
  /** The file the line goes into, for the subtitle. */
  file: string;
}

export function ResourceHelper({ opened, onClose, engine, text, onInsert, rules, locked, target: first, file }: Props) {
  const [kind, setKind] = useState<Kind>("memory");
  const [value, setValue] = useState("");
  const [target, setTarget] = useState(first);
  const [byLabel, setByLabel] = useState(false);
  useEffect(() => {
    if (opened) (setTarget(first), setValue(""));
  }, [opened]);
  const ruleOf = (k: Kind) => rules?.find((r) => r.key === k);
  const isLocked = (k: Kind) => ruleOf(k)?.mode === "locked";
  const others = rules
    ? rules.filter((r) => r.mode === "locked" && !KINDS.some((k) => k.kind === r.key)).map((r) => r.label)
    : locked.map((l) => l.label);
  const rule = ruleOf(kind);
  const { change, wrong } = read(kind, value, rule);
  const name = target.trim();
  const full: ResourceChange | null = change && name ? { target: name, ...(engine === "nextflow" && byLabel ? { byLabel } : {}), ...change } : null;
  let preview: ReturnType<typeof previewResource> = [];
  let refused: string | null = null;
  try {
    preview = full ? previewResource(engine, text, full) : [];
  } catch (e) {
    refused = (e as Error).message;
  }
  const meta = KINDS.find((k) => k.kind === kind)!;
  const insert = () => {
    if (!full || refused) return;
    onInsert(insertResource(engine, text, full));
    onClose();
  };
  return (
    <Sheet opened={opened} onClose={onClose} title="Change a resource">
      <div className="cfg-helper">
        <p className="sp-muted">{`For one ${engine === "nextflow" ? "process" : "rule"}, written into ${file}. The text stays the only source.`}</p>
        <div className="cfg-helper-target">
          <TextInput label={engine === "nextflow" ? (byLabel ? "Process label" : "Process name") : "Rule"} value={target} onChange={(e) => setTarget(e.currentTarget.value)} className="sp-grow" spellCheck={false} />
          {engine === "nextflow" && (
            <SegmentedControl
              aria-label="Select processes by"
              value={byLabel ? "label" : "name"}
              onChange={(v) => setByLabel(v === "label")}
              data={[
                { value: "name", label: "By name" },
                { value: "label", label: "By label" },
              ]}
            />
          )}
        </div>
        <fieldset className="cfg-opts">
          <legend>What to change</legend>
          {KINDS.map((k) => (
            <label key={k.kind} className="cfg-opt" data-checked={kind === k.kind || undefined} data-disabled={isLocked(k.kind) || undefined}>
              <input type="radio" name="cfg-resource" value={k.kind} checked={kind === k.kind} disabled={isLocked(k.kind)} onChange={() => (setKind(k.kind), setValue(""))} />
              <span className="cfg-opt-name">{k.label}</span>
              {isLocked(k.kind) && <Icon name="lock" />}
              <span className="cfg-opt-hint">{isLocked(k.kind) ? LOCKED_WHY : limitWords(k.kind, ruleOf(k.kind))}</span>
            </label>
          ))}
          {others.map((label) => (
            <label key={label} className="cfg-opt" data-disabled>
              <input type="radio" name="cfg-resource" value={label} disabled />
              <span className="cfg-opt-name">{label}</span>
              <Icon name="lock" />
              <span className="cfg-opt-hint">{LOCKED_WHY}</span>
            </label>
          ))}
        </fieldset>
        {kind === "partition" && rule?.allowed?.length ? (
          <Select label="Partition" data={rule.allowed} value={value || null} onChange={(v) => setValue(v ?? "")} placeholder="Choose a partition" allowDeselect={false} />
        ) : (
          <TextInput
            label={meta.unit && kind !== "cpus" ? `${meta.label}, ${meta.unit}` : meta.label}
            description={kind === "partition" ? undefined : limitWords(kind, rule) === "any" ? undefined : limitWords(kind, rule)}
            value={value}
            onChange={(e) => setValue(e.currentTarget.value)}
            error={wrong}
            inputMode={kind === "partition" ? "text" : "decimal"}
            className="cfg-helper-value"
          />
        )}
        {kind === "partition" && wrong && <p className="sp-alert">{wrong}</p>}
        {preview.map((p) => (
          <LinePreview key={p.line} label="The line that will be written" n={p.line} text={p.text} tone="win" note="preview" />
        ))}
        {refused && <p className="sp-alert">{refused}</p>}
        {!name && <p className="sp-muted">{`Name the ${engine === "nextflow" ? "process" : "rule"} first.`}</p>}
        <div className="cfg-helper-foot">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="filled" leftSection={<Icon name="plus" size="button" />} onClick={insert} disabled={!full || !!refused}>
            Insert into the text
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

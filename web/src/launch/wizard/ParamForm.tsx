import { Button, Checkbox, Group, NativeSelect, Stack, Text, TextInput, Textarea } from "@mantine/core";
import { Fragment, type ReactNode, useId } from "react";
import type { Engine } from "../../api";
import { groupIcon } from "../../icons";
import { FoldSection } from "../../shell/FoldSection";
import { plural } from "../../runs/stateWord";
import {
  type Field,
  type Row,
  type Section,
  type Values,
  REQUIRED,
  buildParams,
  checkValue,
  isChanged,
  own,
  shownValue,
  toYaml,
} from "../schemaFields";
import { type Errors, paramId } from "./formModel";

// The parameter form of step 2: the schema's groups as sections that fold (UX-PAR-30), the fields one
// per row, the params preview and the name-and-value list of a pipeline with no schema.

/** One schema group as a section that folds (UX-PAR-30): its icon, description and counts, and a
 * status that says what needs doing; open at first when it has an issue or a changed value, and
 * when the server finds an error in it. A form of one section shows its fields alone. */
export function ParamGroup({
  id,
  section,
  reveal,
  notes,
  hints,
  values,
  errors,
  tried,
  prefill,
  incomplete,
  onChange,
}: {
  id: string;
  section: Section;
  /** A "Before Launch" link is moving focus to one of its fields. */
  reveal: boolean;
  notes: Record<string, string>;
  /** api §5.12: each field's effective default, in words. */
  hints: Record<string, string>;
  values: Values;
  errors: Errors;
  tried: boolean;
  /** The form prefills the effective defaults: the input shows the default's value. */
  prefill: boolean;
  /** The sources are not complete: an empty required field warns, it does not block. */
  incomplete: boolean;
  onChange: (key: string, value: string | boolean) => void;
}) {
  const required = section.fields.filter((f) => f.required && f.type !== "boolean");
  const empty = required.filter((f) => String((prefill ? shownValue(f, own(values, f.key)) : own(values, f.key)) ?? "").trim() === "").length;
  const changed = section.fields.filter((f) => isChanged(f, own(values, f.key))).length;
  const failed = section.fields.some((f) => errors[`params.${f.key}`]);
  const status = [
    empty
      ? { tone: "issue", text: `${plural(empty, "required field", "required fields")} empty` }
      : required.length
        ? { tone: "ok", text: `${required.length} required · filled` }
        : null,
    changed ? { tone: "changed", text: `${changed} changed` } : null,
  ].filter((s) => s !== null);
  if (!status.length) status.push({ tone: "default", text: "defaults" });
  const sub = [
    section.description,
    plural(section.fields.length, "parameter", "parameters"),
    required.length ? `${required.length} required` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <FoldSection
      id={id}
      icon={groupIcon(section.icon)}
      title={section.title}
      sub={sub}
      status={status.map((s, i) => (
        <Fragment key={s.tone}>
          {i > 0 && " "}
          <span className="launch-status" data-tone={s.tone}>
            {s.text}
          </span>
        </Fragment>
      ))}
      defaultOpen={empty > 0 || changed > 0}
      reveal={reveal ? "link" : failed}
      card
    >
      <ParamRows
        fields={section.fields}
        notes={notes}
        hints={hints}
        values={values}
        errors={errors}
        tried={tried}
        prefill={prefill}
        incomplete={incomplete}
        onChange={onChange}
      />
    </FoldSection>
  );
}

/** The parameters one per line (Thomas, 2026-10-31): each a full-width row. */
export function ParamRows({
  fields,
  notes = {},
  hints = {},
  values,
  errors,
  tried,
  prefill = false,
  incomplete = false,
  onChange,
}: {
  fields: Field[];
  /** A warning under a field, in words: outdir the same as the copied run's. */
  notes?: Record<string, string>;
  /** api §5.12: the effective default's source, in words, under the field. */
  hints?: Record<string, string>;
  values: Values;
  errors: Errors;
  tried: boolean;
  /** The form prefills the effective defaults: the input shows the default's value. */
  prefill?: boolean;
  /** The sources are not complete (api §5.12): an empty required field warns, it does not block. */
  incomplete?: boolean;
  onChange: (key: string, value: string | boolean) => void;
}) {
  return (
    <div className="launch-params">
      {fields.map((field) => {
        const value = prefill ? shownValue(field, own(values, field.key)) : own(values, field.key);
        // the client's check once the field was touched or Launch pressed, else the server's answer
        let wrong = value !== undefined || tried ? checkValue(field, value) : null;
        if (incomplete && wrong === REQUIRED) wrong = null;
        const note = own(notes, field.key);
        const hint = own(hints, field.key);
        return (
          <Fragment key={field.key}>
            <ParamField
              field={field}
              value={value}
              hint={hint}
              error={wrong ?? errors[`params.${field.key}`]}
              onChange={(v) => onChange(field.key, v)}
            />
            {note && <p className="launch-warning">{note}</p>}
          </Fragment>
        );
      })}
    </div>
  );
}

/** What Launch sends, built by the same `buildParams` as the request (UX-PAR-32). Nextflow reads
 * it as params.json; Snakemake gets the same JSON as a config file, shown here as YAML. With the
 * effective defaults (api §5.12), only the values the user changed. */
export function ParamsPreview({
  engine,
  fields,
  values,
  rows,
  extra,
  effective,
}: {
  engine: Engine;
  fields: Field[];
  values: Values;
  rows: Row[];
  extra: string | null;
  effective?: boolean;
}) {
  const snakemake = engine === "snakemake";
  const label = snakemake ? "Config preview, as YAML" : "params.json preview";
  let text: string | null;
  try {
    const params = buildParams(fields, values, rows, extra !== null || !!effective);
    text = snakemake ? toYaml(params) : `${JSON.stringify(params, null, 2)}\n`;
  } catch {
    text = null;
  }
  return (
    <FoldSection id="launch-preview" icon="fileCode" title={label} card className="launch-preview-card" defaultOpen={false}>
      <Text size="sm" className="launch-preview-note" mb="sm">
        {effective
          ? `Only the values you changed${extra ? `, written to the run directory and passed with --configfile, after ${extra}` : ""}; a value a profile, the pipeline's config or the params file sets keeps coming from it (api §5.12).`
          : extra
          ? `Only the keys you set · written to the run directory and passed with --configfile, after ${extra} · other keys come from ${extra}, then the pipeline`
          : snakemake
          ? "Only the values set, and a nested map whole once one of its values is set. Spectio writes them to .spectio/params.json in the run directory, passed with --configfile; shown here as YAML."
          : "Only the values set. Spectio writes them to .spectio/params.json in the run directory, passed with -params-file."}
      </Text>
      {text === null ? (
        <Text size="sm">A JSON field does not parse yet: the preview waits for it.</Text>
      ) : (
        <pre className="launch-preview" aria-label={label}>
          {text}
        </pre>
      )}
    </FoldSection>
  );
}

function ParamField({
  field,
  value,
  hint,
  error,
  onChange,
}: {
  field: Field;
  value: string | boolean | undefined;
  /** api §5.12: where the shown default comes from, in words ("from profile test"). */
  hint?: string;
  error?: string;
  onChange: (value: string | boolean) => void;
}) {
  const shown = field.default === undefined ? "" : `default ${JSON.stringify(field.default)}`;
  const changed = isChanged(field, value);
  const meta = [field.type === "json" ? "JSON" : field.type, field.format, changed ? "changed" : null, changed ? shown || "no default" : shown]
    .filter(Boolean)
    .join(" · ");
  // One row (Thomas, 2026-10-31): the name with the meta on its line, the input, the help under
  // it. The accessible description stays one text, "help · meta" (visually hidden); the visible
  // meta and help are its copy, hidden from assistive technology.
  const description = [field.help, hint, meta].filter(Boolean).join(" · ") || undefined;
  const descriptionId = useId();
  const inputContainer = (input: ReactNode) => (
    <>
      {meta && (
        <span className="launch-param-meta" aria-hidden="true">
          {meta}
        </span>
      )}
      <div className="launch-param-input">{input}</div>
      {hint && (
        <span className="launch-param-source" aria-hidden="true">
          {hint}
        </span>
      )}
      {field.help && (
        <span className="launch-param-help" aria-hidden="true">
          {field.help}
        </span>
      )}
    </>
  );
  const placeholder =
    field.default === undefined || typeof field.default === "boolean"
      ? undefined
      : typeof field.default === "string"
        ? field.default
        : JSON.stringify(field.default);
  // required or optional as text in the label, so in the accessible name (Thomas, 2026-10-31)
  const label = (
    <>
      {field.label} <span className="launch-param-need" data-required={field.required || undefined}>({field.required ? "required" : "optional"})</span>
    </>
  );
  const common = {
    id: paramId(field.key),
    label,
    description,
    error,
    inputContainer,
    withAsterisk: false, // the word "(required)" replaces Mantine's asterisk (CR-P3T32-01)
    classNames: { root: "launch-param", description: "sp-sr" },
  };
  switch (field.type) {
    case "boolean":
      // The same row as the other fields (CR-P3PARC-01): Checkbox has no inputContainer and does
      // not link its description to the input, so the row and the description are drawn here.
      return (
        <div className="launch-param">
          <Checkbox
            id={paramId(field.key)}
            className="launch-param-check"
            label={label}
            aria-describedby={descriptionId}
            error={error}
            checked={typeof value === "boolean" ? value : field.default === true}
            onChange={(e) => onChange(e.currentTarget.checked)}
          />
          <span id={descriptionId} className="sp-sr">
            {description}
          </span>
          <span className="launch-param-meta" aria-hidden="true">
            {meta}
          </span>
          {hint && (
            <span className="launch-param-source" aria-hidden="true">
              {hint}
            </span>
          )}
          {field.help && (
            <span className="launch-param-help" aria-hidden="true">
              {field.help}
            </span>
          )}
        </div>
      );
    case "enum":
      return (
        <NativeSelect
          {...common}
          required={field.required}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.currentTarget.value)}
          data={[{ value: "", label: shown ? `(${shown})` : "(not set)" }, ...(field.options ?? []).map(String)]}
        />
      );
    case "json":
      return (
        <Textarea
          {...common}
          required={field.required}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.currentTarget.value)}
          placeholder="JSON"
          autosize
          minRows={1}
        />
      );
    default:
      return (
        <TextInput
          {...common}
          required={field.required}
          inputMode={numericMode(field)}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.currentTarget.value)}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
        />
      );
  }
}

/** The phone keyboard of a number field. A checked text input, not type="number": that one empties
 * its value on text it cannot read (so neither check could name the mistake), steps on the scroll
 * wheel and reads decimals by locale. The numeric and decimal keypads have no minus sign on iOS, so
 * a field whose schema allows a negative minimum keeps the full keyboard. */
function numericMode(field: Field): "numeric" | "decimal" | undefined {
  if (field.type !== "integer" && field.type !== "number") return undefined;
  if (field.minimum !== undefined && field.minimum < 0) return undefined;
  return field.type === "integer" ? "numeric" : "decimal";
}

/** Parameters as name and value when the pipeline has no schema (schema_source `none`). */
export function KeyValueRows({ rows, onChange }: { rows: Row[]; onChange: (rows: Row[]) => void }) {
  const set = (i: number, row: Row) => onChange(rows.map((r, j) => (j === i ? row : r)));
  return (
    <Stack gap="xs">
      {rows.map((row, i) => (
        <Group key={i} gap="xs" align="flex-end" wrap="wrap">
          <TextInput
            style={{ flex: "1 1 140px" }}
            label={`Name, row ${i + 1}`}
            value={row.key}
            onChange={(e) => set(i, { ...row, key: e.currentTarget.value })}
            spellCheck={false}
            autoComplete="off"
          />
          <TextInput
            style={{ flex: "2 1 180px" }}
            label={`Value, row ${i + 1}`}
            value={row.value}
            onChange={(e) => set(i, { ...row, value: e.currentTarget.value })}
            spellCheck={false}
            autoComplete="off"
          />
          <Button
            type="button"
            variant="default"
            onClick={() => onChange(rows.filter((_, j) => j !== i))}
          >
            Remove row {i + 1}
          </Button>
        </Group>
      ))}
      <div>
        <Button type="button" variant="default" onClick={() => onChange([...rows, { key: "", value: "" }])}>
          Add a parameter
        </Button>
      </div>
    </Stack>
  );
}

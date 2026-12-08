import { Button, Checkbox, Group, NativeSelect, Stack, Text, TextInput, Textarea } from "@mantine/core";
import { Fragment, type ReactNode, useContext, useEffect, useId, useRef, useState } from "react";
import type { Engine } from "../../api";
import { Icon, groupIcon } from "../../icons";
import { SectionCard, Tag } from "../../shell/ui";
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
import { SheetColumns } from "../../catalog/SheetColumns";
import { type SheetColumn, exampleSheet } from "../../catalog/pipelineData";
import { type Errors, paramId } from "./formModel";
import { PathBase, type PathKind, PathPicker, usePathCheck, usePickerInfo } from "./PathPicker";
import { SHEET_VALUE } from "./sheet";
import { SheetEditor } from "./SheetEditor";

/** The schema formats that name a path, and what Browse picks for each (next-wave T4). */
const PATH_KIND: Record<string, PathKind> = { "file-path": "file", "directory-path": "dir", path: "any" };

/** The samplesheets edited as tables, by parameter, and how to set or drop one. */
export interface Sheets {
  texts: Record<string, string>;
  edit: (key: string, csv: string | null) => void;
}

// The parameter form of step 2: the schema's groups as sections that fold (UX-PAR-30), the fields one
// per row, the params preview and the name-and-value list of a pipeline with no schema.

/** One schema group as a card that folds (UX-PAR-30): its icon chip and name, a tag that says
 * "defaults", "N changed" or what is still to fill. Open at first when it has a required field or a
 * changed value, and when the server finds an error in it or a "Before Launch" link leads to it. A
 * form of one section shows its fields alone. */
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
  sheets,
  tables,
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
  /** Each samplesheet parameter's columns, shown under its field. */
  sheets?: Record<string, SheetColumn[]>;
  /** The samplesheets edited as tables (next-wave T4). */
  tables?: Sheets;
  onChange: (key: string, value: string | boolean) => void;
}) {
  const required = section.fields.filter((f) => f.required && f.type !== "boolean");
  const empty = required.filter((f) => String((prefill ? shownValue(f, own(values, f.key)) : own(values, f.key)) ?? "").trim() === "").length;
  const changed = section.fields.filter((f) => isChanged(f, own(values, f.key))).length;
  const failed = section.fields.some((f) => errors[`params.${f.key}`]);
  const [open, setOpen] = useState(required.length > 0 || changed > 0);
  const link = reveal ? "link" : failed;
  useEffect(() => {
    if (link) setOpen(true);
  }, [link]);
  return (
    <SectionCard
      id={id}
      icon={groupIcon(section.icon)}
      section="launch"
      title={section.title}
      description={section.description}
      collapsible
      open={open}
      onOpenChange={setOpen}
      actions={
        <>
          {empty > 0 && <Tag tone="warn">{`${empty} required empty`}</Tag>}
          {changed > 0 ? <Tag tone="brand">{`${changed} changed`}</Tag> : <Tag>defaults</Tag>}
        </>
      }
    >
      {open && (
        <ParamRows
          fields={section.fields}
          notes={notes}
          hints={hints}
          values={values}
          errors={errors}
          tried={tried}
          prefill={prefill}
          incomplete={incomplete}
          sheets={sheets}
          tables={tables}
          onChange={onChange}
        />
      )}
    </SectionCard>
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
  sheets = {},
  tables,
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
  /** Each samplesheet parameter's columns (inspect's `samplesheets`), shown under its field. */
  sheets?: Record<string, SheetColumn[]>;
  /** The samplesheets edited as tables (next-wave T4); none: no "Edit as a table". */
  tables?: Sheets;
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
        const sheet = own(sheets, field.key);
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
            {sheet && <SheetHint name={field.key} columns={sheet} value={value} tables={tables} onChange={(v) => onChange(field.key, v)} />}
          </Fragment>
        );
      })}
    </div>
  );
}

/** A samplesheet field's expected columns, on one line, and the table and an example row one
 * fold away (board Proposal-Pipeline-H). */
export function SheetHint({
  name,
  columns,
  value,
  tables,
  onChange,
  fill = false,
  bare = false,
}: {
  name: string;
  columns: SheetColumn[];
  value: string | boolean | undefined;
  tables?: Sheets;
  onChange: (value: string) => void;
  /** "From a folder" (inputs K): the button fills the table from a folder, by the sheet's own file
   * columns. */
  fill?: boolean;
  /** No column list under it: the card says it once. */
  bare?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const text = tables ? own(tables.texts, name) : undefined;
  // the table is in use while the field names its file: a path typed over it wins
  const used = text !== undefined && value === SHEET_VALUE;
  const rows = used ? text.trimEnd().split("\n").length - 1 : 0;
  return (
    <div className="launch-sheet">
      {tables && (
        <div className="launch-sheet-use">
          {used && <span className="launch-sheet-in-use">{`A table of ${rows} ${rows === 1 ? "row" : "rows"}, written as ${SHEET_VALUE} at launch`}</span>}
          <Button variant="default" size="xs" leftSection={<Icon name={fill ? "folder" : "table"} size="button" />} aria-haspopup="dialog" onClick={() => setEditing(true)}>
            {fill ? `Fill ${name} from a folder` : used ? `Edit the table of ${name}` : `Edit ${name} as a table`}
          </Button>
          {used && (
            <Button
              variant="subtle"
              size="xs"
              onClick={() => {
                tables.edit(name, null);
                onChange("");
              }}
            >
              Stop using the table
            </Button>
          )}
          <SheetEditor
            name={name}
            columns={columns}
            initial={text ?? null}
            fillFirst={fill}
            opened={editing}
            onClose={() => setEditing(false)}
            onUse={(csv) => {
              tables.edit(name, csv);
              onChange(SHEET_VALUE);
              setEditing(false);
            }}
          />
        </div>
      )}
      {!bare && (<>
      <p className="launch-param-help">
        {"Expected columns: "}
        {columns.map((c, i) => (
          <Fragment key={c.name}>
            {i > 0 && ", "}
            <span className="sp-mono">{c.name}</span>
            {c.required ? "" : " (optional)"}
          </Fragment>
        ))}
      </p>
      <details className="launch-sheet-more">
        <summary>{`The columns of ${name}, and an example`}</summary>
        <SheetColumns name={name} columns={columns} compact />
        <pre className="sp-pl-example" aria-label={`An example of ${name}`}>
          {exampleSheet(columns, ",")}
        </pre>
      </details>
      </>)}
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
  const [open, setOpen] = useState(false);
  const note = effective
    ? `Only the values you changed${extra ? `, passed with --configfile after ${extra}` : ""}; the rest keeps coming from its source.`
    : extra
      ? `Only the keys you set · written to the run directory and passed with --configfile, after ${extra} · other keys come from ${extra}, then the pipeline`
      : "Only the values set, written to .spectio/params.json in the run directory.";
  return (
    <SectionCard id="launch-preview" icon="fileCode" section="launch" title={label} collapsible open={open} onOpenChange={setOpen} className="launch-preview-card">
      {open && (
        <>
          <p className="sp-muted launch-preview-note">{note}</p>
          {text === null ? (
            <Text size="sm">A JSON field does not parse yet: the preview waits for it.</Text>
          ) : (
            <pre className="launch-preview" aria-label={label}>
              {text}
            </pre>
          )}
        </>
      )}
    </SectionCard>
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
      if (field.type === "string" && field.format && Object.hasOwn(PATH_KIND, field.format)) {
        return (
          <PathField
            field={field}
            kind={PATH_KIND[field.format]}
            value={typeof value === "string" ? value : ""}
            onChange={onChange}
            placeholder={placeholder}
            common={common}
          />
        );
      }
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

/** A path parameter (next-wave T4): its input with Browse beside it, which opens the runner's
 * folders, and under it what the runner says of the path typed or pasted. */
function PathField({
  field,
  kind,
  value,
  onChange,
  placeholder,
  common,
}: {
  field: Field;
  kind: PathKind;
  value: string;
  onChange: (value: string) => void;
  placeholder: string | undefined;
  common: { inputContainer: (input: ReactNode) => ReactNode } & Record<string, unknown>;
}) {
  const [browsing, setBrowsing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const info = usePickerInfo(field.key);
  const check = usePathCheck(info.output ? "" : value, kind);
  const hint = [field.mimetype, field.pattern].filter(Boolean).join(" · ") || null;
  const base = useContext(PathBase);
  const start = value.startsWith("/") ? value : base; // a file opens on its folder, the file selected
  return (
    <>
      <TextInput
        {...common}
        required={field.required}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        inputContainer={(input) =>
          common.inputContainer(
            <>
              <div className="launch-path-row">
                {input}
                <Button ref={button} variant="light" leftSection={<Icon name="folder" size="button" />} aria-haspopup="dialog" aria-label={`Browse for ${field.label}`} onClick={() => setBrowsing(true)}>
                  Browse
                </Button>
              </div>
              {check && (
                <span className="launch-path-check" data-ok={check.ok || undefined} role="status">
                  <Icon name={check.ok ? "check" : "warn"} size="mark" />
                  {check.word}
                </span>
              )}
            </>,
          )
        }
      />
      <PathPicker
        opened={browsing}
        onClose={() => setBrowsing(false)}
        onPick={onChange}
        start={start}
        kind={kind}
        title={`Choose a ${kind === "dir" ? "folder" : kind === "file" ? "file" : "path"} for ${field.label}`}
        hint={hint}
        pattern={field.pattern}
        info={info}
      />
    </>
  );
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

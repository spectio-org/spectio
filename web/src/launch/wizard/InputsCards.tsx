import { NativeSelect, TextInput, Textarea } from "@mantine/core";
import { type ReactNode, useCallback, useContext, useEffect, useId, useMemo, useState } from "react";
import { type Inputs, type JSONSchema, type MainInput, type ModeChoice, type OwnTest, type PathTree, type Scenario, listPath, treePath } from "../../api";
import { type SheetColumn, sheetColumns } from "../../catalog/pipelineData";
import { Icon } from "../../icons";
import { SectionCard, Tag } from "../../shell/ui";
import { type Field, buildParams, own, toYaml } from "../schemaFields";
import { type Sheets, ParamRows, SheetHint } from "./ParamForm";
import { FolderWarnings, PathBase, PickerDetails, type PickerInfo, SheetSummary, pathProblem, useSheetCheck } from "./PathPicker";
import { NO_TEST, type SampleRow, declaredFiles, globParts, samplesByConvention } from "./inputs";
import { SHEET_VALUE } from "./sheet";
import { SheetEditor } from "./SheetEditor";
import type { LaunchForm } from "./useLaunchForm";

// The Inputs step's cards (next-wave inputs K; board Proposal-LaunchInputs-K; their own step, Thomas
// 2026-12-08): Data (the main input, its control by kind: a samplesheet with its check, a folder with
// the samples a catalog descriptor's convention finds, a glob with its matches, Snakemake's tables, a
// PEP project, a switch between the branches of a `oneOf`, or one of the pipeline's own tests),
// reference data when the pipeline declares some (a preset it declares, or files, under its own
// title), Output (outdir, or where a Snakemake workflow writes). No field of science is assumed.

/** The format that gives a field Browse, by kind of main input. */
const FORMAT: Partial<Record<MainInput["kind"], string>> = {
  sheet: "file-path",
  ids: "file-path",
  file: "file-path",
  pep: "file-path",
  table: "file-path",
  folder: "directory-path",
  path: "path",
};

export { cardKeys } from "./inputs";

/** What the Inputs and Parameters steps share: the samplesheets' columns, the edited tables, the
 * pipeline's folder for relative paths, the cards' inputs, and each field's picker details (the
 * sheet schema, the descriptor's convention, the file kinds the pipeline declares). */
export function useCards(form: LaunchForm) {
  const { loaded, module, sheetTexts, editSheet } = form;
  const tables = useMemo(() => ({ texts: sheetTexts, edit: editSheet }), [sheetTexts, editSheet]);
  // inspect's samplesheets (api §5, 2026-12-07): each one's columns, under its field
  const sheets = useMemo(() => {
    const found: Record<string, SheetColumn[]> = {};
    for (const [name, schema] of Object.entries(loaded?.samplesheets ?? {})) {
      const columns = sheetColumns(schema);
      if (columns?.length) found[name] = columns;
    }
    return found;
  }, [loaded]);
  const base = loaded?.location?.startsWith("/") ? loaded.location : "";
  const inputs = loaded?.inputs && !module ? loaded.inputs : null;
  const mode = inputs ? chosenMode(form, inputs) : null;
  const pickerInfo = useCallback(
    (key: string): PickerInfo => {
      const schemas = loaded?.samplesheets ?? {};
      const item = inputs?.main.find((m) => m.key === key);
      const main = item !== undefined && key === inputs?.main[0]?.key;
      return {
        sheetSchema: Object.hasOwn(schemas, key) ? schemas[key] : undefined,
        convention: inputs?.convention && main ? { convention: inputs.convention, mode, modes: inputs.mode?.choices ?? [], checks: inputs.checks } : null,
        declared: declaredFiles(item?.pattern ?? null, Object.hasOwn(sheets, key) ? sheets[key] : null, main ? mode : null),
      };
    },
    [loaded, inputs, mode, sheets],
  );
  return { tables, sheets, base, inputs, pickerInfo };
}

/** The pipeline's folder and the picker details, for the fields of a step. */
export function CardsContext({ cards, children }: { cards: ReturnType<typeof useCards>; children: ReactNode }) {
  return (
    <PathBase.Provider value={cards.base}>
      <PickerDetails.Provider value={cards.pickerInfo}>{children}</PickerDetails.Provider>
    </PathBase.Provider>
  );
}

interface Ctx {
  form: LaunchForm;
  sheets: Record<string, SheetColumn[]>;
  tables: Sheets;
}

function fieldOf(form: LaunchForm, key: string, kind?: MainInput["kind"]): Field {
  const found = form.fields.find((f) => f.key === key);
  const base: Field = found ?? { key, path: [key], label: key, type: "string", required: false, default: undefined, help: null, format: null };
  const format = kind ? FORMAT[kind] : undefined;
  return format && base.type === "string" && !base.format ? { ...base, format } : base;
}

function Rows({ ctx, fields, withSheet = false }: { ctx: Ctx; fields: Field[]; withSheet?: boolean }) {
  const { form } = ctx;
  return (
    <ParamRows
      fields={fields}
      notes={form.notes}
      hints={form.hints}
      values={form.values}
      errors={form.errors}
      tried={form.tried}
      prefill={form.defaultsMode}
      incomplete={form.incomplete}
      sheets={withSheet ? ctx.sheets : {}}
      tables={ctx.tables}
      onChange={form.editParam}
    />
  );
}

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** A path as the runner reads it: a relative one against the pipeline's folder (a local one). */
function absolute(value: string, base: string): string | null {
  if (value.startsWith("/")) return value;
  return value && base ? `${base.replace(/\/$/, "")}/${value}` : null;
}

export function InputsCards({ form, sheets, tables, inputs }: Ctx & { inputs: Inputs }) {
  const ctx = { form, sheets, tables };
  const source = inputs.source === "descriptor" ? "the catalog entry's descriptor" : inputs.source === "schema" ? "the pipeline's schema" : "the pipeline's config";
  const tests = form.testOn ? (form.loaded?.tests ?? []) : [];
  const testing = form.testOn && Object.keys(form.testSent).length > 0;
  const main = inputs.alternatives.length > 1 ? <Branches ctx={ctx} inputs={inputs} /> : inputs.main.map((m) => <MainField key={m.key} ctx={ctx} item={m} inputs={inputs} />);
  return (
    <>
      {(inputs.main.length > 0 || tests.length > 0 || testing) && (
        <SectionCard id="launch-inputs-main" icon="file" section="launch" title="Data" description={`Read from ${source}${tests.length ? ", and the pipeline's tests" : ""}`} actions={testing ? <Tag tone="brand">A pipeline test</Tag> : inputs.main.length ? <KindTag inputs={inputs} /> : undefined}>
          {tests.length > 0 || testing ? <DataOrTest form={form} tests={tests} hasMain={inputs.main.length > 0} main={main} /> : main}
        </SectionCard>
      )}
      {(inputs.genome || inputs.references.length > 0) && <References ctx={ctx} inputs={inputs} />}
      {inputs.output && <Output ctx={ctx} inputs={inputs} />}
    </>
  );
}

/** The data, or one of the pipeline's own tests (api §5.6, 2026-12-08): each test is a CI step
 * of the pipeline or a config file of its test folder, and brings its own data. */
function DataOrTest({ form, tests, hasMain, main }: { form: LaunchForm; tests: Scenario[]; hasMain: boolean; main: ReactNode }) {
  const testing = Object.keys(form.testSent).length > 0;
  const [on, setOn] = useState(testing);
  const name = useId();
  const choose = (test: boolean) => {
    setOn(test);
    if (!test) form.chooseScenario(null);
    else if (!testing && tests[0]) form.chooseScenario(tests[0]);
  };
  return (
    <div className="launch-inputs-branches">
      <fieldset className="launch-inputs-opts" data-row>
        <legend className="sp-sr">What the run reads</legend>
        <label className="launch-inputs-opt" data-on={!on || undefined}>
          <input type="radio" name={name} checked={!on} onChange={() => choose(false)} />
          <span>
            <span className="launch-inputs-opt-t">{hasMain ? "Your data" : "The pipeline's own config"}</span>
            <span className="launch-inputs-opt-d">{hasMain ? "Given below" : "From the pipeline's folder"}</span>
          </span>
        </label>
        <label className="launch-inputs-opt" data-on={on || undefined}>
          <input type="radio" name={name} checked={on} onChange={() => choose(true)} />
          <span>
            <span className="launch-inputs-opt-t">Run one of the pipeline's tests</span>
            <span className="launch-inputs-opt-d">{`${tests.length} ${tests.length === 1 ? "test" : "tests"}, from its CI and test folder`}</span>
          </span>
        </label>
      </fieldset>
      {on ? <TestPanel form={form} tests={tests} /> : main}
    </div>
  );
}

const TEST_FIELDS: [keyof Omit<OwnTest, "targets">, string, string][] = [
  ["workdir", "Working directory", "The folder of the pipeline the run reads as its own (snakemake --directory), like .test"],
  ["params_file", "Config file", "A config file of the pipeline, given first with --configfile"],
  ["main_script", "Snakefile", "A Snakefile of the pipeline; empty: workflow/Snakefile"],
  ["workflow_profile", "Workflow profile", "A profile folder of the pipeline, passed with --workflow-profile"],
];

/** A test chosen from inspect's list, what it sets, and an Advanced fold to type the fields. */
function TestPanel({ form, tests }: { form: LaunchForm; tests: Scenario[] }) {
  const { ownTest, setOwnTest, scenario, errors } = form;
  const [advanced, setAdvanced] = useState(!scenario && Object.keys(form.testSent).length > 0);
  const ids = useId();
  const set = (patch: Partial<OwnTest>) => setOwnTest({ ...ownTest, ...patch });
  const index = scenario ? tests.indexOf(scenario) : -1;
  // the typed text, kept as typed so Enter makes a new line; the targets are its non-empty lines
  const [text, setText] = useState(ownTest.targets.join("\n"));
  const lines = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean);
  const shown = lines(text).join("\n") === ownTest.targets.join("\n") ? text : ownTest.targets.join("\n");
  return (
    <div id="launch-inputs-test" className="launch-inputs-test">
      {tests.length > 0 && (
        <NativeSelect
          label="Test"
          description="The pipeline's tests, as its CI runs them"
          inputWrapperOrder={["label", "input", "description", "error"]}
          value={index >= 0 ? String(index) : ""}
          onChange={(e) => form.chooseScenario(e.currentTarget.value === "" ? NO_TEST : tests[Number(e.currentTarget.value)])}
          data={[...(index < 0 ? [{ value: "", label: "(typed by hand, below)" }] : []), ...tests.map((t, i) => ({ value: String(i), label: t.name }))]}
          error={errors.test}
        />
      )}
      <dl className="launch-inputs-testkv" aria-label="What the test sets">
        <dt>Working directory</dt>
        <dd className="sp-mono">{ownTest.workdir || "the pipeline's folder"}</dd>
        <dt>Config</dt>
        <dd className="sp-mono">{ownTest.params_file || "the pipeline's own"}</dd>
        <dt>Snakefile</dt>
        <dd className="sp-mono">{ownTest.main_script || "workflow/Snakefile"}</dd>
        <dt>Profile</dt>
        <dd className="sp-mono">{ownTest.workflow_profile || "none"}</dd>
        <dt>Targets</dt>
        <dd className="sp-mono">{ownTest.targets.length ? ownTest.targets.join(" ") : "the default rule"}</dd>
        {scenario && (
          <>
            <dt>Source</dt>
            <dd className="sp-mono">{scenario.source}</dd>
          </>
        )}
      </dl>
      <button type="button" className="launch-inputs-fold" aria-expanded={advanced} aria-controls={`${ids}-adv`} onClick={() => setAdvanced(!advanced)}>
        <Icon name={advanced ? "chevronDown" : "chevronRight"} size="button" />
        Advanced: type the fields
      </button>
      {advanced && (
        <div id={`${ids}-adv`} className="launch-inputs-adv">
          {TEST_FIELDS.map(([key, label, help]) => (
            <TextInput
              key={key}
              label={label}
              description={help}
              inputWrapperOrder={["label", "input", "description", "error"]}
              value={ownTest[key] ?? ""}
              onChange={(e) => set({ [key]: e.currentTarget.value || null })}
              className="sp-mono"
              spellCheck={false}
              autoComplete="off"
            />
          ))}
          <Textarea
            label="Targets"
            description="Files to make, one per line, relative to the working directory; empty: the default rule"
            inputWrapperOrder={["label", "input", "description", "error"]}
            value={shown}
            onChange={(e) => {
              setText(e.currentTarget.value);
              set({ targets: lines(e.currentTarget.value) });
            }}
            autosize
            minRows={2}
            spellCheck={false}
          />
        </div>
      )}
    </div>
  );
}

const KIND_WORDS: Record<MainInput["kind"], string> = {
  sheet: "Samplesheet",
  ids: "List of IDs",
  glob: "Files by pattern",
  folder: "A folder",
  file: "A file",
  path: "A path",
  table: "Sample tables",
  pep: "PEP project",
  text: "Input",
};

function KindTag({ inputs }: { inputs: Inputs }) {
  if (inputs.alternatives.length > 1) return <Tag tone="brand">One of {inputs.alternatives.length}</Tag>;
  return <Tag tone="brand">{KIND_WORDS[inputs.main[0].kind]}</Tag>;
}

/** A `oneOf` of inputs: one radio per branch, the chosen branch's fields under it. Switching
 * clears the other branches, so exactly one is sent. */
function Branches({ ctx, inputs }: { ctx: Ctx; inputs: Inputs }) {
  const { form } = ctx;
  const filled = inputs.alternatives.findIndex((b) => b.some((k) => text(own(form.values, k)).trim()));
  const [chosen, setChosen] = useState(Math.max(0, filled));
  const name = useId();
  const branch = inputs.alternatives[chosen] ?? [];
  function choose(i: number) {
    setChosen(i);
    inputs.alternatives.forEach((b, j) => {
      if (j !== i) for (const k of b) if (text(own(form.values, k))) form.editParam(k, "");
    });
  }
  return (
    <div className="launch-inputs-branches">
      <fieldset className="launch-inputs-opts">
        <legend className="sp-sr">Start from</legend>
        {inputs.alternatives.map((b, i) => {
          const item = inputs.main.find((m) => m.key === b[0]);
          return (
            <label key={b.join(",")} className="launch-inputs-opt" data-on={i === chosen || undefined}>
              <input type="radio" name={name} checked={i === chosen} onChange={() => choose(i)} />
              <span>
                <span className="launch-inputs-opt-t">{item ? KIND_WORDS[item.kind] : "Input"}</span>
                <span className="launch-inputs-opt-d sp-mono">{b.join(" + ")}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
      <div className="launch-inputs-branch">
        {branch.map((k) => {
          const item = inputs.main.find((m) => m.key === k) ?? { key: k, kind: "text" as const, required: true, exists: false, pattern: null, label: null };
          return <MainField key={k} ctx={ctx} item={item} inputs={inputs} />;
        })}
        <p className="sp-muted launch-inputs-note">{`Exactly one of ${inputs.alternatives.map((b) => b.join(" and ")).join(" or ")} goes with the launch: the others are not sent.`}</p>
      </div>
    </div>
  );
}

function MainField({ ctx, item, inputs }: { ctx: Ctx; item: MainInput; inputs: Inputs }) {
  const field = fieldOf(ctx.form, item.key, item.kind);
  const labelled = item.label ? { ...field, label: item.label } : field;
  switch (item.kind) {
    case "sheet":
      return <SheetInput ctx={ctx} item={item} field={labelled} />;
    case "table":
      return <TableInput ctx={ctx} item={item} field={labelled} />;
    case "folder":
      return <FolderInput ctx={ctx} item={item} field={labelled} inputs={inputs} />;
    case "glob":
      return <GlobInput ctx={ctx} field={labelled} />;
    case "pep":
      return <PepInput ctx={ctx} field={labelled} />;
    default:
      return (
        <>
          <Rows ctx={ctx} fields={[labelled]} withSheet={item.kind === "ids"} />
          {item.kind === "ids" && <p className="sp-muted launch-inputs-note">A file with one ID per row.</p>}
          <Exists ctx={ctx} item={item} />
        </>
      );
  }
}

/** A main input whose schema says `exists`: missing on the runner, it blocks Launch; else the
 * field's own check only warns (inputs K, decision 3). */
function Exists({ ctx, item }: { ctx: Ctx; item: MainInput }) {
  const value = text(own(ctx.form.values, item.key)).trim();
  const { blockInput } = ctx.form;
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setMissing(false);
    if (!item.exists || !value.startsWith("/")) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      listPath(value, controller.signal).catch((e: unknown) => controller.signal.aborted || setMissing(pathProblem(e) === "Nothing there on the runner."));
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, item.exists]);
  useEffect(() => {
    blockInput(`${item.key}:exists`, missing ? "no such file on the runner, and the schema says it must exist" : null);
    return () => blockInput(`${item.key}:exists`, null);
  }, [missing, item.key, blockInput]);
  return null;
}

type SheetTab = "file" | "table" | "folder";

/** A samplesheet: A file (its path, checked by the server), Edit as a table, From a folder. */
function SheetInput({ ctx, item, field }: { ctx: Ctx; item: MainInput; field: Field }) {
  const { form, sheets, tables } = ctx;
  const columns = own(sheets, item.key);
  const value = text(own(form.values, item.key));
  const inTable = value === SHEET_VALUE && own(tables.texts, item.key) !== undefined;
  const [tab, setTab] = useState<SheetTab>(inTable ? "table" : "file");
  const ids = useId();
  const tabs: [SheetTab, string, "file" | "table" | "folder"][] = [
    ["file", "A file", "file"],
    ["table", "Edit as a table", "table"],
    ["folder", "From a folder", "folder"],
  ];
  const shown = columns ? tabs : tabs.slice(0, 1);
  function onKey(e: React.KeyboardEvent, i: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = shown[(i + (e.key === "ArrowRight" ? 1 : shown.length - 1)) % shown.length][0];
    setTab(next);
    document.getElementById(`${ids}-${next}`)?.focus();
  }
  return (
    <div className="launch-inputs-sheet">
      {shown.length > 1 && (
        <div className="launch-inputs-tabs" role="tablist" aria-label={`How to give ${field.label}`}>
          {shown.map(([id, label, icon], i) => (
            <button
              key={id}
              id={`${ids}-${id}`}
              type="button"
              role="tab"
              className="launch-inputs-tab"
              aria-selected={tab === id}
              aria-controls={`${ids}-panel`}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={(e) => onKey(e, i)}
            >
              <Icon name={icon} size="button" />
              {label}
            </button>
          ))}
        </div>
      )}
      <div id={`${ids}-panel`} role={shown.length > 1 ? "tabpanel" : undefined} aria-labelledby={shown.length > 1 ? `${ids}-${tab}` : undefined} className="launch-inputs-panel">
        {tab === "file" && (
          <>
            <Rows ctx={ctx} fields={[field]} />
            {!inTable && <SheetCheckFor ctx={ctx} item={item} columns={columns ?? null} path={value} />}
            <Exists ctx={ctx} item={item} />
          </>
        )}
        {tab !== "file" && columns && (
          <SheetHint name={item.key} columns={columns} value={value} tables={tables} onChange={(v) => form.editParam(item.key, v)} fill={tab === "folder"} />
        )}
      </div>
    </div>
  );
}

/** The rows of a check as CSV in the sheet's columns, for the table editor. */
function csvOf(columns: SheetColumn[], rows: unknown[]): string {
  const cell = (v: unknown) => {
    const s = v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v);
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const lines = [columns.map((c) => c.name).join(",")];
  for (const r of rows) if (r && typeof r === "object") lines.push(columns.map((c) => cell((r as Record<string, unknown>)[c.name])).join(","));
  return `${lines.join("\n")}\n`;
}

/** The server's check of the sheet a path names, inline and open (inputs K, decision 1): rows,
 * schema errors and missing files; "Open in the table" loads it into the table editor, and a
 * fixed sheet goes with the launch as a new file, the original never written. A missing file in a
 * column whose schema says `exists` blocks Launch. */
function SheetCheckFor({ ctx, item, columns, path, schema, kind = "sheet" }: { ctx: Ctx; item: MainInput; columns: SheetColumn[] | null; path: string; schema?: JSONSchema | null; kind?: "sheet" | "pep" }) {
  const { form, tables } = ctx;
  const base = useContext(PathBase);
  const at = absolute(path.trim(), base);
  const sheetSchema = schema !== undefined ? schema : (own(form.loaded?.samplesheets ?? {}, item.key) ?? null);
  const { check, error, busy } = useSheetCheck(at, sheetSchema, kind);
  const [editing, setEditing] = useState(false);
  const blocking = check?.files.filter((f) => f.blocking) ?? [];
  const { blockInput } = form;
  const why = blocking.length ? `${blocking.length} file${blocking.length > 1 ? "s" : ""} the sheet names ${blocking.length > 1 ? "are" : "is"} missing (row ${blocking[0].row}, ${blocking[0].column})` : null;
  useEffect(() => {
    blockInput(`${item.key}:sheet`, why);
    return () => blockInput(`${item.key}:sheet`, null);
  }, [why, item.key, blockInput]);
  if (!at) return null;
  const objects = check?.rows.filter((r) => typeof r === "object") ?? [];
  return (
    <div className="launch-inputs-check">
      <SheetSummary check={check} error={error} busy={busy} />
      {check && columns && objects.length > 0 && (
        <div className="launch-inputs-actions">
          <button type="button" className="launch-inputs-btn" aria-haspopup="dialog" onClick={() => setEditing(true)}>
            <Icon name="table" size="button" />
            Open in the table
          </button>
          <span className="sp-muted">A fixed sheet goes with the launch as a new file; this one is not written.</span>
          <SheetEditor
            name={item.key}
            columns={columns}
            initial={editing ? csvOf(columns, objects) : null}
            opened={editing}
            onClose={() => setEditing(false)}
            onUse={(csv) => {
              tables.edit(item.key, csv);
              form.editParam(item.key, SHEET_VALUE);
              setEditing(false);
            }}
          />
        </div>
      )}
      {kind === "pep" && check && objects.length > 0 && <RowsTable rows={objects as Record<string, unknown>[]} columns={check.columns} label={`The sample table of ${item.key}`} />}
    </div>
  );
}

function RowsTable({ rows, columns, label }: { rows: Record<string, unknown>[]; columns: string[]; label: string }) {
  return (
    <div className="launch-inputs-scroll">
      <table className="launch-inputs-table" aria-label={label}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 10).map((r, i) => (
            <tr key={i}>
              {columns.map((c) => (
                <td key={c} className="sp-mono">
                  {text(r[c]) || (r[c] === undefined ? "" : JSON.stringify(r[c]))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > 10 && <p className="sp-muted">{`… ${rows.length - 10} more rows`}</p>}
    </div>
  );
}

/** A Snakemake sample table (`samples`, `units`): the config key's path, its table editor, and
 * the server's check of the file against its schema. */
function TableInput({ ctx, item, field }: { ctx: Ctx; item: MainInput; field: Field }) {
  const value = text(own(ctx.form.values, item.key)) || text(field.default);
  const schema = own(ctx.form.loaded?.samplesheets ?? {}, item.key) ?? null;
  return (
    <div className="launch-inputs-sheet">
      <Rows ctx={ctx} fields={[field]} withSheet />
      {value !== SHEET_VALUE && <SheetCheckFor ctx={ctx} item={item} columns={null} path={value} schema={schema} />}
    </div>
  );
}

/** A PEP project: its path, and its sample table as the server reads it. */
function PepInput({ ctx, field }: { ctx: Ctx; field: Field }) {
  const value = text(own(ctx.form.values, field.key)) || text(field.default);
  const item: MainInput = { key: field.key, kind: "pep", required: false, exists: false, pattern: null, label: null };
  return (
    <>
      <Rows ctx={ctx} fields={[field]} />
      <SheetCheckFor ctx={ctx} item={item} columns={null} path={value} schema={null} kind="pep" />
    </>
  );
}

/** A glob: the text, and how many files match on the runner, the first 10 (two folders down). */
function GlobInput({ ctx, field }: { ctx: Ctx; field: Field }) {
  const value = text(own(ctx.form.values, field.key)) || text(field.default);
  const base = useContext(PathBase);
  const glob = absolute(value.trim(), base);
  const parts = glob ? globParts(glob) : null;
  const { tree, error } = useTreeOf(parts?.folder ?? null);
  const matches = tree && parts ? tree.entries.filter((e) => e.type === "file" && parts.re.test(e.path)) : [];
  return (
    <>
      <Rows ctx={ctx} fields={[field]} />
      {parts && (
        <div className="launch-inputs-check" role="status">
          {error ? (
            <p className="launch-picker-error">{error}</p>
          ) : tree ? (
            <>
              <p>
                <b>{`${matches.length}${tree.truncated ? "+" : ""} files match`}</b>
                <span className="sp-muted">{` in ${parts.folder}, two folders down`}</span>
              </p>
              {matches.length > 0 && (
                <ul className="launch-inputs-matches">
                  {matches.slice(0, 10).map((m) => (
                    <li key={m.path} className="sp-mono">
                      {m.path}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="sp-muted">Looking for matches…</p>
          )}
        </div>
      )}
    </>
  );
}

function useTreeOf(path: string | null): { tree: PathTree | null; error: string | null } {
  const [found, setFound] = useState<{ path: string; tree: PathTree | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      treePath(path, controller.signal).then(
        (tree) => setFound({ path, tree, error: null }),
        (e: unknown) => controller.signal.aborted || setFound({ path, tree: null, error: pathProblem(e) }),
      );
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [path]);
  return found && found.path === path ? found : { tree: null, error: null };
}

/** The chosen mode of a descriptor: the choice whose value the mode key holds, else its default. */
export function chosenMode(form: LaunchForm, inputs: Inputs): ModeChoice | null {
  const mode = inputs.mode;
  if (!mode) return null;
  const field = form.fields.find((f) => f.key === mode.key);
  const raw = own(form.values, mode.key);
  const value = raw === undefined || raw === "" ? field?.default : raw;
  return mode.choices.find((c) => String(c.value) === String(value)) ?? mode.choices[0];
}

/** A data folder (a catalog descriptor): Browse, the mode switch, and the samples the convention
 * finds, each ticked or not; the ticked go to the samples key unless all are (nothing is sent). */
function FolderInput({ ctx, item, field, inputs }: { ctx: Ctx; item: MainInput; field: Field; inputs: Inputs }) {
  const { form } = ctx;
  const value = text(own(form.values, item.key)).trim();
  const mode = chosenMode(form, inputs);
  const name = useId();
  const { tree, error } = useTreeOf(value.startsWith("/") ? value : null);
  const found = useMemo(
    () => (tree && inputs.convention ? samplesByConvention(tree.entries, inputs.convention, mode, inputs.mode?.choices ?? [], inputs.checks) : null),
    [tree, inputs, mode],
  );
  return (
    <div className="launch-inputs-folder">
      <Rows ctx={ctx} fields={[field]} />
      {inputs.mode && (
        <fieldset className="launch-inputs-opts" data-row>
          <legend className="launch-inputs-legend">
            The files are <span className="sp-mono sp-muted">{inputs.mode.key}</span>
          </legend>
          {inputs.mode.choices.map((c) => (
            <label key={String(c.value)} className="launch-inputs-opt" data-on={c === mode || undefined}>
              <input type="radio" name={name} checked={c === mode} onChange={() => form.editParam(inputs.mode!.key, typeof c.value === "boolean" ? c.value : String(c.value))} />
              <span>
                <span className="launch-inputs-opt-t">{c.label}</span>
                <span className="launch-inputs-opt-d sp-mono">{`${c.folder ? `${c.folder}/ · ` : ""}${inputs.mode!.key}: ${String(c.value)}`}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {inputs.convention && <span className="launch-inputs-conv sp-mono">{inputs.convention.replace("{mode}", mode?.folder ?? "{mode}") + (mode?.index ? ` + ${mode.index}` : "")}</span>}
      {error && <p className="launch-picker-error">{error}</p>}
      {found && <SamplesPreview key={`${value}:${mode?.folder}`} ctx={ctx} inputs={inputs} samples={found.samples} warnings={found.warnings} />}
      {!value && (
        <p className="sp-muted launch-inputs-note">
          {inputs.convention ? "Choose the folder: the samples the pipeline will find are listed here." : "Choose the folder: Browse shows the files it holds, counted by the kinds the pipeline reads."}
        </p>
      )}
    </div>
  );
}

function SamplesPreview({ ctx, inputs, samples, warnings }: { ctx: Ctx; inputs: Inputs; samples: SampleRow[]; warnings: string[] }) {
  const { form } = ctx;
  const key = inputs.samples_key;
  // a sample that does not fit the mode starts unticked (inputs K, decision 5)
  const [ticked, setTicked] = useState(() => new Set(samples.filter((s) => s.cells > 0).map((s) => s.sample)));
  const field = key ? form.fields.find((f) => f.key === key) : undefined;
  const { editParam } = form;
  useEffect(() => {
    if (!key) return;
    const all = samples.every((s) => ticked.has(s.sample));
    const list = samples.filter((s) => ticked.has(s.sample)).map((s) => s.sample);
    // all ticked: nothing sent, the pipeline takes every sample folder
    editParam(key, all ? "" : field?.type === "json" ? JSON.stringify(list) : list.join(","));
  }, [ticked, key, samples, field?.type, editParam]);
  const flip = (sample: string) =>
    setTicked((old) => {
      const next = new Set(old);
      if (!next.delete(sample)) next.add(sample);
      return next;
    });
  return (
    <>
      <table className="launch-inputs-table" aria-label="Samples the pipeline will find">
        <thead>
          <tr>
            {key && (
              <th scope="col">
                <span className="sp-sr">Process</span>
              </th>
            )}
            <th scope="col">Sample</th>
            <th scope="col" className="num">
              Items
            </th>
            <th scope="col">Note</th>
          </tr>
        </thead>
        <tbody>
          {samples.map((s) => (
            <tr key={s.sample} data-dim={s.cells === 0 || undefined}>
              {key && (
                <td>
                  <input type="checkbox" checked={ticked.has(s.sample)} onChange={() => flip(s.sample)} aria-label={`Process ${s.sample}`} />
                </td>
              )}
              <td className="sp-mono">{s.sample}</td>
              <td className="num">{s.cells}</td>
              <td>
                {s.cells === 0 ? (
                  <span className="sp-muted">{s.otherMode ? `${s.otherMode} only` : "nothing for this mode"}</span>
                ) : s.noIndex.length ? (
                  <span className="launch-inputs-warn">
                    <Icon name="warn" size="mark" />
                    {`${s.noIndex.length} without index`}
                  </span>
                ) : s.unpaired.length ? (
                  <span className="launch-inputs-warn">
                    <Icon name="warn" size="mark" />
                    {`${s.unpaired.length} with one file of their pair`}
                  </span>
                ) : (
                  <span className="launch-path-check" data-ok>
                    <Icon name="check" size="mark" />
                    ready
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <FolderWarnings samples={samples} warnings={warnings} />
      {key && <p className="sp-muted launch-inputs-note">{`Ticked samples go to ${key}; all ticked sends nothing.`}</p>}
    </>
  );
}

/** Reference data, only when the pipeline declares some (Thomas, 2026-12-08): a preset it declares
 * (its names from the resolved config, or a descriptor's map), else a name typed; or the files of
 * the group the pipeline titles so. The card takes that title, else "Reference data". */
function References({ ctx, inputs }: { ctx: Ctx; inputs: Inputs }) {
  const { form } = ctx;
  const preset = inputs.genome;
  const files = inputs.references.map((k) => fieldOf(form, k));
  const hasFiles = files.some((f) => text(own(form.values, f.key)));
  const [own_, setOwn] = useState(hasFiles);
  const name = useId();
  const value = preset ? text(own(form.values, preset.key)) : "";
  const field = preset ? fieldOf(form, preset.key) : null;
  const shown = value || (form.defaultsMode ? text(field?.default) : "");
  function choose(files_: boolean) {
    setOwn(files_);
    if (files_ && preset) form.editParam(preset.key, "");
    if (!files_) for (const f of files) if (text(own(form.values, f.key))) form.editParam(f.key, "");
  }
  return (
    <SectionCard id="launch-inputs-refs" icon="layers" section="launch" title={inputs.references_title || "Reference data"}>
      {preset && files.length > 0 && (
        <fieldset className="launch-inputs-opts" data-row>
          <legend className="sp-sr">Reference source</legend>
          <label className="launch-inputs-opt" data-on={!own_ || undefined}>
            <input type="radio" name={name} checked={!own_} onChange={() => choose(false)} />
            <span>
              <span className="launch-inputs-opt-t">A preset of the pipeline</span>
              <span className="launch-inputs-opt-d">{preset.choices ? `${preset.key} · ${preset.choices.length} names` : preset.key}</span>
            </span>
          </label>
          <label className="launch-inputs-opt" data-on={own_ || undefined}>
            <input type="radio" name={name} checked={own_} onChange={() => choose(true)} />
            <span>
              <span className="launch-inputs-opt-t">My own files</span>
              <span className="launch-inputs-opt-d sp-mono">{inputs.references.slice(0, 3).join(", ")}</span>
            </span>
          </label>
        </fieldset>
      )}
      {preset && !own_ &&
        (preset.choices ? (
          <NativeSelect
            label={field?.label ?? preset.key}
            description={`${preset.choices.length} names, from the pipeline's config`}
            inputWrapperOrder={["label", "input", "description", "error"]}
            value={shown}
            onChange={(e) => form.editParam(preset.key, e.currentTarget.value)}
            data={[{ value: "", label: "(not set)" }, ...(shown && !preset.choices.includes(shown) ? [shown] : []), ...preset.choices]}
            error={form.errors[`params.${preset.key}`]}
          />
        ) : (
          <TextInput
            label={field?.label ?? preset.key}
            description="A name from the pipeline's list of presets; the list could not be read from its config."
            inputWrapperOrder={["label", "input", "description", "error"]}
            value={value}
            placeholder={text(field?.default) || undefined}
            onChange={(e) => form.editParam(preset.key, e.currentTarget.value)}
            spellCheck={false}
            autoComplete="off"
            error={form.errors[`params.${preset.key}`]}
          />
        ))}
      {(own_ || !preset) && files.length > 0 && <Rows ctx={ctx} fields={files} />}
    </SectionCard>
  );
}

/** Output: the results folder, or where a workflow with none writes its results. */
function Output({ ctx, inputs }: { ctx: Ctx; inputs: Inputs }) {
  const { form } = ctx;
  if (inputs.output === "outdir" && inputs.outdir) {
    return (
      <SectionCard id="launch-inputs-out" icon="externalLink" section="launch" title="Output">
        <Rows ctx={ctx} fields={[fieldOf(form, inputs.outdir, "folder")]} />
      </SectionCard>
    );
  }
  const main = inputs.main[0];
  const folder = main ? text(own(form.values, main.key)).trim() : "";
  const words =
    inputs.output === "data_folder"
      ? `Results go into the data folder${folder ? `: ${folder.replace(/\/$/, "")}/<sample>/… and ${folder.replace(/\/$/, "")}/log/` : ""}. The pipeline has no output setting.`
      : `Results go into the run's working directory${form.runDirectory ? `: ${form.runDirectory}` : ""}. The workflow declares no output folder.`;
  return (
    <SectionCard id="launch-inputs-out" icon="externalLink" section="launch" title="Output">
      <p className="launch-inputs-out">
        <Icon name="folder" size="button" />
        <span>{words}</span>
      </p>
    </SectionCard>
  );
}

/** The params as Launch sends them, on one line: `buildParams`, the request's own function. */
export function SentLine({ form }: { form: LaunchForm }) {
  let sent: Record<string, unknown> | null;
  try {
    sent = buildParams(form.fields, form.values, form.rows, form.leaves);
  } catch {
    sent = null;
  }
  const how = form.engine === "snakemake" ? "a config file, passed with --configfile" : "params.json";
  const body = sent === null ? "a JSON field does not parse yet" : Object.keys(sent).length ? Object.entries(sent).map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`).join("  ") : "nothing: every value comes from its source";
  return (
    <p className="launch-inputs-sent" aria-label="What is sent">
      <b>{`Sent, as ${how}:`}</b> <span className="sp-mono">{body}</span>
    </p>
  );
}

/** Settings' raw view: the effective config as YAML (the sources' values under the changes). */
export function RawConfig({ form }: { form: LaunchForm }) {
  let sent: Record<string, unknown> = {};
  try {
    sent = buildParams(form.fields, form.values, form.rows, form.leaves);
  } catch {
    // a JSON field still being typed
  }
  const merged: Record<string, unknown> = {};
  for (const [k, d] of Object.entries(form.loaded?.defaults ?? {})) merged[k] = d.value;
  Object.assign(merged, sent);
  return (
    <pre className="launch-preview" aria-label="The config as YAML">
      {toYaml(merged)}
    </pre>
  );
}

import { NativeSelect, TextInput, Textarea } from "@mantine/core";
import { type ReactNode, useCallback, useContext, useEffect, useId, useMemo, useState } from "react";
import { type Inputs, type JSONSchema, type MainInput, type ModeChoice, type OwnTest, type PathTree, type Scenario, type SheetCheck, listPath, treePath, writablePath } from "../../api";
import { type SheetColumn, sheetColumns } from "../../catalog/pipelineData";
import { Icon } from "../../icons";
import { SectionCard, Tag } from "../../shell/ui";
import { CodeEditor } from "../config/CodeEditor";
import { YamlError, readYaml, valuesFromYaml } from "../rawYaml";
import { type Field, buildParams, isObj, own, toYaml } from "../schemaFields";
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
        output: inputs?.output === "outdir" && key === inputs.outdir,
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
    case "ids":
      return <IdsInput ctx={ctx} item={item} field={labelled} />;
    default:
      return (
        <>
          <Rows ctx={ctx} fields={[labelled]} />
          <Exists ctx={ctx} item={item} />
        </>
      );
  }
}

/** A main input missing on the runner: it blocks Launch when its schema says `exists`, else it
 * only warns in "Before Launch" (inputs K, decision 3; 2026-12-08). */
function Exists({ ctx, item }: { ctx: Ctx; item: MainInput }) {
  const value = text(own(ctx.form.values, item.key)).trim();
  const { blockInput, warnInput } = ctx.form;
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setMissing(false);
    if (!value.startsWith("/")) return;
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
    blockInput(`${item.key}:exists`, missing && item.exists ? "no such file on the runner, and the schema says it must exist" : null);
    warnInput(`${item.key}:exists`, missing && !item.exists ? "not found on the runner" : null);
    return () => {
      blockInput(`${item.key}:exists`, null);
      warnInput(`${item.key}:exists`, null);
    };
  }, [missing, item.key, item.exists, blockInput, warnInput]);
  return null;
}

type SheetTab = "file" | "table" | "folder" | "ids";

/** How to give a main input, as tabs (arrow keys move between them), and the chosen tab's panel. */
function InputTabs({ label, tabs, tab, setTab, children }: { label: string; tabs: [SheetTab, string, "file" | "table" | "folder"][]; tab: SheetTab; setTab: (t: SheetTab) => void; children: ReactNode }) {
  const ids = useId();
  function onKey(e: React.KeyboardEvent, i: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length][0];
    setTab(next);
    document.getElementById(`${ids}-${next}`)?.focus();
  }
  const many = tabs.length > 1;
  return (
    <div className="launch-inputs-sheet">
      {many && (
        <div className="launch-inputs-tabs" role="tablist" aria-label={`How to give ${label}`}>
          {tabs.map(([id, words, icon], i) => (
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
              {words}
            </button>
          ))}
        </div>
      )}
      <div id={`${ids}-panel`} role={many ? "tabpanel" : undefined} aria-labelledby={many ? `${ids}-${tab}` : undefined} className="launch-inputs-panel">
        {children}
      </div>
    </div>
  );
}

/** A samplesheet: A file (its path, checked by the server), Edit as a table, From a folder. */
function SheetInput({ ctx, item, field }: { ctx: Ctx; item: MainInput; field: Field }) {
  const { form, sheets, tables } = ctx;
  const columns = own(sheets, item.key);
  const value = text(own(form.values, item.key));
  const inTable = value === SHEET_VALUE && own(tables.texts, item.key) !== undefined;
  const [tab, setTab] = useState<SheetTab>(inTable ? "table" : "file");
  const tabs: [SheetTab, string, "file" | "table" | "folder"][] = [
    ["file", "A file", "file"],
    ["table", "Edit as a table", "table"],
    ["folder", "From a folder", "folder"],
  ];
  return (
    <InputTabs label={field.label} tabs={columns ? tabs : tabs.slice(0, 1)} tab={tab} setTab={setTab}>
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
    </InputTabs>
  );
}

/** One ID per line, each checked against the pattern of the sheet schema's `items` (fetchngs
 * style, 2026-12-08); duplicates are named too, as nf-schema's `uniqueItems` would. Empty lines
 * are left out. */
export function idErrors(lines: string[], pattern: string | null): string[] {
  let re: RegExp | null = null;
  try {
    re = pattern ? new RegExp(pattern, "u") : null;
  } catch {
    // a pattern in a dialect the browser does not read: the run's own check stays
  }
  const seen = new Set<string>();
  const found: string[] = [];
  lines.forEach((id, i) => {
    if (re && !re.test(id)) found.push(`line ${i + 1}: ${id} does not match ${pattern}`);
    else if (seen.has(id)) found.push(`line ${i + 1}: ${id} is given twice`);
    seen.add(id);
  });
  return found;
}

const idLines = (t: string) => t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** A list of IDs (a sheet schema whose `items` are strings, fetchngs style; 2026-12-08): A file,
 * or Type the IDs, one per line, each checked against the schema's pattern; the typed list goes
 * with the launch as the sheet, as an edited table does. A line that does not match blocks Launch. */
function IdsInput({ ctx, item, field }: { ctx: Ctx; item: MainInput; field: Field }) {
  const { form, tables } = ctx;
  const value = text(own(form.values, item.key));
  const sent = own(tables.texts, item.key);
  const typed = value === SHEET_VALUE && sent !== undefined;
  const [tab, setTab] = useState<SheetTab>(typed ? "ids" : "file");
  // the text kept as typed, so Enter makes a new line; the sheet is its non-empty lines
  const [draft, setDraft] = useState(typed ? (sent ?? "").trimEnd() : "");
  const schema = own(form.loaded?.samplesheets ?? {}, item.key);
  const items = schema && typeof schema.items === "object" && schema.items !== null ? (schema.items as Record<string, unknown>) : {};
  const pattern = typeof items.pattern === "string" ? items.pattern : null;
  const lines = idLines(draft);
  const wrong = idErrors(lines, pattern);
  const { blockInput, editParam } = form;
  const editSheet = tables.edit;
  useEffect(() => {
    if (tab !== "ids") return;
    blockInput(`${item.key}:ids`, wrong.length ? `${wrong.length} ${wrong.length === 1 ? "ID does" : "IDs do"} not fit (${wrong[0]})` : null);
    return () => blockInput(`${item.key}:ids`, null);
  }, [tab, wrong.join("\n"), item.key, blockInput]);
  function type(t: string) {
    setDraft(t);
    const now = idLines(t);
    editSheet(item.key, now.length ? `${now.join("\n")}\n` : null);
    editParam(item.key, now.length ? SHEET_VALUE : "");
  }
  function choose(next: SheetTab) {
    setTab(next);
    if (next === "ids" && lines.length) type(draft); // the typed list is in use again
    if (next === "file" && value === SHEET_VALUE) editParam(item.key, "");
  }
  const tabs: [SheetTab, string, "file" | "table" | "folder"][] = [
    ["file", "A file", "file"],
    ["ids", "Type the IDs", "table"],
  ];
  return (
    <InputTabs label={field.label} tabs={tabs} tab={tab} setTab={choose}>
      {tab === "file" ? (
        <>
          <Rows ctx={ctx} fields={[field]} />
          <p className="sp-muted launch-inputs-note">A file with one ID per row.</p>
          <Exists ctx={ctx} item={item} />
        </>
      ) : (
        <>
          <Textarea
            label={field.label}
            description={`One ID per line${pattern ? `, each matching ${pattern}` : ""}. The list goes with the launch as ${SHEET_VALUE}.`}
            inputWrapperOrder={["label", "input", "description", "error"]}
            value={draft}
            onChange={(e) => type(e.currentTarget.value)}
            autosize
            minRows={4}
            maxRows={14}
            spellCheck={false}
            autoComplete="off"
            classNames={{ input: "sp-mono" }}
            error={wrong.length ? undefined : form.errors[`params.${item.key}`]}
          />
          <div className="launch-sheet-check" role="status">
            <p>
              <b>{`${lines.length} ${lines.length === 1 ? "ID" : "IDs"}`}</b>
            </p>
            {lines.length > 0 &&
              (wrong.length === 0 ? (
                <span className="launch-path-check" data-ok>
                  <Icon name="check" size="mark" />
                  {pattern ? "Every ID fits the pipeline's pattern" : "The pipeline declares no pattern for its IDs"}
                </span>
              ) : (
                <ul className="launch-warns" data-bad>
                  {wrong.slice(0, 6).map((w) => (
                    <li key={w}>
                      <Icon name="alert" size="mark" />
                      <span>{w}</span>
                    </li>
                  ))}
                  {wrong.length > 6 && <li>{`… ${wrong.length - 6} more`}</li>}
                </ul>
              ))}
          </div>
        </>
      )}
    </InputTabs>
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

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What a sheet check means for Launch (2026-12-08): a missing file whose column says `exists`,
 * or a schema error of a required column or an enum, blocks; any other error or missing file only
 * warns. Each is one line for "Before Launch", or null. */
export function sheetVerdict(check: SheetCheck | null): { why: string | null; warn: string | null } {
  if (!check) return { why: null, warn: null };
  const where = (e: { row: number | null; column: string | null }) => (e.row === null ? "the sheet" : `row ${e.row}${e.column ? `, ${e.column}` : ""}`);
  const files = check.files.filter((f) => f.blocking);
  const errors = check.errors.filter((e) => e.blocking);
  const why = [
    files.length ? `${plural(files.length, "file listed in the sheet is", "files listed in the sheet are")} missing (${where(files[0])})` : null,
    errors.length ? `${plural(errors.length, "error", "errors")} in a required column or a choice (${where(errors[0])}: ${errors[0].message})` : null,
  ].filter(Boolean);
  const otherFiles = check.files.filter((f) => !f.blocking);
  const otherErrors = check.errors.filter((e) => !e.blocking);
  const warn = [
    otherErrors.length ? `${plural(otherErrors.length, "schema error", "schema errors")} in the sheet (${where(otherErrors[0])})` : null,
    otherFiles.length ? `${plural(otherFiles.length, "file listed in the sheet was", "files listed in the sheet were")} not found on the runner (${where(otherFiles[0])})` : null,
  ].filter(Boolean);
  return { why: why.length ? why.join("; ") : null, warn: warn.length ? warn.join("; ") : null };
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
  const { why, warn } = sheetVerdict(check);
  const { blockInput, warnInput } = form;
  useEffect(() => {
    blockInput(`${item.key}:sheet`, why);
    warnInput(`${item.key}:sheet`, warn);
    return () => {
      blockInput(`${item.key}:sheet`, null);
      warnInput(`${item.key}:sheet`, null);
    };
  }, [why, warn, item.key, blockInput, warnInput]);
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

/** The samples a samples key holds: a JSON list, or names split on commas. */
function namedSamples(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch {
    // a comma list
  }
  return value.split(",").map((s) => s.trim()).filter(Boolean);
}

function SamplesPreview({ ctx, inputs, samples, warnings }: { ctx: Ctx; inputs: Inputs; samples: SampleRow[]; warnings: string[] }) {
  const { form } = ctx;
  const key = inputs.samples_key;
  const field = key ? form.fields.find((f) => f.key === key) : undefined;
  // the samples the key already names (a Copy, a draft, a step back) stay ticked; else a sample
  // that does not fit the mode starts unticked (inputs K, decision 5)
  const [ticked, setTicked] = useState(() => {
    const named = key ? namedSamples(own(form.values, key)) : [];
    const kept = samples.filter((s) => named.includes(s.sample));
    return new Set((kept.length ? kept : samples.filter((s) => s.cells > 0)).map((s) => s.sample));
  });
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
        <OutputCheck form={form} name={inputs.outdir} />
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

/** Whether the runner can write the output folder, or create it (`GET /paths:writable`,
 * 2026-12-08): asked of the typed or default value, from the deepest folder that exists; nothing
 * is created. A folder it cannot write warns in "Before Launch". */
function OutputCheck({ form, name }: { form: LaunchForm; name: string }) {
  const field = fieldOf(form, name);
  const value = (text(own(form.values, name)) || text(field.default)).trim();
  const [found, setFound] = useState<{ path: string; word: string; ok: boolean } | null>(null);
  const { warnInput } = form;
  useEffect(() => {
    if (!value.startsWith("/")) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      writablePath(value, controller.signal).then(
        (w) => {
          const words = {
            writable: "The runner can write this folder",
            creatable: `Does not exist yet: the runner can create it in ${w.at}`,
            "read-only": w.at === w.path ? "The runner cannot write this folder" : `The runner cannot create it: ${w.at} is not writable`,
            "not-a-folder": "A file, not a folder",
          };
          setFound({ path: value, word: words[w.state], ok: w.state === "writable" || w.state === "creatable" });
        },
        (e: unknown) => controller.signal.aborted || setFound({ path: value, word: pathProblem(e), ok: false }),
      );
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value]);
  const shown = found && found.path === value ? found : null;
  useEffect(() => {
    warnInput(`${name}:writable`, shown && !shown.ok ? shown.word.toLowerCase() : null);
    return () => warnInput(`${name}:writable`, null);
  }, [shown?.ok, shown?.word, name, warnInput]);
  if (!shown) return null;
  return (
    <p className="launch-path-check" data-ok={shown.ok || undefined} role="status">
      <Icon name={shown.ok ? "check" : "warn"} size="mark" />
      {shown.word}
    </p>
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

/** The effective config, deep: the sources' values under the form's (a map the form sets one
 * key of keeps its other keys). */
function deepMerge(base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = Object.create(null);
  Object.assign(out, base);
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k] as Record<string, unknown>, v) : v;
  return out;
}

/** Settings' raw view (2026-12-08): the effective config or params as YAML, editable. Each edit
 * is read back into the form (only the keys that differ from their source are then sent, as the
 * form sends them); a line that does not read, or a key that is not a setting of the pipeline, is
 * said inline and not applied. Opened again, it shows the form's values. */
export function RawConfig({ form }: { form: LaunchForm }) {
  const [text, setText] = useState(() => {
    let sent: Record<string, unknown> = {};
    try {
      sent = buildParams(form.fields, form.values, form.rows, form.leaves);
    } catch {
      // a JSON field still being typed
    }
    // the sources' values: inspect's effective defaults, else each field's schema default
    const defaults: Record<string, unknown> = Object.create(null);
    for (const [k, d] of Object.entries(form.loaded?.defaults ?? {})) defaults[k] = d.value;
    for (const f of form.fields) {
      if (f.default === undefined || Object.hasOwn(defaults, f.path[0])) continue;
      let at = defaults;
      for (const part of f.path.slice(0, -1)) at = (isObj(at[part]) ? at[part] : (at[part] = Object.create(null))) as Record<string, unknown>;
      at[f.path[f.path.length - 1]] = f.default;
    }
    return toYaml(deepMerge(defaults, sent));
  });
  const [problem, setProblem] = useState<YamlError | null>(null);
  const [unknown, setUnknown] = useState<string[]>([]);
  const { fields, setValues, dropUnmounted } = form;
  function edit(next: string) {
    setText(next);
    let parsed: unknown;
    try {
      parsed = readYaml(next);
    } catch (e) {
      if (!(e instanceof YamlError)) throw e;
      setProblem(e);
      return;
    }
    setProblem(null);
    const found = valuesFromYaml(fields, parsed);
    setUnknown(found.unknown);
    const keys = new Set(fields.map((f) => f.key));
    setValues((old) => ({ ...Object.fromEntries(Object.entries(old).filter(([k]) => !keys.has(k))), ...found.values }));
    dropUnmounted();
  }
  const what = form.engine === "snakemake" ? "config" : "params";
  return (
    <div className="launch-raw">
      <CodeEditor
        id="launch-raw-yaml"
        value={text}
        onChange={edit}
        label={`The ${what} as YAML`}
        engine="snakemake"
        diagnostics={problem ? [{ line: problem.line, col: 1, end_col: 1, severity: "error", message: problem.reason }] : []}
      />
      {problem ? (
        <p className="launch-picker-error" role="alert">{`Not applied: ${problem.message}`}</p>
      ) : unknown.length > 0 ? (
        <p className="launch-inputs-warn" role="status">
          <Icon name="warn" size="mark" />
          {`Not applied: ${unknown.slice(0, 4).join(", ")}${unknown.length > 4 ? ` and ${unknown.length - 4} more` : ""} ${unknown.length === 1 ? "is not a setting" : "are not settings"} of the pipeline.`}
        </p>
      ) : (
        <p className="sp-muted launch-inputs-note">{`Edits go to the form as you type; only the keys that differ from their source are sent.`}</p>
      )}
    </div>
  );
}

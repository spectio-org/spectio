import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  type CatalogItem,
  type CatalogList,
  ENGINE_FILES,
  type Engine,
  type Compute,
  type ExecutionProfileList,
  type FieldError,
  type Inspected,
  type OwnTest,
  type ParamsFile,
  type Scenario,
  type TargetIn,
  type TargetInspected,
  getLaunchTemplate,
  getRun,
  inspect,
  inspectTarget,
  launch,
  resumeRun,
  listCatalog,
  listComputes,
  listExecutionProfiles,
} from "../../api";
import { findEntry } from "../../catalog/entry";
import { type Resolved, resolve } from "../../environments/fields";
import { runName } from "../../runs/RunState";
import { engineName, shortId } from "../../runs/stateWord";
import { useServer } from "../../server";
import { useConfigPreview } from "../config/useConfigPreview";
import { entryFiles, guessEngine, hasEntry } from "../guessEngine";
import { type Draft, NO_DRAFT, RESOURCE_LABELS, draftFrom, readResources } from "../RunExtras";
import { REGISTRY_NAME, moduleInspected } from "../target";
import {
  type Row,
  type Values,
  type EffectiveDefault,
  REQUIRED,
  buildParams,
  checkValue,
  effectiveDefault,
  isChanged,
  own,
  schemaFields,
  shownValue,
  sourceHint,
  valuesFrom,
} from "../schemaFields";
import { readDraft, writeDraft } from "./draft";
import { type Errors, KINDS, type Kind, type Plan, type Prefill, type Reason, SHORT_NAME, loadingLabel, targetId, toErrors } from "./formModel";
import { NO_TEST, cardKeys, sameTest, softwareFits } from "./inputs";
import { mismatch } from "../engineVersion";
import { resumeChanges } from "../resumeCache";
import { SHEET_VALUE } from "./sheet";
import { type StepId, stepOfKey } from "./steps";

// The state and the rules of the launch form, kept above the four steps so that Back and Next keep
// every value (the 0.0.1 form of P1 Task 19, ui-spec §4.6, moved here from LaunchPage.tsx). Each step
// draws its own part of what this returns.

/** What opens the wizard from a link (`/launch?location=&revision=&pipeline=&from=`). */
export interface LaunchStart {
  location?: string;
  revision?: string;
  /** A catalog entry's name. */
  pipeline?: string;
  /** A run to copy (Copy to a new launch). */
  from?: string;
  /** A failed or cancelled run to resume with changes (next-wave T4). */
  resume?: string;
}

interface LoadOptions {
  /** Copy to a new launch: the run the form is prefilled from. */
  copy?: Omit<Prefill, "left">;
  single?: boolean;
  version?: string;
  kind?: Kind;
  /** The catalog entry the pipeline comes from, when `entryName` has not caught up yet. */
  entry?: CatalogItem | null;
  /** A draft coming back: inspect again, and keep the values and the engine it holds. */
  keep?: boolean;
}

export function useLaunchForm({
  onLaunched,
  start = {},
  step,
  onStep,
}: {
  onLaunched: (id: string) => void;
  start?: LaunchStart;
  step: StepId;
  onStep: (step: StepId) => void;
}) {
  const server = useServer();
  const [location, setLocation] = useState("");
  const [revision, setRevision] = useState("");
  const [loaded, setLoaded] = useState<Inspected | null>(null);
  const [loading, setLoading] = useState(false);
  const [engine, setEngine] = useState<Engine | null>(null);
  // The Nextflow entry script chosen (#351); until then main.nf when the pipeline has it
  const [mainScript, setMainScript] = useState<string | null>(null);
  // Profile as the user set it; until then, the chosen environment's default profile (§4.8.1)
  const [picked, setPicked] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [values, setValues] = useState<Values>({});
  const [sheetTexts, setSheetTexts] = useState<Record<string, string>>({}); // next-wave T4
  // inputs K: what a check of the main input found that blocks Launch, by parameter (a sheet's
  // missing file in a column with `exists`)
  const [inputBlocks, setInputBlocks] = useState<Record<string, string>>({});
  // ...and what only warns (2026-12-08): a sheet's other schema errors and missing files, an
  // output folder the runner cannot write
  const [inputWarns, setInputWarns] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<Row[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  // Launch pressed while a field is wrong: empty required fields then say so on the field too
  const [tried, setTried] = useState(false);
  // The 201 answer's warnings (api §5.12), shown after Launch; the engine's own check has the last word
  const [launchedWarnings, setLaunchedWarnings] = useState<FieldError[]>([]);
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  const [prefillError, setPrefillError] = useState<string | null>(null);
  // The execution profiles and their computes (#408): the profile chosen is the one Launch sends
  const [profiles, setProfiles] = useState<ExecutionProfileList | null>(null);
  const [computes, setComputes] = useState<Compute[]>([]);
  const [profilesFailed, setProfilesFailed] = useState<boolean | string>(false); // the server's reason
  const [profileName, setProfileName] = useState<string | null>(null);
  // The catalog (ui-spec §4.7.1): the entry chosen in the picker, and the one the loaded pipeline came from
  const [catalog, setCatalog] = useState<CatalogList | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [entryName, setEntryName] = useState<string | null>(null);
  // only the name is kept, so an entry edited or deleted in the catalog is read afresh (CR-P3FU87E-01)
  const [fromName, setFromName] = useState<string | null>(null);
  // the params file inspected at Load: its report stays until the next Load or edit (CR-P3FU87E-02)
  const [paramsFile, setParamsFile] = useState<ParamsFile | null>(null);
  // The form key a "Before Launch" link is moving focus to: its sections open (FU-P3-86h)
  const [goTo, setGoTo] = useState<string | null>(null);
  // Resources and the extra config file (api §5.7, FU-P3-110d); the 503 of a file that could not be read
  const [resources, setResources] = useState<Draft>(NO_DRAFT);
  const [configFile, setConfigFile] = useState("");
  // A Snakemake pipeline's own test (api §5.6, 2026-12-08): a scenario's fields, or typed by hand
  const [ownTest, setOwnTest] = useState<OwnTest>(NO_TEST);
  const [configDown, setConfigDown] = useState<string | null>(null);
  // What Launch would refuse of that file, asked of inspect before Launch (FU-P3-121); asked again
  // when the window comes back (a chmod in a terminal) and when Launch is pressed while it blocks;
  // kept with what it was asked for (pipeline, engine, path), so a change drops it (CR-P3FU121-02)
  const [configCheck, setConfigCheck] = useState<{ asked: string; found: Inspected["config_file"] } | null>(null);
  const [recheck, setRecheck] = useState(0);
  // A re-ask of the profile's values that failed (api §5.12, CR-06): one muted line says so; the
  // form keeps the previous answer, and Launch's own errors still say what is wrong
  const [profilesDown, setProfilesDown] = useState(false);
  // The refusal of the paths the containers would not see (built 2026-11-25, api §5.2): the
  // server's message and the confirmation that sends the launch again with `allow_unmounted`
  const [unmounted, setUnmounted] = useState<string | null>(null);
  const [launchAnyway, setLaunchAnyway] = useState(false);
  // next-wave T4: the engine version chosen at Launch (null: not chosen, the entry's or the
  // installed one); a preset applied, and what it set outside the form
  const [engineVersion, setEngineVersion] = useState<string | null>(null);
  const [presetNote, setPresetNote] = useState<string | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  // What to run (ui-spec §4.15, api §5.10): the whole pipeline, or one module or one rule when the
  // server has single targets on. A module loads as a form of its inputs; a Snakemake pipeline
  // lists its rules, and the chosen rule's dry run is previewed.
  const singleOffered = !!server?.features?.single_target;
  const [single, setSingle] = useState(false);
  const [kind, setKind] = useState<Kind>("module");
  const [version, setVersion] = useState("");
  const [pinned, setPinned] = useState<string | null>(null);
  const [module, setModule] = useState<Extract<TargetInspected, { kind: "module" }> | null>(null);
  const [rules, setRules] = useState<string[] | null>(null);
  const [rule, setRule] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const planFlight = useRef<AbortController | null>(null);
  const revisionField = useRef<HTMLInputElement>(null);

  const loadProfiles = () =>
    Promise.all([listExecutionProfiles(), listComputes()]).then(
      ([list, backends]) => (setProfiles(list), setComputes(backends.items), setProfilesFailed(false)),
      (e: Error) => setProfilesFailed(e.message || true),
    );
  const loadCatalog = () =>
    listCatalog().then(
      (list) => (setCatalog(list), setCatalogFailed(false)),
      () => setCatalogFailed(true),
    );
  useEffect(() => {
    document.title = "Launch a workflow · Spectio";
    void loadProfiles();
    void loadCatalog();
    return () => inFlight.current?.abort();
  }, []);
  const entry = (catalog && findEntry(catalog.items, entryName)) ?? null;
  const fromEntry = (catalog && findEntry(catalog.items, fromName)) ?? null;
  // The chosen profile: the user's or Copy's, else the entry's default, else the server's (ui-spec
  // §4.8.1). A pipeline's entry lists the profiles it runs with; a profile whose compute is not
  // usable is not offered.
  const usable = (profiles?.items ?? []).flatMap((p) => {
    const compute = computes.find((c) => c.name === p.compute);
    return compute?.usable ? [resolve(p, compute)] : [];
  });
  const listed = usable.filter((r) => fromEntry?.profiles?.includes(r.name));
  const offered = listed.length ? listed : usable;
  // the software the pipeline declares (`.snakemake-workflow-catalog.yml`): with no choice of the
  // user's or the entry's, the default profile when it deploys one of them, else the first that does
  const declared = loaded?.software ?? null;
  const asked = [profileName, fromEntry?.default_profile].map((n) => offered.find((r) => r.name === n)).find(Boolean) ?? null;
  const fallback = offered.find((r) => r.name === (profiles?.default ?? server?.executor)) ?? offered[0] ?? null;
  const fitting = !asked && declared?.length && fallback && !softwareFits(fallback.software, declared) ? (offered.find((r) => softwareFits(r.software, declared)) ?? null) : null;
  const chosen: Resolved | null = asked ?? fitting ?? fallback;
  // The engine version (next-wave T4): the installed one, then those the chosen compute lists; the
  // entry's pin is preselected when the compute offers it; a mismatch with what the pipeline
  // declares is a warning, not a blocker
  const installedVersion = engine ? (loaded?.engine_versions[engine] ?? null) : null;
  const listedVersions = computes.find((c) => c.name === chosen?.compute)?.engine_versions;
  // Snakemake has no version switch: a listed version runs only where the compute names its command
  const computeVersions = ((engine && listedVersions?.[engine]) || []).filter((v) => engine !== "snakemake" || !!listedVersions?.snakemake_cmds?.[v]);
  const offeredVersions = [...new Set([installedVersion, ...computeVersions].filter((v): v is string => !!v))];
  const entryVersion = fromEntry?.engine_version ?? null;
  // api §5.14: set only when the installed Snakemake does not parse the pipeline
  const proposal = engine === "snakemake" ? (loaded?.engine_proposal ?? null) : null;
  const proposed = (chosen && proposal?.computes[chosen.compute]) || null;
  const pinnedVersion = engineVersion ?? (entryVersion && offeredVersions.includes(entryVersion) ? entryVersion : proposed && offeredVersions.includes(proposed) ? proposed : "");
  const versionNote =
    engineVersion === null && entryVersion && !offeredVersions.includes(entryVersion)
      ? `The Launchpad pins ${entryVersion}, which this compute does not offer: ${proposed ? `${proposed} is proposed instead.` : installedVersion ? `${installedVersion}, the installed one, runs.` : "the installed version runs."}`
      : proposed && pinnedVersion === proposed
        ? `Proposed: this pipeline parses on Snakemake ${proposal!.needs} only.`
        : null;
  const unparsed = proposal && (pinnedVersion || installedVersion) === installedVersion;
  const versionWarning = unparsed
    ? `This pipeline needs Snakemake ${proposal.needs}, ${proposed ? `not ${installedVersion}` : "which this compute does not offer"}.`
    : engine
      ? mismatch(loaded?.engine_requirement, pinnedVersion || installedVersion, engine)
      : null;
  /** Why the software of the chosen profile is what it is, when the pipeline declares one. */
  const softwareNote = !declared?.length || !chosen
    ? null
    : softwareFits(chosen.software, declared)
      ? `${fitting ? "Chosen because it deploys" : "Deploys"} with ${chosen.software.join(" and ")}, which the pipeline supports (${declared.join(", ")}, from its .snakemake-workflow-catalog.yml).`
      : `The pipeline supports ${declared.join(", ")} (its .snakemake-workflow-catalog.yml); this profile deploys ${chosen.software.length ? `with ${chosen.software.join(" and ")}` : "no software"}: its tools must be on the PATH.`;
  // Engine profile: the entry's, then the execution profile's, each when the pipeline has it (§4.7.1, §4.8.1)
  const wanted = chosen && engine ? chosen.profiles[engine] : null;
  const inPipeline = !!wanted && !!loaded?.profiles.includes(wanted);
  const fromCatalog = fromEntry?.profile ?? null;
  const catalogIn = !!fromCatalog && !!loaded?.profiles.includes(fromCatalog);
  const profile = picked ?? (catalogIn ? fromCatalog! : inPipeline ? wanted! : "");
  const profileNote =
    picked !== null || !loaded || catalogIn
      ? null
      : fromCatalog && wanted && !inPipeline
        ? `The Launchpad's profile ${fromCatalog} and the execution profile's default ${wanted} are not in this pipeline: none selected`
        : fromCatalog
          ? `The Launchpad's profile ${fromCatalog} is not in this pipeline: ${inPipeline ? `the execution profile's default ${wanted} is selected` : "none selected"}`
          : wanted && !inPipeline
            ? `The execution profile's default ${wanted} is not in this pipeline: none selected`
            : null;

  const targeting = single;
  const oneModule = targeting && kind === "module";
  const moduleName = oneModule && REGISTRY_NAME.test(location.trim());
  // Config layers (contract launch:config-preview), asked on the Where and Review steps; while the
  // server has them, they replace Run resources and the extra config file
  const config = useConfigPreview(
    loaded && engine && chosen && !targeting
      ? { execution_profile: chosen.name, catalog_entry: fromEntry?.name ?? null, pipeline: loaded.location, revision: loaded.revision, engine }
      : null,
    step === "where" || step === "review",
  );
  const layered = config.mode === "on";
  const extras = { engine, profile, env: chosen };
  const res = readResources(layered ? NO_DRAFT : resources, extras);
  // The Nextflow entry script (#351): offered when the pipeline has another one than main.nf, or
  // none is main.nf; required then, never guessed. main.nf itself is not sent.
  const scripts = loaded ? loaded.main_scripts : [];
  const hasMain = !!loaded?.engine_files.includes("main.nf");
  // a copied script the pipeline no longer lists is shown too, so the user sees it is gone
  const gone = mainScript !== null && !scripts.includes(mainScript);
  const entryChoice = !!loaded && !targeting && engine === "nextflow" && ((scripts.length > 0 && (scripts.length > 1 || !hasMain)) || gone);
  const entryScript = mainScript ?? (hasMain ? "main.nf" : "");
  const sentScript = entryChoice && entryScript && entryScript !== "main.nf" ? entryScript : null;
  // A Snakemake pipeline's own test (api §5.6, 2026-12-08): what Launch sends of it, and the
  // scenario of inspect's `tests` it is, if any
  const testOn = !!loaded && engine === "snakemake" && !single;
  const testSent = (testOn ? Object.fromEntries(Object.entries(ownTest).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== null && v.trim() !== ""))) : {}) as {
    [K in keyof OwnTest]?: NonNullable<OwnTest[K]>;
  };
  const scenario: Scenario | null = (testOn && Object.keys(testSent).length && loaded?.tests?.find((t) => sameTest(t, ownTest))) || null;
  const chooseScenario = useCallback((s: OwnTest | null) => setOwnTest(s ? { workdir: s.workdir, params_file: s.params_file, main_script: s.main_script, workflow_profile: s.workflow_profile, targets: s.targets } : NO_TEST), []);
  // the parameters the Inputs step's cards show: their errors and reasons belong to it
  const inputKeys = loaded?.inputs && !single ? cardKeys(loaded.inputs) : new Set<string>();
  const stepOf = (key: string) => stepOfKey(key, inputKeys);

  const repo = location.trim() !== "" && !location.trim().startsWith("/");
  const github = SHORT_NAME.test(location.trim()) ? `https://github.com/${location.trim()}` : null;
  const skipped: string[] = [];
  // the form's shape follows the engine (guessed at load, then chosen): Snakemake maps become dotted
  // sections (CR-P3PARB-02). Values typed under the other shape stay, unsent, until the engine goes back.
  const rawSections = schemaFields(loaded?.schema ?? null, skipped, engine === "snakemake");
  // The effective defaults (api §5.12): each field's default becomes the sources' value at its
  // path, and the form names the source under the field. The form's `values` keep only what the
  // user typed, so a prefilled default is shown but not sent (§5.12).
  const defaultsMode = !!loaded?.defaults;
  const incomplete = defaultsMode && loaded!.defaults_complete === false;
  const effective: Record<string, EffectiveDefault> = {};
  if (defaultsMode) {
    for (const f of rawSections.flatMap((s) => s.fields)) {
      const found = effectiveDefault(f, loaded!.defaults);
      if (found) effective[f.key] = found;
    }
  }
  const sections = defaultsMode
    ? rawSections.map((s) => ({
        ...s,
        fields: s.fields.map((f) => (own(effective, f.key) ? { ...f, default: own(effective, f.key)!.value, source: own(effective, f.key)!.source } : f)),
      }))
    : rawSections;
  const fields = sections.flatMap((s) => s.fields);
  const keys = fields.map((f) => f.key);
  const hints: Record<string, string> = {};
  if (defaultsMode) for (const [key, found] of Object.entries(effective)) hints[key] = sourceHint(found.source, profile ? [profile] : []);
  const grouped = !!loaded?.schema && ("$defs" in loaded.schema || "definitions" in loaded.schema);
  // with the effective parameters, only the values the user typed are sent: a nested map is never
  // sent whole at its schema defaults, which would put back what the pipeline's config set (§5.12)
  const leaves = (engine === "snakemake" && configFile.trim() !== "") || defaultsMode;
  const changed = fields.filter((f) => isChanged(f, own(values, f.key))).length + rows.filter((r) => r.key.trim()).length;

  /** An edit of a resource or of the extra config file forgets the server's error on it. */
  const dropErrors = (prefix: string) => setErrors((old) => Object.fromEntries(Object.entries(old).filter(([k]) => !k.startsWith(prefix))));

  /** The refusal of the paths the containers would not see goes stale with any edit: the Alert
   * and the confirmation are dropped together (CR-01), so the next launch is asked again. */
  function dropUnmounted() {
    setUnmounted(null);
    setLaunchAnyway(false);
  }

  /** A samplesheet edited as a table (next-wave T4), or dropped (null); its field names it. */
  function editSheet(key: string, csv: string | null) {
    setSheetTexts((old) => {
      const next = { ...old };
      if (csv === null) delete next[key];
      else next[key] = csv;
      return next;
    });
  }

  /** A check of a main input that blocks Launch (inputs K), or none (null). */
  const blockInput = useCallback((key: string, why: string | null) => setInputBlocks((old) => keyed(old, key, why)), []);
  /** A check of an input that only warns in "Before Launch" (2026-12-08), or none (null). */
  const warnInput = useCallback((key: string, why: string | null) => setInputWarns((old) => keyed(old, key, why)), []);

  /** A parameter edited: the paths the containers would not see are asked of the new values. */
  function editParam(key: string, value: string | boolean) {
    setValues((old) => ({ ...old, [key]: value }));
    dropUnmounted();
  }

  /** A row of the key–value list edited: same as a parameter (CR-01). */
  function editRows(next: Row[]) {
    setRows(next);
    dropUnmounted();
  }

  /** A profile chosen: the refusal named the old compute's Apptainer options, so it is
   * dropped with its confirmation (CR-01). */
  function chooseProfile(name: string) {
    setProfileName(name);
    dropUnmounted();
  }

  /** An edit of Pipeline or Revision cancels the inspect in flight and forgets the last one. */
  function edit(set: (v: string) => void, value: string) {
    inFlight.current?.abort();
    inFlight.current = null;
    set(value);
    setLoading(false);
    setLoaded(null);
    setEngine(null);
    setMainScript(null);
    setErrors({});
    dropUnmounted();
    setLaunchedWarnings([]);
    setEntryName(null); // the picker goes back to None, and the entry's prefill is forgotten
    setFromName(null);
    setParamsFile(null);
    planFlight.current?.abort();
    setModule(null);
    setRules(null);
    setRule("");
    setPlan(null);
    setPinned(null);
  }

  /** Whole pipeline or Single module / rule: the form starts again from Load. */
  function switchMode(to: boolean) {
    edit(() => setSingle(to), "");
  }

  /** Nextflow module or Snakemake rule: the field keeps its text, and the form starts again from Load. */
  function switchKind(to: Kind) {
    edit(setLocation, location);
    setKind(to);
  }

  /** Single target Load (§4.15): a registry module through `module view`; else the pipeline's
   * inspect, then its rules (Snakemake) or the module of its directory (Nextflow). */
  async function inspectSingle(where: string, rev: string | null, ver: string, want: Kind, signal: AbortSignal): Promise<Inspected> {
    const asModule = async (location: string, pipeline: Inspected | null) => {
      const answer = await inspectTarget({ engine: "nextflow", location, version: pipeline ? null : ver.trim() || null }, signal);
      if (answer.kind !== "module") throw new Error("not a module");
      setModule(answer);
      if (!pipeline && !ver.trim() && answer.version) {
        setVersion(answer.version);
        setPinned(`Pinned to ${answer.version}, the registry's current version`);
      }
      return moduleInspected(answer, location, pipeline);
    };
    if (want === "module" && REGISTRY_NAME.test(where)) return asModule(where, null);
    const pipeline = await inspect(where, rev, signal);
    if (want === "module") return asModule(pipeline.location, pipeline);
    const answer = await inspectTarget({ engine: "snakemake", location: where, revision: rev }, signal);
    setRules(answer.kind === "rule" ? answer.rules : []);
    return pipeline;
  }

  /** A rule chosen: its dry run, from an empty directory, says which jobs it needs (§4.15). */
  function chooseRule(to: string) {
    planFlight.current?.abort();
    setRule(to);
    setPlan(null);
    if (!to || !loaded) return;
    const controller = new AbortController();
    planFlight.current = controller;
    setPlan({ state: "counting" });
    inspectTarget({ engine: "snakemake", location: loaded.location, revision: loaded.revision, rule: to }, controller.signal)
      .then((answer) => {
        if (controller.signal.aborted) return;
        const found = answer.kind === "rule" ? answer : null;
        setPlan(found?.plan ? { state: "ok", ...found.plan } : { state: "failed", error: found?.error ?? "no plan" });
      })
      .catch((e: Error) => controller.signal.aborted || setPlan({ state: "failed", error: e.message }));
  }

  /** An entry chosen in the picker fills the form and inspects it at once. None keeps the fields. */
  function choose(name: string | null) {
    const found = catalog && findEntry(catalog.items, name);
    if (!found) {
      if (picked === null) setPicked(profile); // the profile shown stays
      setEntryName(null);
      return;
    }
    edit(setLocation, found.location);
    setRevision(found.revision ?? "");
    setEngine(found.engine); // the user's choice (UX-G2-07), over the guess of the loaded files
    setEntryName(found.name);
    setPicked(null);
    setValues({});
    setRows([]);
    if (found.location.startsWith("/") || found.revision) void load(found.location, found.revision ?? "", { entry: found });
  }

  /** Clear and start empty. */
  function clear() {
    writeDraft(null);
    setPrefill(null);
    edit(setLocation, "");
    setRevision("");
    setPicked(null);
    setValues({});
    setRows([]);
    setResources(NO_DRAFT);
    setConfigFile("");
    setOwnTest(NO_TEST);
  }

  async function load(at = location, rev = revision, options: LoadOptions = {}) {
    const { copy, entry: chosenEntry, keep } = options;
    const wantSingle = options.single ?? single;
    const ver = options.version ?? version;
    const want = options.kind ?? kind;
    const via = chosenEntry ?? entry;
    const where = at.trim();
    const isRepo = where !== "" && !where.startsWith("/");
    const isModule = wantSingle && want === "module" && REGISTRY_NAME.test(where);
    if (where === "") {
      setErrors({ location: "Give an absolute path or a repository." });
      return;
    }
    if (isRepo && !isModule && rev.trim() === "") {
      setErrors({ revision: "Give a tag, branch or commit." });
      return;
    }
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setLoading(true);
    setErrors({});
    dropUnmounted(); // a fresh Load answers for itself, as it does for the field errors (CR-01)
    try {
      const from = !copy && via?.location === where ? via : null;
      const found = wantSingle
        ? await inspectSingle(where, isRepo && !isModule ? rev.trim() : null, ver, want, controller.signal)
        : await inspect(where, isRepo ? rev.trim() : null, controller.signal, from?.params_file, undefined, null, from?.name);
      setLoaded(found);
      setTried(false);
      setProfilesDown(false); // a fresh Load answers for itself (CR-06)
      setFromName(from?.name ?? null);
      setParamsFile(from ? found.params_file : null);
      if (copy) {
        // the run's engine, profile and values, in the form's shape for that engine
        const { engine: was } = copy.template.workflow;
        const shape = schemaFields(found.schema, [], was === "snakemake").flatMap((s) => s.fields);
        const params = copy.template.params;
        const { values: filled, left } = shape.length ? valuesFrom(shape, params) : { values: {}, left: [] };
        setEngine(was);
        setMainScript(copy.template.workflow.main_script ?? null); // the copied run's entry script (#351)
        setPicked(copy.template.profiles[0] ?? ""); // the copied run's profile wins
        setProfileName(copy.template.environment); // a run's environment keeps the name of its profile (#408)
        setValues(filled);
        setRows(shape.length ? [] : Object.entries(params).map(([key, v]) => ({ key, value: typeof v === "string" ? v : JSON.stringify(v) })));
        setResources(draftFrom(copy.template.default_resources));
        setConfigFile(copy.template.config_file ?? ""); // read again at this launch (api §5.7)
        setSheetTexts(copy.template.samplesheets ?? {}); // an edited sheet goes again (2026-12-08)
        const w = copy.template.workflow; // the copied run's own test (api §5.6, 2026-12-08)
        setOwnTest({
          workdir: w.workdir ?? null,
          params_file: w.params_file ?? null,
          main_script: was === "snakemake" ? (w.main_script ?? null) : null,
          workflow_profile: w.workflow_profile ?? null,
          targets: w.targets ?? [],
        });
        setPrefill({ ...copy, left });
      } else if (!keep) {
        // one step's engine is its kind's; else the entry's engine and params file (§4.7.1); every
        // value the form does not place is listed. With the effective defaults (api §5.12) the
        // params file's values are defaults the form shows, not values it sends.
        const was = wantSingle ? KINDS[want].engine : (from?.engine ?? guessEngine(entryFiles(found)));
        const shape = schemaFields(found.schema, [], was === "snakemake").flatMap((s) => s.fields);
        const params = found.params_file?.values ?? {};
        setEngine(was);
        setMainScript(null);
        setPicked(null);
        setOwnTest(NO_TEST);
        setValues(shape.length && found.defaults === undefined ? valuesFrom(shape, params).values : {});
        setRows(shape.length ? [] : Object.entries(params).map(([key, v]) => ({ key, value: typeof v === "string" ? v : JSON.stringify(v) })));
      }
    } catch (error) {
      if (controller.signal.aborted) return; // an edit cancelled it: not an error
      const found: Errors =
        error instanceof ApiError && error.errors.length
          ? toErrors(error.errors, [])
          : { location: `Not loaded: ${(error as Error).message}` };
      // an entry whose pipeline is gone (UX-PRE-FU87-04): the picker keeps it
      const at = found.revision && !found.location ? "revision" : "location";
      if (via?.location === where && !copy) found[at] = `${found[at] ?? ""} From your Launchpad pipeline ${via.name}: edit it in the Launchpad.`.trim();
      setErrors(found);
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null;
        setLoading(false);
      }
    }
  }

  /** A pipeline picked (Try a test pipeline, /launch?location=): filled in, and loaded when it is a
   * directory; a repository waits for its revision. */
  function pick(at: string, rev = "") {
    edit(setLocation, at);
    setRevision(rev);
    if (at.startsWith("/") || rev) void load(at, rev);
    else setTimeout(() => revisionField.current?.focus(), 0);
  }
  const { location: startLocation, revision: startRevision, pipeline: startPipeline, resume: resumeFrom } = start;
  // Resume with changes (next-wave T4) opens prefilled as a copy does, and sends `:relaunch`
  const copyFrom = start.from ?? resumeFrom;
  const resumeOf = resumeFrom ?? null;
  useEffect(() => {
    if (startLocation) pick(startLocation, startRevision);
  }, [startLocation, startRevision]);
  // a link naming a catalog entry (`?pipeline=`): chosen once the catalog is read
  useEffect(() => {
    if (startPipeline && catalog) choose(startPipeline);
  }, [startPipeline, catalog === null]);
  useEffect(() => {
    if (!copyFrom) return;
    const controller = new AbortController();
    Promise.all([getLaunchTemplate(copyFrom, controller.signal), getRun(copyFrom, controller.signal)])
      .then(([template, run]) => {
        const { location: at, revision: rev } = template.workflow;
        const target = template.target ?? null; // the copy keeps a module or rule target; a file target opens with no rule chosen (§4.15)
        setLocation(at);
        setRevision(rev ?? "");
        const want: Kind = target && target.kind !== "module" ? "rule" : "module";
        setSingle(!!target);
        setKind(want);
        setVersion(target?.version ?? "");
        const copy = { template, run: `${runName(run)} (${shortId(run.id)})`, name: runName(run) };
        void load(at, rev ?? "", { copy, single: !!target, version: target?.version ?? "", kind: want }).then(() => target?.kind === "rule" && setRule(target.name ?? ""));
      })
      .catch((e: Error) => controller.signal.aborted || setPrefillError(e.message));
    return () => controller.abort();
  }, [copyFrom]);

  // The launch in progress comes back when no link says what to launch: its fields are put back and
  // the pipeline is inspected again (waiting for the catalog when the draft came from an entry).
  const [pending, setPending] = useState(() => (startLocation || copyFrom || startPipeline ? null : readDraft()));
  const [restored, setRestored] = useState(false);
  const restoring = useRef(false);
  useEffect(() => {
    if (!pending || restoring.current || !(catalog || catalogFailed || !pending.entryName)) return;
    restoring.current = true;
    const d = pending;
    setPending(null);
    setRestored(true);
    setLocation(d.location);
    setRevision(d.revision);
    setEngine(d.engine);
    setMainScript(d.mainScript);
    setPicked(d.picked);
    setProfileName(d.profileName);
    setName(d.name);
    setValues(d.values);
    setRows(d.rows);
    setResources(d.resources);
    setConfigFile(d.configFile);
    setOwnTest(d.ownTest ?? NO_TEST);
    setEntryName(d.entryName);
    setSingle(d.single);
    setKind(d.kind);
    setVersion(d.version);
    const found = (catalog && findEntry(catalog.items, d.entryName)) ?? null;
    void load(d.location, d.revision, { keep: true, single: d.single, kind: d.kind, version: d.version, entry: found }).then(() => d.rule && setRule(d.rule));
  }, [pending, catalog, catalogFailed]);
  useEffect(() => {
    if (pending || !location.trim()) return;
    writeDraft({ location, revision, engine, mainScript, picked, profileName, name, values, rows, resources, configFile, ownTest, entryName, single, kind, version, rule });
  }, [pending, location, revision, engine, mainScript, picked, profileName, name, values, rows, resources, configFile, ownTest, entryName, single, kind, version, rule]);

  const configAsked = loaded && engine && configFile.trim() && !layered ? JSON.stringify([loaded.location, loaded.revision, engine, configFile.trim()]) : null;
  /** The pre-check of the extra config file; a failed one shows nothing: Launch's own read stays the check. */
  function checkConfig(signal?: AbortSignal) {
    if (!loaded || !engine || !configAsked) return Promise.resolve(null);
    const asked = configAsked;
    return inspect(loaded.location, loaded.revision, signal, null, { path: configFile.trim(), engine }).then(
      (found) => {
        const check = { asked, found: found.config_file ?? null };
        setConfigCheck(check);
        return check;
      },
      () => (signal?.aborted || setConfigCheck(null), null),
    );
  }
  useEffect(() => {
    if (!configAsked) return setConfigCheck(null);
    const controller = new AbortController();
    const timer = setTimeout(() => void checkConfig(controller.signal), 300);
    return () => (clearTimeout(timer), controller.abort());
  }, [configAsked, recheck]);
  useEffect(() => {
    const again = () => setRecheck((n) => n + 1);
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, []);
  const configRefused = configCheck && configCheck.asked === configAsked ? (configCheck.found?.error ?? null) : null;

  /** Another profile chosen (api §5.12): inspect asks again with `profiles=`, for that profile's
   * effective defaults; the user's values stay, the shown defaults follow the answer. A failed or
   * cancelled re-ask keeps the last answer — Launch's own errors still say what is wrong. */
  function reaskProfiles(to: string) {
    if (!loaded || loaded.defaults === undefined) return; // a server before §5.12: Load asks again
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    inspect(loaded.location, loaded.revision, controller.signal, paramsFile?.path ?? null, undefined, to || null, fromName).then(
      (found) => {
        if (controller.signal.aborted) return;
        if (inFlight.current === controller) inFlight.current = null;
        setLoaded(found);
        setParamsFile(found.params_file ?? null);
        setProfilesDown(false);
      },
      () => {
        if (!controller.signal.aborted) setProfilesDown(true); // CR-06: the form keeps the previous answer
      },
    );
  }

  /** Every reason Launch waits, in order (ui-spec §4.6): the list of "Before Launch". */
  function reasons(): Reason[] {
    if (loading) return [{ text: "Wait for the pipeline to load", to: "location" }];
    if (!loaded) return [{ text: "Load a pipeline first", to: "location" }];
    if (entryFiles(loaded).length === 0) {
      return [{ text: "No main.nf or Snakefile in this directory: check the path", to: "location" }];
    }
    const found: Reason[] = [];
    if (!engine) found.push({ text: "Choose the engine", to: "engine" });
    if (!chosen && !profilesFailed) found.push({ text: "Choose where it runs", to: "environment" });
    if (engine && !hasEntry(engine, entryFiles(loaded))) {
      const other = engineName(engine === "nextflow" ? "snakemake" : "nextflow");
      const files = ENGINE_FILES[engine].join(" or ");
      // in One step the engine follows the kind of step, so there is no engine button to press
      if (targeting) found.push({ text: `No ${files} in this directory: check the path`, to: "location" });
      else found.push({ text: `No ${files} in this directory: press ${other} or check the path`, to: "engine" });
    }
    for (const [to, wrong] of Object.entries(res.errors)) {
      found.push({ text: `Fix ${RESOURCE_LABELS[to as keyof typeof RESOURCE_LABELS]}: ${wrong.brief}`, to });
    }
    if (entryChoice && !entryScript) found.push({ text: "Choose the entry script", to: "main_script" });
    if (configRefused) found.push({ text: `Fix Extra config file: ${configRefused}`, to: "config_file" });
    const broken = config.preview?.blocked ? config.preview.violations[0] : null;
    if (layered && broken) found.push({ text: `Launch blocked: ${broken.message}`, to: "config" });
    for (const field of fields) {
      const wrong = checkValue(field, defaultsMode ? shownValue(field, own(values, field.key)) : own(values, field.key));
      const to = `params.${field.key}`;
      if (wrong === REQUIRED) {
        // api §5.12: while the sources are not complete, a required field no source fills is a
        // warning below, not a blocker: the engine's own check has the last word
        if (incomplete) continue;
        found.push({ text: `Fill the required field: ${field.key}`, to });
      } else if (wrong) found.push({ text: `Fix ${field.key}: ${wrong}`, to });
    }
    // inputs K: exactly one branch of a `oneOf` (ampliseq: input or input_fasta), and the checks
    // of the main input that block (a missing file the sheet's schema says `exists` for)
    const branches = loaded.inputs?.alternatives ?? [];
    if (branches.length > 1 && !targeting) {
      const filled = branches.filter((b) => b.some((k) => String(own(values, k) ?? "").trim() !== ""));
      const names = branches.map((b) => b.join(" and ")).join(" or ");
      if (filled.length === 0) found.push({ text: `Fill one of ${names}`, to: `params.${branches[0][0]}` });
      else if (filled.length > 1) found.push({ text: `Fill only one of ${names}`, to: `params.${filled[1][0]}` });
    }
    for (const [id, why] of Object.entries(inputBlocks)) {
      const key = id.split(":")[0]; // one parameter may have two checks: `input:sheet`, `input:exists`
      found.push({ text: `Fix ${key}: ${why}`, to: `params.${key}` });
    }
    if (targeting && engine === "snakemake" && !rule) found.push({ text: "Choose a rule", to: "rule" });
    if (targeting && module?.source === "registry" && !version.trim()) found.push({ text: "Give the module's version", to: "version" });
    if (sending) found.push({ text: "Launching…" });
    return found;
  }

  /** A reason's link: moves focus to its field and scrolls it into view; a field in a folded
   * section is not rendered yet, so the sections open and it is tried again on the next frames
   * (inbox #146 item 11). */
  function focusField(to: string, frames = 40) {
    if (frames === 40 && stepOf(to) !== step) onStep(stepOf(to)); // the field's own step first
    const at = document.getElementById(targetId(to));
    const control = at?.matches("input, select, textarea, button") ? at : at?.querySelector<HTMLElement>("input, select, textarea, button");
    if (control) {
      control.focus();
      control.scrollIntoView?.({ block: "center" });
      return setGoTo(null);
    }
    setGoTo(frames > 0 ? to : null);
    if (frames > 0) requestAnimationFrame(() => focusField(to, frames - 1));
  }

  async function submit() {
    // a refusal of the pre-check may be stale (a chmod since): asked again, and awaited, before
    // deciding, so the click is not dropped (CR-P3FU121-01)
    const others = reasons().filter((r) => !(configRefused && r.to === "config_file"));
    if (others.length || !loaded || !engine) return setTried(true);
    const params = buildParams(fields, values, rows, leaves);
    // the tables still in use: their field names the file (a path typed over one wins)
    const sheetsSent = Object.fromEntries(Object.entries(sheetTexts).filter(([key]) => own(values, key) === SHEET_VALUE));
    const path = oneModule || layered ? "" : configFile.trim(); // none for a module (api §5.10)
    const target: TargetIn | null = !targeting
      ? null
      : module
        ? { kind: "module", version: module.source === "registry" ? version.trim() : module.version }
        : { kind: "rule", name: rule };
    setSending(true);
    if (configRefused && (await checkConfig())?.found?.error) {
      setSending(false);
      return setTried(true);
    }
    setErrors({});
    setConfigDown(null);
    try {
      if (resumeOf && prefill) {
        const changes = resumeChanges(prefill.template, params, res.sent);
        const child = await resumeRun(resumeOf, changes);
        writeDraft(null);
        onLaunched(child.id);
        return;
      }
      const run = await launch({
        workflow: { location: loaded.location, revision: loaded.revision, engine, ...(sentScript ? { main_script: sentScript } : {}), ...testSent },
        ...(name.trim() ? { name: name.trim() } : {}),
        profiles: profile ? [profile] : [],
        ...(chosen ? { execution_profile: chosen.name } : {}),
        params,
        ...(target ? { target } : {}),
        ...(Object.keys(res.sent).length ? { default_resources: res.sent } : {}),
        ...(path ? { config_file: path } : {}),
        ...(launchAnyway ? { allow_unmounted: true } : {}),
        ...(layered && config.text.trim() ? { config_text: config.text } : {}),
        ...(Object.keys(sheetsSent).length ? { samplesheets: sheetsSent } : {}),
        ...(pinnedVersion ? { engine_version: pinnedVersion } : {}),
      });
      writeDraft(null);
      onLaunched(run.id);
      setLaunchedWarnings(run.warnings ?? []);
      setUnmounted(null);
      setLaunchAnyway(false);
    } catch (error) {
      const fileDown = /^the config file cannot be read: /;
      if (path && error instanceof ApiError && error.status === 503 && fileDown.test(error.message)) {
        // a timeout or an I/O error of the read, not choose()'s own 503 (CR-P3FU110D-01): its reason
        // follows the server's own words (api §5.7)
        setConfigDown(error.message.replace(fileDown, "").replace(/\.$/, ""));
        return;
      }
      // the server's own check of the rules: the preview is asked again, its banner says what breaks
      if (error instanceof ApiError && error.slug === "config-rule-violation") config.refresh();
      // the paths the containers would not see are shown on their own (api §5.2), not on a field
      const known = error instanceof ApiError && error.errors.length ? error.errors : [];
      const refusal = known.find((e) => e.field === "allow_unmounted") ?? null;
      setUnmounted(refusal ? refusal.message : null);
      const rest = known.filter((e) => e !== refusal);
      const found = rest.length
        ? toErrors(rest, keys)
        : known.length
          ? {}
          : { form: `Not launched: ${(error as Error).message}` };
      setErrors(found);
      if (found.config_file) focusField("config_file");
    } finally {
      setSending(false);
    }
  }

  const copiedOutdir = prefill?.template.params.outdir;
  const notes: Record<string, string> =
    prefill && typeof copiedOutdir === "string" && own(values, "outdir") === copiedOutdir
      ? { outdir: `Warning: same as ${prefill.name}. Change it to keep the two runs' results apart.` }
      : {};
  const missing = reasons();
  const warnings: Reason[] = notes.outdir && prefill && !resumeOf ? [{ text: `Warning, not a blocker: outdir is the same as ${prefill.name}`, to: "params.outdir" }] : [];
  if (versionWarning) warnings.push({ text: `Warning, not a blocker: ${versionWarning}`, to: "engine_version" });
  for (const [id, why] of Object.entries(inputWarns)) {
    const key = id.split(":")[0];
    warnings.push({ text: `Warning, not a blocker: ${key}: ${why}`, to: `params.${key}` });
  }
  // what in the params file, or the file itself, loads code (SEC-PRE-FU87-01): warnings, not blockers;
  // a file's value only while Launch sends it as read, not one left out or changed (SEC-P3FU87E-02)
  let sent: Record<string, unknown> = {};
  try {
    sent = buildParams(fields, values, rows, leaves);
  } catch {
    // a JSON field still being typed: Before Launch already lists it as not valid JSON
  }
  for (const c of paramsFile?.code_loading ?? []) {
    const others = c.writable_by_others ? " · writable by others" : "";
    if (c.field === "params_file") {
      warnings.push({ text: `Warning, not a blocker: ${paramsFile!.path} loads code or configuration${others}` });
    } else if (c.field.startsWith("params.")) {
      if (own(sent, c.field.slice(7)) === c.value) warnings.push({ text: `Warning, not a blocker: ${paramsFile!.path} sets ${c.field.slice(7)}: ${c.value}${others}` });
    } else warnings.push({ text: `Warning, not a blocker: ${loadingLabel(c.field)} ${c.value} loads code or configuration${others}` });
  }
  // api §5.12: a required field no source fills, while the sources are not complete: a warning in
  // Before Launch, and Launch stays enabled — the engine's own check has the last word
  if (incomplete) {
    for (const field of fields) {
      if (field.required && checkValue(field, shownValue(field, own(values, field.key))) === REQUIRED) {
        warnings.push({
          text: `Warning, not a blocker: the required field ${field.key} has no value; the engine's own check has the last word`,
          to: `params.${field.key}`,
        });
      }
    }
  }
  const unplaced = paramsFile?.values && fields.length ? valuesFrom(fields, paramsFile.values).left : [];
  const placed = paramsFile?.values ? Object.keys(paramsFile.values).length - unplaced.length : 0;
  const why = missing[0]?.text ?? null;
  const local = server?.executor === "local";
  const headLine = server ? (local ? `a process on ${server.node}` : `a tmux session on ${server.node}`) : "…";
  const runDirectory = server ? `${server.runs_root}/<run ID>` : "…";
  /** The Tasks row reads the chosen profile, never `GET /version` (ui-spec §4.8.1). */
  const tasksLine = () => {
    const by = engine ? engineName(engine) : "the engine";
    if (!chosen) return profilesFailed ? `by ${by}, in the server's default profile` : "…";
    const fromProfile = engine === "snakemake" && profile;
    if (chosen.executor === "slurm") {
      const how = fromProfile
        ? `resources and partition from the profile ${profile} (this profile's are not passed)`
        : chosen.slurm?.partition && `partition ${chosen.slurm.partition}`;
      const placement = fromProfile ? [] : [chosen.slurm?.constraint && `constraint ${chosen.slurm.constraint}`, chosen.slurm?.gres && `GRES ${chosen.slurm.gres}`];
      return [`sent to SLURM by ${by}`, how, ...placement].filter(Boolean).join(" · ");
    }
    const how = fromProfile ? "concurrency from the profile" : chosen.local?.cpus && `at most ${chosen.local.cpus} CPUs`;
    return [`run on ${server?.node ?? "the server"} by ${by}`, how].filter(Boolean).join(" · ");
  };
  const found = loaded ? entryFiles(loaded) : [];
  const guessed = loaded && guessEngine(found);
  const entryEngine = (fromEntry ?? entry)?.engine;
  const engineNote = engine && engine === entryEngine && (!loaded || hasEntry(engine, found))
    ? `${engineName(engine)}, from the Launchpad pipeline`
    : !loaded
    ? "Load the pipeline to guess the engine"
    : found.length === 0
      ? "No main.nf or Snakefile found"
      : !guessed
        ? `No guess: ${found.join(" and ")} found · choose the engine`
        : engine && !hasEntry(engine, found)
          ? `${ENGINE_FILES[engine].join(" or ")} not found: Launch will refuse. Guessed: ${engineName(guessed)}`
          : `Guessed from ${found.join(", ")} · change it if the guess is wrong`;

  /** The reasons Launch waits that belong to one step (a reason without a field is the review's). */
  const missingOn = (id: StepId) => missing.filter((r) => stepOf(r.to ?? "form") === id);
  /** Server and inspect errors by step, for the stepper. */
  const errorsOn = (id: StepId) => Object.keys(errors).filter((k) => stepOf(k) === id).length;
  /** A catalog entry's preset (next-wave T4): its values over the form's; a key the form has no
   * field for goes to the free rows, and the note says which. */
  function applyPreset(name: string) {
    const preset = fromEntry?.presets?.find((p) => p.name === name);
    if (!preset) return;
    const { values: set, left } = fields.length ? valuesFrom(fields, preset.values) : { values: {}, left: Object.keys(preset.values) };
    setValues((old) => ({ ...old, ...set }));
    if (left.length) {
      const text = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));
      setRows((old) => [...old.filter((r) => !left.includes(r.key)), ...left.map((key) => ({ key, value: text(preset.values[key]) }))]);
    }
    setPresetNote(`Preset ${preset.name} applied: ${Object.keys(preset.values).length} ${Object.keys(preset.values).length === 1 ? "value" : "values"}${left.length && fields.length ? `; not in the form, sent as typed: ${left.join(", ")}` : ""}.`);
  }

  /** The draft, the form and the link's prefill dropped: the wizard starts empty. */
  function discardDraft() {
    clear();
    setName("");
    setRestored(false);
  }

  return {
    applyPreset,
    presetNote,
    engineVersion,
    setEngineVersion,
    installedVersion,
    offeredVersions,
    pinnedVersion,
    versionNote,
    versionWarning,
    resumeOf,
    server,
    location,
    setLocation,
    revision,
    setRevision,
    loaded,
    loading,
    engine,
    setEngine,
    mainScript,
    setMainScript,
    ownTest,
    setOwnTest,
    testOn,
    testSent,
    scenario,
    chooseScenario,
    stepOf,
    softwareNote,
    picked,
    setPicked,
    name,
    setName,
    values,
    setValues,
    rows,
    setRows,
    errors,
    setErrors,
    sending,
    setSending,
    tried,
    launchedWarnings,
    prefill,
    prefillError,
    profiles,
    computes,
    profilesFailed,
    profileName,
    setProfileName,
    catalog,
    catalogFailed,
    entryName,
    setEntryName,
    fromName,
    paramsFile,
    setParamsFile,
    goTo,
    resources,
    setResources,
    configFile,
    setConfigFile,
    configDown,
    setConfigDown,
    profilesDown,
    unmounted,
    setUnmounted,
    launchAnyway,
    setLaunchAnyway,
    singleOffered,
    single,
    setSingle,
    kind,
    setKind,
    version,
    setVersion,
    pinned,
    module,
    rules,
    rule,
    setRule,
    plan,
    revisionField,
    loadCatalog,
    entry,
    fromEntry,
    listed,
    offered,
    chosen,
    wanted,
    inPipeline,
    fromCatalog,
    catalogIn,
    profile,
    profileNote,
    targeting,
    oneModule,
    moduleName,
    extras,
    res,
    scripts,
    hasMain,
    gone,
    entryChoice,
    entryScript,
    sentScript,
    repo,
    github,
    skipped,
    defaultsMode,
    incomplete,
    sections,
    fields,
    keys,
    hints,
    grouped,
    leaves,
    changed,
    dropErrors,
    dropUnmounted,
    editParam,
    sheetTexts,
    editSheet,
    blockInput,
    warnInput,
    editRows,
    chooseProfile,
    edit,
    switchMode,
    switchKind,
    inspectSingle,
    chooseRule,
    choose,
    clear,
    load,
    pick,
    restored,
    configRefused,
    config,
    layered,
    reaskProfiles,
    reasons,
    focusField,
    submit,
    notes,
    missing,
    warnings,
    unplaced,
    placed,
    why,
    local,
    headLine,
    runDirectory,
    tasksLine,
    guessed,
    engineNote,
    missingOn,
    errorsOn,
    discardDraft,
    setFromName,
    setTried,
    step,
    onStep,
    loadProfiles,
  };
}

export type LaunchForm = ReturnType<typeof useLaunchForm>;

/** `old` with `key` set to `why`, or without it (null); the same object when nothing changes. */
function keyed(old: Record<string, string>, key: string, why: string | null): Record<string, string> {
  if ((old[key] ?? null) === why) return old;
  const next = { ...old };
  if (why === null) delete next[key];
  else next[key] = why;
  return next;
}

// A small typed client of the routes the screens use (P1 Tasks 17, 18 and 20; api §5).
// Hand-written from the OpenAPI snapshot packages/spectio-server/openapi/0.0.1.json, whose read
// routes have response models (FU-P3-21); api.test.ts checks the field names against it.

export type Engine = "nextflow" | "snakemake";
export const ENGINES: Engine[] = ["nextflow", "snakemake"];
export const ENGINE_FILES: Record<Engine, string[]> = {
  nextflow: ["main.nf"],
  snakemake: ["Snakefile", "workflow/Snakefile"],
};

export type JSONSchema = Record<string, unknown>;

/** One effective default of `Inspected.defaults` (api §5.12): the value and the source it comes
 * from; the keys are the top-level parameter names only. */
export interface InspectedDefault {
  value: unknown;
  source: "schema" | "config" | "profile" | "params_file";
}

/** An overlay or a launch value of the `check` report (`spectio/check.py` `_item`). */
export interface CheckItem {
  what: string;
  why: string;
  /** The rule or file behind it. */
  detail?: string;
}

/** `Inspected.check` (cli §7.4): `spectio check --json` without `location`, `rev` and `path`. */
export interface CheckReport {
  schema: number;
  engine: Engine | null;
  /** Keys differ per engine; a new one may appear without a new schema number. */
  capabilities: Record<string, unknown>;
  launch_values: CheckItem[];
  overlay: CheckItem[];
  unsupported: string[];
  notes: string[];
  /** Snakemake only. */
  zero_thread_rules?: string[];
  verdict: "ready" | "overlay" | "unsupported";
}

/** `GET /api/v1/workflows:inspect` */
export interface Inspected {
  location: string;
  revision: string | null;
  engine: Engine | null;
  engine_files: string[];
  /** The Nextflow entry scripts at the pipeline's root (#351): `main.nf` first, then each `*.nf`
   * with an unnamed `workflow {` block. */
  main_scripts: string[];
  name: string;
  version: string | null;
  engine_version: string | null;
  engine_versions: Partial<Record<Engine, string | null>>;
  /** api §5.14: when the installed Snakemake does not parse the pipeline, what it needs and, by
   * compute, the newest version it runs which does (null: none). */
  engine_proposal?: { needs: string; computes: Record<string, string | null> } | null;
  /** next-wave T4: the engine versions the pipeline declares, as written (`!>=25.04.0`, `>=8.0`). */
  engine_requirement?: string | null;
  /** T1 review §7: the same in words — `!>=25.10.4` reads as "25.10.4 or later"; null with none. */
  engine_requirement_words?: string | null;
  schema: JSONSchema | null;
  schema_source: "nextflow_schema.json" | "config.schema.yaml" | "inferred" | "none";
  profiles: string[];
  /** Asked with `profiles` (api §5.12): the effective defaults of the top-level names, each with
   * its source; absent from a server before §5.12. */
  defaults?: Record<string, InspectedDefault>;
  /** api §5.12: whether every source that applies was read; `false` leaves a required field a
   * warning instead of a blocker. */
  defaults_complete?: boolean;
  /** Asked with `params_file` (api §5.6): every top-level key of the file, or `values: null` and
   * an `error` in words; what in it, or the file itself, loads code. */
  params_file: ParamsFile | null;
  /** Asked with `config_file` and `engine` (FU-P3-121): what Launch would refuse of the extra
   * config file, in its words, or `error: null`; never the file's bytes (api §5.7). */
  config_file?: { path: string; error: string | null } | null;
  /** api §5 (2026-12-07): each samplesheet parameter's column schema (nf-core's
   * `assets/schema_input.json`, Snakemake's `workflow/schemas/samples.schema.yaml`), null when
   * unread; absent from an older server. */
  samplesheets?: Record<string, JSONSchema | null>;
  /** api §5 (2026-12-07): the pipeline's README.md as text, null without one. */
  readme?: string | null;
  /** Inputs K (2026-12-08): what the pipeline takes as inputs, for the Parameters cards; absent
   * from an older server. */
  inputs?: Inputs;
  /** A Snakemake pipeline's test scenarios (api §5.6, 2026-12-08): its CI steps, then its
   * `.test*` config files; absent from an older server. */
  tests?: Scenario[];
  /** The software `.snakemake-workflow-catalog.yml` says the pipeline works with; null unknown. */
  software?: ("conda" | "apptainer" | "apptainer+conda")[] | null;
  /** cli §7.5: advice, never a refusal; null when unread, absent from an older server. */
  check?: CheckReport | null;
}

/** A pipeline's own test, as Launch sends it (`workflow.*` of `POST /runs`, api §5.6). */
export interface OwnTest {
  workdir: string | null;
  params_file: string | null;
  main_script: string | null;
  workflow_profile: string | null;
  targets: string[];
}

/** One test scenario of inspect: the fields, its name, and where it was read (`file:line`). */
export interface Scenario extends OwnTest {
  name: string;
  source: string;
}

/** The kind of a main input (inputs K): what control "What do you analyse?" shows. */
export type InputKind = "sheet" | "ids" | "glob" | "folder" | "file" | "path" | "table" | "pep" | "text";

export interface MainInput {
  key: string;
  kind: InputKind;
  required: boolean;
  /** The schema says `exists`: a missing file blocks Launch; else it only warns. */
  exists: boolean;
  pattern: string | null;
  label: string | null;
}

export interface ModeChoice {
  value: boolean | number | string;
  label: string;
  folder: string | null;
  suffix: string | null;
  index: string | null;
  pairs: boolean;
}

/** Inspect's `inputs` (inputs K): read from the schema or config, and the catalog descriptor. */
export interface Inputs {
  main: MainInput[];
  /** Each `oneOf` branch's keys: exactly one branch is sent. */
  alternatives: string[][];
  /** A preset the pipeline declares (a parameter whose plural is a map in its config, or a
   * descriptor's reference); `choices` null: the names could not be read, free text. */
  genome: { key: string; choices: string[] | null } | null;
  references: string[];
  /** The References card's title: the pipeline's own group title or the descriptor's; null:
   * "Reference data". Absent from an older server. */
  references_title?: string | null;
  outdir: string | null;
  output: "outdir" | "workdir" | "data_folder" | null;
  first: string[];
  convention: string | null;
  mode: { key: string; choices: ModeChoice[] } | null;
  samples_key: string | null;
  checks: { pattern: string; message: string }[];
  source: "schema" | "config" | "descriptor";
}

export interface ParamsFile {
  path: string;
  values: Record<string, unknown> | null;
  code_loading: CodeLoading[];
  error: string | null;
}

/** The body of `POST /api/v1/runs` (api §5 note of 2026-10-30). */
export interface LaunchBody {
  /** `main_script`: a Nextflow entry script other than `main.nf` (#351). */
  workflow: { location: string; revision: string | null; engine: Engine; main_script?: string } & Partial<Omit<OwnTest, "main_script">>;
  name?: string;
  profiles: string[];
  /** An execution profile's name (api §5.13, #408); absent: the server's default. */
  execution_profile?: string;
  params: Record<string, unknown>;
  /** One module or one rule (api §5.10, 0.0.2); absent: the whole pipeline. */
  target?: TargetIn;
  /** Schema `DefaultResources` (api §5.7): only the keys set; absent changes nothing. */
  default_resources?: { cpus?: number; mem_mib?: number; time_min?: number };
  /** The absolute path of an extra config file, read once by the server at this launch (api §5.7). */
  config_file?: string;
  /** Built 2026-11-25 (api §5.2): launch although the server refused paths the containers would
   * not see. Only sent as `true`, after the user confirms on the refusal. */
  allow_unmounted?: boolean;
  /** Config layers: a Run settings variant's name, and this run's own text (`launch:config-preview`). */
  run_settings?: string;
  config_text?: string;
  /** next-wave T4: samplesheets edited as a table, by parameter, as CSV text; each is written into
   * the run's launch directory as `samplesheet.csv` and its parameter points at it. */
  samplesheets?: Record<string, string>;
}

export interface Launched {
  id: string;
  name: string;
  /** api §5.16: `preparing` (the pipeline is fetched and checked in the background), or `queued`
   * for a module run, which needs no pipeline. */
  state: string;
  /** api §5.12: a required field no complete source filled; the engine's own check has the last
   * word, and the form shows the lines. */
  warnings?: FieldError[];
}

/** `GET /api/v1/version` (schema `ServerVersion`) */
export interface ServerVersion {
  version: string;
  node: string;
  runs_root: string;
  account: string;
  executor: string;
  /** Feature flags of this server (api §5.10): the launch parts of single targets show only when on. */
  features: Features;
}

/** Schema `Features`. */
export interface Features {
  single_target: boolean;
}

/** Schema `RunTarget` (api §5.10): what a run was limited to; null on a run is the whole pipeline. */
export interface RunTarget {
  kind: "module" | "rule" | "file";
  name: string;
  version: string | null;
  hash: string | null;
  source: "registry" | "local" | null;
  path: string | null;
  flag: "target" | "until" | "allowed_rules" | null;
  more: number;
  checksum_changed: boolean | null;
}

/** `target` in the body of `POST /runs` (api §5.10); the server fills the rest. */
export interface TargetIn {
  kind: "module" | "rule";
  name?: string | null;
  version?: string | null;
}

/** One declared input of a module (`POST /targets:inspect`). */
export interface ModuleInput {
  name: string;
  type: string;
  description: string;
}

/** `POST /api/v1/targets:inspect` (api §5.10): a module's inputs, or a pipeline's rules. */
export type TargetInspected =
  | {
      kind: "module";
      source: "registry" | "local";
      name: string;
      version: string | null;
      description: string;
      inputs: ModuleInput[];
    }
  | {
      kind: "rule";
      rules: string[];
      plan: { jobs: Record<string, number>; total: number } | null;
      error?: string;
    };

/** `GET /api/v1/me` (schema `Me`, api §5.8): paths only, never a secret. `paths` is null with several users. */
export interface Me {
  principal: {
    user: string;
    uid: number;
    /** Central mode (P4): the signed-in principal; in single mode the implicit admin. */
    id?: string;
    email?: string | null;
    display_name?: string | null;
    role?: "admin" | "user";
    /** `role`: the caller's role in that group. */
    groups?: { id: string; name: string; role?: "member" | "admin" | "tutor" }[];
    /** The sign-in provider's label, when the server names it; the page says "Single sign-on" otherwise. */
    provider?: string | null;
    /** The picture shown: the upload, else the sign-in provider's, else null (initials). A URL of this server. */
    avatar_url?: string | null;
    avatar_source?: "upload" | "provider" | null;
    /** The provider sent a picture, so removing the upload falls back to it. */
    avatar_has_provider?: boolean;
  };
  /** `expires_at`: when the session ends if it is not used again (#375); null: only a sign-out ends it. */
  session: { started_at: string | null; expires_at: string | null };
  paths: { config_file: string; data_dir: string; db_dir: string; observed_dir: string } | null;
}

/** api §7.1 (schema `Run.state`). */
export type RunState =
  | "preparing"
  | "queued"
  | "running"
  | "pausing"
  | "paused"
  | "awaiting_review"
  | "cancelling"
  | "succeeded"
  | "failed"
  | "cancelled";
/** api §7.2 (schema `Task.state`). */
export type TaskState =
  | "pending"
  | "submitted"
  | "running"
  | "succeeded"
  | "failed"
  | "cached"
  | "stored"
  | "aborted"
  | "not_scheduled";
export type StageState = "not_started" | "running" | "awaiting_review" | "completed" | "failed" | "skipped";
export type Counts = Record<string, number>;
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** Schema `RunEnvironment`: the run's own environment, as resolved at launch (FU-P3-86a, api
 * §5.4); its fields are null unless `state` is `recorded`. */
export interface RunEnvironment {
  name: string | null;
  label: string | null;
  executor: "local" | "slurm" | null;
  slurm: {
    partition: string | null;
    account: string | null;
    time_min: number | null;
    mem_mib: number | null;
    /** A SLURM constraint and GRES (#401): optional in the schema (they default to null), so a
     * snapshot from before them lacks them. */
    constraint?: string | null;
    gres?: string | null;
  } | null;
  local: { cpus: number | null; mem_mib: number | null } | null;
  /** The software a Snakemake launch deploys with (inbox #161); null unless `state` is `recorded`. */
  software: ("conda" | "apptainer")[] | null;
  apptainer_args: string | null;
  /** The compute and the execution profile the environment was resolved from (#408). */
  compute: string | null;
  execution_profile: string | null;
  /** The config layers the launch passed, weakest first (api §5.14); absent when there were none. */
  config_layers?: RunConfigLayer[];
  state: "recorded" | "not_recorded" | "not_readable";
}

/** Schema `RunConfigLayer`: one config layer as the run's snapshot kept it (api §5.14). */
export interface RunConfigLayer {
  id: "0-spectio" | "1-engine" | "2-run-settings" | "3-this-run";
  file: string;
  text: string | null;
  path: string | null;
  sha: string | null;
}

/** Schema `Run`: an item of `GET /runs`. */
export interface Run {
  id: string;
  name: string | null;
  state: RunState;
  /** api §5.16: the step a `preparing` run is on, or null in any other state. */
  preparing_step?: string | null;
  origin: "ui" | "api" | "wes" | "cli-observed" | "cli-adopted" | null;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  workflow: {
    engine: string | null;
    engine_version: string | null;
    location: string;
    name: string | null;
    version: string | null;
    /** The Git revision launched; null for a local path, absent from an older server. */
    revision?: string | null;
    /** The commit the revision was at; null for a local path. Absent from an older server. */
    commit?: string | null;
    /** A Nextflow entry script other than `main.nf` (#351). */
    main_script: string | null;
  };
  profiles: string[];
  /** One module or one rule; null for the whole pipeline (api §5.10). */
  target?: RunTarget | null;
  /** Null for a run started from a terminal; read by the run's facts and Resume (FU-P3-86g). */
  environment?: RunEnvironment | null;
  /** First in every sort of the runs list but `-ended_at` (api §5, FU-P3-115a). */
  pinned?: boolean;
  /** Records of other tools, counted by source, type and role (api §7). Absent from an older server. */
  links?: RunLinks[];
  failure: { [key: string]: Json } | null;
  /** `checked` false: a run started from a terminal on another host or boot, whose head the
   * server cannot see (architecture §13.8). */
  head: { session: string | null; node: string; alive: boolean; exit_code: number | null; checked: boolean } | null;
  task_counts: Counts;
  summary: {
    /** `lower_bound`: a checkpoint is open, the total may grow (P1 Task 34; optional until the
     * screens of P1 Task 35 read it). */
    tasks: { done: number; total: number; failed: number; cached: number; lower_bound?: boolean };
    last_failure: { [key: string]: Json } | null;
    /** Where the run's stages come from; `quarters` when it has none (api §7, P1 Task 27). */
    stage_mode: "declared" | "detected" | "quarters";
    /** Snakemake checkpoint rules with a job left, and the count of `snakemake.dag_updated`. */
    open_checkpoints?: string[];
    dag_updates?: number;
  };
}

/** What a record of another tool is to the run: what it read, its own record there, what became of it. */
export type LinkRole = "input" | "record" | "result";

/** Schema `RunLinks`: a run's references to one type of record of another tool, with one role (api §7). */
export interface RunLinks {
  source: string;
  source_name: string;
  type: string;
  /** The word for `count` of them. */
  type_name: string;
  role: LinkRole | null;
  count: number;
  /** Where it opens, when there is one and the instance knows. */
  url: string | null;
}

/** Schema `EngineSettings`: Nextflow's `cleanup`; Snakemake's `--notemp`, null in 0.0.1. */
export interface EngineSettings {
  cleanup: boolean | null;
  notemp: boolean | null;
}

/** Schema `RunDetail`: `GET /runs/{id}` and `POST /runs/{id}:cancel`. */
export interface RunDetail extends Run {
  /** The run's owner in central mode (P4 §1): the one who may share it. Absent from a server that does not send it. */
  owner_principal_id?: string | null;
  /** The run's last gate (T12); null when it met none. Absent from a server without gates. */
  gate?: { id: string; title: string; state: GateState; verdict: GateVerdict | null; justification: string | null } | null;
  params: { [key: string]: Json };
  /** The configuration the run used (ui-spec §4.4): the engine's own, or merged from its files at an
   * index rebuild; a key `origins` does not name comes from the pipeline. Absent from an older server. */
  params_resolved?: { source: "engine" | "files"; values: { [key: string]: Json }; origins: { [key: string]: "launch" | "config_file" } } | null;
  /** Why there is no `params_resolved`. */
  params_reason?: string | null;
  /** Records of other tools, `<source>:<type>/<id>` (api §7): the caller's word, no proof. `url` comes from
   * the instance's configuration, null when it has none. Absent from an older server. */
  external_refs?: { ref: string; role: LinkRole | null; name: string | null; url: string | null }[];
  /** Why declared stages were not applied: two matching overlays, overlapping globs. */
  not_recorded?: { item: string; reason: string }[];
  stages_note: string | null;
  stages_basis?: string[];
  /** Tasks held as running whose SLURM jobs are gone from squeue and sacct (FU-P3-126). */
  stall: { tasks: number; since: string } | null;
  /** The failed tasks' last attempts, in the order their last attempts were created, at most
   * 10 (api §5, P1 Task 29). */
  failures: Failure[];
  failures_total: number;
  /** The engine command as the head script runs it; null for a run started from a terminal
   * (api §5, P1 Task 30). */
  command: { argv: string[]; text: string } | null;
  parent_run_id: string | null;
  /** The runs that resumed this one (P1 Task 30). */
  resumed_as: { id: string; name: string | null; state: RunState }[];
  /** Whether Resume is allowed now, and why not (api §5, P1 Task 30). */
  actions: { resume: { allowed: boolean; reason: ResumeReason | null } };
  /** The run's results in depictio (api §13.3); null when this server does not send them. */
  depictio?: { state: "not-ready" | "ready" | "sending" | "failed" | "sent"; detail: string | null } | null;
  /** The run's results directory; null when unknown or a run started from a terminal (api §5,
   * P1 Task 31). */
  results_dir: string | null;
  engine_settings?: EngineSettings;
  /** The launch's default resources and extra config file as recorded; null when the launch set
   * none (FU-P3-110a, api §5.7). */
  default_resources: RunDefaultResources | null;
  config_file: RunConfigFile | null;
  /** The launch's per-rule (Snakemake) and per-process (Nextflow) values as sent; null when none
   * (api §5.7). */
  set_resources?: { [rule: string]: { mem_mib?: number; time_min?: number } } | null;
  process_overrides?: { [selector: string]: { cpus?: number; mem_mib?: number; time_min?: number } } | null;
  /** What the SLURM memory floor raised at launch, in words (api §5.7). */
  resource_notes?: string[];
  /** The head logs the launch directory holds: a head under tmux writes no head.err (FU-P3-124). */
  head_logs: ("head-out" | "head-err")[];
}

/** Schema `RunDefaultResources` (api §5.7): its fields are null unless `state` is `recorded`. */
export interface RunDefaultResources {
  cpus: number | null;
  mem_mib: number | null;
  time_min: number | null;
  state: "recorded" | "not_readable";
}

/** Schema `RunConfigFile` (api §5.7): what a run keeps of its extra config file. */
export interface RunConfigFile {
  path: string | null;
  kept_as: "extra.config" | "extra.yaml" | "extra.json" | null;
  sha256: string | null;
  size: number | null;
  includes: boolean | null;
  state: "recorded" | "not_readable";
}

/** Schema `ResultEntry`: one item of a results folder. */
export interface ResultEntry {
  name: string;
  type: "dir" | "file" | "link_outside";
  size: number | null;
  mtime: string | null;
}

/** Schema `ResultReport`: an HTML report found below the results root. */
export interface ResultReport {
  path: string;
  title: string;
  group: string | null;
  size: number | null;
  mtime: string | null;
}

/** Schema `ResultTypeCount`: files of one type, the lower-case extension (`vcf.gz`; "" for none). */
export interface ResultTypeCount {
  type: string;
  files: number;
}

/** Schema `ResultTally`: the files counted below a folder, at any depth. */
export interface ResultTally {
  files: number;
  size: number;
  mtime: string | null;
  /** at most 12, most files first */
  types: ResultTypeCount[];
}

/** Schema `ResultFolder`: one folder at the root, with its first three names (a folder's ends in `/`). */
export interface ResultFolder extends ResultTally {
  name: string;
  first: string[];
}

/** Schema `ResultSummary`: the whole results directory; `partial` when the count stopped at its cap. */
export interface ResultSummary extends ResultTally {
  folders: ResultFolder[];
  partial: boolean;
}

/** Schema `ResultStat`: the listing's entry for one results path, with the root and the path the
 * server answered for (api §5.3). */
export interface ResultStat {
  root: string;
  path: string;
  name: string;
  type: "dir" | "file" | "link_outside";
  size: number | null;
  mtime: string | null;
}

/** `GET /api/v1/runs/{id}/results?path=` (P1 Task 31). */
export interface Results {
  root: string;
  path: string;
  exists: boolean;
  entries: ResultEntry[];
  truncated: boolean;
  /** Absent from a work directory's listing. */
  reports: ResultReport[];
  /** The root listing's counts; null below the root, absent from a work directory's listing. */
  summary?: ResultSummary | null;
}

/** Schema `CodeLoading`: a value that loads code or configuration (dev-env §15.3 req. 16):
 * `field` is `params.<name>`, `workflow.location` or `engine.<option>`. */
export interface CodeLoading {
  field: string;
  value: string;
  writable_by_others: boolean;
}

/** `GET /runs/{id}:launch-template` (schema `LaunchTemplate`): a `POST /runs` body prefilled from
 * a run, for Copy to a new launch (P1 Task 30). */
export interface LaunchTemplate {
  /** `main_script`: the run's Nextflow entry script, kept by the copy (#351). */
  workflow: { location: string; revision: string | null; engine: Engine; main_script: string | null } & Partial<Omit<OwnTest, "main_script" | "targets"> & { targets: string[] | null; nxf_syntax_parser: "v1" | "v2" | null }>;
  profiles: string[];
  params: { [key: string]: Json };
  /** The top-level parameters that differ from the pipeline's schema defaults. */
  non_default: string[];
  code_loading: CodeLoading[];
  /** The run's environment by name, or the default when that name is gone (FU-P3-86c). */
  environment: string;
  /** The run's execution profile by name (#408). */
  execution_profile: string;
  /** Why the default is chosen instead of the run's environment. */
  environment_notice: string | null;
  /** The run's target, kept by the copy (api §5.10). */
  target?: TargetIn | null;
  /** As recorded, and the extra config file's path (FU-P3-110a, api §5.7). */
  default_resources: { [key: string]: number | null } | null;
  config_file: string | null;
  /** The sheets the form edited (a table, a typed list of IDs), by parameter: Copy sends them again (2026-12-08). */
  samplesheets?: { [key: string]: string };
  /** The values set for one rule (Snakemake) or process (Nextflow), kept by the copy (api §5.7). */
  set_resources?: { [rule: string]: { mem_mib?: number; time_min?: number } } | null;
  process_overrides?: { [selector: string]: { cpus?: number; mem_mib?: number; time_min?: number } } | null;
}

/** Why Resume is refused (`actions.resume.reason`, and the `reason` of a `409`). */
export type ResumeReason =
  | "running"
  | "head_unverified"
  | "resume_in_progress"
  | "cli_observed"
  | "not_failed_or_cancelled"
  | "launch_dir_refused"
  | "session_id_refused";

/** Schema `Scheduler`: what SLURM says of a failed job; fields from `sacct` [to be validated]. */
export interface Scheduler {
  state: string | null;
  reason: string | null;
  state_source: "sacct" | "engine_message" | null;
  max_rss_bytes: number | null;
  req_mem_bytes: number | null;
  elapsed_s: number | null;
  time_limit_s: number | null;
  usage_source: "sacct" | "trace" | null;
  accounting: "available" | "pending" | "unavailable";
}

/** Schema `Failure`: one failed task's last attempt. */
export interface Failure {
  task_id: string;
  process: string;
  tag: string | null;
  attempt_n: number;
  native_id: string | null;
  exit_code: number | null;
  message: string | null;
  log_tail: string | null;
  scheduler: Scheduler;
  /** The directory to copy: the attempt's work directory (Nextflow), the launch directory
   * (Snakemake); null when not recorded. */
  work_dir: string | null;
  /** It did not fail on its own: the engine's head stopped while it ran (context, not cause). */
  stopped_with_head?: boolean;
}

/** Schema `Resources`: asked for and used, by the task's last attempt; null until known. */
export interface Resources {
  cpus: number | null;
  memory_bytes: number | null;
  time_s: number | null;
  realtime_s: number | null;
  cpu_percent: number | null;
  peak_rss_bytes: number | null;
  source: "trace" | "benchmark" | "sacct" | null;
}

export interface Page<T> {
  items: T[];
  next: string | null;
}

/** A process's or rule's status (api §5 note of 2026-11-07; ui-spec §5.2). */
export type ProcessStatus =
  | "pending"
  | "running"
  | "done"
  | "failed"
  | "stopped"
  | "awaiting_checkpoint"
  | "not_needed"
  | "up_to_date"
  | "no_tasks";

/** Schema `ProcessEfficiency`: over its tasks' last attempts; ratios, 0.63 for 63 %. */
export interface ProcessEfficiency {
  jobs: { done: number; total: number };
  measured: number;
  /** The ended jobs sacct has not answered yet (CR-P3FU119-01). */
  pending_accounting: number;
  cpu_mean: number | null;
  cpu_max: number | null;
  mem_mean: number | null;
  mem_max: number | null;
  requested: { cpus: number | null; mem_bytes: number | null; time_limit_s: number | null; varies: boolean };
  used: { peak_rss_bytes_max: number | null; elapsed_s_max: number | null };
}

/** Schema `Process`. The fields of P1 Task 34 are optional until its screens (Task 35). */
export interface Process {
  process: string;
  stage_id: string | null;
  counts: Counts;
  retries: number;
  status?: ProcessStatus;
  is_checkpoint?: boolean;
  lower_bound?: boolean;
  efficiency?: ProcessEfficiency;
  /** 0 first: the rule graph's topological order, else the list's (FU-P3-82). */
  pipeline_order?: number;
  /** Its first attempt's record time, and its last end: null while a task is open or unmeasured. */
  first_start?: string | null;
  last_end?: string | null;
}

/** Schema `Stage`. */
export interface Stage {
  id: string;
  position: number;
  name: string | null;
  source: "declared" | "detected";
  state: StageState;
  task_counts: Counts;
}

/** Schema `SlurmRequest`: what the engine asked SLURM for. */
export interface SlurmRequest {
  partition: string | null;
  account: string | null;
  qos: string | null;
  cpus: number | null;
  mem_bytes: number | null;
  mem_per_cpu_bytes: number | null;
  time_limit_s: number | null;
  gres: string | null;
  constraint: string | null;
  nodes: number | null;
  tasks: number | null;
}

/** Schema `SlurmAllocated`: what SLURM gave the job, from `sacct` once it ended. */
export interface SlurmAllocated {
  partition: string | null;
  account: string | null;
  qos: string | null;
  ncpus: number | null;
  req_mem_bytes: number | null;
  time_limit_s: number | null;
  alloc_tres: string | null;
  nnodes: number | null;
}

/** Schema `Slurm`: `custom_options` when `slurm_extra` or `clusterOptions` was set (never the
 * text). */
export interface Slurm {
  request: SlurmRequest;
  allocated: SlurmAllocated | null;
  custom_options: boolean | null;
}

/** Schema `Efficiency`: one job's CPU and memory efficiency (schedulers §3.6). */
export interface Efficiency {
  cpu: number | null;
  mem: number | null;
  elapsed_s: number | null;
  peak_rss_bytes: number | null;
  state: "running" | "pending_accounting" | "available" | "unavailable";
  source: "sacct" | "trace" | "benchmark" | null;
  reason: "local" | "no_job_id" | "accounting_off" | "not_found" | "cached" | "max_query_time_range" | null;
}

/** Schema `Task`. */
export interface Task {
  id: string;
  process: string;
  tag: string | null;
  /** A Snakemake job's wildcards, one entry per name (read back from `tag`); null for Nextflow. */
  wildcards?: Record<string, string> | null;
  name: string | null;
  state: TaskState;
  stage_id: string | null;
  /** The last attempt's number, the one `resources` and the attempt files are read from. */
  attempt_n: number | null;
  resources: Resources;
  /** Null on a local run (P1 Task 34; optional until Task 35). */
  slurm?: Slurm | null;
  efficiency?: Efficiency;
}

/** Schema `Summary`: `GET /runs:summary?group_by=state`. */
export interface Summary {
  groups: { key: string; count: number }[];
}

/** Schema `TaskFile`: one file of an attempt; `size` and `mtime` only when `present`. */
export interface TaskFile {
  name: string;
  kind: "script" | "wrapper" | "stdout" | "stderr" | "job_log" | "exit" | "marker" | "trace" | "rule_log" | "slurm_log";
  size: number | null;
  mtime: string | null;
  state: "present" | "not_yet" | "absent" | "deleted_after_success" | "cleaned";
  note: string | null;
}

/** Schema `TaskOutput`: one output of a Snakemake job (P1 Task 34). */
export interface TaskOutput {
  path: string;
  state: "present" | "not_yet" | "absent" | "temp_removed" | "tbd";
  protected: boolean;
  removed_at: string | null;
}

/** Schema `TaskFiles`: `GET /tasks/{id}/attempts/{n}/files` (P1 Task 28). */
export interface TaskFiles {
  task_id: string;
  attempt: number;
  work_dir: string | null;
  native_id: string | null;
  files: TaskFile[];
  /** Snakemake's outputs; null for a Nextflow attempt (optional until P1 Task 35). */
  outputs?: TaskOutput[] | null;
}

export type LogSource = "head-out" | "head-err" | "engine";

export interface FieldError {
  field: string;
  message: string;
}

/** An RFC 9457 problem; a 422 carries `errors` with a dotted `field` (inbox #86 rule 3), a 409
 * of `:relaunch` its `reason` (api §5.1). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly errors: FieldError[] = [],
    readonly reason: string | null = null,
    /** The problem's `type` slug, such as `environment-exists` (api §5.4). */
    readonly slug: string | null = null,
    /** `Retry-After` in seconds (a 429), null without one. */
    readonly retryAfter: number | null = null,
  ) {
    super(message);
  }
}

const API = "/api/v1";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(API + path, init);
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body?.detail ?? body?.title ?? `HTTP ${response.status}`;
    const reason = typeof body?.reason === "string" ? body.reason : null;
    const slug = typeof body?.type === "string" ? body.type.replace("/problems/", "") : null;
    const after = response.headers.get("retry-after");
    throw new ApiError(response.status, detail, Array.isArray(body?.errors) ? body.errors : [], reason, slug, after === null ? null : Number(after));
  }
  return body as T;
}

export function getVersion(signal?: AbortSignal): Promise<ServerVersion> {
  return call("/version", { signal });
}

export const getMe = (): Promise<Me> => call("/me");
/** `PUT /me/avatar`: the image itself as the body (PNG, JPEG or WebP, at most 1 MiB); answers the picture now shown. */
export const putAvatar = (image: Blob): Promise<Pick<Me["principal"], "avatar_url" | "avatar_source" | "avatar_has_provider">> =>
  call("/me/avatar", { method: "PUT", headers: { "Content-Type": image.type }, body: image });
/** `DELETE /me/avatar`: removes the upload; the provider's picture, if any, shows again. */
export const deleteAvatar = (): Promise<null> => call("/me/avatar", { method: "DELETE" });
/** Ends this session only (api §5.8); the cookie is cleared. */
export const signOut = (): Promise<null> => call("/auth/session:sign-out", { method: "POST" });

/** A personal access token's metadata (schema `TokenItem`, auth §3.2): never its secret. */
export interface AccessToken {
  id: string;
  name: string;
  scopes: string[];
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
  last_ip: string | null;
}
/** The caller's own tokens, the ended ones included. */
export const listTokens = (): Promise<{ items: AccessToken[] }> => call("/tokens");
/** The answer holds the secret (`token`), which no later read gives again: keep it out of anything
 * but the dialog that shows it. */
export const createToken = (body: { name: string; scopes: string[]; expires_in_days: number }): Promise<AccessToken & { token: string }> =>
  call("/tokens", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export const revokeToken = (id: string): Promise<null> => call(`/tokens/${encodeURIComponent(id)}`, { method: "DELETE" });

export function inspect(
  location: string,
  revision: string | null,
  signal?: AbortSignal,
  paramsFile?: string | null,
  configFile?: { path: string; engine: Engine },
  /** The chosen profiles, comma-joined (api §5.12); empty or null asks without. */
  profiles?: string | null,
  /** The catalog entry the pipeline comes from: its inputs descriptor applies (inputs K). */
  catalog?: string | null,
): Promise<Inspected> {
  const query = new URLSearchParams({ location });
  if (revision) query.set("revision", revision);
  if (paramsFile) query.set("params_file", paramsFile);
  if (configFile) {
    query.set("config_file", configFile.path);
    query.set("engine", configFile.engine);
  }
  if (profiles) query.set("profiles", profiles);
  if (catalog) query.set("catalog", catalog);
  return call(`/workflows:inspect?${query}`, { signal });
}

/** A tag or a branch of a Git repository, and the commit it points to. */
export interface RevisionRef {
  name: string;
  commit: string;
}
/** `GET /workflows:revisions` (api §5): newest tags first; a tag may carry the date of its commit. */
export interface Revisions {
  location: string;
  default_branch: string | null;
  tags: (RevisionRef & { date?: string })[];
  branches: RevisionRef[];
}

/** The tags and branches a Git location offers; a local path answers 422. */
export function listRevisions(location: string, signal?: AbortSignal): Promise<Revisions> {
  return call(`/workflows:revisions?${new URLSearchParams({ location })}`, { signal });
}

const query = (params: Record<string, string | number | null | undefined>) => {
  const found = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") found.set(key, String(value));
  }
  const text = found.toString();
  return text ? `?${text}` : "";
};
const run = (id: string) => `/runs/${encodeURIComponent(id)}`;

/** `GET /runs` `sort=` (api §5, note of 2026-11-10): a key, `-` for descending. */
export type RunsSort =
  | "-created_at"
  | "-ended_at"
  | `${"" | "-"}${"name" | "state" | "started_at" | "duration"}`;

/** The filters `GET /runs` and `GET /runs:summary` share (api §5). */
export interface RunsFilter {
  /** Anywhere in the run's or the pipeline's name. */
  q?: string;
  /** `any`: runs that target one module or rule; `none`: whole-pipeline runs (api §5.10). */
  target?: "any" | "none" | "module" | "rule";
  engine?: "nextflow" | "snakemake";
  source?: "nf-core" | "snakemake-workflows" | "module-registry" | "git" | "local";
  /** The pipeline's name, whole. */
  workflow?: string;
  /** The class of a failed run's failure. */
  failure?: string;
  since?: string;
  until?: string;
}

export interface RunsQuery extends RunsFilter {
  state?: string;
  sort?: RunsSort;
  limit?: number;
  cursor?: string | null;
  offset?: number;
}

/** `total`: every run the filters keep; absent from an older server. */
export function listRuns(params: RunsQuery, signal?: AbortSignal): Promise<Page<Run> & { total?: number }> {
  return call(`/runs${query({ ...params })}`, { signal });
}

/** `POST /runs:delete`: soft deletes ended runs, all or none; `directories` also removes each
 * run's own directory (api §5, note of 2026-11-10). */
export function deleteRuns(
  ids: string[],
  directories: boolean,
): Promise<{ deleted: string[]; directories: { id: string; result: "removed" | "missing" | "failed" }[] }> {
  return call("/runs:delete", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ids, directories }),
  });
}

/** `PATCH /runs/{id}` `{pinned}`: answers the run as `GET /runs/{id}`. */
export function setPinned(id: string, pinned: boolean): Promise<RunDetail> {
  return call(run(id), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ pinned }) });
}

/** One local day of `GET /runs:activity`: the runs created that day, by how they stand now. */
export interface RunsDay {
  day: string;
  succeeded: number;
  failed: number;
  cancelled: number;
  active: number;
  tasks_done: number;
}

/** Every run created since `since`, counted by day; the days follow `utc_offset`, in minutes. */
export function runsActivity(params: { since: string; utc_offset: number }, signal?: AbortSignal): Promise<{ days: RunsDay[] }> {
  return call(`/runs:activity${query(params)}`, { signal });
}

/** How many runs the filters keep, by state or by one of the filters' own values. */
export function runsSummary(params: RunsFilter & { state?: string; group_by?: "state" | "engine" | "source" | "workflow" | "target" | "failure" } = {}, signal?: AbortSignal): Promise<Summary> {
  return call(`/runs:summary${query({ group_by: "state", ...params })}`, { signal });
}

export function getRun(id: string, signal?: AbortSignal): Promise<RunDetail> {
  return call(run(id), { signal });
}

export function listProcesses(id: string, signal?: AbortSignal): Promise<{ items: Process[] }> {
  return call(`${run(id)}/processes`, { signal });
}

export function listStages(id: string, signal?: AbortSignal): Promise<{ items: Stage[] }> {
  return call(`${run(id)}/stages`, { signal });
}

/** `sort=` of the tasks: lowest efficiency first (api §5.5); absent, the engine's order. */
export type TaskSort = "mem_eff" | "cpu_eff";

export function listTasks(
  id: string,
  params: { state?: string; process?: string; task?: string; sort?: TaskSort; cursor?: string | null; limit?: number },
  signal?: AbortSignal,
): Promise<Page<Task>> {
  return call(`${run(id)}/tasks${query({ ...params })}`, { signal });
}

/** The measures of `GET /runs/{id}/performance` (api §5.5). */
export const PERF_METRICS = [
  "cpu_percent",
  "cpu_eff",
  "peak_rss_bytes",
  "peak_vmem_bytes",
  "mem_eff",
  "realtime_s",
  "time_eff",
  "wait_s",
  "rchar_bytes",
  "wchar_bytes",
  "read_bytes",
  "write_bytes",
] as const;
export type PerfMetric = (typeof PERF_METRICS)[number];
export type PerfSource = "trace" | "benchmark" | "sacct";
export interface PerfTask {
  task_id: string;
  tag: string | null;
}
/** One metric over the measured attempts of a process or rule. */
export interface PerfStats {
  n: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  mean: number;
  min_task: PerfTask;
  max_task: PerfTask;
}
export interface PerfProcess {
  process_or_rule: string;
  stage_id: string | null;
  pipeline_order: number;
  n: number;
  measured: number;
  jobs: { done: number; total: number };
  sources: Partial<Record<PerfSource, number>>;
  requested: ProcessEfficiency["requested"];
  stats: Partial<Record<PerfMetric, PerfStats | null>>;
  waste: { metric: "cpu_eff" | "mem_eff"; below: number; jobs: number }[];
}
export type PerfPoint = {
  task_id: string;
  attempt: number;
  process_or_rule: string;
  tag: string | null;
  partition: string | null;
  source: PerfSource | null;
} & Partial<Record<PerfMetric, number | null>>;
export interface RunPerformance {
  run_id: string;
  measured: number;
  total: number;
  cached: number;
  pending_accounting: number;
  processes_truncated: boolean;
  processes: PerfProcess[];
  /** Left out with `points=false`. */
  points?: { items: PerfPoint[]; truncated: boolean; stride: number };
}

export function getPerformance(
  id: string,
  params: { metrics: PerfMetric[]; points: boolean; attempts: "last" | "all" },
  signal?: AbortSignal,
): Promise<RunPerformance> {
  return call(`${run(id)}/performance${query({ metrics: params.metrics.join(","), points: String(params.points), attempts: params.attempts })}`, { signal });
}

// ---- Performance across runs (api §5.5) -----------------------------------------------------------

export interface PerfRunTask extends PerfTask {
  run_id: string;
}
export type PerfAcrossStats = Omit<PerfStats, "min_task" | "max_task"> & { min_task: PerfRunTask; max_task: PerfRunTask };
export interface PerfGroup {
  /** Only the `group_by` keys asked for. */
  key: { process_or_rule?: string | null; partition?: string | null; period_start?: string };
  runs: number;
  n: number;
  pipeline_order: number | null;
  sources: Partial<Record<PerfSource, number>>;
  stats: Partial<Record<PerfMetric, PerfAcrossStats | null>>;
}
export interface PerfSummary {
  totals: { jobs: number; runs: number };
  groups: PerfGroup[];
  truncated: boolean;
  scanned: number;
}
export type PerfAttempt = {
  attempt_id: string;
  run_id: string;
  run_name: string | null;
  task_id: string;
  attempt: number;
  tag: string | null;
  process_or_rule: string;
  pipeline: string | null;
  pipeline_version: string | null;
  environment: string | null;
  state: string;
  ended_at: string | null;
  partition: string | null;
  source: PerfSource | null;
  cpus: number | null;
  mem_bytes: number | null;
  time_limit_s: number | null;
} & Record<PerfMetric, number | null>;
export interface PerfFacetValue {
  value: string;
  n: number;
}
export interface PerfFacets {
  pipeline: PerfFacetValue[];
  pipeline_version: PerfFacetValue[];
  process_or_rule: PerfFacetValue[];
  partition: PerfFacetValue[];
  environment: { name: string; n: number }[];
  engine: PerfFacetValue[];
  truncated: boolean;
}

/** A query with repeatable parameters: a list sends its name once per value. */
function repeated(params: Record<string, string | string[] | undefined>): string {
  const found = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) for (const v of [value ?? []].flat()) if (v !== "") found.append(key, v);
  const text = found.toString();
  return text ? `?${text}` : "";
}
type PerfParams = Record<string, string | string[] | undefined>;
export const getPerfSummary = (params: PerfParams): Promise<PerfSummary> => call(`/performance:summary${repeated(params)}`);
export const listPerfAttempts = (params: PerfParams): Promise<{ items: PerfAttempt[]; next: string | null }> => call(`/performance/attempts${repeated(params)}`);
export const getPerfFacets = (params: PerfParams): Promise<PerfFacets> => call(`/performance/facets${repeated(params)}`);

export function cancelRun(id: string): Promise<RunDetail> {
  return call(`${run(id)}:cancel`, { method: "POST" });
}

/** Make a depictio project from the run's results (api §13.3): answers at once, `depictio` follows. */
export function sendToDepictio(id: string): Promise<RunDetail> {
  return call(`${run(id)}:depictio`, { method: "POST" });
}

/** What Resume with changes sends (next-wave T4): parameters set (null takes one out), and the
 * child's default resources (`{}` for none). */
export interface ResumeChanges {
  params_patch?: { [key: string]: Json | null };
  resources?: { [key: string]: number };
}

/** Resume: a child run in the same launch directory (`:relaunch` with `mode: resume`, api §5.1). */
export function resumeRun(id: string, changes: ResumeChanges = {}): Promise<RunDetail> {
  return call(`${run(id)}:relaunch`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "resume", ...changes }),
  });
}

export function getLaunchTemplate(id: string, signal?: AbortSignal): Promise<LaunchTemplate> {
  return call(`${run(id)}:launch-template`, { signal });
}

/** Schema `ProvenanceOutput`: one key output of a sample's `manifest.json`. */
export interface ProvenanceOutput {
  path: string;
  role: string | null;
  size: number | null;
}

/** Schema `ProvenanceInvocation`: the last invocation of one sample folder. */
export interface ProvenanceInvocation {
  run_id: string | null;
  invocation_id: string | null;
  status: string | null;
  started: string | null;
  ended: string | null;
  pipeline: { version: string | null; commit: string | null };
  container: { image: string | null; digest: string | null };
}

/** Schema `ProvenanceSample`: one sample folder's provenance. */
export interface ProvenanceSample {
  sample: string;
  last_invocation: ProvenanceInvocation | null;
  invocations: number;
  outputs: ProvenanceOutput[];
}

/** `GET /api/v1/runs/{id}/provenance` (T2a): empty `samples` when the pipeline writes none. */
export interface Provenance {
  samples: ProvenanceSample[];
  warnings?: string[];
}

export function getProvenance(id: string, signal?: AbortSignal): Promise<Provenance> {
  return call(`${run(id)}/provenance`, { signal });
}

/** A Nextflow attempt's work directory, read in place of the run's results by the same calls
 * (`GET /tasks/{id}/attempts/{n}/workdir`, api §5.3, FU-P3-85e): no reports, no report viewer. */
export interface WorkRoot {
  task: string;
  attempt: number;
}
const tree = (id: string, work?: WorkRoot) =>
  work ? `/tasks/${encodeURIComponent(work.task)}/attempts/${work.attempt}/workdir` : `${run(id)}/results`;

/** One folder of the run's results, or of `work`, `path` relative to its root ("" for the root);
 * a work directory's listing has no `reports`. */
export function listResults(id: string, path: string, signal?: AbortSignal, work?: WorkRoot): Promise<Results> {
  return call(`${tree(id, work)}${query({ path })}`, { signal });
}

/** Where a run log's text is served: the same origin, text/plain (the Logs tab's Open raw). */
export const logUrl = (id: string, source: LogSource) => `${API}${run(id)}/logs${query({ source })}`;

/** The last 64 KiB of a run log, as text. */
export async function getLog(id: string, source: LogSource, signal?: AbortSignal): Promise<string> {
  const response = await fetch(logUrl(id, source), { signal });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, body?.detail ?? body?.title ?? `HTTP ${response.status}`);
  }
  return response.text();
}

const attempt = (taskId: string, n: number) => `/tasks/${encodeURIComponent(taskId)}/attempts/${n}/files`;

export function listTaskFiles(taskId: string, n: number, signal?: AbortSignal): Promise<TaskFiles> {
  return call(attempt(taskId, n), { signal });
}

/** Where a job file is served, as text/plain: its last 64 KiB, or `tail` bytes (at most 1 MiB);
 * `download` asks for it as an attachment. A Snakemake name is a path: each part is encoded. */
export const taskFileUrl = (taskId: string, n: number, name: string, opts: { tail?: number; download?: boolean } = {}) =>
  `${API}${attempt(taskId, n)}/${name.split("/").map(encodeURIComponent).join("/")}${query({ tail: opts.tail, download: opts.download ? "true" : null })}`;

/** The last 64 KiB of a job file, as text; a refusal is an ApiError with its status (404, 410,
 * 415, 422, 503). */
export async function getTaskFile(taskId: string, n: number, name: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(taskFileUrl(taskId, n, name), { signal });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, body?.detail ?? body?.title ?? `HTTP ${response.status}`);
  }
  return response.text();
}

/** A results path in a URL: each part encoded, so `?`, `#`, `%` and `%2F` stay in the name. */
const resultPath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/** Where a results file is served: an HTML report with the sandbox CSP of req. 14 (for the
 * report viewer's iframe), any other file, or `download`, as an attachment; `as: "image"` for
 * the preview's `<img>` (api §5.3). */
export const resultUrl = (id: string, path: string, opts: { download?: boolean; as?: "image" | "tiff" | "zarr" } = {}, work?: WorkRoot) =>
  `${API}${tree(id, work)}/raw/${resultPath(path)}${query({ download: opts.download ? "true" : null, as: opts.as })}`;

/** Where a results file is read as text (api §5.3). */
export const resultTextUrl = (id: string, path: string, tail?: number, work?: WorkRoot) => `${API}${tree(id, work)}/text/${resultPath(path)}${query({ tail })}`;

/** The facts of one results path (api §5.3). */
export function statResult(id: string, path: string, signal?: AbortSignal, work?: WorkRoot): Promise<ResultStat> {
  return call(`${tree(id, work)}/stat/${resultPath(path)}`, { signal });
}

/** A text read: `next` is the byte after the last one read (the `Content-Range` last byte + 1)
 * and `size` the file's, for a Range read; both null for a tail read. */
export interface TextRead {
  text: string;
  next: number | null;
  size: number | null;
}

const CONTENT_RANGE = /^bytes (\d+)-(\d+)\/(\d+)$/;

/** A results file as text: bytes `from` to `to` with one Range, or its last `tail` bytes. A
 * refusal is an ApiError with its status and the server's text. */
export async function readResultText(
  id: string,
  path: string,
  opts: { from?: number; to?: number; tail?: number },
  signal?: AbortSignal,
  work?: WorkRoot,
): Promise<TextRead> {
  const headers = opts.from === undefined ? undefined : { range: `bytes=${opts.from}-${opts.to ?? ""}` };
  const response = await fetch(resultTextUrl(id, path, opts.tail, work), { signal, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, body?.detail ?? body?.title ?? `HTTP ${response.status}`);
  }
  const text = await response.text();
  const range = CONTENT_RANGE.exec(response.headers.get("content-range") ?? "");
  return range ? { text, next: Number(range[2]) + 1, size: Number(range[3]) } : { text, next: null, size: null };
}

export function inspectTarget(
  body: { engine: Engine; location: string; version?: string | null; revision?: string | null; rule?: string | null },
  signal?: AbortSignal,
): Promise<TargetInspected> {
  return call("/targets:inspect", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

/** The run's kept extra config file (`GET /runs/{id}/config-file`, api §5.7), with its `ETag`, the
 * SHA-256 of the bytes served, unquoted. A refusal is an ApiError with its status (404, 503). */
export async function getConfigFile(id: string, signal?: AbortSignal): Promise<{ text: string; sha256: string | null }> {
  const response = await fetch(`${API}${run(id)}/config-file`, { signal });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, body?.detail ?? body?.title ?? `HTTP ${response.status}`);
  }
  const etag = response.headers.get("etag");
  return { text: await response.text(), sha256: etag ? etag.replace(/^(W\/)?"|"$/g, "") : null };
}

/** Schema `PathEntry`: one entry of a folder of the launch's runner. */
export interface PathEntry {
  name: string;
  type: "dir" | "file";
  size: number | null;
  mtime: number | null;
}

/** Schema `PathListing`: `GET /paths` (next-wave T4), a path as the launch's runner sees it, links
 * and `..` resolved; a folder's entries (folders first, at most 1,000) or a file's size. */
export interface PathListing {
  path: string;
  type: "dir" | "file";
  size: number | null;
  root: string;
  parent: string | null;
  roots: string[];
  entries: PathEntry[];
  truncated: boolean;
}

/** One path of the runner that will run a launch: Browse, and the check of a pasted path. "" is
 * the runner's home. */
export function listPath(path: string, signal?: AbortSignal): Promise<PathListing> {
  return call(`/paths${query({ path })}`, { signal });
}

/** Schema `PathTree`: `GET /paths:tree` (inputs K), a folder two levels down, names and sizes. */
export interface PathTree {
  path: string;
  root: string;
  entries: { path: string; type: "dir" | "file"; size: number | null }[];
  truncated: boolean;
}

export function treePath(path: string, signal?: AbortSignal): Promise<PathTree> {
  return call(`/paths:tree${query({ path })}`, { signal });
}

/** Schema `PathWritable`: `GET /paths:writable` (2026-12-08), whether the runner can write an
 * output folder or create it, from the deepest folder that exists (`at`); nothing is created. */
export interface PathWritable {
  path: string;
  root: string;
  state: "writable" | "creatable" | "read-only" | "not-a-folder";
  at: string;
}

export function writablePath(path: string, signal?: AbortSignal): Promise<PathWritable> {
  return call(`/paths:writable${query({ path })}`, { signal });
}

/** Schema `SheetCheck`: `POST /paths:sheet` (inputs K), a sheet read by the runner and checked. */
export interface SheetCheck {
  path: string;
  size: number;
  format: "csv" | "tsv" | "yaml" | "json";
  columns: string[];
  rows: (Record<string, unknown> | string)[];
  row_count: number;
  /** `blocking`: a required column's error, or an enum's, refuses Launch; any other warns (2026-12-08). */
  errors: { row: number | null; column: string | null; message: string; blocking?: boolean }[];
  files: { row: number; column: string; value: string; state: "missing" | "outside"; blocking: boolean }[];
  table: string | null;
}

export function checkSheet(path: string, schema: JSONSchema | null, kind: "sheet" | "pep" = "sheet", signal?: AbortSignal): Promise<SheetCheck> {
  return call("/paths:sheet", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path, schema, kind }),
    signal,
  });
}

/** `GET /paths:recent` (inputs K): the folders of the caller's last 5 launches on its runner. */
export interface RecentFolder {
  path: string;
  pipeline: string | null;
  at: string;
}

export function recentFolders(signal?: AbortSignal): Promise<{ items: RecentFolder[] }> {
  return call("/paths:recent", { signal });
}

export function launch(body: LaunchBody): Promise<Launched> {
  return call("/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** The state of a TOML file the store reads (api §5.4, §5.6, §5.13). */
export interface StoreFile {
  path: string;
  state: "missing" | "ok" | "refused" | "invalid" | "unreachable";
  detail: string | null;
}

/** Schema `Compute` (api §5.13, #408): a backend, a built-in or one of `computes.toml`'s. */
export interface Compute {
  name: string;
  label: string | null;
  executor: "local" | "slurm";
  /** Only with the `slurm` executor. */
  slurm: { account: string | null } | null;
  /** Only with the `local` executor. */
  local: { cpus: number | null; mem_mib: number | null } | null;
  /** The software deployment methods this backend has. */
  software: ("conda" | "apptainer")[];
  apptainer_args: string;
  /** next-wave T4: the engine versions offered besides the installed one. */
  engine_versions?: (Partial<Record<Engine, string[]>> & { snakemake_cmds?: Record<string, string> }) | null;
  builtin: boolean;
  usable: boolean;
  unusable_reason: string | null;
  etag: string;
}
export type ComputeBody = Omit<Compute, "builtin" | "usable" | "unusable_reason" | "etag">;

/** Schema `ExecutionProfile` (api §5.13, #408): resources on top of one compute. */
export interface ExecutionProfile {
  name: string;
  label: string | null;
  compute: string;
  /** Every field is optional: null leaves the engine's or SLURM's default. */
  resources: {
    partition: string | null;
    constraint: string | null;
    gres: string | null;
    time_min: number | null;
    mem_mib: number | null;
    cpus: number | null;
  };
  /** A subset of the compute's `software`. */
  software: ("conda" | "apptainer")[];
  engine_profiles: { nextflow: string | null; snakemake: string | null };
  builtin: boolean;
  etag: string;
}
export type ExecutionProfileBody = Omit<ExecutionProfile, "builtin" | "etag">;

/** Schema `ComputeList` and `ExecutionProfileList`; `default` names the profile Launch preselects. */
export interface ComputeList {
  items: Compute[];
  file: StoreFile;
}
export interface ExecutionProfileList {
  items: ExecutionProfile[];
  default?: string;
  file: StoreFile;
}

const sendJson = (method: string, body: unknown, etag?: string): RequestInit => ({
  method,
  headers: { "content-type": "application/json", ...(etag ? { "if-match": etag } : {}) },
  body: JSON.stringify(body),
});

const computePath = (name: string) => `/computes/${encodeURIComponent(name)}`;
export const listComputes = (signal?: AbortSignal): Promise<ComputeList> => call("/computes", { signal });
export const getCompute = (name: string, signal?: AbortSignal): Promise<Compute> => call(computePath(name), { signal });
export const createCompute = (body: ComputeBody): Promise<Compute> => call("/computes", sendJson("POST", body));
export const replaceCompute = (body: ComputeBody, etag: string): Promise<Compute> => call(computePath(body.name), sendJson("PUT", body, etag));
export const deleteCompute = (name: string, etag: string): Promise<null> =>
  call(computePath(name), { method: "DELETE", headers: { "if-match": etag } });

const profilePath = (name: string) => `/execution-profiles/${encodeURIComponent(name)}`;
export const listExecutionProfiles = (signal?: AbortSignal): Promise<ExecutionProfileList> => call("/execution-profiles", { signal });
export const getExecutionProfile = (name: string, signal?: AbortSignal): Promise<ExecutionProfile> => call(profilePath(name), { signal });
export const createExecutionProfile = (body: ExecutionProfileBody): Promise<ExecutionProfile> => call("/execution-profiles", sendJson("POST", body));
export const replaceExecutionProfile = (body: ExecutionProfileBody, etag: string): Promise<ExecutionProfile> =>
  call(profilePath(body.name), sendJson("PUT", body, etag));
export const deleteExecutionProfile = (name: string, etag: string): Promise<null> =>
  call(profilePath(name), { method: "DELETE", headers: { "if-match": etag } });

/** `GET /cluster/facts` (#401): what the SLURM scheduler offers; `scheduler` null when the host has none. */
export interface ClusterFacts {
  /** With several users: the runner that answered, and its runs folder. Absent with one user. */
  runner?: { id: string; host: string | null };
  runs?: { path: string; free_bytes: number | null; total_bytes: number | null };
  scheduler: "slurm" | null;
  fetched_at: string | null;
  partitions: {
    name: string;
    default: boolean;
    /** The user's accounts may use it; unknown counts as true. */
    allowed: boolean;
    /** Null is unlimited. */
    max_time_min: number | null;
    /** One entry per group of nodes sharing cpus, memory, features and GPUs. */
    groups: {
      nodes: number;
      idle: number;
      cpus: number;
      mem_mib: number;
      features: string[];
      gpus: { type: string | null; count: number }[];
    }[];
  }[];
  accounts: string[];
}
export const getClusterFacts = (signal?: AbortSignal): Promise<ClusterFacts> => call("/cluster/facts", { signal });

/** A catalog entry's preset (next-wave T4): "test data", "lab default". */
export interface Preset {
  name: string;
  description?: string | null;
  values: { [key: string]: Json };
}

/** Schema `RegistryList` (next-wave T4, api §5.6 "Registries"): nf-core or the Snakemake workflow catalog. */
export type RegistrySource = "nf-core" | "snakemake";
export interface RegistryItem {
  name: string;
  location: string;
  engine: Engine;
  description: string | null;
  topics: string[];
  stars: number;
  releases: { tag: string; published_at: string | null; engine_requirement: string | null }[];
  latest: string | null;
  software: string[];
  updated_at: string | null;
}
export interface RegistryList {
  source: RegistrySource;
  url: string;
  state: "ok" | "stale" | "loading" | "offline";
  fetched_at: string | null;
  detail: string | null;
  items: RegistryItem[];
}
export const getRegistry = (source: RegistrySource, signal?: AbortSignal): Promise<RegistryList> =>
  call(`/registries/${source}`, { signal });

/** Schema `CatalogItem` (api §5.6): a named pipeline location with its launch defaults. */
export interface CatalogItem {
  name: string;
  label: string | null;
  engine: "nextflow" | "snakemake";
  location: string;
  revision: string | null;
  profile: string | null;
  params_file: string | null;
  /** The execution profiles the pipeline runs with, and the one Launch preselects (api §5.13, #408). */
  profiles?: string[];
  default_profile?: string | null;
  /** The inputs descriptor, YAML (inputs K): what no schema says about the main input. */
  inputs?: string | null;
  /** next-wave T4: named sets of Inputs and Parameters values, applied in Launch. */
  presets?: Preset[] | null;
  /** next-wave T4: the engine version Launch preselects when the compute offers it. */
  engine_version?: string | null;
  etag: string;
  /** Central mode's list only: the caller's own entry, or one shared by an admin. */
  scope?: "mine" | "shared" | null;
}
export type CatalogBody = Omit<CatalogItem, "etag" | "scope">;

/** Schema `CatalogList`: the entries in name order, and the file's state (empty unless `ok`);
 * `file` is null in central mode, where the catalog is a table, not a file (P4 plan §0). */
export interface CatalogList {
  items: CatalogItem[];
  file: StoreFile | null;
}

const entry = (name: string) => `/catalog/${encodeURIComponent(name)}`;
export const listCatalog = (signal?: AbortSignal): Promise<CatalogList> => call("/catalog", { signal });
export const getCatalogEntry = (name: string, signal?: AbortSignal): Promise<CatalogItem> => call(entry(name), { signal });
export const createCatalogEntry = (body: CatalogBody): Promise<CatalogItem> => call("/catalog", sendJson("POST", body));
export const replaceCatalogEntry = (body: CatalogBody, etag: string): Promise<CatalogItem> =>
  call(entry(body.name), sendJson("PUT", body, etag));
export const deleteCatalogEntry = (name: string, etag: string): Promise<null> =>
  call(entry(name), { method: "DELETE", headers: { "if-match": etag } });

/** The three levels users see of a run's config (config layers, option E). */
export type ConfigLevel = "Cluster" | "Pipeline" | "This run";

/** One whole file the engine reads, in the engine's own language. */
export interface ConfigLayer {
  id: string;
  /** "2-run-settings.config", "~/.nextflow/config", "profiles/default". */
  file: string;
  group: "pipeline-repo" | "home" | "spectio" | "cluster" | "pipeline" | "run" | "admin";
  /** null for the pipeline's own files, the home config and the `-profile` selection. */
  level: ConfigLevel | null;
  /** "nf-core/rnaseq 3.14.0", "Run settings · rnaseq · default". */
  origin: string;
  editable: boolean;
  editable_by: string | null;
  /** "never edited: Spectio overrides it". */
  why: string;
  text: string | null;
  path: string | null;
  sha: string | null;
  changed_since_last_run: boolean;
  empty: boolean;
  /** The engine's own lint of this file (`config:lint`'s shape); absent: none given. */
  diagnostics?: ConfigDiagnostic[];
}

/** One finding of `config:lint` or `config:format`, 1-based line and columns. */
export interface ConfigDiagnostic {
  line: number;
  col: number;
  end_col: number;
  severity: "error" | "warning";
  message: string;
}

/** A line of "What the engine will use". */
export interface ConfigSummaryLine {
  key: string;
  label: string;
  value: string;
  level: ConfigLevel;
  layer_id: string;
  locked: boolean;
}

export interface ConfigConflict {
  message: string;
  layer_id: string;
  line: number | null;
}

/** An admin rule the resolved config breaks: the launch is blocked, nothing is changed. */
export interface ConfigViolation {
  setting: string;
  value: string;
  allowed: string;
  layer_id: string;
  line: number | null;
  message: string;
}

/** `POST /launch:config-preview`: the layers weakest first, what the engine will use, and what blocks. */
export interface ConfigPreview {
  engine: Engine;
  layers: ConfigLayer[];
  summary: ConfigSummaryLine[];
  conflicts: ConfigConflict[];
  violations: ConfigViolation[];
  blocked: boolean;
  effective: { text: string | null; produced_by: string; error: string | null };
  /** The engine's command line as Spectio will run it; absent from the contract draft, shown when given. */
  command?: string | null;
}

export interface ConfigPreviewBody {
  execution_profile: string;
  catalog_entry: string | null;
  pipeline: string;
  revision: string | null;
  engine: Engine;
  /** A Run settings variant's name; null: the entry's default. */
  run_settings: string | null;
  /** This run's own text; null: none. */
  config_text: string | null;
}

export const previewConfig = (body: ConfigPreviewBody, signal?: AbortSignal): Promise<ConfigPreview> =>
  call("/launch:config-preview", { ...sendJson("POST", body), signal });

/** `POST /config:format`: the formatted text, or the text unchanged and the errors that stopped it. */
export const formatConfig = (engine: Engine, text: string, signal?: AbortSignal): Promise<{ text: string; diagnostics: ConfigDiagnostic[] }> =>
  call("/config:format", { ...sendJson("POST", { engine, text }), signal });
/** `POST /config:lint`: what the engine and the stack's fact sheet say of a text. */
export const lintConfig = (engine: Engine, text: string, signal?: AbortSignal): Promise<{ diagnostics: ConfigDiagnostic[] }> =>
  call("/config:lint", { ...sendJson("POST", { engine, text }), signal });

/** One admin rule, per compute and engine: free, bounded by `max` or `allowed`, or locked at `value`. */
export interface ConfigRule {
  key: string;
  label: string;
  engine_key: string;
  mode: "free" | "bounded" | "locked";
  value: string | number | null;
  max: number | null;
  allowed: string[] | null;
}

export const getConfigRules = (compute: string, engine: Engine, signal?: AbortSignal): Promise<{ rules: ConfigRule[]; etag: string }> =>
  call(`${computePath(compute)}/rules/${engine}`, { signal });

// The three stored layers of api §5.14, as the routes serve them: `GET` answers the empty default
// with its ETag while nothing is stored, `PUT` replaces the whole layer over `If-Match` (a stale
// ETag is `412 etag-mismatch`, a refused value `422` with its field).

/** Schema `EngineSettingsItem`: layer 1 of one compute and engine, a text or a path on the cluster. */
export interface EngineSettingsItem {
  mode: "text" | "path";
  text: string;
  path: string | null;
  snapshot_sha: string | null;
  snapshot_at: string | null;
  etag: string;
}
export type EngineSettingsBody = Omit<EngineSettingsItem, "etag">;

/** Schema `RunVariant`: one named text of layer 2; exactly one is the default. */
export interface RunVariant {
  name: string;
  label: string | null;
  text: string;
  default: boolean;
}
/** Schema `RunSettingsItem`: layer 2 of one catalog entry and compute, at most 5 variants. */
export interface RunSettings {
  variants: RunVariant[];
  etag: string;
}
export const MAX_VARIANTS = 5;

/** Schema `AdminRule`: one rule of layer 4. The launch screens read it as `ConfigRule`, whose
 * `label` and `max` are narrower. */
export interface AdminRule {
  key: string;
  label: string | null;
  engine_key: string;
  mode: "free" | "bounded" | "locked";
  value: string | number | null;
  max: string | number | null;
  allowed: string[] | null;
}
export interface AdminRules {
  rules: AdminRule[];
  etag: string;
}

const enginePath = (compute: string, engine: Engine) => `${computePath(compute)}/engine-settings/${engine}`;
export const getEngineSettings = (compute: string, engine: Engine, signal?: AbortSignal): Promise<EngineSettingsItem> => call(enginePath(compute, engine), { signal });
export const putEngineSettings = (compute: string, engine: Engine, body: EngineSettingsBody, etag: string): Promise<EngineSettingsItem> =>
  call(enginePath(compute, engine), sendJson("PUT", body, etag));

const runSettingsPath = (entry: string, compute: string) => `/catalog/${encodeURIComponent(entry)}/run-settings?${new URLSearchParams({ compute })}`;
export const getRunSettings = (entry: string, compute: string, signal?: AbortSignal): Promise<RunSettings> => call(runSettingsPath(entry, compute), { signal });
export const putRunSettings = (entry: string, compute: string, variants: RunVariant[], etag: string): Promise<RunSettings> =>
  call(runSettingsPath(entry, compute), sendJson("PUT", { variants }, etag));

const rulesPath = (compute: string, engine: Engine) => `${computePath(compute)}/rules/${engine}`;
export const getAdminRules = (compute: string, engine: Engine, signal?: AbortSignal): Promise<AdminRules> => call(rulesPath(compute, engine), { signal });
export const putAdminRules = (compute: string, engine: Engine, rules: AdminRule[], etag: string): Promise<AdminRules> =>
  call(rulesPath(compute, engine), sendJson("PUT", { rules }, etag));

export type NotificationKind = "run_succeeded" | "run_failed" | "run_cancelled" | "gate_waiting";
/** Schema `Notification` (api §5.9): derived from a run in 0.0.1. */
export interface Notification {
  id: string;
  kind: NotificationKind;
  run_id: string;
  run_name: string | null;
  /** The run's `workflow.engine`, as `WorkflowRef`. */
  engine: string | null;
  /** An ended run's `ended_at`, else `state_changed_at`; a waiting run's `state_changed_at`. */
  at: string;
  read: boolean;
}
/** Schema `Notifications`: newest first, at most 50; `unread` counts them all. */
export interface Notifications {
  items: Notification[];
  unread: number;
  read_up_to: string | null;
}
export const listNotifications = (signal?: AbortSignal): Promise<Notifications> => call("/me/notifications", { signal });
/** Marks every item up to `upTo` read (api §5.10); answers the list as `GET` does. */
export const markNotificationsRead = (upTo: string): Promise<Notifications> =>
  call("/me/notifications:mark-read", sendJson("POST", { up_to: upTo }));

// ---- Gates (T12, api §5 Gates) ----------------------------------------------------------------

export type GateState = "open" | "decided" | "expired" | "superseded";
export type GateVerdict = "approved" | "rejected";
/** Schema `GateCheck`: a declared check and its results in numbers. */
export interface GateCheck {
  id: string;
  source: string;
  min: number | null;
  max: number | null;
  severity: "block" | "warn" | "info";
  status: "pass" | "warn" | "fail";
  items: number;
  passed: number;
  failed: number;
  /** Items with no usable value, or 1 with no item when the table could not be read. */
  unread: number;
  worst: number | null;
  message: string | null;
}
/** Schema `Gate`: an item of `GET /gates`. */
export interface Gate {
  id: string;
  key: string;
  title: string;
  state: GateState;
  opened_at: string;
  run: { id: string; name: string; state: RunState; engine: string | null; workflow: string | null };
  stage: { id: string; name: string };
  summary: { pass: number; warn: number; fail: number };
  checks: GateCheck[];
  /** What the reviewer must know of how the run stopped. */
  notes: string[];
  /** The run's owner, who alone decides. */
  decider: { id: string | null; name: string | null };
  can_decide: boolean;
  resolution: {
    action: "approve" | "apply" | "go_back" | "stop";
    verdict: GateVerdict | null;
    decided_at: string;
    actor_kind: "person" | "agent" | "service" | "cli";
    principal_id: string | null;
    name: string | null;
    justification: string | null;
  } | null;
}
export interface GateDetail extends Gate {
  position: number | null;
  stages: number;
  next_stages: string[];
  etag: string;
}
export interface GateList {
  items: Gate[];
  total: number;
}
/** Schema `CheckResult`: one check on one item. */
export interface CheckResult {
  check_key: string;
  item_key: string | null;
  value: number | null;
  verdict: "pass" | "fail" | "provisional" | "too_large" | "error";
  severity: "block" | "warn" | "info";
  file: string | null;
  message: string | null;
}
const gatePath = (id: string) => `/gates/${encodeURIComponent(id)}`;
/** The open gates first, the longest waiting first. */
export const listGates = (params: { state?: GateState; run?: string } = {}, signal?: AbortSignal): Promise<GateList> =>
  call(`/gates${query({ ...params })}`, { signal });
export const getGate = (id: string, signal?: AbortSignal): Promise<GateDetail> => call(gatePath(id), { signal });
/** At most 1000 results, what failed or was not read first; `total` counts them all. */
export const listGateChecks = (id: string, signal?: AbortSignal): Promise<{ items: CheckResult[]; total: number }> =>
  call(`${gatePath(id)}/checks`, { signal });
/** Approve goes on with the run; stop needs a reason. 412: someone decided first. */
export const decideGate = (id: string, action: "approve" | "stop", justification: string, etag: string): Promise<GateDetail> =>
  call(`${gatePath(id)}/decisions`, sendJson("POST", { action, justification: justification.trim() || null }, etag));

// ---- Multi-user, central mode only (P4 lots 2, 4, 5) ------------------------------------------

/** `GET /auth/config` (central mode only; answered without a session): the sign-in methods. */
export interface AuthConfig {
  mode: "single" | "central";
  methods: ("oidc" | "token_link")[];
  providers: { id: string; label: string }[];
}
/** The server's mode: the config in central mode, null in single mode, where the route does not exist. */
export const getAuthConfig = (): Promise<AuthConfig | null> => call<AuthConfig>("/auth/config").catch(() => null);

/** Who the caller is in central mode, read from `GET /me`'s `principal` beside the 0.0.1 fields:
 * `role` and `groups` (the groups the caller belongs to, the ones a run can be shared with).
 * Absent in single mode and from a server that does not send them: no admin, no owner. */
export interface Access {
  id: string | null;
  role: "admin" | "user" | null;
  groups: { id: string; name: string }[];
}
export const NO_ACCESS: Access = { id: null, role: null, groups: [] };
export async function getAccess(read: () => Promise<Me> = getMe): Promise<Access> {
  const me = await read().catch(() => null);
  const p = (me?.principal ?? {}) as Partial<{ id: string; role: "admin" | "user"; groups: { id: string; name: string }[] }>;
  return { id: p.id ?? null, role: p.role ?? null, groups: p.groups ?? [] };
}

/** Schema `AdminGroupMember`, `AdminGroup`, `AdminGroupList`. */
export interface AdminGroupMember {
  principal_id: string;
  role: string;
}
export interface AdminGroup {
  id: string;
  name: string;
  source: string;
  members: AdminGroupMember[];
  created_at: string;
}
export interface AdminGroupList {
  items: AdminGroup[];
}
export const listAdminGroups = (): Promise<AdminGroupList> => call("/admin/groups");
export const createGroup = (name: string, members: string[] = []): Promise<AdminGroup> =>
  call("/admin/groups", sendJson("POST", { name, members }));
export const deleteGroup = (id: string): Promise<null> => call(`/admin/groups/${encodeURIComponent(id)}`, { method: "DELETE" });
export const addGroupMember = (group: string, principal: string): Promise<AdminGroupMember> =>
  call(`/admin/groups/${encodeURIComponent(group)}/members/${encodeURIComponent(principal)}`, { method: "PUT" });
export const removeGroupMember = (group: string, principal: string): Promise<null> =>
  call(`/admin/groups/${encodeURIComponent(group)}/members/${encodeURIComponent(principal)}`, { method: "DELETE" });

/** Schema `AuditEntry`, `AuditList`: newest first, `next` the cursor of the page after. */
export interface AuditEntry {
  id: string;
  principal_id: string | null;
  action: string;
  object_type: string | null;
  object_id: string | null;
  diff: { [key: string]: Json } | null;
  ip: string | null;
  created_at: string;
}
export interface AuditList {
  items: AuditEntry[];
  next: string | null;
}
export function listAudit(filter: { actor?: string; action?: string; cursor?: string | null }, signal?: AbortSignal): Promise<AuditList> {
  const q = new URLSearchParams({ limit: "50" });
  if (filter.actor) q.set("actor", filter.actor);
  if (filter.action) q.set("action", filter.action);
  if (filter.cursor) q.set("cursor", filter.cursor);
  return call(`/admin/audit?${q}`, { signal });
}

/** Schema `RunShareGroup`, `RunShare`, `RunShareList`: the groups a run is shared with. */
export interface RunShare {
  group: { id: string; name: string };
  shared_by: string | null;
  created_at: string;
}
export interface RunShareList {
  items: RunShare[];
}
export const listShares = (id: string, signal?: AbortSignal): Promise<RunShareList> => call(`${run(id)}/shares`, { signal });
export const addShare = (id: string, group: string): Promise<RunShare> => call(`${run(id)}/shares/${encodeURIComponent(group)}`, { method: "PUT" });
export const removeShare = (id: string, group: string): Promise<null> => call(`${run(id)}/shares/${encodeURIComponent(group)}`, { method: "DELETE" });

/** Schema `RunHistoryEvent`, `RunHistory`: the user actions on a run, oldest first. */
export interface RunHistoryEvent {
  seq: number;
  type: string;
  actor_principal_id: string | null;
  actor_kind: string | null;
  payload: { [key: string]: Json } | null;
  created_at: string;
}
export interface RunHistory {
  items: RunHistoryEvent[];
}
export const getRunHistory = (id: string, signal?: AbortSignal): Promise<RunHistory> => call(`${run(id)}/history`, { signal });

/** One runner of the caller's (`GET /runners`); `POST /runners/{id}:revoke` ends its credential. */
export interface RunnerRow {
  id: string;
  host: string | null;
  version: string | null;
  status: string;
  online: boolean;
  /** Its last contact, written at most every minute; absent from an older server. */
  last_seen_at?: string | null;
}
export const listRunners = (signal?: AbortSignal): Promise<{ runners: RunnerRow[] }> => call("/runners", { signal });
/** Every user's runner, each with its owner (`GET /admin/runners`, an instance admin's). */
export interface AdminRunnerRow extends RunnerRow {
  owner_principal_id: string;
}
export const listAllRunners = (): Promise<{ runners: AdminRunnerRow[] }> => call("/admin/runners");
/** `GET /admin/health` (admin §3.5): the checks the server can make about itself. */
export interface HealthCheck {
  id: string;
  name: string;
  state: "ok" | "warning" | "error" | "unknown";
  summary: string;
  action: string | null;
  checked_at: string;
}
export const getHealth = (): Promise<{ checks: HealthCheck[] }> => call("/admin/health");
export const revokeRunner = (id: string): Promise<null> => call(`/runners/${encodeURIComponent(id)}:revoke`, { method: "POST" });
/** `POST /runners:register-token`: a one-time token for a new runner of the caller's, answered once
 * inside the command to paste on the runner's machine. */
export const registerRunnerToken = (): Promise<{ command: string; expires_at: string }> =>
  call("/runners:register-token", sendJson("POST", {}));

/** The users of the instance, invite-only (P4 §2, §4 `admin/users`). Contract assumed by the pages:
 * `GET /admin/users`, `POST /admin/users` with `{ email }`, `POST /admin/users/{id}:disable` and `:enable`. */
export interface AdminUser {
  principal_id: string;
  email: string | null;
  instance_role: "admin" | "user";
  disabled_at: string | null;
  created_at: string;
}
export const listUsers = (): Promise<{ items: AdminUser[] }> => call("/admin/users");
export const inviteUser = (email: string): Promise<AdminUser> => call("/admin/users", sendJson("POST", { email }));
export const disableUser = (id: string): Promise<null> => call(`/admin/users/${encodeURIComponent(id)}:disable`, { method: "POST" });
export const enableUser = (id: string): Promise<null> => call(`/admin/users/${encodeURIComponent(id)}:enable`, { method: "POST" });

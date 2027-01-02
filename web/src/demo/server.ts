// The demo's server (issue #160): `fetch` and `EventSource` answered in the browser, with the routes
// the Runs list, Run detail and its Graph tab read. Two Nextflow runs of the demo pipeline (one
// live, one finished for the diff) and one failed Snakemake run. Nothing leaves the page.
import { type DemoJob, demoPerformance } from "./performance";
import { type DemoHistory, demoAttempts, demoFacets, demoSummary } from "./performanceAcross";
import type { GraphDocument } from "../runs/graph/types";
import { configPreview, formatText, lintText } from "./config";
import { PARAMS, ROOT, STEPS } from "./pipeline";
import { type Sim, advance, countsOf, finished, graphOf, iso, newSim } from "./sim";

const API = "/api/v1";
export const LIVE = "run_01JCDE7M0RN5Q2P3R5S7T9V1W1";
export const DONE = "run_01JCDE7M0RN5Q2P3R5S7T9V1W2";
export const SMK = "run_01JCDE7M0RN5Q2P3R5S7T9V1W3";
/** Simulated seconds per real second. */
export const SPEED = 15;

const NO_RESOURCES = { cpus: null, memory_bytes: null, time_s: null, realtime_s: null, cpu_percent: null, peak_rss_bytes: null, source: null };

interface State {
  live: Sim;
  done: Sim;
  paused: boolean;
}
let state: State;

export function reset(): void {
  const now = Date.now();
  const done = newSim(now - 3 * 3600_000, { pace: 1.2, skip: [`${ROOT}:BAM_QC:RSEQC_INFEREXPERIMENT`] });
  advance(done, 20_000);
  // the live run resumes the previous one: the genome preparation is reused from its cache
  const live = newSim(now, { cached: STEPS.filter((s) => s.id.includes(":PREPARE_GENOME:")).map((s) => s.id) });
  advance(live, 30); // already started when the page opens
  state = { live, done, paused: false };
}

export const setPaused = (paused: boolean) => (state.paused = paused);
export const isPaused = () => state.paused;

const sims = (): Record<string, Sim> => ({ [LIVE]: state.live, [DONE]: state.done });

/** The environment a demo run was launched in: a SLURM partition, or the server's own machine. */
const environment = (partition: string | null) => ({
  name: partition ? "hpc-slurm" : "local",
  label: partition ? "HPC SLURM" : "This machine",
  executor: partition ? "slurm" : "local",
  slurm: partition ? { partition, account: null, time_min: null, mem_mib: null } : null,
  local: null,
  software: null,
  apptainer_args: null,
  compute: null,
  execution_profile: null,
  state: "recorded",
});

function runOf(id: string): Record<string, unknown> | null {
  if (id === SMK) return SMK_RUN;
  if (EARLIER[id]) return earlierRun(id);
  const sim = sims()[id];
  if (!sim) return null;
  const end = finished(sim) ? Math.max(...sim.tasks.map((t) => t.end ?? 0)) : null;
  const counts = countsOf(sim.tasks);
  return {
    id,
    name: id === LIVE ? "rnaseq-ko-vs-wt" : "rnaseq-ko-vs-wt-previous",
    state: end === null ? "running" : "succeeded",
    origin: "ui",
    environment: environment("standard"),
    pinned: id === LIVE,
    created_at: iso(sim, -5),
    started_at: iso(sim, 0),
    ended_at: end === null ? null : iso(sim, end),
    workflow: { engine: "nextflow", engine_version: "26.10.4", location: "nf-core/rnaseq", name: "nf-core/rnaseq", version: "3.27.0" },
    profiles: ["docker"],
    failure: null,
    head: { session: `spectio-${id}`, node: "login1", alive: end === null, exit_code: end === null ? null : 0, checked: true },
    task_counts: counts,
    summary: {
      tasks: { done: (counts.succeeded ?? 0) + (counts.cached ?? 0), total: sim.tasks.length, failed: 0, cached: counts.cached ?? 0 },
      last_failure: null,
      stage_mode: "quarters",
    },
  };
}

const DETAIL = {
  stages_note: null,
  stall: null,
  failures: [],
  failures_total: 0,
  command: null,
  parent_run_id: null,
  resumed_as: [],
  results_dir: "/scratch/demo/spectio-runs/rnaseq-ko-vs-wt/results",
  head_logs: ["head-out"], // a head under tmux writes no head.err (FU-P3-124)
};

function detailOf(id: string): Record<string, unknown> | null {
  const run = runOf(id);
  if (!run) return null;
  const running = run.state === "running";
  return {
    ...run,
    ...DETAIL,
    ...(run.stages_note ? { stages_note: run.stages_note } : {}),
    ...(id === SMK ? { failures: SMK_FAILURES, failures_total: SMK_FAILURES.length } : {}),
    params: id === SMK ? { samples: "config/samples.tsv", ref: "data/genome.fa" } : PARAMS,
    actions: { resume: running ? { allowed: false, reason: "running" } : { allowed: false, reason: "demo" } },
  };
}

function tasksOf(id: string, process: string | null, wanted: string | null) {
  if (id === SMK) return smkTasks(process, wanted);
  const sim = sims()[id];
  if (!sim) return [];
  return sim.tasks
    .filter((t) => !process || t.step.id === process)
    .filter((t) => !wanted || wanted.split(",").includes(t.state))
    .map((t) => ({
      id: t.id,
      process: t.step.id,
      tag: t.sample,
      name: `${t.step.id.split(":").at(-1)}${t.sample ? ` (${t.sample})` : ""}`,
      state: t.state,
      stage_id: t.step.stage,
      attempt_n: t.attempt || null,
      resources: t.state === "succeeded" ? resources(t.id, t.step.seconds * slow(t.sample), Math.round(t.step.cpu * 12)) : NO_RESOURCES,
      efficiency: t.state === "succeeded" ? efficiencyOf(t.id, t.step.seconds * slow(t.sample)) : undefined,
      slurm: null,
    }));
}

/** The ended jobs of a demo run. Nextflow: every one measured by its trace. Snakemake: the rules
 * with a `benchmark:` only, so two of them have no measure. */
function performanceJobs(id: string): DemoJob[] {
  if (id === SMK)
    return SMK_JOBS.filter((j) => j.state !== "not_scheduled").map((j) => ({
      id: j.id,
      process: j.rule.id,
      tag: j.key || null,
      seconds: j.rule.seconds * slow(j.key),
      source: j.rule.id === "multiqc" || j.rule.id === "fastqc" ? null : ("benchmark" as const),
    }));
  return (sims()[id]?.tasks ?? [])
    .filter((t) => t.state === "succeeded" || t.state === "cached")
    .map((t) => ({ id: t.id, process: t.step.id, tag: t.sample, seconds: t.step.seconds * slow(t.sample), source: "trace" as const, cached: t.state === "cached" }));
}

/** The runs the Performance page reads: the demo's Nextflow and Snakemake runs with ended jobs. */
function histories(): DemoHistory[] {
  if (EMPTY) return [];
  return [DONE, SMK].map((id) => {
    const run = runOf(id)!;
    const workflow = run.workflow as { name: string; version: string | null; engine: "nextflow" | "snakemake" };
    return { runId: id, runName: String(run.name), pipeline: workflow.name, version: workflow.version ?? "main", engine: workflow.engine, environment: "standard", jobs: performanceJobs(id).filter((j) => !j.cached) };
  });
}

/** `sort=` of the tasks (api §5.5): lowest efficiency first, tasks with none last. */
function sortedTasks(id: string, process: string | null, state: string | null, sort: string | null) {
  const tasks = tasksOf(id, process, state);
  if (sort !== "mem_eff" && sort !== "cpu_eff") return tasks;
  // by the values the rows show
  const ratio = (used: number | null, asked: number | null) => (used === null || !asked ? Infinity : used / asked);
  const value = ({ resources: r }: (typeof tasks)[number]) => (sort === "mem_eff" ? ratio(r.peak_rss_bytes, r.memory_bytes) : ratio(r.cpu_percent, r.cpus === null ? null : r.cpus * 100));
  return [...tasks].sort((a, b) => value(a) - value(b));
}

function outputsOf(id: string, process: string) {
  if (id === SMK) return smkOutputs(process);
  const sim = sims()[id];
  const step = STEPS.find((s) => s.id === process);
  if (!sim || !step) return [];
  // as the server: what a finished task published (from its work directory), and the files a
  // running task's work directory holds so far, which a channel carries unpublished
  return sim.tasks
    .filter((t) => t.step.id === process && t.state !== "pending")
    .flatMap((t) =>
      step.outputs.map((o) => {
        const path = o.replace("{s}", t.sample ?? "");
        const name = path.split("/").pop()!;
        const attempt_n = t.attempt || 1;
        return t.state === "running"
          ? { path: name, task_id: t.id, attempt_n, state: "present", temp: false, root: "work", size: sizeOf(path), work_path: name }
          : { path, task_id: t.id, attempt_n, state: "present", temp: false, root: "results", size: sizeOf(path), work_path: name };
      }),
    );
}

function graphFor(id: string): GraphDocument | null {
  if (id === SMK) return SMK_GRAPH;
  const sim = sims()[id];
  return sim ? graphOf(sim) : null;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" },
  });
const missing = (what: string) => json(404, { type: "/problems/not-found", title: "Not found", detail: `${what} is not part of this demo` });

const entry = (name: string, engine: "nextflow" | "snakemake", location: string, revision: string | null, more: Record<string, unknown> = {}) => ({
  ...{ name, label: null, engine, location, revision, profile: null, params_file: null, etag: `"${name}-1"` },
  ...more,
});
/** The catalog Launch offers: nf-core, GitHub and local pipelines of a lab, some its own, some shared. */
const CATALOG = [
  entry("rnaseq", "nextflow", "nf-core/rnaseq", "3.14.0", { label: "RNA-seq", profile: "test", params_file: "conf/test.yaml", scope: "mine" }),
  entry("sarek", "nextflow", "https://github.com/nf-core/sarek", "3.4.2", { label: "Variant calling (Sarek)", scope: "shared" }),
  entry("methylseq", "nextflow", "nf-core/methylseq", "2.6.0", { label: "Methylation", scope: "mine" }),
  entry("scrnaseq", "nextflow", "nf-core/scrnaseq", "2.7.1", { label: "Single-cell RNA-seq", scope: "shared" }),
  entry("mosaicatcher", "snakemake", "https://github.com/friendsofstrandseq/mosaicatcher-pipeline", "v2.3.1", { label: "MosaiCatcher", scope: "mine", profiles: ["standard", "bigmem"], default_profile: "bigmem" }),
  entry("breakpointr", "snakemake", "daewoooo/BreakpointR", "v1.2.0", { label: "BreakpointR", scope: "shared" }),
  entry("liver-qc", "snakemake", "/shared/demo-lab/pipelines/liver-tc-qc", null, { label: "Liver time course QC", params_file: "config/liver.yaml", scope: "mine" }),
  entry("strandseq-qc", "snakemake", "ssh://git@git.demo-lab.org/mylab/strandseq-qc.git", "v1.4.0", { label: "Strand-seq QC", scope: "shared" }),
];

/** Earlier runs of catalog pipelines, so the Launchpad's "Launch again" and Last run have something to show. */
const EARLIER: Record<string, { name: string; hours: number; state: string; engine: string; location: string; wname: string | null; version: string; partition: string | null; target?: Record<string, unknown> }> = {
  run_01JCDE7M0RN5Q2P3R5S7T9V1W4: { name: "tumour-normal-batch2", hours: 30, state: "succeeded", engine: "nextflow", location: "https://github.com/nf-core/sarek", wname: "nf-core/sarek", version: "3.4.2", partition: "bigmem" },
  run_01JCDE7M0RN5Q2P3R5S7T9V1W5: { name: "strandseq-rpe1", hours: 52, state: "failed", engine: "snakemake", location: "https://github.com/friendsofstrandseq/mosaicatcher-pipeline", wname: "mosaicatcher-pipeline", version: "v2.3.1", partition: null, target: { kind: "rule", name: "qc_report", version: null, hash: null, source: null, path: null, flag: "target", more: 0, checksum_changed: null } },
  run_01JCDE7M0RN5Q2P3R5S7T9V1W6: { name: "methyl-pilot", hours: 200, state: "succeeded", engine: "nextflow", location: "nf-core/methylseq", wname: "nf-core/methylseq", version: "2.6.0", partition: "standard", target: { kind: "module", name: "nf-core/fastqc", version: "0.0.0-6d1763b", hash: "b64b18ed5f3a9c2e7d104b8a6f0c3e9d2a7b5c1f8e4d6a0b9c3f7e2d1a5b8c40", source: "registry", path: null, flag: null, more: 0, checksum_changed: true } },
};
/** The processes of the two single-step runs (ui-spec §4.15): [name, its jobs by state, status]. */
const step = (rows: [string, Record<string, number>, string][]) => {
  const counts: Record<string, number> = {};
  for (const [, c] of rows) for (const [k, n] of Object.entries(c)) counts[k] = (counts[k] ?? 0) + n;
  return {
    counts,
    done: counts.succeeded ?? 0,
    total: Object.values(counts).reduce((a, b) => a + b, 0),
    items: rows.map(([process, c, status], i) => ({ process, stage_id: null, counts: c, retries: 0, status, pipeline_order: i })),
  };
};
const TARGET_JOBS: Record<string, ReturnType<typeof step>> = {
  run_01JCDE7M0RN5Q2P3R5S7T9V1W5: step([
    ["fastp", { succeeded: 4 }, "done"],
    ["bwa_map", { succeeded: 4 }, "done"],
    ["qc_report", { failed: 1 }, "failed"],
    ["split_regions", {}, "not_needed"],
    ["call_variants", {}, "not_needed"],
  ]),
  run_01JCDE7M0RN5Q2P3R5S7T9V1W6: step([["FASTQC", { succeeded: 1 }, "done"]]),
};
function earlierRun(id: string): Record<string, unknown> | null {
  const e = EARLIER[id];
  if (!e) return null;
  const at = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
  const steps = TARGET_JOBS[id];
  return {
    ...(e.target ? { stages_note: `This run targets ${e.target.kind === "module" ? "one module" : `${e.target.kind} ${e.target.name}`}` } : {}),
    id, name: e.name, state: e.state, origin: "ui", environment: environment(e.partition), target: e.target ?? null, created_at: at(e.hours), started_at: at(e.hours), ended_at: at(e.hours - 1),
    workflow: { engine: e.engine, engine_version: e.engine === "nextflow" ? "26.10.4" : "9.27.1", location: e.location, name: e.wname, version: e.version },
    profiles: e.engine === "nextflow" ? ["singularity"] : [],
    failure: e.state === "failed" ? { class: "oom", message: "A rule ran out of memory (exit 137)." } : null,
    head: { session: null, node: "login1", alive: false, exit_code: e.state === "failed" ? 1 : 0, checked: true },
    task_counts: steps?.counts ?? { succeeded: 12 },
    summary: { tasks: { done: steps?.done ?? 12, total: steps?.total ?? 12, failed: steps?.counts.failed ?? 0, cached: 0 }, last_failure: null, stage_mode: "quarters" },
  };
}

const prop = (type: string, more: Record<string, unknown> = {}) => ({ type, ...more });
/** The tags and branches `GET /workflows:revisions` lists, by pipeline: realistic versions, newest first. */
const REVISIONS: Record<string, { default_branch: string; tags: [string, string][]; branches: string[] }> = {
  rnaseq: { default_branch: "master", tags: [["3.18.0", "2025-01-23"], ["3.17.0", "2024-12-04"], ["3.16.1", "2024-11-12"], ["3.16.0", "2024-10-31"], ["3.15.1", "2024-09-30"], ["3.14.0", "2023-10-09"], ["3.13.2", "2023-09-04"], ["3.12.0", "2023-05-17"], ["3.0", "2021-07-13"], ["1.4.2", "2019-10-28"]], branches: ["master", "dev", "patch"] },
  sarek: { default_branch: "master", tags: [["3.5.1", "2024-12-03"], ["3.5.0", "2024-11-26"], ["3.4.4", "2024-09-17"], ["3.4.0", "2024-02-13"], ["3.3.2", "2023-10-23"], ["3.0.0", "2022-05-19"], ["2.7.2", "2021-06-16"]], branches: ["master", "dev"] },
  mosaicatcher: { default_branch: "main", tags: [["v2.3.3", "2025-02-11"], ["v2.3.2", "2024-12-09"], ["v2.3.0", "2024-10-01"], ["v2.2.1", "2024-04-15"], ["v2.0.0", "2023-11-07"], ["v1.8.1", "2022-06-20"]], branches: ["main", "develop", "hgsvc3"] },
};
const COMMIT = (name: string) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16).padStart(8, "0").repeat(5);
function revisionsOf(location: string): Record<string, unknown> | null {
  if (location.startsWith("/")) return null;
  const repo = location.replace(/\.git$/, "").split("/").pop() ?? "";
  const known = REVISIONS[repo] ?? { default_branch: "main", tags: [["v1.1.0", "2024-09-02"], ["v1.0.0", "2024-03-18"]] as [string, string][], branches: ["main"] };
  return {
    location: /^https?:|^ssh:/.test(location) ? location : `https://github.com/${location}`,
    default_branch: known.default_branch,
    tags: known.tags.map(([name, date]) => ({ name, commit: COMMIT(name), date: `${date}T12:00:00Z` })),
    branches: known.branches.map((name) => ({ name, commit: COMMIT(`branch ${name}`) })),
  };
}
/** What Launch's Load reads of a pipeline, by its location: a grouped schema, as nf-core's. */
function inspected(location: string, revision: string | null): Record<string, unknown> {
  const snakemake = /mosaicatcher|strandseq|liver/.test(location);
  const nfcore = /nf-core/.test(location);
  const name = nfcore ? `nf-core/${location.split("/").pop()}` : (location.split("/").pop() ?? "pipeline");
  const defs = {
    input_output_options: {
      title: "Input/output options",
      type: "object",
      fa_icon: "fas fa-terminal",
      description: "Where the data comes from and where results go.",
      required: ["input", "outdir"],
      properties: {
        input: prop("string", { format: "file-path", mimetype: "text/csv", schema: "assets/schema_input.json", pattern: "^\\S+\\.(csv|tsv|yaml|yml)$", description: "Samplesheet with one row per sample (.csv, .tsv, .yaml or .yml)." }),
        outdir: prop("string", { format: "directory-path", description: "Absolute path where the results are written." }),
        email: prop("string", { description: "Email address for a summary when the run ends." }),
      },
    },
    reference_genome_options: {
      title: "Reference genome options",
      type: "object",
      fa_icon: "fas fa-dna",
      properties: { genome: prop("string", { default: "GRCh38" }), fasta: prop("string", { format: "file-path" }) },
    },
    read_trimming_options: {
      title: "Read trimming options",
      type: "object",
      fa_icon: "fas fa-cut",
      properties: { trimmer: prop("string", { enum: ["trimgalore", "fastp"], default: "trimgalore" }), clip_r1: prop("integer"), skip_trimming: prop("boolean", { default: false }) },
    },
    alignment_options: {
      title: "Alignment options",
      type: "object",
      fa_icon: "fas fa-map-signs",
      properties: { aligner: prop("string", { enum: ["star_salmon", "star_rsem", "hisat2"], default: "star_salmon" }), min_mapped_reads: prop("number", { default: 5 }) },
    },
    max_job_request_options: {
      title: "Max job request options",
      type: "object",
      fa_icon: "fab fa-acquia",
      properties: { max_cpus: prop("integer", { default: 16 }), max_memory: prop("string", { default: "128.GB" }), max_time: prop("string", { default: "240.h" }) },
    },
  };
  return {
    location,
    revision,
    engine: snakemake ? "snakemake" : "nextflow",
    engine_files: snakemake ? ["Snakefile"] : ["main.nf"],
    main_scripts: snakemake ? [] : ["main.nf"],
    name,
    version: revision,
    engine_version: snakemake ? "9.27.1" : "26.10.4",
    engine_versions: { nextflow: "26.10.4", snakemake: "9.27.1" },
    schema: { type: "object", $defs: defs, allOf: Object.keys(defs).map((k) => ({ $ref: `#/$defs/${k}` })) },
    schema_source: snakemake ? "config.schema.yaml" : "nextflow_schema.json",
    profiles: snakemake ? ["slurm", "local"] : ["test", "docker", "singularity"],
    params_file: null,
    check: snakemake ? SMK_CHECK : NF_CHECK,
    samplesheets: { input: SAMPLESHEET },
    readme: `# ${name}\n\n**${name}** analyses sequencing data of samples against a reference genome. It takes a samplesheet and FASTQ files, runs read QC, trimming and alignment, and writes one MultiQC report.\n\n## Usage\n\n1. Write a samplesheet (see the Inputs tab).\n2. Launch with \`-profile test\` first.\n\n\`\`\`\nnextflow run ${name} --input samplesheet.csv --outdir results\n\`\`\`\n`,
  };
}

/** `check` as packages/spectio/src/spectio/check.py returns it (cli §7.4), made up for the demo:
 * a Nextflow pipeline that is ready, a Snakemake one that needs an overlay. */
const NF_CHECK = {
  schema: 1,
  engine: "nextflow",
  capabilities: {
    name: "nf-core/rnaseq",
    version: "3.27.0",
    parameter_schema: { file: "nextflow_schema.json", dialect: "https://json-schema.org/draft/2020-12/schema", groups: 5, parameters: 14, required: ["input", "outdir"] },
    profiles: ["conda", "docker", "singularity", "test", "test_full"],
    test_profiles: ["test", "test_full"],
    configfile: "params file (-params-file), checked against the schema",
    containers: 82,
    conda: 85,
    modules: { "modules/nf-core": 71, "modules/local": 14, "subworkflows/nf-core": 9, "subworkflows/local": 4 },
    entry_scripts: ["main.nf"],
    checkpoints: null,
    min_engine: "!>=25.04.0",
    plugins: ["nf-schema@2.4.2"],
    syntax: "not determined statically",
  },
  launch_values: [{ what: "apptainer.enabled = true", why: "the pipeline has no 'apptainer' profile ('singularity' is there)" }],
  overlay: [],
  unsupported: [],
  notes: ["3 of 85 modules declare no container: they run in the task's default environment (or need Wave)"],
  verdict: "ready",
};
const SMK_CHECK = {
  schema: 1,
  engine: "snakemake",
  capabilities: {
    parameter_schema: ["config.schema.yaml", "samples.schema.yaml"],
    validated: true,
    profiles: ["profiles/slurm"],
    test_configs: [".test/config/config.yaml"],
    configfile: "config/config.yaml",
    conda_envs: 6,
    conda_directives: 11,
    rule_containers: 0,
    global_container: false,
    wrappers: 0,
    entry_scripts: ["workflow/Snakefile"],
    rules: 14,
    checkpoints: 1,
    min_engine: "9.0.0",
    smk_files: 4,
    engine_modules: ["pandas"],
  },
  launch_values: [
    { what: "--cores N beside --jobs", why: "a rule reads workflow.cores, which Snakemake leaves empty on SLURM without --cores (T1 issue 26)" },
    { what: "--directory .test (or .tests)", why: "the pipeline's test runs from its test directory, with paths relative to it (T1 issue 1)" },
  ],
  overlay: [{ what: "a container image", why: "no rule and no top-level `container:` names an image, and conda does not cover it: a rule that runs without `conda:` or `wrapper:`", detail: "collect_metrics in qc.smk" }],
  unsupported: [],
  notes: ["the engine environment needs: pandas (a rule file imports them at the top level; Snakemake runs that file itself, so `conda:` does not supply them)"],
  zero_thread_rules: [],
  verdict: "overlay",
};

/** The demo's samplesheet schema, as nf-core's assets/schema_input.json. */
const SAMPLESHEET = {
  type: "array",
  items: {
    type: "object",
    properties: {
      sample: { type: "string", pattern: "^\\S+$", errorMessage: "Sample name must be provided and cannot contain spaces" },
      fastq_1: { type: "string", format: "file-path", pattern: "^\\S+\\.f(ast)?q\\.gz$", description: "FastQ file for reads 1, gzipped" },
      fastq_2: { type: "string", format: "file-path", pattern: "^\\S+\\.f(ast)?q\\.gz$", description: "FastQ file for reads 2, gzipped" },
      strandedness: { type: "string", enum: ["forward", "reverse", "unstranded", "auto"], description: "Strandedness of the library" },
    },
    required: ["sample", "fastq_1", "strandedness"],
  },
};

/** `?admin` opens the demo as an instance admin of a multi-user server: the Admin pages, with made-up people. */
/** `?empty` : a server where nothing has run and nothing is saved, to see Home's welcome. */
const EMPTY = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("empty");
const ADMIN_DEMO = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("admin");
const PEOPLE = [
  ["usr_ada", "admin@example.com", "admin"],
  ["usr_test", "test_user@example.com", "user"],
  ["usr_lena", "lena.weber@example.com", "user"],
  ["usr_omar", "omar.haddad@example.com", "user"],
  ["usr_ines", "ines.costa@example.com", "user"],
].map(([principal_id, email, instance_role], i) => ({ principal_id, email, instance_role, disabled_at: i === 4 ? "2026-11-20T09:00:00Z" : null, created_at: `2026-10-0${i + 1}T08:00:00Z` }));
const GROUPS = [
  ["grp_admin", "admin", ["usr_ada"]],
  ["grp_biostat", "biostat-lab", []],
  ["grp_imaging", "imaging-core", []],
  ["grp_genomics", "genomics-lab", ["usr_ada", "usr_test"]],
  ["grp_users", "users", ["usr_lena", "usr_omar"]],
  ["grp_microbio", "microbio-lab", []],
].map(([id, name, members]) => ({ id, name, source: "admin", members: (members as string[]).map((principal_id) => ({ principal_id, role: "member" })), created_at: "2026-10-12T10:00:00Z" }));
const AUDIT = [
  ["group.member_added", "usr_ada", "group", "grp_genomics"],
  ["user.invited", "usr_ada", "user", "usr_ines"],
  ["group.created", "usr_ada", "group", "grp_microbio"],
  ["user.disabled", "usr_ada", "user", "usr_ines"],
].map(([action, principal_id, object_type, object_id], i) => ({ id: `aud_${i}`, principal_id, action, object_type, object_id, diff: null, ip: null, created_at: `2026-11-2${i}T10:00:00Z` }));

const RUNNERS = [
  ["rnr_1", "login1", "0.0.2", true, "usr_ada"],
  ["rnr_2", "login2", "0.0.1", false, "usr_test"],
  ["rnr_3", "gpu-01", "0.0.2", true, "usr_lena"],
].map(([id, host, version, online, owner_principal_id]) => ({ id, host, version, status: "connected", online, owner_principal_id }));

// one warning and one unknown, as `GET /admin/health` answers
const HEALTH = [
  ["database", "Database", "ok", "Answered in 3 ms; its schema is supported.", null],
  ["background-threads", "Background threads", "ok", "The writer and 3 other threads are running.", null],
  ["database-disk", "Database disk", "ok", "41.2 GiB free of 100.0 GiB.", null],
  ["data-disk", "Data directory", "ok", "212.5 GiB free of 500.0 GiB.", null],
  ["runs-disk", "Runs directory", "ok", "1.4 TiB free of 2.0 TiB.", null],
  ["runners", "Runners", "warning", "1 of 3 runners offline.", "Ask each owner to start their runner, or revoke it."],
  ["accounting", "SLURM accounting", "unknown", "sacct has not been asked since the server started.", "It is asked when a SLURM run's tasks are read; check again after one."],
];

/** `?photo` gives the admin demo's person a picture (a drawn portrait, so the demo needs no image file). */
const PHOTO = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("photo");
const PORTRAIT =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#cfe0f5"/><circle cx="32" cy="25" r="11" fill="#e6b998"/><path d="M10 64c2-17 12-23 22-23s20 6 22 23z" fill="#3b6ea5"/><path d="M20 24c0-9 6-14 12-14s12 5 12 14c-3-5-7-7-12-7s-9 2-12 7z" fill="#5a3a2a"/></svg>',
  );

const daysFromNow = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const demoToken = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  ...{ id, name, scopes: ["runs:read"], created_at: daysFromNow(-20), expires_at: daysFromNow(200) },
  ...{ revoked_at: null as string | null, last_used_at: null as string | null, last_ip: null as string | null },
  ...over,
});
let TOKENS = [
  demoToken("tok_1", "Nightly script", { scopes: ["runs:launch", "runs:read"], last_used_at: daysFromNow(-0.1), last_ip: "192.0.2.14" }),
  demoToken("tok_2", "Team display", { expires_at: daysFromNow(3.5), last_used_at: daysFromNow(-0.003), last_ip: "192.0.2.30" }),
  demoToken("tok_3", "Laptop", { created_at: daysFromNow(-5) }),
  demoToken("tok_4", "Old laptop", { expires_at: daysFromNow(-15) }),
  demoToken("tok_5", "First test", { revoked_at: daysFromNow(-37) }),
];

/** `GET /me` and the access tokens, one user or several (`?admin`). The secret is a fixed, fake text. */
function accountAnswer(path: string, method: string, body?: string): Response | null {
  if (path === "/me" && method === "GET") {
    const who = ADMIN_DEMO
      ? { user: "ada", uid: 1, id: "usr_ada", email: "ada@example.com", display_name: "Ada Lovelace", role: "admin", groups: [{ id: "grp_1", name: "Imaging", role: "member" }, { id: "grp_2", name: "Teaching", role: "tutor" }], avatar_url: PHOTO ? PORTRAIT : null, avatar_source: PHOTO ? "provider" : null, avatar_has_provider: PHOTO }
      : { user: "ada", uid: 1000, role: "admin", groups: [], avatar_url: null, avatar_source: null, avatar_has_provider: false };
    const paths = ADMIN_DEMO ? null : { config_file: "/home/ada/.spectio/spectio.toml", data_dir: "/home/ada/.spectio", db_dir: "/home/ada/.spectio/db", observed_dir: "/home/ada/.spectio/observed" };
    return json(200, { principal: who, session: { started_at: daysFromNow(-0.1), expires_at: daysFromNow(7) }, paths });
  }
  if (path === "/tokens" && method === "GET") return json(200, { items: TOKENS });
  if (path === "/tokens" && method === "POST") {
    const asked = JSON.parse(body ?? "{}");
    const made = demoToken(`tok_${TOKENS.length + 1}`, asked.name, { scopes: asked.scopes, created_at: daysFromNow(0), expires_at: daysFromNow(asked.expires_in_days) });
    TOKENS = [...TOKENS, made];
    return json(201, { ...made, token: "spt_EXAMPLE-NOT-A-REAL-TOKEN" });
  }
  if (path.startsWith("/tokens/") && method === "DELETE") {
    TOKENS = TOKENS.map((t) => (path === `/tokens/${t.id}` ? { ...t, revoked_at: daysFromNow(0) } : t));
    return json(200, null);
  }
  return null;
}

function adminAnswer(path: string): Response | null {
  if (path === "/auth/config") return json(200, { mode: "central", methods: ["oidc"], providers: [{ id: "sso", label: "Institute" }] });
  if (path === "/admin/users") return json(200, { items: PEOPLE });
  if (path === "/admin/groups") return json(200, { items: GROUPS });
  if (path === "/admin/audit") return json(200, { items: AUDIT, next: null });
  if (path === "/runners") return json(200, { runners: [{ id: "rnr_1", host: "login1", version: "0.0.2", status: "connected", online: true }] });
  if (path === "/admin/runners") return json(200, { runners: RUNNERS });
  if (path === "/admin/health") return json(200, { checks: HEALTH.map(([id, name, state, summary, action]) => ({ id, name, state, summary, action, checked_at: new Date().toISOString() })) });
  return null;
}
const compute = (name: string, over: Record<string, unknown>) => ({
  ...{ name, label: null, executor: "slurm", slurm: { account: "demo-lab" }, local: null, software: ["conda", "apptainer"], apptainer_args: "" },
  ...{ builtin: false, usable: true, unusable_reason: null, etag: `"c-${name}"` },
  ...over,
});
const COMPUTES = [
  compute("slurm", { label: "SLURM (from spectio init)", slurm: { account: null }, builtin: true }),
  compute("local", { label: "Login node", executor: "local", slurm: null, local: { cpus: 2, mem_mib: 8192 }, builtin: true }),
  compute("hpc-slurm", { label: "HPC cluster", software: ["apptainer"], apptainer_args: "--bind /g" }),
  compute("gpu-box", { label: "GPU workstation", executor: "local", slurm: null, local: { cpus: 16, mem_mib: 131072 } }),
  compute("hpc-gpu", { label: "HPC GPU", slurm: { account: "genomics" }, usable: false, unusable_reason: "Account genomics has no access to partition gpu" }),
];
const NO_RES = { partition: null, constraint: null, gres: null, time_min: null, mem_mib: null, cpus: null };
const profile = (name: string, over: Record<string, unknown>) => ({
  ...{ name, label: null, compute: "hpc-slurm", resources: NO_RES, software: ["apptainer"], engine_profiles: { nextflow: null, snakemake: null } },
  ...{ builtin: false, etag: `"p-${name}"` },
  ...over,
});
const PROFILES = [
  profile("slurm", { label: "SLURM (from spectio init)", compute: "slurm", software: ["conda", "apptainer"], builtin: true }),
  profile("local", { label: "Login node", compute: "local", software: ["conda", "apptainer"], builtin: true }),
  profile("cpu-small", { label: "Small CPU job", resources: { ...NO_RES, partition: "standard", time_min: 120, mem_mib: 8192, cpus: 2 }, software: ["conda", "apptainer"] }),
  profile("standard", {
    label: "Standard, most pipelines",
    resources: { ...NO_RES, partition: "standard", time_min: 720, mem_mib: 32768, cpus: 8 },
    software: ["conda", "apptainer"],
    engine_profiles: { nextflow: "singularity", snakemake: "slurm-std" },
  }),
  profile("bigmem", { label: "Large references", resources: { ...NO_RES, partition: "bigmem", time_min: 2880, mem_mib: 262144, cpus: 16 }, engine_profiles: { nextflow: "singularity", snakemake: null } }),
  profile("gpu-h100", {
    label: "One H100 per job",
    resources: { ...NO_RES, partition: "gpu-new", gres: "gpu:H100:1", time_min: 240, mem_mib: 65536, cpus: 8 },
    engine_profiles: { nextflow: "singularity", snakemake: "slurm-prof" },
  }),
  profile("gpu-a100", { label: "One A100 per job", compute: "hpc-gpu", resources: { ...NO_RES, partition: "gpu", gres: "gpu:A100:1", time_min: 1440, mem_mib: 65536, cpus: 8 } }),
  profile("box-gpu", { label: "Whole workstation", compute: "gpu-box", resources: { ...NO_RES, mem_mib: 131072, cpus: 16 }, software: ["conda"] }),
];

// `GET /cluster/facts`: the partitions the demo's profiles name, the first one SLURM's default, and two
// none of them asks for.
const asked = (name: string) => String(PROFILES.find((p) => p.name === name)!.resources.partition);
const nodes = (count: number, idle: number, cpus: number, memGib: number, gpu?: [string, number]) => ({ nodes: count, idle, cpus, mem_mib: memGib * 1024, features: [], gpus: gpu ? [{ type: gpu[0], count: gpu[1] }] : [] });
const partition = (name: string, days: number, group: ReturnType<typeof nodes>, over: Record<string, unknown> = {}) => ({ name, default: false, allowed: true, max_time_min: days * 1440, groups: [group], ...over });
const clusterFacts = () => ({
  scheduler: "slurm",
  fetched_at: new Date(Date.now() - 4 * 60_000).toISOString(),
  accounts: ["demo-lab"],
  partitions: [
    partition(asked("standard"), 7, nodes(61, 22, 64, 500), { default: true }),
    partition(asked("bigmem"), 3, nodes(8, 2, 128, 3072)),
    partition(asked("gpu-h100"), 2, nodes(12, 0, 48, 384, ["H100", 4])),
    partition(asked("gpu-a100"), 2, nodes(6, 1, 48, 384, ["A100", 4]), { allowed: false }),
    partition("interactive", 1, nodes(4, 4, 32, 128)),
    partition("long", 28, nodes(10, 3, 64, 500)),
  ],
});

// Config layers (api §5.14) on the HPC cluster: Nextflow engine settings as text, Snakemake's as a
// lab file on the cluster; two run settings variants of rnaseq; the cluster's rules. Kept in memory,
// so Save works until the page reloads; anything not stored answers the empty default, as the server.
const NF_ENGINE = `// Engine settings of the HPC cluster: every Nextflow run here
process {
    executor       = 'slurm'
    queue          = 'standard'
    clusterOptions = '--account=demo-lab'
    errorStrategy  = 'retry'
    maxRetries     = 2
}
executor {
    queueSize       = 100
    submitRateLimit = '10/1s'
}
singularity.enabled = true
`;
const RNASEQ_LARGE = `// rnaseq with the large references: STAR needs the bigmem nodes
process {
    withName: 'STAR_ALIGN' {
        queue  = 'bigmem'
        memory = 120.GB
        time   = 16.h
    }
}
`;
const demoRule = (key: string, label: string, engine_key: string, mode: string, more: Record<string, unknown> = {}) => ({ key, label, engine_key, mode, value: null, max: null, allowed: null, ...more });
const LAYERS: Record<string, Record<string, unknown>> = {
  "engine/hpc-slurm/nextflow": { mode: "text", text: NF_ENGINE, path: null, snapshot_sha: null, snapshot_at: null },
  "engine/hpc-slurm/snakemake": {
    mode: "path",
    text: "",
    path: "/shared/demo-lab/smk/hpc-profile/config.yaml",
    snapshot_sha: "3f2a91c07e4b81d059c07e43f2a91b81d059c07e43f2a91b81d059c07e43f2a9",
    snapshot_at: "2026-12-01T16:42:00Z",
  },
  "run/rnaseq/hpc-slurm": {
    variants: [
      { name: "default", label: "Standard references", text: "process {\n    withLabel: 'process_high' { memory = 64.GB }\n}\n", default: true },
      { name: "large-references", label: "Large references", text: RNASEQ_LARGE, default: false },
    ],
  },
  "rules/hpc-slurm/nextflow": {
    rules: [
      demoRule("parallel-jobs", "Parallel jobs", "executor.queueSize", "locked", { value: 100 }),
      demoRule("submit-rate", "Submit rate", "executor.submitRateLimit", "locked", { value: "10/1s" }),
      demoRule("partition", "Partition", "process.queue", "bounded", { allowed: ["standard", "bigmem"] }),
      demoRule("memory", "Memory per task", "process.memory", "free"),
      demoRule("time", "Time per task", "process.time", "free"),
      demoRule("sbatch-options", "sbatch options", "process.clusterOptions", "free"),
    ],
  },
};
const layerRounds: Record<string, number> = {};
const EMPTY_LAYER: Record<string, Record<string, unknown>> = {
  engine: { mode: "text", text: "", path: null, snapshot_sha: null, snapshot_at: null },
  run: { variants: [{ name: "default", label: null, text: "", default: true }] },
  rules: { rules: [] },
};

/** `GET` and `PUT` of the three stored layers; null for any other path. */
function layerAnswer(path: string, q: URLSearchParams, method: string, body?: string): Response | null {
  const engine = /^\/computes\/([^/]+)\/(engine-settings|rules)\/(nextflow|snakemake)$/.exec(path);
  const run = /^\/catalog\/([^/]+)\/run-settings$/.exec(path);
  if (!engine && !run) return null;
  const key = engine ? `${engine[2] === "rules" ? "rules" : "engine"}/${engine[1]}/${engine[3]}` : `run/${run![1]}/${q.get("compute") ?? ""}`;
  const kind = key.split("/")[0];
  if (method === "PUT") {
    LAYERS[key] = JSON.parse(body ?? "{}");
    layerRounds[key] = (layerRounds[key] ?? 1) + 1;
  }
  return json(200, { ...(LAYERS[key] ?? EMPTY_LAYER[kind]), etag: `"${key}-${layerRounds[key] ?? 1}"` });
}

/** Two open gates of a Landsat time series (not an omics example, ui-canon §3), for the Review pages. */
const SCENES = [81, 12, 9, 4, 18, 22, 27, 3, 15];
function demoGates() {
  const one = (id: string, title: string, name: string, workflow: string, engine: string, mine: boolean, minutes: number) => ({
    id,
    key: "scene-quality",
    title,
    state: "open",
    opened_at: new Date(Date.now() - minutes * 60_000).toISOString(),
    run: { id: SMK, name, state: "awaiting_review", engine, workflow },
    stage: { id: "mask", name: "Cloud mask" },
    summary: { pass: 1, warn: 0, fail: 1 },
    checks: [
      { id: "cloud_cover", source: "table:scenes.tsv#scene:cloud", min: null, max: 30, severity: "block", status: "fail", items: 9, passed: 8, failed: 1, unread: 0, worst: 81, message: null },
      { id: "valid_pixels", source: "table:scenes.tsv#scene:valid", min: 80, max: null, severity: "warn", status: "pass", items: 9, passed: 9, failed: 0, unread: 0, worst: 88, message: null },
    ],
    notes: [],
    decider: { id: "usr_a", name: "Anna Ruiz" },
    can_decide: mine,
    resolution: null,
    position: 2,
    stages: 4,
    next_stages: ["Zonal statistics", "Trend"],
    etag: `"${id}"`,
  });
  return [
    one("gate_1", "Are the scenes clear enough?", "landsat-ndvi-1987", "ndvi-timeseries", "nextflow", true, 134),
    one("gate_2", "Is the model fit good?", "sst-forecast-1998", "sst-forecast", "snakemake", false, 38),
  ];
}

function gateAnswer(path: string, q: URLSearchParams): Response | null {
  const m = /^\/gates(?:\/([^/]+)(\/checks)?)?$/.exec(path);
  if (!m) return null;
  const gates = EMPTY ? [] : demoGates();
  if (!m[1]) {
    const items = q.get("state") === "decided" ? [] : gates;
    return json(200, { items, total: items.length });
  }
  const gate = gates.find((g) => g.id === m[1]);
  if (!gate) return missing("This gate");
  if (!m[2]) return json(200, gate);
  const items = SCENES.map((value, i) => ({ check_key: "cloud_cover", item_key: `LT05_0${614 + i * 16}`, value, verdict: value > 30 ? "fail" : "pass", severity: "block", file: "scenes.tsv", message: null }));
  return json(200, { items, total: items.length });
}

/** Answers one request of the app, by path; the demo has no writes but the config preview, which only reads. */
export function answer(url: URL, method = "GET", body?: string): Response {
  const path = decodeURIComponent(url.pathname.slice(API.length));
  const q = url.searchParams;
  const admin = ADMIN_DEMO ? adminAnswer(path) : null;
  if (admin) return admin;
  if (path === "/launch:config-preview" && method === "POST") {
    const asked = JSON.parse(body ?? "{}");
    const profile = PROFILES.find((p) => p.name === asked.execution_profile);
    const compute = COMPUTES.find((c) => c.name === profile?.compute);
    return json(200, configPreview(asked, (compute?.label as string | null) ?? compute?.name ?? "this compute"));
  }
  if ((path === "/config:format" || path === "/config:lint") && method === "POST") {
    const asked = JSON.parse(body ?? "{}");
    return json(200, path === "/config:format" ? formatText(asked.engine, asked.text ?? "") : lintText(asked.text ?? ""));
  }
  const gate = method === "GET" ? gateAnswer(path, q) : null;
  if (gate) return gate;
  const layer = layerAnswer(path, q, method, body);
  if (layer) return layer;
  const account = accountAnswer(path, method, body);
  if (account) return account;
  if (method !== "GET") return json(403, { type: "/problems/forbidden", title: "Read-only demo", detail: "This demo does not launch, stop or change runs." });
  if (path === "/performance:summary") return json(200, demoSummary(histories(), q));
  if (path === "/performance/attempts") return json(200, demoAttempts(histories(), q));
  if (path === "/performance/facets") return json(200, demoFacets(histories(), q));
  if (path === "/version") return json(200, { version: "0.0.2-demo", node: "login1", runs_root: "/scratch/demo/spectio-runs", account: "demo", executor: "slurm" });
  if (path === "/cluster/facts") return json(200, clusterFacts());
  // one user: the server's own checks say the free space of the runs folder's disk
  if (path === "/admin/health") return json(200, { checks: [{ id: "runs-disk", name: "Runs directory", state: "ok", summary: "1.4 TiB free of 2.0 TiB.", action: null, checked_at: new Date().toISOString() }] });
  if (path === "/features") return json(200, { features: ["graph_view"] });
  if (path === "/paths") return demoPath(q.get("path") ?? "");
  if (path === "/catalog") return json(200, { items: EMPTY ? [] : CATALOG, file: { path: "~/.spectio/catalog.toml", state: "ok", detail: null } });
  const entryOf = path.match(/^\/catalog\/([^/]+)$/);
  if (entryOf) {
    const found = CATALOG.find((e) => e.name === entryOf[1]);
    return found ? json(200, found) : missing("This entry");
  }
  if (path === "/computes") return json(200, { items: COMPUTES, file: { path: "~/.spectio/computes.toml", state: "ok", detail: null } });
  const one = path.match(/^\/(computes|execution-profiles)\/([^/]+)$/);
  if (one) {
    const found = (one[1] === "computes" ? COMPUTES : PROFILES).find((i) => i.name === one[2]);
    return found ? json(200, found) : missing("This item");
  }
  if (path === "/execution-profiles") return json(200, { items: PROFILES, default: "standard", file: { path: "~/.spectio/execution-profiles.toml", state: "ok", detail: null } });
  if (path === "/workflows:revisions") {
    const found = revisionsOf(q.get("location") ?? "");
    return found ? json(200, found) : json(422, { type: "/problems/validation-failed", title: "Validation failed", status: 422, errors: [{ field: "location", message: "a local directory has no Git tags or branches" }] });
  }
  if (path === "/workflows:inspect") return json(200, inspected(q.get("location") ?? "", q.get("revision")));
  if (path === "/me/notifications") return json(200, { items: [], unread: 0, read_up_to: null });
  if (path === "/workflows:source") {
    const block = sourceOf(q.get("name") ?? "");
    return block ? json(200, block) : missing("This step's code");
  }
  if (path === "/runs:activity") {
    const days: Record<string, Record<string, number | string>> = {};
    for (const r of EMPTY ? [] : [LIVE, DONE, SMK, ...Object.keys(EARLIER)].map(runOf)) {
      const day = String(r!.created_at).slice(0, 10);
      const d = (days[day] ??= { day, succeeded: 0, failed: 0, cancelled: 0, active: 0, tasks_done: 0 });
      const kind = ["succeeded", "failed", "cancelled"].includes(String(r!.state)) ? String(r!.state) : "active";
      d[kind] = Number(d[kind]) + 1;
      d.tasks_done = Number(d.tasks_done) + (r!.summary as { tasks: { done: number } }).tasks.done;
    }
    return json(200, { days: Object.values(days) });
  }
  if (path === "/runs:summary") {
    const by = q.get("group_by") ?? "state";
    const groups: Record<string, number> = {};
    for (const r of EMPTY ? [] : [LIVE, DONE, SMK, ...Object.keys(EARLIER)].map(runOf)) {
      const key = by === "state" ? r!.state : by === "engine" ? (r!.workflow as { engine?: string }).engine : null;
      if (key) groups[String(key)] = (groups[String(key)] ?? 0) + 1;
    }
    return json(200, { groups: Object.entries(groups).map(([key, count]) => ({ key, count })) });
  }
  if (path === "/runs") {
    const states = q.get("state")?.split(",");
    const engine = q.get("engine");
    const text = q.get("q")?.toLowerCase();
    const items = (EMPTY ? [] : [LIVE, DONE, SMK, ...Object.keys(EARLIER)].map(runOf)).filter(
      (r) =>
        (!states || states.includes(String(r!.state))) &&
        (!engine || (r!.workflow as { engine?: string }).engine === engine) &&
        (!text || String(r!.name).toLowerCase().includes(text)),
    );
    return json(200, { items, next: null, total: items.length });
  }
  const work = /^\/tasks\/[^/]+\/attempts\/\d+\/workdir\/(stat|text|raw)\/(.+)$/.exec(path);
  if (work) return fileReply(work[1], work[2], "/scratch/demo/spectio-runs/work/ab/cdef");
  const m = /^\/runs\/([^/]+)(\/.*)?$/.exec(path);
  if (!m) return missing(path);
  const [, id, rest = ""] = m;
  const detail = detailOf(id);
  if (!detail) return missing("This run");
  if (rest === "") return json(200, detail);
  if (rest === "/graph") return json(200, graphFor(id));
  if (rest === "/stages") return json(200, { items: [] });
  if (rest === "/performance") return json(200, demoPerformance(id, performanceJobs(id), q));
  if (rest === "/tasks") return json(200, { items: sortedTasks(id, q.get("process"), q.get("state"), q.get("sort")), next: null });
  if (rest === "/processes" && TARGET_JOBS[id]) return json(200, { items: TARGET_JOBS[id].items });
  if (rest === "/processes") {
    // a demo run without a graph (the earlier Launchpad runs) has no processes to list
    const nodes = graphFor(id)?.nodes ?? [];
    return json(200, {
      items: nodes.map((n) => ({ process: n.id, stage_id: n.stage_id, counts: n.counts ?? {}, retries: n.retries ?? 0, status: n.status, pipeline_order: n.pipeline_order })),
    });
  }
  const out = /^\/processes\/(.+)\/outputs$/.exec(rest);
  if (out) return json(200, { items: outputsOf(id, out[1]) });
  const head = /^\/processes\/(.+)\/outputs:head$/.exec(rest);
  if (head) {
    const p = q.get("path") ?? "";
    if (!outputsOf(id, head[1]).some((o) => o.path === p)) return missing("This file");
    const text = contentOf(p);
    return text === null ? json(422, { type: "/problems/not-text", title: "Not text", detail: "a binary file has no head to show" }) : json(200, { text: text.split("\n").slice(0, 40).join("\n"), more: true, gzip: /\.gz$/.test(p) });
  }
  if (rest === "/results" && !q.get("path")) return json(200, DEMO_RESULTS);
  const res = /^\/results\/(stat|text|raw)\/(.+)$/.exec(rest);
  if (res) return fileReply(res[1], res[2], "/scratch/demo/results");
  return missing(path);
}

/** A file of the results or of a work directory: its stat, or its made-up content. */
function fileReply(how: string, p: string, root: string): Response {
  const name = p.split("/").pop()!;
  if (how === "stat") return json(200, { root, path: p, name, type: "file", size: sizeOf(p), mtime: "2026-11-10T10:30:00Z" });
  const text = contentOf(p);
  if (text === null) return missing("This file's content");
  return new Response(text, { status: 200, headers: { "content-type": how === "raw" && p.endsWith(".svg") ? "image/svg+xml" : "text/plain; charset=utf-8" } });
}

type Handler = (event: MessageEvent) => void;
const sources = new Set<DemoEventSource>();

/** The live stream: one frame per tick for the live run, as `spectio.run.delta`. */
export class DemoEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  readyState = DemoEventSource.CONNECTING;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private handlers = new Map<string, Handler>();
  constructor(readonly url: string) {
    sources.add(this);
    setTimeout(() => {
      this.readyState = DemoEventSource.OPEN;
      this.onopen?.();
    }, 50);
  }
  addEventListener(type: string, handler: Handler) {
    this.handlers.set(type, handler);
  }
  close() {
    this.readyState = DemoEventSource.CLOSED;
    sources.delete(this);
  }
  emit(runId: string) {
    this.handlers.get("spectio.run.delta")?.(new MessageEvent("spectio.run.delta", { data: JSON.stringify({ run_id: runId }) }));
  }
}

/** Advances the live run by one real second and tells the open streams. */
export function tick(): void {
  if (state.paused || finished(state.live)) return;
  advance(state.live, SPEED);
  sources.forEach((s) => s.emit(LIVE));
}

/** Installs the demo server in place of the network. */
export function install(): void {
  reset();
  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (!url.pathname.startsWith(API)) return real(input, init);
    return answer(url, init?.method ?? (input instanceof Request ? input.method : "GET"), typeof init?.body === "string" ? init.body : undefined);
  };
  (window as unknown as { EventSource: unknown }).EventSource = DemoEventSource;
  setInterval(tick, 1000);
}

// --- The Snakemake run: a finished rule graph, a checkpoint, temporary files, one failed job ---

const SMK_SAMPLES = ["A", "B", "C", "D"];
const REGIONS = ["chr1", "chr2"];
interface Rule {
  id: string;
  file: string;
  /** The jobs' wildcards, sorted by name as the server keys them. */
  jobs: string[];
  seconds: number;
  kind?: "checkpoint";
  temp?: boolean;
  outputs: (key: string) => string[];
  input: string;
  shell: string;
}
const perSample = SMK_SAMPLES.map((x) => `sample=${x}`);
/** The sequencing cell of each sample: call_variants carries three wildcards, as MosaiCatcher's rules do. */
const CELL: Record<string, string> = { A: "PE20490", B: "PE20491", C: "PE20492", D: "PE20493" };
const val = (key: string, name: string) => new RegExp(`(?:^|, )${name}=([^,]+)`).exec(key)?.[1] ?? "";
const RULES: Rule[] = [
  { id: "fastp", file: "rules/qc.smk", jobs: perSample, seconds: 120, outputs: (k) => [`trimmed/${val(k, "sample")}.R1.fq.gz`], input: 'expand("reads/{sample}.R{r}.fq.gz", r=[1, 2])', shell: "fastp -i {input[0]} -I {input[1]} -o {output} --json {log}" },
  { id: "fastqc", file: "rules/qc.smk", jobs: perSample, seconds: 60, outputs: (k) => [`qc/fastqc/${val(k, "sample")}_fastqc.html`], input: '"reads/{sample}.R1.fq.gz"', shell: "fastqc {input} -o qc/fastqc" },
  { id: "bwa_map", file: "rules/mapping.smk", jobs: perSample, seconds: 600, temp: true, outputs: (k) => [`mapped/${val(k, "sample")}.bam`], input: '"trimmed/{sample}.R1.fq.gz"', shell: "bwa mem -t {threads} {params.ref} {input} | samtools view -b - > {output}" },
  { id: "samtools_sort", file: "rules/mapping.smk", jobs: perSample, seconds: 180, outputs: (k) => [`sorted/${val(k, "sample")}.bam`], input: '"mapped/{sample}.bam"', shell: "samtools sort -o {output} {input}" },
  { id: "samtools_index", file: "rules/mapping.smk", jobs: perSample, seconds: 40, outputs: (k) => [`sorted/${val(k, "sample")}.bam.bai`], input: '"sorted/{sample}.bam"', shell: "samtools index {input}" },
  { id: "split_regions", file: "rules/calling.smk", jobs: [""], seconds: 30, kind: "checkpoint", outputs: () => ["regions/"], input: "config[\"ref\"] + \".fai\"", shell: "split_regions.py {input} {output}" },
  { id: "call_variants", file: "rules/calling.smk", jobs: perSample.flatMap((sm) => REGIONS.map((r) => `cell=${CELL[sm.slice("sample=".length)]}, chrom=${r}, ${sm}`)), seconds: 420, outputs: (k) => [`calls/${val(k, "sample")}.${val(k, "chrom")}.vcf.gz`], input: 'bam="sorted/{sample}.bam", chrom="regions/{chrom}.bed"', shell: "bcftools mpileup -R {input.chrom} {input.bam} | bcftools call -mv -Oz -o {output}" },
  { id: "merge_vcfs", file: "rules/calling.smk", jobs: [""], seconds: 90, outputs: () => ["calls/all.vcf.gz"], input: "aggregate_calls", shell: "bcftools concat -Oz -o {output} {input}" },
  { id: "plot_quals", file: "rules/calling.smk", jobs: [""], seconds: 20, outputs: () => ["plots/quals.svg"], input: '"calls/all.vcf.gz"', shell: "plot-quals.py {input} {output}" },
  { id: "multiqc", file: "rules/qc.smk", jobs: [""], seconds: 50, outputs: () => ["qc/multiqc_report.html"], input: 'expand("qc/fastqc/{sample}_fastqc.html", sample=SAMPLES)', shell: "multiqc qc -o qc" },
];
const FAILED_JOB = "cell=PE20492, chrom=chr2, sample=C";
/** Rules after the failed job never ran. */
const BLOCKED = new Set(["merge_vcfs", "plot_quals"]);

interface SmkJob {
  id: string;
  rule: Rule;
  key: string;
  state: "succeeded" | "failed" | "not_scheduled";
}
let n = 0;
const SMK_JOBS: SmkJob[] = RULES.flatMap((r) =>
  r.jobs.map((key) => ({
    id: `tsk_s${String(++n).padStart(3, "0")}`,
    rule: r,
    key,
    state: BLOCKED.has(r.id) ? ("not_scheduled" as const) : r.id === "call_variants" && key === FAILED_JOB ? ("failed" as const) : ("succeeded" as const),
  })),
);

const SMK_FAILED_ID = SMK_JOBS.find((j) => j.state === "failed")!.id;
const SMK_FAILURES = [
  {
    task_id: SMK_FAILED_ID,
    process: "call_variants",
    tag: FAILED_JOB,
    attempt_n: 1,
    native_id: null,
    exit_code: 1,
    message: "Error in rule call_variants: bcftools mpileup failed on sample C, chrom chr2 (exit 1)",
    log_tail: ["[mpileup] 1 samples in 1 input files", "[mpileup] maximum number of reads per input file set to -d 250", "Failed to read from sorted/C.bam: truncated file", "[E::bgzf_read] Read block operation failed with error 4 after 0 of 4 bytes", "Error in rule call_variants: shell command failed with exit status 1"].join("\n"),
    scheduler: { state: null, reason: null, state_source: null, max_rss_bytes: 3 * 2 ** 30, req_mem_bytes: 8 * 2 ** 30, elapsed_s: 1320, time_limit_s: null, usage_source: "trace" as const, accounting: "unavailable" as const },
    work_dir: "/scratch/demo/spectio-runs/variant-calling-batch3/launch",
  },
];

const SMK_STAGES: Record<string, string> = { qc: "rules/qc.smk", mapping: "rules/mapping.smk", calling: "rules/calling.smk" };

function smkNode(r: Rule, i: number) {
  const jobs = SMK_JOBS.filter((j) => j.rule === r);
  const counts: Record<string, number> = {};
  for (const j of jobs) counts[j.state] = (counts[j.state] ?? 0) + 1;
  const failed = counts.failed ?? 0;
  const status = BLOCKED.has(r.id) ? "not_needed" : failed ? "failed" : "done";
  return {
    id: r.id,
    name: r.id,
    kind: r.kind ?? ("rule" as const),
    stage_id: r.file.replace("rules/", "").replace(".smk", ""),
    subworkflow: null,
    source: { file: `workflow/${r.file}`, line: null },
    condition: null,
    params: r.id === "bwa_map" || r.id === "call_variants" ? ["ref"] : r.id === "fastp" ? ["samples"] : [],
    status: status as "done" | "failed" | "not_needed",
    counts: BLOCKED.has(r.id) ? {} : counts,
    retries: 0,
    pipeline_order: i,
    temp: r.temp ?? false,
    metrics: BLOCKED.has(r.id) ? {} : { duration_s: r.seconds * (r.jobs.length > 4 ? 2 : 1), cpu_mean: 0.4 + (r.seconds % 7) / 12, mem_max: 0.3 + (r.seconds % 5) / 8, failed },
  };
}

const SMK_GRAPH: GraphDocument = {
  version: 1,
  engine: "snakemake",
  producer: "smk-rulegraph",
  complete: true,
  groups: Object.entries(SMK_STAGES).map(([id, name]) => ({ id: `stage:${id}`, kind: "stage" as const, name, parent: null, condition: null })),
  nodes: [...RULES.map(smkNode), { ...smkNode({ ...RULES[8], id: "all", file: "Snakefile", jobs: [""] }, RULES.length), stage_id: null, counts: {}, metrics: {} }],
  edges: [
    ["fastp", "bwa_map"],
    ["fastp", "multiqc"],
    ["fastqc", "multiqc"],
    ["bwa_map", "samtools_sort"],
    ["samtools_sort", "samtools_index"],
    ["samtools_sort", "multiqc"],
    ["samtools_index", "call_variants"],
    ["split_regions", "call_variants"],
    ["call_variants", "merge_vcfs"],
    ["merge_vcfs", "plot_quals"],
    ["merge_vcfs", "all"],
    ["plot_quals", "all"],
    ["multiqc", "all"],
  ].map(([source, target]) => ({ source, target })),
};

function smkTasks(process: string | null, wanted: string | null) {
  return SMK_JOBS.filter((j) => !process || j.rule.id === process)
    .filter((j) => !wanted || wanted.split(",").includes(j.state))
    .map((j) => ({
      id: j.id,
      process: j.rule.id,
      tag: j.key || null,
      wildcards: j.key ? Object.fromEntries(j.key.split(", ").map((pair) => pair.split("=") as [string, string])) : null,
      name: j.key ? `${j.rule.id} (${j.key})` : j.rule.id,
      state: j.state,
      stage_id: j.rule.file.replace("rules/", "").replace(".smk", ""),
      attempt_n: j.state === "not_scheduled" ? null : 1,
      resources: j.state === "not_scheduled" ? NO_RESOURCES : resources(j.id, j.rule.seconds * slow(j.key), 4),
      efficiency: j.state === "succeeded" ? efficiencyOf(j.id, j.rule.seconds * slow(j.key)) : undefined,
      slurm: null,
    }));
}

function smkOutputs(process: string) {
  return SMK_JOBS.filter((j) => j.rule.id === process && j.state === "succeeded").flatMap((j) =>
    j.rule.outputs(j.key).map((path) => ({ path, task_id: j.id, attempt_n: 1, state: j.rule.temp ? "removed" : "present", temp: !!j.rule.temp, root: "launch", size: j.rule.temp ? null : sizeOf(path) })),
  );
}

/** One sample per run takes three times as long, so the Jobs level shows an outlier. */
const slow = (key: string | null | undefined) => (key && /\b(WT_REP2|sample=C)\b/.test(key) ? 3 : 1);

/** Made-up resources for a demo job, stable for its id. */
function resources(id: string, seconds: number, cpus: number) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { cpus, memory_bytes: 8 * 2 ** 30, time_s: null, realtime_s: Math.round(seconds * (0.8 + (h % 40) / 100)), cpu_percent: 60 + (h % 35), peak_rss_bytes: (2 + (h % 50) / 10) * 2 ** 30, source: "trace" as const };
}

/** `GET /workflows:source`: made-up code for a demo step, in the engine's syntax. */
function sourceOf(name: string) {
  const r = RULES.find((x) => x.id === name);
  if (r) {
    const code = [
      `${r.kind ?? "rule"} ${r.id}:`,
      `    input:`,
      `        ${r.input}`,
      `    output:`,
      `        ${r.temp ? `temp("${r.outputs("sample={sample}")[0].replace("{sample}", "{sample}")}")` : `"${r.outputs("sample={sample}, chrom={chrom}")[0]}"`}`,
      `    log:`,
      `        "logs/${r.id}/{sample}.log"`,
      `    threads: 4`,
      `    conda:`,
      `        "../envs/${r.id.split("_")[0]}.yaml"`,
      `    shell:`,
      `        "${r.shell}"`,
    ].join("\n");
    return { file: `workflow/${r.file}`, line: 3 + RULES.filter((x) => x.file === r.file).indexOf(r) * 14, code, truncated: false };
  }
  const step = STEPS.find((x) => x.id.split(":").at(-1) === name.split(":").at(-1));
  if (!step) return null;
  const proc = step.id.split(":").at(-1)!;
  const tool = proc.split("_")[0].toLowerCase();
  const code = [
    `process ${proc} {`,
    `    tag "$meta.id"`,
    `    label 'process_${step.cpu > 0.8 ? "high" : "medium"}'`,
    ``,
    `    conda "\${moduleDir}/environment.yml"`,
    `    container "community.wave.seqera.io/library/${tool}:latest"`,
    ``,
    `    input:`,
    step.perSample ? `    tuple val(meta), path(reads)` : `    path(inputs)`,
    ``,
    `    output:`,
    ...step.outputs.map((o) => `    path "${o.split("/").at(-1)!.replace("{s}", "${meta.id}")}", emit: ${o.split(".").at(-1)}`),
    `    path "versions.yml", emit: versions`,
    ``,
    ...(step.params.length ? [`    when:`, `    ${step.params.find((p) => p.startsWith("skip_")) ? `!params.${step.params.find((p) => p.startsWith("skip_"))}` : "task.ext.when == null || task.ext.when"}`, ``] : []),
    `    script:`,
    `    def args = task.ext.args ?: ''`,
    `    """`,
    `    ${tool} \\`,
    `        $args \\`,
    ...step.params.filter((p) => !p.startsWith("skip_")).map((p) => `        --${p.replace(/_/g, "-")} \${params.${p}} \\`),
    `        --threads $task.cpus`,
    `    """`,
    `}`,
  ].join("\n");
  return { file: step.file, line: 1, code, truncated: false };
}

const SMK_RUN = {
  id: SMK,
  name: "variant-calling-batch3",
  state: "failed",
  origin: "cli-observed",
  created_at: "2026-11-10T14:00:00Z",
  started_at: "2026-11-10T14:00:04Z",
  ended_at: "2026-11-10T14:23:10Z",
  workflow: { engine: "snakemake", engine_version: "9.27.1", location: "/shared/demo-lab/pipelines/variant-calling", name: "variant-calling", version: null },
  profiles: [],
  failure: { class: "tool_error", message: "Error in rule call_variants: bcftools mpileup failed on sample C, chrom chr2 (exit 1)", task_id: SMK_FAILED_ID, attempt_n: 1 },
  head: { session: null, node: "login1", alive: false, exit_code: 1, checked: true },
  task_counts: { succeeded: SMK_JOBS.filter((j) => j.state === "succeeded").length, failed: 1, not_scheduled: 2 },
  summary: { tasks: { done: SMK_JOBS.filter((j) => j.state === "succeeded").length, total: SMK_JOBS.length, failed: 1, cached: 0 }, last_failure: null, stage_mode: "quarters" },
};

/** A demo file's size, stable for its path: reads and alignments are large, reports small. */
function sizeOf(path: string): number {
  let h = 0;
  for (const c of path) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const base = /\.(bam|cram)$/.test(path) ? 2.1e9 : /\.(fq|fastq)\.gz$/.test(path) ? 8.4e8 : /\.vcf\.gz$/.test(path) ? 3.2e6 : /\.(svg|html)$/.test(path) ? 1.8e5 : 4.2e4;
  return Math.round(base * (0.6 + (h % 80) / 100));
}

/** Made-up content for the first lines and the preview, by kind; null for binary files. */
function contentOf(path: string): string | null {
  const sample = /([A-Z]+\d+|S\d+)/.exec(path.split("/").pop() ?? "")?.[1] ?? "S1";
  if (/\.(fq|fastq)(\.gz)?$/.test(path))
    return Array.from({ length: 12 }, (_, i) => `@${sample}.${i + 1} 1:N:0:ACGTAC\nGATTACAGATTACACCGTAGGCTAACGGTTACAGGATTACCA\n+\nIIIIIIIIIHHHHHGGGGGFFFFEEEEDDDCCCBBBAAA@@\n`).join("").trimEnd();
  if (/\.vcf(\.gz)?$/.test(path))
    return ["##fileformat=VCFv4.2", "##source=bcftools", `#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\t${sample}`, ...Array.from({ length: 20 }, (_, i) => `chr1\t${10234 + i * 917}\t.\tA\tG\t${(40 + i * 3.1).toFixed(1)}\tPASS\tDP=${30 + i}\tGT\t0/1`)].join("\n");
  if (/\.(bed)$/.test(path)) return Array.from({ length: 20 }, (_, i) => `chr${1 + (i % 3)}\t${i * 10000}\t${i * 10000 + 5000}\tgene_${i}`).join("\n");
  if (/\.(tsv|tab|sf)$/.test(path) || /quant/.test(path)) return ["Name\tLength\tTPM\tNumReads", ...Array.from({ length: 20 }, (_, i) => `ENST0000${4000 + i}\t${1200 + i * 37}\t${(i * 1.7).toFixed(2)}\t${i * 113}`)].join("\n");
  if (/\.json$/.test(path)) return JSON.stringify({ sample, reads: 1204331, passed: 1180022, gc: 0.48 }, null, 2);
  if (/\.svg$/.test(path))
    return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160"><rect width="320" height="160" fill="#f8f9fa"/>${Array.from({ length: 16 }, (_, i) => `<rect x="${12 + i * 19}" y="${150 - (20 + ((i * 37) % 110))}" width="14" height="${20 + ((i * 37) % 110)}" fill="#4c6ef5"/>`).join("")}</svg>`;
  if (/\.(fa|fasta|txt|log)$/.test(path)) return `>chr1\n${"ACGT".repeat(30)}\n${"GGCA".repeat(30)}`;
  return null;
}

/** Made-up efficiency for a demo job, stable for its id (peak memory over the 8 GiB asked). */
function efficiencyOf(id: string, seconds: number) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const peak = (2 + (h % 50) / 10) * 2 ** 30;
  return { cpu: (60 + (h % 35)) / 100 / 1.2, mem: peak / (8 * 2 ** 30), elapsed_s: Math.round(seconds * (0.8 + (h % 40) / 100)), peak_rss_bytes: peak, state: "available", source: "trace", reason: null };
}

/** The results root of a demo run: the counts the pipeline page's outputs card reads. */
const DEMO_RESULTS = {
  root: "/scratch/demo/results",
  path: "",
  exists: true,
  truncated: false,
  entries: [],
  reports: [{ path: "multiqc/star_salmon/multiqc_report.html", title: "MultiQC report", group: null, size: 4_300_000, mtime: "2026-11-10T10:30:00Z" }],
  summary: {
    files: 1284,
    size: 212 * 1024 ** 3,
    mtime: "2026-11-10T10:30:00Z",
    partial: false,
    types: [{ type: "bam", files: 96 }, { type: "bai", files: 96 }, { type: "tsv", files: 312 }, { type: "html", files: 52 }],
    folders: [
      { name: "star_salmon/", files: 1102, size: 208 * 1024 ** 3, mtime: null, types: [], first: [] },
      { name: "fastqc/", files: 96, size: 410 * 1024 ** 2, mtime: null, types: [], first: [] },
      { name: "multiqc/", files: 54, size: 61 * 1024 ** 2, mtime: null, types: [], first: [] },
    ],
  },
};

// Browse for a path parameter (next-wave T4): a small tree of the demo runner's folders.
const DEMO_HOME = "/scratch/demo";
const DEMO_TREE: Record<string, [string, "dir" | "file", number?][]> = {
  [DEMO_HOME]: [["fastq", "dir"], ["references", "dir"], ["samplesheet.csv", "file", 412], ["notes.txt", "file", 96]],
  [`${DEMO_HOME}/fastq`]: ["S01", "S02", "S03", "S04"].flatMap((s) => [[`${s}_R1.fastq.gz`, "file", 1.2e9], [`${s}_R2.fastq.gz`, "file", 1.3e9]] as [string, "file", number][]),
  [`${DEMO_HOME}/references`]: [["genome.fa", "file", 3.1e9], ["genes.gtf", "file", 1.4e9]],
};

function demoPath(asked: string): Response {
  const path = (asked || DEMO_HOME).replace(/\/+$/, "") || "/";
  const parent = path === DEMO_HOME ? null : path.slice(0, path.lastIndexOf("/"));
  if (!path.startsWith(DEMO_HOME)) return json(403, { type: "/problems/path-outside", title: "Path outside the roots", status: 403, detail: "Outside the folders the runner lists." });
  const base = { path, root: DEMO_HOME, parent, roots: [DEMO_HOME], truncated: false };
  const entries = DEMO_TREE[path];
  if (entries) return json(200, { ...base, type: "dir", size: null, entries: entries.map(([name, type, size]) => ({ name, type, size: size ?? null, mtime: 1765000000 })) });
  const file = parent ? DEMO_TREE[parent]?.find(([name, type]) => type === "file" && `${parent}/${name}` === path) : undefined;
  if (file) return json(200, { ...base, type: "file", size: file[2] ?? null, entries: [] });
  return json(404, { type: "/problems/not-found", title: "Not found", status: 404, detail: "no such file or folder" });
}

import type { Engine, Json, LaunchTemplate, ResumeChanges } from "../api";

// Resume with changes (next-wave T4): what the child changes from the failed run, and what each
// change does to the engine's cache.
// - Nextflow `-resume` reuses a task when its hash is the same: the session, the task's name,
//   container, conda or Spack environment and modules, its inputs, its script, the global
//   variables and `ext` properties the script references, and the bundled scripts it uses
//   (docs.seqera.io/nextflow/cache-and-resume, "Task hash", read 2026-12-08). A changed
//   parameter reruns the tasks whose inputs or script it reaches, and every task downstream of
//   them; resources (cpus, memory, time) are not in the hash, so they keep the cache unless a
//   script reads them.
// - Snakemake reruns a job when one of its rerun triggers fires: code, input, mtime, params,
//   software-env, all on by default (snakemake.readthedocs.io, executing/cli, `--rerun-triggers`);
//   resources are not a trigger.

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The body of `:relaunch` beyond `mode`: the parameters set or taken out, and the resources when
 * they changed (`{}`: none any more). */
export function resumeChanges(template: LaunchTemplate, params: Record<string, unknown>, resources: { cpus?: number; mem_mib?: number; time_min?: number }): ResumeChanges {
  const before = template.params;
  const patch: Record<string, Json | null> = {};
  for (const [key, value] of Object.entries(params)) if (!same(before[key], value)) patch[key] = value as Json;
  for (const key of Object.keys(before)) if (!(key in params)) patch[key] = null;
  const set = (r: { [key: string]: number | null | undefined }) => Object.fromEntries(Object.entries(r).filter((e): e is [string, number] => typeof e[1] === "number"));
  const was = set(template.default_resources ?? {});
  const now = set(resources);
  return {
    ...(Object.keys(patch).length ? { params_patch: patch } : {}),
    ...(!same(was, now) ? { resources: now } : {}),
  };
}

export interface CacheEffect {
  /** What changed, in words: "parameter genome", "resources". */
  what: string;
  keeps: "some" | "all";
  why: string;
}

/** For the Review step: each change, and whether the engine keeps its cache for it. */
export function cacheEffects(engine: Engine, changes: ResumeChanges): CacheEffect[] {
  const found: CacheEffect[] = [];
  for (const [key, value] of Object.entries(changes.params_patch ?? {})) {
    found.push({
      what: `${value === null ? "Removed" : "Changed"} parameter ${key}`,
      keeps: "some",
      why:
        engine === "nextflow"
          ? "Tasks whose inputs or script use it run again, with the tasks after them; the others are reused (the task hash)."
          : "Jobs whose params or input depend on it run again, with the jobs after them; the others are kept (the params and input rerun triggers).",
    });
  }
  if (changes.resources) {
    found.push({
      what: "Changed resources",
      keeps: "all",
      why:
        engine === "nextflow"
          ? "CPUs, memory and time are not in the task hash: finished tasks are reused, unless a script reads them (task.cpus)."
          : "Resources are not a rerun trigger: finished jobs are kept.",
    });
  }
  return found;
}

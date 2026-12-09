// Whether an engine version meets what a pipeline declares (next-wave T4, api §5 inspect's
// `engine_requirement`). Nextflow's `manifest.nextflowVersion` takes `1.2.3` (exactly), `1.2+`
// (1.2 or later within major 1), `>=1.2`, `>=1.2, <=1.5`; a leading `!` makes Nextflow stop
// instead of warning (docs.seqera.io/nextflow/reference/config/manifest, read 2026-12-08). A
// Snakefile's `min_version("8.0")` arrives as `>=8.0` and aborts the run when unmet
// (snakemake.readthedocs.io, "Depend on a Minimum Snakemake Version").

const parts = (v: string): number[] | null => {
  const m = /^(\d+(?:\.\d+)*)/.exec(v.trim());
  return m ? m[1].split(".").map(Number) : null;
};

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function clause(text: string, version: number[]): boolean | null {
  const m = /^\s*(>=|<=|>|<|=)?\s*([0-9][0-9A-Za-z.+_-]*?)(\+)?\s*$/.exec(text);
  if (!m) return null;
  const [, op, raw, plus] = m;
  const want = parts(raw);
  if (!want) return null;
  const c = compare(version, want);
  if (plus) return c >= 0 && version[0] === want[0];
  switch (op) {
    case ">=": return c >= 0;
    case "<=": return c <= 0;
    case ">": return c > 0;
    case "<": return c < 0;
    // exact: the parts written must match (`25.04` matches 25.04.3)
    default: return want.every((n, i) => version[i] === n);
  }
}

export interface Fit {
  /** true: met; false: not met; null: the requirement or the version cannot be read. */
  ok: boolean | null;
  /** The engine stops on a mismatch (a leading `!`, or Snakemake's `min_version`). */
  stops: boolean;
}

export function fits(requirement: string, version: string, engine: "nextflow" | "snakemake"): Fit {
  const strict = requirement.trim().startsWith("!");
  const stops = strict || engine === "snakemake";
  const v = parts(version);
  if (!v) return { ok: null, stops };
  const found = requirement.trim().replace(/^!/, "").split(",").map((c) => clause(c, v));
  if (found.some((r) => r === null)) return { ok: null, stops };
  return { ok: found.every(Boolean), stops };
}

/** The requirement in words (T1 review §7): `!>=25.10.4` does not negate the range — the
 * leading `!` only makes Nextflow stop instead of warning — so `words` speaks the range alone:
 * "25.10.4 or later", "24.10 or later within major 24" (`24.10+`), "1.2 or later and 1.5 or
 * earlier" (`>=1.2, <=1.5`), "1.2.3 exactly"; null for a form `fits` cannot read. */
export function words(requirement: string | null | undefined): string | null {
  if (!requirement) return null;
  const said: string[] = [];
  for (const clause of requirement.trim().replace(/^!/, "").split(",")) {
    const m = /^\s*(>=|<=|>|<)?\s*([0-9][0-9A-Za-z.+_-]*?)(\+)?\s*$/.exec(clause);
    if (!m) return null;
    const [, op, version, plus] = m;
    if (plus) said.push(`${version} or later within major ${version.split(".")[0]}`);
    else if (op === ">=") said.push(`${version} or later`);
    else if (op === "<=") said.push(`${version} or earlier`);
    else if (op === ">") said.push(`later than ${version}`);
    else if (op === "<") said.push(`earlier than ${version}`);
    else said.push(`${version} exactly`);
  }
  return said.join(" and ");
}

/** The warning to show when `version` misses the requirement, else null. */
export function mismatch(requirement: string | null | undefined, version: string | null | undefined, engine: "nextflow" | "snakemake"): string | null {
  if (!requirement || !version) return null;
  const { ok, stops } = fits(requirement, version, engine);
  if (ok !== false) return null;
  const name = engine === "nextflow" ? "Nextflow" : "Snakemake";
  const said = words(requirement) ?? requirement; // T1 review §7: in words, when they read
  return `${name} ${version} does not meet ${said}, which the pipeline declares: ${stops ? `${name} stops before it runs` : `${name} warns and runs anyway`}.`;
}

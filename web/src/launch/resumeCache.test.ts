import { describe, expect, it } from "vitest";
import type { LaunchTemplate } from "../api";
import { cacheEffects, resumeChanges } from "./resumeCache";

const template = {
  params: { input: "/data/a.csv", genome: "GRCh38", gone: 1 },
  default_resources: { cpus: 2, mem_mib: null, time_min: null },
} as unknown as LaunchTemplate;

describe("resumeChanges", () => {
  it("sends only what changed", () => {
    expect(resumeChanges(template, { input: "/data/a.csv", genome: "GRCh38", gone: 1 }, { cpus: 2 })).toEqual({});
    expect(resumeChanges(template, { input: "/data/b.csv", genome: "GRCh38", extra: true }, { cpus: 4 })).toEqual({
      params_patch: { input: "/data/b.csv", extra: true, gone: null },
      resources: { cpus: 4 },
    });
    expect(resumeChanges(template, { input: "/data/a.csv", genome: "GRCh38", gone: 1 }, {})).toEqual({ resources: {} });
  });
});

describe("cacheEffects", () => {
  it("says which changes keep the cache, per engine", () => {
    const changes = { params_patch: { input: "/b", gone: null }, resources: { cpus: 4 } };
    const nf = cacheEffects("nextflow", changes);
    expect(nf.map((e) => [e.what, e.keeps])).toEqual([
      ["Changed parameter input", "some"],
      ["Removed parameter gone", "some"],
      ["Changed resources", "all"],
    ]);
    expect(nf[2].why).toMatch(/not in the task hash/);
    expect(cacheEffects("snakemake", changes)[0].why).toMatch(/rerun triggers/);
    expect(cacheEffects("nextflow", {})).toEqual([]);
  });
});

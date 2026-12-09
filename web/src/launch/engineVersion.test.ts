import { describe, expect, it } from "vitest";
import { fits, mismatch, words } from "./engineVersion";

describe("fits", () => {
  it("reads Nextflow's manifest forms", () => {
    expect(fits("!>=25.10.4", "26.10.4", "nextflow")).toEqual({ ok: true, stops: true });
    expect(fits("!>=25.10.4", "25.04.3", "nextflow")).toEqual({ ok: false, stops: true });
    expect(fits(">=1.2, <=1.5", "1.4.0", "nextflow").ok).toBe(true);
    expect(fits(">=1.2, <=1.5", "1.6", "nextflow").ok).toBe(false);
    expect(fits("1.2+", "1.9.1", "nextflow").ok).toBe(true);
    expect(fits("1.2+", "2.0", "nextflow").ok).toBe(false);
    expect(fits("25.04", "25.04.3", "nextflow").ok).toBe(true);
    expect(fits("25.04.1", "25.04.3", "nextflow")).toEqual({ ok: false, stops: false });
    expect(fits("24.10.0-edge+", "24.10.2", "nextflow").ok).toBe(true);
  });
  it("reads Snakemake's min_version, which stops", () => {
    expect(fits(">=8.0", "9.27.1", "snakemake")).toEqual({ ok: true, stops: true });
    expect(fits(">=9.30", "9.27.1", "snakemake").ok).toBe(false);
  });
  it("says null when it cannot read", () => {
    expect(fits("whatever", "9.1", "snakemake").ok).toBeNull();
    expect(fits(">=1", "dev", "nextflow").ok).toBeNull();
  });
});

describe("words", () => {
  it("speaks the range, not the `!` (T1 review §7)", () => {
    expect(words("!>=25.10.4")).toBe("25.10.4 or later");
    expect(words(">=8.0")).toBe("8.0 or later");
    expect(words("24.10+")).toBe("24.10 or later within major 24");
    expect(words(">=1.2, <=1.5")).toBe("1.2 or later and 1.5 or earlier");
    expect(words(">1.2, <1.5")).toBe("later than 1.2 and earlier than 1.5");
    expect(words("1.2.3")).toBe("1.2.3 exactly");
    expect(words(null)).toBeNull();
    expect(words("whatever")).toBeNull();
  });
});

describe("mismatch", () => {
  it("words a mismatch and nothing else", () => {
    expect(mismatch("!>=25.10.4", "25.04.3", "nextflow")).toBe(
      "Nextflow 25.04.3 does not meet 25.10.4 or later, which the pipeline declares: Nextflow stops before it runs.",
    );
    expect(mismatch(">=25.10", "25.04.3", "nextflow")).toMatch(/warns and runs anyway/);
    expect(mismatch("!>=25.10.4", "26.10.4", "nextflow")).toBeNull();
    expect(mismatch(null, "1", "nextflow")).toBeNull();
  });
});

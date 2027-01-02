// The stages view's layout: groups, links, rows and routes (ui-spec §4.14).
import { expect, test } from "vitest";
import { DOC } from "./fixture";
import { type Box, type Link, type Path, acyclic, columns, cutName, grid, groupLinks, groupTitle, humanName, overview, reduce, stageMap, stepLinks, topGroups } from "./flow";
import type { GraphDocument } from "./types";

/** A generated graph: `n` steps in `groups` stages, each step reading one to three earlier ones. */
function made(n: number, groups: number): GraphDocument {
  const node = (i: number) => ({ id: `s${i}`, name: `STEP_${i}`, kind: "process" as const, stage_id: `g${Math.floor((i * groups) / n)}`, subworkflow: null, source: null, condition: null, params: [] });
  const edges = [];
  for (let i = 1; i < n; i++) for (const back of [1, 5, 13].slice(0, 1 + (i % 3))) if (i - back >= 0) edges.push({ source: `s${i - back}`, target: `s${i}` });
  return {
    version: 1,
    engine: "nextflow",
    producer: "nf-dag",
    complete: true,
    groups: Array.from({ length: groups }, (_, i) => ({ id: `stage:g${i}`, kind: "stage" as const, name: `Stage ${i}`, parent: null, condition: null })),
    nodes: Array.from({ length: n }, (_, i) => node(i)),
    edges,
  };
}

const overlaps = (boxes: Box[]) => boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
const through = (boxes: Box[], paths: Path[]) =>
  paths.flatMap((p) =>
    p.points.slice(1).flatMap(([x1, y1], i) => {
      const [x0, y0] = p.points[i];
      return boxes.filter((b) => Math.max(x0, x1) > b.x + 1 && Math.min(x0, x1) < b.x + b.w - 1 && Math.max(y0, y1) > b.y + 1 && Math.min(y0, y1) < b.y + b.h - 1);
    }),
  );

test("loops are set aside and implied links dropped", () => {
  const edges: Link[] = [["a", "b"], ["b", "c"], ["a", "c"], ["c", "a"]];
  const { edges: kept, back } = acyclic(["a", "b", "c"], edges);
  expect(back).toEqual([["c", "a"]]);
  expect(reduce(kept)).toEqual([["a", "b"], ["b", "c"]]);
});

test("the top groups are the stages, else the subworkflows under the wrapper, else none", () => {
  expect(topGroups(DOC).map((g) => g.name)).toEqual(["QC", "Align", "Other steps"]);
  const bare = { ...DOC, nodes: DOC.nodes.map((n) => ({ ...n, stage_id: null })) };
  expect(topGroups(bare).map((g) => g.full)).toEqual(["QC", "ALIGN", "Other steps"]);
  expect(topGroups({ ...bare, groups: [], nodes: bare.nodes.map((n) => ({ ...n, subworkflow: null })) })).toEqual([]);
});

test("stage names are written for people; a long step name loses its middle", () => {
  expect(humanName("SAMTOOLS_STATS")).toBe("Samtools stats");
  expect(humanName("Compare vcfs")).toBe("Compare vcfs");
  expect(groupTitle("Bedtools genomecov forward + Bedtools genomecov reverse + Bedtools combined")).toBe("Bedtools genomecov forward + 2 more");
  const cut = cutName("ABOTYPERCORE_CLAIR3FILTER", 192);
  expect(cut).toMatch(/^ABOT.*….*FILTER$/);
  expect(cut.length).toBeLessThan("ABOTYPERCORE_CLAIR3FILTER".length);
});

test("links between stages are merged", () => {
  const groups = topGroups(DOC);
  expect(groupLinks(groups, stepLinks(DOC)).edges.sort()).toEqual([["stage:align", "other"], ["stage:qc", "other"]]);
});

test("rows hold at most 4 steps, 3 or 2 when the map is narrower", () => {
  expect([900, 600, 340].map((w) => columns(w).slots)).toEqual([4, 3, 2]);
  const ids = ["root", "a", "b", "c", "d", "e", "f"];
  const { rows } = grid(ids, ids.slice(1).map((i): Link => ["root", i]), 4);
  expect(Math.max(...rows.map((r) => r.length))).toBeLessThanOrEqual(4);
});

test("no box overlaps another and no link crosses one; links out of a stage end on a pill", () => {
  const doc = made(60, 5);
  const groups = topGroups(doc);
  const links = stepLinks(doc);
  const of = new Map(groups.flatMap((g) => g.steps.map((s) => [s, g.id] as const)));
  for (const width of [900, 340])
    for (const g of groups) {
      const map = stageMap(g.steps, of, links, width);
      const boxes = [...map.boxes, ...map.pills];
      expect(overlaps(boxes)).toEqual([]);
      expect(through(boxes, map.paths)).toEqual([]);
    }
  expect(stageMap(groups[1].steps, of, links, 900).pills.map((p) => p.dir).sort()).toContain("from");
  const top = overview(groups, links, 1100)!;
  expect(overlaps(top.boxes)).toEqual([]);
  expect(through(top.boxes, top.paths)).toEqual([]);
});

test("more than 10 stages: no linked overview", () => {
  const doc = made(40, 11);
  expect(overview(topGroups(doc), stepLinks(doc), 1200)).toBeNull();
});

test("steps with no known link are set apart", () => {
  const map = stageMap(["a", "b"], new Map([["a", "x"], ["b", "x"]]), [], 900);
  expect(map.lone).toEqual(["a", "b"]);
  expect(map.boxes).toEqual([]);
});

test("205 steps: the same map every time, in well under a second", () => {
  const doc = made(205, 8);
  const draw = () => {
    const groups = topGroups(doc);
    const links = stepLinks(doc);
    const of = new Map(groups.flatMap((g) => g.steps.map((s) => [s, g.id] as const)));
    return [overview(groups, links, 1100), ...groups.map((g) => stageMap(g.steps, of, links, 820))];
  };
  const from = performance.now();
  const first = draw();
  // 100 ms on a free machine; the margin is for a shared runner
  expect(performance.now() - from).toBeLessThan(600);
  expect(draw()).toEqual(first);
});

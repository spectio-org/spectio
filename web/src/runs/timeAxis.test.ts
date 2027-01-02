import { expect, test } from "vitest";
import type { Process, RunDetail } from "../api";
import { coverSpan, place, runAxis, stepSpan } from "./timeAxis";
import { openByDefault } from "./StageTable";

const at = (minutes: number) => new Date(Date.UTC(2027, 0, 2, 9, minutes)).toISOString();
const epoch = (minutes: number) => Date.parse(at(minutes)) / 1000;
const run = (state: string, ended: number | null = null) => ({ state, started_at: at(0), ended_at: ended === null ? null : at(ended) }) as RunDetail;
const step = (counts: Record<string, number>, from: number | null, to: number | null) =>
  ({ process: "A", counts, first_start: from === null ? null : at(from), last_end: to === null ? null : at(to) }) as unknown as Process;

test("a step's bar runs from its first start to its last end, on the run's axis", () => {
  const ended = run("succeeded", 76);
  const span = stepSpan(step({ succeeded: 2 }, 19, 38), ended, epoch(500))!;
  const axis = runAxis(ended, [span], epoch(500))!;
  expect(place(span, axis)).toEqual({ left: 25, width: 25 });
  expect(axis.ticks.map((t) => t.label)).toEqual(["0", "20 min", "40 min", "1 h"]);
  expect(axis.step).toBeCloseTo((20 / 76) * 100);
});

test("a live run's open step ends now; a time that is not known is no bar", () => {
  expect(stepSpan(step({ running: 1 }, 10, null), run("running"), epoch(30))).toEqual({ from: epoch(10), to: epoch(30) });
  expect(stepSpan(step({ succeeded: 1 }, 10, null), run("running"), epoch(30))).toBeNull();
  expect(stepSpan(step({ running: 1 }, 10, null), run("failed", 20), epoch(30))).toBeNull();
  expect(stepSpan(step({}, null, null), run("running"), epoch(30))).toBeNull();
  expect(stepSpan(step({ cached: 3 }, 10, 40), run("succeeded", 20), epoch(30))).toBeNull();
  // record times trail the engine's: no bar passes the run's end
  expect(stepSpan(step({ succeeded: 1 }, 10, 21), run("succeeded", 20), epoch(30))!.to).toBe(epoch(20));
  expect(runAxis(run("succeeded", 20), [null], epoch(30))).toBeNull();
  expect(coverSpan([null, { from: 3, to: 4 }, { from: 1, to: 2 }])).toEqual({ from: 1, to: 4 });
});

test("the failed stage opens by itself, else the running ones, else the longest", () => {
  const g = (id: string, word: string, long: number) => ({ id, word, span: { from: 0, to: long } });
  expect(openByDefault([g("a", "Succeeded", 9), g("b", "Failed", 1), g("c", "Running", 2)])).toEqual(["b"]);
  expect(openByDefault([g("a", "Succeeded", 9), g("b", "Running", 1), g("c", "Running", 2)])).toEqual(["b", "c"]);
  expect(openByDefault([g("a", "Succeeded", 1), g("b", "Succeeded", 9)])).toEqual(["b"]);
  expect(openByDefault(Array.from({ length: 31 }, (_, i) => g(String(i), "Running", 1)))).toEqual([]);
});

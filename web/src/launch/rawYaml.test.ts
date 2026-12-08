// Raw YAML editing (inputs follow-ups, 2026-12-08): the YAML `toYaml` writes reads back, and
// what it means for the form's values.
import { expect, test } from "vitest";
import { YamlError, readYaml, valuesFromYaml } from "./rawYaml";
import { type Field, toYaml } from "./schemaFields";

const field = (key: string, type: Field["type"], def: unknown): Field => ({ key, path: key.split("."), label: key, type, required: false, default: def, help: null, format: null });

test("what toYaml writes reads back as the same value", () => {
  const value = { samples: "config/samples.tsv", threads: 4, ratio: 0.5, keep: false, none: null, ref: { species: "homo sapiens", build: 112 }, list: ["a", "b c", 3], deep: [{ a: 1 }], "odd key": "yes" };
  expect(readYaml(toYaml(value))).toEqual(value);
});

test("plain YAML a person types: comments, quotes, YAML 1.1 booleans, lists under a key", () => {
  const text = "# my config\nsamples: data/s.tsv  # the table\nflag: yes\nname: 'it''s'\nitems:\n- one\n- two\nempty:\n";
  expect(readYaml(text)).toEqual({ samples: "data/s.tsv", flag: true, name: "it's", items: ["one", "two"], empty: null });
});

test("what cannot be read names its line", () => {
  const cases: [string, number][] = [
    ["a: 1\n\tb: 2\n", 2],
    ["a: 1\nnot a pair\n", 2],
    ["a: [x, y]\n", 1],
    ["a: 1\na: 2\n", 2],
    ["a: &x 1\n", 1],
    ["a:\n  b: 1\n    c: 2\n", 3],
  ];
  for (const [text, line] of cases) {
    try {
      readYaml(text);
      throw new Error(`read: ${text}`);
    } catch (e) {
      expect(e).toBeInstanceOf(YamlError);
      expect((e as YamlError).line).toBe(line);
    }
  }
});

test("only the values that differ from their source go to the form; unknown keys are named", () => {
  const fields = [field("threads", "integer", 4), field("ref.species", "string", "homo sapiens"), field("keep", "boolean", false), field("extra", "json", null)];
  const parsed = readYaml("threads: 8\nref:\n  species: homo sapiens\n  build: 112\nkeep: true\nextra: {\"a\": 1}\nnope: 1\n");
  expect(valuesFromYaml(fields, parsed)).toEqual({ values: { threads: "8", keep: true, extra: '{"a":1}' }, unknown: ["ref.build", "nope"] });
  expect(valuesFromYaml(fields, readYaml("threads: 4\n")).values).toEqual({});
  // null in a field that is not JSON is unset: its source's value stays
  expect(valuesFromYaml(fields, readYaml("threads: null\n")).values).toEqual({});
});

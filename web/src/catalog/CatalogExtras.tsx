import { Button, Textarea, TextInput } from "@mantine/core";
import { useState } from "react";
import type { Inspected, Json, Preset } from "../api";
import { mismatch, words } from "../launch/engineVersion";
import { schemaFields } from "../launch/schemaFields";
import { engineName } from "../runs/stateWord";
import { EngineMark } from "../shell/EngineMark";
import { SectionCard, Tag } from "../shell/ui";

// Two cards of the catalog entry form (next-wave T4; board Proposal-Catalog-L): What Spectio found,
// the pipeline as inspect reads it before it is saved, and Presets, the named Inputs and
// Parameters values Launch applies. Both say what they hold in words, never in a field of science.

/** The pipeline as inspect read it (`GET /workflows:inspect`): engine, parameters, main input,
 * tests, and the engine versions it declares against the pinned or installed one. */
export function FoundCard({
  found,
  reading,
  error,
  onInspect,
  canInspect,
  pinned,
}: {
  found: Inspected | null;
  reading: boolean;
  error: string | null;
  onInspect: () => void;
  /** Why Inspect waits (no location, a repository without a revision), or null. */
  canInspect: string | null;
  /** The entry's pinned engine version, "" for none. */
  pinned: string;
}) {
  const engine = found?.engine ?? null;
  const installed = engine ? (found?.engine_versions[engine] ?? null) : null;
  const params = found ? schemaFields(found.schema).reduce((n, s) => n + s.fields.length, 0) : 0;
  const main = found?.inputs?.main ?? [];
  const tests = found?.tests ?? [];
  const warn = engine ? mismatch(found?.engine_requirement, pinned || installed, engine) : null;
  return (
    <SectionCard
      icon="search"
      section="catalog"
      title="What Spectio found"
      description="Spectio reads the pipeline, without running it, so you see what it takes before you save."
      actions={
        <Button
          variant="default"
          size="xs"
          onClick={() => !canInspect && onInspect()}
          loading={reading}
          aria-disabled={canInspect ? true : undefined}
          data-disabled={canInspect ? true : undefined}
          aria-describedby={canInspect ? "cat-inspect-why" : undefined}
        >
          {found ? "Inspect again" : "Inspect"}
        </Button>
      }
    >
      {canInspect && !found && (
        <p id="cat-inspect-why" className="sp-env-hint">
          {canInspect}
        </p>
      )}
      {error && (
        <p role="alert" className="sp-alert">
          Not read: {error}
        </p>
      )}
      {found && (
        <dl className="sp-cat-found" aria-live="polite">
          <dt>Engine</dt>
          <dd>
            {engine ? (
              <>
                <EngineMark engine={engine} size={18} named /> {engineName(engine)}, from {found.engine_files.join(" and ") || "its entry script"}
              </>
            ) : (
              "Not found: neither main.nf nor a Snakefile at the pipeline's root"
            )}
          </dd>
          <dt>Parameters</dt>
          <dd>{found.schema_source === "none" ? "No schema" : `${params}, from ${found.schema_source === "inferred" ? "the config's values" : found.schema_source}`}</dd>
          <dt>Main input</dt>
          <dd>{main.length ? main.map((m) => `${m.key}${m.label ? `: ${m.label}` : ""}`).join(", ") : "None declared"}</dd>
          <dt>Tests</dt>
          <dd>
            {tests.length
              ? tests.map((t) => t.name).join(", ")
              : found.profiles.includes("test")
                ? "The test profile"
                : "None found"}
          </dd>
          <dt>Engine version</dt>
          <dd>
            {found.engine_requirement
              ? // T1 review §7: in words — `!>=25.10.4` reads as "25.10.4 or later"
                `Declares ${found.engine_requirement_words ?? words(found.engine_requirement) ?? found.engine_requirement}`
              : "Declares none"}
            {installed && `; ${installed} installed`}
          </dd>
        </dl>
      )}
      {warn && (
        <p role="note" className="sp-cat-warn">
          {warn}
        </p>
      )}
    </SectionCard>
  );
}

const KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/;
const PRESET_NAME = /^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,47}$/;
const hasNull = (v: Json): boolean => v === null || (Array.isArray(v) ? v.some(hasNull) : typeof v === "object" ? Object.values(v).some(hasNull) : false);

/** A preset's values as typed (a JSON object), or the reason it is refused (api §5.6, the rules
 * the server checks again). */
export function readValues(text: string): { values: Preset["values"] | null; error: string | null } {
  let found: unknown;
  try {
    found = JSON.parse(text);
  } catch {
    return { values: null, error: "Not JSON: write an object, such as {\"input\": \"/data/sheet.csv\"}" };
  }
  if (!found || typeof found !== "object" || Array.isArray(found)) return { values: null, error: "An object of parameters and their values" };
  const values = found as Preset["values"];
  if (!Object.keys(values).length) return { values: null, error: "Set at least one value" };
  const bad = Object.keys(values).find((k) => !KEY.test(k));
  if (bad !== undefined) return { values: null, error: `${bad} is not a parameter name` };
  if (Object.values(values).some(hasNull)) return { values: null, error: "A value cannot be null: leave the key out" };
  return { values, error: null };
}

interface Editing {
  /** The index edited; -1 for a new preset. */
  at: number;
  name: string;
  description: string;
  text: string;
}

/** The entry's presets as a table, and one edited under it (name, description, values as JSON). */
export function PresetsCard({ presets, onChange }: { presets: Preset[]; onChange: (presets: Preset[]) => void }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [tried, setTried] = useState(false);
  const open = (at: number) => {
    const p = presets[at];
    setTried(false);
    setEditing(p ? { at, name: p.name, description: p.description ?? "", text: JSON.stringify(p.values, null, 2) } : { at: -1, name: "", description: "", text: "{\n  \n}" });
  };
  const { values, error } = editing ? readValues(editing.text) : { values: null, error: null };
  const name = editing?.name.trim() ?? "";
  const nameError = !editing
    ? null
    : !PRESET_NAME.test(name)
      ? "Letters, digits, spaces and '_ . ( ) -', up to 48"
      : presets.some((p, i) => i !== editing.at && p.name.toLowerCase() === name.toLowerCase())
        ? `A preset named ${name} exists`
        : null;
  const keep = () => {
    if (!editing) return;
    if (nameError || error || !values) return setTried(true);
    const preset: Preset = { name, values, ...(editing.description.trim() ? { description: editing.description.trim() } : {}) };
    onChange(editing.at < 0 ? [...presets, preset] : presets.map((p, i) => (i === editing.at ? preset : p)));
    setEditing(null);
  };
  return (
    <SectionCard
      id="cat-presets"
      icon="sliders"
      section="catalog"
      title="Presets"
      description="Named sets of Inputs and Parameters values, such as test data or a lab default. Launch applies one over the pipeline's defaults."
      actions={
        !editing && (
          <Button variant="default" size="xs" onClick={() => open(-1)}>
            Add preset
          </Button>
        )
      }
    >
      {presets.length === 0 && !editing && <p className="sp-env-hint">No preset yet.</p>}
      {presets.length > 0 && (
        <table className="sp-cat-presets">
          <caption className="sp-sr">Presets of this entry</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Description</th>
              <th scope="col">Values</th>
              <th scope="col">
                <span className="sp-sr">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {presets.map((p, i) => (
              <tr key={p.name}>
                <td>{p.name}</td>
                <td>{p.description ?? ""}</td>
                <td>
                  <Tag>{`${Object.keys(p.values).length} ${Object.keys(p.values).length === 1 ? "value" : "values"}`}</Tag> <span className="sp-mono sp-muted">{Object.keys(p.values).slice(0, 4).join(", ")}</span>
                </td>
                <td className="sp-cat-preset-actions">
                  <Button variant="subtle" size="xs" onClick={() => open(i)} aria-label={`Edit preset ${p.name}`}>
                    Edit
                  </Button>
                  <Button variant="subtle" size="xs" color="red" onClick={() => onChange(presets.filter((_, j) => j !== i))} aria-label={`Delete preset ${p.name}`}>
                    Delete
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && (
        <div className="sp-cat-preset-edit" role="group" aria-label={editing.at < 0 ? "New preset" : `Edit preset ${presets[editing.at].name}`}>
          <TextInput
            label="Preset name"
            value={editing.name}
            onChange={(e) => setEditing({ ...editing, name: e.currentTarget.value })}
            error={(tried || editing.name) && nameError}
            data-autofocus
          />
          <TextInput label="Description (optional)" value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.currentTarget.value })} maxLength={200} />
          <Textarea
            label="Values"
            description="A JSON object: each parameter and its value, as Launch sends it."
            inputWrapperOrder={["label", "input", "description", "error"]}
            value={editing.text}
            onChange={(e) => setEditing({ ...editing, text: e.currentTarget.value })}
            error={tried && error}
            autosize
            minRows={4}
            spellCheck={false}
            classNames={{ input: "sp-mono" }}
          />
          <div className="sp-actions">
            <Button size="xs" onClick={keep}>
              Keep preset
            </Button>
            <Button size="xs" variant="default" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <span className="sp-env-hint">Save the entry to keep its presets.</span>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

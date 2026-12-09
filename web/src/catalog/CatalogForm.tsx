import "./catalog.css";
import { Button, Checkbox, NativeSelect, TextInput } from "@mantine/core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ApiError, type CatalogBody, type CatalogItem, type Inspected, type Preset, createCatalogEntry, inspect, listExecutionProfiles, replaceCatalogEntry } from "../api";
import { Icon } from "../icons";
import { EngineCards } from "../launch/EngineCards";
import { words } from "../launch/engineVersion";
import { RevisionPicker } from "../revisions/RevisionPicker";
import { markFor } from "../shell/EngineMark";
import { SectionCard, Tag } from "../shell/ui";
import { FoundCard, PresetsCard } from "./CatalogExtras";
import { type SourceKind, sourceOf } from "./entry";

// The one catalog entry form (ui-spec §4.7.1; mockup Proposal-Launchpad-B): four cards, Source, Engine,
// Defaults and Identity. It is the pages' new and edit,
// and later Save to catalog and the Manage dialog on Launch (FU-P3-87e). It checks how the
// fields are written (api §5.6 owns the rules; the server checks them again), never that the
// pipeline exists. A field's rule shows once it is typed in, a server `422` lands on its field,
// and Save stays focusable with why it waits — as in the Environments form (§4.8.1).

export interface Draft {
  name: string;
  label: string;
  engine: "nextflow" | "snakemake";
  location: string;
  revision: string;
  profile: string;
  params_file: string;
  /** The execution profiles the pipeline runs with, and the one Launch preselects (#408). */
  profiles: string[];
  default_profile: string;
  /** next-wave T4: the presets Launch applies, and the engine version it preselects. */
  presets: Preset[];
  engine_version: string;
}
export const EMPTY: Draft = { name: "", label: "", engine: "nextflow", location: "", revision: "", profile: "", params_file: "", profiles: [], default_profile: "", presets: [], engine_version: "" };
export const fromItem = (e: CatalogItem): Draft => ({
  ...{ name: e.name, label: e.label ?? "", engine: e.engine, location: e.location },
  ...{ revision: e.revision ?? "", profile: e.profile ?? "", params_file: e.params_file ?? "" },
  ...{ profiles: e.profiles ?? [], default_profile: e.default_profile ?? "" },
  ...{ presets: e.presets ?? [], engine_version: e.engine_version ?? "" },
});

type Field = keyof Draft;
type TextField = Exclude<Field, "profiles" | "presets">;
type Errors = Partial<Record<string, string>>;
const NAMES: Record<Field, string> = {
  ...{ name: "Name", label: "Label", engine: "Engine", location: "Pipeline", revision: "Revision" },
  ...{ profile: "Engine profile", params_file: "Params file", profiles: "Profiles", default_profile: "Default profile" },
  ...{ presets: "Presets", engine_version: "Engine version" },
};
const VERSION = /^[0-9][0-9A-Za-z.+_-]{0,31}$/;
const NAME = /^[a-z][a-z0-9-]{0,31}$/;
const PROFILE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;
const PART = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/; // never "", "." or ".." (spectio.locations)
const isRepo = (location: string) => location.trim() !== "" && !location.trim().startsWith("/");
/** A name for a new entry, read from where the pipeline is: nf-core/rnaseq gives rnaseq. */
const suggestName = (location: string) =>
  sourceOf(location).short.split("/").pop()!.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^[^a-z]+/, "").replace(/-+$/, "").slice(0, 32);

const READ_AS: Record<SourceKind, { icon: "github" | "gitBranch" | "folder" | "route"; word: string }> = {
  "nf-core": { icon: "route", word: "nf-core pipeline" },
  github: { icon: "github", word: "GitHub repository" },
  git: { icon: "gitBranch", word: "Git repository" },
  path: { icon: "folder", word: "Local path" },
};

/** What the typed location is read as, live: an icon and a Tag ("nf-core pipeline", "GitHub repository"…). */
function ReadAs({ location }: { location: string }) {
  if (!location.trim()) return <>nf-core/rnaseq, owner/repo, a Git URL or an absolute path</>;
  const { kind } = sourceOf(location);
  const { icon, word } = READ_AS[kind];
  const mark = kind === "nf-core" ? markFor("nextflow", location.trim()) : null;
  return (
    <Tag tone="brand" icon={mark ? undefined : icon} className="sp-lp-readas">
      {mark && <img className="sp-engine-mark" src={mark.src} width={16} height={16} alt="" />}
      Read as {word}
    </Tag>
  );
}

export function toBody(d: Draft): { body: CatalogBody | null; errors: Errors } {
  const errors: Errors = {};
  const name = d.name.trim();
  if (name === "new") errors.name = "new is a reserved name";
  else if (!NAME.test(name)) errors.name = "Lowercase letters, digits and '-', up to 32, starting with a letter";
  if (d.label.length > 80) errors.label = "At most 80 characters";
  const location = d.location.trim();
  if (location === "") errors.location = "Give an absolute path or a repository.";
  const revision = isRepo(location) ? d.revision.trim() : "";
  if (isRepo(location) && revision === "") errors.revision = "Required for a repository";
  const profile = d.profile.trim();
  if (profile && !PROFILE.test(profile)) errors.profile = "One profile name: letters, digits, '_', '.' and '-'";
  if (d.default_profile && !d.profiles.includes(d.default_profile)) errors.default_profile = "Choose one of the profiles above";
  const params = d.params_file.trim();
  const parts = params.split("/");
  if (params && (parts.length > 8 || !parts.every((p) => PART.test(p)))) errors.params_file = "A path inside the pipeline: no '..' and no leading '/'";
  else if (params && !/\.(json|ya?ml)$/.test(params)) errors.params_file = "A .json, .yaml or .yml file";
  const engineVersion = d.engine_version.trim();
  if (engineVersion && !VERSION.test(engineVersion)) errors.engine_version = "A version as the engine prints it, such as 25.10.4";
  if (Object.keys(errors).length) return { body: null, errors };
  return {
    body: { name, label: d.label.trim() || null, engine: d.engine, location, revision: revision || null, profile: profile || null, params_file: params || null,
      // sent when set only, so an older server never sees them
      ...(d.profiles.length && { profiles: d.profiles }), ...(d.default_profile && { default_profile: d.default_profile }),
      ...(d.presets.length && { presets: d.presets }), ...(engineVersion && { engine_version: engineVersion }) },
    errors,
  };
}

const BANNERS: Record<string, string> = {
  "412": "This entry changed in another tab.",
  "catalog-file-changed": "The file changed on disk since this page read it.",
};

interface Props {
  initial: Draft;
  /** The entry's ETag when editing; null for a new entry. */
  etag: string | null;
  onSaved: (item: CatalogItem) => void;
  onCancel: () => void;
  /** Reload after a 412 or a file change: the page reads the entry again. */
  onReload: () => void;
  /** Inspect the initial location at once (a pipeline added from a registry). */
  inspectNow?: boolean;
}

export function CatalogForm({ initial, etag, onSaved, onCancel, onReload, inspectNow = false }: Props) {
  const [draft, setDraft] = useState<Draft>(initial);
  // a new entry's name follows its location until the name is typed
  const nameTyped = useRef(initial.name !== "");
  const [touched, setTouched] = useState<Set<string>>(new Set(etag ? Object.keys(NAMES) : []));
  const [server422, setServer422] = useState<Errors>({});
  const [banner, setBanner] = useState<{ text: string; reload: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const { body, errors } = toBody(draft);
  const shown: Errors = { ...Object.fromEntries(Object.entries(errors).filter(([k]) => touched.has(k))), ...server422 };
  const first = Object.keys(errors)[0] as Field | undefined;
  const why = first ? `Fix ${NAMES[first]} first` : null;

  const change = (patch: Partial<Draft>, key: Field) => {
    if (key === "name") nameTyped.current = true;
    const follow = key === "location" && !etag && !nameTyped.current ? { name: suggestName(String(patch.location)) } : {};
    setDraft({ ...draft, ...follow, ...patch });
    setTouched(new Set(touched).add(key));
    setServer422(({ [key]: _, ...rest }) => rest);
  };
  const set = (key: TextField) => (value: string) => change({ [key]: value }, key);
  // The profiles the form can offer: the server's, and any the entry lists that it no longer has
  const [known, setKnown] = useState<string[] | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    listExecutionProfiles(stop.signal).then((l) => setKnown(l.items.map((p) => p.name)), () => setKnown(null));
    return () => stop.abort();
  }, []);
  const offered = [...new Set([...(known ?? []), ...draft.profiles])];
  // What Spectio found (next-wave T4): inspect, asked with the Inspect button (a repository is
  // fetched by the server), or at once for a pipeline added from a registry
  const [found, setFound] = useState<Inspected | null>(null);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const where = draft.location.trim();
  const canInspect = !where ? "Give the pipeline's location first." : isRepo(where) && !draft.revision.trim() ? "Choose a revision first." : null;
  const runInspect = (at = where, rev = draft.revision.trim()) => {
    setReading(true);
    setReadError(null);
    inspect(at, isRepo(at) ? rev : null)
      .then((f) => {
        setFound(f);
        // a new entry takes the engine the pipeline has
        if (!etag && f.engine) setDraft((d) => (d.location.trim() === at ? { ...d, engine: f.engine! } : d));
      })
      .catch((e: Error) => setReadError(e instanceof ApiError && e.errors.length ? e.errors.map((x) => x.message).join("; ") : e.message))
      .finally(() => setReading(false));
  };
  useEffect(() => {
    if (inspectNow && initial.location) runInspect(initial.location.trim(), initial.revision.trim());
  }, []);
  // a changed location or revision: what was found no longer applies
  useEffect(() => setFound(null), [where, draft.revision]);
  // Unchecking the default profile clears it: the default is always one of the profiles
  const setProfiles = (profiles: string[]) => change({ profiles, ...(profiles.includes(draft.default_profile) ? {} : { default_profile: "" }) }, "profiles");
  const save = () => {
    if (!body) return setTouched(new Set(Object.keys(NAMES)));
    setSending(true);
    setBanner(null);
    (etag ? replaceCatalogEntry(body, etag) : createCatalogEntry(body))
      .then(onSaved)
      .catch((e: Error) => {
        if (e instanceof ApiError && e.slug === "catalog-entry-exists") return setServer422({ name: `An entry named ${body.name} exists` });
        if (e instanceof ApiError && e.errors.length) {
          // A field the form shows gets its message; the rest go in the banner.
          setServer422(Object.fromEntries(e.errors.filter((f) => f.field in NAMES).map((f) => [f.field, f.message])));
          const rest = e.errors.filter((f) => !(f.field in NAMES));
          return rest.length ? setBanner({ text: rest.map((f) => f.message).join(" ") || e.message, reload: false }) : undefined;
        }
        const known = e instanceof ApiError ? (BANNERS[String(e.status)] ?? BANNERS[e.slug ?? ""]) : undefined;
        setBanner({ text: known ?? e.message, reload: !!known });
      })
      .finally(() => setSending(false));
  };
  const text = (key: TextField, label: string, hint: ReactNode, more: object = {}) => (
    <TextInput
      label={label}
      description={hint}
      inputWrapperOrder={["label", "input", "description", "error"]}
      value={draft[key]}
      onChange={(e) => set(key)(e.currentTarget.value)}
      error={shown[key]}
      {...more}
    />
  );
  const readAs = sourceOf(draft.location).kind;
  const error = banner && (
    <>
      {banner.text}{" "}
      {banner.reload && (
        <>
          <Button variant="default" size="xs" onClick={onReload} aria-describedby="cat-reload-hint">Reload</Button>
          <span id="cat-reload-hint" className="sp-env-hint">Reload discards your changes</span>
        </>
      )}
    </>
  );
  return (
    <form className="sp-lp-form" onSubmit={(e) => (e.preventDefault(), save())} noValidate>
      <SectionCard icon="route" section="catalog" title="Source" description="Where the pipeline lives. Saving checks how it is written; Launch reads it." error={error}>
        <div className="sp-lp-fields">
          {text("location", "Pipeline", <ReadAs location={draft.location} />, {
            className: "sp-lp-wide",
            leftSection: <Icon name={draft.location.trim() ? READ_AS[readAs].icon : "route"} />,
            spellCheck: false,
            autoComplete: "off",
          })}
          {isRepo(draft.location) &&
            <RevisionPicker
              location={draft.location}
              value={draft.revision}
              onChange={set("revision")}
              error={shown.revision}
              label="Revision"
              description="A tag or a commit; a branch is fetched once and not updated."
              inputWrapperOrder={["label", "input", "description", "error"]}
              withAsterisk
              spellCheck={false}
              autoComplete="off"
            />}
        </div>
      </SectionCard>
      <FoundCard found={found} reading={reading} error={readError} onInspect={() => runInspect()} canInspect={canInspect} pinned={draft.engine_version.trim()} />
      <SectionCard icon="terminal" section="catalog" title="Engine" description="Which workflow engine runs it.">
        <EngineCards value={draft.engine} onChange={(v) => set("engine")(v)} hideLabel />
      </SectionCard>
      <SectionCard icon="sliders" section="catalog" title="Defaults" description="What Launch fills in for you.">
        <div className="sp-lp-fields">
          {text("profile", "Engine profile (optional)", "The pipeline's own Nextflow -profile or Snakemake profile.")}
          {text("params_file", "Params file (optional)", "A JSON or YAML file inside the pipeline, such as conf/test.yaml.")}
          {text(
            "engine_version",
            "Engine version (optional)",
            found?.engine_requirement
              ? // T1 review §7: in words — `!>=25.10.4` reads as "25.10.4 or later"
                `Launch preselects it when the compute offers it. The pipeline declares ${found.engine_requirement_words ?? words(found.engine_requirement) ?? found.engine_requirement}.`
              : "Launch preselects it when the compute offers it; none: the compute's installed version.",
            { spellCheck: false, autoComplete: "off", placeholder: found?.engine ? (found.engine_versions[found.engine] ?? undefined) : undefined },
          )}
        </div>
        <fieldset className="sp-lp-profiles">
          <legend>Profiles (optional)</legend>
          <p className="sp-env-hint">Launch offers only the execution profiles ticked here; with none ticked, it offers them all.</p>
          {offered.length === 0 ? (
            <p className="sp-env-hint">{known === null ? "The profiles could not be read." : "No execution profile yet."}</p>
          ) : (
            <Checkbox.Group value={draft.profiles} onChange={setProfiles} error={shown.profiles}>
              <div className="sp-lp-checks">
                {offered.map((name) => (
                  <Checkbox key={name} value={name} label={name} />
                ))}
              </div>
            </Checkbox.Group>
          )}
          <NativeSelect
            label="Default profile"
            description="Preselected at Launch; one of the profiles above."
            inputWrapperOrder={["label", "input", "description", "error"]}
            data={[{ value: "", label: "None: the server's default" }, ...draft.profiles.map((p) => ({ value: p, label: p }))]}
            value={draft.default_profile}
            onChange={(e) => set("default_profile")(e.currentTarget.value)}
            error={shown.default_profile}
            disabled={draft.profiles.length === 0}
            mt="sm"
          />
        </fieldset>
      </SectionCard>
      <PresetsCard presets={draft.presets} onChange={(presets) => change({ presets }, "presets")} />
      <SectionCard icon="tag" section="catalog" title="Identity" description="How the pipeline is named in the Launchpad and in links.">
        <div className="sp-lp-fields">
          {text(
            "name",
            "Name",
            etag ? "The name cannot change: delete the entry and add it again to rename it." : "Lowercase letters, digits and '-'; filled in from the pipeline.",
            { readOnly: !!etag, "data-autofocus": true }, // a dialog opens with focus here (§4.7.1, Save to catalog)
          )}
          {text("label", "Label (optional)", "A friendlier name to show instead.")}
        </div>
      </SectionCard>
      <div className="sp-actions">
        <Button
          type="submit"
          loading={sending}
          aria-disabled={why ? true : undefined}
          data-disabled={why ? true : undefined}
          aria-describedby={why ? "cat-save-why" : undefined}
        >
          Save
        </Button>
        <Button variant="default" onClick={onCancel}>Cancel</Button>
        {why && <span id="cat-save-why" className="sp-alert">{why}</span>}
      </div>
    </form>
  );
}

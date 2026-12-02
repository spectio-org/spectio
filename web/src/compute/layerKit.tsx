import "../launch/config/config.css";
import "./layers.css";
import { Button } from "@mantine/core";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { ApiError, type ConfigDiagnostic, type ConfigLevel, type Engine, formatConfig, lintConfig } from "../api";
import { Icon } from "../icons";
import { LevelChip } from "../launch/config/parts";
import { EngineMark } from "../shell/EngineMark";
import { Tag } from "../shell/ui";
import { Tabs } from "./Tabs";

// What the three config-layer screens share (api §5.14; Engine settings and Rules on a compute's page,
// Run settings on a pipeline's): reading one stored layer, the save problems (a stale ETag, a 422 on
// its field), the engine pills, the level line, and the lint and Format of a text.

export const ENGINES: { key: Engine; label: string }[] = [
  { key: "nextflow", label: "Nextflow" },
  { key: "snakemake", label: "Snakemake" },
];
export const engineName = (engine: Engine) => (engine === "nextflow" ? "Nextflow" : "Snakemake");

export type Stored<T> = { state: "loading" } | { state: "failed"; text: string } | { state: "ok"; data: T };

/** One layer read by `read`, again on `reload`; `set` takes what a PUT answered. */
export function useStored<T>(read: (signal: AbortSignal) => Promise<T>, key: string) {
  const [stored, setStored] = useState<Stored<T>>({ state: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setStored({ state: "loading" });
    read(controller.signal).then(
      (data) => setStored({ state: "ok", data }),
      (e: Error) => !controller.signal.aborted && setStored({ state: "failed", text: e.message }),
    );
    return () => controller.abort();
    // `key` names what `read` reads
    // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  }, [key, round]);
  const reload = useCallback(() => setRound((r) => r + 1), []);
  const set = useCallback((data: T) => setStored({ state: "ok", data }), []);
  return { stored, reload, set };
}

/** A refused save: `stale` when someone wrote the layer since it was read (412, or a 409 other than an
 * unusable file), `fields` the 422's messages by the API's field path, `text` the rest. */
export interface SaveProblem {
  text: string;
  stale: boolean;
  fields: Record<string, string>;
}
export const STALE = "Someone changed this; reload.";

export function saveProblem(e: unknown, shown: (field: string) => boolean = () => false): SaveProblem {
  if (e instanceof ApiError && (e.status === 412 || (e.status === 409 && !e.slug?.endsWith("-file-unusable")))) return { text: STALE, stale: true, fields: {} };
  if (e instanceof ApiError && e.status === 422 && e.errors.length) {
    const fields = Object.fromEntries(e.errors.filter((f) => shown(f.field)).map((f) => [f.field, f.message]));
    const rest = e.errors.filter((f) => !shown(f.field)).map((f) => f.message);
    return { text: rest.join(" "), stale: false, fields };
  }
  return { text: e instanceof Error ? e.message : String(e), stale: false, fields: {} };
}

/** The words of a save problem for a SectionCard's error slot: the stale one with its Reload. */
export function ProblemWords({ problem, onReload }: { problem: SaveProblem; onReload: () => void }) {
  return (
    <>
      {problem.text}{" "}
      {problem.stale && (
        <Button variant="default" size="xs" onClick={onReload}>
          Reload
        </Button>
      )}
      {problem.stale && <span className="sp-env-hint"> Reload discards your changes.</span>}
    </>
  );
}

/** "Cluster level: applies to every pipeline run on this compute", the chip in its level's colour. */
export function LevelLine({ level, children }: { level: ConfigLevel; children: ReactNode }) {
  return (
    <p className="sp-layer-level">
      <LevelChip level={level} /> <span>{children}</span>
    </p>
  );
}

/** Nextflow and Snakemake as a row of pill tabs, each with its mark; `base` names the panels. */
export function EngineTabs({ base, label, value, onChange }: { base: string; label: string; value: Engine; onChange: (engine: Engine) => void }) {
  return <Tabs pills label={label} base={base} value={value} onChange={onChange} tabs={ENGINES.map((e) => ({ ...e, lead: <EngineMark engine={e.key} size={16} named /> }))} />;
}

/** A text linted 400 ms after its last edit, and Format; a server without them leaves the text as it is. */
export function useLintFormat(engine: Engine, text: string, onText: (text: string) => void) {
  const [found, setFound] = useState<ConfigDiagnostic[]>([]);
  const [formatError, setFormatError] = useState<string | null>(null);
  useEffect(() => {
    if (!text.trim()) return setFound([]);
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        lintConfig(engine, text, controller.signal).then(
          (r) => setFound(r.diagnostics),
          () => undefined,
        ),
      400,
    );
    return () => (clearTimeout(timer), controller.abort());
  }, [engine, text]);
  const format = async () => {
    setFormatError(null);
    try {
      const done = await formatConfig(engine, text);
      setFound(done.diagnostics);
      if (!done.diagnostics.some((d) => d.severity === "error")) onText(done.text); // on errors the text stays
    } catch (e) {
      setFormatError(`Not formatted: ${(e as Error).message}`);
    }
  };
  return { diagnostics: found, format, formatError };
}

/** Valid or the error count, then Format, under an editor. */
export function LintBar({ diagnostics, onFormat, canFormat, children }: { diagnostics: ConfigDiagnostic[]; onFormat: () => void; canFormat: boolean; children?: ReactNode }) {
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  return (
    <div className="sp-layer-lint">
      {errors ? (
        <Tag tone="danger" icon="alert">
          {errors === 1 ? "1 error" : `${errors} errors`}
        </Tag>
      ) : (
        <Tag tone="ok" icon="check">
          Valid
        </Tag>
      )}
      <Button variant="default" size="xs" leftSection={<Icon name="wrap" />} onClick={onFormat} disabled={!canFormat}>
        Format
      </Button>
      {children}
    </div>
  );
}

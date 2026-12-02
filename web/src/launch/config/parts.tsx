import { type Ref, useEffect, useRef } from "react";
import type { ConfigLayer, ConfigLevel, ConfigPreview } from "../../api";
import { Icon } from "../../icons";
import { Tag } from "../../shell/ui";

// The small pieces of config layers (board Proposal-ConfigSimple): the level chip, a file's mark,
// the lock, a code viewer with line numbers and the plain editor with its gutter.

export const LEVELS: ConfigLevel[] = ["This run", "Pipeline", "Cluster"];
const LEVEL_KEY: Record<ConfigLevel, string> = { Cluster: "cluster", Pipeline: "pipeline", "This run": "run" };

/** Cluster, Pipeline or This run, in its level's colour (compute sky, catalog amber, launch violet). */
export function LevelChip({ level }: { level: ConfigLevel }) {
  return <Tag className={`cfg-level cfg-level-${LEVEL_KEY[level]}`}>{level}</Tag>;
}

/** Cluster › Pipeline › This run, and what the order means. */
export function LevelOrder({ note }: { note: string }) {
  return (
    <p className="cfg-order">
      <LevelChip level="Cluster" />
      <span aria-hidden="true">›</span>
      <LevelChip level="Pipeline" />
      <span aria-hidden="true">›</span>
      <LevelChip level="This run" />
      <span>{note}</span>
    </p>
  );
}

/** The file's mark: its number from Spectio's own names (0- to 3-), P for the pipeline's, ~ for home. */
export function LayerMark({ layer }: { layer: ConfigLayer }) {
  const digit = /^(\d)-/.exec(layer.file)?.[1];
  const glyph = layer.group === "admin" ? <Icon name="lock" /> : (digit ?? (layer.group === "home" ? "~" : "P"));
  return (
    <span className="cfg-mark" data-group={layer.group} aria-hidden="true">
      {glyph}
    </span>
  );
}

/** A lock that names what it locks: "Parallel jobs: locked by your cluster admin". */
export function Locked({ what }: { what: string }) {
  return (
    <span className="cfg-lock">
      <Icon name="lock" label={`${what}: locked by your cluster admin`} />
    </span>
  );
}

/** Editable or Read-only, with the lock on the second. */
export function EditBadge({ layer }: { layer: ConfigLayer }) {
  // who may edit it is heard with the badge, not written on the row
  const who = layer.editable_by ? <span className="sp-sr">{`, ${layer.editable ? "by" : "edited by"} ${layer.editable_by}`}</span> : null;
  return layer.editable ? (
    <Tag tone="ok" icon="pencil">
      Editable{who}
    </Tag>
  ) : (
    <Tag icon="lock">Read-only{layer.editable_by ? who : null}</Tag>
  );
}

/** The layers strongest first, as every list shows them. */
export const strongestFirst = (preview: ConfigPreview) => [...preview.layers].reverse();

export const engineWord = (engine: ConfigPreview["engine"]) => (engine === "nextflow" ? "Nextflow" : "Snakemake");

export interface CodeRow {
  /** The line's number in its file; null for a caption row (the file's name or origin). */
  n: number | null;
  text: string;
  tone?: "del" | "win" | "lose";
  note?: string;
}

/** A text as numbered rows; `marks` tones some of them by line number. */
export function rowsOf(text: string, marks: Record<number, Pick<CodeRow, "tone" | "note">> = {}): CodeRow[] {
  const lines = text.replace(/\n$/, "").split("\n");
  return lines.map((t, i) => ({ n: i + 1, text: t, ...marks[i + 1] }));
}

/** A read-only text with line numbers (`plain`: none, for a command), scrollable sideways by
 * keyboard; `focusLine` scrolls to that line. */
export function CodeView({ rows, label, focusLine, plain }: { rows: CodeRow[]; label: string; focusLine?: number | null; plain?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusLine || !box.current) return;
    box.current.querySelector(`[data-line="${focusLine}"]`)?.scrollIntoView?.({ block: "nearest" });
    box.current.focus();
  }, [focusLine]);
  return (
    <div ref={box} className="cfg-code" role="group" aria-label={label} tabIndex={0} data-plain={plain || undefined}>
      {rows.map((r, i) => (
        <div key={i} className="cfg-code-row" data-line={r.n ?? undefined} data-tone={r.tone} data-caption={(!plain && r.n === null) || undefined}>
          {!plain && (
            <span className="cfg-code-n" aria-hidden="true">
              {r.n ?? ""}
            </span>
          )}
          <span className="cfg-code-t" data-comment={/^\s*(\/\/|#)/.test(r.text) || undefined}>
            {r.text || " "}
          </span>
          {r.note && (
            <Tag tone={r.tone === "del" ? "danger" : r.tone === "lose" ? "warn" : "ok"} className="cfg-code-note">
              {r.note}
            </Tag>
          )}
        </div>
      ))}
    </div>
  );
}

/** A plain textarea beside a line-number gutter, as tall as its text (no code-editor library). */
export function CodeEditor({ id, value, onChange, label, editorRef }: { id: string; value: string; onChange: (text: string) => void; label: string; editorRef?: Ref<HTMLTextAreaElement> }) {
  const lines = value.split("\n");
  while (lines.length < 6) lines.push("");
  // the same text, wrapped the same way, behind the textarea: each number sits on its line's first row
  return (
    <div className="cfg-editor">
      <div className="cfg-editor-back" aria-hidden="true">
        {lines.map((line, i) => (
          <div key={i} className="cfg-editor-row">
            <span className="cfg-code-n">{i + 1}</span>
            <span className="cfg-editor-ghost">{line || " "}</span>
          </div>
        ))}
      </div>
      <textarea ref={editorRef} id={id} aria-label={label} value={value} spellCheck={false} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

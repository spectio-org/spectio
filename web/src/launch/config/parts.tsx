import type { ReactNode } from "react";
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

/** A name the reader must tell apart: a file, an engine flag, a profile, a parameter. */
export type TokenKind = "file" | "flag" | "profile" | "param";

/** A file name with its extension muted, as a file explorer shows it: `nextflow` `.config`. */
function withExtension(name: string): ReactNode {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return name;
  return (
    <>
      {name.slice(0, dot)}
      <span className="cfg-tok-ext">{name.slice(dot)}</span>
    </>
  );
}

/** A path that may break after a slash, never inside a name (not even at its hyphens); the icon
 * stays with the first part, and a file's last part has its extension muted. */
const atSlashes = (text: string, icon: ReactNode, file: boolean) => {
  const parts = text.split("/");
  return parts.flatMap((part, i) => [
    i > 0 && <wbr key={`b${i}`} />,
    <span key={i} className="cfg-tok-part">
      {i === 0 && icon}
      {i > 0 && "/"}
      {file && i === parts.length - 1 ? withExtension(part) : part}
    </span>,
  ]);
};

/** One name, drawn by its kind: a file in the body font with its icon and its extension muted, as a
 * file explorer shows it; a profile with a tag, in the environments colour; a flag in the accent and
 * a parameter in mono (the command keeps every token in mono). `full` is the whole path when only
 * the basename is shown: screen readers read it instead. */
export function Token({ kind, children, full }: { kind: TokenKind; children: string; full?: string }) {
  const icon = kind === "file" ? <Icon name="file" /> : kind === "profile" ? <Icon name="tag" /> : null;
  return (
    <span className="cfg-tok" data-kind={kind}>
      {full && full !== children ? (
        <>
          <span aria-hidden="true" className="cfg-tok-part">
            {icon}
            {kind === "file" ? withExtension(children) : children}
          </span>
          <span className="sp-sr">{full}</span>
        </>
      ) : (
        atSlashes(children, icon, kind === "file")
      )}
    </span>
  );
}

/** A short path that fits a row is shown whole: a bare `config` would not say whose it is. */
const SHORT_PATH = 24;

/** A layer's name in a list: plain text for the admin rules (not a file), else the whole path when
 * it is short (`~/.nextflow/config`), its file's basename otherwise. */
export function LayerName({ layer }: { layer: ConfigLayer }) {
  if (layer.group === "admin") return <span className="cfg-frow-plain">{layer.file}</span>;
  if (layer.file.startsWith("-")) return <Token kind="profile">{layer.file}</Token>;
  const shown =
    layer.file.length <= SHORT_PATH ? layer.file : layer.file.split("/").pop() || layer.file;
  return (
    <Token kind="file" full={layer.file}>
      {shown}
    </Token>
  );
}

const FLAGS = new Set(["-c", "-profile", "--profile", "--workflow-profile", "-params-file", "--configfile"]);
const FILE_FLAGS = new Set(["-c", "-params-file", "--configfile"]);
const PROFILE_FLAGS = new Set(["-profile", "--profile", "--workflow-profile"]);

/** A command as its program, then one flag and its values per line. */
export function commandParts(command: string): { program: string[]; options: { flag: string; values: string[] }[] } {
  const words = command.replace(/\\\n\s*/g, " ").replace(/,\s+/g, ",").split(/\s+/).filter(Boolean);
  const first = words.findIndex((w, i) => i > 0 && w.startsWith("-"));
  const program = first < 0 ? words : words.slice(0, first);
  const options: { flag: string; values: string[] }[] = [];
  for (const w of first < 0 ? [] : words.slice(first)) {
    if (w.startsWith("-")) options.push({ flag: w, values: [] });
    else options[options.length - 1].values.push(...w.split(",").filter(Boolean));
  }
  return { program, options };
}

/** The command Spectio runs, as tokens: files, flags and profiles each told apart. */
export function CommandLine({ command }: { command: string }) {
  const { program, options } = commandParts(command);
  const kindOf = (flag: string): TokenKind => (FILE_FLAGS.has(flag) ? "file" : PROFILE_FLAGS.has(flag) ? "profile" : "param");
  // the spaces between tokens keep the text copyable as one command; the flex gap draws them
  const words = (list: { text: string; kind: TokenKind }[]) => list.map((w, i) => [i > 0 && " ", <Token key={i} kind={w.kind}>{w.text}</Token>]);
  return (
    <div className="cfg-cmd" role="group" aria-label="The command Spectio runs">
      <div className="cfg-cmd-line">{words(program.map((text) => ({ text, kind: "param" })))}</div>
      {options.map((o, i) => (
        <div key={i} className="cfg-cmd-line" data-option>
          {" "}
          {words([{ text: o.flag, kind: FLAGS.has(o.flag) ? "flag" : "param" }, ...o.values.map((text) => ({ text, kind: FLAGS.has(o.flag) ? kindOf(o.flag) : ("param" as TokenKind) }))])}
        </div>
      ))}
    </div>
  );
}
export function LinePreview({ n, text, tone, note, label }: { n: number | null; text: string; tone: "del" | "win"; note: string; label: string }) {
  return (
    <div className="cfg-lineprev" data-tone={tone} role="group" aria-label={label}>
      <span className="cfg-lineprev-n" aria-hidden="true">
        {n ?? ""}
      </span>
      <span className="cfg-lineprev-t">{text}</span>
      <Tag tone={tone === "del" ? "danger" : "ok"}>{note}</Tag>
    </div>
  );
}

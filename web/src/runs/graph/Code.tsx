// A step's code (issue #160): BioFlow-Insight's copy on the Launch map, else the definition the
// server finds by name in the pipeline's files (GET /workflows:source). Shown as text only, with
// line numbers and the shared syntax highlighting (shell/code), in the node sheet and in the map's
// right-click card.
import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../icons";
import { type CodeLang, highlightLines, langFor } from "../../shell/code/highlight";
import { painted } from "../../shell/code/Painted";
import { copyText } from "../CopyMenu";
import { type SourceBlock, getSource } from "./types";

export interface CodeSource {
  location: string;
  revision: string | null;
  /** Read for a run: the pipeline's code today, which the run may not have used. */
  fromRun?: boolean;
}

/** A step's code text: the document's copy, else read by name; null while unknown. */
export function useCode(name: string, code?: string | null, where?: CodeSource | null): { text: string | null; block: SourceBlock | null; error: string | null } {
  const [block, setBlock] = useState<SourceBlock | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setBlock(null);
    setError(null);
    if (code || !where) return;
    const controller = new AbortController();
    getSource(where.location, where.revision, name, controller.signal).then(setBlock, (e: Error) => controller.signal.aborted || setError(e.message));
    return () => controller.abort();
  }, [name, code, where?.location, where?.revision]);
  return { text: code ?? block?.code ?? null, block, error: code ? null : error ?? (where ? null : "not available here") };
}

/** A step's language: its file's, else Snakemake for a rule and Nextflow for anything else. */
export const codeLang = (text: string, file?: string | null): CodeLang =>
  langFor(file) ?? (/^\s*(rule|checkpoint)\s+\w+\s*:/m.test(text) ? "snakemake" : "nextflow");

export function Code({ name, code, where }: { name: string; code?: string | null; where?: CodeSource | null }) {
  const { block, error } = useCode(name, code, where);
  if (code) return <Lines text={code} first={1} label={`Code of ${name}`} name={name} lang={codeLang(code)} />;
  if (!where) return <p className="sp-muted">The code is not available here.</p>;
  if (error) return <p className="sp-muted">The code was not found: {error}</p>;
  if (!block) return <p className="sp-muted">Reading the code…</p>;
  return (
    <>
      <p className="sp-muted">
        <span className="sp-mono">
          {block.file}:{block.line}
        </span>
        {block.truncated && " (cut after 300 lines)"}
        {where.fromRun && " · the pipeline's current code, which may differ from what this run used"}
      </p>
      <Lines text={block.code} first={block.line} label={`Code of ${name}`} name={name} lang={codeLang(block.code, block.file)} />
    </>
  );
}

function Lines({ text, first, label, name, lang }: { text: string; first: number; label: string; name: string; lang: CodeLang }) {
  const lines = text.split("\n");
  const spans = useMemo(() => highlightLines(text, lang), [text, lang]);
  const [said, setSaid] = useState<string | null>(null);
  return (
    <div className="sp-gcode-wrap">
      <button
        type="button"
        className="sp-gcode-copy"
        aria-label={`Copy the code of ${name}`}
        onClick={() => copyText(text).then(() => setSaid("Copied"), () => setSaid("Could not copy: select the text instead"))}
      >
        <Icon name="copy" /> Copy
      </button>
      <span role="status" className="sp-gcode-said">
        {said}
      </span>
      <pre className="sp-gcode" aria-label={label} tabIndex={0}>
        {lines.map((l, i) => (
          <span key={i} className="sp-gcode-line">
            <span className="sp-gcode-n" aria-hidden="true">
              {first + i}
            </span>
            {l ? painted(l, spans[i]) : " "}
            {"\n"}
          </span>
        ))}
      </pre>
    </div>
  );
}


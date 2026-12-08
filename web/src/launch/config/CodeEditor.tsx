import { Suspense, lazy } from "react";
import type { ConfigDiagnostic, Engine } from "../../api";
import { CodeBlock } from "../../shell/code/CodeBlock";

// One view for every config text. Editable (this run's file, a profile's settings): CodeMirror,
// loaded on first use in a chunk of its own; until then the text is shown as it is, so nothing jumps
// but the colours. Read-only (every other layer, the effective config): the same highlighting,
// static, with no editor mounted (shell/code).

export interface EditorProps {
  value: string;
  onChange?: (text: string) => void;
  readOnly?: boolean;
  /** Names the file: "This run's config, 3-this-run.config". */
  label: string;
  engine: Engine;
  diagnostics?: ConfigDiagnostic[];
  /** A line to select and show, 1-based. */
  focusLine?: number | null;
  /** Focuses the editor each time it changes (and is not 0). */
  focusKey?: number;
  id?: string;
}

const Editor = lazy(() => import("./codemirror"));

export function CodeEditor(props: EditorProps) {
  if (props.readOnly) {
    const { value, label, engine, diagnostics, focusLine } = props;
    // a Snakemake profile is YAML; a Nextflow config, Groovy with Nextflow's words: as the editor reads them
    return <CodeBlock text={value} lang={engine === "snakemake" ? "yaml" : "nextflow"} label={label} notes={diagnostics} focusLine={focusLine} />;
  }
  return (
    <Suspense fallback={<pre className="cfg-cm-loading" aria-label={props.label}>{props.value}</pre>}>
      <Editor {...props} />
    </Suspense>
  );
}

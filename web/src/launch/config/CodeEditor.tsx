import { Suspense, lazy } from "react";
import type { ConfigDiagnostic, Engine } from "../../api";

// One editor for every config text, editable (this run's file) or read-only (every other layer, the
// effective config). CodeMirror is loaded on first use, in a chunk of its own; until then the text is
// shown as it is, so nothing jumps but the colours.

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
  return (
    <Suspense fallback={<pre className="cfg-cm-loading" aria-label={props.label}>{props.value}</pre>}>
      <Editor {...props} />
    </Suspense>
  );
}

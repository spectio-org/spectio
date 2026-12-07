import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { yaml } from "@codemirror/lang-yaml";
import { HighlightStyle, StreamLanguage, bracketMatching, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { groovy } from "@codemirror/legacy-modes/mode/groovy";
import { type Diagnostic, setDiagnostics } from "@codemirror/lint";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { useEffect, useRef } from "react";
import type { ConfigDiagnostic } from "../../api";
import type { EditorProps } from "./CodeEditor";

// The config editor on CodeMirror 6 (Thomas, 2026-12-02), loaded on demand by CodeEditor.tsx so the
// Launch chunk does not carry it: Nextflow through the Groovy mode, Snakemake profiles as YAML, line
// numbers, wrapped lines, bracket matching, the engine's diagnostics as underlines. Its colours are
// the app's --sp-* tokens, so light and dark share one theme. Escape leaves the editor (Tab indents
// nothing: the page's Tab order stays the browser's).

const theme = EditorView.theme({
  "&": { color: "var(--sp-text-primary)", backgroundColor: "var(--sp-surface-raised)", fontSize: "var(--mantine-font-size-sm)" },
  "&.cm-focused": { outline: "none" },
  ".cm-content": { fontFamily: "var(--sp-font-mono)", lineHeight: "1.6", padding: "var(--mantine-spacing-xs) 0", caretColor: "var(--sp-text-primary)" },
  ".cm-gutters": { backgroundColor: "var(--sp-surface-subtle)", color: "var(--sp-text-faint)", borderRight: "1px solid var(--sp-line-border)", fontFamily: "var(--sp-font-mono)", fontSize: "var(--mantine-font-size-xs)" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 var(--mantine-spacing-sm) 0 var(--mantine-spacing-xs)", lineHeight: "calc(1.6 * var(--mantine-font-size-sm))" },
  ".cm-cursor": { borderLeftColor: "var(--sp-text-primary)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "var(--sp-accent-subtle)" },
  ".cm-matchingBracket": { backgroundColor: "var(--sp-accent-subtle)", outline: "1px solid var(--sp-accent)" },
  ".cm-lintRange-error": { backgroundImage: "none", textDecoration: "underline wavy var(--sp-state-failed)", textUnderlineOffset: "3px" },
  ".cm-lintRange-warning": { backgroundImage: "none", textDecoration: "underline wavy var(--sp-state-review)", textUnderlineOffset: "3px" },
});

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: "var(--sp-accent-fg)", fontWeight: "600" },
  { tag: [t.string, t.special(t.string)], color: "var(--sp-state-succeeded-fg)" },
  { tag: [t.number, t.bool, t.atom], color: "var(--sp-section-catalog)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--sp-text-muted)" },
  { tag: [t.propertyName, t.definition(t.propertyName), t.variableName], color: "var(--sp-section-environments)" },
]);

/** 1-based line and columns as CodeMirror positions, clamped to the text. */
function toDiagnostics(state: EditorState, found: ConfigDiagnostic[]): Diagnostic[] {
  return found.flatMap((d) => {
    if (d.line < 1 || d.line > state.doc.lines) return [];
    const line = state.doc.line(d.line);
    const from = Math.min(line.from + Math.max(d.col - 1, 0), line.to);
    const to = Math.max(Math.min(line.from + Math.max(d.end_col - 1, 0), line.to), from);
    return [{ from, to: to === from ? line.to : to, severity: d.severity, message: d.message }];
  });
}

export default function CodeMirrorEditor({ value, onChange, readOnly, label, engine, diagnostics = [], focusLine, focusKey, id }: EditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const change = useRef(onChange);
  change.current = onChange;

  useEffect(() => {
    const extensions: Extension[] = [
      lineNumbers(),
      history(),
      indentOnInput(),
      bracketMatching(),
      EditorView.lineWrapping,
      engine === "snakemake" ? yaml() : StreamLanguage.define(groovy),
      syntaxHighlighting(highlight),
      theme,
      EditorState.readOnly.of(!!readOnly),
      EditorView.editable.of(!readOnly),
      EditorView.contentAttributes.of({ "aria-label": label, ...(id ? { id } : {}), ...(readOnly ? { "aria-readonly": "true" } : {}) }),
      keymap.of([{ key: "Escape", run: (v) => (v.contentDOM.blur(), true) }, ...defaultKeymap, ...historyKeymap]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) change.current?.(u.state.doc.toString());
      }),
    ];
    const v = new EditorView({ parent: host.current!, state: EditorState.create({ doc: value, extensions }) });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
  }, [engine, readOnly, label]);

  // a value from outside (Format, the helper, Cancel) replaces the text; typing does not come back here
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);
  useEffect(() => {
    const v = view.current;
    if (v) v.dispatch(setDiagnostics(v.state, toDiagnostics(v.state, diagnostics)));
  }, [diagnostics, value]);
  useEffect(() => {
    const v = view.current;
    if (!v || !focusLine || focusLine > v.state.doc.lines) return;
    const line = v.state.doc.line(focusLine);
    v.dispatch({ selection: { anchor: line.from, head: line.to }, scrollIntoView: true });
    v.focus();
  }, [focusLine]);
  useEffect(() => {
    if (focusKey) view.current?.focus();
  }, [focusKey]);

  /** A diagnostic's line link: the cursor goes to that line. */
  const goTo = (n: number) => {
    const v = view.current;
    if (!v || n > v.state.doc.lines) return;
    v.dispatch({ selection: { anchor: v.state.doc.line(n).from }, scrollIntoView: true });
    v.focus();
  };
  return (
    <div className="cfg-cm">
      <div ref={host} className="cfg-cm-host" />
      {diagnostics.length > 0 && (
        <ul className="cfg-diags" aria-label={`Problems in ${label}`}>
          {diagnostics.map((d, i) => (
            <li key={i} data-severity={d.severity}>
              <button type="button" className="sp-link-button" onClick={() => goTo(d.line)}>{`Line ${d.line}`}</button>
              <span>{d.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

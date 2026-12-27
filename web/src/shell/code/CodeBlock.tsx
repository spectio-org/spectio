import { useEffect, useId, useMemo, useRef, useState } from "react";
import { type CodeLang, highlightLines } from "./highlight";
import { painted } from "./Painted";

export interface LineNote {
  line: number;
  severity: "error" | "warning";
  message: string;
}

/** A read-only code text, highlighted statically (no editor mounted): numbered lines, a line with
 * a problem underlined and listed below, each listed line a button that shows it. `focusLine`
 * shows and marks a line each time it changes. */
export function CodeBlock({ text, lang, label, notes = [], focusLine }: { text: string; lang: CodeLang | null; label: string; notes?: LineNote[]; focusLine?: number | null }) {
  const id = useId();
  const pre = useRef<HTMLPreElement>(null);
  const [current, setCurrent] = useState<number | null>(null);
  const lines = useMemo(() => text.replace(/\n$/, "").split("\n"), [text]);
  const spans = useMemo(() => (lang ? highlightLines(lines.join("\n"), lang) : []), [lines, lang]);
  const severity = useMemo(() => new Map(notes.map((n) => [n.line, n.severity] as const)), [notes]);

  const show = (n: number) => {
    if (n < 1 || n > lines.length) return;
    setCurrent(n);
    pre.current?.querySelector(`[data-line="${n}"]`)?.scrollIntoView?.({ block: "nearest" });
    pre.current?.focus();
  };
  useEffect(() => {
    if (focusLine) show(focusLine);
  }, [focusLine]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="cfg-cm">
      <pre ref={pre} className="sp-code sp-codeblock" aria-label={label} tabIndex={0} data-lang={lang ?? undefined}>
        {lines.map((line, i) => (
          <span key={i} className="sp-code-line" data-line={i + 1} data-severity={severity.get(i + 1)} data-current={current === i + 1 || undefined}>
            <span className="sp-code-n" aria-hidden="true">
              {i + 1}
            </span>
            <span>
              {painted(line, spans[i])}
              {"\n"}
            </span>
          </span>
        ))}
      </pre>
      {notes.length > 0 && (
        <ul id={`${id}-notes`} className="cfg-diags" aria-label={`Problems in ${label}`}>
          {notes.map((d, i) => (
            <li key={i} data-severity={d.severity}>
              <button type="button" className="sp-link-button" onClick={() => show(d.line)}>{`Line ${d.line}`}</button>
              <span>{d.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import type { Gate } from "../api";
import { checkWords } from "./gateWords";

/** The checks as one bar, green, amber and red by count, with the counts in words beside it. */
export function ChecksBar({ summary, large = false }: { summary: Gate["summary"]; large?: boolean }) {
  const parts = (["pass", "warn", "fail"] as const).filter((k) => summary[k] > 0);
  return (
    <span className="sp-rv-checks" data-large={large || undefined}>
      {parts.length > 0 && (
        <span className="sp-rv-bar" aria-hidden="true">
          {parts.map((k) => (
            <span key={k} data-status={k} style={{ flexGrow: summary[k] }} />
          ))}
        </span>
      )}
      <span className="sp-rv-words">{checkWords(summary)}</span>
    </span>
  );
}

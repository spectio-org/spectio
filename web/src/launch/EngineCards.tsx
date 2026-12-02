import type { ReactNode } from "react";
import { ENGINES, type Engine } from "../api";
import { Icon } from "../icons";
import { EngineMark } from "../shell/EngineMark";

const NAMES: Record<Engine, string> = { nextflow: "Nextflow", snakemake: "Snakemake" };

interface Props {
  value: Engine | null;
  onChange: (engine: Engine) => void;
  /** The version installed on the server, by engine: read-only, shown on the card; without it, no version line. */
  versions?: Partial<Record<Engine, string | null>>;
  note?: ReactNode;
  error?: string;
  /** The caller already titles the group (a card named Engine): the label stays for screen readers only. */
  hideLabel?: boolean;
}

/** The engine as two large cards, one pressed at most (Assumption 2; UX-G2-07): native toggle buttons
 * with the engine's own logo. The pressed one has a check mark and an accent ring, so the state is not
 * shown by colour alone. */
export function EngineCards({ value, onChange, versions, note, error, hideLabel }: Props) {
  const describedBy = [note ? "engine-note" : "", error ? "engine-error" : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <p id="engine-label" className={hideLabel ? "sp-sr" : "launch-engine-label"}>
        Engine
      </p>
      <div id="engine-buttons" className="launch-engine-cards" role="group" aria-labelledby="engine-label" aria-describedby={describedBy}>
        {ENGINES.map((engine) => (
          <button key={engine} type="button" className="launch-engine-card" aria-pressed={value === engine} aria-describedby={versions ? `engine-${engine}-version` : undefined} onClick={() => onChange(engine)}>
            <EngineMark engine={engine} size={40} named />
            <span className="launch-engine-card-name">{NAMES[engine]}</span>
            {versions && (
              <span id={`engine-${engine}-version`} className="launch-engine-card-version sp-mono" aria-hidden="true">
                {versions[engine] ?? "version not found"}
              </span>
            )}
            <span className="launch-engine-card-check" aria-hidden="true">
              <Icon name="check" />
            </span>
          </button>
        ))}
      </div>
      {note && (
        <p id="engine-note" className="launch-engine-note">
          {note}
        </p>
      )}
      {error && (
        <p id="engine-error" className="launch-field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

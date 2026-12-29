import { Link } from "@tanstack/react-router";
import type { CheckReport } from "../../api";
import { Icon } from "../../icons";
import { plural } from "../../runs/stateWord";

/** The `check` report at Launch (cli §7.5): one line when an overlay is needed or something blocks,
 * then each note as a warning. Advice: it never stops Launch. The link needs a Launchpad entry, whose
 * page holds the card. */
export function CheckLine({ check, entry, onLeave }: { check: CheckReport | null | undefined; entry: string | undefined; onLeave?: () => void }) {
  const blockers = check?.unsupported.length ?? 0;
  const overlays = check?.overlay.length ?? 0;
  const notes = check?.notes ?? [];
  const found = [blockers ? plural(blockers, "blocker", "blockers") : null, overlays ? `${plural(overlays, "overlay", "overlays")} needed` : null].filter(Boolean).join(", ");
  const text = `Can it run here? ${found}`;
  return (
    <>
      {found && (
        <p className="launch-check" data-tone={blockers ? "danger" : "warn"}>
          <Icon name={blockers ? "cross" : "warn"} />
          {entry ? (
            <Link to="/catalog/$name" params={{ name: entry }} hash="can-it-run" onClick={onLeave}>
              {text}
            </Link>
          ) : (
            <span>{text}</span>
          )}
        </p>
      )}
      {notes.map((note) => (
        <p key={note} className="launch-check" data-tone="warn">
          <Icon name="warn" />
          <span>{note}</span>
        </p>
      ))}
    </>
  );
}

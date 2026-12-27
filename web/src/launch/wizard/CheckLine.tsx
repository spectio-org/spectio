import { Link } from "@tanstack/react-router";
import type { CheckReport } from "../../api";
import { Icon } from "../../icons";
import { plural } from "../../runs/stateWord";

/** The `check` report's one line at Launch (cli §7.5): only when an overlay is needed or something
 * blocks. Advice: it never stops Launch. The link needs a Launchpad entry, whose page holds the card. */
export function CheckLine({ check, entry, onLeave }: { check: CheckReport | null | undefined; entry: string | undefined; onLeave?: () => void }) {
  const blockers = check?.unsupported.length ?? 0;
  const overlays = check?.overlay.length ?? 0;
  if (!blockers && !overlays) return null;
  const found = [blockers ? plural(blockers, "blocker", "blockers") : null, overlays ? `${plural(overlays, "overlay", "overlays")} needed` : null].filter(Boolean).join(", ");
  const text = `Can it run here? ${found}`;
  return (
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
  );
}

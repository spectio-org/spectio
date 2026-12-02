import { type ReactNode, useId, useState } from "react";
import { Icon } from "../icons";

/** A long text behind one button, collapsed until asked for (inbox #161): "Show full message" of
 * the failure banner, "What the states mean" of the processes legend. A plain button (aria-expanded,
 * aria-controls), so it works by keyboard; the body is mounted only while open. */
export function Disclosure({ label, name, children }: { label: string; /** The button's accessible name when the label alone does not name its row. */ name?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="sp-disclosure">
      <button type="button" className="sp-link-button" aria-expanded={open} aria-controls={id} aria-label={name} onClick={() => setOpen(!open)}>
        {label} <Icon name="chevronDown" />
      </button>
      <div id={id} data-open={open} hidden={!open}>
        {open && children}
      </div>
    </div>
  );
}

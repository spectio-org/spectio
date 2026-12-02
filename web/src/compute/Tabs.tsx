import type { KeyboardEvent, ReactNode } from "react";
import { type IconName, Icon } from "../icons";

// The tabs of the Compute pages: native buttons with role="tab", one tab stop, the arrow keys move
// and pick (ARIA tabs, automatic activation). The caller draws the panel: `tabIds` names it.

export interface TabDef<K extends string> {
  key: K;
  label: string;
  icon?: IconName;
  /** A mark drawn instead of the icon (an engine's logo). */
  lead?: ReactNode;
  /** A count after the label, once known. */
  count?: number | null;
}

export const tabIds = (base: string, key: string) => ({ tab: `${base}-tab-${key}`, panel: `${base}-panel-${key}` });

export function Tabs<K extends string>({ label, base, tabs, value, onChange, pills }: { label: string; base: string; tabs: TabDef<K>[]; value: K; onChange: (key: K) => void; /** The smaller pill row of a sub-tab (an engine inside a tab). */ pills?: boolean }) {
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key as "ArrowRight" | "ArrowLeft"];
    const at = tabs.findIndex((t) => t.key === value);
    const to = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : step ? (at + step + tabs.length) % tabs.length : null;
    if (to === null) return;
    event.preventDefault();
    onChange(tabs[to].key);
    requestAnimationFrame(() => document.getElementById(tabIds(base, tabs[to].key).tab)?.focus());
  };
  return (
    <div className={pills ? "sp-ctabs sp-ctabs-pills" : "sp-ctabs"} role="tablist" aria-label={label} onKeyDown={onKey}>
      {tabs.map((t) => {
        const ids = tabIds(base, t.key);
        const on = t.key === value;
        return (
          <button key={t.key} type="button" role="tab" id={ids.tab} aria-controls={ids.panel} aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => onChange(t.key)}>
            {t.lead ?? (t.icon && <Icon name={t.icon} />)}
            {t.label}
            {t.count !== undefined && t.count !== null && <span className="sp-count">{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

// Adapted from depictio depictio/viewer/src/admin/Facts.tsx (MIT, same author)
import { Fragment, type ReactNode } from "react";

export interface Fact {
  label: string;
  value: ReactNode;
}

/** The detail lines of an expanded row, as a definition list: muted terms beside their values, or
 * (`across`) over them, four to a line. */
export function Facts({ items, across }: { items: Fact[]; across?: boolean }) {
  return (
    <dl className={across ? "sp-admin-facts" : "sp-facts"}>
      {items.map((f) => {
        const pair = (
          <>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
          </>
        );
        return across ? <div key={f.label}>{pair}</div> : <Fragment key={f.label}>{pair}</Fragment>;
      })}
    </dl>
  );
}

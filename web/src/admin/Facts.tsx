// Adapted from depictio depictio/viewer/src/admin/Facts.tsx (MIT, same author)
import { Fragment, type ReactNode } from "react";

export interface Fact {
  label: string;
  value: ReactNode;
}

/** The detail lines of an expanded row, as a definition list: muted terms beside their values. */
export function Facts({ items }: { items: Fact[] }) {
  return (
    <dl className="sp-facts">
      {items.map((f) => (
        <Fragment key={f.label}>
          <dt>{f.label}</dt>
          <dd>{f.value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

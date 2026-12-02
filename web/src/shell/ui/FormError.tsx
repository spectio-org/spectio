import { Alert } from "@mantine/core";
import type { ReactNode } from "react";
import { Icon } from "../../icons";

/** A form-level error: one Alert, at the top of the section it concerns (SectionCard's `error` slot
 * renders it under the header). The only red box; a field's own error stays under the field. */
export function FormError({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <Alert className="sp-form-error" color="failed" variant="light" radius="md" title={title} icon={<Icon name="alert" />} role="alert">
      {children}
    </Alert>
  );
}

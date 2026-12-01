import { ActionIcon } from "@mantine/core";
import { type ReactNode, useId, useState } from "react";
import { Icon, type IconName } from "../../icons";
import { FormError } from "./FormError";
import { IconChip } from "./IconChip";
import type { SectionName } from "./sections";
import "./ui.css";

export interface SectionCardProps {
  title: ReactNode;
  /** The light icon chip before the title. */
  icon?: IconName;
  section?: SectionName;
  /** One short line under the title. */
  description?: ReactNode;
  /** Buttons or links at the right of the header. */
  actions?: ReactNode;
  /** A form-level error: shown as one Alert right under the header, folded or not. */
  error?: ReactNode;
  /** Adds a chevron button (named by the title, `aria-expanded`) that folds the body. */
  collapsible?: boolean;
  defaultOpen?: boolean;
  /** Controlled fold: with `onOpenChange`, the caller keeps the state (Home remembers it). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  id?: string;
  className?: string;
  children?: ReactNode;
}

/** The card every page is made of: a header (icon chip, title, one-line description, actions), an
 * error slot, then the body. The title is an h3 and names the region. */
export function SectionCard({
  title,
  icon,
  section = "brand",
  description,
  actions,
  error,
  collapsible,
  defaultOpen = true,
  open,
  onOpenChange,
  id,
  className,
  children,
}: SectionCardProps) {
  const auto = useId();
  const base = id ?? auto;
  const [inner, setInner] = useState(defaultOpen);
  const isOpen = collapsible ? (open ?? inner) : true;
  const toggle = () => {
    setInner(!isOpen);
    onOpenChange?.(!isOpen);
  };
  return (
    <section className={className ? `sp-sc ${className}` : "sp-sc"} aria-labelledby={`${base}-title`} data-open={isOpen}>
      <header className="sp-sc-head">
        {icon && <IconChip icon={icon} section={section} />}
        <div className="sp-sc-text">
          <h3 id={`${base}-title`} className="sp-sc-title">
            {title}
          </h3>
          {description && <p className="sp-sc-desc">{description}</p>}
        </div>
        {actions && <div className="sp-sc-actions">{actions}</div>}
        {collapsible && (
          <ActionIcon
            variant="subtle"
            className="sp-sc-fold"
            aria-labelledby={`${base}-title`}
            aria-expanded={isOpen}
            aria-controls={`${base}-body`}
            onClick={toggle}
          >
            <Icon name="chevronDown" />
          </ActionIcon>
        )}
      </header>
      {error && <FormError>{error}</FormError>}
      <div id={`${base}-body`} className="sp-sc-body" hidden={!isOpen}>
        {children}
      </div>
    </section>
  );
}

import type { ReactNode } from "react";
import { Icon, type IconName } from "../../icons";
import "./ui.css";

/** brand and neutral are for facts (a mode, a version, a kind); info, ok, warn, danger and paused
 * borrow the run-state tints and say a state; sky is the rule or file scope (ui-spec §4.15). */
export type TagTone = "neutral" | "brand" | "info" | "ok" | "warn" | "danger" | "paused" | "sky";

export interface TagProps {
  tone?: TagTone;
  icon?: IconName;
  children: ReactNode;
  className?: string;
}

/** The one badge: a light tint, sentence case, one radius, an optional 16 px icon. Not interactive;
 * a control that looks like a tag is a Chip. */
export function Tag({ tone = "neutral", icon, children, className }: TagProps) {
  return (
    <span className={className ? `sp-tag ${className}` : "sp-tag"} data-tone={tone}>
      {icon && <Icon name={icon} />}
      {children}
    </span>
  );
}

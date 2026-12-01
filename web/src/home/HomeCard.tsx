import { type ReactNode, useState } from "react";
import type { IconName } from "../icons";
import { remember, remembered } from "../shell/FoldSection";
import { SectionCard, type SectionName } from "../shell/ui";

interface Props {
  id: string;
  icon: IconName;
  title: string;
  meta?: ReactNode;
  /** The chip's colour: the section the card is about (Home by default). */
  section?: SectionName;
  /** The section link ("All runs →"), in the head at the right. */
  actions?: ReactNode;
  children: ReactNode;
}

/** A Home card (ui-spec §12.7, UI-07): the kit's SectionCard, folding; the choice is remembered for
 * Home as FoldSection does. */
export function HomeCard({ id, icon, title, meta, section = "home", actions, children }: Props) {
  const [open, setOpen] = useState(() => remembered("home", id) ?? true);
  return (
    <SectionCard
      id={id}
      className="sp-home-card"
      icon={icon}
      section={section}
      title={title}
      description={meta}
      actions={actions}
      collapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        remember("home", id, next);
      }}
    >
      {open && children}
    </SectionCard>
  );
}

import { ActionIcon, Menu, Tooltip } from "@mantine/core";
import type { ReactNode } from "react";
import { Icon, type IconName } from "../../icons";
import "./ui.css";

/** One action of a row. Give it `onClick`, or `renderRoot` to render a router link:
 * `renderRoot: (props) => <Link to="/launch" {...props} />`. */
export interface RowAction {
  /** The verb: "Launch", "Edit", "Duplicate". It is the tooltip, and the aria-label once the row's name follows it. */
  label: string;
  icon: IconName;
  onClick?: () => void;
  renderRoot?: (props: Record<string, unknown>) => ReactNode;
}

/** A line of the row's "…" menu. A destructive one is drawn last, after a divider, in red. */
export interface RowMenuItem extends RowAction {
  destructive?: boolean;
}

export interface RowActionsProps {
  /** The row's name; it completes every label ("Launch nf-core/rnaseq", "Actions for nf-core/rnaseq"). */
  name: string;
  /** The row's main action, an icon in the section's light tint. */
  main?: RowAction;
  /** Edit, an icon on paper. */
  edit?: RowAction;
  /** Duplicate, Delete and the rarer ones, in the "…" menu. Left out when empty. */
  menu?: RowMenuItem[];
}

// A tooltip must open on keyboard focus as well as on hover: the icon has no text.
const EVENTS = { hover: true, focus: true, touch: true };

function IconAction({ action, name, variant }: { action: RowAction; name: string; variant: "light" | "default" }) {
  return (
    <Tooltip label={action.label} events={EVENTS}>
      <ActionIcon
        variant={variant}
        aria-label={`${action.label} ${name}`}
        onClick={action.onClick}
        renderRoot={action.renderRoot}
        className="sp-rowaction"
      >
        <Icon name={action.icon} />
      </ActionIcon>
    </Tooltip>
  );
}

/** The one action pattern of a row, in every list and table: the main action and Edit as icon-only
 * ActionIcons (named after the row, a Tooltip on hover and on focus), everything else in the "…" menu
 * with Delete last. Dropped in a table's `rowActions` or a card's foot. */
export function RowActions({ name, main, edit, menu = [] }: RowActionsProps) {
  const plain = menu.filter((i) => !i.destructive);
  const danger = menu.filter((i) => i.destructive);
  const item = (a: RowMenuItem) => (
    <Menu.Item
      key={a.label}
      onClick={a.onClick}
      renderRoot={a.renderRoot}
      color={a.destructive ? "failed" : undefined}
      className={a.destructive ? "sp-menu-danger" : undefined}
      leftSection={<Icon name={a.icon} />}
    >
      {a.label}
    </Menu.Item>
  );
  return (
    <div className="sp-rowactions">
      {main && <IconAction action={main} name={name} variant="light" />}
      {edit && <IconAction action={edit} name={name} variant="default" />}
      {menu.length > 0 && (
        <Menu position="bottom-end" withinPortal returnFocus>
          <Menu.Target>
            <ActionIcon variant="subtle" aria-label={`Actions for ${name}`} className="sp-rowaction sp-rowaction-more">
              <Icon name="more" />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {plain.map(item)}
            {plain.length > 0 && danger.length > 0 && <Menu.Divider />}
            {danger.map(item)}
          </Menu.Dropdown>
        </Menu>
      )}
    </div>
  );
}

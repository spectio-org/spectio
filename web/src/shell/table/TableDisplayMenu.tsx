// Adapted from depictio depictio/viewer/src/components/TableDisplayMenu.tsx (MIT, same author)
import { ActionIcon, Menu, SegmentedControl } from "@mantine/core";
import { Icon } from "../../icons";
import type { UseTableColumnsResult } from "./useTableColumns";

export type TableDensity = "cozy" | "compact";

/** Table view options in the toolbar: row density and which columns the table shows. The menu stays
 * open across clicks so several columns can be toggled while the table reflows behind it; a column
 * the user cannot hide stays listed with a lock. */
export function TableDisplayMenu<K extends string>({
  density,
  defaultDensity,
  onDensityChange,
  columns,
}: {
  density: TableDensity;
  /** The density a fresh browser gets, so Reset can return to it. */
  defaultDensity: TableDensity;
  onDensityChange: (density: TableDensity) => void;
  columns: UseTableColumnsResult<K>;
}) {
  const { allColumns, visibleColumns, isVisible, toggle, reset, showAll, isCustomized } = columns;
  const customised = isCustomized || density !== defaultDensity;
  return (
    <Menu shadow="md" width={280} closeOnItemClick={false} position="bottom-end">
      <Menu.Target>
        <ActionIcon variant={customised ? "light" : "default"} size="lg" aria-label="Table display">
          <Icon name="table" />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="sp-display-menu">
        <Menu.Label>Rows</Menu.Label>
        <div className="sp-display-density">
          <SegmentedControl
            size="xs"
            fullWidth
            value={density}
            onChange={(v) => onDensityChange(v === "compact" ? "compact" : "cozy")}
            data={[
              { value: "cozy", label: "Comfortable" },
              { value: "compact", label: "Compact" },
            ]}
            aria-label="Row density"
          />
        </div>
        <Menu.Divider />
        <Menu.Label>
          Columns, {visibleColumns.length} of {allColumns.length} shown
        </Menu.Label>
        <div className="sp-display-columns">
          {allColumns.map((col) => {
            const shown = isVisible(col.key);
            return (
              <Menu.Item
                key={col.key}
                disabled={col.alwaysVisible}
                onClick={() => toggle(col.key)}
                leftSection={<Icon name={col.alwaysVisible ? "lock" : shown ? "check" : "minus"} />}
              >
                {col.label}
                {/* Mantine fixes the role at menuitem: the state is said in the name */}
                <span className={col.alwaysVisible ? "sp-display-always" : "sp-sr"}>{col.alwaysVisible ? ", always shown" : shown ? ", shown" : ", hidden"}</span>
              </Menu.Item>
            );
          })}
        </div>
        <Menu.Divider />
        <Menu.Item leftSection={<Icon name="eye" />} disabled={visibleColumns.length === allColumns.length} onClick={showAll}>
          Show all
        </Menu.Item>
        <Menu.Item
          leftSection={<Icon name="reload" />}
          disabled={!customised}
          onClick={() => {
            reset();
            onDensityChange(defaultDensity);
          }}
        >
          Reset
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

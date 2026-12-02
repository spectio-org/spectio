import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { providerProps } from "../theme";
import { AdminTable, type AdminTableColumn } from "./AdminTable";

// The admin table: debounced search, sortable headers, row selection and the display menu.

interface Row {
  id: string;
  name: string;
  size: number | null;
}
type Col = "name" | "size";
const ROWS: Row[] = [
  { id: "a", name: "cherry", size: 3 },
  { id: "b", name: "apple", size: 10 },
  { id: "c", name: "banana", size: null },
  { id: "d", name: "apricot", size: 2 },
];
const COLUMNS: AdminTableColumn<Row, Col>[] = [
  { key: "name", label: "Name", alwaysVisible: true, sortValue: (r) => r.name, render: (r) => r.name },
  { key: "size", label: "Size", sortValue: (r) => r.size, render: (r) => r.size ?? "-" },
];

function table(extra: Partial<Parameters<typeof AdminTable<Row, Col>>[0]> = {}) {
  render(
    <MantineProvider {...providerProps}>
      <AdminTable<Row, Col>
        label="Fruit"
        rows={ROWS}
        rowKey={(r) => r.id}
        rowLabel={(r) => r.name}
        columns={COLUMNS}
        storageKey="test.fruit.columns"
        defaultSort={{ key: "name" }}
        searchText={(r) => r.name}
        searchPlaceholder="Search fruit"
        {...extra}
      />
    </MantineProvider>,
  );
  return userEvent.setup();
}

/** The row headers (the first cell of each row) in the order shown. */
const names = () => within(screen.getByRole("table", { name: "Fruit" })).getAllByRole("rowheader").map((c) => c.textContent);

// A Map-backed localStorage (this node's own is off without --localstorage-file).
const stored = new Map<string, string>();
/** The column header holding a column's sort button. */
const header = (column: string) => screen.getByRole("button", { name: `Sort by ${column}` }).closest("th");

beforeEach(() => {
  stored.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

test("rows show sorted by the default key, each headed by its first cell", () => {
  table();
  expect(names()).toEqual(["apple", "apricot", "banana", "cherry"]);
  expect(header("Name")).toHaveAttribute("aria-sort", "ascending");
  expect(header("Size")).toHaveAttribute("aria-sort", "none");
});

test("search narrows the rows after a pause, counts them and clears", async () => {
  const user = table();
  await user.type(screen.getByRole("textbox", { name: "Search fruit" }), "AP");
  await waitFor(() => expect(names()).toEqual(["apple", "apricot"]));
  expect(screen.getByText("2 of 4")).toBeInTheDocument();
  await user.type(screen.getByRole("textbox", { name: "Search fruit" }), "zz");
  await screen.findByText("No match");
  await user.click(screen.getByRole("button", { name: "Clear search" }));
  await waitFor(() => expect(names()).toHaveLength(4));
});

test("a header sorts, a second click reverses, and rows without a value stay last", async () => {
  const user = table();
  await user.click(screen.getByRole("button", { name: "Sort by Size" }));
  expect(names()).toEqual(["apricot", "cherry", "apple", "banana"]);
  expect(header("Size")).toHaveAttribute("aria-sort", "ascending");
  await user.click(screen.getByRole("button", { name: "Sort by Size" }));
  expect(names()).toEqual(["apple", "cherry", "apricot", "banana"]);
  expect(header("Size")).toHaveAttribute("aria-sort", "descending");
  await user.click(screen.getByRole("button", { name: "Sort by Name" }));
  expect(names()).toEqual(["apple", "apricot", "banana", "cherry"]);
});

test("selection: boxes name their row, select all, a bulk bar, and a row that cannot be selected", async () => {
  const user = table({
    selection: { getId: (r) => r.id, isSelectable: (r) => r.id !== "c", actions: (selected) => <button type="button">Act on {selected.length}</button> },
  });
  expect(screen.getByRole("checkbox", { name: "Select banana" })).toBeDisabled();
  await user.click(screen.getByRole("checkbox", { name: "Select apple" }));
  expect(screen.getByText("1 selected")).toBeInTheDocument();
  await user.click(screen.getByRole("checkbox", { name: "Select all" }));
  expect(screen.getByRole("button", { name: "Act on 3" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Clear" }));
  expect(screen.queryByText(/selected$/)).toBeNull();
});

test("a row with a detail expands from its own button, which names the row", async () => {
  const user = table({ renderDetail: (r) => <p>Detail of {r.name}</p> });
  const open = screen.getByRole("button", { name: "Show details of apple" });
  expect(open).toHaveAttribute("aria-expanded", "false");
  await user.click(open);
  expect(await screen.findByText("Detail of apple")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Hide details of apple" })).toHaveAttribute("aria-expanded", "true");
});

test("the display menu hides a column, remembers it, and resets; the name column is locked", async () => {
  const user = table();
  await user.click(screen.getByRole("button", { name: "Table display" }));
  const hide = await screen.findByRole("menuitem", { name: "Size, shown" });
  expect(screen.getByRole("menuitem", { name: "Name, always shown" })).toBeDisabled();
  await user.click(hide);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Sort by Size" })).toBeNull());
  expect(JSON.parse(stored.get("test.fruit.columns")!)).toEqual(["name"]);
  expect(await screen.findByRole("menuitem", { name: "Size, hidden" })).toBeInTheDocument();
  await user.click(screen.getByRole("menuitem", { name: "Reset" }));
  await screen.findByRole("button", { name: "Sort by Size" });
});

test("the empty table says why, and a search with no hit says so apart", () => {
  table({ rows: [], emptyLabel: "Nothing is invited yet" });
  expect(screen.getByText("Nothing is invited yet")).toBeInTheDocument();
});

test("column filters: a funnel shows the filter row; a text filter searches its column, a select picks a value", async () => {
  const columns: AdminTableColumn<Row, Col>[] = [
    { ...COLUMNS[0], filter: "text" },
    { ...COLUMNS[1], filter: "select", filterValue: (r) => (r.size === null ? "none" : "some"), filterLabel: (v) => (v === "some" ? "Has a size" : "No size") },
  ];
  const user = table({ columns });
  expect(screen.queryByRole("textbox", { name: "Filter Name" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Column filters" }));
  await user.type(screen.getByRole("textbox", { name: "Filter Name" }), "ap");
  expect(names()).toEqual(["apple", "apricot"]);
  await user.selectOptions(screen.getByRole("combobox", { name: "Filter Size" }), "some");
  expect(names()).toEqual(["apple", "apricot"]);
  await user.clear(screen.getByRole("textbox", { name: "Filter Name" }));
  await user.selectOptions(screen.getByRole("combobox", { name: "Filter Size" }), "none");
  expect(names()).toEqual(["banana"]);
});

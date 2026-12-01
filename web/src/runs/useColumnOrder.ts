import { useCallback, useState } from "react";

/** The order the user dragged a table's columns to, kept in `localStorage` under `storageKey` (it
 * can throw: private window, blocked data; the order then stays in memory). Ids unknown to the table
 * are ignored where it is applied, so a column added later simply lands last. */
export function useColumnOrder(storageKey: string): [string[], (ids: string[]) => void] {
  const [order, setOrder] = useState<string[]>(() => {
    try {
      const parsed: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]");
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
    } catch {
      return [];
    }
  });
  const save = useCallback(
    (ids: string[]) => {
      setOrder(ids);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(ids));
      } catch {
        // storage blocked: the order lasts for this page only
      }
    },
    [storageKey],
  );
  return [order, save];
}

/** `items` in the order of `order` by `idOf`; those `order` does not name keep their place after the
 * ones it does. */
export function inOrder<T>(items: T[], order: string[], idOf: (item: T) => string): T[] {
  const rank = (item: T) => {
    const at = order.indexOf(idOf(item));
    return at === -1 ? order.length : at;
  };
  return items.map((item, i) => ({ item, i })).sort((a, b) => rank(a.item) - rank(b.item) || a.i - b.i).map((x) => x.item);
}

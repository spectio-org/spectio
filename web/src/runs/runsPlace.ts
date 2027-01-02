// Where the reader was on the Runs list (Thomas, 2027-01-02): its filters, page and sort, the
// selected runs and the scroll position. Kept for the browser tab, so the links back to the list
// (sidebar, tab bar, breadcrumb, a run's back button) open it as it was left.
import { useSyncExternalStore } from "react";

const PLACE_KEY = "spectio.runs.place.v1";

export interface RunsPlace {
  search: object;
  selected: string[];
  scroll: number;
}

const listeners = new Set<() => void>();

const raw = (): string | null => {
  try {
    return window.sessionStorage.getItem(PLACE_KEY);
  } catch {
    return null; // storage blocked: the list opens plain
  }
};

const parse = (text: string | null): RunsPlace | null => {
  try {
    const place = JSON.parse(text ?? "null") as Partial<RunsPlace> | null;
    if (!place || typeof place.search !== "object" || !place.search) return null;
    const selected = Array.isArray(place.selected) ? place.selected.filter((id) => typeof id === "string") : [];
    return { search: place.search, selected, scroll: Number(place.scroll) || 0 };
  } catch {
    return null;
  }
};

export const readRunsPlace = (): RunsPlace | null => parse(raw());

export function keepRunsPlace(place: RunsPlace): void {
  try {
    window.sessionStorage.setItem(PLACE_KEY, JSON.stringify(place));
  } catch {
    return;
  }
  for (const tell of listeners) tell();
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

/** The search of a link back to the Runs list: as it was left. */
export function useRunsSearch(): object {
  return parse(useSyncExternalStore(subscribe, raw))?.search ?? {};
}

/** What scrolls the page: the shell's main on desktop and tablet, the document on the phone. */
export const scroller = (): Element => {
  const main = document.querySelector(".sp-main");
  return main && getComputedStyle(main).overflowY === "auto" ? main : (document.scrollingElement ?? document.documentElement);
};

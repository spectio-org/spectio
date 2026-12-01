import { createContext, useContext, useEffect } from "react";

/** The page's crumbs from the API: `item` a run's name, `file` a file page's name from `stat`. */
export interface PageCrumb {
  item: string | null;
  file: string | null;
  /** Crumbs between the section and the item that the path cannot name: a profile's compute. */
  parents?: PageCrumbParent[];
}
/** A crumb above the page's item: a label the API gave, and where it links. */
export interface PageCrumbParent {
  label: string;
  to: string;
  search?: Record<string, string>;
}
export const NO_CRUMB: PageCrumb = { item: null, file: null };

/** Sets the page's crumbs; NO_CRUMB: the defaults. */
export const CrumbContext = createContext<(crumb: PageCrumb) => void>(() => {});

/** The page's own crumbs while it is shown. A URL's text is never a label (SEC-P3G4-02). */
export function usePageCrumb(item: string | null, file: string | null = null, parents?: PageCrumbParent[]) {
  const set = useContext(CrumbContext);
  const key = JSON.stringify(parents ?? []);
  useEffect(() => {
    set({ item, file, parents: parents?.length ? (JSON.parse(key) as PageCrumbParent[]) : undefined });
    return () => set(NO_CRUMB);
  }, [item, file, key, set]);
}

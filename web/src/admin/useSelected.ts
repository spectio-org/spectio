import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback } from "react";

/** The open item of a master-detail page, kept in the URL (`?g=<id>`) so a reload or a shared link
 * lands on it. Ids are strings: the router may parse a numeric-looking one, so it is read back as one. */
export function useSelected(param: string): [string | null, (id: string | null) => void] {
  const navigate = useNavigate();
  const raw = (useSearch({ strict: false }) as Record<string, unknown>)[param];
  const set = useCallback(
    (id: string | null) =>
      void navigate({ to: ".", search: ((prev: Record<string, unknown>) => ({ ...prev, [param]: id ?? undefined })) as never, replace: true }),
    [navigate, param],
  );
  return [raw === undefined || raw === null || raw === "" ? null : String(raw), set];
}

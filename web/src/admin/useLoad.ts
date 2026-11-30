import { useCallback, useEffect, useState } from "react";

/** One read that can be retried and refreshed after a write: `data` null until it answers. */
export function useLoad<T>(read: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    read().then(setData, (e: Error) => setError(e.message));
    // `read` is a module function of api.ts, stable for the page's life
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(load, [load]);
  return { data, error, load };
}

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Pull to refresh, spinner included, only for the person's own pull (iPhone 11, 5 Dec: spinners kept appearing on
 * opening the app and on every tab switch).
 *
 * Cause: the screens passed React Query's `isRefetching` to RefreshControl. That flag is true for EVERY background
 * read, not only a pull: a screen shown again after 30 s, the app returning to the foreground, the connection coming
 * back, the 60 s Activity poll. iOS draws RefreshControl's spinner (and moves the content down) whenever `refreshing`
 * is true, so each of those background reads showed a spinner on top of content that was already there.
 *
 * Background reads stay silent: the content stays on screen and the freshness line says when it was updated.
 * `refreshing` here is true only from a pull until the reads it started have settled (answered or failed).
 */
export function usePullRefresh(refetch: () => unknown): { refreshing: boolean; onRefresh: () => void } {
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(refetch);
  latest.current = refetch;
  const mounted = useRef(true);
  const running = useRef(false);
  useEffect(() => () => { mounted.current = false; }, []);
  const onRefresh = useCallback(() => {
    if (running.current) return;                       // one pull at a time
    running.current = true;
    setRefreshing(true);
    let started: unknown;
    try { started = latest.current(); } catch { started = undefined; }
    const all = Array.isArray(started) ? started : [started];
    void Promise.allSettled(all.map((p) => Promise.resolve(p))).then(() => {
      running.current = false;
      if (mounted.current) setRefreshing(false);
    });
  }, []);
  return { refreshing, onRefresh };
}

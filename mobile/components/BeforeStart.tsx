import { useEffect, useState, type ReactNode } from "react";

/**
 * Shows `children` only until `startAt` (12 Dec, device test: Cancel stayed visible after the start until the end, and
 * the server then refused it with booking_started). From the start it shows `after` instead. A screen left open across
 * the start switches at that moment (one timer to the start, re-checked on each render). Display only: the server's
 * cancellation rules are unchanged and still decide.
 */
export function BeforeStart({ startAt, children, after = null, now = Date.now }: { startAt: string; children: ReactNode; after?: ReactNode; now?: () => number }) {
  const start = Date.parse(startAt);
  const [, tick] = useState(0);
  const before = now() < start;
  useEffect(() => {
    if (!before) return;
    // setTimeout caps at about 24.8 days; a later start is re-checked on the next render
    const t = setTimeout(() => tick((n) => n + 1), Math.min(start - now() + 50, 2_000_000_000));
    return () => clearTimeout(t);
  }, [start, before]);   // eslint-disable-line react-hooks/exhaustive-deps
  return <>{before ? children : after}</>;
}

import { useCallback, useEffect, useRef, useState } from "react";
import { unverifiedBookings, type Mark } from "./unverifiedBookings";
import type { MarkRead } from "./payGate";

/**
 * This account's record for one booking (lib/unverifiedBookings), read on open and whenever the account or booking
 * changes. A failed read is retried once, then reported as unreadable (the payment screen fails closed on it).
 * An answer that arrives after the account or booking changed is dropped.
 */
export function useUnverifiedMark(userId: string | null, bookingId: string | undefined): { read: MarkRead; clear: () => void; reload: () => void } {
  const [read, setRead] = useState<MarkRead>({ kind: "loading" });
  const [nonce, setNonce] = useState(0);
  const key = userId && bookingId ? `${userId}|${bookingId}` : null;
  const live = useRef(key);
  live.current = key;
  useEffect(() => {
    if (!userId || !bookingId) { setRead({ kind: "loading" }); return; }
    const k = `${userId}|${bookingId}`;
    setRead({ kind: "loading" });
    const get = () => unverifiedBookings().get(userId, bookingId);
    let mark: Mark | null;
    void (async () => {
      try { mark = await get(); } catch {
        await new Promise((r) => setTimeout(r, 250));
        try { mark = await get(); } catch { if (live.current === k) setRead({ kind: "unreadable" }); return; }
      }
      if (live.current === k) setRead({ kind: "read", mark });
    })();
  }, [userId, bookingId, nonce]);
  const clear = useCallback(() => {
    if (!userId || !bookingId) return;
    void unverifiedBookings().clear(userId, bookingId).catch(() => undefined);
    setRead({ kind: "read", mark: null });
  }, [userId, bookingId]);
  /** read the record again (after payment recovery reset a damaged one) */
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { read, clear, reload };
}

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { MESSAGES, reservations, type Phase, type ReviewResult, type Selection, type SubmitResult } from "./pendingReservation";

export { MESSAGES, type Phase, type Selection } from "./pendingReservation";

/**
 * A club screen's view of the player's reservation. The attempt itself lives in the app-wide store
 * (pendingReservation.ts), so it outlives this screen; this hook only decides what the screen shows:
 *   - an unresolved attempt at this club → locked, showing exactly what was sent;
 *   - an unresolved attempt at another club → `blockedBy`: nothing can be reserved here until then;
 *   - an attempt at this club that just ended → the booking opens, or the reason is shown.
 */
export function useReservation({ clubId, onReserved }: { clubId: string | null; onReserved: (bookingId: string, status: string) => void }) {
  const store = reservations();
  const s = useSyncExternalStore(store.subscribe, store.getState);
  const mine = s.pending && s.userId && s.pending.userId === s.userId ? s.pending : null;
  const here = !!mine && !!clubId && mine.sel.clubId === clubId;
  const phase: Phase = here ? s.phase : "idle";

  const reserved = useRef(onReserved);
  reserved.current = onReserved;
  // A booking made from this club's screen opens its confirmation here; one that resolves while the
  // player is elsewhere is announced by the banner instead.
  useEffect(() => {
    const o = s.outcome;
    if (o?.kind === "booked" && clubId && o.sel.clubId === clubId && o.userId === s.userId) {
      store.acknowledge();
      reserved.current(o.bookingId, o.status);
    }
  }, [s.outcome, s.userId, clubId, store]);

  // Whatever this screen said about how the last attempt ended was seen here; not repeated elsewhere.
  useEffect(() => () => { if (clubId) store.dismiss(clubId); }, [clubId, store]);

  // P0: the price changed and nothing was booked: the screen asks the player again (only the account that chose it)
  const priceChange = s.outcome?.kind === "price-changed" && s.outcome.sel.clubId === clubId && s.outcome.userId === s.userId ? s.outcome : null;
  const ended = s.outcome?.kind === "not-booked" && s.outcome.sel.clubId === clubId && s.outcome.userId === s.userId ? s.outcome.message : null;
  const notice = s.notice?.clubId === clubId ? s.notice.message : null;
  // review 10 Dec: an earlier attempt's record can't be read: nothing new until the player has checked their bookings
  const damaged = !!s.damaged && !mine;
  const problem = here ? s.note : mine ? MESSAGES.blocked : damaged ? MESSAGES.damaged : ended ?? notice;

  /** `forUser`: the account that chose `sel`; nothing is reserved for any other. */
  const submit = useCallback((sel: Selection, forUser: string): Promise<SubmitResult> => store.submit(sel, forUser), [store]);
  const check = useCallback(() => store.check(), [store]);

  return {
    phase,
    /** While this club's reservation is in flight or unconfirmed, nothing the player sent can change. */
    locked: phase !== "idle",
    /** What was sent, while it is unresolved. */
    pending: here ? mine.sel : null,
    /** An unresolved reservation at another club: nothing can be reserved here until it is settled. */
    blockedBy: mine && !here ? mine.sel : null,
    problem,
    /** This club's last attempt ended "not booked" (slot_taken, …): the screen re-reads the free times (20 Dec). */
    refused: !!ended,
    /** The price changed before anything was booked: what the player chose and the price now in force. */
    priceChange: priceChange ? { sel: priceChange.sel, now: priceChange.now } : null,
    /** The player answered the price question (either way): forget it. */
    clearPriceChange: () => { if (priceChange) store.acknowledge(); },
    submit,
    check,
    /** An earlier attempt's record is on the phone but can't be read: reserving waits for a fresh check of the bookings. */
    damaged,
    /** The bookings just read from the server for that check (null until read), and when the read may happen. */
    damagedReview: damaged ? s.damagedReview ?? null : null,
    damagedWaitUntil: damaged ? s.damagedWaitUntil ?? null : null,
    reviewDamaged: (): Promise<ReviewResult> => (s.userId ? store.reviewDamaged(s.userId) : Promise.resolve("signed-out" as const)),
    acknowledgeDamaged: (): Promise<boolean> => (s.userId ? store.acknowledgeDamaged(s.userId) : Promise.resolve(false)),
    clearProblem: () => { if (clubId && !here) store.dismiss(clubId); },
  };
}

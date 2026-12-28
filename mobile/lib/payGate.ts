import type { MyBooking, MyPayment } from "./myBookings";
import type { PayView } from "./feePayment";
import { matchesExpect } from "./reserve";
import type { Mark } from "./unverifiedBookings";

/**
 * May a payment be STARTED (or an open one continued) from this screen, for this booking? (WS2, 8 Dec)
 *
 * The payment screen can be reached from the booking screen, from Bookings, from the payment-return link, from a deep
 * link to /pay/<id>, from another payment's "Check that payment", and after a restart. So it does not trust how it was
 * reached: it decides from what it reads now. Hiding a button elsewhere is not the guard; this is.
 *
 *   - the booking and the payment are the signed-in player's own (my_booking / my_booking_payment check the owner);
 *   - the booking is a hold ("pending"): nothing else is paid for;
 *   - Model 2 (fee_only): the payment is exactly the booking's fee, in cents, and more than zero (the server creates
 *     them equal: 0133 hold_core; any difference is a server inconsistency, never paid around);
 *   - a booking recovered but not verified (lib/unverifiedBookings.ts) must match what the player accepted NOW, read
 *     again; until the record can be read, nothing is started (fail closed).
 *
 * Reading (Check payment) is never stopped: it changes nothing and is how an uncertain payment is resolved.
 */
export type MarkRead = { kind: "loading" } | { kind: "unreadable" } | { kind: "read"; mark: Mark | null };
export type PayGate =
  | { ok: true; clearMark: boolean }
  | { ok: false; reason: "loading" | "not-held" | "fee-mismatch" | "not-verified" | "mark-unreadable" };

const cents = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100));

export function payGate(b: MyBooking, p: MyPayment, m: MarkRead): PayGate {
  if (m.kind === "loading") return { ok: false, reason: "loading" };
  if (b.status !== "pending") return { ok: false, reason: "not-held" };
  if (p.kind === "fee_only") {
    const fee = cents(b.fee_usd), total = cents(p.total_usd);
    if (fee === null || total === null || fee <= 0 || total !== fee) return { ok: false, reason: "fee-mismatch" };
  }
  if (m.kind === "unreadable") return { ok: false, reason: "mark-unreadable" };
  if (m.mark) {
    if (!matchesExpect(b, m.mark.expect)) return { ok: false, reason: "not-verified" };
    return { ok: true, clearMark: true };
  }
  return { ok: true, clearMark: false };
}

export const GATE_TEXT: Record<Exclude<PayGate, { ok: true }>["reason"], string> = {
  loading: "Checking this booking…",
  "not-held": "This booking isn't waiting for payment.",
  "fee-mismatch": "This booking's fee doesn't match its payment, so it can't be paid in the app. Nothing has been charged by this screen. Release the court, or contact MatchSlot.",
  "not-verified": "This booking isn't the one you chose (the court, time or price is different), so it can't be paid here. Check the details above. Release the court if it isn't what you want.",
  "mark-unreadable": "Your phone couldn't read its record of your bookings, so payment is paused. Check your bookings with MatchSlot below before paying.",
};

/**
 * The view, with starting or continuing a payment taken away when the gate is closed. "continue" reopens the provider's
 * page of an attempt already started: it can take money, so it is closed too; Check stays (it only reads). Release stays.
 */
export function gatedView(view: PayView, gate: PayGate): PayView {
  if (gate.ok) return view;
  if (view.primary !== "pay" && view.primary !== "continue") return view;
  if (gate.reason === "not-held") {
    // the server's status said otherwise a moment ago: read again, never pay
    return { ...view, primary: "check", primaryLabel: "Check payment", canCheck: false };
  }
  return {
    ...view,
    primary: view.primary === "continue" ? "check" : "none",
    primaryLabel: view.primary === "continue" ? "Check payment" : "",
    canCheck: view.primary === "continue" ? false : view.canCheck,
    message: GATE_TEXT[gate.reason],
    tone: gate.reason === "loading" ? view.tone : "bad",
  };
}

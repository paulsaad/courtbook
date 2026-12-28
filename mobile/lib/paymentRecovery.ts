import type { MyBooking, MyPayment } from "./myBookings";
import type { StatusAnswer } from "./feePayment";

/**
 * Paul, 28 Dec: recovery of a DAMAGED unverified-booking record (lib/unverifiedBookings.ts, the payment gate's marks).
 * While it can't be read, payment is paused for every booking of the account (payGate "mark-unreadable"). It is reset
 * ONLY after an authoritative reconciliation, read fresh from the server with the account's own token:
 *   - every booking of the account that is waiting for payment (my_agenda, status pending);
 *   - for each: the booking (my_booking), its payment (my_booking_payment) and where the payment stands, including its
 *     attempts (the payment status the server computes: /api/native/pay/status);
 *   - the phone's own unresolved payment taps (a start whose answer is not known yet).
 * The reconciliation is CERTAIN only if every read answered and no transaction is uncertain:
 *   - an attempt open at the provider or being checked → uncertain;
 *   - an attempt that ended without the server knowing that nothing was taken (noFeeTaken) → uncertain;
 *   - an attempt that succeeded while the booking still waits → uncertain (the server hasn't settled it);
 *   - a payment tap on this phone whose answer is unknown → uncertain;
 *   - any unreadable, refused or unexpected answer → uncertain.
 * Uncertain stays blocked. The lost record held what the player chose for bookings whose reservation answer was
 * uncertain; it can't be rebuilt, so each booking waiting for payment is shown with its club, court, time and price,
 * and the player confirms them. Certain is shown to the player (the bookings waiting for payment and where each stands);
 * only their confirmation — with a SECOND fresh reconciliation equal to the one they saw, inside REVIEW_FRESH_MS, made
 * while the marks store is held (no mark can be written in between) — resets the record. Each booking is then paid
 * through the usual gate and the server's own checks; nothing here starts or continues a payment.
 */
export const PAYMENT_REVIEW_FRESH_MS = 5 * 60_000;

export type Auth = { userId: string; token: string };
export type AgendaBooking = { id: string; status: string; start_at: string; end_at: string | null; club_name: string };
export type ReconcileDeps = {
  session: () => Promise<Auth | null>;
  isOnline: () => boolean;
  now: () => number;
  readMyBookings: (auth: Auth) => Promise<AgendaBooking[]>;
  readBooking: (auth: Auth, bookingId: string) => Promise<MyBooking | null>;
  readPayment: (auth: Auth, bookingId: string) => Promise<MyPayment | null>;
  readStatus: (auth: Auth, paymentId: string) => Promise<StatusAnswer>;
  /** payments of this account with a start tap whose answer is not known yet (lib/payController: a kept request key) */
  unresolvedTaps: (userId: string) => Promise<string[]>;
};

export type Verdict = "payable" | "not-payable" | "uncertain";
export type RecoveryRow = {
  bookingId: string; club: string; court: string | null; priceUsd: number | null; tz: string; startAt: string; endAt: string | null; feeUsd: number | null;
  paymentId: string | null; paymentStatus: string | null; state: string | null; attempt: string | null; verdict: Verdict; why: string;
};
export type Reconciliation =
  | { kind: "done"; userId: string; at: number; rows: RecoveryRow[]; certain: boolean; digest: string }
  | { kind: "offline" | "account-changed" | "failed" };

const cents = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100));

/** One booking waiting for payment → where it stands. Exported for tests. */
export function verdictOf(b: MyBooking, p: MyPayment | null, s: StatusAnswer | null, tapUnresolved: boolean): { verdict: Verdict; why: string } {
  if (tapUnresolved) return { verdict: "uncertain", why: "tap-unresolved" };
  if (b.status !== "pending") return { verdict: "not-payable", why: "not-held" };
  if (!p) return { verdict: "uncertain", why: "no-payment" };
  if (p.kind === "fee_only") {
    const fee = cents(b.fee_usd), total = cents(p.total_usd);
    if (fee === null || total === null || fee <= 0 || total !== fee) return { verdict: "not-payable", why: "fee-mismatch" };
  }
  if (!s || s.kind !== "status") return { verdict: "uncertain", why: "status-unknown" };
  const st = s.status;
  switch (st.state) {
    case "payment_open": case "checking": return { verdict: "uncertain", why: st.state };
    // money settled or owed while the booking still waits: the server hasn't finished — never unlock on that
    case "confirmed": case "refund_due": return { verdict: "uncertain", why: `${st.state}-while-held` };
    case "hold_expired": case "cancelled": return { verdict: "not-payable", why: st.state };
    case "awaiting_payment": {
      if (st.bookingStatus !== "pending" || st.paymentStatus !== p.status) return { verdict: "uncertain", why: "status-disagrees" };
      const a = st.attempt;
      if (!a) return { verdict: "payable", why: "no-attempt" };
      if ((a.status === "failed" || a.status === "expired") && st.noFeeTaken) return { verdict: "payable", why: "attempt-ended-nothing-taken" };
      return { verdict: "uncertain", why: `attempt-${a.status}` };
    }
    default: return { verdict: "uncertain", why: "status-unknown" };
  }
}

function digestOf(rows: RecoveryRow[]): string {
  return JSON.stringify([...rows].sort((a, b) => a.bookingId.localeCompare(b.bookingId))
    .map((r) => [r.bookingId, r.verdict, r.why, r.paymentId, r.paymentStatus, r.state, r.attempt, r.feeUsd, r.priceUsd, r.court, r.startAt, r.endAt]));
}

/** A fresh, authoritative read of every booking of `userId` waiting for payment. Never cached; never guessed. */
export async function reconcile(d: ReconcileDeps, userId: string): Promise<Reconciliation> {
  if (!d.isOnline()) return { kind: "offline" };
  const auth = await d.session();
  if (!auth || auth.userId !== userId) return { kind: "account-changed" };
  try {
    const all = await d.readMyBookings(auth);
    const holds = all.filter((b) => b.status === "pending");
    const taps = new Set(await d.unresolvedTaps(userId));
    const rows: RecoveryRow[] = [];
    for (const h of holds) {
      const b = await d.readBooking(auth, h.id);
      if (!b) { rows.push({ bookingId: h.id, club: h.club_name, court: null, priceUsd: null, tz: "Asia/Beirut", startAt: h.start_at, endAt: h.end_at, feeUsd: null, paymentId: null, paymentStatus: null, state: null, attempt: null, verdict: "uncertain", why: "booking-unreadable" }); continue; }
      const p = await d.readPayment(auth, h.id);
      const s = p ? await d.readStatus(auth, p.id) : null;
      const v = verdictOf(b, p, s, !!p && taps.has(p.id));
      const st = s && s.kind === "status" ? s.status : null;
      rows.push({ bookingId: b.id, club: b.club?.name ?? h.club_name, court: b.court?.name ?? null, priceUsd: b.price_usd, tz: b.club?.timezone || "Asia/Beirut", startAt: b.start_at, endAt: b.end_at, feeUsd: b.fee_usd,
        paymentId: p?.id ?? null, paymentStatus: p?.status ?? null, state: st?.state ?? null, attempt: st?.attempt ? `${st.attempt.status}#${st.attempt.attemptNo}` : null, ...v });
    }
    // a tap on a payment of a booking no longer waiting is still a transaction in flight
    const known = new Set(rows.map((r) => r.paymentId));
    for (const t of taps) if (!known.has(t)) rows.push({ bookingId: `payment:${t}`, club: "", court: null, priceUsd: null, tz: "Asia/Beirut", startAt: "", endAt: null, feeUsd: null, paymentId: t, paymentStatus: null, state: null, attempt: null, verdict: "uncertain", why: "tap-unresolved" });
    const after = await d.session();                         // the same account all along
    if (!after || after.userId !== userId) return { kind: "account-changed" };
    return { kind: "done", userId, at: d.now(), rows, certain: rows.every((r) => r.verdict !== "uncertain"), digest: digestOf(rows) };
  } catch {
    return { kind: "failed" };
  }
}

export type ResetResult = "reset" | "not-damaged" | "uncertain" | "changed" | "stale" | "offline" | "account-changed" | "failed";

/**
 * The player confirmed `reviewed`. Inside the marks store's queue (no mark can be written meanwhile): the record must
 * still be unreadable; a second fresh reconciliation must be certain and equal to what they saw; then it is removed.
 */
export async function confirmRecovery(
  d: ReconcileDeps,
  marks: { resetDamaged: (userId: string, check: () => Promise<boolean>) => Promise<"reset" | "not-damaged" | "refused"> },
  reviewed: Extract<Reconciliation, { kind: "done" }>,
): Promise<ResetResult> {
  if (!reviewed.certain) return "uncertain";
  if (d.now() - reviewed.at > PAYMENT_REVIEW_FRESH_MS) return "stale";
  let why: ResetResult = "failed";
  const r = await marks.resetDamaged(reviewed.userId, async () => {
    const again = await reconcile(d, reviewed.userId);
    if (again.kind !== "done") { why = again.kind; return false; }
    if (!again.certain) { why = "uncertain"; return false; }
    if (again.digest !== reviewed.digest) { why = "changed"; return false; }
    return true;
  });
  if (r === "reset" || r === "not-damaged") return r;
  return why;
}

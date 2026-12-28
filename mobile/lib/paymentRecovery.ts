import type { MyBooking, MyPayment } from "./myBookings";
import type { StatusAnswer } from "./feePayment";

/**
 * Paul, 28 Dec: recovery of a DAMAGED unverified-booking record (lib/unverifiedBookings.ts, the payment gate's marks).
 * While it can't be read, payment is paused for every booking of the account (payGate "mark-unreadable"). It is reset
 * ONLY after an authoritative reconciliation, read fresh from the server with the account's own token:
 *   - every booking of the account that is waiting for payment: the player's OWN `bookings` rows with status pending
 *     (row security "read own"; Main P1-1, 28 Dec: my_agenda never lists a held booking), plus the booking of the screen
 *     that asked, whatever the list says — if it is held and the list misses it, the answer is uncertain;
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
/** One hold as the server's reconciliation read gives it (contract: docs/payments/MY-HELD-BOOKINGS.md, my_held_bookings v1). */
export type HeldBooking = {
  id: string; status: string; start_at: string; end_at: string | null;
  /** the server's reconciliation of this hold's payment (absent only in fixtures that predate the contract) */
  recon?: {
    paymentId: string | null; paymentStatus: string | null;
    attemptsTotal: number; attemptsUnresolved: number;
    latest: { status: string; outcome: string | null; attemptNo: number; final: boolean } | null;
    noFeeTaken: boolean; refundsDue: number;
  };
};
/** The complete list: every hold of the account, and the count of unresolved attempts on its OTHER payments. */
export type HeldList = { holds: HeldBooking[]; unresolvedElsewhere: number };
/** more rows than this from one read: the list may be cut off, so it is not believed */
export const HELD_READ_LIMIT = 200;
export type ReconcileDeps = {
  session: () => Promise<Auth | null>;
  isOnline: () => boolean;
  now: () => number;
  /** the account's own bookings with status pending (fresh, its token); at most HELD_READ_LIMIT + 1 rows */
  readMyHolds: (auth: Auth) => Promise<HeldBooking[] | HeldList>;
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
  | { kind: "done"; userId: string; screen: string | null; at: number; rows: RecoveryRow[]; certain: boolean; digest: string }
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
export async function reconcile(d: ReconcileDeps, userId: string, screenBookingId?: string | null): Promise<Reconciliation> {
  if (!d.isOnline()) return { kind: "offline" };
  const auth = await d.session();
  if (!auth || auth.userId !== userId) return { kind: "account-changed" };
  try {
    const read = await d.readMyHolds(auth);
    const listed = Array.isArray(read) ? read : read.holds;
    const elsewhere = Array.isArray(read) ? 0 : read.unresolvedElsewhere;
    if (listed.length > HELD_READ_LIMIT) return { kind: "failed" };               // possibly cut off: never believed
    const holds = listed.filter((b) => b.status === "pending");
    const ids = new Set(holds.map((h) => h.id));
    const taps = new Set(await d.unresolvedTaps(userId));
    const rows: RecoveryRow[] = [];
    const blank = (id: string, why: string): RecoveryRow => ({ bookingId: id, club: "", court: null, priceUsd: null, tz: "Asia/Beirut", startAt: "", endAt: null, feeUsd: null, paymentId: null, paymentStatus: null, state: null, attempt: null, verdict: "uncertain", why });
    // the screen's own booking is always read; held but not in the list → the list can't be trusted
    if (screenBookingId && !ids.has(screenBookingId)) {
      const sb = await d.readBooking(auth, screenBookingId);
      if (!sb) rows.push(blank(screenBookingId, "booking-unreadable"));
      else if (sb.status === "pending") rows.push(blank(screenBookingId, "held-but-not-listed"));
    }
    for (const h of holds) {
      const b = await d.readBooking(auth, h.id);
      if (!b) { rows.push({ ...blank(h.id, "booking-unreadable"), startAt: h.start_at, endAt: h.end_at }); continue; }
      const p = await d.readPayment(auth, h.id);
      const s = p ? await d.readStatus(auth, p.id) : null;
      let v = verdictOf(b, p, s, !!p && taps.has(p.id));
      // the server's reconciliation in the list must agree with the reads, and show nothing unresolved
      const rc = h.recon;
      if (rc && v.verdict !== "uncertain") {
        if ((rc.paymentId ?? null) !== (p?.id ?? null) || (rc.paymentStatus ?? null) !== (p?.status ?? null)) v = { verdict: "uncertain", why: "lists-disagree" };
        else if (rc.attemptsUnresolved > 0) v = { verdict: "uncertain", why: "attempt-unresolved" };
        else if (rc.refundsDue > 0) v = { verdict: "uncertain", why: "refund-due-while-held" };
        else if (v.verdict === "payable" && rc.attemptsTotal > 0 && !rc.noFeeTaken) v = { verdict: "uncertain", why: "fee-taken-unknown" };
      }
      const st = s && s.kind === "status" ? s.status : null;
      rows.push({ bookingId: b.id, club: b.club?.name ?? "", court: b.court?.name ?? null, priceUsd: b.price_usd, tz: b.club?.timezone || "Asia/Beirut", startAt: b.start_at, endAt: b.end_at, feeUsd: b.fee_usd,
        paymentId: p?.id ?? null, paymentStatus: p?.status ?? null, state: st?.state ?? null, attempt: st?.attempt ? `${st.attempt.status}#${st.attempt.attemptNo}` : null, ...v });
    }
    // an unresolved attempt on any other payment of the account (an ended hold) is still money in flight
    if (elsewhere > 0) rows.push(blank("payments:elsewhere", "unresolved-elsewhere"));
    // a tap on a payment of a booking no longer waiting is still a transaction in flight
    const known = new Set(rows.map((r) => r.paymentId));
    for (const t of taps) if (!known.has(t)) rows.push({ ...blank(`payment:${t}`, "tap-unresolved"), paymentId: t });
    const after = await d.session();                         // the same account all along
    if (!after || after.userId !== userId) return { kind: "account-changed" };
    return { kind: "done", userId, screen: screenBookingId ?? null, at: d.now(), rows, certain: rows.every((r) => r.verdict !== "uncertain"), digest: digestOf(rows) };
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
  marks: { resetDamaged: (userId: string, check: () => Promise<boolean>) => Promise<"reset" | "not-damaged" | "refused" | "failed"> },
  reviewed: Extract<Reconciliation, { kind: "done" }>,
): Promise<ResetResult> {
  if (!reviewed.certain) return "uncertain";
  if (d.now() - reviewed.at > PAYMENT_REVIEW_FRESH_MS) return "stale";
  let why: ResetResult = "failed";
  const r = await marks.resetDamaged(reviewed.userId, async () => {
    const again = await reconcile(d, reviewed.userId, reviewed.screen);
    if (again.kind !== "done") { why = again.kind; return false; }
    if (!again.certain) { why = "uncertain"; return false; }
    if (again.digest !== reviewed.digest) { why = "changed"; return false; }
    return true;
  });
  if (r === "reset" || r === "not-damaged") return r;
  if (r === "failed") return "failed";
  return why;
}


/**
 * The strict reader of my_held_bookings v1 (docs/payments/MY-HELD-BOOKINGS.md), for `userId`. Anything not exactly the
 * contract THROWS (so reconcile is "failed" and payment stays paused): another version, complete not true, a count
 * that is not the list's length, a row of another account, a duplicate, a status other than pending, a missing or
 * mistyped field, attempts that do not add up.
 */
export function parseHeldBookings(json: unknown, userId: string): HeldList {
  const bad = (why: string): never => { throw new Error(`my_held_bookings: ${why}`); };
  const o = json as Record<string, unknown>;
  if (!o || typeof o !== "object" || Array.isArray(o)) bad("not an object");
  if (o.v !== 1) bad("unknown version");
  if (o.complete !== true) bad("not complete");
  if (o.profile_id !== userId) bad("another account's answer");
  if (!Array.isArray(o.holds)) bad("no holds list");
  const holds = o.holds as unknown[];
  if (o.count !== holds.length) bad("count is not the list's length (cut off)");
  const elsewhere = o.unresolved_elsewhere;
  if (!Number.isInteger(elsewhere) || (elsewhere as number) < 0) bad("unresolved_elsewhere missing");
  const str = (x: unknown, f: string) => (typeof x === "string" && x ? x : bad(`${f} missing`));
  const strOrNull = (x: unknown, f: string) => (x === null ? null : typeof x === "string" && x ? x : bad(`${f} mistyped`));
  const int = (x: unknown, f: string) => (Number.isInteger(x) && (x as number) >= 0 ? (x as number) : bad(`${f} missing`));
  const seen = new Set<string>();
  const out: HeldBooking[] = holds.map((r0) => {
    const r = r0 as Record<string, unknown>;
    if (!r || typeof r !== "object") bad("a row is not an object");
    const id = str(r.booking_id, "booking_id");
    if (seen.has(id)) bad("a booking listed twice"); seen.add(id);
    if (r.profile_id !== userId) bad("a row of another account");
    if (r.status !== "pending") bad("a row that is not held");
    const pay = r.payment as Record<string, unknown> | null;
    const at = r.attempts as Record<string, unknown>;
    if (pay !== null && (typeof pay !== "object" || Array.isArray(pay))) bad("payment mistyped");
    if (!at || typeof at !== "object") bad("attempts missing");
    const total = int(at.total, "attempts.total"), unresolved = int(at.unresolved, "attempts.unresolved");
    if (unresolved > total) bad("attempts do not add up");
    const lt = at.latest as Record<string, unknown> | null;
    if ((total === 0) !== (lt === null)) bad("latest attempt does not match the total");
    if (typeof at.no_fee_taken !== "boolean") bad("no_fee_taken missing");
    if (!pay && total > 0) bad("attempts without a payment");
    return {
      id, status: "pending", start_at: str(r.start_at, "start_at"), end_at: strOrNull(r.end_at ?? null, "end_at"),
      recon: {
        paymentId: pay ? str(pay.id, "payment.id") : null, paymentStatus: pay ? str(pay.status, "payment.status") : null,
        attemptsTotal: total, attemptsUnresolved: unresolved,
        latest: lt ? { status: str(lt.status, "latest.status"), outcome: strOrNull(lt.outcome ?? null, "latest.outcome"), attemptNo: int(lt.attempt_no, "latest.attempt_no"), final: lt.final === true } : null,
        noFeeTaken: at.no_fee_taken as boolean, refundsDue: int(r.refunds_due, "refunds_due"),
      },
    };
  });
  return { holds: out, unresolvedElsewhere: elsewhere as number };
}

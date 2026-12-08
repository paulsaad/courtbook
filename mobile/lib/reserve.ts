import * as Crypto from "expo-crypto";
import { supabase } from "./supabase";
import { classify, type Failure } from "./errors";
import { fetchMyBooking, fetchMyBookingByToken } from "./myBookings";
import { BOOKING_UNAVAILABLE, parseQuote, sameQuote, type Quote } from "./quote";

/** The recorded amounts are the accepted ones (a $0 fee at a fee_online club is recorded with no payment row: reads back as at_desk). */
export function sameMoney(recorded: Quote, accepted: Quote): boolean {
  if (sameQuote(recorded, accepted)) return true;
  return accepted.payment_mode === "fee_online" && recorded.payment_mode === "at_desk" && Math.round(accepted.platform_fee * 100) === 0
    && sameQuote({ ...recorded, payment_mode: "fee_online" }, accepted);
}

/**
 * One reservation attempt, safe to retry.
 *
 * The attempt carries one token from start to finish. Every retry sends the same token, so the
 * database returns the booking the first call made ('replayed') instead of making another or
 * replacing it (reserve_quoted, 0130, over book_at_desk / hold_slot's tokens since 0051 / 0065).
 *
 * Only a named refusal from the database (slot_taken, beyond_booking_window…) or a rejected session
 * is final. Anything else — no connection, a timeout, a gateway error, an answer we cannot read —
 * may have happened after the database committed, so it is retried with the same token, and if
 * that never gets an answer the result is "uncertain": the caller reads the truth with
 * findByToken() rather than assume either outcome. A timeout never means "failed".
 */
/**
 * P0 price acceptance (7 Dec, Main's 0130 #350): every reservation goes through reserve_quoted with the quote the player
 * accepted (lib/quote.ts). The database books only if what it recorded equals that quote, inside the reservation
 * transaction; otherwise it books, holds and charges nothing and answers 'price_changed' with the current quote.
 * There is no unquoted path: without an accepted quote nothing is sent, and a server without reserve_quoted (PGRST202)
 * refuses — "booking is being updated" — every time it is met (nothing is remembered, so a passing schema-cache miss
 * cannot downgrade the app). The same token and the same quote are sent on every retry: a committed reservation whose
 * answer was lost comes back as itself ('replayed'), at the price it was recorded at.
 */
export type Attempt = { token: string; mode: "at_desk" | "simulated" | string; clubId: string; courtId: string; start: Date; end: Date; quote: Quote | null };
export type Reserved = { bookingId: string; paymentId: string | null; holdExpiresAt: string | null; already: boolean; confirmed: boolean; recorded: Quote };
export type ReserveResult =
  | { kind: "reserved"; value: Reserved }
  | { kind: "refused"; failure: Failure }
  | { kind: "uncertain"; failure: Failure }
  /** Nothing was booked, held or paid; `quote` is the database's current one, for the player to accept or not. */
  | { kind: "price_changed"; quote: Quote }
  /** Only for a replayed token whose booking has since expired, been released or cancelled: open it (its real state). */
  | { kind: "ended"; bookingId: string };

export function newAttempt(a: Omit<Attempt, "token">): Attempt {
  return { ...a, token: Crypto.randomUUID() };
}

/** Every call gives up waiting after this long and is treated as "no answer" — never as a refusal. */
export const CALL_TIMEOUT_MS = 20_000;

/** Await a supabase-js builder (rpc or select) with a time limit. */
export async function limited<R>(builder: PromiseLike<R>): Promise<R> {
  const b = builder as PromiseLike<R> & { abortSignal?: (s: AbortSignal) => PromiseLike<R> };
  if (typeof b.abortSignal !== "function") return await builder;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), CALL_TIMEOUT_MS);
  try {
    return await b.abortSignal(ctl.signal);
  } finally {
    clearTimeout(timer);
  }
}

const missingFn = (e: unknown) => (e as { code?: unknown } | null)?.code === "PGRST202";
/** 0130's own refusals (not in the shared list yet): the request itself was wrong, nothing was recorded. */
const QUOTE_REFUSALS: Record<string, string> = {
  bad_quote: "Couldn't confirm the price. Nothing was booked. Try again.",
  quote_mismatch: "Couldn't confirm the price. Nothing was booked. Try again.",
  token_reused: "Something went wrong. Nothing new was booked. Try again.",
  // proposal 0132: another payment of this player is still processing or awaits the provider's answer (no hold made)
  other_payment_unresolved: "A payment for another booking is still being checked, so nothing was reserved.",
};
const uuidLike = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

type Answer = { kind: "reserved"; value: Reserved } | { kind: "price_changed"; quote: Quote } | { kind: "ended"; bookingId: string } | { kind: "unreadable_price" } | null;
/** reserve_quoted's answer, read strictly. null: not an answer we can act on (treated as no answer: retried, same token). */
export function readAnswer(data: unknown): Answer {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  if (d.result === "price_changed") { const q = parseQuote(d.quote); return q ? { kind: "price_changed", quote: q } : { kind: "unreadable_price" }; }
  if (!uuidLike(d.booking_id)) return null;
  if (d.result === "ended") return { kind: "ended", bookingId: d.booking_id };
  if (d.result !== "booked" && d.result !== "held") return null;
  const paymentId = d.payment_id == null ? null : uuidLike(d.payment_id) ? d.payment_id : undefined;
  if (paymentId === undefined) return null;
  if (d.result === "held" && !paymentId) return null;                    // a hold always has its payment
  // the amounts the booking was RECORDED at: without them a success is not verified (never continued to payment)
  const recorded = parseQuote(d.quote);
  if (!recorded) return null;
  return { kind: "reserved", value: {
    bookingId: d.booking_id, paymentId, holdExpiresAt: typeof d.hold_expires_at === "string" ? d.hold_expires_at : null,
    already: d.replayed === true, confirmed: d.result === "booked", recorded,
  } };
}

/**
 * The Authorization header is the reserving account's own token, set on the call itself: supabase-js keeps an explicit
 * Authorization header instead of the stored session's (review of #197, 3 Dec), so a sign-in switch between retries
 * cannot send this attempt as somebody else.
 */
async function callOnce(a: Attempt & { quote: Quote }, token?: string): Promise<{ data: unknown; error: unknown }> {
  let b = supabase.rpc("reserve_quoted", { p_court: a.courtId, p_start: a.start.toISOString(), p_end: a.end.toISOString(), p_token: a.token, p_quote: a.quote });
  if (token) b = b.setHeader("Authorization", `Bearer ${token}`);
  const { data, error } = await limited(b);
  return { data, error };
}

/** Calls per reserve() and the waits between them (600 ms, 1.2 s). */
export const RESERVE_ATTEMPTS = 3;
const defaultWait = (n: number) => 600 * 2 ** n;
export const RESERVE_WAITS_MS = Array.from({ length: RESERVE_ATTEMPTS - 1 }, (_, n) => defaultWait(n)).reduce((a, b) => a + b, 0);

export async function reserve(a: Attempt, opts: { attempts?: number; waitMs?: (n: number) => number; auth?: { token: string } } = {}): Promise<ReserveResult> {
  // no accepted quote (missing, or not a quote): nothing is sent — never an unchecked booking
  const quote = parseQuote(a.quote);
  if (!quote || quote.court_id !== a.courtId) {
    return { kind: "refused", failure: { kind: "refused", message: "Couldn't confirm the price. Nothing was booked. Try again.", reason: "quote_required" } };
  }
  const attempts = opts.attempts ?? RESERVE_ATTEMPTS;
  const wait = opts.waitMs ?? defaultWait;
  let last: Failure = { kind: "unknown", message: "Something went wrong. Try again." };
  // Once a call of this attempt went unanswered (or its answer could not be verified), the reservation MAY have
  // committed. From then on no answer to a retry proves otherwise: a refusal, a missing function (PGRST202: a schema
  // cache or deployment hiccup), a price change — the original call may have committed, or may still be committing on
  // the server. The result is "uncertain" and the token is reconciled against the database (findByToken, after the
  // quiet period: lib/pendingReservation.ts), never "not booked".
  let mayHaveCommitted = false;
  const settledAs = (r: ReserveResult): ReserveResult =>
    mayHaveCommitted && (r.kind === "refused" || r.kind === "price_changed")
      ? { kind: "uncertain", failure: r.kind === "refused" ? r.failure : { kind: "unknown", message: "Something went wrong. Try again." } }
      : r;

  for (let n = 0; n < attempts; n++) {
    let data: unknown = null;
    let error: unknown = null;
    try {
      ({ data, error } = await callOnce({ ...a, quote }, opts.auth?.token));
    } catch (thrown) {
      error = thrown; // fetch rejects outright when the connection drops
    }
    if (error) {
      // the function was not run at all: no reservation on this server without price protection (fail closed)
      if (missingFn(error)) return settledAs({ kind: "refused", failure: { kind: "refused", message: BOOKING_UNAVAILABLE, reason: "booking_unavailable" } });
      const msg = String((error as { message?: unknown }).message ?? "");
      const own = Object.keys(QUOTE_REFUSALS).find((k) => msg === k);
      if (own) return settledAs({ kind: "refused", failure: { kind: "refused", message: QUOTE_REFUSALS[own], reason: own } });
    } else {
      const ans = readAnswer(data);
      // a success counts only with the amounts it was recorded at, and only if they are the ones accepted (a $0 fee
      // recorded without a payment row reads back as pay-at-club: same money). Otherwise: not verified, asked again
      // with the same token (a committed reservation comes back as itself), then uncertain → reconciled by token.
      if (ans?.kind === "reserved" && sameMoney(ans.value.recorded, quote)) return ans;
      if (ans?.kind === "ended") return ans;
      if (ans?.kind === "price_changed") return settledAs(ans);
      if (ans?.kind === "unreadable_price") {
        // the database said nothing was booked, but its new price cannot be read: ask the player to start again
        return settledAs({ kind: "refused", failure: { kind: "refused", message: "The price has changed. Nothing was booked. Check the price and try again.", reason: "price_changed" } });
      }
    }
    last = classify(error ?? { message: "unverified response" });
    if (last.kind === "refused") return settledAs({ kind: "refused", failure: last });
    if (last.kind === "auth") {
      // A rejected session on the first call means the database never ran it. On a retry it proves
      // nothing: an earlier call of this attempt got no answer and may have committed. Keep the token
      // and leave it to be looked up once the player has signed in again.
      return n === 0 ? { kind: "refused", failure: last } : { kind: "uncertain", failure: last };
    }
    mayHaveCommitted = true;
    if (n < attempts - 1) await new Promise((r) => setTimeout(r, wait(n)));
  }
  return { kind: "uncertain", failure: last };
}

export type Lookup =
  | { kind: "found"; bookingId: string; status: string }
  | { kind: "absent" }
  | { kind: "unreachable"; auth?: boolean }; // auth: the session was rejected — sign in again, then look

/**
 * Did the attempt with this token create a booking? Reads the player's own bookings (row-level
 * security) by the token the attempt sent. "absent" is an answer from the database; "unreachable"
 * means we still do not know.
 */
/**
 * The recovery read for one account's attempt (review of #197, round 4): sent with THAT account's own token and
 * filtered to its own bookings (player_id), never with whatever session supabase-js holds. A wrong session can then
 * never read "absent" for another account's attempt; row-level security still applies on top.
 */
/** What the recovered booking must be: the reservation this token was sent for, at the amounts the player accepted. */
export type Expect = { clubId: string; courtId?: string | null; start: string; end: string; quote: Quote | null };

export async function findByToken(token: string, auth: { userId: string; token: string }, expect?: Expect): Promise<Lookup> {
  // M1: through my_booking_by_token (own bookings only, server-filtered), sent with THIS account's token; the answer's
  // owner is checked as well. Any failure, including the function missing, is "unreachable": never "absent".
  let row: { id: string; status: string } | null;
  try {
    row = await fetchMyBookingByToken(
      (a) => limited(supabase.rpc("my_booking_by_token", { p_token: a.p_token }).setHeader("Authorization", `Bearer ${auth.token}`)),
      auth.userId, token,
    );
  } catch (error) {
    return classify(error).kind === "auth" ? { kind: "unreachable", auth: true } : { kind: "unreachable" };
  }
  if (!row) return { kind: "absent" };
  if (!expect) return { kind: "found", bookingId: row.id, status: row.status };
  // (review of #354, WS2) a recovered booking is checked against the reservation it was sent for — club, start, end,
  // and the court price and fee it was recorded at — before anything proceeds from it (the payment screen above all).
  // A booking that differs, or cannot be read, is still the player's booking and is never said not to exist: it is
  // opened on the booking screen ("unverified": the server's own details), never sent to payment.
  try {
    const b = await fetchMyBooking(
      (a) => limited(supabase.rpc("my_booking", { p_booking: a.p_booking }).setHeader("Authorization", `Bearer ${auth.token}`)),
      auth.userId, row.id,
    );
    return { kind: "found", bookingId: row.id, status: b && matchesExpect(b, expect) ? row.status : "unverified" };
  } catch {
    return { kind: "found", bookingId: row.id, status: "unverified" };
  }
}

const cents = (n: number | null | undefined) => (n == null ? null : Math.round(n * 100));
export function matchesExpect(b: { club_id: string; court_id?: string | null; start_at: string; end_at: string; price_usd: number | null; fee_usd: number | null; club?: { payment_mode: string | null } }, e: Expect): boolean {
  if (b.club_id !== e.clubId || Date.parse(b.start_at) !== Date.parse(e.start) || Date.parse(b.end_at) !== Date.parse(e.end)) return false;
  // WS3 (overnight 7→8 Dec): the same club, times and price on ANOTHER court is another booking. The court chosen is
  // always known to the app (the attempt and the quote carry it); a booking without one, or on another, is not verified.
  const court = e.courtId ?? e.quote?.court_id ?? null;
  if (court !== null && b.court_id !== court) return false;
  if (!e.quote) return true;
  if (e.quote.court_id !== court) return false;
  // the payment model the player accepted; a club that changed its model since is not the reservation accepted
  if (b.club && b.club.payment_mode != null && b.club.payment_mode !== e.quote.payment_mode) return false;
  const price = cents(b.price_usd), fee = cents(b.fee_usd) ?? 0;
  if (price === null || price < 0 || fee < 0) return false;
  return price === cents(e.quote.court_price) && fee === cents(e.quote.platform_fee);
}

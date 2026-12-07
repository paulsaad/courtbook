import * as Crypto from "expo-crypto";
import { supabase } from "./supabase";
import { classify, type Failure } from "./errors";
import { fetchMyBookingByToken } from "./myBookings";

/**
 * One reservation attempt, safe to retry.
 *
 * The attempt carries one token from start to finish. Every retry sends the same token, so the
 * database returns the booking the first call made (`already = true`) instead of making another or
 * replacing it — book_at_desk since 0051, hold_slot since 0065.
 *
 * Only a named refusal from the database (slot_taken, beyond_booking_window…) or a rejected session
 * is final. Anything else — no connection, a timeout, a gateway error, an answer we cannot read —
 * may have happened after the database committed, so it is retried with the same token, and if
 * that never gets an answer the result is "uncertain": the caller reads the truth with
 * findByToken() rather than assume either outcome. A timeout never means "failed".
 */
/**
 * `expected` (P0 price acceptance, 7 Dec): the court price (and, for a hold, the online booking fee) the player
 * accepted. The database refuses the booking with 'price_changed' if either differs inside the reservation
 * transaction, before anything is written (proposal 0130 for Main: e2e/db/proposals/price-acceptance-0130.proposal.sql).
 */
export type Expected = { price: number; fee: number | null };
export type Attempt = { token: string; mode: "at_desk" | "simulated" | string; clubId: string; courtId: string; start: Date; end: Date; expected?: Expected };
export type Reserved = { bookingId: string; paymentId: string | null; holdExpiresAt: string | null; already: boolean; confirmed: boolean };
/** The price now in force, from the database's refusal (or, on an older server, a fresh quote): nothing was booked. */
export type PriceNow = { price: number; fee: number | null };
export type ReserveResult =
  | { kind: "reserved"; value: Reserved }
  | { kind: "refused"; failure: Failure }
  | { kind: "uncertain"; failure: Failure }
  | { kind: "price_changed"; now: PriceNow; checkedBy: "database" | "quote" };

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

type Row = { booking_id: string; payment_id?: string | null; hold_expires_at?: string | null; already?: boolean | null };

/** Whether the server takes the expected price (0130): unknown until asked, then remembered for this run. */
let priceParam: boolean | null = null;
export function __resetPriceParam() { priceParam = null; }
const missingFn = (e: unknown) => { const x = (e ?? {}) as { code?: unknown; message?: unknown }; return x.code === "PGRST202" || /could not find the function/i.test(String(x.message ?? "")); };
/** The database's price_changed refusal, with the price now in force (DETAIL is JSON). null if it is not one. */
export function priceChangedFrom(error: unknown): PriceNow | null {
  const e = (error ?? {}) as { message?: unknown; details?: unknown };
  if (e.message !== "price_changed") return null;
  try {
    const d = JSON.parse(String(e.details ?? "")) as { price?: unknown; fee?: unknown };
    const price = Number(d.price), fee = d.fee == null ? null : Number(d.fee);
    if (!Number.isFinite(price) || (fee !== null && !Number.isFinite(fee))) return null;
    return { price, fee };
  } catch { return null; }
}
const same = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) < 0.005);

/**
 * The Authorization header is the reserving account's own token, set on the call itself: supabase-js keeps an explicit
 * Authorization header instead of the stored session's (review of #197, 3 Dec), so a sign-in switch between retries
 * cannot send this attempt as somebody else.
 */
async function callOnce(a: Attempt, token?: string): Promise<{ data: Row | null; error: unknown }> {
  const as = <T extends { setHeader(n: string, v: string): T }>(b: T) => (token ? b.setHeader("Authorization", `Bearer ${token}`) : b);
  const withPrice = !!a.expected && priceParam !== false;
  if (a.mode === "at_desk") {
    const { data, error } = await limited(as(supabase.rpc("book_at_desk", {
      p_court: a.courtId, p_start: a.start.toISOString(), p_end: a.end.toISOString(), p_token: a.token,
      ...(withPrice ? { p_expected_price: a.expected!.price } : {}),
    })));
    const row = (Array.isArray(data) ? data[0] : data) as Row | null;
    return { data: row, error };
  }
  const { data, error } = await limited(as(supabase.rpc("hold_slot", {
    p_club: a.clubId, p_court: a.courtId, p_start: a.start.toISOString(), p_end: a.end.toISOString(), p_token: a.token,
    ...(withPrice ? { p_expected_price: a.expected!.price, ...(a.expected!.fee !== null ? { p_expected_fee: a.expected!.fee } : {}) } : {}),
  })));
  const row = (Array.isArray(data) ? data[0] : data) as Row | null;
  return { data: row, error };
}

/** Calls per reserve() and the waits between them (600 ms, 1.2 s). */
export const RESERVE_ATTEMPTS = 3;
const defaultWait = (n: number) => 600 * 2 ** n;
export const RESERVE_WAITS_MS = Array.from({ length: RESERVE_ATTEMPTS - 1 }, (_, n) => defaultWait(n)).reduce((a, b) => a + b, 0);

export async function reserve(a: Attempt, opts: { attempts?: number; waitMs?: (n: number) => number; auth?: { token: string } } = {}): Promise<ReserveResult> {
  const attempts = opts.attempts ?? RESERVE_ATTEMPTS;
  const wait = opts.waitMs ?? defaultWait;
  let last: Failure = { kind: "unknown", message: "Something went wrong. Try again." };

  // A server known to lack the expected-price parameter: the price is read again before EVERY send of this attempt's
  // first call (never only on the call that discovered it), so nothing is booked at an amount the player did not accept.
  const recheck = async (): Promise<ReserveResult | null> => {
    const now = await quoteNow(a, opts.auth?.token);
    if (!now) return { kind: "refused", failure: { kind: "refused", message: "Couldn't check the price just now. Nothing was booked. Try again.", reason: "price_unchecked" } };
    if (!same(now.price, a.expected!.price) || (a.expected!.fee !== null && !same(now.fee, a.expected!.fee))) return { kind: "price_changed", now, checkedBy: "quote" };
    return null;
  };
  if (a.expected && priceParam === false) { const stop = await recheck(); if (stop) return stop; }

  for (let n = 0; n < attempts; n++) {
    let data: Row | null = null;
    let error: unknown = null;
    try {
      ({ data, error } = await callOnce(a, opts.auth?.token));
    } catch (thrown) {
      error = thrown; // fetch rejects outright when the connection drops
    }
    // P0 price acceptance. The database refused because the price moved: nothing was written; final for this attempt.
    const moved = error ? priceChangedFrom(error) : null;
    if (moved) return { kind: "price_changed", now: moved, checkedBy: "database" };
    // A server without 0130 does not know the expected price (PGRST202: the function was not run at all). The best
    // this side can do there is ask for the price again just before sending; the transaction cannot check it.
    if (error && a.expected && priceParam !== false && missingFn(error)) {
      priceParam = false;
      const stop = await recheck();                                   // nothing was written; nothing sent unchecked
      if (stop) return stop;
      n--; continue;                                                   // the same attempt again, without the parameter
    }
    if (!error && data?.booking_id && a.expected && priceParam === null && !data.already) priceParam = true;
    if (!error && data?.booking_id) {
      return {
        kind: "reserved",
        value: {
          bookingId: data.booking_id,
          paymentId: data.payment_id ?? null,
          holdExpiresAt: data.hold_expires_at ?? null,
          already: data.already === true,
          // a hold with no payment is already confirmed: a $0 fee at a fee_online club (0105). Every other hold has one.
          confirmed: a.mode === "at_desk" || (!data.payment_id && !data.hold_expires_at),
        },
      };
    }
    last = classify(error ?? { message: "empty response" });
    if (last.kind === "refused") return { kind: "refused", failure: last };
    if (last.kind === "auth") {
      // A rejected session on the first call means the database never ran it. On a retry it proves
      // nothing: an earlier call of this attempt got no answer and may have committed. Keep the token
      // and leave it to be looked up once the player has signed in again.
      return n === 0 ? { kind: "refused", failure: last } : { kind: "uncertain", failure: last };
    }
    if (n < attempts - 1) await new Promise((r) => setTimeout(r, wait(n)));
  }
  return { kind: "uncertain", failure: last };
}

/** Older servers: the court price and the club's fee now (one read each). null if either read fails. */
async function quoteNow(a: Attempt, token?: string): Promise<PriceNow | null> {
  const as = <T extends { setHeader(n: string, v: string): T }>(b: T) => (token ? b.setHeader("Authorization", `Bearer ${token}`) : b);
  try {
    const q = await limited(as(supabase.rpc("quote_price", { p_court: a.courtId, p_start: a.start.toISOString(), p_end: a.end.toISOString() })));
    if (q.error || !Number.isFinite(Number(q.data))) return null;
    if (a.expected?.fee == null) return { price: Number(q.data), fee: null };
    const c = await limited(supabase.from("clubs").select("service_fee_usd").eq("id", a.clubId).single());
    if (c.error) return null;
    return { price: Number(q.data), fee: Number((c.data as { service_fee_usd: unknown }).service_fee_usd) };
  } catch { return null; }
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
export async function findByToken(token: string, auth: { userId: string; token: string }): Promise<Lookup> {
  // M1: through my_booking_by_token (own bookings only, server-filtered), sent with THIS account's token; the answer's
  // owner is checked as well. Any failure, including the function missing, is "unreachable": never "absent".
  try {
    const row = await fetchMyBookingByToken(
      (a) => limited(supabase.rpc("my_booking_by_token", { p_token: a.p_token }).setHeader("Authorization", `Bearer ${auth.token}`)),
      auth.userId, token,
    );
    return row ? { kind: "found", bookingId: row.id, status: row.status } : { kind: "absent" };
  } catch (error) {
    return classify(error).kind === "auth" ? { kind: "unreachable", auth: true } : { kind: "unreachable" };
  }
}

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
export type Attempt = { token: string; mode: "at_desk" | "simulated" | string; clubId: string; courtId: string; start: Date; end: Date };
export type Reserved = { bookingId: string; paymentId: string | null; holdExpiresAt: string | null; already: boolean; confirmed: boolean };
export type ReserveResult =
  | { kind: "reserved"; value: Reserved }
  | { kind: "refused"; failure: Failure }
  | { kind: "uncertain"; failure: Failure };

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

/**
 * The Authorization header is the reserving account's own token, set on the call itself: supabase-js keeps an explicit
 * Authorization header instead of the stored session's (review of #197, 3 Dec), so a sign-in switch between retries
 * cannot send this attempt as somebody else.
 */
async function callOnce(a: Attempt, token?: string): Promise<{ data: Row | null; error: unknown }> {
  const as = <T extends { setHeader(n: string, v: string): T }>(b: T) => (token ? b.setHeader("Authorization", `Bearer ${token}`) : b);
  if (a.mode === "at_desk") {
    const { data, error } = await limited(as(supabase.rpc("book_at_desk", {
      p_court: a.courtId, p_start: a.start.toISOString(), p_end: a.end.toISOString(), p_token: a.token,
    })));
    const row = (Array.isArray(data) ? data[0] : data) as Row | null;
    return { data: row, error };
  }
  const { data, error } = await limited(as(supabase.rpc("hold_slot", {
    p_club: a.clubId, p_court: a.courtId, p_start: a.start.toISOString(), p_end: a.end.toISOString(), p_token: a.token,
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

  for (let n = 0; n < attempts; n++) {
    let data: Row | null = null;
    let error: unknown = null;
    try {
      ({ data, error } = await callOnce(a, opts.auth?.token));
    } catch (thrown) {
      error = thrown; // fetch rejects outright when the connection drops
    }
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

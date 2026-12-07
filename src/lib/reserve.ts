import { createClient } from "@/lib/supabase/client";

/** One reservation, whichever way the club settles money.
 *
 *  'simulated'  hold the slot, then pay in the app  -> go to /pay/<booking>
 *  'at_desk'    confirmed on the spot, paid at the club -> go to /bookings/<booking>
 *  'fee_online' hold the slot, pay CourtBook's booking fee in the app -> /pay/<booking>; the court is paid at the
 *               club. A $0 fee is confirmed on the spot with no payment (hold_slot returns no payment) -> /bookings
 *
 *  The token makes a retry idempotent: the same token can only ever produce one booking, so a
 *  flaky connection or an impatient second tap cannot take two courts. It is generated once per
 *  attempt by the caller and reused if the caller retries that same attempt. */
export type Reserved = { bookingId: string; href: string };

/** The phone could not reach CourtBook (no connection, or it dropped). Chrome, Safari and Firefox wording. */
export const isNetworkFailure = (message: string | undefined) => /failed to fetch|load failed|networkerror|network request failed/i.test(message ?? "");
export const BOOKING_OFFLINE = "Couldn't reach MatchSlot. Check your connection and try again.";
type Failed = { ok: false; message: string; code?: string; offline?: boolean };
const failed = (error: { message: string; code?: string }): Failed =>
  ({ ok: false, message: error.message, code: error.code, ...(isNetworkFailure(error.message) ? { offline: true } : {}) });

export async function reserve(opts: {
  mode: string | null | undefined;
  clubId: string;
  courtId: string;
  start: Date;
  end: Date;
  token: string;
}): Promise<{ ok: true; value: Reserved } | Failed> {
  const supabase = createClient();
  if (opts.mode === "at_desk") {
    const { data, error } = await supabase.rpc("book_at_desk", {
      p_court: opts.courtId, p_start: opts.start.toISOString(), p_end: opts.end.toISOString(), p_token: opts.token,
    });
    if (error) return failed(error);
    const row = (Array.isArray(data) ? data[0] : data) as { booking_id: string };
    return { ok: true, value: { bookingId: row.booking_id, href: `/bookings/${row.booking_id}?new=1` } };
  }
  // The same token as book_at_desk, and as the app sends (mobile/lib/reserve.ts): hold_slot (since 0065) returns the
  // hold this token already made, so a retry after a lost answer keeps it instead of expiring it and taking a second.
  const { data, error } = await supabase.rpc("hold_slot", {
    p_club: opts.clubId, p_court: opts.courtId, p_start: opts.start.toISOString(), p_end: opts.end.toISOString(), p_token: opts.token,
  });
  if (error) return failed(error);
  const row = (Array.isArray(data) ? data[0] : data) as { booking_id: string; payment_id: string | null };
  // no payment: a $0 fee at a fee_online club, confirmed already (0105)
  if (!row.payment_id) return { ok: true, value: { bookingId: row.booking_id, href: `/bookings/${row.booking_id}?new=1` } };
  return { ok: true, value: { bookingId: row.booking_id, href: `/pay/${row.booking_id}` } };
}

/* ------------------------------------------------------------------------------------------------------------------
 * Transaction-safe price acceptance (0130, P0 7 Dec). The player is shown ONE authoritative quote (booking_quote: every
 * amount they commit to) and Reserve sends that same quote back (reserve_quoted). The database reserves only if what it
 * records equals the quote, inside the reservation transaction; otherwise nothing is booked, held or paid and it answers
 * price_changed with the current quote, which the player must see and accept (tap Reserve again) before a retry.
 * The client never computes or edits an amount it sends: it returns the object it was given.
 *
 * Deployment order: 0130 first, then this website. A website meeting a database without 0130 (PostgREST PGRST202)
 * fails CLOSED ("being updated"); it falls back to the unquoted functions only when NEXT_PUBLIC_UNQUOTED_BOOKING=1 is
 * set deliberately (a rollback of 0130 with this website still live). */
export type BookingQuote = {
  v: 1; court_id: string; start_at: string; end_at: string; payment_mode: "simulated" | "at_desk" | "fee_online";
  currency: string; court_price: number; platform_fee: number; online_amount: number; at_club_amount: number; total: number;
};
export const BOOKING_UPDATING = "Booking is being updated. Try again in a few minutes.";
export const NO_PRICE = "No price is set for this time yet. The club has to add a price rule.";
export const PRICE_UNREADABLE = "Could not load the price.";
const unquotedAllowed = () => process.env.NEXT_PUBLIC_UNQUOTED_BOOKING === "1";
const MODES = ["simulated", "at_desk", "fee_online"];
const AMOUNTS = ["court_price", "platform_fee", "online_amount", "at_club_amount", "total"] as const;

/** The quote as the database sent it, or null if it is not one (then nothing is shown or sent). */
export function asQuote(x: unknown): BookingQuote | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const q = x as Record<string, unknown>;
  if (q.v !== 1 || typeof q.court_id !== "string" || typeof q.start_at !== "string" || typeof q.end_at !== "string") return null;
  if (typeof q.payment_mode !== "string" || !MODES.includes(q.payment_mode) || typeof q.currency !== "string") return null;
  if (AMOUNTS.some((k) => typeof q[k] !== "number" || !Number.isFinite(q[k] as number) || (q[k] as number) < 0)) return null;
  return x as BookingQuote;
}

type QuoteResult = { ok: true; quote: BookingQuote } | { ok: false; message: string; offline?: boolean };

/** The authoritative quote for one court and time (what the panel shows and what Reserve sends back). */
export async function loadQuote(o: { clubId: string; courtId: string; start: Date; end: Date }): Promise<QuoteResult> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("booking_quote", { p_court: o.courtId, p_start: o.start.toISOString(), p_end: o.end.toISOString() });
  if (error?.code === "PGRST202" && unquotedAllowed()) return legacyQuote(o);
  if (error?.code === "PGRST202") return { ok: false, message: BOOKING_UPDATING };
  if (error) return isNetworkFailure(error.message) ? { ok: false, message: BOOKING_OFFLINE, offline: true }
    : { ok: false, message: (error.message ?? "").includes("no_price_rule") ? NO_PRICE : PRICE_UNREADABLE };
  const quote = asQuote(data);
  return quote ? { ok: true, quote } : { ok: false, message: PRICE_UNREADABLE };
}

/** Only with NEXT_PUBLIC_UNQUOTED_BOOKING=1: the pre-0130 price and mode, shaped as a quote for the panel. */
async function legacyQuote(o: { clubId: string; courtId: string; start: Date; end: Date }): Promise<QuoteResult> {
  const supabase = createClient();
  const range = { p_court: o.courtId, p_start: o.start.toISOString(), p_end: o.end.toISOString() };
  const [{ data: price, error }, { data: club }] = await Promise.all([
    supabase.rpc("quote_price", { p_court: o.courtId, p_start: o.start.toISOString(), p_end: o.end.toISOString() }),
    supabase.from("clubs").select("payment_mode, service_fee_usd").eq("id", o.clubId).single(),
  ]);
  if (error || price == null || !club) return { ok: false, message: (error?.message ?? "").includes("no_price_rule") ? NO_PRICE : PRICE_UNREADABLE };
  const court = Number(price);
  const mode = (club.payment_mode ?? "simulated") as BookingQuote["payment_mode"];
  const fee = mode === "at_desk" ? 0 : Number(club.service_fee_usd);
  return { ok: true, quote: { v: 1, court_id: range.p_court, start_at: range.p_start, end_at: range.p_end, payment_mode: mode, currency: "USD",
    court_price: court, platform_fee: fee, online_amount: mode === "simulated" ? court + fee : mode === "fee_online" ? fee : 0,
    at_club_amount: mode === "simulated" ? 0 : court, total: court + fee } };
}

export type ReserveQuotedResult = { ok: true; value: Reserved } | { ok: false; priceChanged: BookingQuote } | Failed;

/** Reserve at exactly the accepted quote. price_changed: nothing was recorded; show the new quote, and only a new tap on
 *  Reserve (the player accepting it) sends it. The same token may be reused for that retry. */
export async function reserveQuoted(o: { clubId: string; courtId: string; start: Date; end: Date; token: string; quote: BookingQuote }): Promise<ReserveQuotedResult> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("reserve_quoted", {
    p_court: o.courtId, p_start: o.start.toISOString(), p_end: o.end.toISOString(), p_token: o.token, p_quote: o.quote,
  });
  if (error?.code === "PGRST202") {
    if (unquotedAllowed()) return reserve({ mode: o.quote.payment_mode, clubId: o.clubId, courtId: o.courtId, start: o.start, end: o.end, token: o.token });
    return { ok: false, message: BOOKING_UPDATING, code: "quoted_booking_unavailable" };
  }
  if (error) return failed(error);
  const r = (data ?? {}) as { result?: string; booking_id?: string; payment_id?: string | null; status?: string; quote?: unknown };
  if (r.result === "price_changed") {
    const q = asQuote(r.quote);
    return q ? { ok: false, priceChanged: q } : { ok: false, message: PRICE_UNREADABLE };
  }
  if (!r.booking_id || (r.result !== "booked" && r.result !== "held" && r.result !== "ended")) return { ok: false, message: "unexpected_answer" };
  // a hold still waiting for its payment goes to payment; anything else (confirmed, or 'ended': a replayed token whose
  // booking has since expired, been released or cancelled) goes to the booking, which shows its real state
  const pay = r.result === "held" && r.payment_id && (r.status ?? "pending") === "pending";
  return { ok: true, value: { bookingId: r.booking_id, href: pay ? `/pay/${r.booking_id}` : `/bookings/${r.booking_id}?new=1` } };
}

/** The words for a price that changed before anything was booked. */
export function priceChangedText(before: BookingQuote | null, after: BookingQuote): string {
  const m = (n: number) => `$${n.toFixed(2)}`;
  const was = before ? ` (it was ${m(before.total)}${before.payment_mode !== after.payment_mode ? ", paid differently" : ""})` : "";
  return `The price changed to ${m(after.total)}${was}. Nothing was booked. Check the new price and tap Reserve to accept it.`;
}

/** A fresh idempotency token for one reservation attempt. */
export const newToken = () => crypto.randomUUID();

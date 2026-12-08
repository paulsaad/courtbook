import { supabase } from "./supabase";
import { classify, type Failure } from "./errors";

/**
 * The authoritative booking quote (Main's 0130, #350): every amount the player commits to, from one database answer.
 * The app shows it, the player accepts it, and the SAME object goes back to reserve_quoted, which books only if what the
 * reservation actually recorded equals it, inside the reservation transaction. Nothing else is transaction-safe: the
 * app never books without an accepted quote, and never falls back to the unquoted functions.
 *
 * Parsing fails closed: a quote with any field missing, of the wrong kind, negative, with more than two decimals, or
 * whose amounts do not add up for its payment model is not a quote (null), and nothing can be booked with it.
 */
export type PaymentModel = "simulated" | "fee_online" | "at_desk";
export type Quote = {
  v: 1; court_id: string; start_at: string; end_at: string; payment_mode: PaymentModel; currency: string;
  court_price: number; platform_fee: number; online_amount: number; at_club_amount: number; total: number;
};

const MONEY = ["court_price", "platform_fee", "online_amount", "at_club_amount", "total"] as const;
const cents = (n: number) => Math.round(n * 100);

export function parseQuote(x: unknown): Quote | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const q = x as Record<string, unknown>;
  if (q.v !== 1) return null;
  for (const f of ["court_id", "start_at", "end_at", "currency"]) if (typeof q[f] !== "string" || !q[f]) return null;
  if (q.payment_mode !== "simulated" && q.payment_mode !== "fee_online" && q.payment_mode !== "at_desk") return null;
  // WS3: the only currency MatchSlot prices in; an unknown one is never shown or accepted
  if (q.currency !== "USD") return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q.court_id as string)) return null;
  if (Number.isNaN(Date.parse(q.start_at as string)) || Number.isNaN(Date.parse(q.end_at as string))) return null;
  for (const f of MONEY) {
    const n = q[f];
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return null;
  }
  const m = q as unknown as Quote;
  // the amounts must be the ones this payment model implies (Main's booking_quote): never trust a sum we cannot explain
  if (cents(m.total) !== cents(m.court_price) + cents(m.platform_fee)) return null;
  if (cents(m.online_amount) + cents(m.at_club_amount) !== cents(m.total)) return null;
  const online = m.payment_mode === "simulated" ? m.total : m.payment_mode === "fee_online" ? m.platform_fee : 0;
  if (cents(m.online_amount) !== cents(online)) return null;
  if (m.payment_mode === "at_desk" && cents(m.platform_fee) !== 0) return null;
  return m;
}

/** Same money, model and currency (what reserve_quoted compares), in cents. */
export function sameQuote(a: Quote, b: Quote): boolean {
  return a.payment_mode === b.payment_mode && a.currency === b.currency && MONEY.every((f) => cents(a[f]) === cents(b[f]));
}

/** What the panel showed before an authoritative quote existed: the court price, the online fee shown (or none), the model. */
export type Shown = { price: number | null; fee?: number | null; mode?: string | null };
/** Whether a fresh quote says exactly what the player was shown. Unknown shown amounts never match. */
export function matchesShown(q: Quote, shown: Shown): boolean {
  if (shown.price == null || cents(shown.price) !== cents(q.court_price)) return false;
  if (cents(shown.fee ?? 0) !== cents(q.platform_fee)) return false;
  return !shown.mode || shown.mode === q.payment_mode;
}

export type QuoteRead = { kind: "ok"; quote: Quote } | { kind: "unavailable" } | { kind: "failed"; failure: Failure };
const missingFn = (e: unknown) => (e as { code?: unknown } | null)?.code === "PGRST202";

/**
 * A fresh quote for one court, start and end. "unavailable": this server has no booking_quote (before 0130), or its
 * answer is not a quote: booking is refused, never sent unquoted. Each call asks again (no remembered capability).
 */
export async function fetchQuote(courtId: string, start: Date, end: Date, token?: string): Promise<QuoteRead> {
  try {
    let b = supabase.rpc("booking_quote", { p_court: courtId, p_start: start.toISOString(), p_end: end.toISOString() });
    if (token) b = b.setHeader("Authorization", `Bearer ${token}`);
    const { data, error } = await b;
    if (error) return missingFn(error) ? { kind: "unavailable" } : { kind: "failed", failure: classify(error) };
    const q = parseQuote(data);
    if (!q || q.court_id !== courtId || Date.parse(q.start_at) !== start.getTime() || Date.parse(q.end_at) !== end.getTime()) return { kind: "unavailable" };
    return { kind: "ok", quote: q };
  } catch (e) {
    return { kind: "failed", failure: classify(e) };
  }
}

export const BOOKING_UNAVAILABLE = "Booking is being updated. Try again in a few minutes. Nothing was booked.";

const usd = (n: number) => `$${n.toFixed(2)}`;
/** The breakdown as lines a person reads (and a screen reader speaks), for any payment model. */
export function quoteLines(q: Pick<Quote, "payment_mode" | "court_price" | "platform_fee" | "online_amount" | "at_club_amount" | "total">): string[] {
  if (q.payment_mode === "at_desk") return [`Court: ${usd(q.court_price)}, paid at the club`];
  if (q.payment_mode === "fee_online") {
    return [`Court: ${usd(q.court_price)}, paid at the club`, `Booking fee: ${usd(q.platform_fee)}, paid in the app`, `Total: ${usd(q.total)}`];
  }
  return [`Court: ${usd(q.court_price)}`, `Booking fee: ${usd(q.platform_fee)}`, `Total: ${usd(q.total)}, paid in the app`];
}

const MODEL_WORDS: Record<PaymentModel, string> = {
  at_desk: "everything is paid at the club", fee_online: "the court is paid at the club and a booking fee in the app", simulated: "everything is paid in the app",
};

/**
 * What the player is asked when the price changed (before booking, or refused by the database): nothing was booked; the
 * complete new breakdown, what changed, and an explicit accept. `before` may be a quote or what the panel showed.
 */
export function priceChangeText(before: { court_price: number | null; platform_fee: number | null; payment_mode?: string | null }, now: Quote, minutes: number) {
  const changes: string[] = [];
  if (before.payment_mode && before.payment_mode !== now.payment_mode) changes.push(`How you pay has changed: now ${MODEL_WORDS[now.payment_mode]}.`);
  if (before.court_price == null || cents(before.court_price) !== cents(now.court_price)) {
    changes.push(`The court now costs ${usd(now.court_price)} for ${minutes} min${before.court_price != null ? ` (it was ${usd(before.court_price)})` : ""}.`);
  }
  if (cents(before.platform_fee ?? 0) !== cents(now.platform_fee)) {
    changes.push(cents(before.platform_fee ?? 0) === 0 ? `There is now a booking fee of ${usd(now.platform_fee)}.`
      : cents(now.platform_fee) === 0 ? `There is no longer a booking fee (it was ${usd(before.platform_fee!)}).`
      : `The booking fee is now ${usd(now.platform_fee)} (it was ${usd(before.platform_fee!)}).`);
  }
  if (!changes.length) changes.push("The price was checked again.");
  return {
    title: "The price has changed",
    message: [...changes, "", ...quoteLines(now), "", "Nothing has been booked yet."].join("\n"),
    accept: `Accept ${usd(now.total)} and reserve`,
  };
}

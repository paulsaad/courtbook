import { reserve, type Attempt } from "../../lib/reserve";
import { fetchQuote } from "../../lib/quote";

/**
 * A reservation by a player who was shown the current authoritative quote and accepted it (what the club page does:
 * booking_quote, then reserve_quoted with that same object). On a server without 0130 the quote is unavailable and the
 * app sends nothing (refused): journeys that book need stage 080c5 or later.
 */
export async function reserveAsShown(a: Omit<Attempt, "quote">, opts: Parameters<typeof reserve>[1] = {}) {
  const q = await fetchQuote(a.courtId, a.start, a.end, opts.auth?.token);
  return reserve({ ...a, quote: q.kind === "ok" ? q.quote : null }, opts);
}

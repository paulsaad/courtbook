/**
 * Shortening a booking (draft 0148) — what the desk may choose, and the server's refusals in words. The server decides
 * everything else: the price of the new length (quote_move), what is still owed (new price − collected), and it refuses
 * when money already collected is more than the new price (D-SH1: no automatic refund, ever). This file never computes
 * money.
 */
export type ShortenChoice = { start: string; end: string; releasedBefore: [string, string] | null; releasedAfter: [string, string] | null };

/** New (start, end) pairs inside the booking, on the club's grid, at least the minimum length, strictly shorter.
 *  A booking that has started keeps its start; a start in the past is never offered. */
export function shortenChoices(b: { start_at: string; end_at: string }, grid: number, minMinutes: number, now: number): ShortenChoice[] {
  const s = Date.parse(b.start_at), e = Date.parse(b.end_at), g = grid * 60_000, min = minMinutes * 60_000;
  if (!(g > 0) || !(e > s) || e <= now) return [];
  const started = s <= now;
  const starts: number[] = started ? [s] : [];
  if (!started) for (let t = s; t <= e - min; t += g) if (t > now || t === s) starts.push(t);
  const out: ShortenChoice[] = [];
  for (const ns of starts) for (let ne = ns + min; ne <= e; ne += g) {
    if (ns === s && ne === e) continue;                     // not shorter
    if (started && ne <= now) continue;                     // never end it in the past
    const iso = (t: number) => new Date(t).toISOString();
    out.push({ start: iso(ns), end: iso(ne), releasedBefore: ns > s ? [iso(s), iso(ns)] : null, releasedAfter: ne < e ? [iso(ne), iso(e)] : null });
  }
  return out;
}

const TEXT: Record<string, string> = {
  collected_exceeds_new_price: "More money has been collected than the shorter booking costs. Nothing was changed. The owner must first record what is given back; there is no automatic refund.",
  paid_length_change: "This booking was paid online, so its length can't be changed here. Nothing was changed.",
  booking_changed_elsewhere: "Someone else changed this booking meanwhile. Nothing was changed. Pull down to see it as it is now.",
  price_changed: "The price for the new length changed. Nothing was changed. Check the price again.",
  not_shorter: "Choose a shorter time inside the booking.",
  outside_booking: "The new time must be inside the booking's current time.",
  bad_duration: "That length isn't allowed at this club.",
  not_on_grid: "Choose times on the club's booking grid.",
  start_in_past: "A started booking keeps its start time.",
  booking_ended: "This booking has ended. Nothing was changed.",
  not_confirmed: "Only a confirmed booking can be shortened.",
  request_conflict: "That change was already sent differently. Close the booking and open it again.",
  forbidden: "You no longer have access to this club.",
};
export function shortenErrorText(code: string | undefined): string {
  if (code) for (const k of Object.keys(TEXT)) if (code.includes(k)) return TEXT[k];
  return "We couldn't confirm the change. Pull down to refresh: if the booking shows the new time, it was saved. Don't send it again before checking.";
}

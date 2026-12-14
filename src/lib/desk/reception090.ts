/**
 * WS6 (15 Dec): the website side of three 0.9.0 reception contracts that until now only the app used. Same database
 * functions, same rules, same words as the app (Aux: mobile/lib/desk/shorten.ts, notes.ts). Nothing here decides money
 * or permission: the server does (require_club_rank, quote_move, collected_exceeds_new_price, …).
 *   draft 0145 → booking_notes_list / add_booking_note / withdraw_booking_note
 *   draft 0148 → shorten_booking (priced by quote_move)
 *   draft 0147 → club_staff_close / club_staff_close_check (read only)
 */

/* ---------- shorten (0148) ---------- */
export type ShortenChoice = { start: string; end: string; releasedBefore: [string, string] | null; releasedAfter: [string, string] | null };

/** New (start, end) pairs inside the booking, on the club's grid, at least the minimum length, strictly shorter.
 *  A booking that has started keeps its start; a start in the past is never offered. (Same rule as the app.) */
export function shortenChoices(b: { start_at: string; end_at: string }, grid: number, minMinutes: number, now: number): ShortenChoice[] {
  const s = Date.parse(b.start_at), e = Date.parse(b.end_at), g = grid * 60_000, min = minMinutes * 60_000;
  if (!(g > 0) || !(min > 0) || !(e > s) || e <= now) return [];
  const started = s <= now;
  const starts: number[] = started ? [s] : [];
  if (!started) for (let t = s; t <= e - min; t += g) if (t > now || t === s) starts.push(t);
  const out: ShortenChoice[] = [];
  const iso = (t: number) => new Date(t).toISOString();
  for (const ns of starts) for (let ne = ns + min; ne <= e; ne += g) {
    if (ns === s && ne === e) continue;          // not shorter
    if (started && ne <= now) continue;          // never end it in the past
    out.push({ start: iso(ns), end: iso(ne), releasedBefore: ns > s ? [iso(s), iso(ns)] : null, releasedAfter: ne < e ? [iso(ne), iso(e)] : null });
  }
  return out;
}

const SHORTEN_TEXT: Record<string, string> = {
  collected_exceeds_new_price: "More money has been collected than the shorter booking costs. Nothing was changed. The owner must first record what is given back; there is no automatic refund.",
  paid_length_change: "This booking was paid online, so its length can't be changed here. Nothing was changed.",
  booking_changed_elsewhere: "Someone else changed this booking meanwhile. Nothing was changed. Close it and open it again to see it as it is now.",
  price_changed: "The price for the new length changed. Nothing was changed. Choose the time again to see the new price.",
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
  if (code) for (const k of Object.keys(SHORTEN_TEXT)) if (code.includes(k)) return SHORTEN_TEXT[k];
  return "We couldn't confirm the change. The calendar has been read again: if the booking shows the new time, it was saved. Don't send it again before checking.";
}

/* ---------- staff notes (0145) ---------- */
export const NOTE_MAX = 500;
export type DeskNote = { note_id: number; body: string | null; created_at: string; created_by_name: string | null; mine: boolean;
  withdrawn_at: string | null; withdrawn_by_name: string | null; purged: boolean; can_withdraw: boolean };
const NOTE_TEXT: Record<string, string> = {
  note_empty: "Write something first.",
  note_too_long: `A note can be at most ${NOTE_MAX} characters.`,
  too_many_notes: "This booking already has 50 notes.",
  too_late_ask_owner: "Only its author can withdraw a note, within 24 hours. Ask the owner.",
  customer_removed: "This customer's details were removed: no new notes can be added.",
  request_conflict: "That note was already sent differently. Close the booking and open it again.",
  forbidden: "You no longer have access to this club's notes.",
};
export function noteErrorText(code: string | undefined): string {
  if (code) for (const k of Object.keys(NOTE_TEXT)) if (code.includes(k)) return NOTE_TEXT[k];
  return "That didn't work. If you're not sure the note was saved, read the notes again before writing it again.";
}

/* ---------- end-of-day staff close (0147, read only) ---------- */
export type StaffCloseRow = { profile_id: string | null; name: string | null; role: string | null; current_member: boolean;
  cash_cents: number; card_cents: number; voids_cents: number; refunds_cents: number; refunds_cash_cents: number; waivers_cents: number;
  adjustments_cents: number; entries: number; drawers: number; drawers_open: number; float_cents: number;
  expected_cents: number | null; counted_cents: number | null; difference_cents: number | null; difference_notes: string | null };
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
/** bigint columns arrive as numbers or strings; nothing is computed here */
export function staffCloseRows(data: unknown): StaffCloseRow[] {
  if (!Array.isArray(data)) return [];
  return data.map((r) => {
    const x = r as Record<string, unknown>;
    return { ...(x as unknown as StaffCloseRow), cash_cents: Number(x.cash_cents), card_cents: Number(x.card_cents), voids_cents: Number(x.voids_cents),
      refunds_cents: Number(x.refunds_cents), refunds_cash_cents: Number(x.refunds_cash_cents), waivers_cents: Number(x.waivers_cents),
      adjustments_cents: Number(x.adjustments_cents), entries: Number(x.entries), drawers: Number(x.drawers), drawers_open: Number(x.drawers_open),
      float_cents: Number(x.float_cents), expected_cents: n(x.expected_cents), counted_cents: n(x.counted_cents), difference_cents: n(x.difference_cents) };
  });
}
export function staffCloseErrorText(code: string | undefined): string {
  if (code?.includes("outside_money_window")) return "That day is older than this role may see.";
  if (code?.includes("forbidden")) return "A receptionist sees their own figures for today only; managers and owners see earlier days.";
  if (code?.includes("bad_range")) return "Choose today or an earlier day.";
  return "Couldn't read the day. Try again.";
}
export const usd = (cents: number) => `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;

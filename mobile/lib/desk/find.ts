import { asciiDigits, looksLikePhone, phoneDigits, phoneQuery } from "./phone";
import type { DeskBooking } from "./types";
// Find on every date (club_find_bookings, draft 0142, paged in 0143): pure helpers, shared by the screen and tests.
/** Main's findSearchable (src/lib/club/findQuery.ts), the database's own rule for club_find_bookings (draft 0151): only
 *  digits (any script) and phone punctuation → a phone, 3+ digits that matter (after +961 / 00961 / the leading 0);
 *  otherwise a name, 2+ characters. Mirrored so a short search is not sent. */
export function findSearchable(text: string): boolean {
  const q = text.trim();
  const digits = phoneQuery(q).length;
  if (looksLikePhone(q)) return digits >= 3;
  return q.length >= 2 || digits >= 3;
}
export const FIND_PAGE = 30;
/** "31–60 of 74": the server's total, never a silent cap. */
export function pageLabel(offset: number, shown: number, total: number): string {
  return total === 0 ? "No match" : `${offset + 1}–${offset + shown} of ${total}`;
}

/** WS9: the search term the server is asked for, once typing pauses (300 ms). Typing "fares khoury" at a normal pace
 *  asked the server 2 × 11 times; now about 2 × 1. An empty term applies at once (clearing never waits). */
export const FIND_DEBOUNCE_MS = 300;
export function debounceTerms(events: { at: number; text: string }[], ms = FIND_DEBOUNCE_MS): string[] {
  // which terms a debounced field would send, for the measured test: a term is sent when no keystroke follows within ms
  const out: string[] = [];
  events.forEach((e, i) => { const next = events[i + 1]; if (!next || next.at - e.at >= ms || e.text.trim() === "") out.push(e.text.trim()); });
  return out;
}

/** The day's bookings already loaded, matched like the website's matchBookings (findBooking.ts) and draft 0151. */
export function matchBooking(b: DeskBooking, who: { name: string | null; phone: string | null } | undefined, term: string): boolean {
  // the website's matchBookings (findBooking.ts) and the database's rule (draft 0151): Arabic-Indic digits, +961 / 00961 /
  // a leading 0, spaces and dashes all understood
  const q = term.trim().toLowerCase(), digits = phoneQuery(q);
  if (digits.length >= 3 && looksLikePhone(q)) return phoneDigits(who?.phone ?? b.guest_phone ?? "").includes(digits);
  if (q.length < 2) return false;
  return [b.guest_name, who?.name].some((n) => (n ?? "").toLowerCase().includes(q));
}

/** What to type when a search is too short: a phone typed with +961 / 00961 / 0 needs three digits AFTER the code. */
export function shortSearchHint(text: string): string {
  const q = text.trim();
  if (q && looksLikePhone(q) && asciiDigits(q).length >= 3 && phoneQuery(q).length < 3) return "Type at least three digits after the country code or the leading 0.";
  return "Type at least two letters or three digits.";
}

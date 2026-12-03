/**
 * WP8 M4 (Paul, 3 Dec: "minimal platform-fault refund admin action before real payments"). The admin records that a
 * booking failed because of a problem on MatchSlot's side (0114, admin_platform_fault): a confirmed booking is cancelled
 * now and any MatchSlot fee kept for it becomes owed back to the player (then listed under "fees to refund").
 * The database decides everything (admin only, note required, one decision per booking); this only reads the input
 * and words the answers.
 */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** A booking id, or a booking link (…/bookings/<id>), as pasted. Anything else: null. */
export function bookingRef(input: string): string | null {
  const t = input.trim();
  if (!t) return null;
  const m = t.match(UUID);
  if (!m) return null;
  // a bare id, or a link whose path names the booking; never an id taken from elsewhere in a longer text
  if (t.toLowerCase() === m[0].toLowerCase()) return m[0].toLowerCase();
  return /\/bookings\/[0-9a-f-]{36}(?:[/?#].*)?$/i.test(t) ? m[0].toLowerCase() : null;
}

export const NOTE_MIN = 3;
export const NOTE_MAX = 300;
export function noteOk(note: string): boolean {
  const n = note.trim().length;
  return n >= NOTE_MIN && n <= NOTE_MAX;
}

const KNOWN: Record<string, string> = {
  forbidden: "Only admins can record this.",
  note_required: `Write a short reason (${NOTE_MIN}–${NOTE_MAX} characters).`,
  not_found: "No booking has that reference.",
  already_decided: "A MatchSlot fault is already recorded for this booking. Nothing changed.",
  not_eligible: "Only a confirmed or cancelled booking can be recorded as our fault. Nothing changed.",
  nothing_to_refund: "That booking is already cancelled and no MatchSlot fee is kept for it: nothing to refund. Nothing changed.",
};
export const UNCERTAIN =
  "We couldn't confirm whether this was recorded. The page has been reloaded: check the fees to refund above before trying again. A second attempt is refused if the first one was recorded.";

/** The database's answer as one sentence. `uncertain`: the outcome is unknown (reload, check, then retry). */
export function faultError(message: string | null | undefined): { text: string; uncertain: boolean } {
  const key = Object.keys(KNOWN).find((k) => (message ?? "").includes(k));
  return key ? { text: KNOWN[key], uncertain: false } : { text: UNCERTAIN, uncertain: true };
}

/** What happened, from admin_platform_fault's answer { cancelled_now, refund_owed }. */
export function faultResult(r: { cancelled_now?: boolean; refund_owed?: boolean } | null | undefined): string {
  const parts = [r?.cancelled_now ? "The booking is cancelled and the player is told it was our fault." : "The booking was already cancelled; the player is told it was our fault."];
  parts.push(r?.refund_owed ? "The MatchSlot fee is now owed back: refund it in the provider's portal, then record it under fees to refund." : "No MatchSlot fee was kept for it, so nothing is owed back.");
  return parts.join(" ");
}

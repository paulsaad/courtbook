/**
 * WP8 M4 (Paul, 3 Dec: "minimal platform-fault refund admin action before real payments"). The admin records that a
 * booking failed because of a problem on MatchSlot's side (0114, admin_platform_fault): a confirmed booking is cancelled
 * now and any MatchSlot fee kept for it becomes owed back to the player (then listed under "fees to refund").
 * The database decides everything (admin only, note required, one decision per booking); this only reads the input
 * and words the answers.
 */
const UUID_ONLY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The only path a booking link has: /bookings/<id>, optionally with a trailing slash. */
const BOOKING_PATH = /^\/bookings\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;
/** MatchSlot's own website addresses; the page adds its own origin (staging or a preview). */
export const BOOKING_ORIGINS = ["https://matchslot.app", "https://www.matchslot.app", "https://staging.matchslot.app"] as const;

/**
 * A booking id, or a link to a booking on one of our own addresses, as pasted. The link is PARSED: its origin must be
 * one of `origins`, its path exactly /bookings/<id>; the id is that path segment, never a UUID found elsewhere in the
 * text, the query or the fragment. Anything else: null.
 */
export function bookingRef(input: string, origins: readonly string[] = BOOKING_ORIGINS): string | null {
  const t = input.trim();
  if (!t) return null;
  if (UUID_ONLY.test(t)) return t.toLowerCase();
  let url: URL;
  try { url = new URL(t); } catch { return null; }
  if (!origins.includes(url.origin) || url.username || url.password) return null;
  const m = url.pathname.match(BOOKING_PATH);
  return m ? m[1].toLowerCase() : null;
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

/** What the admin sees before deciding (read only; the admin may read every booking, payment and fee charge). */
export type FaultBooking = {
  id: string; status: string; start_at: string; end_at: string; fee_usd: number | string | null;
  clubs: { name: string; timezone: string } | null; courts: { name: string } | null;
  payments: { kind: string | null; status: string; fee_charges: { amount: number | string; currency: string; disposition: string }[] | null }[] | null;
};

const STATUS: Record<string, string> = {
  confirmed: "Confirmed", cancelled: "Cancelled", pending: "Waiting for payment", expired: "Expired", no_show: "No-show",
};
export function statusText(s: string): string { return STATUS[s] ?? s; }
/** Only these can be recorded (the database checks it again). */
export function eligible(s: string): boolean { return s === "confirmed" || s === "cancelled"; }

/** The MatchSlot fee for this booking, from its fee charges (per currency): kept, owed back, refunded. */
export function feeText(b: Pick<FaultBooking, "payments" | "fee_usd">): string {
  const sums = new Map<string, { kept: number; due: number; refunded: number }>();
  for (const p of b.payments ?? []) for (const c of p.fee_charges ?? []) {
    const t = sums.get(c.currency) ?? { kept: 0, due: 0, refunded: 0 };
    const a = Number(c.amount);
    if (c.disposition === "kept") t.kept += a; else if (c.disposition === "refund_due") t.due += a; else if (c.disposition === "refunded") t.refunded += a;
    sums.set(c.currency, t);
  }
  if (sums.size === 0) return Number(b.fee_usd ?? 0) > 0 ? `No MatchSlot fee was charged online (booking fee $${Number(b.fee_usd).toFixed(2)}, not taken)` : "No MatchSlot fee";
  return [...sums.entries()].map(([cur, t]) => [
    t.kept ? `${t.kept.toFixed(2)} ${cur} kept` : "", t.due ? `${t.due.toFixed(2)} ${cur} owed back` : "", t.refunded ? `${t.refunded.toFixed(2)} ${cur} refunded` : "",
  ].filter(Boolean).join(", ") || `0.00 ${cur}`).join("; ");
}

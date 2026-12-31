import { bookingState, stateText } from "./states";
import type { CancelledRow, DeskBooking, DeskMark, MoneyRow } from "./types";

/**
 * Pilot review item 5 (11 Dec): the day list grouped by what reception does next. Pure, so it is tested without
 * rendering. Every word comes from a server answer (bookings, desk_marks, club_money_day); a figure that was not read
 * says so, never "paid" or "$0".
 */
export type Section = "now" | "next" | "ended" | "cancelled";
export type Line = { b: DeskBooking; section: Section; arrival: string; arrivalUrgent: boolean; pay: string; who: string; app: boolean };

const usd = (c: number) => `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`;

export function payWords(m: MoneyRow | undefined, money: "ok" | "unread" | "hidden"): string {
  if (money === "hidden") return "";
  if (!m) return "payment not read";
  if (m.paid_online) return m.outstanding_cents > 0 ? `paid online · owes ${usd(m.outstanding_cents)}` : "paid online";
  if (m.due_cents === 0) return "nothing due";
  if (m.outstanding_cents > 0) return m.paid_cents > 0 ? `part paid · owes ${usd(m.outstanding_cents)}` : `owes ${usd(m.outstanding_cents)}`;
  if (m.refund_due_cents > 0) return `refund due ${usd(m.refund_due_cents)}`;
  return "paid";
}

export function dayLines(bookings: DeskBooking[], marks: Map<string, DeskMark>, money: Map<string, MoneyRow> | null, nowMs: number,
  courtOrder: (id: string) => number, moneyState: "ok" | "unread" | "hidden" = money ? "ok" : "unread"): Record<Section, Line[]> {
  const out: Record<Section, Line[]> = { now: [], next: [], ended: [], cancelled: [] };
  const sorted = [...bookings].sort((a, b) => a.start_at.localeCompare(b.start_at) || courtOrder(a.court_id) - courtOrder(b.court_id));
  for (const b of sorted) {
    const st = bookingState(b, marks.get(b.id), nowMs);
    const s = Date.parse(b.start_at), e = Date.parse(b.end_at);
    const section: Section = b.status === "cancelled" ? "cancelled" : e <= nowMs ? "ended" : s <= nowMs ? "now" : "next";
    const notArrived = section === "now" && st === "confirmed";
    const m = money?.get(b.id);
    // the name: the server's money row names the customer for staff (club_money_day: player's or guest's), else the
    // guest name on the booking; "App player" only when neither was read
    const who = m?.customer ?? b.guest_name ?? (b.player_id ? "App player" : "Booking");
    out[section].push({ b, section, arrival: notArrived ? "… not arrived yet" : stateText(st), arrivalUrgent: notArrived, pay: b.status === "cancelled" ? "" : payWords(m, moneyState), who, app: !!b.player_id });
  }
  return out;
}

/** The List's rows: the active bookings, plus the cancelled ones not already among them (status "cancelled"; no money, no phone). */
export function mergeCancelled(active: DeskBooking[], cancelled: CancelledRow[]): DeskBooking[] {
  const seen = new Set(active.map((b) => b.id));
  return [...active, ...cancelled.filter((r) => !seen.has(r.id)).map((r): DeskBooking => ({
    id: r.id, court_id: r.court_id, player_id: null, guest_name: r.guest_name, guest_phone: null, start_at: r.start_at, end_at: r.end_at,
    status: "cancelled", source: "", price_usd: null, fee_usd: null, hold_expires_at: null, cancelled_at: r.cancelled_at,
  } as DeskBooking))];
}

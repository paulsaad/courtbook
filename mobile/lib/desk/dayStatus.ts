import type { DeskBooking, DeskMark } from "./types";
import type { OutsideRow } from "./hours";
import type { StaffCloseRow } from "./source";

/**
 * WS3 (pilot campaign): the reception dashboard's operational lines, from server answers only. Nothing here adds up
 * money: drawer figures are club_staff_close's own rows (draft 0147; a receptionist receives only their own row today,
 * a manager or owner every person's), and "reconciled" is club_staff_close_check's answer, never computed here.
 */
export type Arrival = { booking: DeskBooking; state: "arrived" | "no_show" | "waiting" | "unknown"; startsInMin: number };

/** Bookings starting within `windowMin` (or started and not yet ended), soonest first, with their arrival state.
 *  Without marks (not read) the state is "unknown", never "waiting". */
export function arrivals(bookings: DeskBooking[], marks: DeskMark[] | null, nowMs: number, windowMin = 60): Arrival[] {
  const by = new Map((marks ?? []).map((m) => [m.booking_id, m]));
  return bookings
    .filter((b) => b.status === "confirmed" || b.status === "no_show")
    .filter((b) => Date.parse(b.end_at) > nowMs && Date.parse(b.start_at) <= nowMs + windowMin * 60_000)
    .sort((a, b) => a.start_at.localeCompare(b.start_at))
    .map((b) => {
      const m = by.get(b.id);
      const state: Arrival["state"] = marks === null ? "unknown" : b.status === "no_show" || m?.no_show_at ? "no_show" : m?.arrived_at ? "arrived" : "waiting";
      return { booking: b, state, startsInMin: Math.round((Date.parse(b.start_at) - nowMs) / 60_000) };
    });
}

/** Bookings kept although the hours changed (club_bookings_outside_hours_list): only those still ahead matter today. */
export function outsideAhead(rows: OutsideRow[], nowMs: number): OutsideRow[] {
  return rows.filter((r) => Date.parse(r.end_at) > nowMs && r.status !== "cancelled");
}

export type DrawerLine = { id: string; name: string; open: number; difference: number | null; notes: string | null; current: boolean };
/** Drawer lines as the server sent them: open drawers first, then closed ones with a counted difference. */
export function drawerLines(rows: StaffCloseRow[]): DrawerLine[] {
  return rows
    .filter((r) => r.drawers_open > 0 || (r.difference_cents !== null && r.difference_cents !== 0))
    .map((r, i) => ({ id: r.profile_id ?? `unknown-${i}`, name: r.name ?? "Former staff", open: r.drawers_open, difference: r.difference_cents, notes: r.difference_notes, current: r.current_member }))
    .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
}

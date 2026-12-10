import { friendlyError } from "../../shared/types";
import type { DeskBooking, DeskMark } from "./types";

/**
 * Check-in at the desk (Main's draft 0143): mark_arrived (today only, idempotent), undo_arrived, undo_no_show (within
 * club090.no_show_undo_hours, 24). Which buttons a booking offers is decided here from what the server answered; the
 * server decides again on every tap and its refusals are shown in words (never its raw text).
 */
export type CheckInActions = { arrive: boolean; undoArrive: boolean; noShow: boolean; undoNoShow: boolean; arrivedAt: string | null };

export function checkInActions(b: Pick<DeskBooking, "status" | "start_at" | "end_at">, mark: DeskMark | undefined, isToday: boolean, now: number): CheckInActions {
  const arrivedAt = mark?.arrived_at ?? null;
  const confirmed = b.status === "confirmed";
  const started = Date.parse(b.start_at) <= now, ended = Date.parse(b.end_at) <= now;
  const undoUntil = mark?.no_show_undo_until ? Date.parse(mark.no_show_undo_until) : NaN;
  return {
    arrivedAt,
    arrive: confirmed && isToday && !arrivedAt,
    undoArrive: confirmed && !!arrivedAt,
    // a guest who arrived is never a no-show (the server refuses `arrived` too)
    noShow: confirmed && started && !ended && !arrivedAt,
    undoNoShow: b.status === "no_show" && Number.isFinite(undoUntil) && undoUntil > now,
  };
}

const TEXT: Record<string, string> = {
  not_today: "Arrivals can only be marked on the day of the booking.",
  is_no_show: "This booking is marked as a no-show. Undo the no-show first.",
  not_confirmed: "Only a confirmed booking can be checked in.",
  arrived: "The guest has arrived, so this can't be a no-show. Undo the arrival first if that was a mistake.",
  too_late_to_undo: "A no-show can only be undone within 24 hours. Ask the owner.",
  not_no_show: "This booking isn't marked as a no-show any more. Pull down to refresh.",
  outside_opening_hours: "That time is outside the club's opening hours.",
  not_on_grid: "That start time isn't on the club's booking grid.",
  search_too_short: "Type at least 2 letters of a name, or 3 digits of a phone number.",
};
export function deskErrorText(code: string | undefined): string {
  if (code) for (const k of Object.keys(TEXT)) if (code.includes(k)) return TEXT[k];
  return friendlyError(code);
}

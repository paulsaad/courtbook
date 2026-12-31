import { friendlyError } from "../../shared/types";
import type { DeskBooking, DeskMark } from "./types";

/**
 * Check-in at the desk (Main's draft 0143): mark_arrived (today only, idempotent), undo_arrived, undo_no_show (within
 * club090.no_show_undo_hours, 24). Which buttons a booking offers is decided here from what the server answered; the
 * server decides again on every tap and its refusals are shown in words (never its raw text).
 */
export type CheckInActions = { arrive: boolean; undoArrive: boolean; noShow: boolean; undoNoShow: boolean; arrivedAt: string | null;
  /** Draft 0146: arrival registered through register_late_arrival (after the end, or reversing a same-day no-show). */
  late: boolean };

export function checkInActions(b: Pick<DeskBooking, "status" | "start_at" | "end_at">, mark: DeskMark | undefined, isToday: boolean, now: number): CheckInActions {
  const arrivedAt = mark?.arrived_at ?? null;
  const confirmed = b.status === "confirmed";
  const started = Date.parse(b.start_at) <= now, ended = Date.parse(b.end_at) <= now;
  const undoUntil = mark?.no_show_undo_until ? Date.parse(mark.no_show_undo_until) : NaN;
  return {
    arrivedAt,
    // Paul, 10 Dec: the same club day, also after the end or after a same-day no-show (0146 reverses it)
    arrive: (confirmed || b.status === "no_show") && isToday && !arrivedAt,
    late: isToday && !arrivedAt && (b.status === "no_show" || (confirmed && ended)),
    undoArrive: confirmed && !!arrivedAt,
    // a guest who arrived is never a no-show (the server refuses `arrived` too). Also after the end, as on the website
    // (DayCalendar: `started && !arrived`) and as mark_no_show allows (0139: status, arrival, start only): Paul's rule, an
    // ended booking without check-in keeps the no-show procedure (25 Dec parity finding A7-1)
    noShow: confirmed && started && !arrivedAt,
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
  // the court-overlap constraint itself (only ever raised by an overlap on the same court; draft 0146 reversing a no-show
  // whose time was booked again is the known case until Main returns a contract code). Neutral on purpose: it is also
  // what any other desk write would hit on an overlap.
  no_double_booking_court: "That time on this court is already booked by someone else. Nothing was changed.",
  // Main's 0143/0146 (11 Dec): a no-show freed the court and it was booked since — the contract code replacing the raw error
  court_rebooked: "After the no-show, this court was booked by someone else for that time, so the arrival can't be registered on it. Nothing was changed.",
  coach_rebooked: "After the no-show, the coach was booked by someone else for that time. Nothing was changed.",
  money_would_change: "Registering the arrival would change what is owed, so it was refused. Nothing was changed. Use the money screen instead.",
  request_conflict: "That request was already used for another booking. Close this screen and try again.",
  search_too_short: "Type at least 2 letters of a name, or 3 digits of a phone number.",
};
export function deskErrorText(code: string | undefined): string {
  if (code) for (const k of Object.keys(TEXT)) if (code.includes(k)) return TEXT[k];
  return friendlyError(code);
}

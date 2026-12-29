/**
 * Paul's decision E3 (12 Dec; Main #441, draft 0146 trigger arrived_cancel_needs_reason): a booking that is checked in
 * can no longer be cancelled the ordinary way. A manager or the owner cancels it after check-in, with a reason code
 * (club_cancel_after_arrival, 0142, rank ≥ 2) — on the website and, since G1 (24 Dec, club parity), here too, with the
 * website's reasons and words. A receptionist is asked to call a manager or the owner. The server decides again on every
 * call (rank, status, check-in, reason) and decides the money; this only keeps the phone from offering a button the
 * server would refuse.
 */
export type CancelOffer = { kind: "ordinary" } | { kind: "after_arrival" } | { kind: "checked_in"; note: string } | { kind: "none" };

export function cancelOffer(ended: boolean, arrivedAt: string | null | undefined, rank: string): CancelOffer {
  // Checked in: offered also after the end, as on the website (DayCalendar: `checkedIn` has no end condition) and as the
  // server allows (0142 checks status and check-in only) — "Checked in by mistake" is often found after the session.
  // Not checked in and ended: nothing, as before (the app's own rule for the ordinary cancellation; no-show applies).
  if (!arrivedAt) return ended ? { kind: "none" } : { kind: "ordinary" };
  if (rank === "owner" || rank === "manager") return { kind: "after_arrival" };
  return { kind: "checked_in", note: "Checked in, so it can't be cancelled here. Ask a manager or the owner: they can cancel it with a reason." };
}

/** cancel_after_arrival_reason_codes() (0142), in the website's order and words (DayCalendar.tsx). */
export const ARRIVED_CANCEL_REASONS: readonly { code: string; label: string }[] = [
  { code: "court_unusable", label: "The court became unusable" },
  { code: "weather", label: "Weather" },
  { code: "injury_or_emergency", label: "Injury or emergency" },
  { code: "club_closed_unexpectedly", label: "The club closed unexpectedly" },
  { code: "checked_in_in_error", label: "Checked in by mistake" },
];

/** The website's explanation before the reason (DayCalendar.tsx), word for word. */
export const ARRIVED_CANCEL_NOTE = "The customer has checked in. Cancel only for a reason the club is responsible for: the customer then owes nothing, and anything they paid is owed back (the owner hands it back).";

/** club_cancel_after_arrival's refusals (Main, 24 Dec). Here, not in the desk's shared table: "not_confirmed" and
 *  "not_found" mean something else on the check-in and payment paths. */
const REFUSAL: Record<string, string> = {
  not_arrived: "This booking isn't checked in. Use the ordinary cancellation.",
  not_confirmed: "This booking is no longer active.",
  bad_cancel_reason: "Choose why the booking is being cancelled after check-in.",
  request_conflict: "That request was already used for something else. Close this screen and try again.",
  request_required: "That didn't work. Try again.",
  forbidden: "Only a manager or the owner can cancel a booking after check-in.",
  not_found: "This booking isn't at a club you work at any more.",
};
export function arrivedCancelRefusal(code: string | undefined): string | null {
  if (code) for (const k of Object.keys(REFUSAL)) if (code.includes(k)) return REFUSAL[k];
  return null;
}

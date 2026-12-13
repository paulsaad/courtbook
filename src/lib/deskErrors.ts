import { friendlyError } from "./types";

/** Staff desk actions on one booking (M1, 0125): `not_found` means the booking is gone or is no longer at a club this
 *  account staffs. The generic table's `not_found` text is about payment holds, which would mislead here. */
export function deskBookingErrorText(message: string | undefined): string {
  if ((message ?? "").includes("not_found")) return "This booking isn't available to you any more. The calendar shows what is saved now.";
  return friendlyError(message);
}

/** R4 (draft 0143): the desk's arrival and no-show actions. */
export function deskMarkErrorText(message: string | undefined): string {
  const m = message ?? "";
  if (m.includes("arrived")) return "They have already checked in, so this can't be a no-show. Undo the arrival first if that was a mistake.";
  if (m.includes("is_no_show")) return "This booking is marked as a no-show. Undo the no-show first.";
  if (m.includes("not_today")) return "Arrivals can only be marked on the day of the booking.";
  if (m.includes("too_late_to_undo")) return "This no-show was marked too long ago to undo here. Ask the club manager.";
  if (m.includes("not_no_show")) return "This booking is no longer a no-show. The calendar shows what is saved now.";
  if (m.includes("not_started")) return "A booking can only be a no-show once it has started.";
  return deskBookingErrorText(message);
}

import { friendlyError } from "./types";

/** Staff desk actions on one booking (M1, 0125): `not_found` means the booking is gone or is no longer at a club this
 *  account staffs. The generic table's `not_found` text is about payment holds, which would mislead here. */
export function deskBookingErrorText(message: string | undefined): string {
  if ((message ?? "").includes("not_found")) return "This booking isn't available to you any more. The calendar shows what is saved now.";
  return friendlyError(message);
}

import { describe, expect, it } from "vitest";
import { deskBookingErrorText } from "./deskErrors";
import { friendlyError } from "./types";

// M1 (0125): club_cancel_booking answers not_found both for a missing booking and for one at a club the caller does not
// staff. The desk must not show the payment-hold wording of the generic not_found.
describe("deskBookingErrorText", () => {
  it("explains not_found as the booking no longer being available, not a payment hold", () => {
    const t = deskBookingErrorText("not_found");
    expect(t).toContain("isn't available to you");
    expect(t).not.toMatch(/payment|hold/i);
    expect(friendlyError("not_found")).toMatch(/Payment/);   // the control: the generic text is the misleading one
  });
  it("falls back to the generic text for everything else", () => {
    expect(deskBookingErrorText("booking_started")).toBe(friendlyError("booking_started"));
    expect(deskBookingErrorText(undefined)).toBe(friendlyError(undefined));
  });
});

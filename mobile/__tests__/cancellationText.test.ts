/**
 * 4 Dec visual review: "Free until …" must not read as a full refund when the MatchSlot booking fee is kept on a
 * player's cancellation (D1). Wording only; cancel_booking decides.
 */
import { bookingCancelRow, cancellationText, feeKeptOnCancel } from "../lib/cancellationText";

describe("cancellation wording: the court's free cancellation and the MatchSlot fee are told apart", () => {
  test("fee_online with a fee: the free cancellation is the court's, and the fee is not refunded", () => {
    const t = cancellationText("fee_online", "1.00", 6);
    expect(t).toEqual({
      label: "Court cancellation",
      value: "The court is free to cancel until 6 h before. The MatchSlot booking fee is not refunded if you cancel",
      stat: "Free court cancellation",
      head: "Court free to cancel up to 6 h before",
    });
    expect(feeKeptOnCancel("fee_online", 1)).toBe(true);
  });
  test.each([["at_desk", 1], ["fee_online", 0], ["fee_online", null]] as const)("%s with fee %s: nothing is paid through the app, no refund promised", (mode, fee) => {
    const t = cancellationText(mode, fee, 6);
    expect(t.label).toBe("Cancellation");
    expect(t.value).toBe("Free until 6 h before. Nothing is paid through MatchSlot");
    expect(t.value).not.toMatch(/refund/);
    expect(feeKeptOnCancel(mode, fee)).toBe(false);
  });
  test.each(["simulated", "whish", null])("%s (paid online in full): the existing rule is unchanged", (mode) => {
    expect(cancellationText(mode, 1, 6)).toEqual({ label: "Free cancellation", value: "Until 6 h before; no refund after", stat: "Free cancellation", head: "Free cancellation up to 6 h before" });
  });
  test("the booking screen's row, as the website's ticket: court and fee told apart; the fee sentence once paid", () => {
    expect(bookingCancelRow(true, true, 6, true)).toEqual({ label: "Court cancellation", note: "6 hours before you play. The MatchSlot booking fee is not refunded if you cancel" });
    expect(bookingCancelRow(true, true, 6, false)).toEqual({ label: "Court cancellation", note: "6 hours before you play" });
    expect(bookingCancelRow(false, true, 6, true)).toEqual({ label: "Cancellation", note: "6 hours before you play" });
    expect(bookingCancelRow(true, false, 6, true)).toEqual({ label: "Court cancellation", note: "Less than 6 h before start. Please tell the club. The MatchSlot booking fee is not refunded if you cancel" });
    expect(bookingCancelRow(false, false, 6)).toEqual({ label: "Cancellation", note: "Less than 6 h before start. Please tell the club" });
  });
  test("no em dash in any of it", () => {
    for (const mode of ["fee_online", "at_desk", "simulated"]) for (const s of Object.values(cancellationText(mode, 1, 6))) expect(s).not.toContain("—");
  });
});

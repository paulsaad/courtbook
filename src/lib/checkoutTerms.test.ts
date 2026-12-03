import { describe, expect, it } from "vitest";
import { REFUND_DUE_NOTE, bookingFeeLine, feeOnlyCheckout, formatMoney, noFeeTaken, refundLines } from "./checkoutTerms";

describe("feeOnlyCheckout (shared with the app)", () => {
  const t = feeOnlyCheckout({ price: 30, fee: 1, cutoffHours: 6, clubName: "Batroun Padel" });
  it("the court at the club, the fee online, in that order, and the total of both", () => {
    expect(t.lines).toEqual([{ label: "Court — pay Batroun Padel at the club", amount: "$30.00" }, { label: "Booking fee — pay online now", amount: "$1.00" }]);
    expect(t.total).toEqual({ label: "Total for this booking", amount: "$31.00" });
  });
  it("conditions: only the fee online; kept on the player's cancellation; refunded for the club, unconfirmed, our fault, extra charges", () => {
    const c = t.conditions.join(" ");
    expect(c).toMatch(/Only the \$1\.00 booking fee is paid online now/);
    expect(c).toMatch(/never charged online/);
    expect(c).toMatch(/If you cancel, the booking fee is not refunded/);
    expect(c).toMatch(/until 6 hours before the start/);
    for (const r of [/club cancels/, /can't be confirmed/, /problem on our side/, /charged more than once, the extra is refunded/]) expect(c).toMatch(r);
  });
});

describe("money per currency, never added; refund due vs refunded (review of ed48ca8)", () => {
  it("formats each amount in its own currency", () => {
    expect(formatMoney(1, "USD")).toBe("$1.00");
    expect(formatMoney(90000, "LBP")).toBe("LBP 90,000");
    expect(formatMoney(2.5, "EUR")).toBe("EUR 2.50");
  });
  it("a correct USD fee and an LBP charge owed back: one line, in LBP; nothing added across currencies", () => {
    expect(refundLines([{ currency: "LBP", kept: 0, owedBack: 90000, refunded: 0 }, { currency: "USD", kept: 1, owedBack: 0, refunded: 0 }]))
      .toEqual([{ label: "Refund due to you", amount: "LBP 90,000" }]);
  });
  it("obligations and completed refunds in two currencies: each on its own line; due before refunded", () => {
    expect(refundLines([{ currency: "LBP", kept: 0, owedBack: 0, refunded: 90000 }, { currency: "USD", kept: 1, owedBack: 1, refunded: 2 }])).toEqual([
      { label: "Refund due to you", amount: "$1.00" }, { label: "Refunded to you", amount: "LBP 90,000" }, { label: "Refunded to you", amount: "$2.00" }]);
  });
  it("nothing owed or refunded: no line", () => {
    expect(refundLines([{ currency: "USD", kept: 1, owedBack: 0, refunded: 0 }])).toEqual([]);
    expect(refundLines([])).toEqual([]);
  });
  it("the booking fee line follows the payment record only: never 'paid' without it; refund due is not refunded", () => {
    expect(bookingFeeLine("paid", 1).label).toBe("Booking fee — paid online");
    expect(bookingFeeLine("refund_due", 1).label).toBe("Booking fee — refund due");
    expect(bookingFeeLine("refunded", 1).label).toBe("Booking fee — refunded");
    for (const s of ["pending", "failed", "expired", null, undefined, "weird"]) expect(bookingFeeLine(s, 1).label).not.toMatch(/paid online|refund/);
  });
  it("failed or expired: 'not charged' only with the evidence; otherwise 'not confirmed' and the refund promise (review of bfdb39d)", () => {
    for (const s of ["failed", "expired"]) {
      expect(bookingFeeLine(s, 1)).toEqual({ label: "Booking fee — not confirmed", amount: "$1.00", note: "If you were charged, the fee will be refunded." });
      expect(bookingFeeLine(s, 1, true)).toEqual({ label: "Booking fee — not charged", amount: "$1.00" });
    }
    expect(bookingFeeLine("pending", 1).label).toBe("Booking fee — not confirmed yet");
  });
  it("noFeeTaken: every attempt refused or expired by the provider, or never sent, and nothing owed back", () => {
    expect(noFeeTaken([{ status: "failed", end_reason: "provider_failed" }, { status: "expired", end_reason: "provider_expired" }, { status: "expired", end_reason: "abandoned" }], 0)).toBe(true);
    expect(noFeeTaken([{ status: "expired", end_reason: "unknown_timeout" }], 0)).toBe(false);   // CourtBook's own timeout
    expect(noFeeTaken([{ status: "failed", end_reason: "provider_failed" }, { status: "succeeded", end_reason: null }], 0)).toBe(false);
    expect(noFeeTaken([{ status: "failed", end_reason: "provider_failed" }], 1)).toBe(false);     // something owed back
    expect(noFeeTaken([{ status: "expired", end_reason: null }], 0)).toBe(false);
  });
  it("no text says a refund is under way: 'refund due' is an obligation", () => {
    expect(REFUND_DUE_NOTE).toMatch(/shows as refunded once the refund has been completed/);
    expect(JSON.stringify(refundLines([{ currency: "USD", kept: 0, owedBack: 1, refunded: 0 }]))).not.toMatch(/being refunded|on its way/);
  });
});

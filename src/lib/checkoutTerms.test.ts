import { describe, expect, it } from "vitest";
import { extraPaymentLine, feeOnlyCheckout } from "./checkoutTerms";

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

describe("extraPaymentLine: a confirmed booking never hides money owed back", () => {
  it("owed back: says the booking is confirmed AND the amount being refunded", () => {
    expect(extraPaymentLine({ owedBackUsd: 1, refundedUsd: 0 })).toEqual({ label: "Extra payment — being refunded", amount: "$1.00",
      note: "Your booking is confirmed. You were charged more than once; $1.00 is being refunded to you." });
  });
  it("refunded: says so; nothing owed and nothing refunded: no line", () => {
    expect(extraPaymentLine({ owedBackUsd: 0, refundedUsd: 1 })?.label).toBe("Extra payment — refunded");
    expect(extraPaymentLine({ owedBackUsd: 0, refundedUsd: 0 })).toBeNull();
    expect(extraPaymentLine(null)).toBeNull();
  });
  it("owed back takes precedence over refunded", () => {
    expect(extraPaymentLine({ owedBackUsd: 2, refundedUsd: 1 })?.amount).toBe("$2.00");
  });
});

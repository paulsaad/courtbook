import { describe, expect, it } from "vitest";
import { courtAmount, knownPrice, panelText, usdShort } from "./courtPrice";
import { bookingPanelText } from "./fees";

describe("court price as a player reads it: never $0", () => {
  it("a price above 0 is known; missing, 0, negative or not a number is not", () => {
    expect(knownPrice(30)).toBe(30);
    expect(knownPrice("27.50")).toBe(27.5);
    for (const v of [null, undefined, "", 0, "0", -5, "abc"]) expect(knownPrice(v as never)).toBeNull();
  });
  it("amounts", () => {
    expect(usdShort(30)).toBe("$30");
    expect(usdShort(27.5)).toBe("$27.50");
    expect(courtAmount(30)).toBe("$30.00");
    expect(courtAmount(null)).toBe("Set by the club");
    expect(courtAmount("0.00")).toBe("Set by the club");
  });
});

describe("website booking panel: a quoted price of 0 at the club is never $0.00 (Aux, #199)", () => {
  const base = { mode: "at_desk", courtUsd: 30, serviceFeeUsd: 1, holdMinutes: 10, cutoffHours: 6, signedIn: true, busy: false };
  it("at the desk, and fee-online with no fee: the total reads 'Set by the club'", () => {
    expect(panelText({ ...base, courtUsd: 0 }).total).toBe("Set by the club");
    expect(panelText({ ...base, mode: "fee_online", serviceFeeUsd: 0, courtUsd: 0 }).total).toBe("Set by the club");
  });
  it("fee-online with a fee: the court line names no amount; the fee total is unchanged", () => {
    const t = panelText({ ...base, mode: "fee_online", courtUsd: 0 });
    expect(t.priceLine).toBe("Court price at the club + booking fee now");
    expect(t.total).toBe("$1.00");
  });
  it("a known price, a price still loading, and online modes are exactly the shared words", () => {
    for (const i of [base, { ...base, courtUsd: null }, { ...base, mode: "simulated", courtUsd: 0 }, { ...base, mode: "fee_online" }])
      expect(panelText(i)).toEqual(bookingPanelText(i));
  });
});

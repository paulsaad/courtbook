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

describe("WS5: online payment off for a real club (device test 12 Dec)", () => {
  const base = { courtUsd: 30, serviceFeeUsd: 2, holdMinutes: 10, cutoffHours: 6, signedIn: true, busy: false };
  it("a fee club or an online-paid club never offers online payment while it is off: the app's words, Reserve blocked", async () => {
    const { panelText, ONLINE_PAYMENT_UNAVAILABLE, ONLINE_PAYMENT_UNAVAILABLE_LABEL } = await import("./courtPrice");
    for (const mode of ["fee_online", "simulated"]) {
      const t = panelText({ ...base, mode, onlineOff: true });
      expect(t).toMatchObject({ button: ONLINE_PAYMENT_UNAVAILABLE_LABEL, footnote: ONLINE_PAYMENT_UNAVAILABLE, blocked: true });
      expect(JSON.stringify(t)).not.toMatch(/website|next update|pay online now|booking fee now/i);
    }
    expect(ONLINE_PAYMENT_UNAVAILABLE).toBe("Online payment for this club isn't available at the moment. Book at the club's desk or contact the club.");
  });
  it("a desk club, a free-fee club and an online club whose payment is on are unchanged", async () => {
    const { panelText } = await import("./courtPrice");
    expect(panelText({ ...base, mode: "at_desk", onlineOff: true }).blocked).toBeUndefined();
    expect(panelText({ ...base, mode: "fee_online", serviceFeeUsd: 0, onlineOff: true }).blocked).toBeUndefined();
    expect(panelText({ ...base, mode: "fee_online", onlineOff: false }).button).toMatch(/booking fee/);
  });
});

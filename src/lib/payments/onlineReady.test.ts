import { describe, expect, it, vi } from "vitest";

import { onlinePaymentOff, realOnlinePaymentReady } from "./onlineReady";

describe("WS5: whether a real club can take money online on this deployment", () => {
  it("never with the simulated provider (unset, empty or named) or whish (not implemented): online payment is off for real clubs", () => {
    for (const env of [{}, { PAYMENT_PROVIDER: "" }, { PAYMENT_PROVIDER: "simulated" }, { PAYMENT_PROVIDER: "whish" }, { PAYMENT_PROVIDER: "typo" }]) {
      expect(realOnlinePaymentReady(env)).toBe(false);
      expect(onlinePaymentOff(false, env)).toBe(true);
    }
  });
  it("a demo club is never 'off' (its simulated payment collects nothing)", () => {
    expect(onlinePaymentOff(true, {})).toBe(false);
  });
});

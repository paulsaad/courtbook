import { describe, expect, it } from "vitest";
import { courtAmount, knownPrice, usdShort } from "./courtPrice";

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

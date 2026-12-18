import { describe, expect, it } from "vitest";
import { beirutDate, beirutInstant, paidLabel, parseRange } from "./coaching";

describe("coaching helpers", () => {
  it("reads PostgREST ranges", () => {
    const r = parseRange('["2026-12-20 14:00:00+00","2026-12-20 15:30:00+00")');
    expect(r.start.toISOString()).toBe("2026-12-20T14:00:00.000Z");
    expect(r.end.toISOString()).toBe("2026-12-20T15:30:00.000Z");
  });
  it("Beirut wall clock to instant, winter (UTC+2) and summer (UTC+3)", () => {
    expect(beirutInstant("2026-12-20", "16:00").toISOString()).toBe("2026-12-20T14:00:00.000Z");
    expect(beirutInstant("2026-07-20", "16:00").toISOString()).toBe("2026-07-20T13:00:00.000Z");
    expect(beirutDate(new Date("2026-12-20T22:30:00Z"))).toBe("2026-12-21");
  });
  it("paid labels", () => {
    expect(paidLabel(30, 0)).toBe("Unpaid");
    expect(paidLabel(30, 10)).toBe("Part paid ($10 of $30)");
    expect(paidLabel(30, 30)).toBe("Paid");
  });
});

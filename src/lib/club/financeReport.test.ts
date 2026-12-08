import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { csvAmount, formatCents, parseReport, rangeAllowed, summarize, toCsv, type ReportDay } from "./financeReport";

const sample = JSON.parse(fs.readFileSync(path.join(__dirname, "../../../docs/club/finance-dashboard/sample-report.json"), "utf8"));
const day = (o: Partial<ReportDay> = {}): ReportDay => ({
  day: "2026-12-07", bookings_made: 0, bookings_played: 0, completed: 0, no_shows: 0, cancelled: 0,
  court_revenue_cents: 0, cash_received_cents: 0, other_received_cents: 0, online_received_cents: 0, platform_fee_cents: 0,
  refunds_at_club_cents: 0, refunds_online_cents: 0, outstanding_cents: 0, settled_cents: 0, adjustments_cents: 0, ...o,
});

describe("parseReport", () => {
  it("accepts the prototype's own report (14 days)", () => {
    const r = parseReport(sample);
    expect(r?.length).toBe(14);
    expect([r?.[0].day, r?.[13].day]).toEqual(["2026-12-07", "2026-12-20"]);
  });
  it("refuses fractional cents, strings, null, NaN and a missing field", () => {
    for (const bad of [{ cash_received_cents: 1.5 }, { cash_received_cents: "100" }, { cash_received_cents: null }, { cash_received_cents: NaN }])
      expect(parseReport([{ ...day(), ...bad }])).toBeNull();
    const missing: Record<string, unknown> = { ...day() }; delete missing.settled_cents;
    expect(parseReport([missing])).toBeNull();
  });
  it("refuses negative counts and negative money, except an owner adjustment", () => {
    expect(parseReport([day({ no_shows: -1 })])).toBeNull();
    expect(parseReport([day({ refunds_at_club_cents: -100 })])).toBeNull();
    expect(parseReport([day({ adjustments_cents: -500 })])?.[0].adjustments_cents).toBe(-500);
  });
  it("refuses impossible, duplicate and unordered days", () => {
    expect(parseReport([day({ day: "2026-02-30" })])).toBeNull();
    expect(parseReport([day({ day: "2026-12-7" })])).toBeNull();
    expect(parseReport([day(), day()])).toBeNull();
    expect(parseReport([day({ day: "2026-12-08" }), day({ day: "2026-12-07" })])).toBeNull();
  });
  it("refuses anything that is not an array of objects", () => {
    for (const bad of [null, {}, "[]", [null], [[]], 5]) expect(parseReport(bad)).toBeNull();
  });
  it("refuses a number beyond the safe-integer range (it could not be exact)", () => {
    expect(parseReport([day({ cash_received_cents: 2 ** 53 })])).toBeNull();
  });
});

describe("summarize: three groups, never added together", () => {
  const s = summarize(parseReport(sample)!);
  it("money received: cash, other, online, refunds handed back, net", () =>
    expect(s.received).toEqual({ cash: 11530, other: 2500, online: 0, refunds: 2000, net: 12030 }));
  it("courts played: counts and revenue", () => expect(s.played).toEqual({ played: 13, noShows: 1, cancelled: 3, revenue: 25500 }));
  it("still owed and adjustments", () => expect(s.owed).toEqual({ outstanding: 10470, adjustments: -500, platformFees: 0, settled: 5000 }));
  it("bookings made are counted, never as money", () => expect(s.bookingsMade).toBe(16));
  it("the §13 worked example: booked Monday, cash Tuesday, payout Thursday, played Friday; each amount once, on its own day", () => {
    const week = parseReport([
      day({ day: "2026-12-07", bookings_made: 1 }),
      day({ day: "2026-12-08", cash_received_cents: 2000 }),
      day({ day: "2026-12-10", settled_cents: 5000 }),
      day({ day: "2026-12-11", bookings_played: 1, court_revenue_cents: 2000 }),
    ])!;
    const w = summarize(week);
    expect([w.received.cash, w.played.revenue, w.owed.settled, w.bookingsMade]).toEqual([2000, 2000, 5000, 1]);
    expect(week[0].cash_received_cents + week[0].court_revenue_cents).toBe(0);   // Monday: a future booking is not money
  });
});

describe("amounts", () => {
  it("formats integer cents exactly", () => {
    expect([formatCents(0), formatCents(5), formatCents(100), formatCents(7530), formatCents(-500), formatCents(123456789)])
      .toEqual(["$0.00", "$0.05", "$1.00", "$75.30", "−$5.00", "$1,234,567.89"]);
  });
  it("three payments of 10 cents are exactly 30 (no floating point)", () => {
    expect(summarize(parseReport([day({ cash_received_cents: 10 }), day({ day: "2026-12-08", cash_received_cents: 10 }), day({ day: "2026-12-09", cash_received_cents: 10 })])!).received.cash).toBe(30);
  });
  it("refuses non-integer cents at formatting time too", () => {
    expect(() => formatCents(0.1)).toThrow();
    expect(() => csvAmount(Number.NaN)).toThrow();
  });
  it("CSV amounts are plain decimals", () => expect([csvAmount(7530), csvAmount(-5), csvAmount(0)]).toEqual(["75.30", "-0.05", "0.00"]));
});

describe("toCsv", () => {
  const csv = toCsv(parseReport(sample)!);
  const lines = csv.split("\r\n");
  it("one header and one line per day, CRLF, ending with a line break", () => {
    expect(lines.length).toBe(16);
    expect(lines[15]).toBe("");
    expect(lines[0].startsWith("day,bookings_made,")).toBe(true);
    expect(lines[0]).toContain("cash_received_usd");
  });
  it("every cell is a day, an integer or a decimal: nothing a spreadsheet would run as a formula", () => {
    for (const l of lines.slice(1, 15)) for (const c of l.split(",")) expect(c).toMatch(/^-?[\d.]+$|^\d{4}-\d{2}-\d{2}$/);
  });
  it("the first day's cash is 75.30", () => expect(lines[1].split(",")[1 + 5 + 1]).toBe("75.30"));
});

describe("rangeAllowed (§14 access)", () => {
  const today = "2026-12-09";
  it("owner: up to 93 days, ending no later than today", () => {
    expect(rangeAllowed("owner", "2026-09-08", today, today)).toBe(true);    // 93 days
    expect(rangeAllowed("owner", "2026-09-07", today, today)).toBe(false);   // 94
    expect(rangeAllowed("owner", today, "2026-12-10", today)).toBe(false);   // the future
  });
  it("manager: today and yesterday only", () => {
    expect(rangeAllowed("manager", "2026-12-08", today, today)).toBe(true);
    expect(rangeAllowed("manager", today, today, today)).toBe(true);
    expect(rangeAllowed("manager", "2026-12-07", today, today)).toBe(false);
  });
  it("receptionist: none", () => expect(rangeAllowed("receptionist", today, today, today)).toBe(false));
  it("malformed or reversed ranges: refused for everyone", () => {
    expect(rangeAllowed("owner", "2026-12-09", "2026-12-08", today)).toBe(false);
    expect(rangeAllowed("owner", "2026-13-01", today, today)).toBe(false);
  });
});

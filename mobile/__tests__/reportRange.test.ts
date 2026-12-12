
describe("named periods (WS8): club days, Monday weeks, both ends included", () => {
  const { presetRange } = jest.requireActual("../lib/desk/reportRange") as typeof import("../lib/desk/reportRange");
  it.each([
    // Thursday 10 Dec 2026
    ["today", "2026-12-10", "2026-12-10", "2026-12-10"], ["yesterday", "2026-12-10", "2026-12-09", "2026-12-09"],
    ["this_week", "2026-12-10", "2026-12-07", "2026-12-10"], ["last_week", "2026-12-10", "2026-11-30", "2026-12-06"],
    ["this_month", "2026-12-10", "2026-12-01", "2026-12-10"], ["last_month", "2026-12-10", "2026-11-01", "2026-11-30"],
    // edges: a Monday, a Sunday, 1 March after a leap February, 1 January
    ["this_week", "2026-12-07", "2026-12-07", "2026-12-07"], ["last_week", "2026-12-13", "2026-11-30", "2026-12-06"],
    ["last_month", "2028-03-01", "2028-02-01", "2028-02-29"], ["yesterday", "2027-01-01", "2026-12-31", "2026-12-31"], ["last_month", "2027-01-15", "2026-12-01", "2026-12-31"],
  ] as const)("%s on %s → %s … %s", (p, today, from, to) => expect(presetRange(p, today)).toEqual({ from, to }));
});
